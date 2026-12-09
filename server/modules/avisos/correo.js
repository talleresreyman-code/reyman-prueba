// Avisos por correo electrónico: cada persona elige qué avisos quiere recibir también en su correo
// (por tipo y prioridad) y cómo: al momento, en un resumen diario o mixto (urgentes al momento y el resto en el resumen).
// Se envía desde el Gmail del taller a través de n8n (enviarCorreo). Preferencias en users.config.correoAvisos.
// Cubre TODOS los avisos de la app (puntualidad, albaranes, presupuestos, citas, clientes, sistema, Vigilante, informes…).
import { all, one, q } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { enviarCorreo } from '../../n8n.js';
import { config } from '../../config.js';

export const GRUPOS = {
  puntualidad: 'Puntualidad y jornada', clientes: 'Clientes', citas: 'Citas', presupuestos: 'Presupuestos / OT', recambios: 'Recambios y albaranes',
  correo: 'Correo', sistema: 'Sistema', informes: 'Informes', vigilante: 'Vigilante IA'
};
export const grupoDe = a => a.origen === 'Puntualidad' || String(a.ref || '').startsWith('punt:') ? 'puntualidad' : (GRUPOS[a.categoria] ? a.categoria : 'sistema');
const BASE = { activo: false, email: '', grupos: Object.keys(GRUPOS), prioridades: ['urgente', 'normal'], modo: 'mixto', hora: '18:00' };
export const prefsDe = u => Object.assign({}, BASE, ((u && u.config) || {}).correoAvisos || {});
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PRIO = { urgente: '🔴 Urgente', normal: '🟡 Normal', info: '🔵 Para saber' };
const ahoraMadrid = () => { const d = new Date(); return { dia: d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }), hm: d.toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }) }; };

