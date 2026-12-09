// Cobros y pagos de la app sin GemiCar (25/11/2026, José: «sistema de gestión de pagos, cobros, bancos y cajas»).
// Banco (conciliación, remesas, tesorería) y Caja ya trabajan con cobros_cliente y pagos_proveedor. Hasta ahora esas tablas
// solo se llenaban desde GemiCar; aquí se llenan también desde la app:
//  · Cobros: cada factura REAL de la app (fac_facturas, entorno prod, F1/F2/R*) → una fila por vencimiento en cobros_cliente
//    (origen 'app', origen_id 'fac:<id>:<n>'). Si la factura está cobrada (fac_cobros), la fila queda pagada. Si se cobra en el
//    banco (conciliación) o en la caja, se apunta el cobro en la factura (fac_cobros) y la fila queda pagada.
//  · Pagos: cada factura de proveedor registrada en la app (facturas_proveedor_foto) → pagos_proveedor (origen 'app',
//    origen_id 'ff:<id>'), con su vencimiento (el de la factura o el de la forma y día de pago del proveedor). Pagada en el banco,
//    en una remesa o en la caja → pagado.
// Se ejecuta al arrancar y cada 15 minutos, y después de emitir, cobrar, conciliar o registrar una factura de proveedor.
import { all, one, q } from '../../db.js';
import { fac } from '../facturacion/base.js';

const dia = d => d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : null;
const sumarDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// Vencimiento de un pago a proveedor: días de la forma de pago («RECIBO 30 DÍAS», «60 D»…; contado = 0) y, si el proveedor
// tiene días de pago del mes (5, 20…), el siguiente de esos días
export function vencimientoProveedor(fecha, formaPago, diasPago) {
  if (!fecha) return null;
  const f = String(formaPago || '').toUpperCase();
  const m = f.match(/(\d{1,3})\s*(D|DIAS|DÍAS)\b/) || f.match(/\b(\d{2,3})\b/);
  let v = sumarDias(fecha, /CONTADO|EFECTIVO|TARJETA|INMEDIAT/.test(f) ? 0 : m ? Number(m[1]) : 30);
  const dias = (Array.isArray(diasPago) ? diasPago : String(diasPago || '').split(/[,;\s]+/)).map(Number).filter(n => n >= 1 && n <= 31).sort((a, b) => a - b);
  if (dias.length) {
    const x = new Date(v + 'T12:00:00Z');
    const sig = dias.find(d => d >= x.getUTCDate());
    if (sig) x.setUTCDate(sig); else { x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(dias[0]); }
    v = x.toISOString().slice(0, 10);
  }
  return v;
}

