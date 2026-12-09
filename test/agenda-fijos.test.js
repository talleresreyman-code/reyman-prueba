// 27/11/2026 · Agenda de la App Reyman en los teléfonos fijos Yealink (XML de agenda remota)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.COOKIE_SECURE = 'false';
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { etiqueta, numerosDe } = await import('../server/modules/clientes/agenda-fijos.js');
let app, t; const ck = {};
const req = (method, url, { u, body, ip = '127.0.0.1' } = {}) => app.inject({ method, url, remoteAddress: ip, headers: { host: 'agenda.test', ...(u ? { cookie: ck[u] } : {}) }, ...(body ? { payload: body } : {}) })
  .then(r => ({ code: r.statusCode, body: r.body, ct: r.headers['content-type'], j: (() => { try { return JSON.parse(r.body); } catch { return {}; } })() }));

before(async () => {
  await migrate(() => {});
  t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-agenda','Agenda',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`, [JSON.stringify({ seguridad: { dobleFactor: false } })]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('agenda.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  for (const [n, rol] of [['aadm', 'admin'], ['aofi', 'oficina']]) {
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    const u = await one('INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id', [t.id, n, n, r.id]);
    ck[n] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  }
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); });

test('etiqueta y números', () => {
  assert.equal(etiqueta('García López, Juan', { mat: '1234ABC', otros: 2 }), 'GARCIA LOPEZ, JUAN 1234ABC +2');
  const e = etiqueta('TRANSPORTES Y LOGÍSTICA DEL CENTRO PENINSULAR SL', { mat: '9999XYZ', varios: true });
  assert.ok(e.length <= 32, e); assert.ok(e.endsWith(' 9999XYZ*'), e);
  assert.deepEqual(numerosDe('+34 600 11 12 22 / 91 871 11 64', '0034600111222', '+44 7700 900123'), ['600111222', '918711164', '+447700900123']);
});

