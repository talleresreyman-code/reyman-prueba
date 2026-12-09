// Widgets del iPhone / iPad (Scriptable): un resumen de SOLO LECTURA de la app.
//
// - Cada usuario crea sus códigos en Mi área → 📱 Widgets (uno por dispositivo, máx. 5).
// - El widget manda el código en la cabecera Authorization: Bearer rw_… (nunca en la URL).
// - Se guarda solo la huella SHA-256; se anula al momento desde la app.
// - Devuelve solo lo que el rol del usuario ya ve en la app (mismos permisos).
// - No pide la verificación en dos pasos en cada consulta: el código se crea desde una
//   sesión ya verificada y no permite hacer nada, solo leer este resumen.
import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { requiere, auditar, sha256 } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from '../taller/routes.js';
import { calcular, configDe as cfgIndicadores, periodo } from '../indicadores/routes.js';
import { esHorarioLaboral, diaLocal, horaLocal } from '../../horario.js';
import { reglasSit } from '../plan/carga.js';

export const modulo = { id: 'widget', titulo: 'Widgets', icono: 'phone', orden: 99, menu: false, permisos: null };

const MAX_POR_USUARIO = 5;
const LIMITE_MIN = 30;                  // peticiones por minuto y código (iOS pide muchas menos)
const SIT_OCULTAS = ['1', '24'];         // 00 FICHAJES y 16 CERRADOS, igual que Taller
const SIT_EN_CURSO = ['6', '7', '8', '9', '10', '11', '12', '13', '14', '22', '26']; // para «entrega pasada», igual que el Vigilante
const ventanas = new Map();

function limitar(hash) {
  const ahora = Date.now();
  const v = ventanas.get(hash) || { t: ahora, n: 0 };
  if (ahora - v.t > 60000) { v.t = ahora; v.n = 0; }
  v.n++;
  ventanas.set(hash, v);
  if (ventanas.size > 2000) for (const [k, x] of ventanas) if (ahora - x.t > 120000) ventanas.delete(k);
  return v.n <= LIMITE_MIN;
}

function fechaGemi(s) {
  const t = String(s || '').trim(); let m;
  if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return '';
}
const sits = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);
const nomSit = (tenant, id) => { const s = (((tenant.config || {}).taller || {}).situaciones || {})[String(id)]; return s ? String(s[0]).replace(/^\d+\s+/, '') : ''; };
const coche = o => ({ matricula: o.Matricula || '', modelo: [o.Marca, o.Modelo].filter(Boolean).join(' '), ot: o.NumOT || '' });

async function usuarioPorToken(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer (rw_[A-Za-z0-9_-]{20,100})$/);
  if (!m) return null;
  const hash = sha256(m[1]);
  if (!limitar(hash)) return { limitado: true };
  const u = await one(`SELECT w.id AS token_id, u.*, r.clave AS rol, r.permisos
      FROM widget_tokens w JOIN users u ON u.id=w.user_id JOIN roles r ON r.id=u.role_id
     WHERE w.token_hash=$1 AND w.tenant_id=$2 AND u.tenant_id=$2 AND w.revocado IS NULL AND u.activo`, [hash, req.tenant.id]);
  if (!u) return null;
  q('UPDATE widget_tokens SET ultimo_uso=now(), ultimo_ip=$2, usos=usos+1 WHERE id=$1', [u.token_id, String(req.ip || '').slice(0, 60)]).catch(() => {});
  return u;
}

// ---------- Bloques de datos ----------
async function otsVisibles(tenant) {
  const ots = await dataset(tenant.id, 'ots_abiertas');
  return { lista: ((ots && ots.filas) || []).filter(o => o.Estado === '0' && !SIT_OCULTAS.includes(String(o.idSituacion)) && !(o.Marcas && o.Marcas.oculta)), recibido: ots ? ots.recibido_en : null };
}

