// Verificación en dos pasos (administración y oficina): después del PIN se pide un código de 6 cifras
// de una app de autenticación (Google/Microsoft Authenticator, TOTP RFC 6238) o enviado al correo.
// Códigos de recuperación de un solo uso y "dispositivo de confianza" durante 30 días.
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { all, one, q } from '../../db.js';
import { requiere, auditar, sha256, necesitaMfa } from '../../auth.js';
import { config } from '../../config.js';
import { enviarCorreo } from '../../n8n.js';

export const modulo = { id: 'seguridad', titulo: 'Seguridad', icono: 'settings', orden: 99, menu: false, permisos: [] };

export const COOKIE_CONF = 'rey_conf';
const DIAS_CONFIANZA = 30;
const MAX_FALLOS = 5;

// ---------- TOTP ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function deBase32(s) {
  const limpio = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const c of limpio) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export function codigoTotp(secreto, paso) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(paso));
  const h = crypto.createHmac('sha1', deBase32(secreto)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const pasoActual = (t = Date.now()) => Math.floor(t / 30000);
// Acepta el código del intervalo actual y el de antes/después (relojes desajustados). Devuelve el paso usado o 0.
export function comprobarTotp(secreto, codigo, ultimo) {
  const p = pasoActual();
  for (const d of [0, -1, 1]) {
    const k = p + d;
    if (k <= Number(ultimo || 0)) continue;
    const c = codigoTotp(secreto, k);
    if (crypto.timingSafeEqual(Buffer.from(c), Buffer.from(codigo))) return k;
  }
  return 0;
}
const nuevosCodigosRecuperacion = () => Array.from({ length: 8 }, () => {
  const s = crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
  return s.slice(0, 4) + '-' + s.slice(4);
});
const huellaRec = c => sha256('rec:' + String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
const ocultarEmail = e => { const [a, b] = String(e || '').split('@'); return b ? a.slice(0, 2) + '•••@' + b : ''; };
const emailDe = u => String((u.config || {}).email || '').trim();

// ---------- Dispositivo de confianza ----------
export async function dispositivoDeConfianza(req, userId) {
  const t = req.cookies && req.cookies[COOKIE_CONF];
  if (!t) return false;
  const d = await one('SELECT id FROM dispositivos_confianza WHERE token_hash=$1 AND user_id=$2 AND expira > now()', [sha256(t), userId]);
  if (!d) return false;
  await q('UPDATE dispositivos_confianza SET ultimo_uso=now() WHERE id=$1', [d.id]);
  return true;
}
async function confiar(req, reply, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + DIAS_CONFIANZA * 864e5);
  await q('INSERT INTO dispositivos_confianza(user_id, token_hash, user_agent, expira) VALUES ($1,$2,$3,$4)', [userId, sha256(token), String(req.headers['user-agent'] || '').slice(0, 200), expira]);
  // como mucho 5 dispositivos por persona
  await q('DELETE FROM dispositivos_confianza WHERE user_id=$1 AND id NOT IN (SELECT id FROM dispositivos_confianza WHERE user_id=$1 ORDER BY created_at DESC LIMIT 5)', [userId]);
  reply.setCookie(COOKIE_CONF, token, { path: '/api', httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, expires: expira });
}

function estado(req) {
  const u = req.user;
  return {
    necesita: necesitaMfa(req.tenant, u), pendiente: !!u.mfaPendiente, configurado: !!u.mfa_activo_en, metodo: u.mfa_metodo || null,
    email: ocultarEmail(emailDe(u)), tieneEmail: !!emailDe(u), recuperacion: (u.mfa_recuperacion || []).length,
    bloqueado: u.mfa_bloqueo && new Date(u.mfa_bloqueo) > new Date() ? u.mfa_bloqueo : null
  };
}

async function sesionVerificada(req, reply, recordar) {
  await q('UPDATE sessions SET mfa_ok=true WHERE id=$1', [req.user.sesion_id]);
  await q('UPDATE users SET mfa_fallos=0, mfa_bloqueo=NULL, mfa_codigo=NULL, mfa_codigo_expira=NULL WHERE id=$1', [req.user.id]);
  if (recordar) await confiar(req, reply, req.user.id);
}
// Cuenta el intento ANTES de comprobar el código (de golpe, en la base): con muchas peticiones a la vez solo se prueban 5;
// el 5.º ya deja bloqueado 15 min (acertar lo desbloquea en sesionVerificada). null = bloqueado.
const reservarIntento = id => one(`UPDATE users SET
    mfa_fallos = CASE WHEN mfa_bloqueo <= now() THEN 1 ELSE mfa_fallos + 1 END,
    mfa_bloqueo = CASE WHEN mfa_bloqueo <= now() THEN NULL WHEN mfa_fallos + 1 >= $2 THEN now() + interval '15 minutes' ELSE mfa_bloqueo END
  WHERE id=$1 AND (mfa_bloqueo IS NULL OR mfa_bloqueo <= now()) RETURNING mfa_fallos`, [id, MAX_FALLOS]);
async function fallo(req, reply, intento, msg) {
  const bloq = intento.mfa_fallos >= MAX_FALLOS;
  await auditar(req.tenant.id, req.user.id, bloq ? 'mfa_bloqueado' : 'mfa_fallido');
  return reply.code(401).send({ ok: false, error: bloq ? 'Demasiados intentos. Espera 15 minutos.' : msg || 'Código incorrecto' });
}

async function enviarCodigoCorreo(req) {
  const u = req.user, email = emailDe(u);
  if (!email) return { ok: false, error: 'No tienes correo en tu ficha. Pide a administración que lo añada.' };
  if (u.mfa_codigo_enviado && Date.now() - new Date(u.mfa_codigo_enviado) < 60000) return { ok: false, error: 'Espera un minuto antes de pedir otro código' };
  const codigo = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await q("UPDATE users SET mfa_codigo=$1, mfa_codigo_expira=now() + interval '10 minutes', mfa_codigo_enviado=now() WHERE id=$2", [sha256('mail:' + u.id + ':' + codigo), u.id]);
  const r = await enviarCorreo(req.tenant, {
    para: email, remitente: 'App ' + req.tenant.nombre, asunto: 'Tu código de acceso a la App ' + req.tenant.nombre + ': ' + codigo,
    texto: 'Hola, ' + String(u.nombre || '').split(' ')[0] + ':\n\nTu código para entrar en la App ' + req.tenant.nombre + ' es:\n\n    ' + codigo + '\n\nCaduca en 10 minutos. Si no has sido tú, no hagas nada y avisa a administración: alguien conoce tu PIN.\n\n--\nEnviado desde la App ' + req.tenant.nombre + '.'
  }).catch(() => ({ ok: false }));
  if (!r.ok) return { ok: false, error: 'No se ha podido enviar el correo. Prueba con la app de autenticación o un código de recuperación.' };
  return { ok: true, email: ocultarEmail(email) };
}
function codigoCorreoOk(u, codigo) {
  return u.mfa_codigo && u.mfa_codigo_expira && new Date(u.mfa_codigo_expira) > new Date() && u.mfa_codigo === sha256('mail:' + u.id + ':' + codigo);
}

export function registrar(app) {
  const pend = { preHandler: requiere(null, { sinMfa: true }) };
  const lim = s => String(s || '').replace(/\s+/g, '');

  app.get('/api/2fa', pend, async req => ({ ok: true, ...estado(req) }));

  // ----- Configurar -----
  // 1) app de autenticación: se genera la clave y el QR; se confirma con el primer código
  app.post('/api/2fa/configurar/app', pend, async (req, reply) => {
    const u = req.user;
    if (u.mfa_activo_en && u.mfaPendiente) return reply.code(403).send({ ok: false, error: 'Primero verifica tu acceso' });
    const secreto = base32(crypto.randomBytes(20));
    await q('UPDATE users SET mfa_secreto_nuevo=$1 WHERE id=$2', [secreto, u.id]);
    const etiqueta = encodeURIComponent('App ' + req.tenant.nombre + ':' + u.usuario);
    const uri = 'otpauth://totp/' + etiqueta + '?secret=' + secreto + '&issuer=' + encodeURIComponent('App ' + req.tenant.nombre) + '&algorithm=SHA1&digits=6&period=30';
    const svg = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { ok: true, secreto: secreto.replace(/(.{4})/g, '$1 ').trim(), uri, qr: svg };
  });
  // 2) por correo: se envía un código para comprobar que llega
  app.post('/api/2fa/configurar/correo', pend, async (req, reply) => {
    if (req.user.mfa_activo_en && req.user.mfaPendiente) return reply.code(403).send({ ok: false, error: 'Primero verifica tu acceso' });
    const r = await enviarCodigoCorreo(req);
    return r.ok ? r : reply.code(400).send(r);
  });
  app.post('/api/2fa/configurar/confirmar', pend, async (req, reply) => {
    const u = req.user, b = req.body || {};
    if (u.mfa_activo_en && u.mfaPendiente) return reply.code(403).send({ ok: false, error: 'Primero verifica tu acceso' });
    const codigo = lim(b.codigo), metodo = b.metodo === 'correo' ? 'correo' : 'totp';
    if (!/^\d{6}$/.test(codigo)) return reply.code(400).send({ ok: false, error: 'El código tiene 6 números' });
    const intento = await reservarIntento(u.id);
    if (!intento) return reply.code(429).send({ ok: false, error: 'Demasiados intentos. Espera 15 minutos.' });
    let paso = 0;
    if (metodo === 'totp') {
      if (!u.mfa_secreto_nuevo) return reply.code(400).send({ ok: false, error: 'Empieza de nuevo la configuración' });
      paso = comprobarTotp(u.mfa_secreto_nuevo, codigo, 0);
      if (!paso) return fallo(req, reply, intento, 'Código incorrecto. Comprueba que la hora del móvil es automática.');
    } else if (!codigoCorreoOk(u, codigo)) return fallo(req, reply, intento, 'Código incorrecto o caducado');
    const rec = nuevosCodigosRecuperacion();
    await q(`UPDATE users SET mfa_metodo=$1, mfa_secreto=$2, mfa_secreto_nuevo=NULL, mfa_activo_en=now(), mfa_ultimo_paso=$3, mfa_recuperacion=$4 WHERE id=$5`,
      [metodo, metodo === 'totp' ? u.mfa_secreto_nuevo : null, paso, rec.map(huellaRec), u.id]);
    await sesionVerificada(req, reply, b.recordar !== false);
    await auditar(req.tenant.id, u.id, 'mfa_activado', { metodo });
    return { ok: true, recuperacion: rec };
  });

  // ----- Verificar al entrar -----
  app.post('/api/2fa/correo', pend, async (req, reply) => {
    const r = await enviarCodigoCorreo(req);
    return r.ok ? r : reply.code(400).send(r);
  });
  app.post('/api/2fa/verificar', pend, async (req, reply) => {
    const u = req.user, b = req.body || {};
    if (!u.mfaPendiente) return { ok: true };
    if (!u.mfa_activo_en) return reply.code(400).send({ ok: false, error: 'Primero configura la verificación', configurar: true });
    const intento = await reservarIntento(u.id);
    if (!intento) return reply.code(429).send({ ok: false, error: 'Demasiados intentos. Espera 15 minutos.' });
    const codigo = lim(b.codigo).toUpperCase();
    let como = '';
    if (/^\d{6}$/.test(codigo)) {
      if (u.mfa_metodo === 'totp' && u.mfa_secreto) {
        const paso = comprobarTotp(u.mfa_secreto, codigo, u.mfa_ultimo_paso);
        if (paso) { await q('UPDATE users SET mfa_ultimo_paso=$1 WHERE id=$2', [paso, u.id]); como = 'app'; }
      }
      if (!como && codigoCorreoOk(u, codigo)) como = 'correo';
    } else if (/^[A-F0-9]{4}-?[A-F0-9]{4}$/.test(codigo)) {
      const h = huellaRec(codigo);
      if ((u.mfa_recuperacion || []).includes(h)) {
        await q('UPDATE users SET mfa_recuperacion=array_remove(mfa_recuperacion, $1) WHERE id=$2', [h, u.id]);
        como = 'recuperacion';
      }
    }
    if (!como) return fallo(req, reply, intento);
    await sesionVerificada(req, reply, b.recordar !== false);
    await auditar(req.tenant.id, u.id, 'mfa_ok', { como });
    return { ok: true, quedan: como === 'recuperacion' ? (u.mfa_recuperacion || []).length - 1 : undefined };
  });

  // ----- Ya verificado: códigos nuevos, dispositivos -----
  const ok = { preHandler: requiere() };
  app.post('/api/2fa/recuperacion', ok, async req => {
    const rec = nuevosCodigosRecuperacion();
    await q('UPDATE users SET mfa_recuperacion=$1 WHERE id=$2', [rec.map(huellaRec), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'mfa_recuperacion');
    return { ok: true, recuperacion: rec };
  });
  app.get('/api/2fa/dispositivos', ok, async req => {
    const ds = await all('SELECT id, user_agent, created_at, expira, ultimo_uso FROM dispositivos_confianza WHERE user_id=$1 AND expira > now() ORDER BY created_at DESC', [req.user.id]);
    return { ok: true, dispositivos: ds };
  });
  app.delete('/api/2fa/dispositivos', ok, async (req, reply) => {
    await q('DELETE FROM dispositivos_confianza WHERE user_id=$1', [req.user.id]);
    reply.clearCookie(COOKIE_CONF, { path: '/api' });
    await auditar(req.tenant.id, req.user.id, 'mfa_olvidar_dispositivos');
    return { ok: true };
  });

  // Cambiar de móvil o de forma de verificación: se borra la configuración y se vuelve a hacer ahora mismo
  app.post('/api/2fa/cambiar', ok, async req => {
    await q(`UPDATE users SET mfa_metodo=NULL, mfa_secreto=NULL, mfa_secreto_nuevo=NULL, mfa_activo_en=NULL, mfa_ultimo_paso=0, mfa_recuperacion='{}' WHERE id=$1`, [req.user.id]);
    await q('DELETE FROM dispositivos_confianza WHERE user_id=$1', [req.user.id]);
    await q('UPDATE sessions SET mfa_ok=false WHERE user_id=$1', [req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'mfa_reiniciado', { nombre: req.user.nombre, propio: true });
    return { ok: true };
  });
  app.get('/api/2fa/mio', ok, async req => {
    const ds = await all('SELECT id, user_agent, created_at, expira, ultimo_uso FROM dispositivos_confianza WHERE user_id=$1 AND expira > now() ORDER BY created_at DESC', [req.user.id]);
    return { ok: true, ...estado(req), desde: req.user.mfa_activo_en, dispositivos: ds };
  });

  // ----- Administración: reiniciar la verificación de alguien (móvil perdido) -----
  app.post('/api/admin/usuarios/:id/reiniciar-2fa', { preHandler: requiere('admin.usuarios') }, async (req, reply) => {
    const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!u) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (u.id === req.user.id) return reply.code(400).send({ ok: false, error: 'La tuya la puedes cambiar desde tu propio acceso' });
    await q(`UPDATE users SET mfa_metodo=NULL, mfa_secreto=NULL, mfa_secreto_nuevo=NULL, mfa_activo_en=NULL, mfa_ultimo_paso=0, mfa_recuperacion='{}', mfa_fallos=0, mfa_bloqueo=NULL, mfa_codigo=NULL WHERE id=$1`, [u.id]);
    await q('DELETE FROM dispositivos_confianza WHERE user_id=$1', [u.id]);
    await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    await auditar(req.tenant.id, req.user.id, 'mfa_reiniciado', { id: u.id, nombre: u.nombre });
    return { ok: true };
  });
}
