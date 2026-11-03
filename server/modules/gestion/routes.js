// Módulo Gestión (App de prueba): clientes, vehículos, OT, presupuestos, albaranes y facturas.
// Los datos llegan de GemiCar (solo lectura) por /api/ingest/gestion/<tabla> y se guardan en tablas g_*.
// Desde la app se pueden crear clientes, vehículos, OT y presupuestos (serie APP). Las facturas solo se consultan:
// la facturación legal sigue en GemiCar.
import { all, one, q, pool } from '../../db.js';
import { requiere, requiereApiKey, auditar, sha256 } from '../../auth.js';
import { calcularTotales, RECARGO } from '../../../web/gestion-calculo.js';

export const modulo = { id: 'gestion', titulo: 'Gestión', corto: 'Gestión', icono: 'file', orden: 15, menu: true, permisos: ['gestion.ver'] };

const txt = (v, n = 500) => String(v == null ? '' : v).trim().slice(0, n);
const num = v => { const x = Number(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) ? x : 0; };
const idOk = v => /^\d{1,15}$/.test(String(v || ''));
const T = c => `coalesce(btrim(x.${c}),'')`;
const TS = c => `(nullif(btrim(x.${c}),'')::timestamp AT TIME ZONE 'Europe/Madrid')`;
const B = c => `coalesce(x.${c},0)<>0`;
// Números enteros que pueden llegar como 125000.00 (decimal de SQL Server) o como texto: se reciben como numeric y se redondean
const I = c => `round(x.${c})::int`;

/* ---------- Carga desde GemiCar ----------
   Cada tabla: definición de las columnas que manda el script (jsonb_to_recordset) y el INSERT … ON CONFLICT.
   $1 = taller, $2 = filas (jsonb), $3 = tipo de documento (P/A/F) cuando aplica. */
const DOC_REC = `id int, serie text, numero numeric, fecha text, cliente int, ot int, presupuesto int, estado numeric, aceptado numeric,
  nombre_cliente text, nif text, direccion text, matricula text, vehiculo text, km numeric, dto_especial numeric, recargo_eq numeric,
  base numeric, cuota_iva numeric, cuota_recargo numeric, total numeric, forma_pago text, observaciones text, rectificativa numeric,
  iva1 numeric, base1 numeric, cuota1 numeric, rec1 numeric, crec1 numeric, iva2 numeric, base2 numeric, cuota2 numeric, rec2 numeric, crec2 numeric,
  iva3 numeric, base3 numeric, cuota3 numeric, rec3 numeric, crec3 numeric`;
const DESGLOSE = `(SELECT coalesce(jsonb_agg(jsonb_build_object('iva', v.iva, 'base', v.base, 'cuota', coalesce(v.cuota,0), 'recargo', coalesce(v.rec,0), 'cuotaRecargo', coalesce(v.crec,0),
      'total', round(coalesce(v.base,0) + coalesce(v.cuota,0) + coalesce(v.crec,0), 2)) ORDER BY v.iva DESC), '[]'::jsonb)
    FROM (VALUES (x.iva1, x.base1, x.cuota1, x.rec1, x.crec1), (x.iva2, x.base2, x.cuota2, x.rec2, x.crec2), (x.iva3, x.base3, x.cuota3, x.rec3, x.crec3)) v(iva, base, cuota, rec, crec)
    WHERE coalesce(v.base,0) <> 0)`;

