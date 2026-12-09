// Archivo legal de documentos (migración 076, 20/11/2026). Base: app-reyman/DOCUMENTOS_DIGITALES_CONSERVACION_SEGURIDAD.md
// · emitir(): genera el PDF (PDF/A-2b con Ghostscript si está instalado), calcula su huella SHA-256, lo guarda en
//   MEDIOS_DIR/documentos/<taller>/<año>/ con una ficha .json al lado (para poder rehacer el índice) y lo apunta en
//   `documentos`. Lo emitido no se cambia: si los datos cambian, sale una versión nueva que sustituye a la anterior.
//   Los mismos datos no se emiten dos veces (datos_hash): se devuelve el documento que ya existe.
// · registrar(): cada cosa que pasa con un documento queda en `documentos_registro`, encadenada con SHA-256 por taller.
// · conservación: 6 años (config.documentos.conservarAnios); al acabar, se bloquea; pasado el bloqueo, se borra el archivo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { pool, one, all, q } from '../../db.js';
import { htmlAPdf } from '../taller/mantenimiento.js';
import { configDocumentos } from './molde.js';

export const TIPOS = { or: 'Orden de reparación', pre: 'Presupuesto', ampl: 'Ampliación de presupuesto', entrega: 'Hoja de entrega', alb: 'Albarán', fact: 'Factura', just: 'Justificante provisional (no es factura)' };
const DIR = () => path.join(process.env.MEDIOS_DIR || path.join(os.tmpdir(), 'reyman-medios'), 'documentos');
export const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

// JSON con las claves ordenadas: la huella del registro no depende del orden en que Postgres devuelve un jsonb
export function estable(v) {
  if (Array.isArray(v)) return '[' + v.map(estable).join(',') + ']';
  if (v && typeof v === 'object' && !(v instanceof Date)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + estable(v[k])).join(',') + '}';
  return JSON.stringify(v instanceof Date ? v.toISOString() : v);
}
const contenidoRegistro = r => estable([r.tenant_id, r.documento_id, r.evento, r.canal, r.destinatario, r.user_id, r.quien, r.ip, r.dispositivo, r.datos, new Date(r.ts).toISOString()]);
const encadenar = (prev, contenido) => sha256(prev + contenido);

export const ipDe = req => String((req && (req.headers['x-forwarded-for'] || req.ip)) || '').split(',')[0].trim().slice(0, 60);
export const dispositivoDe = req => String((req && req.headers['user-agent']) || '').slice(0, 200);

