// Facturación · piezas comunes: operaciones con RLS (rol fac_app y taller fijado), cifrado de las claves del proveedor,
// registro legal encadenado, emisor, entorno (pruebas / producción) y series.
import crypto from 'node:crypto';
import { pool } from '../../db.js';
import { config } from '../../config.js';
import { empresa } from '../../empresa.js';
import { reglaNif } from '../taller/importador.js';

// Toda operación de facturación va dentro de una transacción con el rol fac_app (sin saltarse la RLS) y el taller fijado.
// fn(c) recibe el cliente; c.q(sql, params) → filas; c.one(sql, params) → primera fila.
export async function fac(t, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [String(Number(t))]);
    await c.query('SET LOCAL ROLE fac_app');
    c.q = async (s, p) => (await c.query(s, p)).rows;
    c.one = async (s, p) => (await c.query(s, p)).rows[0] || null;
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// ---------- Cifrado de claves (AES-256-GCM con la clave maestra del servidor) ----------
function maestra() {
  const k = String(config.facClaveMaestra || process.env.FAC_CLAVE_MAESTRA || '').trim();
  if (!/^[0-9a-f]{64}$/i.test(k)) return null;
  return Buffer.from(k, 'hex');
}
export const hayClaveMaestra = () => !!maestra();
export function cifrar(texto) {
  const k = maestra(); if (!k) throw Object.assign(new Error('Falta la clave maestra de facturación en el servidor (FAC_CLAVE_MAESTRA)'), { code: 400 });
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}
export function descifrar(buf) {
  const k = maestra(); if (!k || !buf) return null;
  try {
    const b = Buffer.from(buf), d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch (e) { return null; }
}

// ---------- Registro legal encadenado ----------
// JSON con las claves ordenadas (jsonb las reordena al guardarlas)
export function estable(v) {
  if (Array.isArray(v)) return '[' + v.map(estable).join(',') + ']';
  if (v && typeof v === 'object' && !(v instanceof Date)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + estable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const filaLog = (t, entorno, userId, accion, factura, detalle, ip, creado) => estable([Number(t), entorno, userId == null ? null : Number(userId), accion, factura == null ? null : Number(factura), detalle || {}, ip, creado]);
export async function log(c, t, entorno, { user = null, accion, factura = null, detalle = {}, req = null }) {
  await c.query('SELECT pg_advisory_xact_lock(7701, $1)', [Number(t)]);
  const ant = await c.one('SELECT huella FROM fac_log WHERE tenant_id=$1 AND entorno=$2 ORDER BY id DESC LIMIT 1', [t, entorno]);
  const creado = new Date().toISOString();
  const ip = String((req && (req.headers['x-forwarded-for'] || req.ip)) || '').split(',')[0].trim().slice(0, 60);
  detalle = JSON.parse(JSON.stringify(detalle || {}));
  const huella = crypto.createHash('sha256').update((ant ? ant.huella : '') + '|' + filaLog(t, entorno, user ? user.id : null, accion, factura, detalle, ip, creado)).digest('hex');
  await c.query('INSERT INTO fac_log(tenant_id, entorno, user_id, accion, factura_id, detalle, ip, huella, creado) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [t, entorno, user ? user.id : null, accion, factura, detalle, ip, huella, creado]);
}
// Comprueba la cadena del registro legal (nadie ha quitado ni cambiado eventos)
export async function verificarLog(t, entorno) {
  return fac(t, async c => {
    const rs = await c.q('SELECT * FROM fac_log WHERE tenant_id=$1 AND entorno=$2 ORDER BY id', [t, entorno]);
    let ant = '';
    for (const r of rs) {
      const h = crypto.createHash('sha256').update(ant + '|' + filaLog(r.tenant_id, r.entorno, r.user_id, r.accion, r.factura_id, r.detalle, r.ip, new Date(r.creado).toISOString())).digest('hex');
      if (h !== r.huella) return { ok: false, eventos: rs.length, roto: Number(r.id) };
      ant = r.huella;
    }
    return { ok: true, eventos: rs.length };
  });
}

// ---------- Emisor y entorno ----------
export async function emisorDe(c, tenant) {
  const t = tenant.id;
  let e = await c.one('SELECT * FROM fac_emisores WHERE tenant_id=$1 AND activo ORDER BY id LIMIT 1', [t]);
  if (!e) {
    const m = empresa(tenant);
    const nif = reglaNif(m.cif || '').nif || String(m.cif || '').toUpperCase() || 'SIN-NIF';
    e = await c.one(`INSERT INTO fac_emisores(tenant_id, nif, razon_social, nombre_comercial, direccion, cp, municipio, provincia, telefono, email, web, registro_mercantil)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [t, nif, m.razon || m.nombre, m.nombre || '', m.direccion || '', m.cp || '', m.poblacion || '', m.provincia || '', m.telefono || '', m.email || '', m.web || '', m.registros || '']);
  }
  const en = await c.one('SELECT * FROM fac_entorno WHERE tenant_id=$1 AND emisor_id=$2', [t, e.id]);
  if (!en) await c.query("INSERT INTO fac_entorno(tenant_id, emisor_id, entorno) VALUES ($1,$2,'test')", [t, e.id]);
  e.entorno = en ? en.entorno : 'test';
  e.activadoEn = en ? en.activado_en : null;
  return e;
}
export const emisorCopia = e => ({ nif: e.nif, razon_social: e.razon_social, nombre_comercial: e.nombre_comercial, direccion: e.direccion, cp: e.cp, municipio: e.municipio,
  provincia: e.provincia, pais: e.pais, telefono: e.telefono, email: e.email, web: e.web, registro_mercantil: e.registro_mercantil });

// ---------- Series ----------
// D3 (a confirmar con la gestoría): F26 ordinaria, R26 rectificativa, T26 simplificada; en pruebas TEST-F26…
export const LETRA = { ordinaria: 'F', rectificativa: 'R', simplificada: 'T' };
export const anioMadrid = (d = new Date()) => Number(d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).slice(0, 4));
export const hoyMadrid = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
export async function asegurarSeries(c, t, emisor, ejercicio = anioMadrid()) {
  const yy = String(ejercicio).slice(2);
  for (const entorno of ['test', 'prod']) for (const [tipo, l] of Object.entries(LETRA)) {
    await c.query(`INSERT INTO fac_series(tenant_id, emisor_id, entorno, codigo, tipo, ejercicio, activa) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [t, emisor.id, entorno, (entorno === 'test' ? 'TEST-' : '') + l + yy, tipo, ejercicio, entorno === emisor.entorno]);
  }
}
export function numeroDe(serie, n) {
  return String(serie.formato || '{codigo}-{num:0000}').replace('{codigo}', serie.codigo).replace(/\{num(?::(0+))?\}/, (_, z) => String(n).padStart(z ? z.length : 1, '0'));
}
