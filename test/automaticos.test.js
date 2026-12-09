// 23/11/2026 · Gestor de avisos automáticos (fase 1, simulación): motor y registro.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, all, pool } from '../server/db.js';
import { decidir, diaRecordatorio, fechaLocal, nombrePila, REGLAS_BASE, sembrarReglas, revisarTenant, accionesPara, proximaITV, llamadaPerdida } from '../server/modules/automaticos/motor.js';
import { prepararWhatsApp, PLANTILLAS } from '../server/modules/automaticos/envio.js';

const SIT = { 4: ['03 CITA CONFIRMADA'], 5: ['03 CITA CONFIRMADA'], 25: ['03 CITA CONFIRMADA'], 8: ['051 EN REP BRYHAN'], 9: ['052 EN REP ALEX'],
  16: ['10 ACABADO/ FACTURAR/ ENTREGAR'], 20: ['14 PRE ENVIADO/ SIN ACEPTAR'], 26: ['061 VEH PARADO/ PRESU ENVIADO'], 22: ['041 REV PRESUPUESTO Y ENVIAR'], 13: ['07 VEH PARADO/ ESPERA RECAMBIO'] };
const tenant = { id: 1, config: { taller: { situaciones: SIT } } };
const regla = (clave, extra = {}) => ({ ...REGLAS_BASE.find(r => r.clave === clave), id: REGLAS_BASE.findIndex(r => r.clave === clave) + 1, modo: 'simulacion', modo_desde: '2026-11-20T00:00:00Z', ...extra });
const fila = (id, sit, extra = {}) => ({ idOT: String(id), NumOT: '1-A-' + id, idSituacion: String(sit), Estado: '0', Matricula: '1234ABC', Marca: 'SEAT', Modelo: 'SEAT LEON',
  NombreCliente: 'GARCIA LOPEZ, ANA', CodigoCliente: '100', Movil: '600111222', FechaEntrada: '2026-11-26 08:30', ...extra });
const base = over => ({ tenant, reglas: [], filas: [], ultimos: {}, cierres: [], claves: new Set(), recientes: [], bajas: new Set(), festivos: new Set(),
  ahora: fechaLocal('2026-11-25 10:00'), ajustesCitas: { diasAntes: 1, hora: '18:00', finDeSemana: false }, ...over });

test('automáticos: entra en fase, variante de cita por situación y sin repetir', () => {
  const d = base({ reglas: [regla('cita_confirmada'), regla('en_reparacion')],
    filas: [fila(900000001, 5), fila(2, 9), fila(3, 9, { Movil: '' }), fila(4, 5)],
    ultimos: { 900000001: { sit: '5', antes: '3', desde: '2026-11-25T08:00:00Z' }, 4: { sit: '5', antes: '3', desde: '2026-11-25T08:00:00Z' }, 2: { sit: '9', antes: '13', desde: '2026-11-25T08:30:00Z' }, 3: { sit: '9', antes: '6', desde: '2026-11-25T08:40:00Z' } } });
  const r = decidir(d);
  const cita = r.find(x => x.regla.clave === 'cita_confirmada');
  assert.equal(r.filter(x => x.regla.clave === 'cita_confirmada').length, 1, 'la cita de GemiCar (OT 4) la sigue mandando n8n');
  assert.equal(cita.plantilla, 'cita_confirmada_sustitucion');
  assert.equal(cita.variables.fecha_txt, 'jueves 26 de noviembre');
  assert.equal(cita.variables.hora_txt, '08:30');
  assert.equal(cita.telefono, '34600111222');
  const rep = r.filter(x => x.regla.clave === 'en_reparacion');
  assert.equal(rep.length, 2);
  assert.equal(rep.find(x => x.ot_ref === '3').estado, 'omitido');
  assert.equal(rep.find(x => x.ot_ref === '3').motivo, 'sin_movil');
  assert.equal(decidir(d).length, 0, 'las claves ya apuntadas no se repiten');
});