export const TABLAS = {
  clientes: `INSERT INTO g_clientes(tenant_id, gemicar_id, codigo, nombre, nif, direccion, poblacion, cp, provincia, telefono, movil, email, forma_pago, tipo_iva, bloqueado, observaciones, alta, updated_at)
    SELECT DISTINCT ON (x.id) $1, x.id, CASE WHEN btrim(x.codigo) ~ '^-?[0-9]+([.,]0*)?$' THEN round(replace(btrim(x.codigo), ',', '.')::numeric)::int END, ${T('nombre')}, upper(${T('nif')}), ${T('direccion')}, ${T('poblacion')}, ${T('cp')}, ${T('provincia')}, ${T('telefono')}, ${T('movil')}, lower(${T('email')}), ${T('forma_pago')},
      coalesce(${I('tipo_iva')},0), ${B('bloqueado')}, ${T('observaciones')}, ${TS('alta')}, now()
    FROM jsonb_to_recordset($2) AS x(id int, codigo text, nombre text, nif text, direccion text, poblacion text, cp text, provincia text, telefono text, movil text, email text,
      forma_pago text, tipo_iva numeric, bloqueado numeric, observaciones text, alta text)
    WHERE x.id IS NOT NULL
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET codigo=EXCLUDED.codigo, nombre=EXCLUDED.nombre, nif=EXCLUDED.nif, direccion=EXCLUDED.direccion, poblacion=EXCLUDED.poblacion,
      cp=EXCLUDED.cp, provincia=EXCLUDED.provincia, telefono=EXCLUDED.telefono, movil=EXCLUDED.movil, email=EXCLUDED.email, forma_pago=EXCLUDED.forma_pago, tipo_iva=EXCLUDED.tipo_iva,
      bloqueado=EXCLUDED.bloqueado, observaciones=EXCLUDED.observaciones, alta=EXCLUDED.alta, updated_at=now()`,

  vehiculos: `INSERT INTO g_vehiculos(tenant_id, gemicar_id, matricula, bastidor, marca, modelo, color, combustible, fecha_itv, observaciones, updated_at)
    SELECT DISTINCT ON (x.id) $1, x.id, upper(regexp_replace(${T('matricula')}, '[\\s-]', '', 'g')), upper(${T('bastidor')}), ${T('marca')}, ${T('modelo')}, ${T('color')}, ${T('combustible')},
      nullif(btrim(x.fecha_itv),'')::date, ${T('observaciones')}, now()
    FROM jsonb_to_recordset($2) AS x(id int, matricula text, bastidor text, marca text, modelo text, color text, combustible text, fecha_itv text, observaciones text)
    WHERE x.id IS NOT NULL
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET matricula=EXCLUDED.matricula, bastidor=EXCLUDED.bastidor, marca=EXCLUDED.marca, modelo=EXCLUDED.modelo, color=EXCLUDED.color,
      combustible=EXCLUDED.combustible, fecha_itv=EXCLUDED.fecha_itv, observaciones=EXCLUDED.observaciones, updated_at=now()`,

  propietarios: `INSERT INTO g_vehiculo_clientes(tenant_id, gemicar_id, vehiculo_id, cliente_id, baja)
    SELECT DISTINCT ON (x.id) $1, x.id, v.id, c.id, ${B('baja')}
    FROM jsonb_to_recordset($2) AS x(id int, vehiculo int, cliente int, baja numeric)
    JOIN g_vehiculos v ON v.tenant_id=$1 AND v.gemicar_id=x.vehiculo
    JOIN g_clientes c ON c.tenant_id=$1 AND c.gemicar_id=x.cliente
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET vehiculo_id=EXCLUDED.vehiculo_id, cliente_id=EXCLUDED.cliente_id, baja=EXCLUDED.baja`,

  ot: `INSERT INTO g_ot(tenant_id, gemicar_id, serie, numero, cliente_id, vehiculo_id, fecha_entrada, fecha_prevista, fecha_reparacion, km, deposito, averias, observaciones,
      abierta, situacion, situacion_recambio, aseguradora, movil, updated_at)
    SELECT DISTINCT ON (x.id) $1, x.id, ${T('serie')}, ${I('numero')}, c.id, v.id, ${TS('fecha_entrada')}, ${TS('fecha_prevista')}, ${TS('fecha_reparacion')}, ${I('km')}, ${I('deposito')}, ${T('averias')}, ${T('observaciones')},
      coalesce(x.estado,0)=0, coalesce(${I('situacion')}::text,''), coalesce(${I('situacion_recambio')}::text,''), ${T('aseguradora')}, ${T('movil')}, now()
    FROM jsonb_to_recordset($2) AS x(id int, serie text, numero int, cliente int, vehiculo int, fecha_entrada text, fecha_prevista text, fecha_reparacion text, km numeric, deposito numeric,
      averias text, observaciones text, estado numeric, situacion numeric, situacion_recambio numeric, aseguradora text, movil text)
    LEFT JOIN g_clientes c ON c.tenant_id=$1 AND c.gemicar_id=x.cliente
    LEFT JOIN g_vehiculos v ON v.tenant_id=$1 AND v.gemicar_id=x.vehiculo
    WHERE x.id IS NOT NULL
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET serie=EXCLUDED.serie, numero=EXCLUDED.numero, cliente_id=EXCLUDED.cliente_id, vehiculo_id=EXCLUDED.vehiculo_id,
      fecha_entrada=EXCLUDED.fecha_entrada, fecha_prevista=EXCLUDED.fecha_prevista, fecha_reparacion=EXCLUDED.fecha_reparacion, km=EXCLUDED.km, deposito=EXCLUDED.deposito,
      averias=CASE WHEN g_ot.editado_app THEN g_ot.averias ELSE EXCLUDED.averias END,
      observaciones=CASE WHEN g_ot.editado_app THEN g_ot.observaciones ELSE EXCLUDED.observaciones END,
      -- si GemiCar la cierra, se cierra también aquí aunque se haya cambiado en la app
      abierta=CASE WHEN NOT EXCLUDED.abierta THEN false WHEN g_ot.editado_app THEN g_ot.abierta ELSE EXCLUDED.abierta END,
      situacion=CASE WHEN g_ot.editado_app AND EXCLUDED.abierta THEN g_ot.situacion ELSE EXCLUDED.situacion END,
      situacion_recambio=EXCLUDED.situacion_recambio, aseguradora=EXCLUDED.aseguradora, movil=EXCLUDED.movil, updated_at=now()`,

  trabajos: `INSERT INTO g_ot_trabajos(tenant_id, gemicar_id, ot_id, descripcion, minutos_previstos, minutos_facturados, operario, estado)
    SELECT DISTINCT ON (x.id) $1, x.id, o.id, ${T('descripcion')}, ${I('minutos_previstos')}, ${I('minutos_facturados')}, ${T('operario')}, ${I('estado')}
    FROM jsonb_to_recordset($2) AS x(id int, ot int, descripcion text, minutos_previstos numeric, minutos_facturados numeric, operario text, estado numeric)
    JOIN g_ot o ON o.tenant_id=$1 AND o.gemicar_id=x.ot
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET ot_id=EXCLUDED.ot_id, descripcion=EXCLUDED.descripcion, minutos_previstos=EXCLUDED.minutos_previstos,
      minutos_facturados=EXCLUDED.minutos_facturados, operario=EXCLUDED.operario, estado=EXCLUDED.estado`,

  documentos: `INSERT INTO g_documentos(tenant_id, tipo, gemicar_id, serie, numero, fecha, cliente_id, ot_id, presupuesto_id, estado, aceptado, nombre_cliente, nif, direccion, matricula, vehiculo, km,
      dto_especial, recargo_eq, base, cuota_iva, cuota_recargo, total, desglose, forma_pago, observaciones, rectificativa, updated_at)
    SELECT DISTINCT ON (x.id) $1, $3, x.id, ${T('serie')}, ${I('numero')}, nullif(btrim(x.fecha),'')::date, c.id, o.id, p.id, ${I('estado')}, ${B('aceptado')}, ${T('nombre_cliente')}, upper(${T('nif')}), ${T('direccion')},
      upper(regexp_replace(${T('matricula')}, '[\\s-]', '', 'g')), ${T('vehiculo')}, ${I('km')}, coalesce(x.dto_especial,0), ${B('recargo_eq')}, coalesce(x.base,0), coalesce(x.cuota_iva,0),
      coalesce(x.cuota_recargo,0), coalesce(x.total,0), ${DESGLOSE}, ${T('forma_pago')}, ${T('observaciones')}, ${B('rectificativa')}, now()
    FROM jsonb_to_recordset($2) AS x(${DOC_REC})
    LEFT JOIN g_clientes c ON c.tenant_id=$1 AND c.gemicar_id=x.cliente
    LEFT JOIN g_ot o ON o.tenant_id=$1 AND o.gemicar_id=x.ot
    LEFT JOIN g_documentos p ON p.tenant_id=$1 AND p.tipo='P' AND p.gemicar_id=x.presupuesto
    WHERE x.id IS NOT NULL
    ON CONFLICT (tenant_id, tipo, gemicar_id) DO UPDATE SET serie=EXCLUDED.serie, numero=EXCLUDED.numero, fecha=EXCLUDED.fecha, cliente_id=EXCLUDED.cliente_id, ot_id=EXCLUDED.ot_id,
      presupuesto_id=EXCLUDED.presupuesto_id, estado=EXCLUDED.estado, aceptado=EXCLUDED.aceptado, nombre_cliente=EXCLUDED.nombre_cliente, nif=EXCLUDED.nif, direccion=EXCLUDED.direccion,
      matricula=EXCLUDED.matricula, vehiculo=EXCLUDED.vehiculo, km=EXCLUDED.km, dto_especial=EXCLUDED.dto_especial, recargo_eq=EXCLUDED.recargo_eq, base=EXCLUDED.base,
      cuota_iva=EXCLUDED.cuota_iva, cuota_recargo=EXCLUDED.cuota_recargo, total=EXCLUDED.total, desglose=EXCLUDED.desglose, forma_pago=EXCLUDED.forma_pago,
      observaciones=EXCLUDED.observaciones, rectificativa=EXCLUDED.rectificativa, updated_at=now()`,

  lineas: `INSERT INTO g_documento_lineas(tenant_id, tipo, gemicar_id, documento_id, orden, tipo_articulo, codigo, descripcion, unidades, precio, dto, iva, albaran_gemicar)
    SELECT DISTINCT ON (x.id) $1, $3, x.id, d.id, coalesce(${I('orden')}, x.id), ${T('tipo_articulo')}, ${T('codigo')}, ${T('descripcion')}, coalesce(x.unidades,0), coalesce(x.precio,0), coalesce(x.dto,0),
      coalesce(x.iva,0), x.albaran
    FROM jsonb_to_recordset($2) AS x(id int, doc int, orden numeric, tipo_articulo text, codigo text, descripcion text, unidades numeric, precio numeric, dto numeric, iva numeric, albaran int)
    JOIN g_documentos d ON d.tenant_id=$1 AND d.tipo=$3 AND d.gemicar_id=x.doc
    ON CONFLICT (tenant_id, tipo, gemicar_id) DO UPDATE SET documento_id=EXCLUDED.documento_id, orden=EXCLUDED.orden, tipo_articulo=EXCLUDED.tipo_articulo, codigo=EXCLUDED.codigo,
      descripcion=EXCLUDED.descripcion, unidades=EXCLUDED.unidades, precio=EXCLUDED.precio, dto=EXCLUDED.dto, iva=EXCLUDED.iva, albaran_gemicar=EXCLUDED.albaran_gemicar`,

  articulos: `INSERT INTO g_articulos(tenant_id, gemicar_id, codigo, descripcion, tipo_articulo, familia, pvp, pme, iva, stock, control_stock, ultima_venta)
    SELECT DISTINCT ON (x.id) $1, x.id, ${T('codigo')}, ${T('descripcion')}, ${T('tipo_articulo')}, ${T('familia')}, coalesce(x.pvp,0), coalesce(x.pme,0), coalesce(x.iva,21), coalesce(x.stock,0),
      coalesce(x.control_stock,1)<>0, nullif(btrim(x.ultima_venta),'')::date
    FROM jsonb_to_recordset($2) AS x(id int, codigo text, descripcion text, tipo_articulo text, familia text, pvp numeric, pme numeric, iva numeric, stock numeric, control_stock numeric, ultima_venta text)
    WHERE x.id IS NOT NULL
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET codigo=EXCLUDED.codigo, descripcion=EXCLUDED.descripcion, tipo_articulo=EXCLUDED.tipo_articulo, familia=EXCLUDED.familia,
      pvp=EXCLUDED.pvp, pme=EXCLUDED.pme, iva=EXCLUDED.iva, stock=EXCLUDED.stock, control_stock=EXCLUDED.control_stock, ultima_venta=EXCLUDED.ultima_venta`,

  citas: `INSERT INTO g_citas(tenant_id, gemicar_id, fecha, cliente_id, vehiculo_id, ot_id, nombre, telefono, matricula, averia, confirmada)
    SELECT DISTINCT ON (x.id) $1, x.id, ${TS('fecha')}, c.id, v.id, o.id, ${T('nombre')}, ${T('telefono')}, upper(regexp_replace(${T('matricula')}, '[\\s-]', '', 'g')), ${T('averia')}, ${B('confirmada')}
    FROM jsonb_to_recordset($2) AS x(id int, fecha text, cliente int, vehiculo int, ot int, nombre text, telefono text, matricula text, averia text, confirmada numeric)
    LEFT JOIN g_clientes c ON c.tenant_id=$1 AND c.gemicar_id=x.cliente
    LEFT JOIN g_vehiculos v ON v.tenant_id=$1 AND v.gemicar_id=x.vehiculo
    LEFT JOIN g_ot o ON o.tenant_id=$1 AND o.gemicar_id=x.ot
    WHERE x.id IS NOT NULL
    ON CONFLICT (tenant_id, gemicar_id) DO UPDATE SET fecha=EXCLUDED.fecha, cliente_id=EXCLUDED.cliente_id, vehiculo_id=EXCLUDED.vehiculo_id, ot_id=EXCLUDED.ot_id, nombre=EXCLUDED.nombre,
      telefono=EXCLUDED.telefono, matricula=EXCLUDED.matricula, averia=EXCLUDED.averia, confirmada=EXCLUDED.confirmada`,

  catalogo: `INSERT INTO g_catalogos(tenant_id, tipo, clave, datos)
    SELECT DISTINCT ON (btrim(e->>'clave')) $1, $3, btrim(e->>'clave'), e FROM jsonb_array_elements($2) e WHERE coalesce(btrim(e->>'clave'),'') <> ''
    ON CONFLICT (tenant_id, tipo, clave) DO UPDATE SET datos=EXCLUDED.datos`
};
const CON_TIPO = { documentos: /^[PAF]$/, lineas: /^[PAF]$/, catalogo: /^(tipo_articulo|forma_pago|iva|situacion_recambio|operario)$/ };