export async function registrar(tenantId, documentoId, evento, { canal = '', destinatario = '', user = null, req = null, datos = {}, quien = '' } = {}) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(4201, $1)', [tenantId]);
    const prev = (await c.query('SELECT hash FROM documentos_registro WHERE tenant_id=$1 ORDER BY id DESC LIMIT 1', [tenantId])).rows[0];
    const r = { tenant_id: tenantId, documento_id: documentoId || null, evento, canal: String(canal).slice(0, 40), destinatario: String(destinatario).slice(0, 200),
      user_id: user ? user.id : null, quien: String(quien || (user && user.nombre) || '').slice(0, 120), ip: ipDe(req), dispositivo: dispositivoDe(req), datos: datos || {}, ts: new Date(Math.floor(Date.now())) };
    r.hash_prev = prev ? prev.hash : 'inicio';
    r.hash = encadenar(r.hash_prev, contenidoRegistro(r));
    const x = (await c.query(`INSERT INTO documentos_registro(tenant_id,documento_id,evento,canal,destinatario,user_id,quien,ip,dispositivo,datos,ts,hash_prev,hash)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [r.tenant_id, r.documento_id, r.evento, r.canal, r.destinatario, r.user_id, r.quien, r.ip, r.dispositivo, JSON.stringify(r.datos), r.ts, r.hash_prev, r.hash])).rows[0];
    await c.query('COMMIT');
    return x.id;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

export async function verificarCadena(tenantId) {
  const filas = await all('SELECT * FROM documentos_registro WHERE tenant_id=$1 ORDER BY id', [tenantId]);
  const fallos = [];
  let prev = filas.length ? filas[0].hash_prev : 'inicio';
  for (const f of filas) {
    if (f.hash_prev !== prev) fallos.push('registro #' + f.id + ': eslabón anterior no cuadra');
    if (encadenar(f.hash_prev, contenidoRegistro(f)) !== f.hash) fallos.push('registro #' + f.id + ': contenido alterado');
    prev = f.hash;
  }
  return { ok: !fallos.length, registros: filas.length, fallos };
}

// PDF/A-2b con Ghostscript (si está instalado); si falla, se queda el PDF tal cual
let GS = undefined;
const gsDisponible = () => {
  if (GS !== undefined) return GS;
  GS = ['/usr/bin/gs', '/usr/local/bin/gs'].find(f => fs.existsSync(f)) || null;
  return GS;
};
function aPdfA(buf) {
  const gs = gsDisponible();
  if (!gs || process.env.SIN_PDFA === '1') return Promise.resolve({ buf, pdfa: false });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfa-'));
  const ent = path.join(tmp, 'e.pdf'), sal = path.join(tmp, 's.pdf');
  fs.writeFileSync(ent, buf);
  return new Promise(res => {
    execFile(gs, ['-dPDFA=2', '-dBATCH', '-dNOPAUSE', '-dNOSAFER', '-dQUIET', '-dPDFACompatibilityPolicy=1', '-sColorConversionStrategy=RGB', '-sDEVICE=pdfwrite', '-o', sal, ent], { timeout: 60000 }, err => {
      let out = { buf, pdfa: false };
      try { if (!err && fs.existsSync(sal) && fs.statSync(sal).size > 1000) out = { buf: fs.readFileSync(sal), pdfa: true }; } catch { /* se queda el original */ }
      fs.rmSync(tmp, { recursive: true, force: true });
      res(out);
    });
  });
}

const limpioNombre = s => String(s || '').replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 60);
export const rutaAbsoluta = rel => path.join(DIR(), rel);

// Documento vigente de un origen (la última versión)
export const vigente = (tenantId, origen) => one('SELECT * FROM documentos WHERE tenant_id=$1 AND origen=$2 ORDER BY version DESC LIMIT 1', [tenantId, origen]);

/**
 * Emite (o devuelve si los datos no han cambiado) un documento.
 * d: { tipo, numero, origen, datos (lo que define el contenido), html, footer, ot_ref, ot_num, cliente_id, cliente_nombre, matricula, firmado, evidencia }
 */
// Dos emisiones del mismo documento a la vez (p. ej. guardar el presupuesto y abrir su PDF al momento) van una detrás de
// otra: la segunda ya ve el documento de la primera y no lo duplica.
// shortcut: cola en memoria, vale con un solo proceso de la app; con varios, pasar a pg_advisory_lock
const colas = new Map();
export async function emitir(tenant, user, d, req = null) {
  if (!d.origen) return emitirUno(tenant, user, d, req);
  const k = tenant.id + '|' + estable(d.origen);
  const p = (colas.get(k) || Promise.resolve()).catch(() => {}).then(() => emitirUno(tenant, user, d, req));
  colas.set(k, p);
  try { return await p; } finally { if (colas.get(k) === p) colas.delete(k); }
}
async function emitirUno(tenant, user, d, req = null) {
  const t = tenant.id;
  const datosHash = sha256(estable({ tipo: d.tipo, numero: d.numero, datos: d.datos }));
  const ant = d.origen ? await vigente(t, d.origen) : null;
  if (ant && ant.datos_hash === datosHash && !ant.borrado_en && fs.existsSync(rutaAbsoluta(ant.archivo))) return { doc: ant, nuevo: false };
  const pdf0 = await htmlAPdf(d.html, { margen: d.margen, footer: d.footer, sinPie: !d.footer });
  const { buf, pdfa } = await aPdfA(pdf0);
  const huella = sha256(buf);
  const ahora = new Date();
  const cfg = configDocumentos(tenant);
  const hasta = new Date(ahora); hasta.setFullYear(hasta.getFullYear() + (Number(cfg.conservarAnios) || 6));
  const version = ant ? ant.version + 1 : 1;
  const rel = path.join(String(t), String(ahora.getFullYear()), `${d.tipo}_${limpioNombre(d.numero)}_v${version}_${huella.slice(0, 10)}.pdf`);
  const abs = rutaAbsoluta(rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf);
  const doc = await one(`INSERT INTO documentos(tenant_id,tipo,numero,version,sustituye_a,origen,datos_hash,ot_ref,ot_num,cliente_id,cliente_nombre,matricula,archivo,sha256,bytes,pdfa,firmado,evidencia,creado_por,creado_en,conservar_hasta)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
    [t, d.tipo, String(d.numero || ''), version, ant ? ant.id : null, d.origen || '', datosHash, String(d.ot_ref || ''), String(d.ot_num || ''), d.cliente_id || null, String(d.cliente_nombre || '').slice(0, 200),
      String(d.matricula || '').toUpperCase().replace(/[\s-]/g, ''), rel, huella, buf.length, pdfa, !!d.firmado, JSON.stringify(d.evidencia || {}), user ? user.id : null, ahora, hasta.toISOString().slice(0, 10)]);
  // ficha al lado del PDF: si un día hay que rehacer el índice (por ejemplo tras volver a una copia anterior), aquí está todo
  fs.writeFileSync(abs.replace(/\.pdf$/, '.json'), JSON.stringify({ id: doc.id, taller: tenant.slug, tipo: doc.tipo, numero: doc.numero, version, sustituye_a: doc.sustituye_a, origen: doc.origen,
    ot: doc.ot_num, matricula: doc.matricula, cliente: doc.cliente_nombre, sha256: huella, pdfa, firmado: doc.firmado, evidencia: d.evidencia || {}, creado_en: ahora.toISOString(), conservar_hasta: doc.conservar_hasta }, null, 1));
  await registrar(t, doc.id, ant ? 'nueva_version' : 'emitido', { user, req, datos: { sha256: huella, version, pdfa, sustituye_a: ant ? ant.id : null } });
  if (d.firmado) await registrar(t, doc.id, 'firmado', { user, req, datos: d.evidencia || {} });
  // copia en la carpeta del cliente de OneDrive, sin esperar (para el informe con IA, el asistente y Mi taller)
  if (!d.sinCopiaCarpeta) import('./carpeta.js').then(m => m.copiarACarpeta(tenant, doc)).catch(() => {});
  return { doc, nuevo: true };
}