test('automáticos: el aviso de reparación espera a la recepción firmada', () => {
  const ult = { 1: { sit: '9', antes: '4', desde: '2026-11-25T08:00:00Z' } };
  assert.equal(decidir(base({ reglas: [regla('en_reparacion')], filas: [fila(1, 9)], ultimos: ult, recepciones: new Set() })).length, 0);
  const r = decidir(base({ reglas: [regla('en_reparacion')], filas: [fila(1, 9)], ultimos: ult, recepciones: new Set(['1']) }));
  assert.equal(r.length, 1);
  assert.equal(r[0].plantilla, 'vehiculo_en_reparacion_or');
});

test('automáticos: lo mandado a mano desde la OT no lo repite el automático', () => {
  const ult = { 1: { sit: '9', antes: '4', desde: '2026-11-25T08:00:00Z' } };
  const r1 = regla('en_reparacion');
  assert.equal(decidir(base({ reglas: [r1], filas: [fila(1, 9)], ultimos: ult, recepciones: new Set(['1']), manuales: new Set([r1.id + '|1']) })).length, 0);
  assert.equal(decidir(base({ reglas: [r1], filas: [fila(1, 9)], ultimos: ult, recepciones: new Set(['1']), manuales: new Set([r1.id + '|2']) })).length, 1);
});

test('automáticos: no se confirma una cita ya pasada', () => {
  const d = base({ reglas: [regla('cita_confirmada')], filas: [fila(900000001, 4, { FechaEntrada: '2026-10-02 11:28' }), fila(900000002, 4)],
    ultimos: { 900000001: { sit: '4', antes: '3', desde: '2026-11-25T08:00:00Z' }, 900000002: { sit: '4', antes: '3', desde: '2026-11-25T08:00:00Z' } } });
  assert.deepEqual(decidir(d).map(x => x.ot_ref), ['900000002']);
});

test('automáticos: cambio dentro de la misma fase, antes de activar la regla y fuera de horario', () => {
  const ult = { 1: { sit: '9', antes: '8', desde: '2026-11-25T08:00:00Z' }, 2: { sit: '9', antes: '13', desde: '2026-11-19T08:00:00Z' } };
  assert.equal(decidir(base({ reglas: [regla('en_reparacion')], filas: [fila(1, 9), fila(2, 9)], ultimos: ult })).length, 0);
  const noche = base({ reglas: [regla('en_reparacion')], filas: [fila(1, 9)], ultimos: { 1: { sit: '9', antes: '13', desde: '2026-11-25T08:00:00Z' } }, ahora: fechaLocal('2026-11-25 22:00') });
  assert.equal(decidir(noche).length, 0);
  assert.equal(decidir({ ...noche, ahora: fechaLocal('2026-11-26 08:10') }).length, 1, 'se manda al abrir');
});

test('automáticos: tiempo en fase (presupuesto 7 días / 23 h 30) por situación', () => {
  const d = base({ reglas: [regla('presupuesto_sin_respuesta'), regla('presupuesto_parado')], filas: [fila(1, 20), fila(2, 26), fila(3, 20)],
    ultimos: { 1: { sit: '20', desde: '2026-11-17T09:00:00Z' }, 2: { sit: '26', desde: '2026-11-24T08:00:00Z' }, 3: { sit: '20', desde: '2026-11-22T09:00:00Z' } } });
  const r = decidir(d);
  assert.deepEqual(r.map(x => x.regla.clave + ':' + x.ot_ref).sort(), ['presupuesto_parado:2', 'presupuesto_sin_respuesta:1']);
  assert.equal(r.find(x => x.ot_ref === '1').acciones.length, 2);
});

