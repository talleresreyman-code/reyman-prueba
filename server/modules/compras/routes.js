// Compras (fase 1, 17/11/2026): proveedores, albaranes y facturas de proveedor, vencimientos y coste real por OT.
// Datos de GemiCar (solo lectura, ver importador.js). En la app se completa lo que GemiCar no tiene: la OT de las líneas
// de albarán que llegaron sin OT, y el canal y la forma de llegada de los albaranes de cada proveedor.
// Permisos: compras.ver (ver), compras.gestionar (poner OT, completar proveedor), compras.costes (coste y margen por OT,
// totales por proveedor: solo administración).
import { all, one, q, pool } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { personalMes, fichadasMes } from '../economia/routes.js';
import { partesOT } from './importador.js';
import { ibanValido, limpiaIban } from '../banco/sepa.js';
import { autoOTTaller, recibirAlbaranLector, otAlbaranLector, otPorRef } from './auto.js';
import { registrarFacturasFoto } from './facturas-foto.js';
import { registrarAlbaranesFoto } from './albaranes-foto.js';

export const modulo = { id: 'compras', titulo: 'Compras', icono: 'box', orden: 24, menu: true, permisos: ['compras.ver'] };

export const COMPRAS_BASE = { diasSinFacturar: 45, toleranciaCuadre: 1, costeHoraDefecto: 0, diasSinOT: 120, avisoVencimiento: 7 };
export const configCompras = tenant => Object.assign({}, COMPRAS_BASE, ((tenant && tenant.config) || {}).compras || {});
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const menosDias = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };
const masDias = n => menosDias(-n);
const e = c => Math.round(Number(c || 0)) / 100; // céntimos → euros
const diaTxt = d => d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null;

// Lo que hay que revisar en compras (también para los avisos)
export async function pendientesCompras(tenant) {
  const t = tenant.id, cfg = configCompras(tenant);
  const sinOT = await one(`SELECT count(*)::int AS lineas, count(DISTINCT l.albaran_id)::int AS albaranes, COALESCE(sum(l.importe_cent),0)::bigint AS importe
    FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario AND l.ot_id IS NULL AND NOT l.stock AND l.ot_ref = '' AND l.importe_cent > 0 AND a.fecha >= $2`, [t, menosDias(cfg.diasSinOT)]);
  const otNoEncontrada = await one(`SELECT count(*)::int AS n FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND l.ot_ref <> '' AND l.ot_id IS NULL AND NOT l.stock AND a.fecha >= $2`, [t, menosDias(cfg.diasSinOT)]);
  const sinFacturar = await one(`SELECT count(*)::int AS n, COALESCE(sum(total_cent),0)::bigint AS importe FROM albaranes_proveedor
    WHERE tenant_id=$1 AND baja_en IS NULL AND estado='pendiente' AND fecha < $2`, [t, menosDias(cfg.diasSinFacturar)]);
  const descuadres = (await facturasDescuadradas(t, cfg, 365)).length;
  const venc = await one(`SELECT count(*) FILTER (WHERE vencimiento < $2)::int AS vencidos, COALESCE(sum(importe_cent) FILTER (WHERE vencimiento < $2),0)::bigint AS importe_vencido,
      count(*) FILTER (WHERE vencimiento >= $2 AND vencimiento <= $3)::int AS proximos, COALESCE(sum(importe_cent) FILTER (WHERE vencimiento >= $2 AND vencimiento <= $3),0)::bigint AS importe_proximo
    FROM pagos_proveedor g WHERE tenant_id=$1 AND baja_en IS NULL AND NOT pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id)`, [t, hoy(), masDias(cfg.avisoVencimiento)]);
  // leídos del correo hace más de 2 días y que siguen sin estar en GemiCar
  const lector = await one(`SELECT count(*)::int AS n, COALESCE(sum(base_cent),0)::bigint AS importe FROM albaranes_proveedor
    WHERE tenant_id=$1 AND baja_en IS NULL AND origen='lector' AND leido_en < now() - interval '2 days'`, [t]);
  // OT puestas solas en los últimos 7 días (para echar un vistazo)
  const auto = await one(`SELECT count(*)::int AS lineas, count(DISTINCT l.albaran_id)::int AS albaranes FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND l.ot_auto IN ('referencia','matricula') AND l.ot_puesta_por IS NULL AND a.fecha >= $2`, [t, menosDias(7)]);
  const sugeridas = await one(`SELECT count(*)::int AS n FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND l.ot_id IS NULL AND NOT l.stock AND cardinality(l.ot_sugeridas) > 0 AND a.fecha >= $2`, [t, menosDias(cfg.diasSinOT)]);
  return { lector: { n: lector.n, importe: e(lector.importe) }, auto: { lineas: auto.lineas, albaranes: auto.albaranes }, sugeridas: sugeridas.n,
    sinOT: { lineas: sinOT.lineas, albaranes: sinOT.albaranes, importe: e(sinOT.importe) }, otNoEncontrada: otNoEncontrada.n,
    sinFacturar: { n: sinFacturar.n, importe: e(sinFacturar.importe), dias: cfg.diasSinFacturar }, descuadres,
    vencimientos: { vencidos: venc.vencidos, importeVencido: e(venc.importe_vencido), proximos: venc.proximos, importeProximo: e(venc.importe_proximo), dias: cfg.avisoVencimiento } };
}

