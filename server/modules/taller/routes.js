import { one, q, all, siFalla } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { contarPorOT } from '../medios/routes.js';
import { contarPorOT as docsPorOT } from '../biblioteca/routes.js';
import { guardarHistorial, guardarRevisiones, registrarMantenimiento } from './mantenimiento.js';
import { registrarImportador } from './importador.js';
import { registrarFicha } from './ficha.js';
import { registrarWhatsApp } from '../whatsapp/registro.js';
import { registrarConnect } from './connect.js';
import { registrarRecepcion, eventosRecepcion } from './recepcion.js';
import { registrarCalidad, configCalidad, validarCalidad, guardarComprobacion, elegirKmSalida, kmDeTexto, calidadExigida, exigenciasPorOT } from './calidad.js';
import { registrarInforme, informeAutomatico, informesPorSituacion } from './informe.js';
import { registrarAceptacion } from './aceptacion.js';
import { registrarSituacion, estadoPorOT, situacionTerminado } from './situacion.js';
import { registrar as registrarSituacionesNuevas } from './situaciones-nuevas.js';
import { registrarAlbaranGemicar, estadoAlbaranPorOT } from './albaran.js';
import { reglasSit, configCarga } from '../plan/carga.js';
import { telefonosDe, telefonoElegido, recordarTel, emailsDe, emailValido } from './telefonos.js';
import { esHorarioLaboral } from '../../horario.js';

import { filasApp, trabajosApp, registrarOtsApp } from './ots-app.js';
import { registrarFichas } from './fichas.js';
import { registrarExpediente } from './expediente.js';
import { registrarSeguimiento } from './seguimiento.js';
import { configRegistros } from '../registros/routes.js';

export const modulo = { id: 'taller', titulo: 'Taller', icono: 'car', orden: 20, menu: true, permisos: ['taller.ver_todo', 'taller.mis_coches'] };

// CSV de GemiCar separado por ';' con cabecera
export function parseCsv(texto) {
  const ls = String(texto || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!ls.length) return [];
  const cab = ls[0].split(';').map(s => s.trim());
  return ls.slice(1).map(l => { const c = l.split(';'); const o = {}; cab.forEach((k, i) => { o[k] = (c[i] || '').trim(); }); return o; });
}

// Lo que llega de GemiCar tal cual (para comparar y guardar)
// 01/12/2026 (rendimiento): con GemiCar apagado los listados de GemiCar ya no cambian (economía, albaranes… varios MB):
// se guardan en memoria 10 min y se tiran al llegar un envío nuevo. Cada llamada recibe su propia lista (las filas se comparten).
const gcCache = new Map();
export function olvidarDataset(tenantId, clave) { for (const k of [...gcCache.keys()]) if (k.startsWith(tenantId + '|') && (!clave || k === tenantId + '|' + clave)) gcCache.delete(k); datCache.clear(); }
export async function datasetGemicar(tenantId, clave) {
  // 03/12/2026: la copia en memoria se usa mientras la fila no cambie (xmin): una consulta mínima en vez de releer todo el JSON
  const k = tenantId + '|' + clave, c = gcCache.get(k);
  let d = null;
  if (c && Date.now() - c.t < 600000) {
    const v = await one('SELECT xmin::text AS v FROM datasets WHERE tenant_id=$1 AND clave=$2', [tenantId, clave]);
    if ((v ? v.v : null) === c.v) d = c.d;
  }
  if (!d) {
    d = await one('SELECT filas, recibido_en, xmin::text AS v FROM datasets WHERE tenant_id=$1 AND clave=$2', [tenantId, clave]);
    gcCache.set(k, { t: Date.now(), d, v: d ? d.v : null });
  }
  return d ? { filas: Array.isArray(d.filas) ? d.filas.slice() : d.filas, recibido_en: d.recibido_en } : null;
}
// lo que se arma con la app encima de lo de GemiCar (historial por OT, economía): 60 s en memoria
const datCache = new Map();
async function enCache(k, ms, fn) {
  const c = datCache.get(k);
  if (c && Date.now() - c.t < ms) return { filas: c.d.filas.slice(), recibido_en: c.d.recibido_en };
  const d = await fn(); datCache.set(k, { t: Date.now(), d });
  return { filas: d.filas.slice(), recibido_en: d.recibido_en };
}
// Para leer: las OT abiertas y sus trabajos incluyen las OT creadas en la app (ots-app.js), con el mismo formato
// GemiCar apagado (25/11/2026): las OT abiertas y sus trabajos salen solo de la app (no de la última copia de GemiCar)
const apagadoCache = new Map();
export async function gemicarApagado(tenantId) {
  const c = apagadoCache.get(tenantId);
  if (c && Date.now() - c.t < 20000) return c.v;
  const r = await one('SELECT config FROM tenants WHERE id=$1', [tenantId]).catch(siFalla('taller:72', null));
  const v = !!((((r && r.config) || {}).gemicar) || {}).apagado;
  apagadoCache.set(tenantId, { t: Date.now(), v });
  return v;
}
export const olvidarApagado = tenantId => apagadoCache.delete(tenantId);
// Coches de las OT abiertas desde la tabla de vehículos, con nombres de columna como los de GemiCar (+ campos propios)
async function vehiculosAbiertas(t) {
  const rs = await all(`SELECT DISTINCT ON (v.id) v.*, m.nombre AS marca FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
    WHERE o.tenant_id=$1 AND o.estado='abierta'`, [t]).catch(siFalla('taller:81', []));
  return rs.map(v => { const ex = v.datos_extra || {};
    return Object.assign({ Matricula: v.matricula, Bastidor: v.bastidor || '', Marca: v.marca || '', Modelo: v.modelo || '', Version: v.version || '', Color: ex.color || '', NumMotor: v.motor_codigo || ex.motor || '',
      Combustible: v.combustible || '', FechaMatriculacion: v.fecha_matriculacion ? new Date(v.fecha_matriculacion).toISOString().slice(0, 10) : '', CodigoRadio: ex.radio || '', CodigoLlave: ex.llave || '',
      MedidaNeumatico: ex.neumaticos || '', FechaUltimaITV: v.ultima_itv ? new Date(v.ultima_itv).toISOString().slice(0, 10) : '' }, v.campos || {}); });
}
// Con GemiCar apagado (01/12/2026): las OT abiertas de GemiCar pasaron a la app con otra referencia (900000000 + id; origen_id
// «gc:<idOT de GemiCar>»). Los listados de GemiCar que van por OT se leen con la referencia nueva, para que esas OT sigan
// viendo lo que tenían en GemiCar (materiales, recambios, albaranes, presupuestos…). Lo nuevo sale de las tablas de la app.
const POR_OT = new Set(['ots_materiales', 'recambios_ot', 'ots_albaranes', 'presupuestos_app', 'presupuestos_ot', 'facturas_app', 'ots_rentabilidad', 'presupuestos_resultado', 'economia_ventas', 'economia_facturas']);
// y la economía (ventas, facturas, presupuestos, compras, rentabilidad) suma lo de la app desde el 01/12/2026 (economia/datos-app.js)
const ECON_APP = new Set(['economia_ventas', 'economia_facturas', 'economia_presupuestos', 'economia_compras', 'ots_rentabilidad', 'presupuestos_resultado']);
const convCache = new Map();
export async function refsConvertidas(tenantId) {
  const c = convCache.get(tenantId);
  if (c && Date.now() - c.t < 60000) return c.m;
  const m = new Map((await all("SELECT id, origen_id FROM ots WHERE tenant_id=$1 AND origen='app' AND origen_id LIKE 'gc:%'", [tenantId]).catch(siFalla('taller:97', [])))
    .map(r => [String(r.origen_id).slice(3), String(BASE_ID + Number(r.id))]));
  convCache.set(tenantId, { t: Date.now(), m });
  return m;
}
const BASE_ID = 900000000;
// Ficha extra de las OT abiertas desde las tablas de la app (lo que daba ots_detalle.csv): km, fechas, prioridad, llave y coche de cortesía
async function detalleApp(t) {
  const os = await all(`SELECT o.id, o.km, o.prevista, o.reparacion, o.prioridad, o.llave FROM ots o WHERE o.tenant_id=$1 AND o.origen='app' AND o.estado='abierta'`, [t]).catch(siFalla('taller:105', []));
  const pr = new Map((await all(`SELECT DISTINCT ON (p.ot_ref) p.ot_ref, p.salida_en, p.km_salida, p.prevista, p.estado, c.matricula, c.vehiculo FROM cortesia_prestamos p
    JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 AND p.estado <> 'anulado' ORDER BY p.ot_ref, p.salida_en DESC`, [t]).catch(siFalla('taller:107', []))).map(r => [String(r.ot_ref), r]));
  const f = d => d ? new Date(d).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16) : '';
  return os.map(o => {
    const ref = String(BASE_ID + Number(o.id)), p = pr.get(ref);
    return Object.assign({ idOT: ref, Km: o.km || '', FechaPrevistaEntrega: f(o.prevista), FechaReparacion: f(o.reparacion), Prioridad: o.prioridad || 0, NumLlave: o.llave || '', idSitRecambios: 0 },
      p ? { SustMatricula: p.matricula, SustVehiculo: p.vehiculo, SustFecha: f(p.salida_en), SustKm: p.km_salida, SustTipo: p.estado === 'devuelto' ? 'D' : 'E', SustPrevista: p.prevista ? String(p.prevista instanceof Date ? p.prevista.toISOString() : p.prevista).slice(0, 10) : '' } : {});
  });
}
// Materiales de los albaranes de venta de la app (como las líneas de albarán de ots_materiales.csv)
async function materialesApp(t) {
  const as = await all(`SELECT id, ot_ref, lineas FROM albaranes_venta WHERE tenant_id=$1 AND estado <> 'anulado' AND ot_ref <> ''`, [t]).catch(siFalla('taller:117', []));
  const out = [];
  for (const a of as) (Array.isArray(a.lineas) ? a.lineas : []).forEach((l, i) => { if (l && l.tipo !== 'mo' && !l.auto) out.push({ idOT: String(a.ot_ref), idLinea: String(a.id * 1000 + i), Codigo: l.ref || '', Descripcion: l.desc || '', Unidades: String(l.uds || 0) }); });
  return out;
}

