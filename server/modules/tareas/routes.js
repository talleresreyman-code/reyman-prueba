// ✅ Tareas pendientes (04/12/2026, José: «los avisos no realizados completamente se transforman en tareas pendientes de
// realizar y desaparecen de avisos»). Una tarea es un aviso pendiente que alguien ha cogido con «🙋 Me encargo»
// (avisos.gestiona_id): sale de Avisos y aparece aquí a nombre de quien la lleva, con fecha límite y notas de seguimiento.
// También se pueden crear a mano. Hecha = el aviso queda hecho; «Devolver a Avisos» la suelta.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { enriquecedor } from '../avisos/routes.js';

export const modulo = { id: 'tareas', titulo: 'Tareas pendientes', corto: 'Tareas', icono: 'check', orden: 10.5, menu: true, permisos: ['avisos.ver'] };

const txt = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const fechaOk = f => /^\d{4}-\d\d-\d\d$/.test(String(f || '')) ? String(f) : null;

// Quién puede llevar tareas: los usuarios activos que pueden resolver avisos
export async function personasTareas(tenantId) {
  const us = await all(`SELECT u.id, u.nombre, r.permisos FROM users u JOIN roles r ON r.id=u.role_id
    WHERE u.tenant_id=$1 AND u.activo AND NOT coalesce((u.config->>'prueba')::boolean, false) ORDER BY u.nombre`, [tenantId]);
  return us.filter(u => tiene(u.permisos || [], 'avisos.resolver')).map(u => ({ id: u.id, nombre: u.nombre }));
}

export function registrar(app) {
  const ver = { preHandler: requiere('avisos.ver') }, resolver = { preHandler: requiere('avisos.resolver') };
  const tarea = (t, id) => one(`SELECT * FROM avisos WHERE id=$1 AND tenant_id=$2 AND estado='pendiente' AND gestiona_id IS NOT NULL`, [id, t]);

  app.get('/api/tareas', ver, async req => {
    const t = req.tenant.id;
    const filas = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND gestiona_id IS NOT NULL
      ORDER BY vence NULLS LAST, CASE prioridad WHEN 'urgente' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, gestiona_desde`, [t]);
    const hechas = await one(`SELECT count(*)::int AS n FROM avisos WHERE tenant_id=$1 AND estado='hecho' AND gestiona_id IS NOT NULL
      AND resuelto_en > date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid'`, [t]);
    const conOT = await enriquecedor(req);
    const hoy = (await one(`SELECT (now() AT TIME ZONE 'Europe/Madrid')::date::text AS d`)).d;
    return { ok: true, hoy, yo: req.user.id, puede: tiene(req.user.permisos, 'avisos.resolver'), tareas: filas.map(conOT), hechasHoy: hechas.n, personas: await personasTareas(t) };
  });
  // Para la insignia del menú: las mías y, de ellas, las vencidas
  app.get('/api/tareas/resumen', ver, async req => {
    const r = await one(`SELECT count(*) FILTER (WHERE gestiona_id=$2)::int AS mias,
        count(*) FILTER (WHERE gestiona_id=$2 AND vence < (now() AT TIME ZONE 'Europe/Madrid')::date)::int AS vencidas
      FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND gestiona_id IS NOT NULL`, [req.tenant.id, req.user.id]);
    return { ok: true, ...r };
  });
  // Nueva tarea a mano
  app.post('/api/tareas', resolver, async (req, reply) => {
    const b = req.body || {}, titulo = txt(b.titulo, 200);
    if (!titulo) return reply.code(400).send({ ok: false, error: 'Escribe qué hay que hacer' });
    const ps = await personasTareas(req.tenant.id), para = ps.find(p => p.id === Number(b.para)) || ps.find(p => p.id === req.user.id) || { id: req.user.id, nombre: req.user.nombre };
    const r = await one(`INSERT INTO avisos(tenant_id, categoria, prioridad, titulo, detalle, matricula, telefono, origen, estado, gestiona_id, gestiona_nombre, gestiona_desde, vence)
      VALUES ($1,'tareas',$2,$3,$4,$5,$6,'app','pendiente',$7,$8,now(),$9) RETURNING id`,
      [req.tenant.id, b.urgente ? 'urgente' : 'normal', '📝 ' + titulo, txt(b.detalle, 3000), txt(b.matricula, 20).toUpperCase().replace(/[\s-]/g, ''), txt(b.telefono, 20), para.id, para.nombre, fechaOk(b.vence) || null]);
    if (para.id !== req.user.id) await notificar(req.tenant, { userIds: [para.id] }, { titulo: 'Nueva tarea para ti', cuerpo: titulo, url: '/#/tareas', tag: 'tarea-' + r.id }).catch(() => 0);
    await auditar(req.tenant.id, req.user.id, 'tarea_nueva', { id: r.id, titulo, para: para.id });
    return { ok: true, id: r.id };
  });
  // Pasarla a otra persona
  app.post('/api/tareas/:id/pasar', resolver, async (req, reply) => {
    const a = await tarea(req.tenant.id, req.params.id);
    if (!a) return reply.code(404).send({ ok: false, error: 'Esa tarea ya no está pendiente' });
    const p = (await personasTareas(req.tenant.id)).find(x => x.id === Number((req.body || {}).user_id));
    if (!p) return reply.code(400).send({ ok: false, error: 'Elige a quién se la pasas' });
    await q(`UPDATE avisos SET gestiona_id=$1, gestiona_nombre=$2, gestiona_desde=now(), notas = notas || $3::jsonb, updated_at=now() WHERE id=$4`,
      [p.id, p.nombre, JSON.stringify([{ t: 'Pasada de ' + (a.gestiona_nombre || '—') + ' a ' + p.nombre, por: req.user.nombre, en: new Date().toISOString() }]), a.id]);
    if (p.id !== req.user.id) await notificar(req.tenant, { userIds: [p.id] }, { titulo: 'Te han pasado una tarea', cuerpo: String(a.titulo || '').slice(0, 120), url: '/#/tareas', tag: 'tarea-' + a.id }).catch(() => 0);
    await auditar(req.tenant.id, req.user.id, 'tarea_pasar', { id: a.id, a: p.id });
    return { ok: true };
  });
  // Fecha límite (posponer o quitarla)
  app.post('/api/tareas/:id/vence', resolver, async (req, reply) => {
    const a = await tarea(req.tenant.id, req.params.id);
    if (!a) return reply.code(404).send({ ok: false, error: 'Esa tarea ya no está pendiente' });
    const f = fechaOk((req.body || {}).fecha);
    await q(`UPDATE avisos SET vence=$1, notas = notas || $2::jsonb, updated_at=now() WHERE id=$3`,
      [f, JSON.stringify([{ t: f ? 'Para el ' + f.split('-').reverse().join('/') : 'Sin fecha límite', por: req.user.nombre, en: new Date().toISOString() }]), a.id]);
    return { ok: true };
  });
  // Nota de seguimiento («no contesta, volver a llamar a las 17 h»)
  app.post('/api/tareas/:id/nota', resolver, async (req, reply) => {
    const a = await tarea(req.tenant.id, req.params.id), t = txt((req.body || {}).texto, 500);
    if (!a) return reply.code(404).send({ ok: false, error: 'Esa tarea ya no está pendiente' });
    if (!t) return reply.code(400).send({ ok: false, error: 'Escribe la nota' });
    await q(`UPDATE avisos SET notas = notas || $1::jsonb, updated_at=now() WHERE id=$2`, [JSON.stringify([{ t, por: req.user.nombre, en: new Date().toISOString() }]), a.id]);
    return { ok: true };
  });
}
