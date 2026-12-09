// 27/11/2026 · Tarifas de fabricantes (fase 1): lectura de los CSV reales de Docnet (YUASA y KUMHO), medida del neumático,
// reglas del PVP al cliente, vista previa, aplicar, segunda carga con subidas y bajas, permisos y talleres separados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.COOKIE_SECURE = 'false';
const { leerTarifa, unirArchivos, neumatico, bateria, pvpCliente } = await import('../server/modules/materiales/tarifas-lector.js');
const YUASA = fs.readFileSync(new URL('./fixtures/tarifa-YUASA.csv', import.meta.url));
const KUMHO = fs.readFileSync(new URL('./fixtures/tarifa-KUMHO.csv', import.meta.url));

test('lector: YUASA y KUMHO de Docnet', () => {
  const y = leerTarifa('YUASA.csv', YUASA);
  assert.equal(y.fabricante, 'YUASA'); assert.equal(y.lineas.length, 332); assert.equal(y.errores.length, 0);
  assert.equal(y.lineas.filter(l => l.esNeto).length, 15, '15 líneas a neto');
  const l = y.lineas.find(x => x.referencia === 'YUASAYBX3019');
  assert.equal(l.refFabricante, 'YBX3019'); assert.equal(l.neto, 97); assert.deepEqual(l.datos, { v: 12, ah: 95 });
  assert.ok(y.avisos.some(a => a.referencia === 'GYT250LEADS'), 'avisa de la referencia sin prefijo');
  const k = leerTarifa('KUMHO.csv', KUMHO);
  assert.equal(k.fabricante, 'KUMHO'); assert.equal(k.lineas.length, 860);
  assert.ok(k.lineas.every(x => x.esNeto), 'KUMHO va todo a neto');
  assert.ok(k.lineas.filter(x => x.datos.medida).length >= 850, 'lee la medida en el 98 % o más');
  assert.equal(k.lineas.find(x => x.referencia === 'KUMHO2165303').neto, 44.798);
});

test('medida del neumático y batería', () => {
  assert.deepEqual(neumatico('205/55R1691VHS52'), { medida: '205/55R16', ancho: '205', perfil: '55', llanta: 16, carga: 91, vel: 'V', modelo: 'HS52' });
  assert.equal(neumatico('215-50 R18 92W ECSTA PS71').medida, '215/50R18');
  assert.equal(neumatico('225/40R1993(Y)PS72').vel, 'Y');
  assert.equal(neumatico('KUMHO 215/65R15C 104T').carga, 104);
  assert.equal(neumatico('225 40 19 93Y').medida, '225/40R19');
  assert.equal(neumatico('205R14109QKC53').medida, '205R14');
  assert.equal(neumatico('31X10.5R15109QMT51').medida, '31X10.5R15');
  assert.equal(neumatico('NEUMATICO'), null);
  assert.deepEqual(bateria('BATERIA AUX. GAMA NP 7,2 AH'), { ah: 7.2 });
  assert.deepEqual(bateria('BATERIA YUASA 80AMP'), { ah: 80 });
});

test('PVP al cliente: neumáticos neto + 10 €, netos Yuasa / 0,57, resto PVP de tarifa', () => {
  const reglas = [{ familia: 'NEC999', tipo: 'neto_mas_fijo', valor: 10 }, { fabricante: 'YUASA', soloNetos: true, tipo: 'pvp_desde_dto', valor: 43 }];
  assert.equal(pvpCliente({ fabricante: 'YUASA', familia: 'BAT001', esNeto: true, neto: 97, pvp: 97 }, reglas).pvp, 170.18);
  assert.equal(pvpCliente({ fabricante: 'YUASA', familia: 'BAT001', esNeto: false, neto: 88.1448, pvp: 154.64 }, reglas).pvp, 154.64);
  assert.equal(pvpCliente({ fabricante: 'KUMHO', familia: 'NEC999', esNeto: true, neto: 44.798, pvp: 44.798 }, reglas).pvp, 54.8);
  assert.equal(pvpCliente({ fabricante: 'XXXXX', familia: 'F', esNeto: true, neto: 10, pvp: 10 }, reglas).pvp, null, 'a neto y sin regla: sin PVP');
  assert.equal(pvpCliente({ fabricante: 'A', familia: 'F', esNeto: true, neto: 10, pvp: 10 }, [{ tipo: 'margen_sobre_neto', valor: 30, redondeo: '090' }]).pvp, 13.9);
});

