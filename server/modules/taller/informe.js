// Informe de la reparación para el cliente, redactado por la IA (Sonnet) con los datos de la OT:
// vehículo, avería, trabajos, materiales, notas de los mecánicos y, si se elige, los importes.
// Oficina lo revisa y edita, y elige cómo enviarlo: WhatsApp con texto + PDF, solo el PDF por WhatsApp, correo o descargarlo.
// Opcional (Ajustes del informe): borrador automático al pulsar «Terminado» o al pasar la OT a una situación; nunca se envía solo.
import { empresa, archivo } from '../../empresa.js';
import { telefonosDe, telefonoElegido, recordarTel } from './telefonos.js';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { PDFDocument as PDFLib } from 'pdf-lib';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { enviarCorreo } from '../../n8n.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { llamarIA } from '../vigilante/routes.js';
import { dataset, materialesDeOT, carpetaCliente, pdfCarpetaCliente, autelOT } from './routes.js';
import { imagenParaPdf } from '../medios/routes.js';
import { leerDocumento } from '../biblioteca/routes.js';
import { prepararAceptacion, aceptacionDeInforme, urlAceptacion } from './aceptacion.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = { auto: 'no', situacion: '16', modelo: 'sonnet', importesPorDefecto: false };
export const configInforme = tenant => Object.assign({}, BASE, ((tenant && tenant.config) || {}).informeOT || {});
const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const r2 = v => Math.round(v * 100) / 100;
const eur = v => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const MAX_FOTOS = 12;
// Fotos de la OT que se pueden poner en el informe (solo fotos listas, no vídeos)
const fotosDeOT = (tenantId, otId) => all(`SELECT * FROM ot_medios WHERE tenant_id=$1 AND ot_id=$2 AND tipo='foto' AND estado='listo' AND borrado_en IS NULL ORDER BY created_at`, [tenantId, String(otId)]).catch(() => []);
async function fotosValidas(tenantId, otId, ids) {
  if (!Array.isArray(ids)) return null;
  const mias = new Set((await fotosDeOT(tenantId, otId)).map(f => Number(f.id)));
  return [...new Set(ids.map(Number))].filter(id => mias.has(id)).slice(0, MAX_FOTOS);
}
// Presupuestos de GemiCar de la OT (presupuestos_ot.csv): uno o varios, con sus líneas
const NO_LINEA = /^-{3,}|SIGAUS|NFU|ECOTASA|GESTION DE RESIDUOS/i;
async function presupuestosOT(tenantId, o) {
  // presupuestos_app.csv (todos los de las OT abiertas, presupuestos_app.ps1) y, para lo que no esté ahí, presupuestos_ot.csv
  const deApp = (((await dataset(tenantId, 'presupuestos_app')) || {}).filas || []).filter(f => String(f.idOT) === String(o.idOT));
  const yaApp = new Set(deApp.map(f => String(f.NumPresupuesto)));
  const fs = deApp.concat((((await dataset(tenantId, 'presupuestos_ot')) || {}).filas || []).filter(f => String(f.idOT) === String(o.idOT) && !yaApp.has(String(f.NumPresupuesto))));
  const por = new Map();
  // 01/12/2026 (sin GemiCar): también los presupuestos hechos en la app para esta OT
  if (/^9\d{8}$/.test(String(o.idOT))) {
    for (const p of await all(`SELECT id, numero, creado_en, lineas, base_cent, total_cent, respuesta FROM presupuestos_rapidos WHERE tenant_id=$1 AND ot_id=$2 AND estado <> 'anulado' ORDER BY id`,
      [tenantId, Number(o.idOT) - 900000000]).catch(() => [])) {
      const k = 'PRE ' + (p.numero || p.id);
      por.set(k, { num: k, aceptado: p.respuesta === 'aceptado', fecha: new Date(p.creado_en).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }).replace(/\//g, '-'),
        base: r2(Number(p.base_cent) / 100), total: r2(Number(p.total_cent) / 100),
        lineas: (Array.isArray(p.lineas) ? p.lineas : []).filter(l => l && l.desc && !l.auto && !NO_LINEA.test(l.desc)).map(l => ({ t: l.desc, u: n(l.uds), importe: r2(n(l.uds) * n(l.precio) * (1 - n(l.dto) / 100)), mo: l.tipo === 'mo' })) });
    }
  }
  for (const f of fs) {
    const k = String(f.NumPresupuesto || '').trim(); if (!k) continue;
    if (!por.has(k)) por.set(k, { num: k, aceptado: String(f.Aceptado || '') === '1', fecha: f.Fecha || '', base: r2(n(f.BaseImp1) + n(f.BaseImp2) + n(f.BaseImp3)), total: r2(n(f.TFactura)), lineas: [] });
    const desc = String(f.Descripcion || '').trim();
    if (String(f.TipoLinea) === '1' && !n(f.Importe)) continue; // títulos («-----REPUESTOS-----»)
    if (!desc || NO_LINEA.test(desc)) continue;
    por.get(k).lineas.push({ t: desc, u: n(f.Unidades), importe: r2(n(f.Importe)), mo: /^MO/i.test(String(f.Codigo || '')) || /^(SUSTITUIR|RENOVAR|REVISION|REVISAR|REPARAR|DESMONTAR|MONTAR|AJUSTE|DIAGNOS)/i.test(desc) });
  }
  const doc = String(o.DocPresupuesto || '').replace(/\D/g, '');
  const iso = f => { const m = /^(\d\d)-(\d\d)-(\d{4})/.exec(f); return m ? m[3] + m[2] + m[1] : f; };
  return [...por.values()].map(p => ({ ...p, deLaOT: !!doc && doc.endsWith(p.num) })).sort((a, b) => (b.deLaOT - a.deLaOT) || iso(b.fecha).localeCompare(iso(a.fecha)));
}
const resumenPre = p => ({ num: p.num, fecha: p.fecha, base: p.base, total: p.total, n: p.lineas.length, deLaOT: p.deLaOT, lineas: p.lineas.slice(0, 40).map(l => l.t) });

// Documentos de la OT (📚 Documentos asociados a la OT): la IA puede analizarlos (PDF, fotos, texto) y se pueden adjuntar al PDF (PDF, fotos)
const MAX_DOCS = 6, MAX_DOCS_BYTES = 10 * 1024 * 1024;
const tipoDoc = d => /pdf/i.test(d.mime) || /\.pdf$/i.test(d.nombre_archivo) ? 'pdf' : /^image\/(jpeg|png|webp|gif)$/i.test(d.mime) ? 'imagen' : /^text\/plain/i.test(d.mime) ? 'texto' : null;
const docsDeOT = (tenantId, otId) => all(`SELECT * FROM biblioteca WHERE tenant_id=$1 AND ot_id=$2 AND borrado_en IS NULL ORDER BY created_at`, [tenantId, String(otId)]).catch(() => []);
const docVista = d => { const t = tipoDoc(d); return { id: Number(d.id), titulo: d.titulo, nombre: d.nombre_archivo, mime: d.mime, bytes: Number(d.bytes), analizable: !!t, adjuntable: t === 'pdf' || (t === 'imagen' && /jpeg|png/i.test(d.mime)) }; };
async function docsValidos(tenantId, otId, ids, modo) {
  if (!Array.isArray(ids)) return null;
  const ok = new Set((await docsDeOT(tenantId, otId)).map(docVista).filter(d => modo === 'adjuntar' ? d.adjuntable : d.analizable).map(d => d.id));
  return [...new Set(ids.map(Number))].filter(id => ok.has(id)).slice(0, MAX_DOCS);
}

