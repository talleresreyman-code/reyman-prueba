// Documentos al cliente con el diseño común (molde.js), emitidos en el archivo legal (emitir.js):
// · presupuesto de la app (presupuestos_rapidos) → PRE A-26xxxx
// · albarán creado en GemiCar desde la app (gemicar_albaranes «hecho») → copia con el número de GemiCar
// · factura hecha en GemiCar (facturas_app.csv, OFICINA2 facturas_app.ps1) → copia con su número, sus importes y su QR
// La OR sale de taller/recepcion.js y la hoja de entrega de taller/calidad.js; también se emiten en el archivo.
import { one, all, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from '../taller/routes.js';
import { festivosDe } from '../../horario.js';
import { contexto, cabecera, franja, lineasYTotales, cifras, firma, legal, pagina, piePagina, MARGENES, esc, dia } from './molde.js';
import { emitir, servir, sha256, registrar as apuntar } from './emitir.js';
import { emitirOR } from '../taller/recepcion.js';
import { emitirEntrega } from '../taller/calidad.js';
import { normTel, telefonosDe, recordarTel, emailsDe, emailValido } from '../taller/telefonos.js';
import { enviarCorreo } from '../../n8n.js';
import QRCode from 'qrcode';

const r2 = n => (Math.round(Number(n || 0) * 100) / 100).toString();

// Cliente y coche de una OT de la app (o por matrícula, con su titular actual)
export async function clienteVehiculo(t, { otId = null, otRef = null, matricula = '' } = {}) {
  let o = otId ? await one('SELECT * FROM ots WHERE id=$1 AND tenant_id=$2', [otId, t]) : null;
  if (!o && otRef) o = Number(otRef) >= 900000000 ? await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [t, Number(otRef) - 900000000])
    : await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, String(otRef)]);
  let v = o && o.vehiculo_id ? await one('SELECT * FROM vehiculos WHERE id=$1 AND tenant_id=$2', [o.vehiculo_id, t]) : null;
  const mat = String(matricula || '').toUpperCase().replace(/[\s-]/g, '');
  if (!v && mat) v = await one('SELECT * FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND fusionado_en IS NULL AND baja_en IS NULL', [t, mat]);
  while (v && v.fusionado_en) v = await one('SELECT * FROM vehiculos WHERE id=$1 AND tenant_id=$2', [v.fusionado_en, t]);
  let cid = o && o.cliente_id;
  if (!cid && v) cid = ((await one(`SELECT cliente_id FROM vehiculo_clientes WHERE tenant_id=$1 AND vehiculo_id=$2 AND hasta IS NULL ORDER BY (papel='titular') DESC, desde DESC NULLS LAST, id DESC LIMIT 1`, [t, v.id])) || {}).cliente_id;
  let c = cid ? await one('SELECT * FROM clientes WHERE id=$1 AND tenant_id=$2', [cid, t]) : null;
  while (c && c.fusionado_en) c = await one('SELECT * FROM clientes WHERE id=$1 AND tenant_id=$2', [c.fusionado_en, t]);
  const marca = v && v.marca_id ? ((await one('SELECT nombre FROM marcas WHERE id=$1', [v.marca_id])) || {}).nombre : '';
  return {
    ot: o, clienteId: c ? c.id : null,
    cliente: c ? { nombre: c.nombre, domicilio: [c.direccion, [c.cp, c.poblacion].filter(Boolean).join(' ') + (c.provincia ? ' (' + c.provincia + ')' : '')].filter(x => x && x.trim()).join(' · '),
      nif: c.nif, telefono: String(c.movil || c.telefono || '').replace(/^\+34/, ''), codigo: c.codigo, formaPago: c.forma_pago } : {},
    vehiculo: { matricula: (v && v.matricula) || mat, marca: marca || '', modelo: (v && v.modelo) || '', km: (o && o.km) || (v && v.km_ultimo) || null, bastidor: (v && v.bastidor) || '' }
  };
}

// Fecha + n días hábiles (sin sábados, domingos ni festivos del taller)
export function sumarHabiles(desde, n, festivos = new Set()) {
  const d = new Date(desde); let k = 0;
  while (k < n) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6 && !festivos.has(d.toISOString().slice(0, 10))) k++; }
  return d;
}

async function fechaPrevista(t, ot) {
  if (!ot) return '';
  if (ot.prevista) return new Date(ot.prevista).toISOString().slice(0, 10);
  const ab = (((await dataset(t, 'ots_abiertas')) || {}).filas || []).find(o => String(o.idOT) === String(ot.origen_id));
  const f = String((ab && ab.FechaPrevistaEntrega) || '').slice(0, 10);
  return /^\d{4}-\d\d-\d\d$/.test(f) && !f.startsWith('1900') ? f : '';
}

// Desde el «siguiente PRE» de Ajustes → Series y numeración, el número sigue a GemiCar tal cual («PRE 26123»)
export const numeroPresupuesto = (cfg, p) => cfg.preSiguiente && Number(p.numero) >= cfg.preSiguiente ? 'PRE ' + p.numero : (cfg.prefijoPresupuesto || 'PRE A-') + String(new Date(p.creado_en).getFullYear()).slice(2) + String(p.numero).padStart(4, '0');

export async function emitirPresupuesto(tenant, user, id, req = null) {
  const t = tenant.id;
  const p = await one('SELECT * FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [id, t]);
  if (!p) return null;
  const ctx = await contexto(tenant);
  const cv = await clienteVehiculo(t, { otId: p.ot_id, matricula: p.matricula });
  if (!cv.vehiculo.matricula) cv.vehiculo.matricula = p.matricula;
  if (!cv.vehiculo.modelo && p.vehiculo) cv.vehiculo.modelo = p.vehiculo;
  if (!cv.vehiculo.bastidor) cv.vehiculo.bastidor = p.vin;
  if (p.km) cv.vehiculo.km = p.km;
  const lineas = (p.lineas || []).filter(l => Number(l.uds)).map(l => ({ tipo: l.tipo === 'mo' ? 'MO' : 'RE', codigo: l.tipo === 'mo' ? '' : l.ref || '', descripcion: l.desc || '', unidades: r2(l.uds), precio: r2(l.precio), dto: r2(l.dto || 0) }));
  const numero = numeroPresupuesto(ctx.cfg, p);
  const fecha = new Date(p.creado_en);
  const valido = sumarHabiles(fecha, 12, await festivosDe(tenant).catch(() => new Set()));
  const fp = p.fecha_prevista ? (p.fecha_prevista instanceof Date ? p.fecha_prevista.toLocaleDateString('en-CA') : String(p.fecha_prevista).slice(0, 10)) : '';
  const prevista = fp || await fechaPrevista(t, cv.ot);
  // la fecha prevista de entrega es obligatoria en el presupuesto (RD 1457/1986)
  if (!prevista) throw Object.assign(new Error('Pon la fecha prevista de entrega en el presupuesto: sin ella no se puede sacar el PDF'), { statusCode: 400 });
  const firmaCli = p.respuesta === 'aceptado' && p.respuesta_firma ? p.respuesta_firma : '';
  const otNum = p.ot_num || (cv.ot ? (cv.ot.serie !== 'A' ? cv.ot.serie + '-' : '') + cv.ot.numero : '');
  const { calc, tabla, resumen } = lineasYTotales(ctx, lineas, 0, { precioTit: 'PVP' });
  const pago = `<div class="pago"><div><span>Forma de pago</span><b>${esc(cv.cliente.formaPago || 'Contado')}</b></div><div><span>Se paga</span><b>A la entrega del vehículo</b></div></div>`;
  const cuerpo = cabecera(ctx, { tipo: 'Presupuesto', numero, kv: [['Fecha', dia(fecha.toISOString())], ['Válido hasta', dia(valido.toISOString())], ['OT', otNum], ['Cliente nº', cv.cliente.codigo || '']] }) +
    franja(cv.cliente, cv.vehiculo) + tabla +
    `<section class="tot bloque"><div style="flex:1">${resumen}${p.notas ? `<p style="font-size:10.5px;margin-top:6px"><b>Observaciones:</b> ${esc(p.notas)}</p>` : ''}</div>${cifras(calc, 'Total presupuesto', pago)}</section>` +
    `<div class="notas bloque"><span><b>Fecha prevista de entrega del vehículo reparado:</b> ${prevista ? dia(prevista) : '____/____/______'}</span><span>${esc(ctx.cfg.validezPresupuesto)}</span></div>` +
    `<section class="firmas bloque" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:12px">${firma('<b>Firma y sello del taller</b> · ' + dia(fecha.toISOString()), ctx.sello)}${firmaCli ? firma('<b>Conforme el cliente</b>' + (p.respuesta_firmante ? ' · ' + esc(p.respuesta_firmante) : '') + ' · ' + dia(new Date(p.respuesta_en).toISOString()), firmaCli) : firma('<b>Conforme el cliente</b> · Fecha ____/____/______', '', ctx.cfg.aceptaPresupuesto)}</section>` +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.condicionesPresupuesto ? 'CONDICIONES: ' + ctx.cfg.condicionesPresupuesto : '')}${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { p: { lineas: p.lineas, notas: p.notas, km: p.km, estado: p.estado, modificado: p.modificado_en, firma: firmaCli ? sha256(firmaCli) : '' }, cv: { c: cv.cliente, v: cv.vehiculo }, prevista, valido: valido.toISOString().slice(0, 10), cfg: ctx.cfg, logo: sha256(ctx.logo || ''), sello: sha256(ctx.sello || '') };
  const { doc } = await emitir(tenant, user, { tipo: 'pre', numero, origen: 'presupuesto:' + p.id, datos, html: pagina(ctx, 'Presupuesto ' + numero, cuerpo), footer: piePagina(ctx, numero), margen: MARGENES,
    ot_ref: cv.ot && cv.ot.origen === 'gemicar' ? cv.ot.origen_id : '', ot_num: otNum, cliente_id: cv.clienteId, cliente_nombre: cv.cliente.nombre || '', matricula: cv.vehiculo.matricula,
    ...(firmaCli ? { firmado: true, evidencia: p.respuesta_evidencia || {} } : {}) }, req);
  return doc;
}

