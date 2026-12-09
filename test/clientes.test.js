// 25/11/2026 · Clientes y coches: buscador rápido y ficha del cliente con sus coches y OT
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, pool } from '../server/db.js';
import { buscar, cliente } from '../server/modules/clientes/routes.js';

after(() => pool.end());

test('buscar por matrícula, nombre, teléfono y nº; ficha del cliente', async () => {
  await migrate(() => {});
  const t = (await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-cli', 'Prueba', '{}') RETURNING id")).id;
  const otro = (await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-cli-2', 'Otro', '{}') RETURNING id")).id;
  const c = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil, nif) VALUES ($1,'C77','MARTA GIL','+34611222333','12345678Z') RETURNING id", [t]);
  const v1 = await one("INSERT INTO vehiculos(tenant_id, matricula, modelo) VALUES ($1,'5555KLM','IBIZA') RETURNING id", [t]);
  const v2 = await one("INSERT INTO vehiculos(tenant_id, matricula, modelo) VALUES ($1,'6666KLN','LEON') RETURNING id", [t]);
  await q("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'5555KLM')", [otro]);
  await q("INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde) VALUES ($1,$2,$3,'titular',current_date), ($1,$4,$3,'titular','2020-01-01')", [t, v1.id, c.id, v2.id]);
  await q("UPDATE vehiculo_clientes SET hasta='2024-01-01' WHERE tenant_id=$1 AND vehiculo_id=$2", [t, v2.id]);
  await q("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen, entrada) VALUES ($1,'A',990001,$2,$3,'cerrada','app',now() - interval '3 days')", [t, c.id, v1.id]);

  let r = await buscar(t, '');
  assert.equal(r.recientes, true); assert.equal(r.vehiculos[0].matricula, '5555KLM'); assert.equal(r.vehiculos[0].visitas, 1);
  r = await buscar(t, '5555 klm');
  assert.equal(r.vehiculos.length, 1, 'solo los de este taller'); assert.equal(r.vehiculos[0].titular, 'MARTA GIL');
  r = await buscar(t, 'marta');
  assert.equal(r.clientes.length, 1); assert.equal(r.clientes[0].coches, 1);
  assert.equal((await buscar(t, '611 222 333')).clientes.length, 1);
  assert.equal((await buscar(t, 'C77')).clientes.length, 1);

  const f = await cliente(t, c.id);
  assert.equal(f.vehiculos.length, 2);
  assert.equal(f.vehiculos.find(v => v.matricula === '6666KLN').anterior, true);
  assert.equal(f.ots.length, 1); assert.equal(f.ots[0].matricula, '5555KLM');
  assert.equal(await cliente(otro, c.id), null, 'otro taller no lo ve');
});
