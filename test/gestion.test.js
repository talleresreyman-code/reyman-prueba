// Pruebas del módulo Gestión (App de prueba): carga desde GemiCar, consultas, presupuestos y permisos.
// DATABASE_URL debe apuntar a una base vacía de pruebas (se borra entera).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.COOKIE_SECURE = 'false';
process.env.MEDIOS_DIR = (await import('node:os')).tmpdir() + '/reyman-medios-gtest-' + process.pid;
process.env.ACTUALIZADOR_DIR = (await import('node:os')).tmpdir() + '/reyman-act-gtest-' + process.pid;
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { sha256 } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { CONFIG_BASE } = await import('../server/taller-base.js');
const { calcularTotales } = await import('../web/gestion-calculo.js');

let app, KEY, KEY2, KEY_N8N;
const cookies = {};
async function nuevoTaller(slug, dominio) {
  const t = await one('INSERT INTO tenants(slug,nombre,config) VALUES ($1,$2,$3) RETURNING *', [slug, 'Taller ' + slug, { ...CONFIG_BASE, seguridad: { dobleFactor: false } }]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4)', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dominio, t.id]);
  const k = 'rey_' + crypto.randomBytes(12).toString('hex');
  await q('INSERT INTO api_keys(tenant_id,nombre,key_hash) VALUES ($1,$2,$3)', [t.id, 'importador', sha256(k)]);
  const n8n = 'rey_' + crypto.randomBytes(12).toString('hex');
  await q('INSERT INTO api_keys(tenant_id,nombre,key_hash) VALUES ($1,$2,$3)', [t.id, 'n8n', sha256(n8n)]);
  return { t, k, n8n };
}
async function usuario(t, u, rol) {
  const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
  await q('INSERT INTO users(tenant_id,usuario,nombre,role_id,config) VALUES ($1,$2,$3,$4,$5)', [t.id, u, u.toUpperCase(), r.id, { prueba: true }]);
}
const req = (method, url, { body, user, key, host = 'g.test' } = {}) => app.inject({
  method, url, payload: body, headers: Object.assign({ host }, user ? { cookie: cookies[user] } : {}, key ? { 'x-api-key': key } : {})
}).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
async function login(user, host = 'g.test') {
  const r = await app.inject({ method: 'POST', url: '/api/crear-pin', payload: { usuario: user, pin: '1234' }, headers: { host } });
  assert.equal(r.statusCode, 200, r.body);
  cookies[user] = [].concat(r.headers['set-cookie'])[0].split(';')[0];
}
const subir = (tabla, filas, tipo, key = KEY) => req('POST', '/api/ingest/gestion/' + tabla + (tipo ? '?tipo=' + tipo : ''), { key, body: { filas } });

// Datos como los manda importar_gemicar_prueba.ps1 (nombres de columna de sus consultas)
const DOC = (o) => Object.assign({ serie: '26', estado: 0, aceptado: 0, rectificativa: 0, nombre_cliente: 'GARCIA LOPEZ, ANA', nif: '12345678Z', direccion: 'C/ MAYOR 1', matricula: '1234 BCD', vehiculo: 'SEAT IBIZA', km: 120000,
  dto_especial: 0, recargo_eq: 0, forma_pago: 'Contado', observaciones: null, cliente: 501, ot: 9001,
  iva1: 21, base1: 100, cuota1: 21, rec1: 0, crec1: 0, iva2: 21, base2: 0, cuota2: 0, rec2: 0, crec2: 0, iva3: 21, base3: 0, cuota3: 0, rec3: 0, crec3: 0, base: 100, cuota_iva: 21, cuota_recargo: 0, total: 121 }, o);

