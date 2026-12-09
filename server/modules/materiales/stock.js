// Materiales · fase 2 (precios e indicadores) y fase 3 (stock calculado), 18/11/2026, migración 068.
// Stock de un material con «controlar stock»: último recuento + compras (albaranes de proveedor con fecha posterior al día
// del recuento) − ventas (líneas de OT con fecha posterior) ± ajustes hechos después del recuento. Sin recuento: el de GemiCar.
// Coste unitario de un material: media ponderada de lo comprado en los 365 días anteriores (neto, con descuento);
// si no hay compras, el último precio de compra y si no, el precio medio de GemiCar.
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';

const e = c => c == null ? null : Math.round(Number(c)) / 100;
const n2 = x => x == null ? null : Math.round(Number(x) * 100) / 100;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const menosDias = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
export const DIAS_PARADO = 180;

// Consulta del stock ($1 = taller). Devuelve una fila por material que controla stock.
export const SQL_STOCK = `
  WITH inv AS (
    SELECT DISTINCT ON (material_id) material_id, cantidad, fecha, creado_en FROM material_stock_mov
    WHERE tenant_id=$1 AND tipo='inventario' AND anulado_en IS NULL ORDER BY material_id, fecha DESC, creado_en DESC),
  cp AS (
    SELECT l.material_id, sum(l.unidades) AS u FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id JOIN inv ON inv.material_id=l.material_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND a.baja_en IS NULL AND a.fecha > inv.fecha GROUP BY l.material_id),
  vt AS (
    SELECT l.material_id, sum(l.unidades) AS u FROM ot_lineas l JOIN ots o ON o.id=l.ot_id JOIN inv ON inv.material_id=l.material_id
    WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND coalesce(o.salida, o.entrada)::date > inv.fecha GROUP BY l.material_id),
  aj AS (
    SELECT x.material_id, sum(x.cantidad) AS u FROM material_stock_mov x JOIN inv ON inv.material_id=x.material_id
    WHERE x.tenant_id=$1 AND x.tipo='ajuste' AND x.anulado_en IS NULL AND x.creado_en > inv.creado_en GROUP BY x.material_id),
  cu AS (
    SELECT l.material_id, sum(l.importe_cent)::float / nullif(sum(l.unidades), 0) AS c FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
    WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL AND a.baja_en IS NULL AND l.unidades > 0 AND a.fecha >= current_date - 365 GROUP BY l.material_id)
  SELECT m.tenant_id, m.id, m.codigo, m.descripcion, m.tipo_id, m.marca, m.ubicacion, m.ult_compra, m.ult_venta, m.stock_gemicar, m.stock_deposito,
    coalesce(m.minimo, m.stock_min) AS minimo, m.minimo IS NOT NULL AS minimo_app,
    inv.cantidad AS base, inv.fecha AS inv_fecha, coalesce(cp.u, 0) AS compras, coalesce(vt.u, 0) AS ventas, coalesce(aj.u, 0) AS ajustes,
    CASE WHEN inv.material_id IS NULL THEN m.stock_gemicar ELSE inv.cantidad + coalesce(cp.u, 0) - coalesce(vt.u, 0) + coalesce(aj.u, 0) END AS stock,
    CASE WHEN inv.material_id IS NULL THEN 'gemicar' ELSE 'app' END AS fuente,
    coalesce(cu.c, m.ult_compra_cent::float, nullif(m.precio_medio_cent, 0)::float) AS coste_u
  FROM materiales m LEFT JOIN inv ON inv.material_id=m.id LEFT JOIN cp ON cp.material_id=m.id LEFT JOIN vt ON vt.material_id=m.id
    LEFT JOIN aj ON aj.material_id=m.id LEFT JOIN cu ON cu.material_id=m.id
  WHERE m.tenant_id=$1 AND m.controla_stock AND m.activo`;

function filaStock(r, costes) {
  const stock = r.stock == null ? null : n2(r.stock), min = r.minimo == null ? null : n2(r.minimo);
  const parado = stock > 0 && (!r.ult_venta || diaTxt(r.ult_venta) < menosDias(DIAS_PARADO));
  return { id: Number(r.id), codigo: r.codigo, descripcion: r.descripcion, tipoId: r.tipo_id, marca: r.marca, ubicacion: r.ubicacion,
    stock, fuente: r.fuente, recuento: r.inv_fecha ? { fecha: diaTxt(r.inv_fecha), cantidad: n2(r.base), compras: n2(r.compras), ventas: n2(r.ventas), ajustes: n2(r.ajustes) } : null,
    stockGemicar: r.stock_gemicar == null ? null : n2(r.stock_gemicar), deposito: r.stock_deposito ? n2(r.stock_deposito) : null,
    minimo: min, minimoApp: r.minimo_app, reponer: min != null && min > 0 && stock != null && stock <= min, negativo: stock != null && stock < 0, parado,
    ultCompra: diaTxt(r.ult_compra), ultVenta: diaTxt(r.ult_venta),
    costeU: costes ? e(r.coste_u) : undefined, valor: costes && stock > 0 && r.coste_u ? e(stock * r.coste_u) : (costes ? 0 : undefined) };
}

