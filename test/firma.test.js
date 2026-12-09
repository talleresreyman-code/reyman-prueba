// 24/11/2026 · Puesto de firma con la Wacom: pedir desde cualquier dispositivo, el puesto la coge, la devuelve firmada;
// Wacom ocupada (vuelve a la cola), anulación, caducidad, permisos y talleres separados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.COOKIE_SECURE = 'false';
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
const { PLAZOS } = await import('../server/modules/firma/routes.js');

let app;
const ck = {};
const PNG = 'data:image/png;base64,' + 'iVBORw0KGgo'.padEnd(400, 'A') + '==';

async function taller(slug, dom) {
  const t = await one("INSERT INTO tenants(slug,nombre,config) VALUES ($1,$2,'{\"seguridad\":{\"dobleFactor\":false}}') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *", [slug, 'Taller ' + slug]);
  await q('DELETE FROM firma_solicitudes WHERE tenant_id=$1', [t.id]);
  await q('DELETE FROM firma_puestos WHERE tenant_id=$1', [t.id]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [dom, t.id]);
  return t;
}
async function usuario(t, nombre, rol) {
  const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
  const u = await one(`INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4)
    ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id`, [t.id, nombre, nombre.toUpperCase(), r.id]);
  ck[nombre] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
}
const req = (method, url, user, body, host = 'firma.test') => app.inject({ method, url, payload: body, headers: Object.assign({ host }, user ? { cookie: ck[user] } : {}) })
  .then(r => ({ code: r.statusCode, j: JSON.parse(r.body || '{}') }));

before(async () => {
  await migrate(() => {});
  const t = await taller('prueba-firma', 'firma.test');
  const t2 = await taller('prueba-firma-2', 'firma2.test');
  await usuario(t, 'fofi', 'oficina'); await usuario(t, 'fmeca', 'mecanico'); await usuario(t, 'fjefe', 'admin');
  await usuario(t2, 'fotro', 'admin');
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); });

test('puesto de firma: permisos y sin puesto no hay botón', async () => {
  assert.equal((await req('GET', '/api/firma/estado', 'fmeca')).code, 403, 'el mecánico no pide firmas');
  assert.equal((await req('POST', '/api/firma/puesto/latido', 'fmeca', { puesto: 'X' })).code, 403, 'ni abre el puesto');
  const e = await req('GET', '/api/firma/estado', 'fofi');
  assert.equal(e.j.ok, true); assert.deepEqual(e.j.puestos, [], 'sin puesto dado de alta no sale el botón');
  const m = await one("SELECT permisos FROM roles r JOIN tenants t ON t.id=r.tenant_id WHERE t.slug='prueba-firma' AND r.clave='oficina'");
  assert.ok(m.permisos.includes('firma.pedir') && m.permisos.includes('firma.puesto'));
});

