// 05/12/2026 (FAC 1.0.6) · Una factura no se abona dos veces: las rectificativas por diferencias no pasan de lo facturado,
// solo una por sustitución, y dos peticiones a la vez (doble clic) no sacan dos rectificativas ni dos anulaciones.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, pool } from '../server/db.js';

after(() => pool.end());

test('rectificar o anular dos veces la misma factura', async () => {
  await migrate(() => {});
  const { crearBorrador, emitirBorrador, rectificar, nuevoRegistro } = await import('../server/modules/facturacion/emision.js');
  const slug = 'prueba-rect2-' + Date.now();   // taller nuevo en cada pasada: las facturas no se borran
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Rectificar dos veces','{}') RETURNING *", [slug]);
  const emitir = async (lineas, extra = {}) => emitirBorrador(t, null, await crearBorrador(t, null, Object.assign({ lineas, tipo: 'F2', receptor: { nombre: 'CLIENTE' } }, extra)));
  const linea = precio => [{ tipo: 'material', descripcion: 'PIEZA', cantidad: '1', precio: String(precio), iva_pct: 21 }];

  // factura de 121 €: abono parcial de 60,50 €; otro de 60,50 €; un tercero ya no cabe
  const f = await emitir(linea(100));
  const parcial = async precio => { const b = await rectificar(t, null, f.facturaId, { modo: 'I' }); await pool.query("UPDATE fac_borradores SET lineas=$2 WHERE id=$1", [b, JSON.stringify(linea(-precio))]); return emitirBorrador(t, null, b); };
  await parcial(50);
  await parcial(50);
  await assert.rejects(parcial(50), /abonaría más de lo facturado/);

  // doble clic: dos abonos completos de la misma factura a la vez → solo sale uno
  const g = await emitir(linea(10));
  const rectG = async () => emitirBorrador(t, null, await rectificar(t, null, g.facturaId, { modo: 'I' }));
  const r = await Promise.allSettled([rectG(), rectG()]);
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1, 'una sola rectificativa');
  assert.match(String(r.find(x => x.status === 'rejected').reason.message), /abonaría más de lo facturado/);

  // por sustitución: solo una
  const h = await emitir(linea(20));
  const sust = async () => emitirBorrador(t, null, await rectificar(t, null, h.facturaId, { modo: 'S' }));
  await sust();
  await assert.rejects(sust(), /ya tiene una rectificativa por sustitución/);

  // anular dos veces a la vez: solo un registro de anulación
  const k = await emitir(linea(30));
  await Promise.allSettled([nuevoRegistro(t, null, k.facturaId, 'anulacion'), nuevoRegistro(t, null, k.facturaId, 'anulacion')]);
  const n = await one("SELECT count(*)::int AS n FROM fac_registros WHERE factura_id=$1 AND operacion='anulacion'", [k.facturaId]);
  assert.equal(n.n, 1, 'una sola anulación');
});
