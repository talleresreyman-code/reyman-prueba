// Panel de datos (17/11/2026): todos los listados que se pueden sacar de la app, en un sitio, con filtros (fechas y texto)
// y descarga en Excel (CSV). Cada listado sale solo a quien tiene su permiso. Sin tablas nuevas: solo lectura.
// Para añadir un listado: una entrada en LISTADOS (grupo, título, permiso, columnas, FROM con $1 = taller, columna de fecha y de búsqueda).
import { all, one } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { SQL_STOCK } from '../materiales/stock.js';

export const modulo = { id: 'datos', titulo: 'Datos', corto: 'Datos', icono: 'table', orden: 85, menu: true, permisos: ['taller.docs_enviar', 'archivo.ver', 'taller.situacion', 'gemicar.albaran', 'compras.ver', 'banco.ver', 'tiempos.ver_todo', 'admin.historial'] };

const EUR = 'eur', DIA = 'dia', HORA = 'hora', TXT = 'txt', NUM = 'num', SINO = 'sino';
const ot = (a = 'o') => `CASE WHEN ${a}.serie <> 'A' THEN ${a}.serie || '-' ELSE '' END || ${a}.numero`;
const veh = `trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,''))`;

export const LISTADOS = [
  // Taller
  { id: 'ots', g: 'Taller', t: 'Órdenes de trabajo', permiso: 'taller.ver_todo', fecha: 'o.entrada', buscar: ['v.matricula', 'o.numero::text', 'o.averia', 'c.nombre'],
    cols: [['ot', 'OT', TXT], ['entrada', 'Entrada', DIA], ['salida', 'Salida', DIA], ['estado', 'Estado', TXT], ['matricula', 'Matrícula', TXT], ['vehiculo', 'Vehículo', TXT], ['km', 'Km', NUM], ['cliente', 'Cliente', TXT], ['averia', 'Avería', TXT]],
    sql: `SELECT ${ot()} AS ot, o.entrada, o.salida, o.estado, v.matricula, ${veh} AS vehiculo, o.km, c.nombre AS cliente, o.averia
      FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id LEFT JOIN clientes c ON c.id=o.cliente_id WHERE o.tenant_id=$1`, orden: 'o.entrada DESC NULLS LAST' },
  { id: 'ot_lineas', g: 'Taller', t: 'Líneas de las OT (con importes)', permiso: 'economia.ver', fecha: 'o.entrada', buscar: ['v.matricula', 'o.numero::text', 'l.referencia', 'l.descripcion'],
    cols: [['ot', 'OT', TXT], ['entrada', 'Entrada', DIA], ['matricula', 'Matrícula', TXT], ['tipo', 'Tipo', TXT], ['referencia', 'Referencia', TXT], ['descripcion', 'Descripción', TXT], ['unidades', 'Unidades', NUM], ['precio', 'Precio', EUR], ['dto', 'Dto %', NUM], ['importe', 'Importe', EUR]],
    sql: `SELECT ${ot()} AS ot, o.entrada, v.matricula, l.tipo, l.referencia, l.descripcion, l.unidades, l.precio_cent / 100.0 AS precio, l.dto_pct AS dto,
        round(l.unidades * l.precio_cent * (1 - l.dto_pct / 100)) / 100.0 AS importe
      FROM ot_lineas l JOIN ots o ON o.id=l.ot_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id WHERE l.tenant_id=$1 AND l.baja_en IS NULL`, orden: 'o.entrada DESC NULLS LAST, l.orden' },
  { id: 'fichajes', g: 'Taller', t: 'Fichajes de trabajos', permiso: 'tiempos.ver_todo', fecha: 'f.inicio', buscar: ['u.nombre', 'f.matricula', 'f.ot_num', 'f.linea_txt'],
    cols: [['mecanico', 'Mecánico', TXT], ['inicio', 'Inicio', HORA], ['fin', 'Fin', HORA], ['minutos', 'Minutos', NUM], ['ot', 'OT', TXT], ['matricula', 'Matrícula', TXT], ['trabajo', 'Trabajo', TXT], ['anulado', 'Anulado', SINO]],
    sql: `SELECT u.nombre AS mecanico, f.inicio, f.fin, round(extract(epoch FROM (coalesce(f.fin, now()) - f.inicio)) / 60) AS minutos, f.ot_num AS ot, f.matricula, f.linea_txt AS trabajo, f.anulado
      FROM fichajes f LEFT JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1`, orden: 'f.inicio DESC' },
  { id: 'citas', g: 'Taller', t: 'Citas', permiso: 'citas.ver', fecha: 'c.creado', buscar: ['c.matricula', 'c.ot_num', 'c.motivo'],
    cols: [['ot', 'OT', TXT], ['matricula', 'Matrícula', TXT], ['motivo', 'Motivo', TXT], ['tipo', 'Deja / espera', TXT], ['horas', 'Horas', NUM], ['estado', 'Estado', TXT], ['creado', 'Creada', DIA]],
    sql: `SELECT c.ot_num AS ot, c.matricula, c.motivo, c.tipo, c.horas, c.estado, c.creado FROM citas c WHERE c.tenant_id=$1`, orden: 'c.creado DESC' },
  { id: 'avisos', g: 'Taller', t: 'Avisos', permiso: 'avisos.ver', fecha: 'a.created_at', buscar: ['a.titulo', 'a.detalle', 'a.matricula', 'a.categoria'],
    cols: [['fecha', 'Fecha', HORA], ['categoria', 'Categoría', TXT], ['prioridad', 'Prioridad', TXT], ['titulo', 'Título', TXT], ['matricula', 'Matrícula', TXT], ['estado', 'Estado', TXT], ['resuelto_por', 'Resuelto por', TXT], ['resuelto_en', 'Resuelto', HORA]],
    sql: `SELECT a.created_at AS fecha, a.categoria, a.prioridad, a.titulo, a.matricula, a.estado, a.resuelto_por, a.resuelto_en FROM avisos a WHERE a.tenant_id=$1`, orden: 'a.created_at DESC' },
  { id: 'gemicar_situaciones', g: 'Taller', t: 'Cambios de situación pedidos desde la app (cola de GemiCar)', permiso: 'taller.situacion', fecha: 'g.creado_en', buscar: ['g.matricula', 'g.ot_num', 'u.nombre', 'g.estado', 'g.detalle'],
    cols: [['fecha', 'Pedido', HORA], ['ot', 'OT', TXT], ['matricula', 'Matrícula', TXT], ['desde', 'Desde', TXT], ['hasta', 'Hasta', TXT], ['quien', 'Quién', TXT], ['origen', 'Desde dónde', TXT],
      ['estado', 'Estado', TXT], ['intentos', 'Intentos', NUM], ['resultado', 'Resultado', HORA], ['en_gemicar', 'Situación en GemiCar', TXT], ['bd', 'Base', TXT], ['detalle', 'Detalle', TXT]],
    sql: `SELECT g.creado_en AS fecha, g.ot_num AS ot, g.matricula, coalesce(g.desde || ' ' || (t.config->'taller'->'situaciones'->g.desde->>0), g.desde) AS desde,
        coalesce(g.hasta || ' ' || (t.config->'taller'->'situaciones'->g.hasta->>0), g.hasta) AS hasta, u.nombre AS quien,
        CASE g.origen WHEN 'recepcion' THEN 'Recepción' WHEN 'aviso_terminado' THEN 'Aviso de terminado' ELSE 'Ficha de la OT' END AS origen,
        g.estado, g.intentos, g.resultado_en AS resultado, g.situacion_gemicar AS en_gemicar, g.bd, g.detalle
      FROM gemicar_situaciones g JOIN tenants t ON t.id=g.tenant_id LEFT JOIN users u ON u.id=g.quien WHERE g.tenant_id=$1`, orden: 'g.creado_en DESC' },
  { id: 'gemicar_albaranes', g: 'Taller', t: 'Albaranes pasados a GemiCar desde la app (cola de GemiCar)', permiso: 'gemicar.albaran', fecha: 'g.creado_en', buscar: ['g.matricula', 'g.ot_num', 'u.nombre', 'g.estado', "g.payload->'cliente'->>'nif'", "g.payload->'cliente'->>'nombre'", "g.resultado->>'detalle'"],
    cols: [['fecha', 'Pedido', HORA], ['peticion', 'Nº petición', NUM], ['ot', 'OT', TXT], ['matricula', 'Matrícula', TXT], ['nif', 'NIF', TXT], ['cliente', 'Cliente', TXT], ['lineas', 'Líneas', NUM],
      ['total', 'Total', EUR], ['quien', 'Quién', TXT], ['estado', 'Estado', TXT], ['albaran', 'Albarán GemiCar', TXT], ['cliente_nuevo', 'Cliente nuevo en GemiCar', SINO], ['intentos', 'Intentos', NUM],
      ['resultado', 'Resultado', HORA], ['bd', 'Base', TXT], ['detalle', 'Detalle', TXT]],
    sql: `SELECT g.creado_en AS fecha, g.id AS peticion, g.ot_num AS ot, g.matricula, g.payload->'cliente'->>'nif' AS nif, g.payload->'cliente'->>'nombre' AS cliente,
        jsonb_array_length(g.payload->'lineas') AS lineas, g.total_esperado AS total, u.nombre AS quien, g.estado,
        CASE WHEN g.resultado->>'numAlbaran' IS NOT NULL THEN coalesce(nullif(g.resultado->>'serie','') || '-', '') || (g.resultado->>'numAlbaran') END AS albaran,
        (g.resultado->>'clienteNuevo')::boolean AS cliente_nuevo, g.intentos, g.resultado_en AS resultado, g.resultado->>'bd' AS bd, g.resultado->>'detalle' AS detalle
      FROM gemicar_albaranes g LEFT JOIN users u ON u.id=g.quien WHERE g.tenant_id=$1`, orden: 'g.creado_en DESC' },
  { id: 'documentos', g: 'Taller', t: 'Archivo de documentos al cliente (OR, presupuestos, entregas, albaranes)', permiso: 'archivo.ver', fecha: 'd.creado_en', buscar: ['d.numero', 'd.ot_num', 'd.matricula', 'd.cliente_nombre', 'd.sha256'],
    cols: [['fecha', 'Emitido', HORA], ['tipo', 'Tipo', TXT], ['numero', 'Número', TXT], ['version', 'Versión', NUM], ['ot', 'OT', TXT], ['matricula', 'Matrícula', TXT], ['cliente', 'Cliente', TXT],
      ['quien', 'Quién', TXT], ['firmado', 'Firmado', SINO], ['pdfa', 'PDF/A', SINO], ['conservar', 'Conservar hasta', DIA], ['onedrive', 'Copia OneDrive', HORA], ['impreso', 'Veces impreso', NUM], ['enviado', 'Veces enviado', NUM], ['sha256', 'Huella SHA-256', TXT]],
    sql: `SELECT d.creado_en AS fecha, CASE d.tipo WHEN 'or' THEN 'OR' WHEN 'pre' THEN 'Presupuesto' WHEN 'entrega' THEN 'Hoja de entrega' WHEN 'alb' THEN 'Albarán' WHEN 'fact' THEN 'Factura' ELSE d.tipo END AS tipo,
        d.numero, d.version, d.ot_num AS ot, d.matricula, d.cliente_nombre AS cliente, u.nombre AS quien, d.firmado, d.pdfa, d.conservar_hasta AS conservar, d.onedrive_en AS onedrive,
        (SELECT count(*) FROM documentos_registro r WHERE r.documento_id=d.id AND r.evento='impreso')::int AS impreso,
        (SELECT count(*) FROM documentos_registro r WHERE r.documento_id=d.id AND r.evento='enviado')::int AS enviado, d.sha256
      FROM documentos d LEFT JOIN users u ON u.id=d.creado_por WHERE d.tenant_id=$1 AND d.bloqueado_en IS NULL`, orden: 'd.creado_en DESC' },
  { id: 'aplazados', g: 'Taller', t: 'Trabajos aplazados (no aceptados por el cliente)', permiso: 'taller.docs_enviar', fecha: 'x.creado_en', buscar: ['x.matricula', 'x.cliente', 'x.texto'],
    cols: [['fecha', 'Fecha', DIA], ['matricula', 'Matrícula', TXT], ['cliente', 'Cliente', TXT], ['trabajo', 'Trabajo', TXT], ['prioridad', 'Prioridad', TXT], ['importe', 'Importe sin IVA', EUR], ['ot', 'OT', TXT], ['recordar', 'Recordar', DIA], ['estado', 'Estado', TXT]],
    sql: `SELECT x.creado_en AS fecha, x.matricula, x.cliente, x.texto AS trabajo, CASE x.prio WHEN 'u' THEN 'Urgente' WHEN 'r' THEN 'Recomendable' ELSE 'Puede esperar' END AS prioridad,
        x.importe_cent / 100.0 AS importe, x.ot_num AS ot, x.recordar_en AS recordar, x.estado FROM trabajos_aplazados x WHERE x.tenant_id=$1`, orden: 'x.creado_en DESC' },
  // Clientes y vehículos
  { id: 'clientes', g: 'Clientes y vehículos', t: 'Clientes', permiso: 'taller.docs_enviar', fecha: null, buscar: ['c.nombre', 'c.nif', 'c.codigo', 'c.movil', 'c.email'],
    cols: [['codigo', 'Código', TXT], ['nombre', 'Nombre', TXT], ['nif', 'NIF', TXT], ['movil', 'Móvil', TXT], ['telefono', 'Teléfono', TXT], ['email', 'Correo', TXT], ['poblacion', 'Población', TXT], ['ots', 'OT', NUM], ['ultima', 'Última visita', DIA]],
    editar: 'cliente', sql: `SELECT c.id AS _id, c.codigo, c.nombre, c.nif, c.movil, c.telefono, c.email, c.poblacion, (SELECT count(*) FROM ots o WHERE o.cliente_id=c.id)::int AS ots, (SELECT max(o.entrada) FROM ots o WHERE o.cliente_id=c.id) AS ultima
      FROM clientes c WHERE c.tenant_id=$1 AND c.fusionado_en IS NULL AND c.baja_en IS NULL`, orden: 'c.nombre' },
  { id: 'vehiculos', g: 'Clientes y vehículos', t: 'Vehículos', permiso: 'taller.ver_todo', fecha: null, buscar: ['v.matricula', 'v.bastidor', 'm.nombre', 'v.modelo'],
    cols: [['matricula', 'Matrícula', TXT], ['vehiculo', 'Vehículo', TXT], ['bastidor', 'Bastidor', TXT], ['motor', 'Motor', TXT], ['combustible', 'Combustible', TXT], ['matriculacion', 'Matriculación', DIA], ['km', 'Últimos km', NUM], ['proxima_itv', 'Próxima ITV', DIA]],
    editar: 'vehiculo', sql: `SELECT v.id AS _id, v.matricula, ${veh} AS vehiculo, v.bastidor, v.motor_codigo AS motor, v.combustible, v.fecha_matriculacion AS matriculacion, v.km_ultimo AS km, v.proxima_itv
      FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.fusionado_en IS NULL`, orden: 'v.matricula' },
  { id: 'clientes_revisar', g: 'Clientes y vehículos', t: 'Clientes por revisar (importación)', permiso: 'taller.docs_enviar', fecha: null, buscar: ['c.nombre', 'c.nif', 'c.codigo'],
    cols: [['codigo', 'Código', TXT], ['nombre', 'Nombre', TXT], ['nif', 'NIF', TXT], ['estado_nif', 'Estado del NIF', TXT], ['movil', 'Móvil', TXT], ['revisar', 'Qué revisar', TXT], ['ots', 'OT', NUM]],
    editar: 'cliente', sql: `SELECT c.id AS _id, c.codigo, c.nombre, c.nif, c.nif_estado AS estado_nif, c.movil,
        concat_ws(' · ', CASE WHEN c.nif_estado IN ('pendiente','revisar') THEN 'NIF ' || c.nif_estado END, CASE WHEN c.movil='' THEN 'sin móvil' END) AS revisar,
        (SELECT count(*) FROM ots o WHERE o.cliente_id=c.id)::int AS ots
      FROM clientes c WHERE c.tenant_id=$1 AND c.fusionado_en IS NULL AND c.baja_en IS NULL AND (c.nif_estado IN ('pendiente','revisar') OR c.movil='')`, orden: 'ots DESC, c.nombre' },
  { id: 'marcas', g: 'Clientes y vehículos', t: 'Marcas y modelos', permiso: 'taller.ver_todo', fecha: null, buscar: ['m.nombre'],
    cols: [['marca', 'Marca', TXT], ['variantes', 'Cómo se escribe también', TXT], ['vehiculos', 'Vehículos', NUM], ['activa', 'Activa', SINO]],
    sql: `SELECT m.nombre AS marca, array_to_string(m.variantes, ', ') AS variantes,
        (SELECT count(*) FROM vehiculos v WHERE v.marca_id=m.id AND v.fusionado_en IS NULL)::int AS vehiculos, m.activa FROM marcas m WHERE m.tenant_id=$1`, orden: 'vehiculos DESC, m.nombre' },
  // Compras
  { id: 'proveedores', g: 'Compras', t: 'Proveedores', permiso: 'compras.ver', fecha: null, buscar: ['p.nombre', 'p.nif', 'p.codigo'],
    cols: [['codigo', 'Código', TXT], ['nombre', 'Nombre', TXT], ['nif', 'NIF', TXT], ['telefono', 'Teléfono', TXT], ['email', 'Correo', TXT], ['forma_pago', 'Forma de pago', TXT]],
    sql: `SELECT p.codigo, p.nombre, p.nif, coalesce(nullif(p.telefono,''), p.movil) AS telefono, p.email, p.forma_pago FROM proveedores p WHERE p.tenant_id=$1`, orden: 'p.nombre' },
  { id: 'albaranes_prov', g: 'Compras', t: 'Albaranes de proveedores', permiso: 'compras.ver', fecha: 'a.fecha', buscar: ['p.nombre', 'a.ref_proveedor', 'a.numero'],
    cols: [['fecha', 'Fecha', DIA], ['proveedor', 'Proveedor', TXT], ['ref', 'Nº albarán', TXT], ['base', 'Base', EUR], ['total', 'Total', EUR], ['facturado', 'Facturado', SINO]],
    sql: `SELECT a.fecha, p.nombre AS proveedor, a.ref_proveedor AS ref, a.base_cent / 100.0 AS base, a.total_cent / 100.0 AS total, a.factura_id IS NOT NULL AS facturado
      FROM albaranes_proveedor a LEFT JOIN proveedores p ON p.id=a.proveedor_id WHERE a.tenant_id=$1 AND a.baja_en IS NULL`, orden: 'a.fecha DESC' },
  { id: 'facturas_prov', g: 'Compras', t: 'Facturas de proveedores', permiso: 'compras.ver', fecha: 'f.fecha', buscar: ['p.nombre', 'f.ref_proveedor', 'f.numero'],
    cols: [['fecha', 'Fecha', DIA], ['proveedor', 'Proveedor', TXT], ['ref', 'Nº factura', TXT], ['base', 'Base', EUR], ['iva', 'IVA', EUR], ['retencion', 'Retención', EUR], ['total', 'Total', EUR]],
    sql: `SELECT f.fecha, p.nombre AS proveedor, f.ref_proveedor AS ref, f.base_cent / 100.0 AS base, f.iva_cent / 100.0 AS iva, f.retencion_cent / 100.0 AS retencion, f.total_cent / 100.0 AS total
      FROM facturas_proveedor f LEFT JOIN proveedores p ON p.id=f.proveedor_id WHERE f.tenant_id=$1 AND f.baja_en IS NULL`, orden: 'f.fecha DESC' },
  { id: 'compras_lineas', g: 'Compras', t: 'Líneas de compra con su tipo de material', permiso: 'compras.ver', fecha: 'a.fecha', buscar: ['p.nombre', 'l.referencia', 'l.descripcion', 'mt.nombre'],
    cols: [['fecha', 'Fecha', DIA], ['proveedor', 'Proveedor', TXT], ['albaran', 'Nº albarán', TXT], ['tipo', 'Tipo de material', TXT], ['referencia', 'Referencia', TXT], ['descripcion', 'Descripción', TXT],
      ['unidades', 'Unidades', NUM], ['precio', 'Precio', EUR], ['dto', 'Dto %', NUM], ['importe', 'Importe', EUR], ['ot', 'OT', TXT]],
    sql: `SELECT a.fecha, p.nombre AS proveedor, a.ref_proveedor AS albaran, coalesce(mt.nombre, 'Sin tipo') AS tipo, l.referencia, l.descripcion, l.unidades, l.precio, l.dto_pct AS dto,
        l.importe_cent / 100.0 AS importe, l.ot_ref AS ot
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id LEFT JOIN proveedores p ON p.id=a.proveedor_id LEFT JOIN material_tipos mt ON mt.id=l.material_tipo_id
      WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario`, orden: 'a.fecha DESC, l.id' },
  { id: 'materiales', g: 'Compras', t: 'Materiales (catálogo)', permiso: 'materiales.ver', fecha: null, buscar: ['m.codigo', 'm.descripcion', 'm.marca', 'mt.nombre'],
    cols: [['codigo', 'Código', TXT], ['descripcion', 'Descripción', TXT], ['tipo', 'Tipo', TXT], ['marca', 'Marca', TXT], ['pvp', 'PVP', EUR], ['ult_compra', 'Última compra', DIA],
      ['precio_compra', 'Último precio compra', EUR], ['proveedor', 'Proveedor', TXT], ['ult_venta', 'Última venta', DIA], ['stock', 'Controla stock', SINO], ['activo', 'Activo', SINO], ['origen', 'Origen', TXT]],
    sql: `SELECT m.codigo, m.descripcion, coalesce(mt.nombre, 'Sin tipo') AS tipo, m.marca, m.pvp_cent / 100.0 AS pvp, m.ult_compra, m.ult_compra_cent / 100.0 AS precio_compra, p.nombre AS proveedor,
        m.ult_venta, m.controla_stock AS stock, m.activo, m.creado_por AS origen
      FROM materiales m LEFT JOIN material_tipos mt ON mt.id=m.tipo_id LEFT JOIN proveedores p ON p.id=m.ult_proveedor_id WHERE m.tenant_id=$1`, orden: 'm.ult_compra DESC NULLS LAST, m.codigo' },
  { id: 'material_stock', g: 'Compras', t: 'Stock de materiales', permiso: 'materiales.ver', fecha: null, buscar: ['s.codigo', 's.descripcion', 's.marca', 's.ubicacion'],
    cols: [['codigo', 'Código', TXT], ['descripcion', 'Descripción', TXT], ['marca', 'Marca', TXT], ['ubicacion', 'Ubicación', TXT], ['stock', 'Stock', NUM], ['minimo', 'Mínimo', NUM],
      ['fuente', 'Calculado por', TXT], ['recuento', 'Último recuento', DIA], ['ult_compra', 'Última compra', DIA], ['ult_venta', 'Última venta', DIA]],
    sql: `SELECT s.codigo, s.descripcion, s.marca, s.ubicacion, round(s.stock, 2) AS stock, s.minimo, CASE WHEN s.fuente='app' THEN 'App (recuento)' ELSE 'GemiCar' END AS fuente,
        s.inv_fecha AS recuento, s.ult_compra, s.ult_venta FROM (${SQL_STOCK}) s WHERE s.tenant_id=$1`, orden: 's.codigo' },
  { id: 'material_recuentos', g: 'Compras', t: 'Recuentos y ajustes de stock', permiso: 'materiales.ver', fecha: 'x.creado_en', buscar: ['m.codigo', 'm.descripcion', 'x.motivo', 'u.nombre'],
    cols: [['fecha', 'Fecha', HORA], ['tipo', 'Tipo', TXT], ['codigo', 'Código', TXT], ['descripcion', 'Descripción', TXT], ['cantidad', 'Cantidad', NUM], ['antes', 'Calculaba la app', NUM],
      ['motivo', 'Motivo', TXT], ['quien', 'Quién', TXT], ['anulado', 'Anulado', SINO]],
    sql: `SELECT x.creado_en AS fecha, CASE WHEN x.tipo='inventario' THEN 'Recuento' ELSE 'Ajuste' END AS tipo, m.codigo, m.descripcion, x.cantidad, x.stock_antes AS antes, x.motivo,
        u.nombre AS quien, x.anulado_en IS NOT NULL AS anulado
      FROM material_stock_mov x JOIN materiales m ON m.id=x.material_id LEFT JOIN users u ON u.id=x.user_id WHERE x.tenant_id=$1`, orden: 'x.creado_en DESC' },
  { id: 'pagos_prov', g: 'Compras', t: 'Pagos a proveedores', permiso: 'compras.ver', fecha: 'g.vencimiento', buscar: ['p.nombre', 'g.numero'],
    cols: [['vencimiento', 'Vencimiento', DIA], ['proveedor', 'Proveedor', TXT], ['numero', 'Nº', TXT], ['importe', 'Importe', EUR], ['pagado', 'Pagado', SINO]],
    sql: `SELECT g.vencimiento, p.nombre AS proveedor, g.numero, g.importe_cent / 100.0 AS importe,
        (g.pagado OR EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) OR EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL)) AS pagado
      FROM pagos_proveedor g LEFT JOIN proveedores p ON p.id=g.proveedor_id WHERE g.tenant_id=$1 AND g.baja_en IS NULL`, orden: 'g.vencimiento DESC' },
  // Dinero
  { id: 'cobros', g: 'Dinero', t: 'Cobros de clientes', permiso: 'banco.ver', fecha: 'r.vencimiento', buscar: ['r.cliente', 'r.factura', 'r.numero'],
    cols: [['vencimiento', 'Vencimiento', DIA], ['cliente', 'Cliente', TXT], ['factura', 'Factura', TXT], ['importe', 'Importe', EUR], ['forma', 'Forma de pago', TXT], ['cobrado', 'Cobrado', SINO]],
    sql: `SELECT r.vencimiento, r.cliente, coalesce(nullif(r.factura,''), r.numero) AS factura, r.importe_cent / 100.0 AS importe, r.forma_pago AS forma,
        (r.pagado OR EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.cobro_id=r.id) OR EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)) AS cobrado
      FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.baja_en IS NULL`, orden: 'r.vencimiento DESC' },
  { id: 'banco', g: 'Dinero', t: 'Movimientos del banco', permiso: 'banco.ver', fecha: 'b.fecha', buscar: ['b.concepto', 'b.contraparte', 'b.categoria'],
    cols: [['fecha', 'Fecha', DIA], ['cuenta', 'Cuenta', TXT], ['concepto', 'Concepto', TXT], ['importe', 'Importe', EUR], ['saldo', 'Saldo', EUR], ['estado', 'Estado', TXT], ['categoria', 'Categoría', TXT]],
    sql: `SELECT b.fecha, coalesce(nullif(c.nombre,''), right(c.iban, 4)) AS cuenta, b.concepto, b.importe_cent / 100.0 AS importe, b.saldo_cent / 100.0 AS saldo, b.estado, b.categoria
      FROM banco_movimientos b JOIN banco_cuentas c ON c.id=b.cuenta_id WHERE c.tenant_id=$1`, orden: 'b.fecha DESC, b.id DESC' },
  { id: 'caja', g: 'Dinero', t: 'Caja: cajón del taller', permiso: 'caja.ver', fecha: 'k.fecha', buscar: ['k.concepto', 'k.categoria'],
    cols: [['fecha', 'Fecha', HORA], ['caja', 'Caja', TXT], ['tipo', 'Tipo', TXT], ['concepto', 'Concepto', TXT], ['categoria', 'Categoría', TXT], ['importe', 'Importe', EUR], ['quien', 'Quién', TXT], ['anulado', 'Anulado', SINO]],
    sql: `SELECT k.fecha, c.nombre AS caja, k.tipo, k.concepto, k.categoria, (CASE WHEN k.tipo IN ('entrada','retirada_banco') THEN 1 ELSE -1 END) * k.importe_cent / 100.0 AS importe, u.nombre AS quien, k.anulado_en IS NOT NULL AS anulado
      FROM caja_movimientos k LEFT JOIN users u ON u.id=k.user_id LEFT JOIN cajas c ON c.id=k.caja_id WHERE k.tenant_id=$1 AND c.tipo IS DISTINCT FROM 'casa'`, orden: 'k.fecha DESC' },
  { id: 'caja_casa', g: 'Dinero', t: 'Caja: efectivo del taller en casa', permiso: 'caja.casa', fecha: 'k.fecha', buscar: ['k.concepto', 'k.categoria'],
    cols: [['fecha', 'Fecha', HORA], ['caja', 'Caja', TXT], ['tipo', 'Tipo', TXT], ['concepto', 'Concepto', TXT], ['categoria', 'Categoría', TXT], ['importe', 'Importe', EUR], ['quien', 'Quién', TXT], ['anulado', 'Anulado', SINO]],
    sql: `SELECT k.fecha, c.nombre AS caja, k.tipo, k.concepto, k.categoria, (CASE WHEN k.tipo IN ('entrada','retirada_banco') THEN 1 ELSE -1 END) * k.importe_cent / 100.0 AS importe, u.nombre AS quien, k.anulado_en IS NOT NULL AS anulado
      FROM caja_movimientos k LEFT JOIN users u ON u.id=k.user_id LEFT JOIN cajas c ON c.id=k.caja_id WHERE k.tenant_id=$1 AND c.tipo = 'casa'`, orden: 'k.fecha DESC' },
  // Registros
  { id: 'garantias', g: 'Registros', t: 'Garantías', permiso: 'registros.ver', fecha: 'g.creado_en', buscar: ['v.matricula', 'g.motivo'],
    cols: [['fecha', 'Detectada', DIA], ['ot', 'OT', TXT], ['matricula', 'Matrícula', TXT], ['dias', 'Días', NUM], ['km', 'Km', NUM], ['estado', 'Estado', TXT], ['motivo', 'Motivo', TXT], ['coste', 'Coste', EUR]],
    sql: `SELECT g.creado_en AS fecha, ${ot()} AS ot, v.matricula, g.dias, g.km, g.estado, g.motivo, g.coste_cent / 100.0 AS coste
      FROM garantias g JOIN ots o ON o.id=g.ot_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id WHERE g.tenant_id=$1`, orden: 'g.creado_en DESC' },
  { id: 'cortesia', g: 'Registros', t: 'Préstamos de coches de cortesía', permiso: 'registros.ver', fecha: 'p.salida_en', buscar: ['c.matricula', 'p.cliente', 'p.ot_ref'],
    cols: [['salida', 'Salida', HORA], ['vuelta', 'Vuelta', HORA], ['coche', 'Coche', TXT], ['cliente', 'Cliente', TXT], ['ot', 'OT', TXT], ['km', 'Km recorridos', NUM], ['estado', 'Estado', TXT]],
    sql: `SELECT p.salida_en AS salida, p.devuelto_en AS vuelta, c.matricula AS coche, p.cliente, p.ot_ref AS ot, p.km_vuelta - p.km_salida AS km, p.estado
      FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1`, orden: 'p.salida_en DESC' },
  { id: 'gases', g: 'Registros', t: 'Cargas de aire acondicionado', permiso: 'registros.gases', fecha: 'x.fecha', buscar: ['x.matricula', 'x.gas', 'x.tecnico'],
    cols: [['fecha', 'Fecha', DIA], ['matricula', 'Matrícula', TXT], ['gas', 'Gas', TXT], ['recuperado', 'Recuperado (g)', NUM], ['cargado', 'Cargado (g)', NUM], ['fuga', 'Fuga', SINO], ['tecnico', 'Técnico', TXT]],
    sql: `SELECT x.fecha, x.matricula, x.gas, x.recuperado_g AS recuperado, x.cargado_g AS cargado, x.fuga, x.tecnico FROM gases_cargas x WHERE x.tenant_id=$1 AND x.anulado_en IS NULL`, orden: 'x.fecha DESC' },
  // Personal
  { id: 'jornada', g: 'Personal', t: 'Registro de jornada (marcajes)', permiso: 'jornada.ver_todos', fecha: 'j.ts', buscar: ['u.nombre', 'j.tipo'],
    cols: [['persona', 'Persona', TXT], ['hora', 'Hora', HORA], ['tipo', 'Tipo', TXT], ['origen', 'Origen', TXT]],
    sql: `SELECT u.nombre AS persona, j.ts AS hora, j.tipo, j.origen FROM jornada_marcajes j LEFT JOIN users u ON u.id=j.user_id WHERE j.tenant_id=$1`, orden: 'j.ts DESC' },
  { id: 'historial', g: 'Personal', t: 'Historial de la app (quién hizo qué)', permiso: 'admin.historial', fecha: 'a.created_at', buscar: ['u.nombre', 'a.accion', 'a.detalle::text'],
    cols: [['fecha', 'Fecha', HORA], ['quien', 'Quién', TXT], ['accion', 'Acción', TXT], ['detalle', 'Detalle', TXT]],
    sql: `SELECT a.created_at AS fecha, u.nombre AS quien, a.accion, left(a.detalle::text, 300) AS detalle FROM auditoria a LEFT JOIN users u ON u.id=a.user_id WHERE a.tenant_id=$1`, orden: 'a.created_at DESC' },
  // Histórico de GemiCar (25/11/2026): facturas de venta hechas en GemiCar, solo para consultar
  { id: 'gemicar_facturas', g: 'Histórico GemiCar', t: 'Facturas de venta de GemiCar', permiso: 'facturacion.ver', fecha: 'f.fecha', buscar: ['f.numero', 'f.cliente_nombre', 'f.nif', 'f.serie'],
    cols: [['factura', 'Factura', TXT], ['fecha', 'Fecha', DIA], ['cliente', 'Cliente', TXT], ['nif', 'NIF', TXT], ['ot', 'OT', TXT], ['base', 'Base', EUR], ['iva', 'IVA', EUR], ['total', 'Total', EUR]],
    sql: `SELECT f.serie || '/' || f.numero AS factura, f.fecha, f.cliente_nombre AS cliente, f.nif, CASE WHEN o.id IS NULL THEN '' ELSE ${ot()} END AS ot,
        f.base_cent / 100.0 AS base, f.iva_cent / 100.0 AS iva, f.total_cent / 100.0 AS total
      FROM gemicar_facturas f LEFT JOIN ots o ON o.id=f.ot_id WHERE f.tenant_id=$1`, orden: 'f.fecha DESC NULLS LAST, f.numero DESC' },
  { id: 'gemicar_factura_lineas', g: 'Histórico GemiCar', t: 'Líneas de las facturas de GemiCar', permiso: 'facturacion.ver', fecha: 'f.fecha', buscar: ['f.numero', 'f.cliente_nombre', 'l.referencia', 'l.descripcion'],
    cols: [['factura', 'Factura', TXT], ['fecha', 'Fecha', DIA], ['cliente', 'Cliente', TXT], ['referencia', 'Referencia', TXT], ['descripcion', 'Descripción', TXT], ['unidades', 'Uds.', NUM], ['precio', 'Precio', EUR], ['dto', 'Dto %', NUM]],
    sql: `SELECT f.serie || '/' || f.numero AS factura, f.fecha, f.cliente_nombre AS cliente, l.referencia, l.descripcion, l.unidades, l.precio, l.dto_pct AS dto
      FROM gemicar_factura_lineas l JOIN gemicar_facturas f ON f.id=l.factura_id WHERE l.tenant_id=$1`, orden: 'f.fecha DESC NULLS LAST, l.id' }
];

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
export function consulta(L, x, limite) {
  const par = [null]; let w = '';
  if (L.fecha && RE_DIA.test(String(x.desde || ''))) { par.push(x.desde); w += ` AND ${L.fecha} >= $${par.length}::date`; }
  if (L.fecha && RE_DIA.test(String(x.hasta || ''))) { par.push(x.hasta); w += ` AND ${L.fecha} < $${par.length}::date + 1`; }
  const qs = String(x.q || '').trim().slice(0, 80);
  if (qs && L.buscar.length) { par.push('%' + qs.toUpperCase().replace(/[%_]/g, '') + '%'); w += ` AND (${L.buscar.map(b => `upper(coalesce(${b},'')) LIKE $${par.length}`).join(' OR ')})`; }
  // orden elegido tocando el título de la columna (24/11/2026): por esa columna, los números como números
  const col = L.cols.find(c => c[0] === String(x.orden || ''));
  if (col) {
    const dir = x.dir === 'desc' ? 'DESC' : 'ASC', k = '"' + col[0] + '"';
    const expr = col[2] === TXT ? `CASE WHEN z.${k}::text ~ '^[0-9]{1,12}$' THEN lpad(z.${k}::text, 12, '0') ELSE upper(z.${k}::text) END` : `z.${k}`;
    return { sql: `SELECT * FROM (${L.sql}${w}) z ORDER BY ${expr} ${dir} NULLS LAST LIMIT ${limite}`, cuenta: `SELECT count(*)::int AS n FROM (${L.sql}${w}) z`, par };
  }
  return { sql: `${L.sql}${w} ORDER BY ${L.orden} LIMIT ${limite}`, cuenta: `SELECT count(*)::int AS n FROM (${L.sql}${w}) z`, par };
}
const valor = (v, tipo) => v == null ? '' : tipo === DIA ? (v instanceof Date ? v.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : String(v).slice(0, 10))
  : tipo === HORA ? new Date(v).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : tipo === EUR || tipo === NUM ? Number(v) : tipo === SINO ? (v ? 'Sí' : 'No') : String(v);

