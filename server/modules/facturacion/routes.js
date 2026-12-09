// Facturación con VERI*FACTU a través de Verifacti (22/11/2026, migración 083). Ver ARQUITECTURA.md → Facturación.
// De momento en PRUEBAS: GemiCar sigue facturando hasta que José pulse «Pasar a producción» (Estado de preparación en verde).
import fs from 'node:fs';
import { all, one } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { servir } from '../archivo/emitir.js';
import { fac, log, emisorDe, cifrar, hayClaveMaestra, asegurarSeries, verificarLog, hoyMadrid } from './base.js';
import { crearBorrador, emitirBorrador, propuestaDeOT, calcular, receptorDe, rectificar, nuevoRegistro, reintentar, apuntarCobro, configFacturacion, webhook, ultimoWebhook, proveedorDe, cuadreXml, tareaFacturacion } from './emision.js';
import { pdfFactura, datosFactura } from './pdf.js';
import { enviarCorreo } from '../../n8n.js';
import { configPresupuesto } from '../materiales/presupuestos.js';
import { registrarDeclaracion, FAC_VERSION } from './declaracion.js';
import { estadoPreparacion, marcar, lanzar, pasarAProduccion, vaciarPruebas, PRUEBAS, COMPROBACIONES } from './preparacion.js';

export const modulo = { id: 'facturacion', titulo: 'Facturación', corto: 'Facturas', icono: 'file', orden: 24.2, menu: true, permisos: ['facturacion.ver'] };
// Cada minuto, en todos los talleres que facturan: cola de envíos, consultas de respaldo y XML
export async function tareaTodos() {
  const ts = await all("SELECT * FROM tenants t WHERE EXISTS (SELECT 1 FROM pg_tables WHERE tablename='fac_registros')");
  for (const t of ts) await tareaFacturacion(t).catch(() => null);
}

const e2 = c => c == null ? null : Math.round(Number(c)) / 100;
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
const ERR = (reply, e) => reply.code(e.code && e.code >= 400 && e.code < 600 ? e.code : 500).send(Object.assign({ ok: false, error: e.code ? e.message : 'Error interno: ' + e.message }, e.confirmar ? { confirmar: e.confirmar } : {}));
const R = fn => async (req, reply) => { try { return await fn(req, reply); } catch (e) { if (!e.code) req.log.error(e); return ERR(reply, e); } };

// Estado que se enseña de cada factura (último envío del alta o subsanación y de la anulación)
function estadoFactura(est) {
  const alta = est.filter(x => x.operacion !== 'anulacion').pop(), anul = est.filter(x => x.operacion === 'anulacion').pop();
  const anulada = !!(anul && ['aceptado', 'aceptado_errores'].includes(anul.estado));
  return { estado: alta ? alta.estado : 'pendiente', anulada, anulacion: anul ? anul.estado : null, incidencia: !!(alta && alta.incidencia), mensaje: alta ? alta.mensaje : '', codigo: alta ? alta.codigo_error : '',
    reintentarEn: alta ? alta.reintentar_en : null, noAdmitida: !!(alta && alta.estado === 'error_envio' && ['400', '422'].includes(String(alta.codigo_error || ''))), registroId: alta ? Number(alta.registro_id) : null, registroAnulacion: anul ? Number(anul.registro_id) : null };
}
const salidaFactura = (f, est, cobrado) => Object.assign({ id: Number(f.id), numero: f.numero, serie: f.serie, tipo: f.tipo_factura, entorno: f.entorno, fecha: diaTxt(f.fecha_expedicion),
  cliente: (f.receptor || {}).nombre || '', nif: (f.receptor || {}).id || '', ot: (f.origen || {}).ot_num || '', matricula: (f.origen || {}).matricula || '',
  base: e2(f.base_cent), cuota: e2(f.cuota_cent), total: e2(f.total_cent), cobrado: e2(cobrado || 0), rectifica: f.rectifica || null, fechaOperacion: f.fecha_operacion ? diaTxt(f.fecha_operacion) : '' }, estadoFactura(est));

// 04/12/2026: correo de la factura (texto predefinido en Ajustes y datos bancarios si el cliente paga por transferencia)
const CORREO_ASUNTO = 'Factura {numero}{ · matricula} · {empresa}';
const CORREO_TEXTO = 'Hola {cliente}:\n\nTe enviamos adjunta la factura {numero}{ de tu vehículo matricula}, por importe de {importe} €.\n\nGracias por confiar en nosotros. Cualquier duda, estamos a tu disposición.\n\n{empresa}';
const CORREO_TRANSF = 'Puedes pagarla por transferencia a:\nTitular: {titular}\nIBAN: {iban}\nConcepto: factura {numero}';
// {campo} se sustituye; {texto campo} solo sale si el campo tiene valor ({ de tu vehículo matricula} → « de tu vehículo 0769HXK»)
const rellenar = (tpl, d) => String(tpl || '').replace(/\{([^{}]*?)(\w+)\}/g, (m, pre, k) => !(k in d) ? m : d[k] ? (pre || '') + d[k] : '');
const esTransferencia = s => /transf/i.test(String(s || ''));
async function clienteDeFactura(t, rcp) {
  if (!rcp || !(rcp.codigo || rcp.id)) return null;
  return one(`SELECT email, forma_pago, movil, telefono FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL
    AND ((codigo <> '' AND codigo=$2) OR (nif <> '' AND upper(replace(nif,'-',''))=upper($3))) ORDER BY (codigo=$2) DESC, (email <> '') DESC, id LIMIT 1`, [t, String(rcp.codigo || ''), String(rcp.id || '')]).catch(() => null);
}
function ibanValido(iban) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const r = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, ch => String(ch.charCodeAt(0) - 55));
  let m = 0; for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}

