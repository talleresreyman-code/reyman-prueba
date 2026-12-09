// 04/12/2026 · Tareas pendientes: «Me encargo» saca el aviso de Avisos y lo pasa a Tareas; nueva tarea a mano, pasar,
// posponer, nota, hecha, devolver a Avisos; permisos y talleres separados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.COOKIE_SECURE = 'false';
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');

let app, T, T2;
const ck = {}, uid = {};
async function taller(slug, dom) {
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,$2,'{\"seguridad\":{\"dobleFactor\":false}}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *", [slug, 'Taller ' + slug]);
  await q('DELETE FROM avisos WHERE tenant_id=$1', [t.id]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [dom, t.id]);
  return t;
}
async function usuario(t, nombre, rol) {
  const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
  const u = await one(`INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4)
    ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id`, [t.id, nombre, nombre.toUpperCase(), r.id]);
  uid[nombre] = u.id; ck[nombre] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
}
const req = (method, url, user, body, host = 'tareas.test') => app.inject({ method, url, payload: body, headers: Object.assign({ host }, user ? { cookie: ck[user] } : {}) })
  .then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));

before(async () => {
  await migrate(() => {});
  T = await taller('prueba-tareas', 'tareas.test'); T2 = await taller('prueba-tareas-2', 'tareas2.test');
  await usuario(T, 'tofi', 'oficina'); await usuario(T, 'tjefe', 'admin'); await usuario(T, 'tmeca', 'mecanico'); await usuario(T2, 'totro', 'admin');
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); });

test('tareas: «Me encargo» la pasa de Avisos a Tareas y se gestiona allí', async () => {
  const a = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,estado) VALUES ($1,'clientes','normal','LLAMAR CLIENTE','Pide presupuesto','8452HVY','pendiente') RETURNING id`, [T.id]);
  assert.equal((await req('GET', '/api/avisos', 'tofi')).j.pendientes.length, 1);
  assert.equal((await req('POST', '/api/avisos/' + a.id + '/gestiono', 'tofi', {})).j.ok, true);
  assert.equal((await req('GET', '/api/avisos', 'tofi')).j.pendientes.length, 0, 'ya no está en Avisos');
  assert.equal((await req('GET', '/api/avisos/resumen', 'tofi')).j.pendientes, 0);
  let r = await req('GET', '/api/tareas', 'tofi');
  assert.equal(r.j.tareas.length, 1); assert.equal(r.j.tareas[0].gestiona.id, uid.tofi); assert.equal(r.j.tareas[0].vence, r.j.hoy, 'para hoy');
  assert.ok(r.j.personas.some(p => p.id === uid.tjefe)); assert.ok(!r.j.personas.some(p => p.id === uid.tmeca), 'el mecánico no resuelve avisos');
  assert.equal((await req('GET', '/api/tareas/resumen', 'tofi')).j.mias, 1);
  // posponer, nota, pasar
  assert.equal((await req('POST', '/api/tareas/' + a.id + '/vence', 'tofi', { fecha: '2026-12-31' })).j.ok, true);
  assert.equal((await req('POST', '/api/tareas/' + a.id + '/nota', 'tofi', { texto: 'no contesta' })).j.ok, true);
  assert.equal((await req('POST', '/api/tareas/' + a.id + '/nota', 'tofi', { texto: ' ' })).code, 400);
  assert.equal((await req('POST', '/api/tareas/' + a.id + '/pasar', 'tofi', { user_id: uid.tmeca })).code, 400, 'a un mecánico no');
  assert.equal((await req('POST', '/api/tareas/' + a.id + '/pasar', 'tofi', { user_id: uid.tjefe })).j.ok, true);
  r = await req('GET', '/api/tareas', 'tjefe');
  const t = r.j.tareas[0];
  assert.equal(t.gestiona.id, uid.tjefe); assert.equal(t.vence, '2026-12-31'); assert.deepEqual(t.notas.map(n => n.t), ['Para el 31/12/2026', 'no contesta', 'Pasada de TOFI a TJEFE']);
  // otro taller no la ve ni la toca
  assert.equal((await req('GET', '/api/tareas', 'totro', null, 'tareas2.test')).j.tareas.length, 0);
  assert.equal((await req('POST', '/api/tareas/' + a.id + '/nota', 'totro', { texto: 'x' }, 'tareas2.test')).code, 404);
  // devolver a Avisos y volver a cogerla; hecha
  await req('POST', '/api/avisos/' + a.id + '/gestiono', 'tjefe', { soltar: true });
  assert.equal((await req('GET', '/api/avisos', 'tofi')).j.pendientes.length, 1);
  await req('POST', '/api/avisos/' + a.id + '/gestiono', 'tjefe', {});
  assert.equal((await req('POST', '/api/avisos/' + a.id + '/hecho', 'tjefe', {})).j.ok, true);
  r = await req('GET', '/api/tareas', 'tjefe');
  assert.equal(r.j.tareas.length, 0); assert.equal(r.j.hechasHoy, 1);
});

test('tareas: nueva a mano, para otra persona; el mecánico no puede crearlas', async () => {
  assert.equal((await req('POST', '/api/tareas', 'tofi', { titulo: '' })).code, 400);
  const r = await req('POST', '/api/tareas', 'tofi', { titulo: 'Llamar a Trend Cars', matricula: '1234 abc', para: uid.tjefe, vence: '2026-12-10', urgente: true });
  assert.equal(r.j.ok, true);
  const t = (await req('GET', '/api/tareas', 'tjefe')).j.tareas.find(x => x.id === r.j.id);
  assert.equal(t.gestiona.id, uid.tjefe); assert.equal(t.mat, '1234ABC'); assert.equal(t.pr, 'urgente'); assert.equal(t.vence, '2026-12-10'); assert.match(t.titulo, /Trend Cars/);
  assert.equal((await req('POST', '/api/tareas', 'tmeca', { titulo: 'x' })).code, 403);
});
