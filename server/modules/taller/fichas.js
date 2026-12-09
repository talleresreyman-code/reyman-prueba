// Fichas de cliente y de coche desde la app (24/11/2026): alta y cambio de datos al dar de alta una cita, una OT o un
// presupuesto libre, y desde la ficha de la OT. GemiCar es solo lectura: lo que se cambia aquí se queda en la app.
// Para que la importación de GemiCar no lo deshaga, cada ficha guarda qué campos se cambiaron en la app y cuándo
// (clientes.gemicar.app_campos / app_editado; vehiculos.datos_extra.app_campos / app_editado). Mientras GemiCar no cambie
// esa ficha después, el importador respeta esos campos (taller/importador.js, `respetarApp`).
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { normMarca, normMatricula, mayus, reglaNif, telefonos } from './importador.js';

const puede = p => tiene(p, 'citas.gestionar') || tiene(p, 'taller.recepcion') || tiene(p, 'materiales.gestionar') || tiene(p, 'facturacion.borradores');
const txt = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const ahoraLocal = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 19);
const err = (code, msg) => Object.assign(new Error(msg), { code });

// Código de los clientes nuevos (24/11/2026): sigue la numeración de GemiCar, como las OT y los presupuestos.
// El mayor entre «Siguiente nº de cliente» de Ajustes → Series y numeración y el siguiente al último código numérico
// que hay en la app (los de GemiCar y los de la app; no cuentan los antiguos 900001… de la app).
export async function codigoClienteApp(c, t) {
  await c.query('SELECT pg_advisory_xact_lock(4203, $1)', [t]);
  const cfg = ((await c.query('SELECT config FROM tenants WHERE id=$1', [t])).rows[0] || {}).config || {};
  const sig = Number((cfg.numeracion || {}).clienteSiguiente) || 0;
  const ult = Number((await c.query("SELECT max(codigo::bigint) AS n FROM clientes WHERE tenant_id=$1 AND codigo ~ '^[0-9]{1,9}$' AND codigo::bigint < 900000", [t])).rows[0].n) || 0;
  let n = Math.max(sig, ult + 1, 1);
  while ((await c.query('SELECT 1 FROM clientes WHERE tenant_id=$1 AND codigo=$2', [t, String(n)])).rows[0]) n++;
  return String(n);
}
const codigoValido = s => /^[0-9A-Z]{1,12}$/.test(s);

export async function marcaIdDe(c, t, texto) {
  const n = normMarca(texto || '');
  if (!n) return null;
  return ((await c.query('SELECT id FROM marcas WHERE tenant_id=$1 AND (nombre=$2 OR $2 = ANY(variantes))', [t, n])).rows[0]
    || (await c.query('INSERT INTO marcas(tenant_id, nombre) VALUES ($1,$2) ON CONFLICT (tenant_id, nombre) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id', [t, n])).rows[0]).id;
}

