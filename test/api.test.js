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
}).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}'), r }));
async function login(user, pin = '1234', host = 'a.test') {
  const r = await req('POST', '/api/crear-pin', { body: { usuario: user, pin }, host });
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

test('cada rol ve solo sus módulos', async () => {
  const mods = async u => (await req('GET', '/api/yo', { user: u })).j.modulos.map(m => m.id).join(',');
  assert.equal(await mods('jefe'), 'avisos,gestion,taller,personal,jornada,biblioteca,tiempos,indicadores,economia,asistente,admin,ayuda', 'administración ve Jornada aunque esté oculta');
  assert.equal(await mods('ofi'), 'avisos,gestion,taller,personal,biblioteca,tiempos,indicadores,asistente,ayuda');
  assert.equal(await mods('meca'), 'taller,personal,biblioteca,ayuda', 'los mecánicos no ven los indicadores');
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
  await q("UPDATE fichajes SET inicio='2026-10-28T08:00:00+01:00' WHERE id=$1", [act.id]);
  assert.equal(await cerrarOlvidos(new Date('2026-10-28T15:50:00+01:00')), 0);
  assert.equal(await cerrarOlvidos(new Date('2026-10-28T15:56:00+01:00')), 1);
  const f = await one('SELECT * FROM fichajes WHERE id=$1', [act.id]);
  assert.equal(f.cierre, 'auto'); assert.equal(new Date(f.fin).toISOString(), '2026-10-28T14:55:00.000Z');
  assert.ok(await one("SELECT 1 FROM avisos WHERE ref=$1 AND estado='pendiente'", ['fich:' + act.id]));
  assert.equal((await req('GET', '/api/tiempos/yo', { user: 'meca' })).j.autoSinRevisar, 1);
  // empezado después de las 15:55 (horas extra): se para a las 4 horas
  const { limiteCierre } = await import('../server/modules/tiempos/routes.js');
  assert.equal(limiteCierre({}, '2026-10-28T17:00:00+01:00').toISOString(), '2026-10-28T20:00:00.000Z');
  assert.equal(limiteCierre({ tiempos: { cierre: '14:30' } }, '2026-10-28T08:00:00+01:00').toISOString(), '2026-10-28T13:30:00.000Z');
  // correcciones
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'ofi', body: { fin: '2026-10-28T14:00:00+01:00' } })).code, 400);
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'meca', body: { fin: '2026-10-28T14:00:00+01:00', nota: 'x' } })).code, 403);
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'ofi', body: { fin: '2026-10-28T07:00:00+01:00', nota: 'x' } })).code, 400);
  assert.equal((await req('PATCH', '/api/tiempos/' + act.id, { user: 'ofi', body: { fin: '2026-10-28T14:00:00+01:00', nota: 'Salió a las 14' } })).j.ok, true);
  assert.equal((await one("SELECT estado FROM avisos WHERE ref=$1", ['fich:' + act.id])).estado, 'hecho');
  const meca = await one("SELECT id FROM users WHERE usuario='meca'");
  assert.equal((await req('POST', '/api/tiempos/manual', { user: 'ofi', body: { user_id: meca.id, ot_id: '1', inicio: '2026-10-28T09:00:00+01:00', fin: '2026-10-28T09:40:00+01:00', nota: 'x' } })).code, 400, 'también a mano hay que elegir trabajo');
  const m = await req('POST', '/api/tiempos/manual', { user: 'ofi', body: { user_id: meca.id, ot_id: '1', linea_id: '502', inicio: '2026-10-28T09:00:00+01:00', fin: '2026-10-28T09:40:00+01:00', nota: 'No pudo fichar' } });
  assert.equal(m.j.ok, true);
  assert.equal((await req('POST', '/api/tiempos/' + m.j.id + '/anular', { user: 'ofi', body: { nota: 'Duplicado' } })).j.ok, true);
  const dia = (await req('GET', '/api/tiempos?dia=2026-10-28', { user: 'ofi' })).j;
  assert.equal(dia.personas.find(x => x.nombre === 'MECA').minHoy, 360, 'el anulado no cuenta: 8:00-14:00');
  // informe y exportación
  const inf = (await req('GET', '/api/tiempos/informe?desde=2026-10-26&hasta=2026-10-31', { user: 'ofi' })).j;
  assert.ok(inf.personas.find(p => p.nombre === 'MECA').min >= 360);
  assert.equal(inf.lineas.find(l => l.linea === 'DIAGNOSIS').objetivo, 60);
  const csv = await app.inject({ method: 'GET', url: '/api/tiempos/exportar?desde=2026-10-26&hasta=2026-10-31', headers: { host: 'a.test', cookie: cookies.ofi } });
  assert.equal(csv.statusCode, 200); assert.match(csv.body, /DIAGNOSIS/); assert.match(csv.body, /Anulado/);
  // registro: todo queda y no se puede tocar
  const reg = (await req('GET', '/api/tiempos/registro?desde=2026-10-26&hasta=2099-01-01', { user: 'jefe' })).j.registro.map(x => x.accion);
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
  // OT esperando recambio desde hace 6 días
  await req('POST', '/api/ingest/datasets/ots_abiertas', { key: KEY, body: { filas: [
    { idOT: '900', NumOT: '261900', idSituacion: '13', Estado: '0', Matricula: '1234ABC', Marca: 'SEAT', Modelo: 'IBIZA' },
    { idOT: '901', NumOT: '261901', idSituacion: '7', Estado: '0', Matricula: '5678DEF' }
  ] } });
  const { revisarTenant } = await import('../server/modules/vigilante/routes.js');
  const ta = () => one("SELECT * FROM tenants WHERE slug='a'");
  await revisarTenant(await ta()); // primera vez: empieza a contar
  await q("UPDATE vigilante_ot SET desde = now() - interval '6 days' WHERE ot_id IN ('900','901')");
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
  assert.equal(v.j.gasto.hoy, 1);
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
  assert.equal((await req('POST', '/api/indicadores/ausencias', { user: 'ofi', body: { user_id: meca.id, tipo: 'baja', desde: '2026-09-01', hasta: '2026-09-01' } })).code, 403, 'oficina ve pero no configura');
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