test('unir archivos: mismo fabricante; distinto fabricante es error', () => {
  const a = leerTarifa('a.csv', YUASA), b = leerTarifa('b.csv', YUASA);
  const u = unirArchivos([a, b]);
  assert.equal(u.lineas.length, 332); assert.equal(u.repetidas, 332);
  assert.throws(() => unirArchivos([a, leerTarifa('k.csv', KUMHO)]), /fabricantes distintos/);
});

// ---------- rutas ----------
let app, t;
const ck = {};
const { crearApp } = await import('../server/index.js');
const { migrate, q, one, all, pool } = await import('../server/db.js');
const { crearSesion } = await import('../server/auth.js');
const { ROLES_BASE } = await import('../server/permisos.js');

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
const req = (method, url, user, body, host = 'tarifas.test') => app.inject({ method, url, payload: body, headers: Object.assign({ host }, user ? { cookie: ck[user] } : {}) })
  .then(r => ({ code: r.statusCode, j: (() => { try { return JSON.parse(r.body || '{}'); } catch { return {}; } })() }));
const b64 = buf => buf.toString('base64');

before(async () => {
  await migrate(() => {});
  t = await taller('prueba-tarifas', 'tarifas.test');
  const t2 = await taller('prueba-tarifas-2', 'tarifas2.test');
  await usuario(t, 'tajefe', 'admin'); await usuario(t, 'tameca', 'mecanico'); await usuario(t2, 'taotro', 'admin');
  app = await crearApp({ logger: false });
});
after(async () => { await app.close(); await pool.end(); });

