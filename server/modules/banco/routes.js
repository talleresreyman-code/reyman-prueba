// Banco: conciliación bancaria (17/11/2026, migración 059). Solo administración (banco.ver / banco.conciliar).
// Se sube el Excel de movimientos de Santander; la app clasifica cada movimiento y lo cruza con los pagos a proveedores
// (pagos_proveedor) y los recibos de clientes (cobros_cliente) que siguen pendientes en GemiCar. Detalle de las reglas en conciliar.js.
// GemiCar es solo lectura: lo conciliado aquí cuenta como pagado/cobrado en la app y sale en «Para marcar en GemiCar».
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { leerExtractoSantander, huellaDe, clasificar, conciliar, normTxt, diaDe } from './conciliar.js';
import { registrarTesoreria } from './tesoreria.js';
import { registrarGestoria } from './gestoria.js';
import { registrarConexion, gemelo } from './conexion.js';
import { registrarIA } from './ia.js';

export const modulo = { id: 'banco', titulo: 'Banco', icono: 'bank', orden: 27, menu: true, permisos: ['banco.ver'] };

const e = c => Math.round(Number(c || 0)) / 100;
export const CATEGORIAS = ['Nóminas', 'Seguridad Social', 'Impuestos', 'Préstamo', 'Tarjeta de crédito', 'Compras con tarjeta', 'Comisiones del banco', 'Datáfono', 'Ingreso de efectivo',
  'Alquiler', 'Suministros', 'Seguros', 'Gastos personales / socios', 'Traspaso entre cuentas', 'Otros'];
const ESTADOS = ['pendiente', 'sugerido', 'conciliado', 'categorizado', 'ignorado'];
const movTxt = m => ({ id: Number(m.id), fecha: diaDe(m.fecha), concepto: m.concepto, importe: e(m.importe_cent), saldo: m.saldo_cent == null ? null : e(m.saldo_cent), tipo: m.tipo,
  contraparte: m.contraparte, estado: m.estado, categoria: m.categoria, automatico: m.automatico, nota: m.nota, proveedor: m.proveedor || null, enlaces: Number(m.enlaces || 0),
  sugerencia: m.sugerencia || {} });

async function enTransaccion(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (err) { await c.query('ROLLBACK').catch(() => {}); throw err; } finally { c.release(); }
}

