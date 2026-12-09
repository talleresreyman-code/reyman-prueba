// 01/12/2026 · Situaciones nuevas sin GemiCar (docs/DISENO_FLUJO_COCHE.md 5.2): paso de las OT abiertas y avisos con los datos nuevos.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, all, q, pool } from '../server/db.js';
import { CONFIG_BASE } from '../server/taller-base.js';
import { decidir, fechaLocal, REGLAS_BASE } from '../server/modules/automaticos/motor.js';

after(() => pool.end());

const BASE = 900000000;
async function preparar() {
  await migrate(() => {});
  const cfg = { taller: JSON.parse(JSON.stringify(CONFIG_BASE.taller)), informeOT: { auto: 'situacion', situacion: '16' } };
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-sitn','Sit nuevas',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`, [JSON.stringify(cfg)]);
  for (const tb of ['avisos', 'citas', 'ot_situaciones_log']) await q(`DELETE FROM ${tb} WHERE tenant_id=$1`, [t.id]);
  await q('DELETE FROM ots WHERE tenant_id=$1', [t.id]);
  const rol = await one("INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,'mecanico','Mecánico','{}') ON CONFLICT (tenant_id,clave) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id", [t.id]);
  const bry = await one(`INSERT INTO users(tenant_id,usuario,nombre,role_id,config) VALUES ($1,'bry-sitn','BRYHAN',$2,'{"situaciones":["8","14"]}')
    ON CONFLICT (tenant_id,usuario) DO UPDATE SET config=EXCLUDED.config, activo=true RETURNING id`, [t.id, rol.id]);
  const cli = await one("INSERT INTO clientes(tenant_id,codigo,nombre) VALUES ($1,'777001','FLOTA PRUEBA') ON CONFLICT (tenant_id,codigo) DO UPDATE SET factura_fin_mes=false RETURNING id", [t.id]);
  const ot = async (n, sit) => (await one(`INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen,cliente_id) VALUES ($1,'A',$2,$3,'abierta','app',$4) RETURNING id`, [t.id, n, sit, cli.id])).id;
  const ids = { mec: await ot(1, '8'), sust: await ot(2, '5'), reconf: await ot(3, '25'), rev: await ot(4, '22'), noAcep: await ot(5, '21'), finMes: await ot(6, '17'),
    posv: await ot(7, '19'), parado: await ot(8, '26'), asist: await ot(9, '3'), fich: await ot(10, '1') };
  for (const k of ['sust', 'reconf', 'asist']) await q("INSERT INTO citas(tenant_id,ot_ref,ot_num,matricula) VALUES ($1,$2,'','')", [t.id, String(BASE + ids[k])]);
  await q(`INSERT INTO ot_situaciones_log(tenant_id,ot_id,sit_antes,sit_nueva,created_at) VALUES ($1,$2,'7','8', now() - interval '3 hours')`, [t.id, String(BASE + ids.mec)]);
  return { t, ids, bry: bry.id, cli: cli.id };
}

