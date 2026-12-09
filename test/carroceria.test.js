// 24/11/2026 · Dibujo del coche de la recepción y la OR: tipo de carrocería por el modelo, zonas y puntos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tipoCarroceria, svgCoche, zonasXY, zonaCercana } from '../web/carroceria.js';

test('carrocería: el tipo sale del modelo (y si no se sabe, turismo)', () => {
  assert.equal(tipoCarroceria('SEAT', 'ATECA 1.5 TSI'), 'suv');
  assert.equal(tipoCarroceria('NISSAN', 'Qashqai'), 'suv');
  assert.equal(tipoCarroceria('BMW', 'X3 xDrive20d'), 'suv');
  assert.equal(tipoCarroceria('FORD', 'TRANSIT CUSTOM'), 'furgoneta');
  assert.equal(tipoCarroceria('MERCEDES', 'VITO 114 CDI'), 'furgoneta');
  assert.equal(tipoCarroceria('VOLKSWAGEN', 'TOURAN'), 'monovolumen');
  assert.equal(tipoCarroceria('SEAT', 'IBIZA'), 'turismo');
  assert.equal(tipoCarroceria('', ''), 'turismo');
});

test('carrocería: dibujo con los daños numerados y zona más cercana a un punto', () => {
  for (const t of ['turismo', 'suv', 'monovolumen', 'furgoneta']) {
    const z = zonasXY(t);
    const svg = svgCoche(t, [{ x: z['Capó'][0], y: z['Capó'][1] }, { x: 20, y: 54 }], '#005898');
    assert.match(svg, /^<svg[^>]*viewBox="0 0 210 108"/);
    assert.equal((svg.match(/<circle/g) || []).length, 2);
    assert.match(svg, />2<\/text>/);
  }
  assert.equal(zonaCercana('turismo', 192, 54, ['Delantera', 'Trasera', 'Techo']), 'Delantera');
  assert.equal(zonaCercana('turismo', 16, 54, ['Delantera', 'Trasera', 'Techo']), 'Trasera');
  assert.equal(svgCoche('no-existe', []).includes('Turismo'), true, 'tipo desconocido: turismo');
});