// Facturas cuya base no cuadra con la suma de sus albaranes (más de la tolerancia)
async function facturasDescuadradas(t, cfg, dias) {
  return all(`SELECT f.id, f.numero, f.ref_proveedor, f.fecha, f.base_cent, p.nombre AS proveedor, x.albaranes, x.base_albaranes
    FROM facturas_proveedor f LEFT JOIN proveedores p ON p.id=f.proveedor_id
    JOIN (SELECT factura_id, count(*)::int AS albaranes, sum(base_cent)::bigint AS base_albaranes FROM albaranes_proveedor WHERE tenant_id=$1 AND baja_en IS NULL AND factura_id IS NOT NULL GROUP BY factura_id) x ON x.factura_id=f.id
    WHERE f.tenant_id=$1 AND f.baja_en IS NULL AND f.fecha >= $2 AND abs(f.base_cent - x.base_albaranes) > $3
    ORDER BY f.fecha DESC LIMIT 200`, [t, menosDias(dias), Math.round(Number(cfg.toleranciaCuadre || 0) * 100)]);
}

// Coste por hora de cada mecánico en un mes: coste del personal (Economía) / horas fichadas en OT; si no, el de Ajustes
async function costesHora(tenant, meses) {
  const cfg = configCompras(tenant), out = {};
  for (const mes of meses) {
    const pers = await personalMes(tenant.id, mes), fich = await fichadasMes(tenant.id, mes);
    out[mes] = {};
    for (const p of pers) if (p.cuenta && p.user_id && fich[p.user_id]) out[mes][p.user_id] = p.coste / fich[p.user_id];
    out[mes].defecto = Number(cfg.costeHoraDefecto) || 0;
  }
  return out;
}

// Coste real de una OT: piezas compradas con esa OT + horas fichadas × coste/hora, frente a lo vendido en la OT
export async function costeOT(tenant, otRef) {
  const t = tenant.id;
  const ot = await one("SELECT id, serie, numero, origen_id FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND id = CASE WHEN $2 ~ '^9[0-9]{8}$' THEN substr($2,2)::int END))", [t, String(otRef)])
    || await (async () => { const p = partesOT(otRef); return p ? one('SELECT id, serie, numero, origen_id FROM ots WHERE tenant_id=$1 AND serie=$2 AND numero=$3', [t, p.serie, p.numero]) : null; })();
  if (!ot) return { encontrada: false };
  const compras = await all(`SELECT l.id, l.referencia, l.descripcion, l.unidades, l.precio, l.dto_pct, l.importe_cent, a.id AS albaran_id, a.fecha, a.ref_proveedor, p.nombre AS proveedor
    FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id LEFT JOIN proveedores p ON p.id=a.proveedor_id
    WHERE l.tenant_id=$1 AND l.ot_id=$2 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario ORDER BY a.fecha, l.id`, [t, ot.id]);
  const ventas = await all(`SELECT tipo, referencia, descripcion, unidades, precio_cent, dto_pct FROM ot_lineas WHERE tenant_id=$1 AND ot_id=$2 AND baja_en IS NULL`, [t, ot.id]);
  const imp = l => Math.round(Number(l.unidades) * Number(l.precio_cent) * (1 - Number(l.dto_pct || 0) / 100));
  const ventaMat = ventas.filter(l => l.tipo !== 'mano_obra').reduce((s, l) => s + imp(l), 0);
  const ventaMO = ventas.filter(l => l.tipo === 'mano_obra').reduce((s, l) => s + imp(l), 0);
  const costePiezas = compras.reduce((s, l) => s + Number(l.importe_cent), 0);
  // mano de obra: fichajes de la OT (GemiCar idOT) por mecánico y mes
  const fich = await all(`SELECT f.user_id, u.nombre, to_char(f.inicio AT TIME ZONE 'Europe/Madrid', 'YYYY-MM') AS mes, sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 3600)::float AS h
    FROM fichajes f LEFT JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.ot_id=$2 AND NOT f.anulado GROUP BY f.user_id, u.nombre, mes`, [t, String(ot.origen_id || otRef)]);
  const ch = await costesHora(tenant, [...new Set(fich.map(x => x.mes))]);
  let costeMO = 0, sinCoste = false;
  const mo = fich.map(x => { const k = (ch[x.mes] || {})[x.user_id] ?? (ch[x.mes] || {}).defecto ?? 0; if (!k) sinCoste = true; const c = Math.round(x.h * k * 100); costeMO += c; return { nombre: x.nombre, mes: x.mes, horas: Math.round(x.h * 100) / 100, costeHora: Math.round(k * 100) / 100, coste: e(c) }; });
  // piezas compradas para la OT que no aparecen en lo vendido (por referencia): posible pieza sin cobrar
  const refsVenta = new Set(ventas.map(l => String(l.referencia || '').toUpperCase()).filter(Boolean));
  const noCobradas = compras.filter(l => l.referencia && !refsVenta.has(String(l.referencia).toUpperCase()) && Number(l.importe_cent) > 0)
    .map(l => ({ referencia: l.referencia, descripcion: l.descripcion, importe: e(l.importe_cent), proveedor: l.proveedor, fecha: diaTxt(l.fecha), albaranId: l.albaran_id }));
  const venta = ventaMat + ventaMO, coste = costePiezas + costeMO;
  return {
    encontrada: true, ot: { serie: ot.serie, numero: ot.numero },
    venta: { material: e(ventaMat), manoObra: e(ventaMO), total: e(venta) },
    coste: { piezas: e(costePiezas), manoObra: e(costeMO), total: e(coste), manoObraSinCoste: sinCoste },
    margen: { importe: e(venta - coste), pct: venta ? Math.round((venta - coste) / venta * 1000) / 10 : null, piezasPct: ventaMat ? Math.round((ventaMat - costePiezas) / ventaMat * 1000) / 10 : null },
    compras: compras.map(l => ({ id: l.id, referencia: l.referencia, descripcion: l.descripcion, unidades: Number(l.unidades), precio: Number(l.precio), dto: Number(l.dto_pct), importe: e(l.importe_cent), proveedor: l.proveedor, fecha: diaTxt(l.fecha), albaran: l.ref_proveedor, albaranId: l.albaran_id })),
    manoObra: mo, noCobradas
  };
}

