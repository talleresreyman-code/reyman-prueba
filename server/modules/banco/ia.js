// Banco · propuestas de conciliación con IA (25/11/2026, aprobado por el dueño con Sonnet).
// La IA mira cada movimiento sin conciliar con sus posibles pagos/cobros pendientes y propone con qué va o en qué
// categoría, con su seguridad y el motivo. NO concilia nada: la propuesta se guarda en banco_movimientos.ia y
// administración la acepta (por la misma vía que a mano: resolverMov) o la descarta.
// Coste: pasa por llamarIA con tope propio (tareas «banco_ia», 15 $/mes por defecto).
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { llamarIA } from '../vigilante/routes.js';
import { normTxt, tokens, numerosDe } from './conciliar.js';
import { resolverMov, CATEGORIAS } from './routes.js';

const TANDA = 20, CANDIDATOS = 12;
const e = c => Math.round(Number(c || 0)) / 100;
const dia = d => d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : '';
const tope = t => ({ prefijo: 'banco_ia', limiteMes: Number((((t.config || {}).banco || {}).iaTopeMes)) || 15 });
const enMarcha = new Map();   // tenant_id → { total, hechos, propuestas, errores, desde, parar }
const ultimaVez = new Map();  // tenant_id → resultado de la última pasada

const SISTEMA = () => `Eres el contable de un taller mecánico en España. Concilias movimientos del banco (Santander) con documentos pendientes.
Para cada movimiento te doy candidatos: pagos a proveedores (si es un cargo) o cobros de clientes (si es un abono), ya filtrados.
Decide UNA acción por movimiento:
- "docs": el movimiento paga/cobra uno o varios candidatos (ids de SU lista). La suma de los importes debe cuadrar con el del movimiento (o casi, si hay comisión o descuento por pronto pago: dilo en el motivo).
- "categoria": no tiene documento y es un gasto/ingreso sin factura. Usa SOLO estas categorías: ${CATEGORIAS.join(', ')}.
- "ignorar": movimiento que no hay que conciliar (traspaso anulado, apunte y su devolución…).
- "nada": no lo tienes claro. Es mejor "nada" que una propuesta dudosa.
Pistas: nº de factura o matrícula en el concepto, nombre del proveedor/cliente, importe exacto, fecha cercana al vencimiento. Los recibos domiciliados suelen ser proveedores con forma de pago recibo. Una transferencia recibida que suma varias facturas del mismo cliente es normal.
"seguridad": 0-100, sé exigente (95+ solo si el importe cuadra y el nombre o el nº de factura coinciden).
"motivo": una frase corta en español.
Responde SOLO con un JSON: [{"id": <id del movimiento>, "accion": "docs|categoria|ignorar|nada", "docs": [ids], "categoria": "", "seguridad": 0, "motivo": ""}]`;

// Candidatos de un movimiento: importe, nombre, nº de factura y fecha
function candidatos(m, docs) {
  const imp = Math.abs(Number(m.importe_cent)), txt = m.concepto + ' ' + (m.contraparte || '');
  const tk = new Set(tokens(txt)), nums = new Set([...numerosDe(txt)].map(String)), f = new Date(dia(m.fecha)).getTime();
  const puntua = d => {
    let s = 0;
    const di = Math.abs(Number(d.importe_cent) - imp);
    if (di === 0) s += 6; else if (di <= imp * 0.02) s += 3; else if (Number(d.importe_cent) < imp) s += 0.5;   // puede ser parte de una suma
    const tn = tokens(d.nombre || ''); if (tn.some(w => tk.has(w))) s += 4;
    if (d.ref && [...nums].some(n => String(d.ref).replace(/\D/g, '').endsWith(n) || n.endsWith(String(d.ref).replace(/\D/g, '')) && String(d.ref).replace(/\D/g, '').length >= 3)) s += 5;
    if (s < 2) return 0;   // sin importe, nombre ni nº de factura no es candidato
    const fd = d.fecha ? Math.abs(new Date(d.fecha).getTime() - f) / 86400000 : 400;
    s += fd <= 7 ? 2 : fd <= 45 ? 1 : fd > 300 ? -2 : 0;
    return s;
  };
  return docs.map(d => ({ d, s: puntua(d) })).filter(x => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, CANDIDATOS).map(x => x.d);
}