test('automáticos: recordatorio 48 h antes de la cita (app y GemiCar), salvo reconfirmadas o dadas con menos de 48 h', () => {
  assert.equal(diaRecordatorio('2026-11-30', 1, false, new Set()), '2026-11-27'); // lunes → viernes (sigue para «Recordatorios y canales»)
  const d = base({ reglas: [regla('recordatorio_cita')], ahora: fechaLocal('2026-11-28 08:40'),
    filas: [fila(1, 4, { FechaEntrada: '2026-11-30 08:30' }), fila(2, 25, { FechaEntrada: '2026-11-30 08:00' }), fila(3, 4, { FechaEntrada: '2026-12-02 08:00' }),
      fila(900000005, 4, { FechaEntrada: '2026-11-30 08:00' }), fila(6, 4, { FechaEntrada: '2026-11-30 08:00' })],
    ultimos: { 1: { sit: '4', desde: '2026-11-20T10:00:00Z' }, 900000005: { sit: '4', desde: '2026-11-21T10:00:00Z' }, 6: { sit: '4', desde: '2026-11-28T07:30:00Z' } } });
  const r = decidir(d);
  assert.deepEqual(r.map(x => x.ot_ref).sort(), ['1', '2', '900000005']);
  assert.equal(r.find(x => x.ot_ref === '1').plantilla, 'cita_reconfirmada');
  assert.equal(r.find(x => x.ot_ref === '2').motivo, 'situacion_excluida');
  assert.equal(decidir(base({ ...d, claves: new Set(), ahora: fechaLocal('2026-11-28 08:20') })).filter(x => x.ot_ref === '1').length, 0, 'antes de las 48 h, nada');
  assert.equal(decidir(base({ ...d, claves: new Set(), ahora: fechaLocal('2026-11-30 03:00') })).length, 0, 'a menos de 6 h ya no');
});

test('automáticos: reseña al cerrar tras terminado, una cada 90 días por teléfono', () => {
  const cierre = { ot_id: '7', ot_num: '1-A-7', matricula: '9999XYZ', sit_antes: '16', created_at: '2026-11-25T07:00:00Z', contacto: { NombreCliente: 'ANA', Movil: '600111222', CodigoCliente: '100' } };
  const d = base({ reglas: [regla('resena')], cierres: [cierre, { ...cierre, ot_id: '8', sit_antes: '13' }] });
  const r = decidir(d);
  assert.equal(r.length, 1);
  assert.equal(r[0].variables.matricula, '9999XYZ');
  const r2 = decidir(base({ reglas: [regla('resena')], cierres: [cierre], recientes: [{ telefono: '34600111222', regla_id: regla('resena').id, creado_en: '2026-10-01T00:00:00Z' }] }));
  assert.equal(r2[0].motivo, 'reciente');
});

test('automáticos: excluidos, bajas y nombre de pila', () => {
  const d = base({ reglas: [regla('en_reparacion')], filas: [fila(1, 9, { CodigoCliente: '5877' }), fila(2, 9)], bajas: new Set(['34600111222']),
    ultimos: { 1: { sit: '9', antes: '13', desde: '2026-11-25T08:00:00Z' }, 2: { sit: '9', antes: '13', desde: '2026-11-25T08:00:00Z' } } });
  assert.deepEqual(decidir(d).map(x => x.motivo).sort(), ['baja', 'cliente_excluido']);
  assert.equal(nombrePila('GARCIA LOPEZ, ANA'), 'Ana');
  assert.equal(nombrePila('TRANSPORTES PEREZ SL'), 'Transportes Perez');
});

