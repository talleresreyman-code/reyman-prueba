// Documentos del taller: biblioteca compartida que consulta toda la plantilla (manuales, esquemas eléctricos,
// procedimientos, fichas de producto, PRL…) y a la que todos pueden añadir desde el móvil, la tablet o el ordenador.
// Cada uno puede quitar lo que ha subido; oficina y administración (biblioteca.gestionar) ordenan y quitan cualquiera.
// Los archivos se guardan en el VPS y n8n copia cada hora una copia a OneDrive (01_TALLERES REYMAN/DOCUMENTACION TALLER).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { dataset } from '../taller/routes.js';
import { pendientesOneDrive, archivoOneDrive, copiadoOneDrive } from '../compras/facturas-foto.js';
import { pendientesOneDriveAlb, archivoOneDriveAlb, copiadoOneDriveAlb } from '../compras/albaranes-foto.js';
import { xmlPendientesOneDrive, xmlArchivo, xmlCopiado } from '../facturacion/emision.js';

export const modulo = { id: 'biblioteca', titulo: 'Documentos', corto: 'Docs', icono: 'book', orden: 23, menu: true, permisos: null };

export const CATEGORIAS = {
  manuales: { t: 'Manuales técnicos', i: '📘' },
  esquemas: { t: 'Esquemas eléctricos', i: '⚡' },
  procedimientos: { t: 'Procedimientos del taller', i: '🛠️' },
  boletines: { t: 'Boletines y campañas', i: '📣' },
  productos: { t: 'Fichas de productos', i: '🧴' },
  seguridad: { t: 'Seguridad y PRL', i: '🦺' },
  otros: { t: 'Otros', i: '📁' }
};
const MIMES = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/plain': 'txt', 'video/mp4': 'mp4'
};
const MAX = 25 * 1024 * 1024;
const CARPETA_OD = 'DOCUMENTACION TALLER';
const dir = () => path.resolve(config.mediosDir);
const ruta = rel => path.join(dir(), rel);
const limpio = s => String(s || '').replace(/[\\/:*?"<>|#%\r\n\t]/g, '').replace(/\s+/g, ' ').trim();
const gestiona = u => tiene((u && u.permisos) || [], 'biblioteca.gestionar');
const extDe = (nombre, mime) => MIMES[mime] || (String(nombre).match(/\.([a-z0-9]{2,5})$/i) || [])[1] || 'bin';

const vista = (d, u) => ({
  id: Number(d.id), titulo: d.titulo, categoria: d.categoria, marca: d.marca, descripcion: d.descripcion,
  nombre: d.nombre_archivo, mime: d.mime, bytes: Number(d.bytes), creado: d.created_at, autor: d.autor || '',
  vistas: d.vistas, enOneDrive: !!d.copiado_en, puedeQuitar: d.subido_por === u.id || gestiona(u),
  ot: d.ot_id ? { id: d.ot_id, num: d.ot_num, mat: d.matricula } : null
});

// OT abiertas de GemiCar para asociar un documento
async function otsAbiertas(tenantId) {
  const ds = await dataset(tenantId, 'ots_abiertas');
  return ((ds && ds.filas) || []).filter(o => String(o.Estado) === '0' && o.idOT)
    .map(o => ({ id: String(o.idOT), num: String(o.NumOT || '').replace(/^1-A-/, ''), mat: o.Matricula || '', veh: [o.Marca, o.Modelo].filter(Boolean).join(' ') }))
    .sort((a, b) => b.num.localeCompare(a.num));
}
async function datosOT(tenantId, otId) {
  if (!otId) return { ot_id: null, ot_num: '', matricula: '' };
  const o = (await otsAbiertas(tenantId)).find(x => x.id === String(otId));
  if (!o) return null;
  return { ot_id: o.id, ot_num: o.num, matricula: o.mat };
}

// Nº de documentos de cada OT (para la ficha del coche en Taller)
export async function contarPorOT(tenantId) {
  const rs = await all('SELECT ot_id, count(*)::int n FROM biblioteca WHERE tenant_id=$1 AND borrado_en IS NULL AND ot_id IS NOT NULL GROUP BY ot_id', [tenantId]);
  return Object.fromEntries(rs.map(r => [r.ot_id, r.n]));
}

// Si el archivo ya no está en el VPS (p. ej. se perdió el volumen) se trae la copia de OneDrive a través de n8n
export async function leerDocumento(tenant, d) { return leer(tenant, d); }
async function leer(tenant, d) {
  const b = await fsp.readFile(ruta(d.archivo)).catch(() => null);
  if (b) return b;
  const c = ((tenant && tenant.config) || {}).n8n || {};
  if (!d.ruta_onedrive || !c.url) return null;
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-medio'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ ruta: d.ruta_onedrive, taller: tenant.slug }), signal: AbortSignal.timeout(120000)
    });
    if (!r.ok || String(r.headers.get('content-type') || '').includes('json')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    await fsp.mkdir(path.dirname(ruta(d.archivo)), { recursive: true });
    await fsp.writeFile(ruta(d.archivo), buf).catch(() => {});
    return buf;
  } catch (e) { return null; }
}

