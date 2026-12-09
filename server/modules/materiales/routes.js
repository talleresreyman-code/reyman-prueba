// Materiales (fase 1, 18/11/2026, migración 067): catálogo de trabajo, tarifas de marcas, tipos generales y compras por tipo.
// Datos de GemiCar (solo lectura, ver importador.js). En la app: el tipo general, la casilla de stock, activo y notas de cada
// material, los tipos y sus reglas, pasar artículos de tarifa al catálogo y dar de alta materiales a mano.
// El stock calculado (compras − ventas ± inventario) y los indicadores son las fases 2 y 3.
// Permisos: materiales.ver, materiales.gestionar; compras por tipo y márgenes con compras.costes.
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { tiposDe, enlazar, deTarifaACatalogo, codigoMaterial } from './importador.js';
import { registrarStock } from './stock.js';
import { registrarPresupuestos } from './presupuestos.js';
import { registrarAlbaranes } from './albaranes.js';
import { registrarAyudaPresupuesto } from './ayuda-presupuesto.js';
import { registrarTarifasProveedor } from './tarifas-prov.js';

export const modulo = { id: 'materiales', titulo: 'Materiales', corto: 'Materiales', icono: 'tag', orden: 24.2, menu: true, permisos: ['materiales.ver'],
  visible: tenant => configMateriales(tenant).activo !== false };
export const MATERIALES_BASE = { activo: true };
export const configMateriales = tenant => Object.assign({}, MATERIALES_BASE, ((tenant && tenant.config) || {}).materiales || {});

const e = c => c == null ? null : Math.round(Number(c)) / 100;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const menosDias = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
const like = s => '%' + String(s).replace(/[%_\\]/g, m => '\\' + m) + '%';
const err = (code, msg) => Object.assign(new Error(msg), { code });

function material(m) {
  return { id: Number(m.id), codigo: m.codigo, descripcion: m.descripcion, tipoId: m.tipo_id, tipoManual: m.tipo_manual, tipoGemicar: m.tipo_gemicar, familia: m.familia, marca: m.marca,
    refProveedor: m.ref_proveedor, codigoBarras: m.codigo_barras, pvp: e(m.pvp_cent), precioMedio: e(m.precio_medio_cent), dto: Number(m.dto_pct), iva: Number(m.iva_pct),
    controlaStock: m.controla_stock, stockGemicar: m.stock_gemicar == null ? null : Number(m.stock_gemicar), stockDeposito: m.stock_deposito == null ? null : Number(m.stock_deposito),
    stockMin: m.stock_min == null ? null : Number(m.stock_min), minimo: m.minimo == null ? null : Number(m.minimo), ubicacion: m.ubicacion, ultCompra: diaTxt(m.ult_compra), ultCompraPrecio: e(m.ult_compra_cent),
    proveedor: m.proveedor || '', ultVenta: diaTxt(m.ult_venta), activo: m.activo, notas: m.notas, creadoPor: m.creado_por, origen: m.origen,
    asociado: m.asoc_codigo ? { codigo: m.asoc_codigo, descripcion: m.asoc_desc, factor: Number(m.asociado_factor) || 1 } : null,
    asociadoTipo: m.asoc_tipo_codigo ? { codigo: m.asoc_tipo_codigo, descripcion: m.asoc_tipo_desc, factor: Number(m.asoc_tipo_factor) || 1 } : null };
}
const tipoOut = x => ({ id: x.id, clave: x.clave, nombre: x.nombre, icono: x.icono, controlaStock: x.controla_stock, codigos: x.codigos || [], palabras: x.palabras || [], orden: x.orden, activo: x.activo,
  asociado: x.asoc_codigo ? { codigo: x.asoc_codigo, descripcion: x.asoc_desc, factor: Number(x.asociado_factor) || 1 } : null });