test('situaciones nuevas: vista previa y paso de las OT abiertas', async () => {
  const { t, ids, bry, cli } = await preparar();
  const { vistaPrevia, pasar } = await import('../server/modules/taller/situaciones-nuevas.js');
  const v = await vistaPrevia(t);
  assert.equal(v.hecho, false); assert.equal(v.total, 10);
  assert.ok(v.filas.some(f => /051/.test(f.situacion) && /BRYHAN/.test(f.extra.join(' '))), 'la vista previa dice el mecánico');
  const r = await pasar(t, null);
  assert.equal(r.ok, true); assert.equal(r.cerradas, 2); assert.equal(r.mecanicos, 1); assert.equal(r.posventa, 1);
  const o = async id => one('SELECT * FROM ots WHERE id=$1', [id]);
  const m = await o(ids.mec); assert.equal(m.situacion, '7'); assert.equal(m.mecanico_id, bry);
  assert.equal((await o(ids.sust)).situacion, '4');
  assert.equal((await o(ids.rev)).situacion, '6'); assert.ok((await o(ids.rev)).marcas.revisar);
  assert.equal((await o(ids.noAcep)).estado, 'cerrada'); assert.equal((await o(ids.noAcep)).cierre, 'no_aceptado');
  assert.equal((await o(ids.finMes)).situacion, '15');
  assert.equal((await one('SELECT factura_fin_mes FROM clientes WHERE id=$1', [cli])).factura_fin_mes, true);
  assert.equal((await o(ids.posv)).estado, 'cerrada');
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2", [t.id, 'posventa:' + (BASE + ids.posv)]));
  assert.equal((await o(ids.parado)).situacion, '20');
  assert.equal((await o(ids.fich)).tipo, 'interna'); assert.equal((await o(ids.fich)).marcas.oculta, true);
  const cita = async id => one('SELECT * FROM citas WHERE tenant_id=$1 AND ot_ref=$2', [t.id, String(BASE + id)]);
  assert.equal((await cita(ids.sust)).sustitucion, true);
  assert.equal((await cita(ids.reconf)).confirmacion, 'confirmada');
  assert.equal((await cita(ids.asist)).confirma, 'oficina');
  // el mecánico deja de tener la 051 y queda marcado como mecánico; conserva la 08 (14)
  const u = await one('SELECT config FROM users WHERE id=$1', [bry]);
  assert.equal(u.config.mecanico, true); assert.deepEqual(u.config.situaciones, ['14']);
  // configuración: 8 situaciones, terminado = 15, el informe al terminar
  const tt = await one('SELECT config FROM tenants WHERE id=$1', [t.id]);
  assert.equal(Object.keys(tt.config.taller.situaciones).length, 8);
  assert.equal(tt.config.taller.situacionTerminado, '15'); assert.ok(tt.config.taller.situacionesNuevas);
  assert.equal(tt.config.informeOT.auto, 'terminado');
  // el historial no hace saltar avisos: la nueva situación figura con la de antes igual
  const l = await one('SELECT sit_antes, sit_nueva FROM ot_situaciones_log WHERE tenant_id=$1 AND ot_id=$2 ORDER BY created_at DESC LIMIT 1', [t.id, String(BASE + ids.mec)]);
  assert.equal(l.sit_antes, '7'); assert.equal(l.sit_nueva, '7');
  // no se puede repetir
  t.config = tt.config;
  assert.equal((await pasar(t, null)).ok, false);
  // la OT de la app sale con su mecánico y sus datos
  const { filasApp } = await import('../server/modules/taller/ots-app.js');
  const f = (await filasApp(t.id)).find(x => x.idOT === String(BASE + ids.mec));
  assert.equal(f.Mecanico, String(bry)); assert.equal(f.MecanicoNombre, 'BRYHAN'); assert.equal(f.Dentro, '0');
  assert.equal((await filasApp(t.id)).find(x => x.idOT === String(BASE + ids.sust)).Sustitucion, '1');
});

