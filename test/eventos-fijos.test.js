// 28/11/2026 · Llamadas perdidas desde los fijos Yealink (URL de acción): espera, sin duplicar y sin la que cogió el otro fijo
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.COOKIE_SECURE = 'false';
process.env.FIJOS_ESPERA_MS = '150';
const recibidas = [];
let n8nVivo = true;
const fake = http.createServer((rq, rs) => { let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
  if (!n8nVivo) { rs.writeHead(500); return rs.end(); }
  recibidas.push({ url: rq.url, h: rq.headers, j: JSON.parse(b || '{}') }); rs.writeHead(200, { 'content-type': 'application/json' }); rs.end('{"ok":true}'); }); });
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { telDe } = await import('../server/modules/clientes/eventos-fijos.js');
let app, t;
const esperar = ms => new Promise(r => setTimeout(r, ms));
const ev = (qs, ip = '127.0.0.1') => app.inject({ method: 'GET', url: '/api/telefonos/evento?' + qs, remoteAddress: ip, headers: { host: 'eventos.test' } });

before(async () => {
  await new Promise(ok => fake.listen(0, '127.0.0.1', ok));
  await migrate(() => {});
  t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-eventos','Eventos',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`,
    [JSON.stringify({ seguridad: { dobleFactor: false }, n8n: { url: 'http://127.0.0.1:' + fake.address().port + '/webhook/x', clave: 'k' }, telefonos: { agendaClave: 'CLAVE1234567890', agendaIps: ['127.0.0.1'] } })]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('eventos.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  await q("INSERT INTO clientes(tenant_id, codigo, nombre, movil) VALUES ($1,'1','PEREZ ANA','600111222')", [t.id]);
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); fake.close(); });

test('número de Yealink a 9 cifras', () => {
  assert.equal(telDe('sip:600111222@ipcentrex.jazztel.com'), '600111222');
  assert.equal(telDe('sip:%2B34600111222@x'), '600111222');
  assert.equal(telDe('0034918711164'), '918711164');
  assert.equal(telDe('4006'), '');
});

test('perdida en los dos fijos → un solo aviso; contestada en uno → ninguno; seguridad', async () => {
  const K = 'clave=CLAVE1234567890';
  assert.equal((await ev('clave=mala&tipo=perdida&num=600111222')).statusCode, 403);
  assert.equal((await ev(K + '&tipo=perdida&num=600111222', '8.8.8.8')).statusCode, 403, 'desde fuera del taller');
  assert.equal((await ev(K + '&tipo=otra&num=600111222')).statusCode, 400);
  // nadie la coge: sale perdida en los dos
  assert.equal((await ev(K + '&tipo=perdida&num=sip:600111222@ipcentrex&ext=4001')).statusCode, 200);
  assert.equal((await ev(K + '&tipo=perdida&num=sip:600111222@ipcentrex&ext=4006')).statusCode, 200);
  await esperar(500);
  assert.equal(recibidas.length, 1, JSON.stringify(recibidas));
  assert.match(recibidas[0].url, /reyman-app-llamada-fijo$/); assert.equal(recibidas[0].h['x-reyman-app'], 'k');
  assert.equal(recibidas[0].j.telefono, '600111222'); assert.equal(recibidas[0].j.nombre, 'PEREZ ANA'); assert.deepEqual(recibidas[0].j.fijos.sort(), ['4001', '4006']);
  // la coge Alba: en el de José sale perdida, pero no se avisa
  await ev(K + '&tipo=contestada&num=611222333&ext=4006');
  await ev(K + '&tipo=perdida&num=611222333&ext=4001');
  // y al revés: primero perdida y luego la contesta el otro
  await ev(K + '&tipo=perdida&num=622333444&ext=4001');
  await ev(K + '&tipo=contestada&num=622333444&ext=4006');
  // internos y ocultos: nada
  await ev(K + '&tipo=perdida&num=4006');
  await esperar(500);
  assert.equal(recibidas.length, 1, 'ninguna más');
});

test('sin n8n: la app la procesa sola (llamada apuntada y aviso)', async () => {
  n8nVivo = false;
  await ev('clave=CLAVE1234567890&tipo=perdida&num=933444555&ext=4001');
  await esperar(800);
  const l = await one("SELECT * FROM llamadas WHERE tenant_id=$1 AND telefono='933444555'", [t.id]);
  assert.ok(l, 'apuntada'); assert.equal(l.opcion, 'Fijo');
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND telefono='933444555'", [t.id]), 'con su aviso');
  n8nVivo = true;
});
