// 01/12/2026 · Pago de las facturas de proveedor: se apunta a mano (fecha y forma), no es obligatorio para registrar la factura.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, all, pool } from '../server/db.js';
import { leerPago, FORMAS_PAGO } from '../server/modules/compras/facturas-foto.js';

after(() => pool.end());

test('pago de la factura de proveedor: opcional, con fecha y forma', async () => {
  await migrate(() => {});
  const cols = (await all("SELECT column_name FROM information_schema.columns WHERE table_name='facturas_proveedor_foto'")).map(r => r.column_name);
  for (const c of ['pagada', 'pagada_en', 'forma_pago', 'pago_nota', 'pago_por', 'pago_apuntado_en']) assert.ok(cols.includes(c), c);
  assert.ok(FORMAS_PAGO.includes('Transferencia') && FORMAS_PAGO.includes('Efectivo') && FORMAS_PAGO.includes('Tarjeta'));
  assert.equal(leerPago(undefined), null, 'sin pago: no se toca');
  assert.deepEqual(leerPago({ pagada: false, forma: 'Tarjeta', fecha: '2026-11-30', nota: 'x' }), { pagada: false, fecha: null, forma: '', nota: '' }, 'sin pagar no guarda forma ni fecha');
  assert.deepEqual(leerPago({ pagada: true, forma: 'Transferencia', fecha: '2026-11-30', nota: ' TRF 123 ' }), { pagada: true, fecha: '2026-11-30', forma: 'Transferencia', nota: 'TRF 123' });
  const sinFecha = leerPago({ pagada: true, forma: 'Efectivo' });
  assert.match(sinFecha.fecha, /^\d{4}-\d{2}-\d{2}$/, 'sin fecha: hoy');
  assert.ok(leerPago({ pagada: true, forma: 'Bizum raro' }).error, 'forma no válida');
  assert.ok(leerPago({ pagada: true, fecha: '2099-01-01' }).error, 'fecha futura no');
  assert.ok(leerPago({ pagada: true, fecha: '30/11/2026' }).error, 'fecha mal escrita');
});

test('pago de la factura de proveedor: efectivo sale de la caja al momento; transferencia espera al banco', async () => {
  process.env.COOKIE_SECURE = 'false';
  const { crearApp } = await import('../server/index.js');
  const { one, q } = await import('../server/db.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-pagofp','Pago FP','{\"seguridad\":{\"dobleFactor\":false}}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('pagofp.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'pagofp','PAGO',$2) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id", [t.id, rol.id]);
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  const app = await crearApp({ logger: false });
  const req = (method, url, body) => app.inject({ method, url, payload: body, headers: { host: 'pagofp.test', cookie } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
  const nueva = async ref => (await one(`INSERT INTO facturas_proveedor_foto(tenant_id, estado, archivo, proveedor_nombre, ref_proveedor, fecha, base_cent, iva_cent, total_cent)
    VALUES ($1,'revisar','x.jpg','RECAMBIOS PAGO',$2,current_date - 1,10000,2100,12100) RETURNING id`, [t.id, ref])).id;
  const cuerpo = { proveedorNombre: 'RECAMBIOS PAGO', ref: '', fecha: new Date(Date.now() - 864e5).toISOString().slice(0, 10), base: '100', iva: '21', retencion: '0', total: '121' };
  try {
    // efectivo al registrar: salida de la caja y pago confirmado
    const a = await nueva('EF-1');
    let r = await req('PUT', '/api/compras/facturas-foto/' + a, Object.assign({}, cuerpo, { ref: 'EF-1', registrar: true, pago: { pagada: true, forma: 'Efectivo' } }));
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    assert.equal(r.j.factura.pago.confirmado.como, 'caja');
    const k = await one("SELECT k.* FROM caja_movimientos k JOIN pagos_proveedor g ON g.id=k.pago_id WHERE g.tenant_id=$1 AND g.origen_id=$2 AND k.anulado_en IS NULL", [t.id, 'ff:' + a]);
    assert.equal(k.tipo, 'salida'); assert.equal(Number(k.importe_cent), 12100);
    // quitar el pago anula la salida de caja
    r = await req('POST', '/api/compras/facturas-foto/' + a + '/pago', { pagada: false });
    assert.equal(r.j.factura.pago.confirmado, null);
    assert.ok(await one('SELECT anulado_en FROM caja_movimientos WHERE id=$1 AND anulado_en IS NOT NULL', [k.id]));
    // transferencia: apuntada, pendiente del banco (sin caja)
    const b = await nueva('TR-1');
    r = await req('PUT', '/api/compras/facturas-foto/' + b, Object.assign({}, cuerpo, { ref: 'TR-1', registrar: true }));
    assert.equal(r.j.factura.pago.pagada, false, 'registrada sin pago');
    r = await req('POST', '/api/compras/facturas-foto/' + b + '/pago', { pagada: true, forma: 'Transferencia', fecha: cuerpo.fecha });
    assert.equal(r.j.factura.pago.pagada, true); assert.equal(r.j.factura.pago.confirmado, null, 'espera al banco');
    assert.equal(await one("SELECT k.id FROM caja_movimientos k JOIN pagos_proveedor g ON g.id=k.pago_id WHERE g.origen_id=$1", ['ff:' + b]), null);
  } finally { await app.close(); }
});