test('automáticos: base de datos · reglas de partida, vuelta del motor en simulación', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-auto', 'Prueba avisos', $1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *",
    [JSON.stringify({ taller: { situaciones: SIT } })]);
  await sembrarReglas(t.id); await sembrarReglas(t.id);
  const reglas = await all('SELECT * FROM avisos_reglas WHERE tenant_id=$1', [t.id]);
  assert.equal(reglas.length, REGLAS_BASE.length);
  assert.equal(reglas.find(r => r.clave === 'itv').modo, 'simulacion');
  assert.equal(reglas.find(r => r.clave === 'reenvio_or').modo, 'apagada');
  assert.equal(reglas.find(r => r.clave === 'en_reparacion').modo, 'simulacion');
  await q("INSERT INTO datasets(tenant_id, clave, filas, recibido_en) VALUES ($1, 'ots_abiertas', $2, now()) ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas",
    [t.id, JSON.stringify([fila(501, 9)])]);
  await q("INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva, created_at) VALUES ($1, '501', '1-A-501', '1234ABC', '13', '9', now() + interval '1 minute')", [t.id]);
  // sin la recepción firmada el aviso de reparación espera (no se apunta nada)
  assert.equal(await revisarTenant(t, fechaLocal('2026-11-25 10:00')), 0);
  await q("INSERT INTO ot_recepciones(tenant_id, ot_ref, km, firma, firmado_en) VALUES ($1, '501', 1000, 'x', now())", [t.id]);
  const n = await revisarTenant(t, fechaLocal('2026-11-25 10:00'));
  assert.equal(n, 1);
  const e = await one("SELECT * FROM avisos_envios WHERE tenant_id=$1", [t.id]);
  assert.equal(e.estado, 'simulado');
  assert.equal(e.modo, 'simulacion');
  assert.equal(e.plantilla, 'vehiculo_en_reparacion_or');
  assert.equal(await revisarTenant(t, fechaLocal('2026-11-25 10:05')), 0, 'no se repite');
});

test('automáticos: modo prueba solo envía al móvil de prueba; real envía a todos', () => {
  const ult = { 1: { sit: '9', antes: '13', desde: '2026-11-25T08:00:00Z' }, 2: { sit: '9', antes: '13', desde: '2026-11-25T08:00:00Z' } };
  const filas = [fila(1, 9, { Movil: '605659940' }), fila(2, 9)];
  const p = decidir(base({ reglas: [regla('en_reparacion', { modo: 'prueba' })], filas, ultimos: ult, telPrueba: '34605659940' }));
  assert.equal(p.find(x => x.ot_ref === '1').estado, 'pendiente');
  assert.equal(p.find(x => x.ot_ref === '1').destino, '34605659940');
  assert.equal(p.find(x => x.ot_ref === '2').estado, 'simulado');
  const r = decidir(base({ reglas: [regla('en_reparacion', { modo: 'real' })], filas, ultimos: ult, telPrueba: '34605659940' }));
  assert.deepEqual(r.map(x => x.estado), ['pendiente', 'pendiente']);
  assert.equal(r.find(x => x.ot_ref === '2').destino, '34600111222');
});

test('automáticos: plantillas definidas y mensaje sin documento', async () => {
  for (const r of REGLAS_BASE) for (const a of r.acciones) if (a.tipo === 'whatsapp' && r.disparador.tipo !== 'pendiente') {
    assert.ok(PLANTILLAS[a.plantilla], a.plantilla);
    for (const v of Object.values(a.plantillaPorSituacion || {})) assert.ok(PLANTILLAS[v], v);
    if (a.plantillaSinAdjunto) assert.ok(PLANTILLAS[a.plantillaSinAdjunto], a.plantillaSinAdjunto);
  }
  const cita = accionesPara(regla('cita_confirmada'), fila(1, 5))[0];
  const m = await prepararWhatsApp({ id: 1 }, cita, { ot_ref: '1', clave: 'x' });
  assert.equal(m.plantilla, 'cita_confirmada_sustitucion');
  assert.deepEqual(m.parametros, ['jueves 26 de noviembre', '08:30']);
});

after(() => pool.end());

test('automáticos: próxima ITV de un turismo', () => {
  assert.equal(proximaITV(null, '2023-03-10', '2026-11-25'), '2027-03-10');            // primera a los 4 años
  assert.equal(proximaITV('2025-05-02', '2019-01-15', '2026-11-25'), '2027-05-02');    // cada 2 años
  assert.equal(proximaITV('2025-05-02', '2016-01-15', '2026-11-25'), '2026-05-02');    // pasa de 10 años: cada año
  assert.equal(proximaITV('2025-05-02', null, '2026-11-25'), null);                     // sin matriculación no se calcula
  assert.equal(proximaITV(null, '2018-01-01', '2026-11-25'), null);
});

