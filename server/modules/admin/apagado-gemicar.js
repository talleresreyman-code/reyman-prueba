// Apagado de GemiCar (25/11/2026, José: «en dos días eliminamos definitivamente GemiCar»).
// Orden del último día: 1) en OFICINA2, cierre_gemicar.ps1 (volcado completo + facturas de venta + copia .bak);
// 2) aquí, «Comprobar» (no cambia nada); 3) «Apagar GemiCar».
// Al apagar, las OT abiertas de GemiCar pasan a ser OT de la app con su mismo número (1-A-…): su referencia interna cambia del
// idOT de GemiCar a 900000000 + id y se cambia en todas las tablas que la guardan (notas, fichajes, fotos, recepción, citas…).
// Desde ese momento la app no lee nada de GemiCar (tenants.config.gemicar.apagado) y las OT nuevas siguen la serie A.
// Las OT cerradas de GemiCar se quedan como histórico (origen 'gemicar').
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { datasetGemicar, olvidarApagado } from '../taller/routes.js';

const BASE_ID = 900000000;
// Tablas con la referencia de la OT (idOT) en texto. No están las que guardan el número de OT escrito (compras) ni las colas
// de GemiCar (gemicar_situaciones, gemicar_albaranes), que se quedan como estaban (histórico).
// Tampoco documentos (01/12/2026): un documento emitido no se puede modificar (disparador documentos_inmutable), así que los
// emitidos antes del apagado conservan la referencia de GemiCar; el expediente de la OT los encuentra también por su número.
export const TABLAS_REF = [
  ['fichajes', 'ot_id'], ['ot_medios', 'ot_id'], ['vigilante_ot', 'ot_id'], ['ot_notas', 'ot_id'], ['biblioteca', 'ot_id'], ['ot_informes', 'ot_id'],
  ['libros_mantenimiento', 'ot_id'], ['ot_info_cliente', 'ot_id'], ['plan_asignaciones', 'ot_id'], ['rev_inspecciones', 'ot_id'], ['ot_situaciones_log', 'ot_id'],
  ['plan_ot', 'ot_id'], ['ot_lineas_hechas', 'ot_id'], ['ot_telefonos', 'ot_id'], ['ot_plazas', 'ot_id'], ['ot_recepciones', 'ot_ref'], ['citas', 'ot_ref'],
  ['presupuesto_aceptaciones', 'ot_id'], ['cortesia_prestamos', 'ot_ref'], ['gases_cargas', 'ot_ref'], ['ot_comprobaciones', 'ot_ref'], ['trabajos_aplazados', 'ot_id'],
  ['ot_calidad_exigir', 'ot_ref'], ['ot_fuera_taller', 'ot_ref'], ['avisos_envios', 'ot_ref'], ['whatsapp_envios', 'ot_ref'],
  ['ot_sit_recambios', 'ot_ref'], ['ot_datos_app', 'ot_ref'], ['albaranes_venta', 'ot_ref'], ['llamadas_fijo', 'ot_ref']
];

// Referencias con las que buscar los documentos de una OT: la de la app y, si era de GemiCar, la que tenía antes del apagado
export async function refsOT(tenantId, ref) {
  ref = String(ref || '');
  const n = Number(ref);
  if (n >= BASE_ID) {
    const o = await one('SELECT origen_id FROM ots WHERE tenant_id=$1 AND id=$2', [tenantId, n - BASE_ID]).catch(() => null);
    if (o && /^gc:/.test(String(o.origen_id || ''))) return [ref, String(o.origen_id).slice(3)];
  }
  return [ref];
}

export const apagado = tenant => !!(((tenant && tenant.config) || {}).gemicar || {}).apagado;