// Filas: JSON {filas:[…]} o un array directamente
export async function importar(tenantId, tabla, filas, tipo) {
  const sql = TABLAS[tabla];
  if (!sql) throw Object.assign(new Error('Tabla desconocida: ' + tabla), { code: 400 });
  if (CON_TIPO[tabla] && !CON_TIPO[tabla].test(String(tipo || ''))) throw Object.assign(new Error('Falta o no vale el tipo para ' + tabla), { code: 400 });
  if (!Array.isArray(filas)) throw Object.assign(new Error('Faltan las filas'), { code: 400 });
  if (filas.length > 5000) throw Object.assign(new Error('Máximo 5000 filas por envío'), { code: 413 });
  const t0 = Date.now();
  const params = CON_TIPO[tabla] ? [tenantId, JSON.stringify(filas), tipo] : [tenantId, JSON.stringify(filas)];
  const r = await q(sql, params);
  const ms = Date.now() - t0;
  await q('INSERT INTO g_importaciones(tenant_id, tabla, filas, ms) VALUES ($1,$2,$3,$4)', [tenantId, tabla + (tipo ? ':' + tipo : ''), r.rowCount, ms]);
  return { recibidas: filas.length, guardadas: r.rowCount, sinEnlace: filas.length - r.rowCount, ms };
}

// Recargos de equivalencia según la tabla Iva de GemiCar (si se ha cargado)
async function recargosDe(tenantId) {
  const rows = await all("SELECT datos FROM g_catalogos WHERE tenant_id=$1 AND tipo='iva'", [tenantId]);
  if (!rows.length) return RECARGO;
  const o = {};
  rows.forEach(r => { o[num(r.datos.iva)] = num(r.datos.recargo); });
  return o;
}

async function siguiente(c, tenantId, clave) {
  const r = await c.query(`INSERT INTO g_contadores(tenant_id, clave, valor) VALUES ($1,$2,1)
    ON CONFLICT (tenant_id, clave) DO UPDATE SET valor = g_contadores.valor + 1 RETURNING valor`, [tenantId, clave]);
  return r.rows[0].valor;
}