// Justificante de aceptación del presupuesto (24/11/2026, aceptación reforzada): qué se aceptó (líneas e importes), de qué versión
// exacta del PDF (número, versión y huella SHA-256 del archivo), las condiciones aceptadas, el medio, quién, cuándo, teléfono, IP y
// dispositivo, y la firma si se firmó en el taller. Queda en el archivo (tipo «acep») y se manda al cliente por WhatsApp.
export async function emitirJustificante(tenant, user, acId, req = null) {
  const t = tenant.id;
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE id=$1 AND tenant_id=$2', [acId, t]);
  if (!a || !['aceptado', 'parcial', 'rechazado'].includes(a.estado)) return null;
  const ctx = await contexto(tenant);
  const cv = await clienteVehiculo(t, { otRef: a.ot_id, matricula: a.matricula });
  if (!cv.cliente.nombre && a.cliente) cv.cliente.nombre = a.cliente;
  if (!cv.vehiculo.matricula) cv.vehiculo.matricula = a.matricula;
  const ls = a.lineas || [], resp = a.respuesta || {};
  const si = l => resp[l.i] !== false && (a.estado !== 'rechazado');
  const eu = c => (Number(c || 0) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const baseSi = ls.filter(si).reduce((x, l) => x + Number(l.importe || 0), 0);
  const P = a.tipo === 'ampliacion' ? 'ampliación' : 'presupuesto';
  const numero = 'ACEP ' + String(a.presupuesto || a.id).replace(/\s+/g, '') + '-' + a.id;
  const docs = Array.isArray(a.documentos) ? a.documentos : [];
  let firmaImg = '';
  if (a.medio === 'taller' && a.pres_id) { const p = await one('SELECT respuesta_firma FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [a.pres_id, t]); firmaImg = (p && p.respuesta_firma) || ''; }
  const MEDIO = { enlace: 'En el enlace enviado al cliente (web)', taller: 'En el taller, con firma en pantalla', oficina: 'Comunicada a oficina (sin firma)' };
  const estadoTxt = { aceptado: 'ACEPTA el ' + P + ' entero', parcial: 'ACEPTA el ' + P + ' EN PARTE', rechazado: 'NO ACEPTA el ' + P }[a.estado];
  const fila = (k, v) => v ? `<tr><th style="text-align:left;width:34%;font-weight:600;padding:3px 6px;vertical-align:top">${esc(k)}</th><td style="padding:3px 6px">${v}</td></tr>` : '';
  const cuerpo = cabecera(ctx, { tipo: 'Justificante de aceptación', numero, kv: [['Fecha', dia(new Date(a.respondido_en || Date.now()).toISOString())], ['OT', a.ot_num || ''], [P === 'presupuesto' ? 'Presupuesto' : 'Ampliación', a.presupuesto || ''], ['Cliente nº', cv.cliente.codigo || '']] }) +
    franja(cv.cliente, cv.vehiculo) +
    `<section class="bloque" style="margin-top:8px"><div class="et">Respuesta del cliente</div><p style="font-size:13px;font-weight:700;margin:4px 0">${esc(estadoTxt)}</p>` +
    (a.motivo ? `<p style="font-size:11px">${esc(a.motivo)}</p>` : '') +
    `<table class="lin" style="width:100%;border-collapse:collapse;font-size:11px;margin-top:4px"><thead><tr><th style="text-align:left">Trabajo / pieza</th><th class="n" style="text-align:right">Importe (sin IVA)</th><th style="text-align:center">Acepta</th></tr></thead><tbody>` +
    ls.map(l => `<tr><td>${esc(l.t)}${l.mo ? ' <small>(mano de obra)</small>' : ''}${l.pre ? ' <small>· PRE ' + esc(l.pre) + '</small>' : ''}</td><td style="text-align:right">${eu(l.importe)}</td><td style="text-align:center;font-weight:700">${si(l) ? 'SÍ' : 'NO'}</td></tr>`).join('') +
    `</tbody></table><p style="font-size:11.5px;margin-top:6px"><b>Importe aceptado:</b> ${eu(baseSi)} sin IVA${a.estado === 'aceptado' && a.total_cent ? ' · total del ' + P + ' con IVA ' + eu(a.total_cent) : ''}</p></section>` +
    `<section class="bloque" style="margin-top:8px"><div class="et">Constancia</div><table style="width:100%;border-collapse:collapse;font-size:11px">` +
    fila('Fecha y hora', esc(fechaHoraTxt(a.respondido_en))) + fila('Medio', esc(MEDIO[a.medio] || a.medio)) + fila('Nombre de quien acepta', esc(a.nombre || '')) +
    fila('Teléfono', esc(a.telefono ? '+' + String(a.telefono).replace(/^\+/, '') : '')) + fila('IP', esc(a.ip || '')) + fila('Dispositivo', esc(String(a.navegador || '').slice(0, 160))) +
    fila('Documento aceptado', docs.map(d => esc((d.numero || '') + ' · versión ' + (d.version || 1) + ' · huella SHA-256 ' + (d.sha256 || ''))).join('<br>') || esc('Presupuesto ' + (a.presupuesto || ''))) +
    fila('Firma (huella)', esc(a.firma_sha256 || '')) + fila('Comentario', esc(a.comentario || '')) + '</table></section>' +
    (a.condiciones ? `<section class="bloque" style="margin-top:8px"><div class="et">Condiciones aceptadas</div><p style="font-size:11px">${a.acepta_condiciones ? '☑ <b>He leído y acepto el presupuesto y sus condiciones.</b> ' : ''}${esc(a.condiciones)}</p></section>` : '') +
    (firmaImg ? `<section class="firmas bloque" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:12px">${firma('<b>Firma del cliente</b>' + (a.nombre ? ' · ' + esc(a.nombre) : ''), firmaImg)}${firma('<b>Sello del taller</b>', ctx.sello)}</section>` : '') +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { a: { id: a.id, estado: a.estado, respuesta: resp, lineas: ls, nombre: a.nombre, telefono: a.telefono, ip: a.ip, navegador: a.navegador, medio: a.medio, respondido: a.respondido_en, documentos: docs, condiciones: a.condiciones, acepta: a.acepta_condiciones, firma: a.firma_sha256 }, cv: { c: cv.cliente, v: cv.vehiculo }, cfg: ctx.cfg };
  const { doc } = await emitir(tenant, user, { tipo: 'acep', numero, origen: 'aceptacion:' + a.id, datos, html: pagina(ctx, 'Justificante ' + numero, cuerpo), footer: piePagina(ctx, numero), margen: MARGENES,
    ot_ref: String(a.ot_id || ''), ot_num: a.ot_num || '', cliente_id: cv.clienteId, cliente_nombre: cv.cliente.nombre || a.cliente || '', matricula: cv.vehiculo.matricula || a.matricula || '',
    firmado: a.medio === 'taller', evidencia: { aceptacion: a.id, ip: a.ip, dispositivo: a.navegador, documentos: docs } }, req);
  await q('UPDATE presupuesto_aceptaciones SET justificante_id=$2 WHERE id=$1', [a.id, doc.id]);
  return doc;
}
// Ampliación del presupuesto (avería oculta) en PDF: lo encontrado, las líneas con su importe y prioridad, totales y condiciones
export async function emitirAmpliacion(tenant, user, acId, req = null) {
  const t = tenant.id;
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE id=$1 AND tenant_id=$2 AND tipo=\'ampliacion\'', [acId, t]);
  if (!a) return null;
  const ctx = await contexto(tenant);
  const cv = await clienteVehiculo(t, { otRef: a.ot_id, matricula: a.matricula });
  if (!cv.cliente.nombre && a.cliente) cv.cliente.nombre = a.cliente;
  if (!cv.vehiculo.matricula) cv.vehiculo.matricula = a.matricula;
  const eu = c => (Number(c || 0) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const PR = { u: 'Urgente', r: 'Recomendable', e: 'Puede esperar' };
  const numero = String(a.presupuesto || 'AMPL').replace(/\s+/g, '') + (a.ot_num ? ' · OT ' + a.ot_num : '');
  const base = Number(a.base_cent || 0), total = Number(a.total_cent || 0);
  const cuerpo = cabecera(ctx, { tipo: 'Ampliación del presupuesto', numero: a.presupuesto, kv: [['Fecha', dia(new Date(a.creado_en || Date.now()).toISOString())], ['Válido hasta', dia(String(a.caduca))], ['OT', a.ot_num || ''], ['Cliente nº', cv.cliente.codigo || '']] }) +
    franja(cv.cliente, cv.vehiculo) +
    `<section class="bloque" style="margin-top:8px"><div class="et">Lo que hemos encontrado durante la reparación</div><p style="font-size:12px;white-space:pre-line">${esc(a.motivo || '')}</p></section>` +
    `<table class="lin" style="width:100%;border-collapse:collapse;font-size:11px;margin-top:6px"><thead><tr><th style="text-align:left">Trabajo / pieza</th><th style="text-align:left">Prioridad</th><th style="text-align:right">Importe (sin IVA)</th></tr></thead><tbody>` +
    (a.lineas || []).map(l => `<tr><td>${esc(l.t)}${l.mo ? ' <small>(mano de obra)</small>' : ''}</td><td>${esc(PR[l.prio] || '')}</td><td style="text-align:right">${eu(l.importe)}</td></tr>`).join('') + '</tbody></table>' +
    `<div class="cifras" style="margin-top:8px"><div><span>Base imponible</span><b>${eu(base)}</b></div><div><span>IVA</span><b>${eu(total - base)}</b></div><div class="total"><span>Total ampliación</span><b>${eu(total)}</b></div></div>` +
    `<div class="aviso bloque" style="margin-top:8px">No repararemos nada de esto sin su conformidad expresa. Puede aceptarlo entero, en parte o no aceptarlo en el enlace que le enviamos.</div>` +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(a.condiciones ? 'CONDICIONES: ' + a.condiciones : '')}${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { a: { id: a.id, presupuesto: a.presupuesto, motivo: a.motivo, lineas: a.lineas, base, total, caduca: String(a.caduca), condiciones: a.condiciones }, cv: { c: cv.cliente, v: cv.vehiculo }, cfg: ctx.cfg };
  const { doc } = await emitir(tenant, user, { tipo: 'ampl', numero: String(a.presupuesto), origen: 'ampliacion:' + a.id, datos, html: pagina(ctx, 'Ampliación ' + numero, cuerpo), footer: piePagina(ctx, String(a.presupuesto)), margen: MARGENES,
    ot_ref: String(a.ot_id || ''), ot_num: a.ot_num || '', cliente_id: cv.clienteId, cliente_nombre: cv.cliente.nombre || a.cliente || '', matricula: cv.vehiculo.matricula || a.matricula || '' }, req);
  return doc;
}
const fechaHoraTxt = d => d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

// Manda por WhatsApp (n8n, igual que «Enviar al cliente») un documento del archivo. Devuelve { ok, msg | error }.
export async function enviarDocumentoWhatsApp(tenant, doc, { telefono, codCliente, etiqueta, texto = '', otRef = '', otNum = '', matricula = '', cliente = '', quien = 'App Reyman', userId = null }) {
  const c = (tenant.config || {}).n8n || {};
  if (!c.url) return { ok: false, error: 'n8n no está configurado' };
  const tel = normTel(telefono); if (!tel) return { ok: false, error: 'sin móvil' };
  const cod = String(codCliente || '').replace(/\D/g, '') || '0';
  const nombre = (await import('./carpeta.js')).nombreEnCarpeta(doc);   // el mismo nombre que en la carpeta del cliente: n8n lo sustituye, no lo duplica
  let j = {};
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-docs-cliente'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ accion: 'enviar_pdf', taller: tenant.slug, cod_cliente: cod, telefono: tel, documento_id: doc.id, filename: nombre, texto, etiqueta, num_ot: otNum, cliente, quien }), signal: AbortSignal.timeout(90000) });
    j = await r.json().catch(() => ({})); if (!r.ok && j.ok !== false) j = { ok: false, error: 'n8n respondió ' + r.status };
  } catch (e) { j = { ok: false, error: 'No se pudo contactar con n8n' }; }
  if (j.ok === false) return { ok: false, error: j.error || 'No se pudo enviar' };
  await (await import('../whatsapp/registro.js')).apuntarWhatsApp(tenant.id, { ot_ref: otRef, ot_num: otNum, matricula, telefono: tel, que: nombre.replace(/\.pdf$/, '') + (j.plantilla ? ' (plantilla)' : ''), origen: 'documento', wamid: j.wamid || '', user_id: userId }).catch(() => {});
  await apuntar(tenant.id, doc.id, 'enviado', { canal: 'whatsapp', destinatario: '+' + tel, user: userId ? { id: userId } : null, datos: { plantilla: !!j.plantilla } }).catch(() => {});
  return { ok: true, msg: j.msg || 'Enviado', plantilla: !!j.plantilla };
}

// 04/12/2026: manda por correo (Gmail del taller, n8n) un documento del archivo con el PDF adjunto. Devuelve { ok, msg | error }.
export async function enviarDocumentoCorreo(tenant, doc, { para, asunto, texto, user = null, req = null }) {
  const lista = String(para || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  if (!lista.length || lista.some(e => !emailValido(e))) return { ok: false, error: 'Pon un correo válido' };
  const fs = await import('node:fs');
  const { rutaAbsoluta } = await import('./emitir.js');
  const abs = rutaAbsoluta(doc.archivo);
  if (doc.borrado_en || !fs.existsSync(abs)) return { ok: false, error: 'El PDF de ese documento no está en el servidor' };
  const nombre = (await import('./carpeta.js')).nombreEnCarpeta(doc);
  const ctx = await contexto(tenant);
  const empresa = (ctx.emp && ctx.emp.nombre) || tenant.nombre || '';
  const r = await enviarCorreo(tenant, { para: lista.join(','), asunto, texto, remitente: empresa, adjuntos: [{ nombre, tipo: 'application/pdf', datos: fs.readFileSync(abs) }] });
  if (!r.ok) return { ok: false, error: r.error || 'No se pudo enviar el correo' };
  await apuntar(tenant.id, doc.id, 'enviado', { canal: 'correo', destinatario: lista.join(', '), user, req }).catch(() => {});
  return { ok: true, msg: 'Enviado por correo a ' + lista.join(', '), para: lista.join(', ') };
}

// Presupuesto hecho en GemiCar (presupuestos_app.csv, solo lectura) con el diseño del taller: mismos números y líneas que GemiCar
export async function presupuestosGemicar(t, ref) {
  const fs = (((await dataset(t, 'presupuestos_app')) || {}).filas || []).filter(f => String(f.idOT) === String(ref));
  const por = new Map();
  for (const f of fs) {
    const k = String(f.NumPresupuesto || '').trim(); if (!k) continue;
    if (!por.has(k)) por.set(k, { num: k, numOT: f.NumOT || '', fecha: f.Fecha || '', aceptado: String(f.Aceptado || '') === '1', base: Number(f.BaseImp1 || 0) + Number(f.BaseImp2 || 0) + Number(f.BaseImp3 || 0), total: Number(f.TFactura || 0), filas: [] });
    if (f.idLinea !== '' && f.idLinea != null) por.get(k).filas.push(f);
  }
  return [...por.values()];
}
const fechaGC = s => { const m = /^(\d\d)-(\d\d)-(\d{4})/.exec(String(s || '')); return m ? new Date(m[3] + '-' + m[2] + '-' + m[1] + 'T12:00:00') : new Date(); };

export async function emitirPresupuestoGemicar(tenant, user, ref, num, req = null) {
  const t = tenant.id;
  const p = (await presupuestosGemicar(t, ref)).find(x => x.num === String(num));
  if (!p) return null;
  const ctx = await contexto(tenant);
  const ds = await dataset(t, 'ots_abiertas');
  const o = ((ds && ds.filas) || []).find(f => String(f.idOT) === String(ref)) || {};
  const cv = await clienteVehiculo(t, { otRef: ref, matricula: o.Matricula });
  if (!cv.vehiculo.matricula) cv.vehiculo.matricula = o.Matricula || '';
  if (!cv.vehiculo.marca && o.Marca) cv.vehiculo.marca = o.Marca;
  if (!cv.vehiculo.modelo && o.Modelo) cv.vehiculo.modelo = o.Modelo;
  if (!cv.cliente.nombre && o.NombreCliente) cv.cliente = { ...cv.cliente, nombre: o.NombreCliente, codigo: o.CodigoCliente };
  // líneas: los títulos sin importe («-----REPUESTOS-----») no van
  const lineas = p.filas.filter(f => !(String(f.TipoLinea) === '1' && !Number(f.Importe)) && String(f.Descripcion || '').trim() && Number(f.Unidades))
    .map(f => ({ tipo: /^MO/i.test(String(f.TipoArticulo || '')) || /^MO/i.test(String(f.Codigo || '')) ? 'MO' : 'RE', codigo: String(f.Codigo || '').trim(), descripcion: String(f.Descripcion || '').trim(),
      unidades: r2(f.Unidades), precio: r2(f.Precio), dto: r2(f.Descuento || 0) }));
  const numero = 'PRE ' + p.num;
  const fecha = fechaGC(p.fecha);
  const valido = sumarHabiles(fecha, 12, await festivosDe(tenant).catch(() => new Set()));
  const prevista = await fechaPrevista(t, cv.ot);
  const otNum = String(p.numOT || o.NumOT || '');
  const { calc, tabla, resumen } = lineasYTotales(ctx, lineas, 0, { precioTit: 'PVP' });
  // los importes del documento son los de GemiCar: si el cálculo difiere en algún céntimo, mandan los de GemiCar
  if (p.total && Math.abs(Number(calc.total) - p.total) >= 0.005) { calc.base = p.base.toFixed(2); calc.iva = (p.total - p.base).toFixed(2); calc.total = p.total.toFixed(2); }
  const pago = `<div class="pago"><div><span>Forma de pago</span><b>${esc(cv.cliente.formaPago || 'Contado')}</b></div><div><span>Se paga</span><b>A la entrega del vehículo</b></div></div>`;
  const cuerpo = cabecera(ctx, { tipo: 'Presupuesto', numero: p.num, kv: [['Fecha', dia(fecha.toISOString())], ['Válido hasta', dia(valido.toISOString())], ['OT', otNum], ['Cliente nº', cv.cliente.codigo || o.CodigoCliente || '']] }) +
    franja(cv.cliente, cv.vehiculo) + tabla +
    `<section class="tot bloque"><div style="flex:1">${resumen}</div>${cifras(calc, 'Total presupuesto', pago)}</section>` +
    `<div class="notas bloque"><span><b>Fecha prevista de entrega del vehículo reparado:</b> ${prevista ? dia(prevista) : '____/____/______'}</span><span>${esc(ctx.cfg.validezPresupuesto)}</span></div>` +
    `<section class="firmas bloque" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:12px">${firma('<b>Firma y sello del taller</b> · ' + dia(fecha.toISOString()), ctx.sello)}${firma('<b>Conforme el cliente</b> · Fecha ____/____/______', '', ctx.cfg.aceptaPresupuesto)}</section>` +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.condicionesPresupuesto ? 'CONDICIONES: ' + ctx.cfg.condicionesPresupuesto : '')}${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { gc: { num: p.num, fecha: p.fecha, base: p.base, total: p.total, filas: p.filas.map(f => [f.idLinea, f.Codigo, f.Descripcion, f.Unidades, f.Precio, f.Descuento, f.Importe]) }, cv: { c: cv.cliente, v: cv.vehiculo }, prevista, cfg: ctx.cfg, logo: sha256(ctx.logo || ''), sello: sha256(ctx.sello || '') };
  const { doc } = await emitir(tenant, user, { tipo: 'pre', numero, origen: 'presupuesto_gc:' + ref + ':' + p.num, datos, html: pagina(ctx, 'Presupuesto ' + p.num, cuerpo), footer: piePagina(ctx, numero), margen: MARGENES,
    ot_ref: String(ref), ot_num: otNum, cliente_id: cv.clienteId, cliente_nombre: cv.cliente.nombre || '', matricula: cv.vehiculo.matricula }, req);
  return doc;
}

export async function emitirAlbaran(tenant, user, id, req = null) {
  const t = tenant.id;
  const g = await one(`SELECT * FROM gemicar_albaranes WHERE id=$1 AND tenant_id=$2 AND estado='hecho'`, [id, t]);
  if (!g) return null;
  const ctx = await contexto(tenant);
  const P = g.payload || {}, R = g.resultado || {};
  const numero = (R.serie ? R.serie + '-' : '') + (R.numAlbaran ?? g.id);
  const c = P.cliente || {}, v = P.vehiculo || {};
  const cv = await clienteVehiculo(t, { otId: g.ot_id, matricula: v.matricula });
  const lineas = (P.lineas || []).map(l => ({ tipo: l.tipo, codigo: l.codigo, descripcion: l.descripcion, unidades: String(l.unidades), precio: String(l.precio), dto: String(l.dto || 0) }));
  const { calc, tabla, resumen } = lineasYTotales(ctx, lineas, P.dtoGeneral || 0);
  const fecha = R && g.resultado_en ? new Date(g.resultado_en) : new Date(g.creado_en);
  const cuerpo = cabecera(ctx, { tipo: 'Albarán', numero, kv: [['Fecha', dia(fecha.toISOString())], ['OT', g.ot_num], ['Cliente nº', R.codigoCliente || cv.cliente.codigo || '']] }) +
    franja({ nombre: c.nombre, domicilio: [c.direccion, [c.cp, c.poblacion].filter(Boolean).join(' '), c.provincia].filter(Boolean).join(' · '), nif: c.nif, telefono: c.telefono || cv.cliente.telefono },
      { matricula: v.matricula, marca: v.marca, modelo: v.modelo, km: P.km, bastidor: v.bastidor }) + tabla +
    `<section class="tot bloque"><div style="flex:1">${resumen}${P.observaciones ? `<p style="font-size:10.5px;margin-top:6px"><b>Observaciones:</b> ${esc(P.observaciones)}</p>` : ''}</div>${cifras(calc, 'Total albarán')}</section>` +
    `<section class="firmas bloque" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:14px">${firma('<b>Firma (El cliente)</b> · ' + esc(c.nombre || ''))}${firma('<b>Firma</b> · ' + esc(ctx.emp.nombre), ctx.sello)}</section>` +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { P, R: { serie: R.serie, numAlbaran: R.numAlbaran }, cfg: ctx.cfg, logo: sha256(ctx.logo || ''), sello: sha256(ctx.sello || '') };
  const { doc } = await emitir(tenant, user, { tipo: 'alb', numero, origen: 'albaran:' + g.id, datos, html: pagina(ctx, 'Albarán ' + numero, cuerpo), footer: piePagina(ctx, 'Albarán ' + numero), margen: MARGENES,
    ot_ref: g.ot_ref, ot_num: g.ot_num, cliente_id: g.cliente_id, cliente_nombre: c.nombre || '', matricula: v.matricula }, req);
  return doc;
}

// Albarán de venta hecho en la app (30/11/2026, albaranes_venta): mismo diseño que el de GemiCar
export async function emitirAlbaranApp(tenant, user, id, req = null) {
  const t = tenant.id;
  const a = await one('SELECT * FROM albaranes_venta WHERE id=$1 AND tenant_id=$2', [id, t]);
  if (!a) return null;
  const ctx = await contexto(tenant);
  const numero = 'ALB ' + a.numero, c = a.cliente || {};
  const cv = await clienteVehiculo(t, { otRef: a.ot_ref, matricula: a.matricula }).catch(() => ({ cliente: {}, vehiculo: {} }));
  const ve = cv.vehiculo || {};
  const lineas = (a.lineas || []).map(l => ({ tipo: l.tipo === 'mo' ? 'MO' : 'RE', codigo: l.tipo === 'mo' ? (l.codigo_mo || '') : (l.ref || ''), descripcion: l.desc, unidades: String(l.uds), precio: String(l.precio), dto: String(l.dto || 0) }));
  const { calc, tabla, resumen } = lineasYTotales(ctx, lineas, Number(a.dto_general) || 0);
  const cuerpo = cabecera(ctx, { tipo: 'Albarán', numero, kv: [['Fecha', dia(new Date(a.creado_en).toISOString())], ['OT', a.ot_num], ['Cliente nº', c.codigo || (cv.cliente || {}).codigo || '']] }) +
    franja({ nombre: c.nombre, domicilio: [c.direccion, [c.cp, c.poblacion].filter(Boolean).join(' '), c.provincia].filter(Boolean).join(' · '), nif: c.nif, telefono: c.telefono || (cv.cliente || {}).telefono },
      { matricula: a.matricula, marca: ve.marca || '', modelo: ve.modelo || a.vehiculo, km: a.km, bastidor: ve.bastidor || '' }) + tabla +
    `<section class="tot bloque"><div style="flex:1">${resumen}${a.notas ? `<p style="font-size:10.5px;margin-top:6px"><b>Observaciones:</b> ${esc(a.notas)}</p>` : ''}</div>${cifras(calc, 'Total albarán')}</section>` +
    `<section class="firmas bloque" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:14px">${firma('<b>Firma (El cliente)</b> · ' + esc(c.nombre || ''))}${firma('<b>Firma</b> · ' + esc(ctx.emp.nombre), ctx.sello)}</section>` +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { a: { numero: a.numero, ot: a.ot_num, cliente: c, lineas: a.lineas, dto_general: a.dto_general, km: a.km, notas: a.notas, modificado: a.modificado_en }, cfg: ctx.cfg, logo: sha256(ctx.logo || ''), sello: sha256(ctx.sello || '') };
  // el cliente del albarán (puede haberse pasado a otro cliente, 01/12/2026); si no tiene nº, el de la OT
  const cAlb = c.codigo ? await one('SELECT id AS cliente_id FROM clientes WHERE tenant_id=$1 AND codigo=$2 AND fusionado_en IS NULL LIMIT 1', [t, String(c.codigo)]) : null;
  const o = cAlb || await one("SELECT cliente_id FROM ots WHERE tenant_id=$1 AND ((origen='app' AND id=$2) OR (origen='gemicar' AND origen_id=$3))", [t, Number(a.ot_ref) >= 900000000 ? Number(a.ot_ref) - 900000000 : 0, String(a.ot_ref)]);
  const { doc } = await emitir(tenant, user, { tipo: 'alb', numero, origen: 'albaran_app:' + a.id, datos, html: pagina(ctx, 'Albarán ' + numero, cuerpo), footer: piePagina(ctx, 'Albarán ' + numero), margen: MARGENES,
    ot_ref: a.ot_ref, ot_num: a.ot_num, cliente_id: o ? o.cliente_id : null, cliente_nombre: c.nombre || '', matricula: a.matricula }, req);
  return doc;
}

// Documento al día para mandarlo al cliente (avisos automáticos, 01/12/2026): sale de lo que hay ahora en la app
// (albarán de la app, presupuesto de la app, OR de la recepción), emitido en ese momento si cambió o no se había sacado.
// Si en la app no hay nada de ese tipo, null (quien llama mira el archivo de documentos: los de antes del apagado).
export async function documentoParaEnviar(tenant, otRef, tipo) {
  const t = tenant.id;
  const refs = await (await import('../admin/apagado-gemicar.js')).refsOT(t, String(otRef));
  if (tipo === 'alb') {
    const a = await one(`SELECT id FROM albaranes_venta WHERE tenant_id=$1 AND ot_ref = ANY($2) AND estado <> 'anulado' ORDER BY numero DESC LIMIT 1`, [t, refs]);
    return a ? emitirAlbaranApp(tenant, null, a.id) : null;
  }
  if (tipo === 'pre') {
    const ids = refs.filter(r => /^9\d{8}$/.test(r)).map(r => Number(r) - 900000000);
    const p = ids.length ? await one(`SELECT id FROM presupuestos_rapidos WHERE tenant_id=$1 AND ot_id = ANY($2) AND estado <> 'anulado' ORDER BY id DESC LIMIT 1`, [t, ids]) : null;
    if (!p) return null;
    try { return await emitirPresupuesto(tenant, null, p.id); } catch (e) { if (e.statusCode === 400) return null; throw e; }
  }
  if (tipo === 'or') { for (const r of refs) { const d = await emitirOR(tenant, null, r).catch(() => null); if (d) return d; } return null; }
  return null;
}

const accionDe = q0 => q0.descargar ? 'descargado' : q0.imprimir ? 'impreso' : 'visto';

// Todos los documentos imprimibles de una OT (ficha de la OT → «🖨️ Documentos para imprimir»).
// Cada uno solo si el usuario puede abrirlo; con la última impresión apuntada en el archivo.
// ---------- Factura hecha en GemiCar (solo lectura): la misma factura con el diseño del taller ----------
// facturas_app.csv llega cada 5 min desde OFICINA2 (facturas_app.ps1): una fila por línea con la cabecera repetida.
// Es de la OT si GemiCar la tiene en esa OT o si alguna de sus líneas viene de un albarán de la OT (facturas agrupadas de flotas).
// Al momento: n8n lee GemiCar1 por ZeroTier (solo lectura, «App Reyman · factura de GemiCar al momento»).
// Si no contesta o falla, se usa lo último que mandó OFICINA2. Se guarda 1 min por OT para no repetir la consulta.
const vivoCache = new Map();
async function facturasVivo(tenant, ref, timeoutMs) {
  if (!tenant || !/^\d{1,9}$/.test(String(ref)) || Number(ref) >= 900000000) return null;
  const k = tenant.id + ':' + ref, c0 = vivoCache.get(k);
  if (c0 && Date.now() - c0.t < 60000) return c0.filas;
  const c = (tenant.config || {}).n8n || {};
  if (!c.url) return null;
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-factura-gemicar'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ idOT: String(ref) }), signal: AbortSignal.timeout(timeoutMs) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok || !Array.isArray(j.filas)) return null;
    vivoCache.set(k, { t: Date.now(), filas: j.filas });
    return j.filas;
  } catch (e) { return null; }
}

export async function facturasGemicar(t, ref, { tenant = null, vivo = 0 } = {}) {
  const ds = (((await dataset(t, 'facturas_app')) || {}).filas) || [];
  const ya = vivo ? await facturasVivo(tenant, ref, vivo) : null;
  // lo leído al momento manda; del envío de OFICINA2 quedan las que no vengan (p. ej. facturas agrupadas de flotas)
  const fs = ya ? ya.concat(ds.filter(f => !ya.some(v => String(v.IdFactura) === String(f.IdFactura)))) : ds;
  if (!fs.length) return [];
  const albs = new Set((((await dataset(t, 'ots_albaranes')) || {}).filas || []).filter(r => String(r.idOT) === String(ref)).map(r => String(r.IdAlbaran || '')).filter(Boolean));
  // albaranes que la app pasó a GemiCar para esta OT (las OT de la app no están en GemiCar: su factura se encuentra por el albarán)
  for (const r of await all(`SELECT resultado->>'idAlbaran' AS id FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 AND estado='hecho'`, [t, String(ref)]).catch(() => [])) if (r.id) albs.add(String(r.id));
  const por = new Map();
  for (const f of fs) {
    const k = String(f.IdFactura || ''); if (!k) continue;
    if (!por.has(k)) por.set(k, { id: k, cab: f, lineas: [] });
    if (Number(f.idLinea)) por.get(k).lineas.push(f);
  }
  return [...por.values()].filter(x => String(x.cab.idOT) === String(ref) || x.lineas.some(l => albs.has(String(l.idAlbaran))))
    .map(x => Object.assign(x, { numero: [String(x.cab.Serie || '').trim(), String(x.cab.NumFactura || '').trim()].filter(Boolean).join('-'), fecha: String(x.cab.Fecha || '').slice(0, 10), total: Number(x.cab.TFactura) || 0 }));
}

const n2 = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
export async function emitirFacturaGemicar(tenant, user, ref, idFactura, req = null) {
  const x = (await facturasGemicar(tenant.id, ref, { tenant, vivo: 25000 })).find(f => f.id === String(idFactura));
  if (!x) return null;
  const o = await one("SELECT cliente_id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [tenant.id, String(ref)]);
  return emitirFacturaGC(tenant, user, x, { ref: String(ref), clienteId: o ? o.cliente_id : null }, req);
}

// ---------- Facturas de GemiCar de un cliente o de un coche (ficha del cliente → 📁 Documentos, 27/11/2026) ----------
// José: «se tienen que poder imprimir las facturas con el diseño nuevo desde la ficha del cliente».
// Junta las de los últimos días (facturas_app.csv, cada 5 min) y el histórico completo (gemicar_facturas, cierre_gemicar.ps1),
// sin repetir: misma factura de GemiCar = mismo IdFactura. Se devuelven con la forma de facturas_app (cab + líneas).
const deRaw = (f, ...ks) => { for (const k of ks) if (f[k] != null && String(f[k]).trim() !== '') return f[k]; return ''; };
function desdeHistorico(h, lineas, codigo) {
  const d = h.datos || {};
  const cab = { IdFactura: h.origen_id, Serie: h.serie, NumFactura: h.numero, Fecha: h.fecha ? (h.fecha instanceof Date ? h.fecha.toISOString() : String(h.fecha)).slice(0, 10) : '',
    FechaOperacion: String(deRaw(d, 'FechaOperacion')).slice(0, 10), idOT: h.ot_ref || '0', SerieOT: h.ot_serie || '', NumOrden: h.ot_numero || '',
    Cliente: h.cliente_nombre || deRaw(d, 'NombreCliente'), Direccion: deRaw(d, 'DireccionCliente', 'Direccion'), Poblacion: deRaw(d, 'PoblacionCliente', 'Poblacion'),
    CP: deRaw(d, 'cPostalCliente', 'CP'), Provincia: deRaw(d, 'ProvinciaCliente', 'Provincia'), NIF: h.nif || deRaw(d, 'NIF', 'CIF'), CodigoCliente: codigo || '',
    Matricula: deRaw(d, 'Matricula'), Marca: deRaw(d, 'Marca'), Modelo: deRaw(d, 'Modelo'), Bastidor: deRaw(d, 'Bastidor'), KM: deRaw(d, 'KM', 'Km'), DtoEspecial: deRaw(d, 'DtoEspecial') || 0,
    Observaciones: deRaw(d, 'ObservacionesFactura', 'Observaciones'), TFactura: h.total_cent / 100, urlQR: deRaw(d, 'urlQRCode', 'urlQR'),
    FFacturaOriginal: String(deRaw(d, 'FFacturaOriginal')).slice(0, 10), NFacturaOriginal: deRaw(d, 'NFacturaOriginal'), MotivoAnulacion: deRaw(d, 'MotivoAnulacion'), FormaPago: '' };
  for (const i of [1, 2, 3]) { cab['BaseImp' + i] = deRaw(d, 'BaseImp' + i) || 0; cab['Iva' + i] = deRaw(d, 'Iva' + i) || 0; cab['TIva' + i] = deRaw(d, 'TIva' + i) || 0; }
  if (![1, 2, 3].some(i => Number(cab['BaseImp' + i]) || Number(cab['TIva' + i]))) { cab.BaseImp1 = h.base_cent / 100; cab.TIva1 = h.iva_cent / 100; cab.Iva1 = h.base_cent ? Math.round(h.iva_cent / h.base_cent * 100) : 21; }
  const ls = lineas.map(l => { const r = l.datos || {};
    return { idLinea: l.origen_id, idAlbaran: deRaw(r, 'idAlbaran') || '0', TipoArticulo: deRaw(r, 'TipoArticulo'), Codigo: l.referencia, Descripcion: l.descripcion,
      Unidades: Number(l.unidades), Precio: Number(l.precio), Descuento: Number(l.dto_pct), Importe: deRaw(r, 'TBaseImp') || Number(l.unidades) * Number(l.precio) * (1 - Number(l.dto_pct) / 100),
      PorcentajeIva: Number(l.iva_pct), ImprimirLinea: deRaw(r, 'ImprimirLinea') === '' ? 1 : deRaw(r, 'ImprimirLinea') }; });
  return { id: String(h.origen_id), cab, lineas: ls };
}
const conDatos = x => Object.assign(x, { numero: [String(x.cab.Serie || '').trim(), String(x.cab.NumFactura || '').trim()].filter(Boolean).join('-'), fecha: String(x.cab.Fecha || '').slice(0, 10), total: Number(x.cab.TFactura) || 0 });
const normM = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// { clienteId, codigos: [...] } o { matricula }. conLineas: false para listar (más rápido)
export async function facturasGemicarDe(t, { clienteId = null, codigos = [], matricula = '' } = {}, { conLineas = true } = {}) {
  const cods = new Set(codigos.map(c => String(c).replace(/\D/g, '')).filter(Boolean)), mat = normM(matricula);
  if (!cods.size && !clienteId && !mat) return [];
  const por = new Map();
  const ds = (((await dataset(t, 'facturas_app')) || {}).filas) || [];
  for (const f of ds) {
    const k = String(f.IdFactura || ''); if (!k) continue;
    if (mat ? normM(f.Matricula) !== mat : !cods.has(String(f.CodigoCliente || '').replace(/\D/g, ''))) continue;
    if (!por.has(k)) por.set(k, { id: k, cab: f, lineas: [] });
    if (conLineas && Number(f.idLinea)) por.get(k).lineas.push(f);
  }
  // histórico (tras el cierre de GemiCar): por cliente o por la matrícula guardada en la factura
  const hs = await all(`SELECT f.*, o.serie AS ot_serie, o.numero AS ot_numero FROM gemicar_facturas f LEFT JOIN ots o ON o.id=f.ot_id
    WHERE f.tenant_id=$1 AND ${mat ? "regexp_replace(upper(COALESCE(f.datos->>'Matricula','')),'[^A-Z0-9]','','g')=$2" : 'f.cliente_id=$2'} ORDER BY f.fecha DESC NULLS LAST LIMIT 500`,
    [t, mat || clienteId]).catch(() => []);
  const codigo = [...cods][0] || '';
  for (const h of hs) {
    if (por.has(String(h.origen_id))) continue;
    const ls = conLineas ? await all('SELECT * FROM gemicar_factura_lineas WHERE factura_id=$1 ORDER BY id', [h.id]) : [];
    por.set(String(h.origen_id), desdeHistorico(h, ls, codigo));
  }
  return [...por.values()].map(conDatos).sort((a, b) => b.fecha.localeCompare(a.fecha) || Number(b.id) - Number(a.id));
}

export async function emitirFacturaGC(tenant, user, x, { ref = '', clienteId = null } = {}, req = null) {
  const f = x.cab, ctx = await contexto(tenant);
  // las líneas de título («-----REPUESTOS-----») y las que GemiCar no imprime no van
  const lineas = x.lineas.filter(l => String(l.ImprimirLinea) !== '0' && !(n2(l.Unidades) === 0 && n2(l.Importe) === 0))
    .map(l => ({ tipo: String(l.TipoArticulo || '').trim().toUpperCase() === 'MO' ? 'MO' : 'RE', codigo: String(l.Codigo || '').trim(), descripcion: String(l.Descripcion || '').trim(),
      unidades: String(n2(l.Unidades)), precio: String(n2(l.Precio)), dto: String(n2(l.Descuento)) }));
  const { tabla, resumen } = lineasYTotales(ctx, lineas, n2(f.DtoEspecial));
  // los importes son los de GemiCar (base, IVA por tramo y total), tal cual
  const tramos = [1, 2, 3].map(i => ({ base: n2(f['BaseImp' + i]), pct: n2(f['Iva' + i]), cuota: n2(f['TIva' + i]) })).filter(z => z.base || z.cuota);
  const base = tramos.reduce((a, z) => a + z.base, 0), cuota = tramos.reduce((a, z) => a + z.cuota, 0);
  const e2 = v => Number(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rect = !!String(f.NFacturaOriginal || '').trim();
  const tipo = rect ? 'Factura rectificativa' : 'Factura';
  const numero = x.numero;
  const qr = f.urlQR ? await QRCode.toDataURL(String(f.urlQR), { margin: 1, width: 240 }).catch(() => '') : '';
  const otNum = f.NumOrden ? '1-' + String(f.SerieOT || 'A').trim() + '-' + f.NumOrden : '';
  const pago = f.FormaPago ? `<div class="pago"><div><span>Forma de pago</span><b>${esc(f.FormaPago)}</b></div></div>` : '';
  const cuerpo = cabecera(ctx, { tipo, numero, kv: [['Fecha', dia(f.Fecha)], ['Operación', f.FechaOperacion && f.FechaOperacion !== f.Fecha ? dia(f.FechaOperacion) : ''], ['OT', otNum], ['Cliente nº', f.CodigoCliente || '']] }) +
    franja({ nombre: f.Cliente, domicilio: [f.Direccion, [f.CP, f.Poblacion].filter(Boolean).join(' '), f.Provincia].filter(z => String(z || '').trim()).join(' · '), nif: f.NIF, codigo: f.CodigoCliente },
      { matricula: f.Matricula, marca: f.Marca, modelo: f.Modelo, km: Number(f.KM) || null, bastidor: f.Bastidor }) + tabla +
    (rect ? `<p style="font-size:11px;margin-top:6px"><b>Rectifica</b> la factura ${esc(f.NFacturaOriginal)}${f.FFacturaOriginal ? ' de ' + esc(dia(f.FFacturaOriginal)) : ''}${f.MotivoAnulacion ? ' · ' + esc(f.MotivoAnulacion) : ''}</p>` : '') +
    `<section class="tot bloque"><div style="flex:1">${resumen}<table class="res" style="margin-top:6px"><thead><tr><th>Impuesto</th><th class="n">Base</th><th class="n">Cuota</th></tr></thead><tbody>` +
    tramos.map(z => `<tr><td>IVA ${e2(z.pct).replace(',00', '')} %</td><td class="n">${e2(z.base)}</td><td class="n">${e2(z.cuota)}</td></tr>`).join('') + `</tbody></table>` +
    (f.Observaciones ? `<p style="font-size:10.5px;margin-top:6px"><b>Observaciones:</b> ${esc(f.Observaciones)}</p>` : '') + `</div>` +
    `<div class="cifras"><div><span>Base imponible</span><b>${e2(base)} €</b></div><div><span>IVA</span><b>${e2(cuota)} €</b></div><div class="total"><span>Total factura</span><b>${e2(n2(f.TFactura))} €</b></div>${pago}</div></section>` +
    (qr ? `<div style="display:flex;gap:12px;align-items:center;margin-top:10px" class="bloque"><img src="${qr}" style="width:30mm;height:30mm" alt="QR"><div style="font-size:10px"><b>QR tributario:</b> factura verificable en la sede electrónica de la AEAT</div></div>` : '') +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { gc: { cab: f, lineas: x.lineas.map(l => [l.idLinea, l.Codigo, l.Descripcion, l.Unidades, l.Precio, l.Descuento, l.Importe]) }, cfg: ctx.cfg, logo: sha256(ctx.logo || '') };
  const otRef = ref || (Number(f.idOT) > 0 ? String(f.idOT) : '');
  const { doc } = await emitir(tenant, user, { tipo: 'fact', numero, origen: 'factura_gc:' + x.id, datos, html: pagina(ctx, tipo + ' ' + numero, cuerpo), footer: piePagina(ctx, tipo + ' ' + numero), margen: MARGENES,
    ot_ref: otRef, ot_num: otNum, cliente_id: clienteId, cliente_nombre: String(f.Cliente || '').trim(), matricula: f.Matricula || '' }, req);
  return doc;
}

// ---------- Albarán de GemiCar (solo lectura): el albarán que hay ahora en GemiCar con el diseño del taller (30/11/2026) ----------
// José: si en GemiCar se borra o se cambia el albarán que pasó la app y se hace otro, se imprime el que hay en GemiCar, no el que
// recuerda la app. n8n «App Reyman · albarán de GemiCar al momento» (reyman-app-albaran-gemicar) lee GemiCar1 por ZeroTier (SELECT,
// solo lectura): cabecera y líneas de los albaranes de la OT. 1 min de caché por OT. Si no contesta → null (se usa lo de antes).
const albVivoCache = new Map();
export async function albaranesGemicarVivo(tenant, ref, timeoutMs = 12000) {
  if (!tenant || !/^\d{1,9}$/.test(String(ref)) || Number(ref) >= 900000000) return null;
  const k = tenant.id + ':' + ref, c0 = albVivoCache.get(k);
  if (c0 && Date.now() - c0.t < 60000) return c0.as;
  const c = (tenant.config || {}).n8n || {};
  if (!c.url) return null;
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-albaran-gemicar'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ idOT: String(ref) }), signal: AbortSignal.timeout(timeoutMs) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok || !Array.isArray(j.albaranes)) return null;
    const as = j.albaranes.filter(a => a && a.cab && a.cab.IdAlbaran).map(a => ({ id: String(a.cab.IdAlbaran), cab: a.cab, lineas: a.lineas || [],
      numero: [String(a.cab.Serie || '').trim(), String(a.cab.NumAlbaran || '').trim()].filter(Boolean).join('-'), fecha: String(a.cab.Fecha || '').slice(0, 10), total: n2(a.cab.TAlbaran) }));
    albVivoCache.set(k, { t: Date.now(), as });
    return as;
  } catch (e) { return null; }
}

export async function emitirAlbaranGemicar(tenant, user, ref, idAlbaran, req = null) {
  const as = await albaranesGemicarVivo(tenant, ref, 25000);
  const x = as && as.find(a => a.id === String(idAlbaran));
  if (!x) return null;
  const f = x.cab, ctx = await contexto(tenant);
  const lineas = x.lineas.filter(l => String(l.ImprimirLinea) !== '0' && Number(l.TipoLinea) !== 1 && !(n2(l.Unidades) === 0 && n2(l.Importe) === 0))
    .map(l => ({ tipo: String(l.TipoArticulo || '').trim().toUpperCase() === 'MO' ? 'MO' : 'RE', codigo: String(l.Codigo || '').trim(), descripcion: String(l.Descripcion || '').replace(/[-#\s]{8,}/g, ' ').trim(),
      unidades: String(n2(l.Unidades)), precio: String(n2(l.Precio)), dto: String(n2(l.Descuento)) }));
  const { tabla, resumen } = lineasYTotales(ctx, lineas, n2(f.DtoEspecial));
  // los importes son los de GemiCar, tal cual
  const tramos = [1, 2, 3].map(i => ({ base: n2(f['BaseImp' + i]), pct: n2(f['Iva' + i]), cuota: n2(f['TIva' + i]) })).filter(z => z.base || z.cuota);
  const base = tramos.reduce((a, z) => a + z.base, 0), cuota = tramos.reduce((a, z) => a + z.cuota, 0);
  const e2 = v => Number(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const numero = x.numero;
  const otNum = f.NumOrden ? '1-' + String(f.SerieOT || 'A').trim() + '-' + f.NumOrden : '';
  const cuerpo = cabecera(ctx, { tipo: 'Albarán', numero, kv: [['Fecha', dia(f.Fecha)], ['OT', otNum], ['Cliente nº', f.CodigoCliente || '']] }) +
    franja({ nombre: f.Cliente, domicilio: [f.Direccion, [f.CP, f.Poblacion].filter(Boolean).join(' '), f.Provincia].filter(z => String(z || '').trim()).join(' · '), nif: f.NIF, codigo: f.CodigoCliente },
      { matricula: f.Matricula, marca: f.Marca, modelo: f.Modelo, km: Number(f.KM) || null, bastidor: f.Bastidor }) + tabla +
    `<section class="tot bloque"><div style="flex:1">${resumen}` + (f.Observaciones ? `<p style="font-size:10.5px;margin-top:6px"><b>Observaciones:</b> ${esc(f.Observaciones)}</p>` : '') + `</div>` +
    `<div class="cifras"><div><span>Base imponible</span><b>${e2(base)} €</b></div><div><span>IVA${tramos.length === 1 ? ' ' + e2(tramos[0].pct).replace(',00', '') + ' %' : ''}</span><b>${e2(cuota)} €</b></div><div class="total"><span>Total albarán</span><b>${e2(n2(f.TAlbaran))} €</b></div></div></section>` +
    `<section class="firmas bloque" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:14px">${firma('<b>Firma (El cliente)</b> · ' + esc(String(f.Cliente || '').trim()))}${firma('<b>Firma</b> · ' + esc(ctx.emp.nombre), ctx.sello)}</section>` +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  const datos = { gc: { cab: f, lineas: x.lineas.map(l => [l.idLinea, l.Codigo, l.Descripcion, l.Unidades, l.Precio, l.Descuento, l.Importe]) }, cfg: ctx.cfg, logo: sha256(ctx.logo || ''), sello: sha256(ctx.sello || '') };
  const o = await one("SELECT cliente_id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [tenant.id, String(ref)]);
  const { doc } = await emitir(tenant, user, { tipo: 'alb', numero, origen: 'albaran_gc:' + x.id, datos, html: pagina(ctx, 'Albarán ' + numero, cuerpo), footer: piePagina(ctx, 'Albarán ' + numero), margen: MARGENES,
    ot_ref: String(ref), ot_num: otNum, cliente_id: o ? o.cliente_id : null, cliente_nombre: String(f.Cliente || '').trim(), matricula: f.Matricula || '' }, req);
  return doc;
}

export async function imprimiblesOT(tenant, user, ref) {
  const t = tenant.id, p = user.permisos, ref0 = String(ref);
  const ds = await dataset(t, 'ots_abiertas');
  const fila = ((ds && ds.filas) || []).find(f => String(f.idOT) === ref0) || {};
  const app0 = Number(ref0) >= 900000000 ? await one("SELECT id, numero FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [t, Number(ref0) - 900000000])
    : await one("SELECT id, numero FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, ref0]);
  const num = String(fila.NumOT || (app0 && app0.numero) || '');
  const out = [];
  const base = '/api/taller/' + encodeURIComponent(ref0);
  const docs = tiene(p, 'taller.docs_enviar'), recep = tiene(p, 'taller.recepcion') || docs;
  const r = await one('SELECT id, creado FROM ot_recepciones WHERE tenant_id=$1 AND ot_ref=$2 AND anulada_en IS NULL', [t, ref0]);
  if (r && recep) out.push({ k: 'or', t: 'Orden de reparación', sub: 'firmada el ' + dia(r.creado), url: base + '/recepcion/pdf', origen: 'recepcion:' + r.id, clave: 'or' });
  if (tiene(p, 'materiales.ver')) {
    const ps = await all(`SELECT id, numero, titulo, estado, respuesta, creado_en FROM presupuestos_rapidos WHERE tenant_id=$1 AND estado <> 'anulado'
      AND (ot_id=$2 OR ($3 <> '' AND ot_num=$3)) ORDER BY id`, [t, app0 ? app0.id : null, num]);
    // pendiente de respuesta: al enviarlo por WhatsApp va con el enlace para que el cliente lo acepte
    for (const x of ps) out.push({ k: 'pre', t: 'Presupuesto ' + (x.titulo || ''), sub: 'nº ' + x.numero + ' · ' + dia(x.creado_en) + (x.respuesta === 'aceptado' ? ' · 👍 aceptado' : x.respuesta === 'rechazado' ? ' · 👎 no aceptado' : ''),
      url: '/api/materiales/presupuestos/' + x.id + '/pdf', origen: 'presupuesto:' + x.id, clave: 'pre:' + x.id, aceptar: !x.respuesta || x.respuesta === 'pendiente' });
  }
  if (docs) {
    for (const x of await presupuestosGemicar(t, ref0)) out.push({ k: 'pre', t: 'Presupuesto ' + x.num + ' (GemiCar)' + (x.aceptado ? ' · aceptado' : ''), sub: x.fecha.replace(/-/g, '/') + ' · ' + x.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €', url: base + '/presupuesto-gemicar/' + encodeURIComponent(x.num) + '/pdf', origen: 'presupuesto_gc:' + ref0 + ':' + x.num, clave: 'pgc:' + x.num });
  }
  if (tiene(p, 'materiales.ver') || tiene(p, 'archivo.ver') || docs) {
    const as = await all("SELECT id, numero, estado, total_cent, creado_en, factura_numero FROM albaranes_venta WHERE tenant_id=$1 AND ot_ref=$2 AND estado <> 'anulado' ORDER BY numero", [t, ref0]);
    for (const x of as) out.push({ k: 'alb', t: 'Albarán ALB ' + x.numero, sub: dia(x.creado_en) + ' · ' + (Number(x.total_cent) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €' + (x.estado === 'facturado' ? ' · facturado ' + x.factura_numero : ''),
      url: '/api/albaranes/' + x.id + '/pdf', origen: 'albaran_app:' + x.id, clave: 'albapp:' + x.id });
  }
  if (docs || tiene(p, 'facturacion.ver') || tiene(p, 'archivo.ver')) {
    const { fac } = await import('../facturacion/base.js');
    const fs = await fac(t, c => c.q(`SELECT f.id, f.numero, f.fecha_expedicion, f.total_cent, f.entorno, f.tipo_factura FROM fac_facturas f WHERE f.tenant_id=$1
      AND (f.origen->>'ot_ref' = $2 OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(f.origen->'ots','[]'::jsonb)) x WHERE x->>'ot_ref' = $2)) ORDER BY f.id`, [t, ref0])).catch(() => []);
    for (const x of fs) out.push({ k: 'fact', t: 'Factura ' + x.numero + (x.entorno === 'test' ? ' (PRUEBAS)' : ''), sub: (x.fecha_expedicion ? dia(new Date(x.fecha_expedicion).toISOString()) + ' · ' : '') + (Number(x.total_cent) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €', url: '/api/facturacion/facturas/' + x.id + '/pdf' });
  }
  if (tiene(p, 'gemicar.albaran') || tiene(p, 'archivo.ver') || docs) {
    // 30/11/2026: manda lo que hay ahora en GemiCar. Los que pasó la app y ya no están en GemiCar (borrados o rehechos allí) no salen.
    const quit = new Set(((await one("SELECT marcas FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [t, Number(ref0) >= 900000000 ? Number(ref0) - 900000000 : 0]).catch(() => null)) || {}).marcas?.albaranes_gc_quitados || []);
    const fuera = n => quit.has(String(n || '').trim()) || [...quit].some(q0 => String(n || '').endsWith(q0));   // quitados de la OT a mano
    const vivos = await albaranesGemicarVivo(tenant, ref0);
    if (vivos) for (const x of vivos) if (!fuera(x.numero)) out.push({ k: 'alb', t: 'Albarán ' + x.numero, sub: dia(x.fecha) + ' · ' + x.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €',
      url: base + '/albaran-gemicar/' + x.id + '/pdf', origen: 'albaran_gc:' + x.id, clave: 'agc:' + x.id });
    else if (tiene(p, 'gemicar.albaran') || tiene(p, 'archivo.ver')) {
      const as = await all("SELECT id, resultado, resultado_en FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 AND estado='hecho' ORDER BY id", [t, ref0]);
      for (const x of as) { const R = x.resultado || {}; if (fuera(R.numAlbaran)) continue; out.push({ k: 'alb', t: 'Albarán ' + [R.serie, R.numAlbaran].filter(Boolean).join('-'), sub: dia(x.resultado_en), url: '/api/gemicar/albaranes/' + x.id + '/pdf', origen: 'albaran:' + x.id, clave: 'alb:' + x.id }); }
    }
  }
  if (docs || tiene(p, 'economia.ver') || tiene(p, 'archivo.ver')) {
    for (const x of await facturasGemicar(t, ref0, { tenant, vivo: 12000 })) out.push({ k: 'fact', t: 'Factura ' + x.numero + ' (GemiCar)', sub: x.fecha.split('-').reverse().join('/') + ' · ' + x.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €', url: base + '/factura-gemicar/' + x.id + '/pdf', origen: 'factura_gc:' + x.id, clave: 'fgc:' + x.id });
  }
  const e = await one("SELECT id, creado_en FROM ot_comprobaciones WHERE tenant_id=$1 AND ot_ref=$2 AND tipo='entrega' AND anulada_en IS NULL ORDER BY id DESC LIMIT 1", [t, ref0]);
  if (e && recep) out.push({ k: 'entrega', t: 'Hoja de entrega', sub: dia(e.creado_en), url: base + '/entrega/pdf', origen: 'entrega:' + e.id, clave: 'entrega' });
  if (docs) {
    const is = await all('SELECT id, estado, created_at AS creado FROM ot_informes WHERE tenant_id=$1 AND ot_id=$2 ORDER BY id DESC LIMIT 5', [t, ref0]);
    for (const x of is) out.push({ k: 'inf', t: 'Informe para el cliente', sub: (x.estado === 'enviado' ? 'enviado' : 'borrador') + ' · ' + dia(x.creado), url: base + '/informe/' + x.id + '/pdf' });
    out.push({ k: 'libro', t: 'Libro de mantenimiento', sub: 'historial de revisiones del coche', url: base + '/mantenimiento/pdf' });
  }
  if (tiene(p, 'registros.ver') && num) {
    const cs = await all("SELECT p.id, p.salida_en, c.matricula FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 AND p.ot_ref=$2 AND p.estado <> 'anulado' ORDER BY p.id", [t, num]);
    for (const x of cs) out.push({ k: 'cort', t: 'Contrato coche de cortesía ' + x.matricula, sub: dia(x.salida_en), url: '/api/registros/cortesia/prestamos/' + x.id + '/pdf' });
  }
  // última impresión apuntada en el archivo
  const ors = out.map(x => x.origen).filter(Boolean);
  if (ors.length) {
    const ims = await all(`SELECT d.origen, max(r.ts) AS ts FROM documentos d JOIN documentos_registro r ON r.documento_id=d.id AND r.evento='impreso'
      WHERE d.tenant_id=$1 AND d.origen = ANY($2) GROUP BY d.origen`, [t, ors]);
    for (const x of out) { const i = ims.find(y => y.origen === x.origen); if (i) x.impreso = i.ts; }
  }
  // solo los documentos del archivo (diseño nuevo) se pueden enviar desde aquí al cliente
  if (!docs) for (const x of out) delete x.clave;
  return out.map(({ origen, ...x }) => x);
}

// Emite (o reutiliza) el documento del archivo que corresponde a una clave de imprimiblesOT
async function emitirPorClave(tenant, user, ref, clave, req) {
  const p = user.permisos;
  if (clave === 'or') return emitirOR(tenant, user, ref, req);
  if (clave === 'entrega') return emitirEntrega(tenant, user, ref, req);
  let m;
  if ((m = /^pgc:(\w{1,20})$/.exec(clave))) return emitirPresupuestoGemicar(tenant, user, ref, m[1], req);
  if ((m = /^fgc:(\d{1,9})$/.exec(clave))) return emitirFacturaGemicar(tenant, user, ref, m[1], req);
  if ((m = /^agc:(\d{1,9})$/.exec(clave))) return emitirAlbaranGemicar(tenant, user, ref, m[1], req);
  if ((m = /^pre:(\d{1,9})$/.exec(clave)) && tiene(p, 'materiales.ver')) return emitirPresupuesto(tenant, user, m[1], req);
  if ((m = /^albapp:(\d{1,9})$/.exec(clave))) { const a = await one('SELECT id FROM albaranes_venta WHERE id=$1 AND tenant_id=$2 AND ot_ref=$3', [m[1], tenant.id, String(ref)]); return a ? emitirAlbaranApp(tenant, user, a.id, req) : null; }
  if ((m = /^alb:(\d{1,9})$/.exec(clave))) {
    const g = await one('SELECT id FROM gemicar_albaranes WHERE id=$1 AND tenant_id=$2 AND ot_ref=$3', [m[1], tenant.id, String(ref)]);
    return g ? emitirAlbaran(tenant, user, g.id, req) : null;
  }
  return null;
}

// ¿Aceptó el cliente recibir documentos en formato electrónico? (casilla de la recepción o ficha del cliente)
export async function consentimientoDigital(t, ref, clienteId) {
  const r = await one('SELECT consentimiento_digital FROM ot_recepciones WHERE tenant_id=$1 AND ot_ref=$2 AND anulada_en IS NULL', [t, String(ref)]);
  if (r && r.consentimiento_digital) return !!r.consentimiento_digital.si;
  if (clienteId) { const c = await one('SELECT consentimientos FROM clientes WHERE id=$1 AND tenant_id=$2', [clienteId, t]); const x = c && c.consentimientos && c.consentimientos.documentos_digitales; if (x) return !!x.si; }
  return null; // no consta
}

const ETIQUETA = { or: 'orden de reparación', pre: 'presupuesto', alb: 'albarán', entrega: 'hoja de entrega', fact: 'factura' };

export function registrarDocumentos(app) {
  app.get('/api/taller/:ot/presupuesto-gemicar/:num/pdf', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    if (!/^\w{1,20}$/.test(String(req.params.num))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const doc = await emitirPresupuestoGemicar(req.tenant, req.user, req.params.ot, req.params.num, req);
    if (!doc) return reply.code(404).send({ ok: false, error: 'No encuentro ese presupuesto de GemiCar en esta OT' });
    return servir(reply, req, doc, { accion: accionDe(req.query || {}) });
  });
  app.get('/api/taller/:ot/factura-gemicar/:id/pdf', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.docs_enviar') && !tiene(p, 'economia.ver') && !tiene(p, 'archivo.ver')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    if (!/^\d{1,9}$/.test(String(req.params.id))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const doc = await emitirFacturaGemicar(req.tenant, req.user, req.params.ot, req.params.id, req);
    if (!doc) return reply.code(404).send({ ok: false, error: 'Esa factura aún no ha llegado de GemiCar (tarda unos minutos)' });
    return servir(reply, req, doc, { accion: accionDe(req.query || {}) });
  });
  app.get('/api/taller/:ot/albaran-gemicar/:id/pdf', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'gemicar.albaran') && !tiene(p, 'archivo.ver') && !tiene(p, 'taller.docs_enviar')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    if (!/^\d{1,9}$/.test(String(req.params.id))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const doc = await emitirAlbaranGemicar(req.tenant, req.user, req.params.ot, req.params.id, req);
    if (!doc) return reply.code(404).send({ ok: false, error: 'No encuentro ese albarán en GemiCar (o GemiCar no contesta ahora mismo)' });
    return servir(reply, req, doc, { accion: accionDe(req.query || {}) });
  });
  app.get('/api/albaranes/:id(^\\d+$)/pdf', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'materiales.ver') && !tiene(p, 'archivo.ver') && !tiene(p, 'taller.docs_enviar')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const doc = await emitirAlbaranApp(req.tenant, req.user, Number(req.params.id), req);
    if (!doc) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    return servir(reply, req, doc, { accion: accionDe(req.query || {}) });
  });
  app.get('/api/taller/:ot/imprimibles', { preHandler: requiere() }, async req => ({ ok: true, documentos: await imprimiblesOT(req.tenant, req.user, req.params.ot) }));

  // Enviar al cliente por WhatsApp un documento con el diseño nuevo (el del archivo legal), desde la ficha de la OT
  app.post('/api/taller/:ot/documentos/enviar', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const t = req.tenant.id, ref = String(req.params.ot), b = req.body || {};
    const ds = await dataset(t, 'ots_abiertas');
    const o = ((ds && ds.filas) || []).find(f => String(f.idOT) === ref);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const cod = String(o.CodigoCliente || '').replace(/\D/g, '');
    if (!cod) return reply.code(400).send({ ok: false, error: 'La OT no tiene código de cliente' });
    const porCorreo = b.canal === 'correo';   // 04/12/2026: también por correo
    const tel = porCorreo ? '' : b.telefono ? normTel(b.telefono) : normTel(o.Movil);
    if (porCorreo && !String(b.email || '').split(/[,;\s]+/).filter(Boolean).every(emailValido)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
    if (!porCorreo && !tel) return reply.code(400).send({ ok: false, error: b.telefono ? 'Ese teléfono no es válido' : 'La OT no tiene móvil del cliente: escribe un teléfono' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    let doc;
    try { doc = await emitirPorClave(req.tenant, req.user, ref, String(b.clave || ''), req); } catch (e) { if (e.statusCode === 400) return reply.code(400).send({ ok: false, error: e.message }); throw e; }
    if (!doc) return reply.code(404).send({ ok: false, error: 'Ese documento no existe' });
    const cons = await consentimientoDigital(t, ref, doc.cliente_id);
    if (cons !== true && !b.confirmar) return reply.code(409).send({ ok: false, confirmar: true, error: cons === false ? 'El cliente NO aceptó recibir documentos en formato electrónico en la recepción.' : 'No consta que el cliente haya aceptado recibir documentos en formato electrónico.' });
    const c = (req.tenant.config || {}).n8n || {};
    if (!c.url) return reply.code(502).send({ ok: false, error: 'La integración con n8n no está configurada' });
    const nombre = (await import('./carpeta.js')).nombreEnCarpeta(doc);   // el mismo nombre que en la carpeta del cliente: n8n lo sustituye, no lo duplica
    if (porCorreo) {
      const mP = /^pre:(\d{1,9})$/.exec(String(b.clave || ''));
      const acC = mP && b.aceptar !== false ? await (await import('../taller/aceptacion.js')).prepararAceptacionApp(req.tenant, Number(mP[1]), o, req.user.id, { doc, telefono: normTel(o.Movil) || '' }).catch(e => { req.log.error(e, 'enlace de aceptación'); return null; }) : null;
      const ctx = await contexto(req.tenant), empresa = (ctx.emp && ctx.emp.nombre) || req.tenant.nombre || '';
      const nom = o.NombreCliente ? ' ' + String(o.NombreCliente).split(/[ ,]/)[0] : '';
      const que = (ETIQUETA[doc.tipo] || 'documento') + ' ' + doc.numero;
      const texto = 'Hola' + nom + ':\n\nTe enviamos adjunto el ' + que + ' de tu vehículo ' + (o.Matricula || '') + '.' +
        (acC ? '\n\nPara aceptarlo (entero o solo los trabajos que quieras), entra aquí:\n' + acC.url + '\n\nEs válido hasta el ' + acC.caducaTxt + '.' : '') +
        '\n\nCualquier duda, responde a este correo o llámanos.\n\n' + empresa;
      const env = await enviarDocumentoCorreo(req.tenant, doc, { para: b.email, asunto: que.charAt(0).toUpperCase() + que.slice(1) + ' · ' + (o.Matricula || '') + ' · ' + empresa, texto, user: req.user, req });
      if (!env.ok) return reply.code(502).send({ ok: false, error: env.error });
      if (acC) await q('UPDATE presupuesto_aceptaciones SET enviado_en=now() WHERE token=$1', [acC.token]);
      await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [t, ref, o.NumOT || '', o.Matricula || '', req.user.id, '✉️ Enviado al cliente por correo (' + env.para + '): ' + nombre.replace(/\.pdf$/i, '')]);
      await auditar(t, req.user.id, 'doc_cliente_enviado', { ot: o.NumOT, mat: o.Matricula, doc: nombre, documento: doc.id, canal: 'correo' });
      return { ok: true, msg: env.msg + (acC ? ' · con enlace para aceptarlo' : ''), aceptacion: acC ? acC.url : null };
    }
    // presupuesto de la app pendiente de respuesta: con el enlace para que el cliente lo acepte (24/11/2026)
    const mPre = /^pre:(\d{1,9})$/.exec(String(b.clave || ''));
    const ac = mPre && b.aceptar !== false ? await (await import('../taller/aceptacion.js')).prepararAceptacionApp(req.tenant, Number(mPre[1]), o, req.user.id, { doc, telefono: tel }).catch(e => { req.log.error(e, 'enlace de aceptación'); return null; }) : null;
    const etiqueta = (ETIQUETA[doc.tipo] || 'documento') + ' ' + doc.numero + ' de tu vehículo ' + (o.Matricula || '') + (ac ? ' (para aceptarlo o elegir qué trabajos hacemos, entra en ' + ac.url + ' )' : '');
    const texto = ac ? 'Hola' + (o.NombreCliente ? ' ' + String(o.NombreCliente).split(/[ ,]/)[0] : '') + ', te enviamos el presupuesto ' + doc.numero + ' de tu vehículo ' + (o.Matricula || '') + '.\n\n' +
      '*Para aceptarlo* (entero o solo los trabajos que quieras), entra aquí:\n' + ac.url + '\n\nEs válido hasta el ' + ac.caducaTxt + '. Cualquier duda, responde a este mensaje.' : '';
    let j = {};
    try {
      const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-docs-cliente'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
        body: JSON.stringify({ accion: 'enviar_pdf', taller: req.tenant.slug, cod_cliente: cod, telefono: tel, documento_id: doc.id, filename: nombre, texto,
          etiqueta, num_ot: o.NumOT || '', cliente: (o.NombreCliente || '') + ' (cód. ' + o.CodigoCliente + ')', quien: req.user.nombre }),
        signal: AbortSignal.timeout(90000) });
      j = await r.json().catch(() => ({})); if (!r.ok && j.ok !== false) j = { ok: false, error: 'n8n respondió ' + r.status };
    } catch (e) { j = { ok: false, error: 'No se pudo contactar con n8n' }; }
    if (j.ok === false) return reply.code(502).send({ ok: false, error: j.error || 'No se pudo enviar' });
    await (await import('../whatsapp/registro.js')).apuntarWhatsApp(t, { ot_ref: ref, ot_num: o.NumOT || '', matricula: o.Matricula || '', telefono: tel, que: nombre.replace(/\.pdf$/, '') + (j.plantilla ? ' (plantilla)' : ''),
      origen: 'documento', wamid: j.wamid || '', user_id: req.user.id });
    await apuntar(t, doc.id, 'enviado', { canal: 'whatsapp', destinatario: '+' + tel, user: req.user, req, datos: { plantilla: !!j.plantilla, consentimiento: cons } });
    await recordarTel(t, o, tel, req.user.id);
    if (ac) await q('UPDATE presupuesto_aceptaciones SET enviado_en=now() WHERE token=$1', [ac.token]);   // el recordatorio de 48 h cuenta desde el envío
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [t, ref, o.NumOT || '', o.Matricula || '', req.user.id, '📤 Enviado al cliente por WhatsApp (+' + tel + '): ' + nombre.replace(/\.pdf$/, '') + (j.plantilla ? ' (con plantilla)' : '') + (ac ? ' con enlace para aceptarlo' : '')]);
    await auditar(t, req.user.id, 'doc_cliente_enviado', { ot: o.NumOT, mat: o.Matricula, doc: nombre, documento: doc.id, plantilla: !!j.plantilla });
    return { ok: true, msg: (j.msg || 'Enviado') + (ac ? ' · con enlace para aceptarlo' : ''), plantilla: !!j.plantilla, aceptacion: ac ? ac.url : null };
  });
  app.get('/api/taller/:ot/documentos/telefonos', { preHandler: requiere('taller.docs_enviar') }, async req => {
    const ds = await dataset(req.tenant.id, 'ots_abiertas');
    const o = ((ds && ds.filas) || []).find(f => String(f.idOT) === String(req.params.ot)) || {};
    return { ok: true, telefonos: await telefonosDe(req.tenant.id, o), emails: await emailsDe(req.tenant.id, o), movil: normTel(o.Movil) || '', cliente: o.NombreCliente || '' };
  });
  app.get('/api/materiales/presupuestos/:id/pdf', { preHandler: requiere('materiales.ver') }, async (req, reply) => {
    if (!/^\d{1,9}$/.test(String(req.params.id))) return reply.code(404).send({ ok: false, error: 'No existe' });
    let doc;
    try { doc = await emitirPresupuesto(req.tenant, req.user, req.params.id, req); } catch (e) {
      if (e.statusCode !== 400) throw e;
      if (/text\/html/.test(String(req.headers.accept || ''))) return reply.code(400).type('text/html; charset=utf-8').send('<meta name="viewport" content="width=device-width"><body style="font:16px system-ui;padding:24px"><h3>⚠️ ' + esc(e.message) + '</h3><p>Ciérralo, ponla en el presupuesto, pulsa Guardar y vuelve a abrir el PDF.</p></body>');
      return reply.code(400).send({ ok: false, error: e.message });
    }
    if (!doc) return reply.code(404).send({ ok: false, error: 'No existe ese presupuesto' });
    return servir(reply, req, doc, { accion: accionDe(req.query || {}) });
  });
  app.get('/api/gemicar/albaranes/:id/pdf', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'gemicar.albaran') && !tiene(p, 'archivo.ver')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    if (!/^\d{1,9}$/.test(String(req.params.id))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const doc = await emitirAlbaran(req.tenant, req.user, req.params.id, req);
    if (!doc) return reply.code(404).send({ ok: false, error: 'El albarán aún no está creado en GemiCar' });
    return servir(reply, req, doc, { accion: accionDe(req.query || {}) });
  });
}
