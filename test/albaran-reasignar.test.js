// 01/12/2026 · Pasar un albarán abierto a otro cliente o a otra matrícula para facturárselo a otro (José).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('albarán: cambiar de cliente y de matrícula (solo abierto)', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-albreas','Alb reasignar','{\"seguridad\":{\"dobleFactor\":false}}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('albreas.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'albreas','ALB',$2) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id", [t.id, rol.id]);
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  const app = await crearApp({ logger: false });
  const req = (method, url, body) => app.inject({ method, url, payload: body, headers: { host: 'albreas.test', cookie } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
  try {
    await q('DELETE FROM albaranes_venta WHERE tenant_id=$1', [t.id]);
    const otro = await one("INSERT INTO clientes(tenant_id,codigo,nombre,nif) VALUES ($1,'888001','EMPRESA OTRA SL','B12345674') ON CONFLICT (tenant_id,codigo) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id", [t.id]);
    const a = await one(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, matricula, lineas, cliente) VALUES ($1, 1, '900000001', '1111AAA', '[]', '{"nombre":"CLIENTE UNO"}') RETURNING id`, [t.id]);
    let r = await req('POST', '/api/albaranes/' + a.id + '/reasignar', { cliente_id: otro.id, matricula: '2222 bbb' });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    const x = await one('SELECT cliente, matricula FROM albaranes_venta WHERE id=$1', [a.id]);
    assert.equal(x.cliente.nombre, 'EMPRESA OTRA SL'); assert.equal(x.cliente.codigo, '888001'); assert.equal(x.cliente.nif, 'B12345674');
    assert.equal(x.matricula, '2222BBB');
    await q("UPDATE albaranes_venta SET estado='facturado', factura_numero='26/1' WHERE id=$1", [a.id]);
    r = await req('POST', '/api/albaranes/' + a.id + '/reasignar', { cliente_id: otro.id });
    assert.equal(r.code, 409, 'facturado: no');
    // 04/12/2026: km del albarán: los de la OT / recepción / presupuesto si no se dan; los abiertos sin km los cogen al abrirlos
    const o = await one("INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen,km) VALUES ($1,'A',777001,'7','abierta','app',123456) RETURNING id", [t.id]);
    const ref = String(900000000 + o.id);
    await q("INSERT INTO ot_recepciones(tenant_id,ot_ref,km) VALUES ($1,$2,123500)", [t.id, ref]).catch(() => {});
    const b2 = await one(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, matricula, lineas, cliente) VALUES ($1, 2, $2, '3333CCC', '[]', '{"nombre":"X"}') RETURNING id`, [t.id, ref]);
    const g = await req('GET', '/api/albaranes/' + b2.id);
    assert.ok([123456, 123500].includes(Number(g.j.albaran.km)), 'coge los km: ' + g.j.albaran.km);
    // 04/12/2026: unir varios albaranes (y presupuestos) del mismo cliente en uno solo
    const cli = '{"nombre":"FLOTA UNIR SL","nif":"B12345674","codigo":"888001"}';
    const lA = JSON.stringify([{ tipo: 'material', ref: 'F1', desc: 'FILTRO', uds: 1, precio: 10, dto: 0, iva: 21, uid: 'a1' }]);
    const lB = JSON.stringify([{ tipo: 'mo', desc: 'MANO DE OBRA', uds: 1, precio: 50, dto: 0, iva: 21, uid: 'b1' }]);
    const u1 = await one(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, ot_num, matricula, lineas, cliente, km, notas) VALUES ($1, 10, $2, '1-A-777001', '3333CCC', $3, $4, 1000, 'nota uno') RETURNING id`, [t.id, ref, lA, cli]);
    const u2 = await one(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, ot_num, matricula, lineas, cliente, km) VALUES ($1, 11, '900000002', '1-A-777002', '4444DDD', $2, $3, 2000) RETURNING id`, [t.id, lB, cli]);
    const ajeno = await one(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, matricula, lineas, cliente) VALUES ($1, 12, $2, '3333CCC', $3, '{"nombre":"OTRO CLIENTE"}') RETURNING id`, [t.id, ref, lA]);
    assert.equal((await req('POST', '/api/albaranes/unir', { albaranes: [u1.id] })).code, 400, 'hacen falta dos');
    r = await req('POST', '/api/albaranes/unir', { albaranes: [u1.id, ajeno.id] });
    assert.equal(r.code, 400); assert.match(r.j.error, /mismo cliente/);
    r = await req('POST', '/api/albaranes/unir', { albaranes: [u1.id, a.id] });
    assert.equal(r.code, 409, 'uno facturado no se une');
    r = await req('POST', '/api/albaranes/unir', { ot: ref, albaranes: [u1.id, u2.id] });
    assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.total, 72.6);
    const nu = await one('SELECT * FROM albaranes_venta WHERE id=$1', [r.j.id]);
    assert.equal(nu.estado, 'abierto'); assert.equal(nu.lineas.length, 2); assert.equal(nu.cliente.nombre, 'FLOTA UNIR SL'); assert.equal(nu.ot_ref, ref);
    assert.equal(Number(nu.km), 2000); assert.match(nu.notas, /Une: ALB 10, ALB 11 · también OT 1-A-777002/); assert.match(nu.notas, /nota uno/);
    const viejos = await one("SELECT count(*)::int n FROM albaranes_venta WHERE id = ANY($1::bigint[]) AND estado='anulado' AND anulado_motivo=$2", [[u1.id, u2.id], 'Unido en ALB ' + r.j.numero]);
    assert.equal(viejos.n, 2, 'los unidos quedan anulados');
    assert.equal((await req('POST', '/api/albaranes/unir', { albaranes: [u1.id, u2.id] })).code, 409, 'no se unen dos veces');
  } finally { await app.close(); }
});