before(async () => {
  await q('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(() => {});
  const a = await nuevoTaller('g', 'g.test'); KEY = a.k; KEY_N8N = a.n8n;
  const b = await nuevoTaller('h', 'h.test'); KEY2 = b.k;
  await usuario(a.t, 'jefe', 'admin'); await usuario(a.t, 'ofi', 'oficina'); await usuario(a.t, 'meca', 'mecanico'); await usuario(b.t, 'otro', 'admin');
  app = await crearApp({ logger: false });
  await login('jefe'); await login('ofi'); await login('meca'); await login('otro', 'h.test');
});
after(async () => { await app.close(); await pool.end(); });

test('cálculo de totales igual que GemiCar (grupos de IVA, dto. especial, recargo)', () => {
  const t = calcularTotales([
    { unidades: 2, precio: 50, dto: 10, iva: 21 },     // 90
    { unidades: 1, precio: 56.5, dto: 0, iva: 21 },    // 56,5
    { unidades: 3, precio: 10, dto: 0, iva: 10 }       // 30
  ], { dtoEspecial: 5 });
  assert.equal(t.desglose.length, 2);
  assert.deepEqual(t.desglose.map(g => g.iva), [21, 10]);
  assert.equal(t.desglose[0].base, 139.18);           // 146,5 − 5 %
  assert.equal(t.desglose[0].cuota, 29.23);
  assert.equal(t.desglose[1].base, 28.5);
  assert.equal(t.desglose[1].cuota, 2.85);
  assert.equal(t.total, 199.76);
  const re = calcularTotales([{ unidades: 1, precio: 100, iva: 21 }], { recargoEq: true });
  assert.equal(re.cuotaRecargo, 5.2);
  assert.equal(re.total, 126.2);
  const gc = calcularTotales([{ unidades: 1, precio: 100, iva: 10 }], { recargoEq: true, recargos: { 10: 1 } });
  assert.equal(gc.cuotaRecargo, 1, 'con la tabla Iva de GemiCar usa su recargo');
});

test('carga desde GemiCar: tablas, enlaces y repetición sin duplicar', async () => {
  assert.equal((await req('POST', '/api/ingest/gestion/clientes', { body: { filas: [] } })).code, 401, 'sin clave no entra');
  assert.equal((await subir('inventada', [])).code, 400);
  assert.equal((await subir('lineas', [], 'X')).code, 400, 'tipo obligatorio y válido');
  await subir('catalogo', [{ clave: '3', iva: 21, recargo: 5.2 }, { clave: '1', iva: 10, recargo: 1 }], 'iva');
  await subir('catalogo', [{ clave: 'MO', nombre: 'Mano de Obra', mo: 1 }, { clave: 'RE', nombre: 'Repuestos', re: 1 }], 'tipo_articulo');
  let r = await subir('clientes', [
    { id: 501, codigo: 501, nombre: 'GARCIA LOPEZ, ANA ', nif: '12345678z', movil: '600111222', email: 'ANA@CORREO.ES', tipo_iva: 0, bloqueado: 0, alta: '2019-05-02T10:00:00' },
    { id: 502, codigo: 502, nombre: 'TALLERES VECINOS SL', nif: 'B11111111', movil: '600333444', tipo_iva: 2, bloqueado: 0 }
  ]);
  assert.equal(r.j.guardadas, 2, JSON.stringify(r.j));
  r = await subir('vehiculos', [{ id: 801, matricula: '1234 bcd', bastidor: 'vssz', marca: 'SEAT', modelo: 'IBIZA', fecha_itv: '2025-03-01' }, { id: 802, matricula: '9999-XYZ', marca: 'FORD', modelo: 'FOCUS' }]);
  assert.equal(r.j.guardadas, 2);
  r = await subir('propietarios', [{ id: 1, vehiculo: 801, cliente: 502, baja: 1 }, { id: 2, vehiculo: 801, cliente: 501, baja: 0 }, { id: 3, vehiculo: 802, cliente: 999, baja: 0 }]);
  assert.equal(r.j.guardadas, 2); assert.equal(r.j.sinEnlace, 1, 'cliente que no existe: no se enlaza');
  r = await subir('ot', [{ id: 9001, serie: 'A', numero: 261400, cliente: 501, vehiculo: 801, fecha_entrada: '2026-10-30T08:15:00', km: 120000, averias: 'Ruido al frenar', estado: 0, situacion: 7, aseguradora: 'PARTICULAR' },
    { id: 9002, serie: 'A', numero: 250100, cliente: 501, vehiculo: 801, fecha_entrada: '2025-02-01T09:00:00', km: 100000, averias: 'Revisión', estado: 1, situacion: 24 }]);
  assert.equal(r.j.guardadas, 2);
  r = await subir('trabajos', [{ id: 1, ot: 9001, descripcion: 'Cambiar pastillas', minutos_previstos: 60, operario: 'BRYHAN' }]);
  assert.equal(r.j.guardadas, 1);
  r = await subir('articulos', [{ id: 1, codigo: '102054', descripcion: 'ACEITE MOTUL X-CLEAN 5W40', tipo_articulo: 'RE', pvp: 14.5, pme: 8, iva: 21, stock: 40, control_stock: 1 }]);
  assert.equal(r.j.guardadas, 1);
  r = await subir('documentos', [DOC({ id: 70, serie: 'PRE', numero: 5000 })], 'P'); assert.equal(r.j.guardadas, 1);
  r = await subir('documentos', [DOC({ id: 80, numero: 261000, presupuesto: 70, estado: 1 })], 'A'); assert.equal(r.j.guardadas, 1);
  r = await subir('documentos', [DOC({ id: 90, numero: 260900, estado: 0 })], 'F'); assert.equal(r.j.guardadas, 1);
  r = await subir('lineas', [{ id: 1, doc: 90, tipo_articulo: 'RE', codigo: 'PAST', descripcion: 'Pastillas', unidades: 1, precio: 43.5, dto: 0, iva: 21, albaran: 80 },
    { id: 2, doc: 90, tipo_articulo: 'MO', codigo: 'MO001', descripcion: 'Mano de obra', unidades: 1, precio: 56.5, dto: 0, iva: 21 }], 'F');
  assert.equal(r.j.guardadas, 2);
  r = await subir('citas', [{ id: 1, fecha: '2026-11-04T09:00:00', cliente: 501, vehiculo: 801, nombre: 'ANA', matricula: '1234BCD', confirmada: 1 }]);
  assert.equal(r.j.guardadas, 1);
  // repetir no duplica y actualiza
  r = await subir('clientes', [{ id: 501, codigo: 501, nombre: 'GARCIA LOPEZ, ANA MARIA', nif: '12345678Z', movil: '600111222' }]);
  assert.equal(r.j.guardadas, 1);
  assert.equal((await one("SELECT count(*)::int AS n FROM g_clientes")).n, 2);
  const c = await one('SELECT nombre, nif, email FROM g_clientes WHERE gemicar_id=501');
  assert.equal(c.nombre, 'GARCIA LOPEZ, ANA MARIA');
  const v = await one('SELECT matricula, bastidor FROM g_vehiculos WHERE gemicar_id=801');
  assert.equal(v.matricula, '1234BCD'); assert.equal(v.bastidor, 'VSSZ');
  const o = await one("SELECT fecha_entrada, abierta, situacion FROM g_ot WHERE gemicar_id=9001");
  assert.equal(o.abierta, true); assert.equal(o.situacion, '7');
  assert.equal(new Date(o.fecha_entrada).toISOString(), '2026-10-30T07:15:00.000Z', 'hora de Madrid');
  const a = await one("SELECT p.gemicar_id AS pre FROM g_documentos a JOIN g_documentos p ON p.id=a.presupuesto_id WHERE a.tipo='A'");
  assert.equal(a.pre, 70);
  const f = await one("SELECT desglose FROM g_documentos WHERE tipo='F'");
  assert.deepEqual(f.desglose.map(g => Number(g.base)), [100], 'solo los grupos de IVA con base');
});

test('buscar y fichas', async () => {
  let r = await req('GET', '/api/gestion/buscar?q=1234 bcd', { user: 'ofi' });
  assert.equal(r.j.vehiculos.length, 1); assert.equal(r.j.vehiculos[0].cliente, 'GARCIA LOPEZ, ANA MARIA', 'propietario actual');
  r = await req('GET', '/api/gestion/buscar?q=garcia', { user: 'ofi' }); assert.equal(r.j.clientes.length, 1);
  r = await req('GET', '/api/gestion/buscar?q=600333444', { user: 'ofi' }); assert.equal(r.j.clientes[0].nombre, 'TALLERES VECINOS SL');
  r = await req('GET', '/api/gestion/buscar?q=12345678z', { user: 'ofi' }); assert.equal(r.j.clientes.length, 1, 'NIF sin importar mayúsculas');
  r = await req('GET', '/api/gestion/buscar?q=261400', { user: 'ofi' }); assert.equal(r.j.ot.length, 1); assert.equal(r.j.ot[0].ref, 'A-261400');
  r = await req('GET', '/api/gestion/buscar?q=260900', { user: 'ofi' }); assert.equal(r.j.documentos[0].tipo, 'F');
  const vid = (await one('SELECT id FROM g_vehiculos WHERE gemicar_id=801')).id;
  r = await req('GET', '/api/gestion/vehiculos/' + vid, { user: 'ofi' });
  assert.equal(r.j.propietarios.length, 2); assert.equal(r.j.propietarios[0].baja, false, 'actual primero');
  assert.equal(r.j.ot.length, 2); assert.equal(Number(r.j.ot.find(x => x.numero === 261400).facturado), 100);
  const cid = (await one('SELECT id FROM g_clientes WHERE gemicar_id=501')).id;
  r = await req('GET', '/api/gestion/clientes/' + cid, { user: 'ofi' });
  assert.equal(r.j.vehiculos.length, 1); assert.equal(r.j.documentos.length, 3); assert.equal(Number(r.j.facturado.total), 100);
  const oid = (await one('SELECT id FROM g_ot WHERE gemicar_id=9001')).id;
  r = await req('GET', '/api/gestion/ot/' + oid, { user: 'ofi' });
  assert.equal(r.j.trabajos.length, 1); assert.equal(r.j.documentos.length, 3);
  const fid = (await one("SELECT id FROM g_documentos WHERE tipo='F'")).id;
  r = await req('GET', '/api/gestion/documentos/' + fid, { user: 'ofi' });
  assert.equal(r.j.lineas.length, 2); assert.equal(r.j.editable, false, 'las facturas de GemiCar no se tocan');
  r = await req('GET', '/api/gestion/articulos?q=motul', { user: 'ofi' }); assert.equal(r.j.articulos.length, 1);
  r = await req('GET', '/api/gestion/ot', { user: 'ofi' }); assert.equal(r.j.ot.length, 1, 'solo abiertas');
  r = await req('GET', '/api/gestion/estado', { user: 'jefe' }); assert.equal(r.j.cuentas.facturas, 1); assert.ok(r.j.ultimas.length >= 10);
});

test('permisos y talleres separados', async () => {
  assert.equal((await req('GET', '/api/gestion/buscar?q=garcia', { user: 'meca' })).code, 403, 'mecánico no ve clientes');
  const mods = (await req('GET', '/api/yo', { user: 'meca' })).j.modulos.map(m => m.id);
  assert.ok(!mods.includes('gestion'));
  assert.ok((await req('GET', '/api/yo', { user: 'ofi' })).j.modulos.some(m => m.id === 'gestion'));
  const r = await req('GET', '/api/gestion/buscar?q=garcia', { user: 'otro', host: 'h.test' });
  assert.equal(r.j.clientes.length, 0, 'el otro taller no ve nada');
  const cid = (await one('SELECT id FROM g_clientes WHERE gemicar_id=501')).id;
  assert.equal((await req('GET', '/api/gestion/clientes/' + cid, { user: 'otro', host: 'h.test' })).code, 404);
  await subir('clientes', [{ id: 501, nombre: 'OTRO TALLER' }], null, KEY2);
  assert.equal((await one("SELECT c.nombre FROM g_clientes c JOIN tenants t ON t.id=c.tenant_id WHERE t.slug='g' AND c.gemicar_id=501")).nombre, 'GARCIA LOPEZ, ANA MARIA', 'misma id de GemiCar en otro taller no pisa');
});

test('OT, presupuesto y albarán desde la app; la carga no pisa lo cambiado', async () => {
  const vid = (await one('SELECT id FROM g_vehiculos WHERE gemicar_id=801')).id;
  let r = await req('POST', '/api/gestion/ot', { user: 'ofi', body: { vehiculo_id: vid, km: '125000', averias: 'Cambio de aceite', situacion: '7' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.numero, 1);
  const otApp = r.j.id;
  const ot = (await req('GET', '/api/gestion/ot/' + otApp, { user: 'ofi' })).j;
  assert.equal(ot.ot.ref, 'APP-1'); assert.equal(ot.cliente.nombre, 'GARCIA LOPEZ, ANA MARIA', 'cliente actual del vehículo');
  // presupuesto: el servidor calcula
  r = await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { ot_id: otApp, dto_especial: 5, lineas: [
    { tipo_articulo: 'RE', codigo: '102054', descripcion: 'Aceite', unidades: 5, precio: 14.5, iva: 21 },
    { tipo_articulo: 'MO', codigo: 'MO001', descripcion: 'Mano de obra', unidades: 0.5, precio: 56.5, iva: 21 }] } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.equal(r.j.totales.base, 95.71); assert.equal(r.j.totales.total, 115.81);
  const pid = r.j.id;
  let d = (await req('GET', '/api/gestion/documentos/' + pid, { user: 'ofi' })).j;
  assert.equal(d.documento.ref, 'APP-1'); assert.equal(d.documento.matricula, '1234BCD'); assert.equal(d.editable, true);
  assert.equal(Number(d.documento.total), 115.81);
  // cambiar líneas
  r = await req('PUT', '/api/gestion/documentos/' + pid, { user: 'ofi', body: { dto_especial: 0, lineas: [{ descripcion: 'Aceite', unidades: 5, precio: 14.5, iva: 21 }] } });
  assert.equal(r.j.totales.total, 87.73);
  // cliente con recargo de equivalencia → recargo con la tabla Iva cargada
  const cli2 = (await one('SELECT id FROM g_clientes WHERE gemicar_id=502')).id;
  r = await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { cliente_id: cli2, lineas: [{ descripcion: 'Pieza', unidades: 1, precio: 100, iva: 21 }] } });
  assert.equal(r.j.totales.cuotaRecargo, 5.2); assert.equal(r.j.totales.total, 126.2);
  assert.equal((await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { tipo: 'F', cliente_id: cli2, lineas: [{ descripcion: 'x', unidades: 1, precio: 1 }] } })).code, 400, 'no se crean facturas');
  assert.equal((await req('POST', '/api/gestion/documentos', { user: 'meca', body: { cliente_id: cli2, lineas: [{ descripcion: 'x', unidades: 1, precio: 1 }] } })).code, 403);
  // a albarán
  r = await req('POST', '/api/gestion/documentos/' + pid + '/albaran', { user: 'ofi' });
  assert.equal(r.j.ok, true);
  d = (await req('GET', '/api/gestion/documentos/' + pid, { user: 'ofi' })).j;
  assert.equal(d.editable, false); assert.equal(d.albaranes.length, 1); assert.equal(Number(d.albaranes[0].total), 87.73);
  assert.equal((await req('POST', '/api/gestion/documentos/' + pid + '/albaran', { user: 'ofi' })).code, 409, 'no dos veces');
  assert.equal((await req('PUT', '/api/gestion/documentos/' + pid, { user: 'ofi', body: { lineas: [{ descripcion: 'x', unidades: 1, precio: 1 }] } })).code, 409);
  const fid = (await one("SELECT id FROM g_documentos WHERE tipo='F'")).id;
  assert.equal((await req('PUT', '/api/gestion/documentos/' + fid, { user: 'ofi', body: { lineas: [{ descripcion: 'x', unidades: 1, precio: 1 }] } })).code, 409, 'documentos de GemiCar no');
  // situación cambiada en la app: la siguiente carga de GemiCar no la pisa
  const oid = (await one('SELECT id FROM g_ot WHERE gemicar_id=9001')).id;
  assert.equal((await req('PATCH', '/api/gestion/ot/' + oid, { user: 'ofi', body: { situacion: '999' } })).code, 400);
  assert.equal((await req('PATCH', '/api/gestion/ot/' + oid, { user: 'ofi', body: { situacion: '15' } })).j.ok, true);
  await subir('ot', [{ id: 9001, serie: 'A', numero: 261400, cliente: 501, vehiculo: 801, fecha_entrada: '2026-10-30T08:15:00', km: 120500, averias: 'Ruido al frenar', estado: 0, situacion: 7 }]);
  const o = await one('SELECT situacion, km FROM g_ot WHERE id=$1', [oid]);
  assert.equal(o.situacion, '15'); assert.equal(o.km, 120500, 'el resto sí se actualiza');
});