export function registrar(app) {
  registrarTesoreria(app);
  registrarGestoria(app);
  registrarConexion(app);
  registrarIA(app);
  const ver = { preHandler: requiere('banco.ver') };
  const conc = { preHandler: requiere('banco.conciliar') };

  // Subir el extracto (Excel de Santander, en base64). Lo repetido no se duplica.
  app.post('/api/banco/extracto', { preHandler: requiere('banco.conciliar'), bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    let x;
    try { x = leerExtractoSantander(Buffer.from(String(b.datos || '').replace(/^data:[^,]*,/, ''), 'base64')); }
    catch (err) { return reply.code(400).send({ ok: false, error: err.message }); }
    if (!x.iban) return reply.code(400).send({ ok: false, error: 'No encuentro el número de cuenta en el extracto' });
    const r = await enTransaccion(async c => {
      await c.query('INSERT INTO banco_cuentas(tenant_id, iban, nombre, tipo) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, iban) DO NOTHING', [t, x.iban, x.nombre || 'Santander', x.tarjeta ? 'tarjeta' : 'cuenta']);
      const cuenta = (await c.query('SELECT id FROM banco_cuentas WHERE tenant_id=$1 AND iban=$2', [t, x.iban])).rows[0].id;
      const nuevos = [], reclamados = [];
      let gemelos = 0;
      for (const m of x.movs) {
        const k = clasificar(m);
        // si ya entró por la conexión automática con el banco, no se duplica
        if (!x.tarjeta) {
          const ya = await c.query('SELECT 1 FROM banco_movimientos WHERE tenant_id=$1 AND cuenta_id=$2 AND huella=$3', [t, cuenta, huellaDe(m)]);
          if (!ya.rows[0] && await gemelo(c, t, cuenta, m, 'api', reclamados)) { gemelos++; continue; }
        }
        // tarjeta de débito: sus cargos ya salen uno a uno en el extracto de la cuenta, así que aquí van como detalle (no se concilian otra vez)
        const ins = await c.query(`INSERT INTO banco_movimientos(tenant_id, cuenta_id, fecha, fecha_valor, concepto, importe_cent, saldo_cent, codigo, documento, ref1, ref2, huella, tipo, contraparte, estado, categoria)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (tenant_id, cuenta_id, huella) DO NOTHING RETURNING id`,
          [t, cuenta, m.fecha, m.fecha_valor, m.concepto, m.importe_cent, m.saldo_cent, m.codigo, m.documento, m.ref1, m.ref2, huellaDe(m) + (x.tarjeta ? '|' + m.ref1 : ''), x.tarjeta ? 'tarjeta' : k.tipo, k.contraparte,
            x.tarjeta ? 'ignorado' : 'pendiente', x.tarjeta ? 'Detalle de la tarjeta' : '']);
        if (ins.rows[0]) nuevos.push(ins.rows[0].id);
      }
      const conc = nuevos.length && !x.tarjeta ? await conciliar(c, t, nuevos) : { conciliados: 0, categorizados: 0, sugeridos: 0 };
      const fechas = x.movs.map(m => m.fecha).sort();
      if (x.tarjeta) conc.tarjeta = x.nombre;
      return { leidos: x.movs.length, nuevos: nuevos.length, repetidos: x.movs.length - nuevos.length, desde: fechas[0], hasta: fechas[fechas.length - 1], ...conc };
    });
    await auditar(t, req.user.id, 'banco_extracto', { archivo: String(b.nombre || '').slice(0, 120), ...r });
    return { ok: true, ...r };
  });

  // Volver a pasar la conciliación automática por lo pendiente (p. ej. después de que lleguen los pagos de GemiCar)
  app.post('/api/banco/reconciliar', conc, async req => {
    const r = await enTransaccion(c => conciliar(c, req.tenant.id));
    return { ok: true, ...r };
  });

  app.get('/api/banco/resumen', ver, async req => {
    const t = req.tenant.id;
    const est = await all(`SELECT estado, count(*)::int AS n, COALESCE(sum(importe_cent),0)::bigint AS importe FROM banco_movimientos WHERE tenant_id=$1 GROUP BY estado`, [t]);
    const cuentas = await all(`SELECT c.id, c.iban, c.nombre, min(m.fecha) AS desde, max(m.fecha) AS hasta, count(m.id)::int AS movimientos,
        (SELECT saldo_cent FROM banco_movimientos x WHERE x.cuenta_id=c.id AND x.saldo_cent IS NOT NULL ORDER BY x.fecha DESC, x.id ASC LIMIT 1) AS saldo, c.saldo_api_cent, c.saldo_api_en
      FROM banco_cuentas c LEFT JOIN banco_movimientos m ON m.cuenta_id=c.id WHERE c.tenant_id=$1 GROUP BY c.id ORDER BY c.id`, [t]);
    // meses sin movimientos desde enero (para saber qué extractos faltan)
    const meses = await all(`SELECT to_char(fecha,'YYYY-MM') AS mes, count(*)::int AS n FROM banco_movimientos WHERE tenant_id=$1 GROUP BY 1 ORDER BY 1`, [t]);
    const gem = await one(`SELECT (SELECT count(*) FROM banco_enlaces e JOIN pagos_proveedor g ON g.id=e.pago_id WHERE e.tenant_id=$1 AND NOT g.pagado)::int
        + (SELECT count(*) FROM caja_movimientos k JOIN pagos_proveedor g ON g.id=k.pago_id WHERE k.tenant_id=$1 AND k.anulado_en IS NULL AND NOT g.pagado)::int AS pagos,
      (SELECT count(*) FROM banco_enlaces e JOIN cobros_cliente r ON r.id=e.cobro_id WHERE e.tenant_id=$1 AND NOT r.pagado)::int
        + (SELECT count(*) FROM caja_movimientos k JOIN cobros_cliente r ON r.id=k.cobro_id WHERE k.tenant_id=$1 AND k.anulado_en IS NULL AND NOT r.pagado)::int AS cobros`, [t]);
    const pend = await one(`SELECT (SELECT count(*) FROM pagos_proveedor g WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL))::int AS pagos,
      (SELECT COALESCE(sum(importe_cent),0) FROM pagos_proveedor g WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL))::bigint AS pagos_importe,
      (SELECT count(*) FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL))::int AS cobros,
      (SELECT COALESCE(sum(importe_cent),0) FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL))::bigint AS cobros_importe`, [t]);
    return { ok: true, estados: Object.fromEntries(ESTADOS.map(s => { const x = est.find(y => y.estado === s); return [s, { n: x ? x.n : 0, importe: x ? e(x.importe) : 0 }]; })),
      cuentas: cuentas.map(c => ({ id: c.id, iban: c.iban, nombre: c.nombre, desde: diaDe(c.desde), hasta: diaDe(c.hasta), movimientos: c.movimientos, saldo: c.saldo_api_en && (!c.hasta || diaDe(c.saldo_api_en) >= diaDe(c.hasta)) ? e(c.saldo_api_cent) : c.saldo == null ? null : e(c.saldo), saldoApi: !!c.saldo_api_en })),
      meses, paraGemicar: gem, pendientes: { pagos: pend.pagos, pagosImporte: e(pend.pagos_importe), cobros: pend.cobros, cobrosImporte: e(pend.cobros_importe) }, categorias: CATEGORIAS };
  });

  app.get('/api/banco/movimientos', ver, async req => {
    const t = req.tenant.id, x = req.query || {};
    const cond = ['m.tenant_id=$1'], par = [t];
    const add = (sql, v) => { par.push(v); cond.push(sql.replace('?', '$' + par.length)); };
    if (x.estado === 'revisar') cond.push("m.estado IN ('pendiente','sugerido')");
    else if (ESTADOS.includes(x.estado)) add('m.estado = ?', x.estado);
    if (x.signo === 'cargo') cond.push('m.importe_cent < 0'); else if (x.signo === 'abono') cond.push('m.importe_cent > 0');
    if (/^\d{4}-\d{2}$/.test(String(x.mes || ''))) add("to_char(m.fecha,'YYYY-MM') = ?", x.mes);
    const qs = normTxt(x.q || '');
    if (qs) add("upper(m.concepto) LIKE '%'||?||'%'", qs);
    const rs = await all(`SELECT m.*, p.nombre AS proveedor, (SELECT count(*) FROM banco_enlaces e WHERE e.movimiento_id=m.id) AS enlaces
      FROM banco_movimientos m LEFT JOIN proveedores p ON p.id=m.proveedor_id WHERE ${cond.join(' AND ')} ORDER BY m.fecha DESC, m.id ASC LIMIT 500`, par);
    return { ok: true, movimientos: rs.map(movTxt) };
  });

  // Detalle: lo enlazado y las opciones para conciliarlo a mano
  app.get('/api/banco/movimientos/:id', ver, async (req, reply) => {
    const t = req.tenant.id;
    const m = await one('SELECT m.*, p.nombre AS proveedor FROM banco_movimientos m LEFT JOIN proveedores p ON p.id=m.proveedor_id WHERE m.tenant_id=$1 AND m.id=$2', [t, Number(req.params.id) || 0]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe ese movimiento' });
    const enl = await all(`SELECT e.id, e.importe_cent, g.id AS pago_id, pv.nombre AS proveedor, f.ref_proveedor, g.vencimiento, g.pagado AS pagado_gemicar,
        r.id AS cobro_id, r.cliente, r.factura, r.serie, r.vencimiento AS venc_cobro, r.pagado AS cobrado_gemicar
      FROM banco_enlaces e LEFT JOIN pagos_proveedor g ON g.id=e.pago_id LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
      LEFT JOIN cobros_cliente r ON r.id=e.cobro_id WHERE e.movimiento_id=$1 ORDER BY e.id`, [m.id]);
    const sug = m.sugerencia || {};
    const opciones = m.importe_cent < 0
      ? await opcionesPago(t, m, sug.pagos || [])
      : await opcionesCobro(t, m, sug.cobros || []);
    return { ok: true, movimiento: movTxt(m), categorias: CATEGORIAS,
      enlaces: enl.map(x => x.pago_id ? { id: x.id, tipo: 'pago', importe: e(x.importe_cent), texto: (x.proveedor || '') + (x.ref_proveedor ? ' · fra. ' + x.ref_proveedor : ''), fecha: diaDe(x.vencimiento), enGemicar: x.pagado_gemicar }
        : { id: x.id, tipo: 'cobro', importe: e(x.importe_cent), texto: (x.cliente || '') + (x.factura ? ' · fra. ' + (x.serie ? x.serie + '/' : '') + x.factura : ''), fecha: diaDe(x.venc_cobro), enGemicar: x.cobrado_gemicar }),
      opciones };
  });

  // Buscar pagos o cobros pendientes para conciliar a mano
  app.get('/api/banco/buscar', ver, async req => {
    const t = req.tenant.id, x = req.query || {}, qs = normTxt(x.q || '');
    if (x.tipo === 'cobro') return { ok: true, opciones: await opcionesCobro(t, null, [], qs) };
    return { ok: true, opciones: await opcionesPago(t, null, [], qs) };
  });

  // Conciliar a mano: {pagos:[ids]} | {cobros:[ids]} | {categoria, siempre} | {proveedor, siempre} | {ignorar} | {deshacer} · nota
  app.post('/api/banco/movimientos/:id', conc, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {}, uid = req.user.id;
    const m = await one('SELECT * FROM banco_movimientos WHERE tenant_id=$1 AND id=$2', [t, Number(req.params.id) || 0]);
    if (!m) return reply.code(404).send({ ok: false, error: 'No existe ese movimiento' });
    const r = await enTransaccion(c => resolverMov(c, t, m, b, uid)).catch(err => { if (err.code === 400) return { error: err.message }; throw err; });
    if (r.error) return reply.code(400).send({ ok: false, error: r.error });
    await auditar(t, uid, 'banco_conciliar', { movimiento: m.id, ...b, datos: undefined });
    return { ok: true, ...r };
  });

  // Lo conciliado en la app que en GemiCar sigue sin marcar como pagado/cobrado
  app.get('/api/banco/gemicar', ver, async req => {
    const t = req.tenant.id;
    const pagos = await all(`SELECT g.id, pv.nombre AS proveedor, f.ref_proveedor, f.numero AS fra, g.numero, g.vencimiento, g.importe_cent, m.fecha AS fecha_banco
      FROM banco_enlaces e JOIN pagos_proveedor g ON g.id=e.pago_id JOIN banco_movimientos m ON m.id=e.movimiento_id
      LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
      WHERE e.tenant_id=$1 AND NOT g.pagado ORDER BY pv.nombre, g.vencimiento`, [t]);
    const cobros = await all(`SELECT r.id, r.cliente, r.serie, r.factura, r.numero, r.vencimiento, r.importe_cent, m.fecha AS fecha_banco
      FROM banco_enlaces e JOIN cobros_cliente r ON r.id=e.cobro_id JOIN banco_movimientos m ON m.id=e.movimiento_id
      WHERE e.tenant_id=$1 AND NOT r.pagado ORDER BY r.cliente, r.vencimiento`, [t]);
    // y lo cobrado o pagado en efectivo en la caja
    const pagosCaja = await all(`SELECT g.id, pv.nombre AS proveedor, f.ref_proveedor, f.numero AS fra, g.numero, g.vencimiento, g.importe_cent, k.fecha AS fecha_banco
      FROM caja_movimientos k JOIN pagos_proveedor g ON g.id=k.pago_id LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
      WHERE k.tenant_id=$1 AND k.anulado_en IS NULL AND NOT g.pagado`, [t]);
    const cobrosCaja = await all(`SELECT r.id, r.cliente, r.serie, r.factura, r.numero, r.vencimiento, r.importe_cent, k.fecha AS fecha_banco
      FROM caja_movimientos k JOIN cobros_cliente r ON r.id=k.cobro_id WHERE k.tenant_id=$1 AND k.anulado_en IS NULL AND NOT r.pagado`, [t]);
    pagos.push(...pagosCaja.map(x => ({ ...x, efectivo: true }))); cobros.push(...cobrosCaja.map(x => ({ ...x, efectivo: true })));
    return { ok: true,
      pagos: pagos.map(x => ({ id: x.id, proveedor: x.proveedor, factura: x.ref_proveedor || x.fra, numero: x.numero, vencimiento: diaDe(x.vencimiento), importe: e(x.importe_cent), pagadoEl: diaDe(x.fecha_banco), efectivo: !!x.efectivo })),
      cobros: cobros.map(x => ({ id: x.id, cliente: x.cliente, factura: (x.serie ? x.serie + '/' : '') + x.factura, numero: x.numero, vencimiento: diaDe(x.vencimiento), importe: e(x.importe_cent), cobradoEl: diaDe(x.fecha_banco), efectivo: !!x.efectivo })) };
  });
}

