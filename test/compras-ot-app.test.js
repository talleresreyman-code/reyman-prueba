// 05/12/2026 · Compras: la pieza se pone en la OT abierta de la app cuyo presupuesto o albarán lleva esa referencia
// (y no en una OT ya cerrada con la misma referencia).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('pieza de proveedor → OT abierta de la app por referencia', async () => {
  await migrate(() => {});
  const { autoOTTaller } = await import('../server/modules/compras/auto.js');
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Compras app','{}') RETURNING *", ['prueba-compras-' + Date.now()]);
  const ot = estado => one("INSERT INTO ots(tenant_id,numero,estado,entrada) VALUES ($1,$2,$3,current_date - 2) RETURNING id", [t.id, Math.floor(Math.random() * 1e6), estado]);
  const abierta = await ot('abierta'), cerrada = await ot('cerrada'), otra = await ot('abierta');
  const linea = ref => JSON.stringify([{ tipo: 'material', ref, desc: 'PIEZA', uds: 1, precio: 10 }]);
  await q("INSERT INTO presupuestos_rapidos(tenant_id,numero,ot_id,lineas) VALUES ($1,1,$2,$3), ($1,2,$4,$3)", [t.id, abierta.id, linea('FILTRO12345'), cerrada.id]);
  await q("INSERT INTO albaranes_venta(tenant_id,numero,ot_ref,lineas,cliente) VALUES ($1,1,$2,$3,'{}')", [t.id, String(900000000 + otra.id), linea('PASTILLA999')]);
  const alb = await one("INSERT INTO albaranes_proveedor(tenant_id,fecha) VALUES ($1,current_date) RETURNING id", [t.id]);
  const l1 = await one("INSERT INTO albaranes_proveedor_lineas(tenant_id,albaran_id,referencia,descripcion,importe_cent) VALUES ($1,$2,'FILTRO12345','FILTRO',1000) RETURNING id", [t.id, alb.id]);
  const l2 = await one("INSERT INTO albaranes_proveedor_lineas(tenant_id,albaran_id,referencia,descripcion,importe_cent) VALUES ($1,$2,'PASTILLA999','PASTILLAS',1000) RETURNING id", [t.id, alb.id]);
  await autoOTTaller(t.id);
  const otDe = async l => (await one('SELECT ot_id FROM albaranes_proveedor_lineas WHERE id=$1', [l.id])).ot_id;
  assert.equal(await otDe(l1), abierta.id, 'por el presupuesto de la OT abierta (no la cerrada)');
  assert.equal(await otDe(l2), otra.id, 'por el albarán de venta de la OT abierta');
});
