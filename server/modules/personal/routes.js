// Mi área: comunicados de la empresa a la plantilla y área personal de cada trabajador.
// - Comunicados: administración/oficina los envía a todos o a algunos; llegan a la app (aviso al móvil) y por correo,
//   y se ve quién lo ha leído.
// - Documentos: nóminas, contratos, RGPD… se suben a cada trabajador; se pueden pedir firmados (conformidad o "recibí").
//   La firma se estampa en el propio PDF (pie en cada página + hoja de firma con la firma, fecha, IP y huellas SHA-256).
// - Los archivos se guardan en el disco del VPS y n8n copia cada hora una copia a OneDrive (PERSONAL TRABAJADORES/<nombre>/...).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { notificar } from '../../push.js';
import { enviarCorreo } from '../../n8n.js';
import { VERSION as VERSION_ACUERDO } from '../acuerdo/routes.js';
import { guardarFlujo, servirArchivo } from '../medios/routes.js';

export const modulo = { id: 'personal', titulo: 'Mi área', icono: 'user', orden: 21, menu: true, permisos: null };

export const CATEGORIAS = {
  nomina: { t: 'Nóminas', i: '💶' },
  contrato: { t: 'Contratos', i: '📝' },
  rgpd: { t: 'Protección de datos', i: '🔒' },
  prl: { t: 'Prevención de riesgos', i: '🦺' },
  firmado: { t: 'Firmados en la app', i: '✍️' },
  otros: { t: 'Otros documentos', i: '📁' }
};
export const FIRMAS = {
  no: { t: 'Sin firma' },
  conformidad: { t: 'Firma de conformidad', texto: 'He leído este documento y estoy conforme con su contenido.' },
  recibi: { t: 'Acuse de recibo ("recibí")', texto: 'Declaro que he recibido este documento.' }
};
const MAX_DOC = 12 * 1024 * 1024;
// Adjuntos de los comunicados (fotos, vídeos y documentos para toda la plantilla)
const MAX_ADJ = { foto: 25 * 1024 * 1024, doc: 25 * 1024 * 1024, video: 150 * 1024 * 1024 };
const MAX_ADJ_N = 10;
const MAX_CORREO_ADJ = 15 * 1024 * 1024; // fotos y documentos van también adjuntos al correo si no pasan de esto en total (los vídeos, nunca)
const tipoAdj = (mime, nombre) => /^image\//.test(mime) ? 'foto' : /^video\//.test(mime) ? 'video' : (/\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|txt|csv|zip)$/i.test(nombre) || /^(application\/pdf|text\/plain|text\/csv)$/.test(mime)) ? 'doc' : null;
const adjPublico = a => ({ id: Number(a.id), tipo: a.tipo, nombre: a.nombre, mime: a.mime, bytes: Number(a.bytes), url: '/api/personal/adjuntos/' + a.id });
async function adjuntosDe(ids) {
  const r = {};
  if (!ids.length) return r;
  for (const a of await all('SELECT * FROM comunicado_adjuntos WHERE comunicado_id = ANY($1::bigint[]) ORDER BY id', [ids])) (r[String(a.comunicado_id)] = r[String(a.comunicado_id)] || []).push(adjPublico(a));
  return r;
}
// Adjuntos subidos para un comunicado que al final no se envió (más de un día sin comunicado)
async function limpiarAdjuntosHuerfanos() {
  for (const a of await all("DELETE FROM comunicado_adjuntos WHERE comunicado_id IS NULL AND created_at < now() - interval '1 day' RETURNING archivo")) if (a.archivo) await fsp.rm(ruta(a.archivo), { force: true }).catch(() => {});
}
const CARPETA_OD = 'PERSONAL TRABAJADORES';
const CORREO_TALLER = 'talleresreyman@gmail.com';

const dir = () => path.resolve(config.mediosDir);
const ruta = rel => path.join(dir(), rel);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const limpio = s => String(s || '').replace(/[\\/:*?"<>|#%\r\n\t]/g, '').replace(/\s+/g, ' ').trim();
const fechaHora = d => {
  const f = new Date(d);
  return f.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric' }) + ' a las ' + f.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
};
const gestiona = u => tiene((u && u.permisos) || [], 'personal.gestionar');
const ipDe = req => String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60);

// ---------- Texto: un markdown muy sencillo (**negrita**, listas con "- " o "1.") ----------
export function aTextoPlano(md) {
  return String(md || '').replace(/\*\*(.+?)\*\*/g, '$1');
}
const escH = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function aHtml(md) {
  const lineas = String(md || '').split(/\r?\n/);
  let h = '', lista = '';
  const cerrar = () => { if (lista) { h += '</' + lista + '>'; lista = ''; } };
  const inl = s => escH(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  for (const l of lineas) {
    const ul = /^\s*[-•]\s+(.*)$/.exec(l), ol = /^\s*\d+[.)]\s+(.*)$/.exec(l);
    if (ul || ol) {
      const tipo = ul ? 'ul' : 'ol';
      if (lista !== tipo) { cerrar(); h += '<' + tipo + ' style="margin:6px 0 10px;padding-left:22px">'; lista = tipo; }
      h += '<li style="margin:4px 0">' + inl((ul || ol)[1]) + '</li>';
    } else if (!l.trim()) { cerrar(); }
    else { cerrar(); h += '<p style="margin:0 0 10px">' + inl(l) + '</p>'; }
  }
  cerrar();
  return h;
}
function correoHtml(tenant, titulo, cuerpoMd, pie) {
  const azul = ((tenant.config || {}).marca || {}).color || '#005898';
  return '<!doctype html><html><body style="margin:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif;color:#1F2732">' +
    '<div style="max-width:640px;margin:0 auto;padding:18px 12px">' +
    '<div style="background:' + azul + ';color:#fff;border-radius:12px 12px 0 0;padding:16px 20px;font-size:13px;letter-spacing:.3px">📱 ENVIADO DESDE LA APP ' + escH(String(tenant.nombre || 'Reyman').toUpperCase()) + '</div>' +
    '<div style="background:#fff;border-radius:0 0 12px 12px;padding:20px 22px;font-size:15px;line-height:1.5">' +
    '<h2 style="margin:0 0 14px;font-size:20px;color:' + azul + '">' + escH(titulo) + '</h2>' + aHtml(cuerpoMd) + '</div>' +
    '<div style="font-size:12px;color:#667;padding:12px 6px;line-height:1.5">' + escH(pie).replace(/\n/g, '<br>') + '</div></div></body></html>';
}
const pieCorreo = (tenant, extra) => 'Este mensaje se ha enviado desde la App ' + (tenant.nombre || 'Reyman') + ' (' + config.urlPublica.replace(/^https?:\/\//, '') + ').' +
  '\nLo tienes también dentro de la app, en la pestaña «Mi área».' + (extra ? '\n' + extra : '') + '\nNo hace falta que respondas a este correo.';

// ---------- Archivos ----------
async function guardarArchivo(rel, buf) {
  await fsp.mkdir(path.dirname(ruta(rel)), { recursive: true });
  await fsp.writeFile(ruta(rel), buf);
}
// Si el archivo ya no está en el VPS (p. ej. se perdió el volumen) se trae la copia de OneDrive a través de n8n
async function leerArchivo(tenant, rel, rutaOD) {
  const b = await fsp.readFile(ruta(rel)).catch(() => null);
  if (b) return b;
  const c = ((tenant && tenant.config) || {}).n8n || {};
  if (!rutaOD || !c.url) return null;
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-medio'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ ruta: rutaOD, taller: tenant.slug }), signal: AbortSignal.timeout(120000)
    });
    if (!r.ok || String(r.headers.get('content-type') || '').includes('json')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    await guardarArchivo(rel, buf).catch(() => {});
    return buf;
  } catch (e) { return null; }
}