function cuerpo(tenant, avisos, titulo) {
  const url = (config.urlPublica || '') + '/#/avisos';
  const texto = titulo + '\n\n' + avisos.map(a => '• ' + (PRIO[a.prioridad] || '') + ' · ' + a.titulo + (a.detalle ? '\n  ' + String(a.detalle).replace(/\n/g, '\n  ') : '')).join('\n\n') + '\n\nVer en la app: ' + url + '\n\nPuedes cambiar qué avisos te llegan por correo en la app: Avisos → ✉️.';
  const html = '<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:640px;color:#1F2732">' +
    '<div style="background:#005898;color:#fff;padding:12px 16px;border-radius:10px 10px 0 0;font-weight:700">🔔 ' + esc(titulo) + '</div>' +
    '<div style="border:1px solid #dfe3e8;border-top:0;border-radius:0 0 10px 10px;padding:6px 16px 14px">' +
    avisos.map(a => '<div style="padding:10px 0;border-bottom:1px solid #eef0f3"><div style="font-size:12px;color:#6b7480">' + esc(PRIO[a.prioridad] || '') + ' · ' + esc(GRUPOS[grupoDe(a)]) + ' · ' + new Date(a.created_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</div>' +
      '<div style="font-weight:700;margin:2px 0">' + esc(a.titulo) + '</div>' + (a.detalle ? '<div style="white-space:pre-wrap;font-size:14px">' + esc(a.detalle) + '</div>' : '') + '</div>').join('') +
    '<p style="margin:14px 0 0"><a href="' + esc(url) + '" style="background:#005898;color:#fff;padding:9px 14px;border-radius:8px;text-decoration:none;font-weight:700">Abrir los avisos en la app</a></p>' +
    '<p style="font-size:12px;color:#6b7480;margin-top:14px">Te llega porque lo tienes activado en la app (Avisos → ✉️). Desde ahí puedes cambiar qué avisos recibes o desactivarlo.</p></div></div>';
  return { texto, html };
}

const coincide = (p, a, enResumen) => {
  if (!p.grupos.includes(grupoDe(a)) || !p.prioridades.includes(a.prioridad)) return false;
  if (p.modo === 'inmediato') return !enResumen;
  if (p.modo === 'resumen') return enResumen;
  return enResumen ? a.prioridad !== 'urgente' : a.prioridad === 'urgente'; // mixto
};

async function destinatarios(tenantId) {
  const us = await all(`SELECT u.id, u.nombre, u.config, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND u.config ? 'correoAvisos'`, [tenantId]);
  return us.filter(u => tiene(u.permisos, 'avisos.ver') && !(u.config || {}).prueba).map(u => ({ id: u.id, nombre: u.nombre, p: prefsDe(u) })).filter(u => u.p.activo && emailOk(u.p.email));
}

// Cada minuto: correos al momento (agrupando los de ese minuto por persona) y resúmenes diarios a su hora
export async function tareaCorreoAvisos() {
  // los avisos se miran con 2 minutos de margen: algunos se crean y se completan enseguida (p. ej. el informe de la IA)
  const nuevos = await all(`SELECT * FROM avisos WHERE NOT correo_revisado AND created_at < now() - interval '2 minutes' ORDER BY id LIMIT 300`);
  const porTenant = {};
  for (const a of nuevos) (porTenant[a.tenant_id] = porTenant[a.tenant_id] || []).push(a);
  for (const [tid, avs] of Object.entries(porTenant)) {
    const tenant = await one('SELECT * FROM tenants WHERE id=$1', [tid]);
    const dest = tenant ? await destinatarios(tenant.id) : [];
    for (const u of dest) {
      const suyos = avs.filter(a => coincide(u.p, a, false));
      if (!suyos.length) continue;
      const titulo = suyos.length === 1 ? suyos[0].titulo : suyos.length + ' avisos nuevos en la app';
      const c = cuerpo(tenant, suyos, suyos.length === 1 ? 'Aviso de la app' : suyos.length + ' avisos nuevos');
      const r = await enviarCorreo(tenant, { para: u.p.email.trim(), asunto: '[App ' + tenant.nombre + '] ' + titulo.replace(/\s+/g, ' ').slice(0, 140), texto: c.texto, html: c.html, remitente: 'App ' + tenant.nombre });
      await q('INSERT INTO avisos_correo(tenant_id,user_id,tipo,n,ok,error) VALUES ($1,$2,$3,$4,$5,$6)', [tenant.id, u.id, 'inmediato', suyos.length, !!r.ok, r.ok ? '' : String(r.error || '').slice(0, 200)]);
    }
    await q('UPDATE avisos SET correo_revisado=true WHERE id = ANY($1::int[])', [avs.map(a => a.id)]);
  }
  // Resúmenes diarios
  const { dia, hm } = ahoraMadrid();
  for (const tenant of await all('SELECT * FROM tenants WHERE activo')) {
    for (const u of await destinatarios(tenant.id)) {
      if (u.p.modo === 'inmediato' || hm < u.p.hora) continue;
      if (await one(`SELECT 1 FROM avisos_correo WHERE tenant_id=$1 AND user_id=$2 AND tipo='resumen' AND dia=$3`, [tenant.id, u.id, dia])) continue;
      const ult = await one(`SELECT max(enviado_en) AS f FROM avisos_correo WHERE tenant_id=$1 AND user_id=$2 AND tipo='resumen'`, [tenant.id, u.id]);
      const desde = ult && ult.f ? ult.f : new Date(Date.now() - 864e5);
      const avs = (await all('SELECT * FROM avisos WHERE tenant_id=$1 AND created_at > $2 ORDER BY created_at', [tenant.id, desde])).filter(a => coincide(u.p, a, true));
      let r = { ok: true };
      if (avs.length) {
        const c = cuerpo(tenant, avs, 'Resumen de avisos del día (' + avs.length + ')');
        r = await enviarCorreo(tenant, { para: u.p.email.trim(), asunto: '[App ' + tenant.nombre + '] Resumen de avisos: ' + avs.length, texto: c.texto, html: c.html, remitente: 'App ' + tenant.nombre });
      }
      await q('INSERT INTO avisos_correo(tenant_id,user_id,tipo,dia,n,ok,error) VALUES ($1,$2,$3,$4,$5,$6,$7)', [tenant.id, u.id, 'resumen', dia, avs.length, !!r.ok, r.ok ? '' : String(r.error || '').slice(0, 200)]);
    }
  }
}

export function registrarCorreo(app) {
  const ver = { preHandler: requiere('avisos.ver') };
  app.get('/api/avisos/correo', ver, async req => {
    const u = await one('SELECT config FROM users WHERE id=$1', [req.user.id]);
    const p = prefsDe(u);
    if (!p.email) p.email = ((u && u.config) || {}).email || '';
    const ult = await all('SELECT tipo, n, ok, error, enviado_en FROM avisos_correo WHERE tenant_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 5', [req.tenant.id, req.user.id]);
    return { ok: true, prefs: p, grupos: GRUPOS, ultimos: ult };
  });
  app.post('/api/avisos/correo', ver, async (req, reply) => {
    const b = req.body || {};
    const email = String(b.email || '').trim().slice(0, 200);
    if (b.activo && !emailOk(email)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
    const p = { activo: !!b.activo, email, grupos: (Array.isArray(b.grupos) ? b.grupos : []).filter(g => GRUPOS[g]), prioridades: (Array.isArray(b.prioridades) ? b.prioridades : []).filter(x => PRIO[x]),
      modo: ['inmediato', 'resumen', 'mixto'].includes(b.modo) ? b.modo : 'mixto', hora: /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hora || '') ? b.hora : '18:00' };
    if (p.activo && (!p.grupos.length || !p.prioridades.length)) return reply.code(400).send({ ok: false, error: 'Elige al menos un tipo de aviso y una prioridad' });
    await q(`UPDATE users SET config = config || jsonb_build_object('correoAvisos', $1::jsonb) WHERE id=$2 AND tenant_id=$3`, [JSON.stringify(p), req.user.id, req.tenant.id]);
    return { ok: true, prefs: p };
  });
  // Correo de prueba para comprobar que llega
  app.post('/api/avisos/correo/prueba', ver, async (req, reply) => {
    const email = String((req.body || {}).email || '').trim();
    if (!emailOk(email)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
    const c = cuerpo(req.tenant, [{ prioridad: 'normal', categoria: 'sistema', origen: 'App', titulo: 'Correo de prueba', detalle: 'Si lees esto, los avisos de la app te llegarán a este correo.', created_at: new Date() }], 'Prueba de avisos por correo');
    const r = await enviarCorreo(req.tenant, { para: email, asunto: '[App ' + req.tenant.nombre + '] Prueba de avisos por correo', texto: c.texto, html: c.html, remitente: 'App ' + req.tenant.nombre });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'No se pudo enviar' });
    return { ok: true };
  });
}
