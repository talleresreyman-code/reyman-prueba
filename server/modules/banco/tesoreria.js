// Tesorería, formas de pago y remesas de transferencias (17/11/2026, migración 060). Solo administración (banco.*).
//  - Tesorería: saldo del banco + caja y previsión semanal a 13 semanas: pagos a proveedores y cobros de clientes pendientes
//    (por vencimiento) y gastos fijos sin factura que se repiten en el banco (nóminas, Seguridad Social, préstamo, alquiler…).
//  - Formas de pago: cada forma de GemiCar dice por dónde entra o sale el dinero (caja, datáfono, banco, financiación).
//  - Remesas: se eligen pagos pendientes y se genera el archivo SEPA (pain.001) para subir en Santander Empresas.
//    Cuando llega el extracto, el cargo de la remesa (o cada transferencia) se concilia solo con esos pagos.
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { empresa } from '../../empresa.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { saldoCaja } from '../caja/routes.js';
import { normTxt, diaDe } from './conciliar.js';
import { ibanValido, limpiaIban, xmlTransferencias } from './sepa.js';

const e = c => Math.round(Number(c || 0)) / 100;
const hoyTxt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const sumar = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const mesMas = (d, n) => { const x = new Date(d + 'T12:00:00Z'); const dia = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); const fin = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(dia, fin)); return x.toISOString().slice(0, 10); };
export const CANALES = { caja: 'Caja (efectivo)', datafono: 'Datáfono (tarjeta)', banco: 'Banco (transferencia o recibo)', financiacion: 'Financiación (Pepper…)', otro: 'Otro' };
export function canalDe(forma, mapa = {}) {
  const f = String(forma || '').toUpperCase();
  if (mapa[f]) return mapa[f];
  if (/EFECT|CONTADO|METALICO/.test(f)) return 'caja';
  if (/TARJ|TPV|DATAF|VISA/.test(f)) return 'datafono';
  if (/PEPPER|FINANC|CETELEM|CREDITO/.test(f)) return 'financiacion';
  if (/TRANSF|RECIBO|DOMICIL|GIRO|PAGARE|BIZUM|CONFIRMING|\d+\s*D[IÍ]AS/.test(f)) return 'banco';
  return 'otro';
}
const libreCobro = `NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)`;
const librePago = `NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL)`;
const enRemesa = `EXISTS (SELECT 1 FROM remesa_lineas rl JOIN remesas rm ON rm.id=rl.remesa_id WHERE rl.pago_id=g.id AND rm.estado='generada')`;
const ibanDe = p => limpiaIban(((p.datos_extra || {}).iban_app) || p.iban || '');

// Gastos fijos sin factura que se repiten en el banco (últimos 4 meses): uno por mes como mínimo 3 de los 4 meses
async function fijos(t, desde, hasta) {
  const rs = await all(`SELECT fecha::text AS fecha, importe_cent, categoria, contraparte, tipo FROM banco_movimientos
    WHERE tenant_id=$1 AND importe_cent < 0 AND estado IN ('categorizado','pendiente') AND fecha >= $2::date - 122
      AND categoria NOT IN ('Compras con tarjeta','Datáfono','Retirada de efectivo','Traspaso entre cuentas','Gastos personales / socios')`, [t, desde]);
  const grupos = new Map();
  for (const m of rs) {
    const k = ['Nóminas', 'Seguridad Social', 'Impuestos', 'Préstamo', 'Tarjeta de crédito'].includes(m.categoria) ? m.categoria : (normTxt(m.contraparte) || m.categoria || '');
    if (!k) continue;
    if (!grupos.has(k)) grupos.set(k, { nombre: m.categoria && !m.contraparte ? m.categoria : (m.contraparte || m.categoria), categoria: m.categoria, movs: [] });
    grupos.get(k).movs.push(m);
  }
  const out = [];
  for (const g of grupos.values()) {
    const meses = new Set(g.movs.map(m => m.fecha.slice(0, 7)));
    if (g.categoria === 'Impuestos') {
      // trimestrales: el día 20 del mes siguiente al trimestre, con lo pagado en el último trimestre
      const ult = g.movs.map(m => m.fecha).sort().pop();
      const total = g.movs.filter(m => m.fecha.slice(0, 7) === ult.slice(0, 7)).reduce((s, m) => s + Number(m.importe_cent), 0);
      for (const mm of ['01', '04', '07', '10']) for (const anio of [desde.slice(0, 4), String(Number(desde.slice(0, 4)) + 1)]) {
        const d = `${anio}-${mm}-20`;
        if (d >= desde && d <= hasta) out.push({ fecha: d, nombre: 'Impuestos (trimestre)', importe_cent: total });
      }
      continue;
    }
    if (meses.size < 3) continue;
    const porMes = [...meses].map(mes => g.movs.filter(m => m.fecha.startsWith(mes)).reduce((s, m) => s + Number(m.importe_cent), 0));
    const medio = Math.round(porMes.reduce((s, v) => s + v, 0) / porMes.length);
    const ultima = g.movs.map(m => m.fecha).sort().pop();
    for (let n = 1; n <= 4; n++) { const d = mesMas(ultima, n); if (d >= desde && d <= hasta) out.push({ fecha: d, nombre: g.nombre, importe_cent: medio }); }
  }
  return out;
}

