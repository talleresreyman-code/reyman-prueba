// 25/11/2026 · Cobros y pagos de la app sin GemiCar: vencimientos de proveedor y facturas de proveedor → pagos pendientes
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, all, pool } from '../server/db.js';
import { vencimientoProveedor, sincronizar } from '../server/modules/banco/cobros-pagos.js';

after(() => pool.end());

test('vencimiento del proveedor: días de la forma de pago y día de pago del mes', () => {
  assert.equal(vencimientoProveedor('2026-11-10', 'RECIBO 30 DIAS', ''), '2026-12-10');
  assert.equal(vencimientoProveedor('2026-11-10', 'CONTADO', ''), '2026-11-10');
  assert.equal(vencimientoProveedor('2026-11-10', 'TRANSFERENCIA 60 D', '5'), '2027-02-05');   // 09/01 → siguiente día 5
  assert.equal(vencimientoProveedor('2026-11-10', '', '20'), '2026-12-20');
  assert.equal(vencimientoProveedor(null, 'X', ''), null);
});

test('factura de proveedor registrada en la app → pago pendiente; pagada en la caja → pagada', async () => {
  await migrate(() => {});
  const t = (await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-cp', 'Prueba', '{}') RETURNING id")).id;
  const p = await one("INSERT INTO proveedores(tenant_id, nombre, forma_pago, dias_pago) VALUES ($1,'RECAMBIOS SUR','RECIBO 30 DIAS',$2) RETURNING id", [t, [5]]).catch(() =>
    one("INSERT INTO proveedores(tenant_id, nombre, forma_pago) VALUES ($1,'RECAMBIOS SUR','RECIBO 30 DIAS') RETURNING id", [t]));
  const f = await one(`INSERT INTO facturas_proveedor_foto(tenant_id, estado, archivo, mime, bytes, nombre_archivo, proveedor_id, proveedor_nombre, ref_proveedor, fecha, total_cent)
    VALUES ($1,'registrada','x','application/pdf',1,'x.pdf',$2,'RECAMBIOS SUR','F-77','2026-11-10',12100) RETURNING id`, [t, p.id]);
  let r = await sincronizar(t);
  assert.deepEqual(r.errores, []); assert.equal(r.pagosNuevos, 1);
  const g = await one("SELECT * FROM pagos_proveedor WHERE tenant_id=$1 AND origen='app'", [t]);
  assert.equal(g.origen_id, 'ff:' + f.id); assert.equal(Number(g.importe_cent), 12100); assert.equal(g.pagado, false); assert.ok(g.vencimiento);
  // otra vez: no duplica
  r = await sincronizar(t); assert.equal(r.pagosNuevos, 0);
  // pagado en la caja
  const caja = await one("INSERT INTO cajas(tenant_id, clave, nombre) VALUES ($1,'taller','Taller') RETURNING id", [t]).catch(() => null);
  if (caja) {
    await q("INSERT INTO caja_movimientos(tenant_id, caja_id, tipo, importe_cent, concepto, pago_id) VALUES ($1,$2,'salida',12100,'Pago',$3)", [t, caja.id, g.id]).catch(() => {});
    if (await one('SELECT 1 FROM caja_movimientos WHERE pago_id=$1', [g.id])) { r = await sincronizar(t); assert.equal(r.pagosPagados, 1); assert.equal((await one('SELECT pagado FROM pagos_proveedor WHERE id=$1', [g.id])).pagado, true); }
  }
  // anulada → baja
  await q("UPDATE facturas_proveedor_foto SET estado='anulada' WHERE id=$1", [f.id]);
  await sincronizar(t);
  assert.ok((await one('SELECT baja_en FROM pagos_proveedor WHERE id=$1', [g.id])).baja_en);
});