test('altas de cliente y vehículo, cambio de propietario', async () => {
  let r = await req('POST', '/api/gestion/clientes', { user: 'ofi', body: { nombre: 'NUEVO CLIENTE', movil: '611222333', email: 'mal' } });
  assert.equal(r.code, 400);
  r = await req('POST', '/api/gestion/clientes', { user: 'ofi', body: { nombre: 'NUEVO CLIENTE', movil: '611222333', email: 'nuevo@correo.es' } });
  const cid = r.j.id;
  r = await req('POST', '/api/gestion/vehiculos', { user: 'ofi', body: { matricula: '5555 kkk', marca: 'KIA', cliente_id: cid } });
  assert.equal(r.j.ok, true);
  assert.equal((await req('POST', '/api/gestion/vehiculos', { user: 'ofi', body: { matricula: '5555KKK' } })).code, 409, 'matrícula repetida');
  const vid = (await one('SELECT id FROM g_vehiculos WHERE gemicar_id=801')).id;
  r = await req('POST', '/api/gestion/vehiculos/' + vid + '/propietario', { user: 'ofi', body: { cliente_id: cid } });
  assert.equal(r.j.ok, true);
  const v = (await req('GET', '/api/gestion/vehiculos/' + vid, { user: 'ofi' })).j;
  assert.equal(v.propietarios[0].nombre, 'NUEVO CLIENTE'); assert.equal(v.propietarios.filter(p => !p.baja).length, 1);
  r = await req('PATCH', '/api/gestion/clientes/' + cid, { user: 'ofi', body: { movil: '699000111' } });
  assert.equal(r.j.ok, true);
  assert.equal((await one('SELECT movil, nombre FROM g_clientes WHERE id=$1', [cid])).movil, '699000111');
});

