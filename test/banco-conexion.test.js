// 25/11/2026 · Conexión automática con el banco (Enable Banking): guardar la clave, autorizar, leer movimientos y saldo,
// no duplicar lo que ya entró por el Excel (ni al revés), permisos y talleres separados. Contra un servidor falso.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

process.env.COOKIE_SECURE = 'false';
process.env.FAC_CLAVE_MAESTRA = process.env.FAC_CLAVE_MAESTRA || 'a'.repeat(64);
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const APP_ID = '0b8e1c52-3f4d-4a6b-9c1e-7d2f5a8b9c01';
const IBAN = 'ES7600491500051234567892';

// servidor falso de Enable Banking
const vistos = [];
let txs = [];
const fake = http.createServer((rq, rs) => {
  let body = ''; rq.on('data', d => body += d); rq.on('end', () => {
    const [h, p, s] = String(rq.headers.authorization || '').replace('Bearer ', '').split('.');
    const okFirma = h && crypto.verify('RSA-SHA256', Buffer.from(h + '.' + p), publicKey, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    const kid = h ? JSON.parse(Buffer.from(h, 'base64').toString()).kid : '';
    vistos.push({ m: rq.method, u: rq.url, body: body ? JSON.parse(body) : null, psu: rq.headers['psu-ip-address'] || '' });
    const out = (c, j) => { rs.writeHead(c, { 'content-type': 'application/json' }); rs.end(JSON.stringify(j)); };
    if (!okFirma || kid !== APP_ID) return out(401, { message: 'bad jwt' });
    const u = new URL(rq.url, 'http://x');
    if (u.pathname === '/aspsps') return out(200, { aspsps: [{ name: 'Santander', country: 'ES', maximum_consent_validity: 15552000 }, { name: 'BBVA', country: 'ES' }] });
    if (u.pathname === '/auth') return out(200, { url: 'https://banco.falso/autorizar', authorization_id: 'a1' });
    if (u.pathname === '/sessions' && rq.method === 'POST') return out(200, { session_id: 'ses-1', accounts: [{ uid: 'acc-1', account_id: { iban: IBAN }, name: 'Cuenta negocios' }], access: { valid_until: new Date(Date.now() + 5 * 86400000).toISOString() } });
    if (u.pathname === '/accounts/acc-1/transactions') return out(200, { transactions: txs });
    if (u.pathname === '/accounts/acc-1/balances') return out(200, { balances: [{ balance_type: 'ITAV', balance_amount: { amount: '999.00' } }, { balance_type: 'CLBD', balance_amount: { amount: '1234.56', currency: 'EUR' } }] });
    if (u.pathname.startsWith('/sessions/') && rq.method === 'DELETE') return out(200, {});
    out(404, { message: 'no' });
  });
});

let app, t;
const ck = {};
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, all, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { sincronizarTodas, movDeApi } = await import('../server/modules/banco/conexion.js');

async function taller(slug, dom) {
  const x = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,$2,'{\"seguridad\":{\"dobleFactor\":false}}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *", [slug, 'Taller ' + slug]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [x.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [dom, x.id]);
  return x;
}
async function usuario(x, nombre, rol) {
  const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [x.id, rol]);
  const u = await one(`INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id`, [x.id, nombre, nombre.toUpperCase(), r.id]);
  ck[nombre] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
}
const req = (method, url, user, body, host = 'bancocx.test') => app.inject({ method, url, payload: body, headers: Object.assign({ host }, user ? { cookie: ck[user] } : {}) })
  .then(r => ({ code: r.statusCode, body: r.body, j: (() => { try { return JSON.parse(r.body || '{}'); } catch { return {}; } })() }));

before(async () => {
  await new Promise(ok => fake.listen(0, '127.0.0.1', ok));
  process.env.EB_URL = 'http://127.0.0.1:' + fake.address().port;
  await migrate(() => {});
  t = await taller('prueba-bancocx', 'bancocx.test');
  const t2 = await taller('prueba-bancocx-2', 'bancocx2.test');
  await usuario(t, 'cxjefe', 'admin'); await usuario(t, 'cxofi', 'oficina'); await usuario(t2, 'cxotro', 'admin');
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); fake.close(); });

test('transacción de la API → movimiento con signo, saldo y referencia', () => {
  const m = movDeApi({ entry_reference: 'R9', credit_debit_indicator: 'DBIT', transaction_amount: { amount: '45.10' }, booking_date: '2026-11-20', remittance_information: ['Recibo Iberdrola'], balance_after_transaction: { amount: '100.00' } });
  assert.equal(m.importe_cent, -4510); assert.equal(m.saldo_cent, 10000); assert.equal(m.ref, 'R9'); assert.equal(m.concepto, 'Recibo Iberdrola');
});

