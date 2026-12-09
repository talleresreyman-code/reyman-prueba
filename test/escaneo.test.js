// 24/11/2026 · Albaranes y facturas de proveedor escaneados: páginas JPEG → PDF, y alta del albarán con el proveedor elegido en la app.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { migrate, one, all, pool } from '../server/db.js';
import { paginasDe, pdfDeImagenes } from '../server/escaneo.js';
import { recibirAlbaranLector } from '../server/modules/compras/auto.js';

after(() => pool.end());

test('escaneo: las páginas JPEG se juntan en un PDF (una página por foto)', async () => {
  const jpg = fs.readFileSync(new URL('./fixtures/escaneo.jpg', import.meta.url));
  const pags = paginasDe(['data:image/jpeg;base64,' + jpg.toString('base64'), jpg.toString('base64'), 'no es una imagen']);
  assert.equal(pags.length, 2, 'solo los JPEG');
  const pdf = await pdfDeImagenes(pags);
  assert.equal(pdf.slice(0, 4).toString(), '%PDF');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 2);
});

test('albarán escaneado: alta con el proveedor elegido y su OT; si se registra otra vez, no se duplica', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-escaneo', 'Prueba escaneo', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const prov = await one("INSERT INTO proveedores(tenant_id, origen, origen_id, nombre) VALUES ($1,'app','ESC1','REPUESTOS PRUEBA') RETURNING id", [t.id]);
  const ot = await one("INSERT INTO ots(tenant_id, serie, numero, estado, origen) VALUES ($1,'A',881001,'abierta','app') RETURNING id", [t.id]);
  const b = { numero: 'AB-0042', fecha: '2026-11-24', proveedor: { id: prov.id }, ot: '1-A-881001', fuente: 'foto', base: 70.4, iva: 14.78, total: 85.18,
    lineas: [{ referencia: 'p-1', descripcion: 'pastillas', unidades: 2, precio: 35.2, dto: 0, importe: 70.4 }] };
  const r = await recibirAlbaranLector(t.id, b);
  assert.equal(r.nuevo, true);
  const ls = await all('SELECT referencia, ot_id FROM albaranes_proveedor_lineas WHERE albaran_id=$1 AND baja_en IS NULL', [r.albaran]);
  assert.deepEqual(ls.map(l => [l.referencia, Number(l.ot_id)]), [['P-1', Number(ot.id)]]);
  const a = await one('SELECT datos_extra FROM albaranes_proveedor WHERE id=$1', [r.albaran]);
  assert.equal(a.datos_extra.fuente, 'foto');
  const r2 = await recibirAlbaranLector(t.id, { ...b, numero: 'ab 0042' });
  assert.equal(r2.nuevo, false, 'mismo proveedor y mismo número: no se duplica');
  assert.equal(r2.albaran, r.albaran);
});
