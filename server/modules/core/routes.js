import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { hashPin, pinOk, pinValido, reservarIntentoPin, pinBueno, crearSesion, ponerCookie, quitarCookie, dominioCookie, requiere, auditar, COOKIE, sha256, necesitaMfa, puedeVistaMec } from '../../auth.js';
import { dispositivoDeConfianza } from '../seguridad/routes.js';
import { tenantPublico } from '../../tenants.js';
import { PERMISOS, tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { notificar, pushActivo } from '../../push.js';
import { apnsConfig } from '../../push-apns.js';
import { tabletDe, tabletInvalida, tabletPublica, HORAS_SESION_TABLET } from '../tablet/routes.js';
import { minutosBloqueo, apuntarFallo, entradaBuena } from '../../limites.js';

// La propia máquina (pruebas, comprobaciones internas) no cuenta para el límite por conexión
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export const modulo = { id: 'core' };

// Código de alta: para crear el primer PIN fuera de la tablet del taller hace falta el código que da oficina
// (si no, cualquiera que viera la pantalla de entrada podría ponerle el PIN a un usuario nuevo).
// Se guarda en users.config.altaPin {codigo, hasta}; vale 7 días y se borra al crear el PIN.
const DIAS_CODIGO_ALTA = 7;
export async function codigoAlta(userId, nuevo = false) {
  const u = await one('SELECT config, pin_hash FROM users WHERE id=$1', [userId]);
  if (!u || u.pin_hash) return null;
  const a = (u.config || {}).altaPin;
  if (!nuevo && a && a.codigo && new Date(a.hasta) > new Date()) return a;
  const alta = { codigo: String(crypto.randomInt(0, 1000000)).padStart(6, '0'), hasta: new Date(Date.now() + DIAS_CODIGO_ALTA * 86400000).toISOString() };
  await q("UPDATE users SET config = COALESCE(config,'{}'::jsonb) || jsonb_build_object('altaPin', $2::jsonb) WHERE id=$1", [userId, JSON.stringify(alta)]);
  return alta;
}

// Orden por defecto de cada rol (si administración no ha fijado otro): lo que recorre el coche primero
const PREFS_ROL_BASE = {
  mecanico: { menu: ['taller', 'plan', 'personal', 'revisiones', 'biblioteca'], otPest: ['res', 'trab', 'rec', 'docs', 'diag', 'veh', 'vis', 'hist'] },
  oficina: { menu: ['citas', 'taller', 'avisos', 'compras'], otPest: ['res', 'trab', 'rec', 'docs', 'diag', 'cli', 'veh', 'vis', 'hist', 'cos'] },
  admin: { menu: ['citas', 'taller', 'avisos', 'compras'], otPest: ['res', 'trab', 'rec', 'docs', 'diag', 'cli', 'veh', 'vis', 'hist', 'cos'] }
};
export function prefsDeRol(tenant, rol) {
  const fijado = (((tenant && tenant.config) || {}).prefsRol || {})[rol];
  return Object.assign({}, PREFS_ROL_BASE[rol] || PREFS_ROL_BASE.oficina, fijado || {});
}
// Lista de ids cortos (módulos o pestañas); null = quitar
function listaPrefs(v) {
  if (v == null) return null;
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(x => String(x || '').trim()).filter(x => /^[a-z][a-z0-9_-]{0,30}$/.test(x)))].slice(0, 40);
}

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
    const ip = req.ip, vigilar = !LOCAL.has(ip);
    const min = vigilar ? minutosBloqueo(ip) : 0;
    if (min) return reply.code(429).send({ ok: false, error: 'Demasiados intentos desde esta conexión. Espera ' + min + ' min.' });
    const fallo = async () => { if (vigilar) await apuntarFallo(ip, req.tenant.id, usuario); };
    const u = await one('SELECT * FROM users WHERE tenant_id=$1 AND usuario=$2 AND activo', [req.tenant.id, String(usuario || '')]);
    if (!u) { await fallo(); return reply.code(404).send({ ok: false, error: 'Usuario no encontrado' }); }
    if (!pinValido(pin)) return reply.code(400).send({ ok: false, error: 'El PIN tiene que tener de 4 a 6 números' });
    const rol = await one('SELECT permisos FROM roles WHERE id=$1', [u.role_id]);
    const necesita = necesitaMfa(req.tenant, { permisos: rol ? rol.permisos : [] });
    // Tablet del taller: solo mecánicos; administración y oficina entran desde su móvil u ordenador
    const tablet = await tabletDe(req);
    if (tabletInvalida(req, tablet)) return reply.code(401).send({ ok: false, error: 'Esta tablet ya no está autorizada. Pide en oficina que la vuelvan a autorizar.', tabletInvalida: true });
    if (tablet && necesita) return reply.code(403).send({ ok: false, error: 'En la tablet del taller no se puede entrar con este usuario. Usa tu móvil o el ordenador.' });
    if (crear) {
      if (u.pin_hash) return reply.code(409).send({ ok: false, error: 'Este usuario ya tiene PIN. Si no lo recuerdas, pide que te lo reinicien.' });
      // Fuera de la tablet del taller, el primer PIN solo con el código de alta que da oficina
      if (!tablet) {
        const a = (u.config || {}).altaPin;
        const codigo = String((req.body || {}).codigo || '');
        if (!codigo) return reply.code(403).send({ ok: false, necesitaCodigo: true, error: 'Escribe el código de alta que te da oficina' });
        const bueno = a && a.codigo && new Date(a.hasta) > new Date() && codigo.length === a.codigo.length && crypto.timingSafeEqual(Buffer.from(codigo), Buffer.from(a.codigo));
        if (!bueno) {
          await fallo(); await auditar(u.tenant_id, u.id, 'codigo_alta_mal');
          return reply.code(403).send({ ok: false, necesitaCodigo: true, error: a && new Date(a.hasta) <= new Date() ? 'El código de alta ha caducado. Pide uno nuevo en oficina' : 'Código de alta incorrecto' });
        }
      }
      await q("UPDATE users SET pin_hash=$1, pin_fallos=0, bloqueo_hasta=NULL, config = COALESCE(config,'{}'::jsonb) - 'altaPin' WHERE id=$2", [hashPin(pin), u.id]);
      await auditar(u.tenant_id, u.id, 'crear_pin', tablet ? { tablet: tablet.nombre } : {});
    } else {
      if (!u.pin_hash) return reply.code(409).send({ ok: false, error: 'Primero tienes que crear tu PIN', crearPin: true });
      const r = await reservarIntentoPin(u.id);
      if (!r) return reply.code(429).send({ ok: false, error: 'Demasiados intentos. Espera 15 minutos.' });
      if (!pinOk(pin, u.pin_hash)) {
        await auditar(u.tenant_id, u.id, r.pin_fallos >= 5 ? 'pin_bloqueado' : 'pin_fallido');
        await fallo();
        return reply.code(401).send({ ok: false, error: 'PIN incorrecto' });
      }
      await pinBueno(u.id);
      await auditar(u.tenant_id, u.id, 'entrar', tablet ? { tablet: tablet.nombre } : {});
    }
    // Administración y oficina: además del PIN, verificación en dos pasos (salvo en un dispositivo de confianza)
    if (vigilar) entradaBuena(ip);
    const mfaOk = !necesita || await dispositivoDeConfianza(req, u.id);
    const s = await crearSesion(u.id, req.headers['user-agent'], mfaOk, tablet ? { tabletId: tablet.id, horas: HORAS_SESION_TABLET } : {});
    if (tablet) await q('UPDATE tablets SET ultimo_uso=now() WHERE id=$1', [tablet.id]);
    ponerCookie(reply, s.token, s.expira, req);
    return { ok: true, nombre: u.nombre, mfa: necesita && !mfaOk ? (u.mfa_activo_en ? 'verificar' : 'configurar') : null };
  }
  app.post('/api/entrar', (req, reply) => entrar(req, reply, false));
  app.post('/api/crear-pin', (req, reply) => entrar(req, reply, true));

  app.post('/api/salir', async (req, reply) => {
    const t = req.tokenSesion || req.cookies[COOKIE];
    if (t) await q('DELETE FROM sessions WHERE token_hash=$1', [sha256(t)]);
    const ep = (req.body || {}).endpoint;
    if (ep && req.user) await q('DELETE FROM push_subs WHERE endpoint=$1 AND user_id=$2', [ep, req.user.id]);
    const tn = (req.body || {}).tokenNativo;
    if (tn && req.user) await q('DELETE FROM push_nativo WHERE token=$1 AND user_id=$2', [String(tn), req.user.id]);
    quitarCookie(reply, req);
    return { ok: true };
  });

  // Quién soy y qué módulos puedo usar
  app.get('/api/yo', { preHandler: requiere(null, { sinMfa: true }) }, async (req, reply) => {
    const u = req.user;
    // Sesiones abiertas antes de compartir la cookie con los subdominios (Reyman Diag): se vuelve a emitir con el dominio común
    if (!u.tablet_id && dominioCookie(req) && req.tokenSesion && u.sesion_expira) ponerCookie(reply, req.tokenSesion, new Date(u.sesion_expira), req);
    if (u.mfaPendiente) return { ok: true, mfa: u.mfa_activo_en ? 'verificar' : 'configurar', yo: { id: u.id, nombre: u.nombre, usuario: u.usuario }, taller: tenantPublico(req.tenant) };
    const mods = modulos.filter(m => m.menu && (!m.permisos || m.permisos.some(p => tiene(u.permisos, p))) && (!m.visible || m.visible(req.tenant, u)))
      .map(m => ({ id: m.id, titulo: m.titulo, corto: m.corto || m.titulo, icono: m.icono, orden: m.orden || 50 }))
      .sort((a, b) => a.orden - b.orden);
    const tablet = u.tablet_id ? { id: u.tablet_id, nombre: u.tablet_nombre, inactividad: u.tablet_inactividad } : null;
    const { altaPin, ...cfgU } = u.config || {};
    return { ok: true, yo: { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol, rolNombre: u.rol_nombre, permisos: u.permisos, config: cfgU, prueba: !!(u.config || {}).prueba,
      prefs: cfgU.prefs || {}, prefsRol: prefsDeRol(req.tenant, u.vista === 'mec' ? 'mecanico' : u.rol), vista: u.vista === 'mec' ? 'mec' : 'adm', puedeVista: puedeVistaMec(u) }, modulos: mods, taller: tenantPublico(req.tenant), push: tablet ? false : pushActivo(), pushNativo: tablet ? false : !!(await apnsConfig()), tablet };
  });

  // Personalizar (22/11/2026): orden de la barra de abajo, apartados ocultos y orden de las pestañas de la OT.
  // Cada uno lo suyo (users.config.prefs); administración fija el de cada rol (tenants.config.prefsRol).
  app.put('/api/yo/preferencias', { preHandler: requiere() }, async (req, reply) => {
    const b = req.body || {};
    const prev = ((req.user.config || {}).prefs) || {};
    const nueva = Object.assign({}, prev);
    for (const k of ['menu', 'ocultos', 'otPest', 'otOcultas', 'kpisAdm', 'kpisMec']) if (k in b) { const v = listaPrefs(b[k]); if (v === null) delete nueva[k]; else nueva[k] = v; }
    // 04/12/2026: columnas, orden y nº de filas de «Clientes y coches» (cada usuario; sirve en todos sus dispositivos)
    if ('clientesVista' in b) {
      const v = b.clientesVista;
      if (!v || typeof v !== 'object') delete nueva.clientesVista;
      else nueva.clientesVista = { cols: (Array.isArray(v.cols) ? v.cols : []).map(x => String(x).slice(0, 30)).filter(x => /^[a-zA-Z]+$/.test(x)).slice(0, 25),
        orden: /^[a-zA-Z]{1,30}$/.test(String(v.orden || '')) ? String(v.orden) : '', dir: v.dir === 'asc' ? 'asc' : 'desc', n: [25, 50, 100, 200].includes(Number(v.n)) ? Number(v.n) : 25 };
    }
    // 04/12/2026: estilo de los iconos de cada usuario
    if ('iconos' in b) { if (['duotono', 'linea', 'senal', 'emoji'].includes(b.iconos)) nueva.iconos = b.iconos; else delete nueva.iconos; }
    if (b.kpisDeSerie) { delete nueva.kpisAdm; delete nueva.kpisMec; }
    if (b.volverAlRol) { delete nueva.menu; delete nueva.ocultos; delete nueva.otPest; delete nueva.otOcultas; }
    await q("UPDATE users SET config = COALESCE(config,'{}'::jsonb) || jsonb_build_object('prefs', $2::jsonb) WHERE id=$1", [req.user.id, JSON.stringify(nueva)]);
    return { ok: true, prefs: nueva };
  });
  app.put('/api/admin/preferencias-rol', { preHandler: requiere('admin.usuarios') }, async (req, reply) => {
    const b = req.body || {};
    const rol = await one('SELECT clave, nombre FROM roles WHERE tenant_id=$1 AND clave=$2', [req.tenant.id, String(b.rol || '')]);
    if (!rol) return reply.code(400).send({ ok: false, error: 'Ese rol no existe' });
    const p = {};
    for (const k of ['menu', 'ocultos', 'otPest', 'otOcultas']) { const v = listaPrefs(b[k]); if (v) p[k] = v; }
    await q("UPDATE tenants SET config = jsonb_set(COALESCE(config,'{}'::jsonb), '{prefsRol}', COALESCE(config->'prefsRol','{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb)) WHERE id=$1", [req.tenant.id, rol.clave, JSON.stringify(p)]);
    (await import('../../tenants.js')).limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'preferencias_rol', { rol: rol.clave, ...p });
    return { ok: true, msg: 'Orden guardado para ' + rol.nombre };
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
  // App instalada «Reyman» (iPhone/iPad): token de Apple del dispositivo (APNs)
  app.post('/api/push/nativo', { preHandler: requiere() }, async (req, reply) => {
    const b = req.body || {};
    const token = String(b.token || '').trim(), plataforma = b.plataforma === 'android' ? 'android' : 'ios';
    if (req.user.tablet_id) return reply.code(400).send({ ok: false, error: 'La tablet del taller no recibe notificaciones personales' });
    if (plataforma === 'ios' ? !/^[0-9a-f]{64,200}$/i.test(token) : !/^[\w:.-]{20,400}$/.test(token)) return reply.code(400).send({ ok: false, error: 'Token no válido' });
    const ya = await one('SELECT user_id FROM push_nativo WHERE token=$1', [token]);
    await q(`INSERT INTO push_nativo(tenant_id, user_id, plataforma, token) VALUES ($1,$2,$3,$4)
      ON CONFLICT (token) DO UPDATE SET tenant_id=EXCLUDED.tenant_id, user_id=EXCLUDED.user_id, plataforma=EXCLUDED.plataforma, actualizado_en=now(), ultimo_error=NULL`, [req.tenant.id, req.user.id, plataforma, token]);
    if (!ya || ya.user_id !== req.user.id) await auditar(req.tenant.id, req.user.id, 'push_nativo_alta', { plataforma });
    return { ok: true };
  });
  // Si el iPhone no da el token (sin permiso de notificaciones en la compilación…), queda en el historial para revisarlo
  app.post('/api/push/nativo/error', { preHandler: requiere() }, async req => {
    await auditar(req.tenant.id, req.user.id, 'push_nativo_error', { error: String((req.body || {}).error || '').slice(0, 300) });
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
    for (const u of us) { if (u.activo && !u.tiene_pin) u.alta = await codigoAlta(u.id); if (u.config) delete u.config.altaPin; }
    const roles = await all('SELECT id, clave, nombre, permisos FROM roles WHERE tenant_id=$1 ORDER BY id', [req.tenant.id]);
    return { ok: true, usuarios: us, roles, permisos: PERMISOS };
  });
  function limpiarConfig(c) {
    const o = {};
    if (Array.isArray(c.situaciones)) o.situaciones = c.situaciones.map(String).filter(Boolean);
    if (typeof c.solo_horario === 'boolean') o.solo_horario = c.solo_horario;
    // usuario de prueba: no firma acuerdo, no recibe ni genera avisos, notificaciones ni correos y no cuenta en los indicadores
    if (typeof c.prueba === 'boolean') o.prueba = c.prueba;
    if (typeof c.mecanico === 'boolean') o.mecanico = c.mecanico;
    if (typeof c.fichajeAdmin === 'boolean') o.fichajeAdmin = c.fichajeAdmin;   // 04/12/2026: al entrar, fichado en Administración   // situaciones nuevas (01/12/2026): se le pueden asignar OT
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
      return { ok: true, id: u.id, alta: await codigoAlta(u.id) };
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
    return { ok: true, alta: await codigoAlta(Number(req.params.id), true) };
  });
  app.post('/api/admin/usuarios/:id/codigo-alta', adm, async (req, reply) => {
    const u = await one('SELECT id, nombre, pin_hash FROM users WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!u) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (u.pin_hash) return reply.code(409).send({ ok: false, error: 'Ya tiene PIN' });
    const alta = await codigoAlta(u.id, true);
    await auditar(req.tenant.id, req.user.id, 'codigo_alta', { id: u.id, nombre: u.nombre });
    return { ok: true, alta };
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