// Stock de unos materiales (o de todos los que controlan stock)
export async function stockDe(t, ids = null, costes = false) {
  const r = await all(`SELECT * FROM (${SQL_STOCK}) s ${ids ? 'WHERE s.id = ANY($2)' : ''}`, ids ? [t, ids] : [t]);
  return new Map(r.map(x => [Number(x.id), filaStock(x, costes)]));
}

// ---------- Indicadores (fase 2) ----------
export async function indicadores(t, desde, hasta) {
  const ventas = await all(`
    WITH cu AS (
      SELECT l.material_id, sum(l.importe_cent)::float / nullif(sum(l.unidades), 0) AS c FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL AND a.baja_en IS NULL AND l.unidades > 0 AND a.fecha BETWEEN $3::date - 365 AND $3 GROUP BY l.material_id),
    v AS (
      SELECT l.material_id, sum(l.unidades)::float AS uds, sum(l.unidades * l.precio_cent * (1 - l.dto_pct / 100))::float AS venta, count(DISTINCT l.ot_id)::int AS ots
      FROM ot_lineas l JOIN ots o ON o.id=l.ot_id
      WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL AND coalesce(o.salida, o.entrada)::date BETWEEN $2 AND $3 GROUP BY l.material_id)
    SELECT m.id, m.codigo, m.descripcion, m.tipo_id, v.uds, v.venta, v.ots, coalesce(cu.c, m.ult_compra_cent::float, nullif(m.precio_medio_cent, 0)::float) AS coste_u
    FROM v JOIN materiales m ON m.id=v.material_id LEFT JOIN cu ON cu.material_id=m.id`, [t, desde, hasta]);
  const tipos = await all('SELECT id, nombre, icono FROM material_tipos WHERE tenant_id=$1 ORDER BY orden, id', [t]);
  const porTipo = new Map();
  const filas = ventas.map(x => {
    const coste = x.coste_u != null ? x.uds * x.coste_u : null;
    const margen = coste != null ? x.venta - coste : null;
    return { id: Number(x.id), codigo: x.codigo, descripcion: x.descripcion, tipoId: x.tipo_id, uds: n2(x.uds), ots: x.ots, venta: e(x.venta), coste: e(coste), margen: e(margen),
      margenPct: margen != null && x.venta > 0 ? Math.round(margen / x.venta * 1000) / 10 : null,
      precioVenta: x.uds > 0 ? e(x.venta / x.uds) : null, costeU: e(x.coste_u), sinCoste: coste == null };
  });
  let tv = 0, tc = 0, sinCoste = 0;
  for (const f of filas) {
    const k = f.tipoId || null;
    if (!porTipo.has(k)) porTipo.set(k, { venta: 0, coste: 0, uds: 0, materiales: 0, sinCoste: 0 });
    const p = porTipo.get(k);
    p.materiales++; p.uds += f.uds || 0; p.venta += f.venta || 0;
    if (f.sinCoste) { p.sinCoste += f.venta || 0; sinCoste += f.venta || 0; } else { p.coste += f.coste || 0; tc += f.coste || 0; }
    tv += f.venta || 0;
  }
  const r2 = x => Math.round(x * 100) / 100;
  const tiposOut = [...tipos.map(x => ({ id: x.id, nombre: x.nombre, icono: x.icono })), { id: null, nombre: 'Sin tipo', icono: '❔' }]
    .filter(x => porTipo.has(x.id)).map(x => { const p = porTipo.get(x.id); const vc = p.venta - p.sinCoste;
      return { ...x, venta: r2(p.venta), coste: r2(p.coste), margen: r2(vc - p.coste), margenPct: vc > 0 ? Math.round((vc - p.coste) / vc * 1000) / 10 : null, materiales: p.materiales, sinCoste: r2(p.sinCoste) }; })
    .sort((a, b) => b.venta - a.venta);
  const conCoste = filas.filter(f => !f.sinCoste && f.venta > 0);
  const bajoCoste = conCoste.filter(f => f.margen < 0).sort((a, b) => a.margen - b.margen).slice(0, 30);
  const masDeja = [...conCoste].sort((a, b) => b.margen - a.margen).slice(0, 20);
  const masVendido = [...filas].sort((a, b) => b.venta - a.venta).slice(0, 20);

  // Subidas: última compra del periodo > 10 % sobre la media de las compras anteriores (12 meses)
  const subidas = await all(`
    WITH c AS (
      SELECT l.material_id, a.fecha, a.proveedor_id, l.precio * 100 * (1 - l.dto_pct / 100) AS neto,
        row_number() OVER (PARTITION BY l.material_id ORDER BY a.fecha DESC, l.id DESC) AS rn
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL AND a.baja_en IS NULL AND l.unidades > 0 AND l.precio > 0 AND a.fecha BETWEEN $2::date - 365 AND $3)
    SELECT u.material_id, u.fecha, u.neto, avg(p.neto) AS media, count(*)::int AS veces, m.codigo, m.descripcion, pr.nombre AS proveedor
    FROM c u JOIN c p ON p.material_id=u.material_id AND p.rn > 1 JOIN materiales m ON m.id=u.material_id LEFT JOIN proveedores pr ON pr.id=u.proveedor_id
    WHERE u.rn=1 AND u.fecha >= $2 GROUP BY u.material_id, u.fecha, u.neto, m.codigo, m.descripcion, pr.nombre
    HAVING u.neto > avg(p.neto) * 1.10 ORDER BY (u.neto / avg(p.neto)) DESC LIMIT 30`, [t, desde, hasta]);
  // Comprado más caro que el mejor precio de otro proveedor (último precio de cada proveedor en 12 meses)
  const ahorro = await all(`
    WITH c AS (
      SELECT l.material_id, a.proveedor_id, a.fecha, l.unidades, l.precio * 100 * (1 - l.dto_pct / 100) AS neto, l.id
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL AND a.baja_en IS NULL AND l.unidades > 0 AND l.precio > 0 AND a.proveedor_id IS NOT NULL
        AND a.fecha BETWEEN $3::date - 365 AND $3),
    ult AS (SELECT DISTINCT ON (material_id, proveedor_id) material_id, proveedor_id, neto FROM c ORDER BY material_id, proveedor_id, fecha DESC, id DESC),
    mejor AS (SELECT DISTINCT ON (material_id) material_id, proveedor_id, neto FROM ult ORDER BY material_id, neto)
    SELECT c.material_id, m.codigo, m.descripcion, pm.nombre AS mejor_proveedor, mejor.neto AS mejor, sum(c.unidades)::float AS uds,
      sum(c.unidades * (c.neto - mejor.neto))::float AS ahorro, string_agg(DISTINCT pc.nombre, ', ') AS proveedores, max(c.neto) AS pagado
    FROM c JOIN mejor ON mejor.material_id=c.material_id JOIN materiales m ON m.id=c.material_id
      LEFT JOIN proveedores pm ON pm.id=mejor.proveedor_id LEFT JOIN proveedores pc ON pc.id=c.proveedor_id
    WHERE c.fecha BETWEEN $2 AND $3 AND c.proveedor_id <> mejor.proveedor_id AND c.neto > mejor.neto * 1.05
    GROUP BY c.material_id, m.codigo, m.descripcion, pm.nombre, mejor.neto ORDER BY 7 DESC LIMIT 30`, [t, desde, hasta]);
  return {
    desde, hasta,
    totales: { venta: r2(tv), coste: r2(tc), margen: r2(tv - sinCoste - tc), margenPct: tv - sinCoste > 0 ? Math.round((tv - sinCoste - tc) / (tv - sinCoste) * 1000) / 10 : null, sinCoste: r2(sinCoste), materiales: filas.length },
    tipos: tiposOut, masDeja, masVendido, bajoCoste,
    subidas: subidas.map(x => ({ id: Number(x.material_id), codigo: x.codigo, descripcion: x.descripcion, proveedor: x.proveedor || '', fecha: diaTxt(x.fecha),
      precio: e(x.neto), media: e(x.media), pct: Math.round((x.neto / x.media - 1) * 1000) / 10, veces: x.veces })),
    ahorro: ahorro.map(x => ({ id: Number(x.material_id), codigo: x.codigo, descripcion: x.descripcion, proveedores: x.proveedores || '', pagado: e(x.pagado),
      mejorProveedor: x.mejor_proveedor || '', mejor: e(x.mejor), uds: n2(x.uds), ahorro: e(x.ahorro) })),
    ahorroTotal: e(ahorro.reduce((s, x) => s + Number(x.ahorro || 0), 0))
  };
}

