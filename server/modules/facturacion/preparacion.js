// Facturación · «Estado de preparación» (batería de pruebas en el entorno de pruebas) y «Pasar a producción».
// La mayoría de las pruebas se comprueban solas con lo que ya hay en pruebas; otras se lanzan con un botón (idempotencia,
// dos emisiones a la vez) y unas pocas las marca José a mano (cotejo del QR en la AEAT, totales iguales a GemiCar).
import { q, all } from '../../db.js';
import { fac, log, emisorDe, hayClaveMaestra, asegurarSeries } from './base.js';
import { crearBorrador, emitirBorrador, proveedorDe, cuadreXml, configFacturacion } from './emision.js';
import { comprobarTotp } from '../seguridad/routes.js';
import { notificar } from '../../push.js';

export const PRUEBAS = [
  ['f1', 'Factura normal (F1) de una OT con material y mano de obra: aceptada y con QR'],
  ['varias', 'Factura de varias OT o albaranes (flota): aceptada'],
  ['f2', 'Factura simplificada (F2) sin NIF: aceptada'],
  ['r_i', 'Rectificativa por diferencias: aceptada'],
  ['r_s', 'Rectificativa por sustitución: aceptada'],
  ['anulacion', 'Anulación: aceptada'],
  ['subsanacion', 'Subsanación (corregir nombre o NIF de una factura ya enviada) aceptada'],
  ['caida', 'Caída simulada → justificante provisional → reenvío con incidencia aceptado'],
  ['idempotencia', 'Reintento con la misma clave: sin duplicados'],
  ['concurrencia', 'Dos emisiones a la vez: sin huecos ni números repetidos'],
  ['webhook', 'Respuesta recibida por el webhook y por la consulta de respaldo'],
  ['xml', 'XML guardados y cuadrados con las facturas aceptadas'],
  ['gemicar', 'Totales iguales a GemiCar al céntimo en 50 facturas reales (a mano)'],
  ['qr', 'El QR del PDF se coteja en la web de la AEAT de pruebas (a mano)']
];
const MANUALES = ['gemicar', 'qr'];
export const COMPROBACIONES = [
  ['bateria', 'Batería de pruebas completa'],
  ['clave_prod', 'API key de producción guardada y «Probar conexión» correcta'],
  ['clave_maestra', 'Clave maestra del servidor puesta (FAC_CLAVE_MAESTRA)'],
  ['representacion', 'Modelo de representación del NIF firmado y subido a Verifacti'],
  ['plan', 'Plan de Verifacti contratado (y tarifa startup pedida a soporte)'],
  ['declaracion', 'Declaración responsable redactada, firmada y visible en la app'],
  ['series', 'Series de producción confirmadas con la gestoría'],
  ['copias', 'Copias de la base de datos cada hora fuera del VPS'],
  ['restaurar', '«Volver a una copia anterior» bloqueado con facturas reales'],
  ['corte', 'Fecha de corte acordada: GemiCar deja de facturar ese mismo día']
];
const MANUALES_PROD = ['representacion', 'plan', 'declaracion', 'series', 'copias', 'corte'];

