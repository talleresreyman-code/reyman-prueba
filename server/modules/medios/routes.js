// Fotos y vídeos de las OT: se suben desde la ficha del coche, se guardan en el disco del VPS
// (las fotos ya llegan reducidas del móvil; los vídeos se comprimen aquí con ffmpeg a 720p) solo hasta que n8n
// los copia a OneDrive esa noche; después en el VPS queda solo la miniatura y el original se trae de OneDrive al abrirlo,
// se pueden enviar al cliente con un enlace y marcar para el presupuesto. Cada noche n8n copia a OneDrive.
import { normTel, recordarTel, emailValido } from '../taller/telefonos.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { one, q, all } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { dataset } from '../taller/routes.js';

export const modulo = { id: 'medios', titulo: 'Fotos', icono: 'file', orden: 99, menu: false, permisos: ['taller.fotos'] };

const MAX_FOTO = 25 * 1024 * 1024;
const MAX_VIDEO = 250 * 1024 * 1024;   // el original; después se comprime
const MAX_SEG = 65;                      // 1 minuto (con margen)
const CONSERVAR_DIAS = 730;              // 2 años
const MIME_FOTO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heic' };
const MIME_VIDEO = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'video/x-matroska': 'mkv' };

const dir = () => path.resolve(config.mediosDir);
const ruta = rel => path.join(dir(), rel);

// Usuario de prueba: borra todas sus fotos y vídeos (del VPS; si ya se copiaron a OneDrive, esa copia queda)
export async function borrarDeUsuario(tenantId, userId, actorId) {
  const ms = await all('UPDATE ot_medios SET borrado_en=now(), borrado_por=$1 WHERE tenant_id=$2 AND subido_por=$3 AND borrado_en IS NULL RETURNING *', [actorId, tenantId, userId]);
  for (const m of ms) for (const f of [m.archivo, m.miniatura]) if (f) await fsp.rm(ruta(f), { force: true }).catch(() => {});
  return { n: ms.length, onedrive: ms.filter(m => m.ruta_onedrive).map(m => m.ruta_onedrive) };
}
const ahoraMes = () => new Date().toISOString().slice(0, 7);

