// Cálculo del albarán idéntico a GemiCar (encargo «albaranes desde la app», 20/11/2026). Sin base de datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calcular, aEscala, divR, textoDec } from '../server/modules/taller/albaran-calculo.js';

test('albarán: cálculo igual que GemiCar (casos del encargo)', () => {
  // 1,7 × 56,50 − 10 % → bruto 96,05, dto 9,61 (9,605 hacia arriba), base 86,44
  let c = calcular([{ unidades: 1.7, precio: 56.5, dto: 10 }]);
  assert.equal(c.lineas[0].bruto, '96.05'); assert.equal(c.lineas[0].dto, '9.61'); assert.equal(c.lineas[0].base, '86.44');
  // 2,5 × 10,05 → 25,13 (25,125 hacia arriba)
  assert.equal(calcular([{ unidades: '2,5', precio: '10.05', dto: 0 }]).lineas[0].base, '25.13');
  // albaran_prueba.json (traza 5): tres líneas y dto especial 5 % → 173,45
  c = calcular([{ unidades: 4, precio: 12.35, dto: 10 }, { unidades: 1, precio: 19.99, dto: 0 }, { unidades: 1.7, precio: 56.5, dto: 10 }], 5);
  assert.deepEqual([c.tbruto, c.tdto, c.base, c.iva, c.total], ['150.89', '7.54', '143.35', '30.10', '173.45']);
  assert.equal(c.lineas[0].base, '44.46'); assert.equal(c.lineas[0].iva, '9.34'); assert.equal(c.lineas[2].total, '104.59');
  assert.equal(c.totalCent, 17345);
  // el IVA de cabecera va sobre la base total, no sumando el de las líneas
  c = calcular([{ unidades: 1, precio: '0.05' }, { unidades: 1, precio: '0.05' }]);
  assert.equal(c.iva, '0.02'); assert.equal(c.total, '0.12');
});

test('albarán: decimales exactos y redondeo mitad lejos del cero', () => {
  assert.equal(divR(5n, 10n), 1n); assert.equal(divR(-5n, 10n), -1n); assert.equal(divR(4n, 10n), 0n); assert.equal(divR(-15n, 10n), -2n);
  assert.equal(calcular([{ unidades: -1, precio: 10.005 }]).lineas[0].base, '-10.01');
  assert.equal(aEscala('1.2345', 3), null, 'más decimales de la cuenta');
  assert.equal(aEscala('abc', 2), null);
  assert.equal(aEscala('1,5', 3), 1500n);
  assert.equal(textoDec('1.700', 3), '1.7'); assert.equal(textoDec('56.50', 4), '56.5'); assert.equal(textoDec('3', 2), '3');
  // 0,1 + 0,2 sin errores de coma flotante
  assert.equal(calcular([{ unidades: 1, precio: 0.1 }, { unidades: 1, precio: 0.2 }]).tbruto, '0.30');
  assert.throws(() => calcular([{ unidades: 1, precio: '1.23456' }]));
});

test('albarán: la pantalla usa exactamente el mismo cálculo que el servidor', () => {
  const s = fs.readFileSync(new URL('../server/modules/taller/albaran-calculo.js', import.meta.url), 'utf8');
  const w = fs.readFileSync(new URL('../web/albaran-calculo.js', import.meta.url), 'utf8');
  assert.equal(w, s, 'web/albaran-calculo.js debe ser copia exacta de server/modules/taller/albaran-calculo.js');
});