async function libres(t) {
  const pagos = await all(`SELECT g.id, g.importe_cent, coalesce(pv.nombre,'') AS nombre, coalesce(f.ref_proveedor, g.numero, '') AS ref, coalesce(g.vencimiento, g.emision)::text AS fecha, coalesce(pv.forma_pago,'') AS forma
    FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
    WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id)
      AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL)`, [t]);
  const cobros = await all(`SELECT r.id, r.importe_cent, r.cliente AS nombre, (CASE WHEN r.serie<>'' THEN r.serie||'/' ELSE '' END)||r.factura AS ref, coalesce(r.vencimiento, r.emision)::text AS fecha, r.forma_pago AS forma
    FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id)
      AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)`, [t]);
  return { pagos, cobros };
}

export const instrucciones = async t => String((((await one('SELECT config FROM tenants WHERE id=$1', [t])) || {}).config || {}).banco?.iaInstrucciones || '').trim();

function leerJson(txt) {
  const s = String(txt || ''), i = s.indexOf('['), j = s.lastIndexOf(']');
  if (i < 0 || j < i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

// Una tanda: pide a la IA y guarda las propuestas validadas
export async function proponerTanda(tenant, movs) {
  const t = tenant.id, { pagos, cobros } = await libres(t);
  const datos = [], candDe = new Map();
  for (const m of movs) {
    const c = candidatos(m, m.importe_cent < 0 ? pagos : cobros);
    candDe.set(Number(m.id), new Set(c.map(d => Number(d.id))));
    datos.push({ id: Number(m.id), fecha: dia(m.fecha), importe: e(m.importe_cent), concepto: m.concepto, contraparte: m.contraparte || '', tipo: m.tipo,
      candidatos: c.map(d => ({ id: Number(d.id), nombre: d.nombre, factura: d.ref, fecha: d.fecha, importe: e(d.importe_cent), forma: d.forma })) });
  }
  const ind = await instrucciones(t);
  const r = await llamarIA(tenant, 'banco_ia', 'sonnet', SISTEMA() + (ind ? '\n\nINDICACIONES DEL TALLER (tenlas en cuenta siempre; mandan sobre las pistas generales, pero nunca te saltes las reglas del formato ni inventes documentos):\n' + ind : ''),
    'Movimientos del banco a conciliar:\n' + JSON.stringify(datos), 4000, null, tope(tenant));
  if (!r.ok) return { ok: false, error: r.error };
  const lista = leerJson(r.texto);
  if (!Array.isArray(lista)) return { ok: false, error: 'La IA no devolvió un JSON válido' };
  let propuestas = 0;
  const vistos = new Set();
  // si dos movimientos piden el mismo documento, se lo queda el de más seguridad
  const resp = m => lista.find(p => Number(p && p.id) === Number(m.id)) || { accion: 'nada', motivo: 'Sin respuesta' };
  for (const m of [...movs].sort((a, b) => (Number(resp(b).seguridad) || 0) - (Number(resp(a).seguridad) || 0))) {
    const x = resp(m);
    let accion = ['docs', 'categoria', 'ignorar', 'nada'].includes(x.accion) ? x.accion : 'nada';
    let docs = Array.isArray(x.docs) ? [...new Set(x.docs.map(Number))].filter(id => candDe.get(Number(m.id)).has(id)) : [];
    if (accion === 'docs' && (!docs.length || docs.some(id => vistos.has((m.importe_cent < 0 ? 'p' : 'c') + id)))) accion = 'nada';   // documento inventado o repetido en la tanda
    const categoria = accion === 'categoria' && CATEGORIAS.includes(x.categoria) ? x.categoria : '';
    if (accion === 'categoria' && !categoria) accion = 'nada';
    if (accion !== 'docs') docs = [];
    docs.forEach(id => vistos.add((m.importe_cent < 0 ? 'p' : 'c') + id));
    const seguridad = Math.max(0, Math.min(100, Math.round(Number(x.seguridad) || 0)));
    await q('UPDATE banco_movimientos SET ia=$2 WHERE id=$1', [m.id, JSON.stringify({ accion, docs, tipoDocs: m.importe_cent < 0 ? 'pagos' : 'cobros', categoria, seguridad, motivo: String(x.motivo || '').slice(0, 300), en: new Date().toISOString() })]);
    if (accion !== 'nada') propuestas++;
  }
  return { ok: true, propuestas, coste: r.coste };
}

const pendientesSinIA = t => all(`SELECT * FROM banco_movimientos WHERE tenant_id=$1 AND estado IN ('pendiente','sugerido') AND ia = '{}'::jsonb
  AND NOT EXISTS (SELECT 1 FROM banco_cuentas c WHERE c.id=cuenta_id AND c.tipo='tarjeta') ORDER BY fecha DESC, id`, [t]);

// Repasa todo lo pendiente en segundo plano, de tanda en tanda
export async function proponerTodo(tenant, log = () => {}) {
  const t = tenant.id;
  if (enMarcha.has(t)) return enMarcha.get(t);
  const movs = await pendientesSinIA(t);
  const st = { total: movs.length, hechos: 0, propuestas: 0, errores: 0, ultimoError: '', coste: 0, desde: new Date().toISOString(), parar: false };
  enMarcha.set(t, st);
  (async () => {
    try {
      for (let i = 0; i < movs.length && !st.parar; i += TANDA) {
        const r = await proponerTanda(tenant, movs.slice(i, i + TANDA)).catch(err => ({ ok: false, error: err.message }));
        st.hechos += Math.min(TANDA, movs.length - i);
        if (r.ok) { st.propuestas += r.propuestas; st.coste += r.coste || 0; }
        else { st.errores++; st.ultimoError = r.error; if (/[Tt]ope/.test(r.error) || st.errores >= 3) break; }
      }
    } catch (err) { log(err, 'banco ia'); st.ultimoError = err.message; } finally { enMarcha.delete(t); ultimaVez.set(t, { total: st.total, hechos: st.hechos, propuestas: st.propuestas, ultimoError: st.ultimoError, coste: Math.round(st.coste * 100) / 100 }); }
  })();
  return st;
}

const estadoTxt = async t => {
  const st = enMarcha.get(t);
  const n = await one(`SELECT count(*) FILTER (WHERE ia = '{}'::jsonb)::int AS sin,
      count(*) FILTER (WHERE ia->>'accion' IN ('docs','categoria','ignorar') AND NOT coalesce((ia->>'descartada')::boolean,false))::int AS propuestas,
      count(*) FILTER (WHERE ia->>'accion' = 'nada')::int AS dudosos
    FROM banco_movimientos WHERE tenant_id=$1 AND estado IN ('pendiente','sugerido')`, [t]);
  return { ok: true, enMarcha: st ? { total: st.total, hechos: st.hechos, propuestas: st.propuestas, errores: st.errores, ultimoError: st.ultimoError } : null, ultima: ultimaVez.get(t) || null, ...n };
};

export function registrarIA(app) {
  const ver = { preHandler: requiere('banco.ver') };
  const conc = { preHandler: requiere('banco.conciliar') };

  app.get('/api/banco/ia', ver, async req => estadoTxt(req.tenant.id));

  // Indicaciones del taller para la IA (texto libre)
  app.get('/api/banco/ia/instrucciones', ver, async req => ({ ok: true, texto: await instrucciones(req.tenant.id) }));
  app.put('/api/banco/ia/instrucciones', conc, async req => {
    const texto = String((req.body || {}).texto || '').slice(0, 6000);
    await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{banco}', coalesce(config->'banco','{}'::jsonb) || jsonb_build_object('iaInstrucciones', $2::text)) WHERE id=$1`, [req.tenant.id, texto]);
    await auditar(req.tenant.id, req.user.id, 'banco_ia_instrucciones', { largo: texto.length });
    return { ok: true, texto };
  });

  app.post('/api/banco/ia/proponer', conc, async req => {
    const b = req.body || {};
    if (b.parar) { const st = enMarcha.get(req.tenant.id); if (st) st.parar = true; return estadoTxt(req.tenant.id); }
    if (b.otraVez) await q(`UPDATE banco_movimientos SET ia='{}' WHERE tenant_id=$1 AND estado IN ('pendiente','sugerido') AND ia->>'accion'='nada'`, [req.tenant.id]);
    // con indicaciones nuevas: repasar todo lo no aceptado (lo descartado a mano no se vuelve a proponer)
    if (b.todas) await q(`UPDATE banco_movimientos SET ia='{}' WHERE tenant_id=$1 AND estado IN ('pendiente','sugerido') AND ia <> '{}'::jsonb AND NOT coalesce((ia->>'descartada')::boolean,false)`, [req.tenant.id]);
    await proponerTodo(req.tenant, (e, x) => req.log.error(e, x));
    await auditar(req.tenant.id, req.user.id, 'banco_ia_proponer', {});
    return estadoTxt(req.tenant.id);
  });

  // Propuestas pendientes de aceptar, con el texto de los documentos
  app.get('/api/banco/ia/propuestas', ver, async req => {
    const t = req.tenant.id;
    const rs = await all(`SELECT * FROM banco_movimientos WHERE tenant_id=$1 AND estado IN ('pendiente','sugerido') AND ia->>'accion' IN ('docs','categoria','ignorar')
      AND NOT coalesce((ia->>'descartada')::boolean,false) ORDER BY (ia->>'seguridad')::int DESC, fecha DESC LIMIT 400`, [t]);
    const idsP = rs.filter(m => m.ia.tipoDocs === 'pagos').flatMap(m => m.ia.docs || []), idsC = rs.filter(m => m.ia.tipoDocs === 'cobros').flatMap(m => m.ia.docs || []);
    const p = idsP.length ? await all(`SELECT g.id, g.importe_cent, pv.nombre, f.ref_proveedor AS ref, g.vencimiento FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id WHERE g.tenant_id=$1 AND g.id = ANY($2)`, [t, idsP]) : [];
    const c = idsC.length ? await all(`SELECT id, importe_cent, cliente AS nombre, (CASE WHEN serie<>'' THEN serie||'/' ELSE '' END)||factura AS ref, vencimiento FROM cobros_cliente WHERE tenant_id=$1 AND id = ANY($2)`, [t, idsC]) : [];
    const mp = new Map(p.map(x => [x.id, x])), mc = new Map(c.map(x => [x.id, x]));
    return { ok: true, propuestas: rs.map(m => {
      const docs = (m.ia.docs || []).map(id => (m.ia.tipoDocs === 'pagos' ? mp : mc).get(id)).filter(Boolean);
      const suma = docs.reduce((s, d) => s + Number(d.importe_cent), 0);
      return { id: Number(m.id), fecha: dia(m.fecha), concepto: m.concepto, importe: e(m.importe_cent), accion: m.ia.accion, categoria: m.ia.categoria, seguridad: m.ia.seguridad, motivo: m.ia.motivo,
        docs: docs.map(d => ({ texto: (d.nombre || '') + (d.ref ? ' · fra. ' + d.ref : ''), fecha: dia(d.vencimiento), importe: e(d.importe_cent) })),
        diferencia: m.ia.accion === 'docs' ? e(Math.abs(Number(m.importe_cent)) - suma) : 0 };
    }) };
  });

  // Aceptar: {ids:[movimientos], siempre} — se concilia igual que a mano
  app.post('/api/banco/ia/aceptar', conc, async req => {
    const t = req.tenant.id, b = req.body || {}, ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Boolean).slice(0, 500);
    let hechos = 0; const fallos = [];
    for (const id of ids) {
      const m = await one("SELECT * FROM banco_movimientos WHERE tenant_id=$1 AND id=$2 AND estado IN ('pendiente','sugerido')", [t, id]);
      if (!m || !m.ia || !['docs', 'categoria', 'ignorar'].includes(m.ia.accion)) continue;
      const orden = m.ia.accion === 'docs' ? { [m.ia.tipoDocs]: m.ia.docs, siempre: !!b.siempre } : m.ia.accion === 'categoria' ? { categoria: m.ia.categoria, siempre: !!b.siempre } : { ignorar: true };
      orden.nota = 'Propuesta de la IA: ' + (m.ia.motivo || '');
      const c = await pool.connect();
      try { await c.query('BEGIN'); await resolverMov(c, t, m, orden, req.user.id); await c.query('COMMIT'); hechos++; }
      catch (err) { await c.query('ROLLBACK').catch(() => {}); fallos.push({ id, error: err.message }); await q("UPDATE banco_movimientos SET ia = ia || '{\"descartada\":true}' WHERE id=$1", [id]); }
      finally { c.release(); }
    }
    await auditar(t, req.user.id, 'banco_ia_aceptar', { ids, hechos, siempre: !!b.siempre });
    return { ok: true, hechos, fallos };
  });

  app.post('/api/banco/ia/descartar', conc, async req => {
    const ids = (Array.isArray((req.body || {}).ids) ? req.body.ids : []).map(Number).filter(Boolean);
    await q("UPDATE banco_movimientos SET ia = ia || '{\"descartada\":true}' WHERE tenant_id=$1 AND id = ANY($2)", [req.tenant.id, ids]);
    return { ok: true, descartadas: ids.length };
  });
}
