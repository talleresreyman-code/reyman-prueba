// 26/11/2026 · Documentos de un coche o de un cliente: OT con su referencia, carpeta del cliente en OneDrive y Autel (n8n falso)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.COOKIE_SECURE = 'false';
const pedidas = [];
const fake = http.createServer((rq, rs) => {
  let b = ''; rq.on('data', d => b += d); rq.on('end', () => {
    const j = JSON.parse(b || '{}'); pedidas.push({ url: rq.url, j });
    if (rq.url.endsWith('reyman-app-docs-cliente') && j.accion === 'ver') { rs.writeHead(200, { 'content-type': 'application/pdf' }); return rs.end('%PDF-1.4 falso'); }
    rs.writeHead(200, { 'content-type': 'application/json' });
    if (rq.url.endsWith('reyman-app-docs-cliente')) return rs.end(JSON.stringify({ ok: true, archivos: [
      { id: 'f1', nombre: 'FACT 26-990001.pdf', tipo: 'FACT', fecha: '2026-11-20' }, { id: 'f2', nombre: 'PRE 26-123456.pdf', tipo: 'PRE', fecha: '2026-10-01' }] }));
    if (rq.url.endsWith('reyman-app-autel')) return rs.end(JSON.stringify({ ok: true, archivos: [{ id: 'a' + j.num_ot, nombre: 'Prescan.pdf', tipo: 'Pre-Scan', fecha: '2026-11-19' }] }));
    rs.end('{}');
  });
});
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');
let app, t; const ck = {};
const req = (url, u) => app.inject({ method: 'GET', url, headers: { host: 'clidocs.test', cookie: ck[u] } }).then(r => ({ code: r.statusCode, body: r.body, j: (() => { try { return JSON.parse(r.body); } catch { return {}; } })() }));

before(async () => {
  await new Promise(ok => fake.listen(0, '127.0.0.1', ok));
  await migrate(() => {});
  t = await one(`INSERT INTO tenants(slug,nombre,config) VALUES ('prueba-clidocs','Docs',$1) ON CONFLICT (slug) DO UPDATE SET config=EXCLUDED.config RETURNING *`,
    [JSON.stringify({ seguridad: { dobleFactor: false }, n8n: { url: 'http://127.0.0.1:' + fake.address().port + '/webhook/x', clave: 'k' } })]);
  for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id,clave,nombre,permisos) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [t.id, r.clave, r.nombre, r.permisos]);
  await q("INSERT INTO tenant_domains(domain,tenant_id) VALUES ('clidocs.test',$1) ON CONFLICT DO NOTHING", [t.id]);
  for (const [n, rol] of [['dofi', 'oficina'], ['dmec', 'mecanico']]) {
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    const u = await one('INSERT INTO users(tenant_id,usuario,nombre,role_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,usuario) DO UPDATE SET role_id=EXCLUDED.role_id RETURNING id', [t.id, n, n, r.id]);
    ck[n] = 'rey_sesion=' + (await crearSesion(u.id, 'prueba', true)).token;
  }
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); fake.close(); });

test('documentos del coche y del cliente', async () => {
  const c = await one("INSERT INTO clientes(tenant_id, codigo, nombre) VALUES ($1,'4321','LUIS PRADO') RETURNING id", [t.id]);
  const v = await one("INSERT INTO vehiculos(tenant_id, matricula, modelo) VALUES ($1,'7777DOC','GOLF') RETURNING id", [t.id]);
  await q("INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde) VALUES ($1,$2,$3,'titular',current_date)", [t.id, v.id, c.id]);
  const o = await one("INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, estado, origen, entrada) VALUES ($1,'A',990001,$2,$3,'cerrada','app',now()) RETURNING id", [t.id, c.id, v.id]);

  assert.equal((await req('/api/clientes/documentos?mat=7777DOC', 'dmec')).code, 403, 'el mecánico no');
  let r = await req('/api/clientes/documentos?mat=7777%20doc', 'dofi');
  assert.equal(r.j.ok, true, r.body);
  assert.equal(r.j.ots[0].ref, String(900000000 + Number(o.id)));
  assert.equal(r.j.onedrive.archivos.length, 2);
  assert.equal(r.j.onedrive.archivos.find(a => a.id === 'f1').deEste, true, 'la factura de su OT es de este coche');
  assert.equal(r.j.onedrive.archivos.find(a => a.id === 'f2').deEste, false);
  assert.equal(r.j.autel, true);

  r = await req('/api/clientes/documentos?cliente=' + c.id, 'dofi');
  assert.equal(r.j.ots.length, 1); assert.equal(r.j.autel, false);

  r = await req('/api/clientes/onedrive/4321/f1/ver?n=x.pdf', 'dofi');
  assert.equal(r.code, 200); assert.match(r.body, /%PDF/);
  assert.equal((await req('/api/clientes/onedrive/9999/f1/ver', 'dofi')).code, 404, 'solo clientes de este taller');

  r = await req('/api/clientes/autel?mat=7777DOC', 'dofi');
  assert.equal(r.j.archivos.length, 1); assert.equal(r.j.archivos[0].num, '990001');
  assert.ok(pedidas.some(p => p.url.endsWith('reyman-app-autel') && p.j.num_ot === '990001'));

  r = await req('/api/taller/' + (900000000 + Number(o.id)) + '/imprimibles', 'dofi');
  assert.equal(r.j.ok, true);
});

