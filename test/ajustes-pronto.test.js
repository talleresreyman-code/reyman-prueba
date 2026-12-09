// 22/11/2026 · Ajustes que dejan de ser «Próximamente»: fases de la OT, recepción del coche, recordatorios y canales, catálogo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fasesDe, faseDeSituacion, codigoSituacion, FASES_BASE } from '../server/modules/taller/fases.js';
import { cfgRecepcion, ZONAS } from '../server/modules/taller/recepcion.js';
import { ajustesCanales } from '../server/modules/citas/routes.js';
import { CATALOGO, FORMULARIOS } from '../server/modules/admin/ajustes.js';

const sit = { 5: ['05 EN REPARACION / TALLER'], 51: ['051 EN REP BRYHAN'], 99: ['059 EN REP NUEVO'], 7: ['07 VEH PARADO / ESPERA RECAMBIO'], 1: ['SIN CODIGO'] };

test('fases: equivalencia por código, caída a las dos primeras cifras y tiempos', () => {
  const t = { config: { taller: { situaciones: sit } } };
  assert.equal(codigoSituacion(t, 51), '051');
  assert.equal(faseDeSituacion(t, 5), 'Reparación');
  assert.equal(faseDeSituacion(t, 51), 'Reparación');
  assert.equal(faseDeSituacion(t, 99), 'Reparación'); // 059 no está → 05
  assert.equal(faseDeSituacion(t, 7), 'Esperando pieza');
  assert.equal(faseDeSituacion(t, 1), '');
  assert.equal(fasesDe(t).max['esperando pieza'], 72);
  assert.ok(FASES_BASE.equivalencias.length > 20);
  const t2 = { config: { taller: { situaciones: sit }, fases: { equivalencias: ['07 | Pieza pedida'], tiempos: ['Pieza pedida | 5,5', 'mal'] } } };
  assert.equal(faseDeSituacion(t2, 7), 'Pieza pedida');
  assert.equal(faseDeSituacion(t2, 5), '');
  assert.equal(fasesDe(t2).max['pieza pedida'], 5.5);
});

test('recepción: zonas, fotos mínimas y valores por defecto', () => {
  assert.deepEqual(cfgRecepcion({ config: {} }).zonas, ZONAS);
  const c = cfgRecepcion({ config: { recepcion: { zonas: ['Paragolpes'], fotosMin: 4, presupuestoDefecto: 'renuncia', contactoDefecto: 'raro' } } });
  assert.deepEqual(c.zonas, ['Paragolpes']);
  assert.equal(c.fotosMin, 4);
  assert.equal(c.presupuestoDefecto, 'renuncia');
  assert.equal(c.contactoDefecto, 'whatsapp');
  assert.equal(cfgRecepcion({ config: { recepcion: { fotosMin: 99 } } }).fotosMin, 30);
});

test('recordatorios y canales: apagado por defecto y canales filtrados', () => {
  const a = ajustesCanales({ config: {} });
  assert.equal(a.recordatorio.activo, false);
  assert.equal(a.recordatorio.diasAntes, 1);
  assert.deepEqual(a.canales, ['whatsapp', 'web', 'telefono']);
  const b = ajustesCanales({ config: { citas: { recordatorio: true, recordatorioCanal: 'correo', canales: ['connect', 'fax'] } } });
  assert.equal(b.recordatorio.activo, true);
  assert.equal(b.recordatorio.canal, 'correo');
  assert.deepEqual(b.canales, ['connect']);
});

test('ajustes: las cuatro tarjetas ya no están en «Próximamente»', () => {
  const por = id => CATALOGO.find(s => s.id === id);
  for (const id of ['fases', 'trabajos', 'recordatorios', 'recepcion']) assert.notEqual(por(id).estado, 'proximamente', id);
  assert.equal(por('trabajos').ir, '#/catalogo');
  for (const f of ['fases', 'recepcion_coche', 'recordatorios_citas']) assert.ok(FORMULARIOS[f], f);
  assert.equal(FORMULARIOS.recepcion_coche.clave, 'recepcion'); // comparte rama con las condiciones de la OR sin pisarlas
});

test('ajustes: solo quedan en «Próximamente» la consulta de matrículas y contabilidad (VeriFactu abre Facturación)', () => {
  assert.deepEqual(CATALOGO.filter(s => s.estado === 'proximamente').map(s => s.id).sort(), ['contabilidad', 'matriculas']);
  assert.equal(CATALOGO.find(s => s.id === 'integraciones').integraciones, true);
  assert.equal(CATALOGO.find(s => s.id === 'automaticos').auto, true);
  const ids = CATALOGO.map(s => s.id); assert.equal(new Set(ids).size, ids.length, 'sin ids repetidos');
});

test('ajustes: OT y citas de la app reales (interruptor) y visible para las pantallas', async () => {
  assert.ok(FORMULARIOS.ots_app && FORMULARIOS.ots_app.clave === 'taller');
  const { tenantPublico } = await import('../server/tenants.js');
  assert.equal(tenantPublico({ config: { taller: { otsReales: true } } }).taller.otsReales, true);
  assert.equal(tenantPublico({ config: {} }).taller.otsReales, false);
});
