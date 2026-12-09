// OT de las piezas de compras escrita de varias formas (24/11/2026). Sin base de datos: consulta simulada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otPorRef } from '../server/modules/compras/auto.js';

const OTS = [
  { id: 1, serie: 'A', numero: 261568, origen: 'gemicar', origen_id: '17590', estado: 'abierta' },
  { id: 2, serie: 'A', numero: 261600, origen: 'app', origen_id: null, estado: 'abierta' },
  { id: 3, serie: 'B', numero: 1234, origen: 'gemicar', origen_id: '17000', estado: 'cerrada' }
];
const c = {
  async query(sql, v) {
    let r = [];
    if (/origen='app' AND id=\$2/.test(sql)) r = OTS.filter(o => o.origen === 'app' && o.id === v[1]);
    else if (/serie=\$2 AND numero=\$3/.test(sql)) r = OTS.filter(o => o.serie === v[1] && o.numero === v[2]);
    else if (/origen='gemicar' AND origen_id=\$2/.test(sql)) r = OTS.filter(o => o.origen === 'gemicar' && o.origen_id === v[1]);
    else if (/numero=\$2/.test(sql)) r = OTS.filter(o => o.numero === v[1] && o.estado !== 'anulada');
    return { rows: r };
  }
};

test('la OT se encuentra la escriban como la escriban', async () => {
  for (const ref of ['1-A-261568', 'A-261568', '261568', ' 261568 ', 'OT 261568', 'OT:261568', 'Nº 261568', 'ot261568', '17590'])
    assert.equal(await otPorRef(c, 1, ref), 1, ref);
  assert.equal(await otPorRef(c, 1, '261600'), 2, 'OT de la app por número');
  assert.equal(await otPorRef(c, 1, '900000002'), 2, 'OT de la app por su idOT');
  assert.equal(await otPorRef(c, 1, 'B-1234'), 3);
  assert.equal(await otPorRef(c, 1, '1234'), 3, 'número de otra serie si solo hay una');
  assert.equal(await otPorRef(c, 1, '999999'), null);
  assert.equal(await otPorRef(c, 1, ''), null);
  assert.equal(await otPorRef(c, 1, null), null);
});