async function opcionesPago(t, m, sugeridos, qs = '') {
  const par = [t]; let extra = '';
  if (m && m.proveedor_id) { par.push(m.proveedor_id); extra = ` AND (g.proveedor_id = $2 OR g.id = ANY($3))`; par.push(sugeridos); }
  else if (m) { par.push(Math.abs(Number(m.importe_cent))); extra = ` AND (g.importe_cent = $2 OR g.id = ANY($3))`; par.push(sugeridos); }
  else if (qs) { par.push(qs); extra = ` AND (upper(pv.nombre) LIKE '%'||$2||'%' OR f.ref_proveedor LIKE '%'||$2||'%' OR to_char(g.importe_cent/100.0,'FM999999990.00') = replace($2,' ','.'))`; }
  const rs = await all(`SELECT g.id, pv.nombre AS proveedor, f.ref_proveedor, g.vencimiento, g.importe_cent FROM pagos_proveedor g
    LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
    WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL) AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id ${m ? 'AND e.movimiento_id <> ' + Number(m.id) : ''})${extra}
    ORDER BY g.vencimiento NULLS LAST LIMIT 60`, par);
  return rs.map(x => ({ id: x.id, tipo: 'pago', texto: (x.proveedor || '') + (x.ref_proveedor ? ' · fra. ' + x.ref_proveedor : ''), fecha: diaDe(x.vencimiento), importe: e(x.importe_cent), sugerido: sugeridos.includes(x.id) }));
}
async function opcionesCobro(t, m, sugeridos, qs = '') {
  const par = [t]; let extra = '';
  if (m) { par.push(Math.abs(Number(m.importe_cent))); par.push(sugeridos); extra = ` AND (r.importe_cent = $2 OR r.id = ANY($3))`; }
  else if (qs) { par.push(qs); extra = ` AND (upper(r.cliente) LIKE '%'||$2||'%' OR r.factura LIKE '%'||$2||'%' OR to_char(r.importe_cent/100.0,'FM999999990.00') = replace($2,' ','.'))`; }
  const rs = await all(`SELECT r.id, r.cliente, r.serie, r.factura, r.vencimiento, r.importe_cent, r.forma_pago FROM cobros_cliente r
    WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL) AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id ${m ? 'AND e.movimiento_id <> ' + Number(m.id) : ''})${extra}
    ORDER BY r.vencimiento DESC NULLS LAST LIMIT 60`, par);
  return rs.map(x => ({ id: x.id, tipo: 'cobro', texto: (x.cliente || '') + (x.factura ? ' · fra. ' + (x.serie ? x.serie + '/' : '') + x.factura : '') + (x.forma_pago ? ' · ' + x.forma_pago.toLowerCase() : ''), fecha: diaDe(x.vencimiento), importe: e(x.importe_cent), sugerido: sugeridos.includes(x.id) }));
}