// ---------- Rutas ----------
export function registrarStock(app) {
  const ver = { preHandler: requiere('materiales.ver') };
  const gest = { preHandler: requiere('materiales.gestionar') };
  const costes = { preHandler: requiere('compras.costes') };
  const puedeCostes = req => tiene(req.user.permisos, 'compras.costes');

  // Lista de stock: filtro reponer | negativo | parado | sin_recuento | todos
  app.get('/api/materiales/stock', ver, async req => {
    const t = req.tenant.id, qs = req.query || {}, c = puedeCostes(req);
    const todos = [...(await stockDe(t, null, c)).values()];
    const n = { todos: todos.length, reponer: 0, negativo: 0, parado: 0, sin_recuento: 0, recontados: 0 };
    let valor = 0;
    for (const x of todos) { if (x.reponer) n.reponer++; if (x.negativo) n.negativo++; if (x.parado) n.parado++; if (x.fuente === 'gemicar') n.sin_recuento++; else n.recontados++; if (c) valor += x.valor || 0; }
    const f = qs.filtro || 'todos', txt = String(qs.q || '').trim().toUpperCase();
    let lista = todos.filter(x => f === 'reponer' ? x.reponer : f === 'negativo' ? x.negativo : f === 'parado' ? x.parado : f === 'sin_recuento' ? x.fuente === 'gemicar' : f === 'recontados' ? x.fuente === 'app' : true);
    if (/^\d+$/.test(qs.tipo || '')) lista = lista.filter(x => x.tipoId === +qs.tipo);
    if (txt) lista = lista.filter(x => (x.codigo + ' ' + x.descripcion + ' ' + x.marca + ' ' + x.ubicacion).toUpperCase().includes(txt));
    const orden = { codigo: (a, b) => a.codigo.localeCompare(b.codigo), valor: (a, b) => (b.valor || 0) - (a.valor || 0), ubicacion: (a, b) => (a.ubicacion || 'ZZZ').localeCompare(b.ubicacion || 'ZZZ') || a.codigo.localeCompare(b.codigo) }[qs.orden]
      || ((a, b) => (b.reponer - a.reponer) || (b.negativo - a.negativo) || a.codigo.localeCompare(b.codigo));
    lista.sort(orden);
    const total = lista.length;
    return { ok: true, n, valor: c ? Math.round(valor * 100) / 100 : null, total, diasParado: DIAS_PARADO, materiales: lista.slice(0, Math.min(Math.max(parseInt(qs.limite, 10) || 200, 1), 1000)) };
  });

  // Stock y movimientos de un material (para la ficha)
  app.get('/api/materiales/:id(^\\d+$)/stock', ver, async (req, reply) => {
    const t = req.tenant.id;
    const m = await one('SELECT id, controla_stock FROM materiales WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe ese material' });
    const s = m.controla_stock ? (await stockDe(t, [Number(m.id)], puedeCostes(req))).get(Number(m.id)) || null : null;
    const movs = await all(`SELECT x.*, u.nombre AS quien, ua.nombre AS anulo FROM material_stock_mov x LEFT JOIN users u ON u.id=x.user_id LEFT JOIN users ua ON ua.id=x.anulado_por
      WHERE x.tenant_id=$1 AND x.material_id=$2 ORDER BY x.creado_en DESC LIMIT 30`, [t, m.id]);
    return { ok: true, stock: s, movimientos: movs.map(x => ({ id: Number(x.id), tipo: x.tipo, cantidad: n2(x.cantidad), fecha: diaTxt(x.fecha), motivo: x.motivo, antes: x.stock_antes == null ? null : n2(x.stock_antes),
      quien: x.quien || '', creado: x.creado_en, anulado: x.anulado_en ? { en: x.anulado_en, quien: x.anulo || '', motivo: x.anulado_motivo } : null })) };
  });

  // Recuentos (uno o varios: inventario). Guarda lo que calculaba la app para ver la diferencia.
  app.post('/api/materiales/recuentos', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const fecha = DIA.test(b.fecha || '') ? b.fecha : hoy();
    if (fecha > hoy()) return reply.code(400).send({ ok: false, error: 'La fecha del recuento no puede ser futura' });
    const lineas = (Array.isArray(b.lineas) ? b.lineas : []).filter(l => /^\d+$/.test(String(l.id)) && l.cantidad !== '' && l.cantidad != null && Number.isFinite(Number(String(l.cantidad).replace(',', '.')))).slice(0, 2000);
    if (!lineas.length) return reply.code(400).send({ ok: false, error: 'No hay ninguna cantidad' });
    const ids = lineas.map(l => +l.id);
    const mats = await all('SELECT id, controla_stock FROM materiales WHERE tenant_id=$1 AND id = ANY($2)', [t, ids]);
    if (mats.length !== new Set(ids).size) return reply.code(400).send({ ok: false, error: 'Algún material no existe' });
    // los que aún no controlan stock pasan a controlarlo
    const sin = mats.filter(m => !m.controla_stock).map(m => m.id);
    if (sin.length) await q('UPDATE materiales SET controla_stock=true, modificado_en=now() WHERE id = ANY($1)', [sin]);
    const antes = await stockDe(t, ids);
    const c = await pool.connect();
    let dif = 0;
    try {
      await c.query('BEGIN');
      for (const l of lineas) {
        const cant = Math.round(Number(String(l.cantidad).replace(',', '.')) * 100) / 100;
        const a = antes.get(+l.id); const st = a ? a.stock : null;
        if (st != null && st !== cant) dif++;
        await c.query(`INSERT INTO material_stock_mov(tenant_id, material_id, tipo, cantidad, fecha, motivo, stock_antes, user_id) VALUES ($1,$2,'inventario',$3,$4,$5,$6,$7)`,
          [t, +l.id, cant, fecha, String(l.nota || b.nota || '').slice(0, 300), st, req.user.id]);
      }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    await auditar(t, req.user.id, 'material_recuento', { materiales: lineas.length, fecha, diferencias: dif });
    return { ok: true, guardados: lineas.length, diferencias: dif };
  });

  // Ajuste (+ entra, − sale): rotura, consumo del taller, devolución sin albarán… Necesita un recuento antes.
  app.post('/api/materiales/:id(^\\d+$)/ajuste', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const cant = Math.round(Number(String(b.cantidad || '').replace(',', '.')) * 100) / 100;
    const motivo = String(b.motivo || '').trim().slice(0, 300);
    if (!cant) return reply.code(400).send({ ok: false, error: 'Pon la cantidad (en negativo si sale)' });
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Pon el motivo del ajuste' });
    const m = await one('SELECT id FROM materiales WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe ese material' });
    if (!(await one("SELECT 1 FROM material_stock_mov WHERE tenant_id=$1 AND material_id=$2 AND tipo='inventario' AND anulado_en IS NULL", [t, m.id])))
      return reply.code(409).send({ ok: false, error: 'Haz primero un recuento de este material: sin él, el stock es el de GemiCar' });
    const st = (await stockDe(t, [Number(m.id)])).get(Number(m.id));
    await q(`INSERT INTO material_stock_mov(tenant_id, material_id, tipo, cantidad, motivo, stock_antes, user_id) VALUES ($1,$2,'ajuste',$3,$4,$5,$6)`,
      [t, m.id, cant, motivo, st ? st.stock : null, req.user.id]);
    await auditar(t, req.user.id, 'material_ajuste', { id: Number(m.id), cantidad: cant, motivo });
    return { ok: true };
  });

  app.post('/api/materiales/stock/mov/:id(^\\d+$)/anular', gest, async (req, reply) => {
    const t = req.tenant.id, motivo = String((req.body || {}).motivo || '').trim().slice(0, 300);
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Pon el motivo' });
    const r = await one(`UPDATE material_stock_mov SET anulado_en=now(), anulado_por=$3, anulado_motivo=$4 WHERE tenant_id=$1 AND id=$2 AND anulado_en IS NULL RETURNING material_id, tipo, cantidad`,
      [t, req.params.id, req.user.id, motivo]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe o ya está anulado' });
    await auditar(t, req.user.id, 'material_stock_anular', { id: +req.params.id, material: Number(r.material_id), tipo: r.tipo, motivo });
    return { ok: true };
  });

  // Indicadores de precios y márgenes (solo administración)
  app.get('/api/materiales/indicadores', costes, async req => {
    const qs = req.query || {};
    const desde = DIA.test(qs.desde || '') ? qs.desde : menosDias(365), hasta = DIA.test(qs.hasta || '') ? qs.hasta : hoy();
    return { ok: true, ...await indicadores(req.tenant.id, desde, hasta) };
  });
}