export function registrar(app) {
  registrarDeclaracion(app);
  const ver = { preHandler: requiere('facturacion.ver') };
  const borr = { preHandler: requiere('facturacion.borradores') };
  const emit = { preHandler: requiere('facturacion.emitir') };
  const rect = { preHandler: requiere('facturacion.rectificar') };
  const cobr = { preHandler: requiere('facturacion.cobros') };
  const conf = { preHandler: requiere('facturacion.config') };
  const puede = u => Object.assign(Object.fromEntries(['borradores', 'emitir', 'cobros', 'rectificar', 'config'].map(k => [k, tiene(u.permisos, 'facturacion.' + k)])), { unirAlb: tiene(u.permisos, 'materiales.gestionar') });

  // Portada: entorno, contadores y quién puede qué
  app.get('/api/facturacion', ver, R(async req => {
    const t = req.tenant.id;
    const r = await fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      await asegurarSeries(c, t, e);
      const n = await c.one(`SELECT (SELECT count(*)::int FROM fac_borradores WHERE tenant_id=$1 AND entorno=$2) AS borradores,
        (SELECT count(*)::int FROM fac_estado_actual a WHERE a.tenant_id=$1 AND a.entorno=$2 AND NOT EXISTS (SELECT 1 FROM fac_registros r2 WHERE r2.factura_id=a.factura_id AND r2.id > a.registro_id AND a.operacion IN ('alta','subsanacion') AND r2.operacion IN ('alta','subsanacion')) AND a.estado IN ('pendiente','enviado','error_envio')) AS en_curso,
        (SELECT count(*)::int FROM fac_estado_actual a WHERE a.tenant_id=$1 AND a.entorno=$2 AND NOT EXISTS (SELECT 1 FROM fac_registros r2 WHERE r2.factura_id=a.factura_id AND r2.id > a.registro_id AND a.operacion IN ('alta','subsanacion') AND r2.operacion IN ('alta','subsanacion')) AND (a.estado IN ('rechazado','aceptado_errores') OR (a.estado='error_envio' AND a.reintentar_en IS NULL))) AS errores`, [t, e.entorno]);
      const prov = await c.one('SELECT clave_pista FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND entorno=$3 AND activo', [t, e.id, e.entorno]);
      return { entorno: e.entorno, emisor: { nif: e.nif, razon: e.razon_social }, contadores: n, conClave: !!(prov && prov.clave_pista) };
    });
    return Object.assign({ ok: true, puede: puede(req.user), claveMaestra: hayClaveMaestra(), limiteSimplificada: configFacturacion(req.tenant).limiteSimplificada, precioHora: Number(configPresupuesto(req.tenant).precioHora) || 0, facVersion: FAC_VERSION }, r);
  }));

  // ---------- Facturas ----------
  app.get('/api/facturacion/facturas', ver, R(async req => {
    const t = req.tenant.id, x = req.query || {};
    return fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      const par = [t, x.entorno === 'prod' || x.entorno === 'test' ? x.entorno : e.entorno], w = [];
      const txt = String(x.q || '').trim().toUpperCase();
      if (txt) { par.push('%' + txt.replace(/[%_]/g, '') + '%'); w.push(`(upper(f.numero) LIKE $${par.length} OR upper(f.receptor->>'nombre') LIKE $${par.length} OR upper(f.receptor->>'id') LIKE $${par.length} OR upper(f.origen->>'ot_num') LIKE $${par.length} OR upper(f.origen->>'matricula') LIKE $${par.length})`); }
      const fs0 = await c.q(`SELECT f.*, (SELECT coalesce(sum(importe_cent),0) FROM fac_cobros k WHERE k.factura_id=f.id)::bigint AS cobrado FROM fac_facturas f
        WHERE f.tenant_id=$1 AND f.entorno=$2 ${w.length ? 'AND ' + w.join(' AND ') : ''} ORDER BY f.fecha_expedicion DESC, f.id DESC LIMIT 300`, par);
      const est = fs0.length ? await c.q('SELECT * FROM fac_estado_actual WHERE factura_id = ANY($1) ORDER BY registro_id', [fs0.map(f => f.id)]) : [];
      let lista = fs0.map(f => salidaFactura(f, est.filter(s => String(s.factura_id) === String(f.id)), f.cobrado));
      if (x.estado === 'errores') lista = lista.filter(f => ['rechazado', 'aceptado_errores', 'error_envio'].includes(f.estado));
      if (x.estado === 'curso') lista = lista.filter(f => ['pendiente', 'enviado', 'error_envio'].includes(f.estado));
      if (x.estado === 'cobrar') lista = lista.filter(f => !f.anulada && f.total - f.cobrado > 0.004);
      return { ok: true, entorno: par[1], facturas: lista };
    });
  }));
  app.get('/api/facturacion/facturas/:id(^\\d+$)', ver, R(async (req, reply) => {
    const t = req.tenant.id;
    const d = await fac(t, async c => {
      const f = await c.one('SELECT * FROM fac_facturas WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
      if (!f) return null;
      const lineas = await c.q('SELECT * FROM fac_factura_lineas WHERE factura_id=$1 ORDER BY orden', [f.id]);
      const regs = await c.q('SELECT * FROM fac_registros WHERE factura_id=$1 ORDER BY id', [f.id]);
      const evs = await c.q('SELECT id, registro_id, estado, uuid_proveedor, serie_proveedor, huella_aeat, qr_url, codigo_error, mensaje, intento, incidencia, reintentar_en, via, creado FROM fac_registro_eventos WHERE registro_id = ANY($1) ORDER BY id', [regs.map(r => r.id)]);
      const est = await c.q('SELECT * FROM fac_estado_actual WHERE factura_id=$1 ORDER BY registro_id', [f.id]);
      const cobros = await c.q('SELECT * FROM fac_cobros WHERE factura_id=$1 ORDER BY id', [f.id]);
      const rects = await c.q("SELECT id, numero, tipo_factura, total_cent, rectifica->>'modo' AS modo FROM fac_facturas WHERE tenant_id=$1 AND (rectifica->>'factura_id')::bigint=$2 ORDER BY id", [t, f.id]);
      const xml = await c.q('SELECT id, registro_id, sha256, copiado_en FROM fac_xml WHERE factura_id=$1', [f.id]);
      return { f, lineas, regs, evs, est, cobros, rects, xml };
    });
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe esa factura' });
    const cobrado = d.cobros.reduce((s, k) => s + Number(k.importe_cent), 0);
    const anulados = new Set(d.cobros.filter(k => k.anula_a).map(k => String(k.anula_a)));
    // 02/12/2026: OT de la app de esta factura que siguen abiertas (al cerrar la ventana se ofrece cerrarlas)
    let otsAbiertas = [];
    if (tiene(req.user.permisos, 'citas.gestionar') || tiene(req.user.permisos, 'taller.recepcion')) {
      const o = d.f.origen || {}, refs = [...new Set((Array.isArray(o.ots) && o.ots.length ? o.ots.map(x => x.ot_ref) : [o.ot_ref]).map(String).filter(x => Number(x) >= 900000000))];
      if (refs.length) otsAbiertas = (await all(`SELECT id, serie, numero FROM ots WHERE tenant_id=$1 AND origen='app' AND estado='abierta' AND id = ANY($2::int[])`, [req.tenant.id, refs.map(x => Number(x) - 900000000)]).catch(() => []))
        .map(x => ({ ref: String(900000000 + x.id), num: (x.serie && x.serie !== 'APP' ? '1-' + x.serie + '-' : 'APP-') + x.numero }));
    }
    // 04/12/2026: correo del cliente (el de su ficha; si no, el de la factura) y si ya se le envió
    const rcp = d.f.receptor || {};
    const cliF = await clienteDeFactura(req.tenant.id, rcp);
    const env = await one(`SELECT coalesce(detalle->>'para', 'WhatsApp ' || (detalle->>'telefono')) AS para, creado FROM fac_log WHERE tenant_id=$1 AND factura_id=$2 AND accion IN ('correo','whatsapp') ORDER BY id DESC LIMIT 1`, [req.tenant.id, d.f.id]).catch(() => null);
    const { normTel } = await import('../taller/telefonos.js');
    const tels = []; for (const [x, et] of [[cliF && cliF.movil, 'Móvil de la ficha del cliente'], [rcp.telefono, 'Teléfono de la factura'], [cliF && cliF.telefono, 'Otro teléfono de la ficha']]) { const n = normTel(x); if (n && !tels.some(y => y.tel === n)) tels.push({ tel: n, etiqueta: et, movil: /^34[67]/.test(n) }); }
    const correo = { telefonos: tels, email: String((cliF && cliF.email) || rcp.email || '').trim(), transferencia: esTransferencia(d.f.forma_pago) || esTransferencia(cliF && cliF.forma_pago), enviadoA: env ? env.para : '', enviadoEn: env ? env.creado : null };
    return { ok: true, otsAbiertas, correo, factura: Object.assign(salidaFactura(d.f, d.est, cobrado), { receptor: d.f.receptor, emisor: d.f.emisor, origen: d.f.origen, desglose: d.f.desglose, observaciones: d.f.observaciones, huella: d.f.huella_contenido }),
      lineas: d.lineas.map(l => ({ tipo: l.tipo, referencia: l.referencia, descripcion: l.descripcion, cantidad: Number(l.cantidad), precio: l.precio_txt, dto: Number(l.dto_pct), iva: Number(l.iva_pct), importe: e2(l.importe_cent) })),
      envios: d.regs.map(r => ({ id: Number(r.id), operacion: r.operacion, creado: r.creado, eventos: d.evs.filter(v => String(v.registro_id) === String(r.id)).map(v => ({ estado: v.estado, via: v.via, uuid: v.uuid_proveedor, serie: v.serie_proveedor, huella: v.huella_aeat, qr: v.qr_url, codigo: v.codigo_error, mensaje: v.mensaje, intento: v.intento, incidencia: v.incidencia, reintentarEn: v.reintentar_en, en: v.creado })) })),
      cobros: d.cobros.map(k => ({ id: Number(k.id), fecha: diaTxt(k.fecha), importe: e2(k.importe_cent), forma: k.forma, referencia: k.referencia, anulaA: k.anula_a ? Number(k.anula_a) : null, anulado: anulados.has(String(k.id)) })),
      rectificativas: d.rects.map(x => ({ id: Number(x.id), numero: x.numero, tipo: x.tipo_factura, modo: x.modo, total: e2(x.total_cent) })), xml: d.xml.length,
      puede: puede(req.user) };
  }));
  // Libro de facturas emitidas (CSV para Excel, «;» y coma decimal): una fila por factura con base y cuota por tipo de IVA.
  // Para la gestoría y el modelo 303. ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD (o ?t=AAAA-T, trimestre) y ?entorno=test|prod
  app.get('/api/facturacion/libro.csv', ver, R(async (req, reply) => {
    const t = req.tenant.id, x = req.query || {};
    let desde = /^\d{4}-\d\d-\d\d$/.test(x.desde || '') ? x.desde : null, hasta = /^\d{4}-\d\d-\d\d$/.test(x.hasta || '') ? x.hasta : null;
    const tm = /^(\d{4})-([1-4])$/.exec(String(x.t || ''));
    if (tm) { const a = +tm[1], q0 = +tm[2]; desde = a + '-' + String(q0 * 3 - 2).padStart(2, '0') + '-01'; hasta = new Date(Date.UTC(a, q0 * 3, 0)).toISOString().slice(0, 10); }
    if (!desde || !hasta) throw Object.assign(new Error('Indica el periodo (desde y hasta, o trimestre)'), { code: 400 });
    const filas = await fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      const ent = x.entorno === 'prod' || x.entorno === 'test' ? x.entorno : e.entorno;
      const fs0 = await c.q(`SELECT f.* FROM fac_facturas f WHERE f.tenant_id=$1 AND f.entorno=$2 AND f.fecha_expedicion BETWEEN $3 AND $4 ORDER BY f.serie, f.num_secuencia`, [t, ent, desde, hasta]);
      const est = fs0.length ? await c.q('SELECT * FROM fac_estado_actual WHERE factura_id = ANY($1) ORDER BY registro_id', [fs0.map(f => f.id)]) : [];
      return fs0.map(f => ({ f, s: estadoFactura(est.filter(z => String(z.factura_id) === String(f.id))) }));
    });
    const num = v => (Math.round(Number(v || 0)) / 100).toFixed(2).replace('.', ',');
    const cel = v => { const z = String(v == null ? '' : v); return /[;"\n]/.test(z) ? '"' + z.replace(/"/g, '""') + '"' : z; };
    const fecha = d => { const z = diaTxt(d) || ''; return z ? z.slice(8, 10) + '/' + z.slice(5, 7) + '/' + z.slice(0, 4) : ''; };
    const TIPOS_IVA = [21, 10, 4, 0];
    const cab = ['Serie', 'Número', 'Fecha expedición', 'Fecha operación', 'Tipo', 'NIF cliente', 'Cliente', ...TIPOS_IVA.flatMap(i => ['Base ' + i + ' %', 'Cuota ' + i + ' %']), 'Base total', 'IVA total', 'Total', 'Rectifica a', 'Estado AEAT', 'Anulada', 'OT', 'Matrícula'];
    const ESTADO = { pendiente: 'Pendiente', enviado: 'Enviada', aceptado: 'Aceptada', aceptado_errores: 'Aceptada con errores', rechazado: 'Rechazada', error_envio: 'No enviada' };
    const lineas = filas.map(({ f, s }) => {
      const des = f.desglose || [];
      const porIva = i => des.filter(d => Number(d.iva_pct) === i || (i === 0 && d.exencion));
      return [f.serie, f.numero, fecha(f.fecha_expedicion), fecha(f.fecha_operacion), f.tipo_factura, (f.receptor || {}).id || '', (f.receptor || {}).nombre || '',
        ...TIPOS_IVA.flatMap(i => { const ds = porIva(i); return [num(ds.reduce((a, d) => a + Number(d.base_cent || 0), 0)), num(ds.reduce((a, d) => a + Number(d.cuota_cent || 0), 0))]; }),
        num(f.base_cent), num(f.cuota_cent), num(f.total_cent), f.rectifica ? (f.rectifica.facturas || []).map(z => z.numero).join(' ') : '', ESTADO[s.estado] || s.estado, s.anulada ? 'SÍ' : '', (f.origen || {}).ot_num || '', (f.origen || {}).matricula || ''].map(cel).join(';');
    });
    const tot = k => num(filas.filter(z => !z.s.anulada).reduce((a, z) => a + Number(z.f[k] || 0), 0));
    const csv = '\ufeff' + [cab.join(';'), ...lineas, '', ['TOTAL (sin anuladas)', '', '', '', '', '', '', ...TIPOS_IVA.flatMap(() => ['', '']), tot('base_cent'), tot('cuota_cent'), tot('total_cent')].join(';')].join('\r\n');
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="libro-facturas-emitidas_${desde}_${hasta}.csv"`).send(csv);
  }));
  app.get('/api/facturacion/facturas/:id(^\\d+$)/pdf', ver, R(async (req, reply) => {
    const r = await pdfFactura(req.tenant, Number(req.params.id), { justificante: req.query.justificante === '1' });
    if (!r) return reply.code(404).send({ ok: false, error: 'Todavía no hay PDF de esta factura' });
    await fac(req.tenant.id, async c => { const e = await emisorDe(c, req.tenant); await log(c, req.tenant.id, e.entorno, { user: req.user, accion: req.query.descargar ? 'pdf_descargar' : 'pdf_ver', factura: Number(req.params.id), req }); });
    if (r.doc) return servir(reply, req, r.doc, { accion: req.query.descargar ? 'descargado' : req.query.imprimir ? 'impreso' : 'visto' });
    return reply.type('application/pdf').header('Cache-Control', 'no-store').header('Content-Disposition', 'inline; filename="' + r.numero.replace(/[^\w.-]/g, '_') + '.pdf"').send(r.buf);
  }));
  // 04/12/2026: enviar la factura (PDF) por correo al cliente, desde el Gmail del taller (n8n)
  app.post('/api/facturacion/facturas/:id(^\\d+$)/correo', ver, R(async (req, reply) => {
    const para = String((req.body || {}).para || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    if (!para.length || para.some(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
    const id = Number(req.params.id);
    const D = await datosFactura(req.tenant.id, id);
    if (!D) return reply.code(404).send({ ok: false, error: 'No existe esa factura' });
    const alta = D.alta;
    if (D.anulada) return reply.code(400).send({ ok: false, error: 'La factura está anulada' });
    if (!alta || !['aceptado', 'aceptado_errores'].includes(alta.estado)) return reply.code(400).send({ ok: false, error: 'La factura todavía no está aceptada por Hacienda: envíala cuando lo esté' });
    const r = await pdfFactura(req.tenant, id);
    if (!r) return reply.code(404).send({ ok: false, error: 'Todavía no hay PDF de esta factura' });
    const { readFileSync } = await import('node:fs');
    const { rutaAbsoluta, registrar } = await import('../archivo/emitir.js');
    const buf = r.doc ? readFileSync(rutaAbsoluta(r.doc.archivo)) : r.buf;
    const f = D.f, o = f.origen || {}, nom = String(f.numero).replace(/[^\w.-]/g, '_') + '.pdf';
    const empresa = String((f.emisor || {}).nombre_comercial || (f.emisor || {}).razon_social || req.tenant.nombre || '');
    const cc = configFacturacion(req.tenant).correo || {}, cliF = await clienteDeFactura(req.tenant.id, f.receptor);
    const datos = { cliente: String((f.receptor || {}).nombre || '').trim(), numero: f.numero, matricula: o.matricula || '', ot: o.ot_num || '',
      importe: (Number(f.total_cent) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), fecha: String(f.fecha_expedicion).slice(0, 10).split('-').reverse().join('/'),
      empresa, titular: cc.titular || String((f.emisor || {}).razon_social || empresa), iban: cc.iban || '', banco: cc.banco || '' };
    let texto = rellenar(cc.texto || CORREO_TEXTO, datos).trim();
    const transf = esTransferencia(f.forma_pago) || esTransferencia(cliF && cliF.forma_pago);
    if (transf && cc.iban) texto += '\n\n' + rellenar(cc.transferencia || CORREO_TRANSF, datos).trim();
    const env = await enviarCorreo(req.tenant, { para: para.join(','), asunto: rellenar(cc.asunto || CORREO_ASUNTO, datos).trim().slice(0, 200), texto, remitente: empresa, adjuntos: [{ nombre: nom, tipo: 'application/pdf', datos: buf }] });
    if (!env.ok) return reply.code(502).send({ ok: false, error: env.error || 'No se pudo enviar el correo' });
    await fac(req.tenant.id, c => log(c, req.tenant.id, f.entorno, { user: req.user, accion: 'correo', factura: id, detalle: { para: para.join(', ') }, req }));
    if (r.doc) await registrar(req.tenant.id, r.doc.id, 'enviado', { canal: 'correo', destinatario: para.join(', '), user: req.user, req }).catch(() => {});
    return { ok: true, para: para.join(', ') };
  }));
  // 04/12/2026: enviar la factura por WhatsApp (el PDF archivado; solo en producción, igual que «Enviar al cliente»)
  app.post('/api/facturacion/facturas/:id(^\\d+$)/whatsapp', ver, R(async (req, reply) => {
    const id = Number(req.params.id), D = await datosFactura(req.tenant.id, id);
    if (!D) return reply.code(404).send({ ok: false, error: 'No existe esa factura' });
    if (D.anulada) return reply.code(400).send({ ok: false, error: 'La factura está anulada' });
    if (!D.alta || !['aceptado', 'aceptado_errores'].includes(D.alta.estado)) return reply.code(400).send({ ok: false, error: 'La factura todavía no está aceptada por Hacienda: envíala cuando lo esté' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const r = await pdfFactura(req.tenant, id);
    if (!r || !r.doc) return reply.code(400).send({ ok: false, error: 'Por WhatsApp solo se mandan las facturas reales (en pruebas, mándala por correo)' });
    const f = D.f, o = f.origen || {}, rc = f.receptor || {};
    const { enviarDocumentoWhatsApp } = await import('../archivo/documentos.js');
    const env = await enviarDocumentoWhatsApp(req.tenant, r.doc, { telefono: (req.body || {}).telefono, codCliente: rc.codigo, etiqueta: 'factura ' + f.numero + (o.matricula ? ' de tu vehículo ' + o.matricula : ''),
      otRef: String(o.ot_ref || ''), otNum: o.ot_num || '', matricula: o.matricula || '', cliente: (rc.nombre || '') + (rc.codigo ? ' (cód. ' + rc.codigo + ')' : ''), quien: req.user.nombre, userId: req.user.id });
    if (!env.ok) return reply.code(env.error === 'sin móvil' ? 400 : 502).send({ ok: false, error: env.error === 'sin móvil' ? 'Ese teléfono no es válido' : env.error });
    await fac(req.tenant.id, c => log(c, req.tenant.id, f.entorno, { user: req.user, accion: 'whatsapp', factura: id, detalle: { telefono: String((req.body || {}).telefono || '') }, req }));
    return { ok: true, msg: env.msg || 'Enviada por WhatsApp' };
  }));
  app.post('/api/facturacion/facturas/:id(^\\d+$)/rectificar', rect, R(async req => ({ ok: true, borrador: await rectificar(req.tenant, req.user, Number(req.params.id), req.body || {}) })));
  app.post('/api/facturacion/facturas/:id(^\\d+$)/anular', rect, R(async (req, reply) => {
    if (!String((req.body || {}).motivo || '').trim()) return reply.code(400).send({ ok: false, error: 'Escribe el motivo de la anulación' });
    return Object.assign({ ok: true }, await nuevoRegistro(req.tenant, req.user, Number(req.params.id), 'anulacion', { motivo: req.body.motivo }, req));
  }));
  app.post('/api/facturacion/facturas/:id(^\\d+$)/subsanar', rect, R(async req => Object.assign({ ok: true }, await nuevoRegistro(req.tenant, req.user, Number(req.params.id), 'subsanacion', { correccion: req.body || {}, motivo: (req.body || {}).motivo }, req))));
  app.post('/api/facturacion/registros/:id(^\\d+$)/reintentar', emit, R(async req => Object.assign({ ok: true }, await reintentar(req.tenant, req.user, Number(req.params.id)))));
  app.post('/api/facturacion/facturas/:id(^\\d+$)/cobros', cobr, R(async req => ({ ok: true, id: await apuntarCobro(req.tenant, req.user, Number(req.params.id), req.body || {}) })));
  app.post('/api/facturacion/facturas/:id(^\\d+$)/cobros/:cobro(^\\d+$)/anular', cobr, R(async req => ({ ok: true, id: await apuntarCobro(req.tenant, req.user, Number(req.params.id), { anula: Number(req.params.cobro) }) })));

  // ---------- Borradores ----------
  const salidaBorrador = b => {
    let calc = null, error = '';
    try { calc = calcular((b.lineas || []).map(l => Object.assign({}, l)), b.descuento_global_pct); } catch (e) { error = e.message; }
    return { id: Number(b.id), tipo: b.tipo_factura, entorno: b.entorno, receptor: b.receptor, origen: b.origen, rectifica: b.rectifica, lineas: b.lineas, observaciones: b.observaciones, formaPago: b.forma_pago,
      descuento: Number(b.descuento_global_pct), fechaOperacion: diaTxt(b.fecha_operacion), modificado: b.modificado,
      totales: calc ? { base: e2(calc.base_cent), cuota: e2(calc.cuota_cent), total: e2(calc.total_cent), desglose: calc.desglose.map(d => ({ iva: d.iva_pct, base: e2(d.base_cent), cuota: e2(d.cuota_cent) })) } : null, error };
  };
  app.get('/api/facturacion/borradores', ver, R(async req => fac(req.tenant.id, async c => {
    const e = await emisorDe(c, req.tenant);
    return { ok: true, borradores: (await c.q('SELECT * FROM fac_borradores WHERE tenant_id=$1 AND entorno=$2 ORDER BY modificado DESC LIMIT 200', [req.tenant.id, e.entorno])).map(salidaBorrador) };
  })));
  app.get('/api/facturacion/borradores/:id(^\\d+$)', ver, R(async (req, reply) => {
    const b = await fac(req.tenant.id, c => c.one('SELECT * FROM fac_borradores WHERE tenant_id=$1 AND id=$2', [req.tenant.id, req.params.id]));
    if (!b) return reply.code(404).send({ ok: false, error: 'No existe ese borrador' });
    // condiciones especiales del cliente de la OT (precio hora y descuentos propios): solo para proponer las líneas nuevas
    const ref = (b.origen || {}).ot_ref;
    const { condicionesDeOT } = await import('../taller/condiciones.js');
    const condiciones = ref ? await condicionesDeOT(req.tenant.id, String(ref)).catch(() => null) : null;
    return { ok: true, borrador: salidaBorrador(b), condiciones };
  }));
  app.post('/api/facturacion/borradores', borr, R(async req => ({ ok: true, id: await crearBorrador(req.tenant, req.user, req.body || {}) })));
  app.put('/api/facturacion/borradores/:id(^\\d+$)', borr, R(async (req, reply) => {
    const b = req.body || {}, t = req.tenant.id;
    const r = await fac(t, async c => {
      const x = await c.one('SELECT * FROM fac_borradores WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [t, req.params.id]);
      if (!x) return null;
      const set = [], par = [t, x.id];
      const pon = (col, v) => { par.push(v); set.push(col + '=$' + par.length); };
      if (b.receptor) pon('receptor', receptorDe(b.receptor));
      if (Array.isArray(b.lineas)) { calcular(b.lineas.map(l => ({ cantidad: l.cantidad, precio: l.precio, dto_pct: l.dto_pct, iva_pct: l.iva_pct }))); pon('lineas', JSON.stringify(b.lineas.slice(0, 300))); }
      if (['F1', 'F2'].includes(b.tipo) && !/^R/.test(x.tipo_factura)) pon('tipo_factura', b.tipo);
      if ('observaciones' in b) pon('observaciones', String(b.observaciones || '').slice(0, 1000));
      if ('formaPago' in b) pon('forma_pago', String(b.formaPago || '').slice(0, 60));
      if ('descuento' in b) pon('descuento_global_pct', Math.max(0, Math.min(100, Number(String(b.descuento || 0).replace(',', '.')) || 0)));
      if ('fechaOperacion' in b) {
        const fo = /^\d{4}-\d{2}-\d{2}$/.test(String(b.fechaOperacion || '')) ? b.fechaOperacion : null;
        if (fo && fo > hoyMadrid()) throw Object.assign(new Error('La fecha de operación (el día del trabajo) no puede ser posterior a hoy. Si es la fecha de pago o de vencimiento, déjala en blanco.'), { code: 400 });
        pon('fecha_operacion', fo);
      }
      if (x.rectifica && b.motivo !== undefined) pon('rectifica', Object.assign({}, x.rectifica, { motivo: String(b.motivo || '').slice(0, 300) }));
      if (set.length) await c.query(`UPDATE fac_borradores SET ${set.join(', ')}, modificado=now() WHERE tenant_id=$1 AND id=$2`, par);
      return c.one('SELECT * FROM fac_borradores WHERE id=$1', [x.id]);
    });
    return r ? { ok: true, borrador: salidaBorrador(r) } : reply.code(404).send({ ok: false, error: 'No existe ese borrador' });
  }));
  app.delete('/api/facturacion/borradores/:id(^\\d+$)', borr, R(async req => {
    await fac(req.tenant.id, async c => { const x = await c.one('DELETE FROM fac_borradores WHERE tenant_id=$1 AND id=$2 RETURNING entorno', [req.tenant.id, req.params.id]); if (x) await log(c, req.tenant.id, x.entorno, { user: req.user, accion: 'borrador_descartar', detalle: { borrador: Number(req.params.id) } }); });
    return { ok: true };
  }));
  app.post('/api/facturacion/borradores/:id(^\\d+$)/emitir', emit, R(async req => Object.assign({ ok: true }, await emitirBorrador(req.tenant, req.user, Number(req.params.id), req, { confirmarDuplicada: !!(req.body || {}).confirmarDuplicada }))));
  // Buscar OT para facturar (por número o matrícula): ref = idOT de GemiCar o 900000000 + id de las de la app
  app.get('/api/facturacion/ots', borr, R(async req => {
    const txt = String((req.query || {}).q || '').trim().toUpperCase().replace(/[\s-]/g, '');
    if (txt.length < 2) return { ok: true, ots: [] };
    const r = await all(`SELECT o.id, o.origen, o.origen_id, o.serie, o.numero, o.estado, o.entrada, v.matricula, trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,'')) AS vehiculo, c.nombre AS cliente
      FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id LEFT JOIN clientes c ON c.id=o.cliente_id
      WHERE o.tenant_id=$1 AND o.estado <> 'anulada' AND (o.entrada >= now() - interval '120 days' OR o.estado='abierta') AND (o.numero::text LIKE $2 OR replace(coalesce(v.matricula,''),'-','') LIKE $2)
      ORDER BY o.entrada DESC NULLS LAST LIMIT 20`, [req.tenant.id, '%' + txt + '%']);
    return { ok: true, ots: r.filter(x => x.origen === 'app' || x.origen_id).map(x => ({ ref: x.origen === 'app' ? String(900000000 + x.id) : String(x.origen_id), ot: (x.serie && x.serie !== 'A' ? x.serie + '-' : '') + x.numero,
      matricula: x.matricula || '', vehiculo: x.vehiculo || '', cliente: x.cliente || '', abierta: x.estado === 'abierta', entrada: x.entrada })) };
  }));
  // Lo que se puede facturar de una OT (líneas propuestas y cliente)
  app.get('/api/facturacion/ot/:ref', borr, R(async (req, reply) => {
    const p = await propuestaDeOT(req.tenant, req.params.ref);
    return p ? { ok: true, cliente: p.cliente, vehiculo: p.vehiculo, ot: p.otNum, fuentes: p.fuentes.map(f => ({ clave: f.clave, nombre: f.nombre, lineas: f.lineas.length })) } : reply.code(404).send({ ok: false, error: 'No encuentro esa OT' });
  }));

  // ---------- Configuración ----------
  app.get('/api/facturacion/config', conf, R(async req => {
    const t = req.tenant.id, cfg = configFacturacion(req.tenant);
    const r = await fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      await asegurarSeries(c, t, e);
      const provs = await c.q('SELECT entorno, clave_pista, (clave_cifrada IS NOT NULL) AS con_clave, (webhook_secreto_cifrado IS NOT NULL) AS con_secreto, opciones, modificado FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND activo', [t, e.id]);
      const series = await c.q('SELECT entorno, codigo, tipo, siguiente, ejercicio, activa FROM fac_series WHERE tenant_id=$1 AND emisor_id=$2 ORDER BY entorno DESC, ejercicio DESC, tipo', [t, e.id]);
      return { e, provs, series };
    });
    const usuarios = await all("SELECT u.id, u.nombre FROM users u WHERE u.tenant_id=$1 AND u.activo ORDER BY u.nombre", [t]);
    const prov = k => { const p = r.provs.find(x => x.entorno === k) || {}; const op = p.opciones || {};
      return { conClave: !!p.con_clave, pista: p.clave_pista || '', conSecreto: !!p.con_secreto, url: op.url || '', simularCaida: !!op.simularCaida, ultimaPrueba: op.ultimaPrueba || null, declaracion: op.declaracion || null }; };
    return { ok: true, entorno: r.e.entorno, claveMaestra: hayClaveMaestra(), ultimoWebhook: ultimoWebhook(t), webhook: (req.headers['x-forwarded-proto'] || 'https') + '://' + req.headers.host + '/api/facturacion/webhook/verifacti',
      emisor: { nif: r.e.nif, razon: r.e.razon_social, comercial: r.e.nombre_comercial, direccion: r.e.direccion, cp: r.e.cp, municipio: r.e.municipio, provincia: r.e.provincia, telefono: r.e.telefono, email: r.e.email, web: r.e.web, registro: r.e.registro_mercantil },
      proveedor: { test: prov('test'), prod: prov('prod') }, series: r.series, ajustes: { limiteSimplificada: cfg.limiteSimplificada, produccion: cfg.produccion || [], declaracion: cfg.declaracion || '',
        correo: Object.assign({ asunto: CORREO_ASUNTO, texto: CORREO_TEXTO, transferencia: CORREO_TRANSF, iban: '', titular: '', banco: '' }, cfg.correo || {}) }, usuarios };
  }));
  app.put('/api/facturacion/config/emisor', conf, R(async req => {
    const b = req.body || {}, t = req.tenant.id;
    const { reglaNif } = await import('../taller/importador.js');
    const n = reglaNif(b.nif);
    if (n.estado !== 'ok') throw Object.assign(new Error('NIF del emisor no válido'), { code: 400 });
    await fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      if (e.entorno === 'prod' && n.nif !== e.nif) throw Object.assign(new Error('En producción no se cambia el NIF del emisor'), { code: 409 });
      const txt = (v, m = 150) => String(v || '').trim().slice(0, m);
      await c.query(`UPDATE fac_emisores SET nif=$3, razon_social=$4, nombre_comercial=$5, direccion=$6, cp=$7, municipio=$8, provincia=$9, telefono=$10, email=$11, web=$12, registro_mercantil=$13, modificado=now() WHERE tenant_id=$1 AND id=$2`,
        [t, e.id, n.nif, txt(b.razon, 120) || e.razon_social, txt(b.comercial, 120), txt(b.direccion), txt(b.cp, 10), txt(b.municipio, 80), txt(b.provincia, 60), txt(b.telefono, 30), txt(b.email, 120), txt(b.web, 120), txt(b.registro, 300)]);
      await log(c, t, e.entorno, { user: req.user, accion: 'config_emisor', detalle: { nif: n.nif } });
    });
    return { ok: true };
  }));
  // Claves del proveedor: se guardan cifradas; nunca vuelven a la pantalla (solo los 4 últimos caracteres)
  app.put('/api/facturacion/config/proveedor', conf, R(async req => {
    const b = req.body || {}, t = req.tenant.id, entorno = b.entorno === 'prod' ? 'prod' : 'test';
    // al copiar y pegar a veces se cuelan espacios, saltos de línea o caracteres invisibles: fuera
    const limpiaClave = v => String(v || '').replace(/[\s\u200B-\u200D\uFEFF\u00A0]/g, '');
    const clave = limpiaClave(b.apiKey), secreto = String(b.webhookSecreto || '').trim();
    if (clave && (!clave.startsWith('vf_' + entorno + '_') || clave.length < 12)) throw Object.assign(new Error('La API key de ' + (entorno === 'test' ? 'pruebas tiene que empezar por vf_test_' : 'producción tiene que empezar por vf_prod_')), { code: 400 });
    await fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      let p = await c.one('SELECT * FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND entorno=$3 AND activo', [t, e.id, entorno]);
      if (!p) p = await c.one("INSERT INTO fac_proveedor(tenant_id, emisor_id, entorno, proveedor) VALUES ($1,$2,$3,'verifacti') RETURNING *", [t, e.id, entorno]);
      const op = Object.assign({}, p.opciones || {});
      if ('url' in b) { const u = String(b.url || '').trim(); if (u && !/^https:\/\//.test(u)) throw Object.assign(new Error('La dirección tiene que empezar por https://'), { code: 400 }); if (u) op.url = u; else delete op.url; }
      if ('simularCaida' in b) { if (entorno === 'prod' && b.simularCaida) throw Object.assign(new Error('La caída solo se simula en pruebas'), { code: 400 }); op.simularCaida = !!b.simularCaida; }
      if (clave) delete op.ultimaPrueba;
      await c.query(`UPDATE fac_proveedor SET clave_cifrada=coalesce($2, clave_cifrada), clave_pista=CASE WHEN $2::bytea IS NULL THEN clave_pista ELSE $3 END,
        webhook_secreto_cifrado=coalesce($4, webhook_secreto_cifrado), opciones=$5, modificado=now(), modificado_por=$6 WHERE id=$1`,
        [p.id, clave ? cifrar(clave) : null, clave.slice(-4), secreto ? cifrar(secreto) : null, op, req.user.id]);
      await log(c, t, e.entorno, { user: req.user, accion: 'config_proveedor', detalle: { entorno, clave: clave ? '…' + clave.slice(-4) : undefined, secreto: secreto ? 'cambiado' : undefined, simularCaida: op.simularCaida || undefined } });
    });
    return { ok: true };
  }));
  app.post('/api/facturacion/config/probar', conf, R(async req => {
    const t = req.tenant.id, entorno = (req.body || {}).entorno === 'prod' ? 'prod' : 'test';
    const p = await proveedorDe(req.tenant, entorno);
    if (p.error) throw Object.assign(new Error(p.error), { code: 400 });
    const h = await p.api.comprobarConexion();
    const d = h.ok ? await p.api.versionDeclaracion().catch(() => null) : null;
    const prueba = { ok: h.ok, http: h.http, mensaje: h.ok ? (h.norm.estadoProveedor || 'Conexión correcta') : h.error, en: new Date().toISOString() };
    await fac(t, async c => {
      const e = await emisorDe(c, req.tenant);
      const op = Object.assign({}, p.fila.opciones || {}, { ultimaPrueba: prueba }, d && d.ok ? { declaracion: d.datos || { texto: d.crudo.slice(0, 2000) } } : {});
      await c.query('UPDATE fac_proveedor SET opciones=$2 WHERE id=$1', [p.fila.id, op]);
      await log(c, t, e.entorno, { user: req.user, accion: 'probar_conexion', detalle: { entorno, ok: h.ok, http: h.http } });
    });
    return { ok: h.ok, prueba, declaracion: d && d.ok ? d.datos : null, error: h.ok ? '' : h.error };
  }));
  app.put('/api/facturacion/config/ajustes', conf, R(async req => {
    const b = req.body || {}, cfg = configFacturacion(req.tenant);
    const nueva = Object.assign({}, (req.tenant.config || {}).facturacion || {});
    if ('limiteSimplificada' in b) { const n = Number(String(b.limiteSimplificada).replace(',', '.')); if (!(n > 0 && n <= 3000)) throw Object.assign(new Error('Límite de la simplificada no válido'), { code: 400 }); nueva.limiteSimplificada = n; }
    if ('declaracion' in b) nueva.declaracion = String(b.declaracion || '').slice(0, 20000);
    if (b.correo && typeof b.correo === 'object') {
      const k = b.correo, iban = String(k.iban || '').replace(/\s+/g, '').toUpperCase();
      if (iban && !ibanValido(iban)) throw Object.assign(new Error('El IBAN no es válido'), { code: 400 });
      nueva.correo = { asunto: String(k.asunto || '').slice(0, 200) || CORREO_ASUNTO, texto: String(k.texto || '').slice(0, 4000) || CORREO_TEXTO,
        transferencia: String(k.transferencia || '').slice(0, 1000) || CORREO_TRANSF, iban: iban.replace(/(.{4})/g, '$1 ').trim(), titular: String(k.titular || '').slice(0, 120), banco: String(k.banco || '').slice(0, 80) };
    }
    if ('produccion' in b) {
      // quién puede pasar a producción: solo lo cambia alguien que ya esté en la lista (o, si está vacía, administración)
      const lista = (Array.isArray(b.produccion) ? b.produccion : []).map(Number).filter(Number.isInteger).slice(0, 5);
      const yo = Number(req.user.id), actual = (cfg.produccion || []).map(Number);
      if (actual.length ? !actual.includes(yo) : !tiene(req.user.permisos, 'admin.usuarios')) throw Object.assign(new Error('Solo quien ya está en la lista puede cambiarla'), { code: 403 });
      nueva.produccion = lista;
    }
    const { q } = await import('../../db.js');
    await q(`UPDATE tenants SET config = jsonb_set(COALESCE(config,'{}'::jsonb), '{facturacion}', $2::jsonb) WHERE id=$1`, [req.tenant.id, JSON.stringify(nueva)]);
    (await import('../../tenants.js')).limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'facturacion_ajustes', { campos: Object.keys(b) });
    return { ok: true };
  }));
  // Seguir la numeración del programa anterior (01/12/2026, José: «tiene que seguir el mismo número, por lo menos este año»).
  // Solo en producción, solo quien puede pasar a producción y solo si ese tipo todavía no tiene ninguna factura real este año:
  // la serie de la app de ese tipo se desactiva y se crea (o reactiva) la serie con el código y el número que tocan.
  app.post('/api/facturacion/config/serie-continuar', conf, R(async req => {
    const b = req.body || {}, cfg = configFacturacion(req.tenant);
    if (!(cfg.produccion || []).map(Number).includes(Number(req.user.id))) throw Object.assign(new Error('Solo quien puede pasar a producción cambia las series reales'), { code: 403 });
    const tipo = String(b.tipo || '');
    if (!['ordinaria', 'rectificativa', 'simplificada'].includes(tipo)) throw Object.assign(new Error('Tipo de serie no válido'), { code: 400 });
    const codigo = String(b.codigo || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{1,10}$/.test(codigo)) throw Object.assign(new Error('Código de serie no válido (letras y números, hasta 10)'), { code: 400 });
    const siguiente = Number(b.siguiente);
    if (!Number.isInteger(siguiente) || siguiente < 1 || siguiente > 99999999) throw Object.assign(new Error('Número siguiente no válido'), { code: 400 });
    const formato = b.separador === '-' ? '{codigo}-{num}' : '{codigo}/{num}';
    const { anioMadrid } = await import('./base.js');
    const r = await fac(req.tenant.id, async c => {
      const t = req.tenant.id, e = await emisorDe(c, req.tenant), ej = anioMadrid();
      if (e.entorno !== 'prod') throw Object.assign(new Error('Primero pasa a producción'), { code: 409 });
      const ya = await c.one(`SELECT f.numero FROM fac_facturas f JOIN fac_series s ON s.id=f.serie_id WHERE f.tenant_id=$1 AND s.emisor_id=$2 AND s.entorno='prod' AND s.tipo=$3 AND s.ejercicio=$4 LIMIT 1`, [t, e.id, tipo, ej]);
      if (ya) throw Object.assign(new Error('Ya hay facturas reales de ese tipo este año (' + ya.numero + '): la serie no se puede cambiar'), { code: 409 });
      await c.query("UPDATE fac_series SET activa=false WHERE tenant_id=$1 AND emisor_id=$2 AND entorno='prod' AND tipo=$3 AND ejercicio=$4", [t, e.id, tipo, ej]);
      const s = await c.one(`INSERT INTO fac_series(tenant_id, emisor_id, entorno, codigo, tipo, formato, siguiente, ejercicio, activa) VALUES ($1,$2,'prod',$3,$4,$5,$6,$7,true)
        ON CONFLICT (tenant_id, emisor_id, entorno, codigo, ejercicio) DO UPDATE SET activa=true, formato=EXCLUDED.formato, siguiente=GREATEST(fac_series.siguiente, EXCLUDED.siguiente) RETURNING *`,
        [t, e.id, codigo, tipo, formato, siguiente, ej]);
      if (s.tipo !== tipo) throw Object.assign(new Error('Ese código ya es de otro tipo de serie'), { code: 409 });
      await log(c, t, 'prod', { user: req.user, accion: 'serie_continuar', detalle: { tipo, codigo, siguiente: s.siguiente, formato, ejercicio: ej }, req });
      return { codigo: s.codigo, siguiente: s.siguiente, formato: s.formato };
    });
    await auditar(req.tenant.id, req.user.id, 'facturacion_serie_continuar', { tipo, ...r });
    return { ok: true, ...r };
  }));
  app.get('/api/facturacion/declaracion', ver, R(async req => ({ ok: true, texto: configFacturacion(req.tenant).declaracion || '' })));

  // ---------- Estado de preparación y paso a producción ----------
  app.get('/api/facturacion/preparacion', conf, R(async req => Object.assign({ ok: true, puedeActivar: (configFacturacion(req.tenant).produccion || []).map(Number).includes(Number(req.user.id)),
    xml: await cuadreXml(req.tenant, 'test'), log: await verificarLog(req.tenant.id, 'test') }, await estadoPreparacion(req.tenant))));
  app.post('/api/facturacion/preparacion/marcar', conf, R(async req => { const b = req.body || {}; await marcar(req.tenant, req.user, String(b.clave || ''), !!b.ok, { nota: String(b.nota || '').slice(0, 500) }); return { ok: true }; }));
  app.post('/api/facturacion/preparacion/lanzar', conf, R(async req => Object.assign({ ok: true }, await lanzar(req.tenant, req.user, String((req.body || {}).clave || '')))));
  app.post('/api/facturacion/produccion', conf, R(async req => pasarAProduccion(req.tenant, req.user, req.body || {}, req)));
  app.post('/api/facturacion/vaciar-pruebas', conf, R(async req => {
    const e = await fac(req.tenant.id, c => emisorDe(c, req.tenant));
    if (e.entorno !== 'test') throw Object.assign(new Error('Con la facturación real activada ya no se vacían pruebas'), { code: 409 });
    return { ok: true, borrados: await vaciarPruebas(req.tenant, req.user) };
  }));

  // ---------- Webhook de Verifacti (sin sesión: firma HMAC con el secreto) ----------
  app.post('/api/facturacion/webhook/verifacti', {
    preParsing: async (req, reply, payload) => {
      const trozos = []; for await (const t of payload) trozos.push(t);
      req.crudo = Buffer.concat(trozos);
      const { Readable } = await import('node:stream');
      return Readable.from([req.crudo]);
    }
  }, async (req, reply) => {
    // Se contesta enseguida (Verifacti exige 2xx en menos de 10 s) y se procesa después
    const crudo = req.crudo || Buffer.from(''), cab = Object.assign({}, req.headers), tenant = req.tenant;
    setImmediate(() => webhook(tenant, crudo, cab).catch(e => req.log.error(e, 'webhook verifacti')));
    return { ok: true };
  });
}

export const _pruebas = { PRUEBAS, COMPROBACIONES };