export async function dataset(tenantId, clave) {
  if ((clave === 'ots_abiertas' || clave === 'ots_trabajos') && await gemicarApagado(tenantId)) {
    const filas = clave === 'ots_abiertas' ? await filasApp(tenantId) : await trabajosApp(tenantId);
    return { filas, recibido_en: new Date().toISOString() };
  }
  if (clave === 'ots_detalle' && await gemicarApagado(tenantId)) return { filas: await detalleApp(tenantId), recibido_en: new Date().toISOString() };
  if ((clave === 'economia_cobros' || clave === 'economia_pagos') && await gemicarApagado(tenantId))
    return { filas: await (await import('../economia/datos-app.js')).pendientesApp(tenantId, clave), recibido_en: new Date().toISOString() };
  if ((POR_OT.has(clave) || clave === 'ots_materiales' || ECON_APP.has(clave)) && await gemicarApagado(tenantId)) return enCache(tenantId + '|' + clave, 30000, async () => {
    const d = await datasetGemicar(tenantId, clave);
    const conv = await refsConvertidas(tenantId);
    const filas = ((d && d.filas) || []).map(f => f && f.idOT != null && conv.has(String(f.idOT)) ? Object.assign({}, f, { idOT: conv.get(String(f.idOT)) }) : f);
    if (clave === 'ots_materiales') filas.push(...await materialesApp(tenantId));
    if (ECON_APP.has(clave)) filas.push(...await (await import('../economia/datos-app.js')).filasEconomiaApp(tenantId, clave));
    return { filas, recibido_en: new Date().toISOString() };
  });
  // Ficha del coche de las OT abiertas (25/11/2026): de la tabla de vehículos para los que no trae GemiCar (OT de la app) y,
  // con GemiCar apagado, para todos
  if (clave === 'ots_vehiculos') {
    const ap = await gemicarApagado(tenantId);
    const d0 = ap ? null : await datasetGemicar(tenantId, clave);
    const ya = new Set(((d0 && d0.filas) || []).map(f => String(f.Matricula || f.MATRICULA || '').replace(/[\s-]/g, '').toUpperCase()));
    const extra = (await vehiculosAbiertas(tenantId)).filter(f => !ya.has(f.Matricula));
    return { filas: ((d0 && d0.filas) || []).concat(extra), recibido_en: d0 ? d0.recibido_en : new Date().toISOString() };
  }
  const d = await datasetGemicar(tenantId, clave);
  if (clave !== 'ots_abiertas' && clave !== 'ots_trabajos') return d;
  const extra = clave === 'ots_abiertas' ? await filasApp(tenantId) : await trabajosApp(tenantId);
  if (!extra.length) return d;
  return { filas: ((d && d.filas) || []).concat(extra), recibido_en: d ? d.recibido_en : null };
}

const SIT_OCULTAS = ['1', '24']; // 00 FICHAJES y 16 CERRADOS

// Del presupuesto solo se guarda lo necesario para ver los materiales (sin datos ni precios del cliente)
const CAMPOS_PRESUPUESTO = ['idOT', 'NumPresupuesto', 'Fecha', 'idLinea', 'TipoLinea', 'Codigo', 'Descripcion', 'Unidades', 'Precio', 'Descuento', 'Importe', 'BaseImp1', 'BaseImp2', 'BaseImp3', 'TFactura']; // sin datos personales del cliente

// Materiales de la OT (líneas de albarán de GemiCar, ots_materiales.csv): se suman las unidades por pieza,
// así las anulaciones (unidades negativas) restan, y desaparece lo que queda a cero
const CAMPOS_MATERIALES = ['idOT', 'idLinea', 'Codigo', 'Descripcion', 'Unidades'];
const NO_ES_MATERIAL_OT = /^-{3,}|SIGAUS|SIGNUS|NFU|ECOTASA|GFEI|GESTION DE RESIDUOS/i;
export function materialesDeOT(filas) {
  const por = {};
  for (const f of filas || []) {
    const cod = String(f.Codigo || '').trim(), desc = String(f.Descripcion || '').trim();
    if (!f.idOT || !desc || /^MO\d/i.test(cod) || /^ITV/i.test(cod) || NO_ES_MATERIAL_OT.test(desc) || NO_ES_MATERIAL_OT.test(cod)) continue;
    const u = Number(String(f.Unidades || '0').replace(',', '.')) || 0;
    const ot = por[f.idOT] = por[f.idOT] || {};
    const k = (cod || desc).toUpperCase();
    if (!ot[k]) ot[k] = { ref: cod, t: desc, u: 0, orden: Number(f.idLinea) || 0 };
    ot[k].u += u;
    if (u > 0) ot[k].t = desc;
  }
  const out = {};
  for (const [id, piezas] of Object.entries(por)) {
    const lineas = Object.values(piezas).filter(m => m.u > 0.0001).sort((a, b) => a.orden - b.orden)
      .map(m => ({ ref: m.ref, t: m.t, u: Math.round(m.u * 100) / 100 }));
    if (lineas.length) out[id] = { origen: 'ot', lineas };
  }
  return out;
}


// Datos del vehículo (ots_vehiculos.csv de OFICINA2: la ficha del vehículo de GemiCar de los coches con OT abierta).
// Las columnas se reconocen por su nombre; los códigos (llave, radio, arranque), la póliza y la aseguradora solo los ve oficina.
const CAMPOS_VEHICULO = [
  [/^matricula$/i, 'Matrícula'], [/matr.*hist/i, 'Matrícula histórica'], [/bastidor|vin$/i, 'Bastidor / VIN'],
  [/^marca$|descmarca|nombremarca/i, 'Marca'], [/^modelo$|descmodelo|nombremodelo/i, 'Modelo'], [/version|variante/i, 'Versión'],
  [/^color$|desccolor/i, 'Color'], [/codigocolor|codcolor/i, 'Código de color'],
  [/puertas/i, 'Puertas'], [/plazas/i, 'Plazas'], [/neumatico|medidaneu/i, 'Medida de neumático'],
  [/combustible/i, 'Combustible'], [/cambio/i, 'Tipo de cambio'],
  [/primeramatric|fechamatric|^fechaventa$/i, 'Primera matriculación'], [/itv/i, 'Fecha ITV'], [/^kmanual$/i, 'Km anuales'],
  [/nummotor|^motor$|codigomotor|codmotor/i, 'Nº de motor'], [/potencia|kw$|cv$/i, 'Potencia'], [/cilindrada/i, 'Cilindrada'],
  [/kilometr|^km/i, 'Kilómetros'], [/garantia/i, 'Fin de garantía'], [/licencia/i, 'Nº de licencia'], [/clavetaller/i, 'Clave taller'],
  [/recambio|^pr$|numpr/i, 'Nº de recambio / P.R.'], [/observ/i, 'Observaciones'],
  [/poliza/i, 'Nº de póliza', true], [/aseguradora|compa.ia/i, 'Aseguradora', true], [/franquicia/i, 'Franquicia', true],
  [/vencimientoseguro/i, 'Vencimiento del seguro', true],
  [/arranque/i, 'Código de arranque', true], [/radio/i, 'Código de radio', true], [/llave/i, 'Código de llave', true],
  [/nombreconductor/i, 'Conductor', true], [/telefonoconductor/i, 'Teléfono del conductor', true], [/emailconductor/i, 'Email del conductor', true], [/dniconductor/i, 'DNI del conductor', true]
];
const VALORES_VEHICULO = { Automatico: 'Automático' };
const IGNORAR_VEHICULO = /^id|^cod(igo)?cliente|cliente|alta$|fechaalta|modific|usuario|baja|timestamp|rowguid|^foto|imagen/i;
function fichaVehiculo(f, verTodo) {
  const campos = [], otros = [];
  for (const [k, v0] of Object.entries(f || {})) {
    const v = String(v0 == null ? '' : v0).trim();
    if (!v || v === '0' || /^0+([.,]0+)?$/.test(v) || /^1900-01-01/.test(v)) continue;
    const def = CAMPOS_VEHICULO.find(([re]) => re.test(k));
    if (def) { if (!def[2] || verTodo) campos.push({ o: CAMPOS_VEHICULO.indexOf(def), t: def[1], v: /^\d{4}-\d\d-\d\d/.test(v) ? v.slice(0, 10).split('-').reverse().join('/') : (VALORES_VEHICULO[v] || v) }); }
    else if (verTodo && !IGNORAR_VEHICULO.test(k)) otros.push({ t: k, v });
  }
  // sin repetir etiquetas (p. ej. dos columnas que encajan con «Marca»)
  const vistos = new Set();
  return { campos: campos.sort((a, b) => a.o - b.o).filter(c => !vistos.has(c.t) && vistos.add(c.t)).map(({ t, v }) => ({ t, v })), otros };
}