// ffmpeg / ffprobe (si no están, las fotos se guardan igual sin miniatura propia)
function ejecutar(cmd, args, timeoutMs = 10 * 60000) {
  return new Promise(resolve => {
    let err = '', out = '';
    let p;
    try { p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return resolve({ ok: false, err: String(e) }); }
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} }, timeoutMs);
    p.stdout.on('data', d => { out += d; if (out.length > 1e5) out = out.slice(-1e5); });
    p.stderr.on('data', d => { err += d; if (err.length > 1e4) err = err.slice(-1e4); });
    p.on('error', e => { clearTimeout(t); resolve({ ok: false, err: String(e) }); });
    p.on('close', c => { clearTimeout(t); resolve({ ok: c === 0, out, err }); });
  });
}
async function duracion(f) {
  const r = await ejecutar('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f], 60000);
  const d = Number(String(r.out || '').trim());
  return r.ok && isFinite(d) ? d : null;
}

// Guarda el cuerpo de la petición (flujo) en un archivo, cortando si pasa del límite
export async function guardarFlujo(flujo, destino, max) {
  let n = 0;
  const contador = new Transform({ transform(trozo, enc, cb) { n += trozo.length; if (n > max) return cb(new Error('demasiado_grande')); cb(null, trozo); } });
  await fsp.mkdir(path.dirname(destino), { recursive: true });
  try { await pipeline(flujo, contador, fs.createWriteStream(destino)); }
  catch (e) { await fsp.rm(destino, { force: true }); throw e; }
  return n;
}

// Vídeo: se comprime a 720p (H.264 + AAC) y se saca un fotograma para la miniatura
async function procesarVideo(id, original, baseRel) {
  const final = baseRel + '.mp4', mini = baseRel + '_m.jpg';
  const r = await ejecutar('ffmpeg', ['-y', '-v', 'error', '-i', original, '-t', String(MAX_SEG), '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', ruta(final)]);
  if (!r.ok) {
    // si no se puede comprimir, se guarda el original tal cual
    const ext = path.extname(original);
    const tal = baseRel + ext;
    await fsp.rename(original, ruta(tal)).catch(() => {});
    const st = await fsp.stat(ruta(tal)).catch(() => null);
    await q("UPDATE ot_medios SET estado=$1, archivo=$2, bytes=$3 WHERE id=$4", [st ? 'listo' : 'error', st ? tal : '', st ? st.size : 0, id]);
    return;
  }
  await fsp.rm(original, { force: true });
  await ejecutar('ffmpeg', ['-y', '-v', 'error', '-ss', '1', '-i', ruta(final), '-frames:v', '1', '-vf', "scale='min(480,iw)':-2", ruta(mini)], 60000);
  const st = await fsp.stat(ruta(final));
  const tieneMini = await fsp.stat(ruta(mini)).then(() => true, () => false);
  await q("UPDATE ot_medios SET estado='listo', archivo=$1, miniatura=$2, mime='video/mp4', bytes=$3, duracion=$4 WHERE id=$5",
    [final, tieneMini ? mini : '', st.size, await duracion(ruta(final)), id]);
}

export async function miniFoto(origRel, baseRel) {
  const mini = baseRel + '_m.jpg';
  const r = await ejecutar('ffmpeg', ['-y', '-v', 'error', '-i', ruta(origRel), '-vf', "scale='min(480,iw)':-2", '-q:v', '5', ruta(mini)], 60000);
  return r.ok ? mini : '';
}

const MOMENTOS = ['recepcion', 'diagnostico', 'final'];
const fila = (m, req) => ({
  id: Number(m.id), ot: m.ot_id, tipo: m.tipo, estado: m.estado, nota: m.nota, presupuesto: m.en_presupuesto, momento: m.momento || '',
  bytes: Number(m.bytes), duracion: m.duracion == null ? null : Number(m.duracion), quien: m.quien || '', cuando: m.created_at,
  enviado: m.enviado_en, url: '/api/medios/' + m.id + '/archivo', mini: m.miniatura ? '/api/medios/' + m.id + '/mini' : null,
  enlace: config.urlPublica + '/m/' + m.token,
  borrable: !!req && (tiene(req.user.permisos, 'taller.fotos_borrar') || (m.subido_por === req.user.id && Date.now() - new Date(m.created_at) < 24 * 3600e3))
});

// Número de fotos por OT (para la lista de coches)
export async function contarPorOT(tenantId) {
  const r = await all("SELECT ot_id, count(*)::int AS n FROM ot_medios WHERE tenant_id=$1 AND borrado_en IS NULL GROUP BY ot_id", [tenantId]);
  return Object.fromEntries(r.map(x => [x.ot_id, x.n]));
}

async function datosOT(tenantId, otId) {
  const ots = await dataset(tenantId, 'ots_abiertas');
  return ((ots && ots.filas) || []).find(o => String(o.idOT) === String(otId)) || null;
}

// El archivo original solo se queda en el VPS hasta que se copia a OneDrive (esa misma noche).
// Si después alguien lo abre, se trae de OneDrive a través de n8n y se guarda hasta la noche siguiente.
const trayendo = new Map();
export async function asegurarLocal(tenant, m) {
  if (!m.archivo) return false;
  if (await fsp.stat(ruta(m.archivo)).then(() => true, () => false)) return true;
  if (!m.ruta_onedrive) return false;
  if (trayendo.has(m.id)) return trayendo.get(m.id);
  const p = (async () => {
    const c = ((tenant && tenant.config) || {}).n8n || {};
    if (!c.url) return false;
    try {
      const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-medio'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
        body: JSON.stringify({ ruta: m.ruta_onedrive, taller: tenant.slug }), signal: AbortSignal.timeout(5 * 60000)
      });
      if (!r.ok || !r.body || String(r.headers.get('content-type') || '').includes('json')) return false;
      const tmp = ruta(m.archivo) + '.parte';
      await guardarFlujo(r.body, tmp, MAX_VIDEO);
      await fsp.rename(tmp, ruta(m.archivo));
      return true;
    } catch (e) { return false; }
  })();
  trayendo.set(m.id, p);
  try { return await p; } finally { trayendo.delete(m.id); }
}
const tenantDe = id => one('SELECT * FROM tenants WHERE id=$1', [id]);

