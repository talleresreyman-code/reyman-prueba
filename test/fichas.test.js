// 24/11/2026 · Fichas de cliente y coche desde la app: alta con código 9xxxxx y la importación de GemiCar respeta lo cambiado en la app.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, pool } from '../server/db.js';
import { crearCliente } from '../server/modules/taller/fichas.js';
import { importarMaestro } from '../server/modules/taller/importador.js';
import { LISTADOS, consulta } from '../server/modules/datos/routes.js';

after(() => pool.end());

test('fichas: alta de cliente y la importación de GemiCar no deshace lo cambiado en la app', async () => {
  await migrate(() => {});
  const t = await one("INSERT INTO tenants(slug, nombre, config) VALUES ('prueba-fichas', 'Prueba fichas', '{}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *");
  const c = await pool.connect();
  let nuevo;
  try { await c.query('BEGIN'); nuevo = await crearCliente(c, t.id, { nombre: 'pepe pérez', movil: '600 111 222', nif: '12345678z', email: 'PEPE@X.ES' }); await c.query('COMMIT'); }
  finally { c.release(); }
  assert.match(nuevo.codigo, /^\d+$/);
  assert.equal(nuevo.nombre, 'PEPE PÉREZ');
  assert.equal(nuevo.movil, '+34600111222');
  assert.equal(nuevo.nif, '12345678Z');
  assert.equal(nuevo.email, 'pepe@x.es');

  const fila = (mod, movil) => ({ idCliente: '777', CodigoCliente: '4321', NombreCliente: 'ANA LOPEZ', CIF: '', Telefono: movil, Telefono2: '', EmailCliente: '', DireccionCliente: 'CALLE 1',
    PoblacionCliente: '', CPostalCliente: '', ProvinciaCliente: '', PaisCliente: '', TipoPersona: '0', idFormaPago: '', Iban: '', AgruparAlbaranes: '0', CLIENTEBLOQUEADO: '0', Observaciones: '', FechaAlta: '2020-01-01 10:00:00', FechaModificacion: mod });
  assert.equal((await importarMaestro(t.id, 'clientes', [fila('2026-11-01 10:00:00', '611000000')])).ok, true);
  const g = await one("SELECT * FROM clientes WHERE tenant_id=$1 AND origen='gemicar' AND origen_id='777'", [t.id]);
  // cambio en la app (como hace PUT /api/fichas/clientes/:id)
  await one(`UPDATE clientes SET movil='+34622000000', gemicar = gemicar || '{"app_campos":["movil"],"app_editado":"2026-11-24 09:00:00"}'::jsonb WHERE id=$1 RETURNING id`, [g.id]);
  // GemiCar vuelve a mandar la ficha sin cambios (copia de la noche): el móvil de la app se queda
  await importarMaestro(t.id, 'clientes', [fila('2026-11-01 10:00:00', '611000000')]);
  assert.equal((await one('SELECT movil, direccion FROM clientes WHERE id=$1', [g.id])).movil, '+34622000000');
  // contador de clientes nuevos: sigue al último de GemiCar (4321) y respeta «Siguiente nº de cliente» de Ajustes
  const alta = async (b, cfg) => { if (cfg) await one("UPDATE tenants SET config = config || $2::jsonb WHERE id=$1 RETURNING id", [t.id, JSON.stringify(cfg)]);
    const cx = await pool.connect(); try { await cx.query('BEGIN'); const r = await crearCliente(cx, t.id, b); await cx.query('COMMIT'); return r; } finally { cx.release(); } };
  assert.equal((await alta({ nombre: 'UNO' })).codigo, '4322');
  assert.equal((await alta({ nombre: 'DOS' }, { numeracion: { clienteSiguiente: 5000 } })).codigo, '5000');
  assert.equal((await alta({ nombre: 'TRES' })).codigo, '5001');
  assert.equal((await alta({ nombre: 'CUATRO', codigo: '7777' })).codigo, '7777');
  await assert.rejects(alta({ nombre: 'CINCO', codigo: '7777' }), /ya lo tiene otro cliente/);
  // Datos → Clientes ordenado por el título de una columna (los números como números)
  const L = LISTADOS.find(x => x.id === 'clientes');
  const ver = async x => { const q0 = consulta(L, x, 300); q0.par[0] = t.id; return (await pool.query(q0.sql, q0.par)).rows; };
  const asc = (await ver({ orden: 'codigo', dir: 'asc' })).map(r => r.codigo);
  assert.ok(asc.indexOf('4322') < asc.indexOf('5000') && asc.indexOf('5000') < asc.indexOf('7777'));
  assert.equal((await ver({ orden: 'codigo', dir: 'desc' }))[0].codigo, '7777');
  assert.ok((await ver({ orden: 'nombre' }))[0]._id, 'lleva el id para abrir la ficha');
  assert.ok((await ver({ orden: 'no_existe; DROP' })).length > 0, 'una columna que no existe usa el orden de siempre');
  // GemiCar la cambia después: manda GemiCar
  await importarMaestro(t.id, 'clientes', [fila('2026-11-25 10:00:00', '633000000')]);
  assert.equal((await one('SELECT movil FROM clientes WHERE id=$1', [g.id])).movil, '+34633000000');
});