// PDF de la carpeta del cliente (OneDrive): primero los de esta OT, luego los más recientes
async function pdfsCarpeta(tenant, o) {
  const r = await carpetaCliente(tenant, o).catch(() => ({ ok: false, archivos: [] }));
  const l = (r.archivos || []).filter(a => /\.pdf$/i.test(a.nombre || '')).sort((a, b) => (b.deEstaOT - a.deEstaOT) || String(b.fecha || '').localeCompare(String(a.fecha || ''))).slice(0, 20)
    .map(a => ({ id: String(a.id), nombre: a.nombre, tipo: a.tipo || (String(a.nombre).split(' ')[0] || '').toUpperCase(), deEstaOT: !!a.deEstaOT, fecha: a.fecha || null }));
  // GemiCar no siempre enlaza el presupuesto a la OT: si no hay PRE «de esta OT», el PRE más reciente hecho desde la entrada del coche se marca como probable
  if (!l.some(a => a.deEstaOT && /^PRE/i.test(a.tipo))) {
    const desde = Date.parse(String(o.FechaEntrada || '').replace(' ', 'T')) - 15 * 864e5;
    const p = l.filter(a => /^PRE/i.test(a.tipo) && a.fecha && (!desde || Date.parse(a.fecha) >= desde)).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
    if (p) p.probable = true;
  }
  // Documentos hechos con la app (24/11/2026): PRE, ALB, OR y entrega de esta OT, aunque aún no estén en la carpeta de OneDrive,
  // y los presupuestos de la app que todavía no tienen PDF (la IA los lee por sus líneas)
  try {
    const { nombreEnCarpeta } = await import('../archivo/carpeta.js');
    const docs = await all(`SELECT DISTINCT ON (origen) id, tipo, numero, version, ot_num, origen, creado_en FROM documentos
      WHERE tenant_id=$1 AND ot_ref=$2 AND tipo = ANY($3) AND borrado_en IS NULL AND origen NOT LIKE 'presupuesto_gc:%' ORDER BY origen, version DESC`, [tenant.id, String(o.idOT), ['pre', 'alb', 'or', 'entrega']]);
    const nombres = new Set(l.map(a => String(a.nombre).toUpperCase()));
    for (const d of docs) {
      const n = nombreEnCarpeta(d);
      if (nombres.has(n.toUpperCase())) continue;                     // ya está en la carpeta (copia de la app)
      l.unshift({ id: 'app:' + d.id, nombre: n.replace(/\.pdf$/, '') + ' (app).pdf', tipo: ({ pre: 'PRE', alb: 'ALB', or: 'OR', entrega: 'ENTREGA' })[d.tipo], deEstaOT: true, fecha: d.creado_en, app: true });
    }
    const ref = String(o.idOT);
    const ot = await one(`SELECT id FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND $2 ~ '^9[0-9]{8}$' AND id = substr($2,2)::int))`, [tenant.id, ref]);
    const pres = await all(`SELECT p.id, p.numero, p.titulo, p.modificado_en FROM presupuestos_rapidos p WHERE p.tenant_id=$1 AND p.estado <> 'anulado'
      AND (p.ot_id=$2 OR ($3 <> '' AND p.ot_num=$3)) AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d.tenant_id=p.tenant_id AND d.origen='presupuesto:' || p.id AND d.borrado_en IS NULL)`,
      [tenant.id, ot ? ot.id : -1, String(o.NumOT || '')]);
    for (const p of pres) l.unshift({ id: 'apppre:' + p.id, nombre: 'PRE ' + p.numero + (p.titulo ? ' · ' + p.titulo : '') + ' (app, sin PDF todavía)', tipo: 'PRE', deEstaOT: true, fecha: p.modificado_en, app: true });
  } catch (e) { /* si falla, queda la carpeta como siempre */ }
  // Informes de diagnosis de Autel de la OT (o del bastidor): Pre-Scan para que la IA lea las averías, Post-Scan para adjuntar
  const au = await autelOT(tenant, o).catch(() => ({ ok: false, archivos: [] }));
  for (const x of (au.archivos || []).slice(0, 10)) l.push({ id: 'autel:' + x.id, nombre: 'Autel ' + x.tipo + ' ' + String(x.fecha || '').slice(0, 10).split('-').reverse().join('/') + (x.origen === 'bastidor' ? ' (por bastidor)' : ''), tipo: 'AUTEL', autel: x.tipo, deEstaOT: x.origen === 'ot', fecha: x.fecha || null });
  return { ok: r.ok !== false, error: r.error || '', archivos: l };
}
const idsCarpeta = (ids, lista) => Array.isArray(ids) ? [...new Set(ids.map(String))].filter(id => lista.some(a => a.id === id)).slice(0, MAX_DOCS) : [];

const fechaES = d => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });

async function otAbierta(tenantId, otId) {
  const ots = await dataset(tenantId, 'ots_abiertas');
  return ((ots && ots.filas) || []).find(o => String(o.idOT) === String(otId) && o.Estado === '0') || null;
}

// Importes de la OT: de lo albaranado en GemiCar (economia_ventas) y, si ya está facturada, el total de la factura
async function importesOT(tenantId, idOT) {
  // las filas de la app (App: '1') se suman abajo desde sus tablas
  const v = (((await dataset(tenantId, 'economia_ventas')) || {}).filas || []).filter(r => r.App !== '1');
  const f = (((await dataset(tenantId, 'economia_facturas')) || {}).filas || []).filter(r => r.App !== '1');
  const lin = v.filter(r => String(r.idOT) === String(idOT));
  const fac = f.filter(r => String(r.idOT) === String(idOT));
  // 01/12/2026 (sin GemiCar): albaranes de venta y facturas reales de la app de esta OT
  const albs = await all(`SELECT lineas, dto_general FROM albaranes_venta WHERE tenant_id=$1 AND ot_ref=$2 AND estado <> 'anulado'`, [tenantId, String(idOT)]).catch(() => []);
  const { fac: facDb } = await import('../facturacion/base.js');
  const facApp = await facDb(tenantId, async c => c.q(`SELECT total_cent FROM fac_facturas f WHERE f.tenant_id=$1 AND f.entorno='prod' AND f.tipo_factura NOT LIKE 'R%'
    AND (f.origen->>'ot_ref' = $2 OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(f.origen->'ots','[]'::jsonb)) x WHERE x->>'ot_ref' = $2))`, [tenantId, String(idOT)])).catch(() => []);
  if (!lin.length && !fac.length && !albs.length && !facApp.length) return null;
  let mo = lin.filter(r => String(r.EsMO) === '1').reduce((s, r) => s + n(r.Base), 0);
  let rest = lin.filter(r => String(r.EsMO) !== '1').reduce((s, r) => s + n(r.Base), 0);
  for (const a of albs) for (const l of Array.isArray(a.lineas) ? a.lineas : []) {
    const imp = n(l.uds) * n(l.precio) * (1 - n(l.dto) / 100) * (1 - n(a.dto_general) / 100);
    if (l.tipo === 'mo') mo += imp; else rest += imp;
  }
  const total = fac.length || facApp.length ? fac.reduce((s, r) => s + n(r.Total), 0) + facApp.reduce((s, r) => s + Number(r.total_cent) / 100, 0) : null;
  return { manoObra: r2(mo), materiales: r2(rest), base: r2(mo + rest), totalConIva: total == null ? null : r2(total), facturada: !!(fac.length || facApp.length) };
}