test('puesto de firma: pedir, el puesto la coge y la devuelve firmada', async () => {
  // el puesto se da de alta con su señal de vida; sin Wacom no coge nada
  let l = await req('POST', '/api/firma/puesto/latido', 'fjefe', { puesto: 'OFICINA 3', servicio: true, wacom: false, tomar: true });
  assert.equal(l.j.ok, true); assert.equal(l.j.solicitud, null);
  const e = await req('GET', '/api/firma/estado', 'fofi');
  assert.equal(e.j.puestos[0].nombre, 'OFICINA 3'); assert.equal(e.j.puestos[0].vivo, true); assert.equal(e.j.puestos[0].listo, false);

  const p = await req('POST', '/api/firma/solicitudes', 'fofi', { tipo: 'recepcion', ref: 'OT 261600', titulo: 'Recepción del vehículo 1234ABC', texto: 'Orden de reparación', textoWacom: 'Entrego el vehículo 1234ABC', firmante: 'ANA' });
  assert.equal(p.j.ok, true); assert.equal(p.j.listo, false);
  // otra petición del mismo usuario sustituye a la primera
  const p2 = await req('POST', '/api/firma/solicitudes', 'fofi', { tipo: 'recepcion', titulo: '👍 Recepción del vehículo 1234ABC', firmante: 'ANA' });
  assert.equal((await req('GET', '/api/firma/solicitudes/' + p.j.id, 'fofi')).j.solicitud.estado, 'anulada');
  const s2 = (await req('GET', '/api/firma/solicitudes/' + p2.j.id, 'fofi')).j.solicitud;
  assert.equal(s2.estado, 'pendiente'); assert.equal(s2.textoWacom, 'Recepción del vehículo 1234ABC', 'texto de la Wacom sin el emoji');

  // con la Wacom lista, el puesto la coge
  l = await req('POST', '/api/firma/puesto/latido', 'fjefe', { puesto: 'OFICINA 3', servicio: true, wacom: true, tomar: true });
  assert.equal(l.j.solicitud.id, p2.j.id); assert.equal(l.j.solicitud.firma, null);
  assert.equal((await req('GET', '/api/firma/solicitudes/' + p2.j.id, 'fofi')).j.solicitud.estado, 'en_curso');
  // otra vuelta del puesto no la vuelve a coger
  assert.equal((await req('POST', '/api/firma/puesto/latido', 'fjefe', { puesto: 'OFICINA 3', servicio: true, wacom: true, tomar: true })).j.solicitud, null);

  assert.equal((await req('POST', '/api/firma/puesto/' + p2.j.id + '/resultado', 'fjefe', { resultado: 'firmada', firma: 'data:image/jpeg;base64,xx' })).code, 400, 'solo PNG');
  const r = await req('POST', '/api/firma/puesto/' + p2.j.id + '/resultado', 'fjefe', { resultado: 'firmada', firma: PNG });
  assert.equal(r.j.estado, 'firmada');
  const s = (await req('GET', '/api/firma/solicitudes/' + p2.j.id, 'fofi')).j.solicitud;
  assert.equal(s.estado, 'firmada'); assert.equal(s.firma, PNG); assert.equal(s.puesto, 'OFICINA 3');
  assert.equal((await req('POST', '/api/firma/puesto/' + p2.j.id + '/resultado', 'fjefe', { resultado: 'cancelada' })).code, 409, 'ya no está en curso');
  // otro taller no la ve
  assert.equal((await req('GET', '/api/firma/solicitudes/' + p2.j.id, 'fotro', null, 'firma2.test')).code, 404);
  assert.deepEqual((await req('GET', '/api/firma/estado', 'fotro', null, 'firma2.test')).j.puestos, []);
});

test('puesto de firma: Wacom ocupada vuelve a la cola, anulación y caducidad', async () => {
  const p = await req('POST', '/api/firma/solicitudes', 'fofi', { tipo: 'entrega', titulo: 'Entrega' });
  const coger = () => req('POST', '/api/firma/puesto/latido', 'fjefe', { puesto: 'OFICINA 3', servicio: true, wacom: true, tomar: true });
  for (let i = 1; i <= PLAZOS.intentosOcupada; i++) {
    assert.equal((await coger()).j.solicitud.id, p.j.id);
    const r = await req('POST', '/api/firma/puesto/' + p.j.id + '/resultado', 'fjefe', { resultado: 'ocupada', detalle: 'GemiCar' });
    assert.equal(r.j.estado, i < PLAZOS.intentosOcupada ? 'pendiente' : 'error');
  }
  assert.match((await req('GET', '/api/firma/solicitudes/' + p.j.id, 'fofi')).j.solicitud.detalle, /ocupada/);

  // anulada mientras el cliente firma: el puesto ya no la puede devolver
  const a = await req('POST', '/api/firma/solicitudes', 'fofi', { tipo: 'presupuesto', titulo: 'Acepto PRE 1' });
  assert.equal((await coger()).j.solicitud.id, a.j.id);
  assert.equal((await req('POST', '/api/firma/solicitudes/' + a.j.id + '/anular', 'fofi')).j.ok, true);
  assert.equal((await req('POST', '/api/firma/puesto/' + a.j.id + '/resultado', 'fjefe', { resultado: 'firmada', firma: PNG })).code, 409);
  assert.equal((await req('POST', '/api/firma/solicitudes/' + a.j.id + '/anular', 'fofi')).code, 409, 'ya no se puede anular');

  // nadie la recoge en 10 min: caducada; la imagen de las firmadas se borra a los 7 días
  const c = await req('POST', '/api/firma/solicitudes', 'fofi', { tipo: 'otro', titulo: 'Vieja' });
  await q("UPDATE firma_solicitudes SET creado_en = now() - interval '11 minutes' WHERE id=$1", [c.j.id]);
  await q("UPDATE firma_solicitudes SET creado_en = now() - interval '8 days' WHERE firma_png IS NOT NULL");
  assert.equal((await req('GET', '/api/firma/solicitudes/' + c.j.id, 'fofi')).j.solicitud.estado, 'caducada');
  assert.equal((await one("SELECT count(*)::int AS n FROM firma_solicitudes s JOIN tenants t ON t.id=s.tenant_id WHERE t.slug='prueba-firma' AND firma_png IS NOT NULL")).n, 0);
});