export function registrar(app) {
  const visibles = req => LISTADOS.filter(L => tiene(req.user.permisos, L.permiso));
  const buscarL = (req, reply) => { const L = visibles(req).find(x => x.id === req.params.id); if (!L) reply.code(404).send({ ok: false, error: 'No existe o no tienes permiso' }); return L; };

  app.get('/api/datos', { preHandler: requiere(null) }, async req => ({ ok: true,
    listados: visibles(req).map(L => ({ id: L.id, g: L.g, t: L.t, fechas: !!L.fecha, editar: L.editar || '', cols: L.cols.map(([k, t, tipo]) => ({ k, t, tipo })) })) }));

  app.get('/api/datos/:id', { preHandler: requiere(null) }, async (req, reply) => {
    const L = buscarL(req, reply); if (!L) return;
    const c = consulta(L, req.query || {}, 300); c.par[0] = req.tenant.id;
    const [filas, n] = await Promise.all([all(c.sql, c.par), one(c.cuenta, c.par)]);
    const sumas = {};
    for (const [k, , tipo] of L.cols) if (tipo === EUR) sumas[k] = Math.round(filas.reduce((s, f) => s + (Number(f[k]) || 0), 0) * 100) / 100;
    return { ok: true, total: n.n, mostrados: filas.length, sumas: n.n <= 300 ? sumas : null, filas: filas.map(f => Object.assign(Object.fromEntries(L.cols.map(([k, , tipo]) => [k, valor(f[k], tipo)])), L.editar ? { _id: f._id } : {})) };
  });

  app.get('/api/datos/:id/csv', { preHandler: requiere(null) }, async (req, reply) => {
    const L = buscarL(req, reply); if (!L) return;
    const c = consulta(L, req.query || {}, 50000); c.par[0] = req.tenant.id;
    const filas = await all(c.sql, c.par);
    const cel = (v, tipo) => { const x = valor(v, tipo); const s = typeof x === 'number' ? String(x).replace('.', ',') : x; return '"' + String(s).replace(/"/g, '""') + '"'; };
    const csv = '﻿' + [L.cols.map(c => c[1]).join(';')].concat(filas.map(f => L.cols.map(([k, , tipo]) => cel(f[k], tipo)).join(';'))).join('\r\n');
    await auditar(req.tenant.id, req.user.id, 'datos_exportar', { listado: L.id, filas: filas.length });
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${L.id}_${new Date().toISOString().slice(0, 10)}.csv"`).send(csv);
  });
}
