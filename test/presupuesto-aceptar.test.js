// 24/11/2026 · Presupuesto de la app aceptado por el cliente desde el enlace: trabajos solo de lo aceptado, material que falta
// pedir, aviso que sube a urgente y recordatorio a las 48 h en el gestor de avisos.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, all, pool } from '../server/db.js';
import { dataset } from '../server/modules/taller/routes.js';
import { prepararAceptacionApp, respuestaApp } from '../server/modules/taller/aceptacion.js';
import { repasoPresupuestos } from '../server/modules/taller/tras-aceptar.js';
import { decidir, REGLAS_BASE } from '../server/modules/automaticos/motor.js';

after(() => pool.end());

test('presupuesto de la app: el cliente acepta en parte por el enlace', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-pa-app', 'Prueba PA', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'PA1','ANA LOPEZ','+34600111222') RETURNING id", [t.id]);
  const veh = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'1111PAA') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen) VALUES ($1,'A',777001,$2,$3,'abierta','app') RETURNING id", [t.id, cli.id, veh.id]);
  const lin = [{ tipo: 'mo', desc: 'CAMBIO DE PASTILLAS', uds: 1.5, precio: 50, dto: 0, iva: 21, uid: 'm1' }, { tipo: 'mo', desc: 'ALINEADO', uds: 0.5, precio: 50, dto: 0, iva: 21, uid: 'm2' },
    { tipo: 'material', ref: 'PAST-1', desc: 'PASTILLAS', uds: 1, precio: 40, dto: 0, iva: 21, uid: 'a1' }, { tipo: 'material', ref: 'DIS1', desc: 'DISCOS', uds: 2, precio: 30, dto: 0, iva: 21, uid: 'a2' }];
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, base_cent, total_cent) VALUES ($1, 9, $2, $3, 21000, 25410) RETURNING id", [t.id, ot.id, JSON.stringify(lin)]);
  const fila = ((await dataset(t.id, 'ots_abiertas')).filas || []).find(f => String(f.idOT) === String(900000000 + ot.id));
  assert.ok(fila, 'la OT de la app sale en ots_abiertas');

  const ac = await prepararAceptacionApp(t, p.id, fila, null);
  assert.match(ac.url, /\/pa\/[\w-]+$/);
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE token=$1', [ac.token]);
  assert.equal(Number(a.pres_id), Number(p.id));
  assert.equal(a.lineas.length, 4);
  // un segundo envío sustituye al primero
  const ac2 = await prepararAceptacionApp(t, p.id, fila, null);
  assert.equal((await one('SELECT estado FROM presupuesto_aceptaciones WHERE token=$1', [ac.token])).estado, 'sustituido');
  const a2 = await one('SELECT * FROM presupuesto_aceptaciones WHERE token=$1', [ac2.token]);

  // acepta las pastillas (mano de obra y material); no el alineado ni los discos
  const tras = await respuestaApp(a2, 'parcial', new Set([0, 2]), { nombre: 'ANA', comentario: '', ip: '1.1.1.1', navegador: 'prueba' });
  const pr = await one('SELECT respuesta, sin_trabajo, respuesta_evidencia FROM presupuestos_rapidos WHERE id=$1', [p.id]);
  assert.equal(pr.respuesta, 'aceptado');
  assert.deepEqual([...pr.sin_trabajo].sort(), ['a2', 'm2']);
  assert.deepEqual([...pr.respuesta_evidencia.no_aceptadas].sort(), ['a2', 'm2']);
  const ws = await all("SELECT descripcion FROM ot_trabajos WHERE ot_id=$1 AND estado='pendiente'", [ot.id]);
  assert.deepEqual(ws.map(w => w.descripcion), ['CAMBIO DE PASTILLAS'], 'solo la mano de obra aceptada pasa a Trabajos');
  assert.ok(tras && tras.faltan === 1, 'falta pedir las pastillas (los discos no se aceptaron)');
  const av = await one("SELECT * FROM avisos WHERE tenant_id=$1 AND ref=$2", [t.id, 'pedmat:' + p.id]);
  assert.match(av.detalle, /PAST-1/);
  assert.doesNotMatch(av.detalle, /DIS1/);
  assert.equal(av.prioridad, 'normal');

  // a las 2 h sin pedir: urgente
  await q("UPDATE avisos SET created_at = now() - interval '3 hours' WHERE id=$1", [av.id]);
  await repasoPresupuestos();
  assert.equal((await one('SELECT prioridad FROM avisos WHERE id=$1', [av.id])).prioridad, 'urgente');
});

test('gestor de avisos: recordatorio del presupuesto de la app a las 48 h con su enlace', () => {
  const base = REGLAS_BASE.find(r => r.clave === 'recordatorio_presupuesto_app');
  const regla = { ...base, id: 1, modo: 'real', modo_desde: '2026-11-01T00:00:00Z' };
  const ahora = new Date('2026-11-24T09:00:00Z');   // martes, 10:00 en Madrid
  const fila = { idOT: '900000123', NumOT: '1-A-777002', Estado: '0', idSituacion: '20', Matricula: '2222PAB', Marca: 'SEAT', Modelo: 'IBIZA', NombreCliente: 'LUIS', CodigoCliente: '99', Movil: '600222333' };
  const d = (horas) => ({ tenant: { id: 1, config: {} }, reglas: [regla], filas: [fila], ultimos: {}, cierres: [], claves: new Set(), recientes: [], bajas: new Set(), festivos: new Set(), ahora,
    aceptacionesApp: [{ id: 5, ot_id: '900000123', presupuesto: '12', enviado_en: new Date(ahora - horas * 36e5).toISOString(), url: 'https://app.ejemplo/pa/abc' }], telPrueba: '' });
  assert.equal(decidir(d(20)).length, 0, 'a las 20 h todavía no');
  const r = decidir(d(50));
  assert.equal(r.length, 1);
  assert.equal(r[0].plantilla, 'recordatorio_presupuesto');
  assert.equal(r[0].variables.enlace_presupuesto, 'https://app.ejemplo/pa/abc');
  assert.equal(r[0].estado, 'pendiente');
  assert.equal(decidir(d(200)).length, 0, 'pasados 5 días ya no se recuerda');
});