async function bloqueTaller(tenant, u, ots) {
  const grupos = (((tenant.config || {}).taller || {}).grupos || []);
  const verParados = tiene(u.permisos, 'taller.ver_parados');
  const g = grupos.filter(x => verParados || !x.parados).map(x => ({ k: x.k, t: x.t, n: ots.lista.filter(o => (x.s || []).map(String).includes(String(o.idSituacion))).length }));
  const hoy = diaLocal(new Date());
  // «en el taller»: según Ajustes de la carga (situaciones que cuentan como coche en el taller)
  const RG = reglasSit(tenant);
  const enTaller = ots.lista.filter(o => (RG[String(o.idSituacion)] || {}).taller).length;
  const retrasados = ots.lista
    .map(o => ({ o, prev: fechaGemi(o.FechaPrevistaEntrega) }))
    .filter(x => x.prev && x.prev < hoy && SIT_EN_CURSO.includes(String(x.o.idSituacion)))
    .filter(x => verParados || !grupos.some(gr => gr.parados && (gr.s || []).map(String).includes(String(x.o.idSituacion))))
    .map(x => ({ ...coche(x.o), situacion: nomSit(tenant, x.o.idSituacion), dias: Math.round((Date.parse(hoy) - Date.parse(x.prev)) / 864e5) }))
    .sort((a, b) => b.dias - a.dias).slice(0, 10);
  return { en_taller: enTaller, grupos: g, retrasados };
}

async function bloqueAvisos(tenant) {
  const r = await one(`SELECT count(*)::int AS pendientes, count(*) FILTER (WHERE prioridad='urgente')::int AS urgentes FROM avisos WHERE tenant_id=$1 AND estado='pendiente'`, [tenant.id]);
  const ult = await all(`SELECT titulo, prioridad, categoria FROM avisos WHERE tenant_id=$1 AND estado='pendiente'
    ORDER BY CASE prioridad WHEN 'urgente' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at DESC LIMIT 10`, [tenant.id]);
  return { pendientes: r.pendientes, urgentes: r.urgentes, ultimos: ult.map(a => ({ titulo: a.titulo, prioridad: a.prioridad, categoria: a.categoria || '' })) };
}

function fichajeWidget(f) {
  return { matricula: f.matricula || '', modelo: f.vehiculo || '', ot: f.ot_id === 'NP' ? 'NP' : (f.ot_num || ''), trabajo: f.linea_txt || '', desde: f.inicio, previsto_min: Number(f.objetivo_min) || 0 };
}

async function bloqueFichajes(tenant) {
  const act = await all(`SELECT f.*, u.nombre FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.fin IS NULL AND NOT f.anulado ORDER BY f.inicio`, [tenant.id]);
  let sin = [];
  const ahora = new Date(), hoy = diaLocal(ahora);
  // Igual que la regla del Vigilante: a partir de las 10:00 en día laborable, quien lleva coches y no ha fichado nada hoy
  if (await esHorarioLaboral(tenant, ahora) && ahora >= horaLocal(hoy, 10)) {
    sin = (await all(`SELECT u.nombre FROM users u WHERE u.tenant_id=$1 AND u.activo AND jsonb_array_length(coalesce(u.config->'situaciones','[]'::jsonb))>0
      AND NOT coalesce((u.config->>'prueba')::boolean, false)
      AND NOT EXISTS (SELECT 1 FROM fichajes f WHERE f.tenant_id=u.tenant_id AND f.user_id=u.id AND NOT f.anulado AND (f.inicio AT TIME ZONE 'Europe/Madrid')::date = $2::date)
      ORDER BY u.nombre`, [tenant.id, hoy])).map(x => x.nombre);
  }
  return { en_marcha: act.map(f => ({ nombre: f.nombre, ...fichajeWidget(f) })), sin_fichar: sin };
}

async function bloqueMio(tenant, u, ots) {
  const act = await one(`SELECT * FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado ORDER BY inicio DESC LIMIT 1`, [tenant.id, u.id]);
  const hoy = await one(`SELECT coalesce(sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60), 0)::int AS min FROM fichajes
    WHERE tenant_id=$1 AND user_id=$2 AND NOT anulado AND inicio >= $3`, [tenant.id, u.id, horaLocal(diaLocal(new Date()), 0)]);
  const mias = sits((u.config || {}).situaciones);
  const grupos = (((tenant.config || {}).taller || {}).grupos || []);
  const parados = new Set(grupos.filter(g => g.parados).flatMap(g => (g.s || []).map(String)));
  const verParados = tiene(u.permisos, 'taller.ver_parados');
  const coches = ots.lista.filter(o => mias.includes(String(o.idSituacion)) && (verParados || !parados.has(String(o.idSituacion))))
    .map(o => ({ ...coche(o), situacion: nomSit(tenant, o.idSituacion) }));
  return { trabajo_en_marcha: act ? fichajeWidget(act) : null, coches, hoy_min: hoy.min };
}

