// 05/12/2026 · Adjuntos de comunicados: lo que puede llevar código (HTML, SVG…) se descarga, no se abre dentro de la app.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('adjunto HTML disfrazado de PDF se descarga', async () => {
  process.env.COOKIE_SECURE = 'false';
  await migrate(() => {});
  const { crearApp } = await import('../server/index.js');
  const { crearSesion } = await import('../server/auth.js');
  const { ROLES_BASE } = await import('../server/permisos.js');
  const slug = 'prueba-adj-' + Date.now(), dom = slug + '.test';
  const t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ($1,'Adjuntos','{"seguridad":{"dobleFactor":false}}') RETURNING *`, [slug]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q('INSERT INTO tenant_domains(domain,tenant_id) VALUES ($1,$2)', [dom, t.id]);
  const rol = await one("SELECT id FROM roles WHERE tenant_id=$1 AND clave='admin'", [t.id]);
  const u = await one("INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,'jefa','JEFA',$2) RETURNING id", [t.id, rol.id]);
  const cookie = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  const app = await crearApp({ logger: false });
  const subir = (nombre, mime, cuerpo) => app.inject({ method: 'POST', url: '/api/personal/adjuntos?nombre=' + encodeURIComponent(nombre) + '&mime=' + encodeURIComponent(mime), payload: Buffer.from(cuerpo), headers: { host: dom, cookie, 'content-type': 'application/octet-stream' } }).then(r => JSON.parse(r.body));
  const ver = id => app.inject({ method: 'GET', url: '/api/personal/adjuntos/' + id, headers: { host: dom, cookie } });
  try {
    const malo = await subir('factura.pdf', 'text/html', '<script>alert(1)</script>');
    assert.equal(malo.ok, true, JSON.stringify(malo));
    const r1 = await ver(malo.adjunto.id);
    assert.equal(r1.headers['content-type'], 'application/octet-stream');
    assert.match(r1.headers['content-disposition'], /^attachment/);
    const bueno = await subir('nota.txt', 'text/plain', 'hola');
    const r2 = await ver(bueno.adjunto.id);
    assert.match(r2.headers['content-type'], /^text\/plain/);
    assert.match(r2.headers['content-disposition'], /^inline/, 'el texto se sigue abriendo');
  } finally { await app.close(); }
});
