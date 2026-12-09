// 25/11/2026 · Banco: propuestas de conciliación con IA. La IA solo propone; se valida lo que devuelve
// (documentos de su lista, categorías válidas) y al aceptar se concilia igual que a mano. IA falsa por n8n.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.COOKIE_SECURE = 'false';
let respuesta = null, prompts = [];
const fake = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
    const j = JSON.parse(b); prompts.push(j);
    const movs = JSON.parse(j.prompt.slice(j.prompt.indexOf('[')));
    rs.writeHead(200, { 'content-type': 'application/json' });
    rs.end(JSON.stringify({ ok: true, texto: 'Aquí va:\n' + JSON.stringify(respuesta(movs)), usage: { input_tokens: 3000, output_tokens: 800 } }));
  });
});

const { crearApp } = await import('../server/index.js');
const { migrate, q, one, all, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
let app, t; const ck = {};
const req = (method, url, user, body) => app.inject({ method, url, payload: body, headers: { host: 'bancoia.test', cookie: ck[user] } }).then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));

before(async () => {
  await new Promise(ok => fake.listen(0, '127.0.0.1', ok));
  await migrate(() => {});
  t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-bancoia','IA',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`,
    [JSON.stringify({ seguridad: { dobleFactor: false }, n8n: { url: 'http://127.0.0.1:' + fake.address().port + '/webhook/x', clave: 'k' } })]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('bancoia.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  for (const [n, rol] of [['iajefe', 'admin'], ['iaofi', 'oficina']]) {
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    const u = await one('INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id', [t.id, n, n, r.id]);
    ck[n] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  }
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); fake.close(); });

test('IA: propone, se valida lo que dice, se acepta como a mano y se descarta', async () => {
  const cta = await one("INSERT INTO banco_cuentas(tenant_id, iban, nombre) VALUES ($1,'ES1100000000000000000001','Santander') RETURNING id", [t.id]);
  const pv = await one("INSERT INTO proveedores(tenant_id, nombre) VALUES ($1,'RECAMBIOS MIGUEL SL') RETURNING id", [t.id]);
  const g1 = await one("INSERT INTO pagos_proveedor(tenant_id, proveedor_id, numero, vencimiento, importe_cent) VALUES ($1,$2,'F-881','2026-11-10',24200) RETURNING id", [t.id, pv.id]);
  const mov = async (fecha, concepto, imp, h) => (await one(`INSERT INTO banco_movimientos(tenant_id, cuenta_id, fecha, concepto, importe_cent, huella, contraparte) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [t.id, cta.id, fecha, concepto, imp, h, ''])).id * 1;
  const m1 = await mov('2026-11-12', 'Recibo Recambios Miguel Sl, Nº Recibo F-881', -24200, 'h1');
  const m2 = await mov('2026-11-13', 'Recibo Iberdrola Clientes', -8000, 'h2');
  const m3 = await mov('2026-11-14', 'Transferencia rara', -999, 'h3');
  const m4 = await mov('2026-11-15', 'Otra cosa', -500, 'h4');
  respuesta = movs => movs.map(m => m.id === m1 ? { id: m1, accion: 'docs', docs: m.candidatos.map(c => c.id), seguridad: 97, motivo: 'Mismo importe y nº de factura' }
    : m.id === m2 ? { id: m2, accion: 'categoria', categoria: 'Suministros', seguridad: 92, motivo: 'Luz' }
    : m.id === m3 ? { id: m3, accion: 'docs', docs: [g1.id], seguridad: 60, motivo: 'inventado' }   // no está entre sus candidatos
    : { id: m.id, accion: 'categoria', categoria: 'Fiestas', seguridad: 80, motivo: 'categoría que no existe' });

  assert.equal((await req('PUT', '/api/banco/ia/instrucciones', 'iaofi', { texto: 'x' })).code, 403, 'oficina no cambia las indicaciones');
  assert.equal((await req('PUT', '/api/banco/ia/instrucciones', 'iajefe', { texto: 'Lo de IBERDROLA es Suministros' })).j.ok, true);
  assert.equal((await req('GET', '/api/banco/ia/instrucciones', 'iajefe')).j.texto, 'Lo de IBERDROLA es Suministros');
  assert.equal((await req('POST', '/api/banco/ia/proponer', 'iaofi')).code, 403, 'oficina no');
  let r = await req('POST', '/api/banco/ia/proponer', 'iajefe');
assert.equal(r.j.ok, true);
  for (let i = 0; i < 50 && (await req('GET', '/api/banco/ia', 'iajefe')).j.enMarcha; i++) await new Promise(ok => setTimeout(ok, 100));
  r = await req('GET', '/api/banco/ia', 'iajefe');
  assert.equal(r.j.sin, 0, JSON.stringify(r.j)); assert.equal(r.j.propuestas, 2, JSON.stringify(r.j)); assert.equal(r.j.dudosos, 2, 'lo inventado y la categoría falsa quedan en duda');
  assert.equal(prompts[0].modelo, 'claude-sonnet-5-5');
  assert.match(prompts[0].sistema, /INDICACIONES DEL TALLER[\s\S]*IBERDROLA es Suministros/, 'las indicaciones van a la IA');
  assert.ok(await one("SELECT 1 FROM vigilante_gasto WHERE tenant_id=$1 AND tarea='banco_ia'", [t.id]), 'el gasto queda apuntado');

  r = await req('GET', '/api/banco/ia/propuestas', 'iajefe');
  assert.equal(r.j.propuestas[0].id, m1); assert.equal(r.j.propuestas[0].docs[0].importe, 242); assert.equal(r.j.propuestas[0].diferencia, 0);

  r = await req('POST', '/api/banco/ia/aceptar', 'iajefe', { ids: [m1], siempre: true });
  assert.equal(r.j.hechos, 1);
  assert.equal((await one('SELECT estado FROM banco_movimientos WHERE id=$1', [m1])).estado, 'conciliado');
  assert.ok(await one('SELECT 1 FROM banco_enlaces WHERE movimiento_id=$1 AND pago_id=$2', [m1, g1.id]));

  r = await req('POST', '/api/banco/ia/descartar', 'iajefe', { ids: [m2] });
  r = await req('GET', '/api/banco/ia/propuestas', 'iajefe');
  assert.equal(r.j.propuestas.length, 0);
  assert.equal((await one('SELECT estado FROM banco_movimientos WHERE id=$1', [m2])).estado, 'pendiente', 'descartar no toca el movimiento');
  // repasar todo con indicaciones nuevas: lo descartado no vuelve
  r = await req('POST', '/api/banco/ia/proponer', 'iajefe', { todas: true });
  for (let i = 0; i < 50 && (await req('GET', '/api/banco/ia', 'iajefe')).j.enMarcha; i++) await new Promise(ok => setTimeout(ok, 100));
  assert.equal((await one('SELECT ia FROM banco_movimientos WHERE id=$1', [m2])).ia.descartada, true);
  assert.equal(prompts.length, 2, 'se volvió a preguntar por las dudosas');
});
