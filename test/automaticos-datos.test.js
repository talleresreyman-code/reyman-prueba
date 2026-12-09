// 05/12/2026 · Avisos automáticos: los datos de cada vuelta. Último cambio de situación solo de las OT abiertas y el contacto
// de las OT cerradas en una sola consulta (ficha de la app; si no, lo último apuntado por el gestor).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('datos de la vuelta de los avisos automáticos', async () => {
  await migrate(() => {});
  const { datosTenant } = await import('../server/modules/automaticos/motor.js');
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Automáticos','{}') RETURNING *", ['prueba-auto-' + Date.now()]);
  await q("INSERT INTO avisos_reglas(tenant_id,clave,nombre,modo) VALUES ($1,'x','X','simulacion')", [t.id]);
  await q(`INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,'ots_abiertas',$2)`, [t.id, JSON.stringify([{ idOT: '700', NumOT: '1-A-700', Estado: '0', idSituacion: '7' }])]);
  const c = await one("INSERT INTO clientes(tenant_id,codigo,nombre,movil) VALUES ($1,'1','ANA PEREZ','612345678') RETURNING id", [t.id]);
  const o = await one("INSERT INTO ots(tenant_id,numero,cliente_id,estado) VALUES ($1,1,$2,'cerrada') RETURNING id", [t.id, c.id]);
  const refApp = String(900000000 + o.id);
  await q(`INSERT INTO ot_situaciones_log(tenant_id,ot_id,sit_antes,sit_nueva) VALUES ($1,'700','6','7'), ($1,'800','6','7'),
    ($1,$2,'15',NULL), ($1,'GEMI-1','15',NULL)`, [t.id, refApp]);
  await q("INSERT INTO avisos_envios(tenant_id,clave,ot_ref,cliente,telefono,canal,plantilla,modo,estado) VALUES ($1,'k1','GEMI-1','LUIS (cód. 77)','34699111222','whatsapp','x','simulacion','simulado')", [t.id]);
  const d = await datosTenant(t, new Date());
  assert.deepEqual(Object.keys(d.ultimos), ['700'], 'solo las OT abiertas');
  const de = ref => d.cierres.find(x => x.ot_id === ref).contacto;
  assert.equal(de(refApp).Movil, '612345678', 'OT de la app: su ficha');
  assert.equal(de(refApp).NombreCliente, 'ANA PEREZ');
  assert.deepEqual([de('GEMI-1').Movil, de('GEMI-1').CodigoCliente], ['699111222', '77'], 'sin ficha: lo del gestor');
});