test('automáticos: ITV a 21-30 días, sin coche en el taller y uno por móvil; revisión con visto bueno; llega el recambio', () => {
  const v = (mat, ultima, matric, extra = {}) => ({ matricula: mat, marca: 'SEAT', modelo: 'LEON', ultima_itv: ultima, fecha_matriculacion: matric, nombre: 'GARCIA LOPEZ, ANA', codigo: '100', movil: '605659940', ...extra });
  const vehiculos = [v('1111AAA', '2025-12-20', '2014-01-01'), v('2222BBB', '2025-12-21', '2014-01-01'), v('3333CCC', '2025-12-20', '2014-01-01', { movil: '600000001' }),
    v('4444DDD', '2025-12-20', '2014-01-01', { movil: '600000002' }), v('5555EEE', '2025-06-01', '2014-01-01', { movil: '600000003' })];
  const d = base({ reglas: [regla('itv', { modo: 'prueba' })], vehiculos, filas: [fila(7, 9, { Matricula: '4444DDD' })], telPrueba: '34605659940', ahora: fechaLocal('2026-11-25 11:00') });
  const r = decidir(d);
  assert.deepEqual(r.map(x => x.matricula).sort(), ['1111AAA', '3333CCC'], 'el 2222BBB es del mismo móvil, el 4444DDD está en el taller y el 5555EEE aún no toca');
  assert.equal(r.find(x => x.matricula === '1111AAA').estado, 'pendiente');
  assert.equal(r.find(x => x.matricula === '3333CCC').estado, 'simulado', 'en prueba solo sale a tu móvil');
  assert.equal(r[0].plantilla, 'recordatorio_itv');
  assert.equal(r.find(x => x.matricula === '1111AAA').variables.fecha_txt, 'domingo 20 de diciembre');
  assert.equal(decidir(base({ reglas: [regla('itv')], vehiculos, ahora: fechaLocal('2026-11-25 18:00') })).length, 0, 'fuera de horario');

  const rv = decidir(base({ reglas: [regla('revision', { modo: 'prueba' })], vehiculos: [v('6666FFF', null, '2020-01-01')], telPrueba: '34605659940',
    revisiones: [{ matricula: '6666FFF', prevista: '2026-12-05', dias: 10 }], ahora: fechaLocal('2026-11-25 11:00') }));
  assert.equal(rv.length, 1);
  assert.equal(rv[0].estado, 'aprobar');
  assert.equal(rv[0].plantilla, 'recordatorio_revision');

  const rc = decidir(base({ reglas: [regla('llega_recambio')], filas: [fila(8, 13), fila(9, 9)],
    recambios: [{ albaran_id: 5, fecha: '2026-11-25', numero: 'A-77', proveedor: 'RECAMBIOS', ot_ref: '8', piezas: 'FILTRO' }, { albaran_id: 6, fecha: '2026-11-25', ot_ref: '9', proveedor: 'X' }] }));
  assert.equal(rc.length, 1, 'solo la OT que espera pieza');
  assert.equal(rc[0].clave, 'llega_recambio|5|8');
  assert.match(rc[0].detalle_txt, /albarán A-77/);
});

test('automáticos: encuesta entre 7 y 14 días tras la entrega, con visto bueno', () => {
  const cierre = dias => ({ ot_id: '50' + dias, ot_num: '1-A-50' + dias, matricula: '1234ABC', sit_antes: '16', created_at: new Date(fechaLocal('2026-11-25 11:00') - dias * 864e5).toISOString(),
    contacto: { NombreCliente: 'GARCIA LOPEZ, ANA', Movil: '605659940', CodigoCliente: '100', Marca: 'SEAT', Modelo: 'SEAT LEON' } });
  const r = decidir(base({ reglas: [regla('encuesta', { modo: 'prueba', modo_desde: '2026-11-01T00:00:00Z' })], cierres: [cierre(3), cierre(9), cierre(20)], telPrueba: '34605659940', ahora: fechaLocal('2026-11-25 11:00') }));
  assert.equal(r.length, 1);
  assert.equal(r[0].ot_ref, '509');
  assert.equal(r[0].estado, 'aprobar');
  assert.equal(r[0].variables.coche, 'Seat Leon (1234ABC)');
});