// Conciliar un movimiento (a mano o aceptando la propuesta de la IA)
export async function resolverMov(c, t, m, b, uid) {
    const fijar = (estado, extra = {}) => c.query(`UPDATE banco_movimientos SET estado=$2, categoria=$3, proveedor_id=coalesce($4, proveedor_id), automatico=false, hecho_por=$5, hecho_en=now(), nota=coalesce($6, nota) WHERE id=$1`,
      [m.id, estado, extra.categoria || '', extra.proveedor || null, uid, b.nota != null ? String(b.nota).slice(0, 500) : null]);
    const aprender = (campos) => m.contraparte && b.siempre ? c.query(`INSERT INTO banco_alias(tenant_id, texto, proveedor_id, categoria) VALUES ($1,$2,$3,$4)
      ON CONFLICT (tenant_id, texto) DO UPDATE SET proveedor_id=EXCLUDED.proveedor_id, categoria=EXCLUDED.categoria`, [t, normTxt(m.contraparte), campos.proveedor || null, campos.categoria || '']) : null;
    if (b.deshacer) {
      await c.query('DELETE FROM banco_enlaces WHERE movimiento_id=$1', [m.id]);
      await c.query('UPDATE caja_movimientos SET banco_mov_id=NULL WHERE banco_mov_id=$1', [m.id]);
      await c.query("UPDATE remesas SET estado='generada', banco_mov_id=NULL WHERE banco_mov_id=$1", [m.id]);
      await c.query("UPDATE banco_movimientos SET estado='pendiente', categoria='', automatico=false, hecho_por=$2, hecho_en=now() WHERE id=$1", [m.id, uid]);
      return { estado: 'pendiente' };
    }
    if (b.ignorar) { await fijar('ignorado'); return { estado: 'ignorado' }; }
    if (b.categoria) {
      if (!CATEGORIAS.includes(b.categoria)) throw Object.assign(new Error('Categoría no válida'), { code: 400 });
      await c.query('DELETE FROM banco_enlaces WHERE movimiento_id=$1', [m.id]);
      await fijar('categorizado', { categoria: b.categoria }); await aprender({ categoria: b.categoria });
      return { estado: 'categorizado' };
    }
    const ids = (Array.isArray(b.pagos) ? b.pagos : Array.isArray(b.cobros) ? b.cobros : []).map(Number).filter(Boolean);
    if (!ids.length) throw Object.assign(new Error('Elige qué paga o cobra este movimiento'), { code: 400 });
    const esPago = Array.isArray(b.pagos);
    if (esPago !== (m.importe_cent < 0)) throw Object.assign(new Error(esPago ? 'Un abono no puede pagar a un proveedor' : 'Un cargo no puede ser un cobro'), { code: 400 });
    const docs = (await c.query(esPago
      ? `SELECT id, importe_cent, proveedor_id FROM pagos_proveedor WHERE tenant_id=$1 AND id = ANY($2) AND baja_en IS NULL`
      : `SELECT id, importe_cent FROM cobros_cliente WHERE tenant_id=$1 AND id = ANY($2) AND baja_en IS NULL`, [t, ids])).rows;
    if (docs.length !== ids.length) throw Object.assign(new Error('Alguno de los documentos no existe'), { code: 400 });
    const ocupados = (await c.query(`SELECT 1 FROM banco_enlaces WHERE ${esPago ? 'pago_id' : 'cobro_id'} = ANY($1) AND movimiento_id <> $2`, [ids, m.id])).rowCount;
    if (ocupados) throw Object.assign(new Error('Alguno ya está conciliado con otro movimiento'), { code: 400 });
    await c.query('DELETE FROM banco_enlaces WHERE movimiento_id=$1', [m.id]);
    for (const d of docs) await c.query(`INSERT INTO banco_enlaces(tenant_id, movimiento_id, ${esPago ? 'pago_id' : 'cobro_id'}, importe_cent) VALUES ($1,$2,$3,$4)`, [t, m.id, d.id, d.importe_cent]);
    const prov = esPago ? docs[0].proveedor_id : null;
    await fijar('conciliado', { proveedor: prov });
    if (prov && docs.every(d => d.proveedor_id === prov)) await aprender({ proveedor: prov });
    const suma = docs.reduce((s, d) => s + Number(d.importe_cent), 0);
    return { estado: 'conciliado', diferencia: e(Math.abs(Number(m.importe_cent)) - suma) };
}
