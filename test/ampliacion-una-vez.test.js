// 05/12/2026 · Ampliación aceptada → un solo presupuesto aunque llegue dos veces a la vez, con número sin repetir,
// y si no llegó a pasar a presupuesto, el repaso la reintenta.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, all, q, pool } from '../server/db.js';

after(() => pool.end());

test('ampliación aceptada: una vez y sin número repetido', async () => {
  await migrate(() => {});
  const { ampliacionAPresupuesto, recuperarRespuestas } = await import('../server/modules/taller/aceptacion.js');
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Ampliación una vez','{}') RETURNING *", ['prueba-ampl-' + Date.now()]);
  const ampliacion = (min = 0) => one(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, tipo, ot_id, ot_num, presupuesto, lineas, estado, respuesta, caduca, respondido_en)
    VALUES ($1,$2,'ampliacion','1','1','AMP-1','[{"i":0,"t":"BOMBA DE AGUA","importe":12000,"mo":false}]','aceptado','{"0":true}', current_date, now() - make_interval(mins => $3)) RETURNING id`,
    [t.id, 'tok' + Math.random(), min]);
  const presupuestos = () => all('SELECT numero FROM presupuestos_rapidos WHERE tenant_id=$1 ORDER BY numero', [t.id]);

  // dos a la vez (respuesta y repaso, o doble envío): un solo presupuesto
  const a = await ampliacion();
  await Promise.all([ampliacionAPresupuesto(t, a.id), ampliacionAPresupuesto(t, a.id), ampliacionAPresupuesto(t, a.id)]);
  assert.equal((await presupuestos()).length, 1, 'un solo presupuesto');

  // varias ampliaciones distintas a la vez: números distintos
  const bs = await Promise.all([1, 2, 3, 4].map(() => ampliacion()));
  await Promise.all(bs.map(b => ampliacionAPresupuesto(t, b.id)));
  const ns = (await presupuestos()).map(p => Number(p.numero));
  assert.equal(new Set(ns).size, ns.length, 'sin números repetidos: ' + ns);

  // una que se quedó sin pasar (falló al responder): el repaso la recupera
  const c = await ampliacion(10);
  await recuperarRespuestas(() => {});
  assert.ok((await one('SELECT ampliacion_pres_id FROM presupuesto_aceptaciones WHERE id=$1', [c.id])).ampliacion_pres_id, 'recuperada');
  await q('DELETE FROM presupuesto_aceptaciones WHERE tenant_id=$1', [t.id]);   // que no la recojan otras pasadas
});
