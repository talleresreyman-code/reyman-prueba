// Fichaje por trabajo: el mecánico elige el coche y el trabajo (línea de la OT de GemiCar) y pulsa Empezar.
// - Solo un trabajo en marcha por persona: al empezar otro, el anterior se para solo.
// - Al llegar al tiempo previsto de la línea, el mecánico recibe una notificación para que pare o cambie.
// - A la hora de cierre (15:55 por defecto) se para lo que siga en marcha y oficina recibe un aviso.
// - Todo queda en fichajes_log, que no se puede modificar ni borrar.
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { dataset } from '../taller/routes.js';
import { horaLocal, diaLocal } from '../../horario.js';
import { jornadaActiva, estadoActual } from '../jornada/datos.js';
import { tareaFijaAhora } from '../plan/carga.js';

export const modulo = { id: 'tiempos', titulo: 'Fichajes', icono: 'clock', orden: 25, menu: true, permisos: ['tiempos.ver_todo'] };

const MAX_TRAMO_H = 14;
const CIERRE_BASE = '15:55';
const minutos = (a, b) => Math.max(0, Math.round(((b ? new Date(b) : new Date()) - new Date(a)) / 60000));
const hm = d => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
const diaValido = v => /^\d{4}-\d\d-\d\d$/.test(v || '');

export function vista(f, nombres = {}) {
  return {
    id: Number(f.id), user_id: f.user_id, quien: nombres[f.user_id] || f.nombre || '', ot_id: f.ot_id, ot_num: f.ot_num, mat: f.matricula, vehiculo: f.vehiculo,
    linea_id: f.linea_id, linea: f.linea_txt, objetivo: f.objetivo_min || 0, inicio: f.inicio, fin: f.fin, min: minutos(f.inicio, f.fin), cierre: f.cierre, origen: f.origen,
    anulado: f.anulado, nota: f.nota, editado: !!f.editado_por
  };
}

