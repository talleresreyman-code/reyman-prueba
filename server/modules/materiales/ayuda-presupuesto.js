// Ayuda al hacer el presupuesto (24/11/2026, José: «precios y tiempos que salen solos» y «repaso antes de enviar»). Sin IA ni coste.
//  · Material: últimas compras de esa referencia a cada proveedor (albaranes de proveedor), coste de referencia, PVP sugerido con el
//    margen objetivo y aviso si el precio puesto deja menos del margen mínimo (Ajustes → Presupuesto rápido). Los precios de compra
//    solo los ve quien tiene compras.costes; el resto ve el PVP sugerido y el aviso.
//  · Mano de obra: lo que se ha fichado de verdad en ese trabajo (mediana por OT, últimos 2 años), y en ese mismo modelo.
//  · Repaso antes de enviar: lo que impide enviarlo (bloquea) y lo que conviene mirar (aviso), todo de una vez.
import { all, one } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from '../taller/routes.js';
import { configPresupuesto } from './presupuestos.js';
import { normTel } from '../taller/telefonos.js';

const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
const normRef = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const normTxt = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const VACIAS = new Set(['DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'Y', 'CON', 'SIN', 'POR', 'PARA', 'EN', 'MANO', 'OBRA', 'CAMBIO', 'SUSTITUIR', 'SUSTITUCION', 'DESMONTAR', 'MONTAR']);
const palabras = s => normTxt(s).split(' ').filter(w => w.length >= 4 && !VACIAS.has(w));
const mediana = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const neto = l => r2(num(l.precio) * (1 - num(l.dto) / 100));

export const margenes = tenant => { const c = configPresupuesto(tenant); return { objetivo: num(c.margenObjetivo) || 35, minimo: num(c.margenMinimo) || 20 }; };

// Últimas compras de una referencia: la última de cada proveedor (hasta 4) y el coste de referencia (la más reciente)
async function compras(t, ref, materialId) {
  const r = normRef(ref);
  let filas = [];
  if (r.length >= 3) filas = await all(`SELECT DISTINCT ON (a.proveedor_id) a.proveedor_id, p.nombre AS proveedor, to_char(a.fecha,'YYYY-MM-DD') AS fecha,
      CASE WHEN l.unidades > 0 THEN l.importe_cent / l.unidades ELSE l.importe_cent END AS unit_cent
    FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id AND a.baja_en IS NULL LEFT JOIN proveedores p ON p.id=a.proveedor_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND NOT l.comentario AND l.importe_cent > 0 AND upper(regexp_replace(l.referencia, '[^A-Za-z0-9]', '', 'g'))=$2
      AND a.fecha >= current_date - 730
    ORDER BY a.proveedor_id, a.fecha DESC, l.id DESC`, [t, r]).catch(() => []);
  filas = filas.map(x => ({ proveedor: x.proveedor || '¿?', fecha: x.fecha, precio: r2(Number(x.unit_cent) / 100) })).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, 4);
  let coste = filas.length ? filas[0].precio : null, de = filas.length ? 'compra' : '';
  if (coste == null && materialId) {
    const m = await one('SELECT ult_compra_cent, precio_medio_cent FROM materiales WHERE tenant_id=$1 AND id=$2', [t, materialId]).catch(() => null);
    if (m && Number(m.ult_compra_cent) > 0) { coste = r2(Number(m.ult_compra_cent) / 100); de = 'ultima'; }
    else if (m && Number(m.precio_medio_cent) > 0) { coste = r2(Number(m.precio_medio_cent) / 100); de = 'medio'; }
  }
  return { compras: filas, coste, de };
}

// Horas fichadas de verdad en un trabajo: por el trabajo del catálogo o por su descripción; mediana por OT y la del mismo modelo
async function tiempos(t, { desc, trabajo_id }, vehiculo) {
  let filas = [];
  if (trabajo_id) filas = await all(`SELECT f.ot_id, f.vehiculo, sum(EXTRACT(EPOCH FROM (f.fin - f.inicio)))/60 AS min FROM fichajes f
      JOIN ot_trabajos w ON f.linea_id = (900000000 + w.id)::text AND w.tenant_id=f.tenant_id
      WHERE f.tenant_id=$1 AND w.trabajo_id=$2 AND NOT f.anulado AND f.fin IS NOT NULL AND f.inicio > now() - interval '2 years' GROUP BY f.ot_id, f.linea_id, f.vehiculo`, [t, trabajo_id]).catch(() => []);
  if (filas.length < 3 && desc) {
    const exacto = normTxt(desc), ps = palabras(desc).slice(0, 3);
    if (exacto.length >= 4) {
      const cond = ps.length ? ps.map((_, i) => `upper(f.linea_txt) LIKE $${i + 3}`).join(' AND ') : 'false';
      filas = filas.concat(await all(`SELECT f.ot_id, f.vehiculo, sum(EXTRACT(EPOCH FROM (f.fin - f.inicio)))/60 AS min FROM fichajes f
        WHERE f.tenant_id=$1 AND NOT f.anulado AND f.fin IS NOT NULL AND f.linea_txt <> '' AND f.inicio > now() - interval '2 years'
          AND (regexp_replace(upper(f.linea_txt), '[^A-Z0-9]+', ' ', 'g') = $2 OR (${cond}))
        GROUP BY f.ot_id, f.linea_id, f.vehiculo`, [t, exacto, ...ps.map(w => '%' + w + '%')]).catch(() => []));
    }
  }
  const vistos = new Set(), mins = [];
  for (const f of filas) { const k = f.ot_id + '|' + Math.round(f.min); if (vistos.has(k)) continue; vistos.add(k); const m = Number(f.min); if (m >= 10 && m <= 20 * 60) mins.push({ m, veh: normTxt(f.vehiculo) }); }
  if (mins.length < 2) return null;
  const mod = normTxt(vehiculo).split(' ').slice(0, 2).join(' ');
  const mismo = mod.length >= 4 ? mins.filter(x => x.veh.includes(mod)) : [];
  const h = m => Math.round(m / 6) / 10;   // horas con un decimal
  return { horas: h(mediana(mins.map(x => x.m))), veces: mins.length, modelo: mismo.length >= 1 ? { horas: h(mediana(mismo.map(x => x.m))), veces: mismo.length, nombre: mod } : null };
}

// Ayuda de cada línea: { k: { compras?, coste?, pvpSugerido, margenPct, margenBajo, tiempos? } }
export async function ayudaLineas(tenant, user, lineas, vehiculo) {
  const t = tenant.id, M = margenes(tenant), verCostes = tiene(user.permisos, 'compras.costes'), out = {};
  for (const l of (Array.isArray(lineas) ? lineas : []).slice(0, 60)) {
    const k = String(l.k == null ? '' : l.k);
    if (l.tipo === 'mo') { const tm = await tiempos(t, l, vehiculo); if (tm) out[k] = { tiempos: tm }; continue; }
    if (l.tipo !== 'material' || l.auto) continue;
    const c = await compras(t, l.ref, l.material_id);
    if (c.coste == null) continue;
    const venta = neto(l), margenPct = venta > 0 ? Math.round((venta - c.coste) / venta * 1000) / 10 : null;
    const sugerido = Math.ceil(c.coste / (1 - M.objetivo / 100) * 20) / 20;   // a 5 céntimos
    out[k] = { pvpSugerido: r2(sugerido), margenObjetivo: M.objetivo, margenPct: verCostes ? margenPct : null, margenBajo: margenPct != null && margenPct < M.minimo,
      ...(verCostes ? { coste: c.coste, costeDe: c.de, compras: c.compras } : {}) };
  }
  return out;
}

// Repaso antes de enviar el presupuesto al cliente
export async function repaso(tenant, user, presId) {
  const t = tenant.id, cfg = configPresupuesto(tenant);
  const p = await one(`SELECT p.*, o.prevista AS ot_prevista, o.cliente_id, CASE WHEN o.origen='app' THEN (900000000 + o.id)::text ELSE o.origen_id END AS ot_ref
    FROM presupuestos_rapidos p LEFT JOIN ots o ON o.id=p.ot_id WHERE p.tenant_id=$1 AND p.id=$2`, [t, presId]);
  if (!p) return null;
  const items = [], add = (nivel, texto, extra = {}) => items.push({ nivel, texto, ...extra });
  const ls = p.lineas || [];
  const imp = l => r2(num(l.uds) * num(l.precio) * (1 - num(l.dto) / 100));
  if (p.estado === 'anulado') add('bloquea', 'El presupuesto está anulado.');
  if (!ls.length) add('bloquea', 'No tiene ninguna línea.');
  if (!p.ot_id) add('bloquea', 'No tiene OT: elígela arriba para poder enviarlo al cliente.', { campo: 'eOt' });
  if (!p.fecha_prevista && !p.ot_prevista) add('bloquea', 'Falta la fecha prevista de entrega del vehículo reparado (obligatoria en el presupuesto).', { campo: 'eFp' });
  const diag = String(cfg.diagnosis || 'DIAGNOS').toUpperCase();
  if (ls.length && !ls.some(l => normTxt(l.desc).includes(normTxt(diag)))) add('aviso', 'No lleva la línea de diagnosis (la diagnosis siempre se cobra).');
  const mats = ls.filter(l => l.tipo === 'material' && !l.auto), mos = ls.filter(l => l.tipo === 'mo');
  if (mats.length && !mos.length) add('aviso', 'Lleva piezas pero ninguna línea de mano de obra.');
  ls.forEach((l, i) => {
    if (l.tipo === 'mo' && !num(l.uds)) add('aviso', 'Mano de obra sin horas: «' + (l.desc || 'MANO DE OBRA') + '».', { linea: i });
    else if (!l.auto && imp(l) <= 0) add('aviso', 'Línea a 0 €: «' + (l.desc || l.ref || 'sin descripción') + '».', { linea: i });
  });
  const ay = await ayudaLineas(tenant, user, ls.map((l, i) => ({ ...l, k: i })), p.vehiculo);
  const bajos = Object.entries(ay).filter(([, a]) => a.margenBajo).map(([i]) => Number(i));
  if (bajos.length) add('aviso', bajos.length + ' pieza' + (bajos.length > 1 ? 's dejan' : ' deja') + ' menos del ' + margenes(tenant).minimo + ' % de margen: ' + bajos.map(i => ls[i].ref || ls[i].desc).join(', ') + '.', { lineas: bajos });
  if (p.respuesta === 'aceptado') add('info', 'Ya está aceptado: se envía el PDF, sin enlace para aceptar.');
  else if (p.respuesta === 'rechazado') add('aviso', 'Está marcado como no aceptado: si lo envías, el cliente no tendrá enlace para aceptarlo. Pásalo antes a «Pendiente».');
  if (p.ot_ref) {
    const fila = ((((await dataset(t, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === String(p.ot_ref));
    if (fila && !normTel(fila.Movil)) add('aviso', 'La OT no tiene móvil del cliente: al enviarlo tendrás que escribir el teléfono.');
    const { consentimientoDigital } = await import('../archivo/documentos.js');
    const cons = await consentimientoDigital(t, p.ot_ref, p.cliente_id).catch(() => null);
    if (cons === false) add('aviso', 'El cliente NO aceptó recibir documentos en formato electrónico en la recepción.');
    else if (cons == null) add('aviso', 'No consta que el cliente haya aceptado recibir documentos en formato electrónico.');
  }
  const bloquea = items.some(x => x.nivel === 'bloquea');
  return { ok: true, bloquea, limpio: !items.some(x => x.nivel !== 'info'), items };
}

// Piezas compradas para la OT (25/11/2026): las que se pusieron en la OT en la app (aviso del albarán, Compras, foto) y las de
// GemiCar, con el PVP del catálogo o, si no lo tiene, el sugerido con el margen objetivo sobre lo que costó. Para pasarlas al presupuesto.
export async function piezasOT(tenant, { otId = null, ot = '' } = {}) {
  const t = tenant.id;
  let o = null;
  if (otId) o = await one('SELECT id, serie, numero, origen, origen_id FROM ots WHERE tenant_id=$1 AND id=$2', [t, Number(otId)]);
  else if (/^9\d{8}$/.test(String(ot))) o = await one("SELECT id, serie, numero, origen, origen_id FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [t, Number(ot) - 900000000]);
  else if (ot) o = await one("SELECT id, serie, numero, origen, origen_id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, String(ot)]);
  const ref = o ? (o.origen === 'app' ? String(900000000 + Number(o.id)) : String(o.origen_id || ot || '')) : String(ot || '');
  if (!ref && !o) return [];
  const fila = ((((await dataset(t, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === ref) || {};
  const numOT = fila.NumOT || (o && o.origen !== 'app' ? '1-' + o.serie + '-' + o.numero : '');
  const { recambiosApp } = await import('../taller/expediente.js');
  const brutas = (await recambiosApp(t, ref, numOT, o ? o.id : null)).map(x => ({ ref: x.referencia, desc: x.descripcion, uds: num(x.unidades), pvpProv: num(x.precio), coste: neto({ precio: x.precio, dto: x.dto_pct }), proveedor: x.proveedor || '', albaran: x.ref_proveedor || x.numero, albaranId: Number(x.albaran_id) || null, fecha: x.fecha || '' }));
  const ya = new Set(brutas.map(x => normRef(x.albaran) + '|' + normRef(x.ref)));
  for (const f of ((((await dataset(t, 'recambios_ot')) || {}).filas) || []).filter(f => String(f.idOT) === ref && f.Origen === 'albaran')) {
    if (ya.has(normRef(f.NumDoc) + '|' + normRef(f.Codigo)) || ya.has(normRef(f.RefProveedor) + '|' + normRef(f.Codigo))) continue;
    brutas.push({ numGemicar: String(f.NumDoc || ''), ref: f.Codigo || '', desc: f.Descripcion || '', uds: num(f.Unidades), pvpProv: num(f.Precio), coste: neto({ precio: f.Precio, dto: f.Descuento }), proveedor: f.Proveedor || '', albaran: f.RefProveedor || f.NumDoc || '', fecha: String(f.Fecha || '').slice(0, 10) });
  }
  const nums = [...new Set(brutas.filter(x => !x.albaranId && x.numGemicar).map(x => x.numGemicar))];
  if (nums.length) {
    const m = new Map((await all(`SELECT DISTINCT ON (numero) numero, id FROM albaranes_proveedor WHERE tenant_id=$1 AND baja_en IS NULL AND numero = ANY($2::text[]) ORDER BY numero, id`, [t, nums]).catch(() => [])).map(x => [String(x.numero), Number(x.id)]));
    for (const x of brutas) if (!x.albaranId && m.has(x.numGemicar)) x.albaranId = m.get(x.numGemicar);
  }
  const out = [];
  for (const x of brutas) {
    if (!x.ref && !x.desc) continue;
    const m = normRef(x.ref).length >= 3 ? await one(`SELECT id, codigo, descripcion, pvp_cent, iva_pct, tipo_id FROM materiales WHERE tenant_id=$1 AND activo AND upper(regexp_replace(codigo, '[^A-Za-z0-9]', '', 'g'))=$2 LIMIT 1`, [t, normRef(x.ref)]).catch(() => null) : null;
    // 25/11/2026 (José): el precio de venta es el PVP del albarán del proveedor (sin su descuento), como en GemiCar. Nunca se recalcula.
    // Solo si el albarán no trae precio se usa el PVP del catálogo.
    const pvp = m && Number(m.pvp_cent) > 0 ? Number(m.pvp_cent) / 100 : null;
    const precio = x.pvpProv > 0 ? x.pvpProv : pvp != null ? pvp : 0;
    out.push({ ref: String(x.ref || '').toUpperCase(), desc: String(x.desc || (m && m.descripcion) || '').toUpperCase(), uds: x.uds || 1, proveedor: x.proveedor, albaran: x.albaran, albaranId: x.albaranId || null, fecha: x.fecha,
      precio: r2(precio), deCatalogo: !(x.pvpProv > 0) && pvp != null, iva: m ? Number(m.iva_pct) : 21, material_id: m ? Number(m.id) : null, tipoId: m && m.tipo_id ? Number(m.tipo_id) : null, _coste: x.coste || null });
  }
  return out;
}

// Trabajos de la OT (25/11/2026): los de la pestaña Trabajos (app y GemiCar) con lo previsto y lo fichado de verdad, para pasarlos
// al presupuesto como mano de obra. Los de la app van con uid «w<id>»: al aceptarse el presupuesto no se duplican en Trabajos.
export async function trabajosOT(tenant, { otId = null, ot = '' } = {}) {
  const t = tenant.id;
  let ref = String(ot || '');
  if (otId) { const o = await one('SELECT id, origen, origen_id FROM ots WHERE tenant_id=$1 AND id=$2', [t, Number(otId)]); if (o) ref = o.origen === 'app' ? String(900000000 + Number(o.id)) : String(o.origen_id || ''); }
  if (!ref) return [];
  const fich = new Map((await all(`SELECT f.linea_id, sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 60)::int AS min, string_agg(DISTINCT u.nombre, ', ') AS quien
    FROM fichajes f LEFT JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.ot_id=$2 AND NOT f.anulado AND f.linea_id <> '' GROUP BY f.linea_id`, [t, ref]).catch(() => [])).map(r => [String(r.linea_id), r]));
  const filas = ((((await dataset(t, 'ots_trabajos')) || {}).filas) || []).filter(x => String(x.idOT) === ref);
  const cat = new Map();
  const ids = filas.map(x => Number(x.idLinea) - 900000000).filter(n => n > 0);
  if (ids.length) for (const w of await all('SELECT id, trabajo_id, codigo FROM ot_trabajos WHERE tenant_id=$1 AND id = ANY($2::int[])', [t, ids]).catch(() => [])) cat.set(Number(w.id), w);
  return filas.map(x => {
    const lin = String(x.idLinea), f = fich.get(lin), app = Number(lin) >= 900000000, w = app ? cat.get(Number(lin) - 900000000) : null;
    return { linea: lin, desc: String(x.Trabajo || '').toUpperCase(), previsto: Number(x.Minutos) || 0, fichado: f ? Number(f.min) || 0 : 0, quien: f ? f.quien || '' : '',
      uid: app ? 'w' + (Number(lin) - 900000000) : 'g' + lin, trabajo_id: w && w.trabajo_id ? Number(w.trabajo_id) : null, codigo_mo: w ? w.codigo || '' : '' };
  });
}

export function registrarAyudaPresupuesto(app) {
  const ver = { preHandler: requiere('materiales.ver') };
  app.get('/api/materiales/presupuestos/trabajos-ot', ver, async req => {
    const qy = req.query || {};
    return { ok: true, trabajos: await trabajosOT(req.tenant, { otId: Number(qy.otId) || null, ot: String(qy.ot || '') }) };
  });
  app.get('/api/materiales/presupuestos/piezas-ot', ver, async req => {
    const qy = req.query || {};
    const piezas = await piezasOT(req.tenant, { otId: Number(qy.otId) || null, ot: String(qy.ot || '') });
    if (!tiene(req.user.permisos, 'compras.costes')) for (const x of piezas) delete x._coste;   // el coste solo lo ve quien tiene compras.costes
    return { ok: true, piezas };
  });
  app.post('/api/materiales/presupuestos/ayuda', ver, async req => {
    const b = req.body || {};
    return { ok: true, margenes: margenes(req.tenant), costes: tiene(req.user.permisos, 'compras.costes'), lineas: await ayudaLineas(req.tenant, req.user, b.lineas, String(b.vehiculo || '')) };
  });
  app.get('/api/materiales/presupuestos/:id(^\\d+$)/repaso', ver, async (req, reply) => (await repaso(req.tenant, req.user, Number(req.params.id))) || reply.code(404).send({ ok: false, error: 'No existe ese presupuesto' }));
}