test('conexión: clave, autorizar, leer sin duplicar el Excel, saldo, permisos y caducidad', async () => {
  assert.equal((await req('GET', '/api/banco/conexion', 'cxofi')).code, 403, 'oficina no ve el banco');
  let r = await req('GET', '/api/banco/conexion', 'cxjefe');
  assert.equal(r.j.configurada, false); assert.match(r.j.vuelta, /\/api\/banco\/conexion\/vuelta$/);
  assert.equal((await req('POST', '/api/banco/conexion/clave', 'cxjefe', { app_id: APP_ID, pem: 'no vale' })).code, 400);
  r = await req('POST', '/api/banco/conexion/clave', 'cxjefe', { app_id: APP_ID, pem: PEM });
  assert.equal(r.j.configurada, true, JSON.stringify(r.j));
  const g = await one('SELECT clave FROM banco_conexiones WHERE tenant_id=$1', [t.id]);
  assert.ok(!g.clave.toString('utf8').includes('PRIVATE KEY'), 'la clave se guarda cifrada');

  r = await req('GET', '/api/banco/conexion/bancos', 'cxjefe');
  assert.deepEqual(r.j.bancos, ['BBVA', 'Santander']);
  r = await req('POST', '/api/banco/conexion/conectar', 'cxjefe', { banco: 'Santander' });
  assert.equal(r.j.url, 'https://banco.falso/autorizar');
  const auth = vistos.find(v => v.u === '/auth');
  assert.equal(auth.body.psu_type, 'business'); assert.equal(auth.body.aspsp.name, 'Santander');
  const state = auth.body.state;

  // ya había un movimiento subido con el Excel
  await q("INSERT INTO banco_cuentas(tenant_id, iban, nombre) VALUES ($1,$2,'Santander') ON CONFLICT DO NOTHING", [t.id, IBAN]);
  const cta = await one('SELECT id FROM banco_cuentas WHERE tenant_id=$1 AND iban=$2', [t.id, IBAN]);
  await q(`INSERT INTO banco_movimientos(tenant_id, cuenta_id, fecha, concepto, importe_cent, saldo_cent, huella) VALUES ($1,$2,'2026-11-18','Recibo Iberdrola Clientes, Nº Recibo 1',-4510,150000,'x1')`, [t.id, cta.id]);
  txs = [
    { entry_reference: 'E1', credit_debit_indicator: 'DBIT', status: 'BOOK', transaction_amount: { amount: '45.10' }, booking_date: '2026-11-18', remittance_information: ['IBERDROLA'], balance_after_transaction: { amount: '1500.00' } },
    { entry_reference: 'E2', credit_debit_indicator: 'CRDT', status: 'BOOK', transaction_amount: { amount: '300.00' }, booking_date: '2026-11-22', remittance_information: ['Transferencia De Juan Perez, Concepto Factura 26/261021'], debtor: { name: 'JUAN PEREZ' } },
    { entry_reference: 'E3', credit_debit_indicator: 'DBIT', status: 'PDNG', transaction_amount: { amount: '12.00' }, booking_date: '2026-11-24', remittance_information: ['pendiente'] }
  ];

  // la vuelta del banco: código de un solo uso, sin sesión de la app
  assert.match((await req('GET', '/api/banco/conexion/vuelta?code=c1&state=malo', null)).body, /caducado/);
  assert.match((await req('GET', '/api/banco/conexion/vuelta?code=c1&state=' + state, null, null, 'bancocx2.test')).body, /caducado/, 'otro taller no puede usar el código');
  const v = await req('GET', '/api/banco/conexion/vuelta?code=c1&state=' + state, null);
  assert.match(v.body, /Banco conectado/);
  assert.match((await req('GET', '/api/banco/conexion/vuelta?code=c1&state=' + state, null)).body, /caducado/, 'el código no vale dos veces');

  r = await req('POST', '/api/banco/conexion/actualizar', 'cxjefe');
  assert.equal(r.j.ok, true, JSON.stringify(r.j));
  const movs = await all('SELECT importe_cent, origen, ref_banco FROM banco_movimientos WHERE cuenta_id=$1 ORDER BY fecha', [cta.id]);
  assert.equal(movs.length, 2, 'el del Excel no se duplica y lo pendiente no entra: ' + JSON.stringify(movs));
  assert.equal(movs[0].origen, 'extracto'); assert.equal(movs[0].ref_banco, 'E1');
  assert.equal(movs[1].origen, 'api'); assert.equal(Number(movs[1].importe_cent), 30000);
  assert.ok(vistos.some(v => v.u.startsWith('/accounts/acc-1/transactions') && v.psu), 'con el usuario delante manda sus datos');

  // otra vez: nada nuevo
  r = await req('POST', '/api/banco/conexion/actualizar', 'cxjefe');
  assert.equal(r.j.nuevos, 0);
  // saldo de la API en el resumen
  r = await req('GET', '/api/banco/resumen', 'cxjefe');
  assert.equal(r.j.cuentas.find(c => c.iban === IBAN).saldo, 1234.56);

  // el estado y el aviso de caducidad (el permiso falso dura 5 días)
  r = await req('GET', '/api/banco/conexion', 'cxjefe');
  assert.equal(r.j.conectada, true); assert.equal(r.j.cuentas[0].iban, IBAN);
  await q('UPDATE banco_conexiones SET ultima_sync=now() WHERE tenant_id=$1', [t.id]);
  const antes = vistos.length;
  await sincronizarTodas();
  assert.equal(vistos.length, antes, 'no vuelve a leer antes de 6 horas');
  assert.ok(await one("SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref LIKE 'banco-permiso:%'", [t.id]), 'avisa de que caduca');

  // el otro taller no ve esta conexión
  r = await req('GET', '/api/banco/conexion', 'cxotro', null, 'bancocx2.test');
  assert.equal(r.j.configurada, false);

  // desconectar
  r = await req('POST', '/api/banco/conexion/desconectar', 'cxjefe');
  assert.equal(r.j.conectada, false);
});
