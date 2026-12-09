// Pruebas de la API contra una base de datos de pruebas (DATABASE_URL debe apuntar a una base vacía)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.COOKIE_SECURE = 'false';
process.env.MEDIOS_DIR = (await import('node:os')).tmpdir() + '/reyman-medios-test-' + process.pid;
process.env.URL_PUBLICA = 'https://a.test';
process.env.ACTUALIZADOR_DIR = (await import('node:os')).tmpdir() + '/reyman-act-test-' + process.pid;
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, all, pool } = await import('../server/db.js');
const { sha256 } = await import('../server/auth.js');
const { ROLES_BASE, tiene } = await import('../server/permisos.js');
const { CONFIG_BASE } = await import('../server/taller-base.js');

let app, KEY, KEY2;
const cookies = {};

async function nuevoTaller(slug, dominio) {
  const t = await one('INSERT INTO tenants(slug,nombre,config) VALUES ($1,$2,$3) RETURNING *', [slug, 'Taller ' + slug, CONFIG_BASE]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4)', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dominio, t.id]);
  const k = 'rey_' + crypto.randomBytes(12).toString('hex');
  await q('INSERT INTO api_keys(tenant_id,nombre,key_hash) VALUES ($1,$2,$3)', [t.id, 'test', sha256(k)]);
  return { t, k };
}
async function usuario(t, u, rol, cfg = {}) {
  const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
  await q('INSERT INTO users(tenant_id,usuario,nombre,role_id,config) VALUES ($1,$2,$3,$4,$5)', [t.id, u, u.toUpperCase(), r.id, cfg]);
}
const req = (method, url, { body, user, key, host = 'a.test', ct } = {}) => app.inject({
  method, url, payload: body, headers: Object.assign({ host }, user ? { cookie: cookies[user] } : {}, key ? { 'x-api-key': key } : {}, ct ? { 'content-type': ct } : {})
}).then(r => ({ code: r.statusCode, j: (() => { try { return JSON.parse(r.body || '{}'); } catch (e) { return {}; } })(), body: r.body, r }));
async function login(user, pin = '1234', host = 'a.test') {
  // código de alta (fuera de la tablet del taller hace falta para el primer PIN)
  const tid = (await one('SELECT tenant_id FROM tenant_domains WHERE domain=$1', [host])).tenant_id;
  const uid = (await one('SELECT id FROM users WHERE tenant_id=$1 AND usuario=$2', [tid, user])).id;
  const { codigoAlta } = await import('../server/modules/core/routes.js');
  const alta = await codigoAlta(uid);
  const r = await req('POST', '/api/crear-pin', { body: { usuario: user, pin, codigo: alta.codigo }, host });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  cookies[user] = [].concat(r.r.headers['set-cookie'])[0].split(';')[0];
  // administración y oficina: activar la verificación en dos pasos con la app de autenticación
  if (r.j.mfa === 'configurar') {
    const c = await req('POST', '/api/2fa/configurar/app', { user, host });
    secretos[user] = c.j.secreto.replace(/ /g, '');
    const { codigoTotp, pasoActual } = await import('../server/modules/seguridad/routes.js');
    const ok = await req('POST', '/api/2fa/configurar/confirmar', { user, host, body: { metodo: 'totp', codigo: codigoTotp(secretos[user], pasoActual()) } });
    assert.equal(ok.j.ok, true, JSON.stringify(ok.j));
    recuperacion[user] = ok.j.recuperacion;
  }
}
const secretos = {}, recuperacion = {};

before(async () => {
  await q('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(() => {});
  const a = await nuevoTaller('a', 'a.test'); KEY = a.k;
  const b = await nuevoTaller('b', 'b.test'); KEY2 = b.k;
  await usuario(a.t, 'jefe', 'admin');
  await usuario(a.t, 'ofi', 'oficina', { solo_horario: true });
  await usuario(a.t, 'meca', 'mecanico', { situaciones: ['8'] });
  await usuario(b.t, 'otro', 'admin');
  app = await crearApp({ logger: false });
  // la carga del taller se calcula como si fueran las 10:00 (de noche ya no queda turno hoy y las tareas pasan a otro día)
  const carga = await import('../server/modules/plan/carga.js');
  carga._fijarMinutoPruebas(600);
  // en fin de semana, la carga se calcula como el viernes anterior (la semana de lunes a viernes ya habría pasado)
  { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' })), w = d.getDay();
    if (w === 0 || w === 6) { d.setDate(d.getDate() - (w === 6 ? 1 : 2)); carga._fijarDiaPruebas(d.toLocaleDateString('en-CA')); } }
  await login('jefe'); await login('ofi'); await login('meca'); await login('otro', '1234', 'b.test');
});
after(async () => { await app.close(); await pool.end(); });

test('permisos con comodines', () => {
  assert.ok(tiene(['*'], 'avisos.ver'));
  assert.ok(tiene(['avisos.*'], 'avisos.acciones'));
  assert.ok(!tiene(['avisos.ver'], 'avisos.acciones'));
  assert.ok(!tiene(['taller.mis_coches'], 'avisos.ver'));
});

test('PIN incorrecto bloquea tras 5 intentos', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await req('POST', '/api/entrar', { body: { usuario: 'jefe', pin: '9999' } })).code, 401);
  assert.equal((await req('POST', '/api/entrar', { body: { usuario: 'jefe', pin: '1234' } })).code, 429);
  await q("UPDATE users SET bloqueo_hasta=NULL WHERE usuario='jefe'");
  assert.equal((await req('POST', '/api/entrar', { body: { usuario: 'jefe', pin: '1234' } })).j.ok, true);
});

test('límite de intentos por conexión y cabeceras de seguridad', async () => {
  const desde = (ip, usuario, pin) => app.inject({ method: 'POST', url: '/api/entrar', payload: { usuario, pin }, headers: { host: 'a.test', 'x-forwarded-for': ip } });
  // conexión desconocida: 6 fallos (con usuarios distintos, así no salta el bloqueo por usuario) y queda bloqueada
  const prueba = ['jefe', 'ofi', 'meca', 'jefe', 'ofi', 'nadie'];
  for (const u of prueba) assert.ok([401, 404].includes((await desde('203.0.113.9', u, '9999')).statusCode));
  let r = await desde('203.0.113.9', 'meca', '1234');
  assert.equal(r.statusCode, 429, 'bloqueada aunque el PIN sea bueno');
  const av = await one("SELECT * FROM avisos WHERE ref LIKE 'ipblq:203.0.113.9:%'");
  assert.ok(av && /desconocida/.test(av.detalle));
  await q("DELETE FROM avisos WHERE ref LIKE 'ipblq:%'");
  // otra conexión sigue entrando
  r = await desde('198.51.100.7', 'meca', '1234');
  assert.equal(JSON.parse(r.body).ok, true);
  // y desde ella, que ya es conocida, unos cuantos fallos no la bloquean
  for (let i = 0; i < 8; i++) await desde('198.51.100.7', ['jefe', 'ofi', 'nadie', 'otro'][i % 4], '9999');
  await q("UPDATE users SET bloqueo_hasta=NULL, pin_fallos=0 WHERE usuario IN ('jefe','ofi','meca')");
  assert.equal(JSON.parse((await desde('198.51.100.7', 'meca', '1234')).body).ok, true);
  // cabeceras
  const h = (await app.inject({ method: 'GET', url: '/', headers: { host: 'a.test', 'x-forwarded-proto': 'https' } })).headers;
  assert.equal(h['x-frame-options'], 'SAMEORIGIN');
  assert.equal(h['x-content-type-options'], 'nosniff');
  assert.match(h['content-security-policy'], /frame-ancestors 'self'/);
  assert.match(h['strict-transport-security'], /max-age=/);
  const api = (await app.inject({ method: 'GET', url: '/api/health', headers: { host: 'a.test' } })).headers;
  assert.equal(api['content-security-policy'], undefined);
  assert.equal(api['strict-transport-security'], undefined);
});

test('primer PIN: con código de alta fuera de la tablet', async () => {
  const t = await one("SELECT id FROM tenants WHERE slug='a'");
  await usuario(t, 'nuevo1', 'mecanico');
  // sin código, o con uno malo, no deja
  let r = await req('POST', '/api/crear-pin', { body: { usuario: 'nuevo1', pin: '4321' } });
  assert.equal(r.code, 403); assert.equal(r.j.necesitaCodigo, true);
  r = await req('POST', '/api/crear-pin', { body: { usuario: 'nuevo1', pin: '4321', codigo: '000000' } });
  assert.equal(r.code, 403);
  // administración ve el código en la lista de usuarios (sin que viaje dentro de config)
  const lista = (await req('GET', '/api/admin/usuarios', { user: 'jefe' })).j.usuarios;
  const n1 = lista.find(u => u.usuario === 'nuevo1');
  assert.match(n1.alta.codigo, /^\d{6}$/); assert.equal((n1.config || {}).altaPin, undefined);
  // otro código nuevo invalida el anterior
  const nuevo = (await req('POST', '/api/admin/usuarios/' + n1.id + '/codigo-alta', { user: 'jefe' })).j.alta.codigo;
  if (nuevo !== n1.alta.codigo) assert.equal((await req('POST', '/api/crear-pin', { body: { usuario: 'nuevo1', pin: '4321', codigo: n1.alta.codigo } })).code, 403);
  r = await req('POST', '/api/crear-pin', { body: { usuario: 'nuevo1', pin: '4321', codigo: nuevo } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.equal(((await one("SELECT config FROM users WHERE usuario='nuevo1'")).config || {}).altaPin, undefined);
  // reiniciar el PIN da un código nuevo
  const re = (await req('POST', '/api/admin/usuarios/' + n1.id + '/reiniciar-pin', { user: 'jefe' })).j;
  assert.match(re.alta.codigo, /^\d{6}$/);
  await q("UPDATE users SET activo=false WHERE usuario='nuevo1'");
});

test('cada rol ve solo sus módulos', async () => {
  const mods = async u => (await req('GET', '/api/yo', { user: u })).j.modulos.map(m => m.id).join(',');
  assert.equal(await mods('jefe'), 'avisos,tareas,citas,taller,clientes,llamadas,personal,jornada,biblioteca,compras,catalogo,facturacion,materiales,registros,tiempos,plan,caja,revisiones,indicadores,banco,diag,economia,asistente,datos,archivo,firma,admin,ayuda', 'administración ve Jornada aunque esté oculta');
  assert.equal(await mods('ofi'), 'avisos,tareas,citas,taller,clientes,llamadas,personal,biblioteca,compras,catalogo,facturacion,materiales,registros,tiempos,plan,caja,revisiones,indicadores,diag,asistente,datos,archivo,firma,ayuda');
  assert.equal(await mods('meca'), 'taller,personal,biblioteca,registros,plan,revisiones,diag,ayuda', 'los mecánicos no ven los indicadores');
  assert.equal((await req('GET', '/api/avisos', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/admin/usuarios', { user: 'ofi' })).code, 403);
});

test('ingesta de avisos: clave obligatoria, deduplicación por ref y aislamiento entre talleres', async () => {
  assert.equal((await req('POST', '/api/ingest/avisos', { body: { titulo: 'x' } })).code, 401);
  const a1 = await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Albarán sin OT', prioridad: 'urgente', categoria: 'recambios', ref: 'albot:1', acciones: [{ t: 'Stock', d: 'albot:1:S' }] } });
  const a2 = await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Albarán sin OT (recordatorio)', prioridad: 'urgente', categoria: 'recambios', ref: 'albot:1' } });
  assert.equal(a1.j.id, a2.j.id); assert.equal(a2.j.nuevo, false);
  await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Correo', prioridad: 'info', categoria: 'correo' } });
  const v = await req('GET', '/api/avisos', { user: 'ofi' });
  assert.equal(v.j.pendientes.length, 1); assert.equal(v.j.info.length, 1);
  assert.equal(v.j.pendientes[0].titulo, 'Albarán sin OT (recordatorio)');
  const otro = await req('GET', '/api/avisos', { user: 'otro', host: 'b.test' });
  assert.equal(otro.j.pendientes.length, 0, 'el taller B no ve avisos del taller A');
  // la cookie del taller A no sirve en el dominio del taller B
  assert.equal((await req('GET', '/api/yo', { user: 'jefe', host: 'b.test' })).code, 401);
});

test('hecho, reabrir y resolver por ref desde Telegram', async () => {
  const id = (await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Cita web', prioridad: 'urgente', categoria: 'citas', ref: 'cita:9' } })).j.id;
  assert.equal((await req('POST', `/api/avisos/${id}/hecho`, { user: 'ofi' })).j.ok, true);
  let v = await req('GET', '/api/avisos', { user: 'ofi' });
  assert.ok(v.j.hechos.some(a => a.id === id && a.por === 'OFI'));
  await req('POST', `/api/avisos/${id}/reabrir`, { user: 'ofi' });
  const r = await req('POST', '/api/ingest/avisos/resolver', { key: KEY, body: { ref: 'cita:9', quien: 'Alba (Telegram)' } });
  assert.equal(r.j.resueltos, 1);
  // la clave del taller B no resuelve avisos del A
  const r2 = await req('POST', '/api/ingest/avisos/resolver', { key: KEY2, body: { ref: 'albot:1' } });
  assert.equal(r2.j.resueltos, 0);
});

test('acción de aviso sin n8n configurado devuelve error y no lo resuelve', async () => {
  const a = await one("SELECT id FROM avisos WHERE ref='albot:1'");
  const r = await req('POST', `/api/avisos/${a.id}/accion`, { user: 'ofi', body: { d: 'albot:1:S' } });
  assert.equal(r.code, 502);
  assert.equal((await req('POST', `/api/avisos/${a.id}/accion`, { user: 'ofi', body: { d: 'inventado' } })).code, 400);
  assert.equal((await one('SELECT estado FROM avisos WHERE id=$1', [a.id])).estado, 'pendiente');
});

test('taller: CSV de GemiCar y filtrado por rol', async () => {
  const csv = 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;FechaEntrada;FechaPrevistaEntrega;Averia;NombreCliente;Estado\n' +
    '1;OT1;8;1111AAA;SEAT;LEON;;;Ruido;Cliente Uno;0\n2;OT2;12;2222BBB;OPEL;ASTRA;;;Parado;Cliente Dos;0\n3;OT3;24;3333CCC;KIA;RIO;;;Cerrado;X;0';
  const r = await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, body: csv, ct: 'text/csv' });
  assert.equal(r.j.filas, 3);
  const jefe = (await req('GET', '/api/taller', { user: 'jefe' })).j;
  assert.equal(jefe.ots.length, 2, 'los cerrados (24) no salen');
  assert.equal(jefe.ots[0].cliente, 'Cliente Uno');
  const meca = (await req('GET', '/api/taller', { user: 'meca' })).j;
  assert.deepEqual(meca.yo.situaciones, ['8']);
  assert.equal(meca.permisos.verParados, false);
  assert.ok(meca.ots.every(o => o.cliente === ''), 'el mecánico no ve nombres de clientes');
});

test('admin: crear usuario, cambiar rol y permisos', async () => {
  const roles = (await req('GET', '/api/admin/usuarios', { user: 'jefe' })).j.roles;
  const mec = roles.find(r => r.clave === 'mecanico');
  const c = await req('POST', '/api/admin/usuarios', { user: 'jefe', body: { usuario: 'Alex Nuevo', nombre: 'Alex', role_id: mec.id, config: { situaciones: ['9'] } } });
  assert.equal(c.j.ok, true);
  assert.ok(await one("SELECT 1 FROM users WHERE usuario='alexnuevo'"));
  const adm = roles.find(r => r.clave === 'admin');
  assert.equal((await req('PATCH', `/api/admin/roles/${adm.id}`, { user: 'jefe', body: { permisos: [] } })).code, 400, 'admin no se puede recortar');
  await req('PATCH', `/api/admin/roles/${mec.id}`, { user: 'jefe', body: { permisos: ['taller.mis_coches', 'avisos.ver', 'inventado'] } });
  const p = (await one('SELECT permisos FROM roles WHERE id=$1', [mec.id])).permisos;
  assert.deepEqual(p, ['taller.mis_coches', 'avisos.ver']);
});

test('asistente: permisos y error claro si n8n no está configurado', async () => {
  assert.equal((await req('GET', '/api/asistente', { user: 'meca' })).code, 403);
  const r = await req('GET', '/api/asistente', { user: 'ofi' });
  assert.equal(r.code, 502); assert.match(r.j.error, /n8n/);
  assert.equal((await req('POST', '/api/asistente/contactos', { user: 'ofi', body: { telefono: '123', nombre: 'X' } })).code, 400);
  assert.equal((await req('DELETE', '/api/asistente/contactos/665625298', { user: 'meca' })).code, 403);
});

test('avisos que se resuelven desde el panel: enlace, copiar y acciones que no cierran el aviso', async () => {
  const llamadas = [];
  const http = await import('node:http');
  const srv = http.createServer((rq, rs) => { let b = ''; rq.on('data', c => b += c); rq.on('end', () => {
    llamadas.push({ url: rq.url, j: JSON.parse(b) }); rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify({ ok: true, msg: 'Movidos 3 correos' }));
  }); }).listen(0);
  await new Promise(r => srv.once('listening', r));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + srv.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  try {
    const r = await req('POST', '/api/ingest/avisos', { key: KEY, body: { categoria: 'correo', titulo: 'Correos sin carpeta', ref: 'sincarpeta:prueba', acciones: [
      { t: '📁 Proveedor → 03 FACTURAS', d: 'gcar|info@proveedor.test|03 FACTURAS', sigue: true },
      { t: '📁 Otro → 09 PUBLICIDAD', d: 'gcar|news@otro.test|09 PUBLICIDAD', sigue: true },
      { t: '⭐ Responder en Google', url: 'https://g.page/r/xx' }, { t: 'Malo', url: 'javascript:alert(1)' },
      { t: '📋 Copiar respuesta', copiar: 'Gracias por tu reseña' }] } });
    const a = (await req('GET', '/api/avisos', { user: 'ofi' })).j.pendientes.find(x => x.id === r.j.id);
    assert.deepEqual(a.op.map(x => x.url ? 'url' : x.copiar ? 'copiar' : 'd'), ['d', 'd', 'url', 'copiar'], 'el enlace que no es https se descarta');
    // una acción «sigue»: va al webhook de Gmail, el aviso sigue pendiente y el botón queda hecho
    const x = await req('POST', '/api/avisos/' + r.j.id + '/accion', { user: 'ofi', body: { d: 'gcar|info@proveedor.test|03 FACTURAS' } });
    assert.equal(x.j.ok, true, JSON.stringify(x.j)); assert.equal(x.j.sigue, true); assert.equal(x.j.msg, 'Movidos 3 correos');
    assert.equal(llamadas[0].url, '/webhook/reyman-app-gmail'); assert.equal(llamadas[0].j.data, 'gcar|info@proveedor.test|03 FACTURAS');
    assert.equal((await one('SELECT estado FROM avisos WHERE id=$1', [r.j.id])).estado, 'pendiente');
    assert.equal((await req('POST', '/api/avisos/' + r.j.id + '/accion', { user: 'ofi', body: { d: 'gcar|info@proveedor.test|03 FACTURAS' } })).code, 409, 'no se repite');
    const a2 = (await req('GET', '/api/avisos', { user: 'ofi' })).j.pendientes.find(y => y.id === r.j.id);
    assert.equal(a2.op[0].hecho.por, 'OFI'); assert.equal(a2.op[1].hecho, undefined);
    // al darlo por hecho siguen el enlace y el copiar, no las acciones
    await req('POST', '/api/avisos/' + r.j.id + '/hecho', { user: 'ofi' });
    const h = (await req('GET', '/api/avisos', { user: 'ofi' })).j.hechos.find(y => y.id === r.j.id);
    assert.deepEqual(h.op.map(y => y.t), ['⭐ Responder en Google', '📋 Copiar respuesta']);
  } finally { srv.close(); await q("UPDATE tenants SET config = config - 'n8n' WHERE slug='a'"); (await import('../server/tenants.js')).limpiarCacheTenants(); }
});

test('asistente: llama a n8n con el tipo y la persona, y queda en el historial', async () => {
  const llamadas = [];
  const http = await import('node:http');
  const srv = http.createServer((rq, rs) => { let b = ''; rq.on('data', c => b += c); rq.on('end', () => {
    const j = JSON.parse(b); llamadas.push({ j, clave: rq.headers['x-reyman-app'] });
    rs.setHeader('content-type', 'application/json');
    rs.end(JSON.stringify(j.tipo === 'asistente_estado' ? { ok: true, modo: { activo: true, por: 'José' }, contactos: [{ telefono: '665625298', nombre: 'Blinker', tipo: 'proveedor' }] } : { ok: true }));
  }); }).listen(0);
  await new Promise(r => srv.once('listening', r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/x';
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", [url]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  try {
  const e = await req('GET', '/api/asistente', { user: 'ofi' });
  assert.equal(e.j.contactos[0].nombre, 'Blinker'); assert.equal(e.j.modo.activo, true);
  assert.equal((await req('POST', '/api/asistente/modo', { user: 'ofi', body: { activo: false } })).j.ok, true);
  assert.equal((await req('POST', '/api/asistente/contactos', { user: 'ofi', body: { telefono: '+34 600 11 22 33', nombre: 'Lavado Pepe', tipo: 'lavado' } })).j.ok, true);
  assert.equal((await req('DELETE', '/api/asistente/contactos/600112233', { user: 'ofi' })).j.ok, true);
  } finally { srv.close(); }
  assert.deepEqual(llamadas.map(l => l.j.tipo), ['asistente_estado', 'asistente_modo', 'asistente_alta', 'asistente_baja']);
  assert.ok(llamadas.every(l => l.clave === 'secreto' && l.j.taller === 'a' && l.j.quien === 'OFI'));
  assert.equal(llamadas[1].j.activo, false);
  assert.equal(llamadas[2].j.telefono, '600112233'); assert.equal(llamadas[2].j.clase, 'lavado');
  const h = (await req('GET', '/api/admin/historial', { user: 'jefe' })).j.historial;
  assert.ok(h.some(x => x.accion === 'ia_total' && x.quien === 'OFI' && x.detalle.activo === false));
  assert.ok(h.some(x => x.accion === 'contacto_alta' && x.detalle.nombre === 'Lavado Pepe'));
  assert.ok(h.some(x => x.accion === 'entrar'));
  assert.equal((await req('GET', '/api/admin/historial', { user: 'ofi' })).code, 403);
  assert.equal((await req('GET', '/api/admin/historial', { user: 'otro', host: 'b.test' })).j.historial.every(x => x.quien !== 'OFI'), true, 'cada taller ve solo su historial');
});

test('copia de seguridad: solo con clave del taller principal', async () => {
  assert.equal((await req('GET', '/api/ingest/copia')).code, 401);
  assert.equal((await req('GET', '/api/ingest/copia', { key: KEY })).code, 403, 'el taller a no es el principal');
  await q("UPDATE tenants SET slug='reyman' WHERE slug='b'");
  const r = await app.inject({ method: 'GET', url: '/api/ingest/copia', headers: { host: 'b.test', 'x-api-key': KEY2 } });
  await q("UPDATE tenants SET slug='b' WHERE slug='reyman'");
  assert.equal(r.statusCode, 200);
  assert.equal(r.rawPayload.subarray(0, 5).toString(), 'PGDMP', 'formato pg_dump');
});

test('fichaje por trabajo: trabajo obligatorio, cambio, parar, cierre a las 15:55, aviso de tiempo y registro', async () => {
  const { cerrarOlvidos, revisarObjetivos } = await import('../server/modules/tiempos/routes.js');
  await q("UPDATE roles SET permisos=$1 WHERE clave='mecanico'", [ROLES_BASE.find(r => r.clave === 'mecanico').permisos]);
  await req('POST', '/api/ingest/datasets/ots_trabajos', { key: KEY, body: 'idOT;idSituacion;idLinea;Trabajo;Minutos\n1;8;501;CAMBIO ACEITE;50\n1;8;502;PASTILLAS;45\n2;12;601;DIAGNOSIS;60', ct: 'text/csv' });
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '999', linea_id: '501' } })).code, 404);
  const sin = await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '1' } });
  assert.equal(sin.code, 400, 'hay que elegir el trabajo'); assert.match(sin.j.error, /trabajo/);
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '1', linea_id: '777' } })).code, 404);
  const a = await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '1', linea_id: '501' } });
  assert.equal(a.j.ok, true); assert.equal(a.j.activo.linea, 'CAMBIO ACEITE'); assert.equal(a.j.activo.objetivo, 50);
  const otra = await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '2', linea_id: '601' } });
  assert.equal(otra.j.parado.ot_id, '1', 'al empezar otro, el anterior se para solo');
  let yo = (await req('GET', '/api/tiempos/yo', { user: 'meca' })).j;
  assert.equal(yo.activo.ot_id, '2'); assert.equal(yo.hoy.length, 2); assert.equal(yo.activo.previoLinea, 0);
  const tal = (await req('GET', '/api/taller', { user: 'meca' })).j;
  assert.equal(tal.ots.find(o => o.id === '1').trabajos[0].id, '501');
  assert.equal((await req('GET', '/api/tiempos', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/tiempos/registro', { user: 'meca' })).code, 403);
  // aviso de tiempo previsto: 60 min en la línea 601
  const act = await one("SELECT id FROM fichajes WHERE fin IS NULL");
  assert.equal(await revisarObjetivos(new Date(Date.now() + 30 * 60000)), 0);
  assert.equal(await revisarObjetivos(new Date(Date.now() + 61 * 60000)), 1);
  assert.equal(await revisarObjetivos(new Date(Date.now() + 90 * 60000)), 0, 'solo una vez por tramo');
  // olvido: empezó un miércoles a las 8 -> se para a las 15:55 y oficina recibe un aviso
  // el miércoles más reciente (los cierres automáticos sin revisar cuentan los últimos 7 días)
  const { horaLocal: hL } = await import('../server/horario.js');
  const mie = (() => { const d = new Date(); do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() < 1 || d.getUTCDay() > 4); return d.toISOString().slice(0, 10); })(); // último lunes-jueves anterior a hoy
  await q("UPDATE fichajes SET inicio=$2 WHERE id=$1", [act.id, hL(mie, '08:00')]);
  assert.equal(await cerrarOlvidos(hL(mie, '15:50')), 0);
  assert.equal(await cerrarOlvidos(hL(mie, '15:56')), 1);
  const f = await one('SELECT * FROM fichajes WHERE id=$1', [act.id]);
  assert.equal(f.cierre, 'auto'); assert.equal(new Date(f.fin).toISOString(), hL(mie, '15:55').toISOString());
  assert.ok(await one("SELECT 1 FROM avisos WHERE ref=$1 AND estado='pendiente'", ['fich:' + act.id]));
  assert.equal((await req('GET', '/api/tiempos/yo', { user: 'meca' })).j.autoSinRevisar, 1);
  // empezado después de las 15:55 (horas extra): se para a las 4 horas
  const { limiteCierre } = await import('../server/modules/tiempos/routes.js');
  assert.equal(limiteCierre({}, '2026-10-28T17:00:00+01:00').toISOString(), '2026-10-28T20:00:00.000Z');
  assert.equal(limiteCierre({ tiempos: { cierre: '14:30' } }, '2026-10-28T08:00:00+01:00').toISOString(), '2026-10-28T13:30:00.000Z');
  // correcciones
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'ofi', body: { fin: hL(mie, '14:00').toISOString() } })).code, 400);
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'meca', body: { fin: hL(mie, '14:00').toISOString(), nota: 'x' } })).code, 403);
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'ofi', body: { fin: hL(mie, '07:00').toISOString(), nota: 'x' } })).code, 400);
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'ofi', body: { fin: hL(mie, '14:00').toISOString(), nota: 'Salió a las 14' } })).j.ok, true);
  assert.equal((await one("SELECT estado FROM avisos WHERE ref=$1", ['fich:' + act.id])).estado, 'hecho');
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  assert.equal((await req('POST', '/api/tiempos/manual', { user: 'ofi', body: { user_id: meca.id, ot_id: '1', inicio: hL(mie, '09:00').toISOString(), fin: hL(mie, '09:40').toISOString(), nota: 'x' } })).code, 400, 'también a mano hay que elegir trabajo');
  const m = await req('POST', '/api/tiempos/manual', { user: 'ofi', body: { user_id: meca.id, ot_id: '1', linea_id: '502', inicio: hL(mie, '09:00').toISOString(), fin: hL(mie, '09:40').toISOString(), nota: 'No pudo fichar' } });
  assert.equal(m.j.ok, true);
  assert.equal((await req('POST', '/api/tiempos/' + m.j.id + '/anular', { user: 'ofi', body: { nota: 'Duplicado' } })).j.ok, true);
  const dia = (await req('GET', '/api/tiempos?dia=' + mie, { user: 'ofi' })).j;
  assert.equal(dia.personas.find(x => x.nombre === 'MECA').minHoy, 360, 'el anulado no cuenta: 8:00-14:00');
  // informe y exportación
  const inf = (await req('GET', '/api/tiempos/informe?desde=' + mie + '&hasta=' + mie, { user: 'ofi' })).j;
  assert.ok(inf.personas.find(p => p.nombre === 'MECA').min >= 360);
  assert.equal(inf.lineas.find(l => l.linea === 'DIAGNOSIS').objetivo, 60);
  const csv = await app.inject({ method: 'GET', url: '/api/tiempos/exportar?desde=' + mie + '&hasta=' + mie, headers: { host: 'a.test', cookie: cookies.ofi } });
  assert.equal(csv.statusCode, 200); assert.match(csv.body, /DIAGNOSIS/); assert.match(csv.body, /Anulado/);
  // registro: todo queda y no se puede tocar
  const reg = (await req('GET', '/api/tiempos/registro?desde=2026-01-01&hasta=2099-01-01', { user: 'jefe' })).j.registro.map(x => x.accion);
  for (const acc of ['empezar', 'cambio', 'objetivo', 'auto', 'corregir', 'manual', 'anular', 'exportar']) assert.ok(reg.includes(acc), 'falta en el registro: ' + acc);
  await assert.rejects(q('UPDATE fichajes_log SET accion=$1', ['x']), /no se puede/);
  await assert.rejects(q('DELETE FROM fichajes_log'), /no se puede/);
  await assert.rejects(q('DELETE FROM fichajes'), /no se puede/);
  assert.equal((await req('POST', '/api/tiempos/parar', { user: 'meca' })).j.parado, null);
  // acceso directo
  const dir = await app.inject({ method: 'GET', url: '/fichajes', headers: { host: 'a.test' } });
  assert.equal(dir.statusCode, 302); assert.equal(dir.headers.location, '/#/tiempos');
});

test('materiales de la OT: suma por pieza, anulaciones, sin títulos, y nunca los del presupuesto', async () => {
  await req('POST', '/api/ingest/datasets/presupuestos_ot', { key: KEY, body: 'idOT;NumPresupuesto;idLinea;TipoLinea;Codigo;Descripcion;Unidades\n1;100;1;0;PRE1;PIEZA DEL PRESUPUESTO;1', ct: 'text/csv' });
  const csv = '\uFEFFidOT;idLinea;Codigo;Descripcion;Unidades\n1;1;FDB4611;PASTILLA DE FRENO;1\n1;2;109434;LIQUIDO DE FRENOS MOTUL DOT 4 LV;1.80\n1;3;OC90;FILTRO ACEITE;1\n1;4;OC90;FILTRO ACEITE;-1\n1;5;MO001;SUSTITUIR PASTILLAS;0.75';
  assert.equal((await req('POST', '/api/ingest/datasets/ots_materiales', { key: KEY, body: csv, ct: 'text/csv' })).j.filas, 5);
  let o = (await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(x => x.id === '1');
  assert.equal(o.materiales.origen, 'ot');
  assert.deepEqual(o.materiales.lineas.map(l => l.t), ['PASTILLA DE FRENO', 'LIQUIDO DE FRENOS MOTUL DOT 4 LV']);
  assert.equal(o.materiales.lineas[1].u, 1.8);
  // sin fila de títulos y con una variación: se actualiza
  assert.equal((await req('POST', '/api/ingest/datasets/ots_materiales', { key: KEY, body: '1;1;FDB4611;PASTILLA DE FRENO;2', ct: 'text/csv' })).j.filas, 1);
  o = (await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(x => x.id === '1');
  assert.deepEqual(o.materiales.lineas, [{ ref: 'FDB4611', t: 'PASTILLA DE FRENO', u: 2 }]);
});

test('jornada: oculta hasta activarla, fichar, pausas con trabajos, correcciones, incidencias, cadena, tablet e Inspección', async () => {
  const J = await import('../server/modules/jornada/routes.js');
  await q("UPDATE roles SET permisos=$1 WHERE clave='mecanico'", [ROLES_BASE.find(r => r.clave === 'mecanico').permisos]);
  await q("UPDATE roles SET permisos=$1 WHERE clave='oficina'", [ROLES_BASE.find(r => r.clave === 'oficina').permisos]);
  const mods = async u => (await req('GET', '/api/yo', { user: u })).j.modulos.map(m => m.id);
  assert.ok(!(await mods('meca')).includes('jornada'), 'oculta para mecánicos');
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'entrada' } })).code, 403);
  // activar
  assert.equal((await req('POST', '/api/jornada/config', { user: 'ofi', body: { activo: true } })).code, 403, 'oficina no configura');
  assert.equal((await req('POST', '/api/jornada/config', { user: 'jefe', body: { activo: true } })).j.config.activo, true);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  assert.ok((await mods('meca')).includes('jornada'));
  // fichar
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'salida' } })).code, 409);
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '1', linea_id: '501' } })).j.jornada, 'fuera', 'sin entrada no se ficha trabajo');
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'entrada' } })).j.estado, 'dentro');
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'entrada' } })).code, 409);
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '1', linea_id: '501' } })).j.ok, true);
  const p = await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'inicio_pausa' } });
  assert.equal(p.j.estado, 'pausa'); assert.ok(p.j.trabajoParado, 'la pausa para el trabajo en marcha');
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '1', linea_id: '501' } })).j.jornada, 'pausa');
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'fin_pausa' } })).j.estado, 'dentro');
  // sin conexión: cuenta la hora del móvil y, si el desfase pasa de 10 min, incidencia
  const off = await req('POST', '/api/jornada/marcar', { user: 'meca', body: { tipo: 'salida', offline: true, ts_dispositivo: new Date(Date.now() - 20 * 60000).toISOString() } });
  assert.equal(off.j.estado, 'fuera');
  assert.ok(await one("SELECT 1 FROM jornada_incidencias WHERE tipo='desfase_offline'"));
  const yo = (await req('GET', '/api/jornada/yo', { user: 'meca' })).j;
  assert.equal(yo.marcajes.length, 4);
  // inalterable
  await assert.rejects(q('UPDATE jornada_marcajes SET ts=now()'), /no se puede/);
  await assert.rejects(q('DELETE FROM jornada_marcajes'), /no se puede/);
  assert.equal((await J.verificarCadena((await one("SELECT id FROM tenants WHERE slug='a'")).id)).ok, true, 'cadena correcta');
  // olvido de salida en un día pasado -> incidencia; corrección con motivo la resuelve
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  const ten = await one("SELECT * FROM tenants WHERE slug='a'");
  const ayer = '2026-10-27';
  const m = await J.marcar(ten, { id: meca.id, permisos: [] }, 'entrada', {});
  await q('ALTER TABLE jornada_marcajes DISABLE TRIGGER jornada_marcajes_inmutable');
  await q("UPDATE jornada_marcajes SET ts='2026-10-27T08:00:00+01:00' WHERE id=$1", [m.marcaje.id]);
  await q('ALTER TABLE jornada_marcajes ENABLE TRIGGER jornada_marcajes_inmutable');
  const roto = await J.verificarCadena(ten.id);
  assert.equal(roto.ok, false, 'tocar la base por fuera rompe la cadena');
  await q('ALTER TABLE jornada_marcajes DISABLE TRIGGER jornada_marcajes_inmutable');
  await q("DELETE FROM jornada_marcajes WHERE id=$1", [m.marcaje.id]);
  await q('ALTER TABLE jornada_marcajes ENABLE TRIGGER jornada_marcajes_inmutable');
  // reconstruir un día pasado bien encadenado: se inserta con hora ya pasada a través del modo sin conexión no vale (24 h), así que se usa un alta de oficina
  const alta = await req('POST', '/api/jornada/corregir', { user: 'ofi', body: { user_id: meca.id, accion: 'alta', tipo: 'entrada', ts: '2026-10-27T08:00:00+01:00', motivo_tipo: 'olvido', motivo: 'No fichó al llegar' } });
  assert.equal(alta.j.ok, true);
  await J.revisarDia(ten.id, meca.id, ayer);
  const inc = await one("SELECT * FROM jornada_incidencias WHERE fecha=$1 AND tipo='sin_salida'", [ayer]);
  assert.ok(inc && inc.estado === 'abierta');
  assert.ok(await one('SELECT 1 FROM avisos WHERE ref=$1', ['jornada-inc:' + inc.id]));
  assert.equal((await req('POST', '/api/jornada/corregir', { user: 'ofi', body: { user_id: meca.id, accion: 'alta', tipo: 'salida', ts: '2026-10-27T16:00:00+01:00', motivo_tipo: 'olvido', motivo: '' } })).code, 400, 'motivo obligatorio');
  assert.equal((await req('POST', '/api/jornada/corregir', { user: 'meca', body: { user_id: meca.id, accion: 'alta', tipo: 'salida', ts: '2026-10-27T16:00:00+01:00', motivo_tipo: 'olvido', motivo: 'x' } })).code, 403, 'el mecánico no corrige');
  assert.equal((await req('POST', '/api/jornada/corregir', { user: 'ofi', body: { user_id: meca.id, accion: 'alta', tipo: 'salida', ts: '2026-10-27T16:00:00+01:00', motivo_tipo: 'olvido', motivo: 'Se fue a las 16:00' } })).j.ok, true);
  assert.equal((await one('SELECT estado FROM jornada_incidencias WHERE id=$1', [inc.id])).estado, 'resuelta');
  // el trabajador ve las correcciones y responde
  const reg = (await req('GET', '/api/jornada/mi-registro?desde=2026-10-27&hasta=2026-10-27', { user: 'meca' })).j.registro;
  const dia = reg.dias.find(d => d.dia === ayer);
  assert.equal(dia.efectivas, 480); assert.equal(dia.estado, 'corregido'); assert.equal(dia.correcciones.length, 2);
  assert.equal((await req('POST', '/api/jornada/conformidad', { user: 'meca', body: { correccion_id: dia.correcciones[0].id, conforme: false } })).code, 400, 'no conforme pide comentario');
  assert.equal((await req('POST', '/api/jornada/conformidad', { user: 'meca', body: { correccion_id: dia.correcciones[0].id, conforme: true } })).j.ok, true);
  assert.equal((await req('POST', '/api/jornada/conformidad', { user: 'meca', body: { correccion_id: dia.correcciones[1].id, conforme: false, comentario: 'Salí a las 16:30' } })).j.ok, true);
  assert.ok(await one("SELECT 1 FROM avisos WHERE ref LIKE 'jornada-conf:%'"));
  // cambio y anulación de un marcaje original
  const hoyM = await one("SELECT id FROM jornada_marcajes WHERE user_id=$1 AND tipo='fin_pausa' ORDER BY id DESC LIMIT 1", [meca.id]);
  assert.equal((await req('POST', '/api/jornada/corregir', { user: 'ofi', body: { user_id: meca.id, accion: 'anulacion', marcaje_id: hoyM.id, motivo_tipo: 'error_boton', motivo: 'Pulsó dos veces' } })).j.ok, true);
  assert.equal((await req('POST', '/api/jornada/corregir', { user: 'ofi', body: { user_id: meca.id, accion: 'anulacion', marcaje_id: hoyM.id, motivo_tipo: 'error_boton', motivo: 'otra vez' } })).code, 409);
  // quien corrige puede corregir su propio registro: queda conforme sin avisos
  const ofiU = await one("SELECT id FROM users WHERE usuario='ofi'");
  const propia = (await req('POST', '/api/jornada/corregir', { user: 'ofi', body: { user_id: ofiU.id, accion: 'alta', tipo: 'entrada', ts: '2026-10-27T08:00:00+01:00', motivo_tipo: 'olvido', motivo: 'Me olvidé de fichar' } })).j;
  assert.equal(propia.ok, true); assert.equal(propia.propia, true);
  assert.equal((await one('SELECT conforme FROM jornada_conformidades WHERE correccion_id=$1', [propia.id])).conforme, true);
  // la otra tienda no ve nada
  assert.equal((await req('GET', '/api/jornada/dia?user=' + meca.id + '&fecha=' + ayer, { user: 'otro', host: 'b.test' })).code, 404, 'el taller B no ve trabajadores del A');
  // cadena correcta (el marcaje tocado se ha borrado con los triggers apagados: el resto encadena desde el siguiente)
  // informe, exportaciones y accesos
  const inf = (await req('GET', '/api/jornada/informe?desde=2026-10-27&hasta=2026-10-31', { user: 'ofi' })).j;
  assert.ok(inf.informe.find(p => p.nombre === 'MECA'));
  assert.equal(inf.puedeExportar, false, 'oficina no exporta por defecto');
  assert.equal((await app.inject({ method: 'GET', url: '/api/jornada/exportar.csv?desde=2026-10-27&hasta=2026-10-31', headers: { host: 'a.test', cookie: cookies.ofi } })).statusCode, 403);
  const pdf = await app.inject({ method: 'GET', url: '/api/jornada/exportar.pdf?desde=2026-10-27&hasta=2026-10-31', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(pdf.statusCode, 200); assert.equal(pdf.rawPayload.subarray(0, 4).toString(), '%PDF'); assert.match(pdf.headers['x-huella'], /^[0-9a-f]{64}$/);
  // tablet
  const t = (await req('POST', '/api/jornada/terminales', { user: 'jefe', body: { nombre: 'Tablet taller' } })).j;
  const term = (method, url, body) => app.inject({ method, url, payload: body, headers: { host: 'a.test', 'x-terminal': t.token } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body) }));
  assert.ok((await term('GET', '/api/terminal/usuarios')).j.usuarios.some(u => u.nombre === 'MECA'));
  assert.equal((await term('POST', '/api/terminal/marcar', { user_id: meca.id, pin: '0000', tipo: 'entrada' })).code, 401);
  const tm = await term('POST', '/api/terminal/marcar', { user_id: meca.id, pin: '1234', tipo: 'entrada' });
  assert.equal(tm.j.estado, 'dentro');
  assert.equal((await app.inject({ method: 'GET', url: '/api/terminal/usuarios', headers: { host: 'a.test', 'x-terminal': 'malo' } })).statusCode, 401);
  // Inspección
  const ins = (await req('POST', '/api/jornada/inspectores', { user: 'jefe', body: { nombre: 'ITSS Madrid', dias: 30 } })).j;
  assert.match(ins.codigo, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  const e1 = await app.inject({ method: 'POST', url: '/api/inspeccion/entrar', payload: { codigo: ins.codigo }, headers: { host: 'a.test' } });
  assert.equal(e1.statusCode, 200);
  const ck = e1.headers['set-cookie'].split(';')[0];
  assert.equal((await app.inject({ method: 'POST', url: '/api/inspeccion/entrar', payload: { codigo: ins.codigo }, headers: { host: 'a.test' } })).statusCode, 401, 'código de un solo uso');
  const ii = await app.inject({ method: 'GET', url: '/api/inspeccion/informe?desde=2026-10-27&hasta=2026-10-31', headers: { host: 'a.test', cookie: ck } });
  assert.equal(ii.statusCode, 200); assert.ok(JSON.parse(ii.body).informe.length >= 1);
  assert.equal((await app.inject({ method: 'GET', url: '/api/inspeccion/exportar.csv?desde=2026-10-27&hasta=2026-10-31', headers: { host: 'a.test', cookie: ck } })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/api/inspeccion/informe', headers: { host: 'b.test', cookie: ck } })).statusCode, 401, 'la sesión del inspector no vale en otro taller');
  const acc = (await req('GET', '/api/jornada/inspectores', { user: 'jefe' })).j.accesos.map(a => a.accion + '|' + a.quien);
  assert.ok(acc.includes('entrar|Inspección: ITSS Madrid') && acc.includes('ver|Inspección: ITSS Madrid') && acc.includes('exportar_csv|Inspección: ITSS Madrid'));
  const insRow = await one("SELECT id FROM inspectores WHERE nombre='ITSS Madrid'");
  await req('POST', '/api/jornada/inspectores/' + insRow.id + '/revocar', { user: 'jefe' });
  assert.equal((await app.inject({ method: 'GET', url: '/api/inspeccion/yo', headers: { host: 'a.test', cookie: ck } })).statusCode, 401, 'acceso revocado');
  // purga: no borra nada reciente
  assert.equal(await J.purgar(), 0);
  // horario teórico y horas extra
  assert.equal((await req('POST', '/api/jornada/calendario', { user: 'jefe', body: { user_id: meca.id, minutos: { 1: 420, 2: 420, 3: 420, 4: 420, 5: 420 }, desde: '2026-10-01' } })).j.ok, true);
  const reg2 = (await req('GET', '/api/jornada/mi-registro?desde=2026-10-27&hasta=2026-10-27', { user: 'meca' })).j.registro;
  assert.equal(reg2.dias[0].extra, 60, '8 h trabajadas con 7 h teóricas = 1 h extra');
});

test('fotos y vídeos de las OT: subir, ver, presupuesto, enviar, borrar, enlace del cliente y copia', async () => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const tmp = os.tmpdir() + '/medtest-' + process.pid;
  fs.mkdirSync(tmp, { recursive: true });
  let hayFfmpeg = true;
  try { execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x480', '-frames:v', '1', tmp + '/f.jpg']); } catch (e) { hayFfmpeg = false; fs.writeFileSync(tmp + '/f.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xd9])); }
  const cab = 'NumOT;idOT;Estado;idSituacion;Matricula;Marca;Modelo;NombreCliente;Movil';
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: cab + '\n1-A-1;77;0;8;1234ABC;SEAT;IBIZA;CLIENTE;600111222', ct: 'text/csv' });
  const subir = (user, ot, buf, ct) => app.inject({ method: 'POST', url: '/api/medios?ot=' + ot, payload: buf, headers: { host: 'a.test', cookie: cookies[user], 'content-type': ct } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body) }));
  const jpg = fs.readFileSync(tmp + '/f.jpg');
  assert.equal((await subir('meca', '999', jpg, 'image/jpeg')).code, 404, 'OT no abierta');
  assert.equal((await subir('meca', '77', Buffer.from('x'), 'application/pdf')).code, 415);
  const f = await subir('meca', '77', jpg, 'image/jpeg');
  assert.equal(f.j.ok, true, JSON.stringify(f.j));
  assert.equal(f.j.medio.tipo, 'foto');
  assert.equal(f.j.medio.borrable, true, 'el que la sube puede borrarla en 24 h');
  if (hayFfmpeg) assert.ok(f.j.medio.mini, 'miniatura creada');
  // se ve en la lista del taller y en la galería
  const o = (await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(x => x.id === '77');
  assert.equal(o.fotos, 1);
  const g = await req('GET', '/api/medios?ot=77', { user: 'ofi' });
  assert.equal(g.j.medios.length, 1); assert.equal(g.j.puedeEnviar, true);
  assert.equal((await req('GET', '/api/medios?ot=77', { user: 'meca' })).j.puedeEnviar, false);
  const arch = await app.inject({ method: 'GET', url: f.j.medio.url, headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(arch.statusCode, 200); assert.equal(arch.headers['content-type'], 'image/jpeg');
  assert.equal((await app.inject({ method: 'GET', url: f.j.medio.url, headers: { host: 'a.test' } })).statusCode, 401, 'sin sesión no se ve');
  assert.equal((await app.inject({ method: 'GET', url: f.j.medio.url, headers: { host: 'b.test', cookie: cookies.otro } })).statusCode, 404, 'otro taller no la ve');
  // presupuesto y nota
  assert.equal((await req('PATCH', '/api/medios/' + f.j.medio.id, { user: 'meca', body: { presupuesto: true, nota: 'golpe aleta' } })).j.ok, true);
  const pres = await req('GET', '/api/ingest/medios?ot=77&presupuesto=1', { key: KEY });
  assert.equal(pres.j.medios.length, 1); assert.equal(pres.j.medios[0].nota, 'golpe aleta');
  // enviar al cliente: solo oficina; devuelve el enlace y el móvil
  assert.equal((await req('POST', '/api/medios/' + f.j.medio.id + '/enviar', { user: 'meca' })).code, 403);
  const env = await req('POST', '/api/medios/' + f.j.medio.id + '/enviar', { user: 'ofi' });
  assert.equal(env.j.movil, '600111222'); assert.ok(env.j.enlace.startsWith('https://a.test/m/'));
  // 04/12/2026: por correo: correo no válido → 400; sin n8n → 502
  assert.equal((await req('POST', '/api/medios/' + f.j.medio.id + '/enviar', { user: 'ofi', body: { canal: 'correo', email: 'mal' } })).code, 400);
  assert.equal((await req('POST', '/api/medios/' + f.j.medio.id + '/enviar', { user: 'ofi', body: { canal: 'correo', email: 'c@prueba.test' } })).code, 502);
  const tok = env.j.enlace.split('/m/')[1];
  const pag = await app.inject({ method: 'GET', url: '/m/' + tok, headers: { host: 'x.test' } });
  assert.equal(pag.statusCode, 200); assert.ok(pag.body.includes('1234ABC') && pag.body.includes('golpe aleta'));
  assert.equal((await app.inject({ method: 'GET', url: '/m/' + tok + '/archivo' })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/m/noexiste' })).statusCode, 404);
  // copia a OneDrive
  const pend = await req('GET', '/api/ingest/medios/pendientes', { key: KEY });
  const p1 = pend.j.medios.find(m => m.id === f.j.medio.id);
  assert.ok(p1.ruta.startsWith('FOTOS OT/') && p1.ruta.includes('1-A-1 1234ABC/') && p1.ruta.endsWith('.jpg'), p1.ruta);
  assert.equal((await app.inject({ method: 'GET', url: '/api/ingest/medios/' + p1.id + '/archivo', headers: { host: 'a.test', 'x-api-key': KEY } })).statusCode, 200);
  assert.equal((await req('POST', '/api/ingest/medios/' + p1.id + '/copiado', { key: KEY, body: { ruta: p1.ruta } })).j.ok, true);
  assert.ok(!(await req('GET', '/api/ingest/medios/pendientes', { key: KEY })).j.medios.some(m => m.id === p1.id));
  // ya en OneDrive: el original se borra del VPS; al abrirlo se trae de OneDrive por n8n
  assert.equal((await app.inject({ method: 'GET', url: f.j.medio.url, headers: { host: 'a.test', cookie: cookies.meca } })).statusCode, 503, 'sin n8n no se puede traer');
  const http = await import('node:http');
  let pedido = null;
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => { pedido = { url: rq.url, clave: rq.headers['x-reyman-app'], body: JSON.parse(b) }; rs.writeHead(200, { 'Content-Type': 'image/jpeg' }); rs.end(jpg); }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const traida = await app.inject({ method: 'GET', url: f.j.medio.url, headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(traida.statusCode, 200); assert.equal(traida.rawPayload.length, jpg.length);
  assert.equal(pedido.url, '/webhook/reyman-app-medio'); assert.equal(pedido.clave, 'secreto'); assert.equal(pedido.body.ruta, p1.ruta);
  assert.equal((await import('../server/modules/medios/routes.js')).limpiarCopiados ? (await (await import('../server/modules/medios/routes.js')).limpiarCopiados()) >= 1 : false, true, 'la limpieza nocturna lo vuelve a borrar');
  falso.close();
  assert.equal((await req('GET', '/api/ingest/medios/pendientes', { key: KEY2 })).j.medios.length, 0, 'aislado por taller');
  // vídeo: se comprime y se queda listo
  if (hayFfmpeg) {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=1920x1080:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', tmp + '/v.mp4']);
    const v = await subir('meca', '77', fs.readFileSync(tmp + '/v.mp4'), 'video/mp4');
    assert.equal(v.j.medio.estado, 'procesando');
    let est;
    for (let i = 0; i < 60; i++) { est = (await req('GET', '/api/medios?ot=77', { user: 'meca' })).j.medios.find(m => m.id === v.j.medio.id); if (est.estado !== 'procesando') break; await new Promise(r => setTimeout(r, 500)); }
    assert.equal(est.estado, 'listo'); assert.ok(est.mini); assert.ok(est.duracion >= 2.5 && est.duracion <= 3.5);
    // vídeo de más de 1 minuto: no se acepta
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x120:d=70', '-c:v', 'libx264', '-preset', 'ultrafast', tmp + '/largo.mp4']);
    const l = await subir('meca', '77', fs.readFileSync(tmp + '/largo.mp4'), 'video/mp4');
    assert.equal(l.code, 400); assert.match(l.j.error, /1 minuto/);
  }
  // borrar: el mecánico no puede borrar la de otro; oficina sí, y queda en el historial
  const f2 = await subir('ofi', '77', jpg, 'image/jpeg');
  assert.equal((await req('DELETE', '/api/medios/' + f2.j.medio.id, { user: 'meca' })).code, 403);
  assert.equal((await req('DELETE', '/api/medios/' + f.j.medio.id, { user: 'ofi' })).j.ok, true);
  assert.equal((await app.inject({ method: 'GET', url: '/m/' + tok })).statusCode, 404, 'enlace deja de funcionar al borrar');
  assert.ok(await one("SELECT 1 FROM auditoria WHERE accion='medio_borrado'"));
});

test('versión: aviso a los móviles, actualizar desde Ajustes y forzar recarga', async () => {
  const fs = await import('node:fs');
  const dir = process.env.ACTUALIZADOR_DIR;
  const v = await req('GET', '/api/version');
  assert.equal(v.j.ok, true); assert.ok(v.j.version); assert.equal(v.j.forzar, null);
  assert.equal((await req('GET', '/api/admin/version', { user: 'meca' })).code, 403);
  assert.equal((await req('POST', '/api/admin/actualizar', { user: 'ofi' })).code, 403);
  // sin la carpeta del actualizador
  assert.equal((await req('POST', '/api/admin/actualizar', { user: 'jefe' })).code, 409);
  let a = await req('GET', '/api/admin/version', { user: 'jefe' });
  assert.equal(a.j.actualizador.activo, false);
  // con el vigilante funcionando
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/disponible.txt', 'cuando=2026-11-01T07:00:00+01:00\ncommit=abc1234\nfecha=2026-11-01T06:50:00+01:00\nmensaje=Algo nuevo\ncambio=abc1234|2026-11-01T06:50:00+01:00|Algo nuevo\n');
  a = await req('GET', '/api/admin/version', { user: 'jefe' });
  assert.equal(a.j.actualizador.activo, true); assert.equal(a.j.disponible.commit, 'abc1234'); assert.equal(a.j.alDia, false);
  assert.equal(a.j.disponible.cambios[0].mensaje, 'Algo nuevo');
  assert.equal((await req('POST', '/api/admin/actualizar', { user: 'jefe' })).j.ok, true);
  assert.ok(fs.readFileSync(dir + '/pedido', 'utf8').includes('JEFE'));
  assert.equal((await req('GET', '/api/admin/version', { user: 'jefe' })).j.pedido, true);
  fs.writeFileSync(dir + '/resultado.txt', 'estado=actualizando\ninicio=' + new Date().toISOString() + '\nquien=JEFE\n');
  assert.equal((await req('POST', '/api/admin/actualizar', { user: 'jefe' })).code, 409, 'no dos a la vez');
  // volver a una copia anterior
  fs.rmSync(dir + '/pedido'); fs.rmSync(dir + '/resultado.txt');
  fs.writeFileSync(dir + '/copias.txt', 'cuando=2026-11-10T10:00:00+01:00\ncopia=reyman-2026-11-10_09-00-00-de-abc1234-a-def5678.dump|antes-de-actualizar|1048576|2026-11-10T09:00:00+01:00|abc1234|Versión vieja\n');
  a = await req('GET', '/api/admin/version', { user: 'jefe' });
  assert.equal(a.j.puedeRestaurar, false); assert.equal(a.j.copias.length, 0, 'solo el taller principal ve las copias');
  assert.equal((await req('POST', '/api/admin/restaurar', { user: 'jefe', body: { copia: 'reyman-2026-11-10_09-00-00-de-abc1234-a-def5678.dump' } })).code, 403);
  const { limpiarCacheTenants } = await import('../server/tenants.js');
  await q("UPDATE tenants SET slug='reyman' WHERE slug='a'"); limpiarCacheTenants();
  a = await req('GET', '/api/admin/version', { user: 'jefe' });
  assert.equal(a.j.puedeRestaurar, true); assert.equal(a.j.copias.length, 1); assert.equal(a.j.copias[0].version, 'abc1234');
  // prueba mensual de restauración de la copia: se ve en Versión y, si falla, avisa el Vigilante
  assert.equal(a.j.pruebaCopia, null);
  fs.writeFileSync(dir + '/prueba_copia.txt', 'cuando=2026-12-02T04:23:40+01:00\nestado=ok\ndetalle=✓ LA COPIA SIRVE\n');
  assert.equal((await req('GET', '/api/admin/version', { user: 'jefe' })).j.pruebaCopia.estado, 'ok');
  fs.rmSync(dir + '/prueba_copia.txt');
  assert.equal((await req('POST', '/api/admin/restaurar', { user: 'ofi', body: { copia: a.j.copias[0].nombre } })).code, 403);
  assert.equal((await req('POST', '/api/admin/restaurar', { user: 'jefe', body: { copia: '../../etc/passwd' } })).code, 404, 'solo copias de la lista');
  assert.equal((await req('POST', '/api/admin/restaurar', { user: 'jefe', body: { copia: a.j.copias[0].nombre } })).j.ok, true);
  assert.ok(fs.readFileSync(dir + '/restaurar', 'utf8').includes('copia=reyman-2026-11-10_09-00-00-de-abc1234-a-def5678.dump'));
  assert.equal((await req('GET', '/api/admin/version', { user: 'jefe' })).j.pedidoRestaurar, true);
  assert.equal((await req('POST', '/api/admin/actualizar', { user: 'jefe' })).code, 409, 'no actualizar mientras restaura');
  assert.ok(await one("SELECT 1 FROM auditoria WHERE accion='app_restaurar'"));
  fs.rmSync(dir + '/restaurar');
  await q("UPDATE tenants SET slug='a' WHERE slug='reyman'"); limpiarCacheTenants();
  // forzar recarga
  const f = await req('POST', '/api/admin/forzar-recarga', { user: 'jefe' });
  assert.equal(f.j.ok, true);
  assert.equal((await req('GET', '/api/version')).j.forzar, f.j.forzar);
  assert.equal((await req('GET', '/api/version', { host: 'b.test' })).j.forzar, null, 'cada taller el suyo');
});

test('horario por turnos alternos: horas teóricas, llegada tarde, recordatorio y turno en Hoy', async () => {
  const C = await import('../server/modules/jornada/calculo.js');
  const cal = [{ id: 1, desde: '2026-11-02', minutos: {}, horario: { inicio: '2026-11-02', semanas: [
    { 1: ['07:00', '16:00'], 2: ['07:00', '16:00'], 3: ['07:00', '16:00'], 4: ['07:00', '16:00'], 5: ['07:00', '15:00'] },
    { 1: ['08:00', '16:00'], 2: ['08:00', '16:00'], 3: ['08:00', '16:00'], 4: ['08:00', '16:00'], 5: ['08:00', '15:00'] }] } }];
  assert.deepEqual([C.turnoDelDia(cal, '2026-11-02').entrada, C.turnoDelDia(cal, '2026-11-09').entrada, C.turnoDelDia(cal, '2026-11-16').entrada], ['07:00', '08:00', '07:00']);
  assert.equal(C.minutosTeoricos(cal, '2026-11-02'), 540);
  assert.equal(C.minutosTeoricos(cal, '2026-11-06'), 480, 'viernes A: 7 a 15');
  assert.equal(C.minutosTeoricos(cal, '2026-11-13'), 420, 'viernes B: 8 a 15');
  assert.equal(C.minutosTeoricos(cal, '2026-11-07'), 0, 'sábado libre');
  assert.equal(C.minutosTeoricos(cal, '2026-11-03', new Set(['2026-11-03'])), 0, 'festivo');
  assert.equal(C.minutosTeoricos(cal, '2026-10-30'), 420, 'antes del horario: el de por defecto');
  // por la API
  await req('POST', '/api/jornada/config', { user: 'jefe', body: { activo: true } });
  const uid = (await one("SELECT id FROM users WHERE usuario='ofi'")).id;
  const todo = { 1: ['00:00', '23:00'], 2: ['00:00', '23:00'], 3: ['00:00', '23:00'], 4: ['00:00', '23:00'], 5: ['00:00', '23:00'], 6: ['00:00', '23:00'], 7: ['00:00', '23:00'] };
  assert.equal((await req('POST', '/api/jornada/calendario', { user: 'jefe', body: { user_id: uid, desde: '2026-01-01', horario: { semanas: [{ 1: ['16:00', '08:00'] }] } } })).code, 400, 'salida antes que entrada');
  assert.equal((await req('POST', '/api/jornada/calendario', { user: 'jefe', body: { user_id: uid, desde: '2026-01-01', horario: { semanas: [todo, todo], inicio: '2026-01-05' } } })).j.ok, true);
  const g = await req('GET', '/api/jornada/calendario', { user: 'jefe' });
  const p = g.j.personas.find(x => x.id === uid);
  assert.ok(p.dias.every(d => d.entrada === '00:00' && d.teoricas === 1380), JSON.stringify(p.dias[0]));
  // recordatorio: a las 00:10 todavía no ha fichado
  const J = await import('../server/modules/jornada/routes.js');
  const { horaLocal, diaLocal } = await import('../server/horario.js');
  const hoy = diaLocal(new Date());
  await q('DELETE FROM jornada_marcajes WHERE user_id=$1 AND ts >= $2', [uid, horaLocal(hoy, 0)]).catch(() => {});
  const yaFichado = await one('SELECT 1 FROM jornada_marcajes WHERE user_id=$1 AND ts >= $2', [uid, horaLocal(hoy, 0)]);
  if (!yaFichado) assert.ok(await J.recordarFichar(new Date(horaLocal(hoy, '00:10'))) >= 1);
  assert.equal(await J.recordarFichar(new Date(horaLocal(hoy, '00:12'))), 0, 'solo una vez al día');
  // llegada tarde (entra a las 00:00 y ficha ahora)
  if (!yaFichado && new Date() > new Date(horaLocal(hoy, '00:11'))) {
    const r = await req('POST', '/api/jornada/marcar', { user: 'ofi', body: { tipo: 'entrada' } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    assert.ok(await one("SELECT 1 FROM jornada_incidencias WHERE user_id=$1 AND tipo='llegada_tarde' AND fecha=$2", [uid, hoy]));
  }
  const h = await req('GET', '/api/jornada/hoy', { user: 'jefe' });
  assert.equal(h.j.personas.find(x => x.id === uid).turno, '00:00–23:00');
});

test('horas extra: cálculo del mes, importe, cierre, ajuste, envío a la gestoría y resumen del trabajador', async () => {
  const uid = (await one("SELECT id FROM users WHERE usuario='meca'")).id;
  await req('POST', '/api/jornada/config', { user: 'jefe', body: { activo: true } });
  assert.equal((await req('GET', '/api/jornada/extras?mes=2026-09', { user: 'ofi' })).code, 403, 'oficina no ve euros');
  const alta = (tipo, ts) => req('POST', '/api/jornada/corregir', { user: 'jefe', body: { user_id: uid, accion: 'alta', tipo, ts, motivo_tipo: 'olvido', motivo: 'prueba' } });
  for (const d of ['2026-09-07', '2026-09-08', '2026-09-09']) { assert.equal((await alta('entrada', d + 'T05:00:00Z')).j.ok, true); await alta('salida', d + 'T15:00:00Z'); }
  // septiembre 2026: 22 días laborables; con 1 h de ordinaria al día → 22 h; fichadas 30 h → 8 h extra
  const cfg = await req('POST', '/api/jornada/extras/config', { user: 'jefe', body: { ordinaria: 60, precios: { [uid]: '13,72' }, resumen: 'horas', gestoria: { email: 'mal', dia: 25 } } });
  assert.equal(cfg.code, 400, 'correo no válido');
  assert.equal((await req('POST', '/api/jornada/extras/config', { user: 'jefe', body: { ordinaria: 60, precios: { [uid]: '13,72' }, resumen: 'horas', gestoria: { email: 'nominas@gestoria.test', dia: 25, mes: 'anterior', auto: true } } })).j.ok, true);
  let r = await req('GET', '/api/jornada/extras?mes=2026-09', { user: 'jefe' });
  let f = r.j.filas.find(x => x.id === uid);
  assert.equal(r.j.laborables, 22);
  assert.equal(f.efectivas, 1800); assert.equal(f.ordinaria, 1320); assert.equal(f.extra, 480);
  assert.equal(f.importe, 109.76); assert.equal(f.coste, 147.46);
  assert.equal(r.j.config.gestoria.email, 'nominas@gestoria.test');
  // cierre y ajuste posterior
  assert.equal((await req('POST', '/api/jornada/extras/cerrar', { user: 'jefe', body: { mes: '2026-09' } })).j.ok, true);
  await alta('entrada', '2026-09-10T05:00:00Z'); await alta('salida', '2026-09-10T07:00:00Z');
  r = await req('GET', '/api/jornada/extras?mes=2026-09', { user: 'jefe' }); f = r.j.filas.find(x => x.id === uid);
  assert.equal(f.cierre.extra, 480); assert.equal(f.extra, 600); assert.equal(f.ajuste, 120);
  // el trabajador: solo horas, su resumen y su PDF
  const mx = await req('GET', '/api/jornada/mi-extras?mes=2026-09', { user: 'meca' });
  assert.equal(mx.j.fila.extra, 480); assert.equal(mx.j.fila.importe, undefined, 'sin euros si el resumen es solo horas');
  assert.ok(mx.j.fila.acumulado >= 480);
  const pdf = await app.inject({ method: 'GET', url: '/api/jornada/mi-extras.pdf?mes=2026-09', headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(pdf.statusCode, 200); assert.equal(pdf.headers['content-type'], 'application/pdf');
  await req('POST', '/api/jornada/extras/config', { user: 'jefe', body: { resumen: 'importe' } });
  assert.equal((await req('GET', '/api/jornada/mi-extras?mes=2026-09', { user: 'meca' })).j.fila.importe, 109.76);
  // exportaciones
  const csv = await app.inject({ method: 'GET', url: '/api/jornada/extras/exportar.csv?mes=2026-09', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.ok(csv.body.includes('MECA') && csv.body.includes('8,00'));
  // envío a la gestoría por n8n
  const http = await import('node:http');
  let correo = null;
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => { correo = { url: rq.url, body: JSON.parse(b) }; rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
  await new Promise(res => falso.listen(0, '127.0.0.1', res));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const env = await req('POST', '/api/jornada/extras/enviar', { user: 'jefe', body: { mes: '2026-09' } });
  assert.equal(env.j.ok, true, JSON.stringify(env.j));
  assert.equal(correo.url, '/webhook/reyman-app-correo'); assert.equal(correo.body.para, 'nominas@gestoria.test');
  assert.equal(correo.body.adjuntos.length, 2); assert.match(correo.body.texto, /MECA: 8,00 h/);
  assert.equal((await req('POST', '/api/jornada/extras/reabrir', { user: 'jefe', body: { mes: '2026-09' } })).code, 409, 'enviado: no se reabre');
  // envío automático el día elegido (mes anterior)
  const J = await import('../server/modules/jornada/routes.js');
  correo = null;
  await J.extrasTareaDiaria(new Date('2026-10-25T10:00:00+02:00'));
  assert.equal(correo, null, 'septiembre ya enviado: no se repite');
  falso.close();
});

test('acuerdo de uso: lo firma cada trabajador al entrar, copia por correo con copia al taller', async () => {
  const zlib = await import('node:zlib');
  // PNG blanco de 480x200 como firma
  const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (tp, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(tp), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const w = 480, h = 200, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = (x + y) % 7 ? 255 : 0; }
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const firma = 'data:image/png;base64,' + png.toString('base64');
  const http = await import('node:http');
  let correo = null;
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => { correo = JSON.parse(b); rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
  await new Promise(res => falso.listen(0, '127.0.0.1', res));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  assert.equal((await req('GET', '/api/acuerdo', { user: 'jefe' })).j.pendiente, false, 'administración no firma');
  const a0 = await req('GET', '/api/acuerdo', { user: 'meca' });
  assert.equal(a0.j.pendiente, true); assert.ok(a0.j.texto.length > 5);
  // correo del trabajador desde Ajustes
  const mid = (await one("SELECT id FROM users WHERE usuario='meca'")).id;
  assert.equal((await req('PATCH', '/api/admin/usuarios/' + mid, { user: 'jefe', body: { config: { email: 'mal' } } })).code, 400);
  assert.equal((await req('PATCH', '/api/admin/usuarios/' + mid, { user: 'jefe', body: { config: { email: 'Meca@Correo.test' } } })).j.ok, true);
  assert.equal((await req('POST', '/api/acuerdo/aceptar', { user: 'meca', body: { acepto: true, datos: false, dispositivo: 'propio', firma } })).code, 400);
  assert.equal((await req('POST', '/api/acuerdo/aceptar', { user: 'meca', body: { acepto: true, datos: true, firma } })).code, 400, 'falta dispositivo');
  assert.equal((await req('POST', '/api/acuerdo/aceptar', { user: 'meca', body: { acepto: true, datos: true, dispositivo: 'propio', firma: 'data:image/png;base64,AAAA' } })).code, 400, 'sin firma');
  const ok = await req('POST', '/api/acuerdo/aceptar', { user: 'meca', body: { acepto: true, datos: true, dispositivo: 'propio', firma } });
  assert.equal(ok.j.ok, true); assert.equal(ok.j.enviado, true);
  assert.equal(correo.para, 'meca@correo.test'); assert.equal(correo.cc, 'talleresreyman@gmail.com');
  assert.equal(correo.adjuntos[0].tipo, 'application/pdf');
  assert.equal((await req('GET', '/api/acuerdo', { user: 'meca' })).j.pendiente, false);
  const lista = await req('GET', '/api/admin/acuerdos', { user: 'jefe' });
  const a = lista.j.acuerdos.find(x => x.user_id === mid);
  assert.equal(a.dispositivo, 'propio'); assert.equal(a.vigente, true); assert.ok(a.enviado_a.includes('meca@correo.test'));
  const pdf = await app.inject({ method: 'GET', url: '/api/admin/acuerdos/' + a.id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(pdf.statusCode, 200); assert.ok(pdf.rawPayload.length > 2000);
  assert.equal((await req('GET', '/api/admin/acuerdos', { user: 'meca' })).code, 403);
  // sin correo propio: va solo al taller
  correo = null;
  const ok2 = await req('POST', '/api/acuerdo/aceptar', { user: 'ofi', body: { acepto: true, datos: true, dispositivo: 'empresa', firma } });
  assert.equal(ok2.j.ok, true); assert.equal(correo.para, 'talleresreyman@gmail.com'); assert.equal(correo.cc, '');
  falso.close();
});

test('vigilante IA: sectores, avisos sin duplicar, botones, topes de gasto y aislamiento entre talleres', async () => {
  // solo administración
  assert.equal((await req('GET', '/api/vigilante', { user: 'ofi' })).code, 403);
  const v0 = await req('GET', '/api/vigilante', { user: 'jefe' });
  assert.equal(v0.j.ok, true); assert.equal(v0.j.config.sectores.ot.activo, true); assert.equal(v0.j.config.sectores.resumen.activo, false);
  // OT esperando recambio desde hace 9 días naturales (≥ 5 laborables, sin fines de semana)
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '900', NumOT: '261900', idSituacion: '13', Estado: '0', Matricula: '1234ABC', Marca: 'SEAT', Modelo: 'IBIZA' },
    { idOT: '901', NumOT: '261901', idSituacion: '7', Estado: '0', Matricula: '5678DEF' }
  ] } });
  const { revisarTenant } = await import('../server/modules/vigilante/routes.js');
  const ta = () => one("SELECT * FROM tenants WHERE slug='a'");
  await revisarTenant(await ta()); // primera vez: empieza a contar
  await q("UPDATE vigilante_ot SET desde = now() - interval '9 days' WHERE ot_id IN ('900','901')");
  let r = await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal(r.j.nuevos, 2, JSON.stringify(r.j));
  r = await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal(r.j.nuevos, 0, 'no se duplica');
  const av = await req('GET', '/api/avisos', { user: 'jefe' });
  const rec = av.j.pendientes.find(a => a.cat === 'vigilante' && /recambio/i.test(a.titulo));
  assert.ok(rec); assert.equal(rec.mat, '1234ABC'); assert.equal(rec.op.length, 3);
  // «Este tipo no»: se silencia la regla y se resuelve sin pasar por n8n
  const b = await req('POST', '/api/avisos/' + rec.id + '/accion', { user: 'jefe', body: { d: 'vig:regla' } });
  assert.equal(b.j.ok, true, JSON.stringify(b.j));
  let v = await req('GET', '/api/vigilante', { user: 'jefe' });
  assert.equal(v.j.silencios.length, 1); assert.equal(v.j.silencios[0].tipo, 'regla');
  // lo que deja de pasar se cierra solo
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '901', NumOT: '261901', idSituacion: '8', Estado: '0', Matricula: '5678DEF' }] } });
  await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:ot.sinmecanico:901' AND estado='hecho'")).n, 1);
  // flujos de n8n: con errores y programado parado; si n8n deja de informar, un solo aviso
  await req('POST', '/api/ingest/datasets/n8n_estado', { key: KEY, body: { filas: [
    { tipo: 'error', id: 'w1', nombre: 'Citas · calendario', n: 4, ultima: new Date().toISOString(), mensaje: 'timeout' },
    { tipo: 'parado', id: 'w2', nombre: 'Recordatorio mensual', ultima: '2026-09-01T07:03:00Z' }
  ] } });
  await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref IN ('vig:s.flujo_error:w1','vig:s.flujo_parado:w2') AND estado='pendiente'")).n, 2);
  await q("UPDATE datasets SET recibido_en = now() - interval '3 hours' WHERE clave='n8n_estado'");
  await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.n8n_mudo' AND estado='pendiente'")).n, 1);
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.flujo_error:w1' AND estado='hecho'")).n, 1);
  // copia fuera del servidor: recién guardada no avisa; más de 36 h sin ninguna, sí; al llegar otra, se cierra
  await req('POST', '/api/ingest/datasets/copia_ok', { key: KEY, body: { filas: [{ archivo: 'reyman-lunes.dump', bytes: 1000 }] } });
  await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.copia'")).n, 0);
  await q("UPDATE datasets SET recibido_en = now() - interval '37 hours' WHERE clave='copia_ok'");
  await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.copia' AND estado='pendiente'")).n, 1);
  await req('POST', '/api/ingest/datasets/copia_ok', { key: KEY, body: { filas: [{ archivo: 'reyman-martes.dump', bytes: 1000 }] } });
  await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.copia' AND estado='hecho'")).n, 1);
  // prueba mensual de restauración fallida: avisa solo en el taller principal
  {
    const fsv = await import('node:fs'), fpc = process.env.ACTUALIZADOR_DIR + '/prueba_copia.txt';
    const { limpiarCacheTenants: lct } = await import('../server/tenants.js');
    fsv.mkdirSync(process.env.ACTUALIZADOR_DIR, { recursive: true });
    fsv.writeFileSync(fpc, 'cuando=2026-12-02T04:23:40+01:00\nestado=error\ndetalle=✗ ATENCIÓN\n');
    await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
    assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.copia_prueba'")).n, 0, 'no es el taller principal');
    await q("UPDATE tenants SET slug='reyman' WHERE slug='a'"); lct();
    await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
    assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.copia_prueba' AND estado='pendiente'")).n, 1);
    fsv.rmSync(fpc);
    await req('POST', '/api/vigilante/revisar', { user: 'jefe' });
    assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref='vig:s.copia_prueba' AND estado='hecho'")).n, 1);
    await q("UPDATE tenants SET slug='a' WHERE slug='reyman'"); lct();
  }
  // volver a avisar
  assert.equal((await req('DELETE', '/api/vigilante/silencios/ot.recambio', { user: 'jefe' })).j.ok, true);
  // apagar un sector y configuración saneada
  r = await req('PUT', '/api/vigilante', { user: 'jefe', body: { sectores: { ot: { activo: false }, resumen: { activo: true, modelo: 'nada' } }, limiteMes: 999 } });
  assert.equal(r.j.config.sectores.ot.activo, false); assert.equal(r.j.config.sectores.resumen.modelo, 'haiku'); assert.equal(r.j.config.limiteMes, 50);
  // IA a través de n8n, con coste anotado y tope
  const http = await import('node:http');
  let pedido = null;
  const falso = http.createServer((rq, rs) => { let s = ''; rq.on('data', d => s += d); rq.on('end', () => { pedido = { url: rq.url, b: JSON.parse(s) }; rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify({ ok: true, texto: '• Todo en orden', usage: { input_tokens: 1000, output_tokens: 200 } })); }); });
  await new Promise(res => falso.listen(0, '127.0.0.1', res));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  r = await req('POST', '/api/vigilante/probar/resumen', { user: 'jefe' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.equal(pedido.url, '/webhook/reyman-app-ia'); assert.equal(pedido.b.modelo, 'claude-haiku-5-5');
  assert.ok(Math.abs(r.j.coste - 0.0002) < 1e-9);
  v = await req('GET', '/api/vigilante', { user: 'jefe' });
  assert.ok(v.j.gasto.hoy >= 1, 'por la mañana también puede correr el resumen automático');
  assert.ok((await req('GET', '/api/avisos', { user: 'jefe' })).j.info.some(a => a.titulo === '🛡️ Resumen del día'));
  await req('PUT', '/api/vigilante', { user: 'jefe', body: { limiteDia: 1 } });
  r = await req('POST', '/api/vigilante/probar/resumen', { user: 'jefe' });
  assert.equal(r.code, 502); assert.match(r.j.error, /Tope/);
  assert.equal((await one("SELECT count(*)::int n FROM avisos WHERE ref LIKE 'vig:limite:%'")).n, 1);
  // el otro taller no ve nada de esto
  const otro = await req('GET', '/api/vigilante', { user: 'otro', host: 'b.test' });
  assert.equal(otro.j.gasto.hoy, 0); assert.equal(otro.j.silencios.length, 0);
  falso.close();
});

test('indicadores de taller: presencia por turnos − ausencias, reparto de horas vendidas, no productivo, desvíos, permisos y exportaciones', async () => {
  const ta = await one("SELECT * FROM tenants WHERE slug='a'");
  const meca = await one("SELECT id FROM users WHERE usuario='meca' AND tenant_id=$1", [ta.id]);
  const jefe = await one("SELECT id FROM users WHERE usuario='jefe' AND tenant_id=$1", [ta.id]);
  // solo administración y oficina
  assert.equal((await req('GET', '/api/indicadores?mes=2026-09', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/indicadores?mes=2026-09', { user: 'ofi' })).j.ok, true);
  // turnos L-J 8 h y V 7 h; septiembre 2026: 18 días de L-J y 4 viernes = 172 h; ausencia lunes 28 y martes 29 (−16 h) = 156 h
  await q(`INSERT INTO jornada_calendario(tenant_id,user_id,minutos,desde) VALUES ($1,$2,'{"1":480,"2":480,"3":480,"4":480,"5":420,"6":0,"7":0}','2026-01-01')`, [ta.id, meca.id]);
  let r = await req('POST', '/api/indicadores/ausencias', { user: 'jefe', body: { user_id: meca.id, tipo: 'vacaciones', desde: '2026-09-28', hasta: '2026-09-29' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  // oficina (planificación) también apunta ausencias, desde Plan → Carga; el mecánico no
  const rOfi = await req('POST', '/api/indicadores/ausencias', { user: 'ofi', body: { user_id: meca.id, tipo: 'baja', desde: '2026-09-01', hasta: '2026-09-01' } });
  assert.equal(rOfi.code, 200, 'oficina apunta ausencias');
  assert.equal((await req('DELETE', '/api/indicadores/ausencias/' + rOfi.j.id, { user: 'ofi' })).j.ok, true);
  assert.equal((await req('POST', '/api/indicadores/ausencias', { user: 'meca', body: { user_id: meca.id, tipo: 'baja', desde: '2026-09-01', hasta: '2026-09-01' } })).code, 400, 'el mecánico no apunta días pasados');
  // fichajes: OT A1 10 h el mecánico y 5 h el jefe; 2 h de limpieza (sin OT); 1 cierre automático
  await q(`INSERT INTO fichajes(tenant_id,user_id,ot_id,ot_num,matricula,linea_id,linea_txt,inicio,fin,cierre) VALUES
    ($1,$2,'A1','26001','1111AAA','1','FRENOS','2026-09-10T06:00:00Z','2026-09-10T16:00:00Z','auto'),
    ($1,$3,'A1','26001','1111AAA','1','FRENOS','2026-09-11T06:00:00Z','2026-09-11T11:00:00Z','parada'),
    ($1,$2,'NP','','','limpieza','Limpieza / orden','2026-09-15T06:00:00Z','2026-09-15T08:00:00Z','parada')`, [ta.id, meca.id, jefe.id]);
  // horas vendidas desde OFICINA2 (igual que llegan por n8n): A1 12 h y B1 3 h sin fichajes
  const cab = 'idOT;NumOT;Matricula;Mes;Fecha;idLinea;Codigo;Descripcion;TipoArticulo;TipoDesc;Horas;Importe\n';
  r = await req('POST', '/api/ingest/datasets/ots_horas_vendidas', { key: KEY, ct: 'text/csv', body: cab + 'A1;26001;1111AAA;2026-09;2026-09-20;10;MO1;MANO DE OBRA;MO;Mano de obra;12,00;678,00\nB1;26002;2222BBB;2026-09;2026-09-21;5;MO1;MANO DE OBRA;MO;Mano de obra;3;169,5\n' });
  assert.equal(r.j.filas, 2, JSON.stringify(r.j));
  // otro taller no ve estos datos
  assert.equal((await req('GET', '/api/indicadores?mes=2026-09', { user: 'otro', host: 'b.test' })).j.resumen.vendidas, 0);
  const d = (await req('GET', '/api/indicadores?mes=2026-09', { user: 'jefe' })).j;
  const m = d.mecanicos.find(x => x.id === meca.id);
  assert.equal(m.presencia, 156); assert.equal(m.ausencia, 16);
  assert.equal(m.fichadasOT, 10); assert.equal(m.noProductivo, 2); assert.deepEqual(m.np, { limpieza: 2 });
  assert.equal(m.vendidas, 8, 'A1: 12 h × 10/15');
  assert.equal(m.eficiencia, 80); assert.equal(m.ocupacion, 6.4); assert.equal(m.productividad, 5.1); assert.equal(m.autos, 1);
  assert.equal(d.resumen.vendidas, 15); assert.deepEqual(d.resumen.sinFichar, { horas: 3, ots: 1 });
  assert.equal(d.desvios.length, 1); assert.equal(d.desvios[0].diferencia, 3);
  assert.equal(d.facturacion.importe, 847.5, '15 h × 56,50');
  assert.ok(d.mecanicos.every(x => x.id !== jefe.id), 'el administrador no entra salvo que se marque');
  // presencia del taller a mano y coste de personal del mes
  assert.equal((await req('PUT', '/api/indicadores/mes/2026-09', { user: 'jefe', body: { coste_personal: '9000', presencia_h: '300' } })).j.ok, true);
  const d2 = (await req('GET', '/api/indicadores?mes=2026-09', { user: 'jefe' })).j;
  assert.equal(d2.resumen.presencia, 300); assert.equal(d2.resumen.productividad, 5); assert.equal(d2.mes.coste_personal, 9000);
  // un nuevo envío del mismo mes sustituye las líneas
  await req('POST', '/api/ingest/datasets/ots_horas_vendidas', { key: KEY, ct: 'text/csv', body: cab + 'A1;26001;1111AAA;2026-09;2026-09-20;10;MO1;MANO DE OBRA;MO;Mano de obra;14;791\n' });
  assert.equal((await req('GET', '/api/indicadores?mes=2026-09', { user: 'jefe' })).j.resumen.vendidas, 14);
  // configuración: incluir al jefe y objetivo
  r = await req('PUT', '/api/indicadores/config', { user: 'jefe', body: { objetivo: 85, ambar: 75, precioHora: 56.5, usuarios: [meca.id] } });
  assert.equal(r.j.ok, true);
  assert.equal((await req('PUT', '/api/indicadores/config', { user: 'jefe', body: { objetivo: 70, ambar: 80 } })).code, 400);
  // semana, evolución, exportaciones y PDF
  const sem = (await req('GET', '/api/indicadores?semana=2026-09-10', { user: 'jefe' })).j;
  assert.equal(sem.periodo.desde, '2026-09-07'); assert.equal(sem.mecanicos[0].fichadasOT, 10);
  assert.equal((await req('GET', '/api/indicadores/evolucion', { user: 'jefe' })).j.meses.length, 12);
  const x = await app.inject({ method: 'GET', url: '/api/indicadores/exportar-ot.csv?mes=2026-09', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.match(x.body, /26001;1111AAA;2026-09-20;14;15;1;/);
  const f = await app.inject({ method: 'GET', url: '/api/indicadores/exportar-fichajes.csv?mes=2026-09', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.match(f.body, /No productivo/); assert.match(f.body, /automático/);
  const pdf = await app.inject({ method: 'GET', url: '/api/indicadores/informe.pdf?mes=2026-09', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(pdf.headers['content-type'], 'application/pdf'); assert.ok(pdf.rawPayload.slice(0, 4).toString() === '%PDF');
});

test('fichaje sin OT: actividad obligatoria, comentario en «Otros» y para lo que estaba en marcha', async () => {
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: 'NP', linea_id: 'nada' } })).code, 400);
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: 'NP', linea_id: 'otros' } })).code, 400);
  const r = await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: 'NP', linea_id: 'otros', comentario: 'esperando grúa' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.activo.linea, 'Otros · esperando grúa');
  const r2 = await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: 'NP', linea_id: 'limpieza' } });
  assert.equal(r2.j.parado.linea_id, 'otros');
  assert.equal((await req('POST', '/api/tiempos/parar', { user: 'meca' })).j.ok, true);
});

test('ayuda: cada rol su manual, oficina y administración ven los demás, y PDF', async () => {
  const m = await req('GET', '/api/ayuda', { user: 'meca' });
  assert.equal(m.j.version, 'mecanico'); assert.deepEqual(m.j.versiones.map(v => v.k), ['mecanico']);
  assert.ok(m.j.capitulos.some(c => c.id === 'fichar')); assert.ok(!m.j.capitulos.some(c => c.id === 'avisos' || c.id === 'indicadores'));
  assert.equal((await req('GET', '/api/ayuda?version=admin', { user: 'meca' })).code, 403);
  const o = await req('GET', '/api/ayuda', { user: 'ofi' });
  assert.equal(o.j.version, 'oficina'); assert.deepEqual(o.j.versiones.map(v => v.k), ['oficina', 'mecanico']);
  assert.ok(o.j.capitulos.some(c => c.id === 'indicadores')); assert.ok(!o.j.capitulos.some(c => c.id === 'usuarios'));
  const a = await req('GET', '/api/ayuda', { user: 'jefe' });
  assert.equal(a.j.version, 'admin'); assert.equal(a.j.versiones.length, 3); assert.ok(a.j.capitulos.some(c => c.id === 'vigilante'));
  for (const [u, v] of [['meca', 'mecanico'], ['ofi', 'oficina'], ['jefe', 'admin']]) {
    const p = await app.inject({ method: 'GET', url: '/api/ayuda/manual.pdf?version=' + v, headers: { host: 'a.test', cookie: cookies[u] } });
    assert.equal(p.statusCode, 200); assert.equal(p.rawPayload.slice(0, 4).toString(), '%PDF');
  }
});

test('taller: notas de la OT, aviso de coche terminado (para el fichaje y no se duplica) y móvil del usuario', async () => {
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '700', NumOT: '261700', idSituacion: '8', Estado: '0', Matricula: '7000AAA', Marca: 'SEAT', Modelo: 'IBIZA' }] } });
  await req('POST', '/api/ingest/datasets/ots_trabajos', { key: KEY, body: { filas: [{ idOT: '700', idLinea: '1', Trabajo: 'FRENOS', Minutos: '60' }] } });
  // por defecto se exige el control de calidad en cada OT; en esta se quita desde la OT (solo oficina y administración)
  assert.equal((await req('POST', '/api/taller/700/terminado', { user: 'meca', body: {} })).code, 409);
  assert.equal((await req('POST', '/api/taller/700/calidad/exigir', { user: 'meca', body: { exigir: false } })).code, 403);
  assert.equal((await req('POST', '/api/taller/700/calidad/exigir', { user: 'jefe', body: { exigir: false } })).j.ok, true);
  assert.equal((await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(o => o.id === '700').calidadExigida, false);
  assert.equal((await req('POST', '/api/taller/700/nota', { user: 'meca', body: { texto: '' } })).code, 400);
  assert.equal((await req('POST', '/api/taller/999/nota', { user: 'meca', body: { texto: 'x' } })).code, 404);
  assert.equal((await req('POST', '/api/taller/700/nota', { user: 'meca', body: { texto: 'Falta la pastilla trasera' } })).j.ok, true);
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '700', linea_id: '1' } })).j.ok, true);
  let r = await req('POST', '/api/taller/700/terminado', { user: 'meca', body: { nota: 'Probado en carretera' } });
  assert.equal(r.j.ok, true); assert.equal(r.j.parado, true, 'para el trabajo en marcha en ese coche');
  await req('POST', '/api/taller/700/terminado', { user: 'meca', body: {} });
  const av = await all("SELECT * FROM avisos WHERE ref='term:700'");
  assert.equal(av.length, 1, 'no se duplica'); assert.match(av[0].titulo, /terminado · 7000AAA/); assert.equal(av[0].categoria, 'presupuestos');
  const t = (await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(o => o.id === '700');
  assert.equal(t.notas.length, 3); assert.equal(t.notas.filter(n => n.tipo === 'terminado').length, 2);
  // el otro taller no ve las notas
  assert.equal((await one("SELECT count(*)::int n FROM ot_notas n JOIN tenants t ON t.id=n.tenant_id WHERE t.slug='b'")).n, 0);
  // móvil del usuario
  const u = await one("SELECT id FROM users WHERE usuario='meca'");
  assert.equal((await req('PATCH', '/api/admin/usuarios/' + u.id, { user: 'jefe', body: { config: { movil: '12345' } } })).code, 400);
  assert.equal((await req('PATCH', '/api/admin/usuarios/' + u.id, { user: 'jefe', body: { config: { movil: '+34 611 222 333' } } })).j.ok, true);
  assert.equal((await one('SELECT config FROM users WHERE id=$1', [u.id])).config.movil, '611222333');
});

test('Mi área: comunicados, documentos, firma estampada en el PDF y copia a OneDrive', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  // un mecánico no gestiona
  assert.equal((await req('GET', '/api/personal/gestion', { user: 'meca' })).code, 403);
  // comunicado a todos (sin n8n: el correo falla pero queda en la app)
  let r = await req('POST', '/api/personal/comunicados', { user: 'jefe', body: { titulo: 'Hola', cuerpo: 'Texto **importante**', destinos: 'todos' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.ok(r.j.destinatarios >= 3);
  let p = await req('GET', '/api/personal', { user: 'meca' });
  assert.equal(p.j.comunicados.length, 1);
  assert.equal((await req('GET', '/api/personal/resumen', { user: 'meca' })).j.sin_leer, 1);
  await req('POST', '/api/personal/comunicados/' + p.j.comunicados[0].id + '/leido', { user: 'meca' });
  assert.equal((await req('GET', '/api/personal/resumen', { user: 'meca' })).j.sin_leer, 0);
  // el otro taller no lo ve
  assert.equal((await req('GET', '/api/personal', { user: 'otro', host: 'b.test' })).j.comunicados.length, 0);
  // programado: no sale hasta su hora
  r = await req('POST', '/api/personal/comunicados', { user: 'jefe', body: { titulo: 'Luego', cuerpo: 'x', destinos: [meca.id], programado: new Date(Date.now() + 3600e3).toISOString() } });
  assert.ok(r.j.programado);
  assert.equal((await req('GET', '/api/personal', { user: 'meca' })).j.comunicados.length, 1);
  await q("UPDATE comunicados SET programado_para=now() - interval '1 minute' WHERE id=$1", [r.j.id]);
  const { enviarProgramados } = await import('../server/modules/personal/routes.js');
  assert.equal(await enviarProgramados(), 1);
  assert.equal((await req('GET', '/api/personal', { user: 'meca' })).j.comunicados.length, 2);

  // documento para firmar
  const doc = await PDFDocument.create(); doc.addPage([595, 842]).drawText('Contrato de prueba', { x: 50, y: 780 });
  const base64 = Buffer.from(await doc.save()).toString('base64');
  r = await req('POST', '/api/personal/docs', { user: 'meca', body: {} });
  assert.equal(r.code, 403);
  r = await req('POST', '/api/personal/docs', { user: 'ofi', body: { titulo: 'Contrato', categoria: 'contrato', firma: 'conformidad', usuarios: [meca.id], tipo: 'application/pdf', nombre: 'c.pdf', base64 } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const id = r.j.docs[0];
  p = await req('GET', '/api/personal', { user: 'meca' });
  assert.equal(p.j.documentos[0].firma_tipo, 'conformidad');
  assert.equal((await req('GET', '/api/personal/resumen', { user: 'meca' })).j.por_firmar, 1);
  // nadie más lo puede abrir
  assert.equal((await req('GET', '/api/personal/docs/' + id + '/archivo', { user: 'otro', host: 'b.test' })).code, 404);
  const png = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='.padEnd(900, 'A');
  // sin abrirlo no se firma
  r = await req('POST', '/api/personal/docs/' + id + '/firmar', { user: 'meca', body: { acepto: true, firma: png } });
  assert.equal(r.code, 400); assert.match(r.j.error, /Abre/);
  const ab = await app.inject({ method: 'GET', url: '/api/personal/docs/' + id + '/archivo', headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(ab.statusCode, 200); assert.equal(ab.headers['content-type'], 'application/pdf');
  // firma con un PNG real pequeño
  const sharpPng = 'data:image/png;base64,' + (await (async () => {
    const zlib = await import('node:zlib');
    const w = 200, h = 60, raw = crypto.randomBytes((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) raw[y * (w * 4 + 1)] = 0;
    const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (tp, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(tp), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
  })());
  r = await req('POST', '/api/personal/docs/' + id + '/firmar', { user: 'meca', body: { acepto: true, firma: sharpPng } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const f = await app.inject({ method: 'GET', url: '/api/personal/docs/' + id + '/archivo', headers: { host: 'a.test', cookie: cookies.meca } });
  const firmado = await PDFDocument.load(f.rawPayload);
  assert.equal(firmado.getPageCount(), 2, 'se añade la hoja de firma');
  const fila = await one('SELECT * FROM personal_docs WHERE id=$1', [id]);
  assert.ok(fila.firmado_en && fila.hash_firmado && fila.hash_firmado !== fila.hash);
  assert.equal((await req('GET', '/api/personal/resumen', { user: 'meca' })).j.por_firmar, 0);
  // n8n: pendientes de copiar (original y firmado) y confirmación
  let pend = (await req('GET', '/api/ingest/personal/pendientes', { key: KEY })).j.documentos;
  assert.equal(pend.length, 2);
  assert.ok(pend[0].ruta.startsWith('PERSONAL TRABAJADORES/MECA/Contratos/'));
  for (const x of pend) assert.equal((await req('POST', '/api/ingest/personal/' + x.id + '/copiado', { key: KEY, body: { version: x.version, ruta: x.ruta } })).j.ok, true);
  assert.equal((await req('GET', '/api/ingest/personal/pendientes', { key: KEY })).j.documentos.length, 0);
  // gestión: estado
  const g = await req('GET', '/api/personal/gestion', { user: 'jefe' });
  assert.ok(g.j.documentos[0].firmado);
  assert.ok(g.j.comunicados.length >= 3);
});

test('verificación en dos pasos: obligatoria para administración y oficina, no para mecánicos', async () => {
  const { codigoTotp, pasoActual } = await import('../server/modules/seguridad/routes.js');
  // el mecánico entra solo con PIN
  let r = await req('POST', '/api/entrar', { body: { usuario: 'meca', pin: '1234' } });
  assert.equal(r.j.mfa, null);
  // el jefe: PIN correcto pero queda pendiente de verificar
  r = await req('POST', '/api/entrar', { body: { usuario: 'jefe', pin: '1234' } });
  assert.equal(r.j.mfa, 'verificar');
  const ck = [].concat(r.r.headers['set-cookie'])[0].split(';')[0];
  const conCk = (m, u, body, extra = '') => app.inject({ method: m, url: u, payload: body, headers: { host: 'a.test', cookie: ck + extra } }).then(x => ({ code: x.statusCode, j: JSON.parse(x.body || '{}'), r: x }));
  assert.equal((await conCk('GET', '/api/yo')).j.mfa, 'verificar');
  const bloq = await conCk('GET', '/api/personal/gestion');
  assert.equal(bloq.code, 403); assert.equal(bloq.j.mfa, true);
  // código incorrecto
  assert.equal((await conCk('POST', '/api/2fa/verificar', { codigo: '000000' })).code, 401);
  // código bueno (el siguiente intervalo, el actual ya se usó al configurar) y "confiar en este dispositivo"
  const v = await conCk('POST', '/api/2fa/verificar', { codigo: codigoTotp(secretos.jefe, pasoActual() + 1), recordar: true });
  assert.equal(v.j.ok, true, JSON.stringify(v.j));
  assert.ok((await conCk('GET', '/api/yo')).j.modulos);
  // el mismo código no vale dos veces
  const conf = [].concat(v.r.headers['set-cookie']).find(c => c.startsWith('rey_conf=')).split(';')[0];
  // entrando otra vez desde el dispositivo de confianza no se pide
  r = await app.inject({ method: 'POST', url: '/api/entrar', payload: { usuario: 'jefe', pin: '1234' }, headers: { host: 'a.test', cookie: conf } });
  assert.equal(JSON.parse(r.body).mfa, null);
  // código de recuperación (un solo uso)
  r = await req('POST', '/api/entrar', { body: { usuario: 'ofi', pin: '1234' } });
  const ck2 = [].concat(r.r.headers['set-cookie'])[0].split(';')[0];
  const rec = recuperacion.ofi[0];
  let x = await app.inject({ method: 'POST', url: '/api/2fa/verificar', payload: { codigo: rec }, headers: { host: 'a.test', cookie: ck2 } });
  assert.equal(JSON.parse(x.body).quedan, 7);
  r = await req('POST', '/api/entrar', { body: { usuario: 'ofi', pin: '1234' } });
  const ck3 = [].concat(r.r.headers['set-cookie'])[0].split(';')[0];
  x = await app.inject({ method: 'POST', url: '/api/2fa/verificar', payload: { codigo: rec }, headers: { host: 'a.test', cookie: ck3 } });
  assert.equal(x.statusCode, 401, 'el código de recuperación ya se usó');
  // administración reinicia la verificación de oficina
  const ofi = await one("SELECT id FROM users WHERE usuario='ofi'");
  assert.equal((await req('POST', '/api/admin/usuarios/' + ofi.id + '/reiniciar-2fa', { user: 'jefe' })).j.ok, true);
  assert.equal((await one('SELECT mfa_activo_en FROM users WHERE id=$1', [ofi.id])).mfa_activo_en, null);
});

test('modo tablet: autorizar, solo mecánicos, una sesión por tablet, sin push, cierre al quitarla y aislamiento entre talleres', async () => {
  const conTab = (m, u, { tab, body, cookie, host = 'a.test' } = {}) => app.inject({ method: m, url: u, payload: body, headers: Object.assign({ host }, tab ? { 'x-tablet': tab } : {}, cookie ? { cookie } : {}) })
    .then(x => ({ code: x.statusCode, j: JSON.parse(x.body || '{}'), r: x }));
  // solo administración la autoriza
  assert.equal((await req('POST', '/api/admin/tablets', { user: 'meca', body: { nombre: 'X' } })).code, 403);
  const alta = await req('POST', '/api/admin/tablets', { user: 'jefe', body: { nombre: 'Tablet del taller' } });
  assert.equal(alta.j.ok, true, JSON.stringify(alta.j));
  assert.match(alta.j.enlace, /\/tablet#tab_/); assert.match(alta.j.qr, /<svg/);
  const tab = alta.j.enlace.split('#')[1];
  // en la tablet solo aparecen los mecánicos y no hay notificaciones
  let p = await conTab('GET', '/api/publico', { tab });
  assert.equal(p.j.tablet.nombre, 'Tablet del taller'); assert.equal(p.j.vapid, null);
  const enTablet = p.j.usuarios.map(u => u.usuario);
  assert.ok(enTablet.includes('meca') && !enTablet.includes('jefe') && !enTablet.includes('ofi'), enTablet.join(','));
  // desde un móvil normal salen todos
  assert.ok((await conTab('GET', '/api/publico')).j.usuarios.length >= 3);
  // otro taller no reconoce la tablet
  assert.equal((await conTab('GET', '/api/publico', { tab, host: 'b.test' })).j.tabletInvalida, true);
  // administración no entra desde la tablet
  assert.equal((await conTab('POST', '/api/entrar', { tab, body: { usuario: 'jefe', pin: '1234' } })).code, 403);
  // el mecánico entra: sesión corta, marcada como tablet, sin push
  let e = await conTab('POST', '/api/entrar', { tab, body: { usuario: 'meca', pin: '1234' } });
  assert.equal(e.j.ok, true, JSON.stringify(e.j));
  const ck = [].concat(e.r.headers['set-cookie'])[0].split(';')[0];
  const ses = await one('SELECT * FROM sessions WHERE tablet_id IS NOT NULL ORDER BY id DESC LIMIT 1');
  assert.ok(new Date(ses.expires_at) - Date.now() < 13 * 3600e3);
  let yo = await conTab('GET', '/api/yo', { cookie: ck });
  assert.equal(yo.j.tablet.inactividad, 90); assert.equal(yo.j.push, false);
  assert.equal((await conTab('POST', '/api/push/suscribir', { cookie: ck, body: { subscription: { endpoint: 'https://x.test/1', keys: { p256dh: 'a', auth: 'b' } } } })).code, 400);
  // entrar otra vez en la tablet cierra la sesión anterior (solo una abierta por tablet)
  e = await conTab('POST', '/api/entrar', { tab, body: { usuario: 'meca', pin: '1234' } });
  const ck2 = [].concat(e.r.headers['set-cookie'])[0].split(';')[0];
  assert.equal((await conTab('GET', '/api/yo', { cookie: ck })).code, 401);
  assert.equal((await one('SELECT count(*)::int AS n FROM sessions WHERE tablet_id=$1', [ses.tablet_id])).n, 1);
  // la sesión del móvil del mecánico sigue intacta
  assert.equal((await req('GET', '/api/yo', { user: 'meca' })).j.ok, true);
  // tiempo de cierre configurable
  assert.equal((await req('PATCH', '/api/admin/tablets/' + ses.tablet_id, { user: 'jefe', body: { inactividad: 7 } })).code, 400);
  assert.equal((await req('PATCH', '/api/admin/tablets/' + ses.tablet_id, { user: 'jefe', body: { inactividad: 120 } })).j.ok, true);
  assert.equal((await conTab('GET', '/api/yo', { cookie: ck2 })).j.tablet.inactividad, 120);
  const lista = await req('GET', '/api/admin/tablets', { user: 'jefe' });
  assert.ok(lista.j.tablets[0].ultimo_uso);
  // al quitar la tablet se cierra su sesión y ya no deja entrar
  assert.equal((await req('POST', '/api/admin/tablets/' + ses.tablet_id + '/baja', { user: 'jefe' })).j.ok, true);
  assert.equal((await conTab('GET', '/api/yo', { cookie: ck2 })).code, 401);
  const no = await conTab('POST', '/api/entrar', { tab, body: { usuario: 'meca', pin: '1234' } });
  assert.equal(no.code, 401); assert.equal(no.j.tabletInvalida, true);
  const hist = await all("SELECT accion, detalle FROM auditoria WHERE accion LIKE 'tablet_%' OR (accion='entrar' AND detalle ? 'tablet')");
  assert.ok(hist.some(h => h.accion === 'tablet_alta') && hist.some(h => h.accion === 'tablet_baja') && hist.some(h => h.accion === 'entrar'));
});

test('usuario de prueba: sin acuerdo, sin avisos ni notificaciones, fuera de indicadores y entra en la tablet', async () => {
  const rol = await one("SELECT r.id FROM roles r JOIN tenants t ON t.id=r.tenant_id WHERE t.slug='a' AND r.clave='mecanico'");
  const c = await req('POST', '/api/admin/usuarios', { user: 'jefe', body: { usuario: 'prueba', nombre: 'Prueba', role_id: rol.id, config: { prueba: true } } });
  assert.equal(c.j.ok, true, JSON.stringify(c.j));
  await login('prueba');
  assert.equal((await req('GET', '/api/acuerdo', { user: 'prueba' })).j.pendiente, false);
  assert.equal((await req('GET', '/api/yo', { user: 'prueba' })).j.yo.prueba, true);
  assert.ok((await req('GET', '/api/publico')).j.usuarios.find(u => u.usuario === 'prueba').prueba);
  const { mecanicos } = await import('../server/modules/indicadores/routes.js');
  const t = await one("SELECT * FROM tenants WHERE slug='a'");
  assert.ok(!(await mecanicos(t)).ids.includes(c.j.id));
  // limpiar lo que ha hecho: fichajes anulados, notas y fotos borradas
  await q("INSERT INTO fichajes(tenant_id,user_id,ot_id,ot_num,inicio,fin) VALUES ($1,$2,'99','99',now()-interval '1 hour',now()), ($1,$2,'99','99',now(),NULL)", [t.id, c.j.id]);
  await q("INSERT INTO ot_notas(tenant_id,ot_id,user_id,texto) VALUES ($1,'99',$2,'🧪 PRUEBA · hola')", [t.id, c.j.id]);
  assert.equal((await req('POST', '/api/admin/usuarios/' + c.j.id + '/limpiar-prueba', { user: 'meca' })).code, 403);
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  assert.equal((await req('POST', '/api/admin/usuarios/' + meca.id + '/limpiar-prueba', { user: 'jefe' })).code, 400, 'un usuario real no se limpia');
  const l = await req('POST', '/api/admin/usuarios/' + c.j.id + '/limpiar-prueba', { user: 'jefe' });
  assert.equal(l.j.ok, true, JSON.stringify(l.j)); assert.equal(l.j.fichajes, 2); assert.equal(l.j.notas, 1);
  assert.equal((await one('SELECT count(*)::int AS n FROM fichajes WHERE user_id=$1 AND NOT anulado', [c.j.id])).n, 0);
  assert.equal((await one('SELECT count(*)::int AS n FROM ot_notas WHERE user_id=$1', [c.j.id])).n, 0);
  assert.equal((await req('GET', '/api/yo', { user: 'prueba' })).code, 401, 'se cierra su sesión');
  await login('prueba').catch(() => {});
  const ent = await req('POST', '/api/entrar', { body: { usuario: 'prueba', pin: '1234' } });
  cookies.prueba = [].concat(ent.r.headers['set-cookie'])[0].split(';')[0];
  // quitar la marca: vuelve a ser un usuario normal
  assert.equal((await req('PATCH', '/api/admin/usuarios/' + c.j.id, { user: 'jefe', body: { config: { prueba: false } } })).j.ok, true);
  assert.equal((await req('GET', '/api/acuerdo', { user: 'prueba' })).j.pendiente, true);
  await req('PATCH', '/api/admin/usuarios/' + c.j.id, { user: 'jefe', body: { activo: false } });
});

test('documentos del taller: todos consultan y suben; cada uno quita lo suyo; copia a OneDrive', async () => {
  const pdf = Buffer.from('%PDF-1.4 prueba').toString('base64');
  let r = await req('POST', '/api/biblioteca', { user: 'meca', body: { titulo: 'Esquema cierre', categoria: 'esquemas', marca: 'VW Golf', nombre: 'esquema.pdf', tipo: 'application/pdf', base64: pdf } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const id = r.j.id;
  assert.equal((await req('POST', '/api/biblioteca', { user: 'meca', body: { nombre: 'x.exe', tipo: 'application/x-msdownload', base64: pdf } })).code, 400);
  const l = await req('GET', '/api/biblioteca', { user: 'jefe' });
  assert.equal(l.j.documentos[0].titulo, 'Esquema cierre');
  assert.equal(l.j.documentos[0].puedeQuitar, true, 'administración gestiona');
  assert.equal((await req('GET', '/api/biblioteca', { user: 'otro', host: 'b.test' })).j.documentos.length, 0);
  const a = await app.inject({ method: 'GET', url: '/api/biblioteca/' + id + '/archivo', headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(a.statusCode, 200); assert.equal(a.headers['content-type'], 'application/pdf');
  // n8n
  const p = (await req('GET', '/api/ingest/biblioteca/pendientes', { key: KEY })).j.documentos;
  assert.ok(p[0].ruta.startsWith('DOCUMENTACION TALLER/Esquemas eléctricos/Esquema cierre - VW Golf'));
  assert.equal((await req('POST', '/api/ingest/biblioteca/' + id + '/copiado', { key: KEY, body: { ruta: p[0].ruta } })).j.ok, true);
  assert.equal((await req('GET', '/api/ingest/biblioteca/pendientes', { key: KEY })).j.documentos.length, 0);
  // otro mecánico no puede quitarlo; quien lo subió sí
  assert.equal((await req('DELETE', '/api/biblioteca/' + id, { user: 'meca' })).j.ok, true);
  assert.equal((await req('GET', '/api/biblioteca', { user: 'meca' })).j.documentos.length, 0);
});

test('OT: documentos asociados y datos del vehículo en la ficha', async () => {
  const pdf = Buffer.from('%PDF-1.4 prueba').toString('base64');
  await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;FechaEntrada;FechaPrevistaEntrega;Averia;NombreCliente;Estado\n1;1-A-OT1;8;1111AAA;SEAT;LEON;;;Ruido;Cliente Uno;0' });
  let r = await req('POST', '/api/biblioteca', { user: 'meca', body: { titulo: 'Esquema OT1', categoria: 'esquemas', ot_id: '1', nombre: 'e.pdf', tipo: 'application/pdf', base64: pdf } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.equal((await req('POST', '/api/biblioteca', { user: 'meca', body: { titulo: 'x', ot_id: '999', nombre: 'e.pdf', tipo: 'application/pdf', base64: pdf } })).code, 400, 'OT no abierta');
  const l = (await req('GET', '/api/biblioteca?ot=1', { user: 'meca' })).j;
  assert.equal(l.documentos.length, 1); assert.equal(l.documentos[0].ot.mat, '1111AAA');
  assert.ok(l.ots.some(o => o.id === '1'));
  // ficha del vehículo
  await req('POST', '/api/ingest/datasets/ots_vehiculos.csv', { key: KEY, ct: 'text/csv',
    body: 'idVehiculo;Matricula;Bastidor;Color;MedidaNeumatico;CodigoLlave;NumPoliza;FechaPrimeraMatriculacion;CampoRaro\n7;1111AAA;VSSZZZ1;GRIS;205/55 R16;K123;P999;2021-12-22;algo' });
  const jefe = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(o => o.id === '1');
  assert.equal(jefe.docs, 1);
  const t = Object.fromEntries(jefe.vehiculo.campos.map(c => [c.t, c.v]));
  assert.equal(t['Bastidor / VIN'], 'VSSZZZ1'); assert.equal(t['Código de llave'], 'K123'); assert.equal(t['Primera matriculación'], '22/12/2021');
  assert.ok(jefe.vehiculo.otros.some(c => c.t === 'CampoRaro'));
  const meca = (await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(o => o.id === '1');
  const m = Object.fromEntries(meca.vehiculo.campos.map(c => [c.t, c.v]));
  assert.equal(m['Color'], 'GRIS'); assert.equal(m['Código de llave'], undefined, 'los códigos solo los ve oficina'); assert.equal(m['Nº de póliza'], undefined);
});

test('OT: enviar al cliente sus documentos (OR/PRE/ALB/FACT) por WhatsApp vía n8n', async () => {
  await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;NombreCliente;CodigoCliente;Movil;DocPresupuesto;Estado\n5;1-A-261459;8;2222BBB;SEAT;IBIZA;Fernando;6470;620111222;PRE 260668;0\n6;1-A-261460;8;3333CCC;SEAT;IBIZA;Sin movil;6471;;;0' });
  assert.equal((await req('GET', '/api/taller/5/docs-cliente', { user: 'meca' })).code, 403, 'el mecánico no envía documentos');
  const http = await import('node:http');
  const pedidos = [];
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
    const body = JSON.parse(b); pedidos.push({ url: rq.url, clave: rq.headers['x-reyman-app'], body });
    if (body.accion === 'ver') { rs.writeHead(200, { 'Content-Type': 'application/pdf' }); return rs.end('%PDF-1.4 x'); }
    rs.writeHead(200, { 'Content-Type': 'application/json' });
    rs.end(JSON.stringify(body.accion === 'listar' ? { ok: true, carpetas: ['6470_FERNANDO'], archivos: [
      { id: 'a1', nombre: 'OR 1_A_261459.pdf', tipo: 'OR', fecha: '2026-11-03T14:00:00Z' }, { id: 'a2', nombre: 'PRE 260668.pdf', tipo: 'PRE' }, { id: 'a3', nombre: 'ALB 26_260574.pdf', tipo: 'ALB' }] }
      : { ok: true, plantilla: true, msg: 'Enviado por WhatsApp (con plantilla)' }));
  }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const l = await req('GET', '/api/taller/5/docs-cliente', { user: 'jefe' });
  assert.equal(l.j.ok, true, JSON.stringify(l.j)); assert.equal(l.j.movil, '34620111222');
  assert.deepEqual(l.j.archivos.filter(a => a.deEstaOT).map(a => a.id), ['a1', 'a2'], 'la OR y el presupuesto de esta OT');
  assert.equal(pedidos[0].url, '/webhook/reyman-app-docs-cliente'); assert.equal(pedidos[0].clave, 'secreto'); assert.equal(pedidos[0].body.cod_cliente, '6470');
  const v = await app.inject({ method: 'GET', url: '/api/taller/5/docs-cliente/a1/ver?n=OR.pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(v.statusCode, 200); assert.match(v.headers['content-type'], /pdf/);
  const e = await req('POST', '/api/taller/5/docs-cliente/enviar', { user: 'jefe', body: { file_id: 'a2', nombre: 'PRE 260668.pdf' } });
  assert.equal(e.j.ok, true); assert.equal(e.j.plantilla, true);
  const env = pedidos.find(p => p.body.accion === 'enviar');
  assert.equal(env.body.telefono, '34620111222'); assert.equal(env.body.file_id, 'a2');
  assert.ok(await one("SELECT 1 FROM ot_notas WHERE ot_id='5' AND texto LIKE '📤 Enviado al cliente%PRE 260668%'"));
  assert.ok(await one("SELECT 1 FROM auditoria WHERE accion='doc_cliente_enviado'"));
  assert.equal((await req('POST', '/api/taller/6/docs-cliente/enviar', { user: 'jefe', body: { file_id: 'a2' } })).code, 400, 'sin móvil no se envía');
  falso.close();
});

test('economía: solo dirección, primer acceso se la queda, resumen con datos de GemiCar y personal', async () => {
  // oficina y mecánicos no la ven
  assert.equal((await req('GET', '/api/economia', { user: 'meca' })).code, 403);
  const yo0 = (await req('GET', '/api/yo', { user: 'meca' })).j;
  assert.ok(!yo0.modulos.some(m => m.id === 'economia'));
  // datos de GemiCar
  await req('POST', '/api/ingest/datasets/economia_ventas.csv', { key: KEY, ct: 'text/csv', body: 'Mes;Fecha;IdAlbaran;NumAlbaran;EstadoAlbaran;idOT;NumOT;CodigoCliente;Tipo;EsMO;Unidades;Base;Coste;BaseConCoste;LineasCosteDudoso;LineasSinCoste;LinCompra;LinAlmacen;LinArticulo\n' +
    '2026-10;2026-10-02;1;261001;0;10;A-1;6470;MO;1;10;520;0;0;0;0;0;0;0\n2026-10;2026-10-02;1;261001;0;10;A-1;6470;RE;0;3;1000;600;1000;0;0;0;3;0\n' +
    '2025-10;2025-10-03;2;251001;0;9;A-0;6470;MO;1;8;400;0;0;0;0;0;0;0\n2026-09;2026-09-03;3;260901;0;8;A-2;5;MO;1;5;250;0;0;0;0;0;0;0' });
  await req('POST', '/api/ingest/datasets/economia_facturas.csv', { key: KEY, ct: 'text/csv', body: 'Mes;Fecha;IdFactura;Serie;NumFactura;idOT;idAlbaran;CodigoCliente;Cliente;Base;Iva;Total;FormaPago;Estado\n2026-10;2026-10-05;1;A;260999;10;1;6470;FERNANDO;1520;319.2;1839.2;CONTADO;0' });
  await req('POST', '/api/ingest/datasets/economia_cobros.csv', { key: KEY, ct: 'text/csv', body: 'idRecibo;NumRecibo;Serie;NumFactura;idOT;CodigoCliente;Cliente;FechaEmision;FechaVencimiento;Importe;FormaPago;Remesado\n1;1;A;1;1;5;X;2025-01-01;2025-01-01;100;RECIBO;0' });
  // el primero con permiso que entra se la queda; luego otro admin no la ve
  const d = await req('GET', '/api/economia?mes=2026-10', { user: 'jefe' });
  assert.equal(d.j.ok, true, JSON.stringify(d.j));
  assert.equal(d.j.mes, '2026-10');
  assert.equal(d.j.actual.ventas, 1520); assert.equal(d.j.actual.mo, 520); assert.equal(d.j.actual.horas, 10);
  assert.equal(d.j.actual.margenPct, 40); assert.equal(d.j.actual.margenRec, 400); assert.equal(d.j.actual.precioHora, 52);
  assert.equal(d.j.anioAnterior.mo, 400);
  assert.equal(d.j.clientes.doce[0].nombre, 'FERNANDO');
  assert.equal(d.j.cobros.fiable, false); assert.equal(d.j.cobros.tramos['Más de 90'], 100);
  const cfg = await one("SELECT config->'economia' AS e FROM tenants WHERE slug='a'");
  assert.equal(cfg.e.usuarios.length, 1);
  // personal: coste por hora vendida y contribución
  assert.equal((await req('POST', '/api/economia/personal', { user: 'jefe', body: { nombre: 'Mecánico 1', tipo: 'mecanico', coste: 3000 } })).j.ok, true);
  assert.equal((await req('POST', '/api/economia/personal', { user: 'jefe', body: { nombre: 'Oficina 1', tipo: 'oficina', coste: 1000 } })).j.ok, true);
  assert.equal((await req('POST', '/api/economia/personal', { user: 'jefe', body: { nombre: 'Se fue', tipo: 'mecanico', coste: 999, hasta: '2026-09' } })).j.ok, true);
  const p = (await req('GET', '/api/economia?mes=2026-10', { user: 'jefe' })).j.personal;
  assert.equal(p.costeTotal, 4000); assert.equal(p.costeMecanicos, 3000); assert.equal(p.costeHoraVendida, 300);
  assert.equal(p.contribucion, 520 + 400 - 4000);
  // no se puede quitar el acceso a uno mismo; los importes no van al historial
  assert.equal((await req('POST', '/api/economia/config', { user: 'jefe', body: { usuarios: [] } })).code, 400);
  const au = await one("SELECT detalle FROM auditoria WHERE accion='economia_personal' ORDER BY id DESC LIMIT 1");
  assert.ok(!JSON.stringify(au.detalle).includes('3000'));
});

test('puntualidad: retrasos, sin fichar, sin salida, salidas antes, configuración y aviso de «no ha fichado»', async () => {
  await req('POST', '/api/jornada/config', { user: 'jefe', body: { activo: true } });
  const t = await one("SELECT id FROM tenants WHERE slug='a'");
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='mecanico'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id,activo) VALUES ($1,'puntual','Puntual',$2,true) RETURNING id", [t.id, rol.id]);
  const L = { 1: ['08:00', '16:00'], 2: ['08:00', '16:00'], 3: ['08:00', '16:00'], 4: ['08:00', '16:00'], 5: ['08:00', '16:00'] };
  assert.equal((await req('POST', '/api/jornada/calendario', { user: 'jefe', body: { user_id: u.id, desde: '2026-05-01', horario: { semanas: [L], inicio: '2026-05-04' } } })).j.ok, true);
  const { horaLocal } = await import('../server/horario.js');
  const m = (dia, h, tipo) => q("INSERT INTO jornada_marcajes(tenant_id,user_id,tipo,ts,origen,hash_prev,hash) VALUES ($1,$2,$3,$4,'app','x','x')", [t.id, u.id, tipo, horaLocal(dia, h)]);
  await m('2026-06-01', '08:03', 'entrada'); await m('2026-06-01', '16:00', 'salida');   // a su hora (3 min de cortesía)
  await m('2026-06-02', '08:20', 'entrada'); await m('2026-06-02', '16:00', 'salida');   // 20 min tarde
  // 03: no ficha
  await m('2026-06-04', '08:00', 'entrada');                                             // sin salida
  await m('2026-06-05', '08:00', 'entrada'); await m('2026-06-05', '15:30', 'salida');   // 30 min antes
  assert.equal((await req('GET', '/api/jornada/puntualidad?desde=2026-06-01&hasta=2026-06-05', { user: 'meca' })).code, 403, 'el mecánico no lo ve');
  const r = await req('GET', '/api/jornada/puntualidad?desde=2026-06-01&hasta=2026-06-05', { user: 'jefe' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const p = r.j.personas.find(x => x.id === u.id);
  assert.ok(p, 'sale la persona con turno');
  assert.deepEqual([p.totales.conTurno, p.totales.fichados, p.totales.aTiempo, p.totales.tarde, p.totales.minTarde, p.totales.sinFichar, p.totales.sinSalida, p.totales.antes], [5, 4, 1, 1, 20, 1, 1, 1]);
  assert.equal(p.puntualidad, 25); assert.ok(p.destacado);
  assert.ok(p.porDia.find(x => x.dia === 'martes').tarde === 1);
  // configuración: con 25 min de cortesía el retraso del martes ya no cuenta
  assert.equal((await req('POST', '/api/jornada/puntualidad/config', { user: 'jefe', body: { toleranciaEntrada: 25, usuarios: [u.id], ia: { informe: 'no' } } })).j.ok, true);
  const r2 = await req('GET', '/api/jornada/puntualidad?desde=2026-06-01&hasta=2026-06-05', { user: 'jefe' });
  assert.equal(r2.j.personas.length, 1); assert.equal(r2.j.personas[0].totales.tarde, 0);
  // aviso de «no ha fichado» a los 20 min de su hora (lunes 8 de junio)
  const J = await import('../server/modules/jornada/routes.js');
  await J.puntualidadTarea(new Date(horaLocal('2026-06-08', '08:15')));
  assert.ok(!(await one("SELECT 1 FROM avisos WHERE ref=$1", ['punt:sinfichar:' + u.id + ':2026-06-08'])), 'antes de tiempo no avisa');
  await J.puntualidadTarea(new Date(horaLocal('2026-06-08', '08:25')));
  assert.ok(await one("SELECT 1 FROM avisos WHERE ref=$1 AND titulo LIKE '%Puntual no ha fichado%'", ['punt:sinfichar:' + u.id + ':2026-06-08']));
  // la IA sin n8n disponible devuelve error claro
  await q("UPDATE tenants SET config = config - 'n8n' WHERE id=$1", [t.id]); (await import('../server/tenants.js')).limpiarCacheTenants();
  const ia = await req('POST', '/api/jornada/puntualidad/ia', { user: 'jefe', body: { desde: '2026-06-01', hasta: '2026-06-05' } });
  assert.equal(ia.j.ok, false);
});

test('avisos por correo: preferencias, urgentes al momento, resumen diario y puntualidad', async () => {
  const http = await import('node:http');
  const correos = [];
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => { correos.push({ url: rq.url, body: JSON.parse(b) }); rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const A = await import('../server/modules/avisos/routes.js');
  await A.tareaCorreoAvisos(); correos.length = 0; // lo que hubiera de antes
  assert.equal((await req('POST', '/api/avisos/correo', { user: 'jefe', body: { activo: true, email: 'mal' } })).code, 400);
  assert.equal((await req('POST', '/api/avisos/correo', { user: 'jefe', body: { activo: true, email: 'jose@taller.es', grupos: ['puntualidad', 'recambios'], prioridades: ['urgente', 'normal'], modo: 'mixto', hora: '00:00' } })).j.ok, true);
  assert.equal((await req('GET', '/api/avisos/correo', { user: 'jefe' })).j.prefs.email, 'jose@taller.es');
  // prueba
  assert.equal((await req('POST', '/api/avisos/correo/prueba', { user: 'jefe', body: { email: 'jose@taller.es' } })).j.ok, true);
  assert.equal(correos.pop().url, '/webhook/reyman-app-correo');
  const t = await one("SELECT id FROM tenants WHERE slug='a'");
  const ins = (tit, cat, pr, origen, ref) => one("INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,origen,ref,estado,created_at) VALUES ($1,$2,$3,$4,$5,$6,'pendiente', now() - interval '3 minutes') RETURNING id", [t.id, cat, pr, tit, origen, ref]);
  await ins('Albarán urgente', 'recambios', 'urgente', 'n8n', 'x1');
  await ins('Pepe no ha fichado', 'sistema', 'normal', 'Puntualidad', 'punt:sinfichar:9:2026-11-04');
  await ins('Cita nueva', 'citas', 'urgente', 'n8n', 'x2');           // tipo no elegido
  await one("INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,estado) VALUES ($1,'recambios','urgente','Muy reciente','pendiente') RETURNING id", [t.id]); // aún no (2 min de margen)
  // la primera pasada: el urgente al momento; el resumen (hora 00:00) recoge el de puntualidad
  await A.tareaCorreoAvisos();
  const inm = correos.find(c => c.body.asunto.includes('Albarán urgente'));
  assert.ok(inm, JSON.stringify(correos.map(c => c.body.asunto)));
  assert.equal(inm.body.para, 'jose@taller.es'); assert.ok(inm.body.html.includes('Albarán urgente'));
  const res = correos.find(c => c.body.asunto.includes('Resumen de avisos'));
  assert.ok(res && res.body.html.includes('Pepe no ha fichado') && !res.body.html.includes('Cita nueva') && !res.body.html.includes('Albarán urgente'));
  // no se repite
  const n = correos.length; await A.tareaCorreoAvisos(); assert.equal(correos.length, n);
  assert.ok(await one("SELECT 1 FROM avisos WHERE titulo='Muy reciente' AND NOT correo_revisado"));
  await req('POST', '/api/avisos/correo', { user: 'jefe', body: { activo: false, email: 'jose@taller.es' } });
  falso.close();
});

test('informe para el cliente: IA (Sonnet), edición, importes, PDF, envío por WhatsApp/correo y borrador automático', async () => {
  const http = await import('node:http');
  const pedidos = [];
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
    const body = JSON.parse(b || '{}'); pedidos.push({ url: rq.url, body });
    rs.writeHead(200, { 'Content-Type': 'application/json' });
    if (rq.url.endsWith('reyman-app-ia') && /SOLO con JSON/.test(body.sistema || '')) return rs.end(JSON.stringify({ ok: true, texto: '{"pregunta":"¿Qué propongo?","opciones":[{"titulo":"Cambiar discos y pastillas","detalle":"Por el ruido al frenar."},{"titulo":"Solo pastillas","detalle":"Más económico."}]}', usage: { input_tokens: 500, output_tokens: 100 } }));
    if (rq.url.endsWith('reyman-app-ia')) return rs.end(JSON.stringify({ ok: true, texto: '## Resumen\nSe ha cambiado el aceite.\n## Trabajos realizados\n• Cambio de aceite y filtro\n## Recomendaciones\n• En la próxima revisión: cambiar discos', usage: { input_tokens: 1000, output_tokens: 300 } }));
    rs.end(JSON.stringify({ ok: true, msg: 'Enviado por WhatsApp: texto y PDF' }));
  }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  try {
  await req('PUT', '/api/vigilante', { user: 'jefe', body: { limiteDia: 200, limiteMes: 50 } });
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;NombreCliente;CodigoCliente;Movil;Averia;Estado\n77;1-A-261777;8;7777AAA;SEAT;LEON;Cliente;6470;620111222;Ruido al frenar;0' });
  await req('POST', '/api/ingest/datasets/ots_trabajos.csv', { key: KEY, ct: 'text/csv', body: 'idOT;idLinea;Trabajo;Minutos\n77;1;CAMBIO ACEITE Y FILTRO;30' });
  await req('POST', '/api/ingest/datasets/economia_ventas.csv', { key: KEY, ct: 'text/csv', body: 'Mes;idOT;Tipo;EsMO;Unidades;Base\n2026-11;77;MO;1;0.5;28\n2026-11;77;RE;0;1;40' });
  assert.equal((await req('GET', '/api/taller/77/informe', { user: 'meca' })).code, 403, 'el mecánico no');
  // dos fotos de la OT (PNG en disco) para el final del PDF
  const fsp = await import('node:fs/promises');
  await fsp.mkdir(process.env.MEDIOS_DIR + '/inf', { recursive: true });
  await fsp.copyFile('web/img/logo-reyman.png', process.env.MEDIOS_DIR + '/inf/f1.png');
  const tid = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const f1 = (await one("INSERT INTO ot_medios(tenant_id,ot_id,num_ot,tipo,archivo,mime,nota,token) VALUES ($1,'77','1-A-261777','foto','inf/f1.png','image/png','Disco desgastado','tk-inf-1') RETURNING id", [tid])).id;
  const f2 = (await one("INSERT INTO ot_medios(tenant_id,ot_id,num_ot,tipo,archivo,mime,nota,token) VALUES ($1,'77','1-A-261777','foto','inf/f1.png','image/png','','tk-inf-2') RETURNING id", [tid])).id;
  const g = (await req('GET', '/api/taller/77/informe', { user: 'jefe' })).j;
  assert.equal(g.ok, true); assert.equal(g.importes.base, 68); assert.equal(g.informes.length, 0);
  assert.ok(g.fotos.some(f => f.id === Number(f1)) && g.fotos.some(f => f.id === Number(f2)));
  // sin presupuesto: primero pregunta qué reparación proponer (la IA da opciones)
  const sinP = await req('POST', '/api/taller/77/informe', { user: 'jefe', body: { importes: true } });
  assert.equal(sinP.code, 409); assert.equal(sinP.j.necesitaPropuesta, true);
  const ops = await req('POST', '/api/taller/77/informe/opciones', { user: 'jefe', body: {} });
  assert.equal(ops.j.ok, true, JSON.stringify(ops.j)); assert.equal(ops.j.opciones.length, 2); assert.equal(ops.j.opciones[0].titulo, 'Cambiar discos y pastillas');
  const conP = await req('POST', '/api/taller/77/informe', { user: 'jefe', body: { propuesta: 'Cambiar discos y pastillas: por el ruido al frenar.' } });
  assert.equal(conP.j.ok, true); assert.equal(conP.j.informe.propuesta, 'Cambiar discos y pastillas: por el ruido al frenar.');
  assert.match(pedidos.filter(p => p.url.endsWith('reyman-app-ia')).pop().body.prompt, /reparacion_propuesta_por_el_taller":"Cambiar discos/);
  // con presupuesto de GemiCar: la propuesta sale de sus líneas
  await req('POST', '/api/ingest/datasets/presupuestos_ot.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;NumPresupuesto;Fecha;NIF;NombreCliente;BaseImp1;BaseImp2;BaseImp3;TFactura;idLinea;TipoLinea;Codigo;Descripcion;Unidades;Precio;Descuento;Importe\n77;1-A-261777;261500;01-11-2026;1X;Cliente;100;0;0;121;1;1;;-----REPUESTOS-----;0;0;0;0\n77;1-A-261777;261500;01-11-2026;1X;Cliente;100;0;0;121;2;0;FDB1;PASTILLA DE FRENO;1;60;0;60\n77;1-A-261777;261500;01-11-2026;1X;Cliente;100;0;0;121;3;0;MO001;SUSTITUIR PASTILLAS DE FRENO DELANTERAS;0.7;57;0;40' });
  // el de presupuestos_app.csv (todos los de las OT abiertas) también cuenta
  await req('POST', '/api/ingest/datasets/presupuestos_app.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;NumPresupuesto;Fecha;Aceptado;EstadoPre;BaseImp1;BaseImp2;BaseImp3;TFactura;idLinea;TipoLinea;TipoArticulo;Codigo;Descripcion;Unidades;Precio;Descuento;Importe\n77;1-A-261777;261473;05-11-2026;0;0;236.1;0;0;285.69;9;0;RE;X1;DISCO DE FRENO;2;50;0;100' });
  const gA = (await req('GET', '/api/taller/77/informe', { user: 'jefe' })).j;
  assert.deepEqual(gA.presupuestos.map(p => p.num), ['261473', '261500'], 'el más reciente primero, de los dos archivos');
  await q("DELETE FROM datasets WHERE clave='presupuestos_app'");
  const dsP = await one("SELECT filas FROM datasets WHERE clave='presupuestos_ot'");
  assert.ok(!('NIF' in dsP.filas[0]) && !('NombreCliente' in dsP.filas[0]), 'sin datos personales');
  const g2 = (await req('GET', '/api/taller/77/informe', { user: 'jefe' })).j;
  assert.equal(g2.presupuestos.length, 1); assert.equal(g2.presupuestos[0].total, 121); assert.deepEqual(g2.presupuestos[0].lineas, ['PASTILLA DE FRENO', 'SUSTITUIR PASTILLAS DE FRENO DELANTERAS']);
  const r = await req('POST', '/api/taller/77/informe', { user: 'jefe', body: { importes: true, estilo: 'corto', fotos: [Number(f1), 99999], presupuesto: '261500' } });
  assert.equal(r.j.informe.presupuesto, '261500');
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const ia = pedidos.filter(p => p.url.endsWith('reyman-app-ia')).pop();
  // la OT 77 está en la situación 8 (en reparación): sin fichar, el cambio de aceite no está hecho
  assert.match(ia.body.prompt, /presupuesto_para_la_propuesta":\{"numero":"261500"/); assert.match(ia.body.prompt, /"total_con_iva":121/); assert.match(ia.body.sistema, /Reparación propuesta/);
  assert.equal(ia.body.modelo, 'claude-sonnet-5-5'); assert.match(ia.body.prompt, /trabajos_presupuestados_sin_hacer":\["CAMBIO ACEITE Y FILTRO"\]/, 'sin fichar no está hecho'); assert.match(ia.body.prompt, /"base":68/); assert.match(ia.body.sistema, /Importe/);
  const id = r.j.informe.id;
  assert.deepEqual(r.j.informe.fotos, [Number(f1)], 'solo fotos de la OT'); assert.match(ia.body.prompt, /"fotos_adjuntas_al_informe":1/); assert.match(ia.body.prompt, /Disco desgastado/);
  assert.equal((await req('PATCH', '/api/taller/77/informe/' + id, { user: 'jefe', body: { texto: '## Resumen\nCambio de aceite hecho.' } })).j.ok, true);
  const pdf = await app.inject({ method: 'GET', url: '/api/taller/77/informe/' + id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(pdf.statusCode, 200); assert.ok(pdf.rawPayload.slice(0, 4).toString() === '%PDF');
  assert.equal((await req('PATCH', '/api/taller/77/informe/' + id, { user: 'jefe', body: { fotos: [Number(f1), Number(f2)] } })).j.ok, true);
  assert.deepEqual((await one('SELECT fotos FROM ot_informes WHERE id=$1', [id])).fotos.map(Number), [Number(f1), Number(f2)]);
  const pdf2 = await app.inject({ method: 'GET', url: '/api/taller/77/informe/' + id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
  const crudo = pdf2.rawPayload.toString('latin1');
  assert.match(crudo, /\/Type \/Pages[\s\S]{0,80}\/Count 2\b/, 'una página de fotos'); assert.ok((crudo.match(/\/Subtype \/Image/g) || []).length >= 2, 'logo y fotos');
  const ing = await app.inject({ method: 'GET', url: '/api/ingest/informes/' + id + '/pdf', headers: { host: 'a.test', 'x-api-key': KEY } });
  assert.equal(ing.statusCode, 200);
  // WhatsApp con texto y PDF
  const e = await req('POST', '/api/taller/77/informe/' + id + '/enviar', { user: 'jefe', body: { canal: 'whatsapp' } });
  assert.equal(e.j.ok, true, JSON.stringify(e.j));
  const env = pedidos.find(p => p.body.accion === 'enviar_pdf');
  assert.equal(env.url, '/webhook/reyman-app-docs-cliente'); assert.equal(env.body.telefono, '34620111222'); assert.equal(env.body.informe_id, id);
  assert.match(env.body.texto, /\*Resumen\*/); assert.match(env.body.filename, /^INF 1_A_261777\.pdf$/);
  // correo con el PDF adjunto
  assert.equal((await req('POST', '/api/taller/77/informe/' + id + '/enviar', { user: 'jefe', body: { canal: 'correo', email: 'cliente@x.es' } })).j.ok, true);
  const co = pedidos.find(p => p.url.endsWith('reyman-app-correo'));
  assert.equal(co.body.para, 'cliente@x.es'); assert.equal(co.body.adjuntos[0].tipo, 'application/pdf');
  assert.ok(await one("SELECT 1 FROM ot_notas WHERE ot_id='77' AND texto LIKE '📤 Informe de la reparación%'"));
  assert.equal((await one('SELECT estado FROM ot_informes WHERE id=$1', [id])).estado, 'enviado');
  // borrador automático al pasar a la situación 16
  assert.equal((await req('POST', '/api/taller/informe/config', { user: 'jefe', body: { auto: 'situacion', situacion: '16' } })).j.ok, true);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;NombreCliente;CodigoCliente;Movil;Averia;Estado\n77;1-A-261777;8;7777AAA;SEAT;LEON;Cliente;6470;620111222;Ruido;0\n78;1-A-261778;8;8888BBB;SEAT;IBIZA;Otro;6471;620333444;Revisión;0' });
  await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;NombreCliente;CodigoCliente;Movil;Averia;Estado\n77;1-A-261777;16;7777AAA;SEAT;LEON;Cliente;6470;620111222;Ruido;0\n78;1-A-261778;16;8888BBB;SEAT;IBIZA;Otro;6471;620333444;Revisión;0' });
  let av = null;
  for (let k = 0; k < 30 && !av; k++) { await new Promise(r => setTimeout(r, 100)); av = await one("SELECT * FROM avisos WHERE ref='inf:78'"); }
  assert.ok(av, 'aviso del borrador automático'); assert.match(av.titulo, /Informe para el cliente listo/);
  assert.ok(!(await one("SELECT 1 FROM avisos WHERE ref='inf:77'")), 'la 77 ya tenía informe reciente');
  await req('POST', '/api/taller/informe/config', { user: 'jefe', body: { auto: 'no' } });
  } finally { falso.closeAllConnections(); falso.close(); }
});

test('comunicados con fotos, vídeos y documentos adjuntos', async () => {
  const fsp = await import('node:fs/promises');
  const png = await fsp.readFile('web/img/logo-reyman.png');
  const sube = (user, nombre, mime, datos) => app.inject({ method: 'POST', url: '/api/personal/adjuntos?nombre=' + encodeURIComponent(nombre) + '&mime=' + encodeURIComponent(mime), headers: { host: 'a.test', cookie: cookies[user], 'content-type': 'application/octet-stream' }, payload: datos });
  assert.equal((await sube('meca', 'f.png', 'image/png', png)).statusCode, 403, 'el mecánico no sube');
  const f = JSON.parse((await sube('jefe', 'foto.png', 'image/png', png)).body);
  assert.equal(f.ok, true, JSON.stringify(f)); assert.equal(f.adjunto.tipo, 'foto');
  const d = JSON.parse((await sube('jefe', 'Calendario 2027.pdf', 'application/pdf', Buffer.from('%PDF-1.4 prueba'))).body);
  assert.equal(d.adjunto.tipo, 'doc');
  const v = JSON.parse((await sube('jefe', 'video.mp4', 'video/mp4', Buffer.alloc(2000, 1))).body);
  assert.equal(v.adjunto.tipo, 'video');
  assert.equal((await sube('jefe', 'x.exe', 'application/x-msdownload', Buffer.alloc(10))).statusCode, 415);
  // quitar uno antes de enviar
  const q2 = JSON.parse((await sube('jefe', 'sobra.png', 'image/png', png)).body);
  assert.equal((await req('DELETE', '/api/personal/adjuntos/' + q2.adjunto.id, { user: 'jefe' })).j.ok, true);
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  const r = await req('POST', '/api/personal/comunicados', { user: 'jefe', body: { titulo: 'Con archivos', cuerpo: 'Mirad esto', destinos: [meca.id], correo: false, adjuntos: [f.adjunto.id, d.adjunto.id, v.adjunto.id, q2.adjunto.id] } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const p = (await req('GET', '/api/personal', { user: 'meca' })).j;
  const c = p.comunicados.find(x => x.titulo === 'Con archivos');
  assert.deepEqual(c.adjuntos.map(a => a.tipo), ['foto', 'doc', 'video']);
  const ver = await app.inject({ method: 'GET', url: c.adjuntos[0].url, headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(ver.statusCode, 200); assert.equal(ver.headers['content-type'], 'image/png'); assert.equal(ver.rawPayload.length, png.length);
  const vid = await app.inject({ method: 'GET', url: c.adjuntos[2].url, headers: { host: 'a.test', cookie: cookies.meca, range: 'bytes=0-99' } });
  assert.equal(vid.statusCode, 206, 'el vídeo se puede adelantar');
  const dl = await app.inject({ method: 'GET', url: c.adjuntos[1].url + '?descargar=1', headers: { host: 'a.test', cookie: cookies.meca } });
  assert.match(dl.headers['content-disposition'], /^attachment/);
  // quien no lo recibió no lo ve
  const otro = await app.inject({ method: 'GET', url: c.adjuntos[0].url, headers: { host: 'b.test', cookie: cookies.otro } });
  assert.equal(otro.statusCode, 404, 'otro taller no lo ve');
  await q("DELETE FROM comunicado_destinos WHERE comunicado_id=$1", [r.j.id]);
  const sinDest = await app.inject({ method: 'GET', url: c.adjuntos[0].url, headers: { host: 'a.test', cookie: cookies.meca } });
  assert.equal(sinDest.statusCode, 404, 'quien no lo recibió no lo ve');
  const g = (await req('GET', '/api/personal/gestion', { user: 'jefe' })).j;
  assert.equal(g.comunicados.find(x => x.titulo === 'Con archivos').adjuntos.length, 3);
  // ya enviado: no se puede quitar
  assert.equal((await req('DELETE', '/api/personal/adjuntos/' + f.adjunto.id, { user: 'jefe' })).code, 404);
});

test('situaciones de OT de GemiCar: nombres y colores actualizan la app', async () => {
  const r = await req('POST', '/api/ingest/datasets/situaciones_ot.csv', { key: KEY, ct: 'text/csv', body: 'id;Nombre;Color;Abiertas\n4;03 CITA CONFIRMADA;#008080;10\n27;055 EN REP NUEVO;#00FF00;0' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const t = await one("SELECT config FROM tenants WHERE slug='a'");
  assert.deepEqual(t.config.taller.situaciones['27'], ['055 EN REP NUEVO', '#00FF00']);
  assert.ok(Array.isArray(t.config.taller.grupos) || t.config.taller.grupos === undefined, 'los grupos no se tocan');
});

test('situaciones: si GemiCar manda el color en gris se conserva el de la app', async () => {
  await q(`UPDATE tenants SET config = jsonb_set(config, '{taller,situaciones}', '{"4":["03 CITA","#008080"]}'::jsonb) WHERE slug='a'`);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  await req('POST', '/api/ingest/datasets/situaciones_ot.csv', { key: KEY, ct: 'text/csv', body: 'id;Nombre;Color;Abiertas\n4;03 CITA CONFIRMADA;#999999;10' });
  const t = await one("SELECT config FROM tenants WHERE slug='a'");
  assert.deepEqual(t.config.taller.situaciones['4'], ['03 CITA CONFIRMADA', '#008080']);
});

test('informe para el cliente: documentos de la OT para analizar y adjuntar', async () => {
  const http = await import('node:http');
  const { PDFDocument } = await import('pdf-lib');
  const pedidos = [];
  const pc = await PDFDocument.create(); pc.addPage(); pc.addPage(); pc.addPage();
  const preCarpeta = Buffer.from(await pc.save());
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
    const body = JSON.parse(b || '{}'); pedidos.push({ url: rq.url, body });
    if (rq.url.endsWith('reyman-app-docs-cliente') && body.accion === 'ver') { rs.writeHead(200, { 'Content-Type': 'application/pdf' }); return rs.end(preCarpeta); }
    if (rq.url.endsWith('reyman-app-docs-cliente')) { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ ok: true, archivos: [{ id: 'p1', nombre: 'PRE 261500.pdf', tipo: 'PRE' }, { id: 'o1', nombre: 'OR 1_A_261779.pdf', tipo: 'OR' }, { id: 'x1', nombre: 'foto.jpg', tipo: '' }] })); }
    rs.writeHead(200, { 'Content-Type': 'application/json' });
    rs.end(JSON.stringify({ ok: true, texto: '## Resumen\nSegún el informe de diagnóstico, falla el sensor.', usage: { input_tokens: 3000, output_tokens: 200 } }));
  }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  try {
    await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
    (await import('../server/tenants.js')).limpiarCacheTenants();
    await q(`UPDATE tenants SET config = jsonb_set(config, '{taller,situaciones,12}', '["06 VEH PARADO/ PRESUPUESTO","#C7C7C7"]'::jsonb) WHERE slug='a'`);
    (await import('../server/tenants.js')).limpiarCacheTenants();
    await req('POST', '/api/ingest/datasets/ots_abiertas.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;idSituacion;Matricula;Marca;Modelo;NombreCliente;CodigoCliente;Movil;Averia;Estado;DocPresupuesto\n79;1-A-261779;12;9999CCC;SEAT;ARONA;Cliente;6472;620555666;Testigo motor;0;PRE 261500' });
    // un PDF de 2 páginas, una foto y un Word asociados a la OT
    const p = await PDFDocument.create(); p.addPage(); p.addPage();
    const pdf64 = Buffer.from(await p.save()).toString('base64');
    const png64 = (await (await import('node:fs/promises')).readFile('web/img/logo-reyman.png')).toString('base64');
    const sube = async (titulo, nombre, tipo, base64) => (await req('POST', '/api/biblioteca', { user: 'jefe', body: { titulo, nombre, tipo, base64, ot_id: '79' } })).j.id;
    const dPdf = await sube('Informe diagnosis', 'diag.pdf', 'application/pdf', pdf64);
    const dPng = await sube('Hoja de mediciones', 'med.png', 'image/png', png64);
    const dDoc = await sube('Notas Word', 'n.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.from('x').toString('base64'));
    const g = (await req('GET', '/api/taller/79/informe', { user: 'jefe' })).j;
    assert.equal(g.docs.length, 3);
    assert.deepEqual(g.carpeta.map(a => [a.id, a.deEstaOT]), [['p1', true], ['o1', true]], 'solo PDF, los de esta OT primero');
    // sin presupuesto en la app pero con el PRE de la carpeta para analizar: no pregunta y la IA lo lee
    const rp = await req('POST', '/api/taller/79/informe', { user: 'jefe', body: { fotos: [], carpetaAnalizar: ['p1'], carpetaAdjuntar: ['p1', 'zz'], indicaciones: 'No menciones la batería.' } });
    assert.equal(rp.j.ok, true, JSON.stringify(rp.j));
    assert.equal(rp.j.informe.indicaciones, 'No menciones la batería.');
    assert.deepEqual(rp.j.informe.carpetaAnalizar, ['p1']); assert.deepEqual(rp.j.informe.carpetaAdjuntar, ['p1']);
    const iap = pedidos.filter(x => x.url.endsWith('reyman-app-ia')).pop();
    // coherencia: OT en «06 VEH PARADO/ PRESUPUESTO» → pendiente de aceptar; el PDF se titula como diagnóstico y presupuesto
    assert.match(iap.body.prompt, /indicaciones_del_taller":"No menciones la batería./);
    assert.match(iap.body.prompt, /PENDIENTE DE QUE EL CLIENTE ACEPTE EL PRESUPUESTO/); assert.match(iap.body.sistema, /NUNCA como reparado/);
    assert.equal((await one('SELECT estado_reparacion FROM ot_informes WHERE id=$1', [rp.j.informe.id])).estado_reparacion, 'pendiente_aceptar_presupuesto');
    assert.equal(iap.body.documentos[0].titulo, 'PRE 261500.pdf'); assert.match(iap.body.prompt, /presupuesto_en_pdf_adjunto":\["PRE 261500.pdf"\]/);
    const pdfp = await app.inject({ method: 'GET', url: '/api/taller/79/informe/' + rp.j.informe.id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal((await PDFDocument.load(pdfp.rawPayload)).getPageCount(), 4, 'informe + PRE de 3 páginas');
    assert.deepEqual(g.docs.map(d => [d.analizable, d.adjuntable]), [[true, true], [true, true], [false, false]]);
    const r = await req('POST', '/api/taller/79/informe', { user: 'jefe', body: { sinPropuesta: true, fotos: [], docsAnalizar: [dPdf, dPng, dDoc], docsAdjuntar: [dPdf, dPng, dDoc] } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    assert.deepEqual(r.j.informe.docsAnalizar, [dPdf, dPng]); assert.deepEqual(r.j.informe.docsAdjuntar, [dPdf, dPng]);
    const ia = pedidos.filter(x => x.url.endsWith('reyman-app-ia')).pop();
    assert.deepEqual(ia.body.documentos.map(d => d.tipo), ['pdf', 'imagen']); assert.equal(ia.body.documentos[0].titulo, 'Informe diagnosis');
    assert.match(ia.body.prompt, /documentos_adjuntos_al_informe":\["Informe diagnosis","Hoja de mediciones"\]/);
    // PDF: informe (1) + página de la imagen (1) + el PDF adjunto (2) = 4 páginas
    const pdf = await app.inject({ method: 'GET', url: '/api/taller/79/informe/' + r.j.informe.id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal(pdf.statusCode, 200);
    assert.equal((await PDFDocument.load(pdf.rawPayload)).getPageCount(), 4);
    // quitar el PDF de los adjuntos
    assert.equal((await req('PATCH', '/api/taller/79/informe/' + r.j.informe.id, { user: 'jefe', body: { docsAdjuntar: [dPng] } })).j.ok, true);
    const pdf2 = await app.inject({ method: 'GET', url: '/api/taller/79/informe/' + r.j.informe.id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal((await PDFDocument.load(pdf2.rawPayload)).getPageCount(), 2);
    assert.equal(pdf2.headers['cache-control'], 'no-store');
    // eliminar informes
    assert.equal((await req('DELETE', '/api/taller/79/informe/' + r.j.informe.id, { user: 'meca' })).code, 403);
    assert.equal((await req('DELETE', '/api/taller/79/informe/' + r.j.informe.id, { user: 'jefe' })).j.ok, true);
    assert.ok(!(await one('SELECT 1 FROM ot_informes WHERE id=$1', [r.j.informe.id])));
    assert.match(iap.body.sistema, /No pidas al cliente que acepte el presupuesto/);
  } finally { falso.closeAllConnections(); falso.close(); }
});

test('actualizar desde GemiCar: solo oficina/dirección y pide a n8n', async () => {
  const http = await import('node:http');
  const pedidos = [];
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => { pedidos.push({ url: rq.url, body: JSON.parse(b || '{}'), h: rq.headers }); rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  try {
    await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
    (await import('../server/tenants.js')).limpiarCacheTenants();
    assert.equal((await req('POST', '/api/taller/sincronizar', { user: 'meca', body: {} })).code, 403);
    assert.equal((await req('POST', '/api/taller/sincronizar', { user: 'jefe', body: {} })).j.ok, true);
    assert.equal(pedidos[0].url, '/webhook/reyman-app-sincro'); assert.equal(pedidos[0].h['x-reyman-app'], 'secreto');
  } finally { falso.closeAllConnections(); falso.close(); }
});

test('avisos: las confirmaciones de aviso por WhatsApp no son urgentes', async () => {
  const r = await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: '✅ CONFIRMACIÓN · el cliente responde "Sí" al aviso de vehículo en reparación: quiere que le avisemos por WhatsApp cuando esté terminado', prioridad: 'urgente', categoria: 'presupuestos' } });
  assert.equal((await one('SELECT prioridad FROM avisos WHERE id=$1', [r.j.id])).prioridad, 'normal');
  const u = await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Cliente enfadado: llamar ya', prioridad: 'urgente' } });
  assert.equal((await one('SELECT prioridad FROM avisos WHERE id=$1', [u.j.id])).prioridad, 'urgente');
});

test('avisos: «me encargo» lo pasa a Tareas pendientes a su nombre y se puede soltar', async () => {
  const a = (await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Llamar a cliente por presupuesto', prioridad: 'normal' } })).j.id;
  assert.equal((await req('POST', '/api/avisos/' + a + '/gestiono', { user: 'jefe', body: {} })).j.ok, true);
  // 04/12/2026: deja de estar en Avisos y pasa a Tareas pendientes
  assert.ok(!(await req('GET', '/api/avisos', { user: 'jefe' })).j.pendientes.some(x => x.id === a));
  let v = (await req('GET', '/api/tareas', { user: 'jefe' })).j.tareas.find(x => x.id === a);
  assert.equal(v.gestiona.nombre, (await one("SELECT nombre FROM users WHERE usuario='jefe'")).nombre);
  assert.equal((await req('POST', '/api/avisos/' + a + '/gestiono', { user: 'jefe', body: { soltar: true } })).j.ok, true);
  v = (await req('GET', '/api/avisos', { user: 'jefe' })).j.pendientes.find(x => x.id === a);
  assert.equal(v.gestiona, null);
});

test('libro de mantenimiento: historial de GemiCar → semáforo, próximo mantenimiento y PDF guardado', async () => {
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '950', NumOT: '261950', idSituacion: '8', Estado: '0', Matricula: '6626-KYW', Marca: 'MERCEDES', Modelo: 'GLC 220 D' }] } });
  const cab = 'Matricula;Fecha;NumAlbaran;KM;Marca;Modelo;NumOT;Averia;idLinea;TipoLinea;TipoArticulo;Codigo;Descripcion;Unidades';
  const l = [
    '6626KYW;2022-03-10;A1;40000;MERCEDES;GLC 220 D;1;REVISION;1;0;RE;F1;FILTRO DE ACEITE;1',
    '6626KYW;2022-03-10;A1;40000;MERCEDES;GLC 220 D;1;REVISION;2;0;RE;AC;ACEITE MOTOR 5W30;6',
    '6626KYW;2022-03-10;A1;40000;MERCEDES;GLC 220 D;1;REVISION;3;0;RE;SG;SIGAUS;6',
    '6626KYW;2024-03-12;A2;70000;MERCEDES;GLC 220 D;2;FRENOS;1;0;RE;P1;PASTILLAS FRENO DELANTERAS;1',
    '6626KYW;2024-09-02;A3;76000;MERCEDES;GLC 220 D;3;ELEVALUNAS;1;0;RE;E1;MOTOR ELEVALUNAS DELANTERO IZQ;1'
  ];
  const r = await req('POST', '/api/ingest/datasets/historial_vehiculos', { key: KEY, body: cab + '\n' + l.join('\n'), ct: 'text/csv' });
  assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.equal((await req('GET', '/api/taller/950/mantenimiento', { user: 'meca' })).code, 403);
  const g = await req('GET', '/api/taller/950/mantenimiento', { user: 'jefe' });
  assert.equal(g.j.ok, true, JSON.stringify(g.j));
  const L = g.j.libro;
  assert.equal(L.visitas, 3);
  assert.equal(L.mantenimiento.length, 2); assert.equal(L.otras.length, 1);
  assert.ok(!JSON.stringify(L).includes('SIGAUS'));
  assert.equal(L.estado.find(e => e.k === 'aceite').est, 'toca');
  assert.ok(L.proximo && L.proximo.vencido);
  if (process.env.CHROMIUM_PATH) {
    const p = await app.inject({ method: 'GET', url: '/api/taller/950/mantenimiento/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal(p.statusCode, 200); assert.equal(p.rawPayload.subarray(0, 4).toString(), '%PDF');
    assert.equal((await one('SELECT count(*)::int n FROM libros_mantenimiento WHERE matricula=$1', ['6626KYW'])).n, 1);
    // 04/12/2026: por WhatsApp: enlace público al PDF (sin sesión) y wa.me con el texto
    assert.equal((await req('POST', '/api/taller/950/mantenimiento/whatsapp', { user: 'jefe', body: { telefono: 'x' } })).code, 400);
    const w = await req('POST', '/api/taller/950/mantenimiento/whatsapp', { user: 'jefe', body: { telefono: '600 111 222' } });
    assert.equal(w.j.ok, true, JSON.stringify(w.j)); assert.match(w.j.whatsapp, /^https:\/\/wa\.me\/34600111222\?text=/);
    const lm = await app.inject({ method: 'GET', url: '/lm/' + w.j.enlace.split('/lm/')[1], headers: { host: 'x.test' } });
    assert.equal(lm.statusCode, 200); assert.equal(lm.rawPayload.subarray(0, 4).toString(), '%PDF');
    assert.equal((await app.inject({ method: 'GET', url: '/lm/' + 'A'.repeat(24), headers: { host: 'x.test' } })).statusCode, 404);
    assert.ok(Array.isArray((await req('GET', '/api/taller/950/mantenimiento/contactos', { user: 'jefe' })).j.emails));
  }
});

test('economía: rentabilidad por OT, descuentos de mano de obra por encima del 10 % y presupuestos perdidos', async () => {
  const cab = 'Mes;Fecha;IdAlbaran;NumAlbaran;idOT;NumOT;CodigoCliente;Matricula;Marca;idLinea;Tipo;EsMO;Codigo;Descripcion;Unidades;Precio;Descuento;Base;Coste';
  const l = [
    '2026-10;2026-10-02;1;261001;10;A-1;6470;1234ABC;SEAT;1;MO;1;MO001;CAMBIO PASTILLAS;2;56.5;30;79.1;',
    '2026-10;2026-10-02;1;261001;10;A-1;6470;1234ABC;SEAT;2;RE;0;P1;PASTILLAS DEL;1;100;0;100;50',
    '2026-10;2026-10-02;1;261001;10;A-1;6470;1234ABC;SEAT;3;RE;0;T1;TAPAFUGAS;1;10;0;10;25',
    '2026-10;2026-10-03;2;261002;11;A-2;5;5555DEF;RENAULT;1;MO;1;MO002;MONTAJE NEUMATICOS;1;56.5;100;0;',
    '2026-10;2026-10-03;2;261002;11;A-2;5;5555DEF;RENAULT;2;MO;1;MO001;REVISION;1;56.5;10;50.85;',
    '2026-10;2026-10-03;2;261002;11;A-2;5;5555DEF;RENAULT;3;RE;0;X;FILTRO;1;20;0;20;'
  ];
  assert.equal((await req('POST', '/api/ingest/datasets/ots_rentabilidad.csv', { key: KEY, ct: 'text/csv', body: cab + '\n' + l.join('\n') })).code, 200);
  const pc = 'Mes;Fecha;IdPresupuesto;NumPresupuesto;idOT;NumOT;SituacionOT;EstadoOT;CodigoCliente;Matricula;Marca;Modelo;KM;Aceptado;BasePresupuesto;ConAlbaran;idLinea;Tipo;Codigo;Descripcion;Unidades;Descuento;BaseLinea;LineaHecha';
  const p = [
    '2026-09;2026-09-01;1;260100;10;A-1;30;1;6470;1234ABC;SEAT;IBIZA;90000;1;300;1;1;RE;P1;PASTILLAS DEL;1;0;100;1',
    '2026-09;2026-09-01;1;260100;10;A-1;30;1;6470;1234ABC;SEAT;IBIZA;90000;1;300;1;2;RE;C1;CARGA GAS CLIMA;1;0;200;0',
    '2026-09;2026-09-02;2;260101;12;A-3;26;1;5;5555DEF;RENAULT;MEGANE;120000;0;2500;0;1;RE;E1;KIT EMBRAGUE;1;0;2500;0',
    '2026-10;2026-10-30;3;260102;13;A-4;26;0;5;5555DEF;RENAULT;MEGANE;120000;0;800;0;1;RE;E1;AMORTIGUADORES;1;0;800;0'
  ];
  assert.equal((await req('POST', '/api/ingest/datasets/presupuestos_resultado.csv', { key: KEY, ct: 'text/csv', body: pc + '\n' + p.join('\n') })).code, 200);
  assert.equal((await req('GET', '/api/economia/analisis', { user: 'meca' })).code, 403);
  const a = (await req('GET', '/api/economia/analisis?mes=2026-10&periodo=12m', { user: 'jefe' })).j;
  assert.equal(a.ok, true, JSON.stringify(a));
  const r = a.rentabilidad;
  assert.equal(r.ots, 2);
  const o1 = r.lista.find(o => o.ot === 'A-1');
  assert.equal(o1.venta, 189.1); assert.equal(o1.contribucion, r2(79.1 + 110 - 75)); assert.equal(o1.cliente, 'FERNANDO');
  assert.equal(r.bajoCoste.n, 1); assert.equal(r.bajoCoste.lista[0].perdida, 15);
  const d = a.descuentos;
  assert.equal(d.lineas, 1); assert.equal(d.exceso, r2(2 * 56.5 * 0.2)); assert.equal(d.regalado, 56.5); assert.equal(d.tarifa, 56.5);
  assert.equal(d.clientes[0].nombre, 'FERNANDO'); assert.equal(d.clientes[0].dto, 30);
  const pr = a.presupuestos;
  assert.equal(pr.aceptados, 1); assert.equal(pr.perdidos, 1); assert.equal(pr.pendientes, 1);
  assert.equal(pr.basePerdida, 2500); assert.equal(pr.lista[0].trabajos[0], 'KIT EMBRAGUE');
  assert.equal(pr.parciales.base, 200); assert.equal(pr.parciales.cats[0].cat, 'Climatización');
  const m = (await req('GET', '/api/economia/analisis?mes=2026-10&periodo=mes', { user: 'jefe' })).j;
  assert.equal(m.presupuestos.n, 0, 'en octubre solo hay uno pendiente');
});
const r2 = v => Math.round(v * 100) / 100;

test('planificación: capacidad por turno, reparto de OT, propuesta, día del mecánico y demanda', async () => {
  // próximo día laborable
  let dia = new Date(); do { dia = new Date(dia.getTime() + 864e5); } while ([0, 6].includes(dia.getDay()));
  dia = dia.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '880', NumOT: '1-A-261880', idSituacion: '7', Estado: '0', Matricula: '8800AAA', Marca: 'SEAT', Modelo: 'LEON', FechaPrevistaEntrega: dia },
    { idOT: '881', NumOT: '1-A-261881', idSituacion: '13', Estado: '0', Matricula: '8810BBB', Marca: 'FORD', Modelo: 'FOCUS' }
  ] } });
  await req('POST', '/api/ingest/datasets/ots_trabajos', { key: KEY, body: { filas: [
    { idOT: '880', idLinea: '1', Trabajo: 'CAMBIO DISTRIBUCION', Minutos: '180' }, { idOT: '880', idLinea: '2', Trabajo: 'BOMBA DE AGUA', Minutos: '30' },
    { idOT: '881', idLinea: '1', Trabajo: 'EMBRAGUE', Minutos: '240' }
  ] } });
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  const d = (await req('GET', '/api/plan/dia?dia=' + dia, { user: 'jefe' })).j;
  assert.equal(d.ok, true, JSON.stringify(d));
  const m = d.mecanicos.find(x => x.id === meca.id);
  assert.ok(m && m.capacidad > 0, 'tiene turno ese día');
  const o = d.pendientes.find(x => x.id === '880'); assert.equal(o.sinAsignar, 210); assert.equal(o.tipo, 'taller');
  assert.equal(d.pendientes.find(x => x.id === '881').tipo, 'espera');
  // propuesta: solo la OT en el taller, no la que espera recambio
  const pr = (await req('POST', '/api/plan/proponer', { user: 'jefe', body: { dia } })).j;
  assert.ok(pr.propuesta.some(x => x.ot === '880')); assert.ok(!pr.propuesta.some(x => x.ot === '881'));
  // el mecánico no puede asignar
  assert.equal((await req('POST', '/api/plan/asignar', { user: 'meca', body: { dia, user_id: meca.id, ot_id: '880' } })).code, 403);
  const a = (await req('POST', '/api/plan/asignar', { user: 'jefe', body: { dia, user_id: meca.id, ot_id: '880' } })).j;
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.lineas, 2); assert.equal(a.min, 210);
  const d2 = (await req('GET', '/api/plan/dia?dia=' + dia, { user: 'jefe' })).j;
  assert.ok(!d2.pendientes.some(x => x.id === '880'), 'ya no sale como pendiente');
  assert.equal(d2.mecanicos.find(x => x.id === meca.id).asignado, 210);
  // el mecánico ve solo su día
  const yo = (await req('GET', '/api/plan/dia?dia=' + dia, { user: 'meca' })).j;
  assert.equal(yo.verTodo, false); assert.equal(yo.mecanicos.length, 1); assert.equal(yo.mecanicos[0].asignaciones.length, 2); assert.equal(yo.pendientes, undefined);
  assert.equal((await req('GET', '/api/plan/perdido', { user: 'meca' })).code, 403);
  // mover y quitar
  const id = yo.mecanicos[0].asignaciones[0].id;
  assert.equal((await req('POST', '/api/plan/asignacion/' + id, { user: 'jefe', body: { minutos: 200 } })).j.ok, true);
  assert.equal((await req('DELETE', '/api/plan/asignacion/' + id, { user: 'jefe' })).j.ok, true);
  // demanda y tiempo perdido
  const dem = (await req('GET', '/api/plan/demanda', { user: 'jefe' })).j;
  assert.equal(dem.ok, true); assert.ok(dem.dias.length >= 5); assert.equal(dem.espera.ots, 1);
  const per = (await req('GET', '/api/plan/perdido', { user: 'jefe' })).j;
  assert.equal(per.ok, true, JSON.stringify(per)); assert.ok(Array.isArray(per.personas));
  // no se planifica un día pasado
  assert.equal((await req('POST', '/api/plan/asignar', { user: 'jefe', body: { dia: '2020-01-02', user_id: meca.id, ot_id: '880' } })).code, 400);
});

test('carga del taller: mecánico por llave, coches sin tiempos, oficina, cambios de todos y ajustes solo de gestión', async () => {
  let dia = new Date(); do { dia = new Date(dia.getTime() + 864e5); } while ([0, 6].includes(dia.getDay()));
  dia = dia.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '890', NumOT: '1-A-261890', idSituacion: '7', Estado: '0', Matricula: '8900AAA', Marca: 'SEAT', Modelo: 'LEON', FechaEntrada: '2026-01-05 08:00', FechaPrevistaEntrega: dia },
    { idOT: '891', NumOT: '1-A-261891', idSituacion: '4', Estado: '0', Matricula: '8910BBB', Marca: 'DACIA', Modelo: 'SANDERO', FechaEntrada: dia + ' 09:00' },
    { idOT: '892', NumOT: '1-A-261892', idSituacion: '13', Estado: '0', Matricula: '8920CCC', Marca: 'FORD', Modelo: 'FOCUS' },
    { idOT: '893', NumOT: '1-A-261893', idSituacion: '27', Estado: '0', Matricula: '8930DDD', Marca: 'KIA', Modelo: 'CEED' },
    { idOT: '894', NumOT: '1-A-261894', idSituacion: '14', Estado: '0', Matricula: '8940EEE', Marca: 'VW', Modelo: 'POLO' },
    { idOT: '895', NumOT: '1-A-261895', idSituacion: '18', Estado: '0', Matricula: '8950FFF', Marca: 'OPEL', Modelo: 'CORSA' },
    { idOT: '896', NumOT: '1-A-261896', idSituacion: '20', Estado: '0', Matricula: '8960GGG', Marca: 'FIAT', Modelo: 'PUNTO' }
  ] } });
  await req('POST', '/api/ingest/datasets/ots_trabajos', { key: KEY, body: { filas: [{ idOT: '893', idLinea: '1', Trabajo: 'REVISION', Minutos: '300' }, { idOT: '890', idLinea: '1', Trabajo: 'DISTRIBUCION', Minutos: '120' }, { idOT: '892', idLinea: '1', Trabajo: 'EMBRAGUE', Minutos: '240' }] } });
  await req('POST', '/api/ingest/datasets/ots_detalle', { key: KEY, body: { filas: [{ idOT: '890', NumLlave: 'ME', FechaPrevistaEntrega: dia + ' 13:00' }] } });
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  let g = (await req('GET', '/api/plan/carga', { user: 'meca' })).j;
  assert.equal(g.ok, true, JSON.stringify(g)); assert.equal(g.semana.length, 5);
  const c890 = g.coches.find(c => c.id === '890');
  assert.equal(c890.resp, meca.id); assert.equal(c890.por, 'llave'); assert.equal(c890.pend, 120); assert.ok(c890.fin, 'tiene fin previsto');
  const c891 = g.coches.find(c => c.id === '891');
  assert.equal(c891.tipo, 'cita'); assert.equal(c891.sinTiempo, true);
  assert.ok(g.alertas.some(a => a.tipo === 'sintiempo' && a.ot === '891'));
  assert.equal(g.coches.find(c => c.id === '892').tipo, 'espera');
  // coches de verdad en el taller (para las plazas): 07 sí, cita no
  const tl = (await req('GET', '/api/taller', { user: 'jefe' })).j;
  assert.equal(tl.plazas, 20); assert.equal(tl.ots.find(o => o.id === '892').enTaller, true); assert.equal(tl.ots.find(o => o.id === '891').enTaller, false);
  assert.equal(g.enTaller, tl.ots.filter(o => o.enTaller).length);
  // 081 Trend Cars: no está en el taller (no carga a ningún mecánico), solo el informe en oficina
  const t893 = g.coches.find(c => c.id === '893');
  assert.equal(t893.tipo, 'oficina'); assert.equal(t893.fin, null);
  assert.ok(!g.mecanicos.some(m => m.dias.some(x => (x.bloques || []).some(b => b.ot === '893'))));
  // Las tareas de oficina van «lo antes posible»: un viernes por la tarde caen ya en la semana siguiente (la de `dia`)
  const sigSemana = (await req('GET', '/api/plan/carga?desde=' + dia, { user: 'meca' })).j;
  const enOficina = txt => [g, sigSemana].some(x => x.oficina.some(o => (o.tareas || []).some(t => t.includes(txt))));
  assert.ok(enOficina('Informe Trend Cars 8930DDD · 15 min'));
  // 12 facturar: solo oficina (Alba); 14 (141 pre no aceptado / 13…): fuera, no sale; 08 prueba / lavado: sin José en este taller, sin mecánico
  assert.equal(g.coches.find(c => c.id === '895').tipo, 'oficina');
  assert.ok(enOficina('Facturar 8950FFF'));
  assert.ok(!g.coches.some(c => c.id === '896'));
  const p894 = g.coches.find(c => c.id === '894');
  assert.equal(p894.tipo, 'taller'); assert.equal(p894.por, 'pruebas'); assert.equal(p894.pend, 15);
  assert.ok(g.oficina.length === 5 && g.taller.length === 5);
  // cualquiera que ve Plan puede apuntar el tiempo y cambiar el mecánico
  assert.equal((await req('POST', '/api/plan/carga/ot/891', { user: 'meca', body: { minutos: 90, user_id: meca.id } })).j.ok, true);
  g = (await req('GET', '/api/plan/carga?desde=' + dia, { user: 'meca' })).j;
  const c2 = g.coches.find(c => c.id === '891');
  assert.equal(c2.pend, 90); assert.equal(c2.por, 'app'); assert.equal(c2.resp, meca.id);
  assert.ok(g.semana.includes(dia));
  // la cita no empieza antes de su hora de entrada
  assert.ok(!c2.inicio || c2.inicio >= dia + ' 09:00', c2.inicio);
  // desmontar / montar: el 890 (120 min) se parte en 60 + 60 y el montaje espera 2 días
  assert.equal((await req('POST', '/api/plan/carga/ot/890', { user: 'meca', body: { dividir: true, espera_h: 48 } })).j.ok, true);
  g = (await req('GET', '/api/plan/carga', { user: 'meca' })).j;
  const dv = g.coches.find(c => c.id === '890');
  assert.equal(dv.dividir, true); assert.equal(dv.esperaH, 48); assert.ok(dv.montarDesde, 'tiene fecha de montaje');
  const desm = g.mecanicos.flatMap(m => m.dias.flatMap(x => x.bloques || [])).filter(b => b.ot === '890');
  if (desm.length) { assert.ok(desm.some(b => b.texto.startsWith('🔧 Desmontar'))); }
  assert.ok(dv.fin === null || dv.fin.slice(0, 10) >= dv.montarDesde.slice(0, 10), 'se termina después de la espera');
  assert.equal((await req('POST', '/api/plan/carga/ot/890', { user: 'meca', body: { dividir: false } })).j.ok, true);
  // trabajo hecho sin terminar el coche: deja de contar como pendiente; se puede deshacer
  assert.equal((await req('POST', '/api/taller/890/linea/1/hecha', { user: 'meca', body: { hecha: true } })).j.ok, true);
  const tl2 = (await req('GET', '/api/taller', { user: 'meca' })).j;
  assert.ok(tl2.ots.find(o => o.id === '890').trabajos.find(t => t.id === '1').terminado);
  // el trabajo dice quién lo ha fichado y cuánto (lista vacía si nadie)
  const l890 = tl2.ots.find(o => o.id === '890').trabajos.find(t => t.id === '1');
  assert.ok(Array.isArray(l890.quienes)); assert.equal(l890.quienes.reduce((a, x) => a + x.min, 0), l890.hecho);
  assert.equal((await req('GET', '/api/plan/carga', { user: 'meca' })).j.coches.find(c => c.id === '890').pend, 0);
  assert.equal((await req('POST', '/api/taller/890/linea/1/hecha', { user: 'meca', body: { hecha: false } })).j.ok, true);
  assert.equal((await req('GET', '/api/plan/carga', { user: 'meca' })).j.coches.find(c => c.id === '890').pend, 120);
  assert.equal((await req('POST', '/api/taller/890/linea/99/hecha', { user: 'meca', body: { hecha: true } })).code, 404);
  // plano del taller: cada coche en una plaza; una plaza, un coche; se puede quitar
  const pl0 = (await req('GET', '/api/taller', { user: 'meca' })).j;
  assert.equal(pl0.elevadores, 4); assert.equal(pl0.ots.find(o => o.id === '890').plaza, null);
  assert.equal((await req('POST', '/api/taller/890/plaza', { user: 'meca', body: { plaza: 2 } })).j.plaza, 2);
  assert.equal((await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(o => o.id === '890').plaza, 2);
  assert.equal((await req('POST', '/api/taller/890/plaza', { user: 'meca', body: { plaza: 999 } })).code, 400);
  assert.equal((await req('POST', '/api/taller/999999/plaza', { user: 'meca', body: { plaza: 3 } })).code, 404);
  assert.equal((await req('POST', '/api/taller/890/plaza', { user: 'meca', body: { plaza: null } })).j.ok, true);
  assert.equal((await req('GET', '/api/taller', { user: 'meca' })).j.ots.find(o => o.id === '890').plaza, null);
  // orden a mano (arrastrar en la barra de tiempo): se guarda, marca los bloques y se puede quitar
  assert.equal((await req('POST', '/api/plan/carga/orden', { user: 'meca', body: { user_id: meca.id, ots: ['891', '890'] } })).j.ok, true);
  let go = (await req('GET', '/api/plan/carga', { user: 'meca' })).j;
  assert.equal(go.coches.find(c => c.id === '891').orden, 1); assert.equal(go.coches.find(c => c.id === '890').orden, 2);
  assert.ok(go.mecanicos.flatMap(m => m.dias.flatMap(x => x.bloques || [])).filter(b => b.ot === '890').every(b => b.man));
  assert.equal((await req('POST', '/api/plan/carga/orden', { user: 'meca', body: { user_id: 999999, ots: ['890'] } })).code, 400);
  assert.equal((await req('POST', '/api/plan/carga/orden', { user: 'meca', body: { user_id: meca.id, ots: ['999999'], mover: '999999' } })).code, 404);
  assert.equal((await req('POST', '/api/plan/carga/orden', { user: 'meca', body: { limpiar: ['890'] } })).j.ok, true);
  go = (await req('GET', '/api/plan/carga', { user: 'meca' })).j;
  assert.equal(go.coches.find(c => c.id === '890').orden, null); assert.equal(go.coches.find(c => c.id === '891').orden, 1);
  assert.ok(await one("SELECT 1 FROM plan_ia_eventos WHERE tipo='orden_manual'"));
  // cambiar de mecánico desde la lista quita el orden a mano
  assert.equal((await req('POST', '/api/plan/carga/ot/891', { user: 'meca', body: { user_id: 'nadie' } })).j.ok, true);
  assert.equal((await req('GET', '/api/plan/carga', { user: 'meca' })).j.coches.find(c => c.id === '891').resp, null);
  assert.equal((await req('GET', '/api/plan/carga', { user: 'meca' })).j.coches.find(c => c.id === '891').orden, null);
  assert.equal((await req('POST', '/api/plan/carga/ot/999999', { user: 'meca', body: { minutos: 30 } })).code, 404);
  // ajustes: solo gestión
  assert.equal((await req('PUT', '/api/plan/carga/config', { user: 'meca', body: { reserva: 20 } })).code, 403);
  const cf = (await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { reserva: 20, recepEntrega: 15, presupuesto: 15 } })).j;
  assert.equal(cf.ok, true); assert.equal(cf.config.reserva, 20);
  // mecánico de pruebas y reglas de situación desde Ajustes
  assert.equal((await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { mecPruebas: meca.id, situaciones: { 20: { taller: true, mec: 'no', ofi: 'presupuesto', min: 20 } } } })).j.ok, true);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  g = (await req('GET', '/api/plan/carga', { user: 'jefe' })).j;
  assert.equal(g.coches.find(c => c.id === '894').resp, meca.id);
  assert.equal(g.coches.find(c => c.id === '896').tipo, 'oficina');
  assert.equal(g.reglas.find(r => r.id === '20').min, 20);
  // mecánicos de la carga: por defecto también quien tiene situación de taller aunque no esté en los KPIs; se eligen en Ajustes
  const jefe = await one("SELECT id FROM users WHERE usuario='jefe'");
  await q("UPDATE users SET config = config || '{\"situaciones\":[\"10\"]}'::jsonb WHERE id=$1", [jefe.id]);
  g = (await req('GET', '/api/plan/carga', { user: 'jefe' })).j;
  assert.ok(g.equipo.some(m => m.id === jefe.id), 'con situación de taller cuenta como mecánico');
  assert.equal((await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { mecanicos: [meca.id] } })).j.ok, true);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  assert.deepEqual((await req('GET', '/api/plan/carga', { user: 'jefe' })).j.equipo.map(m => m.id), [meca.id]);
  await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { mecanicos: [meca.id, jefe.id] } });
  await q("UPDATE users SET config = config - 'situaciones' WHERE id=$1", [jefe.id]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  (await import('../server/tenants.js')).limpiarCacheTenants();
  assert.equal((await req('GET', '/api/plan/carga', { user: 'jefe' })).j.config.reserva, 20);
  // tareas fijas: meter coches al final del turno de los mecánicos (sacar: solo quien entra a las 7:00)
  {
    const x = g.mecanicos.find(m => m.id === meca.id).dias[g.semana.indexOf(dia)];
    if (x && x.turno) { assert.ok(x.bloques.some(b => b.texto.includes('Meter coches'))); assert.ok(x.fijas >= 15); }
    const yo = (await req('GET', '/api/tiempos/yo', { user: 'meca' })).j; assert.equal(yo.ok, true); assert.ok('tareaFija' in yo);
  }
  // con horario: quien entra a las 7:00 saca los coches (30 min al empezar)
  {
    const s7 = { 1: ['07:00', '16:00'], 2: ['07:00', '16:00'], 3: ['07:00', '16:00'], 4: ['07:00', '16:00'], 5: ['07:00', '15:00'] };
    assert.equal((await req('POST', '/api/jornada/calendario', { user: 'jefe', body: { user_id: meca.id, desde: '2026-11-02', horario: { semanas: [s7], inicio: '2026-11-02' } } })).j.ok, true);
    const g7 = (await req('GET', '/api/plan/carga?desde=' + dia, { user: 'jefe' })).j;
    const x7 = g7.mecanicos.find(m => m.id === meca.id).dias[g7.semana.indexOf(dia)];
    assert.equal(x7.ini, '07:00'); assert.ok(x7.bloques.some(b => b.texto.includes('Sacar coches') && b.desde === '07:00'), JSON.stringify(x7.bloques));
    assert.ok(!x7.bloques.some(b => b.tipo !== 'fija' && b.desde < '07:30'), 'nada antes de sacar los coches');
    // hoy (si trabaja): tampoco empieza a trabajar antes de sacar los coches
    const xh = g7.mecanicos.find(m => m.id === meca.id).dias[g7.semana.indexOf(g7.hoy)];
    if (xh && xh.turno && xh.bloques.some(b => b.texto.includes('Sacar'))) assert.ok(!xh.bloques.some(b => b.tipo !== 'fija' && b.desde < '07:30'), JSON.stringify(xh.bloques));
    await q("DELETE FROM jornada_calendario WHERE user_id=$1 AND desde='2026-11-02'", [meca.id]);
  }
  // quien es oficina y mecánico a la vez cuenta una sola vez: lo que no cubre la oficina sale de su tiempo de taller
  const solo = (await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { oficina: [meca.id], presupuesto: 60 } })).j;
  assert.equal(solo.ok, true);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  g = (await req('GET', '/api/plan/carga?desde=' + dia, { user: 'jefe' })).j;
  const i = g.semana.indexOf(dia), x = g.mecanicos.find(m => m.id === meca.id).dias[i];
  assert.ok(x.oficina > 0, 'parte de su día va a oficina'); assert.equal(x.cap, x.capDia - x.oficina);
  const fj = g.oficinaFilas.find(p => p.id === meca.id); assert.ok(fj && fj.compartido); assert.ok(x.oficina > 0 && x.oficina <= fj.dias[i].carga, 'lo que hace en oficina sale de su taller');
  assert.ok(fj.dias[i].cap <= 120, 'como mucho 2 h de oficina al día');
  assert.equal((await req('GET', '/api/plan/carga', { user: 'otro', host: 'b.test' })).j.coches.length, 0, 'otro taller no ve nada');
});

test('carga de oficina: preparar la cita el día que se crea, recepción y recogida a su hora, línea de tiempo', async () => {
  const hoyD = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  let dia = new Date(); do { dia = new Date(dia.getTime() + 864e5); } while ([0, 6].includes(dia.getDay()));
  dia = dia.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  const base = (await one("SELECT filas FROM datasets d JOIN tenants t ON t.id=d.tenant_id WHERE t.slug='a' AND d.clave='ots_abiertas'")) || { filas: [] };
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '981', NumOT: '1-A-261981', idSituacion: '4', Estado: '0', Matricula: '9810AAA', Marca: 'SEAT', Modelo: 'IBIZA', FechaEntrada: dia + ' 09:30', FechaPrevistaEntrega: dia + ' 17:00' },
    { idOT: '982', NumOT: '1-A-261982', idSituacion: '15', Estado: '0', Matricula: '9820BBB', Marca: 'VW', Modelo: 'GOLF', FechaEntrada: '2026-01-05 08:00' }
  ] } });
  // avisos: el de una matrícula con OT abierta lleva el coche, la OT y la situación (para abrir la OT desde la matrícula)
  await req('POST', '/api/ingest/avisos', { key: KEY, body: { titulo: 'Cliente pregunta por su coche', categoria: 'clientes', matricula: '9810-AAA' } });
  const avs = (await req('GET', '/api/avisos', { user: 'jefe' })).j.pendientes;
  const conOt = avs.find(a => a.titulo === 'Cliente pregunta por su coche');
  assert.equal(conOt.ot.id, '981'); assert.equal(conOt.ot.num, '1-A-261981'); assert.equal(conOt.ot.veh, 'SEAT IBIZA'); assert.ok(conOt.ot.sit.startsWith('03'));
  // oficina «pura» (como Alba): el usuario de oficina
  const ofiU = await one("SELECT id FROM users WHERE usuario='ofi'");
  const cfg0 = (await req('GET', '/api/plan/carga', { user: 'jefe' })).j.config;
  await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { oficina: [ofiU.id] } });
  const g = (await req('GET', '/api/plan/carga?desde=' + dia, { user: 'jefe' })).j;
  assert.equal(g.ok, true);
  const todas = g.oficinaFilas.flatMap(p => p.dias.flatMap(x => (x.tareas || []).map(t => (x.dia || '') + ' ' + t)));
  const linea = g.oficinaFilas.flatMap(p => p.dias.flatMap(x => (x.linea ? x.linea.bloques.map(b => x.dia + ' ' + b.desde + ' ' + b.texto) : [])));
  // la cita se ha creado hoy: 10 min de preparación hoy (si hoy entra en la semana que se ve)
  const g0 = (await req('GET', '/api/plan/carga', { user: 'jefe' })).j;
  const hoyT = g0.oficinaFilas.flatMap(p => p.dias.flatMap(x => x.dia === hoyD ? x.tareas || [] : []));
  if (g0.semana.includes(hoyD) && hoyD < dia) assert.ok(hoyT.some(t => t.startsWith('🗂️ Preparar cita 9810AAA · 10 min')), JSON.stringify(hoyT));
  assert.ok(todas.some(t => t.startsWith(dia + ' 📥 Recepción 9810AAA · 8 min')), JSON.stringify(todas));
  assert.ok(todas.some(t => t.startsWith(dia + ' 🔑 Recogida 9810AAA · 8 min')), JSON.stringify(todas));
  assert.ok(linea.some(t => t === dia + ' 09:30 📥 Recepción 9810AAA'), JSON.stringify(g.oficinaFilas.map(p => [p.nombre, p.compartido, p.dias.map(x => x.dia + ':' + !!x.linea + ':' + (x.tareas||[]).length)])));
  assert.ok(linea.some(t => t.startsWith(dia + ' ') && t.includes('🔑 Recogida 9810AAA')));
  // 09 acabado sin fecha: una sola recogida (hoy), no aviso + entrega
  const r982 = g0.oficinaFilas.flatMap(p => p.dias.flatMap(x => x.tareas || [])).filter(t => t.includes('9820BBB'));
  assert.equal(r982.length, 1, JSON.stringify(r982)); assert.ok(r982[0].startsWith('🔑 Recogida'));
  await req('PUT', '/api/plan/carga/config', { user: 'jefe', body: { oficina: cfg0.oficina } });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: base.filas } });
});

test('ausencias por horas: se descuentan solo esas horas en Carga y en Turnos y demanda', async () => {
  let dia = new Date(); do { dia = new Date(dia.getTime() + 864e5); } while ([0, 6].includes(dia.getDay()));
  dia = dia.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  const fila = g => g.mecanicos.find(m => m.id === meca.id).dias.find(x => x.dia === dia);
  const antes = fila((await req('GET', '/api/plan/carga?desde=' + dia, { user: 'jefe' })).j);
  const demA = (await req('GET', '/api/plan/demanda', { user: 'jefe' })).j.dias.find(x => x.dia === dia);
  // horas mal puestas
  assert.equal((await req('POST', '/api/indicadores/ausencias', { user: 'jefe', body: { user_id: meca.id, tipo: 'permiso', desde: dia, hasta: dia, hora_desde: '12:00', hora_hasta: '10:00' } })).code, 400);
  // el mecánico apunta la suya (no la de otro, ni vacaciones): cuenta ya y la oficina recibe un aviso; puede quitarla
  const jefeU = await one("SELECT id FROM users WHERE usuario='jefe'");
  assert.equal((await req('POST', '/api/indicadores/ausencias', { user: 'meca', body: { user_id: jefeU.id, tipo: 'permiso', desde: dia, hasta: dia, hora_desde: '10:00', hora_hasta: '12:00' } })).code, 403);
  assert.equal((await req('POST', '/api/indicadores/ausencias', { user: 'meca', body: { user_id: meca.id, tipo: 'vacaciones', desde: dia, hasta: dia } })).code, 400);
  const propia = (await req('POST', '/api/indicadores/ausencias', { user: 'meca', body: { user_id: meca.id, tipo: 'permiso', desde: dia, hasta: dia, hora_desde: '15:00', hora_hasta: '15:30', nota: 'Recoger a mi hijo' } })).j;
  assert.equal(propia.ok, true);
  assert.ok(await one("SELECT 1 FROM avisos WHERE ref=$1 AND titulo LIKE '🩺 %ha apuntado una ausencia'", ['aus:' + propia.id]));
  assert.equal((await req('DELETE', '/api/indicadores/ausencias/' + propia.id, { user: 'meca' })).j.ok, true);
  const r = (await req('POST', '/api/indicadores/ausencias', { user: 'jefe', body: { user_id: meca.id, tipo: 'permiso', desde: dia, hasta: dia, hora_desde: '10:00', hora_hasta: '12:00', nota: 'Cita médica' } })).j;
  assert.equal(r.ok, true);
  const desp = fila((await req('GET', '/api/plan/carga?desde=' + dia, { user: 'jefe' })).j);
  assert.equal(desp.parcial, 120); assert.ok(desp.capDia < antes.capDia, desp.capDia + ' < ' + antes.capDia);
  const bl = desp.bloques.find(b => b.tipo === 'ausente');
  assert.equal(bl.desde, '10:00'); assert.equal(bl.hasta, '12:00'); assert.ok(bl.texto.includes('Cita médica'));
  // ningún trabajo cae dentro de la ausencia
  assert.ok(!desp.bloques.some(b => b.tipo !== 'ausente' && b.desde < '12:00' && b.hasta > '10:00'), JSON.stringify(desp.bloques));
  const demD = (await req('GET', '/api/plan/demanda', { user: 'jefe' })).j.dias.find(x => x.dia === dia);
  if (demA && demD) assert.equal(demA.capacidad - demD.capacidad, 120);
  const lista = (await req('GET', '/api/indicadores/ausencias', { user: 'jefe' })).j.ausencias;
  assert.ok(lista.some(a => a.hora_desde === '10:00' && a.hora_hasta === '12:00'));
  assert.equal((await req('DELETE', '/api/indicadores/ausencias/' + r.id, { user: 'jefe' })).j.ok, true);
});

test('carga del taller con IA: recomendaciones, aplicar / rechazar, preguntar, lo aprendido, tope propio y solo oficina', async () => {
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  const http = await import('node:http');
  const pedidos = [];
  const falso = http.createServer((rq, rs) => { let s = ''; rq.on('data', d => s += d); rq.on('end', () => {
    const b = JSON.parse(s); pedidos.push(b);
    const texto = b.tarea === 'carga_aprender' ? JSON.stringify({ notas: ['Las distribuciones las hace MECA', 'Los lunes entran más coches'] })
      : b.tarea === 'carga_pregunta' ? 'Respuesta: ' + JSON.stringify({ respuesta: 'Mejor MECA el viernes a las 8:00', recomendaciones: [] })
      : JSON.stringify({ resumen: 'Día justo.', recomendaciones: [{ texto: 'Pasa el 8900AAA a MECA', accion: { tipo: 'mecanico', ot: '890', user_id: meca.id } }, { texto: 'Llama al cliente del Focus', accion: null }, { texto: 'Inventada', accion: { tipo: 'mecanico', ot: '890', user_id: 99999 } }] });
    rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify({ ok: true, texto, usage: { input_tokens: 5000, output_tokens: 500 } }));
  }); });
  await new Promise(res => falso.listen(0, '127.0.0.1', res));
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  await req('POST', '/api/plan/carga/ot/890', { user: 'jefe', body: { user_id: 'nadie' } });
  // los mecánicos no ven la supervisión
  assert.equal((await req('GET', '/api/plan/ia', { user: 'meca' })).code, 403);
  let r = await req('POST', '/api/plan/ia/analizar', { user: 'jefe' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.recomendaciones, 3);
  assert.equal(pedidos[0].tarea, 'carga_manual'); assert.equal(pedidos[0].modelo, 'claude-sonnet-5-5'); assert.ok(pedidos[0].prompt.includes('8900AAA'));
  let ia = (await req('GET', '/api/plan/ia', { user: 'jefe' })).j;
  const pend = ia.recos.filter(x => x.estado === 'pendiente');
  assert.equal(pend.length, 3); assert.equal(pend.find(x => x.texto === 'Inventada').accion, null, 'un mecánico que no existe no se aplica');
  assert.ok(ia.gastoMes > 0); assert.equal(ia.config.limiteMes, 10);
  // aplicar: el coche pasa a ese mecánico
  const rec = pend.find(x => x.accion);
  assert.equal((await req('POST', '/api/plan/ia/reco/' + rec.id, { user: 'jefe', body: { accion: 'aplicar' } })).j.ok, true);
  const c = (await req('GET', '/api/plan/carga', { user: 'jefe' })).j.coches.find(x => x.id === '890');
  assert.equal(c.resp, meca.id); assert.equal(c.por, 'app');
  const otra = pend.find(x => x.texto.startsWith('Llama'));
  assert.equal((await req('POST', '/api/plan/ia/reco/' + otra.id, { user: 'jefe', body: { accion: 'rechazar', motivo: 'ya lo llamó Alba' } })).j.ok, true);
  assert.equal((await req('POST', '/api/plan/ia/reco/' + otra.id, { user: 'jefe', body: { accion: 'aplicar' } })).code, 400, 'ya resuelta');
  // las decisiones quedan para aprender
  const ev = await all("SELECT tipo FROM plan_ia_eventos ORDER BY id");
  assert.ok(['cambio_mecanico', 'reco_aplicada', 'reco_rechazada'].every(t => ev.some(e => e.tipo === t)), JSON.stringify(ev));
  // preguntar
  r = await req('POST', '/api/plan/ia/preguntar', { user: 'jefe', body: { pregunta: '¿Quién hace un embrague el viernes?' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  ia = (await req('GET', '/api/plan/ia', { user: 'jefe' })).j;
  assert.equal(ia.recos.find(x => x.tanda === 'pregunta' && x.estado === 'info').resumen, 'Mejor MECA el viernes a las 8:00');
  // aprender: la IA escribe su libreta; lo del equipo no lo toca
  assert.equal((await req('POST', '/api/plan/ia/notas', { user: 'jefe', body: { texto: 'José hace la oficina por la mañana' } })).j.ok, true);
  r = await req('POST', '/api/plan/ia/aprender', { user: 'jefe' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.ok(pedidos.at(-1).prompt.includes('ya lo llamó Alba'), 'aprende de los motivos');
  await req('POST', '/api/plan/ia/aprender', { user: 'jefe' });
  let notas = (await req('GET', '/api/plan/ia', { user: 'jefe' })).j.notas;
  assert.equal(notas.filter(n => n.origen === 'ia').length, 2, 'se reescribe, no se duplica'); assert.equal(notas.filter(n => n.origen === 'equipo').length, 1);
  const n1 = notas.find(n => n.origen === 'ia');
  assert.equal((await req('PUT', '/api/plan/ia/notas/' + n1.id, { user: 'jefe', body: { texto: 'Las distribuciones las hace Alex' } })).j.ok, true);
  notas = (await req('GET', '/api/plan/ia', { user: 'jefe' })).j.notas;
  assert.equal(notas.find(n => n.id === n1.id).origen, 'equipo', 'corregida por una persona: ya no la toca la IA');
  assert.equal((await req('DELETE', '/api/plan/ia/notas/' + notas[0].id, { user: 'jefe' })).j.ok, true);
  // tope propio
  assert.equal((await req('PUT', '/api/plan/ia/config', { user: 'jefe', body: { limiteMes: 0 } })).j.config.limiteMes, 0);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  r = await req('POST', '/api/plan/ia/analizar', { user: 'jefe' });
  assert.equal(r.code, 400); assert.match(r.j.error, /Tope/);
  await req('PUT', '/api/plan/ia/config', { user: 'jefe', body: { limiteMes: 10 } });
  falso.close();
});


test('widgets: código de solo lectura por usuario, datos según el rol, anular y aislamiento entre talleres', async () => {
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '950', NumOT: '261950', idSituacion: '8', Estado: '0', Matricula: '9500AAA', Marca: 'SEAT', Modelo: 'LEON', FechaPrevistaEntrega: '2020-01-01' },
    { idOT: '951', NumOT: '261951', idSituacion: '13', Estado: '0', Matricula: '9510BBB', Marca: 'FORD', Modelo: 'FOCUS' },
    { idOT: '952', NumOT: '261952', idSituacion: '15', Estado: '0', Matricula: '9520CCC', Marca: 'KIA', Modelo: 'CEED' }
  ] } });
  await req('POST', '/api/ingest/datasets/ots_trabajos', { key: KEY, body: { filas: [{ idOT: '950', idLinea: '1', Trabajo: 'EMBRAGUE', Minutos: '120' }] } });
  // sin código o con uno falso: 401
  assert.equal((await req('GET', '/api/widget')).code, 401);
  const falso = await app.inject({ method: 'GET', url: '/api/widget', headers: { host: 'a.test', authorization: 'Bearer rw_' + 'x'.repeat(32) } });
  assert.equal(falso.statusCode, 401);
  // crear códigos (se devuelve una sola vez y se guarda solo la huella)
  const cj = (await req('POST', '/api/widget/codigos', { user: 'jefe', body: { nombre: 'iPhone José' } })).j;
  assert.equal(cj.ok, true, JSON.stringify(cj)); assert.match(cj.codigo, /^rw_/);
  assert.equal((await one('SELECT count(*)::int n FROM widget_tokens WHERE token_hash=$1', [sha256(cj.codigo)])).n, 1);
  const cm = (await req('POST', '/api/widget/codigos', { user: 'meca', body: { nombre: 'iPhone' } })).j;
  const w = async (codigo, host = 'a.test') => { const r = await app.inject({ method: 'GET', url: '/api/widget', headers: { host, authorization: 'Bearer ' + codigo } }); return { code: r.statusCode, j: JSON.parse(r.body) }; };
  // administración: taller, avisos, fichajes, indicadores
  const a = await w(cj.codigo);
  assert.equal(a.code, 200, JSON.stringify(a.j));
  assert.ok(a.j.taller && a.j.avisos && a.j.fichajes && a.j.indicadores, JSON.stringify(Object.keys(a.j)));
  assert.equal(a.j.taller.grupos.find(g => g.k === 'rep').n >= 1, true);
  assert.equal(a.j.taller.grupos.find(g => g.k === 'par').n >= 1, true);
  assert.ok(a.j.taller.retrasados.some(x => x.matricula === '9500AAA' && x.dias > 0));
  // mecánico: solo lo suyo, sin avisos, fichajes de todos ni indicadores, y sin parados
  const e = await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '950', linea_id: '1' } });
  assert.equal(e.j.ok, true, JSON.stringify(e.j));
  const m = await w(cm.codigo);
  assert.equal(m.code, 200);
  assert.equal(m.j.avisos, undefined); assert.equal(m.j.fichajes, undefined); assert.equal(m.j.indicadores, undefined);
  assert.equal(m.j.mio.trabajo_en_marcha.matricula, '9500AAA'); assert.equal(m.j.mio.trabajo_en_marcha.previsto_min, 120);
  assert.ok(m.j.mio.coches.some(c => c.matricula === '9500AAA'));
  assert.ok(!m.j.taller.grupos.some(g => g.k === 'par'), 'el mecánico no ve el grupo de parados');
  // administración ve al mecánico trabajando
  assert.ok((await w(cj.codigo)).j.fichajes.en_marcha.some(f => f.matricula === '9500AAA'));
  await req('POST', '/api/tiempos/parar', { user: 'meca' });
  // otro taller: el código no vale
  assert.equal((await w(cj.codigo, 'b.test')).code, 401);
  // listar y anular (solo los propios)
  const lista = (await req('GET', '/api/widget/codigos', { user: 'jefe' })).j;
  assert.equal(lista.codigos.length, 1); assert.equal(lista.codigos[0].nombre, 'iPhone José'); assert.ok(lista.codigos[0].ultimo_uso);
  assert.equal((await req('DELETE', '/api/widget/codigos/' + cm.id, { user: 'jefe' })).code, 404);
  assert.equal((await req('DELETE', '/api/widget/codigos/' + cj.id, { user: 'jefe' })).j.ok, true);
  assert.equal((await w(cj.codigo)).code, 401);
  // máximo 5 por usuario
  for (let i = 0; i < 4; i++) assert.equal((await req('POST', '/api/widget/codigos', { user: 'meca', body: {} })).j.ok, true);
  assert.equal((await req('POST', '/api/widget/codigos', { user: 'meca', body: {} })).code, 409);
  // el script de Scriptable se sirve para copiarlo desde Mi área
  const s = await app.inject({ method: 'GET', url: '/widget/Reyman-Widget.js', headers: { host: 'a.test' } });
  assert.equal(s.statusCode, 200); assert.match(s.body, /REYMAN WIDGET/);
});

test('Revisiones: inspección de Trend Cars de principio a fin', async () => {
  const JPG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzCiiivtj4cKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD/9k=', 'base64');
  // oficina da de alta el cliente; el mecánico no puede
  assert.equal((await req('POST', '/api/revisiones/clientes', { user: 'meca', body: { nombre: 'X' } })).code, 403);
  const cli = (await req('POST', '/api/revisiones/clientes', { user: 'jefe', body: { nombre: 'Trend Cars', codigo: '5877', emails: 'trend@ejemplo.es', movil: '600111222', plazoHoras: 48 } })).j;
  assert.equal(cli.ok, true, JSON.stringify(cli)); assert.ok(cli.cliente.enlace.includes('/r/'));
  // el mecánico ve los clientes sin enlaces ni correos
  const cs = (await req('GET', '/api/revisiones/clientes', { user: 'meca' })).j;
  assert.equal(cs.clientes[0].emails, undefined);
  // sin matrícula ni bastidor no se crea; bastidor de 17
  assert.equal((await req('POST', '/api/revisiones', { user: 'meca', body: { cliente: cli.cliente.id } })).code, 400);
  assert.equal((await req('POST', '/api/revisiones', { user: 'meca', body: { cliente: cli.cliente.id, bastidor: 'ABC' } })).code, 400);
  const c = (await req('POST', '/api/revisiones', { user: 'meca', body: { cliente: cli.cliente.id, matricula: '1234 lmn', bastidor: 'vss zzz5fzlr123456', marca: 'SEAT', modelo: 'LEON ST CUPRA', km: '123.456' } })).j;
  assert.equal(c.ok, true, JSON.stringify(c));
  const id = c.inspeccion.id;
  assert.equal(c.inspeccion.matricula, '1234LMN'); assert.equal(c.inspeccion.bastidor, 'VSSZZZ5FZLR123456'); assert.equal(c.inspeccion.km, 123456); assert.equal(c.inspeccion.tipo, 'completa');
  assert.ok(c.inspeccion.cronoDesde, 'el cronómetro arranca solo');
  // la lista de puntos
  const l = (await req('GET', '/api/revisiones/lista', { user: 'meca' })).j;
  const puntos = l.secciones.flatMap(s => s.items);
  assert.ok(puntos.length > 50);
  // neumáticos: el estado se propone según el dibujo
  let p = (await req('PATCH', '/api/revisiones/' + id, { user: 'meca', body: { items: { neu_dibujo: { v: { dd: '2,5', di: '5', td: '6', ti: '6' } } } } })).j;
  assert.equal(p.inspeccion.items.neu_dibujo.e, 'aviso');
  assert.equal((await req('PATCH', '/api/revisiones/' + id, { user: 'meca', body: { items: { fre_delantero: { e: 'roto' } } } })).code, 400);
  // terminar con pocos puntos no deja
  assert.equal((await req('POST', '/api/revisiones/' + id + '/terminar', { user: 'meca' })).code, 400);
  const items = {};
  for (const x of puntos) items[x.id] = { e: 'ok' };
  items.fre_delantero = { e: 'mal', n: 'Discos con labio y vibración', v: '15' };
  items.mot_bateria = { e: 'aviso', v: '12,1' };
  delete items.neu_dibujo;
  p = (await req('PATCH', '/api/revisiones/' + id, { user: 'meca', body: { items, resumen: 'Buen estado general.' } })).j;
  assert.equal(p.ok, true); assert.equal(p.inspeccion.recuento.mal, 1); assert.equal(p.inspeccion.recuento.aviso, 2);
  // foto de un punto
  const f = await app.inject({ method: 'POST', url: '/api/revisiones/' + id + '/fotos?item=fre_delantero&nota=Disco%20delantero', payload: JPG, headers: { host: 'a.test', cookie: cookies.meca, 'content-type': 'image/jpeg' } });
  const fj = JSON.parse(f.body); assert.equal(fj.ok, true, f.body); assert.equal(fj.foto.item, 'fre_delantero');
  assert.equal((await app.inject({ method: 'GET', url: fj.foto.url, headers: { host: 'a.test', cookie: cookies.meca } })).statusCode, 200);
  // ficha: propuesta de veredicto y recomendaciones
  const g = (await req('GET', '/api/revisiones/' + id, { user: 'meca' })).j;
  assert.equal(g.propuesto.veredicto, 'reparar'); assert.equal(g.propuesto.recomendaciones[0].p, 'antes'); assert.equal(g.fotos.length, 1);
  // terminar: aviso a oficina y nota en la OT si la hubiera
  const t = (await req('POST', '/api/revisiones/' + id + '/terminar', { user: 'meca' })).j;
  assert.equal(t.ok, true, JSON.stringify(t)); assert.equal(t.inspeccion.estado, 'terminada'); assert.equal(t.inspeccion.veredicto, 'reparar'); assert.equal(t.inspeccion.cronoDesde, null);
  assert.ok(await one("SELECT id FROM avisos WHERE ref=$1 AND estado='pendiente'", ['rev:' + id]));
  // PDF
  const pdf = await app.inject({ method: 'GET', url: '/api/revisiones/' + id + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(pdf.statusCode, 200); assert.equal(pdf.headers['content-type'], 'application/pdf'); assert.ok(pdf.rawPayload.length > 5000);
  // el enlace público no existe hasta enviarlo
  const tk = (await one('SELECT token FROM rev_inspecciones WHERE id=$1', [id])).token;
  assert.equal((await app.inject({ method: 'GET', url: '/ri/' + tk, headers: { host: 'a.test' } })).statusCode, 404);
  // enviar: solo oficina
  assert.equal((await req('POST', '/api/revisiones/' + id + '/enviar', { user: 'meca', body: { canal: 'enlace' } })).code, 403);
  const e = (await req('POST', '/api/revisiones/' + id + '/enviar', { user: 'jefe', body: { canal: 'whatsapp' } })).j;
  assert.equal(e.ok, true, JSON.stringify(e)); assert.ok(e.whatsapp.startsWith('https://wa.me/34600111222?text='));
  assert.equal((await one("SELECT estado FROM avisos WHERE ref=$1", ['rev:' + id])).estado, 'hecho');
  const pub = await app.inject({ method: 'GET', url: '/ri/' + tk, headers: { host: 'a.test' } });
  assert.equal(pub.statusCode, 200); assert.equal(pub.headers['content-type'], 'application/pdf');
  // copia nocturna a OneDrive: solo fotos de inspecciones enviadas (o de más de 3 días)
  const pen = (await req('GET', '/api/ingest/revisiones/fotos/pendientes', { key: KEY })).j;
  assert.equal(pen.fotos.length, 1); assert.match(pen.fotos[0].ruta, /^DOCUMENTOS BBDD GEMICAR\/BBDD VEHICULOS\/TREND CARS\/1234LMN\/\d{4}-\d\d-\d\d_fre_delantero_\d+\.jpg$/);
  assert.equal((await app.inject({ method: 'GET', url: '/api/ingest/revisiones/fotos/' + pen.fotos[0].id + '/archivo', headers: { host: 'a.test', 'x-api-key': KEY } })).statusCode, 200);
  assert.equal((await req('POST', '/api/ingest/revisiones/fotos/' + pen.fotos[0].id + '/copiado', { key: KEY, body: { ruta: pen.fotos[0].ruta } })).j.ok, true);
  assert.equal((await req('GET', '/api/ingest/revisiones/fotos/pendientes', { key: KEY })).j.fotos.length, 0);
  // el informe enviado se sirve desde el PDF guardado aunque la foto ya solo esté en OneDrive
  const pub2 = await app.inject({ method: 'GET', url: '/ri/' + tk, headers: { host: 'a.test' } });
  assert.equal(pub2.statusCode, 200); assert.equal(pub2.rawPayload.length, pub.rawPayload.length);
  // portal del cliente
  const portal = await app.inject({ method: 'GET', url: cli.cliente.enlace.replace('https://a.test', ''), headers: { host: 'a.test' } });
  assert.equal(portal.statusCode, 200); assert.ok(portal.body.includes('1234LMN')); assert.ok(portal.body.includes('Apto tras reparar'));
  // enviada: el mecánico ya no la cambia; otro taller no la ve
  assert.equal((await req('PATCH', '/api/revisiones/' + id, { user: 'meca', body: { resumen: 'x' } })).code, 403);
  assert.equal((await req('GET', '/api/revisiones/' + id, { user: 'otro', host: 'b.test' })).code, 404);
  // lista
  const lista = (await req('GET', '/api/revisiones?estado=enviada&q=1234', { user: 'meca' })).j;
  assert.equal(lista.inspecciones.length, 1);
  // plazo de 48 h: aviso urgente cuando quedan 12 h
  const c2 = (await req('POST', '/api/revisiones', { user: 'meca', body: { cliente: cli.cliente.id, matricula: '9999XYZ', tipo: 'basica' } })).j;
  assert.equal(c2.inspeccion.tipo, 'basica'); assert.ok(c2.inspeccion.recuento.total < puntos.length);
  await q("UPDATE rev_inspecciones SET created_at = now() - interval '40 hours' WHERE id=$1", [c2.inspeccion.id]);
  const { revisarPlazos } = await import('../server/modules/revisiones/routes.js');
  assert.ok(await revisarPlazos() >= 1);
  const av = await one("SELECT * FROM avisos WHERE ref=$1", ['rev48:' + c2.inspeccion.id]);
  assert.equal(av.prioridad, 'urgente'); assert.match(av.titulo, /quedan 8 h/);
  assert.equal(await revisarPlazos(), 0, 'no se repite');
  // «Hecho» a mano: no vuelve a saltar aunque siga sin enviar
  assert.equal((await req('POST', '/api/avisos/' + av.id + '/hecho', { user: 'jefe' })).j.ok, true);
  assert.equal(await revisarPlazos(), 0, 'marcado hecho: no se crea otro');
  assert.equal((await one("SELECT count(*)::int AS n FROM avisos WHERE ref=$1", ['rev48:' + c2.inspeccion.id])).n, 1);
  await q("UPDATE avisos SET estado='pendiente', resuelto_por='', resuelto_en=NULL WHERE id=$1", [av.id]);
  // si la OT ya está cerrada en GemiCar, deja de avisar y el aviso pendiente queda hecho
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '555', NumOT: '261555', idSituacion: '7', Estado: '0', Matricula: '1111AAA' }] } });
  await q("UPDATE rev_inspecciones SET ot_id='777', ot_num='261777' WHERE id=$1", [c2.inspeccion.id]);
  await revisarPlazos();
  assert.equal((await one("SELECT estado, resuelto_por FROM avisos WHERE ref=$1", ['rev48:' + c2.inspeccion.id])).estado, 'hecho');
  assert.equal(await revisarPlazos(), 0, 'OT cerrada: no vuelve a avisar');
  // la app de revisiones se sirve aparte
  const r1 = await app.inject({ method: 'GET', url: '/revisiones', headers: { host: 'a.test' } });
  assert.equal(r1.statusCode, 302);
});

test('ficha de la OT: historial con notas, fichajes y planificación; plan en la lista del taller', async () => {
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '890', NumOT: '1-A-261890', idSituacion: '7', Estado: '0', Matricula: '8900AAA', Marca: 'SEAT', Modelo: 'IBIZA' }] } });
  await req('POST', '/api/ingest/datasets/ots_trabajos', { key: KEY, body: { filas: [{ idOT: '890', idLinea: '1', Trabajo: 'FRENOS', Minutos: '60' }] } });
  assert.equal((await req('POST', '/api/taller/890/nota', { user: 'meca', body: { texto: 'Pastillas al límite' } })).j.ok, true);
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: '890', linea_id: '1' } })).j.ok, true);
  await req('POST', '/api/tiempos/parar', { user: 'meca', body: {} });
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  assert.equal((await req('POST', '/api/plan/asignar', { user: 'jefe', body: { dia: hoy, user_id: meca.id, ot_id: '890' } })).j.ok, true);
  const h = (await req('GET', '/api/taller/890/historial', { user: 'meca' })).j;
  assert.equal(h.ok, true, JSON.stringify(h));
  const tipos = h.eventos.map(e => e.tipo);
  assert.ok(tipos.includes('nota') && tipos.includes('fichaje') && tipos.includes('plan'), tipos.join());
  const o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === '890');
  assert.equal(o.plan.length, 1); assert.equal(o.plan[0].dia, hoy);
});

test('diagnosis Autel: la ficha de la OT lista y abre los informes (n8n) y el informe con IA los ofrece', async () => {
  const http = await import('node:http');
  const pedidos = [];
  const falso = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
    const j = JSON.parse(b || '{}'); pedidos.push({ url: rq.url, body: j });
    if (rq.url.endsWith('reyman-app-autel') && j.accion === 'listar') { rs.writeHead(200, { 'Content-Type': 'application/json' }); return rs.end(JSON.stringify({ ok: true, archivos: [{ id: 'A1', nombre: '20261106_1420_Pre-Scan_Honda Civic.pdf', fecha: '2026-11-06 14:20', tipo: 'Pre-Scan', vehiculo: 'Honda Civic', origen: 'ot' }] })); }
    if (rq.url.endsWith('reyman-app-autel') && j.accion === 'ver') { rs.writeHead(200, { 'Content-Type': 'application/pdf' }); return rs.end('%PDF-1.4 autel'); }
    rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true,"archivos":[]}');
  }); });
  await new Promise(r => falso.listen(0, '127.0.0.1', r));
  try {
    await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + falso.address().port + '/webhook/reyman-app-acciones']);
    (await import('../server/tenants.js')).limpiarCacheTenants();
    await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '467', NumOT: '1-A-261467', idSituacion: '7', Estado: '0', Matricula: '5312JDR', Marca: 'HONDA', Modelo: 'CIVIC', CodigoCliente: '6470' }] } });
    await req('POST', '/api/ingest/datasets/ots_vehiculos', { key: KEY, body: { filas: [{ Matricula: '5312-JDR', Bastidor: 'shhfk2760eu000001' }] } });
    const l = (await req('GET', '/api/taller/467/autel', { user: 'meca' })).j;
    assert.equal(l.ok, true, JSON.stringify(l)); assert.equal(l.archivos[0].tipo, 'Pre-Scan');
    const p = pedidos.find(x => x.url.endsWith('reyman-app-autel'));
    assert.equal(p.body.num_ot, '261467'); assert.equal(p.body.vin, 'SHHFK2760EU000001');
    const v = await app.inject({ method: 'GET', url: '/api/taller/467/autel/A1/ver', headers: { host: 'a.test', cookie: cookies.meca } });
    assert.equal(v.statusCode, 200); assert.equal(v.rawPayload.subarray(0, 4).toString(), '%PDF');
    const inf = (await req('GET', '/api/taller/467/informe', { user: 'jefe' })).j;
    const au = (inf.carpeta || []).find(a => a.id === 'autel:A1');
    assert.ok(au && au.tipo === 'AUTEL' && au.autel === 'Pre-Scan' && au.deEstaOT, JSON.stringify(inf.carpeta));
  } finally { falso.closeAllConnections(); falso.close(); }
});

test('OT: km y fechas de GemiCar, recambios de proveedor (precios solo dirección) e historial de situaciones', async () => {
  const ots = s => ({ filas: [{ idOT: '777', NumOT: '1-A-261777', idSituacion: s, Estado: '0', Matricula: '7777AAA', Marca: 'SEAT', Modelo: 'LEON', FechaEntrada: '2026-11-03 08:00' }] });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: ots('7') });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: ots('13') });
  await req('POST', '/api/ingest/datasets/ots_detalle.csv', { key: KEY, ct: 'text/csv', body: 'idOT;NumOT;NumOrden;Km;FechaEntrada;FechaReparacion;FechaPrevistaEntrega;idSitRecambios;SitRecambios;Prioridad;NumLlave;SustTipo;SustFecha;SustKm;SustMatricula;SustVehiculo;SustDevolucion;SustPrevista\n777;A-261777;261777;123456;2026-11-03 08:00;2026-11-04 08:00;2026-11-10 18:00;3;PEDIDO;10;12;S;2026-11-03 09:00;45000;1111SUS;FIAT PANDA;0;' });
  await req('POST', '/api/ingest/datasets/recambios_ot.csv', { key: KEY, ct: 'text/csv', body: 'idOT;Origen;Fecha;NumDoc;RefProveedor;Proveedor;idLinea;Codigo;Descripcion;Unidades;UdsRecibidas;Precio;Descuento;TipoArticulo\n777;albaran;2026-11-04 00:00;5001;AB123;REPUESTOS MIGUEL;1;PURFL1;PASTILLAS;1;;100;20;RE' });
  const o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === '777');
  assert.equal(o.km, 123456); assert.equal(o.fechaRep, '2026-11-04 08:00'); assert.equal(o.prevista, '2026-11-10 18:00');
  assert.equal(o.sitRec, 'PEDIDO'); assert.equal(o.sust.mat, '1111SUS'); assert.equal(o.recambios, 1); assert.ok(o.sitDesde, 'desde cuándo en la situación');
  const rj = (await req('GET', '/api/taller/777/recambios', { user: 'jefe' })).j;
  assert.equal(rj.precios, true); assert.equal(rj.lineas[0].importe, 80); assert.equal(rj.total, 80);
  const rm = (await req('GET', '/api/taller/777/recambios', { user: 'meca' })).j;
  assert.equal(rm.precios, false); assert.equal(rm.lineas[0].precio, undefined); assert.equal(rm.lineas[0].desc, 'PASTILLAS');
  const h = (await req('GET', '/api/taller/777/historial', { user: 'jefe' })).j;
  assert.ok(h.eventos.some(e => e.tipo === 'situacion' && /→/.test(e.texto)), JSON.stringify(h.eventos));
  // el mismo coche de sustitución en otra OT más reciente: en la antigua deja de contar como fuera
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [...ots('13').filas, { idOT: '778', NumOT: '1-A-261778', idSituacion: '13', Estado: '0', Matricula: '7778AAA', FechaEntrada: '2026-11-05 08:00' }] } });
  await req('POST', '/api/ingest/datasets/ots_detalle.csv', { key: KEY, ct: 'text/csv', body: 'idOT;SustTipo;SustFecha;SustMatricula;SustDevolucion\n777;S;2026-11-03 09:00;1111SUS;0\n778;S;2026-11-06 09:00;1111-SUS;0' });
  const t2 = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots;
  const viejo = t2.find(x => x.id === '777').sust, nuevo = t2.find(x => x.id === '778').sust;
  assert.equal(viejo.devuelto, true); assert.equal(viejo.otraOT, '1-A-261778'); assert.equal(nuevo.devuelto, false); assert.equal(nuevo.otraOT, null);
  // último movimiento «D» (devolución) = devuelto
  await req('POST', '/api/ingest/datasets/ots_detalle.csv', { key: KEY, ct: 'text/csv', body: 'idOT;SustTipo;SustFecha;SustMatricula;SustDevolucion\n777;D;2026-08-03 00:00;7682GBR;0' });
  assert.equal((await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === '777').sust.devuelto, true);
});

test('Reyman Diag: sesión compartida con los subdominios, pestaña y OT por bastidor o matrícula', async () => {
  const a = await one("SELECT id FROM tenants WHERE slug='a'");
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('app.talleresreyman.es',$1) ON CONFLICT DO NOTHING", [a.id]);
  // Por app.talleresreyman.es la cookie sale con el dominio común; por otro dominio, no
  const yoTr = await app.inject({ method: 'GET', url: '/api/yo', headers: { host: 'app.talleresreyman.es', cookie: cookies.meca } });
  assert.equal(yoTr.statusCode, 200);
  const ck = [].concat(yoTr.headers['set-cookie'] || []).join(' | ');
  assert.match(ck, /rey_sesion=.*Domain=\.talleresreyman\.es/i);
  const yoA = await app.inject({ method: 'GET', url: '/api/yo', headers: { host: 'a.test', cookie: cookies.meca } });
  assert.doesNotMatch([].concat(yoA.headers['set-cookie'] || []).join(' '), /Domain=/i);
  // Pestaña Diagnosis para el mecánico
  const yo = JSON.parse(yoA.body);
  assert.ok(yo.modulos.some(m => m.id === 'diag'));
  assert.ok(tiene(yo.yo.permisos, 'diag.borrar'));
  assert.equal((await req('GET', '/api/diag/acceso', { user: 'meca' })).j.url, 'https://diag.talleresreyman.es');
  // OT para Reyman Diag (clave de API): por matrícula y por bastidor de la ficha del vehículo
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '501', NumOT: '26-501', Estado: '0', idSituacion: '8', Matricula: '6169 HGC', Marca: 'FORD', Modelo: 'KUGA', NombreCliente: 'CLIENTE KUGA', Movil: '600000000' },
    { idOT: '502', NumOT: '26-502', Estado: '1', idSituacion: '8', Matricula: '1111AAA', Marca: 'SEAT', Modelo: 'IBIZA' }] } });
  await req('POST', '/api/ingest/datasets/ots_vehiculos', { key: KEY, body: { filas: [{ Matricula: '6169HGC', Bastidor: 'WF0FXXWPMHPE00628' }] } });
  assert.equal((await req('GET', '/api/diag/ots?vin=WF0FXXWPMHPE00628')).code, 401);
  const r = await req('GET', '/api/diag/ots?vin=WF0FXXWPMHPE00628', { key: KEY });
  assert.equal(r.j.coincidencias.length, 1);
  assert.equal(r.j.coincidencias[0].ot, '26-501');
  assert.equal(r.j.coincidencias[0].vehiculo, 'FORD KUGA');
  assert.equal(r.j.abiertas.length, 1); // la cerrada no sale
  assert.equal((await req('GET', '/api/diag/ots?matricula=6169-hgc', { key: KEY })).j.coincidencias.length, 1);
});

test('tiempo sin OT: actividades configurables en Ajustes (nombre, icono, aviso, comentario, quitar)', async () => {
  assert.equal((await req('GET', '/api/tiempos/np', { user: 'meca' })).code, 403);
  const r0 = (await req('GET', '/api/tiempos/np', { user: 'jefe' })).j;
  assert.ok(r0.np.some(x => x.k === 'sacar_coches' && x.min === 30));
  const np = r0.np.map(x => x.k === 'limpieza' ? Object.assign({}, x, { activo: false }) : x).concat([{ i: '🧽', t: 'Lavado de coches', min: 20 }]);
  const r = (await req('PUT', '/api/tiempos/np', { user: 'jefe', body: { np } })).j;
  assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(r.np.some(x => x.k === 'lavado_de_coches'));
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const yo = (await req('GET', '/api/tiempos/yo', { user: 'meca' })).j;
  assert.ok(yo.np.some(x => x.t === 'Lavado de coches')); assert.ok(!yo.np.some(x => x.k === 'limpieza'));
  assert.equal((await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: 'NP', linea_id: 'limpieza' } })).code, 400, 'quitada');
  const e = (await req('POST', '/api/tiempos/empezar', { user: 'meca', body: { ot_id: 'NP', linea_id: 'lavado_de_coches' } })).j;
  assert.equal(e.ok, true, JSON.stringify(e));
  await req('POST', '/api/tiempos/parar', { user: 'meca' });
  assert.equal((await req('PUT', '/api/tiempos/np', { user: 'jefe', body: { np: [{ t: 'X', activo: false }] } })).code, 400, 'al menos una activa');
});

test('WhatsApp al cliente: elegir teléfono (GemiCar, usado antes o uno nuevo) y normalizarlo', async () => {
  const { normTel } = await import('../server/modules/taller/telefonos.js');
  assert.equal(normTel('600 12 34 56'), '34600123456'); assert.equal(normTel('+34 600123456'), '34600123456');
  assert.equal(normTel('+351 912345678'), '351912345678'); assert.equal(normTel('0033612345678'), '33612345678');
  assert.equal(normTel('12345'), ''); assert.equal(normTel('500123456'), '');
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '970', NumOT: '1-A-261970', idSituacion: '7', Estado: '0', Matricula: '9700AAA', Movil: '611222333', Fijo: '918887766', CodigoCliente: '123' }] } });
  let r = (await req('GET', '/api/taller/970/telefonos', { user: 'jefe' })).j;
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.telefonos.map(t => t.tel), ['34611222333'], 'el fijo no sale');
  assert.equal((await req('GET', '/api/taller/970/telefonos', { user: 'meca' })).code, 403);
  // una foto enviada a un teléfono nuevo: se recuerda para este coche
  const { recordarTel } = await import('../server/modules/taller/telefonos.js');
  await recordarTel((await one("SELECT id FROM tenants WHERE slug='a'")).id, { idOT: '970', Matricula: '9700AAA', Movil: '611222333' }, '34655444333', null);
  r = (await req('GET', '/api/taller/970/telefonos', { user: 'jefe' })).j;
  assert.deepEqual(r.telefonos.map(t => t.tel), ['34611222333', '34655444333']); assert.match(r.telefonos[1].etiqueta, /Usado antes/);
});

test('libro de mantenimiento: bujías en gasolina y lo que no consta pero ya toca por km o por tiempo', async () => {
  const m = await import('../server/modules/taller/mantenimiento.js');
  assert.equal(m.tipoMotor('', 'ASX 160 MPI MOTION'), 'gasolina'); assert.equal(m.tipoMotor('', 'GOLF 2.0 TDI'), 'diesel'); assert.equal(m.tipoMotor('Gasóleo', 'X'), 'diesel'); assert.equal(m.tipoMotor('', 'X'), '');
  const L = [['2024-10-01', 'A', 55661, 'SERV DE INSPECCION/MANTENIMIENTO 15000KM/12M', 'MO00'], ['2024-10-01', 'A', 55661, 'P2041 - FILTROS DE ACEITE', ''], ['2026-07-31', 'B', 68188, 'BATERIA N65 EFB VARTA 65 AH', '']]
    .map(([Fecha, NumAlbaran, KM, Descripcion, Codigo]) => ({ Fecha, NumAlbaran, KM, Descripcion, Codigo, TipoArticulo: Codigo, Unidades: 1 }));
  const r = m.construirLibro(L, { modelo: 'ASX 160 MPI MOTION MGN', hoy: new Date('2026-11-11') });
  const e = k => r.estado.find(x => x.k === k);
  assert.equal(e('bujias').est, 'toca'); assert.equal(e('liq_frenos').est, 'toca'); assert.equal(e('pas_del').est, 'sinreg', 'el desgaste depende de cómo esté');
  assert.ok(r.proximo.items.includes('Bujías') && r.proximo.items.includes('Líquido de frenos'));
  const d = m.construirLibro(L, { modelo: 'GOLF 2.0 TDI', hoy: new Date('2026-11-11') });
  assert.ok(!d.estado.some(x => x.k === 'bujias'), 'diésel: sin bujías');
});

test('supervisión de mantenimientos: historial de revisiones de todos los coches → próximas revisiones para n8n', async () => {
  const cab = 'Matricula;Fecha;NumAlbaran;KM;Marca;Modelo;NumOT;Codigo;Descripcion';
  const hoy = new Date(), iso = d => d.toISOString().slice(0, 10), haceDias = n => iso(new Date(hoy.getTime() - n * 864e5));
  const l = [];
  // 60 coches de relleno con la revisión recién hecha (un envío con pocos coches no se guarda)
  for (let i = 0; i < 60; i++) l.push(`${1000 + i}XXX;${haceDias(10)};R${i};50000;SEAT;IBIZA;${i};;SERV DE INSPECCION/MANTENIMIENTO 15000KM/12M`);
  // vence en ~10 días por tiempo
  l.push(`1111AAA;${haceDias(355)};A1;60000;TOYOTA;C-HR;1;;(VISITA)`, `1111AAA;${haceDias(355)};A1;60000;TOYOTA;C-HR;1;;SERV CAMBIO ACEITE/REV NIVELES`);
  // 24M: no toca todavía
  l.push(`2222BBB;${haceDias(355)};B1;60000;VW;GOLF;2;;SERV DE INSPECCION/MANTENIMIENTO 30000KM/24M`);
  // trabajo 031 de GemiCar sin texto de revisión, vencida hace ~25 días
  l.push(`3333CCC;${haceDias(390)};C1;80000;FORD;FOCUS;3;;(VISITA)`, `3333CCC;${haceDias(390)};C1;80000;FORD;FOCUS;3;T031;SERV DE INSPECCION/MANTENIMIENTO (TRABAJO 031)`);
  // por km: 30.000 km/año → vence a los ~6 meses
  l.push(`4444DDD;${haceDias(900)};D1;10000;KIA;CEED;4;;(VISITA)`, `4444DDD;${haceDias(200)};D2;68000;KIA;CEED;5;;SERV DE INSPECCION/MANTENIMIENTO 15000KM/12M`);
  const r = await req('POST', '/api/ingest/datasets/historial_mant', { key: KEY, body: cab + '\n' + l.join('\n'), ct: 'text/csv' });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.vehiculos, 64);
  // un envío incompleto no borra lo que hay
  assert.equal((await req('POST', '/api/ingest/datasets/historial_mant', { key: KEY, body: cab + '\n' + l.slice(60).join('\n'), ct: 'text/csv' })).code, 400);
  const g = await app.inject({ method: 'GET', url: '/api/ingest/mantenimientos?dias=21&vencidos=120', headers: { host: 'a.test', 'x-api-key': KEY } });
  const j = g.json(); assert.equal(j.ok, true, g.body); assert.equal(j.vehiculos, 64);
  const mats = j.lista.map(x => x.matricula);
  assert.ok(mats.includes('1111AAA') && mats.includes('3333CCC') && mats.includes('4444DDD'), mats.join());
  assert.ok(!mats.includes('2222BBB'), '24M: todavía no');
  const a = j.lista.find(x => x.matricula === '1111AAA'); assert.equal(a.motivo, 'tiempo'); assert.equal(a.ultima.km, 60000); assert.ok(a.dias >= 9 && a.dias <= 11, String(a.dias));
  assert.ok(j.lista.find(x => x.matricula === '3333CCC').dias < 0);
  assert.equal(j.lista.find(x => x.matricula === '4444DDD').motivo, 'km');
  assert.equal((await app.inject({ method: 'GET', url: '/api/ingest/mantenimientos' , headers: { host: 'a.test' } })).statusCode, 401);
  assert.equal((await req('GET', '/api/taller/mantenimientos', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/taller/mantenimientos?dias=30', { user: 'jefe' })).j.ok, true);
});

test('clientes, vehículos y OT propios (migración 050): matrícula única, fusión y taller protegido', async () => {
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const t2 = (await one("SELECT id FROM tenants WHERE slug='b'")).id;
  const m = await one("INSERT INTO marcas(tenant_id, nombre, variantes) VALUES ($1,'MERCEDES-BENZ',ARRAY['MERCEDES','MERCEDES BENZ']) RETURNING id", [t]);
  const c = await one("INSERT INTO clientes(tenant_id, codigo, nombre, nif, nif_tipo, nif_estado, origen, origen_id) VALUES ($1,'100','PRUEBA SL','B80489222','cif','ok','gemicar','100') RETURNING id", [t]);
  const v = await one("INSERT INTO vehiculos(tenant_id, matricula, bastidor, marca_id) VALUES ($1,'1234BCD','WDD1234567890ABCD',$2) RETURNING id", [t, m.id]);
  await q("INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id) VALUES ($1,$2,$3)", [t, v.id, c.id]);
  const o = await one("INSERT INTO ots(tenant_id, numero, cliente_id, vehiculo_id, situacion) VALUES ($1,261001,$2,$3,'03') RETURNING id", [t, c.id, v.id]);
  await q("INSERT INTO ot_lineas(tenant_id, ot_id, tipo, referencia, descripcion, unidades, precio_cent) VALUES ($1,$2,'material','A123','FILTRO DE ACEITE',1,1250)", [t, o.id]);
  // la misma matrícula no puede estar en dos coches activos del mismo taller…
  await assert.rejects(q("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'1234BCD')", [t]));
  // …pero sí en otro taller
  await q("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'1234BCD')", [t2]);
  // al fusionar, la ficha que se quita deja libre la matrícula
  const v2 = await one("INSERT INTO vehiculos(tenant_id, matricula, fusionado_en) VALUES ($1,'1234BCD',$2) RETURNING id", [t, v.id]);
  assert.ok(v2.id);
  // reimportar el mismo cliente de GemiCar no lo duplica
  await assert.rejects(q("INSERT INTO clientes(tenant_id, codigo, nombre, origen, origen_id) VALUES ($1,'101','OTRO','gemicar','100')", [t]));
  // valores fuera de la lista se rechazan
  await assert.rejects(q("INSERT INTO ots(tenant_id, numero, estado) VALUES ($1,261002,'borrada')", [t]));
  // un taller con clientes no se puede borrar
  await assert.rejects(q('DELETE FROM tenants WHERE id=$1', [t]));
});

test('importador de GemiCar: NIF, móvil, marcas, matrícula repetida, OT y líneas sin duplicar', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  let r = await env('clientes', 'idCliente;CodigoCliente;NombreCliente;CIF;Telefono;Telefono2;EmailCliente;PaisCliente;TipoPersona;FechaAlta;FechaModificacion\n' +
    '1;1;PARTICULAR PARA CITA / PRESUPUESTO;;;;;;0;2005-01-01;\n' +
    '501;5501;juan  pérez;7219601Q;91 870 12 34;612 345 678;JUAN@CORREO.ES;España;0;2020-01-01;\n' +
    '502;5502;JUAN PEREZ (DUP);07219601-Q;;;;;0;2024-01-01;\n' +
    '503;5503;SIN LETRA;11234547;;;;;0;2024-01-01;\n' +
    '504;5504;RARO;ABC;;;;;0;2024-01-01;');
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.nuevos, 5);
  r = await env('vehiculos', 'idVehiculo;Matricula;Bastidor;Marca;Modelo;FechaModificacion\n901;4321-fgh;WVWZZZ1JZXB142023;VW PASSAT TDI;PASSAT;2020-01-01\n902;4321 FGH;;WV;PASSAT 2.0;2025-05-01\n903;5678CDF;;MISUBISHI;ASX;2024-01-01');
  assert.equal(r.j.nuevos, 2); assert.equal(r.j.unificados, 1);
  await env('titulares', 'idVehiculoClientes;idVehiculo;idCliente;Baja\n1;901;501;0\n2;902;502;0');
  await env('ots', 'idOT;Serie;NumOrden;idCliente;idVehiculo;Km;FechaEntrada;Estado;idSituacionesOt\n7001;A;261777;502;902;150000;2026-11-10 09:00:00;0;8');
  const lin = 'idLinea;idOT;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;TipoArticulo;IvaAlbaran\n1;7001;A123;filtro aceite;1;12.5;0;21;RE;21\n2;7001;MO;MANO DE OBRA;1.5;56.5;10;;MO;21';
  r = await env('ot_lineas', lin); assert.equal(r.j.nuevos, 2);
  r = await env('ot_lineas', lin); assert.equal(r.j.nuevos, 0); assert.equal(r.j.actualizados, 2);
  // en GemiCar se borra una línea → aquí queda de baja
  r = await env('ot_lineas', lin.split('\n').slice(0, 2).join('\n')); assert.equal(r.j.bajas, 1);
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const c = await one("SELECT * FROM clientes WHERE tenant_id=$1 AND origen_id='501'", [t]);
  assert.equal(c.nif, '07219601Q'); assert.equal(c.nif_estado, 'ok'); assert.equal(c.nombre, 'JUAN PÉREZ');
  assert.equal(c.movil, '+34612345678'); assert.equal(c.telefono, '918701234'); assert.equal(c.email, 'juan@correo.es'); assert.equal(c.pais, 'ES');
  // mismo NIF: se queda la ficha con la OT más reciente (502) y la otra apunta a ella
  const c2 = await one("SELECT * FROM clientes WHERE tenant_id=$1 AND origen_id='502'", [t]);
  assert.equal(c2.fusionado_en, null); assert.equal(c.fusionado_en, c2.id);
  assert.equal((await one("SELECT nif, nif_estado FROM clientes WHERE tenant_id=$1 AND origen_id='503'", [t])).nif_estado, 'pendiente');
  assert.equal((await one("SELECT nif_estado FROM clientes WHERE tenant_id=$1 AND origen_id='504'", [t])).nif_estado, 'revisar');
  assert.equal((await one("SELECT tipo FROM clientes WHERE tenant_id=$1 AND origen_id='1'", [t])).tipo, 'sin_identificar');
  // matrícula repetida: un solo coche, con el modelo más reciente y el bastidor del antiguo
  const v = await one("SELECT v.*, m.nombre AS marca FROM vehiculos v JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.matricula='4321FGH' AND v.fusionado_en IS NULL", [t]);
  assert.equal(v.marca, 'VOLKSWAGEN'); assert.equal(v.modelo, 'PASSAT 2.0'); assert.equal(v.bastidor, 'WVWZZZ1JZXB142023'); assert.equal(v.km_ultimo, 150000);
  assert.equal((await one("SELECT m.nombre FROM vehiculos v JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.origen_id='903'", [t])).nombre, 'MITSUBISHI');
  const o = await one("SELECT * FROM ots WHERE tenant_id=$1 AND numero=261777", [t]);
  assert.equal(o.vehiculo_id, v.id); assert.equal(o.estado, 'abierta');
  const ls = (await q("SELECT tipo, precio_cent, baja_en FROM ot_lineas WHERE ot_id=$1 ORDER BY orden", [o.id])).rows;
  assert.deepEqual(ls.map(l => [l.tipo, Number(l.precio_cent), !!l.baja_en]), [['material', 1250, false], ['mano_obra', 5650, true]]);
  // resumen para Ajustes
  const e = await req('GET', '/api/taller/importacion', { user: 'jefe' });
  assert.ok(+e.j.totales.ots >= 1); assert.ok(e.j.ultimas.find(x => x.tipo === 'ot_lineas'));
  assert.equal((await req("GET", "/api/taller/importacion", { user: "meca" })).code, 403);
  // otro taller no ve nada
  assert.equal((await req('GET', '/api/taller/importacion', { user: 'otro', host: 'b.test' })).j.totales.ots, '0');
});

test('ficha completa de la OT: cliente, vehículo, visitas y piezas según permisos', async () => {
  // usa lo que dejó importado la prueba del importador (OT 7001 · 4321FGH)
  const j = await req('GET', '/api/taller/7001/ficha?mat=4321FGH', { user: 'jefe' });
  assert.equal(j.code, 200, JSON.stringify(j.j)); assert.equal(j.j.encontrado, true);
  assert.equal(j.j.vehiculo.matricula, '4321FGH'); assert.equal(j.j.vehiculo.marca, 'VOLKSWAGEN'); assert.equal(j.j.vehiculo.km_ultimo, 150000);
  assert.equal(j.j.cliente.nombre, 'JUAN PEREZ (DUP)'); assert.equal(j.j.cliente.nif, '07219601Q'); assert.equal(j.j.contacto, true);
  assert.equal(j.j.visitas_total, 1); assert.equal(j.j.visitas[0].esta, true); assert.equal(Number(j.j.visitas[0].importe_cent), 1250);
  assert.equal(j.j.materiales.length, 1); assert.equal(j.j.materiales[0].referencia, 'A123'); assert.equal(Number(j.j.materiales[0].precio_cent), 1250);
  // el mecánico ve el coche, las visitas y las piezas, pero no los datos del cliente ni los importes
  const m = await req('GET', '/api/taller/7001/ficha?mat=4321FGH', { user: 'meca' });
  assert.equal(m.j.encontrado, true); assert.equal(m.j.cliente, null); assert.deepEqual(m.j.titulares, []);
  assert.equal(m.j.visitas[0].importe_cent, undefined); assert.equal(m.j.materiales[0].precio_cent, undefined);
  // otro taller no lo encuentra
  assert.equal((await req('GET', '/api/taller/7001/ficha?mat=4321FGH', { user: 'otro', host: 'b.test' })).j.encontrado, false);
  // por matrícula si la OT aún no está importada
  assert.equal((await req('GET', '/api/taller/99999/ficha?mat=4321-fgh', { user: 'jefe' })).j.vehiculo.matricula, '4321FGH');
});

test('recepción del coche: firma obligatoria, repetir anula la anterior, PDF, historial y permisos', async () => {
  const lista = await req('GET', '/api/taller', { user: 'jefe' });
  const ot = lista.j.ots[0]; assert.ok(ot, 'hace falta una OT abierta');
  const base = '/api/taller/' + encodeURIComponent(ot.id) + '/recepcion';
  const g = await req('GET', base, { user: 'jefe' });
  assert.equal(g.j.puede, true); assert.equal(g.j.recepcion, null); assert.ok(g.j.zonas.includes('Delantera'));
  const firma = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const cuerpo = { km: '123.456', combustible: 4, llave: '12', danos: ['Delantera', 'Inventada'], presupuesto: 'hasta_importe', importe_max: '300', firmante: 'JUAN', contacto: 'whatsapp', contacto_dato: '+34600000000', fecha_prevista: '2026-11-20', cliente_domicilio: 'C/ MAYOR 1, ARGANDA' };
  // sin la firma de quien recibe: solo se exige si el taller no tiene sello (server/assets/talleres/<slug>/sello.jpg)
  assert.equal((await req('POST', base, { user: 'jefe', body: { ...cuerpo, firma } })).code, g.j.sello ? 200 : 400);
  cuerpo.firma_taller = firma;
  assert.equal((await req('POST', base, { user: 'jefe', body: cuerpo })).code, 400); // sin firma
  assert.equal((await req('POST', base, { user: 'jefe', body: { ...cuerpo, firma, km: '' } })).code, 400); // sin km
  assert.equal((await req('POST', base, { user: 'meca', body: { ...cuerpo, firma } })).code, 403); // el mecánico no hace recepciones
  const p1 = await req('POST', base, { user: 'jefe', body: { ...cuerpo, firma } });
  assert.equal(p1.code, 200, JSON.stringify(p1.j));
  let v = (await req('GET', base, { user: 'jefe' })).j.recepcion;
  assert.equal(v.km, 123456); assert.equal(v.combustible, 4); assert.deepEqual(v.danos, ['Delantera']); assert.equal(v.piezas_cliente, true); assert.equal(v.cliente_domicilio, 'C/ MAYOR 1, ARGANDA'); assert.equal(v.firma_taller, undefined); assert.equal(Number(v.importe_max_cent), 30000); assert.equal(v.firma, undefined);
  // repetir: la anterior queda anulada con el motivo, nunca se borra
  await req('POST', base, { user: 'jefe', body: { ...cuerpo, firma, km: '123500', presupuesto: 'previo', motivo: 'Faltaba un golpe' } });
  const filas = (await q('SELECT anulada_en, motivo_anulacion FROM ot_recepciones WHERE ot_ref=$1 ORDER BY id', [String(ot.id)])).rows;
  assert.equal(filas.length, 2); assert.ok(filas[0].anulada_en); assert.equal(filas[0].motivo_anulacion, 'Faltaba un golpe'); assert.equal(filas[1].anulada_en, null);
  // el mecánico ve que está hecha, sin los datos de contacto
  v = (await req('GET', base, { user: 'meca' })).j;
  assert.equal(v.puede, false); assert.equal(v.recepcion.km, 123500); assert.equal(v.recepcion.contacto_dato, '');
  // la lista del taller y el historial lo reflejan
  assert.equal((await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === ot.id).recepcion.km, 123500);
  const h = (await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/historial', { user: 'jefe' })).j.eventos.filter(e => e.tipo === 'recepcion');
  assert.equal(h.length, 2);
  // hoja en PDF
  const pdf = await app.inject({ method: 'GET', url: base + '/pdf', headers: { host: 'a.test', cookie: cookies.jefe } });
  assert.equal(pdf.statusCode, 200); assert.match(pdf.headers['content-type'], /pdf/); assert.ok(pdf.rawPayload.length > 5000);
  // otro taller no la ve
  assert.equal((await req('GET', base, { user: 'otro', host: 'b.test' })).j.recepcion, null);
});

test('archivo legal de documentos: OR guardada al firmar, inmutable, registro encadenado, huella, consentimiento y copia en OneDrive', async () => {
  const { rutaAbsoluta, verificarCadena, tareaDiaria, emitir } = await import('../server/modules/archivo/emitir.js');
  const fs = await import('node:fs');
  const t = await one("SELECT * FROM tenants WHERE slug='a'");
  await usuario(t, 'ofiarch', 'oficina'); await login('ofiarch');
  const ofiAntes = cookies.ofi; cookies.ofi = cookies.ofiarch; // «ofi» solo entra en horario: en esta prueba, una de oficina sin horario
  const ot = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots[0];
  const base = '/api/taller/' + encodeURIComponent(ot.id) + '/recepcion';
  const firma = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const antes = (await one("SELECT count(*)::int AS n FROM documentos WHERE tenant_id=$1 AND tipo='or'", [t.id])).n;
  assert.ok(antes >= 2, 'las recepciones firmadas ya dejaron su OR en el archivo');
  // consentimiento para recibir los documentos en digital: falta el dato → error; con dato → queda en la recepción
  const cuerpo = { km: '123600', combustible: 2, presupuesto: 'previo', firmante: 'JUAN', firma, firma_taller: firma, contacto: 'whatsapp', motivo: 'Prueba del archivo', fecha_prevista: '2026-12-01' };
  // sin fecha prevista de entrega no se guarda la recepción
  assert.match((await req('POST', base, { user: 'jefe', body: { ...cuerpo, fecha_prevista: '', contacto_dato: '+34600000001' } })).j.error, /fecha prevista/);
  assert.equal((await req('POST', base, { user: 'jefe', body: { ...cuerpo, consentimiento_digital: true } })).code, 400);
  const p = await req('POST', base, { user: 'jefe', body: { ...cuerpo, contacto_dato: '+34600000001', consentimiento_digital: true } });
  assert.equal(p.code, 200, JSON.stringify(p.j)); assert.ok(p.j.documento, 'la OR se emite al firmar');
  const rec = await one('SELECT consentimiento_digital FROM ot_recepciones WHERE ot_ref=$1 AND anulada_en IS NULL', [String(ot.id)]);
  assert.equal(rec.consentimiento_digital.si, true); assert.equal(rec.consentimiento_digital.canal, 'whatsapp');
  // ver la OR otra vez no crea otra versión
  assert.equal((await app.inject({ method: 'GET', url: base + '/pdf?imprimir=1', headers: { host: 'a.test', cookie: cookies.jefe } })).statusCode, 200);
  assert.equal((await one("SELECT count(*)::int AS n FROM documentos WHERE tenant_id=$1 AND tipo='or'", [t.id])).n, antes + 1);

  // documentos para imprimir desde la ficha de la OT
  const imp = await req('GET', base.replace('/recepcion', '/imprimibles'), { user: 'jefe' });
  assert.equal(imp.code, 200, JSON.stringify(imp.j));
  const orImp = imp.j.documentos.find(x => x.k === 'or');
  assert.ok(orImp && orImp.url === base + '/pdf' && orImp.impreso, JSON.stringify(imp.j.documentos));
  assert.ok(imp.j.documentos.some(x => x.k === 'libro'));
  assert.equal(orImp.clave, 'or');
  // enviar al cliente el documento con el diseño nuevo: permisos, clave y (sin n8n) error sin apuntar nada
  const envUrl = base.replace('/recepcion', '/documentos/enviar');
  assert.equal((await req('POST', envUrl, { user: 'meca', body: { clave: 'or' } })).code, 403);
  assert.equal((await req('POST', envUrl, { user: 'jefe', body: { clave: 'nada', telefono: '600000001' } })).code, 404);
  const sinN8n = await req('POST', envUrl, { user: 'jefe', body: { clave: 'or', telefono: '600000001' } });
  assert.equal(sinN8n.code, 502, JSON.stringify(sinN8n.j));
  // 04/12/2026: también por correo (correo no válido → 400; sin n8n → 502 sin apuntar nada)
  assert.equal((await req('POST', envUrl, { user: 'jefe', body: { clave: 'or', canal: 'correo', email: 'mal' } })).code, 400);
  assert.equal((await req('POST', envUrl, { user: 'jefe', body: { clave: 'or', canal: 'correo', email: 'cliente@prueba.test', confirmar: true } })).code, 502);
  assert.ok(Array.isArray((await req('GET', base.replace('/recepcion', '/documentos/telefonos'), { user: 'jefe' })).j.emails));
  assert.equal((await req('GET', base.replace('/recepcion', '/imprimibles'), { user: 'meca' })).j.documentos.length, 0);
  // listado y permisos
  const l = await req('GET', '/api/archivo?tipo=or', { user: 'ofi' });
  assert.equal(l.code, 200, JSON.stringify(l.j)); assert.ok(l.j.documentos.length >= 3); assert.equal(l.j.puede.verificar, false);
  assert.equal((await req('GET', '/api/archivo', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/archivo', { user: 'otro', host: 'b.test' })).j.documentos.length, 0);
  const id = p.j.documento;
  assert.equal((await req('GET', '/api/archivo/' + id, { user: 'otro', host: 'b.test' })).code, 404);
  // PDF del archivo: lo que se sirve es exactamente lo guardado, y queda apuntado
  const pdf = await app.inject({ method: 'GET', url: '/api/archivo/' + id + '/pdf?imprimir=1', headers: { host: 'a.test', cookie: cookies.ofi } });
  assert.equal(pdf.statusCode, 200); assert.equal(pdf.headers['x-documento-id'], String(id));
  const d = await one('SELECT * FROM documentos WHERE id=$1', [id]);
  assert.equal(crypto.createHash('sha256').update(pdf.rawPayload).digest('hex'), d.sha256);
  assert.equal(d.firmado, true); assert.ok(d.conservar_hasta);
  assert.equal((await req('POST', '/api/archivo/' + id + '/evento', { user: 'ofi', body: { evento: 'borrar' } })).code, 400);
  assert.equal((await req('POST', '/api/archivo/' + id + '/evento', { user: 'ofi', body: { evento: 'enviado', canal: 'whatsapp', destinatario: '+34600000001' } })).code, 200);
  const det = (await req('GET', '/api/archivo/' + id, { user: 'ofi' })).j;
  assert.deepEqual(det.registro.map(r => r.evento).filter(e => e !== 'visto' && e !== 'copia_carpeta_fallida'), ['emitido', 'firmado', 'impreso', 'impreso', 'enviado']);
  {
    // 04/12/2026: OR por correo con n8n (falso): PDF adjunto y queda apuntado como enviado por correo
    const http = await import('node:http');
    const mails = [];
    const srvM = http.createServer((rq, rs) => { let bb = ''; rq.on('data', x => bb += x); rq.on('end', () => { mails.push({ url: rq.url, body: JSON.parse(bb || '{}') }); rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
    await new Promise(ok => srvM.listen(0, '127.0.0.1', ok));
    const cfgA = (await one("SELECT config FROM tenants WHERE slug='a'")).config;
    await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'k')) WHERE slug='a'", ['http://127.0.0.1:' + srvM.address().port + '/webhook/reyman-app-acciones']);
    (await import('../server/tenants.js')).limpiarCacheTenants();
    try {
      const em = await req('POST', envUrl, { user: 'jefe', body: { clave: 'or', canal: 'correo', email: 'cliente@prueba.test', confirmar: true } });
      assert.equal(em.j.ok, true, JSON.stringify(em.j));
      const m = mails.find(x => x.url.endsWith('reyman-app-correo'));
      assert.ok(m, 'va por el flujo de correo'); assert.equal(m.body.para, 'cliente@prueba.test');
      assert.equal(m.body.adjuntos[0].tipo, 'application/pdf'); assert.match(m.body.texto, /orden de reparación/);
      assert.ok(!mails.some(x => x.url.endsWith('reyman-app-docs-cliente')), 'no va por WhatsApp');
      const ev = await one("SELECT canal, destinatario FROM documentos_registro WHERE evento='enviado' AND canal='correo' ORDER BY id DESC LIMIT 1");
      assert.equal(ev.destinatario, 'cliente@prueba.test');
    } finally {
      await q('UPDATE tenants SET config=$1 WHERE slug=$2', [cfgA, 'a']); (await import('../server/tenants.js')).limpiarCacheTenants(); srvM.close();
    }
  }

  // nada se puede cambiar ni borrar
  await assert.rejects(q("UPDATE documentos SET sha256='x' WHERE id=$1", [id]));
  await assert.rejects(q('DELETE FROM documentos WHERE id=$1', [id]));
  await assert.rejects(q('UPDATE documentos SET bloqueado_en=now() WHERE id=$1', [id]), 'no se bloquea antes de acabar el plazo');
  await assert.rejects(q('DELETE FROM documentos_registro WHERE documento_id=$1', [id]));
  await assert.rejects(q("UPDATE documentos_registro SET quien='x' WHERE documento_id=$1", [id]));

  // huella: el archivo íntegro pasa; si alguien lo toca, se detecta
  assert.equal((await req('POST', '/api/archivo/' + id + '/verificar', { user: 'ofi' })).j.integro, true);
  const abs = rutaAbsoluta(d.archivo), orig = fs.readFileSync(abs);
  fs.writeFileSync(abs, Buffer.concat([orig, Buffer.from('x')]));
  assert.equal((await req('POST', '/api/archivo/' + id + '/verificar', { user: 'ofi' })).j.integro, false);
  assert.equal((await req('POST', '/api/archivo/verificar-todo', { user: 'jefe' })).j.integro, false);
  fs.writeFileSync(abs, orig);
  assert.equal((await req('POST', '/api/archivo/verificar-todo', { user: 'ofi' })).code, 403);
  const vt = await req('POST', '/api/archivo/verificar-todo', { user: 'jefe' });
  assert.equal(vt.j.integro, true, JSON.stringify(vt.j)); assert.ok(vt.j.registros > 5);
  assert.equal((await verificarCadena(t.id)).ok, true);

  // mismos datos → el mismo documento; datos distintos → versión nueva que sustituye a la anterior
  const html = x => '<html><body><h1>Prueba ' + x + '</h1></body></html>';
  const e1 = await emitir(t, null, { tipo: 'pre', numero: 'PRE A-269999', origen: 'prueba:1', datos: { a: 1 }, html: html(1) });
  const e2 = await emitir(t, null, { tipo: 'pre', numero: 'PRE A-269999', origen: 'prueba:1', datos: { a: 1 }, html: html(1) });
  assert.equal(e1.nuevo, true); assert.equal(e2.nuevo, false); assert.equal(e2.doc.id, e1.doc.id);
  const e3 = await emitir(t, null, { tipo: 'pre', numero: 'PRE A-269999', origen: 'prueba:1', datos: { a: 2 }, html: html(2) });
  assert.equal(e3.doc.version, 2); assert.equal(e3.doc.sustituye_a, e1.doc.id);
  assert.equal((await req('GET', '/api/archivo?q=269999', { user: 'ofi' })).j.documentos.find(x => x.id === e1.doc.id).vigente, false);

  // copia en OneDrive (n8n)
  const pend = await req('GET', '/api/ingest/archivo/pendientes', { key: KEY });
  const pe = pend.j.documentos.find(x => x.id === id);
  assert.ok(pe && pe.ruta.startsWith('01_TALLERES REYMAN/ARCHIVO DOCUMENTOS APP/'), JSON.stringify(pend.j));
  assert.equal((await req('GET', '/api/ingest/archivo/pendientes', { key: KEY2 })).j.documentos.length, 0);
  const bin = await app.inject({ method: 'GET', url: '/api/ingest/archivo/' + id + '/archivo', headers: { host: 'a.test', 'x-api-key': KEY } });
  assert.equal(bin.statusCode, 200); assert.equal(crypto.createHash('sha256').update(bin.rawPayload).digest('hex'), d.sha256);
  assert.equal((await req('POST', '/api/ingest/archivo/' + id + '/copiado', { key: KEY, body: { ruta: '/otra/carpeta.pdf' } })).code, 400);
  assert.equal((await req('POST', '/api/ingest/archivo/' + id + '/copiado', { key: KEY, body: { ruta: pe.ruta } })).j.ok, true);
  assert.equal((await req('GET', '/api/ingest/archivo/pendientes', { key: KEY })).j.documentos.some(x => x.id === id), false);
  assert.equal((await one('SELECT onedrive_ruta FROM documentos WHERE id=$1', [id])).onedrive_ruta, pe.ruta);

  // comprobación diaria: una vez al día
  await tareaDiaria(t); await tareaDiaria(t);
  assert.equal((await one("SELECT count(*)::int AS n FROM documentos_registro WHERE tenant_id=$1 AND documento_id IS NULL AND evento='verificacion' AND ts > date_trunc('day', now())", [t.id])).n, 1);
  // Datos: listado del archivo
  const dl = await req('GET', '/api/datos/documentos', { user: 'ofi' });
  assert.equal(dl.code, 200, JSON.stringify(dl.j)); assert.ok(dl.j.filas.some(f => f.sha256 === d.sha256));
  cookies.ofi = ofiAntes;
});

test('ajustes: página principal, formularios genéricos e imágenes del taller', async () => {
  const a = await req('GET', '/api/ajustes', { user: 'jefe' });
  assert.equal(a.code, 200);
  const ids = a.j.grupos.flatMap(g => g.secciones.map(s => s.id));
  assert.ok(ids.includes('empresa') && ids.includes('usuarios') && ids.includes('flota_sustitucion'));
  assert.equal(a.j.grupos.find(g => g.id === 'sustitucion').secciones[0].estado, 'listo');
  assert.equal(a.j.grupos.find(g => g.id === 'clientes').secciones.find(x => x.id === 'matriculas').estado, 'proximamente');
  const m = await req('GET', '/api/ajustes', { user: 'meca' });
  assert.ok(!m.j.grupos.flatMap(g => g.secciones.map(s => s.id)).includes('empresa')); // el mecánico no ve los datos de la empresa
  assert.equal((await req('GET', '/api/ajustes/form/empresa', { user: 'meca' })).code, 403);

  // datos de la empresa
  assert.equal((await req('PUT', '/api/ajustes/form/empresa', { user: 'jefe', body: { valores: { email: 'no-es-correo' } } })).code, 400);
  assert.equal((await req('PUT', '/api/ajustes/form/empresa', { user: 'jefe', body: { valores: { nombre: 'Taller A', telefono: '600 000 000', cif: 'B00000000' } } })).code, 200);
  const e = await req('GET', '/api/ajustes/form/empresa', { user: 'jefe' });
  assert.equal(e.j.form.campos.find(c => c.k === 'telefono').valor, '600 000 000');
  assert.equal((await req('GET', '/api/ajustes', { user: 'jefe' })).j.empresa.nombre, 'Taller A');
  // otro taller no se ve afectado
  const ob = await req('GET', '/api/ajustes/form/empresa', { user: 'otro', host: 'b.test' });
  assert.notEqual((ob.j.form ? ob.j.form.campos.find(c => c.k === 'telefono').valor : ''), '600 000 000');

  // condiciones de la orden de reparación: por defecto, cambiadas y vuelta a las de por defecto
  let o = await req('GET', '/api/ajustes/form/orden_reparacion', { user: 'jefe' });
  const cl = o.j.form.campos[0];
  assert.equal(cl.porDefecto, true); assert.ok(cl.valor.length >= 9);
  assert.equal((await req('PUT', '/api/ajustes/form/orden_reparacion', { user: 'jefe', body: { valores: { clausulas: ['Condición 1', ' ', 'Condición 2'] } } })).code, 200);
  o = await req('GET', '/api/ajustes/form/orden_reparacion', { user: 'jefe' });
  assert.deepEqual(o.j.form.campos[0].valor, ['Condición 1', 'Condición 2']);
  assert.equal((await req('PUT', '/api/ajustes/form/orden_reparacion', { user: 'jefe', body: { restablecer: ['clausulas'] } })).code, 200);
  assert.equal((await req('GET', '/api/ajustes/form/orden_reparacion', { user: 'jefe' })).j.form.campos[0].porDefecto, true);

  // imágenes
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  assert.equal((await req('PUT', '/api/ajustes/imagenes/logo', { user: 'meca', body: { imagen: png } })).code, 403);
  assert.equal((await req('PUT', '/api/ajustes/imagenes/logo', { user: 'jefe', body: { imagen: 'data:text/plain;base64,aG9sYQ==' } })).code, 400);
  assert.equal((await req('PUT', '/api/ajustes/imagenes/logo', { user: 'jefe', body: { imagen: png } })).code, 200);
  let im = await req('GET', '/api/ajustes/imagenes', { user: 'jefe' });
  assert.equal(im.j.imagenes.find(i => i.clave === 'logo').propia, true);
  assert.equal((await req('DELETE', '/api/ajustes/imagenes/logo', { user: 'jefe' })).code, 200);
  im = await req('GET', '/api/ajustes/imagenes', { user: 'jefe' });
  assert.equal(im.j.imagenes.find(i => i.clave === 'logo').propia, false);
});

test('citas: agenda con las OT de GemiCar en 01/02/03, propuesta de hueco, datos de la app y no vino', async () => {
  // próximo día laborable a partir de mañana
  let d = new Date(); do { d.setDate(d.getDate() + 1); } while ([0, 6].includes(d.getDay()));
  const dia = d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '801', NumOT: '261801', idSituacion: '2', Estado: '0', Matricula: '8001AAA', Marca: 'SEAT', Modelo: 'LEON', NombreCliente: 'ANA', Averia: 'REVISIÓN', FechaEntrada: '2026-11-10 00:00' },
    { idOT: '802', NumOT: '261802', idSituacion: '4', Estado: '0', Matricula: '8002BBB', Marca: 'FORD', Modelo: 'FOCUS', NombreCliente: 'LUIS', Averia: 'FRENOS', FechaEntrada: dia + ' 08:30' },
    { idOT: '803', NumOT: '261803', idSituacion: '8', Estado: '0', Matricula: '8003CCC' }
  ] } });
  assert.equal((await req('GET', '/api/citas', { user: 'meca' })).code, 403); // el mecánico no ve la agenda
  const a = await req('GET', '/api/citas?desde=' + dia, { user: 'jefe' });
  assert.equal(a.code, 200, JSON.stringify(a.j));
  assert.deepEqual(a.j.pendientes.map(c => c.ot), ['801']);
  const dd = a.j.dias.find(x => x.dia === dia);
  assert.deepEqual(dd.citas.map(c => [c.ot, c.hora]), [['802', '08:30']]);
  assert.ok(!a.j.dias.some(x => x.citas.some(c => c.ot === '803'))); // en reparación: no es cita
  assert.equal((await req('GET', '/api/citas/803', { user: 'jefe' })).code, 404);

  // lo de la app (no toca GemiCar)
  assert.equal((await req('PUT', '/api/citas/801', { user: 'meca', body: {} })).code, 403);
  assert.equal((await req('PUT', '/api/citas/801', { user: 'jefe', body: { horas: 'mucho' } })).code, 400);
  const p = await req('PUT', '/api/citas/801', { user: 'jefe', body: { motivo: 'REVISIÓN / MANTENIMIENTO', tipo: 'espera', horas: '1,5', sustitucion: true, confirmacion: 'confirmada', propuesta_dia: dia, propuesta_hora: '09:00', notas: 'Trae las llaves de repuesto' } });
  assert.equal(p.code, 200, JSON.stringify(p.j));
  let c = (await req('GET', '/api/citas/801', { user: 'jefe' })).j.cita;
  assert.equal(c.tipo, 'espera'); assert.equal(c.horas, 1.5); assert.equal(c.sustitucion, true); assert.deepEqual(c.propuesta, { dia, hora: '09:00' });

  // cambiar día, hora y avería de una cita de GemiCar: se queda en la app y la agenda la usa (30/11/2026)
  const dia2 = (() => { const x = new Date(dia + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); })();
  assert.equal((await req('PATCH', '/api/taller/802/datos', { user: 'jefe', body: { entrada: new Date(dia2 + 'T10:00:00+01:00').toISOString(), averia: 'FRENOS Y ACEITE' } })).code, 200);
  c = (await req('GET', '/api/citas/802', { user: 'jefe' })).j;
  assert.equal(c.cita.dia, dia2); assert.equal(c.cita.hora, '10:00'); assert.equal(c.cita.averia, 'FRENOS Y ACEITE');
  assert.ok(c.cita.cambiadaApp && c.cita.cambiadaApp.gemicar.startsWith(dia), 'recuerda la fecha que sigue en GemiCar');
  assert.ok(Array.isArray(c.trabajos) || c.trabajos === null);
  assert.equal((await req('PATCH', '/api/ots-app/802/cliente-coche', { user: 'jefe', body: { matricula: '1234ABC' } })).code, 404, 'el coche y el cliente de GemiCar no se cambian aquí');

  // no vino: con motivo
  assert.equal((await req('POST', '/api/citas/802/estado', { user: 'jefe', body: { estado: 'no_vino' } })).code, 400);
  assert.equal((await req('POST', '/api/citas/802/estado', { user: 'jefe', body: { estado: 'no_vino', motivo: 'No contesta' } })).code, 200);
  c = (await req('GET', '/api/citas/802', { user: 'jefe' })).j.cita;
  assert.equal(c.estado, 'no_vino'); assert.equal(c.motivoEstado, 'No contesta');
  // otro taller no ve estas citas
  assert.equal((await req('GET', '/api/citas/801', { user: 'otro', host: 'b.test' })).code, 404);
  // ajustes de la agenda
  assert.equal((await req('PUT', '/api/ajustes/form/citas', { user: 'jefe', body: { valores: { maxDia: '3', franjaDesde: '8:00' } } })).code, 400);
  assert.equal((await req('PUT', '/api/ajustes/form/citas', { user: 'jefe', body: { valores: { maxDia: '3', franjaDesde: '08:15' } } })).code, 200);
  assert.equal((await req('GET', '/api/citas', { user: 'jefe' })).j.config.maxDia, 3);
});

test('sesión: si el navegador manda una cookie vieja y otra buena con el mismo nombre, vale la buena', async () => {
  const buena = cookies.jefe.split('=').slice(1).join('=');
  const r = await app.inject({ method: 'GET', url: '/api/yo', headers: { host: 'a.test', cookie: 'rey_sesion=caducada123; rey_sesion=' + buena } });
  assert.equal(r.statusCode, 200);
  assert.equal(JSON.parse(r.body).ok, true);
  const n = await app.inject({ method: 'GET', url: '/api/yo', headers: { host: 'a.test', cookie: 'rey_sesion=caducada123' } });
  assert.equal(n.statusCode, 401);
});

test('compras: proveedores, albaranes y facturas de GemiCar, OT puesta en la app, cuadre, vencimientos y coste por OT', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  await env('ots', 'idOT;Serie;NumOrden;idCliente;idVehiculo;Km;FechaEntrada;Estado;idSituacionesOt\n7101;A;261880;;;1000;' + new Date().toISOString().slice(0, 10) + ' 09:00:00;0;8');
  await env('ot_lineas', 'idLinea;idOT;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;TipoArticulo;IvaAlbaran\n71;7101;F-1;filtro;1;20;0;21;RE;21\n72;7101;MO;MANO DE OBRA;2;50;0;21;MO;21');
  let r = await env('proveedores', 'idProveedor;CodigoProveedor;NombreProveedor;CIF;TelefonoProveedor;Telefono1;eMail;FormaPago;DiaPago1;ProveedorBloqueado\n301;30;recambios  miguel;B12345678;91 111 22 33;666 555 444;PEDIDOS@MIGUEL.ES;GIRO 30;10;0');
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.nuevos, 1);
  const hoy = new Date().toISOString().slice(0, 10), hace60 = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  r = await env('albaranes_prov', 'IdAlbaran;idProveedor;NumAlbaran;Referencia;FechaAlbaran;Estado;BaseImp1;TIva1;TAlbaran;TotalAPagar\n' +
    `401;301;A-1;ALB-77;${hoy};1;30;6.3;36.3;36.3\n402;301;A-2;ALB-78;${hace60};0;10;2.1;12.1;12.1`);
  assert.equal(r.j.nuevos, 2);
  r = await env('albaranes_prov_lineas', 'idLinea;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;OT;TipoLinea\n' +
    '501;401;f-1;filtro aceite;1;12;0;21;1-A-261880;0\n502;401;Z-9;pastillas;1;20;10;21;;0\n503;401;;PARA EL PASSAT;0;0;0;21;;1\n504;402;X;tornillo;1;10;0;21;1-A-999999;0');
  assert.equal(r.j.nuevos, 4); assert.equal(r.j.sin_relacion, 1, 'OT 999999 no existe');
  r = await env('facturas_prov', 'IdFactura;idProveedor;NumFactura;NumProveedor;FechaFactura;BaseImp1;TIva1;TFactura;TotalAPagar\n601;301;F-1;FRA-9;' + hoy + ';32;6.72;38.72;38.72');
  r = await env('facturas_prov_lineas', 'idLinea;idFactura;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;OT\n701;601;401;F-1;FILTRO;1;12;0;\n702;601;401;Z-9;PASTILLAS;1;18;0;');
  assert.equal(r.j.nuevos, 2);
  r = await env('pagos_prov', 'idPago;idProveedor;idFactura;NumPago;FechaEmision;FechaVencimiento;Importe;Cobrado\n801;301;601;1;' + hoy + ';2025-02-01;37.51;0');
  assert.equal(r.j.nuevos, 1);
  const p = await one("SELECT * FROM proveedores WHERE tenant_id=$1 AND origen_id='301'", [t]);
  assert.equal(p.nombre, 'RECAMBIOS MIGUEL'); assert.equal(p.movil, '666 555 444'); assert.equal(p.email, 'pedidos@miguel.es'); assert.deepEqual(p.dias_pago, [10]);
  const a = await one("SELECT * FROM albaranes_proveedor WHERE tenant_id=$1 AND origen_id='401'", [t]);
  assert.equal(Number(a.base_cent), 3000); assert.equal(a.estado, 'facturado'); assert.ok(a.factura_id, 'la factura se enlaza por sus líneas');
  const l2 = await one("SELECT * FROM albaranes_proveedor_lineas WHERE tenant_id=$1 AND origen_id='502'", [t]);
  assert.equal(Number(l2.importe_cent), 1800); assert.equal(l2.ot_id, null);
  // permisos y aislamiento
  assert.equal((await req('GET', '/api/compras/resumen', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/compras/resumen', { user: 'otro', host: 'b.test' })).j.totales.albaranes, 0);
  // revisar
  let res = (await req('GET', '/api/compras/resumen', { user: 'jefe' })).j;
  assert.equal(res.costes, true); assert.equal(res.pendientes.sinOT.lineas, 1); assert.equal(res.pendientes.otNoEncontrada, 1);
  assert.equal(res.pendientes.sinFacturar.n, 1); assert.equal(res.pendientes.descuadres, 1); assert.equal(res.pendientes.vencimientos.vencidos, 1);
  // listas
  const albs = (await req('GET', '/api/compras/albaranes?sinot=1', { user: 'jefe' })).j.albaranes;
  assert.deepEqual(albs.map(x => x.ref), ['ALB-77', 'ALB-78'], 'sin OT y con OT que no existe');
  const det = (await req('GET', '/api/compras/albaranes/' + a.id, { user: 'jefe' })).j;
  assert.equal(det.lineas.length, 3); assert.equal(det.lineas[0].ot, '261880');
  const fac = (await req('GET', '/api/compras/facturas?descuadre=1', { user: 'jefe' })).j.facturas;
  assert.equal(fac.length, 1); assert.equal(fac[0].diferencia, 2);
  assert.equal((await req('GET', '/api/compras/vencimientos', { user: 'jefe' })).j.vencimientos.length, 1);
  // poner la OT en la app; GemiCar sin OT no la quita al volver a importar
  assert.equal((await req('PUT', '/api/compras/lineas/ot', { user: 'jefe', body: { lineas: [l2.id], ot: '7777777' } })).code, 400);
  r = await req('PUT', '/api/compras/lineas/ot', { user: 'jefe', body: { lineas: [l2.id], ot: '261880' } });
  assert.equal(r.j.lineas, 1);
  assert.equal((await req('PUT', '/api/compras/lineas/ot', { user: 'otro', host: 'b.test', body: { lineas: [l2.id], ot: '' } })).j.lineas || 0, 0, 'otro taller no toca nada');
  await env('albaranes_prov_lineas', 'idLinea;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;OT;TipoLinea\n501;401;f-1;filtro aceite;1;12;0;21;1-A-261880;0\n502;401;Z-9;pastillas;1;20;10;21;;0\n503;401;;PARA EL PASSAT;0;0;0;21;;1');
  assert.ok((await one('SELECT ot_id FROM albaranes_proveedor_lineas WHERE id=$1', [l2.id])).ot_id);
  // proveedor: cómo llegan sus albaranes
  assert.equal((await req('PUT', '/api/compras/proveedores/' + p.id, { user: 'jefe', body: { llegada: 'correo', correo_albaranes: 'ALB@MIGUEL.ES', canal: 'Portal' } })).code, 200);
  const pf = (await req('GET', '/api/compras/proveedores/' + p.id, { user: 'jefe' })).j;
  assert.equal(pf.proveedor.llegada, 'correo'); assert.equal(pf.proveedor.datos_extra.correo_albaranes, 'alb@miguel.es');
  // coste de la OT: piezas 12 + 18 = 30 frente a 20 vendidas; la Z-9 se compró y no se cobró
  await q("INSERT INTO fichajes(tenant_id, user_id, ot_id, inicio, fin) VALUES ($1, (SELECT id FROM users WHERE tenant_id=$1 AND usuario='meca'), '7101', now() - interval '2 hours', now() - interval '1 hour')", [t]);
  await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{compras}', '{"costeHoraDefecto": 20}') WHERE id=$1`, [t]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const co = (await req('GET', '/api/compras/coste-ot/7101', { user: 'jefe' })).j;
  assert.equal(co.venta.material, 20); assert.equal(co.venta.manoObra, 100); assert.equal(co.coste.piezas, 30);
  assert.equal(co.coste.manoObra, 20); assert.equal(co.margen.importe, 70);
  assert.deepEqual(co.noCobradas.map(x => x.referencia), ['Z-9']);
  const mg = (await req('GET', '/api/compras/margenes', { user: 'jefe' })).j;
  assert.ok(mg.ots.find(o => o.ot === '261880' && o.margenPiezas === -10)); assert.ok(mg.negativas >= 1);
  assert.equal((await req('GET', '/api/compras/coste-ot/7101', { user: 'meca' })).code, 403);
});

test('compras automáticas: OT por matrícula y por pieza, sugerencias, albarán leído del correo que se une al de GemiCar y almacén', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const hoy = new Date().toISOString().slice(0, 10), ayer = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await env('proveedores', 'idProveedor;CodigoProveedor;NombreProveedor;CIF\n324;32;REPUESTOS MIGUEL SL;B87654321');
  await env('vehiculos', 'idVehiculo;Matricula;Bastidor;Marca;Modelo;FechaModificacion\n951;1234 BCD;;SEAT;LEON;2026-01-01\n952;5555FFF;;FORD;FOCUS;2026-01-01\n953;6666GGG;;FORD;KUGA;2026-01-01');
  await env('ots', 'idOT;Serie;NumOrden;idCliente;idVehiculo;Km;FechaEntrada;Estado;idSituacionesOt\n' +
    `7301;A;262001;;951;1;${ayer} 09:00:00;0;8\n7302;A;262002;;952;1;${ayer} 09:00:00;0;8\n7303;A;262003;;953;1;${ayer} 09:00:00;0;8`);
  await env('ot_lineas', 'idLinea;idOT;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;TipoArticulo;IvaAlbaran\n' +
    '9101;7302;MANN-HU7020;FILTRO ACEITE;1;20;0;21;RE;21\n9102;7302;PASTI-77;PASTILLAS;1;50;0;21;RE;21\n9103;7303;PASTI-77;PASTILLAS;1;50;0;21;RE;21');
  await env('albaranes_prov', 'IdAlbaran;idProveedor;NumAlbaran;Referencia;FechaAlbaran;Estado;BaseImp1;Observaciones\n' +
    `911;324;M-1;5001;${hoy};0;30;PARA EL 1234-BCD\n912;324;M-2;5002;${hoy};0;70;`);
  await env('albaranes_prov_lineas', 'idLinea;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;OT;TipoLinea\n' +
    '9201;911;X1;ESCOBILLAS;1;30;0;21;;0\n9202;912;mannhu7020;filtro aceite;1;20;0;21;;0\n9203;912;PASTI77;pastillas;1;50;0;21;;0');
  const l = async id => one("SELECT l.*, o.numero FROM albaranes_proveedor_lineas l LEFT JOIN ots o ON o.id=l.ot_id WHERE l.tenant_id=$1 AND l.origen='gemicar' AND l.origen_id=$2", [t, id]);
  let x = await l('9201'); assert.equal(x.numero, 262001); assert.equal(x.ot_auto, 'matricula');
  x = await l('9202'); assert.equal(x.numero, 262002); assert.equal(x.ot_auto, 'referencia');
  x = await l('9203'); assert.equal(x.ot_id, null); assert.equal(x.ot_sugeridas.length, 2, 'la pieza está en dos OT');
  const det = (await req('GET', '/api/compras/albaranes/' + x.albaran_id, { user: 'jefe' })).j;
  assert.deepEqual(det.lineas.find(y => y.referencia === 'PASTI77').sugeridas.map(s => s.ot).sort(), ['262002', '262003']);
  assert.equal(det.lineas.find(y => y.referencia === 'MANNHU7020').auto, 'referencia');
  // reimportar GemiCar sin OT no quita la puesta sola; quitarla a mano no se vuelve a poner sola
  await env('albaranes_prov_lineas', 'idLinea;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;OT;TipoLinea\n9201;911;X1;ESCOBILLAS;1;30;0;21;;0');
  assert.equal((await l('9201')).numero, 262001);
  await req('PUT', '/api/compras/lineas/ot', { user: 'jefe', body: { lineas: [(await l('9201')).id], ot: '' } });
  await req('POST', '/api/compras/auto', { user: 'jefe' });
  assert.equal((await l('9201')).ot_id, null);
  // almacén: deja de contar como sin OT
  r = await req('PUT', '/api/compras/lineas/ot', { user: 'jefe', body: { lineas: [(await l('9201')).id], stock: true } });
  assert.equal(r.j.stock, true); assert.equal((await l('9201')).stock, true);
  // albarán leído del correo (Repuestos Miguel) con la OT
  const cuerpo = { proveedor: { gemicar: '324', nombre: 'REPUESTOS MIGUEL' }, numero: '0538536', fecha: hoy, ot: '1-A-262003', pedido: '262003', base: 45, total: 54.45,
    lineas: [{ referencia: '0986AB', descripcion: 'disco freno', unidades: 2, precio: 20, dto: 0, importe: 40 }, { referencia: 'SIGAUS', descripcion: 'tasa', unidades: 1, precio: 5, importe: 5 }] };
  assert.equal((await req('POST', '/api/ingest/compras/albaran', { body: cuerpo })).code, 401);
  assert.equal((await req('POST', '/api/ingest/compras/albaran', { key: KEY, body: { ...cuerpo, proveedor: { gemicar: '999' } } })).code, 409);
  var r = await req('POST', '/api/ingest/compras/albaran', { key: KEY, body: cuerpo });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.nuevo, true); assert.equal(r.j.enGemicar, false);
  const alb = r.j.albaran;
  assert.equal((await one("SELECT count(*)::int AS n FROM albaranes_proveedor_lineas WHERE albaran_id=$1 AND ot_auto='lector'", [alb])).n, 2);
  let res = (await req('GET', '/api/compras/resumen', { user: 'jefe' })).j.pendientes;
  assert.equal(res.lector.n, 0, 'recién leído');
  assert.equal((await req('GET', '/api/compras/coste-ot/7303', { user: 'jefe' })).j.coste.piezas, 45, 'cuenta en el coste el mismo día');
  // llega de GemiCar (Referencia sin ceros y sin OT): se une, pasa la OT y las líneas leídas quedan de baja
  await env('albaranes_prov', `IdAlbaran;idProveedor;NumAlbaran;Referencia;FechaAlbaran;Estado;BaseImp1\n913;324;M-3;538536;${hoy};0;45`);
  const a2 = await one("SELECT * FROM albaranes_proveedor WHERE tenant_id=$1 AND origen='gemicar' AND origen_id='913'", [t]);
  assert.equal(a2.id, alb, 'es el mismo albarán');
  await env('albaranes_prov_lineas', 'idLinea;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;OT;TipoLinea\n9301;913;0986AB;DISCO FRENO;2;20;0;21;;0\n9302;913;1010;SIGAUS;1;5;0;21;;0');
  const ls = (await q("SELECT origen, ot_id, ot_auto, baja_en FROM albaranes_proveedor_lineas WHERE albaran_id=$1 ORDER BY id", [alb])).rows;
  assert.deepEqual(ls.map(y => [y.origen, !!y.baja_en]), [['lector', true], ['lector', true], ['gemicar', false], ['gemicar', false]]);
  assert.ok(ls.filter(y => y.origen === 'gemicar').every(y => y.ot_id && y.ot_auto === 'lector'));
  assert.ok((await one('SELECT unido_en FROM albaranes_proveedor WHERE id=$1', [alb])).unido_en);
  assert.equal((await req('GET', '/api/compras/coste-ot/7303', { user: 'jefe' })).j.coste.piezas, 45, 'sin contar dos veces');
  // albarán leído sin OT y después «Stock» desde el aviso
  r = await req('POST', '/api/ingest/compras/albaran', { key: KEY, body: { ...cuerpo, numero: '538999', ot: '', lineas: [{ referencia: 'ZZ-1', descripcion: 'bombilla', unidades: 10, precio: 1, importe: 10 }] } });
  assert.equal(r.j.nuevo, true);
  r = await req('POST', '/api/ingest/compras/albaran/ot', { key: KEY, body: { proveedor: { gemicar: '324' }, numero: '538999', stock: true } });
  assert.equal(r.j.lineas, 1);
  assert.equal((await one('SELECT stock FROM albaranes_proveedor_lineas WHERE albaran_id=$1', [r.j.albaran])).stock, true);
  {
    // 09/12/2026: modificar un albarán que no viene de GemiCar; la línea que sigue conserva su «almacén»; los de GemiCar no
    const idm = r.j.albaran;
    const g = (await req('GET', '/api/compras/albaranes/' + idm, { user: 'jefe' })).j;
    assert.equal(g.albaran.editable, true);
    const lin = g.lineas[0];
    assert.equal((await req('PUT', '/api/compras/albaranes/' + idm, { user: 'jefe', body: { lineas: [] } })).code, 400);
    const m = await req('PUT', '/api/compras/albaranes/' + idm, { user: 'jefe', body: { ref: '538999-B', fecha: hoy, lineas: [
      { id: lin.id, referencia: 'zz-1', descripcion: 'bombilla h7', unidades: '8', precio: '1,5', dto: 10, iva: 21 },
      { referencia: 'AC-2', descripcion: 'aceite', unidades: 2, precio: 10, dto: 0, iva: 21 }] } });
    assert.equal(m.j.ok, true, JSON.stringify(m.j));
    const g2 = (await req('GET', '/api/compras/albaranes/' + idm, { user: 'jefe' })).j;
    assert.equal(g2.albaran.ref, '538999-B'); assert.equal(g2.albaran.base, 30.8); assert.equal(g2.albaran.total, 37.27);
    assert.equal(g2.lineas.length, 2); assert.equal(g2.lineas[0].id, lin.id); assert.equal(g2.lineas[0].stock, true, 'la línea que sigue guarda su almacén');
    assert.equal(g2.lineas[1].referencia, 'AC-2');
    assert.equal((await req('PUT', '/api/compras/albaranes/' + a2.id, { user: 'jefe', body: { lineas: [{ referencia: 'X', unidades: 1, precio: 1 }] } })).code, 409, 'los de GemiCar se cambian allí');
    assert.ok([403, 404].includes((await req('PUT', '/api/compras/albaranes/' + idm, { user: 'otro', host: 'b.test', body: { lineas: [{ referencia: 'X' }] } })).code), 'el otro taller no');
  }
  assert.equal((await req('POST', '/api/ingest/compras/albaran/ot', { key: KEY, body: { proveedor: { gemicar: '324' }, numero: '1', ot: '262003' } })).code, 404);
  // el otro taller no ve nada
  assert.equal((await req('GET', '/api/compras/albaranes?lector=1', { user: 'otro', host: 'b.test' })).j.albaranes.length, 0);
});

// Excel mínimo (zip sin comprimir) con la forma del extracto de Santander, para las pruebas del Banco
function xlsxSantander(movs, propias) {
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const celda = (ref, v) => typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${x(v)}</t></is></c>`;
  const filas = propias || [['', '', 'Cuenta'], ['', '', 'ES50 0075 1195 77 0600053458'], ['Movimientos'],
    ['Fecha Operación', 'Fecha Valor', 'Concepto', 'Importe', 'Divisa', 'Saldo', 'Divisa', 'Código', 'Número de documento', 'Referencia 1', 'Referencia 2'],
    ...movs.map(m => [m[0], m[0], m[1], m[2], 'EUR', m[3], 'EUR', m[4], '', '', m[5] || ''])];
  const hoja = '<?xml version="1.0"?><worksheet><sheetData>' + filas.map((f, i) => `<row r="${i + 1}">` + f.map((v, j) => v === '' ? '' : celda(String.fromCharCode(65 + j) + (i + 1), v)).join('') + '</row>').join('') + '</sheetData></worksheet>';
  const ents = [['xl/worksheets/sheet1.xml', Buffer.from(hoja)]];
  const partes = [], central = []; let off = 0;
  for (const [n, d] of ents) {
    const nb = Buffer.from(n), loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(0, 8); loc.writeUInt32LE(d.length, 18); loc.writeUInt32LE(d.length, 22); loc.writeUInt16LE(nb.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(0, 10); cen.writeUInt32LE(d.length, 20); cen.writeUInt32LE(d.length, 24); cen.writeUInt16LE(nb.length, 28); cen.writeUInt32LE(off, 42);
    partes.push(loc, nb, d); central.push(cen, nb); off += 30 + nb.length + d.length;
  }
  const c = Buffer.concat(central), fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(ents.length, 8); fin.writeUInt16LE(ents.length, 10); fin.writeUInt32LE(c.length, 12); fin.writeUInt32LE(off, 16);
  return Buffer.concat([...partes, c, fin]).toString('base64');
}

test('banco: extracto de Santander, conciliación automática de pagos y cobros, datáfono, categorías, lo aprendido y GemiCar', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  await env('proveedores', 'idProveedor;CodigoProveedor;NombreProveedor;CIF\n324;32;REPUESTOS MIGUEL SL;B87654321\n330;33;NEUMATICOS ANDRES SAU;A84593722');
  await env('facturas_prov', 'IdFactura;idProveedor;NumFactura;NumProveedor;FechaFactura;BaseImp1;TFactura\n8801;330;F-88;A/328603;2026-10-15;1689.08;2043.79');
  await env('pagos_prov', 'idPago;idProveedor;idFactura;NumPago;FechaEmision;FechaVencimiento;Importe;Cobrado\n' +
    '9901;324;;1;2026-10-01;2026-10-20;4290.33;0\n9902;324;;1;2026-10-10;2026-11-15;6000;0\n9903;324;;1;2026-10-20;2026-11-15;4699.43;0\n9904;330;8801;1;2026-10-15;2026-11-15;2043.79;0\n9905;330;;1;2026-10-16;2026-11-15;2043.79;0\n9906;330;;1;2026-10-20;2026-11-01;555.55;1');
  r = await env('cobros', 'idRecibo;NumRecibo;Serie;NumFactura;idOT;CodigoCliente;Cliente;FechaEmision;FechaVencimiento;Importe;FormaPago;Pagado;Remesado\n' +
    '7701;1;26;261021;;900;DISAM EVENT SL;2026-11-10;2026-11-10;295.51;TRANSFERENCIA;0;0\n7702;1;26;261050;7301;901;SOLERA MARCOS EMILIO;2026-11-12;2026-11-12;744.66;TRANSFERENCIA;0;0\n' +
    '7703;1;26;261060;;902;CLIENTE A;2026-11-17;2026-11-17;300;TARJETA;0;0\n7704;1;26;261061;;903;CLIENTE B;2026-11-16;2026-11-16;287.03;TARJETA;0;0\n7705;1;26;261062;;904;CLIENTE C;2026-11-16;2026-11-16;99;TARJETA;1;0');
  assert.equal(r.j.nuevos, 5, JSON.stringify(r.j));
  var r;
  const movs = [
    ['17/11/2026', 'Transferencia Inmediata De Disam Event S.l., Concepto Factura 26/261021 4526kcj', 295.51, 1000, '071'],
    ['17/11/2026', 'Liquidacion Efectuada El 17/11/2026 A Talleres Reyman 3 3.676 4.751 0', 585.27, 1295.51, '135', '         587,03'],
    ['16/11/2026', 'Recibo Repuestos Miguel, S.l., Concepto: 2026000000219111', -4290.33, 900, '174'],
    ['16/11/2026', 'Recibo Repuestos Miguel, S.l. Nº Recibo 0049 3634 755 Bbjypjk Ref. Mandato Fcr2026000000259571, De', -10699.43, 800, '174'],
    ['16/11/2026', 'Recibo Neumaticos Andres, S.a.u., Concepto: Factura Serie/num.: A/328603', -2043.79, 700, '174'],
    ['13/11/2026', 'Transferencia Inmediata De Solera Marcos Emilio Jose, Concepto 1234bcd Seat Leon', 744.66, 600, '071'],
    ['12/11/2026', 'Recibo Tgss. Cotizacion 001 Regimen General, Concepto: Cod. Liquidacion: 2820', -2838.76, 500, '174'],
    ['12/11/2026', 'Transferencia A Favor De Alba Garcia Gordillo Concepto: T Reyman 10_26', -1294.28, 400, '072'],
    ['11/11/2026', 'Recibo Recafacil S L Nº Recibo 0049 3634 755 Bbjysgx Ref. Mandato 24746200519k, De', -141.57, 300, '174'],
    ['10/11/2026', 'Recibo Recafacil S L Nº Recibo 0049 3634 755 Bbjysgw Ref. Mandato 24746200519k, De', -642.5, 200, '174'],
    ['02/11/2026', 'Recibo Neumaticos Andres, S.a.u. Nº Recibo 0049 3634 755 Bbjvbvl Ref. Mandato Es25a8, De', -555.55, 100, '174']];
  const datos = xlsxSantander(movs);
  assert.equal((await req('POST', '/api/banco/extracto', { user: 'meca', body: { datos } })).code, 403);
  assert.equal((await req('POST', '/api/banco/extracto', { user: 'jefe', body: { datos: Buffer.from('hola').toString('base64') } })).code, 400);
  r = await req('POST', '/api/banco/extracto', { user: 'jefe', body: { nombre: 'Movimientos.xlsx', datos } });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.nuevos, 11);
  const mov = async txt => one("SELECT m.*, (SELECT array_agg(coalesce(g.origen_id, c.origen_id) ORDER BY e.id) FROM banco_enlaces e LEFT JOIN pagos_proveedor g ON g.id=e.pago_id LEFT JOIN cobros_cliente c ON c.id=e.cobro_id WHERE e.movimiento_id=m.id) AS docs FROM banco_movimientos m WHERE m.tenant_id=$1 AND m.concepto LIKE $2", [t, txt + '%']);
  let m = await mov('Transferencia Inmediata De Disam'); assert.equal(m.estado, 'conciliado'); assert.deepEqual(m.docs, ['7701']);
  m = await mov('Liquidacion Efectuada'); assert.equal(m.estado, 'conciliado'); assert.deepEqual(m.docs.sort(), ['7703', '7704']); assert.equal(m.sugerencia.comision, 1.76);
  m = await mov('Recibo Repuestos Miguel, S.l., Concepto'); assert.deepEqual(m.docs, ['9901'], 'importe exacto');
  m = await mov('Recibo Repuestos Miguel, S.l. Nº'); assert.deepEqual(m.docs.sort(), ['9902', '9903'], 'suma de dos pagos');
  m = await mov('Recibo Neumaticos Andres, S.a.u., Concepto'); assert.deepEqual(m.docs, ['9904'], 'por el nº de factura, no el otro del mismo importe');
  m = await mov('Transferencia Inmediata De Solera'); assert.deepEqual(m.docs, ['7702'], 'por la matrícula');
  m = await mov('Recibo Tgss'); assert.equal(m.estado, 'categorizado'); assert.equal(m.categoria, 'Seguridad Social');
  m = await mov('Transferencia A Favor De Alba'); assert.equal(m.categoria, 'Nóminas');
  const reca = await mov('Recibo Recafacil S L Nº Recibo 0049 3634 755 Bbjysgx'); assert.equal(reca.estado, 'pendiente'); assert.equal(reca.contraparte, 'Recafacil S L');
  // repetir el extracto no duplica
  r = await req('POST', '/api/banco/extracto', { user: 'jefe', body: { datos } }); assert.equal(r.j.nuevos, 0); assert.equal(r.j.repetidos, 11);
  m = await mov('Recibo Neumaticos Andres, S.a.u. Nº'); assert.deepEqual(m.docs, ['9906'], 'pago ya marcado en GemiCar'); assert.equal(m.sugerencia.yaEnGemicar, true);
  // a mano: Recafacil es «Otros» y se recuerda; al conciliar otra vez, el otro recibo de Recafacil se categoriza solo
  const det = (await req('GET', '/api/banco/movimientos/' + reca.id, { user: 'jefe' })).j;
  assert.ok(Array.isArray(det.opciones)); assert.ok(det.categorias.includes('Otros'));
  assert.equal((await req('POST', '/api/banco/movimientos/' + reca.id, { user: 'jefe', body: { categoria: 'Inventada' } })).code, 400);
  r = await req('POST', '/api/banco/movimientos/' + reca.id, { user: 'jefe', body: { categoria: 'Otros', siempre: true } });
  assert.equal(r.j.estado, 'categorizado');
  r = await req('POST', '/api/banco/reconciliar', { user: 'jefe' });
  assert.equal((await mov('Recibo Recafacil S L Nº Recibo 0049 3634 755 Bbjysgw')).categoria, 'Otros');
  // deshacer y conciliar a mano con el otro pago de Neumáticos Andrés
  const neu = await mov('Recibo Neumaticos Andres, S.a.u., Concepto');
  await req('POST', '/api/banco/movimientos/' + neu.id, { user: 'jefe', body: { deshacer: true } });
  const p5 = (await one("SELECT id FROM pagos_proveedor WHERE tenant_id=$1 AND origen_id='9905'", [t])).id;
  const cobro = (await one("SELECT id FROM cobros_cliente WHERE tenant_id=$1 AND origen_id='7705'", [t])).id;
  assert.equal((await req('POST', '/api/banco/movimientos/' + neu.id, { user: 'jefe', body: { cobros: [cobro] } })).code, 400, 'un cargo no es un cobro');
  r = await req('POST', '/api/banco/movimientos/' + neu.id, { user: 'jefe', body: { pagos: [p5] } });
  assert.equal(r.j.estado, 'conciliado'); assert.equal(r.j.diferencia, 0);
  // resumen, lista para GemiCar y Compras deja de ver esos pagos como pendientes
  const res = (await req('GET', '/api/banco/resumen', { user: 'jefe' })).j;
  assert.equal(res.estados.conciliado.n, 7); assert.equal(res.paraGemicar.pagos, 4); assert.equal(res.paraGemicar.cobros, 4);
  const gem = (await req('GET', '/api/banco/gemicar', { user: 'jefe' })).j;
  assert.ok(gem.pagos.find(x => x.factura === 'A/328603') === undefined && gem.pagos.length === 4);
  const venc = (await req('GET', '/api/compras/vencimientos', { user: 'jefe' })).j.vencimientos.map(v => v.importe);
  assert.ok(!venc.includes(4290.33) && venc.includes(2043.79), 'el pago 9904 sigue pendiente; el 9901 ya está pagado');
  // cuando GemiCar lo marca como pagado sale de «Para GemiCar»
  await env('pagos_prov', 'idPago;idProveedor;idFactura;NumPago;FechaEmision;FechaVencimiento;Importe;Cobrado\n9901;324;;1;2026-10-01;2026-10-20;4290.33;1');
  assert.equal((await req('GET', '/api/banco/gemicar', { user: 'jefe' })).j.pagos.length, 3);
  // permisos y aislamiento
  assert.equal((await req('GET', '/api/banco/resumen', { user: 'meca' })).code, 403);
  assert.equal((await req('GET', '/api/banco/movimientos', { user: 'otro', host: 'b.test' })).j.movimientos.length, 0, 'otro taller no ve nada');
  assert.equal((await req('GET', '/api/banco/gemicar', { user: 'otro', host: 'b.test' })).j.pagos.length, 0);
});

test('caja, tesorería y remesas: cobro y pago en efectivo, arqueo, ingreso al banco que se concilia, previsión y archivo SEPA', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const hoy = new Date().toISOString().slice(0, 10), en10 = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  await env('proveedores', 'idProveedor;CodigoProveedor;NombreProveedor;CIF;Iban\n340;34;AUTORIENTE SL;B11111111;ES91 2100 0418 4502 0005 1332\n341;35;SIN IBAN SL;B22222222;');
  await env('pagos_prov', `idPago;idProveedor;idFactura;NumPago;FechaEmision;FechaVencimiento;Importe;Cobrado\n9951;340;;1;${hoy};${en10};205.34;0\n9952;340;;2;${hoy};${en10};100;0\n9953;341;;1;${hoy};${en10};50;0\n9954;340;;3;${hoy};${en10};12.5;0`);
  await env('cobros', `idRecibo;NumRecibo;Serie;NumFactura;idOT;CodigoCliente;Cliente;FechaEmision;FechaVencimiento;Importe;FormaPago;Pagado;Remesado\n7801;1;26;262100;;905;PEPE EFECTIVO;${hoy};${hoy};120.50;EFECTIVO;0;0\n7802;1;26;262101;;906;FLOTA SA;${hoy};${en10};800;TRANSFERENCIA 30 DIAS;0;0`);
  // permisos: mecánico no ve la caja; oficina (rol base) sí
  assert.equal((await req('GET', '/api/caja', { user: 'meca' })).code, 403);
  // arqueo inicial: 100 € (2 de 50)
  let r = await req('POST', '/api/caja/arqueo', { user: 'jefe', body: { conteo: { 5000: 2 } } });
  assert.equal(r.j.contado, 100);
  // cobro en efectivo de un recibo y gasto con ticket
  const cobro = (await one("SELECT id FROM cobros_cliente WHERE tenant_id=$1 AND origen_id='7801'", [t])).id;
  r = await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'entrada', cobro_id: cobro } });
  assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.equal((await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'entrada', cobro_id: cobro } })).code, 400, 'no se cobra dos veces');
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  r = await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'salida', importe: '20,50', categoria: 'Gasolina / gasoil', concepto: 'Repsol', ticket: png } });
  const gasto = r.j.id;
  assert.equal((await req('GET', '/api/caja/movimientos/' + gasto + '/ticket', { user: 'jefe' })).code, 200);
  // pago en efectivo de una factura de proveedor
  const pagoEf = (await one("SELECT id FROM pagos_proveedor WHERE tenant_id=$1 AND origen_id='9954'", [t])).id;
  r = await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'salida', pago_id: pagoEf } });
  assert.equal(r.code, 200);
  // más de lo que hay → pide confirmar
  r = await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'ingreso_banco', importe: 500 } });
  assert.equal(r.code, 409); assert.equal(r.j.confirmar, true);
  r = await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'ingreso_banco', importe: 150, concepto: 'Ingreso Santander' } });
  let c = (await req('GET', '/api/caja', { user: 'jefe' })).j;
  assert.equal(c.saldo, 37.5, '100 + 120,50 − 20,50 − 12,50 − 150');
  // anular (administración) con motivo
  assert.equal((await req('POST', '/api/caja/movimientos/' + gasto + '/anular', { user: 'jefe', body: {} })).code, 400);
  await req('POST', '/api/caja/movimientos/' + gasto + '/anular', { user: 'jefe', body: { motivo: 'Repetido' } });
  c = (await req('GET', '/api/caja', { user: 'jefe' })).j;
  assert.equal(c.saldo, 58); assert.ok(c.movimientos.find(m => m.id === gasto).anulado);
  // arqueo con descuadre
  r = await req('POST', '/api/caja/arqueo', { user: 'jefe', body: { conteo: { 5000: 1, 500: 1, 200: 1 } } });
  assert.equal(r.j.diferencia, -1);
  // el ingreso aparece en el banco y se une solo con la caja; el recibo y el pago en efectivo salen en «Para GemiCar»
  const datos = xlsxSantander([[new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }), 'Ingreso En Efectivo De Taller  En Suc. 0049 3634', 150, 5000, '043']]);
  r = await req('POST', '/api/banco/extracto', { user: 'jefe', body: { datos } });
  assert.equal(r.j.conciliados, 1);
  assert.ok((await one('SELECT banco_mov_id FROM caja_movimientos WHERE tenant_id=$1 AND tipo=$2', [t, 'ingreso_banco'])).banco_mov_id);
  const gem = (await req('GET', '/api/banco/gemicar', { user: 'jefe' })).j;
  assert.ok(gem.cobros.find(x => x.factura === '26/262100' && x.efectivo)); assert.ok(gem.pagos.find(x => x.efectivo));
  // formas de pago
  let f = (await req('GET', '/api/banco/formas', { user: 'jefe' })).j;
  assert.equal(f.formas.find(x => x.forma === 'EFECTIVO').canal, 'caja'); assert.equal(f.formas.find(x => x.forma === 'TRANSFERENCIA 30 DIAS').canal, 'banco');
  await req('PUT', '/api/banco/formas', { user: 'jefe', body: { formas: { 'TRANSFERENCIA 30 DIAS': 'financiacion' } } });
  f = (await req('GET', '/api/banco/formas', { user: 'jefe' })).j;
  assert.equal(f.formas.find(x => x.forma === 'TRANSFERENCIA 30 DIAS').canal, 'financiacion');
  // tesorería: banco + caja y la previsión con el cobro de 800 y los pagos
  const ts = (await req('GET', '/api/banco/tesoreria', { user: 'jefe' })).j;
  assert.equal(ts.caja, 57); assert.equal(ts.semanas.length, 13);
  assert.ok(ts.semanas.reduce((s, w) => s + w.cobros, 0) >= 800);
  // remesa: el proveedor sin IBAN no se puede; el bueno sí → archivo SEPA
  const p1 = (await one("SELECT id FROM pagos_proveedor WHERE tenant_id=$1 AND origen_id='9951'", [t])).id;
  const p2 = (await one("SELECT id FROM pagos_proveedor WHERE tenant_id=$1 AND origen_id='9952'", [t])).id;
  const p3 = (await one("SELECT id FROM pagos_proveedor WHERE tenant_id=$1 AND origen_id='9953'", [t])).id;
  const rm = (await req('GET', '/api/banco/remesas', { user: 'jefe' })).j;
  assert.equal(rm.pagos.find(p => p.id === p3).ibanOk, false); assert.equal(rm.pagos.find(p => p.id === p1).ibanOk, true);
  assert.equal((await req('POST', '/api/banco/remesas', { user: 'jefe', body: { pagos: [p1, p3], fecha: en10 } })).code, 400);
  r = await req('POST', '/api/banco/remesas', { user: 'jefe', body: { pagos: [p1, p2], fecha: en10 } });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.transferencias, 1); assert.equal(r.j.total, 305.34);
  const xml = await req('GET', '/api/banco/remesas/' + r.j.id + '/xml', { user: 'jefe' });
  assert.match(xml.body, /pain\.001\.001\.03/); assert.match(xml.body, /<CtrlSum>305\.34<\/CtrlSum>/); assert.match(xml.body, /ES9121000418450200051332/); assert.match(xml.body, /<NbOfTxs>1<\/NbOfTxs>/);
  assert.equal((await req('POST', '/api/banco/remesas', { user: 'jefe', body: { pagos: [p1], fecha: en10 } })).code, 400, 'ya está en una remesa');
  // el cargo de la remesa en el banco concilia los dos pagos
  const d10 = en10.split('-').reverse().join('/');
  r = await req('POST', '/api/banco/extracto', { user: 'jefe', body: { datos: xlsxSantander([[d10, 'Transferencias Emitidas Remesa ' + 'REM', -305.34, 4694.66, '072']]) } });
  assert.equal(r.j.conciliados, 1);
  assert.equal((await one('SELECT estado FROM remesas WHERE tenant_id=$1 ORDER BY id DESC LIMIT 1', [t])).estado, 'conciliada');
  assert.equal((await one('SELECT count(*)::int AS n FROM banco_enlaces e JOIN pagos_proveedor g ON g.id=e.pago_id WHERE g.id = ANY($1)', [[p1, p2]])).n, 2);
  // IBAN puesto en la app
  const prov = (await one("SELECT id FROM proveedores WHERE tenant_id=$1 AND origen_id='341'", [t])).id;
  assert.equal((await req('PUT', '/api/compras/proveedores/' + prov, { user: 'jefe', body: { iban: 'ES00 1234' } })).code, 400);
  await req('PUT', '/api/compras/proveedores/' + prov, { user: 'jefe', body: { iban: 'ES7620770024003102575766' } });
  assert.equal((await req('GET', '/api/banco/remesas', { user: 'jefe' })).j.pagos.find(p => p.id === p3).ibanOk, true);
});

test('aceptación del presupuesto: enlace con el informe, el cliente acepta por líneas, aviso a oficina y enlace sustituido', async () => {
  const { prepararAceptacion, diasHabiles } = await import('../server/modules/taller/aceptacion.js');
  const tenant = await one("SELECT * FROM tenants WHERE slug='a'");
  const inf = await one(`INSERT INTO ot_informes(tenant_id, ot_id, ot_num, matricula, texto, estado_reparacion, presupuesto) VALUES ($1,'8801','1-A-262500','1234BCD','## Resumen\nx','pendiente_aceptar_presupuesto','PRE-9') RETURNING *`, [tenant.id]);
  const o = { idOT: '8801', NumOT: '1-A-262500', Matricula: '1234BCD', Marca: 'SEAT', Modelo: 'LEON', NombreCliente: 'CLIENTE PRUEBA' };
  const pres = [{ num: 'PRE-9', aceptado: false, base: 230, total: 278.3, deLaOT: true, lineas: [{ t: 'PASTILLAS DE FRENO', u: 1, importe: 80, mo: false }, { t: 'SUSTITUIR PASTILLAS', u: 1, importe: 50, mo: true }, { t: 'ESCOBILLAS', u: 2, importe: 100, mo: false }] }];
  // coche terminado: no lleva enlace
  assert.equal(await prepararAceptacion(tenant, o, { ...inf, estado_reparacion: 'terminada' }, null, pres), null);
  const a1 = await prepararAceptacion(tenant, o, inf, null, pres);
  assert.match(a1.url, /\/pa\/[A-Za-z0-9_-]{20,}$/);
  const a2 = await prepararAceptacion(tenant, o, inf, null, pres);
  const tok1 = a1.url.split('/pa/')[1], tok2 = a2.url.split('/pa/')[1];
  // la página pública (sin sesión)
  let r = await app.inject({ method: 'GET', url: '/pa/' + tok2, headers: { host: 'a.test' } });
  assert.equal(r.statusCode, 200); assert.match(r.body, /PASTILLAS DE FRENO/); assert.match(r.body, /278,30/);
  assert.equal((await app.inject({ method: 'GET', url: '/pa/nada', headers: { host: 'a.test' } })).statusCode, 404);
  // el enlace anterior quedó sustituido
  r = await app.inject({ method: 'POST', url: '/pa/' + tok1, headers: { host: 'a.test' }, payload: { aceptadas: [0] } });
  assert.equal(r.statusCode, 400);
  // 24/11/2026: la página enseña las condiciones y sin marcar «He leído y acepto» no se puede aceptar
  assert.match((await app.inject({ method: 'GET', url: '/pa/' + tok2, headers: { host: 'a.test' } })).body, /He leído y acepto/);
  r = await app.inject({ method: 'POST', url: '/pa/' + tok2, headers: { host: 'a.test' }, payload: { aceptadas: [0, 1] } });
  assert.equal(r.statusCode, 400); assert.match(JSON.parse(r.body).error, /acepto/i);
  // acepta las pastillas y su mano de obra, no las escobillas
  r = await app.inject({ method: 'POST', url: '/pa/' + tok2, headers: { host: 'a.test', 'user-agent': 'Prueba' }, payload: { aceptadas: [0, 1, 99], nombre: 'Cliente Prueba', comentario: 'Las escobillas otro día', acepto: true } });
  assert.equal(r.statusCode, 200); assert.equal(JSON.parse(r.body).estado, 'parcial');
  const cons = await one('SELECT acepta_condiciones, medio, condiciones FROM presupuesto_aceptaciones WHERE token=$1', [tok2]);
  assert.equal(cons.acepta_condiciones, true); assert.equal(cons.medio, 'enlace'); assert.ok(cons.condiciones.length > 20);
  const av = await one("SELECT * FROM avisos WHERE tenant_id=$1 AND ref='pres:8801:PRE-9'", [tenant.id]);
  assert.equal(av.categoria, 'presupuestos'); assert.match(av.titulo, /EN PARTE/); assert.match(av.detalle, /NO acepta[\s\S]*ESCOBILLAS/);
  assert.ok(await one("SELECT 1 FROM ot_notas WHERE tenant_id=$1 AND ot_id='8801' AND texto LIKE '%EN PARTE%'", [tenant.id]));
  // cambia de opinión: acepta todo → el mismo aviso se actualiza
  await app.inject({ method: 'POST', url: '/pa/' + tok2, headers: { host: 'a.test' }, payload: { aceptadas: [0, 1, 2], acepto: true } });
  assert.equal((await all("SELECT id FROM avisos WHERE tenant_id=$1 AND ref='pres:8801:PRE-9'", [tenant.id])).length, 1);
  // en la app
  const ac = (await req('GET', '/api/taller/8801/aceptaciones', { user: 'jefe' })).j.aceptaciones;
  assert.equal(ac[0].estado, 'aceptado'); assert.ok(ac[0].lineas.every(l => l.acepta === true)); assert.equal(ac[1].estado, 'sustituido');
  assert.equal((await req('GET', '/api/taller/8801/aceptaciones', { user: 'meca' })).code, 403);
  // caducado
  await q("UPDATE presupuesto_aceptaciones SET caduca='2020-01-01' WHERE token=$1", [tok2]);
  assert.equal((await app.inject({ method: 'POST', url: '/pa/' + tok2, headers: { host: 'a.test' }, payload: { aceptadas: [] } })).statusCode, 400);
  // 12 días hábiles desde un lunes = el miércoles de dos semanas después
  assert.equal(diasHabiles(new Date('2026-11-16T10:00:00'), 12), '2026-12-02');
  // varios presupuestos de la misma OT en un solo enlace
  const pres2 = [pres[0], { num: 'PRE-8', aceptado: false, base: 100, total: 121, lineas: [{ t: 'FARO DEL IZQ', u: 1, importe: 100, mo: false }] }];
  const a3 = await prepararAceptacion(tenant, o, { ...inf, presupuesto: 'PRE-9,PRE-8' }, null, pres2);
  assert.equal(a3.presupuesto, 'PRE-9 + PRE-8');
  const tok3 = a3.url.split('/pa/')[1];
  const row = await one('SELECT lineas, total_cent FROM presupuesto_aceptaciones WHERE token=$1', [tok3]);
  assert.equal(row.lineas.length, 4); assert.equal(row.lineas[3].pre, 'PRE-8'); assert.equal(Number(row.total_cent), 27830 + 12100);
  r = await app.inject({ method: 'GET', url: '/pa/' + tok3, headers: { host: 'a.test' } });
  assert.match(r.body, /Presupuesto PRE-9/); assert.match(r.body, /Presupuesto PRE-8/); assert.match(r.body, /FARO DEL IZQ/);

  // 25/11/2026: presupuesto de la app aceptado por el enlace → aviso, nota y trabajos (antes se cortaba tras guardar la respuesta)
  const { prepararAceptacionApp } = await import('../server/modules/taller/aceptacion.js');
  const { dataset } = await import('../server/modules/taller/routes.js');
  const cliA = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'PAAPP','CLIENTE APP','+34600111999') RETURNING id", [tenant.id]);
  const vehA = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'8888APP') RETURNING id", [tenant.id]);
  const otA = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen) VALUES ($1,'A',778801,$2,$3,'abierta','app') RETURNING id", [tenant.id, cliA.id, vehA.id]);
  const preA = await one("INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, lineas, base_cent, total_cent) VALUES ($1, 8801, $2, $3, 10000, 12100) RETURNING id",
    [tenant.id, otA.id, JSON.stringify([{ tipo: 'mo', desc: 'CAMBIO DE BOMBA', uds: 2, precio: 50, dto: 0, iva: 21, uid: 'b1' }])]);
  const filaA = ((await dataset(tenant.id, 'ots_abiertas')).filas || []).find(f => String(f.idOT) === String(900000000 + otA.id));
  const acA = await prepararAceptacionApp(tenant, preA.id, filaA, null);
  r = await app.inject({ method: 'POST', url: '/pa/' + acA.token, headers: { host: 'a.test' }, payload: { aceptadas: [0], acepto: true } });
  assert.equal(r.statusCode, 200, r.body);
  const aA = await one('SELECT * FROM presupuesto_aceptaciones WHERE token=$1', [acA.token]);
  assert.ok(await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2', [tenant.id, 'pres:' + aA.ot_id + ':' + aA.presupuesto]), 'salta el aviso');
  assert.equal((await one('SELECT respuesta FROM presupuestos_rapidos WHERE id=$1', [preA.id])).respuesta, 'aceptado');
  assert.equal((await all('SELECT 1 FROM ot_trabajos WHERE ot_id=$1', [otA.id])).length, 1);
});

test('registros: garantía detectada, coche de cortesía, gases, residuos y libro taller', async () => {
  const { detectarGarantias, clasificarResiduo } = await import('../server/modules/registros/routes.js');
  const tenant = await one("SELECT * FROM tenants WHERE slug='a'"), t = tenant.id;
  const dias = n => new Date(Date.now() - n * 86400000).toISOString();
  const c = await one("INSERT INTO clientes(tenant_id, codigo, nombre) VALUES ($1,'R900','CLIENTE REGISTROS') RETURNING id", [t]);
  const v = await one("INSERT INTO vehiculos(tenant_id, matricula, bastidor, modelo) VALUES ($1,'9999RGT','VF1RGT00000000001','CLIO') RETURNING id", [t]);
  const p = await one("INSERT INTO ots(tenant_id, numero, cliente_id, vehiculo_id, km, entrada, salida, estado) VALUES ($1,279001,$2,$3,100000,$4,$5,'cerrada') RETURNING id", [t, c.id, v.id, dias(40), dias(38)]);
  for (const [tipo, d, u, pr] of [['mano_obra', 'SUSTITUIR PASTILLAS DELANTERAS', 1, 5000], ['material', 'ACEITE 5W30', 5, 900], ['material', 'FILTRO DE ACEITE', 1, 1200], ['material', 'PASTILLAS FRENO DEL.', 1, 4000]])
    await q("INSERT INTO ot_lineas(tenant_id, ot_id, tipo, descripcion, unidades, precio_cent) VALUES ($1,$2,$3,$4,$5,$6)", [t, p.id, tipo, d, u, pr]);
  const o = await one("INSERT INTO ots(tenant_id, numero, cliente_id, vehiculo_id, km, entrada, averia) VALUES ($1,279050,$2,$3,101000,$4,'RUIDO AL FRENAR') RETURNING id", [t, c.id, v.id, dias(2)]);
  assert.equal(clasificarResiduo('FILTRO DE ACEITE').k, 'filtro_aceite'); assert.equal(clasificarResiduo('ACEITE 5W30').k, 'aceite'); assert.equal(clasificarResiduo('BOMBA DE ACEITE'), null);
  // garantía
  assert.equal(await detectarGarantias(tenant), 1);
  assert.equal(await detectarGarantias(tenant), 0, 'no se duplica');
  let r = await req('GET', '/api/registros/garantias', { user: 'jefe' });
  const g = r.j.garantias.find(x => x.matricula === '9999RGT');
  assert.equal(g.km, 1000); assert.match(g.anterior.trabajos.join(), /PASTILLAS/);
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'", [t, 'gar:' + g.id]));
  assert.equal((await req('POST', '/api/registros/garantias/' + g.id, { user: 'jefe', body: { estado: 'garantia' } })).code, 400);
  assert.equal((await req('POST', '/api/registros/garantias/' + g.id, { user: 'jefe', body: { estado: 'garantia', motivo: 'Pastillas mal asentadas', coste: '35,50' } })).j.ok, true);
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2 AND estado='hecho'", [t, 'gar:' + g.id]));
  // coche de cortesía: sin ITV no se presta
  const FIRMA = 'data:image/png;base64,iVBORw0KGgo=';
  const k = (await req('POST', '/api/registros/cortesia/coches', { user: 'jefe', body: { matricula: '1111 CRT', vehiculo: 'RENAULT CLIO', km: 50000, combustible: 6 } })).j.id;
  const prest = { coche_id: k, cliente: 'CLIENTE REGISTROS', carnet: 'X1', km_salida: 50010, comb_salida: 6, firma_salida: FIRMA, ot: '262050' };
  r = await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: prest });
  assert.equal(r.code, 409); assert.match(r.j.error, /ITV/);
  const fut = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10);
  await req('POST', '/api/registros/cortesia/coches', { user: 'jefe', body: { id: k, matricula: '1111CRT', vehiculo: 'RENAULT CLIO', km: 50000, combustible: 6, itv_hasta: fut, seguro_hasta: fut } });
  assert.equal((await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: { ...prest, firma_salida: '' } })).code, 400);
  r = await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: { ...prest, km_salida: 10 } });
  assert.equal(r.code, 409); assert.equal(r.j.kmMenor, 50000, 'km menores que los apuntados: ofrece corregir');
  const pr = (await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: prest })).j.id;
  assert.ok(pr);
  assert.equal((await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: prest })).code, 409, 'ya prestado');
  assert.equal((await req('POST', '/api/registros/cortesia/prestamos/' + pr + '/devolver', { user: 'jefe', body: { km_vuelta: 5, comb_vuelta: 4 } })).code, 400);
  r = await req('POST', '/api/registros/cortesia/prestamos/' + pr + '/devolver', { user: 'jefe', body: { km_vuelta: 50110, comb_vuelta: 4 } });
  assert.equal(r.j.km, 100); assert.equal(r.j.menosCombustible, 2);
  r = await req('GET', '/api/registros/cortesia', { user: 'jefe' });
  assert.equal(r.j.coches.find(x => x.id === k).km, 50110); assert.equal(r.j.coches.find(x => x.id === k).prestamo, null);
  r = await req('GET', '/api/registros/cortesia/prestamos/' + pr + '/pdf', { user: 'jefe' });
  assert.equal(r.code, 200); assert.match(r.r.headers['content-type'], /pdf/);
  // km mal apuntados (50110): corregirlos con motivo no bloquea el préstamo y queda auditado
  const prest2 = { ...prest, km_salida: 50101 };
  assert.equal((await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: prest2 })).code, 409);
  assert.equal((await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: { ...prest2, corregir_km: true } })).code, 409, 'sin motivo no corrige');
  r = await req('POST', '/api/registros/cortesia/prestamos', { user: 'jefe', body: { ...prest2, corregir_km: true, motivo_km: 'Errata en la devolución' } });
  assert.equal(r.j.ok, true);
  const pr2 = r.j.id;
  assert.equal((await one('SELECT km FROM cortesia_coches WHERE id=$1', [k])).km, 50101);
  const au = await one("SELECT detalle FROM auditoria WHERE tenant_id=$1 AND accion='cortesia_km_corregido' ORDER BY id DESC LIMIT 1", [t]);
  assert.equal(au.detalle.antes, 50110); assert.equal(au.detalle.despues, 50101);
  assert.equal((await req('POST', '/api/registros/cortesia/prestamos/' + pr2 + '/devolver', { user: 'jefe', body: { km_vuelta: 50150, comb_vuelta: 6 } })).j.ok, true);
  // la ficha de la OT ofrece el acceso directo al préstamo
  assert.equal((await req('GET', '/api/taller', { user: 'jefe' })).j.permisos.cortesia, true);
  // gases: el mecánico apunta, pero no ve el resto
  r = await req('GET', '/api/registros', { user: 'meca' });
  assert.equal(r.j.secciones.gases, true); assert.equal(r.j.secciones.cortesia, false);
  assert.equal((await req('GET', '/api/registros/cortesia', { user: 'meca' })).code, 403);
  assert.equal((await req('POST', '/api/registros/gases', { user: 'meca', body: { gas: 'R1234yf', matricula: '9999 RGT' } })).code, 400);
  assert.equal((await req('POST', '/api/registros/gases', { user: 'meca', body: { gas: 'R1234yf', matricula: '9999 RGT', recuperado: 120, cargado: 450, ot: '262050' } })).j.ok, true);
  r = await req('GET', '/api/registros/gases', { user: 'meca' });
  assert.equal(r.j.resumen[0].cargado_g, 450);
  r = await req('GET', '/api/registros/gases/csv', { user: 'jefe' });
  assert.match(r.body, /9999RGT;?.*R1234yf|9999RGT/);
  // residuos: estimación desde las OT y retirada del gestor
  r = await req('GET', '/api/registros/residuos', { user: 'jefe' });
  assert.equal(r.j.estimacion.find(x => x.ler === '13 02 05*').cantidad, 5);
  assert.equal((await req('POST', '/api/registros/residuos', { user: 'jefe', body: { fecha: '2026-11-10' } })).code, 400);
  assert.equal((await req('POST', '/api/registros/residuos', { user: 'jefe', body: { fecha: '2026-11-10', gestor: 'GESTOR PRUEBA', lineas: [{ ler: '13 02 05*', residuo: 'Aceite', cantidad: '120,5', unidad: 'L' }] } })).j.ok, true);
  r = await req('GET', '/api/registros/residuos', { user: 'jefe' });
  assert.equal(r.j.retiradas[0].lineas[0].cantidad, 120.5);
  // libro taller
  r = await req('GET', '/api/registros/libro?desde=' + dias(60).slice(0, 10) + '&q=9999RGT', { user: 'jefe' });
  assert.equal(r.j.total, 1); assert.equal(r.j.intervenciones[0].km, 100000); assert.ok(!r.j.intervenciones[0].piezas.some(x => /SIGAUS/.test(x)));
  // apagar una sección en Ajustes
  await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{registros}', '{"gases": false}') WHERE id=$1`, [t]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  assert.equal((await req('GET', '/api/registros', { user: 'meca' })).j.secciones.gases, false);
  await q(`UPDATE tenants SET config = config - 'registros' WHERE id=$1`, [t]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
});

test('caja: fondo fijo y Bizum en el extracto', async () => {
  const { clasificar } = await import('../server/modules/banco/conciliar.js');
  assert.deepEqual(clasificar({ concepto: 'Bizum De Cliente Prueba Concepto Factura 261234', codigo: '', importe_cent: 15000 }), { tipo: 'bizum_recibido', contraparte: 'Cliente Prueba' });
  assert.equal(clasificar({ concepto: 'Bizum A Favor De Proveedor Prueba', codigo: '', importe_cent: -2000 }).tipo, 'bizum_enviado');
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  // dos cajas: cajón del taller (fondo fijo) y efectivo del taller en casa (solo dirección)
  let r = await req('GET', '/api/caja', { user: 'jefe' });
  assert.equal(r.j.cajas.length, 2); assert.equal(r.j.caja.tipo, 'taller'); assert.equal(r.j.fondo, 100, 'fondo de 100 € por defecto');
  const taller = r.j.caja.id, casa = r.j.cajas.find(k => k.tipo === 'casa').id;
  assert.notEqual((await req('PUT', '/api/caja/cajas/' + taller, { user: 'meca', body: { fondo: 50 } })).code, 200);
  assert.equal((await req('PUT', '/api/caja/cajas/' + taller, { user: 'jefe', body: { fondo: 150 } })).j.ok, true);
  await req('POST', '/api/caja/arqueo', { user: 'jefe', body: { caja: taller, contado: 600 } });
  r = await req('GET', '/api/caja', { user: 'jefe' });
  assert.equal(r.j.saldo, 600); assert.equal(r.j.paraBanco, 450);
  // la oficina no ve la caja de casa ni puede traspasar
  r = await req('GET', '/api/caja', { user: 'ofi' });
  assert.ok(r.code === 200 ? r.j.cajas.every(k => k.tipo === 'taller') : true);
  assert.notEqual((await req('GET', '/api/caja?caja=' + casa, { user: 'ofi' })).code, 200);
  assert.notEqual((await req('POST', '/api/caja/movimientos', { user: 'ofi', body: { tipo: 'traspaso', caja: taller, destino: casa, importe: 100 } })).code, 200);
  // llevar a casa lo que sobra, e ingresar en el banco desde casa
  assert.equal((await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'traspaso', caja: taller, destino: casa, importe: 450 } })).j.ok, true);
  r = await req('GET', '/api/caja?caja=' + taller, { user: 'jefe' });
  assert.equal(r.j.saldo, 150); assert.equal(r.j.movimientos[0].importe, -450);
  r = await req('GET', '/api/caja?caja=' + casa, { user: 'jefe' });
  assert.equal(r.j.saldo, 450); assert.equal(r.j.movimientos[0].importe, 450); assert.match(r.j.movimientos[0].concepto, /Traspaso desde/);
  assert.equal((await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'ingreso_banco', caja: casa, importe: 1000 } })).code, 409, 'no hay tanto');
  assert.equal((await req('POST', '/api/caja/movimientos', { user: 'jefe', body: { tipo: 'ingreso_banco', caja: casa, importe: 400 } })).j.ok, true);
  r = await req('GET', '/api/caja?caja=' + casa, { user: 'jefe' });
  assert.equal(r.j.saldo, 50);
  const { saldoCaja } = await import('../server/modules/caja/routes.js');
  assert.equal((await saldoCaja(t)).teorico_cent, 20000, 'Tesorería suma las dos cajas');
  // extracto de la tarjeta de débito: cuenta aparte, como detalle (no se concilia otra vez) y en el paquete de la gestoría
  const tarj = xlsxSantander(null, [['', '', 'Titular', 'Nº tarjeta'], ['', '', 'TALLERES PRUEBA SL', '4000000000009999'], ['', '', 'Tipo tarjeta', 'Producto'], ['', '', 'Débito', 'EMPRESA'],
    ['Movimientos de tarjeta'], ['Fecha', 'Hora', 'Concepto', 'Situación', 'Importe', 'Divisa'],
    ['13/11/2026', '10:07', 'PAGO MOVIL TIENDA PRUEBA ES', 'Liquidado', -18.08, 'EUR'], ['13/11/2026', '10:06', 'PAGO MOVIL TIENDA PRUEBA ES', 'Liquidado', -18.08, 'EUR'],
    ['12/11/2026', '09:00', 'COMPRA INTERNET PRUEBA', 'Anulado', -5, 'EUR']]);
  r = await req('POST', '/api/banco/extracto', { user: 'jefe', body: { nombre: 'movimientos.xlsx', datos: tarj } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.nuevos, 2, 'dos compras iguales a distinta hora; la anulada no'); assert.match(r.j.tarjeta, /····9999/);
  assert.equal((await req('POST', '/api/banco/extracto', { user: 'jefe', body: { nombre: 'movimientos.xlsx', datos: tarj } })).j.nuevos, 0, 'subirlo otra vez no duplica');
  const ct = await one("SELECT id, tipo FROM banco_cuentas WHERE tenant_id=$1 AND iban='TARJETA-9999'", [t]);
  assert.equal(ct.tipo, 'tarjeta');
  assert.equal((await one("SELECT count(*)::int AS n FROM banco_movimientos WHERE cuenta_id=$1 AND estado='ignorado'", [ct.id])).n, 2);
  r = await req('GET', '/api/banco/gestoria/listado/extracto?t=2026-4&cuenta=' + ct.id, { user: 'jefe' });
  assert.match(r.body, /Hora/); assert.match(r.body, /10:07/);
});

test('gestoría: trimestre, listados en Excel y aviso de n8n', async () => {
  const { trimestreDe } = await import('../server/modules/banco/gestoria.js');
  const p = trimestreDe('2026-4');
  assert.deepEqual([p.desde, p.hasta, p.meses[0], p.carpeta], ['2026-10-01', '2027-01-01', '10 OCTUBRE', '01_TALLERES REYMAN/GESTORIA/2026 T4']);
  assert.equal(trimestreDe('2026-1').meses[2], '03 MARZO');
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  await q(`INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,'economia_facturas',$2) ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas`,
    [t, JSON.stringify([{ Fecha: '2026-10-15T00:00:00', Serie: '26', NumFactura: '261048', CodigoCliente: '6982', Cliente: 'CLIENTE PRUEBA', Base: '100', Iva: '21', Total: '121', FormaPago: 'TARJETA', Estado: '0' },
      { Fecha: '2026-09-30T00:00:00', Serie: '26', NumFactura: '260900', Cliente: 'FUERA', Base: '50', Iva: '10.5', Total: '60.5' }])]);
  let r = await req('GET', '/api/banco/gestoria?t=2026-4', { user: 'jefe' });
  assert.equal(r.j.emitidas.n, 1); assert.equal(r.j.emitidas.iva, 21);
  assert.equal((await req('GET', '/api/banco/gestoria?t=2026-4', { user: 'meca' })).code, 403, 'solo administración');
  r = await req('GET', '/api/banco/gestoria/listado/facturas_emitidas?t=2026-4', { user: 'jefe' });
  assert.match(r.body, /FACT 26_261048\.pdf/); assert.ok(!/260900/.test(r.body));
  assert.equal((await req('GET', '/api/banco/gestoria/listado/nada?t=2026-4', { user: 'jefe' })).code, 404);
  const g = await one(`INSERT INTO gestoria_paquetes(tenant_id, trimestre, carpeta) VALUES ($1,'2026-4','x') RETURNING id`, [t]);
  await q(`UPDATE gestoria_paquetes SET estado='hecho', resultado='{"faltan":["FACT 26_1.pdf"],"copiados":{"listados":5}}' WHERE id=$1`, [g.id]);
  r = await req('GET', '/api/banco/gestoria?t=2026-4', { user: 'jefe' });
  assert.equal(r.j.paquete.estado, 'hecho'); assert.deepEqual(r.j.paquete.resultado.faltan, ['FACT 26_1.pdf']);
});

test('panel de datos: listados según permisos, filtros y Excel de todos', async () => {
  const { LISTADOS } = await import('../server/modules/datos/routes.js');
  let r = await req('GET', '/api/datos', { user: 'jefe' });
  assert.equal(r.j.listados.length, LISTADOS.length, 'administración ve todos');
  // cada listado funciona (SQL válido) en pantalla y en Excel
  for (const L of LISTADOS) {
    const x = await req('GET', '/api/datos/' + L.id + '?desde=2020-01-01&hasta=2030-12-31&q=a', { user: 'jefe' });
    assert.equal(x.code, 200, L.id + ': ' + x.body.slice(0, 200));
    const c = await req('GET', '/api/datos/' + L.id + '/csv', { user: 'jefe' });
    assert.equal(c.code, 200, L.id); assert.ok(c.body.startsWith('﻿' + L.cols[0][1]));
  }
  r = await req('GET', '/api/datos/vehiculos?q=9999', { user: 'jefe' });
  assert.equal(r.j.filas[0].matricula, '9999RGT');
  r = await req('GET', '/api/datos', { user: 'meca' });
  assert.ok(!r.j.listados.some(l => l.id === 'banco' || l.id === 'clientes' || l.id === 'historial'), 'el mecánico no ve dinero ni datos de clientes');
  assert.equal((await req('GET', '/api/datos/banco', { user: 'meca' })).code, 404);
});

test('control de calidad al terminar y hoja de entrega con garantía', async () => {
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const ds = (clave, filas) => q(`INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas`, [t, clave, JSON.stringify(filas)]);
  await ds('ots_abiertas', [{ idOT: '9901', NumOT: '1-A-279901', Matricula: '7777QCT', Marca: 'SEAT', Modelo: 'IBIZA', Estado: '0', idSituacion: '5', Averia: 'REVISION ANUAL', NombreCliente: 'CLIENTE PRUEBA' }]);
  await ds('ots_trabajos', [{ idOT: '9901', idLinea: '1', Trabajo: 'MANTENIMIENTO OFICIAL 031', Minutos: '60' }]);
  let r = await req('GET', '/api/taller/9901/calidad', { user: 'meca' });
  assert.equal(r.j.activo, true); assert.ok(r.j.auto.lavadoObligatorio); assert.equal(r.j.auto.pruebaNecesaria, true);
  assert.deepEqual(r.j.auto.sinFichar, ['MANTENIMIENTO OFICIAL 031']);
  const puntos = r.j.puntos;
  const term = calidad => req('POST', '/api/taller/9901/terminado', { user: 'meca', body: { nota: '', calidad } });
  assert.equal((await term({ puntos: [], kmSalida: 1000, kmLlegada: 1010 })).code, 400, 'faltan puntos sin nota');
  assert.equal((await term({ puntos, kmSalida: 1000, kmLlegada: 990 })).code, 400, 'km al revés');
  r = await term({ puntos, kmSalida: 1000, kmLlegada: 1010 });
  assert.equal(r.code, 400); assert.match(r.j.error, /lavado/i);
  r = await term({ puntos, kmSalida: 1000, kmLlegada: 1010, lavado: true });
  assert.equal(r.j.ok, true); assert.equal(r.j.calidad, 'incidencias', 'el trabajo está sin fichar');
  const av = await one("SELECT titulo, detalle FROM avisos WHERE tenant_id=$1 AND ref='term:9901'", [t]);
  assert.match(av.titulo, /incidencias/); assert.match(av.detalle, /prueba 10 km/);
  // obligatoria: sin la lista no se puede avisar
  await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{calidad}', '{"obligatoria": true}') WHERE id=$1`, [t]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  assert.equal((await req('POST', '/api/taller/9901/terminado', { user: 'meca', body: { nota: 'x' } })).code, 409);
  await q(`UPDATE tenants SET config = config - 'calidad' WHERE id=$1`, [t]);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  // entrega
  r = await req('GET', '/api/taller/9901/entrega', { user: 'jefe' });
  assert.equal(r.j.propuesta.km, 1010); assert.equal(r.j.propuesta.garantia.km, 3010); assert.equal(r.j.calidad.resultado, 'incidencias');
  const FIRMA = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await req('POST', '/api/taller/9901/entrega', { user: 'jefe', body: { km: 1010, piezas: 'entregadas' } })).code, 400, 'sin firma');
  assert.equal((await req('POST', '/api/taller/9901/entrega', { user: 'jefe', body: { km: 1010, firma: FIRMA } })).code, 400, 'sin piezas');
  assert.equal((await req('POST', '/api/taller/9901/entrega', { user: 'meca', body: { km: 1010, piezas: 'no_hay', firma: FIRMA } })).code, 403);
  r = await req('POST', '/api/taller/9901/entrega', { user: 'jefe', body: { km: 1010, piezas: 'no_hay', firma: FIRMA, pago: 'Tarjeta', trabajos: ['MANTENIMIENTO OFICIAL 031'] } });
  assert.equal(r.j.ok, true);
  r = await req('GET', '/api/taller/9901/entrega/pdf', { user: 'jefe' });
  assert.equal(r.code, 200); assert.match(r.r.headers['content-type'], /pdf/);
  // la hoja de entrega queda en el archivo legal, una sola vez aunque se abra varias
  await req('GET', '/api/taller/9901/entrega/pdf?imprimir=1', { user: 'jefe' });
  assert.equal((await one("SELECT count(*)::int AS n FROM documentos WHERE tipo='entrega' AND ot_ref='9901'")).n, 1);
  r = await req('GET', '/api/taller', { user: 'jefe' });
  const o = r.j.ots.find(x => x.id === '9901');
  assert.equal(o.hojaEntrega.km, 1010); assert.equal(o.calidad.resultado, 'incidencias');
});

test('avería oculta: ampliación con conformidad del cliente, prioridades y trabajos aplazados que se recuerdan', async () => {
  const { revisarAplazados } = await import('../server/modules/taller/aceptacion.js');
  const tenant = await one("SELECT * FROM tenants WHERE slug='a'"), t = tenant.id;
  const ds = (clave, filas) => q(`INSERT INTO datasets(tenant_id, clave, filas) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas`, [t, clave, JSON.stringify(filas)]);
  await ds('ots_abiertas', [{ idOT: '9911', NumOT: '1-A-279911', Matricula: '5555AMP', Marca: 'FORD', Modelo: 'FOCUS', Estado: '0', idSituacion: '5', Movil: '600000000', NombreCliente: 'CLIENTE PRUEBA' }]);
  assert.equal((await req('POST', '/api/taller/9911/ampliacion', { user: 'jefe', body: { lineas: [{ t: 'DISCOS', importe: 80 }] } })).code, 400, 'sin motivo');
  assert.equal((await req('POST', '/api/taller/9911/ampliacion', { user: 'meca', body: { motivo: 'x', lineas: [{ t: 'DISCOS', importe: 80 }] } })).code, 403);
  let r = await req('POST', '/api/taller/9911/ampliacion', { user: 'jefe', body: { motivo: 'Discos por debajo del mínimo', lineas: [{ t: 'discos delanteros', importe: '80,50', prio: 'u' }, { t: 'líquido de frenos', importe: 25, prio: 'e', mo: true }] } });
  assert.equal(r.j.ok, true); assert.match(r.j.whatsapp, /^https:\/\/wa\.me\/34600000000\?text=/); assert.match(r.j.texto, /Discos por debajo/);
  const tok = r.j.url.split('/pa/')[1];
  let p = await app.inject({ method: 'GET', url: '/pa/' + tok, headers: { host: 'a.test' } });
  assert.match(p.body, /Avería encontrada/); assert.match(p.body, /DISCOS DELANTEROS/); assert.match(p.body, /Urgente/);
  // prioridad cambiada desde la app
  const ac = (await req('GET', '/api/taller/9911/aceptaciones', { user: 'jefe' })).j.aceptaciones[0];
  assert.equal(ac.tipo, 'ampliacion');
  assert.equal((await req('PUT', '/api/taller/9911/aceptaciones/' + ac.id + '/prioridades', { user: 'jefe', body: { prios: { 1: 'r' } } })).j.ok, true);
  // acepta los discos, no el líquido → aplazado
  r = await app.inject({ method: 'POST', url: '/pa/' + tok, headers: { host: 'a.test' }, payload: { aceptadas: [0], acepto: true } });
  assert.equal(JSON.parse(r.body).estado, 'parcial');
  assert.equal((await one('SELECT acepta_condiciones FROM presupuesto_aceptaciones WHERE token=$1', [tok])).acepta_condiciones, true);
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND titulo LIKE 'Avería oculta%' OR titulo LIKE '%Avería oculta aceptado EN PARTE%'", [t]));
  const ap = await one("SELECT * FROM trabajos_aplazados WHERE tenant_id=$1 AND matricula='5555AMP'", [t]);
  assert.equal(ap.texto, 'LÍQUIDO DE FRENOS'); assert.equal(ap.prio, 'r'); assert.equal(Number(ap.importe_cent), 2500);
  // el coche vuelve con otra OT → aviso
  await ds('ots_abiertas', [{ idOT: '9922', NumOT: '1-A-279922', Matricula: '5555AMP', Estado: '0', idSituacion: '5' }]);
  await revisarAplazados(tenant);
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref='apl:5555AMP:9922'", [t]));
  r = await req('GET', '/api/taller/9922/aplazados', { user: 'jefe' });
  assert.equal(r.j.aplazados.length, 1);
  // sin coche en el taller y pasada la fecha → llamar al cliente
  await ds('ots_abiertas', []);
  await q("UPDATE trabajos_aplazados SET recordar_en='2020-01-01' WHERE id=$1", [ap.id]);
  await revisarAplazados(tenant);
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref LIKE 'aplr:5555AMP:%'", [t]));
  assert.equal((await req('POST', '/api/taller/aplazados/' + ap.id, { user: 'jefe', body: { estado: 'hecho' } })).j.ok, true);
  assert.equal((await one('SELECT estado FROM trabajos_aplazados WHERE id=$1', [ap.id])).estado, 'hecho');
});

test('materiales: artículos de GemiCar a catálogo y tarifas, alta sola desde el albarán, tipos y compras por tipo', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const hoy = new Date().toISOString().slice(0, 10);
  const COLS = ['idArticulo', 'CodigoArticulo', 'Descripcion', 'TipoArticulo', 'Familia', 'Marca', 'RefProveedor', 'CodigoBarras', 'PVP', 'PrecioMedio', 'Descuento', 'Iva', 'FechaUltimaCompra', 'FechaUltimaVenta', 'NoComercializado', 'Stock', 'StockDeposito', 'StockMin', 'Ubicacion', 'Catalogo'];
  const art = o => COLS.map(k => o[k] == null ? '' : o[k]).join(';');
  let r = await env('articulos', COLS.join(';') + '\n' + [
    art({ idArticulo: 9001, CodigoArticulo: 'MAT-ACE1', Descripcion: 'PETRONAS 5W30 5L', TipoArticulo: 'RE', Marca: 'PETRONAS', PVP: 45, PrecioMedio: 20, Iva: 21, FechaUltimaCompra: hoy, Stock: 3, Ubicacion: 'E1', Catalogo: 1 }),
    art({ idArticulo: 9002, CodigoArticulo: 'MAT-FIL1', Descripcion: 'FILTRO ACEITE', TipoArticulo: 'RE', Marca: 'MANN', PVP: 12, Iva: 21, Catalogo: 1 }),
    art({ idArticulo: 9003, CodigoArticulo: 'MAT-TAR1', Descripcion: 'PASTILLAS FRENO DEL.', TipoArticulo: 'RE', Marca: 'FERODO', PVP: 60, Iva: 21, Catalogo: 0 }),
    art({ idArticulo: 9004, CodigoArticulo: 'MAT-TAR2', Descripcion: 'DISCO FRENO', TipoArticulo: 'RE', Marca: 'BREMBO', PVP: 80, Iva: 21, Catalogo: 0 }),
    art({ idArticulo: 9005, CodigoArticulo: 'MAT-HER1', Descripcion: 'LLAVE DINAMOMETRICA', TipoArticulo: 'HE', PVP: 150, Iva: 21, Catalogo: 1 })
  ].join('\n'));
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.nuevos, 3); assert.equal(r.j.tarifas, 2);
  const mat = cod => one('SELECT m.*, mt.clave FROM materiales m LEFT JOIN material_tipos mt ON mt.id=m.tipo_id WHERE m.tenant_id=$1 AND m.codigo=$2', [t, cod]);
  assert.equal((await mat('MAT-ACE1')).clave, 'aceite'); assert.equal((await mat('MAT-ACE1')).controla_stock, true);
  assert.equal((await mat('MAT-FIL1')).clave, 'recambio', 'filtro de aceite es pieza');
  assert.equal((await mat('MAT-HER1')).clave, 'herramienta'); assert.equal((await mat('MAT-HER1')).controla_stock, false);
  // albarán de proveedor: una pieza de tarifa, una nueva, un gasto sin referencia y el aceite
  await env('proveedores', 'idProveedor;CodigoProveedor;NombreProveedor;CIF\n9301;93;PROVEEDOR PRUEBA;B12345678');
  await env('albaranes_prov', `IdAlbaran;idProveedor;NumAlbaran;Referencia;FechaAlbaran;Estado;BaseImp1;TIva1;TAlbaran;TotalAPagar\n9401;9301;M-1;ALB-M1;${hoy};0;600;126;726;726`);
  r = await env('albaranes_prov_lineas', 'idLinea;IdAlbaran;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;OT;TipoLinea;TipoArticulo\n' +
    '9501;9401;MAT-TAR1;PASTILLAS;1;30;10;21;;0;RE\n9502;9401;NUEVA-REF;bomba agua;1;50;0;21;;0;RE\n9503;9401;;ALQUILER NAVE;1;500;0;21;;0;AL\n9504;9401;mat-ace1;ACEITE;2;18;0;21;;0;RE');
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.materiales_creados, 2);
  assert.equal((await mat('MAT-TAR1')).creado_por, 'tarifa');
  assert.equal(Number((await one("SELECT count(*) FROM materiales_tarifa WHERE tenant_id=$1 AND codigo LIKE 'MAT-%'", [t])).count), 1);
  const nueva = await mat('NUEVA-REF');
  assert.equal(nueva.creado_por, 'albaran'); assert.equal(nueva.clave, 'recambio');
  const ace = await mat('MAT-ACE1');
  assert.equal(Number(ace.ult_compra_cent), 1800);
  const gasto = await one("SELECT mt.clave FROM albaranes_proveedor_lineas l JOIN material_tipos mt ON mt.id=l.material_tipo_id WHERE l.tenant_id=$1 AND l.origen_id='9503'", [t]);
  assert.equal(gasto.clave, 'gasto');
  // pantalla
  r = await req('GET', '/api/materiales?q=mat-', { user: 'jefe' });
  assert.equal(r.j.ok, true); assert.ok(r.j.materiales.some(m => m.codigo === 'MAT-TAR1'));
  assert.equal((await req('GET', '/api/materiales', { user: 'meca' })).code, 403);
  r = await req('GET', '/api/materiales/' + ace.id, { user: 'jefe' });
  assert.equal(r.j.compras.length, 1); assert.equal(r.j.proveedores[0].precio, 18);
  const herr = (await req('GET', '/api/materiales/tipos', { user: 'jefe' })).j.tipos.find(x => x.clave === 'herramienta');
  assert.equal((await req('PUT', '/api/materiales/' + nueva.id, { user: 'jefe', body: { tipoId: herr.id, controlaStock: false } })).j.ok, true);
  assert.equal((await mat('NUEVA-REF')).tipo_manual, true);
  // un tipo de GemiCar solo en un tipo general
  assert.equal((await req('POST', '/api/materiales/tipos', { user: 'jefe', body: { nombre: 'Repetido', codigos: 'RE' } })).code, 409);
  r = await req('GET', '/api/materiales/tarifas?q=disco', { user: 'jefe' });
  assert.equal(r.j.articulos.length, 1);
  r = await req('POST', '/api/materiales/tarifas/' + r.j.articulos[0].id + '/catalogo', { user: 'jefe' });
  assert.equal(r.j.ok, true); assert.equal((await mat('MAT-TAR2')).creado_por, 'tarifa');
  r = await req('POST', '/api/materiales', { user: 'jefe', body: { codigo: 'mano-1', descripcion: 'kit especial', pvp: '9,5' } });
  assert.equal(r.j.ok, true);
  assert.equal((await req('POST', '/api/materiales', { user: 'jefe', body: { codigo: 'MANO-1', descripcion: 'x' } })).code, 409);
  // reclasificar no toca el tipo elegido a mano
  assert.equal((await req('POST', '/api/materiales/reclasificar', { user: 'jefe', body: {} })).j.ok, true);
  assert.equal((await mat('NUEVA-REF')).clave, 'herramienta');
  r = await req('GET', '/api/materiales/compras', { user: 'jefe' });
  assert.equal(r.j.ok, true); assert.ok(r.j.tipos.find(x => x.nombre === 'Gasto general').importe >= 500);
  r = await req('GET', '/api/materiales/buscar?q=pastillas', { user: 'jefe' });
  assert.ok(r.j.catalogo.some(m => m.codigo === 'MAT-TAR1'));
  // la importación de nuevo no duplica y respeta el catálogo
  r = await env('articulos', COLS.join(';') + '\n' + art({ idArticulo: 9003, CodigoArticulo: 'MAT-TAR1', Descripcion: 'PASTILLAS FRENO DEL.', TipoArticulo: 'RE', Marca: 'FERODO', PVP: 61, Iva: 21, Catalogo: 0 }));
  assert.equal(r.j.actualizados, 1); assert.equal(Number((await mat('MAT-TAR1')).pvp_cent), 6100);
});

test('materiales: stock calculado (recuento, compras, ventas, ajustes) e indicadores de precios', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const hoy = new Date().toISOString().slice(0, 10), ayer = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const ace = await one("SELECT id FROM materiales WHERE tenant_id=$1 AND codigo='MAT-ACE1'", [t]);
  const st = async () => (await req('GET', '/api/materiales/' + ace.id + '/stock', { user: 'jefe' })).j.stock;
  let s = await st();
  assert.equal(s.fuente, 'gemicar'); assert.equal(s.stock, 3);
  assert.equal((await req('POST', '/api/materiales/' + ace.id + '/ajuste', { user: 'jefe', body: { cantidad: -1, motivo: 'rotura' } })).code, 409, 'sin recuento no hay ajustes');
  assert.equal((await req('POST', '/api/materiales/recuentos', { user: 'meca', body: { lineas: [{ id: ace.id, cantidad: 1 }] } })).code, 403);
  let r = await req('POST', '/api/materiales/recuentos', { user: 'jefe', body: { fecha: ayer, lineas: [{ id: ace.id, cantidad: '10' }] } });
  assert.equal(r.j.ok, true); assert.equal(r.j.diferencias, 1);
  s = await st();
  assert.equal(s.fuente, 'app'); assert.equal(s.stock, 12, 'recuento 10 + 2 comprados hoy');
  // venta en una OT de hoy: por debajo del coste (18 €)
  await env('ots', 'idOT;Serie;NumOrden;idCliente;idVehiculo;Km;FechaEntrada;Estado;idSituacionesOt\n7201;A;262201;;;1000;' + hoy + ' 09:00:00;0;8');
  await env('ot_lineas', 'idLinea;idOT;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;TipoArticulo;IvaAlbaran\n7211;7201;MAT-ACE1;ACEITE;1;10;0;21;RE;21');
  s = await st();
  assert.equal(s.stock, 11);
  assert.equal((await req('POST', '/api/materiales/' + ace.id + '/ajuste', { user: 'jefe', body: { cantidad: '-1', motivo: 'rotura' } })).j.ok, true);
  assert.equal((await st()).stock, 10);
  const aj = await one("SELECT id FROM material_stock_mov WHERE material_id=$1 AND tipo='ajuste'", [ace.id]);
  assert.equal((await req('POST', '/api/materiales/stock/mov/' + aj.id + '/anular', { user: 'jefe', body: { motivo: 'era otro' } })).j.ok, true);
  assert.equal((await st()).stock, 11);
  assert.equal((await req('PUT', '/api/materiales/' + ace.id, { user: 'jefe', body: { minimo: '20' } })).j.ok, true);
  r = await req('GET', '/api/materiales/stock?filtro=reponer', { user: 'jefe' });
  assert.ok(r.j.materiales.some(x => x.codigo === 'MAT-ACE1')); assert.ok(r.j.valor > 0);
  r = await req('GET', '/api/materiales/stock', { user: 'ofi' });
  assert.ok(r.j.valor == null, 'oficina no ve el valor');
  // indicadores (solo administración)
  assert.equal((await req('GET', '/api/materiales/indicadores', { user: 'meca' })).code, 403);
  r = await req('GET', '/api/materiales/indicadores', { user: 'jefe' });
  assert.equal(r.j.ok, true);
  assert.ok(r.j.bajoCoste.some(x => x.codigo === 'MAT-ACE1'), 'vendido a 10 y cuesta 18');
  // listados en Datos
  r = await req('GET', '/api/datos/material_stock?q=MAT-ACE1', { user: 'jefe' });
  assert.equal(r.j.ok, true); assert.equal(Number(r.j.filas[0].stock), 11);
});

test('materiales: presupuesto rápido con catálogo y tarifas, diagnosis, totales y PDF para GemiCar', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  await env('articulos', 'idArticulo;CodigoArticulo;Descripcion;TipoArticulo;Marca;PVP;Iva;Catalogo\n9101;MAT-TAR3;BOMBA DE AGUA;RE;SKF;95,5;21;0');
  let r = await req('GET', '/api/materiales/buscar?q=bomba de agua', { user: 'jefe' });
  const tar = r.j.tarifas.find(x => x.codigo === 'MAT-TAR3');
  assert.ok(tar, 'sale en tarifas');
  r = await req('GET', '/api/materiales/presupuestos/ots?q=262201', { user: 'jefe' });
  const o = r.j.ots[0]; assert.ok(o);
  const lineas = [
    { tipo: 'mo', desc: 'diagnosis', uds: 1, precio: 62.8, dto: 10 },
    { tipo: 'material', ref: 'MAT-TAR3', desc: 'Bomba de agua', uds: 1, precio: 95.5, dto: 0, tarifa_id: tar.id },
    { tipo: 'mo', desc: 'sustitución bomba de agua', uds: 1.5, precio: 62.8, dto: 10 }
  ];
  assert.equal((await req('POST', '/api/materiales/presupuestos', { user: 'meca', body: { lineas } })).code, 403);
  r = await req('POST', '/api/materiales/presupuestos', { user: 'jefe', body: { otId: o.id, titulo: 'Bomba de agua', lineas } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const id = r.j.id;
  r = await req('GET', '/api/materiales/presupuestos/' + id, { user: 'jefe' });
  const p = r.j.presupuesto;
  assert.equal(p.ot, '262201'); assert.equal(p.lineas[1].desc, 'BOMBA DE AGUA'); assert.equal(p.lineas[2].desc, 'SUSTITUCION BOMBA DE AGUA', 'mayúsculas sin acentos');
  assert.ok(p.lineas[1].material_id, 'la pieza de tarifa pasa al catálogo');
  assert.equal((await one("SELECT creado_por FROM materiales WHERE tenant_id=$1 AND codigo='MAT-TAR3'", [t])).creado_por, 'tarifa');
  // 62,8×0,9 = 56,52 + 95,5 + 1,5×62,8×0,9 = 84,78 → 236,80
  assert.equal(p.totales.base, 236.8); assert.equal(p.totales.total, 286.53);
  // administración puede quitar la diagnosis
  r = await req('PUT', '/api/materiales/presupuestos/' + id, { user: 'jefe', body: { otId: o.id, titulo: 'Bomba de agua', lineas: p.lineas.slice(1) } });
  assert.equal(r.j.ok, true);
  // presupuesto para el cliente con el diseño del taller: queda en el archivo con su número PRE A-
  // sin fecha prevista de entrega no sale el PDF (obligatoria); con ella, sí
  r = await req('GET', '/api/materiales/presupuestos/' + id + '/pdf?imprimir=1', { user: 'jefe' });
  assert.equal(r.code, 400); assert.match(r.j.error, /fecha prevista/);
  r = await req('PUT', '/api/materiales/presupuestos/' + id, { user: 'jefe', body: { otId: o.id, titulo: 'Bomba de agua', lineas: p.lineas.slice(1), fechaPrevista: '2026-12-04' } });
  assert.equal(r.j.ok, true);
  assert.equal((await req('GET', '/api/materiales/presupuestos/' + id, { user: 'jefe' })).j.presupuesto.fechaPrevista, '2026-12-04');
  r = await req('GET', '/api/materiales/presupuestos/' + id + '/pdf?imprimir=1', { user: 'jefe' });
  assert.equal(r.code, 200, r.body.slice(0, 200)); assert.match(r.r.headers['content-type'], /pdf/);
  const dpre = await one('SELECT * FROM documentos WHERE id=$1', [Number(r.r.headers['x-documento-id'])]);
  assert.equal(dpre.tipo, 'pre'); assert.match(dpre.numero, /^PRE A-\d{6}$/);
  assert.equal((await req('GET', '/api/materiales/presupuestos/' + id + '/pdf', { user: 'jefe' })).r.headers['x-documento-id'], String(dpre.id), 'sin cambios: el mismo documento');
  assert.equal((await req('GET', '/api/materiales/presupuestos/' + id + '/pdf', { user: 'meca' })).code, 403);
  // el cliente lo acepta firmando en la pantalla: queda la firma con su evidencia y el PDF sale en una versión nueva, firmada
  const firmaPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  assert.equal((await req('POST', '/api/materiales/presupuestos/' + id + '/respuesta', { user: 'jefe', body: { respuesta: 'aceptado', firma: firmaPng } })).code, 400, 'falta quien firma');
  r = await req('POST', '/api/materiales/presupuestos/' + id + '/respuesta', { user: 'jefe', body: { respuesta: 'aceptado', firma: firmaPng, firmante: 'ANA CLIENTA', acepto: true } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const resp = (await req('GET', '/api/materiales/presupuestos/' + id, { user: 'jefe' })).j.presupuesto.respuesta;
  assert.equal(resp.firmada, true); assert.equal(resp.firmante, 'ANA CLIENTA');
  assert.match((await one('SELECT respuesta_evidencia FROM presupuestos_rapidos WHERE id=$1', [id])).respuesta_evidencia.firma_sha256, /^[0-9a-f]{64}$/);
  r = await req('GET', '/api/materiales/presupuestos/' + id + '/pdf', { user: 'jefe' });
  const dfir = await one('SELECT * FROM documentos WHERE id=$1', [Number(r.r.headers['x-documento-id'])]);
  assert.equal(dfir.firmado, true); assert.ok(dfir.version > dpre.version, 'versión nueva con la firma');
  r = await req('GET', '/api/materiales/presupuestos/' + id + '/gt.pdf', { user: 'jefe' });
  const { hayPlantilla } = await import('../server/modules/materiales/gt.js');
  if (hayPlantilla()) { assert.equal(r.code, 200); assert.ok(r.r.rawPayload.slice(0, 4).toString() === '%PDF'); }
  else assert.equal(r.code, 503);
  assert.equal((await req('POST', '/api/materiales/presupuestos/' + id + '/estado', { user: 'jefe', body: { estado: 'anulado' } })).code, 400, 'motivo obligatorio');
  assert.equal((await req('POST', '/api/materiales/presupuestos/' + id + '/estado', { user: 'jefe', body: { estado: 'pasado' } })).j.ok, true);
  r = await req('GET', '/api/materiales/presupuestos?q=bomba', { user: 'jefe' });
  assert.equal(r.j.presupuestos[0].estado, 'pasado');
});

test('bloquear días de la agenda: cerrar, menos plazas, volver a normal, n8n y aislamiento', async () => {
  const { diaLocal } = await import('../server/horario.js');
  let r = await req('GET', '/api/citas/bloqueos?dias=10', { user: 'jefe' });
  assert.equal(r.j.ok, true); assert.equal(r.j.dias.length, 10);
  const d1 = r.j.dias[1].dia, d2 = r.j.dias[2].dia;
  assert.equal((await req('PUT', '/api/citas/bloqueos/' + d1, { user: 'meca', body: { plazas: 0 } })).code, 403);
  assert.equal((await req('PUT', '/api/citas/bloqueos/2020-01-01', { user: 'jefe', body: { plazas: 0 } })).code, 400, 'día pasado');
  assert.equal((await req('PUT', '/api/citas/bloqueos/' + d1, { user: 'jefe', body: { plazas: -1 } })).code, 400);
  assert.equal((await req('PUT', '/api/citas/bloqueos/' + d1, { user: 'jefe', body: { plazas: 0, motivo: 'Trabajo acumulado' } })).j.ok, true);
  assert.equal((await req('PUT', '/api/citas/bloqueos/' + d2, { user: 'jefe', body: { plazas: 2 } })).j.ok, true);
  r = await req('GET', '/api/citas/bloqueos?dias=10', { user: 'jefe' });
  assert.equal(r.j.dias.find(x => x.dia === d1).bloqueo.plazas, 0); assert.equal(r.j.dias.find(x => x.dia === d2).bloqueo.plazas, 2);
  // n8n: con la clave del taller; el otro taller no ve nada
  r = await req('GET', '/api/ingest/citas/bloqueos', { key: KEY });
  assert.deepEqual(r.j.bloqueos.map(b => [b.fecha, b.plazas, b.cerrado]).sort(), [[d1, 0, true], [d2, 2, false]].sort());
  assert.equal((await req('GET', '/api/ingest/citas/bloqueos', { key: KEY2 })).j.bloqueos.length, 0);
  assert.equal((await req('GET', '/api/ingest/citas/bloqueos')).code, 401);
  // la semana de Citas lo enseña
  r = await req('GET', '/api/citas?desde=' + d1, { user: 'jefe' });
  const dia = r.j.dias.find(x => x.dia === d1);
  if (dia) { assert.equal(dia.bloqueo.plazas, 0); assert.equal(dia.plazas, 0); }
  // volver a normal
  assert.equal((await req('PUT', '/api/citas/bloqueos/' + d1, { user: 'jefe', body: { plazas: null } })).j.ok, true);
  assert.equal((await req('GET', '/api/ingest/citas/bloqueos', { key: KEY })).j.bloqueos.length, 1);
  assert.ok((await one("SELECT count(*)::int n FROM auditoria WHERE accion='agenda_bloqueo'")).n >= 3);
  assert.ok(diaLocal(new Date()) <= d1);
});

test('historial del coche por matrícula (desde los avisos de revisión): permisos y coche que no está', async () => {
  assert.equal((await req('GET', '/api/vehiculos/historial', { user: 'jefe' })).code, 400);
  assert.equal((await req('GET', '/api/vehiculos/historial?mat=0000ZZZ', { user: 'jefe' })).j.encontrado, false);
  assert.equal((await req('GET', '/api/vehiculos/historial?mat=0000ZZZ', { user: 'otro', host: 'b.test' })).j.encontrado, false, 'otro taller');
  const v = await one("SELECT v.matricula FROM vehiculos v JOIN tenants t ON t.id=v.tenant_id WHERE t.slug='a' LIMIT 1");
  if (v) { const r = await req('GET', '/api/vehiculos/historial?mat=' + encodeURIComponent(v.matricula), { user: 'jefe' }); assert.equal(r.j.encontrado, true); assert.ok(Array.isArray(r.j.visitas)); }
});

test('km de entrada y de salida: prueba en carretera con los km de la OT, salida por prueba, notas y entrega', async () => {
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [{ idOT: '3101', NumOT: '263101', idSituacion: '8', Estado: '0', Matricula: '3101KMS', Marca: 'SEAT', Modelo: 'LEON' }] } });
  await req('POST', '/api/ingest/datasets/ots_detalle', { key: KEY, body: { filas: [{ idOT: '3101', Km: '100000' }] } });
  let r = await req('GET', '/api/taller/3101/calidad', { user: 'meca' });
  assert.equal(r.j.auto.kmEntrada, 100000, 'los km de entrada salen de la OT');
  const puntos = r.j.puntos;
  r = await req('POST', '/api/taller/3101/terminado', { user: 'meca', body: { calidad: { puntos, kmSalida: '100000', kmLlegada: '99990', lavado: true } } });
  assert.equal(r.code, 400); assert.match(r.j.error, /salida no pueden ser menos/);
  r = await req('POST', '/api/taller/3101/terminado', { user: 'meca', body: { calidad: { puntos, kmSalida: '100000', kmLlegada: '100012', lavado: true } } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  let o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === '3101');
  assert.equal(o.kmEntrada, 100000); assert.equal(o.kmSalida, 100012); assert.equal(o.kmSalidaFuente, 'prueba en carretera');
  // una nota con un kilometraje mayor manda; la de garantía o uno absurdo no cuentan
  await req('POST', '/api/taller/3101/nota', { user: 'meca', body: { texto: 'Vuelta de la grúa, 100.050 km' } });
  await req('POST', '/api/taller/3101/nota', { user: 'meca', body: { texto: 'Garantía hasta 102.000 km' } });
  await req('POST', '/api/taller/3101/nota', { user: 'meca', body: { texto: 'Ojo: 900000 km en el cuadro antiguo' } });
  o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === '3101');
  assert.equal(o.kmSalida, 100050); assert.equal(o.kmSalidaFuente, 'nota de la OT');
  r = await req('GET', '/api/taller/3101/entrega', { user: 'jefe' });
  assert.equal(r.j.propuesta.km, 100050); assert.equal(r.j.propuesta.kmFuente, 'nota de la OT');
});

test('recordatorios de fichar: trabajo sin fichar (repite con límite), salida, pausa larga y ajustes', async () => {
  const t = await one("SELECT * FROM tenants WHERE slug='a'");
  await req('POST', '/api/jornada/config', { user: 'jefe', body: { activo: true } });
  await usuario(t, 'recmeca', 'mecanico');
  await login('recmeca');
  const uid = (await one("SELECT id FROM users WHERE usuario='recmeca'")).id;
  const todo = { 1: ['00:00', '23:00'], 2: ['00:00', '23:00'], 3: ['00:00', '23:00'], 4: ['00:00', '23:00'], 5: ['00:00', '23:00'], 6: ['00:00', '23:00'], 7: ['00:00', '23:00'] };
  assert.equal((await req('POST', '/api/jornada/calendario', { user: 'jefe', body: { user_id: uid, desde: '2026-01-01', horario: { semanas: [todo] } } })).j.ok, true);
  // ajustes: solo con jornada.config
  assert.equal((await req('PUT', '/api/ajustes/form/recordatorios', { user: 'meca', body: { valores: { trabajoMin: 20 } } })).code, 403);
  assert.equal((await req('PUT', '/api/ajustes/form/recordatorios', { user: 'jefe', body: { valores: { trabajoMin: 2 } } })).code, 400, 'mínimo 5');
  assert.equal((await req('PUT', '/api/ajustes/form/recordatorios', { user: 'jefe', body: { valores: { trabajoMin: 15, trabajoRepetir: 30, trabajoMax: 2 } } })).j.ok, true);
  const J = await import('../server/modules/jornada/routes.js');
  const { horaLocal, diaLocal } = await import('../server/horario.js');
  const hoy = diaLocal(new Date());
  const ahora = Date.now();
  if (ahora > horaLocal(hoy, '21:00').getTime()) return; // el turno de prueba acaba a las 23:00
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'recmeca', body: { tipo: 'entrada' } })).j.ok, true);
  const env = async tipo => (await one('SELECT n FROM recordatorios_enviados WHERE user_id=$1 AND dia=$2 AND tipo=$3', [uid, hoy, tipo]) || { n: 0 }).n;
  await J.recordarFichar(new Date(ahora + 5 * 60000));
  assert.equal(await env('trabajo'), 0, 'aún no han pasado 15 min');
  await J.recordarFichar(new Date(ahora + 20 * 60000));
  assert.equal(await env('trabajo'), 1);
  await J.recordarFichar(new Date(ahora + 25 * 60000));
  assert.equal(await env('trabajo'), 1, 'no repite antes de 30 min');
  await q("UPDATE recordatorios_enviados SET ultimo=now() - interval '31 minutes' WHERE user_id=$1", [uid]);
  await J.recordarFichar(new Date(ahora + 60 * 60000));
  assert.equal(await env('trabajo'), 2);
  await q("UPDATE recordatorios_enviados SET ultimo=now() - interval '31 minutes' WHERE user_id=$1", [uid]);
  await J.recordarFichar(new Date(ahora + 100 * 60000));
  assert.equal(await env('trabajo'), 2, 'como mucho 2 al día');
  // salida: sigue dentro 15 min después de las 23:00
  await J.recordarFichar(new Date(horaLocal(hoy, '23:20')));
  assert.equal(await env('salida'), 1);
  await J.recordarFichar(new Date(horaLocal(hoy, '23:30')));
  assert.equal(await env('salida'), 1, 'una vez');
  // pausa larga: una vez por pausa
  assert.equal((await req('POST', '/api/jornada/marcar', { user: 'recmeca', body: { tipo: 'inicio_pausa' } })).j.ok, true);
  await J.recordarFichar(new Date(Date.now() + 50 * 60000));
  await J.recordarFichar(new Date(Date.now() + 55 * 60000));
  assert.equal((await one("SELECT count(*)::int n FROM recordatorios_enviados WHERE user_id=$1 AND tipo LIKE 'pausa:%'", [uid])).n, 1);
  // apagado: no se envía nada
  await req('PUT', '/api/ajustes/form/recordatorios', { user: 'jefe', body: { valores: { entrada: false, salida: false, pausa: false, trabajo: false } } });
  await q('DELETE FROM recordatorios_enviados WHERE user_id=$1', [uid]);
  assert.equal(await J.recordarFichar(new Date(Date.now() + 120 * 60000)), 0);
  await req('PUT', '/api/ajustes/form/recordatorios', { user: 'jefe', body: { restablecer: ['entrada', 'salida', 'pausa', 'trabajo', 'trabajoMin', 'trabajoRepetir', 'trabajoMax'] } });
  await req('POST', '/api/jornada/marcar', { user: 'recmeca', body: { tipo: 'fin_pausa' } });
  await req('POST', '/api/jornada/marcar', { user: 'recmeca', body: { tipo: 'salida' } });
});

test('notificaciones de la app «Reyman» en iPhone: token del dispositivo, clave APNs solo del taller principal y baja al salir', async () => {
  // sin clave APNs configurada, /api/yo dice que no hay notificaciones nativas
  assert.equal((await req('GET', '/api/yo', { user: 'jefe' })).j.pushNativo, false);
  assert.equal((await req('POST', '/api/push/nativo', { user: 'meca', body: { token: 'no-vale', plataforma: 'ios' } })).code, 400);
  const tk = 'a'.repeat(64);
  assert.equal((await req('POST', '/api/push/nativo', { user: 'meca', body: { token: tk, plataforma: 'ios' } })).j.ok, true);
  assert.equal((await req('POST', '/api/push/nativo', { user: 'meca', body: { token: tk, plataforma: 'ios' } })).j.ok, true, 'el mismo token no se duplica');
  assert.equal((await one('SELECT count(*)::int n FROM push_nativo WHERE token=$1', [tk])).n, 1);
  // la clave APNs: solo administración del taller principal («a» no es el principal en las pruebas)
  const { config } = await import('../server/config.js');
  const antes = config.defaultTenant;
  assert.equal((await req('GET', '/api/ajustes/push-apns', { user: 'jefe' })).code, 403);
  config.defaultTenant = 'a';
  try {
    assert.equal((await req('GET', '/api/ajustes/push-apns', { user: 'meca' })).code, 403);
    let r = await req('GET', '/api/ajustes/push-apns', { user: 'jefe' });
    assert.equal(r.j.configurada, false); assert.equal(r.j.dispositivos, 1);
    assert.equal((await req('PUT', '/api/ajustes/push-apns', { user: 'jefe', body: { key_id: 'ABC', team_id: 'TEAM123456', p8: 'x' } })).code, 400);
    assert.equal((await req('PUT', '/api/ajustes/push-apns', { user: 'jefe', body: { key_id: 'ABCDE12345', team_id: 'TEAM123456', p8: 'no es una clave' } })).code, 400);
    const p8 = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    r = await req('PUT', '/api/ajustes/push-apns', { user: 'jefe', body: { key_id: 'abcde12345', team_id: 'TEAM123456', p8 } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    r = await req('GET', '/api/ajustes/push-apns', { user: 'jefe' });
    assert.equal(r.j.configurada, true); assert.equal(r.j.key_id, 'ABCDE12345'); assert.equal(r.j.p8, undefined, 'la clave no se vuelve a enseñar');
    assert.equal((await req('GET', '/api/yo', { user: 'jefe' })).j.pushNativo, true);
    // cambiar el Key ID sin volver a subir el archivo
    assert.equal((await req('PUT', '/api/ajustes/push-apns', { user: 'jefe', body: { key_id: 'ZZZZZ12345', team_id: 'TEAM123456' } })).j.ok, true);
    assert.equal((await one('SELECT key_id FROM push_apns')).key_id, 'ZZZZZ12345');
    assert.ok((await req('GET', '/api/ajustes', { user: 'jefe' })).j.grupos.some(g => g.secciones.some(s => s.id === 'push_apns')));
  } finally {
    config.defaultTenant = antes;
    await q('DELETE FROM push_apns');
    (await import('../server/push-apns.js')).limpiarCacheApns();
  }
  assert.ok(!(await req('GET', '/api/ajustes', { user: 'jefe' })).j.grupos.some(g => g.secciones.some(s => s.id === 'push_apns')), 'los demás talleres no ven la clave');
  // al salir, el iPhone deja de recibir los avisos de esa persona (aquí con una sesión aparte para no cerrar la de las pruebas)
  const u = await one("SELECT id FROM users WHERE usuario='meca'");
  const { crearSesion } = await import('../server/auth.js');
  const s = await crearSesion(u.id, 'pruebas', false);
  await app.inject({ method: 'POST', url: '/api/salir', payload: { tokenNativo: tk }, headers: { host: 'a.test', cookie: 'rey_sesion=' + s.token } });
  assert.equal((await one('SELECT count(*)::int n FROM push_nativo WHERE token=$1', [tk])).n, 0);
});

test('situación de la OT desde la app: permisos, cola para OFICINA2, bloqueo, resultado, aviso de terminado y aislamiento', async () => {
  // la sesión de «ofi» ya se cerró en pruebas anteriores: una persona de oficina nueva (sus llamadas van como «ofi»)
  await usuario(await one("SELECT * FROM tenants WHERE slug='a'"), 'ofi2', 'oficina');
  await login('ofi2'); cookies.ofi = cookies.ofi2;
  await req('POST', '/api/ingest/datasets/situaciones_ot.csv', { key: KEY, ct: 'text/csv', body: 'id;Nombre;Color;Abiertas\n3;REPARACION;#FF0000;1\n4;03 CITA CONFIRMADA;#008080;1\n5;PARADO;#999999;0\n8;053 EN REP MECA;#00FF00;1\n16;TERMINADO;#0000FF;0' });
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '2003', NumOT: '262003', idSituacion: '4', Estado: '0', Matricula: '2003AAA', Marca: 'SEAT', Modelo: 'LEON' },
    { idOT: '2004', NumOT: '262004', idSituacion: '4', Estado: '0', Matricula: '2004BBB' }] } });
  // apagado mientras no haya situaciones marcadas en Ajustes
  let r = await req('POST', '/api/taller/2003/situacion', { user: 'ofi', body: { hasta: '8' } });
  assert.equal(r.code, 400);
  assert.equal((await req('GET', '/api/taller', { user: 'ofi' })).j.permisos.situacion, false);
  // Ajustes: solo situaciones que existen
  assert.equal((await req('PUT', '/api/ajustes/form/situacion_app', { user: 'jefe', body: { valores: { situacionesApp: ['999'] } } })).code, 400);
  r = await req('PUT', '/api/ajustes/form/situacion_app', { user: 'jefe', body: { valores: { situacionesApp: ['3', '8', '16'], situacionTerminado: '16' } } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  r = await req('GET', '/api/ajustes/form/situacion_app', { user: 'jefe' });
  assert.equal(r.j.form.campos[0].opciones.length, 5);
  // los mecánicos no cambian la situación
  assert.equal((await req('POST', '/api/taller/2003/situacion', { user: 'meca', body: { hasta: '8' } })).code, 403);
  r = await req('GET', '/api/taller/2003/situacion', { user: 'ofi' });
  assert.equal(r.j.puede, true); assert.equal(r.j.actual.id, '4');
  assert.equal(r.j.opciones.find(x => x.id === '8').mecanico, 'MECA', 'la situación 8 es la del mecánico');
  assert.equal(r.j.opciones.find(x => x.id === '16').terminado, true);
  // fuera de la lista permitida
  assert.equal((await req('POST', '/api/taller/2003/situacion', { user: 'ofi', body: { hasta: '5' } })).code, 400);
  r = await req('POST', '/api/taller/2003/situacion', { user: 'ofi', body: { hasta: '3', origen: 'recepcion' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  // otra petición para la misma OT anula la anterior
  r = await req('POST', '/api/taller/2003/situacion', { user: 'ofi', body: { hasta: '8', origen: 'recepcion' } });
  const id = r.j.id;
  assert.equal((await all("SELECT estado FROM gemicar_situaciones WHERE ot_ref='2003' ORDER BY id")).map(x => x.estado).join(','), 'anulada,pendiente');
  // OFICINA2: sin clave no; el otro taller no ve nada
  assert.equal((await req('GET', '/api/ingest/gemicar/situaciones/pendientes')).code, 401);
  assert.equal((await req('GET', '/api/ingest/gemicar/situaciones/pendientes', { key: KEY2 })).j.pendientes.length, 0);
  assert.equal((await req('POST', '/api/ingest/gemicar/situaciones/' + id + '/resultado', { key: KEY2, body: { resultado: 'hecho' } })).code, 404);
  r = await req('GET', '/api/ingest/gemicar/situaciones/pendientes', { key: KEY });
  assert.deepEqual(r.j.pendientes, [{ id, idOT: '2003', desde: '4', hasta: '8' }]);
  // abierta en GemiCar: sigue pendiente; a los 15 min, aviso
  assert.equal((await req('POST', '/api/ingest/gemicar/situaciones/' + id + '/resultado', { key: KEY, body: { resultado: 'raro' } })).code, 400);
  r = await req('POST', '/api/ingest/gemicar/situaciones/' + id + '/resultado', { key: KEY, body: { resultado: 'bloqueada', situacion_actual: '4', bd: 'GemiCar2' } });
  assert.equal(r.j.estado, 'bloqueada');
  assert.equal((await req('GET', '/api/ingest/gemicar/situaciones/pendientes', { key: KEY })).j.pendientes.length, 1, 'la bloqueada se sigue reintentando');
  assert.equal((await all("SELECT id FROM avisos WHERE ref=$1", ['sit:' + id])).length, 0);
  await q("UPDATE gemicar_situaciones SET creado_en=now() - interval '16 minutes' WHERE id=$1", [id]);
  await req('POST', '/api/ingest/gemicar/situaciones/' + id + '/resultado', { key: KEY, body: { resultado: 'bloqueada', situacion_actual: '4', bd: 'GemiCar2' } });
  await req('POST', '/api/ingest/gemicar/situaciones/' + id + '/resultado', { key: KEY, body: { resultado: 'bloqueada', situacion_actual: '4', bd: 'GemiCar2' } });
  const avB = await all("SELECT titulo FROM avisos WHERE ref=$1", ['sit:' + id]);
  assert.equal(avB.length, 1, 'un solo aviso de bloqueo'); assert.match(avB[0].titulo, /abierta en GemiCar/);
  // aplicada: la app la ve al momento y queda en el historial con quién la pidió
  r = await req('POST', '/api/ingest/gemicar/situaciones/' + id + '/resultado', { key: KEY, body: { resultado: 'hecho', situacion_actual: '8', bd: 'GemiCar2' } });
  assert.equal(r.j.estado, 'hecho');
  const ot = (await req('GET', '/api/taller', { user: 'ofi' })).j.ots.find(o => o.id === '2003');
  assert.equal(ot.sit, '8'); assert.equal(ot.sitPeticion.estado, 'hecho');
  const g = await one("SELECT intentos, bd FROM gemicar_situaciones WHERE id=$1", [id]);
  assert.equal(g.intentos, 4); assert.equal(g.bd, 'GemiCar2');
  r = await req('GET', '/api/taller/2003/historial', { user: 'ofi' });
  assert.ok(JSON.stringify(r.j).includes('OFI2 (desde la app)'), JSON.stringify(r.j).slice(0, 300));
  // la siguiente lista de OT abiertas con la misma situación no lo apunta otra vez
  const nLog = (await one("SELECT count(*)::int n FROM ot_situaciones_log WHERE ot_id='2003'")).n;
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '2003', NumOT: '262003', idSituacion: '8', Estado: '0', Matricula: '2003AAA' }, { idOT: '2004', NumOT: '262004', idSituacion: '4', Estado: '0', Matricula: '2004BBB' }] } });
  assert.equal((await one("SELECT count(*)::int n FROM ot_situaciones_log WHERE ot_id='2003'")).n, nLog);
  // ya en esa situación
  assert.equal((await req('POST', '/api/taller/2003/situacion', { user: 'ofi', body: { hasta: '8' } })).code, 409);
  // resultado final con fallo: aviso a quien lo pidió
  r = await req('POST', '/api/taller/2004/situacion', { user: 'ofi', body: { hasta: '3' } });
  await req('POST', '/api/ingest/gemicar/situaciones/' + r.j.id + '/resultado', { key: KEY, body: { resultado: 'cambiada', situacion_actual: '5', detalle: 'situación distinta' } });
  assert.match((await one("SELECT titulo FROM avisos WHERE ref=$1", ['sit:' + r.j.id])).titulo, /No se cambió/);
  assert.equal((await req('POST', '/api/ingest/gemicar/situaciones/' + r.j.id + '/resultado', { key: KEY, body: { resultado: 'bloqueada' } })).j.ignorada, true, 'una ya resuelta no vuelve a la cola');
  // anular
  r = await req('POST', '/api/taller/2004/situacion', { user: 'ofi', body: { hasta: '16' } });
  assert.equal((await req('POST', '/api/taller/situacion/' + r.j.id + '/anular', { user: 'ofi' })).j.ok, true);
  assert.equal((await req('POST', '/api/taller/situacion/' + r.j.id + '/anular', { user: 'ofi' })).code, 409);
  // aviso de terminado: botón «Pasar a terminado en GemiCar» → petición a la situación de terminado
  await req('POST', '/api/taller/2004/calidad/exigir', { user: 'jefe', body: { exigir: false } });
  await req('POST', '/api/taller/2004/terminado', { user: 'meca', body: {} });
  const av = await one("SELECT id, acciones FROM avisos WHERE ref='term:2004'");
  assert.equal(av.acciones[0].d, 'sit:2004');
  r = await req('POST', '/api/avisos/' + av.id + '/accion', { user: 'ofi', body: { d: 'sit:2004' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const pt = await one("SELECT hasta, origen, estado FROM gemicar_situaciones WHERE ot_ref='2004' ORDER BY id DESC LIMIT 1");
  assert.deepEqual(pt, { hasta: '16', origen: 'aviso_terminado', estado: 'pendiente' });
  assert.equal((await one('SELECT estado FROM avisos WHERE id=$1', [av.id])).estado, 'hecho');
  // prueba con la empresa de prueba (GemiCar2): OT que no está en la app, solo administración, no toca la app
  assert.equal((await req('POST', '/api/taller/situacion/prueba', { user: 'ofi', body: { idOT: '2003', hasta: '3' } })).code, 403);
  r = await req('POST', '/api/taller/situacion/prueba', { user: 'jefe', body: { idOT: '99003', desde: '4', hasta: '3' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.ok((await req('GET', '/api/ingest/gemicar/situaciones/pendientes', { key: KEY })).j.pendientes.some(x => x.idOT === '99003'));
  assert.equal((await req('POST', '/api/ingest/gemicar/situaciones/' + r.j.id + '/resultado', { key: KEY, body: { resultado: 'hecho', situacion_actual: 3, bd: 'GemiCar2' } })).j.estado, 'hecho');
  const pr = (await req('GET', '/api/taller/situacion/pruebas', { user: 'jefe' })).j.pruebas[0];
  assert.equal(pr.estado, 'hecho'); assert.equal(pr.situacion_gemicar, '3'); assert.equal(pr.bd, 'GemiCar2');
  // historial (auditoría) y Datos
  assert.ok((await one("SELECT count(*)::int n FROM auditoria WHERE accion='ot_situacion_pedir'")).n >= 4);
  assert.ok((await one("SELECT count(*)::int n FROM auditoria WHERE accion='ot_situacion_resultado'")).n >= 2);
  r = await req('GET', '/api/datos/gemicar_situaciones', { user: 'ofi' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.ok(r.j.filas.length >= 4);
  assert.notEqual((await req('GET', '/api/datos/gemicar_situaciones', { user: 'meca' })).code, 200, 'los mecánicos no lo ven');
});

test('albarán a GemiCar desde la app: propuesta, cálculo, cola de OFICINA2, resultado, avisos y Datos', async () => {
  const t = await one("SELECT * FROM tenants WHERE slug='a'");
  await usuario(t, 'ofialb', 'oficina'); await login('ofialb');
  // ficha de la app: cliente con NIF, coche, OT de GemiCar 9001 con sus líneas hechas en la app
  const cli = await one(`INSERT INTO clientes(tenant_id, codigo, nombre, nif, nif_tipo, nif_estado, direccion, cp, poblacion, provincia, movil, email)
    VALUES ($1,'T9001','Cliente Prueba','12345678Z','dni','ok','C/ Mayor 1','28500','Arganda del Rey','Madrid','+34600111222','') RETURNING id`, [t.id]);
  const veh = await one(`INSERT INTO vehiculos(tenant_id, matricula, bastidor, modelo, fecha_matriculacion, datos_extra) VALUES ($1,'9001ALB','VSSZZZ6JZ9R000001','IBIZA','2015-03-02','{"color":"ROJO"}') RETURNING id`, [t.id]);
  await q(`INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde) VALUES ($1,$2,$3,'titular','2020-01-01')`, [t.id, veh.id, cli.id]);
  const ot = await one(`INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, km, entrada, origen, origen_id) VALUES ($1,'A',269001,$2,$3,123456,now(),'gemicar','9001') RETURNING id`, [t.id, cli.id, veh.id]);
  for (const [tipo, ref, desc, uds, cent, dto, o] of [['mano_obra', '', 'Sustituir pastillas', 1.7, 5650, 10, 1], ['material', 'ACT01', 'Pastillas freno', 4, 1235, 10, 2], ['material', 'act002', 'Líquido frenos', 1, 1999, 0, 3]])
    await q(`INSERT INTO ot_lineas(tenant_id, ot_id, tipo, referencia, descripcion, unidades, precio_cent, dto_pct, orden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [t.id, ot.id, tipo, ref, desc, uds, cent, dto, o]);
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '9001', NumOT: '1-A-269001', idSituacion: '7', Estado: '0', Matricula: '9001-ALB', Marca: 'SEAT', Modelo: 'IBIZA', Km: '123456' },
    { idOT: '9002', NumOT: '1-A-269002', idSituacion: '7', Estado: '0', Matricula: '9002ALB', Marca: 'SEAT', Modelo: 'LEON', NombreCliente: 'SIN FICHA' }] } });

  // permisos: los mecánicos no
  assert.equal((await req('GET', '/api/taller/9001/albaran', { user: 'meca' })).code, 403);
  let r = await req('GET', '/api/taller/9001/albaran', { user: 'ofialb' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.equal(r.j.cliente.nif, '12345678Z'); assert.equal(r.j.cliente.nombre, 'CLIENTE PRUEBA'); assert.equal(r.j.cliente.telefono, '600111222');
  assert.equal(r.j.vehiculo.matricula, '9001ALB'); assert.equal(r.j.vehiculo.fechaMatriculacion, '2015-03-02'); assert.equal(r.j.vehiculo.color, 'ROJO');
  assert.equal(r.j.km, 123456); assert.equal(r.j.yaEnGemicar, 0); assert.equal(r.j.viva, null);
  const f = r.j.fuentes.find(x => x.clave === 'ot');
  assert.deepEqual(f.lineas.map(l => [l.tipo, l.codigo, l.descripcion, l.unidades, l.precio, l.dto]),
    [['MO', 'MO', 'SUSTITUIR PASTILLAS', '1.7', '56.50', '10'], ['RE', 'ACT01', 'PASTILLAS FRENO', '4', '12.35', '10'], ['RE', 'ACT002', 'LIQUIDO FRENOS', '1', '19.99', '0']]);
  // calcular: lo mismo que enseñará la pantalla
  r = await req('POST', '/api/taller/albaran/calcular', { user: 'ofialb', body: { lineas: f.lineas, dtoGeneral: 5 } });
  assert.equal(r.j.total, '173.45');
  r = await req('POST', '/api/taller/albaran/calcular', { user: 'ofialb', body: { lineas: [{ tipo: 'RE', codigo: 'X', descripcion: 'X', unidades: 2.5, precio: 10.05 }] } });
  assert.equal(r.j.lineas[0].base, '25.13');

  const cuerpo = { cliente: { nif: '12345678-z', nombre: 'Cliente Prueba', direccion: 'C/ Mayor 1', cp: '28500', poblacion: 'Arganda del Rey', provincia: 'Madrid', telefono: '600111222' },
    vehiculo: { matricula: '9001ALB', bastidor: 'VSSZZZ6JZ9R000001', marca: 'SEAT', modelo: 'IBIZA', fechaMatriculacion: '2015-03-02' }, km: '123.500', dtoGeneral: '5', lineas: f.lineas, fuente: 'ot' };
  // validaciones
  assert.equal((await req('POST', '/api/taller/9001/albaran', { user: 'meca', body: cuerpo })).code, 403);
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, cliente: { ...cuerpo.cliente, nif: '12345678A' } } });
  assert.equal(r.code, 400); assert.match(r.j.error, /NIF/);
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, cliente: { ...cuerpo.cliente, nif: '' } } });
  assert.equal(r.code, 400);
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, lineas: [{ tipo: 'RE', codigo: '', descripcion: 'PIEZA', unidades: 1, precio: 10 }] } });
  assert.equal(r.code, 400); assert.match(r.j.error, /referencia/);
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, lineas: [{ tipo: 'RE', codigo: 'A', descripcion: 'PIEZA', unidades: 1, precio: '1.23456' }] } });
  assert.equal(r.code, 400);
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, vehiculo: { ...cuerpo.vehiculo, matricula: '1111BBB' } } });
  assert.equal(r.code, 400, 'la matrícula tiene que ser la de la OT');
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, totalVisto: '170.00' } });
  assert.equal(r.code, 409); assert.equal(r.j.total, '173.45');
  // envío correcto
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, totalVisto: '173.45' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.total, '173.45');
  const id = r.j.id;
  assert.ok(Number.isInteger(id) && String(id).length <= 12, 'id corto para ReferenciaCliente');
  assert.equal((await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: cuerpo })).code, 409, 'una sola petición viva por OT');

  // OFICINA2 recoge: lo mismo que se calculó, con el NIF normalizado; el otro taller no lo ve
  r = await req('GET', '/api/ingest/gemicar/albaranes/pendientes', { key: KEY });
  const pe = r.j.pendientes.find(x => x.id === id);
  assert.ok(pe, JSON.stringify(r.j));
  assert.equal(pe.totalEsperado, '173.45'); assert.equal(pe.dtoGeneral, 5); assert.equal(pe.km, 123500);
  assert.equal(pe.cliente.nif, '12345678Z'); assert.equal(pe.cliente.nombre, 'CLIENTE PRUEBA'); assert.equal(pe.vehiculo.matricula, '9001ALB');
  assert.deepEqual(pe.lineas[0], { tipo: 'MO', codigo: 'MO', descripcion: 'SUSTITUIR PASTILLAS', unidades: 1.7, precio: 56.5, dto: 10 });
  assert.equal((await req('GET', '/api/ingest/gemicar/albaranes/pendientes', { key: KEY2 })).j.pendientes.length, 0);
  assert.equal((await req('GET', '/api/ingest/gemicar/albaranes/pendientes')).code, 401);
  assert.equal((await req('POST', '/api/ingest/gemicar/albaranes/' + id + '/resultado', { key: KEY2, body: { resultado: 'hecho' } })).code, 404);
  assert.equal((await req('POST', '/api/ingest/gemicar/albaranes/' + id + '/resultado', { key: KEY, body: { resultado: 'simulado' } })).code, 400);
  // GemiCar facturando: sigue en la cola
  r = await req('POST', '/api/ingest/gemicar/albaranes/' + id + '/resultado', { key: KEY, body: { resultado: 'bloqueada', detalle: 'GemiCar esta facturando', bd: 'GemiCar2' } });
  assert.equal(r.j.estado, 'bloqueada');
  assert.ok((await req('GET', '/api/ingest/gemicar/albaranes/pendientes', { key: KEY })).j.pendientes.some(x => x.id === id));
  // hecho: número en la OT y los id de GemiCar en las fichas
  r = await req('POST', '/api/ingest/gemicar/albaranes/' + id + '/resultado', { key: KEY, body: { resultado: 'hecho', bd: 'GemiCar2', idAlbaran: 2010, serie: '26', numAlbaran: 260012, total: 173.45, idCliente: 2004, codigoCliente: '7', idVehiculo: 3, clienteNuevo: true, detalle: 'base 143.35 iva 30.10 total 173.45' } });
  assert.equal(r.j.estado, 'hecho');
  assert.equal((await req('GET', '/api/ingest/gemicar/albaranes/pendientes', { key: KEY })).j.pendientes.some(x => x.id === id), false);
  const o2 = await one('SELECT albaranes_gemicar FROM ots WHERE id=$1', [ot.id]);
  assert.equal(o2.albaranes_gemicar.length, 1); assert.equal(o2.albaranes_gemicar[0].num, '260012'); assert.equal(o2.albaranes_gemicar[0].serie, '26');
  assert.equal((await one('SELECT gemicar FROM clientes WHERE id=$1', [cli.id])).gemicar.idCliente, 2004);
  assert.equal((await one('SELECT datos_extra FROM vehiculos WHERE id=$1', [veh.id])).datos_extra.gemicar.idVehiculo, 3);
  // una petición hecha no se cambia
  r = await req('POST', '/api/ingest/gemicar/albaranes/' + id + '/resultado', { key: KEY, body: { resultado: 'error', detalle: 'x' } });
  assert.equal(r.j.ignorada, true);
  assert.equal((await one('SELECT estado FROM gemicar_albaranes WHERE id=$1', [id])).estado, 'hecho');
  await req('POST', '/api/ingest/gemicar/albaranes/' + id + '/resultado', { key: KEY, body: { resultado: 'hecho', serie: '26', numAlbaran: 260012, idAlbaran: 2010 } });
  assert.equal((await one('SELECT albaranes_gemicar FROM ots WHERE id=$1', [ot.id])).albaranes_gemicar.length, 1, 'sin duplicar');
  assert.equal((await req('POST', '/api/gemicar/albaranes/' + id + '/anular', { user: 'ofialb' })).code, 409);
  // en la lista del taller y en la ficha
  r = await req('GET', '/api/taller', { user: 'jefe' });
  const lo = r.j.ots.find(x => String(x.id) === '9001');
  assert.equal(r.j.permisos.albaran, true); assert.match(lo.albGemicar.texto, /26-260012/);
  assert.equal((await req('GET', '/api/taller', { user: 'meca' })).j.permisos.albaran, false);
  r = await req('GET', '/api/taller/9001/albaran', { user: 'ofialb' });
  assert.equal(r.j.hecho, true); assert.equal(r.j.historial[0].albaran, '26-260012');
  // albarán con el diseño del taller, guardado en el archivo
  r = await req('GET', '/api/gemicar/albaranes/' + id + '/pdf', { user: 'ofialb' });
  assert.equal(r.code, 200, r.body.slice(0, 200)); assert.match(r.r.headers['content-type'], /pdf/);
  assert.equal((await one('SELECT numero FROM documentos WHERE id=$1', [Number(r.r.headers['x-documento-id'])])).numero, '26-260012');

  // otro albarán para la misma OT: hay que confirmarlo; anular antes de que lo recoja OFICINA2
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: cuerpo });
  assert.equal(r.code, 409); assert.equal(r.j.confirmar, 'otro');
  r = await req('POST', '/api/taller/9001/albaran', { user: 'ofialb', body: { ...cuerpo, otro: true } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const id2 = r.j.id;
  assert.equal((await req('POST', '/api/gemicar/albaranes/' + id2 + '/anular', { user: 'ofialb' })).j.ok, true);
  assert.equal((await req('POST', '/api/ingest/gemicar/albaranes/' + id2 + '/resultado', { key: KEY, body: { resultado: 'error', detalle: '[cliente] x' } })).j.ignorada, true);

  // OT con albarán ya hecho en GemiCar (líneas importadas): avisa de que se facturaría dos veces
  const ot3 = await one(`INSERT INTO ots(tenant_id, serie, numero, origen, origen_id) VALUES ($1,'A',269002,'gemicar','9002') RETURNING id`, [t.id]);
  await q(`INSERT INTO ot_lineas(tenant_id, ot_id, tipo, referencia, descripcion, unidades, precio_cent, origen, origen_id) VALUES ($1,$2,'material','F1','FILTRO',1,1000,'gemicar','alb:77')`, [t.id, ot3.id]);
  r = await req('GET', '/api/taller/9002/albaran', { user: 'ofialb' });
  assert.equal(r.j.yaEnGemicar, 1); assert.equal(r.j.clienteApp, false); assert.equal(r.j.cliente.nombre, 'SIN FICHA');
  const c3 = { cliente: { nif: 'B12345674', nombre: 'Empresa SL' }, vehiculo: { matricula: '9002ALB' }, lineas: [{ tipo: 'MO', codigo: '', descripcion: 'Mano de obra', unidades: 1, precio: 50 }] };
  r = await req('POST', '/api/taller/9002/albaran', { user: 'ofialb', body: c3 });
  assert.equal(r.code, 409); assert.equal(r.j.confirmar, 'gemicar');
  r = await req('POST', '/api/taller/9002/albaran', { user: 'ofialb', body: { ...c3, confirmarGemicar: true } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.total, '60.50');
  // error final: aviso con el detalle del paso
  r = await req('POST', '/api/ingest/gemicar/albaranes/' + r.j.id + '/resultado', { key: KEY, body: { resultado: 'articulo_mo_no_existe', detalle: 'No existe en GemiCar la mano de obra MO', bd: 'GemiCar2' } });
  assert.equal(r.j.estado, 'articulo_mo_no_existe');
  const av = await one("SELECT * FROM avisos WHERE tenant_id=$1 AND ref LIKE 'galb:%' ORDER BY id DESC LIMIT 1", [t.id]);
  assert.match(av.titulo, /no creado/); assert.match(av.detalle, /mano de obra MO/);

  // auditoría y Datos
  assert.ok((await one("SELECT count(*)::int n FROM auditoria WHERE accion='gemicar_albaran_pedir'")).n >= 3);
  assert.ok((await one("SELECT count(*)::int n FROM auditoria WHERE accion='gemicar_albaran_resultado'")).n >= 3);
  r = await req('GET', '/api/datos/gemicar_albaranes', { user: 'ofialb' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.ok(r.j.filas.some(x => x.albaran === '26-260012' && x.nif === '12345678Z'));
  assert.notEqual((await req('GET', '/api/datos/gemicar_albaranes', { user: 'meca' })).code, 200);
});

test('avisos: tocar el aviso lleva a su OT o a la pantalla donde se resuelve', async () => {
  const ot = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots[0];
  const crea = body => req('POST', '/api/ingest/avisos', { key: KEY, body });
  const a1 = (await crea({ titulo: 'Presupuesto aceptado', categoria: 'presupuestos', ref: 'term:' + ot.id })).j.id;
  const a2 = (await crea({ titulo: 'Cliente pregunta por la OT ' + String(ot.num).replace(/^1-A-/, ''), categoria: 'clientes' })).j.id;
  const a3 = (await crea({ titulo: 'Albarán sin OT', categoria: 'recambios', ref: 'albot:777' })).j.id;
  const a4 = (await crea({ titulo: 'Reseña', categoria: 'clientes', acciones: [{ t: '⭐ Responder en Google', url: 'https://g.page/r/x' }] })).j.id;
  const a5 = (await crea({ titulo: 'Sin destino', categoria: 'sistema' })).j.id;
  const l = (await req('GET', '/api/avisos', { user: 'jefe' })).j;
  const de = id => l.pendientes.concat(l.info).find(x => x.id === id).ir;
  assert.equal(de(a1).h, '#/taller/ot/' + encodeURIComponent(ot.id));
  assert.equal(de(a2).h, '#/taller/ot/' + encodeURIComponent(ot.id), 'por el nº de OT del texto');
  assert.equal(de(a3).h, '#/compras');
  assert.equal(de(a4).url, 'https://g.page/r/x');
  assert.equal(de(a5), null);
});

test('coche fuera del taller: deja de contar dentro aunque la situación diga que sí, y vuelve', async () => {
  const l0 = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots;
  const o = l0.find(x => x.enTaller); assert.ok(o, 'hace falta una OT en el taller');
  const url = '/api/taller/' + encodeURIComponent(o.id) + '/fuera';
  assert.equal((await req('POST', url, { user: 'meca', body: { fuera: true } })).code, 403);
  assert.equal((await req('POST', url, { user: 'jefe', body: { fuera: true, motivo: 'Espera recambio en casa' } })).j.ok, true);
  let x = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(y => y.id === o.id);
  assert.equal(x.enTaller, false); assert.equal(x.fuera.motivo, 'Espera recambio en casa'); assert.equal(x.plaza, null);
  assert.equal((await req('POST', url, { user: 'jefe', body: { fuera: false } })).j.ok, true);
  x = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(y => y.id === o.id);
  assert.equal(x.enTaller, true); assert.equal(x.fuera, null); assert.equal(x.manual, null);
  // selector «En taller ✓ / ✗»: ✗ queda a mano; ✓ otra vez coincide con la situación y se quita la marca
  let r = await req('POST', '/api/taller/' + encodeURIComponent(o.id) + '/en-taller', { user: 'jefe', body: { dentro: false } });
  assert.deepEqual([r.j.enTaller, r.j.manual], [false, true]);
  r = await req('POST', '/api/taller/' + encodeURIComponent(o.id) + '/en-taller', { user: 'jefe', body: { dentro: true } });
  assert.deepEqual([r.j.enTaller, r.j.manual], [true, false]);
  assert.equal((await one('SELECT count(*)::int AS n FROM ot_fuera_taller WHERE ot_ref=$1', [String(o.id)])).n, 0);
  assert.equal((await req('POST', '/api/taller/999999/fuera', { user: 'jefe', body: { fuera: true } })).code, 404);
});

test('OT y citas de prueba creadas en la app: alta, en Taller y Citas, situación al momento, trabajos, presupuesto y anular', async () => {
  const t = await one("SELECT * FROM tenants WHERE slug='a'");
  const sits = Object.keys(t.config.taller.situaciones);
  const enRep = sits.find(k => /^05/.test(t.config.taller.situaciones[k][0])) || sits.find(k => k === '7') || sits[0];
  const otra = sits.find(k => k !== enRep);
  assert.equal((await req('POST', '/api/ots-app', { user: 'meca', body: {} })).code, 403);
  assert.equal((await req('POST', '/api/ots-app', { user: 'jefe', body: { matricula: '1111XYZ', situacion: enRep } })).code, 400, 'falta el cliente');
  const r = await req('POST', '/api/ots-app', { user: 'jefe', body: { matricula: '1111 XYZ', marca: 'Volkswagen', modelo: 'Golf', situacion: enRep, cliente: { nombre: 'Cliente Prueba App', movil: '600111222' },
    averia: 'Ruido al frenar', km: '120.000', trabajos: [{ t: 'Cambiar pastillas', h: '1,5' }] } });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.match(r.j.numero, /^APP-\d{7}$/);
  const id = r.j.id; assert.ok(Number(id) >= 900000000);
  // sale en Taller como una OT más, marcada PRUEBA, con su trabajo para fichar
  let o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === id);
  assert.ok(o, 'la OT de la app sale en Taller'); assert.equal(o.prueba, true); assert.equal(o.mat, '1111XYZ'); assert.equal(o.trabajos.length, 1); assert.equal(o.trabajos[0].m, 90);
  assert.equal(o.km, 120000, 'los km de la OT de la app salen en la ficha (25/11/2026)');
  assert.equal((await req('PATCH', '/api/ots-app/' + id, { user: 'jefe', body: { km: '121.500' } })).j.ok, true);
  assert.equal((await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === id).km, 121500, 'y al cambiarlos se ven al momento');
  // el coche ya existe: buscarlo devuelve coche y cliente
  const b = await req('GET', '/api/ots-app/buscar?mat=1111xyz', { user: 'jefe' });
  assert.equal(b.j.vehiculo.marca, 'VOLKSWAGEN'); assert.equal(b.j.cliente.nombre, 'CLIENTE PRUEBA APP');
  // situación: al momento, sin cola de GemiCar
  const s = await req('POST', '/api/taller/' + id + '/situacion', { user: 'jefe', body: { hasta: otra } });
  assert.equal(s.j.ok, true, JSON.stringify(s.j));
  assert.equal((await one("SELECT count(*)::int AS n FROM gemicar_situaciones WHERE ot_ref=$1", [id])).n, 0, 'nunca va a GemiCar');
  o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === id); assert.equal(o.sit, otra);
  // trabajos
  assert.equal((await req('POST', '/api/ots-app/' + id + '/trabajos', { user: 'jefe', body: { t: 'Purgar frenos', h: '0,5' } })).j.ok, true);
  assert.equal((await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === id).trabajos.length, 2);
  // cambiar el coche y el cliente de la cita/OT de la app (30/11/2026)
  assert.equal((await req('PATCH', '/api/ots-app/' + id + '/cliente-coche', { user: 'meca', body: { matricula: '2222XYZ' } })).code, 403);
  const cc = await req('PATCH', '/api/ots-app/' + id + '/cliente-coche', { user: 'jefe', body: { matricula: '2222 xyz', marca: 'Seat', modelo: 'Ibiza', cliente: { nombre: 'Otro Cliente App', movil: '600333444' } } });
  assert.equal(cc.j.ok, true, JSON.stringify(cc.j));
  o = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === id);
  assert.equal(o.mat, '2222XYZ'); assert.equal(o.cliente, 'OTRO CLIENTE APP');
  assert.equal((await req('PATCH', '/api/ots-app/' + id + '/cliente-coche', { user: 'jefe', body: { matricula: '1111XYZ', cliente: { id: b.j.cliente.id } } })).j.ok, true);
  {
    // 09/12/2026: la garantía no acepta → la OT y su albarán abierto pasan a otro cliente; el facturado no se toca
    const tid = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
    const aA = await one("INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, lineas, cliente) VALUES ($1, 9901, $2, '[]', '{\"nombre\":\"GARANTIA SA\"}') RETURNING id", [tid, String(id)]);
    const aF = await one("INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, lineas, cliente, estado, factura_numero) VALUES ($1, 9902, $2, '[]', '{\"nombre\":\"GARANTIA SA\"}', 'facturado', 'F-1') RETURNING id", [tid, String(id)]);
    const g = await req('PATCH', '/api/ots-app/' + id + '/cliente-coche', { user: 'jefe', body: { cliente: { nombre: 'Cliente Paga Garantia', movil: '600555666' }, albaranes: true } });
    assert.equal(g.j.ok, true, JSON.stringify(g.j)); assert.equal(g.j.albaranes, 1);
    assert.equal((await one('SELECT cliente FROM albaranes_venta WHERE id=$1', [aA.id])).cliente.nombre, 'CLIENTE PAGA GARANTIA');
    assert.equal((await one('SELECT cliente FROM albaranes_venta WHERE id=$1', [aF.id])).cliente.nombre, 'GARANTIA SA', 'el facturado no cambia');
    assert.equal((await req('GET', '/api/taller', { user: 'jefe' })).j.ots.find(x => x.id === id).cliente, 'CLIENTE PAGA GARANTIA');
    await q('DELETE FROM albaranes_venta WHERE id = ANY($1)', [[aA.id, aF.id]]);
    assert.equal((await req('PATCH', '/api/ots-app/' + id + '/cliente-coche', { user: 'jefe', body: { cliente: { id: b.j.cliente.id } } })).j.ok, true);
  }
  // no se pasa albarán a GemiCar
  assert.equal((await req('POST', '/api/taller/' + id + '/albaran', { user: 'jefe', body: {} })).code, 400);
  // presupuesto rápido: la OT aparece para enlazarla
  const po = await req('GET', '/api/materiales/presupuestos/ots?q=' + r.j.numero.replace(/\D/g, ''), { user: 'jefe' });
  assert.ok(po.j.ots.some(x => /APP/.test(x.ot) || x.matricula === '1111XYZ'), JSON.stringify(po.j));
  // una cita confirmada (con día) sale en Citas
  const dia = new Date(Date.now() + 2 * 864e5); dia.setHours(9, 0, 0, 0);
  const cita03 = sits.find(k => /^03/.test(t.config.taller.situaciones[k][0])) || '4';
  const c = await req('POST', '/api/ots-app', { user: 'jefe', body: { matricula: '1111XYZ', situacion: cita03, cliente: { id: b.j.cliente.id }, entrada: dia.toISOString(), motivo: 'FRENOS', horas: '2', sustitucion: true } });
  assert.equal(c.code, 200, JSON.stringify(c.j));
  assert.equal((await one('SELECT count(*)::int AS n FROM vehiculos WHERE tenant_id=$1 AND matricula=$2', [t.id, '1111XYZ'])).n, 1, 'no duplica el coche');
  const ci = await req('GET', '/api/citas/' + c.j.id, { user: 'jefe' });
  assert.equal(ci.code, 200, JSON.stringify(ci.j)); assert.equal(ci.j.cita.motivo, 'FRENOS'); assert.equal(ci.j.cita.sustitucion, true);
  // anular: deja de salir
  assert.equal((await req('POST', '/api/ots-app/' + id + '/anular', { user: 'jefe', body: { motivo: 'prueba' } })).j.ok, true);
  assert.equal((await req('POST', '/api/ots-app/' + c.j.id + '/anular', { user: 'jefe', body: {} })).j.ok, true);
  assert.ok(!(await req('GET', '/api/taller', { user: 'jefe' })).j.ots.some(x => x.id === id || x.id === c.j.id));
  // otro taller no las ve
  assert.equal((await req('GET', '/api/ots-app/buscar?mat=1111XYZ', { user: 'otro', host: 'b.test' })).j.vehiculo, null);
});

test('presupuesto de GemiCar con el diseño del taller: lista, PDF con los importes de GemiCar y archivo', async () => {
  const ot = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots[0];
  const cab = 'idOT;NumOT;NumPresupuesto;Fecha;Aceptado;EstadoPre;BaseImp1;BaseImp2;BaseImp3;TFactura;idLinea;TipoLinea;TipoArticulo;Codigo;Descripcion;Unidades;Precio;Descuento;Importe';
  const csv = [cab,
    `${ot.id};1-A-261999;261888;18-11-2026;0;0;174.5;0;0;211.15;1;1;;;-----REPUESTOS-----;0;0;0;0`,
    `${ot.id};1-A-261999;261888;18-11-2026;0;0;174.5;0;0;211.15;2;0;RE;X1;DISCO DE FRENO;2;50;0;100`,
    `${ot.id};1-A-261999;261888;18-11-2026;0;0;174.5;0;0;211.15;3;0;MO;MO001;SUSTITUIR DISCOS;1.25;62.8;5;74.58`].join('\n');
  await req('POST', '/api/ingest/datasets/presupuestos_app.csv', { key: KEY, ct: 'text/csv', body: csv });
  try {
    const imp = (await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/imprimibles', { user: 'jefe' })).j.documentos;
    const pre = imp.find(x => x.clave === 'pgc:261888');
    assert.ok(pre, JSON.stringify(imp)); assert.match(pre.sub, /211,15 €/);
    const pdf = await app.inject({ method: 'GET', url: pre.url + '?imprimir=1', headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal(pdf.statusCode, 200, pdf.body.slice(0, 200));
    const d = await one('SELECT * FROM documentos WHERE id=$1', [Number(pdf.headers['x-documento-id'])]);
    assert.equal(d.tipo, 'pre'); assert.equal(d.numero, 'PRE 261888'); assert.equal(d.ot_ref, String(ot.id));
    // otra vez: el mismo documento
    assert.equal((await app.inject({ method: 'GET', url: pre.url, headers: { host: 'a.test', cookie: cookies.jefe } })).headers['x-documento-id'], String(d.id));
    assert.equal((await req('GET', pre.url, { user: 'meca' })).code, 403);
    assert.equal((await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/presupuesto-gemicar/999/pdf', { user: 'jefe' })).code, 404);
  } finally { await q("DELETE FROM datasets WHERE clave='presupuestos_app'"); }
});

test('factura de GemiCar con el diseño del taller: imprimibles, PDF con sus importes y QR, seguimiento y archivo', async () => {
  const ot = (await req('GET', '/api/taller', { user: 'jefe' })).j.ots[0];
  const cab = 'IdFactura;Serie;NumFactura;Fecha;FechaOperacion;idOT;SerieOT;NumOrden;Cliente;Direccion;Poblacion;CP;Provincia;NIF;CodigoCliente;Matricula;Marca;Modelo;Bastidor;KM;DtoEspecial;Observaciones;Estado;Emitida;BaseImp1;BaseImp2;BaseImp3;Iva1;Iva2;Iva3;TIva1;TIva2;TIva3;TFactura;urlQR;FFacturaOriginal;NFacturaOriginal;MotivoAnulacion;FormaPago;idLinea;idAlbaran;TipoLinea;TipoArticulo;Codigo;Descripcion;Unidades;Precio;Descuento;Importe;PorcentajeIva;ImprimirLinea';
  const pre = `48134;26;261075;2026-11-20;;${ot.id};A;261314;CLIENTE PRUEBA;C/ UNO 1;ARGANDA DEL REY;28500;MADRID;12345678Z;7109;9180FMF;AUDI;A4 2.0;WAUZZZ8E47A191697;327536;0;;0;1;498.26;0;0;21;0;0;104.63;0;0;602.89;https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu?nif=B80489222&numserie=26-261075&fecha=20-11-2026&importe=602.89;;;;CONTADO`;
  const csv = [cab,
    pre + ';1;37682;1;RE;;-----REPUESTOS-----;0;0;0;0;21;1',
    pre + ';2;37682;0;RE;8E0827574C;ASIDERO;1;123.02;0;123.02;21;1',
    pre + ';3;37682;0;RE;11120801;FARO DEL IZQ;1;276.2;10;248.58;21;1',
    pre + ';4;37682;1;MO;222;SUSTITUIR FARO DEL IZQUIERDO;1.2;56.5;10;61.02;21;1',
    pre + ';5;37682;0;MO;MO4;SUSTITUIR SOPORTE DE LAMPARAS TRASERAS;1.1;56.5;10;55.93;21;1',
    pre + ';6;37682;0;RE;CGA782;LAMPARA H7 12V 60/55W;3;2.75;10;7.42;21;1',
    pre + ';7;37682;0;RE;00222012;LAMPARA 12V 21/5W;1;1.1;10;0.99;21;1',
    pre + ';8;37682;0;RE;2825;LAMPARA W5W 12V 5W;1;1.45;10;1.3;21;1'].join('\n');
  await req('POST', '/api/ingest/datasets/facturas_app.csv', { key: KEY, ct: 'text/csv', body: csv });
  try {
    const imp = (await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/imprimibles', { user: 'jefe' })).j.documentos;
    const fa = imp.find(x => x.clave === 'fgc:48134');
    assert.ok(fa, JSON.stringify(imp)); assert.match(fa.sub, /602,89 €/); assert.match(fa.t, /26-261075/);
    const { emitirFacturaGemicar } = await import('../server/modules/archivo/documentos.js');
    const ten = await one("SELECT * FROM tenants WHERE slug='a'");
    const pdf = await app.inject({ method: 'GET', url: fa.url + '?imprimir=1', headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal(pdf.statusCode, 200, pdf.body.slice(0, 200)); assert.match(pdf.headers['content-type'], /pdf/);
    const d = await one('SELECT * FROM documentos WHERE id=$1', [Number(pdf.headers['x-documento-id'])]);
    assert.equal(d.tipo, 'fact'); assert.equal(d.numero, '26-261075'); assert.equal(d.ot_ref, String(ot.id));
    assert.equal((await app.inject({ method: 'GET', url: fa.url, headers: { host: 'a.test', cookie: cookies.jefe } })).headers['x-documento-id'], String(d.id), 'sin cambios: el mismo documento');
    assert.ok(emitirFacturaGemicar);
    assert.equal((await req('GET', fa.url, { user: 'meca' })).code, 403);
    assert.equal((await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/factura-gemicar/999/pdf', { user: 'jefe' })).code, 404);
    // seguimiento: la factura sale con su enlace para verla
    const sg = (await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/seguimiento', { user: 'jefe' })).j;
    const f = (sg.facturas || []).find(z => z.numero === '26-261075');
    if (!sg.app) { assert.ok(f, JSON.stringify(sg.facturas)); assert.equal(f.url, fa.url); }
    // el HTML lleva los importes de GemiCar, el QR y sin las líneas de título
    const { contexto } = await import('../server/modules/archivo/molde.js');
    assert.ok(await contexto(ten));
  } finally { await q("DELETE FROM datasets WHERE clave='facturas_app'"); }
  // al momento: sin el envío de OFICINA2, la app la pide a n8n (lectura de GemiCar por ZeroTier)
  const http = await import('node:http');
  const filasVivo = csv.split('\n').slice(1).map(l => Object.fromEntries(cab.split(';').map((k, i) => [k, l.split(';')[i] || ''])))
    .map(f => Object.assign(f, { IdFactura: '48135', NumFactura: '261076' }));
  let pedidos = 0;
  const srv = http.createServer((rq, rs) => { let b = ''; rq.on('data', c => { b += c; }); rq.on('end', () => {
    pedidos++;
    const bien = rq.headers['x-reyman-app'] === 'secreto' && JSON.parse(b).idOT === String(ot.id);
    rs.setHeader('content-type', 'application/json');
    // albarán de GemiCar al momento (30/11/2026): el que hay ahora en GemiCar (el de la app se borró allí y se rehízo)
    if (bien && rq.url.endsWith('/reyman-app-albaran-gemicar')) return rs.end(JSON.stringify({ ok: true, albaranes: [{ cab: { IdAlbaran: 37719, Serie: '26', NumAlbaran: 261348, Fecha: '2026-11-30', idOT: Number(ot.id), SerieOT: 'A', NumOrden: '261400',
      Cliente: 'CLIENTE ALBARAN', NIF: 'B00000000', CodigoCliente: '5877', Matricula: '4829NGS', Marca: 'VOLKSWAGEN', Modelo: 'GOLF', KM: 122846, DtoEspecial: 0, BaseImp1: 755.7, Iva1: 21, TIva1: 158.7, TAlbaran: 914.4 },
      lineas: [{ idLinea: 1, TipoLinea: 1, TipoArticulo: 'MO', Codigo: '', Descripcion: '-----MANO DE OBRA-----', Unidades: 0, Precio: 0, Descuento: 0, Importe: 0, ImprimirLinea: 1 },
        { idLinea: 2, TipoLinea: 0, TipoArticulo: 'RE', Codigo: '06K103600AE', Descripcion: 'BANDEJA ACEITE', Unidades: 1, Precio: 289.8, Descuento: 0, Importe: 289.8, ImprimirLinea: 1 }] }] }));
    rs.end(JSON.stringify(bien && rq.url.endsWith('/reyman-app-factura-gemicar') ? { ok: true, filas: filasVivo } : { ok: false }));
  }); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const antes = (await one("SELECT config FROM tenants WHERE slug='a'")).config;
  await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + srv.address().port + '/webhook/reyman-app-acciones']);
  const { limpiarCacheTenants } = await import('../server/tenants.js'); limpiarCacheTenants();
  try {
    const imp2 = (await req('GET', '/api/taller/' + encodeURIComponent(ot.id) + '/imprimibles', { user: 'jefe' })).j.documentos;
    const fv = imp2.find(x => x.clave === 'fgc:48135');
    assert.ok(fv, 'la factura leída al momento sale sin esperar a OFICINA2'); assert.match(fv.t, /26-261076/);
    const pdf2 = await app.inject({ method: 'GET', url: fv.url, headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal(pdf2.statusCode, 200);
    assert.ok(pedidos >= 1);
    const av = imp2.find(x => x.clave === 'agc:37719');
    assert.ok(av, 'el albarán que hay en GemiCar sale para imprimir'); assert.match(av.t, /26-261348/); assert.match(av.sub, /914,40/);
    const pdfA = await app.inject({ method: 'GET', url: av.url, headers: { host: 'a.test', cookie: cookies.jefe } });
    assert.equal(pdfA.statusCode, 200);
    const dA = await one('SELECT tipo, numero FROM documentos WHERE id=$1', [Number(pdfA.headers['x-documento-id'])]);
    assert.equal(dA.tipo, 'alb'); assert.equal(dA.numero, '26-261348');
    assert.equal((await req('GET', av.url, { user: 'meca' })).code, 403);
  } finally { srv.close(); await q("UPDATE tenants SET config=$1 WHERE slug='a'", [antes]); limpiarCacheTenants(); }
});

test('seguimiento de la OT: presupuesto aceptado o no, albarán de GemiCar y factura, desde la ficha', async () => {
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const o = await one("SELECT id, origen_id FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id <> '' ORDER BY id DESC LIMIT 1", [t]);
  assert.ok(o, 'hay una OT de GemiCar importada');
  const ref = o.origen_id;
  let r = await req('GET', '/api/taller/' + ref + '/seguimiento', { user: 'jefe' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const antes = r.j.presupuestos.length;
  assert.equal(r.j.otId, Number(o.id));
  // un presupuesto nuevo desde la ficha (OT fija)
  r = await req('POST', '/api/materiales/presupuestos', { user: 'jefe', body: { otId: o.id, titulo: 'Embrague', lineas: [{ tipo: 'mo', desc: 'diagnosis', uds: 1, precio: 62.8, dto: 10 }, { tipo: 'material', ref: 'KIT-EMB', desc: 'kit embrague', uds: 1, precio: 300, dto: 0 }] } });
  const pid = r.j.id;
  r = await req('GET', '/api/materiales/presupuestos?otId=' + o.id, { user: 'jefe' });
  assert.ok(r.j.presupuestos.some(p => p.id === pid) && r.j.presupuestos.every(p => p.otId === Number(o.id)), 'filtro por OT');
  r = await req('GET', '/api/taller/' + ref + '/seguimiento', { user: 'jefe' });
  assert.equal(r.j.presupuestos.length, antes + 1);
  // respuesta del cliente
  assert.equal((await req('POST', '/api/materiales/presupuestos/' + pid + '/respuesta', { user: 'meca', body: { respuesta: 'aceptado' } })).code, 403);
  assert.equal((await req('POST', '/api/materiales/presupuestos/' + pid + '/respuesta', { user: 'jefe', body: { respuesta: 'quizas' } })).code, 400);
  assert.equal((await req('POST', '/api/materiales/presupuestos/' + pid + '/respuesta', { user: 'jefe', body: { respuesta: 'aceptado', nota: 'por teléfono' } })).j.ok, true);
  r = await req('GET', '/api/materiales/presupuestos/' + pid, { user: 'jefe' });
  assert.equal(r.j.presupuesto.respuesta.estado, 'aceptado'); assert.equal(r.j.presupuesto.respuesta.nota, 'por teléfono'); assert.equal(r.j.presupuesto.respuesta.quien, 'JEFE');
  r = await req('GET', '/api/taller/' + ref + '/seguimiento', { user: 'jefe' });
  assert.equal(r.j.pasos.presupuesto, 'aceptado');
  // el albarán propone las líneas del presupuesto aceptado aunque haya otro más nuevo
  await req('POST', '/api/materiales/presupuestos', { user: 'jefe', body: { otId: o.id, titulo: 'Otro', lineas: [{ tipo: 'mo', desc: 'diagnosis', uds: 1, precio: 62.8, dto: 10 }] } });
  r = await req('GET', '/api/taller/' + ref + '/albaran', { user: 'jefe' });
  if (r.j.ok) { const f = (r.j.fuentes || []).find(x => x.clave === 'presupuesto'); if (f) assert.match(f.nombre, /aceptado/); }
  // albarán y factura que llegan de GemiCar
  await req('POST', '/api/ingest/datasets/ots_albaranes', { key: KEY, body: { filas: [{ idOT: ref, IdAlbaran: '77', NumAlbaran: 'A-500', Fecha: '2026-11-20', Total: '400,10', Anulado: '0' }] } });
  await req('POST', '/api/ingest/datasets/economia_facturas', { key: KEY, body: { filas: [{ idOT: ref, Serie: 'F26', NumFactura: '123', Fecha: '2026-11-21', Total: '400,10', Estado: '1' }] } });
  r = await req('GET', '/api/taller/' + ref + '/seguimiento', { user: 'jefe' });
  assert.equal(r.j.pasos.albaran, 'hecho'); assert.equal(r.j.albaranes[0].numero, 'A-500');
  assert.equal(r.j.pasos.factura, 'hecha'); assert.equal(r.j.facturas[0].numero, 'F26-123'); assert.equal(r.j.facturas[0].total, 400.1);
  // los mecánicos no ven importes ni presupuestos
  assert.equal((await req('GET', '/api/taller/' + ref + '/seguimiento', { user: 'meca' })).code, 403);
  await q("DELETE FROM datasets WHERE clave IN ('ots_albaranes','economia_facturas')");
});

test('cabecera: mi fichaje y, para quien ve todos, quién trabaja y en qué coche', async () => {
  const t = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  await q("UPDATE fichajes SET fin=now() WHERE tenant_id=$1 AND fin IS NULL", [t]);
  let r = await req('GET', '/api/cabecera', { user: 'meca' });
  assert.equal(r.j.ok, true); assert.equal(r.j.mio, null); assert.equal(r.j.equipo, undefined, 'el mecánico no ve a los demás');
  await q("INSERT INTO fichajes(tenant_id,user_id,ot_id,ot_num,matricula,inicio,origen) VALUES ($1,$2,'555','1-A-260555','1234XYZ',now() - interval '30 minutes','app')", [t, meca.id]);
  r = await req('GET', '/api/cabecera', { user: 'meca' });
  assert.equal(r.j.mio.mat, '1234XYZ'); assert.equal(r.j.mio.ot_id, '555');
  r = await req('GET', '/api/cabecera', { user: 'jefe' });
  const m = r.j.equipo.find(x => x.id === meca.id);
  assert.ok(m && m.activo && m.activo.mat === '1234XYZ');
  assert.equal(r.j.equipo[0].activo ? 1 : 0, 1, 'primero los que están trabajando');
  await q("UPDATE fichajes SET fin=now() WHERE tenant_id=$1 AND fin IS NULL", [t]);
});

test('catálogo de trabajos: familias de GemiCar, trabajo con kit, precio por tipo de cliente y ofertas', async () => {
  assert.equal((await req('GET', '/api/catalogo', { user: 'meca' })).code, 403);
  let r = await req('GET', '/api/catalogo', { user: 'ofi' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  assert.ok(r.j.familias.length >= 9 && r.j.familias.some(f => f.codigoMO === 'MO006' && f.nombre.startsWith('Revisi')));
  const diag = r.j.familias.find(f => f.codigosGemicar.includes('MO2'));
  assert.ok(diag, 'MO2 va con la diagnosis');
  const fam = r.j.familias.find(f => f.codigoMO === 'MO001');
  // un trabajo por horas con un material del catálogo
  r = await req('POST', '/api/catalogo/trabajos', { user: 'ofi', body: { descripcion: 'Sustitución kit distribución', familiaId: fam.id, horas: '4,5', materiales: [{ referencia: 'KIT-DIST', descripcion: 'kit distribucion', unidades: 1 }] } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const id = r.j.id;
  r = await req('GET', '/api/catalogo/trabajos/' + id, { user: 'ofi' });
  const x = r.j.trabajo;
  assert.equal(x.descripcion, 'SUSTITUCION KIT DISTRIBUCION'); assert.equal(x.minutos, 270); assert.equal(x.materiales.length, 1);
  // 4,5 h × 62,80 − 10 % = 254,34
  assert.equal(x.precio.final, 254.34);
  // oferta solo para flotas: −20 % sobre la mano de obra
  assert.equal((await req('POST', '/api/catalogo/ofertas', { user: 'ofi', body: { nombre: 'Flotas', trabajoId: id, dto: 20, segmentos: ['flota'] } })).j.ok, true);
  assert.equal((await req('POST', '/api/catalogo/ofertas', { user: 'ofi', body: { nombre: 'Mal', trabajoId: id } })).code, 400, 'sin precio ni descuento');
  r = await req('GET', '/api/catalogo/trabajos/' + id, { user: 'ofi' });
  const ps = Object.fromEntries(r.j.trabajo.porSegmento.map(p => [p.segmento, p.final]));
  assert.equal(ps.particular, 254.34); assert.equal(ps.flota, 226.08, '282,60 − 20 %');
  r = await req('GET', '/api/catalogo/trabajos?q=distribucion&segmento=flota', { user: 'ofi' });
  assert.equal(r.j.trabajos.find(t => t.id === id).precio.oferta.nombre, 'Flotas');
  // precio cerrado
  r = await req('POST', '/api/catalogo/trabajos', { user: 'ofi', body: { descripcion: 'Pre ITV', horas: 0.5, precioTipo: 'cerrado', precioCerrado: '35' } });
  assert.equal((await req('GET', '/api/catalogo/trabajos/' + r.j.id, { user: 'ofi' })).j.trabajo.precio.final, 35);
  // sin familia → por sus palabras («PRE ITV» → Pre-ITV)
  r = await req('POST', '/api/catalogo/clasificar', { user: 'ofi' });
  assert.equal(r.j.ok, true);
  r = await req('GET', '/api/catalogo/trabajos?q=pre itv', { user: 'ofi' });
  assert.match(r.j.trabajos[0].familia, /ITV/);
  // tipos de cliente y familia con precio propio
  assert.equal((await req('PUT', '/api/catalogo/segmentos', { user: 'ofi', body: { segmentos: ['particular', 'empresa', 'flota', 'taller'] } })).j.ok, true);
  assert.equal((await req('PUT', '/api/catalogo/familias/' + fam.id, { user: 'ofi', body: { nombre: fam.nombre, codigoMO: 'MO001', codigosGemicar: 'MO001, MC', precioHora: '70', dto: '0' } })).j.ok, true);
  r = await req('GET', '/api/catalogo/trabajos/' + id, { user: 'ofi' });
  assert.equal(r.j.trabajo.porSegmento.length, 4); assert.equal(r.j.trabajo.precio.final, 315, '4,5 h × 70 sin descuento');
  assert.equal((await req('PUT', '/api/catalogo/familias/' + fam.id, { user: 'meca', body: { nombre: 'x' } })).code, 403);
});

test('catálogo fase 2: trabajo en la OT de la app, en el presupuesto y en el albarán con el MO de su familia', async () => {
  const ten = await one("SELECT * FROM tenants WHERE slug='a'");
  const cat = (await req('GET', '/api/catalogo', { user: 'ofi' })).j;
  const fRev = cat.familias.find(f => f.codigoMO === 'MO006');
  const meca = cat.mecanicos.find(m => m.nombre === 'MECA');
  assert.ok(meca, 'los mecánicos salen para elegir');
  let r = await req('POST', '/api/catalogo/trabajos', { user: 'ofi', body: { descripcion: 'Revision anual', familiaId: fRev.id, horas: 1, mecanicoId: meca.id, materiales: [{ referencia: 'FILTRO-X', descripcion: 'filtro aceite', unidades: 1 }] } });
  const tid = r.j.id;
  // líneas listas para el presupuesto: mano de obra con el código MO de la familia + materiales
  r = await req('GET', '/api/catalogo/trabajos/' + tid + '/lineas?segmento=particular&horas=1,5', { user: 'ofi' });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const mo = r.j.lineas[0];
  assert.equal(mo.tipo, 'mo'); assert.equal(mo.codigo_mo, 'MO006'); assert.equal(mo.uds, 1.5); assert.equal(r.j.lineas[1].ref, 'FILTRO-X');
  assert.equal((await req('GET', '/api/catalogo/trabajos/' + tid + '/lineas', { user: 'meca' })).code, 403);
  // tipo de cliente desde la ficha
  const cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, tipo) VALUES ($1,'CF1','FLOTA PRUEBA','empresa') RETURNING id", [ten.id]);
  assert.equal((await req('PUT', '/api/catalogo/clientes/' + cli.id + '/segmento', { user: 'ofi', body: { segmento: 'flota' } })).j.ok, true);
  assert.equal((await req('PUT', '/api/catalogo/clientes/' + cli.id + '/segmento', { user: 'ofi', body: { segmento: 'marciano' } })).code, 400);
  assert.equal((await req('PUT', '/api/catalogo/clientes/' + cli.id + '/segmento', { user: 'meca', body: { segmento: 'flota' } })).code, 403);
  // OT de la app con el trabajo del catálogo y el mecánico: ot_trabajos + ot_lineas + reparto
  const sits = Object.keys(ten.config.taller.situaciones);
  const sit = sits.find(k => /^0?5/.test(ten.config.taller.situaciones[k][0])) || sits[0];
  r = await req('POST', '/api/ots-app', { user: 'ofi', body: { matricula: '1234FAM', situacion: sit, cliente: { id: cli.id }, entrada: new Date().toISOString(), trabajos: [{ trabajoId: tid, h: '2', mecanicoId: meca.id }] } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const ref = r.j.id, oid = Number(ref) - 900000000;
  const w = await one('SELECT * FROM ot_trabajos WHERE ot_id=$1', [oid]);
  assert.equal(w.trabajo_id, tid); assert.equal(w.minutos, 120); assert.equal(w.mecanico_id, meca.id);
  const ls = await all('SELECT * FROM ot_lineas WHERE ot_id=$1 AND baja_en IS NULL ORDER BY orden', [oid]);
  assert.equal(ls.length, 2); assert.equal(ls[0].tipo, 'mano_obra'); assert.equal(ls[0].referencia, 'MO006'); assert.equal(Number(ls[0].unidades), 2);
  const pa = await one('SELECT * FROM plan_asignaciones WHERE ot_id=$1', [ref]);
  assert.ok(pa && pa.user_id === meca.id && pa.minutos === 120, 'entra en la carga del mecánico: ' + JSON.stringify(pa));
  // otro trabajo, libre, añadido después
  r = await req('POST', '/api/ots-app/' + ref + '/trabajos', { user: 'ofi', body: { t: 'cambio escobillas', h: '0,5' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  // quitar el trabajo da de baja sus líneas
  assert.equal((await req('DELETE', '/api/ots-app/' + ref + '/trabajos/' + (900000000 + w.id), { user: 'ofi' })).j.ok, true);
  assert.equal(Number((await one('SELECT count(*) n FROM ot_lineas WHERE ot_id=$1 AND baja_en IS NULL', [oid])).n), 0);
  // presupuesto: guarda el código MO y el trabajo
  r = await req('POST', '/api/materiales/presupuestos', { user: 'ofi', body: { matricula: '1234FAM', lineas: [Object.assign({}, mo, { trabajo_id: tid })] } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const p = (await req('GET', '/api/materiales/presupuestos/' + r.j.id, { user: 'ofi' })).j.presupuesto;
  assert.equal(p.lineas[0].codigo_mo, 'MO006'); assert.equal(p.lineas[0].trabajo_id, tid);
  // MO por la descripción cuando no viene del catálogo
  const { codigoMODe } = await import('../server/modules/catalogo/routes.js');
  assert.equal(await codigoMODe(ten.id, 'DIAGNOSIS ELECTRONICA'), 'MO003');
  assert.equal(await codigoMODe(ten.id, 'ALGO RARO'), '');
  await q("UPDATE ots SET estado='anulada' WHERE id=$1", [oid]);
});

test('personalizar: barra de abajo y pestañas de la OT por usuario y por rol', async () => {
  let y = (await req('GET', '/api/yo', { user: 'meca' })).j.yo;
  assert.deepEqual(y.prefsRol.menu.slice(0, 2), ['taller', 'plan'], 'mecánicos: Taller y Plan primero');
  assert.equal(y.config.altaPin, undefined);
  y = (await req('GET', '/api/yo', { user: 'ofi' })).j.yo;
  assert.deepEqual(y.prefsRol.menu, ['citas', 'taller', 'avisos', 'compras']);
  let r = await req('PUT', '/api/yo/preferencias', { user: 'ofi', body: { menu: ['taller', 'citas', 'NO VALE'], ocultos: ['banco'], otPest: ['res', 'docs', 'trab'] } });
  assert.deepEqual(r.j.prefs.menu, ['taller', 'citas']);
  y = (await req('GET', '/api/yo', { user: 'ofi' })).j.yo;
  assert.deepEqual(y.prefs.otPest, ['res', 'docs', 'trab']); assert.deepEqual(y.prefs.ocultos, ['banco']);
  // administración fija el del rol; el que ya ha elegido el suyo lo mantiene hasta «Volver al de mi rol»
  assert.equal((await req('PUT', '/api/admin/preferencias-rol', { user: 'ofi', body: { rol: 'oficina', menu: ['avisos'] } })).code, 403);
  r = await req('PUT', '/api/admin/preferencias-rol', { user: 'jefe', body: { rol: 'oficina', menu: ['avisos', 'taller'] } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  y = (await req('GET', '/api/yo', { user: 'ofi' })).j.yo;
  assert.deepEqual(y.prefsRol.menu, ['avisos', 'taller']); assert.deepEqual(y.prefs.menu, ['taller', 'citas']);
  r = await req('PUT', '/api/yo/preferencias', { user: 'ofi', body: { volverAlRol: true } });
  assert.equal(r.j.prefs.menu, undefined);
  // 04/12/2026: estilo de los iconos de cada usuario
  assert.equal((await req('PUT', '/api/yo/preferencias', { user: 'ofi', body: { iconos: 'senal' } })).j.prefs.iconos, 'senal');
  assert.equal((await req('GET', '/api/yo', { user: 'ofi' })).j.yo.prefs.iconos, 'senal');
  assert.equal((await req('PUT', '/api/yo/preferencias', { user: 'ofi', body: { iconos: 'otro' } })).j.prefs.iconos, undefined, 'un estilo que no existe vuelve al de serie');
  await q("UPDATE tenants SET config = config - 'prefsRol' WHERE slug='a'");
  (await import('../server/tenants.js')).limpiarCacheTenants();
});

test('economía: mano de obra por familia (MO00 antiguo por la descripción)', async () => {
  const ten = await one("SELECT * FROM tenants WHERE slug='a'");
  const mes = new Date().toISOString().slice(0, 7);
  const f = (Codigo, Descripcion, Unidades, Base) => ({ Mes: mes, idOT: '77' + Codigo, NumOT: '1', Fecha: mes + '-05', Codigo, Descripcion, EsMO: '1', Unidades, Precio: '60', Descuento: '0', Base });
  const filas = [f('MO001', 'CAMBIO EMBRAGUE', '3', '180'), f('MO00', 'DIAGNOSIS ELECTRONICA', '1', '60'), f('MO00', 'CAMBIO PASTILLAS FRENO', '1', '60'), f('MO00', 'COSA SIN NOMBRE', '0.5', '30')];
  assert.equal((await req('POST', '/api/ingest/datasets/ots_rentabilidad', { key: KEY, body: { filas } })).j.ok, true);
  const { analisisEconomia } = await import('../server/modules/economia/routes.js');
  const a = await analisisEconomia(ten, mes, 'mes');
  const fm = a.familias;
  assert.equal(fm.lineas, 4); assert.equal(fm.reclasificadas, 2);
  const mec = fm.lista.find(x => x.codigoMO === 'MO001'), diag = fm.lista.find(x => x.codigoMO === 'MO003'), sin = fm.lista.find(x => x.id === 0);
  assert.equal(mec.base, 240); assert.equal(mec.horas, 4); assert.equal(diag.base, 60); assert.equal(sin.base, 30);
  assert.equal(fm.sinFamilia[0].desc, 'COSA SIN NOMBRE');
  await q("DELETE FROM datasets WHERE clave='ots_rentabilidad'").catch(() => {});
});

test('facturas de proveedor por foto: lectura con IA, proveedor por NIF, albaranes, cuadre, duplicada y OneDrive', async () => {
  const ten = await one("SELECT * FROM tenants WHERE slug='a'");
  const pv = await one("INSERT INTO proveedores(tenant_id, origen, origen_id, nombre, nif) VALUES ($1,'gemicar','PFF1','RECAMBIOS PRUEBA SL','B99887766') RETURNING id", [ten.id]);
  const a1 = await one("INSERT INTO albaranes_proveedor(tenant_id, origen, origen_id, proveedor_id, ref_proveedor, fecha, base_cent, total_cent) VALUES ($1,'gemicar','AFF1',$2,'A-101',current_date-5,10000,12100) RETURNING id", [ten.id, pv.id]);
  const a2 = await one("INSERT INTO albaranes_proveedor(tenant_id, origen, origen_id, proveedor_id, ref_proveedor, fecha, base_cent, total_cent) VALUES ($1,'gemicar','AFF2',$2,'A-102',current_date-3,5000,6050) RETURNING id", [ten.id, pv.id]);
  const ff = await import('../server/modules/compras/facturas-foto.js');
  let lecturas = 0;
  ff._fijarLectorPruebas(async () => { lecturas++; return { ok: true, coste: 0.01, datos: { es_factura: true, proveedor: { nombre: 'Recambios Prueba, S.L.', nif: 'ES-B99887766' }, numero: 'F/2026/77', fecha: '2026-11-15', vencimiento: '2026-12-15',
    base: 150, iva: 31.5, retencion: 0, total: 181.5, albaranes: ['A-101', 'A102'], lineas: [{ albaran: 'A-101', referencia: 'X1', descripcion: 'Pastillas', unidades: 1, precio: 100, importe: 100 }], legibilidad: 'buena' } }; });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  assert.equal((await req('POST', '/api/compras/facturas-foto', { user: 'meca', body: { base64: png, tipo: 'image/png' } })).code, 403);
  assert.equal((await req('POST', '/api/compras/facturas-foto', { user: 'ofi', body: { base64: png, tipo: 'text/html' } })).code, 400);
  let r = await req('POST', '/api/compras/facturas-foto', { user: 'ofi', body: { base64: png, tipo: 'image/png', nombre: 'fra.png' } });
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const f = r.j.factura, id = f.id;
  assert.equal(f.estado, 'revisar'); assert.equal(f.proveedorId, pv.id, 'proveedor por el NIF'); assert.equal(f.total, 181.5); assert.equal(f.ref, 'F/2026/77');
  assert.deepEqual(f.albaranes.sort(), [a1.id, a2.id].sort(), 'los albaranes que nombra la factura, marcados');
  assert.equal(r.j.cuadre.totalCuadra, true); assert.equal(r.j.cuadre.diferenciaAlbaranes, 0);
  assert.equal((await req('GET', '/api/compras/facturas-foto/' + id + '/archivo', { user: 'ofi' })).code, 200);
  // no cuadra → no se registra
  const base = { proveedorId: pv.id, ref: 'F/2026/77', fecha: '2026-11-15', vencimiento: '2026-12-15', base: '150', iva: '31,50', retencion: '0', total: '181,50', albaranes: [a1.id, a2.id] };
  assert.equal((await req('PUT', '/api/compras/facturas-foto/' + id, { user: 'ofi', body: Object.assign({}, base, { total: '190', registrar: true }) })).code, 400);
  // ya está en GemiCar → aviso; con forzar se registra
  await q("INSERT INTO facturas_proveedor(tenant_id, origen, origen_id, proveedor_id, numero, ref_proveedor, fecha, total_cent) VALUES ($1,'gemicar','FFG1',$2,'G-55','F-2026-77','2026-11-15',18150)", [ten.id, pv.id]);
  r = await req('PUT', '/api/compras/facturas-foto/' + id, { user: 'ofi', body: Object.assign({}, base, { registrar: true }) });
  assert.equal(r.code, 409); assert.equal(r.j.duplicada.donde, 'gemicar');
  r = await req('PUT', '/api/compras/facturas-foto/' + id, { user: 'ofi', body: Object.assign({}, base, { registrar: true, forzar: true }) });
  assert.equal(r.j.factura.estado, 'registrada'); assert.equal(r.j.factura.enGemicar, 'G-55');
  // a OneDrive por el flujo de la biblioteca (id «fp<id>») y después fuera del VPS
  r = await req('GET', '/api/ingest/biblioteca/pendientes', { key: KEY });
  const pe = r.j.documentos.find(x => x.id === 'fp' + id);
  assert.ok(pe && pe.ruta.startsWith('COMPRAS/FACTURAS PROVEEDOR/2026/RECAMBIOS PRUEBA SL/2026-11-15 F2026'), JSON.stringify(pe));
  assert.equal((await req('GET', '/api/ingest/biblioteca/fp' + id + '/archivo', { key: KEY })).code, 200);
  assert.equal((await req('POST', '/api/ingest/biblioteca/fp' + id + '/copiado', { key: KEY, body: { ruta: 'DOCUMENTACION TALLER/x' } })).code, 400);
  assert.equal((await req('POST', '/api/ingest/biblioteca/fp' + id + '/copiado', { key: KEY, body: { ruta: pe.ruta } })).j.ok, true);
  const arch = (await one('SELECT archivo FROM facturas_proveedor_foto WHERE id=$1', [id])).archivo;
  assert.equal((await import('node:fs')).existsSync(process.env.MEDIOS_DIR + '/' + arch), false, 'ya no está en el VPS');
  assert.ok(!(await req('GET', '/api/ingest/biblioteca/pendientes', { key: KEY })).j.documentos.some(x => x.id === 'fp' + id));
  // otra foto de la misma factura: ya está en la app
  r = await req('POST', '/api/compras/facturas-foto', { user: 'ofi', body: { base64: png, tipo: 'image/png' } });
  assert.equal(r.j.duplicada.donde, 'app');
  assert.equal((await req('POST', '/api/compras/facturas-foto/' + r.j.factura.id + '/anular', { user: 'ofi', body: { motivo: 'repetida' } })).j.ok, true);
  // la IA falla: queda por revisar para rellenarla a mano
  ff._fijarLectorPruebas(async () => ({ ok: false, error: 'Tope de gasto alcanzado' }));
  r = await req('POST', '/api/compras/facturas-foto', { user: 'ofi', body: { base64: png, tipo: 'image/png' } });
  assert.equal(r.j.factura.estado, 'revisar'); assert.match(r.j.factura.lecturaError, /Tope/);
  const lista = (await req('GET', '/api/compras/facturas-foto', { user: 'ofi' })).j.facturas;
  assert.equal(lista[0].estado, 'revisar', 'las de revisar, primero');
  assert.equal(lecturas, 2);
  ff._fijarLectorPruebas(null);
});

test('facturación VERI*FACTU (Verifacti en pruebas): emitir, caída con justificante e incidencia, anular, rectificar, subsanar, webhook, XML, RLS y preparación', async () => {
  const http = await import('node:http');
  const crypto2 = await import('node:crypto');
  process.env.FAC_CLAVE_MAESTRA = crypto2.randomBytes(32).toString('hex');
  // Verifacti falso
  const F = { modo: 'ok', reg: new Map(), porIdem: new Map(), ultimo: null, n: 0 };
  const srv = http.createServer((rq, rs) => {
    let b = ''; rq.on('data', d => { b += d; }); rq.on('end', () => {
      const u = new URL(rq.url, 'http://x'), body = b ? JSON.parse(b) : {};
      const js = (code, o, h = {}) => { rs.writeHead(code, Object.assign({ 'content-type': 'application/json' }, h)); rs.end(JSON.stringify(o)); };
      if (rq.headers.authorization !== 'Bearer vf_test_clavedeprueba1234') return js(401, { error: 'API key ausente o no válida' });
      if (F.modo === 'caida' && u.pathname !== '/verifactu/health') return js(503, { error: 'mantenimiento' });
      if (u.pathname === '/verifactu/health') return js(200, { estado: 'OK' });
      if (F.modo === 'datos400' && u.pathname === '/verifactu/create') return js(400, { error: 'Si la fecha_operacion es posterior a la fecha_expedicion, el campo impuesto debe ser 01 o 03' });
      if (u.pathname === '/verifactu/declaracion') return js(200, { version: '1.4', url: 'https://example.test/decl.pdf' });
      if (['/verifactu/create', '/verifactu/modify', '/verifactu/cancel'].includes(u.pathname)) {
        F.ultimo = { ruta: u.pathname, body };
        const k = rq.headers['idempotency-key'];
        if (k && F.porIdem.has(k)) return js(200, F.porIdem.get(k), { 'idempotent-replayed': 'true' });
        const uuid = 'u-' + (++F.n), clave = body.serie + '|' + body.numero;
        const r = F.modo === 'rechazo' && u.pathname !== '/verifactu/cancel' ? { uuid, estado: 'Incorrecto', codigo_error: '4102', mensaje_error: 'El NIF no está identificado' }
          : { uuid, estado: 'Correcto', serie: 'fe1e_' + body.serie, qr: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', url: 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=x', huella: 'H' + F.n };
        F.reg.set(uuid, r); F.reg.set(clave, r); if (k) F.porIdem.set(k, r);
        return js(200, r);
      }
      if (u.pathname === '/verifactu/status' && rq.method === 'GET') return js(200, F.reg.get(u.searchParams.get('uuid')) || { estado: 'Factura inexistente' });
      if (u.pathname === '/verifactu/status') return js(200, F.reg.get(body.serie + '|' + body.numero) || { estado: 'Factura inexistente' });
      if (u.pathname === '/verifactu/downloadXML') { rs.writeHead(200, { 'content-type': 'application/xml' }); return rs.end('<RegistroAlta><Serie>' + body.serie + '</Serie></RegistroAlta>'); }
      js(404, { error: 'no' });
    });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const { config: cfgSrv } = await import('../server/config.js');
  const antesUrl = cfgSrv.verifactiUrl; cfgSrv.verifactiUrl = 'http://127.0.0.1:' + srv.address().port;
  try {
    assert.equal((await req('GET', '/api/facturacion', { user: 'meca' })).code, 403);
    let r = await req('GET', '/api/facturacion', { user: 'ofi' });
    assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.entorno, 'test'); assert.equal(r.j.puede.emitir, true); assert.equal(r.j.puede.config, false);
    // claves cifradas (solo administración)
    assert.equal((await req('PUT', '/api/facturacion/config/proveedor', { user: 'ofi', body: { entorno: 'test', apiKey: 'vf_test_clavedeprueba1234' } })).code, 403);
    assert.equal((await req('PUT', '/api/facturacion/config/proveedor', { user: 'jefe', body: { entorno: 'test', apiKey: 'vf_prod_x12345678' } })).code, 400);
    assert.equal((await req('PUT', '/api/facturacion/config/proveedor', { user: 'jefe', body: { entorno: 'test', apiKey: 'vf_test_clavedeprueba1234', webhookSecreto: 'secreto-webhook' } })).j.ok, true);
    const fila = await one("SELECT clave_cifrada, clave_pista FROM fac_proveedor WHERE entorno='test'");
    assert.equal(fila.clave_pista, '1234'); assert.ok(!String(fila.clave_cifrada).includes('clavedeprueba'), 'la clave va cifrada');
    r = await req('GET', '/api/facturacion/config', { user: 'jefe' });
    assert.equal(r.j.proveedor.test.pista, '1234'); assert.equal(JSON.stringify(r.j).includes('clavedeprueba'), false);
    r = await req('POST', '/api/facturacion/config/probar', { user: 'jefe', body: { entorno: 'test' } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    // borrador y emisión F1 (material + mano de obra)
    const lineas = [{ tipo: 'mano_obra', descripcion: 'Cambio de pastillas', cantidad: '1.5', precio: '62.80', dto_pct: '10', iva_pct: 21 }, { tipo: 'material', referencia: 'P1', descripcion: 'Pastillas', cantidad: '1', precio: '45.3', iva_pct: 21 }];
    r = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { lineas, receptor: { nif: 'A15022510', nombre: 'CLIENTE PRUEBA SA', direccion: 'C/ Uno 1' }, tipo: 'F1' } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    let b = (await req('GET', '/api/facturacion/borradores/' + r.j.id, { user: 'ofi' })).j.borrador;
    assert.equal(b.totales.base, 130.08, '1,5 × 62,80 − 10 % = 84,78 + 45,30'); assert.equal(b.totales.cuota, 27.32); assert.equal(b.totales.total, 157.4);
    r = await req('POST', '/api/facturacion/borradores/' + b.id + '/emitir', { user: 'ofi' });
    assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.numero, 'TEST-F26-0001'.replace('26', String(new Date().getFullYear()).slice(2))); assert.equal(r.j.envio.estado, 'aceptado');
    const f1 = r.j.facturaId;
    assert.equal(F.ultimo.body.tipo_factura, 'F1'); assert.equal(F.ultimo.body.importe_total, '157.40'); assert.deepEqual(F.ultimo.body.lineas, [{ base_imponible: '130.08', tipo_impositivo: '21', cuota_repercutida: '27.32' }]);
    assert.match(F.ultimo.body.fecha_expedicion, /^\d\d-\d\d-\d{4}$/);
    // inalterable
    await assert.rejects(q('UPDATE fac_facturas SET total_cent=1 WHERE id=$1', [f1]), /no se pueden cambiar/);
    await assert.rejects(q('DELETE FROM fac_facturas WHERE id=$1', [f1]), /no se pueden cambiar/);
    // simplificada por encima del límite → no
    r = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { lineas: [{ tipo: 'material', descripcion: 'X', cantidad: 1, precio: 500 }], tipo: 'F2' } });
    assert.equal((await req('POST', '/api/facturacion/borradores/' + r.j.id + '/emitir', { user: 'ofi' })).code, 400);
    await req('DELETE', '/api/facturacion/borradores/' + r.j.id, { user: 'ofi' });
    // FAC 1.0.4: fecha de operación posterior a hoy → no se admite (ni al guardar ni al emitir)
    {
      const fut = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
      const bo = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { lineas: [{ tipo: 'mano_obra', descripcion: 'Revisión', cantidad: 1, precio: 50 }], receptor: { nif: 'A15022510', nombre: 'CLIENTE PRUEBA SA' }, tipo: 'F1' } });
      const pu = await req('PUT', '/api/facturacion/borradores/' + bo.j.id, { user: 'ofi', body: { fechaOperacion: fut } });
      assert.equal(pu.code, 400); assert.match(pu.j.error, /posterior a hoy/);
      // una fecha futura que ya estaba guardada (de antes del cambio) tampoco se emite
      await q('UPDATE fac_borradores SET fecha_operacion=$1 WHERE id=$2', [fut, bo.j.id]);
      const em = await req('POST', '/api/facturacion/borradores/' + bo.j.id + '/emitir', { user: 'ofi' });
      assert.equal(em.code, 400); assert.match(em.j.error, /posterior a hoy/);
      // factura que el proveedor no admitió (400): «Corregir y enviar» con la fecha de operación buena → se envía como alta
      await q('UPDATE fac_borradores SET fecha_operacion=NULL WHERE id=$1', [bo.j.id]);
      const errAntes = (await req('GET', '/api/facturacion', { user: 'ofi' })).j.contadores.errores;
      F.modo = 'datos400';
      const em2 = await req('POST', '/api/facturacion/borradores/' + bo.j.id + '/emitir', { user: 'ofi' });
      assert.equal(em2.j.envio.estado, 'error_envio', JSON.stringify(em2.j));
      const fx = em2.j.facturaId;
      let ff = (await req('GET', '/api/facturacion/facturas/' + fx, { user: 'ofi' })).j.factura;
      assert.equal(ff.noAdmitida, true); assert.equal(ff.codigo, '400');
      assert.equal((await req('GET', '/api/facturacion', { user: 'ofi' })).j.contadores.errores, errAntes + 1);
      const ayer = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      assert.equal((await req('POST', '/api/facturacion/facturas/' + fx + '/subsanar', { user: 'jefe', body: { fecha_operacion: fut } })).code, 400, 'tampoco posterior a la factura');
      F.modo = 'ok';
      const co = await req('POST', '/api/facturacion/facturas/' + fx + '/subsanar', { user: 'jefe', body: { fecha_operacion: ayer } });
      assert.equal(co.j.ok, true, JSON.stringify(co.j));
      assert.equal(F.ultimo.ruta, '/verifactu/create', 'no existe en Verifacti: va como alta');
      assert.equal(F.ultimo.body.fecha_operacion, ayer.split('-').reverse().join('-'));
      assert.equal(F.ultimo.body.rechazo_previo, undefined);
      ff = (await req('GET', '/api/facturacion/facturas/' + fx, { user: 'ofi' })).j.factura;
      assert.equal(ff.estado, 'aceptado'); assert.equal(ff.noAdmitida, false);
      assert.equal((await req('GET', '/api/facturacion', { user: 'ofi' })).j.contadores.errores, errAntes, 'el alta corregida ya no cuenta como error');
      // 04/12/2026: enviar la factura por correo (n8n falso)
      const correos = [];
      const n8nF = http.createServer((rq, rs) => { let bb = ''; rq.on('data', d => bb += d); rq.on('end', () => { correos.push({ url: rq.url, body: JSON.parse(bb) }); rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
      await new Promise(ok => n8nF.listen(0, '127.0.0.1', ok));
      const cfgAntes = (await one("SELECT config FROM tenants WHERE slug='a'")).config;
      await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'secreto')) WHERE slug='a'", ['http://127.0.0.1:' + n8nF.address().port + '/webhook/reyman-app-acciones']);
      (await import('../server/tenants.js')).limpiarCacheTenants();
      try {
        assert.equal((await req('POST', '/api/facturacion/facturas/' + fx + '/correo', { user: 'ofi', body: { para: 'mal' } })).code, 400);
        const ce = await req('POST', '/api/facturacion/facturas/' + fx + '/correo', { user: 'ofi', body: { para: 'cliente@prueba.test' } });
        assert.equal(ce.j.ok, true, JSON.stringify(ce.j));
        const m = correos.pop();
        assert.equal(m.url, '/webhook/reyman-app-correo'); assert.equal(m.body.para, 'cliente@prueba.test');
        assert.equal(m.body.adjuntos.length, 1); assert.equal(m.body.adjuntos[0].tipo, 'application/pdf');
        assert.equal(Buffer.from(m.body.adjuntos[0].base64, 'base64').slice(0, 4).toString(), '%PDF');
        assert.equal((await req('GET', '/api/facturacion/facturas/' + fx, { user: 'ofi' })).j.correo.enviadoA, 'cliente@prueba.test');
        assert.match(m.body.texto, /Te enviamos adjunta la factura/); assert.doesNotMatch(m.body.texto, /IBAN/);
        const wa = await req('POST', '/api/facturacion/facturas/' + fx + '/whatsapp', { user: 'ofi', body: { telefono: '600000001' } });
        assert.equal(wa.code, 400); assert.match(wa.j.error, /reales/, 'en pruebas no hay PDF archivado: solo por correo');
        // texto propio y datos bancarios (Ajustes) si el cliente paga por transferencia
        assert.equal((await req('PUT', '/api/facturacion/config/ajustes', { user: 'jefe', body: { correo: { iban: 'ES00 1234' } } })).code, 400);
        assert.equal((await req('PUT', '/api/facturacion/config/ajustes', { user: 'jefe', body: { correo: { asunto: 'Su factura {numero}', texto: 'Estimado {cliente}, factura {numero}{ OT ot} por {importe} €.', iban: 'es91 2100 0418 4502 0005 1332', titular: 'TALLER PRUEBA SL' } } })).j.ok, true);
        assert.equal((await req('GET', '/api/facturacion/config', { user: 'jefe' })).j.ajustes.correo.iban, 'ES91 2100 0418 4502 0005 1332');
        await q("INSERT INTO clientes(tenant_id, codigo, nombre, nif, forma_pago, email) VALUES ((SELECT id FROM tenants WHERE slug='a'), 'CTRF1', 'CLIENTE PRUEBA SA', 'A15022510', 'TRANSFERENCIA 30 DIAS', 'pagos@prueba.test')");
        const fi = (await req('GET', '/api/facturacion/facturas/' + fx, { user: 'ofi' })).j.correo;
        assert.equal(fi.email, 'pagos@prueba.test', 'el correo de la ficha del cliente'); assert.equal(fi.transferencia, true);
        assert.equal((await req('POST', '/api/facturacion/facturas/' + fx + '/correo', { user: 'ofi', body: { para: fi.email } })).j.ok, true);
        const m2 = correos.pop();
        assert.match(m2.body.asunto, /^Su factura /); assert.match(m2.body.texto, /^Estimado CLIENTE PRUEBA SA, factura .+ por \d+,\d\d €\./);
        assert.doesNotMatch(m2.body.texto, / OT/, 'sin OT no sale el trozo opcional');
        assert.match(m2.body.texto, /IBAN: ES91 2100 0418 4502 0005 1332/); assert.match(m2.body.texto, /Titular: TALLER PRUEBA SL/);
        await q("DELETE FROM clientes WHERE codigo='CTRF1'");
      } finally {
        await q('UPDATE tenants SET config=$1 WHERE slug=$2', [cfgAntes, 'a']); (await import('../server/tenants.js')).limpiarCacheTenants();
        n8nF.close();
      }
    }
    // caída: justificante provisional y reenvío con incidencia = S
    F.modo = 'caida';
    r = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { lineas: [{ tipo: 'mano_obra', descripcion: 'Diagnosis', cantidad: 1, precio: 50 }], tipo: 'F2' } });
    r = await req('POST', '/api/facturacion/borradores/' + r.j.id + '/emitir', { user: 'ofi' });
    assert.equal((r.j.envio || {}).estado, 'error_envio', JSON.stringify(r.j)); const f2 = r.j.facturaId;
    let d = (await req('GET', '/api/facturacion/facturas/' + f2, { user: 'ofi' })).j;
    assert.equal(d.factura.estado, 'error_envio'); assert.equal(d.factura.incidencia, true);
    const pdf = await req('GET', '/api/facturacion/facturas/' + f2 + '/pdf', { user: 'ofi' });
    assert.equal(pdf.code, 200); assert.match(pdf.r.headers['content-type'], /pdf/);
    F.modo = 'ok';
    r = await req('POST', '/api/facturacion/registros/' + d.factura.registroId + '/reintentar', { user: 'ofi' });
    assert.equal(r.j.estado, 'aceptado', JSON.stringify(r.j)); assert.equal(F.ultimo.body.incidencia, 'S');
    // anular (administración)
    assert.equal((await req('POST', '/api/facturacion/facturas/' + f2 + '/anular', { user: 'ofi', body: { motivo: 'x' } })).code, 403);
    r = await req('POST', '/api/facturacion/facturas/' + f2 + '/anular', { user: 'jefe', body: { motivo: 'Error de cliente' } });
    assert.equal(r.j.envio.estado, 'aceptado'); assert.equal(F.ultimo.ruta, '/verifactu/cancel');
    assert.equal((await req('GET', '/api/facturacion/facturas/' + f2, { user: 'ofi' })).j.factura.anulada, true);
    // libro de facturas emitidas (CSV para la gestoría): una fila por factura, base y cuota por IVA, anuladas marcadas
    r = await app.inject({ method: 'GET', url: '/api/facturacion/libro.csv?desde=2000-01-01&hasta=2100-12-31', headers: { host: 'a.test', cookie: cookies.ofi } });
    assert.equal(r.statusCode, 200); assert.match(r.headers['content-type'], /text\/csv/);
    assert.match(r.body, /Base 21 %;Cuota 21 %/); assert.match(r.body, /TEST-F\d\d-0001;.*;130,08;27,32;/); assert.match(r.body, /;SÍ;/, 'la anulada va marcada');
    assert.equal((await req('GET', '/api/facturacion/libro.csv', { user: 'ofi' })).code, 400, 'sin periodo no');
    // una OT se factura en un solo sitio: la segunda factura de la misma OT pide confirmación
    const { yaFacturadas } = await import('../server/modules/facturacion/emision.js');
    const ten0 = await one("SELECT * FROM tenants WHERE slug='a'");
    const filaOt = await one("SELECT (900000000 + o.id)::text AS origen_id FROM ots o WHERE o.tenant_id=$1 AND o.origen='app' ORDER BY o.id LIMIT 1", [ten0.id]);
    assert.ok(filaOt, 'hay una OT de la app');
    {
      const bo = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { otRefs: [filaOt.origen_id], lineas: [{ tipo: 'material', descripcion: 'PIEZA OT', cantidad: 1, precio: 10 }], tipo: 'F2' } });
      assert.equal(bo.j.ok, true, JSON.stringify(bo.j));
      {
        const e1 = await req('POST', '/api/facturacion/borradores/' + bo.j.id + '/emitir', { user: 'ofi', body: { confirmarDuplicada: true } });
        assert.equal(e1.j.ok, true, JSON.stringify(e1.j));
        assert.ok((await yaFacturadas(ten0, [filaOt.origen_id], 'test')).some(x => x.startsWith('la factura')), 'la OT ya consta facturada');
        const bo2 = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { otRefs: [filaOt.origen_id], lineas: [{ tipo: 'material', descripcion: 'PIEZA OT', cantidad: 1, precio: 10 }], tipo: 'F2' } });
        const e2 = await req('POST', '/api/facturacion/borradores/' + bo2.j.id + '/emitir', { user: 'ofi' });
        assert.equal(e2.code, 409); assert.equal(e2.j.confirmar, 'duplicada'); assert.match(e2.j.error, /dos veces/);
        await req('DELETE', '/api/facturacion/borradores/' + bo2.j.id, { user: 'ofi' });
      }
    }
    // 30/11/2026: presupuesto aceptado en parte → albarán de la app (solo lo aceptado) → factura de uno o varios albaranes
    {
      const otApp = Number(filaOt.origen_id) - 900000000;
      const pr = await req('POST', '/api/materiales/presupuestos', { user: 'ofi', body: { otId: otApp, fechaPrevista: '2026-12-02', lineas: [
        { tipo: 'material', ref: 'F1', desc: 'filtro', uds: 1, precio: 20, dto: 0, uid: 'ua1' }, { tipo: 'mo', desc: 'cambiar filtro', uds: 0.5, precio: 60, dto: 0, uid: 'ua2' }, { tipo: 'material', ref: 'E1', desc: 'escobilla', uds: 2, precio: 10, dto: 0, uid: 'ua3' }] } });
      assert.equal(pr.j.ok, true, JSON.stringify(pr.j));
      assert.equal((await req('POST', '/api/materiales/presupuestos/' + pr.j.id + '/respuesta', { user: 'ofi', body: { respuesta: 'aceptado', nota: 'por teléfono', noAceptadas: ['ua1', 'ua2', 'ua3'] } })).code, 400, 'si no acepta nada, es «no lo acepta»');
      const ac = await req('POST', '/api/materiales/presupuestos/' + pr.j.id + '/respuesta', { user: 'ofi', body: { respuesta: 'aceptado', nota: 'por teléfono', noAceptadas: ['ua3', 'nada'], motivos: { ua3: 'ya las cambió' } } });
      assert.equal(ac.j.ok, true, JSON.stringify(ac.j));
      const pg = (await req('GET', '/api/materiales/presupuestos/' + pr.j.id, { user: 'ofi' })).j.presupuesto;
      assert.deepEqual(pg.respuesta.noAceptadas, ['ua3']); assert.equal(pg.respuesta.motivos.ua3, 'ya las cambió');
      const al = await req('POST', '/api/albaranes', { user: 'ofi', body: { ot: filaOt.origen_id, presupuestos: [pr.j.id] } });
      assert.equal(al.j.ok, true, JSON.stringify(al.j));
      let a1 = (await req('GET', '/api/albaranes/' + al.j.id, { user: 'ofi' })).j.albaran;
      assert.deepEqual(a1.lineas.map(l => l.desc), ['FILTRO', 'CAMBIAR FILTRO'], 'sin lo que no aceptó'); assert.equal(a1.totales.base, 50); assert.equal(a1.estado, 'abierto');
      // se completa en la rejilla y se guarda
      a1.lineas.push({ tipo: 'mo', desc: 'ajuste', uds: 1, precio: 10, dto: 0 });
      assert.equal((await req('PUT', '/api/albaranes/' + al.j.id, { user: 'ofi', body: { lineas: a1.lineas, km: '123456' } })).j.ok, true);
      a1 = (await req('GET', '/api/albaranes/' + al.j.id, { user: 'ofi' })).j.albaran;
      assert.equal(a1.totales.base, 60); assert.equal(a1.km, 123456);
      // un segundo albarán vacío en la misma OT (varios por OT)
      const al2 = await req('POST', '/api/albaranes', { user: 'ofi', body: { ot: filaOt.origen_id } });
      await req('PUT', '/api/albaranes/' + al2.j.id, { user: 'ofi', body: { lineas: [{ tipo: 'material', ref: 'X9', desc: 'bombilla', uds: 1, precio: 5, dto: 0 }] } });
      assert.equal((await req('GET', '/api/albaranes?ot=' + filaOt.origen_id, { user: 'ofi' })).j.albaranes.length, 2);
      assert.ok((await req('GET', '/api/albaranes?abiertos=1', { user: 'ofi' })).j.albaranes.length >= 2);
      // factura de los dos albaranes juntos
      const fb = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { albaranes: [al.j.id, al2.j.id] } });
      assert.equal(fb.j.ok, true, JSON.stringify(fb.j));
      const bd = (await req('GET', '/api/facturacion/borradores/' + fb.j.id, { user: 'ofi' })).j.borrador;
      assert.deepEqual(bd.origen.albaranes.map(Number).sort(), [al.j.id, al2.j.id].sort()); assert.equal(bd.lineas.filter(l => l.tipo === 'libre').length, 2, 'una cabecera por albarán');
      // la OT ya tiene una factura de la app: avisa de que se cobraría dos veces y hay que confirmarlo
      const ef0 = await req('POST', '/api/facturacion/borradores/' + fb.j.id + '/emitir', { user: 'ofi' });
      assert.equal(ef0.code, 409); assert.equal(ef0.j.confirmar, 'duplicada');
      const ef = await req('POST', '/api/facturacion/borradores/' + fb.j.id + '/emitir', { user: 'ofi', body: { confirmarDuplicada: true } });
      assert.equal(ef.j.ok, true, JSON.stringify(ef.j));
      assert.equal((await req('GET', '/api/albaranes/' + al.j.id, { user: 'ofi' })).j.albaran.estado, 'abierto', 'en pruebas los albaranes siguen abiertos');
      // en producción quedan facturados y bloqueados
      const { marcarAlbaranesFacturados } = await import('../server/modules/materiales/albaranes.js');
      await marcarAlbaranesFacturados(ten0.id, [al.j.id], { id: ef.j.facturaId, numero: ef.j.numero });
      assert.equal((await req('PUT', '/api/albaranes/' + al.j.id, { user: 'ofi', body: { notas: 'x' } })).code, 409);
      assert.equal((await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { albaranes: [al.j.id] } })).code, 409, 'no se factura dos veces');
      const segA = (await req('GET', '/api/taller/' + filaOt.origen_id + '/seguimiento', { user: 'ofi' })).j;
      assert.equal(segA.albaranesApp.length, 2); assert.ok(segA.facturasApp.length >= 1);
      const pdfA = await req('GET', '/api/albaranes/' + al2.j.id + '/pdf', { user: 'ofi' });
      assert.equal(pdfA.code, 200, pdfA.body.slice(0, 200)); assert.match(pdfA.r.headers['content-type'], /pdf/);
    }
    // declaración responsable: pública, con todos los apartados, la versión vigente es la última del historial
    const { FAC_VERSION, DECLARACIONES } = await import('../server/modules/facturacion/declaracion.js');
    assert.equal(DECLARACIONES[DECLARACIONES.length - 1].version, FAC_VERSION, 'cada versión del módulo de facturación tiene su declaración');
    r = await app.inject({ method: 'GET', url: '/declaracion-responsable', headers: { host: 'a.test' } });
    assert.equal(r.statusCode, 200); assert.match(r.headers['content-type'], /html/);
    for (const k of ['1.a', '1.b', '1.c', '1.d', '1.e', '1.f', '1.g', '1.h', '1.i', '1.j', '1.k', '1.l', '2.a', '2.b', '2.c']) assert.ok(r.body.includes('<b>' + k + ')</b>'), 'apartado ' + k);
    assert.match(r.body, /B80489222/); assert.ok(r.body.includes(FAC_VERSION));
    assert.equal((await app.inject({ method: 'GET', url: '/declaracion-responsable/historico', headers: { host: 'a.test' } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/declaracion-responsable/0.0.1', headers: { host: 'a.test' } })).statusCode, 404);
    assert.equal((await req('GET', '/api/facturacion', { user: 'ofi' })).j.facVersion, FAC_VERSION);
    // el PDF de la factura lleva la garantía y la protección de datos
    const { datosFactura, htmlFactura } = await import('../server/modules/facturacion/pdf.js');
    const hf = await htmlFactura(ten0, await datosFactura(ten0.id, f1));
    assert.match(hf.html, /2\.000 Km/); assert.match(hf.html, /PROTECCIÓN DATOS/);
    // rectificativa por diferencias (abono)
    r = await req('POST', '/api/facturacion/facturas/' + f1 + '/rectificar', { user: 'jefe', body: { modo: 'I', motivo: 'Devolución' } });
    b = (await req('GET', '/api/facturacion/borradores/' + r.j.borrador, { user: 'jefe' })).j.borrador;
    assert.equal(b.tipo, 'R4'); assert.equal(b.totales.total, -157.4);
    r = await req('POST', '/api/facturacion/borradores/' + b.id + '/emitir', { user: 'jefe' });
    assert.equal(r.j.envio.estado, 'aceptado', JSON.stringify(r.j)); assert.match(r.j.numero, /^TEST-R\d\d-0001$/);
    assert.equal(F.ultimo.body.tipo_rectificativa, 'I'); assert.equal(F.ultimo.body.facturas_rectificadas[0].numero, '0001');
    // rechazo y subsanación
    F.modo = 'rechazo';
    r = await req('POST', '/api/facturacion/borradores', { user: 'ofi', body: { lineas, receptor: { nif: 'B80489222', nombre: 'NOMBRE MAL' } } });
    r = await req('POST', '/api/facturacion/borradores/' + r.j.id + '/emitir', { user: 'ofi' });
    assert.equal(r.j.envio.estado, 'rechazado'); const f3 = r.j.facturaId;
    assert.ok(await one("SELECT 1 FROM avisos WHERE categoria='facturacion' AND ref LIKE $1", ['fac:' + f3 + ':%']), 'aviso del rechazo');
    F.modo = 'ok';
    r = await req('POST', '/api/facturacion/facturas/' + f3 + '/subsanar', { user: 'jefe', body: { nombre: 'TALLERES REYMAN SL' } });
    assert.equal(r.j.envio.estado, 'aceptado', JSON.stringify(r.j)); assert.equal(F.ultimo.ruta, '/verifactu/modify'); assert.equal(F.ultimo.body.nombre, 'TALLERES REYMAN SL'); assert.equal(F.ultimo.body.rechazo_previo, 'S');
    // subsanar una aceptada sin errores también se puede (rechazo_previo N)
    r = await req('POST', '/api/facturacion/facturas/' + f1 + '/subsanar', { user: 'jefe', body: { nombre: 'CLIENTE CORREGIDO' } });
    assert.equal(r.j.envio.estado, 'aceptado', JSON.stringify(r.j)); assert.equal(F.ultimo.body.rechazo_previo, 'N');
    // webhook firmado
    const uuidF1 = (await req('GET', '/api/facturacion/facturas/' + f1, { user: 'ofi' })).j.envios[0].eventos.pop().uuid;
    const cuerpo = JSON.stringify({ uuid: uuidF1, estado: 'Correcto' });
    const { ultimoWebhook } = await import('../server/modules/facturacion/emision.js');
    const tA = (await one("SELECT id FROM tenants WHERE slug='a'")).id;
    const esperaWh = async antes => { for (let i = 0; i < 50; i++) { await new Promise(s => setTimeout(s, 100)); const u = ultimoWebhook(tA); if (u && u !== antes && u.procesados) return u; } return ultimoWebhook(tA); };
    // sin firma: contesta 200 enseguida y confirma el estado preguntando a Verifacti
    r = await req('POST', '/api/facturacion/webhook/verifacti', { body: cuerpo, ct: 'application/json' });
    assert.equal(r.code, 200);
    let wh = await esperaWh(); assert.equal(wh.firmado, false); assert.equal(wh.procesados, 1, JSON.stringify(wh));
    const firma = crypto2.createHmac('sha256', 'secreto-webhook').update(cuerpo).digest('hex');
    r = await app.inject({ method: 'POST', url: '/api/facturacion/webhook/verifacti', payload: cuerpo, headers: { host: 'a.test', 'content-type': 'application/json', 'x-verifacti-signature': firma } });
    assert.equal(r.statusCode, 200);
    wh = await esperaWh(wh); assert.equal(wh.firmado, true); assert.equal(wh.procesados, 1, JSON.stringify(wh));
    // consulta de respaldo y XML en la tarea de cada minuto
    const { tareaFacturacion, consultarRegistro } = await import('../server/modules/facturacion/emision.js');
    const ten = await one("SELECT * FROM tenants WHERE slug='a'");
    await consultarRegistro(ten, (await req('GET', '/api/facturacion/facturas/' + f1, { user: 'ofi' })).j.envios[0].id);
    await tareaFacturacion(ten);
    assert.ok(Number((await one('SELECT count(*) n FROM fac_xml')).n) >= 4, 'XML guardados');
    r = await req('GET', '/api/ingest/biblioteca/pendientes', { key: KEY });
    assert.ok(r.j.documentos.some(x => /^fx\d+$/.test(x.id) && x.ruta.startsWith('FACTURACION/VERIFACTU/PRUEBAS/')), 'XML a OneDrive');
    // pruebas con botón
    r = await req('POST', '/api/facturacion/preparacion/lanzar', { user: 'jefe', body: { clave: 'concurrencia' } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    r = await req('POST', '/api/facturacion/preparacion/lanzar', { user: 'jefe', body: { clave: 'idempotencia' } });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    await tareaFacturacion(ten);
    r = await req('GET', '/api/facturacion/preparacion', { user: 'jefe' });
    const P = Object.fromEntries(r.j.pruebas.map(p => [p.clave, p.ok]));
    for (const k of ['f1', 'f2', 'r_i', 'anulacion', 'subsanacion', 'caida', 'idempotencia', 'concurrencia', 'webhook', 'xml']) assert.equal(P[k], true, 'prueba ' + k);
    assert.equal(r.j.listo, false); assert.equal(r.j.log.ok, true, 'registro legal encadenado sin huecos');
    // paso a producción: no está en la lista / falta la lista en verde
    assert.equal((await req('POST', '/api/facturacion/produccion', { user: 'jefe', body: { frase: 'ACTIVAR FACTURACION REAL', codigo: '000000' } })).code, 403);
    // seguir la numeración del programa anterior: solo quien puede pasar a producción, y solo en producción
    assert.equal((await req('POST', '/api/facturacion/config/serie-continuar', { user: 'jefe', body: { tipo: 'ordinaria', codigo: '26', siguiente: 261095 } })).code, 403);
    // RLS: con el rol de facturación, otro taller no ve nada aunque el SQL no filtre
    const c = await pool.connect();
    try {
      await c.query('BEGIN'); await c.query("SELECT set_config('app.tenant_id', (SELECT id::text FROM tenants WHERE slug='b'), true)"); await c.query('SET LOCAL ROLE fac_app');
      assert.equal(Number((await c.query('SELECT count(*) n FROM fac_facturas')).rows[0].n), 0);
      await c.query('ROLLBACK');
    } finally { c.release(); }
    assert.equal((await req('GET', '/api/facturacion/facturas', { user: 'otro', host: 'b.test' })).j.facturas.length, 0);
    // vaciar pruebas
    r = await req('POST', '/api/facturacion/vaciar-pruebas', { user: 'jefe' });
    assert.equal(r.j.ok, true, JSON.stringify(r.j));
    assert.equal(Number((await one("SELECT count(*) n FROM fac_facturas WHERE entorno='test'")).n), 0);
  } finally { cfgSrv.verifactiUrl = antesUrl; srv.close(); }
});

test('PDF: un solo navegador, varios a la vez por turnos', async () => {
  const { htmlAPdf } = await import('../server/modules/taller/mantenimiento.js');
  const pdfs = await Promise.all([1, 2, 3, 4].map(n => htmlAPdf('<html><body><h1>Documento ' + n + '</h1></body></html>', { sinPie: true })));
  for (const p of pdfs) assert.equal(p.subarray(0, 5).toString(), '%PDF-');
});

test('Reyman Connect: libro de mantenimiento por matrícula, solo con la clave de n8n, sin precios ni números de OT', async () => {
  const env = (tipo, csv) => req('POST', `/api/ingest/datasets/maestro_${tipo}.csv`, { key: KEY, body: csv, ct: 'text/csv' });
  await env('clientes', 'idCliente;CodigoCliente;NombreCliente;CIF;Telefono;Telefono2;EmailCliente;PaisCliente;TipoPersona;FechaAlta;FechaModificacion\n8801;8801;CLIENTE LIBRO;;;;;;0;2020-01-01;');
  await env('vehiculos', 'idVehiculo;Matricula;Bastidor;Marca;Modelo;FechaModificacion\n8901;1111LBR;;SEAT;LEON 1.5 TSI;2024-01-01');
  await env('titulares', 'idVehiculoClientes;idVehiculo;idCliente;Baja\n8801;8901;8801;0');
  await env('ots', 'idOT;Serie;NumOrden;idCliente;idVehiculo;Km;FechaEntrada;Estado;idSituacionesOt\n' +
    '88001;A;248801;8801;8901;30000;2024-03-10 09:00:00;1;16\n88002;A;258802;8801;8901;45000;2025-03-12 09:00:00;1;16\n88003;A;258803;8801;8901;52000;2025-09-01 09:00:00;1;16\n' +
    '88004;A;258804;8801;8901;60000;2099-01-01 09:00:00;0;3');
  await env('ot_lineas', 'idLinea;idOT;CodigoArticulo;Descripcion;Unidades;Precio;Descuento;PorcentajeIva;TipoArticulo;IvaAlbaran\n' +
    '88101;88001;ACE5W30;ACEITE 5W30;4.5;9.9;0;21;RE;21\n88102;88001;FA1;FILTRO ACEITE;1;12;0;21;RE;21\n88103;88001;MO;SERV DE INSPECCION/MANTENIMIENTO 15000KM/12M;1;80;0;21;MO;21\n' +
    '88104;88002;ACE5W30;ACEITE 5W30;4.5;9.9;0;21;RE;21\n88105;88002;FA1;FILTRO ACEITE;1;12;0;21;RE;21\n88106;88002;FAI;FILTRO AIRE;1;20;0;21;RE;21\n88107;88002;MO;SERV DE INSPECCION/MANTENIMIENTO 15000KM/12M;1;80;0;21;MO;21\n' +
    '88108;88003;PD1;PASTILLAS FRENO DELANTERAS;1;45;0;21;RE;21\n' +
    '88109;88004;X;CITA FUTURA;1;1;0;21;RE;21');
  const url = '/api/ingest/libro-connect?mats=1111-lbr,9999ZZZ';
  assert.equal((await app.inject({ method: 'GET', url, headers: { host: 'a.test' } })).statusCode, 401, 'sin clave no');
  const r = await app.inject({ method: 'GET', url, headers: { host: 'a.test', 'x-api-key': KEY } });
  assert.equal(r.statusCode, 200, r.body);
  const j = JSON.parse(r.body);
  assert.deepEqual(Object.keys(j.libros), ['1111LBR'], 'la matrícula que no existe no sale');
  const L = j.libros['1111LBR'];
  assert.equal(L.visitas, 3, 'la cita futura no cuenta');
  assert.equal(L.servicios, 2);
  assert.equal(L.mantenimiento[0].fecha, '2025-09-01');
  assert.ok(L.proximo && L.proximo.fecha.startsWith('2026-03'), JSON.stringify(L.proximo));
  assert.ok(L.revision && L.revision.ultima.fecha === '2025-03-12', JSON.stringify(L.revision));
  assert.ok(!/precio|importe|_cent|"ot"|24880|25880/i.test(r.body), 'sin precios ni números de OT');
  // otro taller no ve los coches de este
  const o = await app.inject({ method: 'GET', url, headers: { host: 'b.test', 'x-api-key': KEY2 } });
  assert.deepEqual(JSON.parse(o.body).libros, {});
  assert.equal((await app.inject({ method: 'GET', url: '/api/ingest/libro-connect', headers: { host: 'a.test', 'x-api-key': KEY } })).statusCode, 400);
});

test('libro de mantenimiento de la OT: sin historial_vehiculos de GemiCar sale de las OT propias (01/12/2026)', async () => {
  // coche 1111LBR del test anterior: tiene OT importadas pero no está en vehiculo_historial
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '950', NumOT: '261950', idSituacion: '8', Estado: '0', Matricula: '6626-KYW', Marca: 'MERCEDES', Modelo: 'GLC 220 D' },
    { idOT: '951', NumOT: '261951', idSituacion: '8', Estado: '0', Matricula: '1111-LBR', Marca: 'SEAT', Modelo: 'LEON' }] } });
  assert.equal(await one("SELECT 1 FROM vehiculo_historial WHERE matricula='1111LBR'"), null);
  const g = await req('GET', '/api/taller/951/mantenimiento', { user: 'jefe' });
  assert.equal(g.j.ok, true, JSON.stringify(g.j));
  assert.equal(g.j.libro.visitas, 3, 'antes daba 0 y el PDF decía «Este coche no tiene historial en el taller»');
  // el que sí tiene historial de GemiCar lo sigue viendo igual
  assert.equal((await req('GET', '/api/taller/950/mantenimiento', { user: 'jefe' })).j.libro.visitas, 3);
});

test('vista MEC con el mismo usuario (x-vista: mec) y indicadores de Taller en las preferencias', async () => {
  const yo = async extra => JSON.parse((await app.inject({ method: 'GET', url: '/api/yo', headers: Object.assign({ host: 'a.test', cookie: cookies.jefe }, extra || {}) })).body);
  const adm = await yo();
  assert.equal(adm.yo.vista, 'adm'); assert.equal(adm.yo.puedeVista, true); assert.ok(adm.yo.permisos.includes('*'));
  const mec = await yo({ 'x-vista': 'mec' });
  assert.equal(mec.yo.vista, 'mec'); assert.equal(mec.yo.puedeVista, true, 'puede volver a ADM');
  assert.ok(!mec.yo.permisos.includes('*') && mec.yo.permisos.includes('tiempos.fichar') && !mec.yo.permisos.includes('admin.usuarios'));
  assert.ok(!mec.modulos.some(m => m.id === 'admin'), 'sin Ajustes en la vista MEC');
  const r = await app.inject({ method: 'GET', url: '/api/admin/usuarios', headers: { host: 'a.test', cookie: cookies.jefe, 'x-vista': 'mec' } });
  assert.equal(r.statusCode, 403, 'en MEC no tiene los permisos de administración');
  // el mecánico no cambia con la cabecera
  const m = JSON.parse((await app.inject({ method: 'GET', url: '/api/yo', headers: { host: 'a.test', cookie: cookies.meca, 'x-vista': 'mec' } })).body);
  assert.equal(m.yo.puedeVista, false); assert.equal(m.yo.vista, 'adm');
  // indicadores: cada vista los suyos; «volver a los de serie» los borra
  const p = await req('PUT', '/api/yo/preferencias', { user: 'jefe', body: { kpisAdm: ['plazas', 'llamadas'], kpisMec: ['mishoras'] } });
  assert.deepEqual(p.j.prefs.kpisAdm, ['plazas', 'llamadas']); assert.deepEqual(p.j.prefs.kpisMec, ['mishoras']);
  const s = await req('PUT', '/api/yo/preferencias', { user: 'jefe', body: { kpisDeSerie: true } });
  assert.ok(!('kpisAdm' in s.j.prefs) && !('kpisMec' in s.j.prefs));
});

test('citas para n8n: calendario de Outlook y ocupación por día salen de la app (GemiCar y app, con el día cambiado en la app)', async () => {
  const cal = await req('GET', '/api/ingest/citas/calendario', { key: KEY });
  assert.equal(cal.j.ok, true, JSON.stringify(cal.j)); assert.ok(Array.isArray(cal.j.ots));
  for (const o of cal.j.ots) assert.ok('idOT' in o && 'idSituacion' in o && 'FechaEntrada' in o && 'Matricula' in o);
  const oc = await req('GET', '/api/ingest/citas/ocupacion', { key: KEY });
  assert.equal(oc.j.ok, true, JSON.stringify(oc.j)); assert.equal(typeof oc.j.dias, 'object');
  assert.equal((await req('GET', '/api/ingest/citas/ocupacion', {})).code, 401, 'sin clave no');
});

test('el asistente de WhatsApp apunta la cita en la app en situación 02 y no la duplica', async () => {
  await one(`UPDATE tenants SET config = jsonb_set(jsonb_set(COALESCE(config,'{}'::jsonb), '{taller}', COALESCE(config->'taller','{}'::jsonb)), '{taller,situaciones,3}', '["02 PENDIENTE CONFIRMAR FECHA"]'::jsonb) WHERE slug='a' RETURNING id`);
  (await import('../server/tenants.js')).limpiarCacheTenants();
  const body = { nombre: 'Cliente Asistente', telefono: '+34 611 222 333', matricula: '9999 zzz', fecha: '2099-03-04', hora: '9:00', motivo: 'Revisión' };
  const r = await req('POST', '/api/ingest/citas/crear', { key: KEY, body });
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.situacion, '3', 'la situación «02 …» (id 3 en Reyman)');
  const o = await one('SELECT o.situacion, o.entrada, o.origen, c.nombre FROM ots o JOIN clientes c ON c.id=o.cliente_id WHERE o.id=$1', [Number(r.j.id) - 900000000]);
  assert.equal(o.situacion, '3'); assert.equal(o.nombre, 'CLIENTE ASISTENTE');
  assert.equal(new Date(o.entrada).toISOString(), '2099-03-04T08:00:00.000Z', '9:00 en Madrid');
  const otra = await req('POST', '/api/ingest/citas/crear', { key: KEY, body });
  assert.equal(otra.j.ya, true); assert.equal(otra.j.id, r.j.id, 'no duplica');
  assert.ok(await one("SELECT 1 FROM avisos WHERE ref=$1", ['auto:cita-asistente:' + r.j.id]), 'aviso a la oficina');
  assert.equal((await req('POST', '/api/ingest/citas/crear', { body })).code, 401, 'sin clave no');
  // listado de OT abiertas en CSV para n8n (formato de OFICINA2)
  const csv = await app.inject({ method: 'GET', url: '/api/ingest/listados/ots_abiertas.csv', headers: { host: 'a.test', 'x-api-key': KEY } });
  assert.equal(csv.statusCode, 200); assert.match(csv.headers['content-type'], /text\/csv/);
  assert.ok(csv.body.split('\r\n')[0].split(';').includes('NumOT'), 'cabecera con las columnas de GemiCar');
  assert.equal((await app.inject({ method: 'GET', url: '/api/ingest/listados/ots_abiertas.csv', headers: { host: 'a.test' } })).statusCode, 401);
});