// Imagen de una foto para meterla en un PDF (informe para el cliente): el original si es JPG/PNG (se trae de OneDrive si hace falta);
// si no se puede, la miniatura (JPG). Devuelve la ruta en disco o null.
export async function imagenParaPdf(tenant, m) {
  if (!m || m.tipo !== 'foto') return null;
  if (/^image\/(jpeg|png)$/.test(m.mime || 'image/jpeg') && await asegurarLocal(tenant, m)) return ruta(m.archivo);
  if (m.miniatura && await fsp.stat(ruta(m.miniatura)).then(() => true, () => false)) return ruta(m.miniatura);
  return null;
}

export async function servirArchivo(reply, rel, mime, req) {
  const f = ruta(rel);
  const st = await fsp.stat(f).catch(() => null);
  if (!st) return reply.code(404).send({ ok: false, error: 'Archivo no encontrado' });
  reply.header('Content-Type', mime || 'application/octet-stream').header('Cache-Control', 'private, max-age=86400').header('Accept-Ranges', 'bytes');
  // Rango (para que el vídeo se pueda adelantar en el móvil)
  const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (rg && (rg[1] || rg[2])) {
    let a = rg[1] ? Number(rg[1]) : st.size - Number(rg[2]), b = rg[1] && rg[2] ? Number(rg[2]) : st.size - 1;
    if (a > b || a >= st.size) return reply.code(416).header('Content-Range', 'bytes */' + st.size).send();
    b = Math.min(b, st.size - 1);
    reply.code(206).header('Content-Range', `bytes ${a}-${b}/${st.size}`).header('Content-Length', b - a + 1);
    return reply.send(fs.createReadStream(f, { start: a, end: b }));
  }
  reply.header('Content-Length', st.size);
  return reply.send(fs.createReadStream(f));
}

