// Tarifas de fabricantes de recambio (fase 1, 27/11/2026, migración 104). Diseño: DISENO_TARIFAS_PROVEEDORES.md (25/11/2026).
// · Carga: uno o varios CSV/Excel de Docnet (Grupo Miguel) de un mismo fabricante → borrador con vista previa (nuevas, suben,
//   bajan, se dan de baja, errores) → aplicar en una transacción. Si algo falla, la tarifa anterior sigue igual.
// · Una referencia que desaparece se da de baja (no se borra). Cada cambio de neto o PVP queda en tarifa_cambios.
// · PVP al cliente según reglas_precio (la más concreta manda). Decisiones de José (25/11/2026):
//     neumáticos (familia NEC999) = neto + 10 €; netos de baterías Yuasa = neto / 0,57 (como el 43 % del resto).
// · Neto y margen solo con compras.costes. Carga y reglas con materiales.gestionar; consulta con materiales.ver.
// El buscador del presupuesto (fase 2), el control de albaranes (fase 3) y el resto de fabricantes (fase 4) van aparte.
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { PERFIL_DOCNET, leerTarifa, unirArchivos, pvpCliente, textoRegla, busqueda } from './tarifas-lector.js';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const dia = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
const n4 = v => v == null ? null : Math.round(Number(v) * 10000) / 10000;
const like = s => '%' + String(s).replace(/[%_\\]/g, m => '\\' + m) + '%';
const TIPOS = ['pvp_tarifa', 'margen_sobre_neto', 'neto_mas_fijo', 'pvp_desde_dto'];

// Proveedor de tarifas por defecto (Docnet) y reglas de partida, la primera vez
export async function proveedoresDe(c, t) {
  let r = (await c.query('SELECT * FROM tarifa_proveedores WHERE tenant_id=$1 ORDER BY id', [t])).rows;
  if (r.length) return r;
  const miguel = (await c.query(`SELECT id FROM proveedores WHERE tenant_id=$1 AND nombre ILIKE '%MIGUEL%' ORDER BY id LIMIT 1`, [t])).rows[0];
  await c.query(`INSERT INTO tarifa_proveedores(tenant_id, clave, nombre, proveedor_id, perfil, cero_es_neto) VALUES ($1,'docnet','Docnet (Grupo Miguel)',$2,$3,true) ON CONFLICT DO NOTHING`,
    [t, miguel ? miguel.id : null, JSON.stringify(PERFIL_DOCNET)]);
  if (!(await c.query('SELECT 1 FROM reglas_precio WHERE tenant_id=$1 LIMIT 1', [t])).rows[0]) {
    await c.query(`INSERT INTO reglas_precio(tenant_id, familia, tipo, valor, nota) VALUES ($1,'NEC999','neto_mas_fijo',10,'Neumáticos: neto + 10 € por neumático. Montaje, válvula, equilibrado y NFU van aparte.')`, [t]);
    await c.query(`INSERT INTO reglas_precio(tenant_id, fabricante, solo_netos, tipo, valor, nota) VALUES ($1,'YUASA',true,'pvp_desde_dto',43,'Netos de baterías Yuasa: igual que el resto de la familia (43 % de dto.), PVP = neto / 0,57.')`, [t]);
  }
  return (await c.query('SELECT * FROM tarifa_proveedores WHERE tenant_id=$1 ORDER BY id', [t])).rows;
}
export async function reglasDe(c, t) {
  return (await c.query('SELECT * FROM reglas_precio WHERE tenant_id=$1 ORDER BY id', [t])).rows.map(reglaIn);
}
const reglaIn = r => ({ id: r.id, tprovId: r.tprov_id, fabricante: r.fabricante, familia: r.familia, soloNetos: r.solo_netos, tipo: r.tipo, valor: Number(r.valor),
  redondeo: r.redondeo, nota: r.nota, activa: r.activa });
const reglaOut = r => ({ ...r, texto: textoRegla(r) });