test('situaciones nuevas: avisos por datos (sustitución, dentro/fuera, reconfirmada, terminado espera al albarán)', () => {
  const sits = { 2: ['01 PENDIENTE DE CITA'], 4: ['03 CITA CONFIRMADA'], 6: ['04 PRESUPUESTO'], 20: ['14 PRESUPUESTO ENVIADO'], 7: ['05 EN REPARACIÓN'], 13: ['07 ESPERA RECAMBIO'], 14: ['08 CALIDAD, PRUEBA Y LAVADO'], 15: ['09 TERMINADO'] };
  const tenant = { id: 1, config: { taller: { situaciones: sits, situacionesNuevas: '2026-12-01' },
    fases: { equivalencias: ['01 | Solicitud', '03 | Cita confirmada', '04 | Presupuesto', '14 | Esperando al cliente', '05 | Reparación', '07 | Esperando pieza', '08 | Calidad, prueba y lavado', '09 | Terminado'] } } };
  const regla = (clave, extra = {}) => ({ ...REGLAS_BASE.find(r => r.clave === clave), id: REGLAS_BASE.findIndex(r => r.clave === clave) + 1, modo: 'real', modo_desde: '2026-11-20T00:00:00Z', ...extra });
  const fila = (id, sit, extra = {}) => ({ idOT: String(BASE + id), NumOT: '1-A-' + id, idSituacion: String(sit), Estado: '0', Matricula: '1234ABC', Marca: 'SEAT', Modelo: 'LEON',
    NombreCliente: 'GARCIA, ANA', CodigoCliente: '100', Movil: '600111222', FechaEntrada: '2026-12-03 08:30', ...extra });
  const base = over => ({ tenant, reglas: [], filas: [], ultimos: {}, cierres: [], claves: new Set(), recientes: [], bajas: new Set(), festivos: new Set(),
    ahora: fechaLocal('2026-12-01 12:00'), ajustesCitas: { diasAntes: 1, hora: '18:00', finDeSemana: false }, albaranes: new Set(), ...over });
  const ult = (id, sit, antes, h) => ({ [String(BASE + id)]: { sit: String(sit), antes: String(antes), desde: new Date(fechaLocal('2026-12-01 12:00') - h * 36e5).toISOString() } });

  // cita con sustitución: por el dato, no por la situación 5
  let r = decidir(base({ reglas: [regla('cita_confirmada')], filas: [fila(1, 4, { Sustitucion: '1' })], ultimos: ult(1, 4, 2, 1) }));
  assert.equal(r[0].plantilla, 'cita_confirmada_sustitucion');
  // presupuesto enviado con el coche dentro: plantilla de parado
  r = decidir(base({ reglas: [regla('presupuesto_enviado')], filas: [fila(2, 20, { Dentro: '1' })], ultimos: ult(2, 20, 6, 1) }));
  assert.equal(r[0].plantilla, 'presupuesto_vehiculo_parado');
  // recordatorio de 23,5 h solo con el coche dentro; el de 7 días solo fuera
  r = decidir(base({ reglas: [regla('presupuesto_parado'), regla('presupuesto_sin_respuesta')], filas: [fila(3, 20, { Dentro: '1' })], ultimos: ult(3, 20, 6, 30) }));
  assert.deepEqual(r.map(x => x.regla.clave), ['presupuesto_parado']);
  // terminado sin albarán: no al cliente; a las 2 h, aviso interno a oficina
  r = decidir(base({ reglas: [regla('terminado')], filas: [fila(4, 15)], ultimos: ult(4, 15, 14, 1) }));
  assert.equal(r.length, 0, 'espera al albarán');
  r = decidir(base({ reglas: [regla('terminado')], filas: [fila(4, 15)], ultimos: ult(4, 15, 14, 3) }));
  assert.equal(r.length, 1); assert.equal(r[0].canal, 'interno'); assert.equal(r[0].estado, 'pendiente');
  // con albarán: al cliente con el albarán
  r = decidir(base({ reglas: [regla('terminado')], filas: [fila(4, 15)], ultimos: ult(4, 15, 14, 3), albaranes: new Set([String(BASE + 4)]) }));
  assert.equal(r[0].plantilla, 'vehiculo_terminado_albaran');
  // OT interna: nunca avisa
  r = decidir(base({ reglas: [regla('en_reparacion')], filas: [fila(5, 7, { TipoOT: 'interna' })], ultimos: ult(5, 7, 4, 1), recepciones: new Set([String(BASE + 5)]) }));
  assert.equal(r.length, 0);
});

test('cita: «Allí estaré» la deja reconfirmada y «Necesito cambiarla», para cambiar', async () => {
  await migrate(() => {});
  const { respuestaCita, accionRespuesta } = await import('../server/modules/citas/routes.js');
  assert.equal(accionRespuesta('Allí estaré'), 'confirmada'); assert.equal(accionRespuesta('Necesito cambiarla'), 'cambiar'); assert.equal(accionRespuesta('Hola'), '');
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-citresp','Resp cita',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`,
    [JSON.stringify({ taller: { situaciones: { 4: ['03 CITA CONFIRMADA', '#000'], 2: ['01 PENDIENTE DE CITA', '#000'] } } })]);
  await q('DELETE FROM citas WHERE tenant_id=$1', [t.id]); await q('DELETE FROM ots WHERE tenant_id=$1', [t.id]);
  const c = await one("INSERT INTO clientes(tenant_id,codigo,nombre,movil) VALUES ($1,'777101','CLIENTE CITA','600555444') ON CONFLICT (tenant_id,codigo) DO UPDATE SET movil=EXCLUDED.movil RETURNING id", [t.id]);
  const o = await one(`INSERT INTO ots(tenant_id,serie,numero,situacion,estado,origen,cliente_id,entrada) VALUES ($1,'A',1,'4','abierta','app',$2, now() + interval '3 days') RETURNING id`, [t.id, c.id]);
  const r = await respuestaCita(t, { telefono: '34600555444', texto: 'Allí estaré' });
  assert.equal(r.confirmacion, 'confirmada');
  assert.equal((await one('SELECT confirmacion FROM citas WHERE tenant_id=$1 AND ot_ref=$2', [t.id, String(BASE + o.id)])).confirmacion, 'confirmada');
  assert.equal((await respuestaCita(t, { telefono: '34600555444', texto: 'Necesito cambiarla' })).confirmacion, 'cambiar');
  assert.equal((await respuestaCita(t, { telefono: '34699999999', texto: 'Allí estaré' })).sinCita, true);
});