test('firma en cualquier dispositivo: móvil/iPad como puesto (con el dedo) y la petición va al que se elige', async () => {
  await q("DELETE FROM firma_solicitudes WHERE tenant_id=(SELECT id FROM tenants WHERE slug='prueba-firma')");
  // un iPad se da de alta como puesto de tipo pantalla: está listo sin Wacom
  let l = await req('POST', '/api/firma/puesto/latido', 'fofi', { puesto: 'iPad recepción', tipo: 'pantalla', tomar: true });
  assert.equal(l.j.ok, true); assert.equal(l.j.solicitud, null);
  const e = await req('GET', '/api/firma/estado', 'fofi');
  const ipad = e.j.puestos.find(p => p.nombre === 'iPad recepción');
  assert.equal(ipad.tipo, 'pantalla'); assert.equal(ipad.listo, true);
  // pedida para el iPad: la Wacom (aunque esté lista) no la coge; el iPad sí
  const p = await req('POST', '/api/firma/solicitudes', 'fjefe', { tipo: 'entrega', ref: 'OT 1', titulo: 'Entrega del vehículo', destino: 'iPad recepción' });
  assert.equal(p.j.ok, true); assert.equal(p.j.destino, 'iPad recepción'); assert.equal(p.j.listo, true);
  l = await req('POST', '/api/firma/puesto/latido', 'fjefe', { puesto: 'OFICINA 3', servicio: true, wacom: true, tomar: true });
  assert.equal(l.j.solicitud, null, 'la Wacom no coge una firma mandada al iPad');
  l = await req('POST', '/api/firma/puesto/latido', 'fofi', { puesto: 'iPad recepción', tipo: 'pantalla', tomar: true });
  assert.equal(l.j.solicitud.id, p.j.id); assert.equal(l.j.solicitud.destino, 'iPad recepción');
  const r = await req('POST', '/api/firma/puesto/' + p.j.id + '/resultado', 'fofi', { resultado: 'firmada', firma: PNG });
  assert.equal(r.j.estado, 'firmada');
  // sin destino la coge el primero libre (también un iPad)
  const p2 = await req('POST', '/api/firma/solicitudes', 'fjefe', { tipo: 'otro', titulo: 'Documento' });
  l = await req('POST', '/api/firma/puesto/latido', 'fofi', { puesto: 'iPad recepción', tipo: 'pantalla', tomar: true });
  assert.equal(l.j.solicitud.id, p2.j.id);
  assert.equal((await req('POST', '/api/firma/puesto/latido', 'fmeca', { puesto: 'Móvil', tipo: 'pantalla' })).code, 403, 'el mecánico no hace de puesto');
});