async function cobrosApp(t, res) {
  // facturas reales de la app con lo ya cobrado y si están anuladas
  const fs = await fac(t, async c => c.q(`SELECT f.id, f.serie, f.numero, f.fecha_expedicion, f.total_cent, f.forma_pago, f.vencimientos, f.receptor, f.origen,
      COALESCE((SELECT sum(x.importe_cent) FROM fac_cobros x WHERE x.factura_id=f.id AND x.anula_a IS NULL AND NOT EXISTS (SELECT 1 FROM fac_cobros y WHERE y.anula_a=x.id)), 0)::bigint AS cobrado,
      EXISTS (SELECT 1 FROM fac_estado_actual a WHERE a.factura_id=f.id AND a.operacion='anulacion' AND a.estado IN ('aceptado','aceptado_errores')) AS anulada
    FROM fac_facturas f WHERE f.tenant_id=$1 AND f.entorno='prod' AND f.fecha_expedicion > current_date - 800`, [t])).catch(() => []);
  for (const f of fs) {
    const total = Number(f.total_cent), cobrado = Number(f.cobrado);
    const vs = (Array.isArray(f.vencimientos) && f.vencimientos.length ? f.vencimientos : [{ fecha: dia(f.fecha_expedicion), importe_cent: total }])
      .map(v => ({ fecha: v.fecha || v.vencimiento || dia(f.fecha_expedicion), cent: v.importe_cent != null ? Number(v.importe_cent) : Math.round(Number(v.importe || 0) * 100) || total }));
    let acum = 0;
    for (let i = 0; i < vs.length; i++) {
      const oid = 'fac:' + f.id + ':' + i, v = vs[i];
      acum += v.cent;
      const pagado = f.anulada || total <= 0 || cobrado >= acum;   // los vencimientos se van cubriendo en orden
      const r = await q(`INSERT INTO cobros_cliente(tenant_id, origen, origen_id, numero, serie, factura, ot_ref, cliente_codigo, cliente, emision, vencimiento, importe_cent, forma_pago, pagado, baja_en)
        VALUES ($1,'app',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT (tenant_id, origen, origen_id) WHERE origen_id <> '' DO UPDATE SET
          importe_cent=EXCLUDED.importe_cent - COALESCE((SELECT sum(h.importe_cent) FROM cobros_cliente h WHERE h.tenant_id=cobros_cliente.tenant_id AND h.origen='app' AND h.origen_id LIKE cobros_cliente.origen_id || ':r%'), 0), vencimiento=EXCLUDED.vencimiento, forma_pago=EXCLUDED.forma_pago,
          cliente=EXCLUDED.cliente, pagado = cobros_cliente.pagado OR EXCLUDED.pagado, baja_en=EXCLUDED.baja_en
        RETURNING (xmax = 0) AS nuevo`,
        [t, oid, String(i + 1), f.serie, String(f.numero), String((f.origen || {}).ot_ref || ''), String((f.receptor || {}).codigo || ''), String((f.receptor || {}).nombre || '').slice(0, 200),
          dia(f.fecha_expedicion), v.fecha, v.cent, String(f.forma_pago || ''), pagado, f.anulada ? new Date() : null]).catch(e => { res.errores.push(e.message); return { rows: [] }; });
      if (r.rows[0] && r.rows[0].nuevo) res.cobrosNuevos++;
      // trozos de este recibo (cobrado en la caja en varias veces): pagados si el vencimiento ya está cubierto; de baja si la factura se anula
      if (pagado) await q("UPDATE cobros_cliente SET pagado=true, baja_en=COALESCE(baja_en, $3) WHERE tenant_id=$1 AND origen='app' AND origen_id LIKE $2 AND (NOT pagado OR ($3::timestamptz IS NOT NULL AND baja_en IS NULL))",
        [t, oid + ':r%', f.anulada ? new Date() : null]).catch(e => res.errores.push(e.message));
    }
  }
  // cobrados en el banco o en la caja y no apuntados en la factura → cobro en la factura. El recibo se marca pagado antes
  // (solo una vuelta lo consigue) y, si el cobro no se puede apuntar, vuelve a pendiente: nunca se apunta dos veces.
  // La referencia lleva el apunte de la caja, para deshacerlo si se anula.
  const sinApuntar = await all(`SELECT DISTINCT ON (r.id) r.id, r.origen_id, r.importe_cent, COALESCE(m.fecha, k.fecha) AS fecha, CASE WHEN m.id IS NOT NULL THEN 'banco' ELSE 'efectivo' END AS forma, k.id AS caja_id
    FROM cobros_cliente r LEFT JOIN banco_enlaces e ON e.cobro_id=r.id LEFT JOIN banco_movimientos m ON m.id=e.movimiento_id
    LEFT JOIN caja_movimientos k ON k.cobro_id=r.id AND k.anulado_en IS NULL
    WHERE r.tenant_id=$1 AND r.origen='app' AND NOT r.pagado AND r.baja_en IS NULL AND (m.id IS NOT NULL OR k.id IS NOT NULL) ORDER BY r.id, m.id NULLS LAST`, [t]).catch(() => []);
  for (const x of sinApuntar) {
    const fid = Number(String(x.origen_id).split(':')[1]);
    if (!(await q('UPDATE cobros_cliente SET pagado=true WHERE id=$1 AND NOT pagado', [x.id]).catch(() => ({ rowCount: 0 }))).rowCount) continue;
    await fac(t, async c => c.query(`INSERT INTO fac_cobros(tenant_id, entorno, factura_id, fecha, importe_cent, forma, referencia) VALUES ($1,'prod',$2,$3,$4,$5,$6)`,
      [t, fid, dia(x.fecha) || dia(new Date()), x.importe_cent, x.forma, x.forma === 'banco' ? 'Conciliado (banco)' : 'Caja · apunte ' + x.caja_id]))
      .then(() => { res.cobrosApuntados++; })
      .catch(async e => { res.errores.push(e.message); await q('UPDATE cobros_cliente SET pagado=false WHERE id=$1', [x.id]).catch(() => {}); });
  }
  // apuntes de caja anulados después de pasar a la factura → se anula ese cobro en la factura y el recibo vuelve a pendiente
  const anulados = await all(`SELECT x.id, x.factura_id, x.importe_cent, k.cobro_id FROM fac_cobros x
    JOIN caja_movimientos k ON k.tenant_id=x.tenant_id AND x.referencia = 'Caja · apunte ' || k.id
    WHERE x.tenant_id=$1 AND x.entorno='prod' AND x.anula_a IS NULL AND k.anulado_en IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fac_cobros y WHERE y.anula_a=x.id)`, [t]).catch(() => []);
  for (const x of anulados) {
    await fac(t, async c => c.query(`INSERT INTO fac_cobros(tenant_id, entorno, factura_id, fecha, importe_cent, forma, referencia, anula_a) VALUES ($1,'prod',$2,$3,$4,'efectivo','Apunte de caja anulado',$5)`,
      [t, x.factura_id, dia(new Date()), -Number(x.importe_cent), x.id]))
      .then(() => q('UPDATE cobros_cliente SET pagado=false WHERE id=$1', [x.cobro_id]))
      .catch(e => res.errores.push(e.message));
  }
}

