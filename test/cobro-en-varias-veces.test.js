// 05/12/2026 · Cobros en varias veces en la Caja: el recibo se parte (lo cobrado / lo que falta), la factura apunta solo lo
// cobrado de verdad y una sola vez, y si se anula el apunte de caja, el cobro se anula en la factura y el recibo vuelve a pendiente.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, all, q, pool } from '../server/db.js';

after(() => pool.end());

test('cobro de una factura en varias veces en la caja', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const { sincronizar } = await import('../server/modules/banco/cobros-pagos.js');
  const slug = 'prueba-cobro-' + Date.now(), dom = slug + '.test';   // taller nuevo en cada pasada: las facturas no se borran
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Cobro en varias veces','{"seguridad":{"dobleFactor":false}}') RETURNING *`, [slug]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dom, t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'cajero','CAJERO',$2) RETURNING id", [t.id, rol.id]);
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  const app = await crearApp({ logger: false });
  const req = (method, url, body) => app.inject({ method, url, payload: body, headers: { host: dom, cookie } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
  try {
    // factura real de 300 € (insertada a mano: aquí no hay Verifacti)
    const e = await one("INSERT INTO fac_emisores(tenant_id,nif,razon_social) VALUES ($1,'B00000000','EMISOR') RETURNING id", [t.id]);
    const s = await one("INSERT INTO fac_series(tenant_id,emisor_id,entorno,codigo,tipo,ejercicio) VALUES ($1,$2,'prod','F26','ordinaria',2026) RETURNING id", [t.id, e.id]);
    const f = await one(`INSERT INTO fac_facturas(tenant_id,emisor_id,serie_id,entorno,serie,numero,num_secuencia,fecha_expedicion,tipo_factura,emisor,receptor,base_cent,cuota_cent,total_cent,desglose,huella_contenido)
      VALUES ($1,$2,$3,'prod','F26','F26-0001',1,current_date,'F1','{}','{"nombre":"CLIENTE"}',24793,5207,30000,'[]','x') RETURNING id`, [t.id, e.id, s.id]);
    const cobrado = async () => Number((await one('SELECT coalesce(sum(importe_cent),0) AS s FROM fac_cobros WHERE factura_id=$1', [f.id])).s);
    const recibos = () => all("SELECT id, origen_id, importe_cent::int AS imp, pagado FROM cobros_cliente WHERE tenant_id=$1 AND baja_en IS NULL ORDER BY id", [t.id]);
    await sincronizar(t.id);
    let rs = await recibos();
    assert.deepEqual(rs.map(r => [r.imp, r.pagado]), [[30000, false]]);

    // más de lo que queda: no
    assert.equal((await req('POST', '/api/caja/movimientos', { tipo: 'entrada', cobro_id: rs[0].id, importe: 400 })).code, 400);
    // 100 € a cuenta: el recibo se parte en 100 (cobrado) y 200 (pendiente)
    const k1 = await req('POST', '/api/caja/movimientos', { tipo: 'entrada', cobro_id: rs[0].id, importe: 100 });
    assert.equal(k1.j.ok, true, JSON.stringify(k1.j));
    await sincronizar(t.id); await sincronizar(t.id);   // dos vueltas: no se apunta dos veces
    rs = await recibos();
    assert.deepEqual(rs.map(r => [r.imp, r.pagado]), [[10000, true], [20000, false]], 'partido, el primero cobrado');
    assert.equal(await cobrado(), 10000, 'en la factura solo lo cobrado, una vez');
    // el resto, otro día
    const k2 = await req('POST', '/api/caja/movimientos', { tipo: 'entrada', cobro_id: rs[1].id, importe: 200 });
    assert.equal(k2.j.ok, true, JSON.stringify(k2.j));
    assert.equal((await req('POST', '/api/caja/movimientos', { tipo: 'entrada', cobro_id: rs[1].id, importe: 1 })).code, 400, 'ya cobrado');
    await sincronizar(t.id);
    assert.equal(await cobrado(), 30000);
    assert.deepEqual((await recibos()).map(r => [r.imp, r.pagado]), [[10000, true], [20000, true]]);
    // se anula el apunte de 200: se anula en la factura y ese recibo vuelve a pendiente
    assert.equal((await req('POST', '/api/caja/movimientos/' + k2.j.id + '/anular', { motivo: 'era otro cliente' })).j.ok, true);
    await sincronizar(t.id); await sincronizar(t.id);
    assert.equal(await cobrado(), 10000, 'cobro anulado en la factura');
    assert.deepEqual((await recibos()).map(r => [r.imp, r.pagado]), [[10000, true], [20000, false]], 'vuelve a pendiente');
  } finally { await app.close(); }
});
