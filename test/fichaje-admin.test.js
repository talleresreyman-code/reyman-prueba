// 04/12/2026 · Al fichar la entrada, quien tiene «fichajeAdmin» (Alba, José) queda fichado en «Administración / oficina»;
// la pausa lo para y «Vuelvo» lo reanuda; a los demás no. Sin entrada, empezar un trabajo dice que falta la entrada.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('fichaje automático en Administración al entrar', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const { npLista } = await import('../server/modules/tiempos/routes.js');
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-fadm','Fichaje adm','{"seguridad":{"dobleFactor":false},"jornada":{"activo":true},"tiempos":{"np":[{"k":"limpieza","t":"Limpieza"},{"k":"otros","t":"Otros","comentario":true}]}}')
    ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`);
  assert.ok(npLista(t).some(x => x.k === 'administracion'), 'existe aunque el taller tenga su propia lista');
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('fadm.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  const u = async (usuario, rol, config) => {
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    const x = await one(`INSERT INTO users(tenant_id,usuario,nombre,role_id,config) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id, config=EXCLUDED.config RETURNING id`, [t.id, usuario, usuario.toUpperCase(), r.id, JSON.stringify(config)]);
    await q('DELETE FROM fichajes WHERE tenant_id=$1 AND user_id=$2', [t.id, x.id]);
    return { id: x.id, ck: 'rey_sesion=' + (await crearSesion(x.id, 'prueba', true)).token };
  };
  const sfx = Date.now().toString(36);   // los marcajes de jornada no se pueden borrar: usuarios nuevos en cada prueba
  const alba = await u('fadmalba' + sfx, 'oficina', { fichajeAdmin: true }), meca = await u('fadmmeca' + sfx, 'mecanico', {});
  const app = await crearApp({ logger: false });
  const req = (method, url, who, body) => app.inject({ method, url, payload: body, headers: { host: 'fadm.test', cookie: who.ck } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
  const activo = id => one('SELECT * FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado', [t.id, id]);
  try {
    // sin entrada: el trabajo no empieza y se dice por qué
    let r = await req('POST', '/api/tiempos/empezar', meca, { ot_id: 'NP', linea_id: 'limpieza' });
    assert.equal(r.code, 409); assert.equal(r.j.jornada, 'fuera');
    // Alba ficha la entrada → fichada en Administración
    r = await req('POST', '/api/jornada/marcar', alba, { tipo: 'entrada' });
    assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.administracion, true);
    let f = await activo(alba.id); assert.equal(f.ot_id, 'NP'); assert.equal(f.linea_id, 'administracion');
    await req('POST', '/api/jornada/marcar', alba, { tipo: 'inicio_pausa' });
    assert.ok(!(await activo(alba.id)), 'la pausa lo para');
    await req('POST', '/api/jornada/marcar', alba, { tipo: 'fin_pausa' });
    f = await activo(alba.id); assert.equal(f && f.linea_id, 'administracion', 'al volver sigue en Administración');
    // el mecánico: entra y no queda fichado en nada (tiene que elegir su coche)
    r = await req('POST', '/api/jornada/marcar', meca, { tipo: 'entrada' });
    assert.equal(r.j.ok, true); assert.equal(r.j.administracion, false); assert.ok(!(await activo(meca.id)));
  } finally { await app.close(); }
});