// Registro inalterable de todo lo que pasa con un fichaje
async function log(db, { tenantId, fichaje, actorId = null, accion, datos = {}, req = null }) {
  const foto = fichaje ? { quien: fichaje.nombre || undefined, user_id: fichaje.user_id, ot_num: fichaje.ot_num, mat: fichaje.matricula, linea: fichaje.linea_txt, inicio: fichaje.inicio, fin: fichaje.fin, anulado: fichaje.anulado } : {};
  await db.query(`INSERT INTO fichajes_log(tenant_id, fichaje_id, actor_id, accion, datos, ip, dispositivo) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [
    tenantId, fichaje ? fichaje.id : null, actorId, accion, JSON.stringify(Object.assign({ fichaje: foto }, datos)),
    req ? String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60) : '',
    req ? String(req.headers['user-agent'] || '').slice(0, 200) : 'sistema'
  ]);
}
const db = { query: (t, p) => q(t, p) };

// Usuario de prueba: anula todos sus fichajes (no cuentan en nada; el registro inalterable guarda la anulación)
export async function anularDeUsuario(tenantId, userId, actorId, motivo) {
  const fs = await all(`UPDATE fichajes SET anulado=true, fin=coalesce(fin, now()), nota=$1, editado_por=$2, updated_at=now()
    WHERE tenant_id=$3 AND user_id=$4 AND NOT anulado RETURNING *`, [motivo, actorId, tenantId, userId]);
  for (const f of fs) await log(db, { tenantId, fichaje: f, actorId, accion: 'anular', datos: { motivo } });
  return fs.length;
}

// Datos de la OT y de la línea a partir de la última copia de GemiCar
// Tiempo no productivo: en vez de una OT se elige una actividad (cuenta en la ocupación como no productivo)
// Actividades de «tiempo sin OT»: se configuran en Ajustes → ⏳ Sin OT (tenants.config.tiempos.np). Estas son las de partida.
// k = clave (no cambia), t = nombre, i = icono, min = aviso al pasar de esos minutos (0 = sin aviso), comentario = obligatorio
export const NP_BASE = [
  { k: 'sacar_coches', t: 'Sacar coches', i: '🚗', min: 30 }, { k: 'meter_coches', t: 'Meter coches', i: '🅿️', min: 15 },
  { k: 'espera_recambio', t: 'Espera de recambio', i: '📦' }, { k: 'limpieza', t: 'Limpieza / orden', i: '🧹' }, { k: 'repaso', t: 'Repaso o garantía', i: '🔁' },
  { k: 'ayuda', t: 'Ayuda a compañero', i: '🤝' }, { k: 'prueba', t: 'Prueba de vehículo', i: '🛣️' }, { k: 'formacion', t: 'Formación', i: '🎓' },
  { k: 'administracion', t: 'Administración / oficina', i: '🗂️' }, { k: 'otros', t: 'Otros', i: '✏️', comentario: true }
];
export function npLista(tenant) {
  const c = (((tenant && tenant.config) || {}).tiempos || {}).np;
  const l = Array.isArray(c) && c.length ? c.slice() : NP_BASE;
  // 04/12/2026: «Administración / oficina» existe siempre (la usa el fichaje automático al entrar de Alba y José)
  if (!l.some(x => x && x.k === 'administracion')) l.splice(Math.max(0, l.length - 1), 0, NP_BASE.find(x => x.k === 'administracion'));
  return l.map(x => ({ k: String(x.k), t: String(x.t || x.k), i: String(x.i || '⏳'), min: Number(x.min) || 0, comentario: !!x.comentario, activo: x.activo !== false }));
}
// Nombres de todas las actividades (también las quitadas, para los informes antiguos)
export function npEtiquetas(tenant) { return Object.assign(Object.fromEntries(NP_BASE.map(x => [x.k, x.t])), Object.fromEntries(npLista(tenant).map(x => [x.k, x.t]))); }
export const NO_PRODUCTIVO = {
  sacar_coches: 'Sacar coches', meter_coches: 'Meter coches',
  espera_recambio: 'Espera de recambio', limpieza: 'Limpieza / orden', repaso: 'Repaso o garantía', ayuda: 'Ayuda a compañero',
  prueba: 'Prueba de vehículo', formacion: 'Formación', administracion: 'Administración / oficina', otros: 'Otros'
};
async function datosOT(tenantId, otId, lineaId, comentario = '') {
  if (otId === 'NP') {
    const act = npLista(await one('SELECT config FROM tenants WHERE id=$1', [tenantId])).find(x => x.k === lineaId && x.activo);
    if (!act) return { error: 'Elige la actividad', codigo: 400 };
    const com = String(comentario || '').trim().slice(0, 140);
    if (act.comentario && !com) return { error: 'Escribe qué estás haciendo', codigo: 400 };
    return { o: { NumOT: '', Matricula: '' }, objetivo: act.min, texto: act.t + (com ? ' · ' + com : '') }; // objetivo: aviso si se pasa del tiempo
  }
  const ots = await dataset(tenantId, 'ots_abiertas');
  const o = ((ots && ots.filas) || []).find(x => String(x.idOT) === String(otId));
  if (!o) return { error: 'Ese coche ya no está abierto en GemiCar', codigo: 404 };
  if (!lineaId) return { error: 'Elige el trabajo que vas a hacer', codigo: 400 };
  const trs = await dataset(tenantId, 'ots_trabajos');
  const linea = ((trs && trs.filas) || []).find(t => String(t.idOT) === String(otId) && String(t.idLinea) === String(lineaId));
  if (!linea) return { error: 'Ese trabajo ya no está en la OT', codigo: 404 };
  return { o, linea, objetivo: Number(linea.Minutos) || 0, texto: String(linea.Trabajo || '').trim() };
}

// Minutos ya fichados en una línea por todos (sin contar el tramo indicado)
async function fichadoLinea(tenantId, otId, lineaId, salvoId = 0) {
  const r = await one(`SELECT coalesce(sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60), 0)::int AS min FROM fichajes
    WHERE tenant_id=$1 AND ot_id=$2 AND linea_id=$3 AND NOT anulado AND id<>$4`, [tenantId, otId, lineaId, salvoId]);
  return r.min;
}

const fechaValida = v => { const d = new Date(v); return v && !isNaN(d) ? d : null; };

export function registrar(app) {
  const fichar = { preHandler: requiere('tiempos.fichar') };
  const ver = { preHandler: requiere('tiempos.ver_todo') };
  const corregir = { preHandler: requiere('tiempos.corregir') };

  // Acceso directo: app.talleresreyman.es/fichajes
  app.get('/fichajes', async (req, reply) => reply.redirect('/#/tiempos'));

  // ---------- Actividades sin OT (Ajustes) ----------
  app.get('/api/tiempos/np', { preHandler: requiere('tiempos.corregir') }, async req => ({ ok: true, np: npLista(req.tenant), base: NP_BASE.map(x => x.k) }));
  app.put('/api/tiempos/np', { preHandler: requiere('tiempos.corregir') }, async (req, reply) => {
    const l = Array.isArray((req.body || {}).np) ? req.body.np.slice(0, 40) : null;
    if (!l) return reply.code(400).send({ ok: false, error: 'Lista no válida' });
    const usadas = new Set(), out = [];
    for (const x of l) {
      const t = String(x.t || '').trim().slice(0, 40); if (!t) continue;
      let k = String(x.k || '').trim() || t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'act';
      while (usadas.has(k) || k === 'NP') k += '_';
      usadas.add(k);
      out.push({ k, t, i: String(x.i || '⏳').slice(0, 4), min: Math.max(0, Math.min(480, Math.round(Number(x.min) || 0))), comentario: !!x.comentario, activo: x.activo !== false });
    }
    if (!out.some(x => x.activo)) return reply.code(400).send({ ok: false, error: 'Deja al menos una actividad activa' });
    await q(`UPDATE tenants SET config = jsonb_set(config, '{tiempos}', coalesce(config->'tiempos', '{}'::jsonb) || jsonb_build_object('np', $1::jsonb)) WHERE id=$2`, [JSON.stringify(out), req.tenant.id]);
    (await import('../../tenants.js')).limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'tiempos_np', { actividades: out.map(x => x.t + (x.activo ? '' : ' (quitada)')) });
    return { ok: true, np: out };
  });

  // ---------- Mecánico ----------
  app.get('/api/tiempos/yo', fichar, async req => {
    const desde = horaLocal(diaLocal(new Date()), 0);
    const filas = await all(`SELECT * FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND NOT anulado AND (fin IS NULL OR inicio >= $3) ORDER BY inicio DESC LIMIT 100`,
      [req.tenant.id, req.user.id, desde]);
    const lista = filas.map(f => vista(f));
    const activo = lista.find(f => !f.fin) || null;
    if (activo) activo.previoLinea = await fichadoLinea(req.tenant.id, activo.ot_id, activo.linea_id, activo.id);
    const hoy = lista.filter(f => new Date(f.inicio) >= desde);
    const auto = await one(`SELECT count(*)::int AS n FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND cierre='auto' AND editado_por IS NULL AND NOT anulado AND inicio > now() - interval '7 days'`, [req.tenant.id, req.user.id]);
    const tareaFija = activo && activo.ot_id === 'NP' && ['sacar_coches', 'meter_coches'].includes(activo.linea_id) ? null : await tareaFijaAhora(req.tenant, req.user).catch(() => null);
    return { ok: true, activo, hoy, totalHoy: hoy.reduce((a, f) => a + f.min, 0), autoSinRevisar: auto.n, tareaFija, np: npLista(req.tenant).filter(x => x.activo) };
  });

  app.post('/api/tiempos/empezar', fichar, async (req, reply) => {
    const b = req.body || {};
    const otId = String(b.ot_id || ''), lineaId = String(b.linea_id || '');
    const d = await datosOT(req.tenant.id, otId, lineaId, b.comentario);
    if (d.error) return reply.code(d.codigo).send({ ok: false, error: d.error });
    // Con el registro de jornada activado, solo se ficha trabajo con la jornada abierta y fuera de pausa
    if (jornadaActiva(req.tenant, req.user)) {
      const j = await estadoActual(req.tenant.id, req.user.id);
      if (j.estado === 'fuera') return reply.code(409).send({ ok: false, error: 'Primero ficha la entrada de la jornada', jornada: 'fuera' });
      if (j.estado === 'pausa') return reply.code(409).send({ ok: false, error: 'Estás en pausa. Pulsa «Vuelvo» antes de empezar un trabajo', jornada: 'pausa' });
    }
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const act = (await c.query('SELECT * FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado FOR UPDATE', [req.tenant.id, req.user.id])).rows[0];
      if (act && act.ot_id === otId && act.linea_id === lineaId) { await c.query('ROLLBACK'); return { ok: true, activo: vista(act), sinCambios: true }; }
      let parado = null;
      if (act) {
        parado = (await c.query("UPDATE fichajes SET fin=now(), cierre='cambio', updated_at=now() WHERE id=$1 RETURNING *", [act.id])).rows[0];
        await log(c, { tenantId: req.tenant.id, fichaje: parado, actorId: req.user.id, accion: 'cambio', datos: { min: minutos(parado.inicio, parado.fin) }, req });
      }
      const o = d.o;
      const nuevo = (await c.query(`INSERT INTO fichajes(tenant_id,user_id,ot_id,ot_num,matricula,vehiculo,linea_id,linea_txt,objetivo_min,inicio,creado_por)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$2) RETURNING *`,
        [req.tenant.id, req.user.id, otId, o.NumOT || '', o.Matricula || '', [o.Marca, o.Modelo].filter(Boolean).join(' '), lineaId, d.texto, d.objetivo])).rows[0];
      await log(c, { tenantId: req.tenant.id, fichaje: nuevo, actorId: req.user.id, accion: 'empezar', datos: { objetivo: d.objetivo }, req });
      await c.query('COMMIT');
      const v = vista(nuevo); v.previoLinea = await fichadoLinea(req.tenant.id, otId, lineaId, nuevo.id);
      return { ok: true, activo: v, parado: parado ? vista(parado) : null };
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      if (e.code === '23505') return reply.code(409).send({ ok: false, error: 'Ya tienes un trabajo en marcha. Vuelve a intentarlo.' });
      throw e;
    } finally { c.release(); }
  });

  app.post('/api/tiempos/parar', fichar, async req => {
    const f = await one("UPDATE fichajes SET fin=now(), cierre='parada', updated_at=now() WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado RETURNING *", [req.tenant.id, req.user.id]);
    if (f) await log(db, { tenantId: req.tenant.id, fichaje: f, actorId: req.user.id, accion: 'parar', datos: { min: minutos(f.inicio, f.fin) }, req });
    return { ok: true, parado: f ? vista(f) : null };
  });

  // ---------- Administración ----------
  async function usuariosDe(tenantId) {
    const us = await all(`SELECT u.id, u.nombre, r.permisos, r.clave FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo ORDER BY u.nombre`, [tenantId]);
    return { us, nombres: Object.fromEntries(us.map(u => [u.id, u.nombre])) };
  }

  // Cabecera de la app (21/11/2026): el fichaje en marcha de cada uno y, para quien ve los fichajes de todos,
  // qué mecánico está trabajando y en qué coche. Solo datos de fichaje, sin importes.
  app.get('/api/cabecera', { preHandler: requiere() }, async req => {
    const t = req.tenant.id, p = req.user.permisos, out = { ok: true };
    const corto = f => ({ mat: f.matricula || '', ot_id: f.ot_id, ot_num: f.ot_num || '', inicio: f.inicio, np: f.ot_id === 'NP', linea: f.linea_txt || '' });
    if (tiene(p, 'tiempos.fichar')) {
      const f = await one('SELECT * FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado ORDER BY inicio DESC LIMIT 1', [t, req.user.id]);
      out.mio = f ? corto(f) : null;
    }
    if (tiene(p, 'tiempos.ver_todo')) {
      const { us } = await usuariosDe(t);
      const act = await all('SELECT * FROM fichajes WHERE tenant_id=$1 AND fin IS NULL AND NOT anulado ORDER BY inicio', [t]);
      const gente = us.filter(u => (u.clave === 'mecanico' && tiene(u.permisos, 'tiempos.fichar')) || act.some(a => a.user_id === u.id));
      out.equipo = gente.map(u => { const f = act.find(a => a.user_id === u.id); return { id: u.id, nombre: u.nombre, activo: f ? corto(f) : null }; })
        .sort((a, b) => (b.activo ? 1 : 0) - (a.activo ? 1 : 0) || a.nombre.localeCompare(b.nombre, 'es'));
    }
    return out;
  });

  // Un día: tramos de todos, quién está en marcha ahora y totales por persona y por coche
  app.get('/api/tiempos', ver, async req => {
    const dia = diaValido((req.query || {}).dia) ? req.query.dia : diaLocal(new Date());
    const desde = horaLocal(dia, 0), hasta = new Date(desde.getTime() + 864e5);
    const { us, nombres } = await usuariosDe(req.tenant.id);
    const filas = await all(`SELECT * FROM fichajes WHERE tenant_id=$1 AND inicio >= $2 AND inicio < $3 ORDER BY inicio`, [req.tenant.id, desde, hasta]);
    const activos = await all(`SELECT * FROM fichajes WHERE tenant_id=$1 AND fin IS NULL AND NOT anulado ORDER BY inicio`, [req.tenant.id]);
    const tramos = filas.map(f => vista(f, nombres));
    const validos = tramos.filter(f => !f.anulado);
    const otIds = [...new Set(validos.map(f => f.ot_id))];
    const acum = otIds.length ? await all(`SELECT ot_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::int AS min FROM fichajes WHERE tenant_id=$1 AND NOT anulado AND ot_id = ANY($2) GROUP BY ot_id`, [req.tenant.id, otIds]) : [];
    const trs = await dataset(req.tenant.id, 'ots_trabajos');
    const previsto = {};
    for (const t of (trs && trs.filas) || []) previsto[t.idOT] = (previsto[t.idOT] || 0) + (Number(t.Minutos) || 0);
    const coches = otIds.map(id => {
      const l = validos.filter(f => f.ot_id === id);
      return { ot_id: id, ot_num: l[0].ot_num, mat: l[0].mat, vehiculo: l[0].vehiculo, minHoy: l.reduce((a, f) => a + f.min, 0),
        minTotal: (acum.find(a => a.ot_id === id) || {}).min || 0, minPrevisto: previsto[id] || 0, quienes: [...new Set(l.map(f => f.quien))] };
    }).sort((a, b) => b.minHoy - a.minHoy);
    const personas = us.filter(u => (u.clave === 'mecanico' && tiene(u.permisos, 'tiempos.fichar')) || validos.some(f => f.user_id === u.id) || activos.some(a => a.user_id === u.id))
      .map(u => {
        const l = validos.filter(f => f.user_id === u.id);
        const act = activos.find(a => a.user_id === u.id);
        return { id: u.id, nombre: u.nombre, minHoy: l.reduce((a, f) => a + f.min, 0), tramos: l.length, activo: act ? vista(act, nombres) : null, auto: l.filter(f => f.cierre === 'auto' && !f.editado).length };
      });
    return { ok: true, dia, hoy: diaLocal(new Date()), personas, tramos, coches, usuarios: us.map(u => ({ id: u.id, nombre: u.nombre })) };
  });

  // Periodo: horas por persona y por trabajo (previsto frente a fichado)
  function rango(qs) {
    const hoy = diaLocal(new Date());
    const hasta = diaValido(qs.hasta) ? qs.hasta : hoy;
    const desde = diaValido(qs.desde) ? qs.desde : hasta;
    return { desde, hasta, d0: horaLocal(desde, 0), d1: new Date(horaLocal(hasta, 0).getTime() + 864e5) };
  }
  app.get('/api/tiempos/informe', ver, async req => {
    const r = rango(req.query || {});
    const { nombres } = await usuariosDe(req.tenant.id);
    const uid = Number((req.query || {}).usuario) || null;
    const filas = (await all(`SELECT * FROM fichajes WHERE tenant_id=$1 AND inicio >= $2 AND inicio < $3 AND NOT anulado AND ($4::int IS NULL OR user_id=$4) ORDER BY inicio`, [req.tenant.id, r.d0, r.d1, uid])).map(f => vista(f, nombres));
    const porPersona = {}, porLinea = {};
    for (const f of filas) {
      const p = porPersona[f.user_id] = porPersona[f.user_id] || { id: f.user_id, nombre: f.quien, min: 0, tramos: 0, dias: new Set(), auto: 0 };
      p.min += f.min; p.tramos++; p.dias.add(diaLocal(new Date(f.inicio))); if (f.cierre === 'auto' && !f.editado) p.auto++;
      const k = f.ot_id + '|' + f.linea_id;
      const l = porLinea[k] = porLinea[k] || { ot_id: f.ot_id, ot_num: f.ot_num, mat: f.mat, vehiculo: f.vehiculo, linea: f.linea || 'Sin trabajo elegido', objetivo: f.objetivo, min: 0, quienes: new Set() };
      l.min += f.min; l.quienes.add(f.quien); if (f.objetivo) l.objetivo = f.objetivo;
    }
    return { ok: true, desde: r.desde, hasta: r.hasta,
      personas: Object.values(porPersona).map(p => Object.assign(p, { dias: p.dias.size })).sort((a, b) => b.min - a.min),
      lineas: Object.values(porLinea).map(l => Object.assign(l, { quienes: [...l.quienes] })).sort((a, b) => (b.objetivo ? b.min / b.objetivo : 0) - (a.objetivo ? a.min / a.objetivo : 0)),
      total: filas.reduce((a, f) => a + f.min, 0) };
  });

  // Exportar a Excel (CSV con ; y BOM para que Excel lo abra bien)
  app.get('/api/tiempos/exportar', ver, async (req, reply) => {
    const r = rango(req.query || {});
    const { nombres } = await usuariosDe(req.tenant.id);
    const filas = (await all(`SELECT * FROM fichajes WHERE tenant_id=$1 AND inicio >= $2 AND inicio < $3 ORDER BY inicio`, [req.tenant.id, r.d0, r.d1])).map(f => vista(f, nombres));
    const fecha = d => d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '';
    const c = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const cab = ['Mecánico', 'Matrícula', 'OT', 'Vehículo', 'Trabajo', 'Minutos previstos', 'Inicio', 'Fin', 'Minutos', 'Cierre', 'Estado', 'Nota'];
    const CIERRES = { parada: 'Parado', cambio: 'Cambio de trabajo', auto: 'Automático', manual: 'Manual', '': 'En marcha' };
    const lineas = filas.map(f => [f.quien, f.mat, f.ot_num, f.vehiculo, f.linea, f.objetivo, fecha(f.inicio), fecha(f.fin), f.min, CIERRES[f.cierre] || f.cierre,
      f.anulado ? 'Anulado' : f.origen === 'correccion' ? 'Añadido a mano' : f.editado ? 'Corregido' : 'Normal', f.nota].map(c).join(';'));
    await log(db, { tenantId: req.tenant.id, fichaje: null, actorId: req.user.id, accion: 'exportar', datos: { desde: r.desde, hasta: r.hasta, filas: filas.length }, req });
    return reply.header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="fichajes_${r.desde}_${r.hasta}.csv"`)
      .send('﻿' + [cab.map(c).join(';')].concat(lineas).join('\r\n'));
  });

  // Registro (log) de todo lo ocurrido
  app.get('/api/tiempos/registro', ver, async req => {
    const r = rango(req.query || {});
    const filas = await all(`SELECT l.*, a.nombre AS actor, u.nombre AS mecanico FROM fichajes_log l
      LEFT JOIN users a ON a.id=l.actor_id LEFT JOIN fichajes f ON f.id=l.fichaje_id LEFT JOIN users u ON u.id=f.user_id
      WHERE l.tenant_id=$1 AND l.created_at >= $2 AND l.created_at < $3 ORDER BY l.created_at DESC LIMIT 1000`, [req.tenant.id, r.d0, r.d1]);
    return { ok: true, desde: r.desde, hasta: r.hasta, registro: filas.map(l => ({ id: Number(l.id), cuando: l.created_at, accion: l.accion, quien: l.actor || 'Sistema', mecanico: l.mecanico || '', fichaje_id: l.fichaje_id ? Number(l.fichaje_id) : null, datos: l.datos, dispositivo: l.dispositivo })) };
  });

  // Coches abiertos con sus trabajos (para añadir un fichaje a mano)
  app.get('/api/tiempos/ots', corregir, async req => {
    const ots = await dataset(req.tenant.id, 'ots_abiertas');
    const trs = await dataset(req.tenant.id, 'ots_trabajos');
    const lineas = {};
    for (const t of (trs && trs.filas) || []) (lineas[t.idOT] = lineas[t.idOT] || []).push({ id: t.idLinea, t: String(t.Trabajo || '').trim() });
    return { ok: true, ots: ((ots && ots.filas) || []).filter(o => o.Estado === '0').map(o => ({ id: o.idOT, num: o.NumOT, mat: o.Matricula, veh: [o.Marca, o.Modelo].filter(Boolean).join(' '), lineas: lineas[o.idOT] || [] })) };
  });

  function validarTramo(inicio, fin, reply) {
    if (!inicio) return reply.code(400).send({ ok: false, error: 'Falta la hora de inicio' });
    if (fin && fin < inicio) return reply.code(400).send({ ok: false, error: 'La hora de fin es anterior a la de inicio' });
    if (inicio > new Date(Date.now() + 5 * 60000) || (fin && fin > new Date(Date.now() + 5 * 60000))) return reply.code(400).send({ ok: false, error: 'No se pueden poner horas en el futuro' });
    if (fin && (fin - inicio) > MAX_TRAMO_H * 3600000) return reply.code(400).send({ ok: false, error: 'Un tramo no puede pasar de ' + MAX_TRAMO_H + ' horas' });
    return null;
  }
  const motivo = b => String((b || {}).nota || '').trim().slice(0, 300);
  const resolverAviso = (req, id) => q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE tenant_id=$2 AND ref=$3 AND estado<>'hecho'`, [req.user.nombre, req.tenant.id, 'fich:' + id]);

  app.post('/api/tiempos/manual', corregir, async (req, reply) => {
    const b = req.body || {};
    const nota = motivo(b);
    if (!nota) return reply.code(400).send({ ok: false, error: 'Escribe el motivo de la corrección' });
    const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2', [b.user_id, req.tenant.id]);
    if (!u) return reply.code(400).send({ ok: false, error: 'Elige el mecánico' });
    const inicio = fechaValida(b.inicio), fin = fechaValida(b.fin);
    if (!fin) return reply.code(400).send({ ok: false, error: 'Falta la hora de fin' });
    const mal = validarTramo(inicio, fin, reply); if (mal) return mal;
    const d = await datosOT(req.tenant.id, String(b.ot_id || ''), String(b.linea_id || ''), b.comentario);
    if (d.error) return reply.code(d.codigo).send({ ok: false, error: d.error });
    const f = await one(`INSERT INTO fichajes(tenant_id,user_id,ot_id,ot_num,matricula,vehiculo,linea_id,linea_txt,objetivo_min,inicio,fin,cierre,origen,nota,creado_por,editado_por)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual','correccion',$12,$13,$13) RETURNING *`,
      [req.tenant.id, u.id, String(b.ot_id), d.o.NumOT || '', d.o.Matricula || '', [d.o.Marca, d.o.Modelo].filter(Boolean).join(' '), String(b.linea_id), d.texto, d.objetivo, inicio, fin, nota, req.user.id]);
    f.nombre = u.nombre;
    await log(db, { tenantId: req.tenant.id, fichaje: f, actorId: req.user.id, accion: 'manual', datos: { motivo: nota }, req });
    await auditar(req.tenant.id, req.user.id, 'fichaje_manual', { id: Number(f.id), quien: u.nombre, mat: f.matricula, inicio, fin, nota });
    return { ok: true, id: Number(f.id) };
  });

  app.patch('/api/tiempos/:id', corregir, async (req, reply) => {
    const b = req.body || {};
    const nota = motivo(b);
    if (!nota) return reply.code(400).send({ ok: false, error: 'Escribe el motivo de la corrección' });
    const f = await one('SELECT f.*, u.nombre FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.id=$1 AND f.tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (f.anulado) return reply.code(409).send({ ok: false, error: 'Este fichaje está anulado' });
    const inicio = b.inicio !== undefined ? fechaValida(b.inicio) : new Date(f.inicio);
    const fin = b.fin === null ? null : (b.fin !== undefined ? fechaValida(b.fin) : (f.fin ? new Date(f.fin) : null));
    if (b.fin !== undefined && b.fin !== null && !fin) return reply.code(400).send({ ok: false, error: 'Hora de fin no válida' });
    const mal = validarTramo(inicio, fin, reply); if (mal) return mal;
    let nuevo;
    try {
      nuevo = await one(`UPDATE fichajes SET inicio=$1, fin=$2, cierre=CASE WHEN $2::timestamptz IS NULL THEN '' WHEN fin IS NULL THEN 'manual' ELSE cierre END,
        nota=$3, editado_por=$4, updated_at=now() WHERE id=$5 RETURNING *`, [inicio, fin, nota, req.user.id, f.id]);
    } catch (e) {
      if (e.code === '23505') return reply.code(409).send({ ok: false, error: f.nombre + ' ya tiene otro trabajo en marcha' });
      throw e;
    }
    nuevo.nombre = f.nombre;
    await log(db, { tenantId: req.tenant.id, fichaje: nuevo, actorId: req.user.id, accion: 'corregir', datos: { antes: { inicio: f.inicio, fin: f.fin }, despues: { inicio, fin }, motivo: nota }, req });
    await auditar(req.tenant.id, req.user.id, 'fichaje_corregido', { id: Number(f.id), quien: f.nombre, mat: f.matricula, antes: { inicio: f.inicio, fin: f.fin }, despues: { inicio, fin }, nota });
    await resolverAviso(req, f.id);
    return { ok: true };
  });

  app.post('/api/tiempos/:id/anular', corregir, async (req, reply) => {
    const nota = motivo(req.body);
    if (!nota) return reply.code(400).send({ ok: false, error: 'Escribe el motivo' });
    const f = await one(`UPDATE fichajes SET anulado=true, fin=coalesce(fin, now()), nota=$1, editado_por=$2, updated_at=now()
      FROM users u WHERE fichajes.id=$3 AND fichajes.tenant_id=$4 AND u.id=fichajes.user_id AND NOT fichajes.anulado RETURNING fichajes.*, u.nombre`, [nota, req.user.id, req.params.id, req.tenant.id]);
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe o ya estaba anulado' });
    await log(db, { tenantId: req.tenant.id, fichaje: f, actorId: req.user.id, accion: 'anular', datos: { motivo: nota }, req });
    await auditar(req.tenant.id, req.user.id, 'fichaje_anulado', { id: Number(f.id), quien: f.nombre, mat: f.matricula, inicio: f.inicio, fin: f.fin, nota });
    await resolverAviso(req, f.id);
    return { ok: true };
  });
}