// Pruebas que se comprueban con los datos de pruebas
async function automaticas(t) {
  return fac(t, async c => {
    const acept = "('aceptado','aceptado_errores')";
    const ok = async (sql, p = []) => !!(await c.one(sql, [t, ...p]));
    const r = {};
    r.f1 = await ok(`SELECT 1 FROM fac_facturas f JOIN fac_estado_actual e ON e.factura_id=f.id AND e.operacion='alta' WHERE f.tenant_id=$1 AND f.entorno='test' AND f.tipo_factura='F1' AND e.estado='aceptado'
      AND EXISTS (SELECT 1 FROM fac_registro_eventos x JOIN fac_registros rr ON rr.id=x.registro_id WHERE rr.factura_id=f.id AND (x.qr_imagen<>'' OR x.qr_url<>''))
      AND EXISTS (SELECT 1 FROM fac_factura_lineas l WHERE l.factura_id=f.id AND l.tipo='mano_obra') AND EXISTS (SELECT 1 FROM fac_factura_lineas l WHERE l.factura_id=f.id AND l.tipo='material')`);
    r.varias = await ok(`SELECT 1 FROM fac_facturas f JOIN fac_estado_actual e ON e.factura_id=f.id AND e.operacion='alta' WHERE f.tenant_id=$1 AND f.entorno='test' AND e.estado IN ${acept} AND jsonb_array_length(coalesce(f.origen->'ots','[]'::jsonb)) >= 2`);
    r.f2 = await ok(`SELECT 1 FROM fac_facturas f JOIN fac_estado_actual e ON e.factura_id=f.id AND e.operacion='alta' WHERE f.tenant_id=$1 AND f.entorno='test' AND f.tipo_factura='F2' AND e.estado IN ${acept}`);
    r.r_i = await ok(`SELECT 1 FROM fac_facturas f JOIN fac_estado_actual e ON e.factura_id=f.id AND e.operacion='alta' WHERE f.tenant_id=$1 AND f.entorno='test' AND f.tipo_factura LIKE 'R%' AND f.rectifica->>'modo'='I' AND e.estado IN ${acept}`);
    r.r_s = await ok(`SELECT 1 FROM fac_facturas f JOIN fac_estado_actual e ON e.factura_id=f.id AND e.operacion='alta' WHERE f.tenant_id=$1 AND f.entorno='test' AND f.tipo_factura LIKE 'R%' AND f.rectifica->>'modo'='S' AND e.estado IN ${acept}`);
    r.anulacion = await ok(`SELECT 1 FROM fac_estado_actual e WHERE e.tenant_id=$1 AND e.entorno='test' AND e.operacion='anulacion' AND e.estado IN ${acept}`);
    r.subsanacion = await ok(`SELECT 1 FROM fac_estado_actual s WHERE s.tenant_id=$1 AND s.entorno='test' AND s.operacion='subsanacion' AND s.estado='aceptado'`);
    r.caida = await ok(`SELECT 1 FROM fac_estado_actual e WHERE e.tenant_id=$1 AND e.entorno='test' AND e.operacion='alta' AND e.estado IN ${acept}
      AND EXISTS (SELECT 1 FROM fac_registro_eventos x WHERE x.registro_id=e.registro_id AND x.estado='error_envio' AND x.incidencia)
      AND EXISTS (SELECT 1 FROM fac_registro_eventos x WHERE x.registro_id=e.registro_id AND x.estado IN ${acept} AND x.incidencia)`);
    r.webhook = await ok(`SELECT 1 FROM fac_registro_eventos WHERE tenant_id=$1 AND entorno='test' AND via='webhook'`) && await ok(`SELECT 1 FROM fac_registro_eventos WHERE tenant_id=$1 AND entorno='test' AND via='consulta'`);
    return r;
  });
}

export async function estadoPreparacion(tenant) {
  const t = tenant.id;
  const auto = await automaticas(t);
  const guard = await fac(t, async c => c.q('SELECT * FROM fac_pruebas WHERE tenant_id=$1', [t]));
  const nombres = Object.fromEntries((await all('SELECT id, nombre FROM users WHERE tenant_id=$1', [t])).map(u => [u.id, u.nombre]));
  for (const x of guard) x.nombre = nombres[x.user_id] || '';
  const g = Object.fromEntries(guard.map(x => [x.prueba, x]));
  const cx = await cuadreXml(tenant, 'test');
  auto.xml = cx.aceptados > 0 && cx.xml >= cx.aceptados;
  { const { ultimoFalloXml } = await import('./emision.js'); const fx = ultimoFalloXml(t);
    cx.nota = 'XML ' + cx.xml + ' de ' + cx.aceptados + (!auto.xml && fx ? ' · último fallo (' + fx.factura + '): ' + (fx.http ? 'HTTP ' + fx.http + ' ' : '') + (fx.error || '') + (fx.muestra ? ' · «' + fx.muestra + '»' : '') : ''); }
  const pruebas = PRUEBAS.map(([k, t0]) => {
    const x = g[k];
    const okv = k in auto ? auto[k] : !!(x && x.ok);
    return { clave: k, texto: t0, ok: okv, manual: MANUALES.includes(k), lanzable: ['idempotencia', 'concurrencia'].includes(k), detalle: x ? x.detalle : (k === 'xml' ? cx : {}), quien: x ? x.nombre : '', en: x ? x.en : null };
  });
  const bateria = pruebas.every(p => p.ok);
  const info = await fac(t, async c => {
    const e = await emisorDe(c, tenant);
    const prod = await c.one("SELECT * FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND entorno='prod' AND activo", [t, e.id]);
    return { e, prod };
  });
  const auto2 = { bateria, clave_maestra: hayClaveMaestra(), restaurar: true,
    clave_prod: !!(info.prod && info.prod.clave_cifrada && ((info.prod.opciones || {}).ultimaPrueba || {}).ok) };
  const comprobaciones = COMPROBACIONES.map(([k, t0]) => {
    const x = g['prod:' + k];
    return { clave: k, texto: t0, ok: k in auto2 ? auto2[k] : !!(x && x.ok), manual: MANUALES_PROD.includes(k), detalle: x ? x.detalle : {}, quien: x ? x.nombre : '', en: x ? x.en : null };
  });
  return { entorno: info.e.entorno, activadoEn: info.e.activadoEn, pruebas, comprobaciones, listo: comprobaciones.every(x => x.ok) };
}