export function registrar(app) {
  registrarFacturasFoto(app);
  registrarAlbaranesFoto(app);
  const ver = { preHandler: requiere('compras.ver') };
  const gest = { preHandler: requiere('compras.gestionar') };
  const costes = { preHandler: requiere('compras.costes') };

  app.get('/api/compras/resumen', ver, async req => {
    const r = { ok: true, pendientes: await pendientesCompras(req.tenant), costes: tiene(req.user.permisos, 'compras.costes'), gestionar: tiene(req.user.permisos, 'compras.gestionar') };
    const tot = await one(`SELECT (SELECT count(*) FROM proveedores WHERE tenant_id=$1 AND fusionado_en IS NULL)::int AS proveedores,
      (SELECT count(*) FROM albaranes_proveedor WHERE tenant_id=$1 AND baja_en IS NULL)::int AS albaranes,
      (SELECT count(*) FROM facturas_proveedor WHERE tenant_id=$1 AND baja_en IS NULL)::int AS facturas,
      (SELECT max(modificado_en) FROM albaranes_proveedor WHERE tenant_id=$1) AS actualizado`, [req.tenant.id]);
    r.totales = tot;
    if (r.costes) {
      const anio = hoy().slice(0, 4);
      r.mes = await all(`SELECT to_char(fecha, 'YYYY-MM') AS mes, sum(base_cent)::bigint AS base FROM albaranes_proveedor WHERE tenant_id=$1 AND baja_en IS NULL AND fecha >= $2 GROUP BY 1 ORDER BY 1`, [req.tenant.id, (Number(anio) - 1) + '-01-01'])
        .then(rs => rs.map(x => ({ mes: x.mes, base: e(x.base) })));
      r.top = await all(`SELECT p.id, p.nombre, sum(a.base_cent)::bigint AS base, count(*)::int AS albaranes FROM albaranes_proveedor a JOIN proveedores p ON p.id=a.proveedor_id
        WHERE a.tenant_id=$1 AND a.baja_en IS NULL AND a.fecha >= $2 GROUP BY p.id, p.nombre ORDER BY base DESC LIMIT 10`, [req.tenant.id, anio + '-01-01']).then(rs => rs.map(x => ({ id: x.id, nombre: x.nombre, base: e(x.base), albaranes: x.albaranes })));
    }
    return r;
  });

  // ---------- Proveedores ----------
  app.get('/api/compras/proveedores', ver, async req => {
    const qs = String(req.query.q || '').trim().toUpperCase(), verTot = tiene(req.user.permisos, 'compras.costes');
    const anio = hoy().slice(0, 4);
    const rs = await all(`SELECT p.id, p.codigo, p.nombre, p.nif, p.nif_estado, p.poblacion, p.telefono, p.movil, p.email, p.bloqueado, p.canal, p.llegada,
        (SELECT count(*) FROM albaranes_proveedor a WHERE a.proveedor_id=p.id AND a.baja_en IS NULL AND a.fecha >= $3)::int AS albaranes_anio,
        (SELECT COALESCE(sum(base_cent),0) FROM albaranes_proveedor a WHERE a.proveedor_id=p.id AND a.baja_en IS NULL AND a.fecha >= $3)::bigint AS base_anio,
        (SELECT max(fecha) FROM albaranes_proveedor a WHERE a.proveedor_id=p.id AND a.baja_en IS NULL) AS ultimo
      FROM proveedores p WHERE p.tenant_id=$1 AND p.fusionado_en IS NULL AND ($2 = '' OR p.nombre LIKE '%'||$2||'%' OR p.nif LIKE '%'||$2||'%' OR p.codigo = $2)
      ORDER BY (SELECT max(fecha) FROM albaranes_proveedor a WHERE a.proveedor_id=p.id) DESC NULLS LAST, p.nombre LIMIT 300`, [req.tenant.id, qs, anio + '-01-01']);
    return { ok: true, proveedores: rs.map(p => Object.assign(p, { base_anio: verTot ? e(p.base_anio) : undefined, ultimo: diaTxt(p.ultimo) })) };
  });

  app.get('/api/compras/proveedores/:id', ver, async (req, reply) => {
    const t = req.tenant.id, verTot = tiene(req.user.permisos, 'compras.costes');
    const p = await one('SELECT * FROM proveedores WHERE tenant_id=$1 AND id=$2', [t, Number(req.params.id) || 0]);
    if (!p) return reply.code(404).send({ ok: false, error: 'No existe ese proveedor' });
    const albaranes = await all(`SELECT id, numero, ref_proveedor, fecha, estado, base_cent, total_cent, factura_id,
        (SELECT count(*) FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND NOT l.comentario AND l.importe_cent > 0 AND l.ot_id IS NULL AND NOT l.stock)::int AS sin_ot
      FROM albaranes_proveedor a WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL ORDER BY fecha DESC, id DESC LIMIT 60`, [t, p.id]);
    const facturas = await all(`SELECT id, numero, ref_proveedor, fecha, base_cent, total_cent FROM facturas_proveedor WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL ORDER BY fecha DESC LIMIT 24`, [t, p.id]);
    const pagos = await all(`SELECT id, numero, vencimiento, importe_cent, pagado FROM pagos_proveedor g WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL AND NOT pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) ORDER BY vencimiento LIMIT 30`, [t, p.id]);
    const anios = verTot ? await all(`SELECT to_char(fecha,'YYYY') AS anio, sum(base_cent)::bigint AS base, count(*)::int AS albaranes FROM albaranes_proveedor WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL GROUP BY 1 ORDER BY 1 DESC LIMIT 5`, [t, p.id]) : [];
    return { ok: true, proveedor: p,
      albaranes: albaranes.map(a => ({ id: a.id, numero: a.numero, ref: a.ref_proveedor, fecha: diaTxt(a.fecha), estado: a.estado, base: e(a.base_cent), total: e(a.total_cent), facturado: !!a.factura_id || a.estado === 'facturado', sinOT: a.sin_ot })),
      facturas: facturas.map(f => ({ id: f.id, numero: f.numero, ref: f.ref_proveedor, fecha: diaTxt(f.fecha), base: e(f.base_cent), total: e(f.total_cent) })),
      pendientePago: pagos.map(x => ({ id: x.id, numero: x.numero, vencimiento: diaTxt(x.vencimiento), importe: e(x.importe_cent) })),
      anios: anios.map(x => ({ anio: x.anio, base: e(x.base), albaranes: x.albaranes })), puede: tiene(req.user.permisos, 'compras.gestionar') };
  });

  // Lo que GemiCar no tiene: cómo se pide y cómo llegan los albaranes (para automatizarlos)
  app.put('/api/compras/proveedores/:id', gest, async (req, reply) => {
    const b = req.body || {}, t = req.tenant.id;
    const p = await one('SELECT id, nombre FROM proveedores WHERE tenant_id=$1 AND id=$2', [t, Number(req.params.id) || 0]);
    if (!p) return reply.code(404).send({ ok: false, error: 'No existe ese proveedor' });
    const LLEGADA = ['', 'lector', 'correo', 'portal', 'papel', 'otro'];
    const iban = limpiaIban(b.iban);
    if (iban && !ibanValido(iban)) return reply.code(400).send({ ok: false, error: 'El IBAN no es correcto' });
    const llegada = LLEGADA.includes(b.llegada) ? b.llegada : '';
    await q('UPDATE proveedores SET canal=$3, llegada=$4, datos_extra = datos_extra || $5::jsonb WHERE tenant_id=$1 AND id=$2',
      [t, p.id, String(b.canal || '').trim().slice(0, 120), llegada, JSON.stringify({ nota_app: String(b.nota || '').trim().slice(0, 1000), correo_albaranes: String(b.correo_albaranes || '').trim().toLowerCase().slice(0, 160), ...(b.iban !== undefined ? { iban_app: iban } : {}) })]);
    await auditar(t, req.user.id, 'proveedor_cambio', { proveedor: p.nombre });
    return { ok: true };
  });

  // ---------- Albaranes ----------
  app.get('/api/compras/albaranes', ver, async req => {
    const t = req.tenant.id, x = req.query || {};
    const cond = ['a.tenant_id=$1', 'a.baja_en IS NULL'], par = [t];
    const add = (sql, v) => { par.push(v); cond.push(sql.replace('?', '$' + par.length)); };
    if (Number(x.prov)) add('a.proveedor_id = ?', Number(x.prov));
    if (DIA.test(String(x.desde || ''))) add('a.fecha >= ?', x.desde);
    if (DIA.test(String(x.hasta || ''))) add('a.fecha <= ?', x.hasta);
    if (x.pendiente === '1') cond.push("a.estado='pendiente'");
    if (x.lector === '1') cond.push("a.origen='lector'");
    if (x.auto === '1') { add('a.fecha >= ?', menosDias(7)); cond.push("EXISTS (SELECT 1 FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND l.ot_auto IN ('referencia','matricula') AND l.ot_puesta_por IS NULL)"); }
    // sin OT: piezas sin OT o con una OT que no existe en la app (de los últimos días de Ajustes → Compras)
    if (x.sinot === '1') { add('a.fecha >= ?', menosDias(configCompras(req.tenant).diasSinOT)); cond.push("EXISTS (SELECT 1 FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND NOT l.comentario AND l.importe_cent > 0 AND l.ot_id IS NULL AND NOT l.stock)"); }
    const qs = String(x.q || '').trim().toUpperCase();
    if (qs) { par.push(qs); const k = '$' + par.length; cond.push(`(a.ref_proveedor LIKE '%'||${k}||'%' OR a.numero LIKE '%'||${k}||'%' OR EXISTS (SELECT 1 FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND (l.referencia LIKE '%'||${k}||'%' OR l.descripcion LIKE '%'||${k}||'%' OR l.ot_ref LIKE '%'||${k}||'%')))`); }
    if (!x.desde && !x.hasta && !qs && x.sinot !== '1' && x.pendiente !== '1' && x.lector !== '1' && x.auto !== '1') add('a.fecha >= ?', menosDias(60));
    const rs = await all(`SELECT a.id, a.numero, a.ref_proveedor, a.fecha, a.estado, a.base_cent, a.total_cent, a.factura_id, a.origen, a.leido_en, p.id AS proveedor_id, p.nombre AS proveedor,
        (SELECT count(*) FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND NOT l.comentario)::int AS lineas,
        (SELECT count(*) FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND NOT l.comentario AND l.importe_cent > 0 AND l.ot_id IS NULL AND NOT l.stock)::int AS sin_ot,
        (SELECT string_agg(DISTINCT l.ot_ref, ', ') FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND l.ot_ref <> '') AS ots
      FROM albaranes_proveedor a LEFT JOIN proveedores p ON p.id=a.proveedor_id WHERE ${cond.join(' AND ')} ORDER BY a.fecha DESC, a.id DESC LIMIT 300`, par);
    return { ok: true, albaranes: rs.map(a => ({ id: a.id, numero: a.numero, ref: a.ref_proveedor, fecha: diaTxt(a.fecha), estado: a.estado, base: e(a.base_cent), total: e(a.total_cent), facturado: !!a.factura_id || a.estado === 'facturado', proveedor: a.proveedor, proveedorId: a.proveedor_id, lineas: a.lineas, sinOT: a.sin_ot, ots: a.ots || '', lector: a.origen === 'lector', leido: !!a.leido_en })) };
  });

  app.get('/api/compras/albaranes/:id', ver, async (req, reply) => {
    const t = req.tenant.id;
    const a = await one(`SELECT a.*, p.nombre AS proveedor, f.numero AS factura_numero, f.ref_proveedor AS factura_ref FROM albaranes_proveedor a LEFT JOIN proveedores p ON p.id=a.proveedor_id
      LEFT JOIN facturas_proveedor f ON f.id=a.factura_id WHERE a.tenant_id=$1 AND a.id=$2`, [t, Number(req.params.id) || 0]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    const ls = await all(`SELECT l.*, o.numero AS ot_numero, o.serie AS ot_serie, o.origen_id AS ot_gemicar, u.nombre AS puesta_por FROM albaranes_proveedor_lineas l
      LEFT JOIN ots o ON o.id=l.ot_id LEFT JOIN users u ON u.id=l.ot_puesta_por WHERE l.albaran_id=$1 AND l.baja_en IS NULL ORDER BY l.id`, [a.id]);
    // OT sugeridas (varias posibles): número y coche
    const sug = [...new Set(ls.flatMap(l => l.ot_sugeridas || []))];
    const otsSug = new Map(sug.length ? (await all(`SELECT o.id, o.serie, o.numero, v.matricula FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id WHERE o.tenant_id=$1 AND o.id = ANY($2)`, [t, sug]))
      .map(o => [o.id, { ot: (o.serie !== 'A' ? o.serie + '-' : '') + o.numero, mat: o.matricula || '' }]) : []);
    const x = a.datos_extra || {};
    return { ok: true, puede: tiene(req.user.permisos, 'compras.gestionar'),
      albaran: { id: a.id, editable: a.origen === 'lector' && !a.factura_id && a.estado !== 'facturado', observaciones: a.observaciones || '', foto: x.foto || null, fuente: x.fuente || '', numero: a.numero, ref: a.ref_proveedor, fecha: diaTxt(a.fecha), estado: a.estado, proveedor: a.proveedor, proveedorId: a.proveedor_id, base: e(a.base_cent), iva: e(a.iva_cent), retencion: e(a.retencion_cent), total: e(a.total_cent), observaciones: a.observaciones, lector: a.origen === 'lector', leido: !!a.leido_en, unido: !!a.unido_en, pedido: x.pedido || '', matricula: x.matricula || '', pedidoPor: x.pedido_por || '', factura: a.factura_id ? { id: a.factura_id, numero: a.factura_numero, ref: a.factura_ref } : null },
      lineas: ls.map(l => ({ id: l.id, referencia: l.referencia, descripcion: l.descripcion, unidades: Number(l.unidades), precio: Number(l.precio), dto: Number(l.dto_pct), iva: Number(l.iva_pct), importe: e(l.importe_cent), comentario: l.comentario,
        ot: l.ot_id ? (l.ot_serie && l.ot_serie !== 'A' ? l.ot_serie + '-' : '') + l.ot_numero : (l.ot_ref || ''), otId: l.ot_gemicar || null, otApp: !!l.ot_puesta_por, puestaPor: l.puesta_por || '', otNoEncontrada: !!(l.ot_ref && !l.ot_id), auto: l.ot_puesta_por ? '' : l.ot_auto, stock: l.stock,
        sugeridas: l.ot_id ? [] : (l.ot_sugeridas || []).map(id => otsSug.get(id)).filter(Boolean) })) };
  });

  // 09/12/2026 (José): modificar un albarán de proveedor que no viene de GemiCar (leído del correo, escaneado o a mano).
  // Los de GemiCar no: la importación los volvería a dejar como allí. Facturados tampoco: descuadraría la factura.
  app.put('/api/compras/albaranes/:id(^\\d+$)', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const a = await one('SELECT * FROM albaranes_proveedor WHERE tenant_id=$1 AND id=$2 AND baja_en IS NULL', [t, Number(req.params.id)]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    if (a.origen !== 'lector') return reply.code(409).send({ ok: false, error: 'Este albarán viene de GemiCar: se cambia allí' });
    if (a.factura_id || a.estado === 'facturado') return reply.code(409).send({ ok: false, error: 'Ya está en una factura del proveedor: no se puede cambiar' });
    const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
    const ls = (Array.isArray(b.lineas) ? b.lineas : []).slice(0, 300).map(l => {
      const uds = num(l.unidades), precio = num(l.precio), dto = Math.min(100, Math.max(0, num(l.dto)));
      return { id: Number(l.id) || null, referencia: String(l.referencia || '').toUpperCase().trim().slice(0, 60), descripcion: String(l.descripcion || '').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 300),
        comentario: !!l.comentario, unidades: uds, precio, dto, iva: l.iva == null || l.iva === '' ? 21 : num(l.iva), importe: Math.round(uds * precio * (1 - dto / 100) * 100) };
    }).filter(l => l.referencia || l.descripcion);
    if (!ls.length) return reply.code(400).send({ ok: false, error: 'Deja al menos una línea' });
    const ref = String(b.ref == null ? a.ref_proveedor : b.ref).trim().slice(0, 60);
    if (!ref) return reply.code(400).send({ ok: false, error: 'Falta el número del albarán' });
    const fecha = b.fecha == null ? a.fecha : DIA.test(String(b.fecha)) ? b.fecha : null;
    if (!fecha) return reply.code(400).send({ ok: false, error: 'Falta la fecha del albarán' });
    const base = ls.reduce((x, l) => x + (l.comentario ? 0 : l.importe), 0), iva = ls.reduce((x, l) => x + (l.comentario ? 0 : Math.round(l.importe * l.iva / 100)), 0);
    const ant = await all('SELECT id FROM albaranes_proveedor_lineas WHERE albaran_id=$1 AND baja_en IS NULL', [a.id]);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('UPDATE albaranes_proveedor SET ref_proveedor=$2, fecha=$3, observaciones=$4, base_cent=$5, iva_cent=$6, total_cent=$7, modificado_en=now() WHERE id=$1',
        [a.id, ref, fecha, String(b.observaciones == null ? a.observaciones : b.observaciones).slice(0, 2000), base, iva, base + iva - Number(a.retencion_cent || 0)]);
      const siguen = new Set();
      for (const [i, l] of ls.entries()) {
        const v = [l.referencia, l.descripcion, l.unidades, l.precio, l.dto, l.iva, l.comentario ? 0 : l.importe, l.comentario];
        // las líneas que ya estaban conservan su OT; las nuevas entran sin OT
        if (l.id && ant.some(x => x.id === l.id)) { siguen.add(l.id); await c.query('UPDATE albaranes_proveedor_lineas SET referencia=$3, descripcion=$4, unidades=$5, precio=$6, dto_pct=$7, iva_pct=$8, importe_cent=$9, comentario=$10 WHERE albaran_id=$1 AND id=$2', [a.id, l.id, ...v]); }
        else await c.query(`INSERT INTO albaranes_proveedor_lineas(tenant_id, origen, origen_id, albaran_id, referencia, descripcion, unidades, precio, dto_pct, iva_pct, importe_cent, comentario)
          VALUES ($1,'lector',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [t, a.id + ':e' + Date.now() + ':' + i, a.id, ...v]);
      }
      const fuera = ant.map(x => x.id).filter(id => !siguen.has(id));
      if (fuera.length) await c.query('UPDATE albaranes_proveedor_lineas SET baja_en=now() WHERE albaran_id=$1 AND id = ANY($2)', [a.id, fuera]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    await auditar(t, req.user.id, 'albaran_proveedor_modificado', { id: a.id, ref, lineas: ls.length, base: base / 100 });
    return { ok: true };
  });

  // Poner (o quitar) la OT de líneas de albarán desde la app. GemiCar no se toca.
  app.put('/api/compras/lineas/ot', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const ids = (Array.isArray(b.lineas) ? b.lineas : []).map(Number).filter(Boolean).slice(0, 500);
    if (!ids.length) return reply.code(400).send({ ok: false, error: 'Elige las líneas' });
    let otId = null, otTxt = '';
    const stock = !!b.stock;
    if (!stock && String(b.ot || '').trim()) {
      const id = await otPorRef({ query: (sql, v) => q(sql, v) }, t, String(b.ot).trim());
      const o = id ? await one('SELECT id, serie, numero FROM ots WHERE id=$1', [id]) : null;
      if (!o) return reply.code(400).send({ ok: false, error: 'No encuentro la OT ' + String(b.ot).trim() + ' (escribe el número, p. ej. 261460)' });
      otId = o.id; otTxt = (o.serie !== 'A' ? o.serie + '-' : '') + o.numero;
    }
    const r = await q(`UPDATE albaranes_proveedor_lineas SET ot_id=$3, stock=$5, ot_auto='', ot_sugeridas='{}', ot_puesta_por=$4, ot_puesta_en=now()
      WHERE tenant_id=$1 AND id = ANY($2) AND baja_en IS NULL RETURNING id`, [t, ids, otId, req.user.id, stock]);
    await auditar(t, req.user.id, 'albaran_ot', { lineas: r.rowCount, ot: stock ? 'almacén' : otTxt || '(quitada)' });
    return { ok: true, lineas: r.rowCount, ot: otTxt, stock };
  });

  // Buscar ya la OT de las piezas sin OT (también se hace sola al llegar los datos de GemiCar)
  app.post('/api/compras/auto', gest, async req => {
    const r = await autoOTTaller(req.tenant.id);
    if (r.asignadas) await auditar(req.tenant.id, req.user.id, 'compras_auto', r);
    return { ok: true, ...r };
  });

  // n8n → app: albarán leído del correo (Repuestos Miguel) y la OT elegida en su aviso
  const ingest = fn => async (req, reply) => {
    try { return await fn(req.tenant.id, req.body || {}); }
    catch (err) { if (err.code >= 400 && err.code < 500) return reply.code(err.code).send({ ok: false, error: err.message }); throw err; }
  };
  app.post('/api/ingest/compras/albaran', { preHandler: requiereApiKey }, ingest(recibirAlbaranLector));
  app.post('/api/ingest/compras/albaran/ot', { preHandler: requiereApiKey }, ingest(otAlbaranLector));

  // OT para elegir al poner la OT a un albarán: las abiertas y las de los últimos 60 días, con el coche
  app.get('/api/compras/ots', gest, async req => {
    const qs = String((req.query || {}).q || '').trim().toUpperCase().replace(/[\s-]/g, '');
    const rs = await all(`SELECT o.serie, o.numero, o.entrada, o.estado, v.matricula, m.nombre AS marca, v.modelo FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
      WHERE o.tenant_id=$1 AND (o.estado='abierta' OR o.entrada >= $2) AND ($3 = '' OR ($3 ~ '^[A-Z]*[0-9]+$' AND o.numero::text LIKE '%'||regexp_replace($3, '^[A-Z]+', '')||'%') OR v.matricula LIKE '%'||$3||'%' OR (o.serie||o.numero::text) LIKE '%'||$3||'%')
      ORDER BY (o.estado='abierta') DESC, o.entrada DESC NULLS LAST LIMIT 40`, [req.tenant.id, menosDias(60), qs]);
    return { ok: true, ots: rs.map(o => ({ ot: (o.serie !== 'A' ? o.serie + '-' : '') + o.numero, mat: o.matricula || '', vehiculo: [o.marca, o.modelo].filter(Boolean).join(' '), abierta: o.estado === 'abierta', entrada: diaTxt(o.entrada) })) };
  });

  // ---------- Facturas ----------
  app.get('/api/compras/facturas', ver, async req => {
    const t = req.tenant.id, x = req.query || {}, cfg = configCompras(req.tenant);
    if (x.descuadre === '1') {
      const rs = await facturasDescuadradas(t, cfg, 365);
      return { ok: true, facturas: rs.map(f => ({ id: f.id, numero: f.numero, ref: f.ref_proveedor, fecha: diaTxt(f.fecha), base: e(f.base_cent), proveedor: f.proveedor, albaranes: f.albaranes, baseAlbaranes: e(f.base_albaranes), diferencia: e(f.base_cent - f.base_albaranes) })) };
    }
    const cond = ['f.tenant_id=$1', 'f.baja_en IS NULL'], par = [t];
    const add = (sql, v) => { par.push(v); cond.push(sql.replace('?', '$' + par.length)); };
    if (Number(x.prov)) add('f.proveedor_id = ?', Number(x.prov));
    if (DIA.test(String(x.desde || ''))) add('f.fecha >= ?', x.desde); else add('f.fecha >= ?', menosDias(120));
    if (DIA.test(String(x.hasta || ''))) add('f.fecha <= ?', x.hasta);
    const rs = await all(`SELECT f.id, f.numero, f.ref_proveedor, f.fecha, f.base_cent, f.total_cent, p.nombre AS proveedor,
        (SELECT count(*) FROM albaranes_proveedor a WHERE a.factura_id=f.id)::int AS albaranes,
        (SELECT COALESCE(sum(a.base_cent),0) FROM albaranes_proveedor a WHERE a.factura_id=f.id)::bigint AS base_albaranes,
        (SELECT bool_and(pagado OR EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id)) FROM pagos_proveedor g WHERE g.factura_id=f.id AND g.baja_en IS NULL) AS pagada
      FROM facturas_proveedor f LEFT JOIN proveedores p ON p.id=f.proveedor_id WHERE ${cond.join(' AND ')} ORDER BY f.fecha DESC, f.id DESC LIMIT 300`, par);
    const tol = Math.round(Number(cfg.toleranciaCuadre || 0) * 100);
    return { ok: true, facturas: rs.map(f => ({ id: f.id, numero: f.numero, ref: f.ref_proveedor, fecha: diaTxt(f.fecha), base: e(f.base_cent), total: e(f.total_cent), proveedor: f.proveedor, albaranes: f.albaranes,
      baseAlbaranes: e(f.base_albaranes), descuadre: f.albaranes > 0 && Math.abs(Number(f.base_cent) - Number(f.base_albaranes)) > tol, pagada: f.pagada })) };
  });

  app.get('/api/compras/facturas/:id', ver, async (req, reply) => {
    const t = req.tenant.id;
    const f = await one('SELECT f.*, p.nombre AS proveedor FROM facturas_proveedor f LEFT JOIN proveedores p ON p.id=f.proveedor_id WHERE f.tenant_id=$1 AND f.id=$2', [t, Number(req.params.id) || 0]);
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe esa factura' });
    const albs = await all('SELECT id, numero, ref_proveedor, fecha, base_cent, total_cent FROM albaranes_proveedor WHERE tenant_id=$1 AND factura_id=$2 ORDER BY fecha, id', [t, f.id]);
    const pagos = await all('SELECT numero, vencimiento, importe_cent, pagado OR EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) AS pagado, pagado_en FROM pagos_proveedor g WHERE tenant_id=$1 AND factura_id=$2 AND baja_en IS NULL ORDER BY vencimiento', [t, f.id]);
    const sinAlb = await one('SELECT count(*)::int AS n, COALESCE(sum(importe_cent),0)::bigint AS importe FROM facturas_proveedor_lineas WHERE factura_id=$1 AND baja_en IS NULL AND albaran_id IS NULL', [f.id]);
    const baseAlb = albs.reduce((s, a) => s + Number(a.base_cent), 0);
    return { ok: true, factura: { id: f.id, numero: f.numero, ref: f.ref_proveedor, fecha: diaTxt(f.fecha), proveedor: f.proveedor, proveedorId: f.proveedor_id, base: e(f.base_cent), iva: e(f.iva_cent), retencion: e(f.retencion_cent), total: e(f.total_cent), contabilizada: diaTxt(f.contabilizada_en) },
      albaranes: albs.map(a => ({ id: a.id, numero: a.numero, ref: a.ref_proveedor, fecha: diaTxt(a.fecha), base: e(a.base_cent), total: e(a.total_cent) })),
      cuadre: { baseAlbaranes: e(baseAlb), diferencia: e(Number(f.base_cent) - baseAlb), lineasSinAlbaran: sinAlb.n, importeSinAlbaran: e(sinAlb.importe) },
      pagos: pagos.map(x => ({ numero: x.numero, vencimiento: diaTxt(x.vencimiento), importe: e(x.importe_cent), pagado: x.pagado, pagadoEn: diaTxt(x.pagado_en) })) };
  });

  // ---------- Vencimientos ----------
  app.get('/api/compras/vencimientos', ver, async req => {
    const rs = await all(`SELECT g.id, g.numero, g.vencimiento, g.importe_cent, p.nombre AS proveedor, p.id AS proveedor_id, f.id AS factura_id, f.ref_proveedor AS factura_ref
      FROM pagos_proveedor g LEFT JOIN proveedores p ON p.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
      WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) ORDER BY g.vencimiento NULLS LAST LIMIT 300`, [req.tenant.id]);
    return { ok: true, hoy: hoy(), vencimientos: rs.map(x => ({ id: x.id, numero: x.numero, vencimiento: diaTxt(x.vencimiento), importe: e(x.importe_cent), proveedor: x.proveedor, proveedorId: x.proveedor_id, facturaId: x.factura_id, factura: x.factura_ref })) };
  });

  // ---------- Costes (solo administración) ----------
  app.get('/api/compras/coste-ot/:ot', costes, async (req, reply) => {
    const r = await costeOT(req.tenant, req.params.ot);
    if (!r.encontrada) return reply.code(404).send({ ok: false, error: 'Esta OT todavía no está importada en la app' });
    return { ok: true, ...r };
  });

  // OT de los últimos días con su coste y margen: las de margen más bajo y las que tienen piezas compradas sin cobrar
  app.get('/api/compras/margenes', costes, async req => {
    const t = req.tenant.id, dias = Math.min(365, Math.max(7, Number((req.query || {}).dias) || 60));
    const rs = await all(`SELECT o.id, o.origen_id, o.serie, o.numero, o.entrada, o.estado, v.matricula,
        (SELECT COALESCE(sum(l.importe_cent),0) FROM albaranes_proveedor_lineas l WHERE l.ot_id=o.id AND l.baja_en IS NULL AND NOT l.comentario)::bigint AS compras,
        (SELECT COALESCE(round(sum(l.unidades * l.precio_cent * (1 - l.dto_pct / 100))),0) FROM ot_lineas l WHERE l.ot_id=o.id AND l.baja_en IS NULL AND l.tipo <> 'mano_obra')::bigint AS venta_mat,
        (SELECT COALESCE(round(sum(l.unidades * l.precio_cent * (1 - l.dto_pct / 100))),0) FROM ot_lineas l WHERE l.ot_id=o.id AND l.baja_en IS NULL AND l.tipo = 'mano_obra')::bigint AS venta_mo
      FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id WHERE o.tenant_id=$1 AND o.entrada >= $2`, [t, menosDias(dias)]);
    const lista = rs.filter(o => Number(o.compras) > 0).map(o => {
      const vm = Number(o.venta_mat), c = Number(o.compras);
      return { ot: (o.serie !== 'A' ? o.serie + '-' : '') + o.numero, otId: o.origen_id, mat: o.matricula || '', entrada: diaTxt(o.entrada), estado: o.estado, compras: e(c), ventaMaterial: e(vm), ventaMO: e(o.venta_mo),
        margenPiezas: e(vm - c), margenPiezasPct: vm ? Math.round((vm - c) / vm * 1000) / 10 : null };
    }).sort((a, b) => (a.margenPiezasPct ?? -999) - (b.margenPiezasPct ?? -999));
    const tot = lista.reduce((s, x) => ({ compras: s.compras + x.compras, venta: s.venta + x.ventaMaterial }), { compras: 0, venta: 0 });
    return { ok: true, dias, ots: lista.slice(0, 150), total: { ots: lista.length, compras: Math.round(tot.compras * 100) / 100, ventaMaterial: Math.round(tot.venta * 100) / 100, margenPct: tot.venta ? Math.round((tot.venta - tot.compras) / tot.venta * 1000) / 10 : null },
      negativas: lista.filter(x => x.margenPiezas < 0).length };
  });
}
