// 05/12/2026 · PIN: muchas peticiones a la vez con PIN malo no pasan de 5 intentos; el usuario queda bloqueado 15 min.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('ráfaga de PIN malos a la vez', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { hashPin } = await import('../server/auth.js');
  const slug = 'prueba-pin-' + Date.now(), dom = slug + '.test';
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ($1,'PIN a la vez','{"seguridad":{"dobleFactor":false}}') RETURNING *`, [slug]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dom, t.id]);
  const rol = await one("INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,'mecanico','MECÁNICO','{}') RETURNING id", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id,pin_hash) VALUES ($1,'pepe','PEPE',$2,$3) RETURNING id", [t.id, rol.id, hashPin('1234')]);
  const app = await crearApp({ logger: false });
  const entrar = pin => app.inject({ method: 'POST', url: '/api/entrar', payload: { usuario: 'pepe', pin }, headers: { host: dom } }).then(r => r.statusCode);
  try {
    const codes = await Promise.all(Array.from({ length: 30 }, (_, i) => entrar(String(5000 + i))));
    assert.equal(codes.filter(c => c === 401).length, 5, 'solo 5 PIN probados: ' + codes.join(','));
    assert.equal(codes.filter(c => c === 429).length, 25);
    assert.equal(await entrar('1234'), 429, 'bloqueado aunque ahora acierte');
    // pasado el bloqueo, el PIN bueno entra y el contador vuelve a 0
    await q("UPDATE users SET bloqueo_hasta = now() - interval '1 minute' WHERE id=$1", [u.id]);
    assert.equal(await entrar('1234'), 200);
    const f = await one('SELECT pin_fallos, bloqueo_hasta FROM users WHERE id=$1', [u.id]);
    assert.deepEqual([f.pin_fallos, f.bloqueo_hasta], [0, null]);
  } finally { await app.close(); }
});

test('ráfaga de códigos 2FA malos a la vez', async () => {
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const slug = 'prueba-2fa-' + Date.now(), dom = slug + '.test';
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,'2FA a la vez','{}') RETURNING *", [slug]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dom, t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one(`INSERT INTO users(tenant_id,usuario,nombre,role_id,mfa_metodo,mfa_activo_en,mfa_codigo,mfa_codigo_expira)
    VALUES ($1,'jefe','JEFE',$2,'correo',now(),'x',now() + interval '10 minutes') RETURNING id`, [t.id, rol.id]);
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', false)).token;
  const app = await crearApp({ logger: false });
  const verificar = codigo => app.inject({ method: 'POST', url: '/api/2fa/verificar', payload: { codigo }, headers: { host: dom, cookie } }).then(r => r.statusCode);
  try {
    const codes = await Promise.all(Array.from({ length: 30 }, (_, i) => verificar(String(100000 + i))));
    assert.equal(codes.filter(c => c === 401).length, 5, 'solo 5 códigos probados: ' + codes.join(','));
    assert.equal(codes.filter(c => c === 429).length, 25);
  } finally { await app.close(); }
});