// Carpeta del cliente en OneDrive (OR, PRE, ALB, FACT) a través de n8n
const urlDocs = tenant => { const c = (tenant.config || {}).n8n || {}; return c.url ? { url: c.url.replace(/[^/]+$/, 'reyman-app-docs-cliente'), clave: c.clave || '' } : null; };
export async function pedirDocs(tenant, datos, binario = false) {
  const c = urlDocs(tenant);
  if (!c) return { ok: false, error: 'La integración con n8n no está configurada' };
  try {
    const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave }, body: JSON.stringify(Object.assign({ taller: tenant.slug }, datos)), signal: AbortSignal.timeout(binario ? 90000 : 45000) });
    const ct = r.headers.get('content-type') || '';
    if (binario && r.ok && !/json/.test(ct)) return { ok: true, datos: Buffer.from(await r.arrayBuffer()), tipo: ct || 'application/pdf' };
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) return { ok: false, error: j.error || ('n8n respondió ' + r.status) };
    return Object.assign({ ok: true }, j);
  } catch (e) { return { ok: false, error: 'No se pudo contactar con n8n' }; }
}
const normDoc = s => String(s || '').toUpperCase().replace(/\.PDF$/, '').replace(/[^A-Z0-9]/g, '');
export async function carpetaCliente(tenant, o) {
  const cod = String(o.CodigoCliente || '').replace(/\D/g, '');
  if (!cod) return { ok: false, error: 'La OT no tiene código de cliente', archivos: [] };
  const r = await pedirDocs(tenant, { accion: 'listar', cod_cliente: cod });
  if (!r.ok) return Object.assign({ archivos: [] }, r);
  const num = (String(o.NumOT || '').match(/(\d{5,})\s*$/) || [])[1] || '';
  const pre = normDoc(o.DocPresupuesto);
  r.archivos = (r.archivos || []).map(a => Object.assign({}, a, { deEstaOT: !!((num && normDoc(a.nombre).endsWith(num)) || (pre && normDoc(a.nombre) === pre)) }));
  return r;
}
// Informes de diagnosis de Autel (OneDrive INFORMES AUTEL/<año>/1-A-<OT> <matrícula>/ y SIN OT/<bastidor>/) a través de n8n
const urlAutel = tenant => { const c = (tenant.config || {}).n8n || {}; return c.url ? { url: c.url.replace(/[^/]+$/, 'reyman-app-autel'), clave: c.clave || '' } : null; };
async function bastidorDe(tenantId, o) {
  const vehs = await dataset(tenantId, 'ots_vehiculos');
  const m = String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase();
  const f = ((vehs && vehs.filas) || []).find(v => String(v.Matricula || v.MATRICULA || '').replace(/[\s-]/g, '').toUpperCase() === m);
  if (!f) return '';
  const k = Object.keys(f).find(x => /bastidor|vin$/i.test(x));
  return k ? String(f[k] || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() : '';
}
async function pedirAutel(tenant, o, datos, binario = false) {
  const c = urlAutel(tenant);
  if (!c) return { ok: false, error: 'La integración con n8n no está configurada' };
  const num = (String(o.NumOT || '').match(/(\d{5,})\s*$/) || [])[1] || '';
  if (!num) return { ok: false, error: 'La OT no tiene número' };
  try {
    const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave }, body: JSON.stringify(Object.assign({ taller: tenant.slug, num_ot: num, vin: await bastidorDe(tenant.id, o) }, datos)), signal: AbortSignal.timeout(binario ? 90000 : 45000) });
    const ct = r.headers.get('content-type') || '';
    if (binario && r.ok && !/json/.test(ct)) return { ok: true, datos: Buffer.from(await r.arrayBuffer()) };
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) return { ok: false, error: j.error || ('n8n respondió ' + r.status) };
    return Object.assign({ ok: true }, j);
  } catch (e) { return { ok: false, error: 'No se pudo contactar con n8n' }; }
}
export async function autelOT(tenant, o) {
  const r = await pedirAutel(tenant, o, { accion: 'listar' });
  return r.ok ? { ok: true, archivos: r.archivos || [] } : { ok: false, error: r.error, archivos: [] };
}
export async function pdfAutel(tenant, o, fileId) {
  const r = await pedirAutel(tenant, o, { accion: 'ver', file_id: String(fileId) }, true);
  return r.ok && r.datos ? r.datos : null;
}
export async function pdfCarpetaCliente(tenant, o, fileId) {
  if (String(fileId).startsWith('autel:')) return pdfAutel(tenant, o, String(fileId).slice(6));
  // Documentos de la app (24/11/2026): «app:<id>» = PDF del archivo de la app; «apppre:<id>» = presupuesto de la app sin PDF todavía
  if (String(fileId).startsWith('app:')) {
    const d = await one('SELECT archivo FROM documentos WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [Number(String(fileId).slice(4)) || 0, tenant.id]);
    if (!d || !d.archivo) return null;
    const { rutaAbsoluta } = await import('../archivo/emitir.js');
    try { return (await import('node:fs')).readFileSync(rutaAbsoluta(d.archivo)); } catch { return null; }
  }
  if (String(fileId).startsWith('apppre:')) {
    const { emitirPresupuesto } = await import('../archivo/documentos.js');
    const doc = await emitirPresupuesto(tenant, null, Number(String(fileId).slice(7)) || 0).catch(() => null);
    return doc ? pdfCarpetaCliente(tenant, o, 'app:' + doc.id) : null;
  }
  const r = await pedirDocs(tenant, { accion: 'ver', cod_cliente: String(o.CodigoCliente || '').replace(/\D/g, ''), file_id: String(fileId) }, true);
  return r.ok && r.datos ? r.datos : null;
}

export function registrar(app) {
  registrarOtsApp(app);
  registrarFichas(app);
  registrarExpediente(app);
  registrarSeguimiento(app);
  registrarInforme(app);
  registrarAceptacion(app);
  registrarMantenimiento(app);
  registrarImportador(app);
  registrarFicha(app);
  registrarWhatsApp(app);
  registrarConnect(app);
  registrarCalidad(app);
  registrarRecepcion(app);
  registrarSituacion(app);
  registrarSituacionesNuevas(app);
  registrarAlbaranGemicar(app);
  // Cambiar a mano fechas, km y avería de una OT de GemiCar (24/11/2026). Se queda en la app (GemiCar no se toca).
  // Las OT creadas en la app se cambian en PATCH /api/ots-app/:ref.
  app.patch('/api/taller/:ot/datos', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!['taller.recepcion', 'citas.gestionar', 'taller.situacion'].some(k => tiene(p, k))) return reply.code(403).send({ ok: false, error: 'Solo oficina y administración' });
    const ref = String(req.params.ot || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 30);
    if (!ref) return reply.code(400).send({ ok: false, error: 'Falta la OT' });
    const b = req.body || {}, d = {};
    const local = v => { if (v === '' || v == null) return ''; const x = new Date(v); return isNaN(x) ? null : x.toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16); };
    for (const k of ['entrada', 'reparacion', 'prevista']) if (k in b) { const v = local(b[k]); if (v === null) return reply.code(400).send({ ok: false, error: 'Fecha no válida' }); d[k] = v; }
    if ('km' in b) d.km = Number(String(b.km || '').replace(/\D/g, '')) || null;
    if ('averia' in b) d.averia = String(b.averia || '').slice(0, 2000);
    if (!Object.keys(d).length) return { ok: true };
    await q(`INSERT INTO ot_datos_app(tenant_id, ot_ref, datos, por, en) VALUES ($1,$2,$3::jsonb,$4,now())
      ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET datos = ot_datos_app.datos || EXCLUDED.datos, por=EXCLUDED.por, en=now()`, [req.tenant.id, ref, JSON.stringify(d), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'ot_datos_app', { ot: ref, campos: Object.keys(d) });
    return { ok: true };
  });

  const SIT_REC_BASE = ['PENDIENTE DE PEDIR', 'PEDIDO', 'RECIBIDO PARCIAL', 'RECIBIDO COMPLETO', 'SIN RECAMBIOS'];
  const opcionesSitRec = (tenant, detD) => {
    const cfg = (((tenant.config || {}).taller || {}).sitRecambios || []).map(x => String(x).trim()).filter(Boolean);
    if (cfg.length) return cfg;
    const gc = ((detD && detD.filas) || []).filter(f => Number(f.idSitRecambios) > 0).map(f => String(f.SitRecambios || '').trim()).filter(Boolean);
    return [...new Set([...SIT_REC_BASE, ...gc])];
  };
  // Cambiar la situación de recambios de una OT (app o GemiCar). Se queda en la app.
  app.put('/api/taller/:ot/sit-recambios', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!['taller.situacion', 'taller.recepcion', 'compras.gestionar', 'citas.gestionar'].some(k => tiene(p, k))) return reply.code(403).send({ ok: false, error: 'Solo oficina y administración cambian la situación de recambios' });
    const ref = String(req.params.ot || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 30);
    if (!ref) return reply.code(400).send({ ok: false, error: 'Falta la OT' });
    const estado = String((req.body || {}).estado || '').trim().toUpperCase().slice(0, 60);
    await q(`INSERT INTO ot_sit_recambios(tenant_id, ot_ref, estado, por, en) VALUES ($1,$2,$3,$4,now())
      ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET estado=EXCLUDED.estado, por=EXCLUDED.por, en=now()`, [req.tenant.id, ref, estado, req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'sit_recambios', { ot: ref, estado: estado || '(sin situación)' });
    return { ok: true, estado };
  });

  app.get('/api/taller', { preHandler: requiere() }, async (req, reply) => {
    const u = req.user, p = u.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const ots = await dataset(req.tenant.id, 'ots_abiertas');
    // 05/12/2026: el historial (fichajes, notas, situaciones, recepciones…) solo de las OT que salen en el tablero, no de todas las de siempre
    const abiertas = ((ots && ots.filas) || []).map(o => String(o.idOT));
    const trs = await dataset(req.tenant.id, 'ots_trabajos');
    // Siempre los materiales de la OT, nunca los del presupuesto
    const mot = await dataset(req.tenant.id, 'ots_materiales');
    const mats = materialesDeOT(mot && mot.filas);
    const trab = {}, fich = {};
    // Minutos ya fichados en la app en cada línea (todos los mecánicos)
    // y quién lo ha fichado y cuánto cada uno
    const hechos = {}, quienes = {};
    for (const r of await all(`SELECT f.ot_id, f.linea_id, u.nombre, sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 60)::int AS min FROM fichajes f LEFT JOIN users u ON u.id=f.user_id
      WHERE f.tenant_id=$1 AND f.ot_id = ANY($2::text[]) AND NOT f.anulado AND f.linea_id<>'' GROUP BY f.ot_id, f.linea_id, u.nombre ORDER BY min DESC`, [req.tenant.id, abiertas])) {
      const k = r.ot_id + '|' + r.linea_id;
      hechos[k] = (hechos[k] || 0) + r.min;
      (quienes[k] = quienes[k] || []).push({ n: r.nombre || '', min: r.min });
    }
    // Trabajos marcados como hechos (aunque el coche no esté terminado)
    const lHechas = {};
    for (const r of await all(`SELECT h.ot_id, h.linea_id, h.created_at, u.nombre FROM ot_lineas_hechas h LEFT JOIN users u ON u.id=h.user_id WHERE h.tenant_id=$1 AND h.ot_id = ANY($2::text[])`, [req.tenant.id, abiertas])) lHechas[r.ot_id + '|' + r.linea_id] = { quien: r.nombre || '', cuando: r.created_at };
    for (const t of (trs && trs.filas) || []) {
      (trab[t.idOT] = trab[t.idOT] || []).push({ id: t.idLinea, t: t.Trabajo, m: Number(t.Minutos) || 0, hecho: hechos[t.idOT + '|' + t.idLinea] || 0, quienes: quienes[t.idOT + '|' + t.idLinea] || [], terminado: lHechas[t.idOT + '|' + t.idLinea] || null });
      if (t.FichajeAbiertoDe) fich[t.idOT] = { de: t.FichajeAbiertoDe, desde: t.FichajeDesde };
    }
    // Quién está fichando ahora cada coche en la app (manda sobre lo que diga GemiCar)
    for (const r of await all(`SELECT f.ot_id, f.inicio, u.nombre FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.fin IS NULL AND NOT f.anulado AND f.ot_id<>'NP' ORDER BY f.inicio`, [req.tenant.id]))
      fich[r.ot_id] = { de: r.nombre, desde: r.inicio };
    // Notas de cada OT (las últimas 10)
    const notas = {};
    for (const n of await all(`SELECT n.id, n.ot_id, n.tipo, n.texto, n.created_at, u.nombre FROM ot_notas n LEFT JOIN users u ON u.id=n.user_id
      WHERE n.tenant_id=$1 AND n.ot_id = ANY($2::text[]) AND n.created_at > now() - interval '120 days' ORDER BY n.created_at DESC`, [req.tenant.id, abiertas])) {
      const l = notas[n.ot_id] = notas[n.ot_id] || []; if (l.length < 10) l.push({ id: Number(n.id), tipo: n.tipo, texto: n.texto, quien: n.nombre || '', cuando: n.created_at });
    }
    // Planificación: a quién está asignada cada OT a partir de hoy (pestaña Plan)
    const plan = {};
    for (const r of await all(`SELECT a.ot_id, a.dia::text AS dia, u.nombre, sum(a.minutos)::int AS min FROM plan_asignaciones a JOIN users u ON u.id=a.user_id
      WHERE a.tenant_id=$1 AND a.dia >= (now() AT TIME ZONE 'Europe/Madrid')::date GROUP BY a.ot_id, a.dia, u.nombre ORDER BY a.dia`, [req.tenant.id]))
      (plan[r.ot_id] = plan[r.ot_id] || []).push({ dia: r.dia, quien: r.nombre, min: r.min });
    // Datos extra de GemiCar (ots_detalle_app.ps1): km, fechas, situación de recambios, coche de sustitución; y recambios de proveedor por OT
    const detD = await dataset(req.tenant.id, 'ots_detalle');
    const det = new Map(((detD && detD.filas) || []).map(f => [String(f.idOT), f]));
    // situación de recambios puesta en la app: manda sobre la de GemiCar
    const sitRecApp = new Map((await all('SELECT ot_ref, estado FROM ot_sit_recambios WHERE tenant_id=$1', [req.tenant.id]).catch(siFalla('taller:413', []))).map(r => [String(r.ot_ref), r.estado]));
    const recD = await dataset(req.tenant.id, 'recambios_ot');
    const nRec = {}; for (const f of (recD && recD.filas) || []) nRec[f.idOT] = (nRec[f.idOT] || 0) + 1;
    // + las piezas de proveedor puestas en la OT desde la app (Compras, aviso del albarán, foto)
    for (const r of await all(`SELECT ot_id, count(*)::int AS n FROM albaranes_proveedor_lineas WHERE tenant_id=$1 AND ot_id IS NOT NULL AND baja_en IS NULL GROUP BY ot_id`, [req.tenant.id]).catch(siFalla('taller:417', []))) {
      const k = String(900000000 + Number(r.ot_id)); nRec[k] = Math.max(nRec[k] || 0, r.n);   // las de GemiCar también están importadas en Compras
    }
    // desde cuándo está en la situación actual (historial que guarda la app desde el 08/11/2026)
    const sitDesde = {};
    for (const r of await all(`SELECT DISTINCT ON (ot_id) ot_id, sit_nueva, created_at FROM ot_situaciones_log WHERE tenant_id=$1 AND ot_id = ANY($2::text[]) ORDER BY ot_id, created_at DESC`, [req.tenant.id, abiertas])) sitDesde[r.ot_id] = r;
    // Un coche de sustitución solo puede estar en una OT: si GemiCar lo da por no devuelto en varias
    // (se dejó en una OT sin registrar la devolución), cuenta solo en la del movimiento más reciente
    const numDe = new Map(((ots && ots.filas) || []).map(o => [String(o.idOT), o.NumOT]));
    // devuelto: el último movimiento es la devolución (TipoMovimiento «D») o la entrega ya tiene su devolución enlazada
    const sustDevuelto = d => String(d.SustTipo || '').trim().toUpperCase() === 'D' || Number(d.SustDevolucion) > 0;
    const sustActual = new Map();
    for (const d of det.values()) {
      if (!d.SustMatricula || sustDevuelto(d)) continue;
      const m = String(d.SustMatricula).replace(/[\s-]/g, '').toUpperCase(), f = String(d.SustFecha || ''), a = sustActual.get(m);
      if (!a || f > a.f || (f === a.f && Number(d.idOT) > Number(a.id))) sustActual.set(m, { f, id: String(d.idOT) });
    }
    const sustOtra = d => { const a = sustActual.get(String(d.SustMatricula).replace(/[\s-]/g, '').toUpperCase()); return a && a.id !== String(d.idOT) ? (numDe.get(a.id) || a.id) : null; };
    const sustApp = (o, r0) => {
      const p = prestDe[String(o.NumOT)] || prestDe[String(o.idOT)];
      if (p) return { tipo: p.estado === 'fuera' ? 'E' : 'D', fecha: String(p.salida_en ? new Date(p.salida_en).toISOString() : '').slice(0, 16), km: p.km_salida, mat: p.matricula, veh: p.vehiculo || '', devuelto: p.estado !== 'fuera', otraOT: null, prevista: p.prevista ? String(p.prevista).slice(0, 10) : '', prestamo: Number(p.id) };
      const s0 = r0 && r0.sust;
      return s0 ? { tipo: 'E', fecha: '', km: s0.km || null, mat: s0.matricula, veh: '', devuelto: false, otraOT: null, prevista: '', sinContrato: true } : null;
    };
    const extra = o => {
      const d = det.get(String(o.idOT)); const sd = sitDesde[String(o.idOT)];
      const fe = v => { const x = String(v || '').trim(); return /^(1900|1899)/.test(x) ? '' : x.slice(0, 16); };
      // 25/11/2026: en las OT de la app los km están en la propia fila (no en el detalle de GemiCar); si no hay, los de la recepción
      const r0 = recDe[String(o.idOT)];
      const km = (d ? Number(d.Km) || 0 : 0) || Number(o.Km) || (r0 && Number(r0.km)) || 0;
      return { km: km > 1 ? km : null, fechaRep: d ? fe(d.FechaReparacion) : fe(o.FechaReparacion), prevista: (d && fe(d.FechaPrevistaEntrega)) || fe(o.FechaPrevistaEntrega),
        sitRec: sitRecApp.has(String(o.idOT)) ? sitRecApp.get(String(o.idOT)) : d && Number(d.idSitRecambios) > 0 ? String(d.SitRecambios || '').trim() : '', sitRecApp: sitRecApp.has(String(o.idOT)), prioridad: d ? Number(d.Prioridad) || 0 : 0, llave: d ? String(d.NumLlave || '').trim() : '',
        sust: !(d && d.SustMatricula) ? sustApp(o, r0) : { tipo: d.SustTipo, fecha: fe(d.SustFecha), km: Number(d.SustKm) || null, mat: d.SustMatricula, veh: d.SustVehiculo, devuelto: sustDevuelto(d) || !!sustOtra(d), otraOT: sustDevuelto(d) ? null : sustOtra(d), prevista: fe(d.SustPrevista) },
        recambios: nRec[String(o.idOT)] || 0, recepcion: recDe[String(o.idOT)] || null, sitPeticion: sitPet[String(o.idOT)] || null, albGemicar: albPet[String(o.idOT)] || null, calidadExigida: calExigida(String(o.idOT)), calidad: (compDe[String(o.idOT)] || {}).calidad || null, hojaEntrega: (compDe[String(o.idOT)] || {}).entrega || null, sitDesde: sd && String(sd.sit_nueva) === String(o.idSituacion) ? sd.created_at : null };
    };
    // peticiones de cambio de situación hechas desde la app (cola para OFICINA2)
    const sitPet = await estadoPorOT(req.tenant.id).catch(() => ({}));
    // albarán pasado a GemiCar desde la app (cola para OFICINA2)
    const albPet = tiene(p, 'gemicar.albaran') ? await estadoAlbaranPorOT(req.tenant.id).catch(() => ({})) : {};
    // control de calidad exigido en cada OT (selector de la OT; sin tocar, lo de Ajustes)
    const cfgCal = configCalidad(req.tenant), exige = await exigenciasPorOT(req.tenant.id);
    const calExigida = id => !!cfgCal.activo && (exige[id] != null ? exige[id] : !!cfgCal.obligatoria);
    const verClientes = tiene(p, 'taller.ver_clientes');
    // «Info para el cliente (IA WhatsApp)»: solo la ve y la escribe quien tiene permiso (oficina y administración)
    const infoCli = {};
    if (tiene(p, 'taller.info_cliente')) for (const r of await all(`SELECT i.ot_id, i.texto, i.updated_at, u.nombre FROM ot_info_cliente i LEFT JOIN users u ON u.id=i.user_id WHERE i.tenant_id=$1`, [req.tenant.id]))
      infoCli[r.ot_id] = { texto: r.texto, quien: r.nombre || '', cuando: r.updated_at };
    const nFotos = tiene(p, 'taller.fotos') ? await contarPorOT(req.tenant.id) : {};
    const nDocs = await docsPorOT(req.tenant.id);
    const vehs = await dataset(req.tenant.id, 'ots_vehiculos');
    const porMat = new Map(((vehs && vehs.filas) || []).map(f => [String(f.Matricula || f.MATRICULA || '').replace(/[\s-]/g, '').toUpperCase(), f]));
    const RG = reglasSit(req.tenant); // qué situaciones son «coche en el taller» (Plan → Ajustes de la carga)
    // Plano del taller: plaza de cada coche (solo cuenta si el coche sigue en el taller)
    const plazaDe = {};
    // Recepción hecha (hoja firmada) de cada OT
    const recDe = {};
    for (const r of await all('SELECT ot_ref, creado, km, combustible, sustitucion FROM ot_recepciones WHERE tenant_id=$1 AND ot_ref = ANY($2::text[]) AND anulada_en IS NULL', [req.tenant.id, abiertas]).catch(siFalla('taller:473', []))) recDe[r.ot_ref] = { cuando: r.creado, km: r.km, comb: r.combustible, sust: r.sustitucion && r.sustitucion.matricula ? r.sustitucion : null };
    // 03/12/2026: coche de sustitución de las OT de la app: el préstamo de cortesía abierto (o el último) o, si no, el puesto en la recepción
    const prestDe = {};
    for (const r of await all(`SELECT DISTINCT ON (p.ot_ref) p.ot_ref, p.estado, p.salida_en, p.km_salida, p.prevista, p.id, c.matricula, c.vehiculo FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id
        WHERE p.tenant_id=$1 AND p.estado <> 'anulado' AND p.ot_ref <> '' ORDER BY p.ot_ref, (p.estado='fuera') DESC, p.salida_en DESC`, [req.tenant.id]).catch(siFalla('taller:477', []))) prestDe[String(r.ot_ref)] = r;
    for (const r of await all('SELECT ot_id, plaza FROM ot_plazas WHERE tenant_id=$1', [req.tenant.id])) plazaDe[r.ot_id] = r.plaza;
    // coches marcados «fuera del taller» a mano (aunque su situación diga que están dentro)
    const fueraDe = {};
    // marca a mano «En taller ✓ / ✗» (ot_fuera_taller): si existe, manda sobre la situación
    const manualDe = {};
    for (const r of await all('SELECT f.ot_ref, f.motivo, f.creado_en, f.en_taller, u.nombre FROM ot_fuera_taller f LEFT JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1', [req.tenant.id])) manualDe[r.ot_ref] = { dentro: r.en_taller, motivo: r.motivo, cuando: r.creado_en, quien: r.nombre || '' };
    for (const [k, v] of Object.entries(manualDe)) if (!v.dentro) fueraDe[k] = v;
    const porSit = o => !!(RG[String(o.idSituacion)] || {}).taller;
    const dentro = o => { const m = manualDe[String(o.idOT)]; return m ? m.dentro : porSit(o); };
    const compDe = {};
    for (const r of await all(`SELECT ot_ref, tipo, resultado, creado_en, km FROM ot_comprobaciones WHERE tenant_id=$1 AND ot_ref = ANY($2::text[]) AND anulada_en IS NULL`, [req.tenant.id, abiertas]).catch(siFalla('taller:488', [])))
      (compDe[r.ot_ref] = compDe[r.ot_ref] || {})[r.tipo] = { resultado: r.resultado, cuando: r.creado_en, km: r.km };
    // km de entrada (recepción u OT) y de salida (el más alto encontrado: prueba en carretera, entrega, notas) para el albarán
    const kmsDe = o => {
      const id = String(o.idOT), r = recDe[id], d = det.get(id), c = compDe[id] || {};
      const entrada = (r && r.km) || (d && Number(d.Km) > 1 ? Number(d.Km) : null) || (Number(o.Km) > 1 ? Number(o.Km) : null);
      const f = [];
      if (c.calidad && c.calidad.km) f.push([c.calidad.km, 'prueba en carretera']);
      if (c.entrega && c.entrega.km) f.push([c.entrega.km, 'hoja de entrega']);
      for (const n of notas[o.idOT] || []) for (const k of kmDeTexto(n.texto)) f.push([k, 'nota de la OT']);
      const sal = elegirKmSalida(entrada, f);
      return { kmEntrada: entrada || null, kmSalida: sal ? sal.km : null, kmSalidaFuente: sal ? sal.fuente : '' };
    };
    const lista = ((ots && ots.filas) || [])
      .filter(o => o.Estado === '0' && !SIT_OCULTAS.includes(o.idSituacion) && !(o.Marcas && o.Marcas.oculta))
      .map(o => ({ ...kmsDe(o), id: o.idOT, num: o.NumOT, sit: o.idSituacion,
        mecId: o.Mecanico ? Number(o.Mecanico) : null, mecNombre: o.MecanicoNombre || '', interna: o.TipoOT === 'interna', revisar: o.Revisar === '1', informeFlota: o.InformeFlota === '1', garantia: o.Garantia === '1', prueba: o.Prueba === '1', app: o.App === '1', mat: o.Matricula, marca: o.Marca, modelo: o.Modelo,
        entrada: o.FechaEntrada, entrega: o.FechaPrevistaEntrega, averia: o.Averia, cliente: verClientes ? o.NombreCliente : '',
        trabajos: trab[o.idOT] || [], materiales: mats[o.idOT] || null, fichaje: fich[o.idOT] || null, fotos: nFotos[o.idOT] || 0, docs: nDocs[String(o.idOT)] || 0, vehiculo: porMat.has(String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase()) ? fichaVehiculo(porMat.get(String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase()), verClientes) : null, notas: notas[o.idOT] || [], infoCliente: infoCli[o.idOT] || null, plan: plan[String(o.idOT)] || [], enTaller: dentro(o), enTallerSit: porSit(o), manual: manualDe[String(o.idOT)] || null, fuera: fueraDe[String(o.idOT)] || null, plaza: dentro(o) ? plazaDe[String(o.idOT)] || null : null, ...extra(o) }));
    // fechas, km y avería de OT de GemiCar cambiados a mano en la app: mandan sobre lo de GemiCar
    for (const r of await all('SELECT ot_ref, datos FROM ot_datos_app WHERE tenant_id=$1', [req.tenant.id]).catch(siFalla('taller:508', []))) {
      const x = lista.find(y => String(y.id) === String(r.ot_ref)); if (!x) continue;
      const a = r.datos || {};
      if ('entrada' in a) x.entrada = a.entrada || '';
      if ('reparacion' in a) x.fechaRep = a.reparacion || '';
      if ('prevista' in a) { x.prevista = a.prevista || ''; x.entrega = a.prevista || ''; }
      if ('km' in a && a.km) { x.km = a.km; x.kmEntrada = a.km; }
      if ('averia' in a) x.averia = a.averia || '';
      x.datosApp = true;
    }
    const sits = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);
    let mecanicos = [];
    if (tiene(p, 'taller.ver_todo') && tiene(p, 'taller.ver_clientes')) {
      // agrupar: la oficina y dirección (Alba, José…) ven «Mis coches» en desplegables por situación; los mecánicos, en lista
      // situaciones nuevas (01/12/2026): también los mecánicos (sus coches salen por el mecánico de la OT)
      mecanicos = (await all("SELECT u.id, u.nombre, u.config, r.permisos, r.clave AS rol FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND (u.config ? 'situaciones' OR r.clave='mecanico' OR coalesce((u.config->>'mecanico')::boolean,false)) AND NOT coalesce((u.config->>'prueba')::boolean,false) ORDER BY u.nombre", [req.tenant.id]))
        .map(m => ({ id: m.id, nombre: m.nombre, situaciones: sits(m.config.situaciones), agrupar: tiene(m.permisos, 'taller.ver_clientes'), mecanico: !!m.config.mecanico || m.rol === 'mecanico' })).filter(m => m.situaciones.length || m.mecanico);
    }
    return {
      ok: true,
      actualizado: ots ? ots.recibido_en : null,
      plazas: Number(configCarga(req.tenant).plazas) || 20, // capacidad del taller (coches que caben)
      elevadores: Math.min(Number(configCarga(req.tenant).elevadores ?? 4) || 0, Number(configCarga(req.tenant).plazas) || 20), // las primeras plazas son elevadores
      gemicarApagado: await gemicarApagado(req.tenant.id),
      permisos: { verTodo: tiene(p, 'taller.ver_todo'), verParados: tiene(p, 'taller.ver_parados'), infoCliente: tiene(p, 'taller.info_cliente'), recepcion: tiene(p, 'taller.recepcion'), docsEnviar: tiene(p, 'taller.docs_enviar'), situacion: tiene(p, 'taller.situacion') && !!(((req.tenant.config || {}).taller || {}).situacionesApp || []).length, albaran: tiene(p, 'gemicar.albaran'), archivo: tiene(p, 'archivo.ver'), sitRec: ['taller.situacion', 'taller.recepcion', 'compras.gestionar', 'citas.gestionar'].some(k => tiene(p, k)), cortesia: tiene(p, 'registros.gestionar') && tiene(p, 'registros.ver') && !!configRegistros(req.tenant).cortesia },
      // Reyman Diag: la del taller (config.taller.diagUrl) o la de la instalación (DIAG_URL), si puede abrir Diag
      diagUrl: tiene(p, 'diag.ver') ? (((req.tenant.config || {}).taller || {}).diagUrl || (process.env.DIAG_URL || 'https://diag.talleresreyman.es').replace(/\/$/, '')) : '',
      yo: { id: u.id, situaciones: sits((u.config || {}).situaciones), agrupar: tiene(p, 'taller.ver_clientes'), mecanico: !!(u.config || {}).mecanico },
      situacionesNuevas: !!(((req.tenant.config || {}).taller || {}).situacionesNuevas),
      mecanicos,
      // situaciones de recambios para elegir: las de Ajustes (taller.sitRecambios) o, si no hay, las de partida y las que trae GemiCar
      sitRecOpciones: opcionesSitRec(req.tenant, detD),
      ots: lista
    };
  });

  // Notas de la OT y aviso de «coche terminado» (el mecánico avisa a oficina, con nota opcional)
  async function otAbierta(tenantId, otId) {
    const ots = await dataset(tenantId, 'ots_abiertas');
    return ((ots && ots.filas) || []).find(o => String(o.idOT) === String(otId) && o.Estado === '0') || null;
  }
  // Recambios de proveedor de la OT (albaranes y pedidos con la OT apuntada en GemiCar); los precios solo para dirección
  app.get('/api/taller/:ot/recambios', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const precios = tiene(p, 'economia.ver');
    const d = await dataset(req.tenant.id, 'recambios_ot');
    const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
    const lineas = ((d && d.filas) || []).filter(f => String(f.idOT) === String(req.params.ot)).map(f => {
      const l = { origen: f.Origen, fecha: String(f.Fecha || '').slice(0, 10), doc: f.NumDoc, refProv: f.RefProveedor, proveedor: f.Proveedor, codigo: f.Codigo, desc: f.Descripcion, uds: n(f.Unidades), recibidas: f.UdsRecibidas === '' || f.UdsRecibidas == null ? null : n(f.UdsRecibidas), tipo: f.TipoArticulo };
      if (precios) { l.precio = n(f.Precio); l.dto = n(f.Descuento); l.importe = Math.round(l.uds * l.precio * (1 - l.dto / 100) * 100) / 100; }
      return l;
    });
    // + las piezas puestas en la OT desde la app (aviso del albarán, Compras, foto), sin repetir las que ya vienen de GemiCar
    const fila = ((((await dataset(req.tenant.id, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === String(req.params.ot)) || {};
    const { recambiosApp } = await import('./expediente.js');
    const clave = (doc, cod) => String(doc || '').toUpperCase().replace(/[^A-Z0-9]/g, '') + '|' + String(cod || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const ya = new Set(lineas.flatMap(l => [clave(l.doc, l.codigo), clave(l.refProv, l.codigo)]));
    for (const x of await recambiosApp(req.tenant.id, req.params.ot, fila.NumOT || '')) {
      if (ya.has(clave(x.numero, x.referencia)) || ya.has(clave(x.ref_proveedor, x.referencia))) continue;
      const l = { origen: 'albaran', fecha: x.fecha || '', doc: x.ref_proveedor || x.numero, refProv: '', proveedor: x.proveedor || '', codigo: x.referencia, desc: x.descripcion, uds: n(x.unidades), recibidas: null, app: true, albaranId: Number(x.albaran_id) };
      if (precios) { l.precio = n(x.precio); l.dto = n(x.dto_pct); l.importe = Math.round(l.uds * l.precio * (1 - l.dto / 100) * 100) / 100; }
      lineas.push(l);
    }
    // los albaranes de GemiCar también se abren desde aquí (están en Compras con su número de GemiCar)
    const docs = [...new Set(lineas.filter(l => !l.albaranId && l.origen === 'albaran' && l.doc).map(l => String(l.doc)))];
    if (docs.length) {
      const m = new Map((await all(`SELECT DISTINCT ON (numero) numero, id FROM albaranes_proveedor WHERE tenant_id=$1 AND baja_en IS NULL AND numero = ANY($2::text[]) ORDER BY numero, id`, [req.tenant.id, docs]).catch(siFalla('taller:575', [])))
        .map(x => [String(x.numero), Number(x.id)]));
      for (const l of lineas) if (!l.albaranId && l.origen === 'albaran' && m.has(String(l.doc))) l.albaranId = m.get(String(l.doc));
    }
    lineas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    return { ok: true, precios, verAlbaran: tiene(p, 'compras.ver'), actualizado: d ? d.recibido_en : null, lineas, total: precios ? Math.round(lineas.filter(l => l.origen === 'albaran').reduce((s, l) => s + l.importe, 0) * 100) / 100 : null };
  });

  // Historial de la OT (ficha → Historial): notas, fichajes, fotos y vídeos y planificación, por fecha
  app.get('/api/taller/:ot/historial', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, ot = String(req.params.ot);
    const ev = [];
    for (const n of await all(`SELECT n.tipo, n.texto, n.created_at, u.nombre FROM ot_notas n LEFT JOIN users u ON u.id=n.user_id WHERE n.tenant_id=$1 AND n.ot_id=$2`, [t, ot]))
      ev.push({ cuando: n.created_at, tipo: n.tipo === 'terminado' ? 'terminado' : /^📤/.test(n.texto) ? 'envio' : 'nota', quien: n.nombre || '', texto: n.texto || (n.tipo === 'terminado' ? 'Coche terminado' : '') });
    for (const f of await all(`SELECT f.inicio, f.fin, f.linea_txt, f.cierre, u.nombre, EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio))::int / 60 AS min FROM fichajes f LEFT JOIN users u ON u.id=f.user_id
      WHERE f.tenant_id=$1 AND f.ot_id=$2 AND NOT f.anulado ORDER BY f.inicio`, [t, ot]))
      ev.push({ cuando: f.inicio, tipo: 'fichaje', quien: f.nombre || '', texto: (f.linea_txt || 'Trabajo') + ' · ' + Math.floor(f.min / 60) + ':' + String(f.min % 60).padStart(2, '0') + ' h' + (f.fin ? '' : ' (en marcha)') + (f.cierre === 'auto' ? ' · parado solo' : '') });
    if (tiene(p, 'taller.fotos')) for (const m of await all(`SELECT date_trunc('minute', m.created_at) AS cuando, m.tipo, count(*)::int AS n, u.nombre FROM ot_medios m LEFT JOIN users u ON u.id=m.subido_por
      WHERE m.tenant_id=$1 AND m.ot_id=$2 AND m.borrado_en IS NULL GROUP BY 1, m.tipo, u.nombre`, [t, ot]).catch(siFalla('taller:595', [])))
      ev.push({ cuando: m.cuando, tipo: 'foto', quien: m.nombre || '', texto: m.n + ' ' + (m.tipo === 'video' ? (m.n > 1 ? 'vídeos' : 'vídeo') : (m.n > 1 ? 'fotos' : 'foto')) });
    for (const a of await all(`SELECT a.dia::text AS dia, a.created_at, u.nombre, c.nombre AS por, sum(a.minutos)::int AS min FROM plan_asignaciones a JOIN users u ON u.id=a.user_id LEFT JOIN users c ON c.id=a.creado_por
      WHERE a.tenant_id=$1 AND a.ot_id=$2 GROUP BY a.dia, a.created_at, u.nombre, c.nombre`, [t, ot]))
      ev.push({ cuando: a.created_at, tipo: 'plan', quien: a.por || '', texto: 'Planificado para ' + a.nombre + ' el ' + a.dia.split('-').reverse().join('/') + ' · ' + Math.round(a.min / 6) / 10 + ' h' });
    for (const r of await eventosRecepcion(t, ot).catch(() => []))
      ev.push({ cuando: r.creado, tipo: 'recepcion', quien: r.nombre || '', texto: 'Recepción del coche' + (r.km != null ? ' · ' + Number(r.km).toLocaleString('de-DE') + ' km' : '') + (r.anulada_en ? ' (sustituida: ' + (r.motivo_anulacion || 'repetida') + ')' : '') });
    const SIT = ((req.tenant.config || {}).taller || {}).situaciones || {};
    const nomSit = id => id == null ? '' : ((SIT[id] || [])[0] || 'situación ' + id);
    for (const r of await all(`SELECT l.sit_antes, l.sit_nueva, l.created_at, u.nombre FROM ot_situaciones_log l LEFT JOIN users u ON u.id=l.user_id WHERE l.tenant_id=$1 AND l.ot_id=$2`, [t, ot]))
      ev.push({ cuando: r.created_at, tipo: 'situacion', quien: r.nombre ? r.nombre + ' (desde la app)' : 'GemiCar', texto: r.sit_antes == null ? 'Abierta en ' + nomSit(r.sit_nueva) : r.sit_nueva == null ? 'Sale de las OT abiertas (cerrada o facturada)' : nomSit(r.sit_antes) + ' → ' + nomSit(r.sit_nueva) });
    ev.sort((x, y) => new Date(y.cuando) - new Date(x.cuando));
    return { ok: true, eventos: ev.slice(0, 300) };
  });

  app.post('/api/taller/:ot/nota', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const texto = String((req.body || {}).texto || '').trim().slice(0, 1000);
    if (!texto) return reply.code(400).send({ ok: false, error: 'Escribe la nota' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const n = await one(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6) RETURNING id`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, ((req.user.config || {}).prueba ? '🧪 PRUEBA · ' : '') + texto]);
    await auditar(req.tenant.id, req.user.id, 'ot_nota', { ot: o.NumOT, mat: o.Matricula, texto: texto.slice(0, 120) });
    return { ok: true, id: Number(n.id) };
  });
  // Marcar un trabajo de la OT como hecho (o deshacerlo) sin terminar el coche: deja de contar como pendiente en la carga y el reparto
  app.post('/api/taller/:ot/linea/:linea/hecha', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'tiempos.fichar') && !tiene(p, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const trs = await dataset(req.tenant.id, 'ots_trabajos');
    const l = ((trs && trs.filas) || []).find(t => String(t.idOT) === String(o.idOT) && String(t.idLinea) === String(req.params.linea));
    if (!l) return reply.code(404).send({ ok: false, error: 'Ese trabajo ya no está en la OT' });
    const hecha = (req.body || {}).hecha !== false;
    if (hecha) await q(`INSERT INTO ot_lineas_hechas(tenant_id, ot_id, linea_id, user_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, ot_id, linea_id) DO UPDATE SET user_id=EXCLUDED.user_id, created_at=now()`, [req.tenant.id, String(o.idOT), String(l.idLinea), req.user.id]);
    else await q('DELETE FROM ot_lineas_hechas WHERE tenant_id=$1 AND ot_id=$2 AND linea_id=$3', [req.tenant.id, String(o.idOT), String(l.idLinea)]);
    // Hecho por quien lo fichó; la nota la firma quien lo marca
    const fich = hecha ? (await all(`SELECT u.nombre FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.ot_id=$2 AND f.linea_id=$3 AND NOT f.anulado
      GROUP BY u.nombre ORDER BY sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio))) DESC`, [req.tenant.id, String(o.idOT), String(l.idLinea)])).map(r => r.nombre) : [];
    const porQuien = fich.length && !(fich.length === 1 && fich[0] === req.user.nombre) ? ' (hecho por ' + fich.join(', ') + ')' : '';
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, (hecha ? '✔ Trabajo hecho: ' : '↩ Trabajo pendiente otra vez: ') + String(l.Trabajo || '').trim().slice(0, 200) + porQuien]);
    await auditar(req.tenant.id, req.user.id, hecha ? 'ot_trabajo_hecho' : 'ot_trabajo_pendiente', { ot: o.NumOT, mat: o.Matricula, trabajo: String(l.Trabajo || '').slice(0, 120) });
    return { ok: true, hecha };
  });
  // Plano del taller: poner un coche en una plaza o elevador (o quitarlo). Si la plaza tenía otro coche, ese queda sin plaza.
  app.post('/api/taller/:ot/plaza', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const total = Number(configCarga(req.tenant).plazas) || 20;
    const v = (req.body || {}).plaza;
    const ot = String(o.idOT);
    if (v === null || v === undefined || v === '' || v === 0) {
      await q('DELETE FROM ot_plazas WHERE tenant_id=$1 AND ot_id=$2', [req.tenant.id, ot]);
      await auditar(req.tenant.id, req.user.id, 'ot_plaza', { ot: o.NumOT, mat: o.Matricula, plaza: null });
      return { ok: true, plaza: null };
    }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > total) return reply.code(400).send({ ok: false, error: 'Esa plaza no existe' });
    await q('DELETE FROM ot_plazas WHERE tenant_id=$1 AND (plaza=$2 OR ot_id=$3)', [req.tenant.id, n, ot]);
    await q('INSERT INTO ot_plazas(tenant_id, ot_id, plaza, user_id) VALUES ($1,$2,$3,$4)', [req.tenant.id, ot, n, req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'ot_plaza', { ot: o.NumOT, mat: o.Matricula, plaza: n });
    return { ok: true, plaza: n };
  });
  // «Info para el cliente (IA WhatsApp)»: una nota vigente por OT. Texto vacío = se borra.
  app.post('/api/taller/:ot/info-cliente', { preHandler: requiere('taller.info_cliente') }, async (req, reply) => {
    const texto = String((req.body || {}).texto || '').replace(/\s+$/g, '').trim().slice(0, 600);
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se guarda nada que vea el cliente' });
    if (!texto) {
      await q('DELETE FROM ot_info_cliente WHERE tenant_id=$1 AND ot_id=$2', [req.tenant.id, String(o.idOT)]);
    } else {
      await q(`INSERT INTO ot_info_cliente(tenant_id,ot_id,ot_num,matricula,texto,situacion,user_id,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,now())
        ON CONFLICT (tenant_id, ot_id) DO UPDATE SET texto=EXCLUDED.texto, situacion=EXCLUDED.situacion, user_id=EXCLUDED.user_id, ot_num=EXCLUDED.ot_num, matricula=EXCLUDED.matricula, updated_at=now()`,
        [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', texto, String(o.idSituacion || ''), req.user.id]);
    }
    await auditar(req.tenant.id, req.user.id, 'ot_info_cliente', { ot: o.NumOT, mat: o.Matricula, texto: texto.slice(0, 200) || '(borrada)' });
    return { ok: true };
  });

  // n8n (herramienta «consultar_estado_vehiculo» del asistente): lo que se puede contar al cliente de una OT abierta.
  //  - info: la «Info para el cliente» que ha dejado oficina
  //  - importe: total del albarán, SOLO si la OT está en 09 o 10 (acabado) y tiene un único albarán (ots_albaranes.csv de OFICINA2)
  app.get('/api/ingest/ot-cliente', { preHandler: requiereApiKey }, async (req, reply) => {
    const id = String((req.query || {}).ot || '').trim();
    if (!id) return reply.code(400).send({ ok: false, error: 'Falta ot' });
    const o = await otAbierta(req.tenant.id, id);
    const i = await one('SELECT texto, situacion, updated_at FROM ot_info_cliente WHERE tenant_id=$1 AND ot_id=$2', [req.tenant.id, id]);
    const info = i && i.texto ? { texto: i.texto, actualizado: i.updated_at, situacion_al_escribir: i.situacion, situacion_actual: o ? String(o.idSituacion || '') : '' } : null;
    let importe = null, motivo = '';
    const sitNombre = o ? ((((req.tenant.config || {}).taller || {}).situaciones || {})[String(o.idSituacion)] || [''])[0] : '';
    if (!o) motivo = 'OT no abierta';
    else if (!/^(09|10)\b/.test(String(sitNombre).trim())) motivo = 'la OT no está en 09 ni en 10 (' + (sitNombre || o.idSituacion) + ')';
    else {
      const ds = await dataset(req.tenant.id, 'ots_albaranes');
      const filas = ((ds && ds.filas) || []).filter(r => String(r.idOT) === id && String(r.Anulado || '0') !== '1');
      const albs = [...new Map(filas.map(r => [String(r.IdAlbaran || r.NumAlbaran), r])).values()];
      // 01/12/2026 (sin GemiCar): y los albaranes de venta de la app de esta OT
      for (const a of await all(`SELECT numero, creado_en, base_cent, total_cent FROM albaranes_venta WHERE tenant_id=$1 AND ot_ref=$2 AND estado <> 'anulado' ORDER BY id`, [req.tenant.id, id]).catch(siFalla('taller:697', [])))
        albs.push({ NumAlbaran: 'ALB ' + a.numero, Fecha: new Date(a.creado_en).toISOString().slice(0, 10), Base: Number(a.base_cent) / 100, Iva: (Number(a.total_cent) - Number(a.base_cent)) / 100, Total: Number(a.total_cent) / 100 });
      if (!ds && !albs.length) motivo = 'todavía no hay albaranes';
      else if (albs.length !== 1) motivo = albs.length ? 'la OT tiene ' + albs.length + ' albaranes' : 'la OT no tiene albarán';
      else {
        const a = albs[0], num = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
        importe = { albaran: a.NumAlbaran || '', fecha: a.Fecha || '', base: num(a.Base), iva: num(a.Iva), total: num(a.Total), actualizado: ds ? ds.recibido_en : new Date().toISOString() };
      }
    }
    return { ok: true, abierta: !!o, situacion: sitNombre, info, importe, sin_importe_motivo: importe ? '' : motivo };
  });

  app.post('/api/taller/:ot/terminado', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'tiempos.fichar') && !tiene(p, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const nota = String((req.body || {}).nota || '').trim().slice(0, 1000);
    // control de calidad (lista al pulsar Terminado): obligatorio si así está en Ajustes
    const cfgC = configCalidad(req.tenant), bc = (req.body || {}).calidad;
    let cal = null;
    if (cfgC.activo && bc && typeof bc === 'object') {
      cal = await validarCalidad(req.tenant, o, bc, req.user.id);
      if (cal.error) return reply.code(400).send({ ok: false, error: cal.error, calidad: true });
    } else if (await calidadExigida(req.tenant, o.idOT) && !(req.user.config || {}).prueba) return reply.code(409).send({ ok: false, calidad: true, error: 'Falta el control de calidad' });
    // si estaba fichando en este coche, se para
    const parado = await one(`UPDATE fichajes SET fin=now(), cierre='parada', updated_at=now() WHERE tenant_id=$1 AND user_id=$2 AND ot_id=$3 AND fin IS NULL AND NOT anulado RETURNING id`, [req.tenant.id, req.user.id, String(o.idOT)]);
    // usuario de prueba: se para su fichaje, pero ni queda «terminado» en la ficha ni se avisa a oficina
    if ((req.user.config || {}).prueba) { await auditar(req.tenant.id, req.user.id, 'ot_terminado', { ot: o.NumOT, mat: o.Matricula, nota: nota.slice(0, 120), prueba: true }); return { ok: true, parado: !!parado, prueba: true }; }
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'terminado',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, [nota, cal ? cal.resumen : ''].filter(Boolean).join('\n')]);
    if (cal) await guardarComprobacion(req.tenant.id, o, 'calidad', cal, req.user.id);
    const veh = [o.Marca, o.Modelo].filter(Boolean).join(' ');
    const titulo = (cal && cal.resultado === 'incidencias' ? '⚠️ Terminado con incidencias · ' : '✅ Coche terminado · ') + (o.Matricula || 'OT ' + o.NumOT);
    const detalle = req.user.nombre + ' ha terminado ' + [o.Matricula, veh, 'OT ' + o.NumOT].filter(Boolean).join(' · ') + '.' + (nota ? '\nNota: ' + nota : '') + (cal ? '\n' + cal.resumen : '') + (situacionTerminado(req.tenant) ? '\nPásalo a terminado con el botón de este aviso o en GemiCar.' : '\nPásalo a la situación que toque en GemiCar.');
    const ref = 'term:' + o.idOT;
    // botón «Pasar a terminado en GemiCar» si está configurada la situación de terminado (Ajustes → Cambiar la situación desde la app)
    const term = situacionTerminado(req.tenant);
    const acciones = JSON.stringify(term ? [{ t: '🏁 Pasar a terminado en GemiCar', d: 'sit:' + o.idOT }] : []);
    const ya = await one(`UPDATE avisos SET titulo=$1, detalle=$2, acciones=$5, updated_at=now() WHERE tenant_id=$3 AND ref=$4 AND estado='pendiente' RETURNING id`, [titulo, detalle, req.tenant.id, ref, acciones]);
    if (!ya) {
      const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado) VALUES ($1,'presupuestos','normal',$2,$3,$4,'','Taller',$5,$6,'pendiente') RETURNING id`, [req.tenant.id, titulo, detalle, (o.Matricula || '').toUpperCase(), ref, acciones]);
      notificar(req.tenant, { permiso: 'avisos.push' }, { titulo, cuerpo: detalle.slice(0, 140), url: '/#/avisos', tag: 'aviso-' + av.id }).catch(() => {});
    }
    // borrador del informe para el cliente, si está activado «al pulsar Terminado» (en segundo plano)
    informeAutomatico(req.tenant, o, 'al pulsar Terminado').catch(() => {});
    await auditar(req.tenant.id, req.user.id, 'ot_terminado', { ot: o.NumOT, mat: o.Matricula, nota: nota.slice(0, 120) });
    return { ok: true, parado: !!parado, calidad: cal ? cal.resultado : null };
  });

  // ---------- Documentos del cliente (OR, PRE, ALB, FACT de su carpeta de OneDrive) → WhatsApp, vía n8n ----------
  // Dentro de las 24 h desde el último mensaje del cliente se envía el PDF; si no, con la plantilla documento_cliente.
  const movilOT = o => { const m = String(o.Movil || '').replace(/\D/g, ''); return !m ? '' : (m.length === 9 ? '34' + m : m); };
  async function otParaDocs(req, reply) {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) { reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' }); return null; }
    if (!String(o.CodigoCliente || '').replace(/\D/g, '')) { reply.code(400).send({ ok: false, error: 'La OT no tiene código de cliente' }); return null; }
    return o;
  }
  // Diagnosis Autel de la OT (mecánicos, oficina y administración)
  const verTaller = async (req, reply) => { const p = req.user.permisos; if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' }); };
  app.get('/api/taller/:ot/autel', { preHandler: [requiere(), verTaller] }, async (req, reply) => {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const r = await autelOT(req.tenant, o);
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    return { ok: true, archivos: r.archivos.map(a => ({ id: a.id, nombre: a.nombre, fecha: a.fecha, tipo: a.tipo, vehiculo: a.vehiculo, origen: a.origen })) };
  });
  app.get('/api/taller/:ot/autel/:file/ver', { preHandler: [requiere(), verTaller] }, async (req, reply) => {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).type('text/plain; charset=utf-8').send('Ese coche ya no está abierto en GemiCar');
    const pdf = await pdfAutel(req.tenant, o, req.params.file);
    if (!pdf) return reply.code(502).type('text/plain; charset=utf-8').send('No se pudo traer el informe de Autel');
    const nombre = String(req.query.n || 'Autel.pdf').replace(/[^\w .\-]/g, '_');
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="' + nombre + '"').header('Cache-Control', 'no-store').send(pdf);
  });
  // Teléfonos para enviar algo al cliente por WhatsApp (fotos, documentos, informe)
  app.get('/api/taller/:ot/telefonos', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.fotos_enviar') && !tiene(p, 'taller.docs_enviar') && !tiene(p, 'taller.info_cliente')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    return { ok: true, telefonos: await telefonosDe(req.tenant.id, o), emails: await emailsDe(req.tenant.id, o), cliente: o.NombreCliente || '' };
  });
  app.get('/api/taller/:ot/docs-cliente', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const o = await otParaDocs(req, reply); if (!o) return;
    const r = await pedirDocs(req.tenant, { accion: 'listar', cod_cliente: String(o.CodigoCliente).replace(/\D/g, '') });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    const num = (String(o.NumOT || '').match(/(\d{5,})\s*$/) || [])[1] || '';
    const pre = normDoc(o.DocPresupuesto);
    const archivos = (r.archivos || []).map(a => Object.assign({}, a, { deEstaOT: !!((num && normDoc(a.nombre).endsWith(num)) || (pre && normDoc(a.nombre) === pre)) }));
    return { ok: true, archivos, carpetas: r.carpetas || [], movil: movilOT(o), telefonos: await telefonosDe(req.tenant.id, o), cliente: o.NombreCliente || '', num: o.NumOT || '' };
  });
  app.get('/api/taller/:ot/docs-cliente/:file/ver', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const o = await otParaDocs(req, reply); if (!o) return;
    const r = await pedirDocs(req.tenant, { accion: 'ver', cod_cliente: String(o.CodigoCliente).replace(/\D/g, ''), file_id: String(req.params.file) }, true);
    if (!r.ok || !r.datos) return reply.code(502).type('text/plain; charset=utf-8').send(r.error || 'No se pudo traer el documento');
    const nombre = String(req.query.n || 'documento.pdf').replace(/[^\w .\-]/g, '_');
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="' + nombre + '"').header('Cache-Control', 'no-store').send(r.datos);
  });
  app.post('/api/taller/:ot/docs-cliente/enviar', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const o = await otParaDocs(req, reply); if (!o) return;
    const fileId = String((req.body || {}).file_id || '').slice(0, 100);
    if (!fileId) return reply.code(400).send({ ok: false, error: 'Elige el documento' });
    // 04/12/2026: por correo (se trae el PDF de OneDrive y se manda adjunto desde el Gmail del taller)
    if ((req.body || {}).canal === 'correo') {
      const para = String(req.body.email || '').split(/[,;\s]+/).filter(Boolean);
      if (!para.length || !para.every(emailValido)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
      if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
      const pdf = await pedirDocs(req.tenant, { accion: 'ver', cod_cliente: String(o.CodigoCliente).replace(/\D/g, ''), file_id: fileId }, true);
      if (!pdf.ok || !pdf.datos) return reply.code(502).send({ ok: false, error: pdf.error || 'No se pudo traer el documento de OneDrive' });
      const nombre = String((req.body || {}).nombre || 'documento.pdf').replace(/[^\w .\-]/g, '_').slice(0, 120);
      const { enviarCorreo } = await import('../../n8n.js');
      const { empresa } = await import('../../empresa.js');
      const emp = empresa(req.tenant).nombre || req.tenant.nombre || '';
      const nom = o.NombreCliente ? ' ' + String(o.NombreCliente).split(/[ ,]/)[0] : '';
      const env = await enviarCorreo(req.tenant, { para: para.join(','), asunto: nombre.replace(/\.pdf$/i, '') + ' · ' + (o.Matricula || '') + ' · ' + emp, remitente: emp,
        texto: 'Hola' + nom + ':\n\nTe enviamos adjunto el documento «' + nombre.replace(/\.pdf$/i, '') + '» de tu vehículo ' + (o.Matricula || '') + '.\n\nCualquier duda, responde a este correo o llámanos.\n\n' + emp,
        adjuntos: [{ nombre: /\.pdf$/i.test(nombre) ? nombre : nombre + '.pdf', tipo: pdf.tipo || 'application/pdf', datos: pdf.datos }] });
      if (!env.ok) return reply.code(502).send({ ok: false, error: env.error || 'No se pudo enviar el correo' });
      await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, '✉️ Enviado al cliente por correo (' + para.join(', ') + '): ' + nombre]);
      await auditar(req.tenant.id, req.user.id, 'doc_cliente_enviado', { ot: o.NumOT, mat: o.Matricula, doc: nombre, canal: 'correo' });
      return { ok: true, msg: 'Enviado por correo a ' + para.join(', ') };
    }
    const tel = telefonoElegido(req.body, o);
    if (!tel) return reply.code(400).send({ ok: false, error: (req.body || {}).telefono ? 'Ese teléfono no es válido' : 'La OT no tiene móvil del cliente en GemiCar: escribe un teléfono' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const r = await pedirDocs(req.tenant, { accion: 'enviar', cod_cliente: String(o.CodigoCliente).replace(/\D/g, ''), file_id: fileId, telefono: tel, num_ot: o.NumOT || '', cliente: (o.NombreCliente || '') + ' (cód. ' + o.CodigoCliente + ')', quien: req.user.nombre });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    const nombre = String((req.body || {}).nombre || '').slice(0, 120);
    await recordarTel(req.tenant.id, o, tel, req.user.id);
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, '📤 Enviado al cliente por WhatsApp (+' + tel + '): ' + (nombre || 'documento') + (r.plantilla ? ' (con plantilla)' : '')]);
    await auditar(req.tenant.id, req.user.id, 'doc_cliente_enviado', { ot: o.NumOT, mat: o.Matricula, doc: nombre, plantilla: !!r.plantilla });
    return { ok: true, msg: r.msg || 'Enviado', plantilla: !!r.plantilla };
  });

  // Ingesta de datos desde n8n: CSV (texto) o { filas: [...] } o { contenido: 'csv' }
  // «Actualizar desde GemiCar»: n8n reenvía al momento lo último que tiene de GemiCar y deja una petición
  // que OFICINA2 recoge en 2 minutos (peticion.ps1) para mandar datos nuevos, aunque sea fuera de horas
  app.post('/api/taller/sincronizar', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    if (await gemicarApagado(req.tenant.id)) return { ok: true, apagado: true };
    const c = (req.tenant.config || {}).n8n || {};
    if (!c.url) return reply.code(502).send({ ok: false, error: 'La integración con n8n no está configurada' });
    try {
      const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-sincro'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' }, body: JSON.stringify({ taller: req.tenant.slug, quien: req.user.nombre }), signal: AbortSignal.timeout(60000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) return reply.code(502).send({ ok: false, error: j.error || 'n8n respondió ' + r.status });
    } catch (e) { return reply.code(502).send({ ok: false, error: 'No se pudo contactar con n8n' }); }
    await auditar(req.tenant.id, req.user.id, 'gemicar_sincronizar', {});
    return { ok: true };
  });
  app.post('/api/ingest/datasets/:clave', { preHandler: requiereApiKey }, async (req, reply) => {
    const clave = String(req.params.clave).replace(/\.csv$/i, '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
    if (!clave) return reply.code(400).send({ ok: false, error: 'Clave no válida' });
    const b = req.body;
    let filas;
    if (typeof b === 'string') filas = parseCsv(b);
    else if (b && Array.isArray(b.filas)) filas = b.filas;
    else if (b && typeof b.contenido === 'string') filas = parseCsv(b.contenido);
    else return reply.code(400).send({ ok: false, error: 'Envía texto CSV, {contenido} o {filas}' });
    // Maestros de GemiCar (maestros_app.ps1): clientes, vehículos, titulares, trabajos, OT y sus líneas → tablas propias
    if (clave.startsWith('maestro_')) {
      const { importarMaestro } = await import('./importador.js');
      const r = await importarMaestro(req.tenant.id, clave.slice(8), filas);
      return r.ok ? r : reply.code(400).send(r);
    }
    // Horas vendidas de GemiCar (mano de obra de OT facturadas o cerradas): van a los indicadores de taller
    if (clave === 'ots_horas_vendidas') {
      const { guardarVendidas } = await import('../indicadores/routes.js');
      return { ok: true, ...await guardarVendidas(req.tenant.id, filas) };
    }
    if (clave === 'ots_materiales') {
      // Si llega sin fila de títulos, se leen las columnas en su orden fijo
      const txt = typeof b === 'string' ? b : (b && b.contenido) || '';
      if (txt && !/^\uFEFF?\s*idOT\s*;/i.test(txt)) {
        filas = String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => { const c = l.split(';'); return Object.fromEntries(CAMPOS_MATERIALES.map((k, i) => [k, (c[i] || '').trim()])); });
      }
      filas = filas.map(f => Object.fromEntries(CAMPOS_MATERIALES.map(k => [k, f[k] || ''])));
    }
    // Situaciones de OT de GemiCar (situaciones.ps1): nombres y colores, para verlas igual que en GemiCar
    if (clave === 'situaciones_ot') {
      const mapa = {};
      // si GemiCar no da un color válido (gris #999999) se conserva el que ya tenía la app
      const prevSit = (((req.tenant.config || {}).taller || {}).situaciones) || {};
      for (const f of filas) {
        const id = String(f.id || '').trim(), nom = String(f.Nombre || '').trim();
        if (!/^\d+$/.test(id) || !nom) continue;
        const col = /^#[0-9A-F]{6}$/i.test(f.Color || '') && f.Color.toUpperCase() !== '#999999' ? f.Color : ((prevSit[id] || [])[1] || '#999999');
        mapa[id] = [nom, col];
      }
      if (!Object.keys(mapa).length) return reply.code(400).send({ ok: false, error: 'Sin situaciones' });
      await q(`UPDATE tenants SET config = jsonb_set(config, '{taller}', COALESCE(config->'taller', '{}'::jsonb) || jsonb_build_object('situaciones', $1::jsonb)) WHERE id=$2`, [JSON.stringify(mapa), req.tenant.id]);
      (await import('../../tenants.js')).limpiarCacheTenants();
    }
    // Historial de GemiCar de los coches con OT abierta (libro de mantenimiento): se guarda por matrícula y se conserva
    if (clave === 'historial_vehiculos') return await guardarHistorial(req.tenant.id, filas);
    // Historial de revisiones de todos los vehículos (supervisión de mantenimientos, cada noche)
    if (clave === 'historial_mant') { const r = await guardarRevisiones(req.tenant.id, filas); return r.ok ? r : reply.code(400).send(r); }
    if (clave === 'presupuestos_ot') filas = filas.map(f => Object.fromEntries(CAMPOS_PRESUPUESTO.map(k => [k, f[k] || ''])));
    const antes = clave === 'ots_abiertas' ? await datasetGemicar(req.tenant.id, clave) : null;
    await q(`INSERT INTO datasets(tenant_id, clave, filas, recibido_en) VALUES ($1,$2,$3,now())
      ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas, recibido_en=now()`, [req.tenant.id, clave, JSON.stringify(filas)]);
    olvidarDataset(req.tenant.id, clave);
    let avisados = 0;
    if (clave === 'ots_abiertas' && antes) avisados = await avisarCambiosSituacion(req.tenant, antes.filas || [], filas);
    if (clave === 'ots_abiertas' && antes) informesPorSituacion(req.tenant, antes.filas || [], filas).catch(() => {});
    if (clave === 'ots_abiertas' && antes) await registrarSituaciones(req.tenant.id, antes.filas || [], filas).catch(() => {});
    return { ok: true, filas: filas.length, avisados };
  });
}

