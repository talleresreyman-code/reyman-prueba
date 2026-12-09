import webpush from 'web-push';
import { all, q } from './db.js';
import { config } from './config.js';
import { tiene } from './permisos.js';
import { esHorarioLaboral } from './horario.js';
import { enviarNativo } from './push-apns.js';

const activo = !!(config.vapidPublic && config.vapidPrivate);
if (activo) webpush.setVapidDetails(config.vapidSubject, config.vapidPublic, config.vapidPrivate);
export const pushActivo = () => activo;

async function enviarA(subs, payload) {
  let n = 0;
  await Promise.all(subs.map(async s => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 3600 }); n++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subs WHERE id=$1', [s.id]); }
  }));
  return n;
}

/**
 * Envía una notificación a los usuarios de un taller.
 * filtro: { permiso?: 'avisos.push', userIds?: [..] }
 * Los usuarios con config.solo_horario=true solo la reciben en horario laboral (desconexión digital).
 */
export async function notificar(tenant, filtro, payload) {
  // la notificación de un aviso abre ese aviso con sus botones (no la lista entera)
  const av = /^aviso-(\d+)$/.exec(String(payload.tag || ''));
  if (av && (!payload.url || payload.url === '/#/avisos')) payload = { ...payload, url: '/#/avisos/' + av[1] };
  const users = await all(`SELECT u.id, u.config, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo`, [tenant.id]);
  let laboral = null;
  const ids = [];
  for (const u of users) {
    if (filtro.permiso && !tiene(u.permisos, filtro.permiso)) continue;
    if (filtro.userIds && !filtro.userIds.includes(u.id)) continue;
    if ((u.config || {}).prueba) continue;   // usuario de prueba: nunca recibe notificaciones
    if ((u.config || {}).solo_horario) {
      if (laboral === null) laboral = await esHorarioLaboral(tenant);
      if (!laboral) continue;
    }
    ids.push(u.id);
  }
  if (!ids.length) return 0;
  let n = 0;
  if (activo) n += await enviarA(await all('SELECT * FROM push_subs WHERE user_id = ANY($1)', [ids]), payload);
  // app instalada «Reyman» en iPhone/iPad (APNs): dentro de la app no hay Web Push
  n += await enviarNativo(ids, payload).catch(() => 0);
  return n;
}