test('respuesta del enlace sin procesar (fallo del 25/11/2026): se recupera sola con aviso, nota y trabajos', async () => {
  await migrate(() => {});
  const { recuperarRespuestas } = await import('../server/modules/taller/aceptacion.js');
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-pa-rec', 'Prueba PA rec', '{}') RETURNING *");
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'PR1','LUIS PEREZ','+34600999888') RETURNING id", [t.id]);
  const veh = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'7777PRC') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen) VALUES ($1,'A',777009,$2,$3,'abierta','app') RETURNING id", [t.id, cli.id, veh.id]);
  const lin = [{ tipo: 'mo', desc: 'CAMBIO DE EMBRAGUE', uds: 6, precio: 50, dto: 0, iva: 21, uid: 'e1' }];
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, base_cent, total_cent) VALUES ($1, 31, $2, $3, 30000, 36300) RETURNING id", [t.id, ot.id, JSON.stringify(lin)]);
  const fila = ((await dataset(t.id, 'ots_abiertas')).filas || []).find(f => String(f.idOT) === String(900000000 + ot.id));
  const ac = await prepararAceptacionApp(t, p.id, fila, null);
  // el cliente aceptó: la respuesta quedó guardada pero el resto no se hizo
  await q("UPDATE presupuesto_aceptaciones SET estado='aceptado', respuesta='{\"0\":true}', respondido_en=now(), medio='enlace', acepta_condiciones=true, nombre='LUIS' WHERE token=$1", [ac.token]);
  const n = await recuperarRespuestas(() => {});
  assert.ok(n >= 1);
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE token=$1', [ac.token]);
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2", [t.id, 'pres:' + a.ot_id + ':' + a.presupuesto]), 'salta el aviso');
  assert.ok(await one("SELECT 1 FROM ot_notas WHERE tenant_id=$1 AND ot_id=$2 AND texto LIKE '%ACEPTADO%'", [t.id, a.ot_id]), 'queda en la OT');
  assert.equal((await one('SELECT respuesta FROM presupuestos_rapidos WHERE id=$1', [p.id])).respuesta, 'aceptado');
  assert.equal((await all("SELECT 1 FROM ot_trabajos WHERE ot_id=$1", [ot.id])).length, 1, 'la mano de obra pasa a Trabajos');
  // no se repite
  await recuperarRespuestas(() => {});
  assert.equal((await all("SELECT 1 FROM ot_notas WHERE tenant_id=$1 AND ot_id=$2 AND texto LIKE '%ACEPTADO%'", [t.id, a.ot_id])).length, 1);
});

test('trabajos de la OT al presupuesto: horas fichadas y sin duplicar al aceptar', async () => {
  await migrate(() => {});
  const { trabajosOT } = await import('../server/modules/materiales/ayuda-presupuesto.js');
  const { trabajosDesdePresupuesto } = await import('../server/modules/taller/trabajos-pre.js');
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-trot', 'Prueba trot', '{}') RETURNING *");
  const veh = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'7777TRB') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, vehiculo_id, estado, origen) VALUES ($1,'A',777010,$2,'abierta','app') RETURNING id", [t.id, veh.id]);
  const w = await one("INSERT INTO ot_trabajos(tenant_id, ot_id, descripcion, minutos, orden) VALUES ($1,$2,'CAMBIO DE CORREA',120,1) RETURNING id", [t.id, ot.id]);
  const ref = String(900000000 + ot.id), lin = String(900000000 + w.id);
  const rol = await one("INSERT INTO roles(tenant_id, clave, nombre, permisos) VALUES ($1,'mecanico','Mecánico',$2) RETURNING id", [t.id, []]);
  const u = await one("INSERT INTO users(tenant_id, usuario, nombre, role_id) VALUES ($1,'mecatrot','MECA',$2) RETURNING id", [t.id, rol.id]);
  await q("INSERT INTO fichajes(tenant_id, user_id, ot_id, linea_id, inicio, fin) VALUES ($1,$4,$2,$3, now() - interval '150 minutes', now())", [t.id, ref, lin, u.id]);
  const ts = await trabajosOT(t, { otId: ot.id });
  assert.equal(ts.length, 1); assert.equal(ts[0].desc, 'CAMBIO DE CORREA'); assert.equal(ts[0].previsto, 120); assert.ok(ts[0].fichado >= 149 && ts[0].fichado <= 151); assert.equal(ts[0].uid, 'w' + w.id);
  // en el presupuesto aceptado con ese uid: no se crea otro trabajo
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, base_cent, total_cent, respuesta) VALUES ($1, 41, $2, $3, 12500, 15125, 'aceptado') RETURNING id",
    [t.id, ot.id, JSON.stringify([{ tipo: 'mo', desc: 'CAMBIO DE CORREA', uds: 2.5, precio: 50, dto: 0, iva: 21, uid: ts[0].uid }, { tipo: 'mo', desc: 'GEMI', uds: 1, precio: 50, dto: 0, iva: 21, uid: 'g123' }])]);
  assert.equal(await trabajosDesdePresupuesto(t.id, p.id), 0);
  assert.equal((await all("SELECT 1 FROM ot_trabajos WHERE ot_id=$1 AND estado <> 'anulado'", [ot.id])).length, 1);
});
