// 28/11/2026 · El teléfono dentro de la app: estado en directo por fijo y usuario, registro de llamadas, ficha de quien llama,
// nota al colgar (también en la OT), órdenes al teléfono (solo para telefono_app.ps1 v5) y configuración
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.COOKIE_SECURE = 'false';
process.env.FAC_CLAVE_MAESTRA = process.env.FAC_CLAVE_MAESTRA || 'b'.repeat(64);
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { ordenDe, teclaValida, limpiar } = await import('../server/modules/llamadas/config.js');
const { numeroDe } = await import('../server/modules/llamadas/vivo.js');
let app, t, alba, jose, cli, ot; const ck = {}; const KEY = 'clave-tapp-' + Date.now();
const H = 'tapp.test', K = 'clave=CLAVETAPP1234567';
const req = (method, url, u, body, key) => app.inject({ method, url, payload: body, headers: Object.assign({ host: H }, u ? { cookie: ck[u] } : {}, key ? { 'x-api-key': key } : {}) })
  .then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));
const ev = (qs) => app.inject({ method: 'GET', url: '/api/telefonos/evento?' + K + '&' + qs, remoteAddress: '127.0.0.1', headers: { host: H } }).then(r => r.statusCode);
const esperar = ms => new Promise(r => setTimeout(r, ms));

before(async () => {
  await migrate(() => {});
  t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-tapp','Tapp',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`,
    [JSON.stringify({ seguridad: { dobleFactor: false }, telefonos: { agendaClave: 'CLAVETAPP1234567', agendaIps: ['127.0.0.1'], internos: [{ nombre: 'ALBA', numero: '4006' }] }, taller: { situaciones: { 3: ['EN REPARACION'] } } })]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [H, t.id]);
  await q('INSERT INTO api_keys(tenant_id,nombre,key_hash) VALUES ($1,$2,$3)', [t.id, 'oficina2', crypto.createHash('sha256').update(KEY).digest('hex')]);
  for (const [n, rol] of [['tjose', 'admin'], ['talba', 'oficina'], ['tmeca', 'mecanico']]) {
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    const u = await one('INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id', [t.id, n, n.toUpperCase(), r.id]);
    if (n === 'talba') alba = u.id; if (n === 'tjose') jose = u.id;
    ck[n] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  }
  await q("INSERT INTO telefonos_fijos(tenant_id,nombre,ip,user_id) VALUES ($1,'Alba','192.168.1.21',$2), ($1,'José','192.168.1.20',$3)", [t.id, alba, jose]);
  cli = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'77','MARTIN RUIZ JUAN','600111222') RETURNING id", [t.id]);
  const v = await one("INSERT INTO vehiculos(tenant_id, matricula, modelo) VALUES ($1,'1234ABC','LEON') RETURNING id", [t.id]);
  await q("INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel) VALUES ($1,$2,$3,'titular')", [t.id, v.id, cli.id]);
  ot = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, entrada, situacion, averia) VALUES ($1,'APP',5877,$2,$3,now(),'3','EMBRAGUE') RETURNING id", [t.id, cli.id, v.id]);
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); });

test('teclas y números', () => {
  assert.equal(ordenDe('F_TRANSFER;{numero};F_TRANSFER', '4001'), 'F_TRANSFER;4;0;0;1;F_TRANSFER');
  assert.equal(ordenDe('X'), 'X');
  assert.equal(ordenDe('{numero};OK', '*98#'), 'STAR;9;8;POUND;OK');
  assert.ok(teclaValida('F_TRANSFER;{numero};F_TRANSFER')); assert.ok(!teclaValida('number=600;reboot')); assert.ok(!teclaValida(''));
  assert.equal(numeroDe('sip:%2B34600111222@ipcentrex'), '600111222'); assert.equal(numeroDe('sip:4006@x'), '4006'); assert.equal(numeroDe('$remote'), '');
  const c = limpiar({ notaMinSeg: 99999, destinos: [{ nombre: 'Yo', numero: '40-01' }, { nombre: '', numero: '1' }], ventana: { cobros: false } });
  assert.equal(c.notaMinSeg, 600); assert.deepEqual(c.destinos, [{ nombre: 'Yo', numero: '4001' }]); assert.equal(c.ventana.cobros, false); assert.equal(c.ventana.coches, true);
});

