// 05/12/2026 · El tablero del taller lee el historial solo de las OT abiertas: las abiertas siguen con sus fichajes, notas y trabajos hechos.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('tablero: historial de las OT abiertas', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const slug = 'prueba-tablero-' + Date.now(), dom = slug + '.test';
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Tablero','{"seguridad":{"dobleFactor":false}}') RETURNING *`, [slug]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dom, t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'jefe','JEFE',$2) RETURNING id", [t.id, rol.id]);
  await q(`INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,'ots_abiertas',$2), ($1,'ots_trabajos',$3)`, [t.id,
    JSON.stringify([{ idOT: '101', NumOT: '1-A-101', Estado: '0', idSituacion: '7', Matricula: '1234ABC' }]),
    JSON.stringify([{ idOT: '101', idLinea: 'L1', Trabajo: 'FRENOS', Minutos: '60' }])]);
  for (const ot of ['101', '555']) {   // 555: OT cerrada hace tiempo, ya no sale
    await q("INSERT INTO fichajes(tenant_id,user_id,ot_id,linea_id,inicio,fin) VALUES ($1,$2,$3,'L1',now() - interval '50 minutes', now() - interval '20 minutes')", [t.id, u.id, ot]);
    await q("INSERT INTO ot_lineas_hechas(tenant_id,ot_id,linea_id,user_id) VALUES ($1,$2,'L1',$3)", [t.id, ot, u.id]);
    await q("INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,'x','1234ABC',$3,'nota','HOLA')", [t.id, ot, u.id]);
  }
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  const app = await crearApp({ logger: false });
  try {
    const r = JSON.parse((await app.inject({ method: 'GET', url: '/api/taller', headers: { host: dom, cookie } })).body);
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300));
    assert.deepEqual(r.ots.map(o => o.id), ['101']);
    const tr = r.ots[0].trabajos[0];
    assert.equal(tr.hecho, 30, 'minutos fichados');
    assert.ok(tr.terminado, 'trabajo marcado como hecho');
    assert.deepEqual(r.ots[0].notas.map(n => n.texto), ['HOLA'], 'su nota');
    // Plan (pendientes): lo mismo, con el historial solo de las OT abiertas
    const { pendientes } = await import('../server/modules/plan/routes.js');
    const pl = await pendientes(t);
    assert.deepEqual(pl.map(o => [o.id, o.lineas[0].hecho, o.lineas[0].terminado]), [['101', 30, true]]);
  } finally { await app.close(); }
});
