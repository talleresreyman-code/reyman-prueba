// 26/11/2026 · Llamar desde el teléfono fijo: configuración (admin), cola por usuario, puente de OFICINA2 con espera y resultado
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.COOKIE_SECURE = 'false';
process.env.FAC_CLAVE_MAESTRA = process.env.FAC_CLAVE_MAESTRA || 'b'.repeat(64);
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { numeroMarcable } = await import('../server/modules/clientes/telefono.js');
let app, t, alba; const ck = {}; const KEY = 'clave-fijo-' + Date.now();
const req = (method, url, u, body, key) => app.inject({ method, url, payload: body, headers: Object.assign({ host: 'fijo.test' }, u ? { cookie: ck[u] } : {}, key ? { 'x-api-key': key } : {}) })
  .then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));

before(async () => {
  await migrate(() => {});
  t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-fijo','Fijo','{"seguridad":{"dobleFactor":false}}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *`);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('fijo.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  await q('INSERT INTO api_keys(tenant_id,nombre,key_hash) VALUES ($1,$2,$3)', [t.id, 'oficina2', crypto.createHash('sha256').update(KEY).digest('hex')]);
  for (const [n, rol] of [['fjose', 'admin'], ['falba', 'oficina']]) {
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    const u = await one('INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id', [t.id, n, n.toUpperCase(), r.id]);
    if (n === 'falba') alba = u.id;
    ck[n] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  }
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); });

test('número a marcar', () => {
  assert.equal(numeroMarcable('+34 611 22 33 44'), '611223344');
  assert.equal(numeroMarcable('0034611223344'), '611223344');
  assert.equal(numeroMarcable('91 870 00 00'), '918700000');
  assert.equal(numeroMarcable('+33 6 12 34 56 78'), '0033612345678');
  assert.equal(numeroMarcable('abc'), '');
});

test('teléfono fijo: configurar, llamar, OFICINA2 lo recoge y avisa', async () => {
  assert.equal((await req('POST', '/api/telefono/fijos', 'falba', { ip: '192.168.1.21' })).code, 403, 'oficina no configura');
  assert.equal((await req('POST', '/api/telefono/fijos', 'fjose', { ip: '8.8.8.8' })).code, 400, 'solo IP de la red del taller');
  let r = await req('POST', '/api/telefono/fijos', 'fjose', { nombre: 'Alba', ip: '192.168.1.21', usuario: 'admin', clave: 'secreta', user_id: alba });
  assert.equal(r.j.ok, true); assert.equal(r.j.fijo.conClave, true);
  assert.ok(!(await one('SELECT clave FROM telefonos_fijos WHERE id=$1', [r.j.fijo.id])).clave.toString().includes('secreta'), 'contraseña cifrada');

  assert.equal((await req('POST', '/api/telefono/llamar', 'fjose', { numero: '611223344' })).code, 400, 'José todavía no tiene teléfono');
  assert.equal((await req('GET', '/api/telefono/mio', 'falba')).j.fijo.nombre, 'Alba');
  r = await req('POST', '/api/telefono/llamar', 'falba', { numero: '+34 611 223 344' });
  assert.equal(r.j.ok, true);
  const id = r.j.id;
  assert.equal((await req('GET', '/api/ingest/telefono/pendientes', null, null, 'mala')).code, 401);
  const p = await req('GET', '/api/ingest/telefono/pendientes?espera=0', null, null, KEY);
  assert.equal(p.j.llamadas.length, 1);
  assert.deepEqual({ ip: p.j.llamadas[0].ip, numero: p.j.llamadas[0].numero, clave: p.j.llamadas[0].clave }, { ip: '192.168.1.21', numero: '611223344', clave: 'secreta' });
  assert.equal((await req('GET', '/api/ingest/telefono/pendientes?espera=0', null, null, KEY)).j.llamadas.length, 0, 'no se marca dos veces');
  await req('POST', '/api/ingest/telefono/' + id + '/resultado', null, { ok: true }, KEY);
  assert.equal((await req('GET', '/api/telefono/llamar/' + id, 'falba')).j.estado, 'hecha');

  // espera larga: la llamada pedida mientras OFICINA2 espera sale al momento
  const espera = req('GET', '/api/ingest/telefono/pendientes?espera=5', null, null, KEY);
  await new Promise(ok => setTimeout(ok, 300));
  await req('POST', '/api/telefono/llamar', 'falba', { numero: '918700000' });
  const e = await espera;
  assert.equal(e.j.llamadas[0].numero, '918700000');
  await req('POST', '/api/ingest/telefono/' + e.j.llamadas[0].id + '/resultado', null, { ok: false, error: 'usuario o contraseña del telefono incorrectos' }, KEY);
  r = await req('GET', '/api/telefono/fijos', 'fjose');
  assert.match(r.j.fijos[0].ultimoError, /contraseña/);
});
