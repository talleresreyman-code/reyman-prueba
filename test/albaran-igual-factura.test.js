// 05/12/2026 · El total del albarán (servidor y pantalla) da los mismos céntimos que su factura, con y sin descuento general.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../server/db.js';
import { conDtoGeneral } from '../server/modules/materiales/albaranes.js';
import { totales } from '../server/modules/materiales/presupuestos.js';
import { calcular } from '../server/modules/facturacion/emision.js';
import { totalesAlb } from '../web/albaran-editor.js';

after(() => pool.end());

test('albarán = factura (céntimos)', () => {
  let semilla = 7;
  const azar = n => { semilla = (semilla * 16807) % 2147483647; return semilla % n; };
  for (let i = 0; i < 2000; i++) {
    const ls = Array.from({ length: 1 + azar(6) }, () => ({ tipo: azar(2) ? 'mo' : 'material', uds: (1 + azar(500)) / 100, precio: azar(20000) / 100, dto: [0, 5, 10, 12.5, 50][azar(5)], iva: 21 }));
    const dg = [0, 3, 5, 10, 50][azar(5)];
    const f = calcular(ls.map(l => ({ cantidad: String(l.uds), precio: String(l.precio), dto_pct: String(l.dto), iva_pct: 21 })), dg);
    const s = conDtoGeneral(totales(ls), ls, dg), w = totalesAlb(ls, dg);
    const caso = JSON.stringify({ ls, dg });
    assert.deepEqual([Math.round(s.base * 100), Math.round(s.total * 100)], [f.base_cent, f.total_cent], 'servidor ' + caso);
    assert.deepEqual([Math.round(w.base * 100), Math.round(w.total * 100)], [f.base_cent, f.total_cent], 'pantalla ' + caso);
  }
});