// Búsqueda en catálogo y tarifas (también para los presupuestos, fase 4)
export async function buscarMateriales(t, texto, { tarifas = true, limite = 30 } = {}) {
  const s = String(texto || '').trim();
  if (s.length < 2) return { catalogo: [], tarifas: [] };
  const cod = codigoMaterial(s).replace(/[\s.\-\/]/g, '');
  const cat = await all(`SELECT m.*, p.nombre AS proveedor FROM materiales m LEFT JOIN proveedores p ON p.id=m.ult_proveedor_id
    WHERE m.tenant_id=$1 AND (m.codigo ILIKE $2 OR replace(replace(m.codigo,' ',''),'-','') ILIKE $3 OR m.descripcion ILIKE $2 OR m.ref_proveedor ILIKE $2 OR m.marca ILIKE $2)
    ORDER BY (m.codigo = $4) DESC, m.activo DESC, m.ult_compra DESC NULLS LAST, m.codigo LIMIT $5`, [t, like(s), like(cod), s.toUpperCase(), limite]);
  const tar = tarifas ? await all(`SELECT x.* FROM materiales_tarifa x WHERE x.tenant_id=$1 AND (x.codigo ILIKE $2 OR replace(replace(x.codigo,' ',''),'-','') ILIKE $3 OR x.descripcion ILIKE $2 OR x.ref_proveedor ILIKE $2)
    AND NOT EXISTS (SELECT 1 FROM materiales m WHERE m.tenant_id=x.tenant_id AND m.codigo=x.codigo)
    ORDER BY (x.codigo = $4) DESC, x.marca, x.codigo LIMIT $5`, [t, like(s), like(cod), s.toUpperCase(), limite]) : [];
  return { catalogo: cat.map(material), tarifas: tar.map(tarifa) };
}
const tarifa = x => ({ id: Number(x.id), codigo: x.codigo, descripcion: x.descripcion, marca: x.marca, familia: x.familia, tipoGemicar: x.tipo_gemicar, refProveedor: x.ref_proveedor,
  pvp: e(x.pvp_cent), precioMedio: e(x.precio_medio_cent), dto: Number(x.dto_pct), iva: Number(x.iva_pct) });

function periodo(qs) {
  const desde = DIA.test(qs.desde || '') ? qs.desde : menosDias(365), hasta = DIA.test(qs.hasta || '') ? qs.hasta : hoy();
  return { desde, hasta };
}

