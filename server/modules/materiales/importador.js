// Materiales (fase 1, 18/11/2026): tipos generales, artículos de GemiCar (catálogo de trabajo y tarifas) y enlace con las
// líneas de compra y de venta. Solo LEE lo que manda OFICINA2 (maestros_app.ps1 → maestro_articulos.csv, solo SELECT).
// · Catálogo: artículos usados en los últimos años, con stock o dados de alta hace poco (columna Catalogo=1 del script).
// · Tarifas: el resto (cargas de marcas). Pasan al catálogo solas cuando llegan en un albarán o a mano desde la pantalla.
// · Un albarán con una referencia que no existe crea el material solo (creado_por='albaran').
// Sin imports de otros módulos: lo usan el importador de GemiCar, el lector de albaranes y la pantalla Materiales.
const limpio = s => String(s == null ? '' : s).trim();
const mayus = s => limpio(s).toUpperCase().replace(/\s+/g, ' ');
const num = s => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const cent = s => Math.round(num(s) * 100);
const si = s => ['1', 'true', 'True', 'TRUE', 's', 'S'].includes(limpio(s));
const dia = s => { const t = limpio(s); return /^\d{4}-\d{2}-\d{2}/.test(t) && !t.startsWith('1900') ? t.slice(0, 10) : null; };
const numONull = s => limpio(s) === '' ? null : num(s);
export const codigoMaterial = s => limpio(s).toUpperCase().slice(0, 60);

// Tipos generales de partida (José, 18/11/2026). Se pueden cambiar y añadir en Materiales → Tipos.
// [clave, nombre, icono, controla stock, tipos de artículo de GemiCar, palabras de la descripción]
export const TIPOS_BASE = [
  ['recambio', 'Recambio', '🔩', true, ['RE', 'CI', 'PI'], []],
  ['neumatico', 'Neumático', '🛞', true, ['NE'], ['NEUMATICO']],
  ['aceite', 'Aceite y líquidos', '🛢️', true, [], ['ACEITE', 'ANTICONGELANTE', 'REFRIGERANTE', 'LIQUIDO DE FRENOS', 'LIQUIDO FRENOS', 'LIQ. FRENOS', 'DOT 4', 'DOT4', 'ADBLUE', 'AD BLUE', 'AD-BLUE', 'LIMPIAPARABRISAS', 'LAVAPARABRISAS', 'ATF', 'VALVULINA']],
  ['consumible', 'Consumible del taller', '🧴', false, ['CO', 'RP'], []],
  ['herramienta', 'Herramienta', '🛠️', false, ['HE'], []],
  ['servicio', 'Servicio externo', '🚚', false, ['TE', 'IT', 'RI'], []],
  ['gasto', 'Gasto general', '🏢', false, ['OF', 'AL', 'TF', 'SL', 'CC', 'GE', 'PS', 'MT', 'ET', 'CF', 'IA', 'PR', 'MS', 'CH', 'IM', 'IR', 'GF'], []]
];
// Tipos de GemiCar que no son material (mano de obra y líneas de texto)
export const NO_MATERIAL = ['MO', 'ME', 'MP', 'DC'];
// Las palabras solo valen en líneas «genéricas» (repuesto, otros o sin tipo) y no si es una pieza que lleva esa palabra
const GENERICOS = ['', 'RE', 'OT'];
const PIEZAS = /\b(FILTRO|RETEN|RETÉN|JUNTA|SENSOR|BOMBA|TAPON|TAPÓN|CARTER|CÁRTER|MANGUITO|DEPOSITO|DEPÓSITO|VARILLA|INTERRUPTOR|ENFRIADOR|RADIADOR|TUBO|TUBERIA|SOPORTE|VALVULA|VÁLVULA|TERMOSTATO|KIT|PRESOSTATO|CONDUCTO|LATIGUILLO|ESCOBILLA|MOTOR LIMPIA|INYECTOR|SONDA|TANQUE)\b/;
const VISCOSIDAD = /\b\d{1,2}W-?\d{2}\b/;
const sinTildes = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