// Estado de la reparación según la situación de GemiCar: el informe no puede dar por hecho lo que está pendiente de aceptar
const nombreSituacion = (tenant, id) => (((((tenant.config || {}).taller || {}).situaciones || {})[String(id)]) || [''])[0];
export function estadoReparacion(nombreSit) {
  const n = String(nombreSit || '').toUpperCase();
  if (/ACABADO|FACTURAR|ENTREGAR|PRUEBA|LAVADO|POSTVENTA|SEGUIMIENTO/.test(n)) return 'terminada';
  if (/HACER PRESU|REV PRESU|PRE ENVIADO|PRE NO ACEPTADO|PARADO\/? ?PRESU|PARADO.*PRESU/.test(n)) return 'pendiente_aceptar_presupuesto';
  if (/ESPERA RECAMBIO/.test(n)) return 'esperando_recambio';
  if (/EN REP|REPARACI/.test(n)) return 'en_reparacion';
  if (/CITA|CONFIRMAR/.test(n)) return 'sin_empezar';
  return 'desconocido';
}
const ESTADO_TXT = {
  terminada: 'La reparación está terminada.',
  pendiente_aceptar_presupuesto: 'El coche está diagnosticado y PENDIENTE DE QUE EL CLIENTE ACEPTE EL PRESUPUESTO. Las reparaciones del presupuesto NO están hechas.',
  esperando_recambio: 'La reparación está aceptada y en espera de recambios: aún no está terminada.',
  en_reparacion: 'El coche está en reparación: aún no está terminada.',
  sin_empezar: 'El coche todavía no ha empezado a repararse.',
  desconocido: 'No se sabe si la reparación está terminada: no la des por hecha salvo lo que conste como hecho.'
};
export const TITULO_ESTADO = { terminada: 'Informe de la reparación', pendiente_aceptar_presupuesto: 'Informe de diagnóstico y presupuesto', esperando_recambio: 'Informe del estado de la reparación', en_reparacion: 'Informe del estado de la reparación', sin_empezar: 'Informe del vehículo', desconocido: 'Informe del vehículo' };

async function datosOT(tenant, o, conImportes, fotosElegidas, pre, propuesta) {
  const t = tenant.id;
  const trs = (((await dataset(t, 'ots_trabajos')) || {}).filas || []).filter(x => String(x.idOT) === String(o.idOT));
  const mats = materialesDeOT((((await dataset(t, 'ots_materiales')) || {}).filas || []).filter(x => String(x.idOT) === String(o.idOT)));
  const notas = await all(`SELECT tipo, texto FROM ot_notas WHERE tenant_id=$1 AND ot_id=$2 AND texto <> '' AND texto NOT LIKE '📤%' AND texto NOT LIKE '🧪%' ORDER BY created_at`, [t, String(o.idOT)]);
  const veh = (((await dataset(t, 'ots_vehiculos')) || {}).filas || []).find(f => String(f.Matricula || '').replace(/[\s-]/g, '').toUpperCase() === String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase()) || {};
  const fs_ = await fotosDeOT(t, o.idOT);
  const elegidas = fotosElegidas ? fs_.filter(f => fotosElegidas.includes(Number(f.id))) : [];
  const imp = conImportes ? await importesOT(t, o.idOT) : null;
  const sit = nombreSituacion(tenant, o.idSituacion), estado = estadoReparacion(sit), terminada = estado === 'terminada';
  // minutos fichados por los mecánicos en cada línea de trabajo (lo que de verdad se ha trabajado)
  const fich = {};
  for (const r of await all(`SELECT linea_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::int AS min FROM fichajes WHERE tenant_id=$1 AND ot_id=$2 AND NOT anulado GROUP BY linea_id`, [t, String(o.idOT)]).catch(() => [])) fich[String(r.linea_id)] = r.min;
    return {
    vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '), matricula: o.Matricula, fecha_entrada: o.FechaEntrada, motivo_entrada: o.Averia || '',
    situacion_en_el_taller: sit, estado_de_la_reparacion: ESTADO_TXT[estado],
    // En GemiCar los trabajos se crean para hacer el presupuesto: hasta que el coche está terminado, solo está HECHO lo que ha fichado un mecánico
    trabajos_hechos_fichados_por_los_mecanicos: trs.filter(x => x.Trabajo && (terminada || (fich[String(x.idLinea)] || 0) > 0 || x.FichajeAbiertoDe)).map(x => ({ trabajo: String(x.Trabajo).trim(), minutos_fichados: fich[String(x.idLinea)] || 0, en_curso: !!x.FichajeAbiertoDe })),
    trabajos_presupuestados_sin_hacer: terminada ? [] : trs.filter(x => x.Trabajo && !((fich[String(x.idLinea)] || 0) > 0 || x.FichajeAbiertoDe)).map(x => String(x.Trabajo).trim()),
    [terminada ? 'materiales_cambiados' : 'materiales_cargados_en_la_orden_(no_implica_que_esten_montados)']: ((mats[o.idOT] || {}).lineas || []).map(m => m.t + (m.u !== 1 ? ' (' + String(m.u).replace('.', ',') + ')' : '')),
    notas_de_los_mecanicos: notas.map(x => x.texto),
    ultima_itv: veh.FechaUltimaITV || veh.FechaITV || null, fotos_adjuntas_al_informe: elegidas.length, notas_de_las_fotos: elegidas.map(f => f.nota).filter(Boolean),
    importes: imp,
    // uno o varios presupuestos (oficina puede marcar varios de la misma OT)
    presupuesto_para_la_propuesta: pre && pre.length ? (x => pre.length === 1 ? x[0] : x)(pre.map(p => ({ numero: p.num, fecha: p.fecha, aceptado_por_el_cliente: !!p.aceptado, lineas: p.lineas.map(l => ({ concepto: l.t, unidades: l.u, tipo: l.mo ? 'mano de obra' : 'pieza / material', ...(conImportes ? { importe_sin_iva: l.importe } : {}) })), ...(conImportes ? { total_sin_iva: p.base, total_con_iva: p.total } : {}) }))) : null,
    reparacion_propuesta_por_el_taller: !(pre && pre.length) && propuesta ? propuesta : null
  };
}