test('suena en el fijo de Alba: solo en su sesión, con la ficha; José ve que está ocupado; al colgar, la nota', async () => {
  let a = await req('GET', '/api/llamadas/vivo', 'talba');
  assert.equal(a.j.ok, true); assert.equal(a.j.mio.estado, 'libre'); assert.equal(a.j.mio.nombre, 'Alba');
  // la petición larga contesta en cuanto suena
  const larga = req('GET', '/api/llamadas/vivo?espera=10&ver=' + a.j.ver, 'talba');
  await esperar(50);
  const t0 = Date.now();
  assert.equal(await ev('tipo=entrante&ip=192.168.1.21&num=sip:600111222@ipcentrex&nom=MARTIN%201234ABC&cid=abc'), 200);
  a = await larga;
  assert.ok(Date.now() - t0 < 3000, 'contesta al momento');
  assert.equal(a.j.mio.estado, 'sonando'); assert.equal(a.j.mio.numero, '600111222');
  assert.equal(a.j.mio.quien.tipo, 'cliente'); assert.equal(a.j.mio.quien.clienteId, Number(cli.id));
  const j = await req('GET', '/api/llamadas/vivo', 'tjose');
  assert.equal(j.j.mio.estado, 'libre', 'en la sesión de José no suena');
  const otro = j.j.otros.find(x => x.nombre === 'Alba'); assert.equal(otro.estado, 'sonando'); assert.equal(otro.numero, undefined, 'de los otros, solo el estado');
  // ficha
  const f = await req('GET', '/api/llamadas/ficha?numero=600111222', 'talba');
  assert.equal(f.j.quien.nombre, 'MARTIN RUIZ JUAN'); assert.equal(f.j.coches[0].matricula, '1234ABC');
  assert.equal(f.j.ots.length, 1); assert.equal(f.j.ots[0].situacion, 'EN REPARACION'); assert.equal(f.j.ots[0].num, '5877');
  assert.equal((await req('GET', '/api/llamadas/ficha?numero=600111222', 'tmeca')).code, 403, 'el mecánico no ve datos del cliente');
  // se habla y se cuelga
  await ev('tipo=establecida&ip=192.168.1.21&num=sip:600111222@ipcentrex&cid=abc');
  await ev('tipo=contestada&ip=192.168.1.21&num=sip:600111222@ipcentrex');
  a = await req('GET', '/api/llamadas/vivo', 'talba'); assert.equal(a.j.mio.estado, 'hablando');
  await esperar(1100);
  await ev('tipo=terminada&ip=192.168.1.21&num=sip:600111222@ipcentrex&cid=abc');
  a = await req('GET', '/api/llamadas/vivo', 'talba');
  assert.equal(a.j.mio.estado, 'libre'); assert.ok(a.j.colgada, 'queda para la nota');
  const reg = await one('SELECT * FROM llamadas_fijo WHERE id=$1', [a.j.colgada.id]);
  assert.equal(reg.sentido, 'entrante'); assert.equal(reg.resultado, 'hablada'); assert.ok(reg.duracion_s >= 1); assert.equal(Number(reg.cliente_id), Number(cli.id));
  assert.equal(Number((await one('SELECT count(*) AS n FROM llamadas_fijo WHERE tenant_id=$1', [t.id])).n), 1, 'una sola, aunque lleguen «establecida» y «contestada»');
  // nota con OT
  assert.equal((await req('POST', '/api/llamadas/registro/' + reg.id + '/nota', 'talba', {})).code, 400);
  const ref = String(900000000 + Number(ot.id));
  assert.equal((await req('POST', '/api/llamadas/registro/' + reg.id + '/nota', 'talba', { motivo: 'Estado del coche', nota: 'Lo quiere el miércoles', ot_ref: ref })).j.ok, true);
  const n = await one('SELECT * FROM ot_notas WHERE tenant_id=$1 AND ot_id=$2', [t.id, ref]);
  assert.match(n.texto, /MARTIN RUIZ JUAN.*Estado del coche · Lo quiere el miércoles/);
  a = await req('GET', '/api/llamadas/vivo', 'talba'); assert.equal(a.j.colgada, null, 'ya no se vuelve a pedir');
  // historial y resumen
  const f2 = await req('GET', '/api/llamadas/ficha?numero=600111222', 'talba');
  assert.equal(f2.j.historial[0].nota, 'Lo quiere el miércoles');
  const r = await req('GET', '/api/llamadas/resumen', 'talba');
  assert.equal(r.j.numeros.habladas, 1); assert.equal(r.j.fijos.length, 2);
});

