// Notificaciones nativas para la app instalada «Reyman» en iPhone/iPad (APNs de Apple, 20/11/2026).
// Sin dependencias: HTTP/2 de Node y token JWT ES256 firmado con la clave .p8 (Ajustes → Notificaciones del iPhone).
// Coste: 0 € (APNs es gratis con la cuenta de desarrollador que ya tiene el taller).
import http2 from 'node:http2';
import crypto from 'node:crypto';
import { one, all, q } from './db.js';

let cfgCache = { t: 0, v: null };
export async function apnsConfig(fresco = false) {
  if (!fresco && Date.now() - cfgCache.t < 60e3) return cfgCache.v;
  const r = await one('SELECT key_id, team_id, bundle, entorno, p8, actualizado_en FROM push_apns WHERE id=1').catch(() => null);
  cfgCache = { t: Date.now(), v: r || null };
  return cfgCache.v;
}
export function limpiarCacheApns() { cfgCache = { t: 0, v: null }; jwtCache = { k: '', t: 0, v: '' }; }

// La clave .p8 tiene que ser una clave EC P-256 de Apple
export function validarP8(p8) {
  const k = crypto.createPrivateKey(String(p8 || '').trim());
  if (k.asymmetricKeyType !== 'ec') throw new Error('No es una clave de Apple válida (.p8)');
  return String(p8).trim() + '\n';
}

let jwtCache = { k: '', t: 0, v: '' };
function token(cfg) {
  const k = cfg.key_id + cfg.team_id;
  if (jwtCache.k === k && Date.now() - jwtCache.t < 40 * 60e3) return jwtCache.v; // Apple: renovar entre 20 y 60 min
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const datos = b64({ alg: 'ES256', kid: cfg.key_id }) + '.' + b64({ iss: cfg.team_id, iat: Math.floor(Date.now() / 1000) });
  const firma = crypto.sign('sha256', Buffer.from(datos), { key: cfg.p8, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwtCache = { k, t: Date.now(), v: datos + '.' + firma };
  return jwtCache.v;
}

function enviarUno(sesion, cfg, tk, cuerpo) {
  return new Promise(res => {
    const r = sesion.request({
      ':method': 'POST', ':path': '/3/device/' + tk, authorization: 'bearer ' + token(cfg),
      'apns-topic': cfg.bundle, 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600),
      'content-type': 'application/json'
    });
    let estado = 0, datos = '';
    r.setTimeout(15000, () => { r.close(); res({ estado: 0, motivo: 'tiempo agotado' }); });
    r.on('response', h => { estado = h[':status']; });
    r.on('data', d => { datos += d; });
    r.on('end', () => { let motivo = ''; try { motivo = JSON.parse(datos || '{}').reason || ''; } catch (e) { /* sin cuerpo */ } res({ estado, motivo }); });
    r.on('error', e => res({ estado: 0, motivo: e.message }));
    r.end(cuerpo);
  });
}

// payload como el de Web Push: { titulo, cuerpo, url, tag }
export async function enviarNativo(userIds, payload) {
  if (!userIds.length) return 0;
  const cfg = await apnsConfig();
  if (!cfg) return 0;
  const tokens = await all("SELECT id, token FROM push_nativo WHERE plataforma='ios' AND user_id = ANY($1)", [userIds]);
  if (!tokens.length) return 0;
  const cuerpo = JSON.stringify({
    aps: { alert: { title: String(payload.titulo || 'App Reyman').slice(0, 120), body: String(payload.cuerpo || '').slice(0, 400) }, sound: 'default', ...(payload.tag ? { 'thread-id': String(payload.tag).slice(0, 60) } : {}) },
    url: payload.url || '/'
  });
  const host = cfg.entorno === 'development' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  let sesion;
  try { sesion = http2.connect(host); } catch (e) { return 0; }
  sesion.on('error', () => {});
  let n = 0;
  try {
    for (const t of tokens) {
      const r = await enviarUno(sesion, cfg, t.token, cuerpo);
      if (r.estado === 200) { n++; await q('UPDATE push_nativo SET ultimo_envio=now(), ultimo_error=NULL WHERE id=$1', [t.id]); }
      else if (r.estado === 410 || ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(r.motivo)) await q('DELETE FROM push_nativo WHERE id=$1', [t.id]);
      else await q('UPDATE push_nativo SET ultimo_error=$2 WHERE id=$1', [t.id, (r.estado + ' ' + r.motivo).trim().slice(0, 200)]);
    }
  } finally { sesion.close(); }
  return n;
}