const ESTILOS = { normal: 'unas 150-250 palabras', corto: 'muy breve, unas 80-120 palabras', detallado: 'detallado, unas 300-450 palabras, explicando cada trabajo' };
async function redactar(tenant, datos, estilo, conImportes, documentos) {
  const cfg = configInforme(tenant);
  const sistema = 'Eres el jefe de taller de ' + empresa(tenant).nombre + (empresa(tenant).poblacion ? ' (' + empresa(tenant).poblacion + ')' : '') + ' y escribes al cliente el informe de su vehículo (diagnóstico, estado de la reparación o reparación terminada, según los datos). ' +
    'Español de España, de tú, cercano pero correcto y profesional, sin tecnicismos innecesarios (si usas uno, explícalo en pocas palabras). ' +
    'MUY IMPORTANTE — coherencia: en el programa del taller los trabajos se crean para hacer el presupuesto, así que un trabajo de la orden NO está hecho salvo que esté en trabajos_hechos_fichados_por_los_mecanicos (cuando la reparación está terminada, ahí van todos los trabajos de la orden). Solo puedes dar por HECHO: esos trabajos fichados y los diagnósticos o comprobaciones que consten en los documentos analizados o en las notas de los mecánicos. ' +
    'trabajos_presupuestados_sin_hacer y los materiales cargados en la orden NO están hechos ni montados: si los mencionas, como propuesta o trabajo pendiente. Ten en cuenta también estado_de_la_reparacion. ' +
    'presupuesto_para_la_propuesta puede ser un presupuesto o una lista de varios de la misma OT: si son varios, explícalos todos en «## Reparación propuesta», cada uno por separado con su número. Las líneas de un presupuesto (de presupuesto_para_la_propuesta o del PDF del presupuesto adjunto) que no esté aceptado son una PROPUESTA para que el cliente la acepte: escríbelas en futuro o condicional («te proponemos sustituir…», «habría que…»), NUNCA como reparado. ' +
    'Si el coche está pendiente de aceptar el presupuesto: «## Resumen» = qué traía, qué hemos comprobado y qué le proponemos; «## Trabajos realizados» = solo el diagnóstico y las comprobaciones hechas; en «## Reparación propuesta» explica el presupuesto. No pidas al cliente que acepte el presupuesto ni le digas cómo aceptarlo (eso se le envía por otra vía). ' +
    'Si hay indicaciones_del_taller, síguelas (qué destacar, qué contar o no contar, tono, datos que añade el taller): lo que digan como hecho o comprobado cuenta como dato del taller; sin saltarte las reglas de coherencia. ' +
    'Usa SOLO los datos que te dan: no inventes averías, piezas, kilómetros, fechas ni importes. No pongas códigos internos, referencias de piezas, nombres de los mecánicos ni de la IA. ' +
    'Formato: secciones con el título en una línea que empiece por «## » y viñetas «• »; sin negritas ni otros símbolos. Secciones, en este orden y solo si hay datos: ' +
    '«## Resumen» (2-3 frases: qué traía el coche, qué se ha hecho y cómo queda), «## Trabajos realizados», «## Recomendaciones» (solo lo que salga de las notas de los mecánicos o de los documentos analizados; indica la urgencia: Urgente, En la próxima revisión o A vigilar), ' +
    '«## Reparación propuesta» (solo si hay presupuesto_para_la_propuesta, presupuesto_en_pdf_adjunto (léelo en el PDF del presupuesto que te adjuntan) o reparacion_propuesta_por_el_taller: explica al cliente qué le proponemos hacer y por qué, en lenguaje sencillo, basándote SOLO en las líneas del presupuesto o en la propuesta del taller; agrupa piezas y mano de obra por trabajo; si la reparación está terminada y esos trabajos ya se hicieron, no la repitas como propuesta' + (conImportes ? '; indica el importe del presupuesto' : '; sin importes') + '), ' +
    '«## Próximo mantenimiento» (solo si hay datos, como la última ITV)' + (conImportes ? ', «## Importe» (con los importes que te dan, indicando si son sin IVA o con IVA)' : '') + '. ' +
    'Si te adjuntan documentos de la OT (informes de diagnóstico, hojas de mediciones, fotos de papeles, presupuestos de proveedores…), úsalos como fuente: saca lo que le sirve al cliente (diagnóstico, mediciones, códigos de avería explicados en palabras sencillas, garantías) sin copiar datos internos, precios de compra ni datos personales. ' +
    'Si documentos_adjuntos_al_informe tiene alguno, menciona en el resumen que van adjuntos al final del informe. ' +
    'Si fotos_adjuntas_al_informe es mayor que 0, menciona en el resumen que al final del informe van las fotos del trabajo (puedes usar sus notas). ' +
    'No saludes ni firmes: el saludo y la firma los pone el taller. Extensión: ' + (ESTILOS[estilo] || ESTILOS.normal) + '.';
  return llamarIA(tenant, 'informe_ot', cfg.modelo, sistema, 'Redacta el informe de la reparación con estos datos:\n' + JSON.stringify(datos), 3500, documentos);
}