test('firma por enlace (QR o WhatsApp): cualquier móvil, sin sesión ni alta, solo esa firma', async () => {
  const p = await req('POST', '/api/firma/solicitudes', 'fofi', { tipo: 'recepcion', ref: 'OT 1', titulo: 'Recepción 0769HXK', texto: 'Condiciones', firmante: 'RAQUEL', enlace: true });
  assert.equal(p.j.ok, true); assert.match(p.j.enlace, /^https:\/\/firma\.test\/firmar\.html#fx/); assert.match(p.j.qr, /<svg/);
  const tk = p.j.enlace.split('#')[1];
  // 04/12/2026: por correo (n8n falso)
  {
    const http = await import('node:http');
    const mails = [];
    const srv = http.createServer((rq, rs) => { let bb = ''; rq.on('data', x => bb += x); rq.on('end', () => { mails.push({ url: rq.url, body: JSON.parse(bb || '{}') }); rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end('{"ok":true}'); }); });
    await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
    await q("UPDATE tenants SET config = config || jsonb_build_object('n8n', jsonb_build_object('url', $1::text, 'clave', 'k')) WHERE slug='prueba-firma'", ['http://127.0.0.1:' + srv.address().port + '/webhook/reyman-app-acciones']);
    (await import('../server/tenants.js')).limpiarCacheTenants();
    try {
      assert.equal((await req('POST', '/api/firma/solicitudes/' + p.j.id + '/correo', 'fofi', { email: 'mal', enlace: p.j.enlace })).code, 400);
      assert.equal((await req('POST', '/api/firma/solicitudes/' + p.j.id + '/correo', 'fofi', { email: 'c@prueba.test', enlace: 'https://x/firmar.html#otra' })).code, 404, 'solo su propio enlace');
      const m = await req('POST', '/api/firma/solicitudes/' + p.j.id + '/correo', 'fofi', { email: 'c@prueba.test', enlace: p.j.enlace });
      assert.equal(m.j.ok, true, JSON.stringify(m.j));
      assert.ok(mails[0].url.endsWith('reyman-app-correo')); assert.equal(mails[0].body.para, 'c@prueba.test'); assert.ok(mails[0].body.texto.includes(p.j.enlace));
    } finally {
      await q("UPDATE tenants SET config = config - 'n8n' WHERE slug='prueba-firma'"); (await import('../server/tenants.js')).limpiarCacheTenants(); srv.close();
    }
  }
  // ningún puesto la coge
  const l = await req('POST', '/api/firma/puesto/latido', 'fjefe', { puesto: 'iPad', tipo: 'pantalla', tomar: true });
  assert.ok(!l.j.solicitud || l.j.solicitud.id !== p.j.id, 'un puesto no coge la del enlace');
  // sin sesión: se abre, otra clave no vale, y la de otro taller tampoco
  const a = await req('GET', '/api/firma/enlace/' + tk, null);
  assert.equal(a.j.ok, true); assert.equal(a.j.titulo, 'Recepción 0769HXK'); assert.equal(a.j.firmante, 'RAQUEL');
  assert.equal((await req('GET', '/api/firma/enlace/fx' + 'A'.repeat(24), null)).code, 404);
  assert.equal((await req('GET', '/api/firma/enlace/' + tk, null, null, 'firma2.test')).code, 404);
  assert.equal((await req('POST', '/api/firma/enlace/' + tk, null, { firma: 'data:image/png;base64,xx' })).code, 400);
  assert.equal((await req('POST', '/api/firma/enlace/' + tk, null, { firma: PNG, firmante: 'RAQUEL LEON' })).j.ok, true);
  const s = await req('GET', '/api/firma/solicitudes/' + p.j.id, 'fofi');
  assert.equal(s.j.solicitud.estado, 'firmada'); assert.equal(s.j.solicitud.firma, PNG); assert.equal(s.j.solicitud.firmante, 'RAQUEL LEON');
  assert.equal((await req('GET', '/api/firma/enlace/' + tk, null)).code, 410, 'una vez firmada, el enlace ya no vale');
  // el mecánico no puede pedirla
  assert.equal((await req('POST', '/api/firma/solicitudes', 'fmeca', { enlace: true })).code, 403);
});