async function pagosApp(t, res) {
  const fs = await all(`SELECT f.*, p.forma_pago AS p_forma, p.dias_pago AS p_dias FROM facturas_proveedor_foto f LEFT JOIN proveedores p ON p.id=f.proveedor_id
    WHERE f.tenant_id=$1 AND f.estado IN ('registrada','anulada') AND f.fecha > current_date - 800`, [t]).catch(() => []);
  for (const f of fs) {
    const fecha = dia(f.fecha), venc = f.vencimiento ? dia(f.vencimiento) : vencimientoProveedor(fecha, f.p_forma, f.p_dias);
    const r = await q(`INSERT INTO pagos_proveedor(tenant_id, origen, origen_id, proveedor_id, numero, emision, vencimiento, importe_cent, pagado, observaciones, baja_en)
      VALUES ($1,'app',$2,$3,$4,$5,$6,$7,false,$8,$9)
      ON CONFLICT (tenant_id, origen, origen_id) WHERE origen_id <> '' DO UPDATE SET proveedor_id=EXCLUDED.proveedor_id, numero=EXCLUDED.numero, importe_cent=EXCLUDED.importe_cent,
        vencimiento=EXCLUDED.vencimiento, observaciones=EXCLUDED.observaciones, baja_en=EXCLUDED.baja_en RETURNING (xmax = 0) AS nuevo`,
      [t, 'ff:' + f.id, f.proveedor_id, String(f.ref_proveedor || ''), fecha, venc, Number(f.total_cent) || 0, ('Factura ' + (f.ref_proveedor || '') + ' · ' + (f.proveedor_nombre || '')).slice(0, 300),
        f.estado === 'anulada' ? new Date() : null]).catch(e => { res.errores.push(e.message); return { rows: [] }; });
    if (r.rows[0] && r.rows[0].nuevo) res.pagosNuevos++;
  }
  // pagados en el banco, una remesa o la caja → pagado
  const u = await q(`UPDATE pagos_proveedor g SET pagado=true, pagado_en=COALESCE((SELECT m.fecha FROM banco_enlaces e JOIN banco_movimientos m ON m.id=e.movimiento_id WHERE e.pago_id=g.id LIMIT 1),
        (SELECT k.fecha FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL LIMIT 1), now())
    WHERE g.tenant_id=$1 AND g.origen='app' AND NOT g.pagado AND (EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id) OR EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL))`, [t]).catch(e => { res.errores.push(e.message); return { rowCount: 0 }; });
  res.pagosPagados += u.rowCount;
}

// Aviso a oficina de cada cobro vencido (una vez por vencimiento) y resumen
async function avisarVencidos(t, res) {
  const vs = await all(`SELECT r.* FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.origen='app' AND NOT r.pagado AND r.baja_en IS NULL AND r.vencimiento < current_date
      AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)
      AND NOT EXISTS (SELECT 1 FROM avisos a WHERE a.tenant_id=r.tenant_id AND a.ref='cobro:' || r.origen_id)`, [t]).catch(() => []);
  for (const r of vs) {
    await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'cobros','normal',$2,$3,'','Cobros',$4,'[]','pendiente')`,
      [t, '💶 Factura vencida sin cobrar · ' + r.cliente, 'Factura ' + r.serie + '-' + r.factura + ' · ' + (Number(r.importe_cent) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2 }) + ' € · venció el ' +
        String(dia(r.vencimiento)).split('-').reverse().join('/') + (r.forma_pago ? ' · ' + r.forma_pago : '') + '\n\nSi ya está cobrada, apúntalo en la factura (Facturación) o concilia el banco.', 'cobro:' + r.origen_id]).catch(() => {});
    res.avisos++;
  }
}

export async function sincronizar(t) {
  const res = { cobrosNuevos: 0, cobrosApuntados: 0, pagosNuevos: 0, pagosPagados: 0, avisos: 0, errores: [] };
  await cobrosApp(t, res);
  await pagosApp(t, res);
  await avisarVencidos(t, res);
  return res;
}
export async function sincronizarTodos(log = () => {}) {
  for (const { id } of await all('SELECT id FROM tenants').catch(() => [])) { const r = await sincronizar(id).catch(e => { log(e, 'cobros y pagos'); return null; }); if (r && r.errores.length) log(new Error(r.errores[0]), 'cobros y pagos'); }
}
