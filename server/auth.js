import crypto from 'node:crypto';
import { one, q } from './db.js';
import { config } from './config.js';
import { tiene } from './permisos.js';

export const COOKIE = 'rey_sesion';
export const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

// PIN: scrypt con sal aleatoria (formato s1$sal$hash)
export function hashPin(pin) {
  const sal = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pin), sal, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `s1$${sal}$${h}`;
}
export function pinOk(pin, guardado) {
  const [v, sal, h] = String(guardado || '').split('$');
  if (v !== 's1' || !sal || !h) return false;
  const c = crypto.scryptSync(String(pin), sal, 32, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(c, Buffer.from(h, 'hex'));
}
export const pinValido = pin => /^\d{4,6}$/.test(String(pin || ''));

// Con tabletId: sesión de la tablet del taller (corta y solo una abierta por tablet)
export async function crearSesion(userId, userAgent, mfaOk = false, { tabletId = null, horas = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + (horas ? horas * 36e5 : config.sessionDays * 864e5));
  if (tabletId) await q('DELETE FROM sessions WHERE tablet_id=$1', [tabletId]);
  await q('INSERT INTO sessions(user_id, token_hash, expires_at, user_agent, mfa_ok, tablet_id) VALUES ($1,$2,$3,$4,$5,$6)', [userId, sha256(token), expira, String(userAgent || '').slice(0, 200), !!mfaOk, tabletId]);
  // máximo 5 sesiones por usuario
  await q('DELETE FROM sessions WHERE user_id=$1 AND id NOT IN (SELECT id FROM sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 5)', [userId]);
  return { token, expira };
}

export function ponerCookie(reply, token, expira) {
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, expires: expira });
}

// Carga el usuario de la sesión (si la hay) en req.user
export async function cargarUsuario(req) {
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return null;
  // una sesión de tablet deja de valer en cuanto se quita la tablet en Ajustes
  const u = await one(`SELECT u.*, r.clave AS rol, r.nombre AS rol_nombre, r.permisos, s.id AS sesion_id, s.mfa_ok, s.tablet_id, t.nombre AS tablet_nombre, t.inactividad AS tablet_inactividad
    FROM sessions s JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id LEFT JOIN tablets t ON t.id=s.tablet_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND u.activo AND u.tenant_id=$2 AND (s.tablet_id IS NULL OR t.activo)`, [sha256(token), req.tenant.id]);
  if (u) u.mfaPendiente = necesitaMfa(req.tenant, u) && !u.mfa_ok;
  return u;
}

// Verificación en dos pasos: la necesitan quienes gestionan usuarios o datos del personal (administración y oficina).
// Se puede desactivar por taller con tenants.config.seguridad.dobleFactor = false.
export function necesitaMfa(tenant, u) {
  if (!u) return false;
  if ((((tenant && tenant.config) || {}).seguridad || {}).dobleFactor === false) return false;
  const p = u.permisos || [];
  return tiene(p, 'admin.usuarios') || tiene(p, 'personal.gestionar');
}

// Hooks para rutas: exige sesión y, opcionalmente, un permiso.
// Con la verificación en dos pasos pendiente solo se puede usar lo marcado con { sinMfa: true }.
export function requiere(permiso, { sinMfa = false } = {}) {
  return async (req, reply) => {
    if (!req.user) return reply.code(401).send({ ok: false, error: 'Sesión caducada', salir: true });
    if (req.user.mfaPendiente && !sinMfa) return reply.code(403).send({ ok: false, error: 'Falta la verificación en dos pasos', mfa: true });
    if (permiso && !tiene(req.user.permisos, permiso)) return reply.code(403).send({ ok: false, error: 'No tienes permiso para esto' });
  };
}

// Clave de API para integraciones (n8n): cabecera x-api-key
export async function requiereApiKey(req, reply) {
  const k = req.headers['x-api-key'];
  if (!k) return reply.code(401).send({ ok: false, error: 'Falta x-api-key' });
  const row = await one('SELECT * FROM api_keys WHERE key_hash=$1 AND activo', [sha256(k)]);
  if (!row) return reply.code(401).send({ ok: false, error: 'Clave no válida' });
  const t = await one('SELECT * FROM tenants WHERE id=$1 AND activo', [row.tenant_id]);
  if (!t) return reply.code(401).send({ ok: false, error: 'Taller no activo' });
  req.tenant = t;
  q('UPDATE api_keys SET last_used=now() WHERE id=$1', [row.id]).catch(() => {});
}

export async function auditar(tenantId, userId, accion, detalle = {}) {
  await q('INSERT INTO auditoria(tenant_id,user_id,accion,detalle) VALUES ($1,$2,$3,$4)', [tenantId, userId, accion, detalle]).catch(() => {});
}
