// 25/11/2026 · Campos de las fichas: definición y valores
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limpiarDefinicion, limpiarValores } from '../server/modules/admin/campos-fichas.js';

test('definición: nombre, clave sin acentos, tipos y listas con opciones', () => {
  const d = limpiarDefinicion([{ t: 'Persona de contacto' }, { t: 'Flota', tipo: 'sino' }, { t: 'Tipo cliente', tipo: 'lista', opciones: 'Particular, Empresa' }, { t: '' }, { t: 'Persona de contacto', tipo: 'numero' }]);
  assert.deepEqual(d.map(c => c.k), ['persona_de_contacto', 'flota', 'tipo_cliente', 'persona_de_contacto_2']);
  assert.deepEqual(d[2].opciones, ['Particular', 'Empresa']);
  assert.throws(() => limpiarDefinicion([{ t: 'X', tipo: 'lista' }]), /opciones/);
});

test('valores: tipos, obligatorios y borrar', () => {
  const defs = limpiarDefinicion([{ t: 'Km pactados', tipo: 'numero' }, { t: 'Alta', tipo: 'fecha' }, { t: 'Flota', tipo: 'sino' }, { t: 'Tipo', tipo: 'lista', opciones: ['A', 'B'] }, { t: 'Contacto', obligatorio: true }]);
  let r = limpiarValores(defs, { km_pactados: '15.000', alta: '2026-11-25', flota: true, tipo: 'B', contacto: 'Ana' });
  assert.deepEqual(r.errores, []); assert.equal(r.valores.km_pactados, 15000); assert.equal(r.valores.flota, true);
  r = limpiarValores(defs, { km_pactados: 'mucho', tipo: 'C', contacto: '' });
  assert.equal(r.errores.length, 3);
  r = limpiarValores(defs, { alta: '' }, { alta: '2026-01-01', contacto: 'Ana', otro: 'se conserva' });
  assert.equal(r.valores.alta, undefined); assert.equal(r.valores.otro, 'se conserva');
});
