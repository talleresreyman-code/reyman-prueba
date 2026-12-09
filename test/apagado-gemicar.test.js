// 25/11/2026 · Apagado de GemiCar: comprobación, OT abiertas de GemiCar → OT de la app con su número, referencias cambiadas
// en todas las tablas, fichajes a su trabajo, la app deja de leer la copia de GemiCar y la numeración sigue la serie A.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, q, one, all, pool } from '../server/db.js';
import { dataset } from '../server/modules/taller/routes.js';
import { comprobar, apagar, TABLAS_REF, refsOT } from '../server/modules/admin/apagado-gemicar.js';
import { importarMaestro } from '../server/modules/taller/importador.js';

after(() => pool.end());

test('todas las tablas con la referencia de la OT tienen tenant_id y esa columna', async () => {
  await migrate(() => {});
  for (const [tabla, col] of TABLAS_REF) {
    const r = await all(`SELECT column_name FROM information_schema.columns WHERE table_name=$1 AND column_name IN ('tenant_id', $2)`, [tabla, col]);
    assert.equal(r.length, 2, tabla + '.' + col + ' y tenant_id');
  }
});

test('apagar GemiCar: la OT abierta pasa a la app y todo la sigue', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-apagado', 'Prueba', '{}') RETURNING *");
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil, origen, origen_id) VALUES ($1,'G1','CLIENTE GC','+34600000001','gemicar','501') RETURNING id", [t.id]);
  const veh = await one("INSERT INTO vehiculos(tenant_id, matricula, origen, origen_id) VALUES ($1,'1234GCA','gemicar','701') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen, origen_id, situacion) VALUES ($1,'A',261600,$2,$3,'abierta','gemicar','47001','5') RETURNING id", [t.id, cli.id, veh.id]);
  await q("INSERT INTO ots(tenant_id, serie, numero, estado, origen, origen_id) VALUES ($1,'A',261400,'cerrada','gemicar','46000')", [t.id]);
  const w = await one("INSERT INTO ot_trabajos(tenant_id, ot_id, descripcion, minutos, origen, origen_id) VALUES ($1,$2,'CAMBIO ACEITE',60,'gemicar','88001') RETURNING id", [t.id, ot.id]);
  await q("INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,'ots_abiertas',$2)", [t.id, JSON.stringify([{ idOT: '47001', NumOT: '1-A-261600', Matricula: '1234GCA', Estado: '0', idSituacion: '5' }])]);
  await q("INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,'ots_detalle',$2)", [t.id, JSON.stringify([{ idOT: '47001', idSitRecambios: '3', SitRecambios: 'PEDIDO' }])]);
  await q("INSERT INTO ot_notas(tenant_id, ot_id, ot_num, matricula, tipo, texto) VALUES ($1,'47001','1-A-261600','1234GCA','nota','hola')", [t.id]);
  // 01/12/2026: un documento emitido no se puede modificar; antes tumbaba el apagado
  await q("INSERT INTO documentos(tenant_id, tipo, numero, origen, ot_ref, ot_num, archivo, sha256, bytes, conservar_hasta) VALUES ($1,'pre','P-1','pre:ap1','47001','1-A-261600','x.pdf','h',1,'2031-01-01')", [t.id]);
  const rol = await one("INSERT INTO roles(tenant_id, clave, nombre, permisos) VALUES ($1,'admin','Admin',$2) RETURNING id", [t.id, ['*']]);
  const u = await one("INSERT INTO users(tenant_id, usuario, nombre, role_id) VALUES ($1,'jefeap','JEFE',$2) RETURNING *", [t.id, rol.id]);
  await q("INSERT INTO fichajes(tenant_id, user_id, ot_id, linea_id, inicio, fin) VALUES ($1,$2,'47001','88001', now() - interval '1 hour', now())", [t.id, u.id]);

  let c = await comprobar(t);
  assert.equal(c.abiertasGemicar, 1); assert.equal(c.faltan.length, 0); assert.equal(c.listo, false, 'falta el histórico de facturas');
  assert.equal((await apagar(t, u)).ok, false, 'no deja sin el histórico');
  await importarMaestro(t.id, 'facturas_venta', [{ IdFactura: '9001', Serie: '26', NumFactura: '1500', FechaFactura: '2026-11-20 00:00:00', idCliente: '501', NombreCliente: 'CLIENTE GC', idOT: '46000', BaseImp1: '100', TIva1: '21', TFactura: '121' }]);
  await importarMaestro(t.id, 'facturas_venta_lineas', [{ idLinea: '1', idFactura: '9001', CodigoArticulo: 'F1', Descripcion: 'FILTRO', Unidades: '1', Precio: '100', Descuento: '0', PorcentajeIva: '21' }]);
  const f = await one("SELECT * FROM gemicar_facturas WHERE tenant_id=$1", [t.id]);
  assert.equal(Number(f.total_cent), 12100); assert.equal(Number(f.cliente_id), Number(cli.id)); assert.ok(f.ot_id, 'enlazada a su OT cerrada');
  assert.equal((await all('SELECT 1 FROM gemicar_factura_lineas WHERE factura_id=$1', [f.id])).length, 1);
  c = await comprobar(t);
  assert.equal(c.listo, true, JSON.stringify(c.avisos));

  const r = await apagar(t, u);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.ots, 1);
  const nuevo = String(900000000 + Number(ot.id));
  const o = await one('SELECT * FROM ots WHERE id=$1', [ot.id]);
  assert.equal(o.origen, 'app'); assert.equal(o.origen_id, 'gc:47001'); assert.equal(o.prueba, false);
  assert.ok(await one('SELECT 1 FROM ot_notas WHERE tenant_id=$1 AND ot_id=$2', [t.id, nuevo]), 'notas con la referencia nueva');
  const fi = await one('SELECT ot_id, linea_id FROM fichajes WHERE tenant_id=$1', [t.id]);
  assert.equal(fi.ot_id, nuevo); assert.equal(fi.linea_id, String(900000000 + Number(w.id)), 'el fichaje sigue en su trabajo');
  assert.equal((await one('SELECT estado FROM ot_sit_recambios WHERE tenant_id=$1 AND ot_ref=$2', [t.id, nuevo])).estado, 'PEDIDO');
  // la app ya no lee la copia de GemiCar
  const filas = (await dataset(t.id, 'ots_abiertas')).filas;
  assert.deepEqual(filas.map(x => x.idOT), [nuevo]); assert.equal(filas[0].NumOT, '1-A-261600');
  assert.deepEqual((await dataset(t.id, 'ots_trabajos')).filas.map(x => x.idLinea), [String(900000000 + Number(w.id))]);
  assert.deepEqual((await dataset(t.id, 'ots_vehiculos')).filas.map(x => x.Matricula), ['1234GCA'], 'la ficha del coche sale de la tabla');
  const cfg = (await one('SELECT config FROM tenants WHERE id=$1', [t.id])).config;
  assert.equal(cfg.gemicar.apagado, true); assert.equal(cfg.taller.otsReales, true); assert.equal(cfg.numeracion.otSiguiente, 261601);
  // lo que llegue de OT desde GemiCar después se ignora
  const im = await importarMaestro(t.id, 'ots', [{ idOT: '47002', Serie: 'A', NumOrden: '261601', Estado: '0' }]);
  assert.equal(im.ignorado, 'GemiCar apagado');
  assert.equal((await apagar(t, u)).ok, false, 'solo una vez');
});

test('apagar GemiCar con documentos emitidos: no falla y se encuentran por la referencia antigua', async () => {
  const t = await one("SELECT * FROM tenants WHERE slug='prueba-apagado'");
  const o = await one("SELECT id FROM ots WHERE tenant_id=$1 AND origen_id='gc:47001'", [t.id]);
  assert.ok(o, 'la OT se apagó');
  assert.deepEqual(await refsOT(t.id, 900000000 + o.id), [String(900000000 + o.id), '47001']);
  assert.equal((await one("SELECT ot_ref FROM documentos WHERE tenant_id=$1 AND origen='pre:ap1'", [t.id])).ot_ref, '47001');
});