// Convierte lo subido a PDF (las fotos de un papel se meten en una página A4)
export async function aPdf(buf, tipo) {
  if (tipo === 'application/pdf' || buf.slice(0, 5).toString() === '%PDF-') {
    const d = await PDFDocument.load(buf, { ignoreEncryption: true });
    if (!d.getPageCount()) throw new Error('El PDF no tiene páginas');
    return buf;
  }
  const d = await PDFDocument.create();
  const img = tipo === 'image/png' ? await d.embedPng(buf) : await d.embedJpg(buf);
  const W = 595.28, H = 841.89, m = 24;
  const k = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height);
  const p = d.addPage([W, H]);
  p.drawImage(img, { x: (W - img.width * k) / 2, y: (H - img.height * k) / 2, width: img.width * k, height: img.height * k });
  return Buffer.from(await d.save());
}

// pdf-lib con las fuentes estándar solo sabe escribir caracteres latinos (WinAnsi)
const ansi = s => String(s || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF€]/g, '').trim();

// Estampa la firma en el documento: pie en cada página y una hoja de firma al final
export async function estamparFirma(tenant, original, d, u, datos) {
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true });
  const fN = await pdf.embedFont(StandardFonts.Helvetica), fB = await pdf.embedFont(StandardFonts.HelveticaBold);
  const cuando = fechaHora(datos.cuando);
  const ref = 'Ref. ' + tenant.slug.toUpperCase() + '-' + d.id;
  const accion = d.firma_tipo === 'recibi' ? 'Recibido y firmado' : 'Firmado';
  const pie = ansi(accion + ' electrónicamente por ' + u.nombre + ' el ' + cuando + ' desde la App ' + tenant.nombre + ' · ' + ref + ' · hoja de firma al final');
  const pags = pdf.getPages(), total = pags.length;
  pags.forEach((p, i) => {
    const { width } = p.getSize();
    const t = pie + ' · pág. ' + (i + 1) + '/' + (total + 1);
    let size = 6.5; while (size > 4.5 && fN.widthOfTextAtSize(t, size) > width - 30) size -= 0.25;
    const w = fN.widthOfTextAtSize(t, size);
    p.drawRectangle({ x: (width - w) / 2 - 4, y: 6, width: w + 8, height: size + 5, color: rgb(1, 1, 1), opacity: 0.85 });
    p.drawText(t, { x: (width - w) / 2, y: 8.5, size, font: fN, color: rgb(0.1, 0.25, 0.5) });
  });

  // Hoja de firma
  const W = 595.28, H = 841.89, M = 56;
  const h = pdf.addPage([W, H]);
  const azul = rgb(0, 0.345, 0.596);
  let y = H - M;
  const linea = (txt, { f = fN, s = 10.5, c = rgb(0.13, 0.13, 0.13), dy = 15, x = M, ancho = W - 2 * M } = {}) => {
    const palabras = ansi(txt).split(' '); let l = '';
    for (const p of palabras) {
      const prueba = l ? l + ' ' + p : p;
      if (f.widthOfTextAtSize(prueba, s) > ancho && l) { h.drawText(l, { x, y, size: s, font: f, color: c }); y -= dy; l = p; } else l = prueba;
    }
    if (l) { h.drawText(l, { x, y, size: s, font: f, color: c }); y -= dy; }
  };
  linea('HOJA DE FIRMA ELECTRÓNICA', { f: fB, s: 17, c: azul, dy: 24 });
  linea('App ' + tenant.nombre, { s: 10, c: rgb(0.4, 0.4, 0.4), dy: 26 });
  const fila = (k, v) => { const y0 = y; h.drawText(ansi(k), { x: M, y, size: 9.5, font: fB, color: rgb(0.25, 0.25, 0.25) }); linea(v, { x: M + 150, ancho: W - 2 * M - 150, s: 10 }); if (y > y0 - 15) y = y0 - 15; y -= 3; };
  fila('Documento', d.titulo);
  fila('Categoría', (CATEGORIAS[d.categoria] || CATEGORIAS.otros).t);
  fila('Archivo', d.nombre_archivo || '-');
  fila('Páginas firmadas', String(total));
  fila('Trabajador', u.nombre + ' (usuario ' + u.usuario + ')');
  fila('Tipo de firma', FIRMAS[d.firma_tipo].t);
  fila('Fecha y hora', cuando + ' (hora de Madrid)');
  fila('Puesto a su disposición', fechaHora(d.created_at));
  fila('Abierto por el trabajador', d.visto_en ? fechaHora(d.visto_en) : '-');
  fila('Dirección IP', datos.ip || '-');
  fila('Dispositivo', datos.navegador || '-');
  fila('Referencia', ref);
  y -= 8;
  linea('Declaración aceptada por el trabajador:', { f: fB, s: 10.5, dy: 16 });
  linea('"' + FIRMAS[d.firma_tipo].texto + '"', { s: 11, dy: 22 });
  linea('Firma:', { f: fB, s: 10.5, dy: 8 });
  try {
    const png = await pdf.embedPng(Buffer.from(String(datos.firma).replace(/^data:image\/png;base64,/, ''), 'base64'));
    const k = Math.min(240 / png.width, 100 / png.height);
    y -= png.height * k;
    h.drawRectangle({ x: M - 4, y: y - 4, width: png.width * k + 8, height: png.height * k + 8, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 0.8 });
    h.drawImage(png, { x: M, y, width: png.width * k, height: png.height * k });
    y -= 24;
  } catch (e) { linea('[firma]'); }
  linea('Huella SHA-256 del documento original (antes de firmar):', { f: fB, s: 8.5, dy: 12 });
  linea(d.hash, { s: 8, c: rgb(0.35, 0.35, 0.35), dy: 18 });
  linea('Firma electrónica simple (art. 3 del Reglamento eIDAS 910/2014): el trabajador accede a la app con su usuario y su PIN personal, abre el documento, marca la declaración y firma con el dedo. La app guarda la firma, la fecha y hora, la IP, el dispositivo y la huella del documento. Cualquier cambio posterior en el documento cambia su huella. La huella del PDF firmado se conserva en la app.', { s: 8, c: rgb(0.4, 0.4, 0.4), dy: 11 });
  pdf.setTitle(ansi(d.titulo + ' (firmado)'));
  pdf.setAuthor(ansi(tenant.nombre));
  pdf.setModificationDate(new Date(datos.cuando));
  return Buffer.from(await pdf.save());
}

