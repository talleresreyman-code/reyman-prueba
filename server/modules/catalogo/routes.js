// Catálogo de trabajos (fase 1, 22/11/2026, migración 081).
// Cada trabajo del taller se define una vez: familia (lo que en GemiCar eran MO001, MO002…), tiempo previsto, precio por horas
// o cerrado, descuento, materiales que lleva (kit), especialidad o mecánico, y ofertas por tipo de cliente con fechas.
// Las familias se crean la primera vez con las de GemiCar (estudio del 22/11/2026 sobre los albaranes del último año) y se
// cambian en la app. El precio por hora es uno para todo (Ajustes → Presupuesto rápido) salvo que una familia lleve el suyo.
// Permisos: catalogo.ver, catalogo.gestionar (oficina y administración).
import { normCondiciones, textoCondiciones, condicionesDeOT, condicionesDeOtId } from '../taller/condiciones.js';
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { configPresupuesto } from '../materiales/presupuestos.js';
import { asciiUp } from '../materiales/gt.js';

export const modulo = { id: 'catalogo', titulo: 'Catálogo', corto: 'Catálogo', icono: 'wrench', orden: 24.1, menu: true, permisos: ['catalogo.ver'] };

// Familias de partida, sacadas de los códigos MO de GemiCar
export const FAMILIAS_BASE = [
  { clave: 'mecanica', nombre: 'Mecánica general', icono: '🔧', codigo_mo: 'MO001', codigos: ['MO001', 'MC', 'MM'], palabras: ['FRENO', 'PASTILLA', 'DISCO', 'CORREA', 'DISTRIBUCION', 'EMBRAGUE', 'AMORTIGUADOR', 'REFRIGERACION', 'BOMBA'] },
  { clave: 'diagnosis', nombre: 'Diagnosis', icono: '🩺', codigo_mo: 'MO003', codigos: ['MO003', 'MO2'], palabras: ['DIAGNOS', 'LOC GUIADA', 'LEC PARAMETROS', 'LOCALIZAR AVERIA'] },
  { clave: 'revision', nombre: 'Revisión y mantenimiento', icono: '🛢️', codigo_mo: 'MO006', codigos: ['MO006'], palabras: ['INSPECCION/MANTENIMIENTO', 'MANTENIMIENTO', 'CAMBIO ACEITE', 'REV NIVELES', 'REVISION'] },
  { clave: 'electricidad', nombre: 'Electricidad y baterías', icono: '⚡', codigo_mo: 'MO004', codigos: ['MO004', 'MO4'], palabras: ['BATERIA', 'GESTION CARGA', 'ELECTRIC', 'LAMPARA', 'CABLEADO', 'ALTERNADOR', 'MOTOR DE ARRANQUE'] },
  { clave: 'neumaticos', nombre: 'Neumáticos', icono: '🛞', codigo_mo: 'MO002', codigos: ['MO002'], palabras: ['NEUMATICO', 'PINCHAZO', 'EQUILIBR', 'ALINEA'] },
  { clave: 'aire', nombre: 'Aire acondicionado', icono: '❄️', codigo_mo: 'MO005', codigos: ['MO005', 'MO60'], palabras: ['A/C', 'GAS REF', 'REFIRGERANTE', 'REFRIGERANTE A/C', 'CLIMATIZ', 'COMPRESOR'] },
  { clave: 'carroceria', nombre: 'Carrocería y accesorios', icono: '🚪', codigo_mo: 'MO5', codigos: ['MO5'], palabras: ['ELEVALUNAS', 'CERRADURA', 'RETROVISOR', 'PARAGOLPES', 'MANETA'] },
  { clave: 'flotas', nombre: 'Inspección flotas', icono: '📋', codigo_mo: 'MO007', codigos: ['MO007'], palabras: ['TREND CARS', 'PRE COMPRA', 'INSPECCION VISUAL'] },
  { clave: 'preitv', nombre: 'Pre-ITV', icono: '✅', codigo_mo: 'MO008', codigos: ['MO008'], palabras: ['PRE ITV', 'PRE-ITV', 'PRESENTAR VEHICULO', 'ITV'] }
];
// Tipos de cliente para las ofertas (se cambian en la app: config.catalogo.segmentos)
export const SEGMENTOS_BASE = ['particular', 'empresa', 'flota', 'taller', 'renting', 'aseguradora'];
export const configCatalogo = tenant => Object.assign({ segmentos: SEGMENTOS_BASE }, ((tenant && tenant.config) || {}).catalogo || {});

