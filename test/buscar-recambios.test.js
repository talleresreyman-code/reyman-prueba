// Botones de búsqueda de recambios (Docnet / Partslink24): qué se copia. Sin base de datos ni navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queCopiar, botonesRecambios, WEBS } from '../web/buscar-recambios.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
test('recambios: referencia OE primero; Partslink24 por VIN, Docnet por matrícula', () => {
  const v = { matricula: '1234ABC', vin: 'WAUZZZ4G7GN030907', ref: '' };
  assert.deepEqual(queCopiar('pl24', v), { texto: 'WAUZZZ4G7GN030907', que: 'VIN' });
  assert.deepEqual(queCopiar('docnet', v), { texto: '1234ABC', que: 'Matrícula' });
  assert.deepEqual(queCopiar('pl24', { ...v, vin: '' }), { texto: '1234ABC', que: 'Matrícula' });
  assert.deepEqual(queCopiar('docnet', { ...v, ref: '8K0615601M' }), { texto: '8K0615601M', que: 'Referencia 8K0615601M' });
  assert.equal(queCopiar('docnet', { matricula: '', vin: '', ref: '' }), null);
  const h = botonesRecambios({ matricula: '1234 abc', vin: 'wauzzz4g7gn030907' }, esc);
  assert.match(h, /data-brmat="1234ABC"/); assert.match(h, /data-brvin="WAUZZZ4G7GN030907"/);
  assert.equal(WEBS.docnet.url, 'https://b2b.docnet.es/');
});