// Línea de la tabla → salida (neto, descuentos y margen solo con compras.costes)
function lineaOut(l, reglas, costes) {
  const x = { id: Number(l.id), tprovId: l.tprov_id, fabricante: l.fabricante, referencia: l.referencia, refFabricante: l.ref_fabricante, descripcion: l.descripcion,
    familia: l.familia, familiaNombre: l.familia_nombre, pvpTarifa: n4(l.pvp), esNeto: l.es_neto, datos: l.datos || {}, activa: l.activa, alta: dia(l.alta), baja: dia(l.baja) };
  const p = pvpCliente({ tprovId: l.tprov_id, fabricante: l.fabricante, familia: l.familia, esNeto: l.es_neto, neto: l.neto, pvp: l.pvp }, reglas);
  x.pvp = p.pvp; x.regla = p.regla ? textoRegla(p.regla) : (l.es_neto ? 'sin regla: precio a neto' : 'PVP de la tarifa');
  if (costes) {
    x.neto = n4(l.neto); x.dto = Number(l.dto_total);
    x.margen = p.pvp ? Math.round((p.pvp - Number(l.neto)) / p.pvp * 1000) / 10 : null;
  }
  if (l.proveedor) x.proveedor = l.proveedor;
  return x;
}

// Compara lo leído con lo que hay del mismo proveedor y fabricante
async function compararCon(c, t, tprovId, fabricante, lineas) {
  const ex = (await c.query('SELECT referencia, neto, pvp, activa FROM tarifa_lineas WHERE tenant_id=$1 AND tprov_id=$2 AND fabricante=$3', [t, tprovId, fabricante])).rows;
  const porRef = new Map(ex.map(x => [x.referencia, x]));
  const nuevas = [], suben = [], bajan = [], iguales = [];
  const vistas = new Set();
  for (const l of lineas) {
    vistas.add(l.referencia);
    const a = porRef.get(l.referencia);
    if (!a || !a.activa) { nuevas.push({ referencia: l.referencia, descripcion: l.descripcion, neto: l.neto, reactivada: !!a }); continue; }
    const antes = Number(a.neto), pct = antes > 0 ? Math.round((l.neto - antes) / antes * 1000) / 10 : null;
    if (Math.abs(l.neto - antes) < 0.00005 && Math.abs(l.pvp - Number(a.pvp)) < 0.00005) iguales.push(l.referencia);
    else (l.neto >= antes ? suben : bajan).push({ referencia: l.referencia, descripcion: l.descripcion, antes: n4(antes), ahora: l.neto, pct });
  }
  const bajas = ex.filter(x => x.activa && !vistas.has(x.referencia)).map(x => ({ referencia: x.referencia, neto: n4(x.neto) }));
  const media = a => a.length ? Math.round(a.reduce((s, x) => s + (x.pct || 0), 0) / a.length * 10) / 10 : 0;
  suben.sort((a, b) => (b.pct || 0) - (a.pct || 0)); bajan.sort((a, b) => (a.pct || 0) - (b.pct || 0));
  return { nuevas, suben, bajan, bajas, iguales: iguales.length, mediaSuben: media(suben), mediaBajan: media(bajan), primera: !ex.length };
}
function resumenDe(cmp, u) {
  return { lineas: u.lineas.length, leidas: u.leidas, repetidas: u.repetidas, nuevas: cmp.nuevas.length, suben: cmp.suben.length, bajan: cmp.bajan.length, iguales: cmp.iguales,
    bajas: cmp.bajas.length, errores: u.errores.length, avisos: u.avisos.length, mediaSuben: cmp.mediaSuben, mediaBajan: cmp.mediaBajan, primera: cmp.primera,
    netos: u.lineas.filter(l => l.esNeto).length, medidas: u.lineas.filter(l => l.datos && l.datos.medida).length,
    neumaticos: u.lineas.filter(l => /^NEC/.test(l.familia)).length };
}
const muestras = (cmp, u) => ({ nuevas: cmp.nuevas.slice(0, 40), suben: cmp.suben.slice(0, 40), bajan: cmp.bajan.slice(0, 40), bajas: cmp.bajas.slice(0, 40),
  errores: u.errores.slice(0, 60), avisos: u.avisos.slice(0, 60) });