test('automáticos: llamada perdida decidida por la app', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-llamada', 'Prueba llamada', $1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *",
    [JSON.stringify({ taller: { situaciones: SIT } })]);
  await q("INSERT INTO datasets(tenant_id, clave, filas, recibido_en) VALUES ($1, 'ots_abiertas', $2, now()) ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas",
    [t.id, JSON.stringify([fila(601, 9, { Movil: '611222333', FechaEntrada: '2026-11-01 08:30' })])]);
  await sembrarReglas(t.id);
  assert.equal((await one("SELECT modo FROM avisos_reglas WHERE tenant_id=$1 AND clave='llamada_perdida'", [t.id])).modo, 'real', 'sigue contestando como hacía n8n');
  const libre = await llamadaPerdida(t, { gmail_id: 'g1', telefono: '+34 611 222 333', nombre: 'ANA', conversacion24h: true });
  assert.equal(libre.accion, 'LIBRE');
  assert.match(libre.mensaje, /Si llamabas por tu Seat Leon: está en reparación/);
  assert.equal((await llamadaPerdida(t, { gmail_id: 'g1', telefono: '611222333' })).accion, 'DUPLICADO');
  assert.equal((await llamadaPerdida(t, { gmail_id: 'g2', telefono: '611222333' })).accion, 'NADA', 'una cada 12 h');
  assert.equal((await llamadaPerdida(t, { gmail_id: 'g3', telefono: '916660000' })).motivo.includes('fijo'), true);
  assert.equal((await llamadaPerdida(t, { gmail_id: 'g4', telefono: '622000111', especial: true })).accion, 'NADA');
  await q("UPDATE avisos_reglas SET modo='simulacion' WHERE tenant_id=$1 AND clave='llamada_perdida'", [t.id]);
  const sim = await llamadaPerdida(t, { gmail_id: 'g5', telefono: '633000111' });
  assert.equal(sim.accion, 'NADA');
  assert.match(sim.motivo, /simulacion/);
  assert.equal((await one("SELECT count(*)::int AS n FROM avisos WHERE tenant_id=$1 AND ref LIKE 'auto:llamada_perdida|%'", [t.id])).n, 5, 'aviso en la app por cada llamada');
  // 26/11/2026: cada llamada queda en el registro, con el cliente por teléfono y botón «La he devuelto» en el aviso
  assert.equal((await one('SELECT count(*)::int AS n FROM llamadas WHERE tenant_id=$1', [t.id])).n, 5);
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'L1','PEPE LLAMA','+34 644 555 666') RETURNING id", [t.id]);
  await llamadaPerdida(t, { gmail_id: 'g6', telefono: '644555666' });
  await llamadaPerdida(t, { gmail_id: 'g7', telefono: '644555666' });
  const ll = await one("SELECT * FROM llamadas WHERE tenant_id=$1 AND clave LIKE '%g7'", [t.id]);
  assert.equal(ll.cliente_id, cli.id); assert.equal(ll.cliente, 'PEPE LLAMA');
  const av = await one('SELECT acciones FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, ll.aviso_ref]);
  assert.equal(av.acciones[0].d, 'llam:' + ll.id);
  const { marcarDevuelta, llamadasDeCliente } = await import('../server/modules/clientes/llamadas.js');
  await marcarDevuelta(t.id, Number(ll.id), { nombre: 'ALBA' }, 'cita el lunes');
  const ls = await llamadasDeCliente(t.id, cli.id, ['644555666']);
  assert.equal(ls.length, 2); assert.ok(ls.every(x => x.devuelta && x.devuelta.por === 'ALBA'), 'la anterior del mismo número también');
  assert.equal((await one("SELECT count(*)::int AS n FROM avisos WHERE tenant_id=$1 AND telefono='644555666' AND estado<>'hecho'", [t.id])).n, 0, 'sus avisos quedan resueltos');
});

