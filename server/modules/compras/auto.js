// Compras automáticas (17/11/2026, migración 058), sin IA y sin coste:
//  1. OT de las piezas que llegan sin OT (autoOT), en este orden:
//     - matrícula escrita en el albarán (observaciones, líneas de texto o la matrícula leída del correo) → OT de ese coche;
//     - referencia: la misma pieza vendida en una OT (líneas de albarán al cliente) o presupuestada en una OT abierta.
//     Una sola OT posible → se pone sola (ot_auto); varias → quedan como sugerencias (ot_sugeridas) para oficina.
//  2. Albaranes leídos del correo (Repuestos Miguel, n8n): entran el mismo día como albarán «lector» con su OT;
//     cuando llega el mismo albarán de GemiCar se une a él y le pasa la OT (unirLector) y las líneas del lector quedan de baja.
// GemiCar es solo lectura: nada de esto se escribe en GemiCar.
import { enlazar } from '../materiales/importador.js';
import { pool } from '../../db.js';

export const normRef = s => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const normNum = s => normRef(s).replace(/^0+/, '');
const SQL_NORM = c => `upper(regexp_replace(${c}, '[^A-Za-z0-9]', '', 'g'))`;
const SQL_NUM = c => `ltrim(${SQL_NORM(c)}, '0')`;
const RE_MAT = /\b(\d{4})\s?-?([BCDFGHJKLMNPRSTVWXYZ]{3})\b/g;
export const matriculasEn = txt => [...new Set([...String(txt || '').toUpperCase().matchAll(RE_MAT)].map(m => m[1] + m[2]))];
const hoyMenos = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
function partesOT(ref) {
  const s = String(ref || '').trim().toUpperCase();
  const m = s.replace(/\s+/g, '').match(/^(?:\d+-)?([A-Z0-9]{1,4})-(\d{3,9})$/) || s.replace(/\s+/g, '').match(/^([A-Z]{1,4})(\d{3,9})$/) || s.match(/^(\d{3,9})$/);
  if (!m) return null;
  return m.length === 3 ? { serie: m[1], numero: Number(m[2]) } : { serie: 'A', numero: Number(m[1]) };
}
// La OT tal como la escriben (1-A-261460, A-261460, 261460, «OT 261460», «Nº 261460», el idOT de GemiCar o el 9xxxxxxxx de la app) → ots.id
export async function otPorRef(c, t, ref) {
  const s = String(ref || '').toUpperCase().trim().replace(/^(?:O\.?\s?T\.?|ORDEN|N\s?[º°O]\.?)\s*[:#.\-]?\s*/, '').replace(/\s+/g, '').replace(/[.,;]+$/, '');
  if (!s) return null;
  const uno = async (sql, v) => ((await c.query(sql, [t, ...v])).rows[0] || {}).id || null;
  if (/^9\d{8}$/.test(s)) { const id = await uno("SELECT id FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [Number(s) - 900000000]); if (id) return id; }
  const p = partesOT(s);
  if (p) { const id = await uno('SELECT id FROM ots WHERE tenant_id=$1 AND serie=$2 AND numero=$3 ORDER BY id LIMIT 1', [p.serie, p.numero]); if (id) return id; }
  if (/^\d{3,9}$/.test(s)) {
    const id = await uno("SELECT id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [s]);
    if (id) return id;
    const r = (await c.query("SELECT id FROM ots WHERE tenant_id=$1 AND numero=$2 AND estado <> 'anulada'", [t, Number(s)])).rows;
    if (r.length === 1) return r[0].id;
  }
  return null;
}
const otDe = otPorRef;

// Líneas que traen OT pero aún no se encontró (la OT llegó después, o se escribió con otro formato):
// se vuelve a buscar en cada importación de GemiCar, al guardar una OT de la app y cada 10 minutos.
export async function pendientesOT(c, t, { dias = 120 } = {}) {
  const res = { lineas: 0 };
  const desde = hoyMenos(dias);
  const refs = (await c.query(`SELECT DISTINCT l.ot_ref FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND l.ot_id IS NULL AND NOT l.stock AND l.ot_ref <> '' AND coalesce(a.fecha, a.modificado_en::date) >= $2`, [t, desde])).rows;
  for (const { ot_ref } of refs) {
    const id = await otPorRef(c, t, ot_ref);
    if (id) res.lineas += (await c.query('UPDATE albaranes_proveedor_lineas SET ot_id=$3, ot_sugeridas=\'{}\' WHERE tenant_id=$1 AND ot_ref=$2 AND ot_id IS NULL AND NOT stock AND baja_en IS NULL', [t, ot_ref, id])).rowCount;
  }
  // la OT leída del correo (o del aviso) que no se encontró al llegar el albarán
  const leidas = (await c.query(`SELECT a.id, a.datos_extra->>'ot_leida' AS ref FROM albaranes_proveedor a
    WHERE a.tenant_id=$1 AND a.baja_en IS NULL AND coalesce(a.datos_extra->>'ot_leida', '') <> '' AND coalesce(a.fecha, a.modificado_en::date) >= $2
      AND EXISTS (SELECT 1 FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL AND NOT l.comentario AND l.ot_id IS NULL AND NOT l.stock AND l.ot_ref='' AND l.ot_puesta_por IS NULL)`, [t, desde])).rows;
  for (const a of leidas) {
    const id = await otPorRef(c, t, a.ref);
    if (id) res.lineas += (await c.query(`UPDATE albaranes_proveedor_lineas SET ot_id=$2, ot_auto='lector', ot_sugeridas='{}'
      WHERE albaran_id=$1 AND baja_en IS NULL AND NOT comentario AND ot_id IS NULL AND NOT stock AND ot_ref='' AND ot_puesta_por IS NULL`, [a.id, id])).rowCount;
  }
  return res;
}
export async function pendientesOTTaller(t) {
  const c = await pool.connect();
  try { return await pendientesOT(c, t); } finally { c.release(); }
}
const asignar = (c, ids, ot, como) => c.query(`UPDATE albaranes_proveedor_lineas SET ot_id=$2, ot_auto=$3, ot_sugeridas='{}'
  WHERE id = ANY($1) AND ot_id IS NULL AND NOT stock`, [ids, ot, como]);

// ---------- 1. OT automática ----------
export async function autoOT(c, t, { albaranes = null } = {}) {
  const cfg = ((await c.query('SELECT config FROM tenants WHERE id=$1', [t])).rows[0] || {}).config || {};
  const dias = Number((cfg.compras || {}).diasSinOT) || 120;
  const par = [t, hoyMenos(dias)];
  if (albaranes) par.push(albaranes);
  const ls = (await c.query(`SELECT l.id, l.albaran_id, l.referencia, a.fecha::text AS fecha, a.observaciones, a.datos_extra
    FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario AND NOT l.stock AND l.importe_cent > 0
      AND l.ot_id IS NULL AND l.ot_ref = '' AND l.ot_puesta_por IS NULL AND a.fecha >= $2 ${albaranes ? 'AND a.id = ANY($3)' : ''}`, par)).rows;
  const res = { asignadas: 0, porMatricula: 0, porReferencia: 0, sugeridas: 0 };
  if (!ls.length) return res;

  // a) matrícula escrita en el albarán
  const albIds = [...new Set(ls.map(l => l.albaran_id))];
  const textos = new Map((await c.query(`SELECT albaran_id, string_agg(descripcion, ' ') AS t FROM albaranes_proveedor_lineas
    WHERE albaran_id = ANY($1) AND comentario AND baja_en IS NULL GROUP BY albaran_id`, [albIds])).rows.map(r => [r.albaran_id, r.t]));
  const hechas = new Set();
  for (const id of albIds) {
    const l0 = ls.find(l => l.albaran_id === id), x = l0.datos_extra || {};
    const mats = matriculasEn([l0.observaciones, x.matricula, x.pedido, x.observaciones, textos.get(id)].join(' '));
    if (!mats.length) continue;
    const ots = (await c.query(`SELECT o.id, o.estado FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id
      WHERE o.tenant_id=$1 AND v.matricula = ANY($2) AND o.estado <> 'anulada' AND o.entrada IS NOT NULL
        AND o.entrada::date BETWEEN $3::date - 60 AND $3::date + 7`, [t, mats, l0.fecha])).rows;
    const abiertas = ots.filter(o => o.estado === 'abierta');
    const ot = ots.length === 1 ? ots[0] : abiertas.length === 1 ? abiertas[0] : null;
    if (!ot) continue;
    const ids = ls.filter(l => l.albaran_id === id).map(l => l.id);
    const r = await asignar(c, ids, ot.id, 'matricula');
    res.porMatricula += r.rowCount; ids.forEach(i => hechas.add(i));
  }

  // b) referencia vendida en una OT o presupuestada en una OT abierta
  const resto = ls.filter(l => !hechas.has(l.id) && normRef(l.referencia).length >= 5);
  if (resto.length) {
    const refs = [...new Set(resto.map(l => normRef(l.referencia)))];
    const minFecha = resto.reduce((m, l) => l.fecha < m ? l.fecha : m, resto[0].fecha);
    const ventas = (await c.query(`SELECT ol.ot_id, o.entrada::date::text AS entrada, ${SQL_NORM('ol.referencia')} AS r
      FROM ot_lineas ol JOIN ots o ON o.id=ol.ot_id
      WHERE ol.tenant_id=$1 AND ol.baja_en IS NULL AND ol.tipo <> 'mano_obra' AND o.estado <> 'anulada'
        AND o.entrada >= $2::date - 60 AND ${SQL_NORM('ol.referencia')} = ANY($3)`, [t, minFecha, refs])).rows;
    // presupuestos de las OT abiertas (presupuestos_app.csv)
    const pre = (((await c.query("SELECT filas FROM datasets WHERE tenant_id=$1 AND clave='presupuestos_app'", [t])).rows[0] || {}).filas) || [];
    const setRefs = new Set(refs), preOT = new Map();
    for (const f of Array.isArray(pre) ? pre : []) {
      const r = normRef(f.Codigo); if (!setRefs.has(r) || !f.idOT) continue;
      if (!preOT.has(r)) preOT.set(r, new Set());
      preOT.get(r).add(String(f.idOT));
    }
    const idsGem = [...new Set([...preOT.values()].flatMap(s => [...s]))];
    const otPorGem = new Map(idsGem.length ? (await c.query(`SELECT id, origen_id, entrada::date::text AS entrada FROM ots
      WHERE tenant_id=$1 AND origen='gemicar' AND origen_id = ANY($2) AND estado='abierta'`, [t, idsGem])).rows.map(o => [o.origen_id, o]) : []);
    // 01/12/2026 (sin GemiCar): también los presupuestos y albaranes de venta de la app (referencias de material de OT abiertas)
    await c.query('SAVEPOINT pre_app');
    const preApp = (await c.query(`SELECT o.id, o.entrada::date::text AS entrada, x.ref FROM (
        SELECT p.ot_id AS oid, l->>'ref' AS ref FROM presupuestos_rapidos p, jsonb_array_elements(p.lineas) l WHERE p.tenant_id=$1 AND p.estado <> 'anulado' AND p.ot_id IN (SELECT id FROM ots WHERE tenant_id=$1 AND estado='abierta') AND l->>'tipo' <> 'mo'
        UNION ALL SELECT (a.ot_ref::bigint - 900000000)::int, l->>'ref' FROM albaranes_venta a, jsonb_array_elements(a.lineas) l
          WHERE a.tenant_id=$1 AND a.estado <> 'anulado' AND a.ot_ref IN (SELECT (900000000 + id)::text FROM ots WHERE tenant_id=$1 AND estado='abierta') AND l->>'tipo' <> 'mo') x
      JOIN ots o ON o.id=x.oid AND o.tenant_id=$1 AND o.estado='abierta' WHERE coalesce(x.ref,'') <> ''`, [t]).then(async r => { await c.query('RELEASE SAVEPOINT pre_app'); return r; },
        async () => { await c.query('ROLLBACK TO SAVEPOINT pre_app'); return { rows: [] }; })).rows;
    const preAppPor = new Map();
    for (const f of preApp) { const r = normRef(f.ref); if (!setRefs.has(r)) continue; if (!preAppPor.has(r)) preAppPor.set(r, []); preAppPor.get(r).push(f); }
    const sumar = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const porOT = new Map(), sugerir = [];
    for (const l of resto) {
      const r = normRef(l.referencia), desde = sumar(l.fecha, -45), hasta = sumar(l.fecha, 10);
      const cands = new Set(ventas.filter(v => v.r === r && v.entrada >= desde && v.entrada <= hasta).map(v => v.ot_id));
      for (const g of preOT.get(r) || []) { const o = otPorGem.get(g); if (o && (!o.entrada || o.entrada <= hasta)) cands.add(o.id); }
      for (const o of preAppPor.get(r) || []) if (!o.entrada || o.entrada <= hasta) cands.add(o.id);
      if (cands.size === 1) { const ot = [...cands][0]; if (!porOT.has(ot)) porOT.set(ot, []); porOT.get(ot).push(l.id); }
      else if (cands.size > 1) sugerir.push([l.id, [...cands].slice(0, 5)]);
    }
    for (const [ot, ids] of porOT) res.porReferencia += (await asignar(c, ids, ot, 'referencia')).rowCount;
    for (const [id, ots] of sugerir) { await c.query('UPDATE albaranes_proveedor_lineas SET ot_sugeridas=$2 WHERE id=$1 AND ot_id IS NULL', [id, ots]); res.sugeridas++; }
  }
  res.asignadas = res.porMatricula + res.porReferencia;
  return res;
}

// Para las rutas: abre su propia conexión
export async function autoOTTaller(t, opciones) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await autoOT(c, t, opciones); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// ---------- 2. Albaranes leídos del correo ----------
async function proveedorDe(c, t, b) {
  const p = b.proveedor || {};
  const q1 = async (sql, v) => (await c.query(sql, [t, v])).rows;
  let r = [];
  if (/^\d+$/.test(String(p.id || ''))) r = await q1('SELECT id, nombre FROM proveedores WHERE tenant_id=$1 AND id=$2', Number(p.id));   // elegido en la app
  if (!r.length && p.gemicar) r = await q1("SELECT id, nombre FROM proveedores WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", String(p.gemicar));
  if (!r.length && p.nif) r = await q1('SELECT id, nombre FROM proveedores WHERE tenant_id=$1 AND fusionado_en IS NULL AND nif=$2', normRef(p.nif));
  if (!r.length && p.nombre) { r = await q1("SELECT id, nombre FROM proveedores WHERE tenant_id=$1 AND fusionado_en IS NULL AND NOT bloqueado AND nombre LIKE '%'||$2||'%'", String(p.nombre).toUpperCase().trim()); if (r.length > 1) r = []; }
  return r[0] || null;
}
async function buscarAlbaran(c, t, provId, numero) {
  return (await c.query(`SELECT id, origen FROM albaranes_proveedor WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL AND ${SQL_NUM('ref_proveedor')} = $3
    ORDER BY (origen='gemicar') DESC, id LIMIT 1`, [t, provId, normNum(numero)])).rows[0] || null;
}
const cent = v => Math.round((Number(v) || 0) * 100);
const err = (code, msg) => Object.assign(new Error(msg), { code });

// n8n → app: albarán leído del correo. Si ya está el de GemiCar, solo le pasa la OT.
export async function recibirAlbaranLector(t, b) {
  const numero = String(b.numero || '').trim();
  if (!numero) throw err(400, 'Falta el número de albarán');
  const lineas = (Array.isArray(b.lineas) ? b.lineas : []).slice(0, 300);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const prov = await proveedorDe(c, t, b);
    if (!prov) throw err(409, 'No encuentro el proveedor en la app (¿se han importado los proveedores de GemiCar?)');
    const otId = b.ot ? await otDe(c, t, b.ot) : null;
    const extra = { pedido: String(b.pedido || ''), matricula: String(b.matricula || '').toUpperCase(), pedido_por: String(b.pedido_por || ''), observaciones: String(b.observaciones || ''), fuente: String(b.fuente || 'correo'), ot_leida: String(b.ot || '') };
    const ex = await buscarAlbaran(c, t, prov.id, numero);
    let albId, nuevo = false;
    if (ex) {
      albId = ex.id;
      await c.query("UPDATE albaranes_proveedor SET datos_extra = datos_extra || $2::jsonb, leido_en = coalesce(leido_en, now()) WHERE id=$1", [albId, JSON.stringify(extra)]);
    } else {
      nuevo = true;
      albId = (await c.query(`INSERT INTO albaranes_proveedor(tenant_id, origen, origen_id, proveedor_id, ref_proveedor, fecha, estado, base_cent, iva_cent, total_cent, observaciones, datos_extra, leido_en)
        VALUES ($1,'lector',$2,$3,$4,$5,'pendiente',$6,$7,$8,$9,$10,now()) RETURNING id`,
        [t, prov.id + ':' + normNum(numero), prov.id, numero, /^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha || '')) ? b.fecha : null,
          cent(b.base != null ? b.base : b.neto), cent(b.iva), cent(b.total), String(b.observaciones || '').slice(0, 2000), JSON.stringify(extra)])).rows[0].id;
      let i = 0;
      for (const l of lineas) {
        i++;
        const uds = Number(l.unidades) || 0, precio = Number(l.precio) || 0, dto = Number(l.dto) || 0;
        const imp = l.importe != null ? cent(l.importe) : Math.round(uds * precio * (1 - dto / 100) * 100);
        await c.query(`INSERT INTO albaranes_proveedor_lineas(tenant_id, origen, origen_id, albaran_id, referencia, descripcion, unidades, precio, dto_pct, iva_pct, importe_cent, ot_id, ot_auto, stock)
          VALUES ($1,'lector',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [t, albId + ':' + i, albId, String(l.referencia || '').toUpperCase().trim().slice(0, 60), String(l.descripcion || '').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 300),
            uds, precio, dto, l.iva != null ? Number(l.iva) : 21, imp, otId, otId ? 'lector' : '', !otId && !!b.stock]);
      }
    }
    // la OT del albarán leído pasa a las líneas sin OT (también a las de GemiCar si ya estaba)
    if (ex && (otId || b.stock)) {
      await c.query(`UPDATE albaranes_proveedor_lineas SET ot_id=$2, stock=$3, ot_auto='lector', ot_sugeridas='{}'
        WHERE albaran_id=$1 AND baja_en IS NULL AND NOT comentario AND ot_id IS NULL AND ot_ref='' AND NOT stock`, [albId, otId, !otId]);
    }
    const auto = otId || b.stock ? null : await autoOT(c, t, { albaranes: [albId] });
    if (nuevo) await enlazar(c, t); // materiales: las piezas que no existen se crean solas
    await c.query('COMMIT');
    return { ok: true, albaran: albId, nuevo, enGemicar: !!ex && ex.origen === 'gemicar', proveedor: prov.nombre, ot: otId ? String(b.ot) : '', auto };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// n8n → app: la OT (o almacén) elegida en el aviso del albarán. No pisa una OT puesta a mano en la app.
export async function otAlbaranLector(t, b) {
  const numero = String(b.numero || '').trim();
  if (!numero) throw err(400, 'Falta el número de albarán');
  const c = await pool.connect();
  try {
    const prov = await proveedorDe(c, t, b);
    if (!prov) throw err(409, 'No encuentro el proveedor en la app');
    const a = await buscarAlbaran(c, t, prov.id, numero);
    if (!a) throw err(404, 'El albarán ' + numero + ' no está en la app');
    const otId = b.stock ? null : await otDe(c, t, b.ot);
    if (!b.stock && !otId) throw err(400, 'No encuentro la OT ' + (b.ot || ''));
    const r = await c.query(`UPDATE albaranes_proveedor_lineas SET ot_id=$2, stock=$3, ot_auto='aviso', ot_sugeridas='{}'
      WHERE albaran_id=$1 AND baja_en IS NULL AND NOT comentario AND ot_ref='' AND ot_puesta_por IS NULL`, [a.id, otId, !otId]);
    return { ok: true, albaran: a.id, lineas: r.rowCount };
  } finally { c.release(); }
}

// Al llegar las líneas de GemiCar de un albarán que se leyó antes del correo: pasan la OT (o almacén) y las del lector quedan de baja
export async function unirLector(c, t, albIds) {
  let unidos = 0;
  for (const alb of albIds) {
    const lec = (await c.query(`SELECT referencia, ot_id, ot_auto, stock, ot_puesta_por, ot_puesta_en FROM albaranes_proveedor_lineas
      WHERE albaran_id=$1 AND origen='lector' AND baja_en IS NULL`, [alb])).rows;
    if (!lec.length) continue;
    const libres = `albaran_id=$1 AND origen='gemicar' AND baja_en IS NULL AND NOT comentario AND ot_id IS NULL AND ot_ref='' AND NOT stock`;
    const ots = [...new Set(lec.filter(x => x.ot_id).map(x => x.ot_id))];
    const conDato = lec.filter(x => x.ot_id || x.stock);
    const como = x => x.ot_puesta_por ? '' : (x.ot_auto || 'lector');
    if (ots.length === 1 && !lec.some(x => x.stock)) {
      const x = lec.find(y => y.ot_id);
      await c.query(`UPDATE albaranes_proveedor_lineas SET ot_id=$2, ot_auto=$3, ot_puesta_por=$4, ot_puesta_en=$5, ot_sugeridas='{}' WHERE ${libres}`, [alb, x.ot_id, como(x), x.ot_puesta_por, x.ot_puesta_en]);
    } else if (lec.every(x => x.stock)) {
      const x = lec[0];
      await c.query(`UPDATE albaranes_proveedor_lineas SET stock=true, ot_auto=$2, ot_puesta_por=$3, ot_puesta_en=$4 WHERE ${libres}`, [alb, como(x), x.ot_puesta_por, x.ot_puesta_en]);
    } else {
      for (const x of conDato) {
        await c.query(`UPDATE albaranes_proveedor_lineas SET ot_id=$3, stock=$4, ot_auto=$5, ot_puesta_por=$6, ot_puesta_en=$7, ot_sugeridas='{}'
          WHERE ${libres} AND ${SQL_NORM('referencia')} = $2`, [alb, normRef(x.referencia), x.ot_id, x.stock, como(x), x.ot_puesta_por, x.ot_puesta_en]);
      }
    }
    await c.query("UPDATE albaranes_proveedor_lineas SET baja_en=now() WHERE albaran_id=$1 AND origen='lector' AND baja_en IS NULL", [alb]);
    await c.query('UPDATE albaranes_proveedor SET unido_en = coalesce(unido_en, now()) WHERE id=$1', [alb]);
    unidos++;
  }
  return unidos;
}

// Un albarán de GemiCar que llega por primera vez: si ya estaba el leído del correo, se convierte en el de GemiCar
export async function adoptarLector(c, t, provId, refProveedor, gemicarId) {
  if (!provId || !normNum(refProveedor)) return null;
  const l = (await c.query(`SELECT id FROM albaranes_proveedor WHERE tenant_id=$1 AND origen='lector' AND proveedor_id=$2 AND baja_en IS NULL AND ${SQL_NUM('ref_proveedor')} = $3 LIMIT 1`,
    [t, provId, normNum(refProveedor)])).rows[0];
  if (!l) return null;
  await c.query("UPDATE albaranes_proveedor SET origen='gemicar', origen_id=$2 WHERE id=$1", [l.id, String(gemicarId)]);
  return l.id;
}
