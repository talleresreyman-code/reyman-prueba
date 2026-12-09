// 24/11/2026 · Aceptación reforzada del presupuesto: condiciones y casilla obligatoria, aceptación en el taller con constancia,
// ampliación aceptada que pasa a presupuesto de la app (trabajos), momento de las fotos y expediente de la OT.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, all, pool } from '../server/db.js';
import { dataset } from '../server/modules/taller/routes.js';
import { prepararAceptacionApp, registrarAceptacionTaller, ampliacionAPresupuesto } from '../server/modules/taller/aceptacion.js';
import { expediente } from '../server/modules/taller/expediente.js';
import { DOCUMENTOS_BASE } from '../server/modules/archivo/molde.js';

after(() => pool.end());

async function base(slug) {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ($1, 'Prueba AR', '{}') RETURNING *", [slug]);
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'AR1','EVA RUIZ','+34600333444') RETURNING id", [t.id]);
  const veh = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'3333ARA') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen) VALUES ($1,'A',888001,$2,$3,'abierta','app') RETURNING id", [t.id, cli.id, veh.id]);
  const ref = String(900000000 + ot.id);
  const fila = ((await dataset(t.id, 'ots_abiertas')).filas || []).find(f => String(f.idOT) === ref);
  return { t, ot, ref, fila };
}

test('las condiciones del presupuesto vienen por defecto y se guardan con el enlace', async () => {
  assert.match(DOCUMENTOS_BASE.condicionesPresupuesto, /\S{10}/);
  const { t, ot, fila } = await base('prueba-ar-1');
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, base_cent, total_cent) VALUES ($1, 5, $2, $3, 5000, 6050) RETURNING id",
    [t.id, ot.id, JSON.stringify([{ tipo: 'mo', desc: 'DIAGNOSIS', uds: 1, precio: 50, dto: 0, iva: 21, uid: 'd1' }])]);
  const ac = await prepararAceptacionApp(t, p.id, fila, null, { telefono: '600333444' });
  const a = await one('SELECT condiciones, telefono FROM presupuesto_aceptaciones WHERE token=$1', [ac.token]);
  assert.equal(a.condiciones, DOCUMENTOS_BASE.condicionesPresupuesto);
  assert.equal(a.telefono, '600333444');
});

test('aceptado en el taller con firma: queda la constancia (medio, casilla, huella de la firma)', async () => {
  const { t, ot } = await base('prueba-ar-2');
  const lin = [{ tipo: 'mo', desc: 'CAMBIO DE CORREA', uds: 3, precio: 50, dto: 0, iva: 21, uid: 'c1' }, { tipo: 'material', ref: 'KIT-1', desc: 'KIT DISTRIBUCION', uds: 1, precio: 120, dto: 0, iva: 21, uid: 'k1' }];
  const p = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, base_cent, total_cent, sin_trabajo) VALUES ($1, 6, $2, $3, 27000, 32670, $4) RETURNING id", [t.id, ot.id, JSON.stringify(lin), JSON.stringify(['k1'])]);
  const id = await registrarAceptacionTaller(t, null, p.id, { firma: 'data:image/png;base64,AAAA', firmante: 'EVA RUIZ', acepto: true, ip: '2.2.2.2', navegador: 'tablet' });
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE id=$1', [id]);
  assert.equal(a.medio, 'taller');
  assert.equal(a.estado, 'aceptado');
  assert.equal(a.acepta_condiciones, true);
  assert.equal(a.nombre, 'EVA RUIZ');
  assert.match(a.firma_sha256, /^[0-9a-f]{64}$/);
  assert.equal(a.respuesta['0'], true);
  assert.equal(a.respuesta['1'], false, 'lo que el cliente dejó fuera queda como no aceptado');
  // sin firma: comunicado a oficina
  const id2 = await registrarAceptacionTaller(t, null, p.id, { acepto: false });
  assert.equal((await one('SELECT medio FROM presupuesto_aceptaciones WHERE id=$1', [id2])).medio, 'oficina');
});