test('histórico de WhatsApp: se apunta el envío y los estados de Meta solo avanzan', async () => {
  await migrate(() => {});
  const { apuntarWhatsApp, estadoWhatsApp } = await import('../server/modules/whatsapp/registro.js');
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-wa', 'Prueba WA', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  await apuntarWhatsApp(t.id, { ot_ref: '900000123', ot_num: 'APP-1', matricula: '1234 abc', telefono: '+34 605 659 940', que: 'PRE 2', origen: 'documento', wamid: 'wamid.X1' });
  assert.equal(await estadoWhatsApp('wamid.X1', 'read', '1795430000'), 1);
  assert.equal(await estadoWhatsApp('wamid.X1', 'delivered', '1795429000'), 0, 'un entregado tardío no pisa el leído');
  const w = await one("SELECT * FROM whatsapp_envios WHERE tenant_id=$1", [t.id]);
  assert.equal(w.estado, 'leido');
  assert.equal(w.matricula, '1234ABC');
  assert.equal(w.telefono, '34605659940');
  assert.equal(await estadoWhatsApp('wamid.X1', 'failed', null, 'Número no tiene WhatsApp'), 1);
  assert.equal((await one("SELECT estado, error FROM whatsapp_envios WHERE tenant_id=$1", [t.id])).error, 'Número no tiene WhatsApp');
});

test('trabajos de la OT de la app desde su presupuesto: se crean, se actualizan y se anulan', async () => {
  await migrate(() => {});
  const { trabajosDesdePresupuesto } = await import('../server/modules/taller/trabajos-pre.js');
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-trab', 'Prueba trabajos', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre) VALUES ($1,'T1','CLIENTE') RETURNING id", [t.id]);
  const veh = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'9999TRB') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen) VALUES ($1,'A',555001,$2,$3,'abierta','app') RETURNING id", [t.id, cli.id, veh.id]);
  const lin = [{ tipo: 'mo', desc: 'DIAGNOSIS', uds: 1, precio: 50, dto: 0, iva: 21 }, { tipo: 'material', ref: 'X', desc: 'FILTRO', uds: 1, precio: 10, dto: 0, iva: 21 },
    { tipo: 'mo', desc: 'CAMBIO DE PASTILLAS', uds: 1.5, precio: 50, dto: 0, iva: 21, uid: 'abc' }, { tipo: 'mo', desc: 'YA ESTABA', uds: 1, precio: 50, dto: 0, iva: 21, uid: 'w77' }];
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas) VALUES ($1, 1, $2, $3) RETURNING id", [t.id, ot.id, JSON.stringify(lin)]);
  assert.equal(await trabajosDesdePresupuesto(t.id, p.id), 0, 'pendiente de respuesta: todavía no hay trabajos');
  await q("UPDATE presupuestos_rapidos SET respuesta='aceptado' WHERE id=$1", [p.id]);
  assert.equal(await trabajosDesdePresupuesto(t.id, p.id), 2, 'diagnosis y pastillas; el «w77» ya era un trabajo de la OT');
  const ws = await all("SELECT descripcion, minutos, estado FROM ot_trabajos WHERE ot_id=$1 ORDER BY id", [ot.id]);
  assert.deepEqual(ws.map(w => [w.descripcion, w.minutos, w.estado]), [['DIAGNOSIS', 60, 'pendiente'], ['CAMBIO DE PASTILLAS', 90, 'pendiente']]);
  await q("UPDATE presupuestos_rapidos SET lineas = (SELECT jsonb_agg(x) FROM jsonb_array_elements(lineas) x WHERE x->>'desc' <> 'CAMBIO DE PASTILLAS') WHERE id=$1", [p.id]);
  await trabajosDesdePresupuesto(t.id, p.id);
  assert.equal((await one("SELECT estado FROM ot_trabajos WHERE ot_id=$1 AND descripcion='CAMBIO DE PASTILLAS'", [ot.id])).estado, 'anulado');
  await q("UPDATE presupuestos_rapidos SET respuesta='rechazado' WHERE id=$1", [p.id]);
  await trabajosDesdePresupuesto(t.id, p.id);
  assert.equal((await one("SELECT count(*)::int AS n FROM ot_trabajos WHERE ot_id=$1 AND estado='pendiente'", [ot.id])).n, 0);
});