// Comprobación (no cambia nada)
export async function comprobar(tenant) {
  const t = tenant.id;
  const ds = await datasetGemicar(t, 'ots_abiertas');
  const abiertasGC = ((ds && ds.filas) || []).filter(f => String(f.Estado) === '0' && Number(f.idOT) < BASE_ID);
  const enApp = await all("SELECT id, origen_id, serie, numero FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND estado='abierta'", [t]);
  const setApp = new Set(enApp.map(o => String(o.origen_id)));
  const faltan = abiertasGC.filter(f => !setApp.has(String(f.idOT))).map(f => ({ idOT: String(f.idOT), num: f.NumOT, mat: f.Matricula }));
  const setGC = new Set(abiertasGC.map(f => String(f.idOT)));
  const cerrarEnApp = enApp.filter(o => ds && !setGC.has(String(o.origen_id))).map(o => ({ idOT: o.origen_id, num: '1-' + o.serie + '-' + o.numero }));
  // trabajos: los fichajes de las OT abiertas apuntan a la línea de GemiCar; tiene que existir en ot_trabajos para pasarlos
  const tr = await one(`SELECT count(DISTINCT f.linea_id)::int AS lineas,
      count(DISTINCT f.linea_id) FILTER (WHERE EXISTS (SELECT 1 FROM ot_trabajos w JOIN ots o ON o.id=w.ot_id WHERE w.tenant_id=f.tenant_id AND o.origen='gemicar' AND o.origen_id=f.ot_id AND w.origen='gemicar' AND w.origen_id=f.linea_id))::int AS encontradas
    FROM fichajes f WHERE f.tenant_id=$1 AND f.linea_id <> '' AND f.linea_id::text !~ '^9[0-9]{8}$' AND f.ot_id IN (SELECT origen_id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND estado='abierta')`, [t]).catch(() => ({ lineas: 0, encontradas: 0 }));
  const ult = await one("SELECT max(modificado_en) AS ots, (SELECT count(*)::int FROM gemicar_facturas WHERE tenant_id=$1) AS facturas, (SELECT max(fecha) FROM gemicar_facturas WHERE tenant_id=$1) AS ult_factura FROM ots WHERE tenant_id=$1 AND origen='gemicar'", [t]).catch(() => ({}));
  const colas = await one(`SELECT (SELECT count(*)::int FROM gemicar_situaciones WHERE tenant_id=$1 AND estado IN ('pendiente','bloqueada')) AS situaciones,
    (SELECT count(*)::int FROM gemicar_albaranes WHERE tenant_id=$1 AND estado IN ('pendiente','bloqueada')) AS albaranes`, [t]).catch(() => ({ situaciones: 0, albaranes: 0 }));
  const avisos = [];
  if (faltan.length) avisos.push(faltan.length + ' OT abiertas en GemiCar todavía no están en la app: lanza antes cierre_gemicar.ps1 (volcado completo)');
  if (!ult.facturas) avisos.push('Todavía no ha llegado el histórico de facturas de venta (paso 2 de cierre_gemicar.ps1)');
  if (colas.situaciones || colas.albaranes) avisos.push('Hay peticiones a GemiCar sin aplicar (' + colas.situaciones + ' situaciones, ' + colas.albaranes + ' albaranes): se anularán al apagar');
  if (tr.lineas && tr.encontradas < tr.lineas) avisos.push((tr.lineas - tr.encontradas) + ' trabajos fichados no se encuentran en la app: esos fichajes se conservan, pero no saldrán en su trabajo');
  return { ok: true, apagado: apagado(tenant), en: ((tenant.config || {}).gemicar || {}).en || null, abiertasGemicar: abiertasGC.length, abiertasApp: enApp.length, faltan, cerrarEnApp,
    trabajosFichados: tr, ultimaImportacion: ult.ots, facturas: ult.facturas || 0, ultimaFactura: ult.ult_factura, colas, avisos, listo: !faltan.length && !!ult.facturas };
}