// ---------- Cliente ----------
const CAMPOS_CLI = ['codigo', 'tipo', 'nombre', 'nombre_comercial', 'nif', 'direccion', 'cp', 'poblacion', 'provincia', 'movil', 'telefono', 'email', 'observaciones'];
function datosCliente(b) {
  const d = {};
  if ('nombre' in b) { d.nombre = mayus(txt(b.nombre, 120)); if (!d.nombre) throw err(400, 'Falta el nombre del cliente'); }
  if ('codigo' in b && String(b.codigo || '').trim()) { d.codigo = String(b.codigo).trim().toUpperCase().replace(/\s+/g, ''); if (!codigoValido(d.codigo)) throw err(400, 'El nº de cliente solo puede llevar números y letras (máximo 12)'); }
  if ('nombre_comercial' in b) d.nombre_comercial = mayus(txt(b.nombre_comercial, 120));
  if ('nif' in b) { const n = reglaNif(b.nif); Object.assign(d, { nif: n.nif, nif_tipo: n.tipo, nif_estado: n.estado }); }
  if ('tipo' in b) d.tipo = ['particular', 'empresa'].includes(b.tipo) ? b.tipo : 'particular';
  else if (d.nif_tipo === 'cif') d.tipo = 'empresa';
  for (const k of ['direccion', 'poblacion', 'provincia']) if (k in b) d[k] = mayus(txt(b[k], 120));
  if ('cp' in b) d.cp = txt(b.cp, 10).replace(/\s/g, '');
  if ('movil' in b || 'telefono' in b) {
    const m = String(b.movil || '').replace(/\D/g, ''), f = String(b.telefono || '').replace(/\D/g, '');
    if (m && !/^(34|0034)?[67]\d{8}$/.test(m)) throw err(400, 'El móvil no es válido (9 cifras que empiezan por 6 o 7)');
    const tl = telefonos(m, f);
    if ('movil' in b) d.movil = tl.movil;
    if ('telefono' in b) d.telefono = f ? (tl.telefono || f.slice(-9)) : '';
  }
  if ('email' in b) { d.email = txt(b.email, 120).toLowerCase(); if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) throw err(400, 'El correo no es válido'); }
  if ('observaciones' in b) d.observaciones = txt(b.observaciones, 4000);
  return d;
}
const verCliente = c => c && ({ id: c.id, codigo: c.codigo, tipo: c.tipo, nombre: c.nombre, nombre_comercial: c.nombre_comercial, nif: c.nif, nif_estado: c.nif_estado,
  direccion: c.direccion, cp: c.cp, poblacion: c.poblacion, provincia: c.provincia, movil: String(c.movil || '').replace(/^\+34/, ''), telefono: c.telefono, email: c.email,
  observaciones: c.observaciones, origen: c.origen, bloqueado: c.bloqueado, factura_fin_mes: !!c.factura_fin_mes });

export async function crearCliente(c, t, b) {
  const d = datosCliente({ ...b, nombre: b.nombre });
  // mismo NIF ya dado de alta: se usa esa ficha en vez de duplicarla
  if (d.nif && d.nif_estado !== 'revisar') {
    const ya = (await c.query('SELECT * FROM clientes WHERE tenant_id=$1 AND nif=$2 AND fusionado_en IS NULL AND baja_en IS NULL LIMIT 1', [t, d.nif])).rows[0];
    if (ya) throw Object.assign(err(409, 'Ya hay un cliente con el NIF ' + d.nif + ': ' + ya.nombre), { cliente: verCliente(ya) });
  }
  if (d.codigo) { if ((await c.query('SELECT 1 FROM clientes WHERE tenant_id=$1 AND codigo=$2', [t, d.codigo])).rows[0]) throw err(409, 'El nº de cliente ' + d.codigo + ' ya lo tiene otro cliente'); }
  else d.codigo = await codigoClienteApp(c, t);
  const cols = Object.keys(d);
  return (await c.query(`INSERT INTO clientes(tenant_id, origen, ${cols.join(', ')}) VALUES ($1,'app',${cols.map((_, i) => '$' + (i + 2)).join(',')}) RETURNING *`, [t, ...cols.map(k => d[k])])).rows[0];
}

