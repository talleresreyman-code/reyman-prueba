// 05/12/2026 · Limpieza nocturna de avisos enviados: fuera los de hace más de 1 año, salvo los de OT que siguen abiertas.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, all, q, pool } from '../server/db.js';

after(() => pool.end());

test('limpiar avisos enviados antiguos', async () => {
  await migrate(() => {});
  const { limpiarEnvios } = await import('../server/modules/automaticos/motor.js');
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Limpieza','{}') RETURNING *", ['prueba-limpia-' + Date.now()]);
  const abierta = await one("INSERT INTO ots(tenant_id,numero,estado) VALUES ($1,1,'abierta') RETURNING id", [t.id]);
  const env = (clave, ot, dias) => q(`INSERT INTO avisos_envios(tenant_id,clave,ot_ref,canal,plantilla,modo,estado,creado_en) VALUES ($1,$2,$3,'whatsapp','x','real','enviado', now() - make_interval(days => $4))`, [t.id, clave, ot, dias]);
  await env('viejo', '123', 400);
  await env('viejo-ot-abierta', String(900000000 + abierta.id), 400);
  await env('reciente', '123', 30);
  await limpiarEnvios();
  assert.deepEqual((await all('SELECT clave FROM avisos_envios WHERE tenant_id=$1 ORDER BY clave', [t.id])).map(r => r.clave), ['reciente', 'viejo-ot-abierta']);
});