export function registrar(app) {
  // Fotos y vídeos llegan como binario directo (sin formulario), para poder guardarlos a disco sin cargarlos en memoria
  app.addContentTypeParser(/^(image|video)\//, (req, payload, done) => done(null, payload));
  const ver = { preHandler: requiere('taller.fotos') };

  app.get('/api/medios', ver, async (req, reply) => {
    const ot = String((req.query || {}).ot || '');
    if (!ot) return reply.code(400).send({ ok: false, error: 'Falta la OT' });
    const ms = await all(`SELECT m.*, u.nombre AS quien FROM ot_medios m LEFT JOIN users u ON u.id=m.subido_por
      WHERE m.tenant_id=$1 AND m.ot_id=$2 AND m.borrado_en IS NULL ORDER BY m.id DESC`, [req.tenant.id, ot]);
    return { ok: true, medios: ms.map(m => fila(m, req)), puedeEnviar: tiene(req.user.permisos, 'taller.fotos_enviar') };
  });

  app.post('/api/medios', { preHandler: requiere('taller.fotos'), bodyLimit: MAX_VIDEO }, async (req, reply) => {
    const qy = req.query || {};
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const tipo = MIME_FOTO[ct] ? 'foto' : MIME_VIDEO[ct] ? 'video' : null;
    if (!tipo) return reply.code(415).send({ ok: false, error: 'Solo fotos (JPG, PNG, HEIC) o vídeos (MP4, MOV)' });
    const o = await datosOT(req.tenant.id, qy.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Esa OT no está abierta' });
    const token = crypto.randomBytes(18).toString('base64url');
    // momento (opcional): recepción, diagnóstico o final; lo ve el cliente en el enlace del presupuesto
    const momento = MOMENTOS.includes(String(qy.momento || '')) ? String(qy.momento) : '';
    const m = await one(`INSERT INTO ot_medios(tenant_id,ot_id,num_ot,matricula,tipo,estado,mime,nota,token,subido_por,momento)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', tipo, tipo === 'video' ? 'procesando' : 'listo', ct, String(qy.nota || '').slice(0, 300), token, req.user.id, momento]);
    const baseRel = path.join(String(req.tenant.id), ahoraMes(), String(o.idOT), String(m.id));
    try {
      if (tipo === 'foto') {
        const rel = baseRel + '.' + MIME_FOTO[ct];
        const bytes = await guardarFlujo(req.body, ruta(rel), MAX_FOTO);
        const mini = await miniFoto(rel, baseRel);
        await q('UPDATE ot_medios SET archivo=$1, miniatura=$2, bytes=$3 WHERE id=$4', [rel, mini, bytes, m.id]);
      } else {
        const orig = ruta(baseRel + '_orig.' + MIME_VIDEO[ct]);
        await guardarFlujo(req.body, orig, MAX_VIDEO);
        const d = await duracion(orig);
        if (d != null && d > MAX_SEG) {
          await fsp.rm(orig, { force: true });
          await q('DELETE FROM ot_medios WHERE id=$1', [m.id]);
          return reply.code(400).send({ ok: false, error: 'El vídeo dura ' + Math.round(d) + ' s. El máximo es 1 minuto.' });
        }
        procesarVideo(m.id, orig, baseRel).catch(e => { req.log.error(e, 'procesarVideo'); q("UPDATE ot_medios SET estado='error' WHERE id=$1", [m.id]).catch(() => {}); });
      }
    } catch (e) {
      await q('DELETE FROM ot_medios WHERE id=$1', [m.id]);
      if (e.message === 'demasiado_grande') return reply.code(413).send({ ok: false, error: tipo === 'foto' ? 'La foto es demasiado grande' : 'El vídeo es demasiado grande (máx. 250 MB)' });
      throw e;
    }
    await auditar(req.tenant.id, req.user.id, 'medio_subido', { ot: o.NumOT, matricula: o.Matricula, tipo, id: Number(m.id) });
    const nuevo = await one('SELECT m.*, u.nombre AS quien FROM ot_medios m LEFT JOIN users u ON u.id=m.subido_por WHERE m.id=$1', [m.id]);
    return { ok: true, medio: fila(nuevo, req) };
  });

  const delTaller = async (req, reply) => {
    const m = await one('SELECT * FROM ot_medios WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!m) { reply.code(404).send({ ok: false, error: 'No existe' }); return null; }
    return m;
  };

  app.get('/api/medios/:id/archivo', ver, async (req, reply) => {
    const m = await delTaller(req, reply); if (!m) return;
    if (m.estado !== 'listo') return reply.code(409).send({ ok: false, error: 'El vídeo todavía se está preparando' });
    if (!(await asegurarLocal(req.tenant, m))) return reply.code(503).send({ ok: false, error: 'No se ha podido traer de OneDrive. Prueba en un momento.' });
    return servirArchivo(reply, m.archivo, m.mime, req);
  });
  app.get('/api/medios/:id/mini', ver, async (req, reply) => {
    const m = await delTaller(req, reply); if (!m) return;
    if (!m.miniatura) return m.tipo === 'foto' && (await asegurarLocal(req.tenant, m)) ? servirArchivo(reply, m.archivo, m.mime, req) : reply.code(404).send({ ok: false });
    return servirArchivo(reply, m.miniatura, 'image/jpeg', req);
  });

  app.patch('/api/medios/:id', ver, async (req, reply) => {
    const m = await delTaller(req, reply); if (!m) return;
    const b = req.body || {};
    if (b.presupuesto !== undefined) await q('UPDATE ot_medios SET en_presupuesto=$1 WHERE id=$2', [!!b.presupuesto, m.id]);
    if (b.nota !== undefined) await q('UPDATE ot_medios SET nota=$1 WHERE id=$2', [String(b.nota).slice(0, 300), m.id]);
    if (b.momento !== undefined) await q('UPDATE ot_medios SET momento=$1 WHERE id=$2', [MOMENTOS.includes(String(b.momento)) ? String(b.momento) : '', m.id]);
    await auditar(req.tenant.id, req.user.id, 'medio_cambiado', { id: Number(m.id), ot: m.num_ot, presupuesto: b.presupuesto, nota: b.nota });
    return { ok: true };
  });

  app.delete('/api/medios/:id', ver, async (req, reply) => {
    const m = await delTaller(req, reply); if (!m) return;
    if (!fila(m, req).borrable) return reply.code(403).send({ ok: false, error: 'Solo puedes borrar tus fotos de las últimas 24 h. Pide a oficina que la borre.' });
    await q('UPDATE ot_medios SET borrado_en=now(), borrado_por=$1 WHERE id=$2', [req.user.id, m.id]);
    // en el VPS se borra; la copia de OneDrive (si ya se hizo) se conserva
    for (const f of [m.archivo, m.miniatura]) if (f) await fsp.rm(ruta(f), { force: true }).catch(() => {});
    await auditar(req.tenant.id, req.user.id, 'medio_borrado', { id: Number(m.id), ot: m.num_ot, matricula: m.matricula, tipo: m.tipo });
    return { ok: true };
  });

  // Enviar al cliente: se apunta y se devuelve el enlace y el móvil del cliente de la OT
  app.post('/api/medios/:id/enviar', { preHandler: requiere('taller.fotos_enviar') }, async (req, reply) => {
    const m = await delTaller(req, reply); if (!m) return;
    const o = await datosOT(req.tenant.id, m.ot_id);
    // 04/12/2026: por correo, desde el Gmail del taller: enlace (y la foto adjunta si no es muy grande)
    if ((req.body || {}).canal === 'correo') {
      const para = String(req.body.email || '').split(/[,;\s]+/).filter(Boolean);
      if (!para.length || !para.every(emailValido)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
      if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
      const { enviarCorreo } = await import('../../n8n.js');
      const { empresa } = await import('../../empresa.js');
      const emp = empresa(req.tenant).nombre || req.tenant.nombre || '', enlace = config.urlPublica + '/m/' + m.token, que = m.tipo === 'video' ? 'un vídeo' : 'una foto';
      const adj = [];
      if (m.tipo !== 'video' && Number(m.bytes) < 8e6 && await asegurarLocal(req.tenant, m).catch(() => false)) adj.push({ nombre: 'foto_' + (m.matricula || '') + '_' + m.id + path.extname(m.archivo), tipo: m.mime, datos: await fsp.readFile(ruta(m.archivo)) });
      const env = await enviarCorreo(req.tenant, { para: para.join(','), asunto: (m.tipo === 'video' ? 'Vídeo' : 'Foto') + ' de tu vehículo ' + (m.matricula || '') + ' · ' + emp, remitente: emp, adjuntos: adj,
        texto: 'Hola' + (o && o.NombreCliente ? ' ' + String(o.NombreCliente).split(/[ ,]/)[0] : '') + ':\n\nTe enviamos ' + que + ' de tu vehículo ' + (m.matricula || '') + (m.nota ? ' (' + m.nota + ')' : '') + '. Puedes verl' + (m.tipo === 'video' ? 'o' : 'a') + ' aquí:\n' + enlace + '\n\n' + emp });
      if (!env.ok) return reply.code(502).send({ ok: false, error: env.error || 'No se pudo enviar el correo' });
      await q('UPDATE ot_medios SET enviado_en=now() WHERE id=$1', [m.id]);
      await auditar(req.tenant.id, req.user.id, 'medio_enviado', { id: Number(m.id), ot: m.num_ot, matricula: m.matricula, canal: 'correo' });
      return { ok: true, correo: true, msg: 'Enviado por correo a ' + para.join(', ') };
    }
    await q('UPDATE ot_medios SET enviado_en=now() WHERE id=$1', [m.id]);
    await auditar(req.tenant.id, req.user.id, 'medio_enviado', { id: Number(m.id), ot: m.num_ot, matricula: m.matricula });
    // teléfono elegido en la app (o el móvil de GemiCar); se devuelve en formato internacional para wa.me
    const tel = (req.body || {}).telefono ? normTel(req.body.telefono) : normTel(o && o.Movil);
    if ((req.body || {}).telefono && tel && o) await recordarTel(req.tenant.id, o, tel, req.user.id);
    return { ok: true, enlace: config.urlPublica + '/m/' + m.token, movil: (o && o.Movil) || '', telefono: tel, matricula: m.matricula };
  });

  // Página pública para el cliente (enlace largo e imposible de adivinar; caduca a los 2 años, como el archivo)
  app.get('/m/:token', async (req, reply) => {
    const m = await one("SELECT m.*, t.nombre AS taller FROM ot_medios m JOIN tenants t ON t.id=m.tenant_id WHERE m.token=$1 AND m.borrado_en IS NULL", [String(req.params.token)]);
    if (!m || m.estado !== 'listo') return reply.code(404).type('text/html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:20px">Este enlace ya no está disponible.</p>');
    const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const src = '/m/' + m.token + '/archivo';
    const cuerpo = m.tipo === 'video' ? '<video src="' + src + '" controls playsinline preload="metadata"></video>' : '<img src="' + src + '" alt="Foto de su vehículo">';
    reply.type('text/html').header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex');
    return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(m.taller) + ' · ' + esc(m.matricula) + '</title>' +
      '<style>body{margin:0;background:#1F2732;color:#fff;font:15px/1.4 system-ui,sans-serif}header{padding:14px 16px}header b{display:block;font-size:17px}main{padding:0 12px 20px}img,video{width:100%;max-height:80vh;object-fit:contain;border-radius:10px;background:#000}p{color:#c9ced6;padding:0 4px}a{color:#9fd0ff}</style></head><body>' +
      '<header><b>' + esc(m.taller) + '</b>Vehículo ' + esc(m.matricula) + ' · ' + new Date(m.created_at).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }) + '</header><main>' + cuerpo +
      (m.nota ? '<p>' + esc(m.nota) + '</p>' : '') + '<p><a href="' + src + '" download>Descargar</a></p></main></body></html>';
  });
  app.get('/m/:token/archivo', async (req, reply) => {
    const m = await one("SELECT * FROM ot_medios WHERE token=$1 AND borrado_en IS NULL AND estado='listo'", [String(req.params.token)]);
    if (!m) return reply.code(404).send('No disponible');
    if (!(await asegurarLocal(await tenantDe(m.tenant_id), m))) return reply.code(503).send('No disponible ahora mismo. Pruebe en un momento.');
    return servirArchivo(reply, m.archivo, m.mime, req);
  });

  // ----- Para n8n (clave de API) -----
  // Fotos marcadas para el presupuesto de una OT
  app.get('/api/ingest/medios', { preHandler: requiereApiKey }, async req => {
    const qy = req.query || {};
    const ms = await all(`SELECT * FROM ot_medios WHERE tenant_id=$1 AND ot_id=$2 AND borrado_en IS NULL AND estado='listo' ${qy.presupuesto ? 'AND en_presupuesto' : ''} ORDER BY id`, [req.tenant.id, String(qy.ot || '')]);
    return { ok: true, medios: ms.map(m => ({ id: Number(m.id), tipo: m.tipo, nota: m.nota, enlace: config.urlPublica + '/m/' + m.token, archivo: config.urlPublica + '/m/' + m.token + '/archivo', mime: m.mime })) };
  });
  // Copia a OneDrive: lo que falta por copiar, el archivo y la confirmación
  app.get('/api/ingest/medios/pendientes', { preHandler: requiereApiKey }, async req => {
    const lim = Math.min(200, Number((req.query || {}).limite) || 100);
    const ms = await all(`SELECT * FROM ot_medios WHERE tenant_id=$1 AND copiado_en IS NULL AND borrado_en IS NULL AND estado='listo' ORDER BY id LIMIT $2`, [req.tenant.id, lim]);
    const limpio = s => String(s || '').replace(/[\\/:*?"<>|#%]/g, '').trim();
    return { ok: true, medios: ms.map(m => {
      const f = new Date(m.created_at), loc = new Date(f.toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
      const sello = loc.getFullYear() + ('0' + (loc.getMonth() + 1)).slice(-2) + ('0' + loc.getDate()).slice(-2) + '_' + ('0' + loc.getHours()).slice(-2) + ('0' + loc.getMinutes()).slice(-2);
      const carpeta = 'FOTOS OT/' + loc.getFullYear() + '/' + limpio((m.num_ot || 'OT ' + m.ot_id) + ' ' + m.matricula);
      return { id: Number(m.id), ruta: carpeta + '/' + sello + '_' + m.tipo + '_' + m.id + path.extname(m.archivo), bytes: Number(m.bytes), mime: m.mime };
    }) };
  });
  app.get('/api/ingest/medios/:id/archivo', { preHandler: requiereApiKey }, async (req, reply) => {
    const m = await one("SELECT * FROM ot_medios WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL AND estado='listo'", [req.params.id, req.tenant.id]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (!(await asegurarLocal(req.tenant, m))) return reply.code(404).send({ ok: false, error: 'Archivo no disponible' });
    return servirArchivo(reply, m.archivo, m.mime, req);
  });
  app.post('/api/ingest/medios/:id/copiado', { preHandler: requiereApiKey }, async (req, reply) => {
    const rutaOD = String((req.body || {}).ruta || '').slice(0, 400);
    if (!rutaOD) return reply.code(400).send({ ok: false, error: 'Falta la ruta de OneDrive' });
    const r = await one('UPDATE ot_medios SET copiado_en=now(), ruta_onedrive=$1 WHERE id=$2 AND tenant_id=$3 RETURNING *', [rutaOD, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    // ya está en OneDrive: el original se borra del VPS (la miniatura se queda para la galería)
    if (r.archivo) await fsp.rm(ruta(r.archivo), { force: true }).catch(() => {});
    return { ok: true };
  });
}

// Cada noche: se borran del VPS los originales que ya están en OneDrive (los que se trajeron para verlos durante el día)
export async function limpiarCopiados() {
  const ms = await all("SELECT archivo FROM ot_medios WHERE copiado_en IS NOT NULL AND archivo<>''");
  let n = 0;
  for (const m of ms) if (await fsp.rm(ruta(m.archivo), { force: false }).then(() => true, () => false)) n++;
  return n;
}

// Conservación: a los 2 años se borra la miniatura del VPS (la copia de OneDrive queda en OneDrive).
// Lo que nunca llegó a OneDrive no se borra: el del VPS es el único que hay.
export async function purgar() {
  const ms = await all(`SELECT * FROM ot_medios WHERE borrado_en IS NULL AND copiado_en IS NOT NULL AND created_at < now() - ($1 || ' days')::interval`, [String(CONSERVAR_DIAS)]);
  for (const m of ms) {
    for (const f of [m.archivo, m.miniatura]) if (f) await fsp.rm(ruta(f), { force: true }).catch(() => {});
    await q('UPDATE ot_medios SET borrado_en=now() WHERE id=$1', [m.id]);
  }
  return ms.length;
}

// Vídeos que se quedaron a medias (p. ej. por un reinicio): se marcan con error
export async function revisarPendientes() {
  await q("UPDATE ot_medios SET estado='error' WHERE estado='procesando' AND created_at < now() - interval '30 minutes'");
}