export function registrar(app) {
  registrarStock(app);
  registrarPresupuestos(app);
  registrarAlbaranes(app);
  registrarAyudaPresupuesto(app);
  registrarTarifasProveedor(app);
  const ver = { preHandler: requiere('materiales.ver') };
  const gest = { preHandler: requiere('materiales.gestionar') };
  const costes = { preHandler: requiere('compras.costes') };
  const puede = req => ({ gestionar: tiene(req.user.permisos, 'materiales.gestionar'), costes: tiene(req.user.permisos, 'compras.costes') });

  // Catálogo: tipos con su número de materiales y la lista filtrada
  app.get('/api/materiales', ver, async req => {
    const t = req.tenant.id, qs = req.query || {};
    const tipos = await tiposDe(pool, t);
    const n = await all(`SELECT tipo_id, count(*)::int AS n FROM materiales WHERE tenant_id=$1 AND activo GROUP BY tipo_id`, [t]);
    const cond = ['m.tenant_id=$1'], par = [t];
    const txt = String(qs.q || '').trim();
    if (txt) { par.push(like(txt)); par.push(like(codigoMaterial(txt).replace(/[\s.\-\/]/g, ''))); cond.push(`(m.codigo ILIKE $${par.length - 1} OR replace(replace(m.codigo,' ',''),'-','') ILIKE $${par.length} OR m.descripcion ILIKE $${par.length - 1} OR m.marca ILIKE $${par.length - 1} OR m.ref_proveedor ILIKE $${par.length - 1})`); }
    if (qs.tipo === 'sin') cond.push('m.tipo_id IS NULL');
    else if (/^\d+$/.test(qs.tipo || '')) { par.push(+qs.tipo); cond.push('m.tipo_id=$' + par.length); }
    if (qs.stock === '1') cond.push('m.controla_stock');
    if (qs.bajas !== '1') cond.push('m.activo');
    if (qs.origen && ['gemicar', 'albaran', 'tarifa', 'mano'].includes(qs.origen)) { par.push(qs.origen); cond.push('m.creado_por=$' + par.length); }
    const orden = { codigo: 'm.codigo', compra: 'm.ult_compra DESC NULLS LAST, m.codigo', venta: 'm.ult_venta DESC NULLS LAST, m.codigo', descripcion: 'm.descripcion, m.codigo' }[qs.orden] || 'm.ult_compra DESC NULLS LAST, m.ult_venta DESC NULLS LAST, m.codigo';
    const total = (await one(`SELECT count(*)::int AS n FROM materiales m WHERE ${cond.join(' AND ')}`, par)).n;
    par.push(Math.min(Math.max(parseInt(qs.limite, 10) || 100, 1), 500));
    const filas = await all(`SELECT m.*, p.nombre AS proveedor FROM materiales m LEFT JOIN proveedores p ON p.id=m.ult_proveedor_id WHERE ${cond.join(' AND ')} ORDER BY ${orden} LIMIT $${par.length}`, par);
    const tot = await one(`SELECT (SELECT count(*)::int FROM materiales WHERE tenant_id=$1) AS catalogo, (SELECT count(*)::int FROM materiales_tarifa WHERE tenant_id=$1) AS tarifas,
      (SELECT count(*)::int FROM materiales WHERE tenant_id=$1 AND creado_por='albaran' AND creado_en > now() - interval '30 days') AS nuevos_albaran`, [t]);
    const nt = new Map(n.map(x => [x.tipo_id, x.n]));
    return { ok: true, puede: puede(req), tipos: tipos.map(x => ({ ...tipoOut(x), n: nt.get(x.id) || 0 })), sinTipo: nt.get(null) || 0, total, totales: tot, materiales: filas.map(material) };
  });

  app.get('/api/materiales/buscar', ver, async req => ({ ok: true, ...await buscarMateriales(req.tenant.id, (req.query || {}).q, { limite: 30 }) }));

  // Ficha: compras, ventas, proveedores y resumen de los últimos 12 meses
  app.get('/api/materiales/:id(^\\d+$)', ver, async (req, reply) => {
    const t = req.tenant.id;
    const m = await one(`SELECT m.*, p.nombre AS proveedor, a.codigo AS asoc_codigo, a.descripcion AS asoc_desc, ta.codigo AS asoc_tipo_codigo, ta.descripcion AS asoc_tipo_desc, ti.asociado_factor AS asoc_tipo_factor
      FROM materiales m LEFT JOIN proveedores p ON p.id=m.ult_proveedor_id LEFT JOIN materiales a ON a.id=m.asociado_id
      LEFT JOIN material_tipos ti ON ti.id=m.tipo_id LEFT JOIN materiales ta ON ta.id=ti.asociado_id WHERE m.tenant_id=$1 AND m.id=$2`, [t, req.params.id]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe ese material' });
    const compras = await all(`SELECT a.fecha, p.nombre AS proveedor, a.ref_proveedor AS albaran, l.unidades, l.precio, l.dto_pct, l.importe_cent, l.ot_ref
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id LEFT JOIN proveedores p ON p.id=a.proveedor_id
      WHERE l.tenant_id=$1 AND l.material_id=$2 AND l.baja_en IS NULL AND a.baja_en IS NULL ORDER BY a.fecha DESC NULLS LAST, l.id DESC LIMIT 30`, [t, m.id]);
    const ventas = await all(`SELECT coalesce(o.salida, o.entrada)::date AS fecha, CASE WHEN o.serie <> 'A' THEN o.serie || '-' ELSE '' END || o.numero AS ot, v.matricula,
        l.unidades, l.precio_cent, l.dto_pct FROM ot_lineas l JOIN ots o ON o.id=l.ot_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id
      WHERE l.tenant_id=$1 AND l.material_id=$2 AND l.baja_en IS NULL ORDER BY coalesce(o.salida, o.entrada) DESC NULLS LAST LIMIT 30`, [t, m.id]);
    const desde = menosDias(365);
    const rc = await one(`SELECT COALESCE(sum(l.unidades),0)::float AS uds, COALESCE(sum(l.importe_cent),0)::bigint AS importe FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      WHERE l.tenant_id=$1 AND l.material_id=$2 AND l.baja_en IS NULL AND a.baja_en IS NULL AND a.fecha >= $3`, [t, m.id, desde]);
    const rv = await one(`SELECT COALESCE(sum(l.unidades),0)::float AS uds, COALESCE(sum(round(l.unidades * l.precio_cent * (1 - l.dto_pct / 100))),0)::bigint AS importe
      FROM ot_lineas l JOIN ots o ON o.id=l.ot_id WHERE l.tenant_id=$1 AND l.material_id=$2 AND l.baja_en IS NULL AND coalesce(o.salida, o.entrada) >= $3`, [t, m.id, desde]);
    const provs = await all(`SELECT DISTINCT ON (a.proveedor_id) p.nombre, a.fecha, round(l.precio * 100 * (1 - l.dto_pct / 100))::bigint AS neto,
        count(*) OVER (PARTITION BY a.proveedor_id)::int AS veces
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id LEFT JOIN proveedores p ON p.id=a.proveedor_id
      WHERE l.tenant_id=$1 AND l.material_id=$2 AND l.baja_en IS NULL AND a.baja_en IS NULL AND l.unidades > 0 ORDER BY a.proveedor_id, a.fecha DESC NULLS LAST, l.id DESC`, [t, m.id]);
    const p = puede(req);
    const precioCompra = rc.uds > 0 ? rc.importe / rc.uds : null, precioVenta = rv.uds > 0 ? rv.importe / rv.uds : null;
    const resumen = { compradas: rc.uds, vendidas: rv.uds, precioMedioCompra: e(precioCompra), precioMedioVenta: e(precioVenta),
      margenPct: p.costes && precioCompra && precioVenta ? Math.round((precioVenta - precioCompra) / precioVenta * 1000) / 10 : null };
    const tipos = await tiposDe(pool, t);
    return { ok: true, puede: p, tipos: tipos.map(tipoOut), material: material(m), resumen,
      proveedores: provs.map(x => ({ nombre: x.nombre || '—', ultima: diaTxt(x.fecha), precio: e(x.neto), veces: x.veces })).sort((a, b) => (a.precio || 0) - (b.precio || 0)),
      compras: compras.map(x => ({ fecha: diaTxt(x.fecha), proveedor: x.proveedor || '', albaran: x.albaran, unidades: Number(x.unidades), precio: Number(x.precio), dto: Number(x.dto_pct), importe: e(x.importe_cent), ot: x.ot_ref })),
      ventas: ventas.map(x => ({ fecha: diaTxt(x.fecha), ot: x.ot, matricula: x.matricula || '', unidades: Number(x.unidades), precio: e(x.precio_cent), dto: Number(x.dto_pct) })) };
  });

  // Cambiar lo que es de la app (tipo, stock, activo, notas). Los dados de alta a mano se editan enteros.
  app.put('/api/materiales/:id(^\\d+$)', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const m = await one('SELECT * FROM materiales WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe ese material' });
    const set = [], par = [m.id];
    const pon = (col, v) => { par.push(v); set.push(col + '=$' + par.length); };
    if (b.tipoId !== undefined) {
      const tid = b.tipoId === null || b.tipoId === '' ? null : +b.tipoId;
      if (tid && !(await one('SELECT 1 FROM material_tipos WHERE tenant_id=$1 AND id=$2', [t, tid]))) return reply.code(400).send({ ok: false, error: 'Tipo no válido' });
      pon('tipo_id', tid); pon('tipo_manual', tid !== null);
    }
    if (b.controlaStock !== undefined) pon('controla_stock', !!b.controlaStock);
    if (b.activo !== undefined) pon('activo', !!b.activo);
    if (b.notas !== undefined) pon('notas', String(b.notas || '').slice(0, 2000));
    if (b.asociado !== undefined) {   // código del artículo que se añade solo (p. ej. SIGAUS); vacío = sin asociado (se usa el del tipo)
      const cod = codigoMaterial(b.asociado || '');
      const a = cod ? await one('SELECT id FROM materiales WHERE tenant_id=$1 AND codigo=$2', [t, cod]) : null;
      if (cod && !a) return reply.code(400).send({ ok: false, error: 'No existe el material ' + cod + ' (dalo de alta primero)' });
      if (a && Number(a.id) === Number(m.id)) return reply.code(400).send({ ok: false, error: 'Un material no puede llevarse a sí mismo' });
      pon('asociado_id', a ? a.id : null);
      const f = Number(String(b.asociadoFactor == null ? 1 : b.asociadoFactor).replace(',', '.'));
      pon('asociado_factor', f > 0 ? f : 1);
    }
    if (b.minimo !== undefined) { const v = b.minimo === '' || b.minimo == null ? null : Number(String(b.minimo).replace(',', '.')); if (v != null && !(v >= 0)) return reply.code(400).send({ ok: false, error: 'Mínimo no válido' }); pon('minimo', v); }
    if (m.origen === 'app') {
      if (b.descripcion !== undefined) pon('descripcion', String(b.descripcion || '').toUpperCase().trim().slice(0, 400));
      if (b.marca !== undefined) pon('marca', String(b.marca || '').toUpperCase().trim().slice(0, 60));
      if (b.refProveedor !== undefined) pon('ref_proveedor', String(b.refProveedor || '').toUpperCase().trim().slice(0, 40));
      if (b.pvp !== undefined) pon('pvp_cent', Math.round((Number(b.pvp) || 0) * 100));
      if (b.iva !== undefined) pon('iva_pct', Number(b.iva) >= 0 ? Number(b.iva) : 21);
    }
    if (!set.length) return { ok: true };
    await q(`UPDATE materiales SET ${set.join(', ')}, modificado_en=now() WHERE id=$1`, par);
    if (b.tipoId !== undefined) await q('UPDATE albaranes_proveedor_lineas SET material_tipo_id=$2 WHERE tenant_id=$3 AND material_id=$1', [m.id, b.tipoId ? +b.tipoId : null, t]);
    await auditar(t, req.user.id, 'material_cambiar', { id: m.id, codigo: m.codigo, cambios: Object.keys(b) });
    return { ok: true };
  });

  // Alta a mano (para presupuestar algo que aún no se ha comprado)
  app.post('/api/materiales', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const codigo = codigoMaterial(b.codigo), descripcion = String(b.descripcion || '').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!codigo || !descripcion) return reply.code(400).send({ ok: false, error: 'Pon el código y la descripción' });
    if (await one('SELECT 1 FROM materiales WHERE tenant_id=$1 AND codigo=$2', [t, codigo])) return reply.code(409).send({ ok: false, error: 'Ya existe un material con ese código' });
    const tipos = await tiposDe(pool, t);
    const tipo = tipos.find(x => x.id === +b.tipoId) || null;
    const r = await one(`INSERT INTO materiales(tenant_id, codigo, descripcion, tipo_id, tipo_manual, marca, ref_proveedor, pvp_cent, iva_pct, controla_stock, creado_por, origen, notas)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'mano','app',$11) RETURNING id`,
      [t, codigo, descripcion, tipo ? tipo.id : null, !!tipo, String(b.marca || '').toUpperCase().trim().slice(0, 60), String(b.refProveedor || '').toUpperCase().trim().slice(0, 40),
        Math.round((Number(b.pvp) || 0) * 100), Number(b.iva) >= 0 && b.iva !== '' && b.iva != null ? Number(b.iva) : 21,
        b.controlaStock !== undefined ? !!b.controlaStock : (tipo ? tipo.controla_stock : false), String(b.notas || '').slice(0, 2000)]);
    // si ya había compras o ventas con ese código, se enlazan
    await enlazar(pool, t);
    await auditar(t, req.user.id, 'material_alta', { id: r.id, codigo });
    return { ok: true, id: Number(r.id) };
  });

  // Tarifas de marcas: marcas con su número de artículos y búsqueda
  app.get('/api/materiales/tarifas', ver, async req => {
    const t = req.tenant.id, qs = req.query || {};
    const marcas = await all('SELECT marca, count(*)::int AS n FROM materiales_tarifa WHERE tenant_id=$1 GROUP BY marca ORDER BY count(*) DESC, marca LIMIT 300', [t]);
    const txt = String(qs.q || '').trim(), marca = String(qs.marca || '');
    let articulos = [];
    if (txt.length >= 2 || marca) {
      const cond = ['x.tenant_id=$1'], par = [t];
      if (txt) { par.push(like(txt)); par.push(like(codigoMaterial(txt).replace(/[\s.\-\/]/g, ''))); cond.push(`(x.codigo ILIKE $${par.length - 1} OR replace(replace(x.codigo,' ',''),'-','') ILIKE $${par.length} OR x.descripcion ILIKE $${par.length - 1} OR x.ref_proveedor ILIKE $${par.length - 1})`); }
      if (marca) { par.push(marca); cond.push('x.marca=$' + par.length); }
      articulos = (await all(`SELECT x.* FROM materiales_tarifa x WHERE ${cond.join(' AND ')} ORDER BY x.codigo LIMIT 100`, par)).map(tarifa);
    }
    return { ok: true, puede: puede(req), marcas, articulos };
  });
  app.post('/api/materiales/tarifas/:id(^\\d+$)/catalogo', gest, async (req, reply) => {
    const t = req.tenant.id;
    const x = await one('SELECT codigo FROM materiales_tarifa WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!x) return reply.code(404).send({ ok: false, error: 'No existe ese artículo de tarifa' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await deTarifaACatalogo(c, t, { ids: [+req.params.id] });
      await enlazar(c, t);
      await c.query('COMMIT');
      const m = await one('SELECT id FROM materiales WHERE tenant_id=$1 AND codigo=$2', [t, x.codigo]);
      await auditar(t, req.user.id, 'material_de_tarifa', { codigo: x.codigo });
      return { ok: true, id: m ? Number(m.id) : null, nuevo: r.length > 0 };
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  });

  // Tipos generales
  app.get('/api/materiales/tipos', ver, async req => ({ ok: true, puede: puede(req), tipos: (await tiposDe(pool, req.tenant.id)).map(tipoOut) }));
  const lista = (v, max) => [...new Set((Array.isArray(v) ? v : String(v || '').split(','))
    .map(s => String(s).toUpperCase().replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, max);
  async function guardarTipo(req, reply, id) {
    const t = req.tenant.id, b = req.body || {};
    const nombre = String(b.nombre || '').trim().slice(0, 60);
    if (!nombre) return reply.code(400).send({ ok: false, error: 'Pon el nombre del tipo' });
    const codigos = lista(b.codigos, 40).map(s => s.slice(0, 4)), palabras = lista(b.palabras, 60).map(s => s.slice(0, 40));
    // un tipo de GemiCar solo puede estar en un tipo general
    const otros = await all('SELECT nombre, codigos FROM material_tipos WHERE tenant_id=$1 AND ($2::int IS NULL OR id <> $2)', [t, id]);
    for (const o of otros) { const rep = codigos.filter(c => (o.codigos || []).includes(c)); if (rep.length) return reply.code(409).send({ ok: false, error: rep.join(', ') + ' ya está en «' + o.nombre + '»' }); }
    const icono = String(b.icono || '📦').trim().slice(0, 8) || '📦';
    let r;
    if (id) r = await one(`UPDATE material_tipos SET nombre=$3, icono=$4, controla_stock=$5, codigos=$6, palabras=$7, activo=$8 WHERE tenant_id=$1 AND id=$2 RETURNING id`,
      [t, id, nombre, icono, !!b.controlaStock, codigos, palabras, b.activo !== false]);
    else {
      const clave = nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'tipo';
      const orden = (await one('SELECT COALESCE(max(orden),0)+10 AS o FROM material_tipos WHERE tenant_id=$1', [t])).o;
      r = await one(`INSERT INTO material_tipos(tenant_id, clave, nombre, icono, controla_stock, codigos, palabras, orden) VALUES ($1,$2 || CASE WHEN EXISTS (SELECT 1 FROM material_tipos WHERE tenant_id=$1 AND clave=$2) THEN '_' || floor(random()*1000)::int ELSE '' END,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [t, clave, nombre, icono, !!b.controlaStock, codigos, palabras, orden]);
    }
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe ese tipo' });
    await auditar(t, req.user.id, id ? 'material_tipo_cambiar' : 'material_tipo_alta', { id: r.id, nombre });
    if (b.asociado !== undefined && r) {   // artículo que se añade solo con todo el material de este tipo (p. ej. SIGAUS en aceites)
      const cod = codigoMaterial(b.asociado || '');
      const a = cod ? await one('SELECT id FROM materiales WHERE tenant_id=$1 AND codigo=$2', [t, cod]) : null;
      if (cod && !a) return reply.code(400).send({ ok: false, error: 'No existe el material ' + cod + ' (dalo de alta primero)' });
      const f = Number(String(b.asociadoFactor == null ? 1 : b.asociadoFactor).replace(',', '.'));
      await q('UPDATE material_tipos SET asociado_id=$3, asociado_factor=$4 WHERE tenant_id=$1 AND id=$2', [t, r.id, a ? a.id : null, f > 0 ? f : 1]);
    }
    return { ok: true, id: r.id };
  }
  app.post('/api/materiales/tipos', gest, (req, reply) => guardarTipo(req, reply, null));
  app.put('/api/materiales/tipos/:id(^\\d+$)', gest, (req, reply) => guardarTipo(req, reply, +req.params.id));
  // Volver a clasificar con las reglas actuales (no toca los tipos elegidos a mano). Opcional: casilla de stock según el tipo.
  app.post('/api/materiales/reclasificar', gest, async req => {
    const t = req.tenant.id, b = req.body || {};
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await enlazar(c, t, { reclasificar: true });
      let stock = 0;
      if (b.stock) stock = (await c.query(`UPDATE materiales m SET controla_stock=x.controla_stock FROM material_tipos x WHERE m.tenant_id=$1 AND x.id=m.tipo_id AND m.controla_stock <> x.controla_stock`, [t])).rowCount;
      await c.query('COMMIT');
      await auditar(t, req.user.id, 'materiales_reclasificar', { stock: !!b.stock });
      const n = await all('SELECT tipo_id, count(*)::int AS n FROM materiales WHERE tenant_id=$1 GROUP BY tipo_id', [t]);
      return { ok: true, porTipo: n, stockCambiados: stock };
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  });

  // Compras por tipo general (base sin IVA de las líneas de albarán de proveedor)
  app.get('/api/materiales/compras', costes, async req => {
    const t = req.tenant.id, { desde, hasta } = periodo(req.query || {});
    const tipos = await tiposDe(pool, t);
    const r = await all(`SELECT l.material_tipo_id AS tipo_id, count(*)::int AS lineas, COALESCE(sum(l.importe_cent),0)::bigint AS importe, count(DISTINCT a.proveedor_id)::int AS proveedores
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario AND a.fecha BETWEEN $2 AND $3 GROUP BY l.material_tipo_id`, [t, desde, hasta]);
    const total = r.reduce((s, x) => s + Number(x.importe), 0);
    const por = new Map(r.map(x => [x.tipo_id, x]));
    const filas = [...tipos.map(x => ({ id: x.id, nombre: x.nombre, icono: x.icono })), { id: null, nombre: 'Sin tipo', icono: '❔' }]
      .map(x => { const d = por.get(x.id) || { lineas: 0, importe: 0, proveedores: 0 }; return { ...x, lineas: d.lineas, proveedores: d.proveedores, importe: e(d.importe), pct: total ? Math.round(Number(d.importe) / total * 1000) / 10 : 0 }; })
      .filter(x => x.lineas);
    return { ok: true, desde, hasta, total: e(total), tipos: filas };
  });
  app.get('/api/materiales/compras/:tipo', costes, async (req, reply) => {
    const t = req.tenant.id, { desde, hasta } = periodo(req.query || {});
    const tid = req.params.tipo === 'sin' ? null : +req.params.tipo;
    if (req.params.tipo !== 'sin' && !Number.isInteger(tid)) return reply.code(400).send({ ok: false, error: 'Tipo no válido' });
    const par = [t, desde, hasta]; if (tid !== null) par.push(tid);
    const filtro = tid === null ? 'l.material_tipo_id IS NULL' : 'l.material_tipo_id=$4';
    const base = `FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id LEFT JOIN proveedores p ON p.id=a.proveedor_id
      WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario AND a.fecha BETWEEN $2 AND $3 AND ${filtro}`;
    const conceptos = await all(`SELECT l.material_id, CASE WHEN l.referencia <> '' THEN l.referencia ELSE '' END AS referencia, max(l.descripcion) AS descripcion,
        count(*)::int AS lineas, sum(l.unidades)::float AS unidades, COALESCE(sum(l.importe_cent),0)::bigint AS importe
      ${base} GROUP BY l.material_id, CASE WHEN l.referencia <> '' THEN l.referencia ELSE '' END, CASE WHEN l.referencia = '' THEN l.descripcion ELSE '' END ORDER BY sum(l.importe_cent) DESC NULLS LAST LIMIT 60`, par);
    const proveedores = await all(`SELECT p.nombre, count(*)::int AS lineas, COALESCE(sum(l.importe_cent),0)::bigint AS importe ${base} GROUP BY p.nombre ORDER BY sum(l.importe_cent) DESC NULLS LAST LIMIT 20`, par);
    return { ok: true, desde, hasta,
      conceptos: conceptos.map(x => ({ materialId: x.material_id ? Number(x.material_id) : null, referencia: x.referencia, descripcion: x.descripcion, lineas: x.lineas, unidades: x.unidades, importe: e(x.importe) })),
      proveedores: proveedores.map(x => ({ nombre: x.nombre || '—', lineas: x.lineas, importe: e(x.importe) })) };
  });
}