async function bloqueIndicadores(tenant) {
  const p = periodo({}), cfg = cfgIndicadores(tenant);
  const r = await calcular(tenant, { desde: p.desde, hasta: p.hasta });
  const s = r.resumen || {};
  const mes = new Date(p.desde + 'T12:00:00Z').toLocaleDateString('es-ES', { month: 'long', timeZone: 'UTC' });
  return { periodo: mes, productividad: s.productividad, objetivo: cfg.objetivo, ambar: cfg.ambar,
    horas_vendidas: s.vendidas, horas_presencia: s.presencia, ocupacion: s.ocupacion, eficiencia: s.eficiencia,
    mecanicos: (r.mecanicos || []).map(m => ({ nombre: m.nombre, productividad: m.productividad })) };
}

// Lo que ve el widget de este usuario (cada bloque solo si su rol lo ve en la app)
export async function datosWidget(tenant, u) {
  const p = u.permisos || [];
  const out = { ok: true, usuario: u.nombre, rol: u.rol, actualizado: new Date().toISOString() };
  const ots = await otsVisibles(tenant);
  out.datos_gemicar = ots.recibido;
  const tareas = [];
  const pon = (k, f) => tareas.push(f().then(v => { out[k] = v; }).catch(e => { out.errores = (out.errores || []).concat(k); console.error('widget', k, e.message); }));
  if (tiene(p, 'taller.ver_todo')) pon('taller', () => bloqueTaller(tenant, u, ots));
  if (tiene(p, 'avisos.ver')) pon('avisos', () => bloqueAvisos(tenant));
  if (tiene(p, 'tiempos.ver_todo')) pon('fichajes', () => bloqueFichajes(tenant));
  if (tiene(p, 'indicadores.ver')) pon('indicadores', () => bloqueIndicadores(tenant));
  if (tiene(p, 'tiempos.fichar') || tiene(p, 'taller.mis_coches')) pon('mio', () => bloqueMio(tenant, u, ots));
  await Promise.all(tareas);
  return out;
}

// ---------- Rutas ----------
export function registrar(app) {
  // Mis códigos (sesión normal, con la verificación en dos pasos hecha si la necesita)
  app.get('/api/widget/codigos', { preHandler: requiere() }, async req => ({
    ok: true, max: MAX_POR_USUARIO,
    codigos: await all(`SELECT id, nombre, creado, ultimo_uso, usos FROM widget_tokens WHERE tenant_id=$1 AND user_id=$2 AND revocado IS NULL ORDER BY creado DESC`, [req.tenant.id, req.user.id])
  }));

  app.post('/api/widget/codigos', { preHandler: requiere() }, async (req, reply) => {
    if (req.user.tablet_id) return reply.code(403).send({ ok: false, error: 'Los códigos de widget se crean desde tu móvil, no desde la tablet del taller' });
    const nombre = String((req.body || {}).nombre || '').trim().slice(0, 40) || 'iPhone';
    const n = await one(`SELECT count(*)::int AS n FROM widget_tokens WHERE tenant_id=$1 AND user_id=$2 AND revocado IS NULL`, [req.tenant.id, req.user.id]);
    if (n.n >= MAX_POR_USUARIO) return reply.code(409).send({ ok: false, error: `Ya tienes ${MAX_POR_USUARIO} códigos. Anula alguno antes de crear otro.` });
    const codigo = 'rw_' + crypto.randomBytes(24).toString('base64url');
    const r = await one(`INSERT INTO widget_tokens(tenant_id, user_id, token_hash, nombre) VALUES ($1,$2,$3,$4) RETURNING id`, [req.tenant.id, req.user.id, sha256(codigo), nombre]);
    await auditar(req.tenant.id, req.user.id, 'widget_codigo', { nombre, id: r.id });
    return { ok: true, id: r.id, codigo };
  });

  app.delete('/api/widget/codigos/:id', { preHandler: requiere() }, async (req, reply) => {
    const r = await one(`UPDATE widget_tokens SET revocado=now() WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND revocado IS NULL RETURNING nombre`, [Number(req.params.id) || 0, req.tenant.id, req.user.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    await auditar(req.tenant.id, req.user.id, 'widget_anular', { nombre: r.nombre });
    return { ok: true };
  });

  // Datos del widget (con el código, sin sesión)
  app.get('/api/widget', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const u = await usuarioPorToken(req);
    if (u && u.limitado) return reply.code(429).send({ ok: false, error: 'Demasiadas peticiones' });
    if (!u) return reply.code(401).send({ ok: false, error: 'Código de widget no válido o anulado' });
    return datosWidget(req.tenant, u);
  });
}