const entre = (v, min, max) => Math.min(max, Math.max(min, v));
function limpiarLineas(lineas) {
  if (!Array.isArray(lineas)) return [];
  return lineas.slice(0, 300).map((l, i) => ({
    orden: i + 1, tipo_articulo: txt(l.tipo_articulo, 4).toUpperCase(), codigo: txt(l.codigo, 30), descripcion: txt(l.descripcion, 2500),
    unidades: num(l.unidades), precio: num(l.precio), dto: entre(num(l.dto), 0, 100), iva: num(l.iva),
    articulo_id: idOk(l.articulo_id) ? Number(l.articulo_id) : null
  })).filter(l => l.descripcion || l.codigo);
}
// Valores fuera de rango: error claro en lugar de un fallo de la base de datos
function errorLineas(lineas) {
  for (const l of lineas) {
    if (Math.abs(l.unidades) > 99999) return 'Unidades fuera de rango en «' + (l.descripcion || l.codigo).slice(0, 40) + '»';
    if (Math.abs(l.precio) > 999999) return 'Precio fuera de rango en «' + (l.descripcion || l.codigo).slice(0, 40) + '»';
    if (l.iva < 0 || l.iva > 30) return 'IVA no válido en «' + (l.descripcion || l.codigo).slice(0, 40) + '»';
  }
  return null;
}
const kmValido = v => v === '' || v == null ? null : (Number.isFinite(num(v)) && num(v) >= 0 && num(v) <= 9999999 ? Math.round(num(v)) : undefined);
const fechaValida = v => { if (!v) return null; const d = new Date(v); return isNaN(d) || d.getFullYear() < 2000 || d.getFullYear() > 2100 ? undefined : d; };

const vistaOT = o => o && ({ ...o, ref: (o.origen === 'app' ? 'APP-' : (o.serie ? o.serie + '-' : '')) + (o.numero || '') });
const refDoc = d => d && ((d.origen === 'app' ? 'APP' : d.serie) + '-' + (d.numero || ''));

