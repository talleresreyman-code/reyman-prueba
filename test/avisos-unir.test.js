// 02/12/2026 · Avisos del mismo cliente juntos (no uno por mensaje) y el aviso de cita del asistente fuera cuando ya está confirmada.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, all, q, pool } from '../server/db.js';

after(() => pool.end());

test('avisos: los del mismo coche se juntan y el de cita confirmada se quita', async () => {
  await migrate(() => {});
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-avunir','Avisos unir',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`,
    [JSON.stringify({ taller: { situaciones: { 2: ['01 PENDIENTE DE CITA', '#000'], 4: ['03 CITA CONFIRMADA', '#000'] } } })]);
  await q('DELETE FROM avisos WHERE tenant_id=$1', [t.id]); await q('DELETE FROM ots WHERE tenant_id=$1', [t.id]);
  const { unirAviso, unirRepetidos } = await import('../server/modules/avisos/routes.js');
  // ya repetidos (como llegaban antes): se juntan en el primero
  const ins = (titulo, det, pr = 'urgente') => one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,estado) VALUES ($1,'clientes',$2,$3,$4,'3833FMT','34600111222','pendiente') RETURNING id`, [t.id, pr, titulo, det]);
  const a1 = await ins('🔄 ACTUALIZACIÓN · GRÚA', 'Pide grúa'); await ins('🦴 AVERÍA · GRÚA', 'No arranca'); await ins('GRÚA · AVERÍA', 'Sigue sin arrancar');
  assert.equal(await unirRepetidos(t.id), 2);
  const p = await all("SELECT * FROM avisos WHERE tenant_id=$1 AND estado='pendiente'", [t.id]);
  assert.equal(p.length, 1); assert.equal(p[0].id, a1.id);
  assert.match(p[0].titulo, /ACTUALIZACIÓN · GRÚA · AVERÍA/);
  assert.match(p[0].detalle, /No arranca/); assert.match(p[0].detalle, /\(mensajes: 3\)$/);
  // uno nuevo del mismo móvil (sin matrícula) va al mismo aviso
  const u = await unirAviso(t.id, { titulo: '🦴 AVERÍA', detalle: 'Ya está en la grúa', matricula: '', telefono: '600111222', prioridad: 'normal' });
  assert.equal(u.id, a1.id);
  assert.match((await one('SELECT detalle FROM avisos WHERE id=$1', [a1.id])).detalle, /\(mensajes: 4\)$/);
  // otro cliente: no se junta
  assert.equal(await unirAviso(t.id, { titulo: 'AVERÍA', detalle: 'x', matricula: '9999ZZZ', telefono: '611000000' }), null);

  // aviso de cita del asistente con la OT ya en 03: se quita al arrancar; y al pasar a 03 desde la app
  const { limpiarAvisosCita, cerrarAvisoCita } = await import('../server/modules/taller/ots-app.js');
  const o = await one(`INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen) VALUES ($1,'A',1,'4','abierta','app') RETURNING id`, [t.id]);
  const o2 = await one(`INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen) VALUES ($1,'A',2,'2','abierta','app') RETURNING id`, [t.id]);
  for (const x of [o, o2]) await q(`INSERT INTO avisos(tenant_id,categoria,titulo,ref,estado) VALUES ($1,'citas','📅 Cita del asistente por confirmar',$2,'pendiente')`, [t.id, 'auto:cita-asistente:' + (900000000 + x.id)]);
  assert.equal(await limpiarAvisosCita(t), 1);
  assert.equal((await one('SELECT estado FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, 'auto:cita-asistente:' + (900000000 + o2.id)])).estado, 'pendiente', 'la de 01 sigue');
  await cerrarAvisoCita(t.id, String(900000000 + o2.id), 'El cliente confirmó por WhatsApp');
  assert.equal((await one('SELECT estado FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, 'auto:cita-asistente:' + (900000000 + o2.id)])).estado, 'hecho');
});

test('citas: al anular la cita se anula su OT de la app (sin albaranes) y deja de salir', async () => {
  const t = await one("SELECT * FROM tenants WHERE slug='prueba-avunir'");
  const { anularOtDeCita, anularCitasAnuladas } = await import('../server/modules/citas/routes.js');
  const o1 = await one(`INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen) VALUES ($1,'A',11,'2','abierta','app') RETURNING id`, [t.id]);
  const o2 = await one(`INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen) VALUES ($1,'A',12,'2','abierta','app') RETURNING id`, [t.id]);
  assert.equal(await anularOtDeCita(t.id, String(900000000 + o1.id), 'no quiere'), true);
  assert.equal((await one('SELECT estado FROM ots WHERE id=$1', [o1.id])).estado, 'anulada');
  // ya anulada antes (como las de la pantalla): se arregla al arrancar
  await q(`INSERT INTO citas(tenant_id,ot_ref,ot_num,matricula,estado,motivo_estado) VALUES ($1,$2,'A-12','','anulada','duplicada')`, [t.id, String(900000000 + o2.id)]);
  assert.equal(await anularCitasAnuladas(t.id), 1);
  assert.equal((await one('SELECT estado FROM ots WHERE id=$1', [o2.id])).estado, 'anulada');
});
