// 05/12/2026 (FAC 1.0.5) · Una OT no se factura dos veces: aviso al facturar albaranes si la OT ya tiene factura hecha
// desde la OT, y los albaranes se marcan facturados dentro de la transacción de la factura (solo uno gana).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('facturar dos veces la misma OT', async () => {
  await migrate(() => {});
  const { yaFacturadas } = await import('../server/modules/facturacion/emision.js');
  const { fac } = await import('../server/modules/facturacion/base.js');
  const { marcarAlbaranesFacturados } = await import('../server/modules/materiales/albaranes.js');
  const t = await one("INSERT INTO tenants(slug,nombre) VALUES ('prueba-fac2','Facturar dos veces') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const e = await one("INSERT INTO fac_emisores(tenant_id,nif,razon_social) VALUES ($1,'B00000000','EMISOR PRUEBA') ON CONFLICT (tenant_id,nif) DO UPDATE SET razon_social=EXCLUDED.razon_social RETURNING id", [t.id]);
  const s = await one("INSERT INTO fac_series(tenant_id,emisor_id,entorno,codigo,tipo,ejercicio) VALUES ($1,$2,'test','P2','ordinaria',2026) ON CONFLICT (tenant_id,emisor_id,entorno,codigo,ejercicio) DO UPDATE SET activa=true RETURNING id", [t.id, e.id]);
  const n0 = Number((await one('SELECT coalesce(max(num_secuencia),0) AS n FROM fac_facturas WHERE serie_id=$1', [s.id])).n);
  const factura = (n, origen) => one(`INSERT INTO fac_facturas(tenant_id,emisor_id,serie_id,entorno,serie,numero,num_secuencia,fecha_expedicion,tipo_factura,emisor,base_cent,cuota_cent,total_cent,desglose,origen,huella_contenido)
    VALUES ($1,$2,$3,'test','P2',$4,$5,'2026-12-05','F1','{}',100,21,121,'[]',$6,'x') RETURNING id`, [t.id, e.id, s.id, 'P2-' + n, n, origen]);
  const ot = String(900000000 + 4242 + n0);   // OT nueva en cada pasada (las facturas no se borran)

  // factura de un albarán de la OT: facturar otro albarán de la misma OT no avisa; facturar la OT entera, sí
  await factura(n0 + 1, { ot_ref: ot, albaranes: [1] });
  assert.equal((await yaFacturadas(t, [ot], 'test', { soloSinAlbaran: true })).length, 0, 'otro albarán de la misma OT: sin aviso');
  assert.equal((await yaFacturadas(t, [ot], 'test')).length, 1, 'la OT entera: aviso');
  // factura hecha desde la OT: facturar después uno de sus albaranes avisa (antes no se comprobaba)
  await factura(n0 + 2, { ot_ref: ot });
  assert.equal((await yaFacturadas(t, [ot], 'test', { soloSinAlbaran: true })).length, 1, 'albarán de una OT ya facturada: aviso');

  // marcar albaranes dentro de la transacción de facturación (rol fac_app → normal → fac_app): solo una vez
  await q('DELETE FROM albaranes_venta WHERE tenant_id=$1', [t.id]);
  const a = await one("INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, lineas, cliente) VALUES ($1, 1, $2, '[]', '{}') RETURNING id", [t.id, ot]);
  const marcar = () => fac(t.id, async c => {
    await c.query('RESET ROLE');
    const n = await marcarAlbaranesFacturados(t.id, [a.id], { id: 1, numero: 'P2-1' }, c);
    await c.query('SET LOCAL ROLE fac_app');
    await c.q('SELECT 1 FROM fac_facturas LIMIT 1');   // sigue con el rol de facturación
    return n;
  });
  assert.equal(await marcar(), 1);
  assert.equal(await marcar(), 0, 'ya facturado: no se marca otra vez');
  assert.equal((await one('SELECT estado, factura_numero FROM albaranes_venta WHERE id=$1', [a.id])).estado, 'facturado');
});