// ---------- Envío de comunicados ----------
async function usuariosActivos(tenantId) {
  return all('SELECT id, nombre, usuario, config FROM users WHERE tenant_id=$1 AND activo ORDER BY nombre', [tenantId]);
}

// Envía (app + aviso al móvil + correo) a los destinatarios que aún no lo han recibido
export async function enviarComunicado(tenant, c) {
  if (c.para_todos) {
    const us = await usuariosActivos(tenant.id);
    for (const u of us) await q('INSERT INTO comunicado_destinos(comunicado_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c.id, u.id]);
  }
  await q("UPDATE comunicados SET estado='enviado', enviado_en=COALESCE(enviado_en, now()) WHERE id=$1", [c.id]);
  const ds = await all(`SELECT d.*, u.nombre, u.config, p.titulo AS doc_titulo, p.firma_tipo FROM comunicado_destinos d JOIN users u ON u.id=d.user_id
    LEFT JOIN personal_docs p ON p.id=d.doc_id WHERE d.comunicado_id=$1`, [c.id]);
  const nuevos = ds.filter(d => !d.correo_en && !d.correo_error);
  // aviso al móvil (los que tienen notificaciones activadas)
  notificar(tenant, { userIds: nuevos.map(d => d.user_id) }, {
    titulo: (c.tipo === 'documento' ? '📄 ' : '📢 ') + c.titulo.slice(0, 70),
    cuerpo: c.tipo === 'documento' ? 'Tienes un documento nuevo en Mi área' + (nuevos.some(d => d.firma_tipo && d.firma_tipo !== 'no') ? ' para firmar' : '') : aTextoPlano(c.cuerpo).replace(/\s+/g, ' ').slice(0, 130),
    url: '/#/personal', tag: 'com-' + c.id
  }).catch(() => {});
  let enviados = 0, sinCorreo = 0, fallos = 0;
  if (!c.por_correo) return { enviados, sinCorreo, fallos, destinatarios: ds.length };
  // adjuntos: se nombran en el correo; las fotos y documentos van también adjuntos si no pesan demasiado
  const adjs = c.tipo === 'comunicado' ? await all('SELECT * FROM comunicado_adjuntos WHERE comunicado_id=$1 ORDER BY id', [c.id]) : [];
  const adjCorreo = [];
  const pequeños = adjs.filter(a => a.tipo !== 'video');
  if (pequeños.length && pequeños.reduce((t, a) => t + Number(a.bytes), 0) <= MAX_CORREO_ADJ) {
    for (const a of pequeños) { const b = await fsp.readFile(ruta(a.archivo)).catch(() => null); if (b) adjCorreo.push({ nombre: a.nombre, tipo: a.mime, datos: b }); }
  }
  for (const d of nuevos) {
    const email = String((d.config || {}).email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { sinCorreo++; await q("UPDATE comunicado_destinos SET correo_error='sin correo' WHERE comunicado_id=$1 AND user_id=$2", [c.id, d.user_id]); continue; }
    let cuerpo = c.cuerpo, extra = '';
    if (c.tipo === 'documento') {
      const firma = d.firma_tipo && d.firma_tipo !== 'no';
      cuerpo = 'Hola, ' + String(d.nombre || '').split(' ')[0] + ':\n\nTienes un documento nuevo en tu área personal de la app: **' + (d.doc_titulo || c.titulo) + '**.' +
        (c.cuerpo ? '\n\n' + c.cuerpo : '') +
        (firma ? '\n\nEste documento **hay que firmarlo**. Entra en la app, pestaña «Mi área», ábrelo, léelo y firma con el dedo. Recibirás la copia firmada en este correo.' : '\n\nLo puedes abrir y descargar cuando quieras en la app, pestaña «Mi área» → Mis documentos.');
      extra = 'Por confidencialidad, el documento no va adjunto: está guardado en tu área personal de la app.';
    }
    if (adjs.length) cuerpo += '\n\n📎 **' + (adjs.length === 1 ? 'Lleva un archivo' : 'Lleva ' + adjs.length + ' archivos') + '** (' + adjs.map(a => a.nombre).join(', ') + ').' +
      (adjCorreo.length === adjs.length ? ' Van adjuntos a este correo y también los tienes en la app, pestaña «Mi área».' : ' Ábrelos en la app, pestaña «Mi área»' + (adjCorreo.length ? ' (las fotos y documentos van también adjuntos a este correo).' : '.'));
    const r = await enviarCorreo(tenant, {
      para: email, asunto: '[App ' + tenant.nombre + '] ' + c.titulo, remitente: 'App ' + tenant.nombre,
      texto: aTextoPlano(cuerpo) + '\n\n--\n' + pieCorreo(tenant, extra), html: correoHtml(tenant, c.titulo, cuerpo, pieCorreo(tenant, extra)),
      ...(adjCorreo.length ? { adjuntos: adjCorreo } : {})
    }).catch(e => ({ ok: false, error: String(e) }));
    if (r.ok) { enviados++; await q('UPDATE comunicado_destinos SET correo_a=$1, correo_en=now(), correo_error=\'\' WHERE comunicado_id=$2 AND user_id=$3', [email, c.id, d.user_id]); }
    else { fallos++; await q('UPDATE comunicado_destinos SET correo_a=$1, correo_error=$2 WHERE comunicado_id=$3 AND user_id=$4', [email, String(r.error || 'error').slice(0, 200), c.id, d.user_id]); }
  }
  return { enviados, sinCorreo, fallos, destinatarios: ds.length };
}

// Cada minuto: comunicados programados cuya hora ya ha llegado
export async function enviarProgramados() {
  await limpiarAdjuntosHuerfanos().catch(() => {});
  const cs = await all("SELECT * FROM comunicados WHERE estado='programado' AND programado_para <= now() ORDER BY id LIMIT 5");
  for (const c of cs) {
    const t = await one('SELECT * FROM tenants WHERE id=$1', [c.tenant_id]);
    const r = await enviarComunicado(t, c);
    await auditar(c.tenant_id, null, 'comunicado_enviado', { id: Number(c.id), titulo: c.titulo, programado: true, ...r });
  }
  return cs.length;
}

// Copia firmada por correo al trabajador (con copia al taller)
async function enviarCopiaFirmada(tenant, u, d, pdf) {
  const email = String((u.config || {}).email || '').trim();
  const para = email || CORREO_TALLER;
  const cuerpo = 'Hola, ' + String(u.nombre || '').split(' ')[0] + ':\n\nTe enviamos la copia firmada de **' + d.titulo + '**, que has firmado hoy desde la app.\n\nLa tienes guardada también en tu área personal (pestaña «Mi área» → Mis documentos).';
  return enviarCorreo(tenant, {
    para, cc: email ? CORREO_TALLER : '', remitente: 'App ' + tenant.nombre,
    asunto: '[App ' + tenant.nombre + '] Documento firmado: ' + d.titulo,
    texto: aTextoPlano(cuerpo) + '\n\n--\n' + pieCorreo(tenant), html: correoHtml(tenant, 'Documento firmado', cuerpo, pieCorreo(tenant)),
    adjuntos: [{ nombre: limpio(d.titulo).slice(0, 80) + ' (firmado).pdf', tipo: 'application/pdf', datos: pdf }]
  }).catch(() => ({ ok: false }));
}

// ---------- Datos que se devuelven ----------
const docPublico = (d, gestion) => ({
  id: Number(d.id), user_id: d.user_id, titulo: d.titulo, categoria: d.categoria, nombre_archivo: d.nombre_archivo, bytes: Number(d.bytes),
  firma_tipo: d.firma_tipo, creado: d.created_at, visto: d.visto_en, firmado: d.firmado_en,
  enOneDrive: !!(d.firmado_en ? d.copiado_firmado_en : d.copiado_en),
  ...(gestion ? { hash: d.hash, hash_firmado: d.hash_firmado, quien: d.nombre || undefined } : {})
});

export function registrar(app) {
  const logueado = { preHandler: requiere() };
  const gest = { preHandler: requiere('personal.gestionar') };

  // Lo del propio trabajador: comunicados, documentos y lo pendiente de firmar
  app.get('/api/personal', logueado, async req => {
    const t = req.tenant.id, u = req.user.id;
    const cs = await all(`SELECT c.id, c.tipo, c.titulo, c.cuerpo, c.enviado_en, d.leido_en, d.doc_id, a.nombre AS autor
      FROM comunicado_destinos d JOIN comunicados c ON c.id=d.comunicado_id LEFT JOIN users a ON a.id=c.autor
      WHERE d.user_id=$1 AND c.tenant_id=$2 AND c.estado='enviado' ORDER BY c.enviado_en DESC, c.id DESC LIMIT 100`, [u, t]);
    const docs = await all('SELECT * FROM personal_docs WHERE tenant_id=$1 AND user_id=$2 AND borrado_en IS NULL ORDER BY created_at DESC', [t, u]);
    const acu = await one('SELECT id, version, created_at FROM acuerdos_uso WHERE tenant_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1', [t, u]);
    const adjs = await adjuntosDe(cs.map(c => c.id));
    return {
      ok: true, gestiona: gestiona(req.user), categorias: CATEGORIAS, firmas: FIRMAS,
      comunicados: cs.map(c => ({ id: Number(c.id), tipo: c.tipo, titulo: c.titulo, cuerpo: c.cuerpo, enviado: c.enviado_en, leido: c.leido_en, doc_id: c.doc_id ? Number(c.doc_id) : null, autor: c.autor || '', adjuntos: adjs[String(c.id)] || [] })),
      documentos: docs.map(d => docPublico(d)),
      acuerdo: acu ? { cuando: acu.created_at, vigente: acu.version === VERSION_ACUERDO } : null,
      email: (req.user.config || {}).email || ''
    };
  });
  app.get('/api/personal/resumen', logueado, async req => {
    const r = await one(`SELECT
      (SELECT count(*) FROM comunicado_destinos d JOIN comunicados c ON c.id=d.comunicado_id WHERE d.user_id=$1 AND c.tenant_id=$2 AND c.estado='enviado' AND d.leido_en IS NULL)::int AS sin_leer,
      (SELECT count(*) FROM personal_docs WHERE tenant_id=$2 AND user_id=$1 AND borrado_en IS NULL AND firma_tipo<>'no' AND firmado_en IS NULL)::int AS por_firmar`, [req.user.id, req.tenant.id]);
    return { ok: true, ...r };
  });
  app.post('/api/personal/comunicados/:id/leido', logueado, async req => {
    await q(`UPDATE comunicado_destinos d SET leido_en=now() FROM comunicados c WHERE c.id=d.comunicado_id AND c.tenant_id=$1 AND d.comunicado_id=$2 AND d.user_id=$3 AND d.leido_en IS NULL`, [req.tenant.id, req.params.id, req.user.id]);
    return { ok: true };
  });

  // Abrir / descargar un documento (el dueño, o quien gestiona). ?firmado=1 la versión firmada; ?descargar=1 para guardarlo
  app.get('/api/personal/docs/:id/archivo', logueado, async (req, reply) => {
    const d = await one('SELECT * FROM personal_docs WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    const propio = d && d.user_id === req.user.id;
    if (!d || (!propio && !gestiona(req.user))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const qy = req.query || {};
    const firmado = d.archivo_firmado && qy.original !== '1';
    const buf = await leerArchivo(req.tenant, firmado ? d.archivo_firmado : d.archivo, firmado ? d.ruta_onedrive_firmado : d.ruta_onedrive);
    if (!buf) return reply.code(503).send({ ok: false, error: 'No se ha podido abrir el documento. Prueba en un momento.' });
    if (propio && !d.visto_en) await q('UPDATE personal_docs SET visto_en=now() WHERE id=$1', [d.id]);
    const nombre = limpio(d.titulo).slice(0, 90) + (firmado ? ' (firmado)' : '') + '.pdf';
    return reply.header('Content-Type', 'application/pdf').header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', (qy.descargar ? 'attachment' : 'inline') + '; filename="' + nombre.replace(/[^\x20-\x7E]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(nombre)).send(buf);
  });

  // Firmar un documento propio
  app.post('/api/personal/docs/:id/firmar', logueado, async (req, reply) => {
    const d = await one('SELECT * FROM personal_docs WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND borrado_en IS NULL', [req.params.id, req.tenant.id, req.user.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (d.firma_tipo === 'no') return reply.code(400).send({ ok: false, error: 'Este documento no hay que firmarlo' });
    if (d.firmado_en) return { ok: true, yaFirmado: true };
    if (!d.visto_en) return reply.code(400).send({ ok: false, error: 'Abre y lee el documento antes de firmarlo' });
    const b = req.body || {};
    if (!b.acepto) return reply.code(400).send({ ok: false, error: 'Marca la casilla de aceptación' });
    const firma = String(b.firma || '');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(firma) || firma.length < 800 || firma.length > 400000) return reply.code(400).send({ ok: false, error: 'Firma con el dedo en el recuadro' });
    const original = await leerArchivo(req.tenant, d.archivo, d.ruta_onedrive);
    if (!original) return reply.code(503).send({ ok: false, error: 'No se ha podido abrir el documento. Prueba en un momento.' });
    if (sha(original) !== d.hash) return reply.code(409).send({ ok: false, error: 'El documento no coincide con el original. Avisa a administración.' });
    const datos = { cuando: new Date(), ip: ipDe(req), navegador: String(req.headers['user-agent'] || '').slice(0, 200), firma };
    let pdf;
    try { pdf = await estamparFirma(req.tenant, original, d, req.user, datos); }
    catch (e) { req.log.error(e, 'firma'); return reply.code(500).send({ ok: false, error: 'No se ha podido firmar este PDF. Avisa a administración.' }); }
    const rel = d.archivo.replace(/\.pdf$/, '') + '_firmado.pdf';
    await guardarArchivo(rel, pdf);
    const r = await one(`UPDATE personal_docs SET firmado_en=$1, firma=$2, firma_ip=$3, firma_navegador=$4, archivo_firmado=$5, hash_firmado=$6
      WHERE id=$7 AND firmado_en IS NULL RETURNING *`, [datos.cuando, firma, datos.ip, datos.navegador, rel, sha(pdf), d.id]);
    if (!r) return { ok: true, yaFirmado: true };
    await auditar(req.tenant.id, req.user.id, 'documento_firmado', { id: Number(d.id), titulo: d.titulo, tipo: d.firma_tipo, hash: r.hash_firmado });
    // el comunicado del documento queda leído
    await q('UPDATE comunicado_destinos SET leido_en=COALESCE(leido_en, now()) WHERE doc_id=$1', [d.id]);
    const env = await enviarCopiaFirmada(req.tenant, req.user, d, pdf);
    notificar(req.tenant, { permiso: 'personal.gestionar' }, { titulo: '✍️ ' + req.user.nombre + ' ha firmado', cuerpo: d.titulo.slice(0, 120), url: '/#/personal', tag: 'firma-' + d.id }).catch(() => {});
    return { ok: true, enviado: !!env.ok, email: (req.user.config || {}).email || '' };
  });

  // ---------- Gestión (administración / oficina) ----------
  app.get('/api/personal/gestion', gest, async req => {
    const t = req.tenant.id;
    const us = await usuariosActivos(t);
    const cs = await all(`SELECT c.*, a.nombre AS autor_nombre,
        (SELECT count(*) FROM comunicado_destinos d WHERE d.comunicado_id=c.id)::int AS total,
        (SELECT count(*) FROM comunicado_destinos d WHERE d.comunicado_id=c.id AND d.leido_en IS NOT NULL)::int AS leidos
      FROM comunicados c LEFT JOIN users a ON a.id=c.autor WHERE c.tenant_id=$1 ORDER BY COALESCE(c.enviado_en, c.programado_para, c.created_at) DESC LIMIT 60`, [t]);
    const ds = await all(`SELECT d.comunicado_id, d.user_id, d.leido_en, d.correo_a, d.correo_en, d.correo_error, u.nombre FROM comunicado_destinos d JOIN users u ON u.id=d.user_id
      WHERE d.comunicado_id = ANY($1) ORDER BY u.nombre`, [cs.map(c => c.id)]);
    const docs = await all(`SELECT p.*, u.nombre FROM personal_docs p JOIN users u ON u.id=p.user_id WHERE p.tenant_id=$1 AND p.borrado_en IS NULL ORDER BY p.created_at DESC LIMIT 300`, [t]);
    const acu = await all('SELECT DISTINCT ON (user_id) user_id, version, created_at FROM acuerdos_uso WHERE tenant_id=$1 ORDER BY user_id, id DESC', [t]);
    const adjs = await adjuntosDe(cs.map(c => c.id));
    return {
      ok: true, categorias: CATEGORIAS, firmas: FIRMAS,
      usuarios: us.map(u => ({ id: u.id, nombre: u.nombre, email: (u.config || {}).email || '', acuerdo: (acu.find(a => a.user_id === u.id) || {}).created_at || null })),
      comunicados: cs.map(c => ({
        id: Number(c.id), tipo: c.tipo, titulo: c.titulo, cuerpo: c.cuerpo, estado: c.estado, programado: c.programado_para, enviado: c.enviado_en, para_todos: c.para_todos,
        por_correo: c.por_correo, autor: c.autor_nombre || 'Administración', total: c.total, leidos: c.leidos, adjuntos: adjs[String(c.id)] || [],
        destinos: ds.filter(d => String(d.comunicado_id) === String(c.id)).map(d => ({ nombre: d.nombre, leido: d.leido_en, correo: d.correo_en ? d.correo_a : '', error: d.correo_error }))
      })),
      documentos: docs.map(d => docPublico(d, true))
    };
  });

  // Adjuntos: se suben uno a uno mientras se escribe el comunicado (binario directo) y se enlazan al enviarlo
  app.addContentTypeParser('application/octet-stream', (req, payload, done) => done(null, payload));
  app.post('/api/personal/adjuntos', { preHandler: requiere('personal.gestionar'), bodyLimit: MAX_ADJ.video + 1024 }, async (req, reply) => {
    const qy = req.query || {};
    const nombre = limpio(qy.nombre).slice(0, 120) || 'archivo';
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const mime = String(ct === 'application/octet-stream' ? qy.mime || ct : ct).toLowerCase().slice(0, 100);
    const tipo = tipoAdj(mime, nombre);
    if (!tipo) return reply.code(415).send({ ok: false, error: 'Ese tipo de archivo no se puede adjuntar' });
    if (typeof req.body?.pipe !== 'function') return reply.code(400).send({ ok: false, error: 'No ha llegado el archivo' });
    const pend = await one('SELECT count(*)::int n FROM comunicado_adjuntos WHERE tenant_id=$1 AND subido_por=$2 AND comunicado_id IS NULL', [req.tenant.id, req.user.id]);
    if (pend.n >= 30) return reply.code(400).send({ ok: false, error: 'Demasiados archivos pendientes de enviar' });
    const a = await one('INSERT INTO comunicado_adjuntos(tenant_id,tipo,nombre,mime,subido_por) VALUES ($1,$2,$3,$4,$5) RETURNING *', [req.tenant.id, tipo, nombre, mime, req.user.id]);
    const ext = (/\.([a-z0-9]{1,5})$/i.exec(nombre) || [, tipo === 'foto' ? 'jpg' : tipo === 'video' ? 'mp4' : 'bin'])[1].toLowerCase();
    const rel = path.join('comunicados', String(req.tenant.id), new Date().toISOString().slice(0, 7), a.id + '.' + ext);
    try {
      const bytes = await guardarFlujo(req.body, ruta(rel), MAX_ADJ[tipo]);
      if (!bytes) throw new Error('vacio');
      await q('UPDATE comunicado_adjuntos SET archivo=$1, bytes=$2 WHERE id=$3', [rel, bytes, a.id]);
      return { ok: true, adjunto: adjPublico({ ...a, bytes }) };
    } catch (e) {
      await q('DELETE FROM comunicado_adjuntos WHERE id=$1', [a.id]); await fsp.rm(ruta(rel), { force: true }).catch(() => {});
      if (e.message === 'demasiado_grande') return reply.code(413).send({ ok: false, error: 'Demasiado grande (máx. ' + Math.round(MAX_ADJ[tipo] / 1048576) + ' MB)' });
      if (e.message === 'vacio') return reply.code(400).send({ ok: false, error: 'El archivo está vacío' });
      throw e;
    }
  });
  // Quitar un adjunto antes de enviar el comunicado
  app.delete('/api/personal/adjuntos/:id', gest, async (req, reply) => {
    const a = await one('DELETE FROM comunicado_adjuntos WHERE id=$1 AND tenant_id=$2 AND comunicado_id IS NULL RETURNING archivo', [req.params.id, req.tenant.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'Ya no se puede quitar' });
    if (a.archivo) await fsp.rm(ruta(a.archivo), { force: true }).catch(() => {});
    return { ok: true };
  });
  // Ver / descargar un adjunto: quien recibió el comunicado o quien gestiona (?descargar=1 para guardarlo)
  app.get('/api/personal/adjuntos/:id', logueado, async (req, reply) => {
    const a = await one('SELECT * FROM comunicado_adjuntos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!a || !a.archivo) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (!gestiona(req.user) && !(a.comunicado_id && await one(`SELECT 1 FROM comunicado_destinos d JOIN comunicados c ON c.id=d.comunicado_id WHERE d.comunicado_id=$1 AND d.user_id=$2 AND c.estado='enviado'`, [a.comunicado_id, req.user.id])))
      return reply.code(404).send({ ok: false, error: 'No existe' });
    // Solo se abre dentro de la app lo que no puede llevar código (foto, vídeo, PDF, texto); lo demás (SVG, HTML…) se descarga
    const seguro = /^(image\/(jpeg|png|gif|webp|heic|heif|avif)|video\/[a-z0-9.+-]+|application\/pdf|text\/plain|text\/csv)$/.test(String(a.mime || ''));
    reply.header('Content-Disposition', ((req.query || {}).descargar || !seguro ? 'attachment' : 'inline') + '; filename="' + a.nombre.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '') + '"; filename*=UTF-8\'\'' + encodeURIComponent(a.nombre));
    return servirArchivo(reply, a.archivo, seguro ? a.mime : 'application/octet-stream', req);
  });

  // Nuevo comunicado: a todos o a algunos, ahora o programado
  app.post('/api/personal/comunicados', gest, async (req, reply) => {
    const b = req.body || {};
    const titulo = String(b.titulo || '').trim().slice(0, 150), cuerpo = String(b.cuerpo || '').trim().slice(0, 20000);
    if (!titulo || !cuerpo) return reply.code(400).send({ ok: false, error: 'Escribe el título y el texto' });
    const todos = b.destinos === 'todos';
    let ids = [];
    if (!todos) {
      const validos = new Set((await usuariosActivos(req.tenant.id)).map(u => u.id));
      ids = [...new Set((Array.isArray(b.destinos) ? b.destinos : []).map(Number))].filter(i => validos.has(i));
      if (!ids.length) return reply.code(400).send({ ok: false, error: 'Elige a quién se envía' });
    }
    let prog = null;
    if (b.programado) { prog = new Date(b.programado); if (isNaN(prog)) return reply.code(400).send({ ok: false, error: 'La fecha de envío no es válida' }); if (prog <= new Date()) prog = null; }
    const c = await one(`INSERT INTO comunicados(tenant_id,tipo,titulo,cuerpo,autor,para_todos,por_correo,estado,programado_para) VALUES ($1,'comunicado',$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.tenant.id, titulo, cuerpo, req.user.id, todos, b.correo !== false, prog ? 'programado' : 'enviado', prog]);
    for (const i of ids) await q('INSERT INTO comunicado_destinos(comunicado_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c.id, i]);
    const adj = [...new Set((Array.isArray(b.adjuntos) ? b.adjuntos : []).map(Number).filter(Boolean))].slice(0, MAX_ADJ_N);
    const nAdj = adj.length ? (await all('UPDATE comunicado_adjuntos SET comunicado_id=$1 WHERE tenant_id=$2 AND comunicado_id IS NULL AND id = ANY($3::bigint[]) RETURNING id', [c.id, req.tenant.id, adj])).length : 0;
    await auditar(req.tenant.id, req.user.id, 'comunicado_creado', { id: Number(c.id), titulo, destinos: todos ? 'todos' : ids.length, programado: prog, adjuntos: nAdj });
    if (prog) return { ok: true, id: Number(c.id), programado: prog };
    const r = await enviarComunicado(req.tenant, c);
    return { ok: true, id: Number(c.id), ...r };
  });
  // Enviar ya uno programado / reenviar el correo a quien falló
  app.post('/api/personal/comunicados/:id/enviar', gest, async (req, reply) => {
    const c = await one('SELECT * FROM comunicados WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!c) return reply.code(404).send({ ok: false, error: 'No existe' });
    await q("UPDATE comunicado_destinos SET correo_error='' WHERE comunicado_id=$1 AND correo_en IS NULL", [c.id]);
    const r = await enviarComunicado(req.tenant, c);
    await auditar(req.tenant.id, req.user.id, 'comunicado_enviado', { id: Number(c.id), titulo: c.titulo, ...r });
    return { ok: true, ...r };
  });
  app.delete('/api/personal/comunicados/:id', gest, async (req, reply) => {
    const archivos = await all("SELECT a.archivo FROM comunicado_adjuntos a JOIN comunicados c ON c.id=a.comunicado_id WHERE c.id=$1 AND c.tenant_id=$2 AND c.estado='programado'", [req.params.id, req.tenant.id]);
    const c = await one("DELETE FROM comunicados WHERE id=$1 AND tenant_id=$2 AND estado='programado' RETURNING titulo", [req.params.id, req.tenant.id]);
    if (c) for (const a of archivos) if (a.archivo) await fsp.rm(ruta(a.archivo), { force: true }).catch(() => {});
    if (!c) return reply.code(400).send({ ok: false, error: 'Solo se pueden borrar los programados que aún no han salido' });
    await auditar(req.tenant.id, req.user.id, 'comunicado_borrado', { titulo: c.titulo });
    return { ok: true };
  });

  // Subir un documento a uno o varios trabajadores (cada uno recibe su copia; si es para firmar, cada uno firma la suya)
  app.post('/api/personal/docs', { preHandler: requiere('personal.gestionar'), bodyLimit: Math.ceil(MAX_DOC * 1.4) + 100000 }, async (req, reply) => {
    const b = req.body || {};
    const titulo = String(b.titulo || '').trim().slice(0, 150);
    if (!titulo) return reply.code(400).send({ ok: false, error: 'Pon un título al documento' });
    const categoria = CATEGORIAS[b.categoria] ? b.categoria : 'otros';
    const firma_tipo = FIRMAS[b.firma] ? b.firma : 'no';
    const validos = new Map((await usuariosActivos(req.tenant.id)).map(u => [u.id, u]));
    const ids = [...new Set((Array.isArray(b.usuarios) ? b.usuarios : []).map(Number))].filter(i => validos.has(i));
    if (!ids.length) return reply.code(400).send({ ok: false, error: 'Elige a quién va el documento' });
    const tipo = String(b.tipo || '').toLowerCase();
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(tipo)) return reply.code(400).send({ ok: false, error: 'Sube un PDF (o una foto JPG/PNG del papel)' });
    const crudo = Buffer.from(String(b.base64 || '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!crudo.length) return reply.code(400).send({ ok: false, error: 'Falta el archivo' });
    if (crudo.length > MAX_DOC) return reply.code(413).send({ ok: false, error: 'El archivo es demasiado grande (máximo 12 MB)' });
    let pdf;
    try { pdf = await aPdf(crudo, tipo); } catch (e) { return reply.code(400).send({ ok: false, error: 'No se puede leer el archivo. ¿Es un PDF válido?' }); }
    const hash = sha(pdf), nombreArch = limpio(b.nombre || titulo).slice(0, 120);
    const mensaje = String(b.mensaje || '').trim().slice(0, 2000);
    const c = await one(`INSERT INTO comunicados(tenant_id,tipo,titulo,cuerpo,autor,para_todos,por_correo,estado,enviado_en) VALUES ($1,'documento',$2,$3,$4,false,$5,'enviado',now()) RETURNING *`,
      [req.tenant.id, titulo, mensaje, req.user.id, b.correo !== false]);
    const docs = [];
    for (const i of ids) {
      const token = crypto.randomBytes(6).toString('hex');
      const rel = 'personal/' + req.tenant.id + '/' + i + '/' + new Date().toISOString().slice(0, 10) + '_' + token + '.pdf';
      await guardarArchivo(rel, pdf);
      const d = await one(`INSERT INTO personal_docs(tenant_id,user_id,titulo,categoria,nombre_archivo,archivo,bytes,hash,firma_tipo,subido_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [req.tenant.id, i, titulo, categoria, nombreArch, rel, pdf.length, hash, firma_tipo, req.user.id]);
      await q('INSERT INTO comunicado_destinos(comunicado_id,user_id,doc_id) VALUES ($1,$2,$3)', [c.id, i, d.id]);
      docs.push(Number(d.id));
    }
    await auditar(req.tenant.id, req.user.id, 'documento_subido', { titulo, categoria, firma: firma_tipo, para: ids.map(i => validos.get(i).nombre), hash });
    const r = await enviarComunicado(req.tenant, c);
    return { ok: true, docs, ...r };
  });
  app.delete('/api/personal/docs/:id', gest, async (req, reply) => {
    const d = await one('UPDATE personal_docs SET borrado_en=now(), borrado_por=$1 WHERE id=$2 AND tenant_id=$3 AND borrado_en IS NULL RETURNING *', [req.user.id, req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    // del VPS se quita; la copia de OneDrive se conserva (si ya se hizo)
    if (d.copiado_en) await fsp.rm(ruta(d.archivo), { force: true }).catch(() => {});
    if (d.copiado_firmado_en && d.archivo_firmado) await fsp.rm(ruta(d.archivo_firmado), { force: true }).catch(() => {});
    await auditar(req.tenant.id, req.user.id, 'documento_borrado', { id: Number(d.id), titulo: d.titulo, firmado: !!d.firmado_en });
    return { ok: true };
  });
  // Recordar a quien tiene un documento pendiente de firmar
  app.post('/api/personal/docs/:id/recordar', gest, async (req, reply) => {
    const d = await one(`SELECT p.*, u.nombre, u.config FROM personal_docs p JOIN users u ON u.id=p.user_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.borrado_en IS NULL`, [req.params.id, req.tenant.id]);
    if (!d || d.firma_tipo === 'no' || d.firmado_en) return reply.code(400).send({ ok: false, error: 'No está pendiente de firma' });
    const n = await notificar(req.tenant, { userIds: [d.user_id] }, { titulo: '✍️ Tienes un documento por firmar', cuerpo: d.titulo.slice(0, 120), url: '/#/personal', tag: 'firma-' + d.id }).catch(() => 0);
    let correo = false;
    const email = String((d.config || {}).email || '').trim();
    if (email) {
      const cuerpo = 'Hola, ' + String(d.nombre || '').split(' ')[0] + ':\n\nTe recordamos que tienes pendiente de firmar **' + d.titulo + '** en tu área personal de la app (pestaña «Mi área»).';
      const r = await enviarCorreo(req.tenant, { para: email, remitente: 'App ' + req.tenant.nombre, asunto: '[App ' + req.tenant.nombre + '] Recordatorio: ' + d.titulo, texto: aTextoPlano(cuerpo) + '\n\n--\n' + pieCorreo(req.tenant), html: correoHtml(req.tenant, 'Documento pendiente de firma', cuerpo, pieCorreo(req.tenant)) }).catch(() => ({ ok: false }));
      correo = !!r.ok;
    }
    await auditar(req.tenant.id, req.user.id, 'documento_recordado', { id: Number(d.id), quien: d.nombre });
    return { ok: true, push: n, correo };
  });

  // ---------- Para n8n: copia a OneDrive ----------
  app.get('/api/ingest/personal/pendientes', { preHandler: requiereApiKey }, async req => {
    const ds = await all(`SELECT p.*, u.nombre FROM personal_docs p JOIN users u ON u.id=p.user_id WHERE p.tenant_id=$1 AND p.borrado_en IS NULL
      AND (p.copiado_en IS NULL OR (p.firmado_en IS NOT NULL AND p.copiado_firmado_en IS NULL)) ORDER BY p.id LIMIT 200`, [req.tenant.id]);
    const out = [];
    for (const d of ds) {
      const f = new Date(d.created_at).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
      const base = CARPETA_OD + '/' + (limpio(d.nombre) || 'usuario ' + d.user_id) + '/' + limpio((CATEGORIAS[d.categoria] || CATEGORIAS.otros).t) + '/' + f + ' ' + limpio(d.titulo).slice(0, 80) + ' (' + d.id + ')';
      if (!d.copiado_en) out.push({ id: Number(d.id), version: 'original', ruta: base + '.pdf' });
      if (d.firmado_en && !d.copiado_firmado_en) out.push({ id: Number(d.id), version: 'firmado', ruta: base + ' FIRMADO.pdf' });
    }
    return { ok: true, documentos: out };
  });
  app.get('/api/ingest/personal/:id/archivo', { preHandler: requiereApiKey }, async (req, reply) => {
    const d = await one('SELECT * FROM personal_docs WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    const firmado = (req.query || {}).version === 'firmado';
    if (firmado && !d.archivo_firmado) return reply.code(404).send({ ok: false, error: 'No está firmado' });
    const buf = await fsp.readFile(ruta(firmado ? d.archivo_firmado : d.archivo)).catch(() => null);
    if (!buf) return reply.code(404).send({ ok: false, error: 'Archivo no disponible' });
    return reply.header('Content-Type', 'application/pdf').send(buf);
  });
  app.post('/api/ingest/personal/:id/copiado', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body || {};
    const rutaOD = String(b.ruta || '').slice(0, 400);
    if (!rutaOD.startsWith(CARPETA_OD + '/')) return reply.code(400).send({ ok: false, error: 'Ruta no válida' });
    const r = b.version === 'firmado'
      ? await one('UPDATE personal_docs SET copiado_firmado_en=now(), ruta_onedrive_firmado=$1 WHERE id=$2 AND tenant_id=$3 RETURNING id', [rutaOD, req.params.id, req.tenant.id])
      : await one('UPDATE personal_docs SET copiado_en=now(), ruta_onedrive=$1 WHERE id=$2 AND tenant_id=$3 RETURNING id', [rutaOD, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    return { ok: true };
  });
}