export function registrar(app) {
  /* ---------- Entrada de datos de GemiCar (clave de API) ---------- */
  // Solo la clave «importador» (la de deploy/instalar.sh) puede cargar datos de GemiCar: otras claves del taller, no
  const soloImportador = async (req, reply) => {
    const k = await one('SELECT nombre FROM api_keys WHERE key_hash=$1 AND activo', [sha256(req.headers['x-api-key'] || '')]);
    if (!k || !/^importador/i.test(k.nombre)) return reply.code(403).send({ ok: false, error: 'Esta clave no puede cargar datos de GemiCar (usa la clave «importador»)' });
  };
  const ingest = { preHandler: [requiereApiKey, soloImportador], bodyLimit: 30 * 1024 * 1024 };

  // Tras una carga completa de una tabla, el script manda todos sus id: lo que ya no está en GemiCar se borra aquí
  app.post('/api/ingest/gestion/:tabla/vigentes', ingest, async (req, reply) => {
    const tabla = req.params.tabla, tipo = (req.query || {}).tipo;
    const T = { propietarios: 'g_vehiculo_clientes', trabajos: 'g_ot_trabajos', lineas: 'g_documento_lineas', documentos: 'g_documentos', citas: 'g_citas' }[tabla];
    if (!T) return reply.code(400).send({ ok: false, error: 'Tabla no admitida: ' + tabla });
    if ((tabla === 'lineas' || tabla === 'documentos') && !/^[PAF]$/.test(String(tipo || ''))) return reply.code(400).send({ ok: false, error: 'Falta el tipo' });
    const ids = ((req.body || {}).ids || []).map(Number).filter(n => Number.isInteger(n) && n > 0 && n < 2147483648);
    if (!ids.length) return reply.code(400).send({ ok: false, error: 'Lista de id vacía: no se borra nada por seguridad' });
    const conTipo = tabla === 'lineas' || tabla === 'documentos';
    const r = await q(`DELETE FROM ${T} WHERE tenant_id=$1 AND gemicar_id IS NOT NULL ${conTipo ? 'AND tipo=$3' : ''} ${tabla === 'documentos' ? "AND origen='gemicar'" : ''}
      AND NOT (gemicar_id = ANY($2::int[]))`, conTipo ? [req.tenant.id, ids, tipo] : [req.tenant.id, ids]);
    await q('INSERT INTO g_importaciones(tenant_id, tabla, filas, ms) VALUES ($1,$2,$3,0)', [req.tenant.id, 'borrados ' + tabla + (tipo ? ':' + tipo : ''), r.rowCount]);
    return { ok: true, borrados: r.rowCount };
  });

  app.post('/api/ingest/gestion/:tabla', ingest, async (req, reply) => {
    const b = req.body;
    const filas = Array.isArray(b) ? b : (b && b.filas);
    try {
      const r = await importar(req.tenant.id, req.params.tabla, filas, (req.query || {}).tipo);
      return { ok: true, ...r };
    } catch (e) {
      if (e.code === 400 || e.code === 413) return reply.code(e.code).send({ ok: false, error: e.message });
      req.log.error(e, 'importar gestion');
      return reply.code(500).send({ ok: false, error: 'Error al guardar: ' + e.message });
    }
  });

  const ver = { preHandler: requiere('gestion.ver') };
  const editar = { preHandler: requiere('gestion.editar') };

  // Estado de la carga
  app.get('/api/gestion/estado', ver, async req => {
    const t = req.tenant.id;
    const c = await one(`SELECT (SELECT count(*) FROM g_clientes WHERE tenant_id=$1)::int AS clientes, (SELECT count(*) FROM g_vehiculos WHERE tenant_id=$1)::int AS vehiculos,
      (SELECT count(*) FROM g_ot WHERE tenant_id=$1)::int AS ot, (SELECT count(*) FROM g_ot WHERE tenant_id=$1 AND abierta)::int AS ot_abiertas,
      (SELECT count(*) FROM g_documentos WHERE tenant_id=$1 AND tipo='P')::int AS presupuestos, (SELECT count(*) FROM g_documentos WHERE tenant_id=$1 AND tipo='A')::int AS albaranes,
      (SELECT count(*) FROM g_documentos WHERE tenant_id=$1 AND tipo='F')::int AS facturas, (SELECT count(*) FROM g_documento_lineas WHERE tenant_id=$1)::int AS lineas,
      (SELECT count(*) FROM g_articulos WHERE tenant_id=$1)::int AS articulos, (SELECT count(*) FROM g_citas WHERE tenant_id=$1)::int AS citas`, [t]);
    const ultimas = await all(`SELECT tabla, sum(filas)::int AS filas, max(created_at) AS cuando FROM g_importaciones WHERE tenant_id=$1 GROUP BY tabla ORDER BY max(created_at) DESC LIMIT 30`, [t]);
    return { ok: true, cuentas: c, ultimas };
  });

  app.get('/api/gestion/catalogos', ver, async req => {
    const rows = await all('SELECT tipo, clave, datos FROM g_catalogos WHERE tenant_id=$1 ORDER BY tipo, clave', [req.tenant.id]);
    const o = { tipo_articulo: [], forma_pago: [], iva: [], situacion_recambio: [], operario: [] };
    rows.forEach(r => { (o[r.tipo] = o[r.tipo] || []).push(r.datos); });
    if (!o.iva.length) o.iva = [{ clave: '3', iva: 21 }, { clave: '1', iva: 10 }, { clave: '4', iva: 0 }];
    return { ok: true, ...o, recargos: await recargosDe(req.tenant.id) };
  });

  // Buscador único: matrícula, bastidor, cliente, NIF, teléfono, nº de OT o de documento
  app.get('/api/gestion/buscar', ver, async req => {
    const t = req.tenant.id, s = txt((req.query || {}).q, 60);
    if (s.length < 2) return { ok: true, vehiculos: [], clientes: [], ot: [], documentos: [] };
    const plano = s.toUpperCase().replace(/[\s-]/g, '');
    const like = '%' + s.replace(/[%_]/g, '') + '%';
    const vehiculos = await all(`SELECT v.id, v.matricula, v.marca, v.modelo, v.bastidor,
        (SELECT c.nombre FROM g_vehiculo_clientes vc JOIN g_clientes c ON c.id=vc.cliente_id WHERE vc.vehiculo_id=v.id ORDER BY vc.baja, vc.id DESC LIMIT 1) AS cliente
      FROM g_vehiculos v WHERE v.tenant_id=$1 AND (v.matricula LIKE $2 OR (length($3) >= 6 AND v.bastidor LIKE $2) OR (length($4) >= 3 AND (v.marca || ' ' || v.modelo) ILIKE $5))
      ORDER BY (v.matricula = $3) DESC, v.matricula LIMIT 20`, [t, '%' + plano + '%', plano, s, '%' + s.replace(/[%_]/g, '') + '%']);
    const digitos = s.replace(/\D/g, '');
    const clientes = await all(`SELECT id, codigo, nombre, nif, movil, telefono, poblacion FROM g_clientes
      WHERE tenant_id=$1 AND (nombre ILIKE $2 OR nif = upper($3) OR ($4 <> '' AND length($4) >= 6 AND (regexp_replace(movil,'\\D','','g') LIKE '%'||$4||'%' OR regexp_replace(telefono,'\\D','','g') LIKE '%'||$4||'%'))
        OR ($4 <> '' AND $4 = $3 AND codigo::text = $3))
      ORDER BY (nombre ILIKE $3||'%') DESC, nombre LIMIT 20`, [t, like, s, digitos]);
    let ot = [], documentos = [];
    if (/^\d{1,9}$/.test(s)) {
      ot = (await all(`SELECT o.id, o.serie, o.numero, o.origen, o.fecha_entrada, o.abierta, v.matricula, c.nombre AS cliente FROM g_ot o
        LEFT JOIN g_vehiculos v ON v.id=o.vehiculo_id LEFT JOIN g_clientes c ON c.id=o.cliente_id WHERE o.tenant_id=$1 AND o.numero=$2 ORDER BY o.fecha_entrada DESC LIMIT 10`, [t, Number(s)])).map(vistaOT);
      documentos = (await all(`SELECT id, tipo, serie, numero, origen, fecha, nombre_cliente, matricula, total FROM g_documentos WHERE tenant_id=$1 AND numero=$2 ORDER BY fecha DESC LIMIT 10`, [t, Number(s)]))
        .map(d => ({ ...d, ref: refDoc(d) }));
    }
    return { ok: true, vehiculos, clientes, ot, documentos };
  });

  const otResumen = `SELECT o.id, o.serie, o.numero, o.origen, o.fecha_entrada, o.fecha_prevista, o.km, o.averias, o.abierta, o.situacion, o.situacion_recambio,
      v.matricula, v.marca, v.modelo, c.nombre AS cliente,
      (SELECT coalesce(sum(d.base),0) FROM g_documentos d WHERE d.ot_id=o.id AND d.tipo='F') AS facturado
    FROM g_ot o LEFT JOIN g_vehiculos v ON v.id=o.vehiculo_id LEFT JOIN g_clientes c ON c.id=o.cliente_id`;
  const docResumen = `SELECT d.id, d.tipo, d.serie, d.numero, d.origen, d.fecha, d.estado, d.aceptado, d.base, d.total, d.matricula, d.nombre_cliente, d.ot_id, d.rectificativa FROM g_documentos d`;

  app.get('/api/gestion/vehiculos/:id', ver, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const v = await one('SELECT * FROM g_vehiculos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!v) return reply.code(404).send({ ok: false, error: 'No existe' });
    const propietarios = await all(`SELECT c.id, c.nombre, c.nif, c.movil, c.telefono, vc.baja FROM g_vehiculo_clientes vc JOIN g_clientes c ON c.id=vc.cliente_id
      WHERE vc.vehiculo_id=$1 ORDER BY vc.baja, vc.id DESC`, [v.id]);
    const ot = (await all(otResumen + ' WHERE o.vehiculo_id=$1 ORDER BY o.fecha_entrada DESC NULLS FIRST LIMIT 200', [v.id])).map(vistaOT);
    return { ok: true, vehiculo: v, propietarios, ot };
  });

  app.get('/api/gestion/clientes/:id', ver, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const c = await one('SELECT * FROM g_clientes WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!c) return reply.code(404).send({ ok: false, error: 'No existe' });
    const vehiculos = await all(`SELECT v.id, v.matricula, v.marca, v.modelo, vc.baja FROM g_vehiculo_clientes vc JOIN g_vehiculos v ON v.id=vc.vehiculo_id
      WHERE vc.cliente_id=$1 ORDER BY vc.baja, v.matricula`, [c.id]);
    const ot = (await all(otResumen + ' WHERE o.cliente_id=$1 ORDER BY o.fecha_entrada DESC NULLS FIRST LIMIT 100', [c.id])).map(vistaOT);
    const documentos = (await all(docResumen + ' WHERE d.cliente_id=$1 ORDER BY d.fecha DESC, d.id DESC LIMIT 100', [c.id])).map(d => ({ ...d, ref: refDoc(d) }));
    const facturado = await one(`SELECT coalesce(sum(base) FILTER (WHERE fecha >= date_trunc('year', now()) - interval '1 year'),0) AS ultimo_anio, coalesce(sum(base),0) AS total, count(*)::int AS n
      FROM g_documentos WHERE cliente_id=$1 AND tipo='F'`, [c.id]);
    return { ok: true, cliente: c, vehiculos, ot, documentos, facturado };
  });

  app.get('/api/gestion/ot', ver, async req => {
    const rows = await all(otResumen + ` WHERE o.tenant_id=$1 AND o.abierta ORDER BY o.fecha_entrada DESC NULLS FIRST LIMIT 300`, [req.tenant.id]);
    return { ok: true, ot: rows.map(vistaOT) };
  });

  app.get('/api/gestion/ot/:id', ver, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const o = await one('SELECT * FROM g_ot WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!o) return reply.code(404).send({ ok: false, error: 'No existe' });
    const cliente = o.cliente_id ? await one('SELECT id, nombre, nif, movil, telefono, email, tipo_iva FROM g_clientes WHERE id=$1', [o.cliente_id]) : null;
    const vehiculo = o.vehiculo_id ? await one('SELECT id, matricula, marca, modelo, bastidor, color FROM g_vehiculos WHERE id=$1', [o.vehiculo_id]) : null;
    const trabajos = await all('SELECT * FROM g_ot_trabajos WHERE ot_id=$1 ORDER BY id', [o.id]);
    const documentos = (await all(docResumen + ` WHERE d.ot_id=$1 ORDER BY CASE d.tipo WHEN 'P' THEN 1 WHEN 'A' THEN 2 ELSE 3 END, d.fecha, d.id`, [o.id])).map(d => ({ ...d, ref: refDoc(d) }));
    return { ok: true, ot: vistaOT(o), cliente, vehiculo, trabajos, documentos };
  });

  app.get('/api/gestion/documentos/:id', ver, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const d = await one('SELECT * FROM g_documentos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    const lineas = await all('SELECT id, orden, tipo_articulo, codigo, descripcion, unidades, precio, dto, iva, articulo_id, albaran_gemicar FROM g_documento_lineas WHERE documento_id=$1 ORDER BY orden, id', [d.id]);
    const ot = d.ot_id ? vistaOT(await one('SELECT id, serie, numero, origen, vehiculo_id FROM g_ot WHERE id=$1', [d.ot_id])) : null;
    const presupuesto = d.presupuesto_id ? await one('SELECT id, serie, numero, origen FROM g_documentos WHERE id=$1', [d.presupuesto_id]) : null;
    const albaranes = d.tipo === 'P' ? (await all('SELECT id, serie, numero, origen, fecha, total FROM g_documentos WHERE presupuesto_id=$1 ORDER BY fecha', [d.id])).map(x => ({ ...x, ref: refDoc(x) })) : [];
    return { ok: true, documento: { ...d, ref: refDoc(d) }, lineas, ot, presupuesto: presupuesto && { ...presupuesto, ref: refDoc(presupuesto) }, albaranes,
      editable: d.origen === 'app' && d.tipo === 'P' && !d.estado };
  });

  app.get('/api/gestion/articulos', ver, async req => {
    const s = txt((req.query || {}).q, 60);
    if (s.length < 2) return { ok: true, articulos: [] };
    const rows = await all(`SELECT id, codigo, descripcion, tipo_articulo, pvp, iva, stock FROM g_articulos
      WHERE tenant_id=$1 AND (codigo ILIKE $2 OR descripcion ILIKE $3)
      ORDER BY (upper(codigo) = upper($4)) DESC, ultima_venta DESC NULLS LAST LIMIT 25`, [req.tenant.id, s.replace(/[%_]/g, '') + '%', '%' + s.replace(/[%_]/g, '') + '%', s]);
    return { ok: true, articulos: rows };
  });

  /* ---------- Altas y cambios desde la app ---------- */
  const datosCliente = b => ({ nombre: txt(b.nombre, 200), nif: txt(b.nif, 20).toUpperCase(), direccion: txt(b.direccion, 210), poblacion: txt(b.poblacion, 60), cp: txt(b.cp, 10),
    provincia: txt(b.provincia, 40), telefono: txt(b.telefono, 25), movil: txt(b.movil, 25), email: txt(b.email, 120).toLowerCase(), observaciones: txt(b.observaciones, 2000) });

  app.post('/api/gestion/clientes', editar, async (req, reply) => {
    const d = datosCliente(req.body || {});
    if (!d.nombre) return reply.code(400).send({ ok: false, error: 'Falta el nombre' });
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return reply.code(400).send({ ok: false, error: 'El correo no es válido' });
    const c = await one(`INSERT INTO g_clientes(tenant_id, nombre, nif, direccion, poblacion, cp, provincia, telefono, movil, email, observaciones, origen, alta)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'app',now()) RETURNING id`, [req.tenant.id, d.nombre, d.nif, d.direccion, d.poblacion, d.cp, d.provincia, d.telefono, d.movil, d.email, d.observaciones]);
    await auditar(req.tenant.id, req.user.id, 'gestion_cliente_alta', { id: c.id, nombre: d.nombre });
    return { ok: true, id: c.id };
  });

  app.patch('/api/gestion/clientes/:id', editar, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const c = await one('SELECT * FROM g_clientes WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!c) return reply.code(404).send({ ok: false, error: 'No existe' });
    const d = datosCliente(Object.assign({}, c, req.body || {}));
    if (!d.nombre) return reply.code(400).send({ ok: false, error: 'Falta el nombre' });
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return reply.code(400).send({ ok: false, error: 'El correo no es válido' });
    await q(`UPDATE g_clientes SET nombre=$1, nif=$2, direccion=$3, poblacion=$4, cp=$5, provincia=$6, telefono=$7, movil=$8, email=$9, observaciones=$10, updated_at=now() WHERE id=$11`,
      [d.nombre, d.nif, d.direccion, d.poblacion, d.cp, d.provincia, d.telefono, d.movil, d.email, d.observaciones, c.id]);
    await auditar(req.tenant.id, req.user.id, 'gestion_cliente_cambio', { id: c.id, nombre: d.nombre });
    return { ok: true };
  });

  app.post('/api/gestion/vehiculos', editar, async (req, reply) => {
    const b = req.body || {};
    const matricula = txt(b.matricula, 15).toUpperCase().replace(/[\s-]/g, '');
    if (!matricula) return reply.code(400).send({ ok: false, error: 'Falta la matrícula' });
    const ya = await one('SELECT id FROM g_vehiculos WHERE tenant_id=$1 AND matricula=$2', [req.tenant.id, matricula]);
    if (ya) return reply.code(409).send({ ok: false, error: 'Ya existe un vehículo con esa matrícula', id: ya.id });
    const cli = idOk(b.cliente_id) ? await one('SELECT id FROM g_clientes WHERE id=$1 AND tenant_id=$2', [b.cliente_id, req.tenant.id]) : null;
    const v = await one(`INSERT INTO g_vehiculos(tenant_id, matricula, bastidor, marca, modelo, color, combustible, origen) VALUES ($1,$2,$3,$4,$5,$6,$7,'app') RETURNING id`,
      [req.tenant.id, matricula, txt(b.bastidor, 50).toUpperCase(), txt(b.marca, 50), txt(b.modelo, 50), txt(b.color, 50), txt(b.combustible, 30)]);
    if (cli) await q('INSERT INTO g_vehiculo_clientes(tenant_id, vehiculo_id, cliente_id) VALUES ($1,$2,$3)', [req.tenant.id, v.id, cli.id]);
    await auditar(req.tenant.id, req.user.id, 'gestion_vehiculo_alta', { id: v.id, matricula });
    return { ok: true, id: v.id };
  });

  // Cambio de propietario: el anterior queda como baja (historial)
  app.post('/api/gestion/vehiculos/:id/propietario', editar, async (req, reply) => {
    if (!idOk(req.params.id) || !idOk((req.body || {}).cliente_id)) return reply.code(400).send({ ok: false, error: 'Datos no válidos' });
    const v = await one('SELECT id, matricula FROM g_vehiculos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    const c = await one('SELECT id, nombre FROM g_clientes WHERE id=$1 AND tenant_id=$2', [req.body.cliente_id, req.tenant.id]);
    if (!v || !c) return reply.code(404).send({ ok: false, error: 'No existe' });
    await q('UPDATE g_vehiculo_clientes SET baja=true WHERE vehiculo_id=$1 AND cliente_id<>$2', [v.id, c.id]);
    const ya = await one('SELECT id FROM g_vehiculo_clientes WHERE vehiculo_id=$1 AND cliente_id=$2', [v.id, c.id]);
    if (ya) await q('UPDATE g_vehiculo_clientes SET baja=false WHERE id=$1', [ya.id]);
    else await q('INSERT INTO g_vehiculo_clientes(tenant_id, vehiculo_id, cliente_id) VALUES ($1,$2,$3)', [req.tenant.id, v.id, c.id]);
    await auditar(req.tenant.id, req.user.id, 'gestion_propietario', { vehiculo: v.matricula, cliente: c.nombre });
    return { ok: true };
  });

  app.post('/api/gestion/ot', editar, async (req, reply) => {
    const b = req.body || {}, t = req.tenant.id;
    const v = idOk(b.vehiculo_id) ? await one('SELECT id FROM g_vehiculos WHERE id=$1 AND tenant_id=$2', [b.vehiculo_id, t]) : null;
    if (!v) return reply.code(400).send({ ok: false, error: 'Elige el vehículo' });
    let cli = idOk(b.cliente_id) ? await one('SELECT id, movil FROM g_clientes WHERE id=$1 AND tenant_id=$2', [b.cliente_id, t]) : null;
    if (!cli) cli = await one('SELECT c.id, c.movil FROM g_vehiculo_clientes vc JOIN g_clientes c ON c.id=vc.cliente_id WHERE vc.vehiculo_id=$1 ORDER BY vc.baja, vc.id DESC LIMIT 1', [v.id]);
    if (!cli) return reply.code(400).send({ ok: false, error: 'El vehículo no tiene cliente: elige uno' });
    const sit = txt(b.situacion, 6), sits = ((req.tenant.config || {}).taller || {}).situaciones || {};
    const km = kmValido(b.km), prevista = fechaValida(b.fecha_prevista);
    if (km === undefined) return reply.code(400).send({ ok: false, error: 'Km no válidos' });
    if (prevista === undefined) return reply.code(400).send({ ok: false, error: 'Fecha prevista no válida' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const numero = await siguiente(c, t, 'OT');
      const r = await c.query(`INSERT INTO g_ot(tenant_id, serie, numero, cliente_id, vehiculo_id, fecha_entrada, fecha_prevista, km, averias, observaciones, abierta, situacion, movil, origen, creado_por)
        VALUES ($1,'APP',$2,$3,$4,now(),$5,$6,$7,$8,true,$9,$10,'app',$11) RETURNING id`,
        [t, numero, cli.id, v.id, prevista, km,
          txt(b.averias, 2500), txt(b.observaciones, 2500), sits[sit] ? sit : '', txt(b.movil, 25) || cli.movil || '', req.user.id]);
      await c.query('COMMIT');
      await auditar(t, req.user.id, 'gestion_ot_alta', { id: r.rows[0].id, numero });
      return { ok: true, id: r.rows[0].id, numero };
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  });

  app.patch('/api/gestion/ot/:id', editar, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const o = await one('SELECT * FROM g_ot WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!o) return reply.code(404).send({ ok: false, error: 'No existe' });
    const b = req.body || {}, sits = ((req.tenant.config || {}).taller || {}).situaciones || {};
    if (b.situacion !== undefined && b.situacion !== '' && !sits[String(b.situacion)]) return reply.code(400).send({ ok: false, error: 'Situación no válida' });
    if (b.km !== undefined && kmValido(b.km) === undefined) return reply.code(400).send({ ok: false, error: 'Km no válidos' });
    const n = {
      situacion: b.situacion !== undefined ? String(b.situacion) : o.situacion,
      averias: b.averias !== undefined ? txt(b.averias, 2500) : o.averias,
      observaciones: b.observaciones !== undefined ? txt(b.observaciones, 2500) : o.observaciones,
      km: b.km !== undefined ? kmValido(b.km) : o.km,
      abierta: b.abierta !== undefined ? !!b.abierta : o.abierta
    };
    await q('UPDATE g_ot SET situacion=$1, averias=$2, observaciones=$3, km=$4, abierta=$5, editado_app=true, updated_at=now() WHERE id=$6', [n.situacion, n.averias, n.observaciones, n.km, n.abierta, o.id]);
    await auditar(req.tenant.id, req.user.id, 'gestion_ot_cambio', { id: o.id, numero: o.numero, situacion: n.situacion, abierta: n.abierta });
    return { ok: true };
  });

  // Presupuesto nuevo (o albarán desde un presupuesto). Los totales siempre los calcula el servidor.
  async function guardarDocumento(c, tenant, userId, { id, tipo, cliente, ot, vehiculo, b, lineas, presupuestoId }) {
    const recargoEq = !!cliente && cliente.tipo_iva === 2;
    const dtoEsp = entre(num(b.dto_especial), 0, 100);
    const tot = calcularTotales(lineas, { dtoEspecial: dtoEsp, recargoEq, recargos: await recargosDe(tenant.id) });
    if (Math.abs(tot.total) >= 1e9) throw Object.assign(new Error('Importe total fuera de rango'), { statusCode: 400 });
    const cab = [cliente ? cliente.id : null, ot ? ot.id : null, cliente ? cliente.nombre : txt(b.nombre_cliente, 200), cliente ? cliente.nif : '', cliente ? [cliente.direccion, cliente.cp, cliente.poblacion].filter(Boolean).join(' ') : '',
      vehiculo ? vehiculo.matricula : '', vehiculo ? [vehiculo.marca, vehiculo.modelo].filter(Boolean).join(' ') : '', ot && ot.km != null ? ot.km : null,
      dtoEsp, recargoEq, tot.base, tot.cuotaIva, tot.cuotaRecargo, tot.total, JSON.stringify(tot.desglose), txt(b.observaciones, 2000)];
    let docId = id;
    if (!docId) {
      const numero = await siguiente(c, tenant.id, tipo);
      const r = await c.query(`INSERT INTO g_documentos(tenant_id, tipo, serie, numero, fecha, cliente_id, ot_id, nombre_cliente, nif, direccion, matricula, vehiculo, km, dto_especial, recargo_eq,
          base, cuota_iva, cuota_recargo, total, desglose, observaciones, presupuesto_id, estado, origen, creado_por)
        VALUES ($1,$2,'APP',$3,(now() AT TIME ZONE 'Europe/Madrid')::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,0,'app',$21) RETURNING id`,
        [tenant.id, tipo, numero, ...cab, presupuestoId || null, userId]);
      docId = r.rows[0].id;
    } else {
      await c.query(`UPDATE g_documentos SET cliente_id=$1, ot_id=$2, nombre_cliente=$3, nif=$4, direccion=$5, matricula=$6, vehiculo=$7, km=$8, dto_especial=$9, recargo_eq=$10,
        base=$11, cuota_iva=$12, cuota_recargo=$13, total=$14, desglose=$15, observaciones=$16, updated_at=now() WHERE id=$17`, [...cab, docId]);
      await c.query('DELETE FROM g_documento_lineas WHERE documento_id=$1', [docId]);
    }
    for (const l of lineas) {
      await c.query(`INSERT INTO g_documento_lineas(tenant_id, tipo, documento_id, orden, tipo_articulo, codigo, descripcion, unidades, precio, dto, iva, articulo_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [tenant.id, tipo, docId, l.orden, l.tipo_articulo, l.codigo, l.descripcion, l.unidades, l.precio, l.dto, l.iva, l.articulo_id]);
    }
    return { id: docId, totales: tot };
  }

  async function contexto(t, b) {
    const ot = idOk(b.ot_id) ? await one('SELECT * FROM g_ot WHERE id=$1 AND tenant_id=$2', [b.ot_id, t]) : null;
    const cliId = idOk(b.cliente_id) ? b.cliente_id : (ot && ot.cliente_id);
    const cliente = cliId ? await one('SELECT * FROM g_clientes WHERE id=$1 AND tenant_id=$2', [cliId, t]) : null;
    const vehId = idOk(b.vehiculo_id) ? b.vehiculo_id : (ot && ot.vehiculo_id);
    const vehiculo = vehId ? await one('SELECT * FROM g_vehiculos WHERE id=$1 AND tenant_id=$2', [vehId, t]) : null;
    return { ot, cliente, vehiculo };
  }

  app.post('/api/gestion/documentos', editar, async (req, reply) => {
    const b = req.body || {}, t = req.tenant;
    if (b.tipo && b.tipo !== 'P') return reply.code(400).send({ ok: false, error: 'Desde la app de prueba solo se crean presupuestos. Las facturas siguen en GemiCar.' });
    const lineas = limpiarLineas(b.lineas);
    if (!lineas.length) return reply.code(400).send({ ok: false, error: 'Añade al menos una línea' });
    const errL = errorLineas(lineas); if (errL) return reply.code(400).send({ ok: false, error: errL });
    const ctxd = await contexto(t.id, b);
    if (!ctxd.cliente) return reply.code(400).send({ ok: false, error: 'Elige el cliente' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await guardarDocumento(c, t, req.user.id, { tipo: 'P', ...ctxd, b, lineas });
      await c.query('COMMIT');
      await auditar(t.id, req.user.id, 'gestion_presupuesto_alta', { id: r.id, total: r.totales.total });
      return { ok: true, id: r.id, totales: r.totales };
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  });

  app.put('/api/gestion/documentos/:id', editar, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const d = await one('SELECT * FROM g_documentos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (d.origen !== 'app' || d.tipo !== 'P' || d.estado) return reply.code(409).send({ ok: false, error: 'Solo se pueden cambiar los presupuestos de la app que no se han pasado a albarán' });
    const b = req.body || {}, lineas = limpiarLineas(b.lineas);
    if (!lineas.length) return reply.code(400).send({ ok: false, error: 'Añade al menos una línea' });
    const errL = errorLineas(lineas); if (errL) return reply.code(400).send({ ok: false, error: errL });
    const ctxd = await contexto(req.tenant.id, { cliente_id: d.cliente_id, ot_id: d.ot_id, ...b });
    if (!ctxd.cliente) return reply.code(400).send({ ok: false, error: 'Elige el cliente' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // bloqueo: si a la vez se está pasando a albarán, no se cambia
      const sigue = await c.query("SELECT 1 FROM g_documentos WHERE id=$1 AND coalesce(estado,0)=0 FOR UPDATE", [d.id]);
      if (!sigue.rowCount) { await c.query('ROLLBACK'); return reply.code(409).send({ ok: false, error: 'Este presupuesto ya se ha pasado a albarán' }); }
      const r = await guardarDocumento(c, req.tenant, req.user.id, { id: d.id, tipo: 'P', ...ctxd, b, lineas });
      await c.query('COMMIT');
      await auditar(req.tenant.id, req.user.id, 'gestion_presupuesto_cambio', { id: d.id, total: r.totales.total });
      return { ok: true, id: d.id, totales: r.totales };
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  });

  app.post('/api/gestion/documentos/:id/aceptar', editar, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const r = await one(`UPDATE g_documentos SET aceptado = NOT aceptado, updated_at=now() WHERE id=$1 AND tenant_id=$2 AND tipo='P' AND origen='app' AND coalesce(estado,0)=0 RETURNING id, aceptado`, [req.params.id, req.tenant.id]);
    if (!r) return reply.code(409).send({ ok: false, error: 'Solo presupuestos de la app sin pasar a albarán' });
    await auditar(req.tenant.id, req.user.id, 'gestion_presupuesto_aceptado', r);
    return { ok: true, aceptado: r.aceptado };
  });

  // Pasar el presupuesto completo a albarán (como en GemiCar, el presupuesto queda servido)
  app.post('/api/gestion/documentos/:id/albaran', editar, async (req, reply) => {
    if (!idOk(req.params.id)) return reply.code(400).send({ ok: false, error: 'Id no válido' });
    const p = await one('SELECT * FROM g_documentos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!p || p.tipo !== 'P' || p.origen !== 'app') return reply.code(404).send({ ok: false, error: 'Solo los presupuestos de la app' });
    if (p.estado) return reply.code(409).send({ ok: false, error: 'Este presupuesto ya está pasado a albarán' });
    const lineas = await all('SELECT orden, tipo_articulo, codigo, descripcion, unidades, precio, dto, iva, articulo_id FROM g_documento_lineas WHERE documento_id=$1 ORDER BY orden, id', [p.id]);
    const ctxd = await contexto(req.tenant.id, { cliente_id: p.cliente_id, ot_id: p.ot_id });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // se marca primero como servido: si dos personas pulsan a la vez, solo uno crea el albarán
      const marca = await c.query("UPDATE g_documentos SET estado=1, aceptado=true, updated_at=now() WHERE id=$1 AND coalesce(estado,0)=0 RETURNING id", [p.id]);
      if (!marca.rowCount) { await c.query('ROLLBACK'); return reply.code(409).send({ ok: false, error: 'Este presupuesto ya está pasado a albarán' }); }
      const r = await guardarDocumento(c, req.tenant, req.user.id, { tipo: 'A', ...ctxd, b: { dto_especial: p.dto_especial, observaciones: p.observaciones }, lineas, presupuestoId: p.id });
      await c.query('COMMIT');
      await auditar(req.tenant.id, req.user.id, 'gestion_albaran_alta', { id: r.id, presupuesto: p.id });
      return { ok: true, id: r.id };
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  });
}