// ---------- Coche ----------
function datosVehiculo(b) {
  const d = {}, extra = {};
  if ('matricula' in b) { const m = normMatricula(b.matricula || ''); if (!m.matricula || m.matricula.length < 4) throw err(400, 'Falta la matrícula'); d.matricula = m.matricula; d.matricula_tipo = m.tipo; }
  if ('bastidor' in b) { d.bastidor = txt(b.bastidor, 30).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (d.bastidor && d.bastidor.length !== 17) throw err(400, 'El bastidor (VIN) tiene que tener 17 caracteres'); }
  for (const k of ['modelo', 'version', 'motor_codigo']) if (k in b) d[k] = mayus(txt(b[k], 80));
  if ('combustible' in b) d.combustible = ['', 'gasolina', 'diesel', 'hibrido', 'electrico', 'glp', 'gnc', 'hidrogeno'].includes(b.combustible) ? b.combustible : '';
  if ('fecha_matriculacion' in b) d.fecha_matriculacion = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha_matriculacion || '') ? b.fecha_matriculacion : null;
  if ('km' in b) { const k = Number(String(b.km || '').replace(/\D/g, '')) || null; d.km_ultimo = k; if (k) d.km_fecha = new Date().toISOString().slice(0, 10); }
  for (const k of ['color', 'llave', 'radio', 'neumaticos']) if (k in b) extra[k] = mayus(txt(b[k], 60));
  return { d, extra };
}
async function verVehiculo(t, id) {
  const v = await one(`SELECT v.*, m.nombre AS marca FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.id=$2`, [t, id]);
  if (!v) return null;
  const ex = v.datos_extra || {};
  const tit = await one(`SELECT c.* FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id WHERE vc.tenant_id=$1 AND vc.vehiculo_id=$2 AND vc.hasta IS NULL
    ORDER BY (vc.papel='titular') DESC, vc.desde DESC NULLS LAST, vc.id DESC LIMIT 1`, [t, v.id]);
  return { id: v.id, matricula: v.matricula, bastidor: v.bastidor, marca: v.marca || '', modelo: v.modelo, version: v.version, motor_codigo: v.motor_codigo || ex.motor || '',
    combustible: v.combustible, fecha_matriculacion: v.fecha_matriculacion ? new Date(v.fecha_matriculacion).toLocaleDateString('sv-SE') : '', km: v.km_ultimo || '',
    color: ex.color || '', llave: ex.llave || '', radio: ex.radio || '', neumaticos: ex.neumaticos || '', origen: v.origen, titular: verCliente(tit) };
}
async function ponerTitular(c, t, vehId, cliId) {
  if (!cliId) return;
  if (!(await c.query('SELECT 1 FROM clientes WHERE tenant_id=$1 AND id=$2', [t, cliId])).rows[0]) throw err(400, 'Ese cliente no existe');
  const ya = (await c.query("SELECT cliente_id FROM vehiculo_clientes WHERE tenant_id=$1 AND vehiculo_id=$2 AND papel='titular' AND hasta IS NULL", [t, vehId])).rows;
  if (ya.length === 1 && Number(ya[0].cliente_id) === Number(cliId)) return;
  await c.query("UPDATE vehiculo_clientes SET hasta=current_date WHERE tenant_id=$1 AND vehiculo_id=$2 AND papel='titular' AND hasta IS NULL AND cliente_id <> $3", [t, vehId, cliId]);
  if (!(await c.query("SELECT 1 FROM vehiculo_clientes WHERE tenant_id=$1 AND vehiculo_id=$2 AND cliente_id=$3 AND papel='titular' AND hasta IS NULL", [t, vehId, cliId])).rows[0])
    await c.query(`INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde, origen) VALUES ($1,$2,$3,'titular',current_date,'app')`, [t, vehId, cliId]);
}

const enTransaccion = async fn => {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
};

