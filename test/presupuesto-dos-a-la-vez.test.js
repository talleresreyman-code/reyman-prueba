// 05/12/2026 · Dos personas con el mismo presupuesto abierto: el segundo en guardar no pisa lo del primero (409 «cambiado»).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('presupuesto guardado por dos personas a la vez', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const slug = 'prueba-pre2-' + Date.now(), dom = slug + '.test';
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Presupuesto a la vez','{"seguridad":{"dobleFactor":false}}') RETURNING *`, [slug]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dom, t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'ofi','OFICINA',$2) RETURNING id", [t.id, rol.id]);
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  const app = await crearApp({ logger: false });
  const req = (method, url, body) => app.inject({ method, url, payload: body, headers: { host: dom, cookie } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
  const linea = desc => [{ tipo: 'libre', desc, uds: 1, precio: 10 }];
  try {
    const n = await req('POST', '/api/materiales/presupuestos', { matricula: '1234ABC', lineas: linea('PASTILLAS') });
    assert.equal(n.j.ok, true, JSON.stringify(n.j));
    const abierto = (await req('GET', '/api/materiales/presupuestos/' + n.j.id)).j.presupuesto;   // los dos lo abren igual
    const a = await req('PUT', '/api/materiales/presupuestos/' + n.j.id, { lineas: linea('DISCOS'), modificado: abierto.modificado });
    assert.equal(a.j.ok, true, 'el primero guarda');
    const b = await req('PUT', '/api/materiales/presupuestos/' + n.j.id, { lineas: linea('ACEITE'), modificado: abierto.modificado });
    assert.equal(b.code, 409); assert.equal(b.j.cambiado, true);
    const ahora = (await req('GET', '/api/materiales/presupuestos/' + n.j.id)).j.presupuesto;
    assert.equal(ahora.lineas[0].desc, 'DISCOS', 'lo del primero no se pisa');
    // con la versión al día, sí guarda
    assert.equal((await req('PUT', '/api/materiales/presupuestos/' + n.j.id, { lineas: linea('ACEITE'), modificado: ahora.modificado })).j.ok, true);
  } finally { await app.close(); }
});