export async function marcar(tenant, user, clave, ok, detalle = {}) {
  const valida = MANUALES.includes(clave) || (clave.startsWith('prod:') && MANUALES_PROD.includes(clave.slice(5)));
  if (!valida) throw Object.assign(new Error('Esa comprobación no se marca a mano'), { code: 400 });
  const t = tenant.id;
  await fac(t, async c => {
    const e = await emisorDe(c, tenant);
    await c.query(`INSERT INTO fac_pruebas(tenant_id, prueba, ok, detalle, user_id, en) VALUES ($1,$2,$3,$4,$5,now()) ON CONFLICT (tenant_id, prueba) DO UPDATE SET ok=EXCLUDED.ok, detalle=EXCLUDED.detalle, user_id=EXCLUDED.user_id, en=now()`,
      [t, clave, !!ok, detalle || {}, user.id]);
    await log(c, t, e.entorno, { user, accion: 'preparacion_marcar', detalle: { clave, ok: !!ok } });
  });
}
async function guardarPrueba(t, user, clave, ok, detalle) {
  await fac(t, async c => c.query(`INSERT INTO fac_pruebas(tenant_id, prueba, ok, detalle, user_id, en) VALUES ($1,$2,$3,$4,$5,now()) ON CONFLICT (tenant_id, prueba) DO UPDATE SET ok=EXCLUDED.ok, detalle=EXCLUDED.detalle, user_id=EXCLUDED.user_id, en=now()`,
    [t, clave, !!ok, detalle || {}, user ? user.id : null]));
}

// Pruebas que se lanzan con un botón (solo en pruebas)
export async function lanzar(tenant, user, clave) {
  const t = tenant.id;
  const e = await fac(t, c => emisorDe(c, tenant));
  if (e.entorno !== 'test') throw Object.assign(new Error('Las pruebas solo se lanzan en el entorno de pruebas'), { code: 409 });
  if (clave === 'concurrencia') {
    // dos facturas simplificadas emitidas a la vez por dos «usuarios»: números seguidos, sin repetir ni saltar
    const linea = [{ tipo: 'mano_obra', descripcion: 'PRUEBA CONCURRENCIA', cantidad: '0.1', precio: '10', iva_pct: 21 }];
    const [b1, b2] = await Promise.all([crearBorrador(tenant, user, { lineas: linea, tipo: 'F2' }), crearBorrador(tenant, user, { lineas: linea, tipo: 'F2' })]);
    const [r1, r2] = await Promise.all([emitirBorrador(tenant, user, b1), emitirBorrador(tenant, user, b2)]);
    const ns = await fac(t, async c => c.q('SELECT num_secuencia, serie_id FROM fac_facturas WHERE id = ANY($1) ORDER BY num_secuencia', [[r1.facturaId, r2.facturaId]]));
    const ok = ns.length === 2 && ns[0].serie_id === ns[1].serie_id && ns[1].num_secuencia === ns[0].num_secuencia + 1;
    await guardarPrueba(t, user, clave, ok, { numeros: [r1.numero, r2.numero] });
    return { ok, detalle: [r1.numero, r2.numero].join(' y ') };
  }
  if (clave === 'idempotencia') {
    const x = await fac(t, async c => c.one(`SELECT r.clave_idempotencia, ev.enviado, ev.uuid_proveedor FROM fac_registros r JOIN fac_registro_eventos ev ON ev.registro_id=r.id
      WHERE r.tenant_id=$1 AND r.entorno='test' AND r.operacion='alta' AND ev.enviado IS NOT NULL AND ev.uuid_proveedor<>'' AND NOT ev.incidencia ORDER BY ev.id DESC LIMIT 1`, [t]));
    if (!x) throw Object.assign(new Error('Primero emite alguna factura de prueba que llegue a Verifacti'), { code: 409 });
    const prov = await proveedorDe(tenant, 'test');
    if (prov.error) throw Object.assign(new Error(prov.error), { code: 400 });
    const res = await prov.api.emitirAlta(x.enviado, x.clave_idempotencia);
    const ok = (res.ok && (res.repetida || res.norm.uuid === x.uuid_proveedor)) || res.http === 409;
    await guardarPrueba(t, user, clave, ok, { http: res.http, uuid: res.norm.uuid, original: x.uuid_proveedor, repetida: res.repetida });
    return { ok, detalle: ok ? 'Verifacti devolvió el mismo registro: no se duplica' : 'Respuesta ' + res.http + ': ' + (res.error || res.norm.uuid) };
  }
  throw Object.assign(new Error('Esa prueba no se lanza con botón'), { code: 400 });
}