test('revisión: números como decimal o texto, claves, borrados, carreras y límites', async () => {
  // SQL Server puede mandar enteros como 125000.00 o códigos como texto
  let r = await subir('clientes', [{ id: 600, codigo: '600.00', nombre: 'DECIMAL SA', tipo_iva: 0.0, bloqueado: 0 }, { id: 601, codigo: 'C001', nombre: 'CODIGO TEXTO' }]);
  assert.equal(r.j.guardadas, 2, JSON.stringify(r.j));
  assert.equal((await one('SELECT codigo FROM g_clientes WHERE gemicar_id=600')).codigo, 600);
  assert.equal((await one('SELECT codigo FROM g_clientes WHERE gemicar_id=601')).codigo, null);
  r = await subir('ot', [{ id: 9100, serie: 'A', numero: 261500.0, cliente: 600, vehiculo: 801, fecha_entrada: '2026-11-02T08:00:00', km: '125000.00', deposito: 3.0, estado: 0, situacion: 7.0 }]);
  assert.equal(r.j.guardadas, 1, JSON.stringify(r.j));
  assert.deepEqual(await one('SELECT numero, km, situacion FROM g_ot WHERE gemicar_id=9100'), { numero: 261500, km: 125000, situacion: '7' });
  r = await subir('catalogo', [{ clave: '1', nombre: 'A' }, { clave: '1', nombre: 'B' }], 'operario');
  assert.equal(r.code, 200, 'claves repetidas en el mismo envío no rompen la carga');
  // otra clave del taller (n8n) no puede cargar
  assert.equal((await subir('clientes', [{ id: 700, nombre: 'X' }], null, KEY_N8N)).code, 403);
  // GemiCar cierra una OT que se cambió en la app: se cierra también aquí
  const oid = (await one('SELECT id FROM g_ot WHERE gemicar_id=9100')).id;
  await req('PATCH', '/api/gestion/ot/' + oid, { user: 'ofi', body: { situacion: '15' } });
  await subir('ot', [{ id: 9100, serie: 'A', numero: 261500, cliente: 600, vehiculo: 801, estado: 1, situacion: 24 }]);
  assert.deepEqual(await one('SELECT abierta, situacion FROM g_ot WHERE id=$1', [oid]), { abierta: false, situacion: '24' });
  // borrados en GemiCar
  await subir('lineas', [{ id: 3, doc: 90, descripcion: 'Sobra', unidades: 1, precio: 1, iva: 21 }], 'F');
  assert.equal((await req('POST', '/api/ingest/gestion/lineas/vigentes?tipo=F', { key: KEY, body: { ids: [] } })).code, 400, 'lista vacía no borra');
  r = await req('POST', '/api/ingest/gestion/lineas/vigentes?tipo=F', { key: KEY, body: { ids: [1, 2] } });
  assert.equal(r.j.borrados, 1);
  assert.equal((await one("SELECT count(*)::int AS n FROM g_documento_lineas WHERE tipo='F'")).n, 2);
  // límites
  const cid = (await one('SELECT id FROM g_clientes WHERE gemicar_id=501')).id;
  r = await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { cliente_id: cid, dto_especial: 150, lineas: [{ descripcion: 'x', unidades: 1, precio: 100, iva: 21 }] } });
  assert.equal(r.j.totales.total, 0, 'dto. especial máximo 100 %');
  const d = await one('SELECT dto_especial, total FROM g_documentos WHERE id=$1', [r.j.id]);
  assert.equal(Number(d.dto_especial), 100); assert.equal(Number(d.total), 0);
  assert.equal((await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { cliente_id: cid, lineas: [{ descripcion: 'x', unidades: 1, precio: 1, iva: 2100 }] } })).code, 400);
  assert.equal((await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { cliente_id: cid, lineas: [{ descripcion: 'x', unidades: 1e9, precio: 1, iva: 21 }] } })).code, 400);
  const vid = (await one('SELECT id FROM g_vehiculos WHERE gemicar_id=801')).id;
  assert.equal((await req('POST', '/api/gestion/ot', { user: 'ofi', body: { vehiculo_id: vid, km: '99999999999' } })).code, 400);
  assert.equal((await req('POST', '/api/gestion/ot', { user: 'ofi', body: { vehiculo_id: vid, fecha_prevista: 'mañana' } })).code, 400);
  // dos pulsaciones a la vez en «Pasar a albarán»: solo un albarán
  const p = await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { cliente_id: cid, lineas: [{ descripcion: 'x', unidades: 1, precio: 10, iva: 21 }] } });
  const dos = await Promise.all([1, 2].map(() => req('POST', '/api/gestion/documentos/' + p.j.id + '/albaran', { user: 'ofi' })));
  assert.deepEqual(dos.map(x => x.code).sort(), [200, 409]);
  assert.equal((await one('SELECT count(*)::int AS n FROM g_documentos WHERE presupuesto_id=$1', [p.j.id])).n, 1);
  assert.equal((await req('POST', '/api/gestion/documentos/' + p.j.id + '/aceptar', { user: 'ofi' })).code, 409, 'no se quita el aceptado a uno ya pasado');
  // PUT con un cliente de otro taller: 400, no se guarda sin cliente
  const otro = await nuevoTaller('z', 'z.test');
  const cz = await one("INSERT INTO g_clientes(tenant_id, nombre) VALUES ($1,'AJENO') RETURNING id", [otro.t.id]);
  const p2 = await req('POST', '/api/gestion/documentos', { user: 'ofi', body: { cliente_id: cid, lineas: [{ descripcion: 'x', unidades: 1, precio: 10, iva: 21 }] } });
  assert.equal((await req('PUT', '/api/gestion/documentos/' + p2.j.id, { user: 'ofi', body: { cliente_id: cz.id, lineas: [{ descripcion: 'x', unidades: 1, precio: 10, iva: 21 }] } })).code, 400);
});
