// 01/12/2026 · Con GemiCar apagado nada depende de él: listados para n8n desde la app, economía e indicadores con los albaranes,
// presupuestos y facturas de la app, y el historial de GemiCar de cada OT con la referencia nueva.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('sin GemiCar: economía, horas vendidas y listados salen de la app', async () => {
  await migrate(() => {});
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-singc','Sin GemiCar','{"gemicar":{"apagado":true}}')
    ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`);
  await q('DELETE FROM albaranes_venta WHERE tenant_id=$1', [t.id]);
  await q("DELETE FROM indicadores_vendidas WHERE tenant_id=$1", [t.id]);
  const lineas = [
    { tipo: 'mo', desc: 'SUSTITUIR PASTILLAS', uds: 1.5, precio: 60, dto: 0 },
    { tipo: 'rec', desc: 'PASTILLAS', ref: 'P123', uds: 1, precio: 40, dto: 10 }
  ];
  await q(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, ot_num, matricula, lineas, creado_en) VALUES ($1, 1, '900000777', '1-A-1', '1234ABC', $2, '2026-12-02T10:00:00Z')`, [t.id, JSON.stringify(lineas)]);
  await q(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, lineas, estado, creado_en) VALUES ($1, 2, '900000778', $2, 'anulado', '2026-12-02T10:00:00Z')`, [t.id, JSON.stringify(lineas)]);

  const { filasEconomiaApp } = await import('../server/modules/economia/datos-app.js');
  const v = await filasEconomiaApp(t.id, 'economia_ventas');
  assert.equal(v.length, 2, 'solo el albarán no anulado');
  const mo = v.find(x => x.EsMO === '1'), re = v.find(x => x.EsMO === '0');
  assert.equal(mo.Base, 90); assert.equal(mo.Unidades, 1.5); assert.equal(mo.Mes, '2026-12'); assert.equal(mo.App, '1');
  assert.equal(re.Base, 36); assert.equal(re.LineasSinCoste, 1, 'sin coste conocido');
  const rent = await filasEconomiaApp(t.id, 'ots_rentabilidad');
  assert.equal(rent[0].idOT, '900000777'); assert.equal(rent[0].Matricula, '1234ABC');

  // dataset() con GemiCar apagado añade lo de la app detrás de lo de GemiCar
  const { dataset } = await import('../server/modules/taller/routes.js');
  const d = await dataset(t.id, 'economia_ventas');
  assert.ok(d.filas.some(f => f.App === '1' && f.idOT === '900000777'));

  // Indicadores: las horas de mano de obra del albarán cuentan como vendidas; las del anulado no
  const { vendidasApp } = await import('../server/modules/indicadores/routes.js');
  assert.equal(await vendidasApp(t.id), 1);
  const h = await one("SELECT sum(horas)::float AS h, sum(importe)::float AS i FROM indicadores_vendidas WHERE tenant_id=$1", [t.id]);
  assert.equal(h.h, 1.5); assert.equal(h.i, 90);
  // si se anula, desaparece
  await q("UPDATE albaranes_venta SET estado='anulado' WHERE tenant_id=$1 AND numero=1", [t.id]);
  await vendidasApp(t.id);
  assert.equal((await one("SELECT count(*)::int AS n FROM indicadores_vendidas WHERE tenant_id=$1", [t.id])).n, 0);
});
