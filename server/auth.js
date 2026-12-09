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
// Cuenta el intento ANTES de comprobar el PIN (de golpe, en la base): con muchas peticiones a la vez solo se prueban 5;
// el 5.º ya deja el usuario bloqueado 15 min (un PIN bueno lo desbloquea con pinBueno). null = bloqueado.
export const reservarIntentoPin = id => one(`UPDATE users SET
    pin_fallos = CASE WHEN bloqueo_hasta <= now() THEN 1 ELSE pin_fallos + 1 END,
    bloqueo_hasta = CASE WHEN bloqueo_hasta <= now() THEN NULL WHEN pin_fallos + 1 >= 5 THEN now() + interval '15 minutes' ELSE bloqueo_hasta END
  WHERE id=$1 AND (bloqueo_hasta IS NULL OR bloqueo_hasta <= now()) RETURNING pin_fallos`, [id]);
export const pinBueno = id => q('UPDATE users SET pin_fallos=0, bloqueo_hasta=NULL WHERE id=$1', [id]);

// Con tabletId: sesión de la tablet del taller (corta y solo una abierta por tablet)
export async function crearSesion(userId, userAgent, mfaOk = false, { tabletId = null, horas = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + (horas ? horas * 36e5 : config.sessionDays * 864e5));
  if (tabletId) await q('DELETE FROM sessions WHERE tablet_id=$1', [tabletId]);
  await q('INSERT INTO sessions(user_id, token_hash, expires_at, user_agent, mfa_ok, tablet_id) VALUES ($1,$2,$3,$4,$5,$6)', [userId, sha256(token), expira, String(userAgent || '').slice(0, 200), !!mfaOk, tabletId]);
  // máximo 10 sesiones por usuario (móvil, ordenador, app «Reyman», app Diag, tablet…)
  await q('DELETE FROM sessions WHERE user_id=$1 AND id NOT IN (SELECT id FROM sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10)', [userId]);
  return { token, expira };
}

// Dominio compartido para la cookie (p. ej. .talleresreyman.es) si la petición llega por un subdominio suyo
export function dominioCookie(req) {
  const d = String(config.cookieDomain || '').replace(/^\./, '').toLowerCase();
  if (!d || !req) return undefined;
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  return host === d || host.endsWith('.' + d) ? '.' + d : undefined;
}

export function ponerCookie(reply, token, expira, req = null) {
  const domain = dominioCookie(req);
  // Con dominio común, se borra a la vez la cookie antigua «solo de este subdominio»: si quedara una vieja con el mismo
  // nombre, el navegador mandaría las dos y la app podría quedarse con la caducada (vuelta a «¿Quién eres?» tras el PIN)
  if (domain) reply.clearCookie(COOKIE, { path: '/' });
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, expires: expira, ...(domain ? { domain } : {}) });
}

// Todas las cookies de sesión que manda el navegador (puede mandar varias con el mismo nombre: de este subdominio y del común)
export function tokensSesion(req) {
  const out = [];
  for (const parte of String((req && req.headers && req.headers.cookie) || '').split(';')) {
    const i = parte.indexOf('='); if (i < 0) continue;
    if (parte.slice(0, i).trim() !== COOKIE) continue;
    let v = parte.slice(i + 1).trim(); try { v = decodeURIComponent(v); } catch (e) { }
    if (v && !out.includes(v)) out.push(v);
  }
  const c = req && req.cookies && req.cookies[COOKIE];
  if (c && !out.includes(c)) out.unshift(c);
  return out;
}

export function quitarCookie(reply, req) {
  reply.clearCookie(COOKIE, { path: '/' });
  const domain = dominioCookie(req);
  if (domain) reply.clearCookie(COOKIE, { path: '/', domain });
}

// Carga el usuario de la sesión (si la hay) en req.user
export async function cargarUsuario(req) {
  // Si el navegador manda varias cookies de sesión, vale la primera que sea una sesión abierta
  const tokens = tokensSesion(req);
  if (!tokens.length) return null;
  for (const token of tokens) {
    const u = await usuarioDeToken(req, token);
    if (u) { req.tokenSesion = token; return u; }
  }
  return null;
}
async function usuarioDeToken(req, token) {
  // una sesión de tablet deja de valer en cuanto se quita la tablet en Ajustes
  const u = await one(`SELECT u.*, r.clave AS rol, r.nombre AS rol_nombre, r.permisos, s.id AS sesion_id, s.expires_at AS sesion_expira, s.mfa_ok, s.tablet_id, t.nombre AS tablet_nombre, t.inactividad AS tablet_inactividad
    FROM sessions s JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id LEFT JOIN tablets t ON t.id=s.tablet_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND u.activo AND u.tenant_id=$2 AND (s.tablet_id IS NULL OR t.activo)`, [sha256(token), req.tenant.id]);
  if (u) u.mfaPendiente = necesitaMfa(req.tenant, u) && !u.mfa_ok;
  if (u) await aplicarVista(req, u);
  return u;
}

// Vista MEC (30/11/2026): administración y oficina pueden ver la app como un mecánico sin cambiar de usuario
// (botón «ADM · MEC» de la barra; el navegador manda la cabecera x-vista: mec). Solo quita permisos: se queda con los
// que tiene a la vez su rol y el rol «mecanico» del taller. La tablet y los mecánicos no cambian.
export const puedeVistaMec = u => !!u && !u.tablet_id && u.rol !== 'mecanico' && tiene(u.permisosReales || u.permisos, 'tiempos.fichar');
async function aplicarVista(req, u) {
  u.permisosReales = u.permisos;
  if (String(req.headers['x-vista'] || '') !== 'mec' || !puedeVistaMec(u)) return;
  const r = await one("SELECT permisos FROM roles WHERE tenant_id=$1 AND clave='mecanico'", [req.tenant.id]);
  const mec = (r && Array.isArray(r.permisos)) ? r.permisos : [];
  u.permisos = mec.filter(p => tiene(u.permisosReales, p));
  u.vista = 'mec';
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