export function registrarFichas(app) {
  const pre = { preHandler: requiere() };
  const conPermiso = fn => async (req, reply) => {
    if (!puede(req.user.permisos)) return reply.code(403).send({ ok: false, error: 'Solo oficina y administración cambian las fichas de clientes y coches' });
    try { return await fn(req, reply); }
    catch (e) { if (e.code >= 400 && e.code < 500) return reply.code(e.code).send({ ok: false, error: e.message, ...(e.cliente ? { cliente: e.cliente } : {}) }); throw e; }
  };

  app.get('/api/fichas/clientes', pre, conPermiso(async req => {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) return { ok: true, clientes: [] };
    const dig = q.replace(/\D/g, '');
    const r = await all(`SELECT * FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND baja_en IS NULL
      AND (nombre ILIKE $2 OR nif ILIKE $2 OR codigo = $4 OR ($3 <> '' AND (movil LIKE '%'||$3 OR telefono LIKE '%'||$3))) ORDER BY nombre LIMIT 12`,
    [req.tenant.id, '%' + q.replace(/[%_]/g, '') + '%', dig.length >= 6 ? dig.slice(-9) : '', q]);
    return { ok: true, clientes: r.map(verCliente) };
  }));
  app.get('/api/fichas/clientes/siguiente', pre, conPermiso(async req => {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const n = await codigoClienteApp(c, req.tenant.id); await c.query('ROLLBACK'); return { ok: true, codigo: n }; } finally { c.release(); }
  }));
  app.get('/api/fichas/clientes/:id(^\\d+$)', pre, conPermiso(async (req, reply) => {
    const c = await one('SELECT * FROM clientes WHERE tenant_id=$1 AND id=$2', [req.tenant.id, req.params.id]);
    return c ? { ok: true, cliente: verCliente(c) } : reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
  }));
  app.post('/api/fichas/clientes', pre, conPermiso(async req => {
    const c = await enTransaccion(cx => crearCliente(cx, req.tenant.id, req.body || {}));
    await auditar(req.tenant.id, req.user.id, 'cliente_alta', { id: c.id, codigo: c.codigo, nombre: c.nombre });
    return { ok: true, cliente: verCliente(c) };
  }));
  app.put('/api/fichas/clientes/:id(^\\d+$)', pre, conPermiso(async (req, reply) => {
    const t = req.tenant.id, id = Number(req.params.id), b = req.body || {};
    const ant = await one('SELECT * FROM clientes WHERE tenant_id=$1 AND id=$2', [t, id]);
    if (!ant) return reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
    // flota que factura a fin de mes (01/12/2026, antes la situación 11)
    if ('factura_fin_mes' in b && !!b.factura_fin_mes !== !!ant.factura_fin_mes) {
      await q('UPDATE clientes SET factura_fin_mes=$3, modificado_en=now() WHERE tenant_id=$1 AND id=$2', [t, id, !!b.factura_fin_mes]);
      await auditar(t, req.user.id, 'cliente_fin_de_mes', { id, valor: !!b.factura_fin_mes });
      ant.factura_fin_mes = !!b.factura_fin_mes;
    }
    const d = datosCliente(Object.fromEntries(Object.entries(b).filter(([k]) => CAMPOS_CLI.includes(k))));
    const cambia = Object.keys(d).filter(k => String(d[k] ?? '') !== String(ant[k] ?? ''));
    if (!cambia.length) return { ok: true, cliente: verCliente(ant), cambios: 0 };
    if (cambia.includes('codigo') && await one('SELECT 1 FROM clientes WHERE tenant_id=$1 AND codigo=$2 AND id<>$3', [t, d.codigo, id]))
      return reply.code(409).send({ ok: false, error: 'El nº de cliente ' + d.codigo + ' ya lo tiene otro cliente' });
    const g = { ...(ant.gemicar || {}) };
    if (ant.origen === 'gemicar') { g.app_campos = [...new Set([...(g.app_campos || []), ...cambia, ...(cambia.includes('nif') ? ['nif_tipo', 'nif_estado'] : [])])]; g.app_editado = ahoraLocal(); }
    const cols = [...cambia, ...(cambia.includes('nif') ? ['nif_tipo', 'nif_estado'] : [])].filter((k, i, a) => a.indexOf(k) === i);
    const c = await one(`UPDATE clientes SET ${cols.map((k, i) => `${k}=$${i + 3}`).join(', ')}, gemicar=$${cols.length + 3}::jsonb, modificado_en=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [t, id, ...cols.map(k => d[k]), JSON.stringify(g)]);
    await auditar(t, req.user.id, 'cliente_cambio', { id, campos: cambia, ...(cambia.includes('codigo') ? { codigo: { antes: ant.codigo, ahora: d.codigo } } : {}) });
    return { ok: true, cliente: verCliente(c), cambios: cambia.length };
  }));

  app.get('/api/fichas/vehiculos', pre, conPermiso(async req => {
    const t = req.tenant.id, mat = normMatricula(req.query.mat || '').matricula;
    const v = mat ? await one('SELECT id FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL AND fusionado_en IS NULL', [t, mat]) : null;
    return { ok: true, vehiculo: v ? await verVehiculo(t, v.id) : null };
  }));
  app.get('/api/fichas/vehiculos/:id(^\\d+$)', pre, conPermiso(async (req, reply) => {
    const v = await verVehiculo(req.tenant.id, Number(req.params.id));
    return v ? { ok: true, vehiculo: v } : reply.code(404).send({ ok: false, error: 'No existe ese coche' });
  }));
  app.post('/api/fichas/vehiculos', pre, conPermiso(async req => {
    const t = req.tenant.id, b = req.body || {};
    const id = await enTransaccion(async c => {
      const { d, extra } = datosVehiculo({ ...b, matricula: b.matricula });
      if ((await c.query('SELECT 1 FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL AND fusionado_en IS NULL', [t, d.matricula])).rows[0]) throw err(409, 'Ya tenemos un coche con la matrícula ' + d.matricula);
      d.marca_id = await marcaIdDe(c, t, b.marca);
      d.datos_extra = extra;
      const cols = Object.keys(d);
      const v = (await c.query(`INSERT INTO vehiculos(tenant_id, origen, ${cols.join(', ')}) VALUES ($1,'app',${cols.map((_, i) => '$' + (i + 2)).join(',')}) RETURNING id`, [t, ...cols.map(k => d[k])])).rows[0];
      await ponerTitular(c, t, v.id, Number(b.clienteId) || null);
      return v.id;
    });
    await auditar(t, req.user.id, 'vehiculo_alta', { id, matricula: normMatricula(b.matricula).matricula });
    return { ok: true, vehiculo: await verVehiculo(t, id) };
  }));
  app.put('/api/fichas/vehiculos/:id(^\\d+$)', pre, conPermiso(async (req, reply) => {
    const t = req.tenant.id, id = Number(req.params.id), b = req.body || {};
    const ant = await one('SELECT v.*, m.nombre AS marca FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.id=$2', [t, id]);
    if (!ant) return reply.code(404).send({ ok: false, error: 'No existe ese coche' });
    const cambia = await enTransaccion(async c => {
      const { d, extra } = datosVehiculo(b);
      if (d.matricula && d.matricula !== ant.matricula && (await c.query('SELECT 1 FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL AND fusionado_en IS NULL AND id<>$3', [t, d.matricula, id])).rows[0])
        throw err(409, 'Ya hay otro coche con la matrícula ' + d.matricula);
      if ('marca' in b && normMarca(b.marca || '') !== normMarca(ant.marca || '')) d.marca_id = await marcaIdDe(c, t, b.marca);
      const cam = Object.keys(d).filter(k => k !== 'km_fecha' && k !== 'matricula_tipo' && String(d[k] ?? '') !== String((k === 'fecha_matriculacion' && ant[k] ? new Date(ant[k]).toLocaleDateString('sv-SE') : ant[k]) ?? ''));
      const ex = { ...(ant.datos_extra || {}) };
      const camEx = Object.keys(extra).filter(k => String(extra[k] || '') !== String(ex[k] || ''));
      for (const k of camEx) ex[k] = extra[k];
      if (cam.length || camEx.length) {
        if (ant.origen === 'gemicar') { ex.app_campos = [...new Set([...(ex.app_campos || []), ...cam, ...camEx])]; ex.app_editado = ahoraLocal(); }
        ex.gemicar_mod = ahoraLocal();   // en las unificaciones por matrícula, el dato de la app pasa a ser el más reciente
        const cols = [...cam, ...(cam.includes('matricula') ? ['matricula_tipo'] : []), ...(cam.includes('km_ultimo') ? ['km_fecha'] : [])];
        await c.query(`UPDATE vehiculos SET ${[...cols.map((k, i) => `${k}=$${i + 3}`), `datos_extra=$${cols.length + 3}::jsonb`, 'modificado_en=now()'].join(', ')} WHERE tenant_id=$1 AND id=$2`,
          [t, id, ...cols.map(k => d[k]), JSON.stringify(ex)]);
      }
      if ('clienteId' in b && b.clienteId) await ponerTitular(c, t, id, Number(b.clienteId));
      return [...cam, ...camEx];
    });
    await auditar(t, req.user.id, 'vehiculo_cambio', { id, campos: cambia, titular: b.clienteId || undefined });
    return { ok: true, vehiculo: await verVehiculo(t, id), cambios: cambia.length };
  }));
}