function tarifaOut(x) {
  return { id: Number(x.id), tprovId: x.tprov_id, fabricante: x.fabricante, fecha: dia(x.fecha), archivos: x.archivos || [], lineas: x.lineas, estado: x.estado,
    resumen: x.resumen || {}, cargadaPor: x.usuario || '', creada: x.creado_en, aplicada: x.aplicada_en };
}

export function registrarTarifasProveedor(app) {
  const ver = { preHandler: requiere('materiales.ver') };
  const gest = { preHandler: requiere('materiales.gestionar') };
  const costes = req => tiene(req.user.permisos, 'compras.costes');

  // Resumen: proveedores, fabricantes cargados (fecha de la última carga), borradores y reglas
  app.get('/api/materiales/tprov', ver, async req => {
    const t = req.tenant.id;
    const provs = await proveedoresDe(pool, t);
    const fabs = await all(`SELECT l.tprov_id, l.fabricante, count(*) FILTER (WHERE l.activa)::int AS activas, count(*) FILTER (WHERE NOT l.activa)::int AS bajas,
        (SELECT row_to_json(x) FROM (SELECT id, fecha, aplicada_en, lineas FROM tarifas WHERE tenant_id=$1 AND tprov_id=l.tprov_id AND fabricante=l.fabricante AND estado='activa' ORDER BY aplicada_en DESC LIMIT 1) x) AS ultima
      FROM tarifa_lineas l WHERE l.tenant_id=$1 GROUP BY l.tprov_id, l.fabricante ORDER BY l.fabricante`, [t]);
    const borr = await all(`SELECT x.*, u.nombre AS usuario FROM tarifas x LEFT JOIN users u ON u.id=x.cargada_por WHERE x.tenant_id=$1 AND x.estado='borrador' ORDER BY x.creado_en DESC`, [t]);
    const hist = await all(`SELECT x.*, u.nombre AS usuario FROM tarifas x LEFT JOIN users u ON u.id=x.cargada_por WHERE x.tenant_id=$1 AND x.estado IN ('activa','sustituida') ORDER BY x.aplicada_en DESC LIMIT 30`, [t]);
    return { ok: true, puede: { gestionar: tiene(req.user.permisos, 'materiales.gestionar'), costes: costes(req) },
      proveedores: provs.map(p => ({ id: p.id, clave: p.clave, nombre: p.nombre, ceroEsNeto: p.cero_es_neto })),
      fabricantes: fabs.map(f => ({ tprovId: f.tprov_id, fabricante: f.fabricante, activas: f.activas, bajas: f.bajas,
        ultima: f.ultima ? { id: Number(f.ultima.id), fecha: dia(f.ultima.fecha), aplicada: f.ultima.aplicada_en } : null })),
      borradores: borr.map(tarifaOut), historial: hist.map(tarifaOut), reglas: (await reglasDe(pool, t)).map(reglaOut) };
  });

  // Subir y leer: crea el borrador con la vista previa. Body: { tprovId, fecha, archivos: [{ nombre, datos (base64) }] }
  app.post('/api/materiales/tprov/previa', { preHandler: requiere('materiales.gestionar'), bodyLimit: 60 * 1024 * 1024 }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const provs = await proveedoresDe(pool, t);
    const prov = provs.find(p => p.id === +b.tprovId) || provs[0];
    const arch = Array.isArray(b.archivos) ? b.archivos.slice(0, 40) : [];
    if (!arch.length) return reply.code(400).send({ ok: false, error: 'Elige el archivo de la tarifa' });
    const fecha = DIA.test(b.fecha || '') ? b.fecha : hoy();
    let u;
    try {
      const leidos = arch.map(a => leerTarifa(String(a.nombre || 'tarifa').slice(0, 120), Buffer.from(String(a.datos || '').replace(/^data:[^,]*,/, ''), 'base64'),
        { perfil: Object.keys(prov.perfil || {}).length ? prov.perfil : PERFIL_DOCNET, ceroEsNeto: prov.cero_es_neto }));
      u = unirArchivos(leidos);
    } catch (e) { return reply.code(400).send({ ok: false, error: e.message }); }
    if (!u.fabricante) return reply.code(400).send({ ok: false, error: 'No reconozco el fabricante: las referencias no llevan el prefijo de 5 letras' });
    if (!u.lineas.length) return reply.code(400).send({ ok: false, error: 'El archivo no trae ninguna línea válida' + (u.errores.length ? ' (' + u.errores.length + ' con errores)' : '') });
    const cmp = await compararCon(pool, t, prov.id, u.fabricante, u.lineas);
    const resumen = resumenDe(cmp, u);
    // un borrador por proveedor y fabricante: el nuevo sustituye al anterior sin aplicar
    await q(`UPDATE tarifas SET estado='descartada', datos=NULL WHERE tenant_id=$1 AND tprov_id=$2 AND fabricante=$3 AND estado='borrador'`, [t, prov.id, u.fabricante]);
    const x = await one(`INSERT INTO tarifas(tenant_id, tprov_id, fabricante, fecha, archivos, lineas, estado, resumen, datos, cargada_por)
      VALUES ($1,$2,$3,$4,$5,$6,'borrador',$7,$8,$9) RETURNING id`,
      [t, prov.id, u.fabricante, fecha, arch.map(a => String(a.nombre || '').slice(0, 120)), u.lineas.length, JSON.stringify(resumen),
        JSON.stringify({ lineas: u.lineas, errores: u.errores, avisos: u.avisos, leidas: u.leidas, repetidas: u.repetidas }), req.user.id]);
    await auditar(t, req.user.id, 'tarifa_previa', { id: x.id, fabricante: u.fabricante, lineas: u.lineas.length });
    return { ok: true, id: Number(x.id), fabricante: u.fabricante, proveedor: prov.nombre, fecha, resumen, muestras: muestras(cmp, u) };
  });

  // Vista previa de un borrador (vuelve a comparar con lo que hay ahora)
  app.get('/api/materiales/tprov/tarifas/:id(^\\d+$)', ver, async (req, reply) => {
    const t = req.tenant.id;
    const x = await one('SELECT x.*, p.nombre AS proveedor FROM tarifas x JOIN tarifa_proveedores p ON p.id=x.tprov_id WHERE x.tenant_id=$1 AND x.id=$2', [t, req.params.id]);
    if (!x) return reply.code(404).send({ ok: false, error: 'No existe esa tarifa' });
    if (x.estado !== 'borrador' || !x.datos) return { ok: true, tarifa: tarifaOut(x), proveedor: x.proveedor };
    const u = { ...x.datos, lineas: x.datos.lineas || [] };
    const cmp = await compararCon(pool, t, x.tprov_id, x.fabricante, u.lineas);
    return { ok: true, id: Number(x.id), fabricante: x.fabricante, proveedor: x.proveedor, fecha: dia(x.fecha), tarifa: tarifaOut(x), resumen: resumenDe(cmp, u), muestras: muestras(cmp, u) };
  });

  // Aplicar el borrador: alta y cambios de líneas, bajas de las que ya no vienen, historial y aviso
  app.post('/api/materiales/tprov/tarifas/:id(^\\d+$)/aplicar', gest, async (req, reply) => {
    const t = req.tenant.id;
    const c = await pool.connect();
    let x, resumen;
    try {
      await c.query('BEGIN');
      x = (await c.query(`SELECT * FROM tarifas WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [t, req.params.id])).rows[0];
      if (!x) { await c.query('ROLLBACK'); return reply.code(404).send({ ok: false, error: 'No existe esa tarifa' }); }
      if (x.estado !== 'borrador' || !x.datos) { await c.query('ROLLBACK'); return reply.code(409).send({ ok: false, error: 'Esta tarifa ya se aplicó o se descartó' }); }
      const u = { ...x.datos, lineas: x.datos.lineas || [] };
      const cmp = await compararCon(c, t, x.tprov_id, x.fabricante, u.lineas);
      resumen = resumenDe(cmp, u);
      const fecha = dia(x.fecha);
      const js = JSON.stringify(u.lineas.map(l => ({ ...l, datos: l.datos || {} })));
      const rec = `jsonb_to_recordset($2::jsonb) AS y(referencia text, "refFabricante" text, "refBusqueda" text, descripcion text, familia text, "familiaNombre" text,
          pvp numeric, dto1 numeric, dto2 numeric, dto3 numeric, "dtoTotal" numeric, neto numeric, "esNeto" boolean, datos jsonb)`;
      // historial de cambios de precio (antes de cambiarlos)
      await c.query(`INSERT INTO tarifa_cambios(tenant_id, linea_id, tarifa_id, fecha, neto_antes, neto_ahora, pvp_antes, pvp_ahora)
        SELECT $1, l.id, $3, $4, l.neto, y.neto, l.pvp, y.pvp FROM ${rec}
        JOIN tarifa_lineas l ON l.tenant_id=$1 AND l.tprov_id=$5 AND l.referencia=y.referencia
        WHERE l.activa AND (abs(l.neto - y.neto) >= 0.00005 OR abs(l.pvp - y.pvp) >= 0.00005)`, [t, js, x.id, fecha, x.tprov_id]);
      await c.query(`INSERT INTO tarifa_lineas(tenant_id, tprov_id, tarifa_id, fabricante, referencia, ref_fabricante, ref_busqueda, descripcion, familia, familia_nombre,
          pvp, dto1, dto2, dto3, dto_total, neto, es_neto, datos, activa, alta, baja, actualizado_en)
        SELECT $1, $5, $3, $6, y.referencia, y."refFabricante", y."refBusqueda", y.descripcion, y.familia, y."familiaNombre", y.pvp, y.dto1, y.dto2, y.dto3, y."dtoTotal", y.neto, y."esNeto",
          COALESCE(y.datos, '{}'), true, $4, NULL, now() FROM ${rec}
        ON CONFLICT (tenant_id, tprov_id, referencia) DO UPDATE SET tarifa_id=EXCLUDED.tarifa_id, fabricante=EXCLUDED.fabricante, ref_fabricante=EXCLUDED.ref_fabricante,
          ref_busqueda=EXCLUDED.ref_busqueda, descripcion=EXCLUDED.descripcion, familia=EXCLUDED.familia, familia_nombre=EXCLUDED.familia_nombre, pvp=EXCLUDED.pvp,
          dto1=EXCLUDED.dto1, dto2=EXCLUDED.dto2, dto3=EXCLUDED.dto3, dto_total=EXCLUDED.dto_total, neto=EXCLUDED.neto, es_neto=EXCLUDED.es_neto, datos=EXCLUDED.datos,
          activa=true, alta=CASE WHEN tarifa_lineas.activa THEN tarifa_lineas.alta ELSE EXCLUDED.alta END, baja=NULL, actualizado_en=now()`, [t, js, x.id, fecha, x.tprov_id, x.fabricante]);
      // las que ya no vienen se dan de baja (no se borran)
      await c.query(`UPDATE tarifa_lineas SET activa=false, baja=$4, actualizado_en=now() WHERE tenant_id=$1 AND tprov_id=$2 AND fabricante=$3 AND activa AND tarifa_id IS DISTINCT FROM $5`,
        [t, x.tprov_id, x.fabricante, fecha, x.id]);
      await c.query(`UPDATE tarifas SET estado='sustituida' WHERE tenant_id=$1 AND tprov_id=$2 AND fabricante=$3 AND estado='activa'`, [t, x.tprov_id, x.fabricante]);
      await c.query(`UPDATE tarifas SET estado='activa', datos=NULL, resumen=$3, aplicada_en=now() WHERE id=$2 AND tenant_id=$1`, [t, x.id, JSON.stringify(resumen)]);
      const partes = [];
      if (resumen.primera) partes.push(resumen.lineas + ' referencias (primera carga)');
      else {
        if (resumen.suben) partes.push(resumen.suben + ' suben (media +' + resumen.mediaSuben.toLocaleString('es-ES') + ' %)');
        if (resumen.bajan) partes.push(resumen.bajan + ' bajan (media ' + resumen.mediaBajan.toLocaleString('es-ES') + ' %)');
        if (resumen.nuevas) partes.push(resumen.nuevas + ' nuevas');
        if (resumen.bajas) partes.push(resumen.bajas + ' de baja');
        if (!partes.length) partes.push('sin cambios de precio');
      }
      await c.query(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'recambios','normal',$2,$3,'','Tarifas',$4,'[]','pendiente')`,
        [t, 'Tarifa ' + x.fabricante + ' cargada: ' + partes.join(', '), 'Tarifa de ' + x.fabricante + ' del ' + fecha.split('-').reverse().join('/') + ' (' + (x.archivos || []).join(', ') + '). Míralo en Materiales → 📥 Tarifas de proveedor.', 'tarifa:' + x.id]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    await auditar(t, req.user.id, 'tarifa_aplicar', { id: Number(x.id), fabricante: x.fabricante, ...resumen });
    return { ok: true, fabricante: x.fabricante, resumen };
  });

  app.post('/api/materiales/tprov/tarifas/:id(^\\d+$)/descartar', gest, async (req, reply) => {
    const r = await q(`UPDATE tarifas SET estado='descartada', datos=NULL WHERE tenant_id=$1 AND id=$2 AND estado='borrador'`, [req.tenant.id, req.params.id]);
    if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No hay ningún borrador con ese número' });
    await auditar(req.tenant.id, req.user.id, 'tarifa_descartar', { id: +req.params.id });
    return { ok: true };
  });

  // Consulta de líneas con el PVP al cliente. q: referencia (con o sin prefijo, espacios…) o texto; fabricante; bajas=1
  app.get('/api/materiales/tprov/lineas', ver, async req => {
    const t = req.tenant.id, qs = req.query || {};
    const txt = String(qs.q || '').trim(), fab = String(qs.fabricante || '').toUpperCase();
    if (txt.length < 2 && !fab) return { ok: true, lineas: [], total: 0 };
    const cond = ['l.tenant_id=$1'], par = [t];
    if (qs.bajas !== '1') cond.push('l.activa');
    if (fab) { par.push(fab); cond.push('l.fabricante=$' + par.length); }
    if (txt) {
      const b = busqueda(txt);
      par.push(like(b)); const pb = par.length;
      par.push(like(txt)); const pt = par.length;
      // medida de neumático escrita de cualquier forma: 2055516, 205/55 R16, 205 55 16
      const m = txt.replace(/\s+/g, ' ').match(/^(\d{3})\s*[\/ ]?\s*(\d{2})\s*R?\s*(\d{2})$/i);
      let medida = '';
      if (m) { par.push(m[1] + '/' + m[2] + 'R' + m[3]); medida = ` OR l.datos->>'medida' = $${par.length}`; }
      cond.push(`(l.ref_busqueda ILIKE $${pb} OR replace(l.referencia,' ','') ILIKE $${pb} OR l.descripcion ILIKE $${pt}${medida})`);
    }
    const total = (await one(`SELECT count(*)::int AS n FROM tarifa_lineas l WHERE ${cond.join(' AND ')}`, par)).n;
    par.push(Math.min(Math.max(parseInt(qs.limite, 10) || 100, 1), 300));
    const filas = await all(`SELECT l.*, p.nombre AS proveedor FROM tarifa_lineas l JOIN tarifa_proveedores p ON p.id=l.tprov_id WHERE ${cond.join(' AND ')}
      ORDER BY l.activa DESC, l.neto, l.referencia LIMIT $${par.length}`, par);
    const reglas = await reglasDe(pool, t);
    return { ok: true, total, lineas: filas.map(l => lineaOut(l, reglas, costes(req))) };
  });

  // Ficha de una línea: datos, PVP y su historial de precios
  app.get('/api/materiales/tprov/lineas/:id(^\\d+$)', ver, async (req, reply) => {
    const t = req.tenant.id;
    const l = await one('SELECT l.*, p.nombre AS proveedor FROM tarifa_lineas l JOIN tarifa_proveedores p ON p.id=l.tprov_id WHERE l.tenant_id=$1 AND l.id=$2', [t, req.params.id]);
    if (!l) return reply.code(404).send({ ok: false, error: 'No existe esa línea de tarifa' });
    const c = costes(req);
    const cambios = c ? await all('SELECT fecha, neto_antes, neto_ahora, pvp_antes, pvp_ahora FROM tarifa_cambios WHERE tenant_id=$1 AND linea_id=$2 ORDER BY fecha DESC, id DESC LIMIT 30', [t, l.id]) : [];
    return { ok: true, linea: lineaOut(l, await reglasDe(pool, t), c),
      cambios: cambios.map(x => ({ fecha: dia(x.fecha), netoAntes: n4(x.neto_antes), netoAhora: n4(x.neto_ahora), pvpAntes: n4(x.pvp_antes), pvpAhora: n4(x.pvp_ahora) })) };
  });

  // Reglas del PVP al cliente
  async function guardarRegla(req, reply, id) {
    const t = req.tenant.id, b = req.body || {};
    if (!TIPOS.includes(b.tipo)) return reply.code(400).send({ ok: false, error: 'Tipo de regla no válido' });
    const valor = Number(String(b.valor == null ? 0 : b.valor).replace(',', '.'));
    if (!Number.isFinite(valor) || valor < 0 || (b.tipo === 'pvp_desde_dto' && valor >= 100)) return reply.code(400).send({ ok: false, error: 'Valor no válido' });
    const tprovId = b.tprovId ? +b.tprovId : null;
    if (tprovId && !(await one('SELECT 1 FROM tarifa_proveedores WHERE tenant_id=$1 AND id=$2', [t, tprovId]))) return reply.code(400).send({ ok: false, error: 'Proveedor no válido' });
    const fabricante = String(b.fabricante || '').toUpperCase().replace(/\s/g, '').slice(0, 10), familia = String(b.familia || '').toUpperCase().trim().slice(0, 20);
    const redondeo = ['', '090', 'euro'].includes(b.redondeo || '') ? (b.redondeo || '') : '';
    const datos = [tprovId, fabricante, familia, !!b.soloNetos, b.tipo, valor, redondeo, String(b.nota || '').slice(0, 300), b.activa !== false];
    const r = id
      ? await one(`UPDATE reglas_precio SET tprov_id=$3, fabricante=$4, familia=$5, solo_netos=$6, tipo=$7, valor=$8, redondeo=$9, nota=$10, activa=$11 WHERE tenant_id=$1 AND id=$2 RETURNING id`, [t, id, ...datos])
      : await one(`INSERT INTO reglas_precio(tenant_id, tprov_id, fabricante, familia, solo_netos, tipo, valor, redondeo, nota, activa) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [t, ...datos]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe esa regla' });
    await auditar(t, req.user.id, id ? 'regla_precio_cambiar' : 'regla_precio_alta', { id: r.id, tipo: b.tipo, valor, fabricante, familia });
    return { ok: true, id: r.id };
  }
  app.post('/api/materiales/tprov/reglas', gest, (req, reply) => guardarRegla(req, reply, null));
  app.put('/api/materiales/tprov/reglas/:id(^\\d+$)', gest, (req, reply) => guardarRegla(req, reply, +req.params.id));
}