// Historial de situaciones: GemiCar no lo guarda, así que se apunta cada cambio que llega (y las OT que entran o se cierran)
export async function registrarSituaciones(tenantId, antes, ahora) {
  const ab = o => o.Estado === '0' || o.Estado === 0 || o.Estado == null || o.Estado === '';
  const prev = new Map(antes.filter(ab).map(o => [String(o.idOT), o]));
  const now = new Map(ahora.filter(ab).map(o => [String(o.idOT), o]));
  const cambios = [];
  for (const [id, o] of now) { const p = prev.get(id); if (!p) cambios.push([id, o, null, o.idSituacion]); else if (String(p.idSituacion) !== String(o.idSituacion)) cambios.push([id, o, p.idSituacion, o.idSituacion]); }
  for (const [id, p] of prev) if (!now.has(id)) cambios.push([id, p, p.idSituacion, null]);
  // si de golpe cambian muchísimas (dataset vacío o parcial) no se apunta nada
  if (cambios.length > 200) return 0;
  for (const [id, o, a, n] of cambios) await q('INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva) VALUES ($1,$2,$3,$4,$5,$6)', [tenantId, id, o.NumOT || '', o.Matricula || '', a == null ? null : String(a), n == null ? null : String(n)]);
  return cambios.length;
}