// «Pasar a producción»: solo las personas de la lista, con la lista en verde, la frase de confirmación y el código de la app de verificación
export async function pasarAProduccion(tenant, user, { frase = '', codigo = '' } = {}, req = null) {
  const t = tenant.id, cfg = configFacturacion(tenant);
  if (!(cfg.produccion || []).map(Number).includes(Number(user.id))) throw Object.assign(new Error('Solo las personas autorizadas pueden activar la facturación real'), { code: 403 });
  const est = await estadoPreparacion(tenant);
  if (est.entorno === 'prod') throw Object.assign(new Error('La facturación real ya está activada'), { code: 409 });
  if (!est.listo) throw Object.assign(new Error('Falta algo de la lista: ' + est.comprobaciones.filter(x => !x.ok).map(x => x.texto).join(' · ')), { code: 409 });
  if (String(frase).trim().toUpperCase() !== 'ACTIVAR FACTURACION REAL') throw Object.assign(new Error('Escribe exactamente: ACTIVAR FACTURACION REAL'), { code: 400 });
  const u = await (await import('../../db.js')).one('SELECT mfa_metodo, mfa_secreto, mfa_ultimo_paso FROM users WHERE id=$1', [user.id]);
  if (!u || u.mfa_metodo !== 'totp' || !u.mfa_secreto || !comprobarTotp(u.mfa_secreto, String(codigo).replace(/\D/g, '').padStart(6, '0').slice(-6), u.mfa_ultimo_paso))
    throw Object.assign(new Error('El código de la app de verificación no es correcto'), { code: 403 });
  await fac(t, async c => {
    const e = await emisorDe(c, tenant);
    await c.query("UPDATE fac_entorno SET entorno='prod', activado_por=$3, activado_en=now() WHERE tenant_id=$1 AND emisor_id=$2", [t, e.id, user.id]);
    e.entorno = 'prod';
    await asegurarSeries(c, t, e);
    await c.query("UPDATE fac_series SET activa=(entorno='prod') WHERE tenant_id=$1 AND emisor_id=$2", [t, e.id]);
    await log(c, t, 'prod', { user, accion: 'pasar_a_produccion', detalle: { pruebas: est.pruebas.map(p => p.clave) }, req });
  });
  await q(`INSERT INTO avisos(tenant_id, categoria, prioridad, titulo, detalle, origen, ref, estado) VALUES ($1,'facturacion','urgente',$2,$3,'Facturación',$4,'pendiente')`,
    [t, '🧾 Facturación real activada', 'Desde ahora la app factura en real y envía a Hacienda por Verifacti (VERI*FACTU). Activado por ' + user.nombre + '. GemiCar no debe facturar más.', 'facprep:prod:' + Date.now()]).catch(() => {});
  notificar(tenant, { permiso: 'facturacion.ver' }, { titulo: '🧾 Facturación real activada', cuerpo: 'La app factura en real desde ahora', url: '/#/facturacion' }).catch(() => {});
  return { ok: true };
}

// «Vaciar pruebas»: borra los datos de pruebas (nunca toca producción)
export async function vaciarPruebas(tenant, user) {
  const t = tenant.id;
  return fac(t, async c => {
    await c.query("SELECT set_config('app.fac_vaciar', 'si', true)");
    const n = {};
    for (const tb of ['fac_registro_eventos', 'fac_xml', 'fac_registros', 'fac_cobros', 'fac_factura_lineas', 'fac_facturas', 'fac_borradores']) n[tb] = (await c.query(`DELETE FROM ${tb} WHERE tenant_id=$1 AND entorno='test'`, [t])).rowCount;
    await c.query("UPDATE fac_series SET siguiente=1 WHERE tenant_id=$1 AND entorno='test'", [t]);
    await c.query("DELETE FROM fac_pruebas WHERE tenant_id=$1 AND prueba NOT LIKE 'prod:%'", [t]);
    await c.query("DELETE FROM fac_log WHERE tenant_id=$1 AND entorno='test'", [t]);
    await log(c, t, 'test', { user, accion: 'vaciar_pruebas', detalle: n });
    return n;
  });
}
