// Enlace del albarán con su OT de GemiCar (22/11/2026). Sin base de datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otGemicar } from '../server/modules/taller/albaran-ot.js';

test('OT de GemiCar desde la referencia de la app', () => {
  assert.deepEqual(otGemicar('1-A-261519'), { ref: '1-A-261519', serie: 'A', numero: 261519 });
  assert.deepEqual(otGemicar(' 1-a-261519 '), { ref: '1-A-261519', serie: 'A', numero: 261519 });
  assert.equal(otGemicar('APP-12'), null);
  assert.equal(otGemicar(''), null);
  assert.equal(otGemicar(null), null);
});
