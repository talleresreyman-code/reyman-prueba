import { all, one, q } from '../../db.js';
import { hashPin, pinOk, pinValido, crearSesion, ponerCookie, requiere, auditar, COOKIE, sha256, necesitaMfa } from '../../auth.js';
import { dispositivoDeConfianza } from '../seguridad/routes.js';
import { tenantPublico } from '../../tenants.js';
import { PERMISOS, tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { notificar, pushActivo } from '../../push.js';
import { tabletDe, tabletInvalida, tabletPublica, HORAS_SESION_TABLET } from '../tablet/routes.js';

export const modulo = { id: 'core' };

export function registrar(app, { modulos }) {
  // Datos para la pantalla de entrada
  // En la tablet del taller solo aparecen quienes no necesitan verificación en dos pasos (mecánicos)
  app.get('/api/publico', async req => {
    const tablet = await tabletDe(req);
    let users = await all('SELECT u.usuario, u.nombre, u.config, (u.pin_hash IS NOT NULL) AS tiene_pin, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo ORDER BY u.nombre', [req.tenant.id]);
    if (tablet) users = users.filter(u => !necesitaMfa(req.tenant, u));
    return { ok: true, taller: tenantPublico(req.tenant), usuarios: users.map(u => ({ usuario: u.usuario, nombre: u.nombre, tienePin: u.tiene_pin, prueba: !!(u.config || {}).prueba })), vapid: tablet ? null : (config.vapidPublic || null),
      tablet: tabletPublica(tablet), tabletInvalida: tabletInvalida(req, tablet) };
  });

  async function entrar(req, reply, crear) {
    const { usuario, pin } = req.body || {};
    const u = await one('SELECT * FROM users WHERE tenant_id=$1 AND usuario=$2 AND activo', [req.tenant.id, String(usuario || '')]);
    if (!u) return reply.code(404).send({ ok: false, error: 'Usuario no encontrado' });
    if (!pinValido(pin)) return reply.code(400).send({ ok: false, error: 'El PIN tiene que tener de 4 a 6 números' });
    const rol = await one('SELECT permisos FROM roles WHERE id=$1', [u.role_id]);
    const necesita = necesitaMfa(req.tenant, { permisos: rol ? rol.permisos : [] });
    // Tablet del taller: solo mecánicos; administración y oficina entran desde su móvil u ordenador
    const tablet = await tabletDe(req);
    if (tabletInvalida(req, tablet)) return reply.code(401).send({ ok: false, error: 'Esta tablet ya no está autorizada. Pide en oficina que la vuelvan a autorizar.', tabletInvalida: true });
    if (tablet && necesita) return reply.code(403).send({ ok: false, error: 'En la tablet del taller no se puede entrar con este usuario. Usa tu móvil o el ordenador.' });
    if (crear) {
      if (u.pin_hash) return reply.code(409).send({ ok: false, error: 'Este usuario ya tiene PIN. Si no lo recuerdas, pide que te lo reinicien.' });
      await q('UPDATE users SET pin_hash=$1, pin_fallos=0, bloqueo_hasta=NULL WHERE id=$2', [hashPin(pin), u.id]);
      await auditar(u.tenant_id, u.id, 'crear_pin', tablet ? { tablet: tablet.nombre } : {});
    } else {
      if (!u.pin_hash) return reply.code(409).send({ ok: false, error: 'Primero tienes que crear tu PIN', crearPin: true });
      if (u.bloqueo_hasta && new Date(u.bloqueo_hasta) > new Date()) return reply.code(429).send({ ok: false, error: 'Demasiados intentos. Espera 15 minutos.' });
      if (!pinOk(pin, u.pin_hash)) {
        const f = u.pin_fallos + 1;
        await auditar(u.tenant_id, u.id, f >= 5 ? 'pin_bloqueado' : 'pin_fallido');
        await q('UPDATE users SET pin_fallos=$1, bloqueo_hasta=$2 WHERE id=$3', [f >= 5 ? 0 : f, f >= 5 ? new Date(Date.now() + 15 * 60000) : null, u.id]);
        return reply.code(401).send({ ok: false, error: 'PIN incorrecto' });
      }
      await q('UPDATE users SET pin_fallos=0, bloqueo_hasta=NULL WHERE id=$1', [u.id]);
      await auditar(u.tenant_id, u.id, 'entrar', tablet ? { tablet: tablet.nombre } : {});
    }
    // Administración y oficina: además del PIN, verificación en dos pasos (salvo en un dispositivo de confianza)
    const mfaOk = !necesita || await dispositivoDeConfianza(req, u.id);
    const s = await crearSesion(u.id, req.headers['user-agent'], mfaOk, tablet ? { tabletId: tablet.id, horas: HORAS_SESION_TABLET } : {});
    if (tablet) await q('UPDATE tablets SET ultimo_uso=now() WHERE id=$1', [tablet.id]);
    ponerCookie(reply, s.token, s.expira);
    return { ok: true, nombre: u.nombre, mfa: necesita && !mfaOk ? (u.mfa_activo_en ? 'verificar' : 'configurar') : null };
  }
  app.post('/api/entrar', (req, reply) => entrar(req, reply, false));
  app.post('/api/crear-pin', (req, reply) => entrar(req, reply, true));

  app.post('/api/salir', async (req, reply) => {
    const t = req.cookies[COOKIE];
    if (t) await q('DELETE FROM sessions WHERE token_hash=$1', [sha256(t)]);
    const ep = (req.body || {}).endpoint;
    if (ep && req.user) await q('DELETE FROM push_subs WHERE endpoint=$1 AND user_id=$2', [ep, req.user.id]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  // Quién soy y qué módulos puedo usar
  app.get('/api/yo', { preHandler: requiere(null, { sinMfa: true }) }, async req => {
    const u = req.user;
    if (u.mfaPendiente) return { ok: true, mfa: u.mfa_activo_en ? 'verificar' : 'configurar', yo: { id: u.id, nombre: u.nombre, usuario: u.usuario }, taller: tenantPublico(req.tenant) };
    const mods = modulos.filter(m => m.menu && (!m.permisos || m.permisos.some(p => tiene(u.permisos, p))) && (!m.visible || m.visible(req.tenant, u)))
      .map(m => ({ id: m.id, titulo: m.titulo, corto: m.corto || m.titulo, icono: m.icono, orden: m.orden || 50 }))
      .sort((a, b) => a.orden - b.orden);
    const tablet = u.tablet_id ? { id: u.tablet_id, nombre: u.tablet_nombre, inactividad: u.tablet_inactividad } : null;
    return { ok: true, yo: { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol, rolNombre: u.rol_nombre, permisos: u.permisos, config: u.config, prueba: !!(u.config || {}).prueba }, modulos: mods, taller: tenantPublico(req.tenant), push: tablet ? false : pushActivo(), tablet };
  });

  // Notificaciones push
  app.post('/api/push/suscribir', { preHandler: requiere() }, async (req, reply) => {
    const s = (req.body || {}).subscription || {};
    if (req.user.tablet_id) return reply.code(400).send({ ok: false, error: 'La tablet del taller no recibe notificaciones personales' });
    if (!/^https:\/\//.test(s.endpoint || '') || !s.keys || !s.keys.p256dh || !s.keys.auth) return reply.code(400).send({ ok: false, error: 'Suscripción no válida' });
    await q(`INSERT INTO push_subs(user_id, endpoint, keys) VALUES ($1,$2,$3)
      ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id, keys=EXCLUDED.keys`, [req.user.id, s.endpoint, s.keys]);
    return { ok: true };
  });
  app.post('/api/push/prueba', { preHandler: requiere() }, async req => {
    const n = await notificar(req.tenant, { userIds: [req.user.id] }, { titulo: 'App Reyman', cuerpo: 'Las notificaciones funcionan ✅', url: '/' });
    return { ok: true, enviadas: n };
  });

  // ---------- Administración ----------
  const adm = { preHandler: requiere('admin.usuarios') };
  app.get('/api/admin/usuarios', adm, async req => {
    const us = await all(`SELECT u.id, u.usuario, u.nombre, u.activo, u.config, (u.pin_hash IS NOT NULL) AS tiene_pin, (u.mfa_activo_en IS NOT NULL) AS mfa, u.mfa_metodo, r.id AS role_id, r.nombre AS rol, r.permisos AS rol_permisos
      FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 ORDER BY u.activo DESC, u.nombre`, [req.tenant.id]);
    const roles = await all('SELECT id, clave, nombre, permisos FROM roles WHERE tenant_id=$1 ORDER BY id', [req.tenant.id]);
    return { ok: true, usuarios: us, roles, permisos: PERMISOS };
  });
  function limpiarConfig(c) {
    const o = {};
    if (Array.isArray(c.situaciones)) o.situaciones = c.situaciones.map(String).filter(Boolean);
    if (typeof c.solo_horario === 'boolean') o.solo_horario = c.solo_horario;
    // usuario de prueba: no firma acuerdo, no recibe ni genera avisos, notificaciones ni correos y no cuenta en los indicadores
    if (typeof c.prueba === 'boolean') o.prueba = c.prueba;
    if (typeof c.movil === 'string') { const m = c.movil.replace(/[^\d+]/g, '').replace(/^\+?34(?=\d{9}$)/, '').slice(0, 15); if (!m || /^[67]\d{8}$/.test(m) || /^\+\d{8,14}$/.test(m)) o.movil = m; }
    if (typeof c.email === 'string') { const e = c.email.trim().toLowerCase().slice(0, 120); if (!e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) o.email = e; }
    return o;
  }
  app.post('/api/admin/usuarios', adm, async (req, reply) => {
    const b = req.body || {};
    if (b.config && typeof b.config.email === 'string' && b.config.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.config.email.trim())) return reply.code(400).send({ ok: false, error: 'El correo no es válido' });
    if (b.config && typeof b.config.movil === 'string' && b.config.movil.trim() && !limpiarConfig({ movil: b.config.movil }).movil) return reply.code(400).send({ ok: false, error: 'El móvil no es válido (9 cifras, empieza por 6 o 7)' });
    const usuario = String(b.usuario || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!usuario || !String(b.nombre || '').trim()) return reply.code(400).send({ ok: false, error: 'Falta usuario o nombre' });
    const rol = await one('SELECT id FROM roles WHERE id=$1 AND tenant_id=$2', [b.role_id, req.tenant.id]);
    if (!rol) return reply.code(400).send({ ok: false, error: 'Rol no válido' });
    try {
      const u = await one('INSERT INTO users(tenant_id,usuario,nombre,role_id,config) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.tenant.id, usuario, String(b.nombre).trim(), rol.id, limpiarConfig(b.config || {})]);
      await auditar(req.tenant.id, req.user.id, 'crear_usuario', { usuario, nombre: String(b.nombre).trim() });
      return { ok: true, id: u.id };
    } catch (e) { return reply.code(409).send({ ok: false, error: 'Ya existe ese usuario' }); }
  });
  app.patch('/api/admin/usuarios/:id', adm, async (req, reply) => {
    const b = req.body || {};
    if (b.config && typeof b.config.email === 'string' && b.config.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.config.email.trim())) return reply.code(400).send({ ok: false, error: 'El correo no es válido' });
    if (b.config && typeof b.config.movil === 'string' && b.config.movil.trim() && !limpiarConfig({ movil: b.config.movil }).movil) return reply.code(400).send({ ok: false, error: 'El móvil no es válido (9 cifras, empieza por 6 o 7)' });
    const u = await one('SELECT * FROM users WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!u) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (u.id === req.user.id && (b.activo === false)) return reply.code(400).send({ ok: false, error: 'No puedes desactivarte a ti mismo' });
    let roleId = u.role_id;
    if (b.role_id) {
      const r = await one('SELECT id FROM roles WHERE id=$1 AND tenant_id=$2', [b.role_id, req.tenant.id]);
      if (!r) return reply.code(400).send({ ok: false, error: 'Rol no válido' });
      roleId = r.id;
    }
    const cfg = Object.assign({}, u.config, limpiarConfig(b.config || {}));
    await q('UPDATE users SET nombre=$1, role_id=$2, activo=$3, config=$4 WHERE id=$5', [String(b.nombre || u.nombre).trim(), roleId, b.activo === undefined ? u.activo : !!b.activo, cfg, u.id]);
    if (b.activo === false) await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    await auditar(req.tenant.id, req.user.id, 'editar_usuario', { id: u.id, nombre: u.nombre });
    return { ok: true };
  });
  app.post('/api/admin/usuarios/:id/reiniciar-pin', adm, async (req, reply) => {
    const r = await q('UPDATE users SET pin_hash=NULL, pin_fallos=0, bloqueo_hasta=NULL WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No existe' });
    await q('DELETE FROM sessions WHERE user_id=$1', [req.params.id]);
    const quien = await one('SELECT nombre FROM users WHERE id=$1', [req.params.id]);
    await auditar(req.tenant.id, req.user.id, 'reiniciar_pin', { id: Number(req.params.id), nombre: quien && quien.nombre });
    return { ok: true };
  });
  app.patch('/api/admin/roles/:id', adm, async (req, reply) => {
    const r = await one('SELECT * FROM roles WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (r.clave === 'admin') return reply.code(400).send({ ok: false, error: 'El rol de administración siempre tiene todos los permisos' });
    const validos = new Set(Object.keys(PERMISOS));
    const perms = (req.body.permisos || []).filter(p => validos.has(p));
    await q('UPDATE roles SET permisos=$1 WHERE id=$2', [perms, r.id]);
    await auditar(req.tenant.id, req.user.id, 'editar_rol', { id: r.id, rol: r.nombre, permisos: perms });
    return { ok: true };
  });

  app.get('/api/health', async () => ({ ok: true }));
}