test('llamada saliente sin contestar y llamada de un interno', async () => {
  await ev('tipo=saliente&ip=192.168.1.20&num=sip:933444555@x');
  let j = await req('GET', '/api/llamadas/vivo', 'tjose'); assert.equal(j.j.mio.estado, 'llamando');
  await ev('tipo=terminada&ip=192.168.1.20&num=sip:933444555@x');
  const r = await one("SELECT * FROM llamadas_fijo WHERE tenant_id=$1 AND numero='933444555'", [t.id]);
  assert.equal(r.sentido, 'saliente'); assert.equal(r.resultado, 'no_contesta');
  j = await req('GET', '/api/llamadas/vivo', 'tjose'); assert.equal(j.j.colgada, null, 'sin hablar no pide nota');
  await ev('tipo=entrante&ip=192.168.1.20&num=sip:4006@x');
  j = await req('GET', '/api/llamadas/vivo', 'tjose'); assert.equal(j.j.mio.quien.tipo, 'interno'); assert.equal(j.j.mio.quien.nombre, 'ALBA');
  await ev('tipo=perdida&ip=192.168.1.20&num=sip:4006@x');
  j = await req('GET', '/api/llamadas/vivo', 'tjose'); assert.equal(j.j.mio.estado, 'libre');
  // un teléfono que no está dado de alta no cambia nada
  assert.equal(await ev('tipo=entrante&ip=192.168.1.99&num=600111222'), 200);
  await ev('tipo=dnd_si&ip=192.168.1.20');
  j = await req('GET', '/api/llamadas/vivo', 'tjose'); assert.equal(j.j.mio.dnd, true);
});

test('órdenes al teléfono: solo para telefono_app.ps1 v5', async () => {
  assert.equal((await req('POST', '/api/llamadas/orden', 'tmeca', { accion: 'colgar' })).code, 400, 'sin fijo');
  assert.equal((await req('POST', '/api/llamadas/orden', 'talba', { accion: 'reiniciar' })).code, 400);
  let r = await req('POST', '/api/llamadas/orden', 'talba', { accion: 'pasar', numero: '4001' });
  assert.equal(r.j.ok, true);
  assert.equal((await req('GET', '/api/ingest/telefono/pendientes?espera=0', null, null, KEY)).j.llamadas.length, 0, 'la v4 no la recoge (marcaría el número)');
  const p = await req('GET', '/api/ingest/telefono/pendientes?espera=0&v=5', null, null, KEY);
  assert.equal(p.j.llamadas.length, 1); assert.equal(p.j.llamadas[0].orden, 'F_TRANSFER;4;0;0;1;F_TRANSFER'); assert.equal(p.j.llamadas[0].ip, '192.168.1.21');
  await req('POST', '/api/ingest/telefono/' + r.j.id + '/resultado', null, { ok: true }, KEY);
  assert.equal((await req('GET', '/api/telefono/llamar/' + r.j.id, 'talba')).j.estado, 'hecha');
  // botón desactivado
  assert.equal((await req('POST', '/api/llamadas/config', 'tjose', { cfg: { botones: { colgar: false } } })).j.ok, true);
  assert.equal((await req('POST', '/api/llamadas/orden', 'talba', { accion: 'colgar' })).code, 400);
});

test('configuración: solo administración y teclas válidas', async () => {
  assert.equal((await req('GET', '/api/llamadas/config', 'talba')).code, 403);
  const g = await req('GET', '/api/llamadas/config', 'tjose');
  assert.equal(g.j.urls.length, 8); assert.match(g.j.urls[0].url, /tipo=entrante$/); assert.match(g.j.urls[0].url, /&ip=\$ip&num=\$remote/);
  assert.equal((await req('POST', '/api/llamadas/config', 'tjose', { cfg: { teclas: { colgar: 'number=600' } } })).code, 400);
  const s = await req('POST', '/api/llamadas/config', 'tjose', { cfg: { notaAlColgar: false, motivos: ['Cita', 'Cita', 'ITV'], teclas: { colgar: 'CANCEL' } } });
  assert.equal(s.j.cfg.notaAlColgar, false); assert.deepEqual(s.j.cfg.motivos, ['Cita', 'ITV']); assert.equal(s.j.cfg.teclas.colgar, 'CANCEL');
  const v = await req('GET', '/api/llamadas/vivo', 'talba');
  assert.equal(v.j.cfg.notaAlColgar, false); assert.equal(v.j.cfg.teclas, undefined, 'las teclas no salen a las sesiones');
});
