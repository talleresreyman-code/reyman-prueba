// 01/12/2026 · El aviso de «coche terminado» lleva el albarán previo de la app (no el de la carpeta de OneDrive),
// y la copia en la carpeta del cliente tiene siempre el mismo nombre: un cambio sustituye al archivo, no lo duplica.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(async () => { const { cerrarNavegadorPdf } = await import('../server/modules/taller/mantenimiento.js'); await cerrarNavegadorPdf().catch(() => {}); await pool.end(); });

test('aviso de terminado: el albarán sale de la app y la copia no se duplica', async () => {
  await migrate(() => {});
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-avalb','Aviso albarán','{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *`);
  await q('DELETE FROM albaranes_venta WHERE tenant_id=$1', [t.id]);
  const lineas = [{ tipo: 'mo', desc: 'CAMBIO DE ACEITE', uds: 1, precio: 30, dto: 0 }];
  const a = await one(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, ot_num, matricula, lineas, cliente) VALUES ($1, 7, '900000999', '1-A-261999', '1111AAA', $2, '{"nombre":"CLIENTE PRUEBA"}') RETURNING id`, [t.id, JSON.stringify(lineas)]);

  const { documentoParaEnviar } = await import('../server/modules/archivo/documentos.js');
  const { nombreEnCarpeta } = await import('../server/modules/archivo/carpeta.js');
  const d1 = await documentoParaEnviar(t, '900000999', 'alb');
  assert.ok(d1, 'sale el albarán de la app');
  assert.equal(d1.tipo, 'alb'); assert.equal(d1.origen, 'albaran_app:' + a.id);
  assert.equal(nombreEnCarpeta(d1), 'ALB 7 OT 261999.pdf');

  // sin cambios: el mismo documento
  const d2 = await documentoParaEnviar(t, '900000999', 'alb');
  assert.equal(Number(d2.id), Number(d1.id));

  // cambiado: versión nueva con el mismo nombre en la carpeta (sustituye, no duplica)
  await q(`UPDATE albaranes_venta SET lineas=$2, modificado_en=now() + interval '1 second' WHERE id=$1`, [a.id, JSON.stringify(lineas.concat([{ tipo: 'mo', desc: 'DIAGNOSIS', uds: 1, precio: 40, dto: 0 }]))]);
  const d3 = await documentoParaEnviar(t, '900000999', 'alb');
  assert.notEqual(Number(d3.id), Number(d1.id)); assert.equal(d3.version, 2);
  assert.equal(nombreEnCarpeta(d3), nombreEnCarpeta(d1));

  // anulado: ya no se manda
  await q(`UPDATE albaranes_venta SET estado='anulado' WHERE id=$1`, [a.id]);
  assert.equal(await documentoParaEnviar(t, '900000999', 'alb'), null);
});