test('ampliación aceptada: pasa a presupuesto de la app aceptado y la mano de obra a Trabajos', async () => {
  const { t, ot, ref } = await base('prueba-ar-3');
  const lineas = [{ i: 0, t: 'Cambio de bomba de agua', importe: 9000, mo: true, prio: 'u' }, { i: 1, t: 'Bomba de agua', importe: 6500, mo: false, prio: 'u' }, { i: 2, t: 'Limpieza radiador', importe: 3000, mo: true, prio: 'e' }];
  const a = await one(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, tipo, ot_id, ot_num, presupuesto, lineas, base_cent, total_cent, caduca, estado, respuesta, respondido_en, acepta_condiciones)
    VALUES ($1,'tok-ar-3','ampliacion',$2,'1-A-888001','AMPLIACION 1',$3,18500,22385,current_date+2,'parcial',$4,now(),true) RETURNING id`,
    [t.id, ref, JSON.stringify(lineas), JSON.stringify({ 0: true, 1: true, 2: false })]);
  const presId = await ampliacionAPresupuesto(t, a.id);
  assert.ok(presId);
  const p = await one('SELECT * FROM presupuestos_rapidos WHERE id=$1', [presId]);
  assert.equal(p.respuesta, 'aceptado');
  assert.equal(p.lineas.length, 2, 'solo lo aceptado');
  assert.equal(Number(p.base_cent), 15500);
  assert.equal(Number((await one('SELECT ampliacion_pres_id FROM presupuesto_aceptaciones WHERE id=$1', [a.id])).ampliacion_pres_id), Number(presId));
  const ws = await all("SELECT descripcion FROM ot_trabajos WHERE ot_id=$1", [ot.id]);
  assert.deepEqual(ws.map(w => w.descripcion), ['CAMBIO DE BOMBA DE AGUA']);
  // no se duplica si se llama otra vez
  assert.equal(await ampliacionAPresupuesto(t, a.id), null);
});

test('expediente de la OT: respuestas, fotos por momento y piezas', async () => {
  const { t, ot, ref } = await base('prueba-ar-4');
  await q(`INSERT INTO ot_medios(tenant_id, ot_id, num_ot, matricula, tipo, estado, mime, token, momento) VALUES
    ($1,$2,'1-A-888001','3333ARA','foto','listo','image/jpeg','m-ar-1','recepcion'), ($1,$2,'1-A-888001','3333ARA','foto','listo','image/jpeg','m-ar-2','diagnostico'),
    ($1,$2,'1-A-888001','3333ARA','foto','listo','image/jpeg','m-ar-3','')`, [t.id, ref]);
  await q(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, ot_id, presupuesto, lineas, caduca, estado, medio, ip, acepta_condiciones, respondido_en, documentos)
    VALUES ($1,'tok-ar-4',$2,'PRE 7','[]',current_date,'aceptado','enlace','3.3.3.3',true,now(),'[{"id":1,"numero":"PRE 7","version":2,"sha256":"abc"}]')`, [t.id, ref]);
  const e = await expediente(t, ref);
  assert.equal(e.ok, true);
  assert.equal(e.ot.num.endsWith('888001'), true);
  assert.equal(e.respuestas.length, 1);
  assert.equal(e.respuestas[0].estadoTxt, 'Aceptado');
  assert.equal(e.respuestas[0].medio, 'Enlace (web)');
  assert.equal(e.respuestas[0].documentos[0].version, 2);
  assert.deepEqual(e.medios.map(m => m.momento).sort(), ['', 'diagnostico', 'recepcion']);
  assert.ok(Array.isArray(e.piezas) && Array.isArray(e.documentos));
  // otro taller no ve nada de esta OT
  const otro = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-ar-4b', 'Otro', '{}') RETURNING *");
  const e2 = await expediente(otro, ref);
  assert.equal(e2.respuestas.length + e2.medios.length + e2.documentos.length, 0);
});

test('expediente de una OT de GemiCar: salen las piezas del albarán enlazado desde el aviso', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-ar-5', 'Prueba AR5', '{}') RETURNING *");
  await q("INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,'ots_abiertas',$2)", [t.id, JSON.stringify([{ idOT: '46001', NumOT: '1-A-261581', Matricula: '4444ARB', NombreCliente: 'CLIENTE' }])]);
  // la OT está en «ots» por serie y número (sin el idOT de GemiCar), como la deja el aviso del albarán
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, estado, origen, origen_id) VALUES ($1,'A',261581,'abierta','gemicar','') RETURNING id", [t.id]);
  const prov = await one("INSERT INTO proveedores(tenant_id, nombre) VALUES ($1,'RECAMBIOS PRUEBA') RETURNING id", [t.id]);
  const alb = await one("INSERT INTO albaranes_proveedor(tenant_id, proveedor_id, ref_proveedor, fecha) VALUES ($1,$2,'A-77',current_date) RETURNING id", [t.id, prov.id]);
  await q("INSERT INTO albaranes_proveedor_lineas(tenant_id, albaran_id, referencia, descripcion, unidades, importe_cent, ot_id) VALUES ($1,$2,'FIL-1','FILTRO ACEITE',1,850,$3)", [t.id, alb.id, ot.id]);
  const e = await expediente(t, '46001');
  assert.equal(e.piezas.length, 1);
  assert.equal(e.piezas[0].referencia, 'FIL-1');
  assert.equal(e.piezas[0].proveedor, 'RECAMBIOS PRUEBA');
  // y en la pestaña Recambios
  const { recambiosApp } = await import('../server/modules/taller/expediente.js');
  const rs = await recambiosApp(t.id, '46001', '1-A-261581');
  assert.equal(rs.length, 1); assert.equal(rs[0].referencia, 'FIL-1'); assert.equal(rs[0].ref_proveedor, 'A-77'); assert.equal(Number(rs[0].albaran_id), Number(alb.id));
  // y para pasarlas al presupuesto: el PVP del albarán del proveedor, sin su descuento (nunca recalculado)
  await q("UPDATE albaranes_proveedor_lineas SET precio=15.74, dto_pct=40 WHERE albaran_id=$1", [alb.id]);
  await q("INSERT INTO materiales(tenant_id, codigo, descripcion, pvp_cent, iva_pct) VALUES ($1,'FIL-1','FILTRO DE ACEITE',1290,21)", [t.id]);
  const { piezasOT } = await import('../server/modules/materiales/ayuda-presupuesto.js');
  let ps = await piezasOT(t, { otId: ot.id });
  assert.equal(ps.length, 1); assert.equal(ps[0].ref, 'FIL-1'); assert.equal(ps[0].precio, 15.74); assert.equal(ps[0].deCatalogo, false); assert.ok(ps[0].material_id); assert.equal(ps[0].albaranId, Number(alb.id));
  // si el albarán no trae precio: el PVP del catálogo
  await q("UPDATE albaranes_proveedor_lineas SET precio=0 WHERE albaran_id=$1", [alb.id]);
  ps = await piezasOT(t, { otId: ot.id });
  assert.equal(ps[0].precio, 12.9); assert.equal(ps[0].deCatalogo, true);
});