test('carga con vista previa, aplicar, segunda carga con cambios y bajas', async () => {
  assert.equal((await req('GET', '/api/materiales/tprov', 'tameca')).code, 403, 'el mecánico no ve tarifas');
  let r = await req('GET', '/api/materiales/tprov', 'tajefe');
  assert.equal(r.j.proveedores[0].clave, 'docnet'); assert.equal(r.j.reglas.length, 2, 'reglas de partida');

  r = await req('POST', '/api/materiales/tprov/previa', 'tajefe', { fecha: '2026-11-20', archivos: [{ nombre: 'YUASA.csv', datos: b64(YUASA) }] });
  assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.equal(r.j.fabricante, 'YUASA'); assert.equal(r.j.resumen.nuevas, 332); assert.equal(r.j.resumen.primera, true);
  assert.equal((await one('SELECT count(*)::int AS n FROM tarifa_lineas WHERE tenant_id=$1', [t.id])).n, 0, 'la vista previa no toca las tarifas');
  const id1 = r.j.id;
  r = await req('POST', '/api/materiales/tprov/tarifas/' + id1 + '/aplicar', 'tajefe');
  assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.equal((await one('SELECT count(*)::int AS n FROM tarifa_lineas WHERE tenant_id=$1 AND activa', [t.id])).n, 332);
  assert.equal((await req('POST', '/api/materiales/tprov/tarifas/' + id1 + '/aplicar', 'tajefe')).code, 409, 'no se aplica dos veces');
  const av = await one(`SELECT titulo FROM avisos WHERE tenant_id=$1 AND ref=$2`, [t.id, 'tarifa:' + id1]);
  assert.match(av.titulo, /Tarifa YUASA cargada: 332 referencias/);

  // buscar con y sin prefijo y el PVP al cliente
  r = await req('GET', '/api/materiales/tprov/lineas?q=ybx%203019', 'tajefe');
  assert.equal(r.j.lineas[0].referencia, 'YUASAYBX3019'); assert.equal(r.j.lineas[0].pvp, 170.18); assert.equal(r.j.lineas[0].neto, 97);
  r = await req('GET', '/api/materiales/tprov/lineas?q=YUASAYBX3019', 'tajefe');
  assert.equal(r.j.lineas.length, 1);

  // segunda carga: una sube un 10 %, otra baja, una desaparece y una nueva
  let txt = YUASA.toString('latin1').split(/\r?\n/);
  txt = txt.map(l => l.startsWith('YUASAYBX1019;') ? l.replace('154,64;43;0;0;43;88,1448', '170,104;43;0;0;43;96,95928') : l)
    .map(l => l.startsWith('YUASAYBX1048;') ? l.replace('95,57;43;0;0;43;54,4749', '90;43;0;0;43;51,3') : l)
    .filter(l => !l.startsWith('YUASAYB4LB;'));
  txt.splice(3, 0, 'YUASANUEVA1;BATERIA YUASA NUEVA 12V 60AH EN;BAT001;BATERIAS AUTO;100;43;0;0;43;57');
  r = await req('POST', '/api/materiales/tprov/previa', 'tajefe', { fecha: '2026-11-27', archivos: [{ nombre: 'YUASA2.csv', datos: b64(Buffer.from(txt.join('\r\n'), 'latin1')) }] });
  assert.equal(r.j.resumen.suben, 1); assert.equal(r.j.resumen.bajan, 1); assert.equal(r.j.resumen.bajas, 1); assert.equal(r.j.resumen.nuevas, 1);
  assert.equal(r.j.muestras.suben[0].pct, 10);
  r = await req('POST', '/api/materiales/tprov/tarifas/' + r.j.id + '/aplicar', 'tajefe');
  assert.equal(r.code, 200);
  const baja = await one(`SELECT activa, baja FROM tarifa_lineas WHERE tenant_id=$1 AND referencia='YUASAYB4LB'`, [t.id]);
  assert.equal(baja.activa, false, 'la que desaparece queda de baja, no se borra');
  assert.equal((await all('SELECT * FROM tarifa_cambios WHERE tenant_id=$1', [t.id])).length, 2, 'historial de las dos que cambian');
  assert.equal((await all(`SELECT estado FROM tarifas WHERE tenant_id=$1 AND estado='activa'`, [t.id])).length, 1, 'solo una activa por fabricante');
  const ln = await one(`SELECT id FROM tarifa_lineas WHERE tenant_id=$1 AND referencia='YUASAYBX1019'`, [t.id]);
  r = await req('GET', '/api/materiales/tprov/lineas/' + ln.id, 'tajefe');
  assert.equal(r.j.cambios[0].netoAntes, 88.1448); assert.equal(r.j.cambios[0].netoAhora, 96.9593);

  // KUMHO: medida, neto + 10 €
  r = await req('POST', '/api/materiales/tprov/previa', 'tajefe', { archivos: [{ nombre: 'KUMHO.csv', datos: b64(KUMHO) }] });
  await req('POST', '/api/materiales/tprov/tarifas/' + r.j.id + '/aplicar', 'tajefe');
  r = await req('GET', '/api/materiales/tprov/lineas?q=205%2F55%20R16', 'tajefe');
  assert.ok(r.j.lineas.length >= 5); assert.ok(r.j.lineas.every(l => l.datos.medida === '205/55R16'));
  const k = r.j.lineas.find(l => l.referencia === 'KUMHO2245793');
  assert.equal(k.pvp, 60.13); assert.equal(k.neto, 50.131);

  // reglas
  r = await req('GET', '/api/materiales/tprov', 'tajefe');
  const neum = r.j.reglas.find(x => x.familia === 'NEC999');
  assert.equal((await req('PUT', '/api/materiales/tprov/reglas/' + neum.id, 'tajefe', { ...neum, valor: 12 })).code, 200);
  r = await req('GET', '/api/materiales/tprov/lineas?q=KUMHO2245793', 'tajefe');
  assert.equal(r.j.lineas[0].pvp, 62.13);
  assert.equal(r.j.lineas.length, 1);

  // otro taller no ve nada
  r = await req('GET', '/api/materiales/tprov/lineas?q=ybx3019', 'taotro', null, 'tarifas2.test');
  assert.equal(r.j.lineas.length, 0);
  assert.equal((await req('GET', '/api/materiales/tprov/tarifas/' + id1, 'taotro', null, 'tarifas2.test')).code, 404);
});

test('archivo que no es de Docnet: error claro', async () => {
  const r = await req('POST', '/api/materiales/tprov/previa', 'tajefe', { archivos: [{ nombre: 'x.csv', datos: b64(Buffer.from('a;b;c\n1;2;3')) }] });
  assert.equal(r.code, 400); assert.match(r.j.error, /REFERENCIA/);
});