// Apagar (una sola vez; todo o nada)
export async function apagar(tenant, user, { forzar = false } = {}) {
  const t = tenant.id;
  if (apagado(tenant)) return { ok: false, code: 409, error: 'GemiCar ya está apagado' };
  const comp = await comprobar(tenant);
  if (!comp.listo && !forzar) return { ok: false, code: 409, error: 'Antes de apagar: ' + comp.avisos.join(' · '), comprobacion: comp };
  const c = await pool.connect();
  const res = { ots: 0, refs: 0, lineas: 0 };
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(4202, $1)', [t]);
    // lo opcional va en un punto de guardado: si falla, no tumba todo lo demás
    let sp = 0;
    const opc = async (sql, par) => { const n = 'sp' + (++sp); await c.query('SAVEPOINT ' + n); try { const r = await c.query(sql, par); await c.query('RELEASE SAVEPOINT ' + n); return r; } catch (e) { await c.query('ROLLBACK TO SAVEPOINT ' + n); return { rowCount: 0, error: e.message }; } };
    // OT de GemiCar que en GemiCar ya están cerradas pero aquí siguen abiertas: se cierran
    for (const o of comp.cerrarEnApp) await c.query("UPDATE ots SET estado='cerrada', modificado_en=now() WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, String(o.idOT)]);
    const det = new Map((((await datasetGemicar(t, 'ots_detalle')) || {}).filas || []).map(f => [String(f.idOT), f]));
    const ots = (await c.query("SELECT id, origen_id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND estado='abierta'", [t])).rows;
    for (const o of ots) {
      const viejo = String(o.origen_id), nuevo = String(BASE_ID + Number(o.id));
      // situación de recambios de GemiCar → la de la app (si no tenía ya una puesta en la app)
      const d = det.get(viejo);
      if (d && Number(d.idSitRecambios) > 0) await opc('INSERT INTO ot_sit_recambios(tenant_id, ot_ref, estado) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [t, viejo, String(d.SitRecambios || '').trim()]);
      for (const [tabla, col] of TABLAS_REF) {
        const r = await c.query(`UPDATE ${tabla} SET ${col}=$3 WHERE tenant_id=$1 AND ${col}=$2`, [t, viejo, nuevo]);
        res.refs += r.rowCount;
      }
      // fichajes y trabajos hechos: de la línea de GemiCar a la del trabajo en la app
      for (const w of (await c.query("SELECT id, origen_id FROM ot_trabajos WHERE tenant_id=$1 AND ot_id=$2 AND origen='gemicar'", [t, o.id])).rows) {
        const lv = String(w.origen_id), ln = String(BASE_ID + Number(w.id));
        res.lineas += (await c.query('UPDATE fichajes SET linea_id=$4 WHERE tenant_id=$1 AND ot_id=$2 AND linea_id=$3', [t, nuevo, lv, ln])).rowCount;
        await opc('UPDATE ot_lineas_hechas SET linea_id=$4 WHERE tenant_id=$1 AND ot_id=$2 AND linea_id=$3', [t, nuevo, lv, ln]);
      }
      await c.query("UPDATE ots SET origen='app', origen_id=$3, prueba=false, modificado_en=now() WHERE tenant_id=$1 AND id=$2", [t, o.id, 'gc:' + viejo]);
      res.ots++;
    }
    for (const tb of ['gemicar_situaciones', 'gemicar_albaranes']) {
      const r = await opc(`UPDATE ${tb} SET estado='anulada', resultado_en=now(), detalle='GemiCar apagado' WHERE tenant_id=$1 AND estado IN ('pendiente','bloqueada')`, [t]);
      if (r.error) await opc(`UPDATE ${tb} SET estado='anulada' WHERE tenant_id=$1 AND estado IN ('pendiente','bloqueada')`, [t]);
    }
    // configuración: GemiCar apagado; OT reales en la serie A siguiendo la numeración de GemiCar
    const ult = Number((await c.query("SELECT max(numero) AS n FROM ots WHERE tenant_id=$1 AND serie='A'", [t])).rows[0].n) || 0;
    const cfg = (await c.query('SELECT config FROM tenants WHERE id=$1 FOR UPDATE', [t])).rows[0].config || {};
    cfg.gemicar = Object.assign({}, cfg.gemicar, { apagado: true, en: new Date().toISOString(), por: user ? user.id : null, resumen: res });
    cfg.taller = Object.assign({}, cfg.taller, { otsReales: true });
    cfg.numeracion = Object.assign({}, cfg.numeracion, { otSiguiente: Math.max(Number((cfg.numeracion || {}).otSiguiente) || 0, ult + 1) });
    await c.query('UPDATE tenants SET config=$2 WHERE id=$1', [t, cfg]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  olvidarApagado(t);
  await auditar(t, user ? user.id : null, 'gemicar_apagado', res);
  return { ok: true, ...res };
}

export function registrarApagado(app) {
  const pre = { preHandler: requiere('admin.actualizar') };
  app.get('/api/admin/gemicar/apagado', pre, async req => comprobar(req.tenant));
  app.post('/api/admin/gemicar/apagado', pre, async (req, reply) => {
    const b = req.body || {};
    if (b.confirmo !== 'APAGAR') return reply.code(400).send({ ok: false, error: 'Escribe APAGAR para confirmar' });
    const r = await apagar(req.tenant, req.user, { forzar: !!b.forzar });
    return r.ok ? r : reply.code(r.code || 400).send(r);
  });
}