test('agenda: clave, IP del taller, contactos y XML', async () => {
  const c = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil, telefono) VALUES ($1,'1','GARCÍA LÓPEZ JUAN','600111222','916000001') RETURNING id", [t.id]);
  const c2 = await one("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'2','GARCIA PEREZ ANA','600111222') RETURNING id", [t.id]);
  await q("INSERT INTO clientes(tenant_id, codigo, nombre, movil, baja_en) VALUES ($1,'3','DE BAJA','611000000',now())", [t.id]);
  await q("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'4','SIN IDENTIFICAR','622000000')", [t.id]);
  await q("INSERT INTO proveedores(tenant_id, nombre, telefono) VALUES ($1,'GRUPO MIGUEL','918000000')", [t.id]);
  const v1 = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'1234ABC') RETURNING id", [t.id]);
  const v2 = await one("INSERT INTO vehiculos(tenant_id, matricula) VALUES ($1,'5678DEF') RETURNING id", [t.id]);
  await q("INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde) VALUES ($1,$2,$3,'titular',current_date),($1,$4,$3,'titular',current_date)", [t.id, v1.id, c.id, v2.id]);
  await q("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen, entrada) VALUES ($1,'A',1,$2,$3,'cerrada','app',now() - interval '10 days')", [t.id, c.id, v2.id]);
  await q("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen, entrada) VALUES ($1,'A',2,$2,$3,'cerrada','app',now())", [t.id, c.id, v1.id]);
  await q("INSERT INTO ots(tenant_id, serie, numero, cliente_id, estado, origen, entrada) VALUES ($1,'A',3,$2,'cerrada','app',now() - interval '1 year')", [t.id, c2.id]);

  assert.equal((await req('GET', '/api/telefono/agenda', { u: 'aofi' })).code, 403, 'oficina no lo configura');
  let r = await req('GET', '/api/telefono/agenda', { u: 'aadm' });
  assert.equal(r.j.ok, true, r.body); assert.match(r.j.url, /agenda\.xml\?clave=[\w-]{30,}$/);
  const clave = r.j.url.split('clave=')[1];
  // sin IP configurada, nadie
  assert.equal((await req('GET', '/api/telefonos/agenda.xml?clave=' + clave)).code, 403);
  r = await req('POST', '/api/telefono/agenda', { u: 'aadm', body: { ips: ['127.0.0.1'], internos: [{ nombre: 'Alba', numero: '4006' }] } });
  assert.deepEqual(r.j.ips, ['127.0.0.1']);
  assert.equal((await req('GET', '/api/telefonos/agenda.xml?clave=mala')).code, 403, 'clave mala');
  assert.equal((await req('GET', '/api/telefonos/agenda.xml')).code, 403, 'sin clave');
  assert.equal((await req('GET', '/api/telefonos/agenda.xml?clave=' + clave, { ip: '8.8.8.8' })).code, 403, 'desde fuera del taller');
  r = await req('GET', '/api/telefonos/agenda.xml?clave=' + clave);
  assert.equal(r.code, 200); assert.match(r.ct, /text\/xml/);
  const x = r.body;
  assert.match(x, /<YealinkIPPhoneDirectory>/);
  assert.match(x, /<Name>GARCIA LOPEZ JUAN 1234ABC \+1\*<\/Name>/, 'matrícula de la OT más reciente, +1 coche, * por número compartido');
  assert.doesNotMatch(x, /GARCIA PEREZ ANA/, 'el número compartido se queda con el de la OT más reciente');
  assert.match(x, /<Telephone>600111222<\/Telephone>\s*<Telephone>916000001<\/Telephone>/, 'por defecto, 9 cifras');
  assert.doesNotMatch(x, /\+34600111222/);
  // las dos formas: el cuarto número va en otra entrada con el mismo nombre
  await req('POST', '/api/telefono/agenda', { u: 'aadm', body: { formato: 'ambos' } });
  const x2 = (await req('GET', '/api/telefonos/agenda.xml?clave=' + clave)).body;
  assert.match(x2, /<Telephone>600111222<\/Telephone>\s*<Telephone>\+34600111222<\/Telephone>\s*<Telephone>916000001<\/Telephone>/);
  assert.match(x2, /<Telephone>\+34916000001<\/Telephone>/);
  assert.equal((x2.match(/GARCIA LOPEZ JUAN/g) || []).length, 2);
  await req('POST', '/api/telefono/agenda', { u: 'aadm', body: { formato: 'nacional' } });
  assert.match(x, /<Name>PROV GRUPO MIGUEL<\/Name>/);
  assert.match(x, /<Name>ALBA<\/Name>\s*<Telephone>4006<\/Telephone>/);
  assert.doesNotMatch(x, /DE BAJA|SIN IDENTIFICAR/);
  // registro de descargas
  r = await req('GET', '/api/telefono/agenda', { u: 'aadm' });
  assert.ok(r.j.descargas.some(d => d.ok && d.contactos >= 3), JSON.stringify(r.j.descargas));
  assert.ok(r.j.descargas.some(d => !d.ok && d.motivo === 'ip'));
  // cambiar la clave invalida la anterior
  r = await req('POST', '/api/telefono/agenda', { u: 'aadm', body: { regenerar: true } });
  assert.notEqual(r.j.url.split('clave=')[1], clave);
  assert.equal((await req('GET', '/api/telefonos/agenda.xml?clave=' + clave)).code, 403);
});

test('tope de números: fuera los clientes que hace más que no vienen', async () => {
  const { contactosAgenda } = await import('../server/modules/clientes/agenda-fijos.js');
  await q(`INSERT INTO clientes(tenant_id, codigo, nombre, movil) SELECT $1, 'm'||g, 'MASIVO '||g, (700000000+g)::text FROM generate_series(1,4900) g`, [t.id]);
  const ten = await one('SELECT * FROM tenants WHERE id=$1', [t.id]);
  const c = await contactosAgenda(ten);
  assert.ok(c.numeros <= 4800, String(c.numeros)); assert.ok(c.fuera > 0);
  assert.ok(c.some(x => /GARCIA LOPEZ JUAN/.test(x.nombre)), 'los que vienen se quedan');
  assert.ok(c.some(x => x.tipo === 'interno'));
});