test('facturas de GemiCar del cliente y del coche con el diseño nuevo (últimos días + histórico del cierre)', async () => {
  const c = await one("INSERT INTO clientes(tenant_id, codigo, nombre) VALUES ($1,'5555','ANA RUIZ') RETURNING id", [t.id]);
  const otro = await one("INSERT INTO clientes(tenant_id, codigo, nombre) VALUES ($1,'5556','OTRO') RETURNING id", [t.id]);
  const v = await one("INSERT INTO vehiculos(tenant_id, matricula, modelo) VALUES ($1,'1234FAC','IBIZA') RETURNING id", [t.id]);
  await q("INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde) VALUES ($1,$2,$3,'titular',current_date)", [t.id, v.id, c.id]);
  const cab = { IdFactura: '70001', Serie: '26', NumFactura: '261500', Fecha: '2026-11-25', idOT: '0', Cliente: 'ANA RUIZ', NIF: '12345678Z', CodigoCliente: '5555', Matricula: '1234 FAC',
    BaseImp1: '100', Iva1: '21', TIva1: '21', BaseImp2: '0', Iva2: '0', TIva2: '0', BaseImp3: '0', Iva3: '0', TIva3: '0', TFactura: '121', DtoEspecial: '0' };
  const filas = [
    { ...cab, idLinea: '1', idAlbaran: '5', TipoArticulo: 'RE', Codigo: 'FILTRO1', Descripcion: 'FILTRO ACEITE', Unidades: '1', Precio: '100', Descuento: '0', Importe: '100', PorcentajeIva: '21', ImprimirLinea: '1' },
    { ...cab, IdFactura: '70002', NumFactura: '261501', CodigoCliente: '5556', Cliente: 'OTRO', Matricula: '9999ZZZ', idLinea: '2' }];
  await q(`INSERT INTO datasets(tenant_id, clave, filas, recibido_en) VALUES ($1,'facturas_app',$2,now())
    ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas`, [t.id, JSON.stringify(filas)]);
  // histórico: una antigua del mismo cliente (y la 70001 repetida, que no se duplica)
  const h = await one(`INSERT INTO gemicar_facturas(tenant_id, origen_id, serie, numero, fecha, cliente_id, cliente_nombre, nif, base_cent, iva_cent, total_cent, datos)
    VALUES ($1,'60001','24','240100','2024-03-10',$2,'ANA RUIZ','12345678Z',5000,1050,6050,$3) RETURNING id`,
    [t.id, c.id, JSON.stringify({ Matricula: '1234FAC', DireccionCliente: 'C/ MAYOR 1', BaseImp1: 50, Iva1: 21, TIva1: 10.5, TFactura: 60.5 })]);
  await q(`INSERT INTO gemicar_factura_lineas(tenant_id, factura_id, origen_id, referencia, descripcion, unidades, precio, dto_pct, iva_pct, datos)
    VALUES ($1,$2,'L1','MO','REVISION',1,50,0,21,'{"TipoArticulo":"MO"}')`, [t.id, h.id]);
  await q(`INSERT INTO gemicar_facturas(tenant_id, origen_id, serie, numero, fecha, cliente_id, total_cent) VALUES ($1,'70001','26','261500','2026-11-25',$2,12100)`, [t.id, c.id]);

  let r = await req('/api/clientes/documentos?cliente=' + c.id, 'dofi');
  assert.deepEqual(r.j.facturas.map(f => f.numero), ['26-261500', '24-240100'], r.body);
  assert.equal(r.j.facturas[0].total, 121);
  r = await req('/api/clientes/documentos?mat=1234FAC', 'dofi');
  assert.deepEqual(r.j.facturas.map(f => f.numero), ['26-261500', '24-240100'], 'por la matrícula de la factura');

  for (const [id, qs] of [['70001', 'cliente=' + c.id], ['60001', 'mat=1234FAC']]) {
    const pdf = await app.inject({ method: 'GET', url: '/api/clientes/factura-gemicar/' + id + '/pdf?' + qs + '&imprimir=1', headers: { host: 'clidocs.test', cookie: ck.dofi } });
    assert.equal(pdf.statusCode, 200, pdf.body.slice(0, 200)); assert.match(pdf.headers['content-type'], /pdf/);
    const d = await one('SELECT * FROM documentos WHERE id=$1', [Number(pdf.headers['x-documento-id'])]);
    assert.equal(d.tipo, 'fact'); assert.equal(d.origen, 'factura_gc:' + id);
  }
  assert.equal((await req('/api/clientes/factura-gemicar/70002/pdf?cliente=' + c.id, 'dofi')).code, 404, 'la de otro cliente no');
  assert.equal((await req('/api/clientes/factura-gemicar/70002/pdf?cliente=' + otro.id, 'dofi')).code, 200);
  assert.equal((await req('/api/clientes/factura-gemicar/70001/pdf?cliente=' + c.id, 'dmec')).code, 403, 'el mecánico no');
});