// Cuando una OT entra en la situación de un mecánico, le llega una notificación
// Fuera del horario del taller (noches, fines de semana, festivos) no se avisa: el coche ya sale en «Mis coches»
// al entrar. Se cuenta desde una hora antes de abrir para que lo vea quien entra a las 7:00.
export async function avisarCambiosSituacion(tenant, antes, ahora) {
  if (!await esHorarioLaboral(tenant) && !await esHorarioLaboral(tenant, new Date(Date.now() + 3600e3))) return 0;
  const prev = new Map(antes.map(o => [o.idOT, o.idSituacion]));
  const usuarios = await all("SELECT id, config FROM users WHERE tenant_id=$1 AND activo AND config ? 'situaciones'", [tenant.id]);
  let n = 0;
  for (const o of ahora) {
    if (o.Estado !== '0' || prev.get(o.idOT) === o.idSituacion) continue;
    const para = usuarios.filter(u => (u.config.situaciones || []).map(String).includes(String(o.idSituacion))).map(u => u.id);
    if (!para.length) continue;
    n += await notificar(tenant, { userIds: para }, {
      titulo: 'Nuevo coche para ti',
      cuerpo: [o.Matricula, o.Marca, o.Modelo].filter(Boolean).join(' · ') + (o.Averia ? '\n' + o.Averia.slice(0, 100) : ''),
      url: '/#/taller', tag: 'ot-' + o.idOT
    });
  }
  return n;
}