// Envía el PDF al navegador y lo apunta en el registro (visto, descargado o impreso)
export async function servir(reply, req, doc, { accion = 'visto' } = {}) {
  if (doc.borrado_en) return reply.code(410).send({ ok: false, error: 'El archivo se borró al acabar su plazo de conservación' });
  const abs = rutaAbsoluta(doc.archivo);
  if (!fs.existsSync(abs)) return reply.code(404).send({ ok: false, error: 'El archivo no está en el servidor' + (doc.onedrive_ruta ? ': hay copia en OneDrive (' + doc.onedrive_ruta + ')' : '') });
  const ev = ['visto', 'descargado', 'impreso'].includes(accion) ? accion : 'visto';
  await registrar(req.tenant.id, doc.id, ev, { user: req.user, req }).catch(() => {});
  const nombre = (doc.tipo.toUpperCase() + ' ' + doc.numero + (doc.version > 1 ? ' v' + doc.version : '')).replace(/[\\/:*?"<>|]/g, '_');
  return reply.type('application/pdf').header('Cache-Control', 'no-store').header('X-Documento-Id', String(doc.id))
    .header('Content-Disposition', (ev === 'descargado' ? 'attachment' : 'inline') + '; filename="' + nombre + '.pdf"').send(fs.readFileSync(abs));
}

export function comprobarArchivo(doc) {
  if (doc.borrado_en) return { ok: true, borrado: true };
  const abs = rutaAbsoluta(doc.archivo);
  if (!fs.existsSync(abs)) return { ok: false, motivo: 'falta el archivo' };
  const h = sha256(fs.readFileSync(abs));
  return h === doc.sha256 ? { ok: true } : { ok: false, motivo: 'la huella no coincide' };
}

// Tarea diaria por taller: comprobar la cadena y las huellas, bloquear lo que acaba el plazo y borrar lo bloqueado de más
export async function tareaDiaria(tenant) {
  const t = tenant.id, cfg = configDocumentos(tenant);
  const hecho = await one(`SELECT 1 FROM documentos_registro WHERE tenant_id=$1 AND documento_id IS NULL AND evento='verificacion' AND ts > date_trunc('day', now())`, [t]);
  if (hecho) return null;
  const cadena = await verificarCadena(t);
  const malos = [];
  for (const d of await all('SELECT * FROM documentos WHERE tenant_id=$1 AND borrado_en IS NULL', [t])) {
    const r = comprobarArchivo(d);
    if (!r.ok) malos.push(`${d.tipo.toUpperCase()} ${d.numero} v${d.version}: ${r.motivo}`);
  }
  let bloqueados = 0, borrados = 0;
  for (const d of await all('SELECT id FROM documentos WHERE tenant_id=$1 AND bloqueado_en IS NULL AND conservar_hasta < current_date', [t])) {
    await q('UPDATE documentos SET bloqueado_en=now() WHERE id=$1', [d.id]); await registrar(t, d.id, 'bloqueado', { quien: 'Sistema' }); bloqueados++;
  }
  const meses = Number(cfg.bloqueoMeses) || 12;
  for (const d of await all(`SELECT id, archivo FROM documentos WHERE tenant_id=$1 AND borrado_en IS NULL AND bloqueado_en < now() - ($2 || ' months')::interval`, [t, String(meses)])) {
    try { fs.rmSync(rutaAbsoluta(d.archivo), { force: true }); fs.rmSync(rutaAbsoluta(d.archivo).replace(/\.pdf$/, '.json'), { force: true }); } catch { /* sigue */ }
    await q('UPDATE documentos SET borrado_en=now() WHERE id=$1', [d.id]); await registrar(t, d.id, 'borrado', { quien: 'Sistema' }); borrados++;
  }
  const ok = cadena.ok && !malos.length;
  await registrar(t, null, 'verificacion', { quien: 'Sistema', datos: { ok, registros: cadena.registros, fallos: [...cadena.fallos, ...malos].slice(0, 20), bloqueados, borrados } });
  if (!ok) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado) VALUES ($1,'sistema','urgente',$2,$3,'','','Archivo',$4,'[]','pendiente')`,
    [t, '⚠️ Archivo de documentos: la comprobación diaria ha fallado', [...cadena.fallos, ...malos].slice(0, 10).join('\n'), 'arch:' + new Date().toISOString().slice(0, 10)]).catch(() => {});
  return { ok, bloqueados, borrados };
}