// Texto para WhatsApp (los títulos «## X» pasan a *X*)
const conEnlace = (txt, ac) => ac ? txt.replace(/\n\nQuedamos a tu disposición/, '\n\n✅ *Para aceptar el presupuesto*, entra aquí y marca los trabajos que quieres que hagamos (es válido 12 días hábiles):\n' + ac.url + '\n\nQuedamos a tu disposición') : txt;
const aWhatsApp = (texto, o, est, tenant) => 'Hola, te enviamos el ' + (TITULO_ESTADO[est] || 'Informe de la reparación').replace(/^Informe/, 'informe') + ' de tu ' + ([o.Marca, o.Modelo].filter(Boolean).join(' ') || 'vehículo') + ' (' + o.Matricula + ').\n\n' +
  String(texto).replace(/^##\s*(.+)$/gm, '*$1*') + '\n\nQuedamos a tu disposición para cualquier duda.\n' + empresa(tenant).firmaTexto;

async function pdfInforme(tenant, inf) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Informe de reparación ' + inf.matricula, Author: tenant.nombre } });
  const trozos = []; doc.on('data', b => trozos.push(b));
  const fin = new Promise(res => doc.on('end', () => res(Buffer.concat(trozos))));
  const emp = empresa(tenant), logo = await archivo(tenant, 'logo');
  try { if (logo) doc.image(logo.buf, 50, 40, { width: 130 }); else doc.font('Helvetica-Bold').fontSize(16).fillColor('#005898').text(emp.nombre, 50, 50); } catch (e) { }
  doc.fontSize(18).fillColor('#005898').text(TITULO_ESTADO[inf.estado_reparacion] || 'Informe de la reparación', 200, 52, { align: 'right' });
  doc.fontSize(10).fillColor('#555').text(fechaES(inf.updated_at || new Date()), 200, 76, { align: 'right' });
  doc.moveTo(50, 110).lineTo(545, 110).strokeColor('#005898').lineWidth(1.5).stroke();
  doc.y = 122; doc.x = 50;
  doc.fontSize(11).fillColor('#1F2732');
  doc.font('Helvetica-Bold').text('Vehículo: ', { continued: true }).font('Helvetica').text(inf.vehiculo + '   ·   Matrícula: ' + inf.matricula);
  doc.font('Helvetica-Bold').text('Orden de trabajo: ', { continued: true }).font('Helvetica').text(String(inf.ot_num || ''));
  doc.moveDown(0.8);
  for (const l of String(inf.texto).split('\n')) {
    if (/^##\s*/.test(l)) { doc.moveDown(0.5).font('Helvetica-Bold').fontSize(13).fillColor('#005898').text(l.replace(/^##\s*/, '')).moveDown(0.2); continue; }
    if (!l.trim()) { doc.moveDown(0.3); continue; }
    doc.font('Helvetica').fontSize(11).fillColor('#1F2732').text(l, { paragraphGap: 2, indent: /^•/.test(l) ? 8 : 0 });
  }
  // Enlace para aceptar el presupuesto (si se ha enviado con él)
  const ac = inf.id ? await aceptacionDeInforme(inf.id).catch(() => null) : null;
  if (ac && ac.estado === 'pendiente') {
    const url = urlAceptacion(ac.token);
    doc.moveDown(1).font('Helvetica-Bold').fontSize(12).fillColor('#1f8a4c').text('Para aceptar el presupuesto').font('Helvetica').fontSize(10.5).fillColor('#1F2732')
      .text('Entra en este enlace y marca los trabajos que quieres que hagamos (válido 12 días hábiles):').fillColor('#005898').text(url, { link: url, underline: true });
  }
  doc.moveDown(1.2).font('Helvetica').fontSize(11).fillColor('#1F2732').text('Quedamos a tu disposición para cualquier duda.').moveDown(0.3).font('Helvetica-Bold').text(emp.nombre);
  const pie = () => doc.font('Helvetica').fontSize(8.5).fillColor('#777').text([emp.dirCorta, emp.telefono].filter(Boolean).join(' · '), 50, 780, { align: 'center', width: 495, lineBreak: false });
  pie();
  // Fotos del trabajo: 2 por fila, 6 por página, con su nota debajo
  const ids = (inf.fotos || []).map(Number);
  if (ids.length) {
    const fotos = (await all(`SELECT * FROM ot_medios WHERE tenant_id=$1 AND ot_id=$2 AND id = ANY($3::bigint[]) AND borrado_en IS NULL`, [inf.tenant_id, String(inf.ot_id), ids]))
      .sort((a, b) => ids.indexOf(Number(a.id)) - ids.indexOf(Number(b.id)));
    const imgs = [];
    for (const f of fotos) { const r = await imagenParaPdf(tenant, f).catch(() => null); if (r) imgs.push({ r, nota: f.nota }); }
    // 2 fotos por página ocupando el folio, cada una con su nota debajo
    const W = 515, H = 305;
    imgs.forEach((im, k) => {
      const enPag = k % 2;
      if (enPag === 0) {
        doc.addPage();
        doc.font('Helvetica-Bold').fontSize(14).fillColor('#005898').text('Fotos del trabajo · ' + inf.matricula, 50, 50);
        doc.moveTo(50, 72).lineTo(545, 72).strokeColor('#005898').lineWidth(1).stroke();
        pie();
      }
      const x = 40, y = 82 + enPag * (H + 40);
      try { doc.image(im.r, x, y, { fit: [W, H], align: 'center', valign: 'center' }); } catch (e) { doc.rect(x, y, W, H).strokeColor('#ccc').stroke(); }
      if (im.nota) doc.font('Helvetica').fontSize(10).fillColor('#444').text(String(im.nota).slice(0, 300), x, y + H + 5, { width: W, height: 28, ellipsis: true, align: 'center' });
    });
  }
  // Documentos adjuntos: las fotos/imágenes, una por página; los PDF se añaden enteros al final
  const adj = (inf.docs_adjuntar || []).map(Number);
  const docsAdj = adj.length ? (await docsDeOT(inf.tenant_id, inf.ot_id)).filter(d => adj.includes(Number(d.id))).sort((a, b) => adj.indexOf(Number(a.id)) - adj.indexOf(Number(b.id))) : [];
  const pdfsAdj = [];
  for (const d of docsAdj) {
    const t = tipoDoc(d), buf = t ? await leerDocumento(tenant, d).catch(() => null) : null;
    if (!buf) continue;
    if (t === 'pdf') { pdfsAdj.push(buf); continue; }
    if (t !== 'imagen' || !/jpeg|png/i.test(d.mime)) continue;
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#005898').text('Documento adjunto · ' + d.titulo, 40, 45, { width: 515, lineBreak: false, ellipsis: true });
    doc.moveTo(40, 68).lineTo(555, 68).strokeColor('#005898').lineWidth(1).stroke();
    try { doc.image(buf, 40, 80, { fit: [515, 690], align: 'center', valign: 'center' }); } catch (e) { }
    pie();
  }
  const cAdj = inf.carpeta_adjuntar || [];
  if (cAdj.length) {
    const o = await otAbierta(inf.tenant_id, inf.ot_id);
    if (o) for (const id of cAdj) { const b = await pdfCarpetaCliente(tenant, o, id).catch(() => null); if (b) pdfsAdj.push(b); }
  }
  doc.end();
  if (!pdfsAdj.length) return fin;
  const base = await PDFLib.load(await fin);
  for (const b of pdfsAdj) {
    try { const src = await PDFLib.load(b, { ignoreEncryption: true }); for (const pg of await base.copyPages(src, src.getPageIndices())) base.addPage(pg); } catch (e) { }
  }
  return Buffer.from(await base.save());
}

const vista = i => ({ id: Number(i.id), indicaciones: i.indicaciones || '', fotos: (i.fotos || []).map(Number), docsAnalizar: (i.docs_analizar || []).map(Number), docsAdjuntar: (i.docs_adjuntar || []).map(Number), carpetaAnalizar: i.carpeta_analizar || [], carpetaAdjuntar: i.carpeta_adjuntar || [], presupuesto: i.presupuesto || '', propuesta: i.propuesta || '', texto: i.texto, estado: i.estado, conImportes: i.con_importes, estilo: i.estilo, automatico: i.automatico, canal: i.canal, enviadoEn: i.enviado_en, creado: i.created_at, actualizado: i.updated_at, autor: i.autor || '', enviadoPor: i.enviador || '' });

async function nuevoBorrador(tenant, o, { conImportes, estilo, userId, automatico, fotos, presupuesto, propuesta, docsAnalizar, docsAdjuntar, carpeta, carpetaAnalizar, carpetaAdjuntar, indicaciones }) {
  indicaciones = String(indicaciones || '').trim().slice(0, 3000);
  // Reparación propuesta: el presupuesto elegido (por defecto el de la OT o el más reciente); 'ninguno' = sin presupuesto
  const pres = await presupuestosOT(tenant.id, o);
  // uno o varios presupuestos de la misma OT («261550,261549»)
  const pedidos = String(presupuesto || '').split(',').map(x => x.trim()).filter(Boolean);
  const elegidos = presupuesto === 'ninguno' ? [] : pedidos.length ? pres.filter(p => pedidos.includes(p.num)) : [];
  const pre = presupuesto === 'ninguno' ? null : elegidos.length ? elegidos : (pres[0] ? [pres[0]] : null);
  presupuesto = pre ? pre.map(p => p.num).join(',') : presupuesto;
  propuesta = String(propuesta || '').trim().slice(0, 1500);
  if (!Array.isArray(fotos)) fotos = (await fotosDeOT(tenant.id, o.idOT)).map(f => Number(f.id)).slice(-MAX_FOTOS); // por defecto, todas (las últimas 12)
  const datos = await datosOT(tenant, o, conImportes, fotos, pre, propuesta);
  // documentos que lee la IA (PDF y fotos tal cual; los de texto, dentro de los datos), hasta 10 MB en total
  docsAnalizar = Array.isArray(docsAnalizar) ? docsAnalizar : []; docsAdjuntar = Array.isArray(docsAdjuntar) ? docsAdjuntar : [];
  const todos = await docsDeOT(tenant.id, o.idOT), documentos = [], omitidos = [], textos = [];
  let total = 0;
  for (const d of todos.filter(x => docsAnalizar.includes(Number(x.id)))) {
    const t = tipoDoc(d); if (!t) continue;
    const buf = await leerDocumento(tenant, d).catch(() => null);
    if (!buf) { omitidos.push(d.titulo + ' (no se pudo abrir)'); continue; }
    if (total + buf.length > MAX_DOCS_BYTES) { omitidos.push(d.titulo + ' (demasiado grande)'); continue; }
    total += buf.length;
    if (t === 'texto') textos.push({ titulo: d.titulo, texto: buf.toString('utf8').slice(0, 20000) });
    else documentos.push({ tipo: t, mime: t === 'pdf' ? 'application/pdf' : d.mime, titulo: d.titulo, datos: buf.toString('base64') });
  }
  // PDF de la carpeta del cliente (OR, PRE, ALB, FACT)
  carpeta = carpeta || []; carpetaAnalizar = carpetaAnalizar || []; carpetaAdjuntar = carpetaAdjuntar || [];
  for (const a of carpeta.filter(x => carpetaAnalizar.includes(x.id))) {
    if (String(a.id).startsWith('apppre:')) {
      const p = await one('SELECT numero, titulo, lineas, notas FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [Number(String(a.id).slice(7)) || 0, tenant.id]).catch(() => null);
      if (p) { textos.push({ titulo: a.nombre, texto: ('Presupuesto de la app PRE ' + p.numero + (p.titulo ? ' · ' + p.titulo : '') + '\n' + (p.lineas || []).map(x => [x.tipo === 'mo' ? 'MANO DE OBRA' : 'MATERIAL', x.ref || '', x.desc || '', 'uds ' + x.uds, 'precio ' + x.precio, 'dto ' + (x.dto || 0) + '%'].join(' | ')).join('\n') + (p.notas ? '\nNotas: ' + p.notas : '')).slice(0, 20000) }); continue; }
    }
    const buf = await pdfCarpetaCliente(tenant, o, a.id).catch(() => null);
    if (!buf) { omitidos.push(a.nombre + ' (no se pudo traer de OneDrive)'); continue; }
    if (total + buf.length > MAX_DOCS_BYTES) { omitidos.push(a.nombre + ' (demasiado grande)'); continue; }
    total += buf.length;
    documentos.push({ tipo: 'pdf', mime: 'application/pdf', titulo: a.nombre, datos: buf.toString('base64') });
  }
  const preCarpeta = carpeta.filter(x => carpetaAnalizar.includes(x.id) && /^PRE/i.test(x.tipo || x.nombre)).map(x => x.nombre);
  if (!(pre && pre.length) && preCarpeta.length) datos.presupuesto_en_pdf_adjunto = preCarpeta;
  datos.documentos_analizados = carpeta.filter(x => carpetaAnalizar.includes(x.id)).map(x => x.nombre).concat(todos.filter(x => docsAnalizar.includes(Number(x.id))).map(x => x.titulo));
  if (textos.length) datos.textos_de_documentos = textos;
  datos.documentos_adjuntos_al_informe = todos.filter(x => docsAdjuntar.includes(Number(x.id))).map(x => x.titulo).concat(carpeta.filter(x => carpetaAdjuntar.includes(x.id)).map(x => x.nombre));
  const estadoRep = estadoReparacion(nombreSituacion(tenant, o.idSituacion));
  if (indicaciones) datos.indicaciones_del_taller = indicaciones;
  const r = await redactar(tenant, datos, estilo, conImportes && !!datos.importes, documentos);
  if (!r.ok) return r;
  const fila = await one(`INSERT INTO ot_informes(tenant_id,ot_id,ot_num,matricula,vehiculo,texto,con_importes,estilo,modelo,coste,creado_por,automatico,fotos,presupuesto,propuesta,docs_analizar,docs_adjuntar,carpeta_analizar,carpeta_adjuntar,estado_reparacion,indicaciones)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`, [tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', [o.Marca, o.Modelo].filter(Boolean).join(' '), r.texto, !!(conImportes && datos.importes), estilo || 'normal', configInforme(tenant).modelo, r.coste || 0, userId || null, !!automatico, fotos, pre ? pre.map(p => p.num).join(',') : '', pre ? '' : propuesta, docsAnalizar, docsAdjuntar, carpetaAnalizar, carpetaAdjuntar, estadoRep, indicaciones]);
  return { ok: true, informe: fila, omitidos };
}

// Borrador automático (al pulsar Terminado o al pasar a la situación elegida). No se envía nada.
export async function informeAutomatico(tenant, o, motivo) {
  const cfg = configInforme(tenant);
  if (cfg.auto === 'no') return null;
  if (await one(`SELECT 1 FROM ot_informes WHERE tenant_id=$1 AND ot_id=$2 AND created_at > now() - interval '3 days'`, [tenant.id, String(o.idOT)])) return null;
  const r = await nuevoBorrador(tenant, o, { conImportes: cfg.importesPorDefecto, estilo: 'normal', automatico: true });
  if (!r.ok) return null;
  const titulo = '📝 Informe para el cliente listo para revisar · ' + (o.Matricula || 'OT ' + o.NumOT);
  const sinPre = !r.informe.presupuesto;
  const detalle = 'La IA ha preparado el informe de la reparación de ' + [o.Matricula, [o.Marca, o.Modelo].filter(Boolean).join(' '), 'OT ' + o.NumOT].filter(Boolean).join(' · ') + ' (' + motivo + ').' + (sinPre ? '\n⚠️ No hay presupuesto en GemiCar: va sin reparación propuesta. Si quieres proponer una, vuelve a redactarlo y elige la opción.' : '\nLa reparación propuesta sale del presupuesto ' + r.informe.presupuesto + '.') + '\nRevísalo y envíalo desde Taller → ficha del coche → 📝 Informe para el cliente.\n\n' + String(r.informe.texto).slice(0, 600);
  const ref = 'inf:' + o.idOT;
  const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'presupuestos','normal',$2,$3,$4,'Informe IA',$5,'[]','pendiente') RETURNING id`, [tenant.id, titulo, detalle, (o.Matricula || '').toUpperCase(), ref]);
  notificar(tenant, { permiso: 'taller.docs_enviar' }, { titulo, cuerpo: 'Revísalo y envíalo desde la ficha del coche.', url: '/#/taller', tag: 'aviso-' + av.id }).catch(() => {});
  return r.informe;
}

export function registrarInforme(app) {
  const pre = { preHandler: requiere('taller.docs_enviar') };
  const leer = async (req, reply) => {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) { reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' }); return null; }
    return o;
  };
  const delOT = (req, id) => one(`SELECT * FROM ot_informes WHERE id=$1 AND tenant_id=$2 AND ot_id=$3`, [id, req.tenant.id, String(req.params.ot)]);
  const movil = o => { const m = String(o.Movil || '').replace(/\D/g, ''); return !m ? '' : (m.length === 9 ? '34' + m : m); };

  app.get('/api/taller/:ot/informe', pre, async (req, reply) => {
    const o = await leer(req, reply); if (!o) return;
    const lista = await all(`SELECT i.*, a.nombre AS autor, e.nombre AS enviador FROM ot_informes i LEFT JOIN users a ON a.id=i.creado_por LEFT JOIN users e ON e.id=i.enviado_por
      WHERE i.tenant_id=$1 AND i.ot_id=$2 ORDER BY i.created_at DESC LIMIT 10`, [req.tenant.id, String(o.idOT)]);
    const imp = await importesOT(req.tenant.id, o.idOT);
    const fotos = (await fotosDeOT(req.tenant.id, o.idOT)).map(f => ({ id: Number(f.id), nota: f.nota, mini: '/api/medios/' + f.id + (f.miniatura ? '/mini' : '/archivo') }));
    const pres = (await presupuestosOT(req.tenant.id, o)).map(resumenPre);
    const docs = (await docsDeOT(req.tenant.id, o.idOT)).map(docVista);
    const carpeta = await pdfsCarpeta(req.tenant, o);
    return { ok: true, informes: lista.map(vista), fotos, maxFotos: MAX_FOTOS, presupuestos: pres, docs, maxDocs: MAX_DOCS, carpeta: carpeta.archivos, carpetaError: carpeta.ok ? '' : carpeta.error, importes: imp, movil: movil(o), telefonos: await telefonosDe(req.tenant.id, o), cliente: o.NombreCliente || '', num: o.NumOT || '', matricula: o.Matricula || '',
      config: configInforme(req.tenant), puedeConfig: tiene(req.user.permisos, 'admin.taller') };
  });
  app.post('/api/taller/:ot/informe', pre, async (req, reply) => {
    const o = await leer(req, reply); if (!o) return;
    const b = req.body || {};
    // Sin presupuesto en GemiCar: primero hay que elegir la reparación que se propone (o decir que va sin propuesta)
    const carpeta = (Array.isArray(b.carpetaAnalizar) && b.carpetaAnalizar.length) || (Array.isArray(b.carpetaAdjuntar) && b.carpetaAdjuntar.length) ? (await pdfsCarpeta(req.tenant, o)).archivos : [];
    const cA = idsCarpeta(b.carpetaAnalizar, carpeta), cJ = idsCarpeta(b.carpetaAdjuntar, carpeta);
    const preEnCarpeta = carpeta.some(a => cA.includes(a.id) && /^PRE/i.test(a.tipo || a.nombre));
    const hayPre = preEnCarpeta || (b.presupuesto !== 'ninguno' && (await presupuestosOT(req.tenant.id, o)).length > 0);
    if (!hayPre && !String(b.propuesta || '').trim() && !b.sinPropuesta) return reply.code(409).send({ ok: false, necesitaPropuesta: true, error: 'No hay presupuesto: elige qué reparación proponer' });
    const r = await nuevoBorrador(req.tenant, o, { presupuesto: b.presupuesto, propuesta: b.sinPropuesta ? '' : b.propuesta, conImportes: !!b.importes, estilo: ['normal', 'corto', 'detallado'].includes(b.estilo) ? b.estilo : 'normal', userId: req.user.id, fotos: await fotosValidas(req.tenant.id, o.idOT, b.fotos),
      docsAnalizar: await docsValidos(req.tenant.id, o.idOT, b.docsAnalizar, 'analizar'), docsAdjuntar: await docsValidos(req.tenant.id, o.idOT, b.docsAdjuntar, 'adjuntar'), carpeta, carpetaAnalizar: cA, carpetaAdjuntar: cJ, indicaciones: b.indicaciones });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'La IA no ha podido redactarlo' });
    await auditar(req.tenant.id, req.user.id, 'informe_ot_generado', { ot: o.NumOT, mat: o.Matricula, importes: !!b.importes });
    return { ok: true, informe: vista(r.informe), sinImportes: !!b.importes && !r.informe.con_importes, omitidos: r.omitidos || [] };
  });
  // Sin presupuesto: la IA propone 2-3 opciones de reparación (con la avería, los trabajos y las notas) para que oficina elija
  app.post('/api/taller/:ot/informe/opciones', pre, async (req, reply) => {
    const o = await leer(req, reply); if (!o) return;
    const datos = await datosOT(req.tenant, o, false, [], null, null);
    delete datos.importes; delete datos.presupuesto_para_la_propuesta; delete datos.reparacion_propuesta_por_el_taller;
    const sistema = 'Eres el jefe de taller de ' + empresa(req.tenant).nombre + '. No hay presupuesto para esta OT y tienes que preguntar a la dirección qué reparación proponer al cliente. ' +
      'Con SOLO los datos que te dan (avería, trabajos, materiales y notas de los mecánicos), propón de 2 a 3 opciones de reparación realistas y distintas (p. ej. la reparación completa recomendada, una más económica o parcial, o diagnosticar más a fondo antes). ' +
      'No inventes piezas ni importes. Si faltan datos para decidir, una de las opciones puede ser «Diagnóstico adicional». ' +
      'Responde SOLO con JSON, sin texto alrededor: {"pregunta":"pregunta corta para la dirección","opciones":[{"titulo":"máx. 8 palabras","detalle":"1-2 frases para el cliente: qué se haría y por qué"}]}';
    const r = await llamarIA(req.tenant, 'informe_ot_opciones', configInforme(req.tenant).modelo, sistema, 'Datos de la OT:\n' + JSON.stringify(datos), 1200);
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'La IA no ha podido proponer opciones' });
    let j = null;
    try { j = JSON.parse(String(r.texto).replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch (e) { }
    const ops = ((j && j.opciones) || []).filter(x => x && x.titulo).slice(0, 4).map(x => ({ titulo: String(x.titulo).slice(0, 80), detalle: String(x.detalle || '').slice(0, 400) }));
    return { ok: true, pregunta: (j && j.pregunta) || '¿Qué reparación propongo al cliente?', opciones: ops };
  });
  app.patch('/api/taller/:ot/informe/:id', pre, async (req, reply) => {
    const b = req.body || {};
    const i = await delOT(req, req.params.id);
    if (!i) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    if (b.texto !== undefined) {
      const texto = String(b.texto || '').trim().slice(0, 20000);
      if (!texto) return reply.code(400).send({ ok: false, error: 'El informe está vacío' });
      await q(`UPDATE ot_informes SET texto=$1, editado=true, updated_at=now() WHERE id=$2`, [texto, i.id]);
    }
    if (Array.isArray(b.carpetaAdjuntar)) {
      const o = await otAbierta(req.tenant.id, req.params.ot);
      if (o) await q(`UPDATE ot_informes SET carpeta_adjuntar=$1, updated_at=now() WHERE id=$2`, [idsCarpeta(b.carpetaAdjuntar, (await pdfsCarpeta(req.tenant, o)).archivos), i.id]);
    }
    const adjD = await docsValidos(req.tenant.id, req.params.ot, b.docsAdjuntar, 'adjuntar');
    if (adjD) await q(`UPDATE ot_informes SET docs_adjuntar=$1, updated_at=now() WHERE id=$2`, [adjD, i.id]);
    const fotos = await fotosValidas(req.tenant.id, req.params.ot, b.fotos);
    if (fotos) await q(`UPDATE ot_informes SET fotos=$1, updated_at=now() WHERE id=$2`, [fotos, i.id]);
    return { ok: true };
  });
  app.get('/api/taller/:ot/informe/:id/pdf', pre, async (req, reply) => {
    const i = await delOT(req, req.params.id);
    if (!i) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    const pdf = await pdfInforme(req.tenant, i);
    return reply.type('application/pdf').header('Cache-Control', 'no-store').header('Content-Disposition', (req.query.descargar ? 'attachment' : 'inline') + '; filename="INF ' + String(i.ot_num || i.ot_id).replace(/[-\/ ]/g, '_') + '.pdf"').send(pdf);
  });
  // Eliminar un informe (borrador o ya enviado; queda en el historial)
  app.delete('/api/taller/:ot/informe/:id', pre, async (req, reply) => {
    const i = await delOT(req, req.params.id);
    if (!i) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    await q('DELETE FROM ot_informes WHERE id=$1', [i.id]);
    await auditar(req.tenant.id, req.user.id, 'informe_ot_eliminado', { ot: i.ot_num, mat: i.matricula, estado: i.estado });
    return { ok: true };
  });
  // n8n recoge el PDF para guardarlo en OneDrive y mandarlo por WhatsApp
  app.get('/api/ingest/informes/:id/pdf', { preHandler: requiereApiKey }, async (req, reply) => {
    const i = await one('SELECT * FROM ot_informes WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!i) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    return reply.type('application/pdf').send(await pdfInforme(req.tenant, i));
  });
  app.post('/api/taller/:ot/informe/:id/enviar', pre, async (req, reply) => {
    const o = await leer(req, reply); if (!o) return;
    const i = await delOT(req, req.params.id);
    if (!i) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const b = req.body || {}, canal = String(b.canal || '');
    const nombre = 'INF ' + String(o.NumOT || o.idOT).replace(/[-\/ ]/g, '_') + '.pdf';
    let msg = '';
    // con presupuesto pendiente: enlace para que el cliente lo acepte (va en el texto, el correo y el PDF)
    const ac = ['whatsapp', 'whatsapp_pdf', 'correo'].includes(canal) && b.aceptacion !== false ? await prepararAceptacion(req.tenant, o, i, req.user.id, await presupuestosOT(req.tenant.id, o)).catch(() => null) : null;
    if (canal === 'whatsapp' || canal === 'whatsapp_pdf') {
      const tel = telefonoElegido(b, o);
      if (!tel) return reply.code(400).send({ ok: false, error: b.telefono ? 'Ese teléfono no es válido' : 'La OT no tiene móvil del cliente en GemiCar: escribe un teléfono' });
      const cod = String(o.CodigoCliente || '').replace(/\D/g, '');
      if (!cod) return reply.code(400).send({ ok: false, error: 'La OT no tiene código de cliente' });
      const c = (req.tenant.config || {}).n8n || {};
      if (!c.url) return reply.code(502).send({ ok: false, error: 'La integración con n8n no está configurada' });
      let j = {};
      try {
        const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-docs-cliente'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
          body: JSON.stringify({ accion: 'enviar_pdf', taller: req.tenant.slug, cod_cliente: cod, telefono: tel, informe_id: Number(i.id), filename: nombre,
            texto: canal === 'whatsapp' ? conEnlace(aWhatsApp(i.texto, o, i.estado_reparacion, req.tenant), ac).slice(0, 4000) : '', etiqueta: (TITULO_ESTADO[i.estado_reparacion] || 'Informe de la reparación').toLowerCase() + ' de tu vehículo ' + (o.Matricula || ''),
            num_ot: o.NumOT || '', cliente: (o.NombreCliente || '') + ' (cód. ' + o.CodigoCliente + ')', quien: req.user.nombre }), signal: AbortSignal.timeout(90000) });
        j = await r.json().catch(() => ({})); if (!r.ok && j.ok !== false) j = { ok: false, error: 'n8n respondió ' + r.status };
      } catch (e) { j = { ok: false, error: 'No se pudo contactar con n8n' }; }
      if (j.ok === false) return reply.code(502).send({ ok: false, error: j.error || 'No se pudo enviar' });
      msg = j.msg || 'Enviado por WhatsApp a +' + tel;
      await (await import('../whatsapp/registro.js')).apuntarWhatsApp(req.tenant.id, { ot_ref: String(o.idOT), ot_num: o.NumOT || '', matricula: o.Matricula || '', telefono: tel,
        que: (TITULO_ESTADO[i.estado_reparacion] || 'Informe de la reparación') + (canal === 'whatsapp_pdf' ? ' (PDF)' : ''), origen: 'informe', wamid: j.wamid || '', user_id: req.user.id });
      await recordarTel(req.tenant.id, o, tel, req.user.id);
    } else if (canal === 'correo') {
      const email = String(b.email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply.code(400).send({ ok: false, error: 'Pon el correo del cliente' });
      const pdf = await pdfInforme(req.tenant, i);
      const cuerpo = conEnlace(aWhatsApp(i.texto, o, i.estado_reparacion, req.tenant), ac).replace(/^\*(.+)\*$/gm, '$1').replace(/\*(Para aceptar el presupuesto)\*/, '$1');
      const r = await enviarCorreo(req.tenant, { para: email, asunto: (TITULO_ESTADO[i.estado_reparacion] || 'Informe de la reparación') + ' de tu vehículo ' + (o.Matricula || ''), texto: cuerpo, remitente: empresa(req.tenant).nombre, adjuntos: [{ nombre, tipo: 'application/pdf', datos: pdf }] });
      if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'No se pudo enviar el correo' });
      msg = 'Enviado por correo a ' + email;
    } else return reply.code(400).send({ ok: false, error: 'Elige cómo enviarlo' });
    if (ac && ac.token) await q('UPDATE presupuesto_aceptaciones SET enviado_en=now() WHERE token=$1', [ac.token]).catch(() => {});
    await q(`UPDATE ot_informes SET estado='enviado', canal=$1, enviado_por=$2, enviado_en=now(), updated_at=now() WHERE id=$3`, [canal, req.user.id, i.id]);
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, '📤 Informe de la reparación enviado al cliente (' + ({ whatsapp: 'WhatsApp con texto y PDF', whatsapp_pdf: 'PDF por WhatsApp', correo: 'correo' }[canal]) + ')' + (ac ? ' con enlace para aceptar el presupuesto ' + ac.presupuesto : '')]);
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now() WHERE tenant_id=$2 AND ref=$3 AND estado='pendiente'`, [req.user.nombre, req.tenant.id, 'inf:' + o.idOT]);
    await auditar(req.tenant.id, req.user.id, 'informe_ot_enviado', { ot: o.NumOT, mat: o.Matricula, canal });
    return { ok: true, msg: msg + (ac ? ' · con enlace para aceptar el presupuesto' : ''), aceptacion: ac ? ac.url : null };
  });
  // Ajustes del informe (administración): automático, situación, importes por defecto
  app.post('/api/taller/informe/config', { preHandler: requiere('admin.taller') }, async (req, reply) => {
    const b = req.body || {}, act = configInforme(req.tenant);
    const nueva = { auto: ['no', 'terminado', 'situacion'].includes(b.auto) ? b.auto : act.auto, situacion: /^\d{1,4}$/.test(String(b.situacion || '')) ? String(b.situacion) : act.situacion,
      modelo: ['haiku', 'sonnet'].includes(b.modelo) ? b.modelo : act.modelo, importesPorDefecto: b.importesPorDefecto == null ? act.importesPorDefecto : !!b.importesPorDefecto };
    await q(`UPDATE tenants SET config = jsonb_set(config, '{informeOT}', $1::jsonb) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'informe_ot_config', nueva);
    return { ok: true, config: nueva };
  });
}

// Tras recibir las OT de GemiCar: borrador automático para las que acaban de pasar a la situación elegida
export async function informesPorSituacion(tenant, antes, ahora) {
  const cfg = configInforme(tenant);
  if (cfg.auto !== 'situacion') return 0;
  const prev = new Map(antes.map(o => [o.idOT, String(o.idSituacion)]));
  let k = 0;
  for (const o of ahora) {
    if (o.Estado !== '0' || String(o.idSituacion) !== cfg.situacion || !prev.has(o.idOT) || prev.get(o.idOT) === cfg.situacion) continue;
    if (await informeAutomatico(tenant, o, 'al pasar a la situación ' + cfg.situacion).catch(() => null)) k++;
  }
  return k;
}