export function registrar(app) {
  const ver = { preHandler: requiere() };

  app.get('/api/biblioteca', ver, async req => {
    const ot = String((req.query || {}).ot || '');
    const ds = await all(`SELECT b.*, u.nombre AS autor FROM biblioteca b LEFT JOIN users u ON u.id=b.subido_por
      WHERE b.tenant_id=$1 AND b.borrado_en IS NULL ${ot ? 'AND b.ot_id=$2' : ''} ORDER BY b.created_at DESC LIMIT 1000`, ot ? [req.tenant.id, ot] : [req.tenant.id]);
    return { ok: true, categorias: CATEGORIAS, gestiona: gestiona(req.user), documentos: ds.map(d => vista(d, req.user)), ots: await otsAbiertas(req.tenant.id) };
  });

  // Subir (todos): JSON { titulo, categoria, marca, descripcion, nombre, tipo, base64 }
  app.post('/api/biblioteca', { preHandler: requiere(), bodyLimit: Math.ceil(MAX * 1.4) + 100000 }, async (req, reply) => {
    const b = req.body || {};
    const crudo = Buffer.from(String(b.base64 || '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!crudo.length) return reply.code(400).send({ ok: false, error: 'Falta el archivo' });
    if (crudo.length > MAX) return reply.code(413).send({ ok: false, error: 'El archivo es demasiado grande (máximo 25 MB)' });
    const mime = String(b.tipo || '').toLowerCase();
    const nombre = limpio(b.nombre || 'documento').slice(0, 140);
    const ext = extDe(nombre, mime);
    if (!Object.values(MIMES).includes(ext.toLowerCase())) return reply.code(400).send({ ok: false, error: 'Tipo de archivo no admitido (PDF, foto, Word, Excel, texto o vídeo MP4)' });
    const titulo = String(b.titulo || '').trim().slice(0, 150) || nombre.replace(/\.[^.]+$/, '');
    const categoria = CATEGORIAS[b.categoria] ? b.categoria : 'otros';
    const ot = await datosOT(req.tenant.id, b.ot_id);
    if (!ot) return reply.code(400).send({ ok: false, error: 'Esa OT ya no está abierta en GemiCar' });
    const rel = 'biblioteca/' + req.tenant.id + '/' + new Date().toISOString().slice(0, 7) + '/' + crypto.randomBytes(8).toString('hex') + '.' + ext.toLowerCase();
    await fsp.mkdir(path.dirname(ruta(rel)), { recursive: true });
    await fsp.writeFile(ruta(rel), crudo);
    const d = await one(`INSERT INTO biblioteca(tenant_id,titulo,categoria,marca,descripcion,nombre_archivo,archivo,mime,bytes,subido_por,ot_id,ot_num,matricula)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [req.tenant.id, titulo, categoria, String(b.marca || '').trim().slice(0, 80), String(b.descripcion || '').trim().slice(0, 1000), nombre, rel,
        Object.keys(MIMES).find(k => MIMES[k] === ext.toLowerCase()) || mime || 'application/octet-stream', crudo.length, req.user.id, ot.ot_id, ot.ot_num, ot.matricula]);
    await auditar(req.tenant.id, req.user.id, 'biblioteca_subido', { id: Number(d.id), titulo, categoria, ot: ot.ot_num || undefined });
    return { ok: true, id: Number(d.id) };
  });

  // Cambiar título, categoría, marca o descripción (quien lo subió o quien gestiona)
  app.patch('/api/biblioteca/:id', ver, async (req, reply) => {
    const d = await one('SELECT * FROM biblioteca WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (d.subido_por !== req.user.id && !gestiona(req.user)) return reply.code(403).send({ ok: false, error: 'Solo quien lo subió o administración pueden cambiarlo' });
    const b = req.body || {};
    let ot = { ot_id: d.ot_id, ot_num: d.ot_num, matricula: d.matricula };
    if (b.ot_id !== undefined && String(b.ot_id || '') !== String(d.ot_id || '')) {
      ot = await datosOT(req.tenant.id, b.ot_id);
      if (!ot) return reply.code(400).send({ ok: false, error: 'Esa OT ya no está abierta en GemiCar' });
    }
    await q('UPDATE biblioteca SET ot_id=$2, ot_num=$3, matricula=$4 WHERE id=$1', [d.id, ot.ot_id, ot.ot_num, ot.matricula]);
    await q('UPDATE biblioteca SET titulo=$1, categoria=$2, marca=$3, descripcion=$4 WHERE id=$5', [
      String(b.titulo ?? d.titulo).trim().slice(0, 150) || d.titulo, CATEGORIAS[b.categoria] ? b.categoria : d.categoria,
      String(b.marca ?? d.marca).trim().slice(0, 80), String(b.descripcion ?? d.descripcion).trim().slice(0, 1000), d.id]);
    await auditar(req.tenant.id, req.user.id, 'biblioteca_editado', { id: Number(d.id), titulo: d.titulo });
    return { ok: true };
  });

  app.delete('/api/biblioteca/:id', ver, async (req, reply) => {
    const d = await one('SELECT * FROM biblioteca WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (d.subido_por !== req.user.id && !gestiona(req.user)) return reply.code(403).send({ ok: false, error: 'Solo quien lo subió o administración pueden quitarlo' });
    await q('UPDATE biblioteca SET borrado_en=now(), borrado_por=$1 WHERE id=$2', [req.user.id, d.id]);
    // del VPS se quita si ya está en OneDrive (la copia de OneDrive se conserva)
    if (d.copiado_en) await fsp.rm(ruta(d.archivo), { force: true }).catch(() => {});
    await auditar(req.tenant.id, req.user.id, 'biblioteca_quitado', { id: Number(d.id), titulo: d.titulo });
    return { ok: true };
  });

  app.get('/api/biblioteca/:id/archivo', ver, async (req, reply) => {
    const d = await one('SELECT * FROM biblioteca WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    const buf = await leer(req.tenant, d);
    if (!buf) return reply.code(503).send({ ok: false, error: 'No se ha podido abrir el documento. Prueba en un momento.' });
    if (!(req.query || {}).descargar) q('UPDATE biblioteca SET vistas=vistas+1 WHERE id=$1', [d.id]).catch(() => {});
    const nombre = d.nombre_archivo || (limpio(d.titulo) + '.' + extDe('', d.mime));
    return reply.header('Content-Type', d.mime).header('Cache-Control', 'private, max-age=3600')
      .header('Content-Disposition', ((req.query || {}).descargar ? 'attachment' : 'inline') + '; filename="' + nombre.replace(/[^\x20-\x7E]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(nombre)).send(buf);
  });

  // ---------- Para n8n: copia a OneDrive ----------
  app.get('/api/ingest/biblioteca/pendientes', { preHandler: requiereApiKey }, async req => {
    const ds = await all('SELECT * FROM biblioteca WHERE tenant_id=$1 AND borrado_en IS NULL AND copiado_en IS NULL ORDER BY id LIMIT 100', [req.tenant.id]);
    return { ok: true, documentos: ds.map(d => {
      const ext = path.extname(d.archivo);
      const base = limpio(d.titulo).slice(0, 90) + (d.marca ? ' - ' + limpio(d.marca).slice(0, 40) : '') + ' (' + d.id + ')';
      return { id: Number(d.id), version: 'biblioteca', ruta: CARPETA_OD + '/' + limpio((CATEGORIAS[d.categoria] || CATEGORIAS.otros).t) + '/' + base + ext };
    }).concat(await pendientesOneDrive(req.tenant.id).catch(() => [])).concat(await xmlPendientesOneDrive(req.tenant.id).catch(() => [])).concat(await pendientesOneDriveAlb(req.tenant.id).catch(() => [])) };   // y las facturas de proveedor por foto (ids «fp<id>»)
  });
  app.get('/api/ingest/biblioteca/:id/archivo', { preHandler: requiereApiKey }, async (req, reply) => {
    if (/^fp\d+$/.test(req.params.id)) return archivoOneDrive(req.tenant.id, Number(req.params.id.slice(2)), reply);
    if (/^ap\d+$/.test(req.params.id)) return archivoOneDriveAlb(req.tenant.id, Number(req.params.id.slice(2)), reply);
    if (/^fx\d+$/.test(req.params.id)) return xmlArchivo(req.tenant.id, Number(req.params.id.slice(2)), reply);
    if (!/^\d+$/.test(req.params.id)) return reply.code(404).send({ ok: false, error: 'No existe' });
    const d = await one('SELECT * FROM biblioteca WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    const buf = await fsp.readFile(ruta(d.archivo)).catch(() => null);
    if (!buf) return reply.code(404).send({ ok: false, error: 'Archivo no disponible' });
    return reply.header('Content-Type', d.mime).send(buf);
  });
  app.post('/api/ingest/biblioteca/:id/copiado', { preHandler: requiereApiKey }, async (req, reply) => {
    const rutaOD = String((req.body || {}).ruta || '').slice(0, 400);
    if (/^fp\d+$/.test(req.params.id)) return copiadoOneDrive(req.tenant.id, Number(req.params.id.slice(2)), rutaOD, reply);
    if (/^ap\d+$/.test(req.params.id)) return copiadoOneDriveAlb(req.tenant.id, Number(req.params.id.slice(2)), rutaOD, reply);
    if (/^fx\d+$/.test(req.params.id)) return xmlCopiado(req.tenant.id, Number(req.params.id.slice(2)), rutaOD, reply);
    if (!/^\d+$/.test(req.params.id)) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (!rutaOD.startsWith(CARPETA_OD + '/')) return reply.code(400).send({ ok: false, error: 'Ruta no válida' });
    const r = await one('UPDATE biblioteca SET copiado_en=now(), ruta_onedrive=$1 WHERE id=$2 AND tenant_id=$3 RETURNING id', [rutaOD, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    return { ok: true };
  });
}