const e = c => c == null ? null : Math.round(Number(c)) / 100;
const cent = v => { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : null; };
const pct = v => { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 100) / 100)) : null; };
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
const like = s => '%' + String(s).replace(/[%_\\]/g, m => '\\' + m) + '%';

// Las familias del taller (la primera vez se crean las de GemiCar)
export async function familiasDe(c, t) {
  let fs = (await c.query('SELECT * FROM trabajo_familias WHERE tenant_id=$1 ORDER BY orden, id', [t])).rows;
  if (fs.length) return fs;
  for (const [i, f] of FAMILIAS_BASE.entries()) {
    await c.query(`INSERT INTO trabajo_familias(tenant_id, clave, nombre, icono, codigo_mo, codigos_gemicar, palabras, orden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [t, f.clave, f.nombre, f.icono, f.codigo_mo, f.codigos, f.palabras, i + 1]);
  }
  fs = (await c.query('SELECT * FROM trabajo_familias WHERE tenant_id=$1 ORDER BY orden, id', [t])).rows;
  await clasificarTrabajos(c, t, fs);
  return fs;
}
// Familia por el código MO de GemiCar o por las palabras de la descripción
export function familiaDe(fs, codigo, descripcion) {
  const cod = asciiUp(codigo).replace(/\s/g, ''), d = asciiUp(descripcion);
  if (cod) { const f = fs.find(x => (x.codigos_gemicar || []).includes(cod)); if (f) return f; }
  let mejor = null, largo = 0;
  for (const f of fs) for (const p of f.palabras || []) { const w = asciiUp(p); if (w && d.includes(w) && w.length > largo) { mejor = f; largo = w.length; } }
  return mejor;
}
// Pone familia a los trabajos que no la tienen (por sus palabras)
export async function clasificarTrabajos(c, t, fs) {
  fs = fs || await familiasDe(c, t);
  const ts = (await c.query('SELECT id, codigo, descripcion FROM trabajos_catalogo WHERE tenant_id=$1 AND familia_id IS NULL', [t])).rows;
  let n = 0;
  for (const x of ts) { const f = familiaDe(fs, '', x.descripcion); if (f) { await c.query('UPDATE trabajos_catalogo SET familia_id=$2 WHERE id=$1', [x.id, f.id]); n++; } }
  return n;
}

// Precio de un trabajo para un tipo de cliente: tarifa (general o de la familia), descuento (del trabajo, la familia o general)
// y la mejor oferta en vigor (de ese trabajo o de su familia, para ese tipo de cliente o para todos).
// cond: condiciones especiales del cliente (precioHora, dtoMO) que mandan sobre la familia y el trabajo
export function precioTrabajo(x, fam, cfg, ofertas, segmento = '', cond = null) {
  const hora = cond && cond.precioHora != null ? Number(cond.precioHora) : fam && fam.precio_hora_cent != null ? Number(fam.precio_hora_cent) / 100 : Number(cfg.precioHora) || 0;
  const dto = cond && cond.dtoMO != null ? Number(cond.dtoMO) : x.dto_pct != null ? Number(x.dto_pct) : fam && fam.dto_pct != null ? Number(fam.dto_pct) : Number(cfg.dtoMO) || 0;
  const horas = (Number(x.minutos) || 0) / 60;
  const base = x.precio_tipo === 'cerrado' && x.precio_cent != null ? Number(x.precio_cent) / 100 : r2(horas * hora);
  const dtoAplica = x.precio_tipo === 'cerrado' ? 0 : dto;
  let final = r2(base * (1 - dtoAplica / 100)), oferta = null;
  const h = hoy();
  for (const o of ofertas || []) {
    if (!o.activo) continue;
    if (o.trabajo_id && Number(o.trabajo_id) !== Number(x.id)) continue;
    if (!o.trabajo_id && (!x.familia_id || Number(o.familia_id) !== Number(x.familia_id))) continue;
    if ((o.segmentos || []).length && !(o.segmentos || []).includes(segmento)) continue;
    if (o.desde && diaTxt(o.desde) > h) continue;
    if (o.hasta && diaTxt(o.hasta) < h) continue;
    const p = o.precio_cent != null ? Number(o.precio_cent) / 100 : r2(base * (1 - Number(o.dto_pct) / 100));
    if (p < final) { final = p; oferta = { id: o.id, nombre: o.nombre, hasta: diaTxt(o.hasta), precio: e(o.precio_cent), dto: o.dto_pct == null ? null : Number(o.dto_pct) }; }
  }
  return { horas: r2(horas), precioHora: hora, dto: dtoAplica, base, final, oferta };
}

// Líneas de presupuesto / albarán de un trabajo del catálogo: la mano de obra (con el código MO de su familia) y sus materiales.
// horas: las que se pongan en la OT (si no, las del catálogo). Precio: el de precioTrabajo para ese tipo de cliente.
export function lineasTrabajo(x, fam, cfg, ofs, segmento, mats = [], horas = null, cond = null) {
  const h = horas != null && Number(horas) > 0 ? Number(horas) : (Number(x.minutos) || 0) / 60;
  const p = precioTrabajo(Object.assign({}, x, { minutos: Math.round(h * 60) }), fam, cfg, ofs, segmento, cond);
  const comun = { tipo: 'mo', ref: '', desc: asciiUp(x.descripcion).slice(0, 200), iva: 21, trabajo_id: x.id || null, familia_id: fam ? fam.id : null, codigo_mo: fam ? fam.codigo_mo || '' : '', horas: r2(h) };
  let mo;
  if (p.oferta && p.oferta.precio != null) mo = { ...comun, uds: 1, precio: p.oferta.precio, dto: 0, oferta: p.oferta.nombre || 'oferta' };
  else if (x.precio_tipo === 'cerrado' && x.precio_cent != null) mo = { ...comun, uds: 1, precio: e(x.precio_cent), dto: p.oferta ? Number(p.oferta.dto) : 0, oferta: p.oferta ? p.oferta.nombre || 'oferta' : undefined };
  else mo = { ...comun, uds: r2(h), precio: p.precioHora, dto: p.oferta ? Number(p.oferta.dto) : p.dto, oferta: p.oferta ? p.oferta.nombre || 'oferta' : undefined };
  if (!mo.oferta) delete mo.oferta;
  const ls = [mo];
  for (const m of mats) ls.push({ tipo: m.material_id ? 'material' : 'libre', ref: asciiUp(m.codigo || m.referencia || '').slice(0, 40), desc: asciiUp(m.mdesc || m.descripcion || '').slice(0, 200),
    uds: Number(m.unidades) || 1, precio: e(m.pvp_cent) || 0, dto: cond && cond.dtoMaterial != null ? Number(cond.dtoMaterial) : 0, iva: 21, material_id: m.material_id ? Number(m.material_id) : null, trabajo_id: x.id || null });
  return ls;
}

// Tipo de cliente de la OT (para el precio y las ofertas): el de su ficha; si no tiene, particular o empresa
export async function segmentoDeOT(t, ref) {
  if (!ref) return '';
  const { otDeRef } = await import('../taller/seguimiento.js');
  const { o, fila } = await otDeRef(t, ref);
  let c = null;
  if (o) c = await one('SELECT c.segmento, c.tipo FROM ots x JOIN clientes c ON c.id=x.cliente_id WHERE x.id=$1', [o.id]);
  if (!c && fila && fila.CodigoCliente) c = await one('SELECT segmento, tipo FROM clientes WHERE tenant_id=$1 AND codigo=$2 LIMIT 1', [t, String(fila.CodigoCliente)]);
  if (!c) return '';
  return c.segmento || (c.tipo === 'empresa' ? 'empresa' : 'particular');
}
export async function materialesTrabajo(t, id) {
  return all(`SELECT tm.*, m.codigo, m.descripcion AS mdesc, m.pvp_cent FROM trabajo_materiales tm LEFT JOIN materiales m ON m.id=tm.material_id
    WHERE tm.tenant_id=$1 AND tm.trabajo_id=$2 ORDER BY tm.orden, tm.id`, [t, id]);
}
// Todo lo que hace falta para poner un trabajo del catálogo en una OT, presupuesto o albarán
export async function trabajoParaLineas(tenant, id, { segmento = '', horas = null, cond = null } = {}) {
  const t = tenant.id;
  const x = await one('SELECT * FROM trabajos_catalogo WHERE tenant_id=$1 AND id=$2', [t, id]);
  if (!x) return null;
  const fs = await familiasDe(pool, t), fam = fs.find(f => f.id === x.familia_id) || null;
  const ofs = (await pool.query('SELECT * FROM trabajo_ofertas WHERE tenant_id=$1 AND activo', [t])).rows;
  const mats = await materialesTrabajo(t, x.id);
  const ls = lineasTrabajo(x, fam, configPresupuesto(tenant), ofs, segmento, mats, horas, cond).map(l => l.uid ? l : Object.assign(l, { uid: Math.random().toString(36).slice(2, 10) }));
  return { x, fam, lineas: await (await import('../materiales/asociados.js')).conAsociados(t, ls) };   // con SIGAUS y demás asociados
}
// Código MO para una línea de mano de obra sin trabajo del catálogo (por la descripción); '' si no se reconoce
export async function codigoMODe(t, descripcion) {
  const fs = await familiasDe(pool, t);
  const f = familiaDe(fs, '', descripcion);
  return f ? f.codigo_mo || '' : '';
}

function salidaFamilia(f) {
  return { id: f.id, clave: f.clave, nombre: f.nombre, icono: f.icono, codigoMO: f.codigo_mo, codigosGemicar: f.codigos_gemicar || [], palabras: f.palabras || [],
    precioHora: e(f.precio_hora_cent), dto: f.dto_pct == null ? null : Number(f.dto_pct), orden: f.orden, activo: f.activo };
}
function salidaOferta(o) {
  return { id: o.id, nombre: o.nombre, trabajoId: o.trabajo_id, familiaId: o.familia_id, segmentos: o.segmentos || [], precio: e(o.precio_cent), dto: o.dto_pct == null ? null : Number(o.dto_pct),
    desde: diaTxt(o.desde), hasta: diaTxt(o.hasta), activo: o.activo, trabajo: o.trabajo || null };
}

export function registrar(app) {
  const ver = { preHandler: requiere('catalogo.ver') };
  const gest = { preHandler: requiere('catalogo.gestionar') };

  async function base(t, tenant) {
    const fs = await familiasDe(pool, t);
    const ofs = (await pool.query('SELECT * FROM trabajo_ofertas WHERE tenant_id=$1 AND activo', [t])).rows;
    return { fs, ofs, cfg: configPresupuesto(tenant) };
  }
  function trabajo(x, b, segmento, cond = null) {
    const fam = b.fs.find(f => f.id === x.familia_id) || null;
    return { id: x.id, codigo: x.codigo, descripcion: x.descripcion, familiaId: x.familia_id, familia: fam ? fam.nombre : '', icono: fam ? fam.icono : '🔧', codigoMO: fam ? fam.codigo_mo : '',
      minutos: x.minutos, precioTipo: x.precio_tipo, precioCerrado: e(x.precio_cent), dto: x.dto_pct == null ? null : Number(x.dto_pct), especialidad: x.especialidad,
      mecanicoId: x.mecanico_id, notas: x.notas, activo: x.activo, origen: x.origen, nMateriales: Number(x.n_mat || 0), precio: precioTrabajo(x, fam, b.cfg, b.ofs, segmento, cond) };
  }

  // Lo de arriba de la pantalla: familias, tipos de cliente, precio general y quién puede cambiar
  app.get('/api/catalogo', ver, async req => {
    const t = req.tenant.id, b = await base(t, req.tenant);
    const n = await all('SELECT familia_id, count(*)::int n FROM trabajos_catalogo WHERE tenant_id=$1 AND activo GROUP BY familia_id', [t]);
    const mecs = await all("SELECT u.id, u.nombre FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND 'tiempos.fichar' = ANY(r.permisos) ORDER BY u.nombre", [t]);
    return { ok: true, familias: b.fs.map(f => Object.assign(salidaFamilia(f), { n: (n.find(x => x.familia_id === f.id) || {}).n || 0 })), sinFamilia: (n.find(x => x.familia_id == null) || {}).n || 0,
      segmentos: configCatalogo(req.tenant).segmentos, precioHora: Number(b.cfg.precioHora), dtoMO: Number(b.cfg.dtoMO), mecanicos: mecs,
      puede: { gestionar: tiene(req.user.permisos, 'catalogo.gestionar') } };
  });

  // Lista y búsqueda (también la usa el selector «➕ Añadir trabajo»): ?q, familia, inactivos, segmento (precio para ese tipo de cliente)
  app.get('/api/catalogo/trabajos', ver, async req => {
    const t = req.tenant.id, qs = req.query || {}, b = await base(t, req.tenant);
    const par = [t]; let w = qs.inactivos === '1' ? '' : ' AND x.activo';
    if (qs.familia === 'sin') w += ' AND x.familia_id IS NULL';
    else if (/^\d+$/.test(String(qs.familia || ''))) { par.push(Number(qs.familia)); w += ' AND x.familia_id=$' + par.length; }
    const txt = String(qs.q || '').trim();
    if (txt) for (const p of txt.split(/\s+/).slice(0, 5)) { par.push(like(asciiUp(p))); w += ` AND (upper(x.descripcion) LIKE $${par.length} OR upper(x.codigo) LIKE $${par.length})`; }
    const r = await all(`SELECT x.*, (SELECT count(*) FROM trabajo_materiales m WHERE m.trabajo_id=x.id) AS n_mat FROM trabajos_catalogo x WHERE x.tenant_id=$1${w}
      ORDER BY x.descripcion LIMIT 300`, par);
    const seg = qs.segmento != null && qs.segmento !== '' ? String(qs.segmento) : await segmentoDeOT(t, qs.ot);
    const cond = qs.ot ? await condicionesDeOT(t, String(qs.ot)).catch(() => null) : qs.otId ? await condicionesDeOtId(t, String(qs.otId)).catch(() => null) : null;
    return { ok: true, segmento: seg, condiciones: cond, trabajos: r.map(x => trabajo(x, b, seg, cond)) };
  });

  app.get('/api/catalogo/trabajos/:id(^\\d+$)', ver, async (req, reply) => {
    const t = req.tenant.id, b = await base(t, req.tenant);
    const x = await one('SELECT * FROM trabajos_catalogo WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!x) return reply.code(404).send({ ok: false, error: 'No existe ese trabajo' });
    const mats = await materialesTrabajo(t, x.id);
    const ofs = b.ofs.filter(o => o.trabajo_id === x.id || (o.familia_id && o.familia_id === x.familia_id));
    // precio para cada tipo de cliente
    const porSegmento = configCatalogo(req.tenant).segmentos.map(s => ({ segmento: s, ...precioTrabajo(x, b.fs.find(f => f.id === x.familia_id), b.cfg, b.ofs, s) }));
    return { ok: true, trabajo: Object.assign(trabajo(x, b, ''), {
      materiales: mats.map(m => ({ id: m.id, materialId: m.material_id ? Number(m.material_id) : null, referencia: m.codigo || m.referencia, descripcion: m.mdesc || m.descripcion, unidades: Number(m.unidades), pvp: e(m.pvp_cent) })),
      ofertas: ofs.map(salidaOferta), porSegmento }) };
  });

  // Líneas listas para el presupuesto o el albarán: ?segmento | ?ot (tipo de cliente de esa OT) y ?horas
  app.get('/api/catalogo/trabajos/:id(^\\d+$)/lineas', ver, async (req, reply) => {
    const qs = req.query || {};
    const seg = qs.segmento ? String(qs.segmento) : await segmentoDeOT(req.tenant.id, qs.ot);
    const h = parseFloat(String(qs.horas || '').replace(',', '.'));
    const cond = qs.ot ? await condicionesDeOT(req.tenant.id, String(qs.ot)).catch(() => null) : qs.otId ? await condicionesDeOtId(req.tenant.id, String(qs.otId)).catch(() => null) : null;
    const r = await trabajoParaLineas(req.tenant, req.params.id, { segmento: seg, horas: Number.isFinite(h) && h > 0 ? h : null, cond });
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe ese trabajo' });
    return { ok: true, segmento: seg, condiciones: cond, lineas: r.lineas, minutos: r.x.minutos, mecanicoId: r.x.mecanico_id, especialidad: r.x.especialidad };
  });

  // Tipo de cliente de un cliente (ficha del cliente en la OT)
  app.put('/api/catalogo/clientes/:id(^\\d+$)/segmento', gest, async (req, reply) => {
    const seg = String((req.body || {}).segmento || '').trim().toLowerCase().slice(0, 30);
    if (seg && !configCatalogo(req.tenant).segmentos.includes(seg)) return reply.code(400).send({ ok: false, error: 'Ese tipo de cliente no existe (Catálogo → Tipos de cliente)' });
    const r = await q('UPDATE clientes SET segmento=$3 WHERE tenant_id=$1 AND id=$2', [req.tenant.id, req.params.id, seg]);
    if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
    await auditar(req.tenant.id, req.user.id, 'cliente_segmento', { cliente: Number(req.params.id), segmento: seg });
    return { ok: true };
  });
  // Condiciones especiales del cliente: precio hora y descuentos propios (ficha del cliente en la OT)
  app.put('/api/catalogo/clientes/:id(^\\d+$)/condiciones', gest, async (req, reply) => {
    const n = normCondiciones(req.body || {});
    if (n.error) return reply.code(400).send({ ok: false, error: n.error });
    const r = await q('UPDATE clientes SET condiciones=$3::jsonb, modificado_en=now() WHERE tenant_id=$1 AND id=$2', [req.tenant.id, req.params.id, JSON.stringify(n.cond)]);
    if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
    await auditar(req.tenant.id, req.user.id, 'cliente_condiciones', { cliente: Number(req.params.id), ...n.cond });
    return { ok: true, condiciones: n.cond, texto: textoCondiciones(n.cond) };
  });
  app.get('/api/catalogo/segmentos', ver, async req => ({ ok: true, segmentos: configCatalogo(req.tenant).segmentos }));

  async function guardarTrabajo(req, reply, id) {
    const t = req.tenant.id, b = req.body || {};
    const descripcion = asciiUp(b.descripcion).trim().slice(0, 200);
    if (!descripcion) return reply.code(400).send({ ok: false, error: 'Pon el nombre del trabajo' });
    const minutos = Math.max(0, Math.round((parseFloat(String(b.horas == null ? '' : b.horas).replace(',', '.')) || 0) * 60));
    const tipo = b.precioTipo === 'cerrado' ? 'cerrado' : 'hora';
    const precio = cent(b.precioCerrado);
    if (tipo === 'cerrado' && precio == null) return reply.code(400).send({ ok: false, error: 'Pon el precio cerrado' });
    const familia = /^\d+$/.test(String(b.familiaId || '')) ? Number(b.familiaId) : null;
    if (familia && !(await one('SELECT 1 FROM trabajo_familias WHERE tenant_id=$1 AND id=$2', [t, familia]))) return reply.code(400).send({ ok: false, error: 'Familia no válida' });
    const mec = /^\d+$/.test(String(b.mecanicoId || '')) ? Number(b.mecanicoId) : null;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      let tid = id;
      const datos = [descripcion, minutos, tipo === 'cerrado' ? precio : null, familia, tipo, pct(b.dto), String(b.especialidad || '').slice(0, 60), mec, String(b.notas || '').slice(0, 1000), b.activo === false ? false : true, req.user.id];
      if (id) {
        const r = await c.query(`UPDATE trabajos_catalogo SET descripcion=$3, minutos=$4, precio_cent=$5, familia_id=$6, precio_tipo=$7, dto_pct=$8, especialidad=$9, mecanico_id=$10, notas=$11, activo=$12,
          modificado_en=now(), modificado_por=$13 WHERE tenant_id=$1 AND id=$2 RETURNING id`, [t, id, ...datos]);
        if (!r.rowCount) { await c.query('ROLLBACK'); return reply.code(404).send({ ok: false, error: 'No existe ese trabajo' }); }
      } else {
        let codigo = asciiUp(b.codigo).replace(/\s+/g, '').slice(0, 20);
        if (!codigo) { const n = (await c.query("SELECT count(*)::int n FROM trabajos_catalogo WHERE tenant_id=$1 AND codigo LIKE 'APP%'", [t])).rows[0].n; codigo = 'APP' + String(n + 1).padStart(4, '0'); }
        if ((await c.query('SELECT 1 FROM trabajos_catalogo WHERE tenant_id=$1 AND codigo=$2', [t, codigo])).rowCount) { await c.query('ROLLBACK'); return reply.code(409).send({ ok: false, error: 'Ya hay un trabajo con el código ' + codigo }); }
        tid = (await c.query(`INSERT INTO trabajos_catalogo(tenant_id, codigo, descripcion, minutos, precio_cent, familia_id, precio_tipo, dto_pct, especialidad, mecanico_id, notas, activo, modificado_en, modificado_por, origen)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),$13,'app') RETURNING id`, [t, codigo, ...datos])).rows[0].id;
      }
      // materiales del trabajo: se sustituyen por los que manda la pantalla
      if (Array.isArray(b.materiales)) {
        await c.query('DELETE FROM trabajo_materiales WHERE tenant_id=$1 AND trabajo_id=$2', [t, tid]);
        for (const [i, m] of b.materiales.slice(0, 40).entries()) {
          const mid = /^\d+$/.test(String(m.materialId || '')) ? Number(m.materialId) : null;
          const ref = asciiUp(m.referencia).slice(0, 40), desc = asciiUp(m.descripcion).slice(0, 200);
          if (!mid && !ref && !desc) continue;
          const uds = Math.max(0, parseFloat(String(m.unidades == null ? 1 : m.unidades).replace(',', '.')) || 1);
          await c.query('INSERT INTO trabajo_materiales(tenant_id, trabajo_id, material_id, referencia, descripcion, unidades, orden) VALUES ($1,$2,$3,$4,$5,$6,$7)', [t, tid, mid, ref, desc, uds, i]);
        }
      }
      await c.query('COMMIT');
      await auditar(t, req.user.id, id ? 'catalogo_trabajo_cambiar' : 'catalogo_trabajo_alta', { id: tid, descripcion });
      return { ok: true, id: tid };
    } catch (err) { await c.query('ROLLBACK').catch(() => {}); throw err; } finally { c.release(); }
  }
  app.post('/api/catalogo/trabajos', gest, (req, reply) => guardarTrabajo(req, reply, null));
  app.put('/api/catalogo/trabajos/:id(^\\d+$)', gest, (req, reply) => guardarTrabajo(req, reply, Number(req.params.id)));

  // Familias
  app.put('/api/catalogo/familias/:id(^\\d+$)', gest, async (req, reply) => {
    // solo cambia lo que llega (lo que no se manda se queda como estaba)
    const t = req.tenant.id, b = req.body || {};
    const lista = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => asciiUp(x).trim()).filter(Boolean).slice(0, 40);
    const campos = {
      nombre: ['nombre', () => String(b.nombre || '').trim().slice(0, 60)], icono: ['icono', () => String(b.icono || '🔧').slice(0, 8)],
      codigoMO: ['codigo_mo', () => asciiUp(b.codigoMO).replace(/\s/g, '').slice(0, 20)], codigosGemicar: ['codigos_gemicar', () => lista(b.codigosGemicar).map(x => x.replace(/\s/g, ''))],
      palabras: ['palabras', () => lista(b.palabras)], precioHora: ['precio_hora_cent', () => cent(b.precioHora)], dto: ['dto_pct', () => pct(b.dto)],
      orden: ['orden', () => Number(b.orden) || 0], activo: ['activo', () => b.activo !== false]
    };
    if ('nombre' in b && !String(b.nombre || '').trim()) return reply.code(400).send({ ok: false, error: 'Pon el nombre' });
    const set = [], par = [t, req.params.id];
    for (const [k, [col, f]] of Object.entries(campos)) if (k in b) { par.push(f()); set.push(col + '=$' + par.length); }
    if (!set.length) return { ok: true };
    const r = await q(`UPDATE trabajo_familias SET ${set.join(', ')} WHERE tenant_id=$1 AND id=$2`, par);
    if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No existe esa familia' });
    await auditar(t, req.user.id, 'catalogo_familia', { id: Number(req.params.id), campos: Object.keys(b) });
    return { ok: true };
  });
  app.post('/api/catalogo/familias', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const nombre = String(b.nombre || '').trim().slice(0, 60);
    if (!nombre) return reply.code(400).send({ ok: false, error: 'Pon el nombre' });
    const clave = asciiUp(nombre).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30) + '_' + Date.now().toString(36);
    const n = (await one('SELECT coalesce(max(orden),0)+1 AS n FROM trabajo_familias WHERE tenant_id=$1', [t])).n;
    const r = await one('INSERT INTO trabajo_familias(tenant_id, clave, nombre, icono, codigo_mo, orden) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [t, clave, nombre, String(b.icono || '🔧').slice(0, 8), asciiUp(b.codigoMO).slice(0, 20), n]);
    await auditar(t, req.user.id, 'catalogo_familia', { id: r.id, nombre, alta: true });
    return { ok: true, id: r.id };
  });
  // Poner familia a los trabajos que no la tienen, por las palabras de cada familia
  app.post('/api/catalogo/clasificar', gest, async req => ({ ok: true, clasificados: await clasificarTrabajos(pool, req.tenant.id) }));

  // Ofertas
  app.get('/api/catalogo/ofertas', ver, async req => {
    const r = await all(`SELECT o.*, x.descripcion AS trabajo FROM trabajo_ofertas o LEFT JOIN trabajos_catalogo x ON x.id=o.trabajo_id WHERE o.tenant_id=$1
      ORDER BY o.activo DESC, o.hasta DESC NULLS FIRST, o.id DESC LIMIT 200`, [req.tenant.id]);
    return { ok: true, ofertas: r.map(salidaOferta), hoy: hoy() };
  });
  async function guardarOferta(req, reply, id) {
    const t = req.tenant.id, b = req.body || {};
    const trabajoId = /^\d+$/.test(String(b.trabajoId || '')) ? Number(b.trabajoId) : null;
    const familiaId = !trabajoId && /^\d+$/.test(String(b.familiaId || '')) ? Number(b.familiaId) : null;
    if (!trabajoId && !familiaId) return reply.code(400).send({ ok: false, error: 'Elige un trabajo o una familia' });
    const precio = cent(b.precio), dto = pct(b.dto);
    if (precio == null && dto == null) return reply.code(400).send({ ok: false, error: 'Pon un precio de oferta o un descuento' });
    const desde = DIA.test(b.desde || '') ? b.desde : null, hasta = DIA.test(b.hasta || '') ? b.hasta : null;
    if (desde && hasta && hasta < desde) return reply.code(400).send({ ok: false, error: 'La fecha de fin es anterior a la de inicio' });
    const validos = configCatalogo(req.tenant).segmentos;
    const segs = (Array.isArray(b.segmentos) ? b.segmentos : []).map(String).filter(s => validos.includes(s));
    const datos = [String(b.nombre || '').trim().slice(0, 80), trabajoId, familiaId, segs, precio, precio == null ? dto : null, desde, hasta, b.activo !== false];
    if (id) {
      const r = await q(`UPDATE trabajo_ofertas SET nombre=$3, trabajo_id=$4, familia_id=$5, segmentos=$6, precio_cent=$7, dto_pct=$8, desde=$9, hasta=$10, activo=$11 WHERE tenant_id=$1 AND id=$2`, [t, id, ...datos]);
      if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No existe esa oferta' });
    } else id = (await one(`INSERT INTO trabajo_ofertas(tenant_id, nombre, trabajo_id, familia_id, segmentos, precio_cent, dto_pct, desde, hasta, activo, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [t, ...datos, req.user.id])).id;
    await auditar(t, req.user.id, 'catalogo_oferta', { id, nombre: datos[0] });
    return { ok: true, id };
  }
  app.post('/api/catalogo/ofertas', gest, (req, reply) => guardarOferta(req, reply, null));
  app.put('/api/catalogo/ofertas/:id(^\\d+$)', gest, (req, reply) => guardarOferta(req, reply, Number(req.params.id)));

  // Tipos de cliente (para las ofertas)
  app.put('/api/catalogo/segmentos', gest, async (req, reply) => {
    const l = (Array.isArray((req.body || {}).segmentos) ? req.body.segmentos : []).map(s => String(s).trim().toLowerCase().slice(0, 30)).filter(Boolean);
    const unicos = [...new Set(l)].slice(0, 20);
    if (!unicos.length) return reply.code(400).send({ ok: false, error: 'Deja al menos un tipo de cliente' });
    await q("UPDATE tenants SET config = jsonb_set(COALESCE(config,'{}'::jsonb), '{catalogo}', COALESCE(config->'catalogo','{}'::jsonb) || jsonb_build_object('segmentos', $2::jsonb)) WHERE id=$1", [req.tenant.id, JSON.stringify(unicos)]);
    (await import('../../tenants.js')).limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'catalogo_segmentos', { segmentos: unicos });
    return { ok: true, segmentos: unicos };
  });
}