// Tipos del taller (se crean los de partida la primera vez)
export async function tiposDe(c, t) {
  let r = (await c.query('SELECT x.*, a.codigo AS asoc_codigo, a.descripcion AS asoc_desc FROM material_tipos x LEFT JOIN materiales a ON a.id=x.asociado_id WHERE x.tenant_id=$1 ORDER BY x.orden, x.id', [t])).rows;
  if (r.length) return r;
  let i = 0;
  for (const [clave, nombre, icono, stock, codigos, palabras] of TIPOS_BASE) {
    await c.query(`INSERT INTO material_tipos(tenant_id, clave, nombre, icono, controla_stock, codigos, palabras, orden) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [t, clave, nombre, icono, stock, codigos, palabras, (++i) * 10]);
  }
  return (await c.query('SELECT * FROM material_tipos WHERE tenant_id=$1 ORDER BY orden, id', [t])).rows;
}

// Tipo general de una línea o un artículo: primero las palabras (solo en líneas genéricas), luego el tipo de GemiCar
export function clasificar(tipos, codigoGemicar, descripcion) {
  const cod = limpio(codigoGemicar).toUpperCase();
  if (NO_MATERIAL.includes(cod)) return null;
  const activos = tipos.filter(x => x.activo !== false);
  if (GENERICOS.includes(cod)) {
    const d = sinTildes(mayus(descripcion));
    if (d && !PIEZAS.test(d)) {
      for (const x of activos) {
        if (x.clave === 'aceite' && VISCOSIDAD.test(d)) return x;
        if ((x.palabras || []).some(p => { const w = sinTildes(mayus(p)); return w && new RegExp('(^|[^A-Z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^A-Z0-9])').test(d); })) return x;
      }
    }
  }
  if (cod) { const x = activos.find(y => (y.codigos || []).map(s => String(s).toUpperCase()).includes(cod)); if (x) return x; }
  return null;
}

// ---------- maestro_articulos ----------
// Columnas: idArticulo, CodigoArticulo, Descripcion, TipoArticulo, Familia, Marca, RefProveedor, CodigoBarras, PVP, PrecioMedio,
// Descuento, Iva, FechaUltimaCompra, FechaUltimaVenta, NoComercializado, Stock, StockDeposito, StockMin, Ubicacion, Catalogo
export async function articulos(c, t, filas, res) {
  const tipos = await tiposDe(c, t);
  const filasN = [];
  for (const f of filas) {
    const oid = limpio(f.idArticulo), codigo = codigoMaterial(f.CodigoArticulo);
    if (!oid || !codigo) { res.saltados++; continue; }
    filasN.push({
      oid, codigo, descripcion: mayus(f.Descripcion).slice(0, 400), tipo: limpio(f.TipoArticulo).toUpperCase(), familia: mayus(f.Familia).slice(0, 80),
      marca: mayus(f.Marca).slice(0, 60), ref: limpio(f.RefProveedor).toUpperCase().slice(0, 40), barras: limpio(f.CodigoBarras).slice(0, 30),
      pvp: cent(f.PVP), pm: cent(f.PrecioMedio), dto: Math.min(100, Math.max(0, num(f.Descuento))), iva: limpio(f.Iva) !== '' ? num(f.Iva) : 21,
      ultCompra: dia(f.FechaUltimaCompra), ultVenta: dia(f.FechaUltimaVenta), baja: si(f.NoComercializado),
      stock: numONull(f.Stock), deposito: numONull(f.StockDeposito), stockMin: numONull(f.StockMin), ubicacion: limpio(f.Ubicacion).slice(0, 80), catalogo: si(f.Catalogo)
    });
  }
  if (!filasN.length) return;
  // los que ya están en el catálogo (por id de GemiCar o por código) se quedan en el catálogo
  const ex = (await c.query(`SELECT id, codigo, origen, origen_id, tipo_manual FROM materiales WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id = ANY($2)) OR codigo = ANY($3))`,
    [t, filasN.map(f => f.oid), filasN.map(f => f.codigo)])).rows;
  const porOid = new Map(ex.filter(m => m.origen === 'gemicar').map(m => [m.origen_id, m]));
  const porCod = new Map(ex.map(m => [m.codigo, m]));
  const cat = [], tar = [], usados = new Set();
  for (const f of filasN) {
    const m = porOid.get(f.oid) || porCod.get(f.codigo);
    if (m || f.catalogo) {
      // un mismo código dos veces en GemiCar: se queda el primero que llega (el script los manda del más usado al menos)
      if (usados.has(f.codigo)) { if (!m || m.origen_id !== f.oid) { tar.push(f); continue; } }
      usados.add(f.codigo); cat.push([f, m]);
    } else tar.push(f);
  }
  for (const [f, m] of cat) {
    const tipo = clasificar(tipos, f.tipo, f.descripcion);
    const datos = [f.descripcion, f.tipo, f.familia, f.marca, f.ref, f.barras, f.pvp, f.pm, f.dto, f.iva, f.stock, f.deposito, f.stockMin, f.ubicacion, f.ultVenta];
    if (m) {
      await c.query(`UPDATE materiales SET descripcion=$2, tipo_gemicar=$3, familia=$4, marca=$5, ref_proveedor=$6, codigo_barras=$7, pvp_cent=$8, precio_medio_cent=$9, dto_pct=$10, iva_pct=$11,
          stock_gemicar=$12, stock_deposito=$13, stock_min=$14, ubicacion=$15, ult_venta=GREATEST(ult_venta, $16::date), origen='gemicar', origen_id=$17,
          tipo_id = CASE WHEN tipo_manual THEN tipo_id ELSE COALESCE($18, tipo_id) END, activo = CASE WHEN $19 THEN false ELSE activo END, modificado_en=now()
        WHERE id=$1`, [m.id, ...datos, f.oid, tipo ? tipo.id : null, f.baja]);
      res.actualizados++;
    } else {
      await c.query(`INSERT INTO materiales(tenant_id, codigo, descripcion, tipo_gemicar, familia, marca, ref_proveedor, codigo_barras, pvp_cent, precio_medio_cent, dto_pct, iva_pct,
          stock_gemicar, stock_deposito, stock_min, ubicacion, ult_venta, origen, origen_id, tipo_id, controla_stock, activo, creado_por)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'gemicar',$18,$19,$20,$21,'gemicar') ON CONFLICT DO NOTHING`,
        [t, f.codigo, ...datos, f.oid, tipo ? tipo.id : null, tipo ? tipo.controla_stock : false, !f.baja]);
      res.nuevos++;
    }
  }
  if (cat.length) await c.query("DELETE FROM materiales_tarifa WHERE tenant_id=$1 AND origen='gemicar' AND origen_id = ANY($2)", [t, cat.map(([f]) => f.oid)]);
  if (tar.length) {
    await c.query(`INSERT INTO materiales_tarifa(tenant_id, origen, origen_id, codigo, descripcion, marca, familia, tipo_gemicar, ref_proveedor, pvp_cent, precio_medio_cent, dto_pct, iva_pct, modificado_en)
      SELECT $1, 'gemicar', x.oid, x.codigo, x.descripcion, x.marca, x.familia, x.tipo, x.ref, x.pvp, x.pm, x.dto, x.iva, now()
      FROM jsonb_to_recordset($2::jsonb) AS x(oid text, codigo text, descripcion text, marca text, familia text, tipo text, ref text, pvp bigint, pm bigint, dto numeric, iva numeric)
      ON CONFLICT (tenant_id, origen, origen_id) DO UPDATE SET codigo=EXCLUDED.codigo, descripcion=EXCLUDED.descripcion, marca=EXCLUDED.marca, familia=EXCLUDED.familia,
        tipo_gemicar=EXCLUDED.tipo_gemicar, ref_proveedor=EXCLUDED.ref_proveedor, pvp_cent=EXCLUDED.pvp_cent, precio_medio_cent=EXCLUDED.precio_medio_cent,
        dto_pct=EXCLUDED.dto_pct, iva_pct=EXCLUDED.iva_pct, modificado_en=now()`, [t, JSON.stringify(tar)]);
    res.tarifas = (res.tarifas || 0) + tar.length;
  }
}

// Pasa al catálogo los artículos de tarifa con esos códigos (devuelve cuántos)
export async function deTarifaACatalogo(c, t, { codigos = null, ids = null } = {}) {
  const r = await c.query(`INSERT INTO materiales(tenant_id, codigo, descripcion, marca, familia, tipo_gemicar, ref_proveedor, pvp_cent, precio_medio_cent, dto_pct, iva_pct, creado_por, origen, origen_id)
    SELECT DISTINCT ON (x.codigo) $1, x.codigo, x.descripcion, x.marca, x.familia, x.tipo_gemicar, x.ref_proveedor, x.pvp_cent, x.precio_medio_cent, x.dto_pct, x.iva_pct, 'tarifa', x.origen, x.origen_id
    FROM materiales_tarifa x WHERE x.tenant_id=$1 AND (($2::text[] IS NOT NULL AND x.codigo = ANY($2)) OR ($3::bigint[] IS NOT NULL AND x.id = ANY($3)))
    ORDER BY x.codigo, x.id DESC ON CONFLICT DO NOTHING RETURNING id, origen_id`, [t, codigos, ids]);
  if (r.rows.length) await c.query("DELETE FROM materiales_tarifa WHERE tenant_id=$1 AND origen='gemicar' AND origen_id = ANY($2)", [t, r.rows.map(x => x.origen_id)]);
  return r.rows;
}

// Tipo general de los materiales que aún no lo tienen (y su casilla de stock según el tipo)
async function clasificarMateriales(c, t, tipos, todos = false) {
  const r = (await c.query(`SELECT id, tipo_gemicar, descripcion, tipo_id FROM materiales WHERE tenant_id=$1 AND NOT tipo_manual ${todos ? '' : 'AND tipo_id IS NULL'} LIMIT 200000`, [t])).rows;
  const grupos = new Map();
  for (const m of r) {
    const x = clasificar(tipos, m.tipo_gemicar, m.descripcion);
    const id = x ? x.id : null;
    if (id === m.tipo_id) continue;
    if (!grupos.has(id)) grupos.set(id, []);
    grupos.get(id).push(m.id);
  }
  for (const [id, ids] of grupos) {
    const x = tipos.find(y => y.id === id);
    if (todos) await c.query('UPDATE materiales SET tipo_id=$2 WHERE id = ANY($1)', [ids, id]);
    else await c.query('UPDATE materiales SET tipo_id=$2, controla_stock=$3 WHERE id = ANY($1)', [ids, id, x ? x.controla_stock : false]);
  }
}
// Tipo general de las líneas de compra: el de su material; si no tiene, por el tipo de GemiCar y la descripción
async function clasificarLineas(c, t, tipos, todas = false) {
  await c.query(`UPDATE albaranes_proveedor_lineas l SET material_tipo_id=m.tipo_id FROM materiales m
    WHERE l.tenant_id=$1 AND m.id=l.material_id AND l.material_tipo_id IS DISTINCT FROM m.tipo_id`, [t]);
  const r = (await c.query(`SELECT id, tipo_articulo, descripcion, material_tipo_id FROM albaranes_proveedor_lineas
    WHERE tenant_id=$1 AND (material_id IS NULL OR material_tipo_id IS NULL) AND baja_en IS NULL AND NOT comentario ${todas ? '' : 'AND material_tipo_id IS NULL'} LIMIT 200000`, [t])).rows;
  const grupos = new Map();
  for (const l of r) {
    const x = clasificar(tipos, l.tipo_articulo, l.descripcion), id = x ? x.id : null;
    if (id === l.material_tipo_id) continue;
    if (!grupos.has(id)) grupos.set(id, []);
    grupos.get(id).push(l.id);
  }
  for (const [id, ids] of grupos) await c.query('UPDATE albaranes_proveedor_lineas SET material_tipo_id=$2 WHERE id = ANY($1)', [ids, id]);
}

// Enlaza las líneas de compra y venta con su material, crea los que faltan y pone la última compra y venta.
// c: cliente con transacción abierta o el pool. Se llama después de cada lote de artículos, albaranes o líneas de OT.
export async function enlazar(c, t, { reclasificar = false } = {}) {
  const tipos = await tiposDe(c, t);
  const porCodigo = () => c.query(`UPDATE albaranes_proveedor_lineas l SET material_id=m.id FROM materiales m
    WHERE l.tenant_id=$1 AND m.tenant_id=$1 AND l.material_id IS NULL AND l.referencia <> '' AND m.codigo=l.referencia`, [t]);
  await porCodigo();
  const pendientes = `SELECT DISTINCT referencia FROM albaranes_proveedor_lineas WHERE tenant_id=$1 AND material_id IS NULL AND referencia <> '' AND baja_en IS NULL AND NOT comentario AND NOT (tipo_articulo = ANY($2))`;
  const refs = (await c.query(pendientes, [t, NO_MATERIAL])).rows.map(x => x.referencia);
  let creados = 0;
  if (refs.length) {
    creados += (await deTarifaACatalogo(c, t, { codigos: refs })).length;
    // el resto se crea con los datos de la última línea del albarán
    creados += (await c.query(`INSERT INTO materiales(tenant_id, codigo, descripcion, tipo_gemicar, iva_pct, creado_por, origen)
      SELECT DISTINCT ON (l.referencia) $1, l.referencia, l.descripcion, l.tipo_articulo, l.iva_pct, 'albaran', 'app'
      FROM albaranes_proveedor_lineas l WHERE l.tenant_id=$1 AND l.material_id IS NULL AND l.referencia <> '' AND l.baja_en IS NULL AND NOT l.comentario AND NOT (l.tipo_articulo = ANY($2))
      ORDER BY l.referencia, l.id DESC ON CONFLICT DO NOTHING`, [t, NO_MATERIAL])).rowCount;
    await porCodigo();
  }
  await clasificarMateriales(c, t, tipos, reclasificar);
  await clasificarLineas(c, t, tipos, reclasificar);
  // ventas: líneas de material de las OT con el código del material
  await c.query(`UPDATE ot_lineas l SET material_id=m.id FROM materiales m
    WHERE l.tenant_id=$1 AND m.tenant_id=$1 AND l.material_id IS NULL AND l.tipo='material' AND l.referencia <> '' AND m.codigo=l.referencia`, [t]);
  // última compra (precio neto, proveedor) y última venta
  await c.query(`UPDATE materiales m SET ult_compra=x.fecha, ult_compra_cent=x.neto, ult_proveedor_id=x.proveedor_id FROM (
      SELECT DISTINCT ON (l.material_id) l.material_id, a.fecha, a.proveedor_id, round(l.precio * 100 * (1 - l.dto_pct / 100))::bigint AS neto
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL AND a.baja_en IS NULL AND l.unidades > 0
      ORDER BY l.material_id, a.fecha DESC NULLS LAST, l.id DESC) x
    WHERE m.id=x.material_id AND (m.ult_compra IS DISTINCT FROM x.fecha OR m.ult_compra_cent IS DISTINCT FROM x.neto OR m.ult_proveedor_id IS DISTINCT FROM x.proveedor_id)`, [t]);
  await c.query(`UPDATE materiales m SET ult_venta=x.fecha FROM (
      SELECT l.material_id, max(coalesce(o.salida, o.entrada))::date AS fecha FROM ot_lineas l JOIN ots o ON o.id=l.ot_id
      WHERE l.tenant_id=$1 AND l.material_id IS NOT NULL AND l.baja_en IS NULL GROUP BY l.material_id) x
    WHERE m.id=x.material_id AND x.fecha IS NOT NULL AND (m.ult_venta IS NULL OR m.ult_venta < x.fecha)`, [t]);
  return { creados };
}

export const TIPOS_MATERIALES = { articulos };
