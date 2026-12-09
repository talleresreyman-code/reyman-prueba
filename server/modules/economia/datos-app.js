// Economía sin GemiCar (01/12/2026): las mismas filas que mandaba OFICINA2 en economia_*.csv, ots_rentabilidad.csv y
// presupuestos_resultado.csv, sacadas de la app (albaranes y presupuestos de venta, facturas reales, compras, cobros y pagos).
// dataset() (taller/routes.js) las añade detrás de las de GemiCar con GemiCar apagado. Llevan App: '1'.
import { all } from '../../db.js';

const BASE_ID = 900000000;
const r2 = x => Math.round(Number(x || 0) * 100) / 100;
const num = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
const dia = d => d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : '';
const dmy = d => d ? dia(d).split('-').reverse().join('-') : '';
const DESDE = '2026-12-01';   // lo de antes ya está en los listados de GemiCar

async function albaranes(t) {
  return all(`SELECT a.*, o.numero AS ot_numero, o.serie AS ot_serie, o.km AS ot_km, c.codigo AS c_codigo, c.nombre AS c_nombre, v.matricula AS v_mat, v.modelo AS v_modelo, m.nombre AS v_marca
    FROM albaranes_venta a LEFT JOIN ots o ON o.tenant_id=a.tenant_id AND a.ot_ref ~ '^9[0-9]{8}$' AND o.id = (a.ot_ref::bigint - ${BASE_ID})::int
    LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
    WHERE a.tenant_id=$1 AND a.estado <> 'anulado' AND a.creado_en >= $2::date ORDER BY a.id`, [t, DESDE]).catch(() => []);
}
async function costes(t, ids) {
  if (!ids.length) return new Map();
  return new Map((await all('SELECT id, precio_medio_cent FROM materiales WHERE tenant_id=$1 AND id = ANY($2)', [t, ids]).catch(() => [])).map(r => [Number(r.id), Number(r.precio_medio_cent) / 100]));
}
// Una fila por línea de albarán de la app, con su coste si el material lo tiene
async function lineasAlbaran(t) {
  const as = await albaranes(t);
  const ids = [...new Set(as.flatMap(a => (a.lineas || []).map(l => Number(l.material_id)).filter(Boolean)))];
  const cos = await costes(t, ids);
  const out = [];
  for (const a of as) (Array.isArray(a.lineas) ? a.lineas : []).forEach((l, i) => {
    if (!l || l.auto && !num(l.precio)) return;
    const base = num(l.uds) * num(l.precio) * (1 - num(l.dto) / 100) * (1 - num(a.dto_general) / 100);
    const esMO = l.tipo === 'mo';
    const cu = !esMO && l.material_id ? cos.get(Number(l.material_id)) : null;
    out.push({ a, l, i, base: r2(base), esMO, coste: cu != null && cu > 0 ? r2(cu * num(l.uds)) : null });
  });
  return out;
}

