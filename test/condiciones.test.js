// Condiciones especiales de un cliente (precio hora y descuentos propios, 22/11/2026). Sin base de datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normCondiciones, cfgCliente, textoCondiciones, hayCondiciones } from '../server/modules/taller/condiciones.js';
import { precioTrabajo, lineasTrabajo } from '../server/modules/catalogo/routes.js';

test('condiciones del cliente: validar y texto', () => {
  assert.deepEqual(normCondiciones({ precioHora: '55,5', dtoMO: '10', dtoMaterial: '' }).cond, { precioHora: 55.5, dtoMO: 10 });
  assert.deepEqual(normCondiciones({}).cond, {});
  assert.ok(normCondiciones({ dtoMO: '120' }).error);
  assert.ok(normCondiciones({ precioHora: 'abc' }).error);
  assert.equal(hayCondiciones({}), false);
  assert.equal(textoCondiciones({ precioHora: 55, dtoMaterial: 15 }), '55 €/h · 15 % material');
  const cfg = cfgCliente({ precioHora: 62.8, dtoMO: 10, codigoMO: 'MO' }, { precioHora: 50 });
  assert.equal(cfg.precioHora, 50); assert.equal(cfg.dtoMO, 10); assert.equal(cfg.codigoMO, 'MO');
});

test('catálogo: las condiciones del cliente mandan sobre la familia y el trabajo', () => {
  const x = { id: 1, minutos: 60, precio_tipo: 'hora', dto_pct: 5, familia_id: 2, descripcion: 'CAMBIO PASTILLAS' };
  const fam = { id: 2, precio_hora_cent: 7000, dto_pct: 0, codigo_mo: 'MO001' };
  const cfg = { precioHora: 62.8, dtoMO: 10 };
  const sin = precioTrabajo(x, fam, cfg, [], '');
  assert.equal(sin.precioHora, 70); assert.equal(sin.dto, 5);
  const con = precioTrabajo(x, fam, cfg, [], '', { precioHora: 55, dtoMO: 20 });
  assert.equal(con.precioHora, 55); assert.equal(con.dto, 20); assert.equal(con.final, 44);
  const ls = lineasTrabajo(x, fam, cfg, [], '', [{ material_id: 9, codigo: 'P1', mdesc: 'PASTILLAS', unidades: 1, pvp_cent: 4000 }], null, { dtoMaterial: 15 });
  assert.equal(ls[1].dto, 15);
  assert.equal(lineasTrabajo(x, fam, cfg, [], '', [{ material_id: 9, codigo: 'P1', mdesc: 'PASTILLAS', unidades: 1, pvp_cent: 4000 }])[1].dto, 0);
});
