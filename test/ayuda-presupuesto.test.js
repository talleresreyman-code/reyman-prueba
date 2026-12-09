// 24/11/2026 · Presupuesto: compras y PVP sugerido, horas fichadas de verdad y repaso antes de enviar.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, pool } from '../server/db.js';
import { ayudaLineas, repaso } from '../server/modules/materiales/ayuda-presupuesto.js';

after(() => pool.end());

test('ayuda del presupuesto: compras por proveedor, PVP sugerido, margen bajo, horas fichadas y repaso', async () => {
  await migrate(() => {});
  const t = await one(`INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-ayuda-pre', 'Prueba ayuda', '{"presupuestoRapido":{"margenObjetivo":40,"margenMinimo":25}}')
    ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 LIMIT 1", [t.id]) || await one("INSERT INTO roles(tenant_id, clave, nombre, permisos) VALUES ($1,'admin','Admin','{}') RETURNING id", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'ayudapre','AYUDA',$2) ON CONFLICT DO NOTHING RETURNING id", [t.id, rol.id]) || await one("SELECT id FROM users WHERE tenant_id=$1 AND usuario='ayudapre'", [t.id]);
  const p1 = await one("INSERT INTO proveedores(tenant_id, origen, origen_id, nombre) VALUES ($1,'app','AY1','REPUESTOS MIGUEL') RETURNING id", [t.id]);
  const p2 = await one("INSERT INTO proveedores(tenant_id, origen, origen_id, nombre) VALUES ($1,'app','AY2','AUTODOC') RETURNING id", [t.id]);
  for (const [pv, dias, cent, oid] of [[p1, 40, 1500, 'AY-A1'], [p1, 5, 1200, 'AY-A2'], [p2, 10, 1350, 'AY-A3']]) {
    const a = await one("INSERT INTO albaranes_proveedor(tenant_id, origen, origen_id, proveedor_id, ref_proveedor, fecha) VALUES ($1,'gemicar',$2,$3,$2,current_date - $4::int) RETURNING id", [t.id, oid, pv.id, dias]);
    await q("INSERT INTO albaranes_proveedor_lineas(tenant_id, origen, origen_id, albaran_id, referencia, descripcion, unidades, precio, importe_cent) VALUES ($1,'gemicar',$2,$3,'PAST-1','PASTILLAS',1,$4,$5)", [t.id, oid + 'L', a.id, cent / 100, cent]);
  }
  // fichajes del trabajo «CAMBIO DE PASTILLAS» en 4 OT (60, 90, 120 y 75 min), dos en un SEAT IBIZA
  for (const [ot, min, veh] of [['O1', 60, 'SEAT IBIZA'], ['O2', 90, 'SEAT IBIZA'], ['O3', 120, 'FORD FOCUS'], ['O4', 75, 'RENAULT CLIO']])
    await q(`INSERT INTO fichajes(tenant_id, user_id, ot_id, linea_id, linea_txt, vehiculo, inicio, fin) VALUES ($1,$2,$3,'L1','CAMBIO DE PASTILLAS DELANTERAS',$4, now() - interval '3 days', now() - interval '3 days' + make_interval(mins => $5))`,
      [t.id, u.id, ot, veh, min]);
  const user = { id: u.id, permisos: ['materiales.ver', 'compras.costes'] };
  const ay = await ayudaLineas(t, user, [{ k: 0, tipo: 'material', ref: 'past 1', precio: 15, dto: 0 }, { k: 1, tipo: 'mo', desc: 'CAMBIO DE PASTILLAS DELANTERAS' }], 'SEAT IBIZA 1.0 TSI');
  assert.equal(ay[0].coste, 12, 'coste: la compra más reciente');
  assert.deepEqual(ay[0].compras.map(x => [x.proveedor, x.precio]), [['REPUESTOS MIGUEL', 12], ['AUTODOC', 13.5]], 'la última de cada proveedor');
  assert.equal(ay[0].pvpSugerido, 20, '12 € con un 40 % de margen');
  assert.equal(ay[0].margenPct, 20);
  assert.equal(ay[0].margenBajo, true, 'deja 20 %, menos del mínimo (25 %)');
  assert.equal(ay[1].tiempos.horas, 1.4, 'mediana de 60, 75, 90 y 120 min = 82,5 min');
  assert.equal(ay[1].tiempos.veces, 4);
  assert.equal(ay[1].tiempos.modelo.horas, 1.3, 'en SEAT IBIZA: mediana de 60 y 90 min = 75 min');
  // sin permiso de costes: ni compras ni margen en números, pero sí el sugerido y el aviso
  const ay2 = await ayudaLineas(t, { id: u.id, permisos: ['materiales.ver'] }, [{ k: 0, tipo: 'material', ref: 'PAST-1', precio: 15, dto: 0 }], '');
  assert.equal(ay2[0].compras, undefined);
  assert.equal(ay2[0].margenPct, null);
  assert.equal(ay2[0].margenBajo, true);

  // repaso: sin OT y sin fecha prevista bloquea; sin diagnosis, piezas sin mano de obra y margen bajo avisan
  const pr = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, lineas) VALUES ($1, 77, $2) RETURNING id", [t.id, JSON.stringify([{ tipo: 'material', ref: 'PAST-1', desc: 'PASTILLAS', uds: 1, precio: 15, dto: 0 }])]);
  const r = await repaso(t, user, pr.id);
  assert.equal(r.bloquea, true);
  const txt = r.items.map(x => x.nivel + ':' + x.texto).join('\n');
  assert.match(txt, /bloquea:No tiene OT/);
  assert.match(txt, /bloquea:Falta la fecha prevista/);
  assert.match(txt, /aviso:No lleva la línea de diagnosis/);
  assert.match(txt, /aviso:Lleva piezas pero ninguna línea de mano de obra/);
  assert.match(txt, /aviso:1 pieza deja menos del 25 % de margen: PAST-1/);
});