export async function filasEconomiaApp(t, clave) {
  if (clave === 'economia_ventas') return (await lineasAlbaran(t)).map(x => ({ Mes: dia(x.a.creado_en).slice(0, 7), Fecha: dia(x.a.creado_en), IdAlbaran: 'app' + x.a.id, NumAlbaran: 'ALB ' + x.a.numero,
    idOT: x.a.ot_ref, Base: x.base, EsMO: x.esMO ? '1' : '0', Unidades: num(x.l.uds), BaseConCoste: x.coste != null ? x.base : 0, Coste: x.coste != null ? x.coste : 0,
    LineasSinCoste: !x.esMO && x.coste == null ? 1 : 0, App: '1' }));
  if (clave === 'ots_rentabilidad') return (await lineasAlbaran(t)).map(x => ({ Mes: dia(x.a.creado_en).slice(0, 7), Fecha: dia(x.a.creado_en), idOT: x.a.ot_ref,
    NumOT: x.a.ot_num || '', NumAlbaran: 'ALB ' + x.a.numero, IdAlbaran: 'app' + x.a.id, CodigoCliente: x.a.c_codigo || '', Matricula: x.a.v_mat || x.a.matricula || '', Marca: x.a.v_marca || '',
    Modelo: x.a.v_modelo || '', KM: x.a.km || x.a.ot_km || '', Codigo: x.l.ref || x.l.codigo_mo || '', Descripcion: x.l.desc || '', Unidades: num(x.l.uds), Precio: num(x.l.precio), Descuento: num(x.l.dto),
    Base: x.base, Coste: x.coste != null ? x.coste : '', EsMO: x.esMO ? '1' : '0', Tipo: x.esMO ? 'MO' : 'RE', App: '1' }));
  if (clave === 'economia_facturas') {
    const { fac } = await import('../facturacion/base.js');
    const fs = await fac(t, async c => c.q(`SELECT f.id, f.serie, f.numero, f.num_secuencia, f.fecha_expedicion, f.receptor, f.base_cent, f.cuota_cent, f.total_cent, f.forma_pago, f.origen,
        EXISTS (SELECT 1 FROM fac_estado_actual e WHERE e.factura_id=f.id AND e.operacion='anulacion' AND e.estado IN ('aceptado','aceptado_errores')) AS anulada
      FROM fac_facturas f WHERE f.tenant_id=$1 AND f.entorno='prod' AND f.fecha_expedicion >= $2::date`, [t, DESDE])).catch(() => []);
    return fs.map(f => ({ Mes: dia(f.fecha_expedicion).slice(0, 7), Fecha: dia(f.fecha_expedicion), Serie: f.serie, NumFactura: String(f.num_secuencia || f.numero), CodigoCliente: String((f.receptor || {}).codigo || ''),
      Cliente: (f.receptor || {}).nombre || '', Base: Number(f.base_cent) / 100, Iva: Number(f.cuota_cent) / 100, Total: Number(f.total_cent) / 100, FormaPago: f.forma_pago || '',
      Estado: f.anulada ? '2' : '1', idOT: String((f.origen || {}).ot_ref || ''), App: '1' }));
  }
  if (clave === 'economia_presupuestos' || clave === 'presupuestos_resultado') {
    const ps = await all(`SELECT p.*, o.numero AS ot_numero, o.estado AS ot_estado, o.situacion AS ot_sit, c.codigo AS c_codigo, v.matricula AS v_mat, v.modelo AS v_modelo, m.nombre AS v_marca,
        EXISTS (SELECT 1 FROM albaranes_venta a WHERE a.tenant_id=p.tenant_id AND a.estado <> 'anulado' AND a.presupuestos @> to_jsonb(p.id)) AS con_alb
      FROM presupuestos_rapidos p LEFT JOIN ots o ON o.id=p.ot_id LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
      WHERE p.tenant_id=$1 AND p.estado <> 'anulado' AND p.creado_en >= $2::date`, [t, DESDE]).catch(() => []);
    if (clave === 'economia_presupuestos') return ps.map(p => ({ Mes: dia(p.creado_en).slice(0, 7), Fecha: dia(p.creado_en), NumPresupuesto: String(p.numero || p.id), Base: Number(p.base_cent) / 100,
      ConAlbaran: p.con_alb || p.respuesta === 'aceptado' ? '1' : '0', idOT: p.ot_id ? String(BASE_ID + Number(p.ot_id)) : '', App: '1' }));
    const out = [];
    for (const p of ps) {
      const fuera = new Set((Array.isArray(p.sin_trabajo) ? p.sin_trabajo : []).map(String));
      for (const l of Array.isArray(p.lineas) ? p.lineas : []) {
        if (!l || l.auto || !(l.desc || l.ref)) continue;
        out.push({ IdPresupuesto: 'app' + p.id, NumPresupuesto: String(p.numero || p.id), Fecha: dmy(p.creado_en), Mes: dia(p.creado_en).slice(0, 7), idOT: p.ot_id ? String(BASE_ID + Number(p.ot_id)) : '',
          NumOT: p.ot_num || '', CodigoCliente: p.c_codigo || '', Matricula: p.v_mat || p.matricula || '', Marca: p.v_marca || '', Modelo: p.v_modelo || '', Codigo: l.ref || '', Descripcion: l.desc || '',
          BaseLinea: r2(num(l.uds) * num(l.precio) * (1 - num(l.dto) / 100)), BasePresupuesto: Number(p.base_cent) / 100, EsMO: l.tipo === 'mo' ? '1' : '0',
          LineaHecha: p.respuesta === 'aceptado' && !fuera.has(String(l.uid || '')) ? '1' : '0', ConAlbaran: p.con_alb ? '1' : '0', SituacionOT: p.ot_sit || '', EstadoOT: p.ot_estado === 'abierta' ? '0' : '1', App: '1' });
      }
    }
    return out;
  }
  if (clave === 'economia_compras') {
    const rs = await all(`SELECT a.fecha, a.base_cent, COALESCE(pv.nombre, '') AS proveedor FROM albaranes_proveedor a LEFT JOIN proveedores pv ON pv.id=a.proveedor_id
      WHERE a.tenant_id=$1 AND a.baja_en IS NULL AND a.origen <> 'gemicar' AND a.fecha >= $2::date`, [t, DESDE]).catch(() => []);
    return rs.map(r => ({ Mes: dia(r.fecha).slice(0, 7), Fecha: dia(r.fecha), Base: Number(r.base_cent) / 100, Proveedor: r.proveedor, App: '1' }));
  }
  return [];
}
// Cobros y pagos pendientes: con GemiCar apagado salen enteros de la app (recibos y pagos que siguen sin cobrar/pagar)
export async function pendientesApp(t, clave) {
  if (clave === 'economia_cobros') return (await all(`SELECT r.* FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado
      AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)`, [t]).catch(() => []))
    .map(r => ({ Cliente: r.cliente, CodigoCliente: r.cliente_codigo, Serie: r.serie, NumFactura: r.factura || r.numero, FechaVencimiento: dia(r.vencimiento), Importe: Number(r.importe_cent) / 100, FormaPago: r.forma_pago || '', App: '1' }));
  if (clave === 'economia_pagos') return (await all(`SELECT g.*, pv.nombre FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado
      AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL)`, [t]).catch(() => []))
    .map(g => ({ Proveedor: g.nombre || '', NumFactura: g.numero || '', FechaVencimiento: dia(g.vencimiento), Importe: Number(g.importe_cent) / 100, App: '1' }));
  return [];
}