export function registrarTesoreria(app) {
  const ver = { preHandler: requiere('banco.ver') };
  const conc = { preHandler: requiere('banco.conciliar') };

  app.get('/api/banco/tesoreria', ver, async req => {
    const t = req.tenant.id, hoy = hoyTxt(), hasta = sumar(hoy, 91), mapa = ((req.tenant.config || {}).tesoreria || {}).formas || {};
    const banco = await one(`SELECT (SELECT saldo_cent FROM banco_movimientos m WHERE m.tenant_id=$1 AND m.saldo_cent IS NOT NULL ORDER BY m.fecha DESC, m.id ASC LIMIT 1) AS saldo,
      (SELECT max(fecha) FROM banco_movimientos WHERE tenant_id=$1) AS fecha`, [t]);
    // si la conexión automática trajo el saldo más reciente que el último movimiento, manda ese
    const api = await one(`SELECT sum(saldo_api_cent)::bigint AS saldo, max(saldo_api_en) AS en FROM banco_cuentas WHERE tenant_id=$1 AND tipo='cuenta' AND saldo_api_en IS NOT NULL`, [t]);
    if (api && api.en && (!banco.fecha || new Date(api.en).toISOString().slice(0, 10) >= diaDe(banco.fecha))) { banco.saldo = api.saldo; banco.fecha = new Date(api.en).toISOString().slice(0, 10); }
    const caja = await saldoCaja(t);
    const pagos = await all(`SELECT g.id, g.vencimiento::text AS v, g.importe_cent, pv.nombre FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id
      WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND ${librePago} AND (g.vencimiento IS NULL OR g.vencimiento <= $2)`, [t, hasta]);
    const cobros = await all(`SELECT r.id, r.vencimiento::text AS v, r.importe_cent, r.cliente, r.forma_pago FROM cobros_cliente r
      WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado AND ${libreCobro} AND (r.vencimiento IS NULL OR r.vencimiento <= $2)`, [t, hasta]);
    const fx = await fijos(t, hoy, hasta);
    // semanas de lunes a domingo
    const lunes = sumar(hoy, -((new Date(hoy + 'T12:00:00Z').getUTCDay() + 6) % 7));
    const semanas = Array.from({ length: 13 }, (_, i) => ({ desde: sumar(lunes, i * 7), hasta: sumar(lunes, i * 7 + 6), cobros: 0, pagos: 0, fijos: 0 }));
    const semanaDe = d => { if (!d || d < lunes) return 0; const i = Math.floor((new Date(d + 'T12:00:00Z') - new Date(lunes + 'T12:00:00Z')) / (7 * 864e5)); return i < 13 ? i : null; };
    let vencidoPagos = 0, vencidoCobros = 0;
    for (const p of pagos) { if (p.v && p.v < hoy) vencidoPagos += Number(p.importe_cent); const i = semanaDe(p.v); if (i != null) semanas[i].pagos += Number(p.importe_cent); }
    for (const r of cobros) { if (r.v && r.v < hoy) vencidoCobros += Number(r.importe_cent); const i = semanaDe(r.v); if (i != null) semanas[i].cobros += Number(r.importe_cent); }
    for (const f of fx) { const i = semanaDe(f.fecha); if (i != null) semanas[i].fijos += -Number(f.importe_cent); }
    let saldo = Number(banco.saldo || 0) + caja.teorico_cent;
    for (const s of semanas) { saldo += s.cobros - s.pagos - s.fijos; s.saldo = saldo; }
    const porCanal = {};
    for (const r of cobros) { const k = canalDe(r.forma_pago, mapa); porCanal[k] = (porCanal[k] || 0) + Number(r.importe_cent); }
    return { ok: true, hoy, banco: { saldo: e(banco.saldo), fecha: diaDe(banco.fecha) }, caja: e(caja.teorico_cent), total: e(Number(banco.saldo || 0) + caja.teorico_cent),
      vencidos: { pagos: e(vencidoPagos), cobros: e(vencidoCobros) },
      semanas: semanas.map(s => ({ desde: s.desde, hasta: s.hasta, cobros: e(s.cobros), pagos: e(s.pagos), fijos: e(s.fijos), saldo: e(s.saldo) })),
      fijos: fx.sort((a, b) => a.fecha.localeCompare(b.fecha)).map(f => ({ fecha: f.fecha, nombre: f.nombre, importe: e(-f.importe_cent) })),
      cobrosPorCanal: Object.entries(porCanal).map(([k, v]) => ({ canal: k, texto: CANALES[k] || k, importe: e(v) })) };
  });

  // Formas de pago de GemiCar y por dónde entra el dinero
  app.get('/api/banco/formas', ver, async req => {
    const t = req.tenant.id, mapa = ((req.tenant.config || {}).tesoreria || {}).formas || {};
    const rs = await all(`SELECT forma_pago, count(*)::int AS n, COALESCE(sum(importe_cent) FILTER (WHERE NOT pagado),0)::bigint AS pendiente FROM cobros_cliente WHERE tenant_id=$1 AND baja_en IS NULL AND forma_pago <> '' GROUP BY 1 ORDER BY 2 DESC`, [t]);
    return { ok: true, canales: CANALES, formas: rs.map(r => ({ forma: r.forma_pago, recibos: r.n, pendiente: e(r.pendiente), canal: canalDe(r.forma_pago, mapa), propio: !!mapa[r.forma_pago] })) };
  });
  app.put('/api/banco/formas', conc, async (req, reply) => {
    const t = req.tenant.id, f = (req.body || {}).formas || {};
    const limpio = {};
    for (const [k, v] of Object.entries(f)) if (CANALES[v] && String(k).length <= 80) limpio[String(k).toUpperCase()] = v;
    await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{tesoreria}', coalesce(config->'tesoreria','{}'::jsonb) || jsonb_build_object('formas', $2::jsonb)) WHERE id=$1`, [t, JSON.stringify(limpio)]);
    limpiarCacheTenants();
    await auditar(t, req.user.id, 'ajustes_cambio', { formas_pago: Object.keys(limpio).length });
    return { ok: true };
  });

  // ---------- Remesas de transferencias ----------
  app.get('/api/banco/remesas', ver, async req => {
    const t = req.tenant.id;
    const remesas = await all(`SELECT r.*, u.nombre AS quien, c.iban AS cuenta FROM remesas r LEFT JOIN users u ON u.id=r.creada_por LEFT JOIN banco_cuentas c ON c.id=r.cuenta_id
      WHERE r.tenant_id=$1 ORDER BY r.creada_en DESC LIMIT 30`, [t]);
    // proveedores a los que ya se les paga por transferencia (sale del extracto)
    const porTransf = new Set((await all(`SELECT DISTINCT g.proveedor_id FROM banco_movimientos m JOIN banco_enlaces e ON e.movimiento_id=m.id JOIN pagos_proveedor g ON g.id=e.pago_id
      WHERE m.tenant_id=$1 AND m.tipo='transferencia_emitida'
      UNION SELECT DISTINCT proveedor_id FROM banco_movimientos WHERE tenant_id=$1 AND tipo='transferencia_emitida' AND proveedor_id IS NOT NULL`, [t])).map(r => r.proveedor_id));
    const pend = await all(`SELECT g.id, g.vencimiento, g.importe_cent, g.proveedor_id, pv.nombre, pv.iban, pv.datos_extra, pv.forma_pago, f.ref_proveedor
      FROM pagos_proveedor g JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
      WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND ${librePago} AND NOT ${enRemesa}
      ORDER BY g.vencimiento NULLS LAST LIMIT 400`, [t]);
    return { ok: true, hoy: hoyTxt(),
      remesas: remesas.map(r => ({ id: r.id, referencia: r.referencia, fecha: diaDe(r.fecha_ejecucion), total: e(r.total_cent), n: r.n, estado: r.estado, quien: r.quien || '', creada: r.creada_en })),
      pagos: pend.map(g => { const iban = ibanDe(g); return { id: g.id, proveedor: g.nombre, proveedorId: g.proveedor_id, factura: g.ref_proveedor || '', vencimiento: diaDe(g.vencimiento), importe: e(g.importe_cent),
        iban: iban ? iban.slice(0, 4) + ' …' + iban.slice(-4) : '', ibanOk: ibanValido(iban), transferencia: porTransf.has(g.proveedor_id) || /TRANSF/i.test(g.forma_pago || ''), formaPago: g.forma_pago || '' }; }) };
  });

  app.post('/api/banco/remesas', conc, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const ids = (Array.isArray(b.pagos) ? b.pagos : []).map(Number).filter(Boolean).slice(0, 200);
    if (!ids.length) return reply.code(400).send({ ok: false, error: 'Elige los pagos' });
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha || '')) ? b.fecha : hoyTxt();
    if (fecha < hoyTxt()) return reply.code(400).send({ ok: false, error: 'La fecha de ejecución no puede ser pasada' });
    const cuenta = await one('SELECT id, iban FROM banco_cuentas WHERE tenant_id=$1 ORDER BY id LIMIT 1', [t]);
    if (!cuenta) return reply.code(400).send({ ok: false, error: 'Sube antes un extracto del banco (para saber la cuenta de cargo)' });
    const ps = await all(`SELECT g.id, g.importe_cent, g.proveedor_id, pv.nombre, pv.iban, pv.datos_extra, f.ref_proveedor FROM pagos_proveedor g JOIN proveedores pv ON pv.id=g.proveedor_id
      LEFT JOIN facturas_proveedor f ON f.id=g.factura_id WHERE g.tenant_id=$1 AND g.id = ANY($2) AND g.baja_en IS NULL AND NOT g.pagado AND ${librePago} AND NOT ${enRemesa}`, [t, ids]);
    if (ps.length !== ids.length) return reply.code(400).send({ ok: false, error: 'Alguno de los pagos ya está pagado o en otra remesa' });
    const malos = ps.filter(p => !ibanValido(ibanDe(p))).map(p => p.nombre);
    if (malos.length) return reply.code(400).send({ ok: false, error: 'Falta o está mal el IBAN de: ' + [...new Set(malos)].join(', ') });
    // una transferencia por proveedor con todas sus facturas en el concepto
    const porProv = new Map();
    for (const p of ps) { if (!porProv.has(p.proveedor_id)) porProv.set(p.proveedor_id, { p, ids: [], total: 0, fras: [] }); const x = porProv.get(p.proveedor_id); x.ids.push(p.id); x.total += Number(p.importe_cent); if (p.ref_proveedor) x.fras.push(p.ref_proveedor); }
    const ref = 'REM' + fecha.replace(/-/g, '') + '-' + Date.now().toString(36).toUpperCase().slice(-5);
    const total = ps.reduce((s, p) => s + Number(p.importe_cent), 0);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = (await c.query(`INSERT INTO remesas(tenant_id, cuenta_id, referencia, fecha_ejecucion, total_cent, n, creada_por) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [t, cuenta.id, ref, fecha, total, porProv.size, req.user.id])).rows[0];
      for (const x of porProv.values()) for (const p of ps.filter(y => y.proveedor_id === x.p.proveedor_id))
        await c.query(`INSERT INTO remesa_lineas(remesa_id, pago_id, proveedor_id, beneficiario, iban, importe_cent, concepto) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [r.id, p.id, p.proveedor_id, p.nombre, ibanDe(p), p.importe_cent, x.fras.length ? 'FRA ' + x.fras.join(' ') : 'PAGO FACTURAS']);
      await c.query('COMMIT');
      await auditar(t, req.user.id, 'remesa_crear', { referencia: ref, total: e(total), pagos: ps.length });
      return { ok: true, id: r.id, referencia: ref, total: e(total), transferencias: porProv.size };
    } catch (err) { await c.query('ROLLBACK').catch(() => {}); throw err; } finally { c.release(); }
  });

  // El archivo para subir al banco: una transferencia por proveedor
  app.get('/api/banco/remesas/:id/xml', ver, async (req, reply) => {
    const t = req.tenant.id;
    const r = await one('SELECT r.*, c.iban FROM remesas r JOIN banco_cuentas c ON c.id=r.cuenta_id WHERE r.tenant_id=$1 AND r.id=$2', [t, Number(req.params.id) || 0]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe esa remesa' });
    const ls = await all('SELECT proveedor_id, beneficiario, iban, importe_cent, concepto FROM remesa_lineas WHERE remesa_id=$1 ORDER BY id', [r.id]);
    const porProv = new Map();
    for (const l of ls) { const k = l.proveedor_id + '|' + l.iban; if (!porProv.has(k)) porProv.set(k, { ...l, importe_cent: 0 }); porProv.get(k).importe_cent += Number(l.importe_cent); }
    const emp = empresa(req.tenant);
    const xml = xmlTransferencias({ referencia: r.referencia, fecha_ejecucion: diaDe(r.fecha_ejecucion), deudor: { nombre: emp.razon, cif: emp.cif || '', iban: r.iban }, lineas: [...porProv.values()] });
    reply.header('Content-Disposition', `attachment; filename="${r.referencia}.xml"`).type('application/xml; charset=utf-8');
    return xml;
  });

  app.post('/api/banco/remesas/:id/anular', conc, async (req, reply) => {
    const r = await q("UPDATE remesas SET estado='anulada' WHERE tenant_id=$1 AND id=$2 AND estado='generada' RETURNING referencia", [req.tenant.id, Number(req.params.id) || 0]);
    if (!r.rowCount) return reply.code(400).send({ ok: false, error: 'Solo se puede anular una remesa que aún no se ha visto en el banco' });
    await auditar(req.tenant.id, req.user.id, 'remesa_anular', { referencia: r.rows[0].referencia });
    return { ok: true };
  });
}