// Pausa o salida de la jornada: el trabajo en marcha se para con la misma hora
export async function pararPorJornada(tenantId, userId, ts, motivo, req) {
  const f = await one(`UPDATE fichajes SET fin=GREATEST($3::timestamptz, inicio), cierre=$4, updated_at=now() WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado RETURNING *`, [tenantId, userId, ts, motivo]);
  if (f) await log(db, { tenantId, fichaje: f, actorId: userId, accion: 'parar', datos: { min: minutos(f.inicio, f.fin), por: motivo }, req });
  return f;
}

// Hora a la que se para sola un fichaje: las 15:55 del día en que empezó (configurable en tenants.config.tiempos.cierre).
// Si se empezó después de esa hora (horas extra, sábado…), se para a las 4 horas.
export function limiteCierre(config, inicio) {
  const hora = ((config || {}).tiempos || {}).cierre || CIERRE_BASE;
  const ini = new Date(inicio);
  const c = horaLocal(diaLocal(ini), hora);
  return c > ini ? c : new Date(ini.getTime() + 4 * 3600000);
}

export async function cerrarOlvidos(ahora = new Date()) {
  const abiertos = await all(`SELECT f.*, u.nombre, u.config AS uconfig, t.config AS tconfig FROM fichajes f JOIN users u ON u.id=f.user_id JOIN tenants t ON t.id=f.tenant_id WHERE f.fin IS NULL AND NOT f.anulado`);
  let n = 0;
  for (const f of abiertos) {
    const limite = limiteCierre(f.tconfig, f.inicio);
    if (ahora < limite) continue;
    const r = await one(`UPDATE fichajes SET fin=$1, cierre='auto', nota='Parado automáticamente a las ' || $3, updated_at=now() WHERE id=$2 AND fin IS NULL RETURNING *`, [limite, f.id, hm(limite)]);
    if (!r) continue;
    n++;
    r.nombre = f.nombre;
    await log(db, { tenantId: f.tenant_id, fichaje: r, actorId: null, accion: 'auto', datos: { parado_a: limite, min: minutos(r.inicio, r.fin) } });
    if ((f.uconfig || {}).prueba) continue;   // usuario de prueba: sin aviso a oficina
    await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado)
      VALUES ($1,'sistema','normal',$2,$3,$4,'Fichajes',$5,'[]','pendiente')`,
      [f.tenant_id, '⏱ Fichaje parado automáticamente · ' + f.nombre,
        (f.ot_id === 'NP' ? 'No productivo' : (f.matricula ? f.matricula + ' · ' : '') + 'OT ' + f.ot_num) + (f.linea_txt ? ' · ' + f.linea_txt : '') + '\nEn marcha desde las ' + hm(f.inicio) + '; se ha parado a las ' + hm(limite) + '.\nSi no es la hora real, corrígelo en Fichajes.',
        f.matricula || '', 'fich:' + f.id]);
  }
  return n;
}

// Tiempo objetivo: cuando lo fichado en la línea llega a lo previsto en GemiCar, aviso al mecánico (una vez por tramo)
export async function revisarObjetivos(ahora = new Date()) {
  const act = await all(`SELECT f.*, t.config AS tconfig, t.slug FROM fichajes f JOIN tenants t ON t.id=f.tenant_id
    WHERE f.fin IS NULL AND NOT f.anulado AND f.objetivo_min > 0 AND f.aviso_objetivo_en IS NULL`);
  let n = 0;
  for (const f of act) {
    const previo = await fichadoLinea(f.tenant_id, f.ot_id, f.linea_id, f.id);
    const llevado = previo + Math.max(0, Math.round((ahora - new Date(f.inicio)) / 60000));
    if (llevado < f.objetivo_min) continue;
    const r = await q('UPDATE fichajes SET aviso_objetivo_en=now() WHERE id=$1 AND aviso_objetivo_en IS NULL', [f.id]);
    if (!r.rowCount) continue;
    n++;
    const h = m => Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2);
    await notificar({ id: f.tenant_id, config: f.tconfig, slug: f.slug }, { userIds: [f.user_id] }, {
      titulo: '⏱ Tiempo previsto cumplido · ' + (f.matricula || 'OT ' + f.ot_num),
      cuerpo: f.linea_txt.slice(0, 80) + '\nLlevas ' + h(llevado) + ' h de ' + h(f.objetivo_min) + ' h. Si has terminado, para o cambia de trabajo.',
      url: '/#/taller', tag: 'objetivo-' + f.id
    }).catch(() => 0);
    await log(db, { tenantId: f.tenant_id, fichaje: f, actorId: null, accion: 'objetivo', datos: { llevado, objetivo: f.objetivo_min } });
  }
  return n;
}

// 04/12/2026: al fichar la entrada (o volver de la pausa), quien lo tiene marcado (users.config.fichajeAdmin: Alba, José)
// queda fichado solo en «🗂️ Administración / oficina», si no tiene ya un trabajo en marcha
export async function empezarAdministracion(tenantId, userId, ts, req) {
  const u = await one('SELECT config FROM users WHERE id=$1 AND tenant_id=$2', [userId, tenantId]);
  if (!u || !(u.config || {}).fichajeAdmin) return null;
  if (await one('SELECT 1 FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado', [tenantId, userId])) return null;
  const f = await one(`INSERT INTO fichajes(tenant_id,user_id,ot_id,ot_num,matricula,vehiculo,linea_id,linea_txt,objetivo_min,inicio,creado_por)
    VALUES ($1,$2,'NP','','','','administracion','Administración / oficina',0,$3,$2) ON CONFLICT DO NOTHING RETURNING *`, [tenantId, userId, ts]);
  if (f) await log(db, { tenantId, fichaje: f, actorId: userId, accion: 'empezar', datos: { por: 'entrada_jornada' }, req });
  return f;
}