test('trabajos añadidos en la app a una OT de GemiCar: salen con el idOT de GemiCar para poder fichar', async () => {
  await migrate(() => {});
  const { trabajosDesdePresupuesto } = await import('../server/modules/taller/trabajos-pre.js');
  const { trabajosApp } = await import('../server/modules/taller/ots-app.js');
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-trab-gc', 'Prueba GC', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, estado, origen, origen_id) VALUES ($1,'A',261460,'abierta','gemicar','12345') RETURNING id", [t.id]);
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, respuesta) VALUES ($1, 1, $2, $3, 'aceptado') RETURNING id", [t.id, ot.id, JSON.stringify([{ tipo: 'mo', desc: 'EMBRAGUE', uds: 4, precio: 50, dto: 0, iva: 21 }])]);
  assert.equal(await trabajosDesdePresupuesto(t.id, p.id), 1);
  const ws = await trabajosApp(t.id);
  assert.equal(ws.length, 1);
  assert.equal(ws[0].idOT, '12345');
  assert.equal(ws[0].Minutos, '240');
});

test('materiales: artículo asociado (SIGAUS por litro de aceite) se añade solo, sigue la cantidad y se quita con el material', async () => {
  await migrate(() => {});
  const { conAsociados } = await import('../server/modules/materiales/asociados.js');
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-sigaus', 'Prueba SIGAUS', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const sig = await one("INSERT INTO materiales(tenant_id, codigo, descripcion, pvp_cent, iva_pct, creado_por, origen) VALUES ($1,'SIGAUS','SIGAUS POR LITRO',6,21,'mano','app') RETURNING id", [t.id]);
  const tipo = await one("INSERT INTO material_tipos(tenant_id, clave, nombre, asociado_id) VALUES ($1,'aceite','Aceites',$2) RETURNING id", [t.id, sig.id]);
  const ac = await one("INSERT INTO materiales(tenant_id, codigo, descripcion, tipo_id, pvp_cent, creado_por, origen) VALUES ($1,'ACE5W30','ACEITE 5W30',$2,1200,'mano','app') RETURNING id", [t.id, tipo.id]);
  let ls = await conAsociados(t.id, [{ tipo: 'material', ref: 'ACE5W30', desc: 'ACEITE 5W30', uds: 4.5, precio: 12, dto: 0, iva: 21, material_id: Number(ac.id), uid: 'a1' }]);
  assert.equal(ls.length, 2);
  assert.deepEqual([ls[1].ref, ls[1].uds, ls[1].precio, ls[1].auto, ls[1].de], ['SIGAUS', 4.5, 0.06, true, 'asoc:' + sig.id]);
  ls[0].uds = 5; ls[1].dto = 10;
  ls = await conAsociados(t.id, ls);
  assert.equal(ls.length, 2);
  assert.equal(ls[1].uds, 5, 'sigue la cantidad');
  assert.equal(ls[1].dto, 10, 'respeta el descuento que se le puso');
  assert.equal((await conAsociados(t.id, ls.slice(1))).length, 0, 'sin el aceite, fuera la tasa');
  const dos = await conAsociados(t.id, [ls[0], { tipo: 'material', ref: 'ACE5W30', desc: 'ACEITE 5W30', uds: 1, precio: 12, dto: 0, iva: 21, material_id: Number(ac.id), uid: 'a2' }]);
  assert.deepEqual(dos.map(l => [l.ref, l.uds]), [['ACE5W30', 5], ['ACE5W30', 1], ['SIGAUS', 6]], 'una sola línea con la suma, detrás del último aceite');
  const aMano = await conAsociados(t.id, [ls[0], { tipo: 'material', ref: 'SIGAUS', desc: 'SIGAUS', uds: 5, precio: 0.06, dto: 0, iva: 21, material_id: Number(sig.id) }]);
  assert.equal(aMano.filter(l => l.ref === 'SIGAUS').length, 1, 'puesto a mano no se repite');
});
