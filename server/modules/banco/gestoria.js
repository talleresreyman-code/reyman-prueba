// Paquete trimestral para la gestoría (17/11/2026, migración 063). Solo administración (banco.ver).
// La gestoría quiere las facturas de clientes y de proveedores en PDF y los listados de cobros, pagos y extractos
// del banco (cuentas y tarjetas). La app prepara los listados (Excel) y pide a n8n («App Reyman · paquete gestoría»,
// webhook reyman-app-gestoria) que copie los PDF de OneDrive a 01_TALLERES REYMAN/GESTORIA/<año> T<n>/:
//   - (los PDF de clientes no: la gestoría solo quiere su listado en Excel)
//   - proveedores: todo lo de 01_TALLERES REYMAN/<año>/PROVEEDORES/<MM MES>/ de los tres meses
// n8n contesta al momento y al terminar avisa a /api/ingest/gestoria con lo copiado y lo que falta.
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { dataset } from '../taller/routes.js';

const e = c => Math.round(Number(c || 0)) / 100;
const n = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
const r2 = x => Math.round(x * 100) / 100;
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const dia = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : String(d).slice(0, 10)) : '';

export function trimestreDe(t) {
  let m = String(t || '').match(/^(\d{4})-([1-4])$/);
  if (!m) { const h = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); const mes = Number(h.slice(5, 7)); let tr = Math.ceil(mes / 3) - 1, a = Number(h.slice(0, 4)); if (tr === 0) { tr = 4; a--; } m = [null, String(a), String(tr)]; }
  const ano = Number(m[1]), tr = Number(m[2]), m1 = (tr - 1) * 3 + 1;
  const desde = `${ano}-${String(m1).padStart(2, '0')}-01`;
  const fin = new Date(Date.UTC(ano, m1 + 2, 1)).toISOString().slice(0, 10); // primer día del trimestre siguiente
  return { clave: ano + '-' + tr, ano, tr, desde, hasta: fin, meses: [0, 1, 2].map(i => String(m1 + i).padStart(2, '0') + ' ' + MESES[m1 + i - 1]), carpeta: `01_TALLERES REYMAN/GESTORIA/${ano} T${tr}` };
}

// Facturas emitidas del trimestre: las de GemiCar (economia_facturas, hasta el 30/11/2026) y las reales de la app (VeriFactu)
async function emitidas(t, p) {
  const f = ((await dataset(t, 'economia_facturas')) || {}).filas || [];
  const gem = f.filter(r => r.App !== '1').filter(r => { const d = String(r.Fecha || '').slice(0, 10); return d >= p.desde && d < p.hasta; })
    .map(r => ({ fecha: String(r.Fecha).slice(0, 10), serie: String(r.Serie || '').trim(), numero: String(r.NumFactura || '').trim(), cliente: r.Cliente || '', codigo: String(r.CodigoCliente || ''),
      base: r2(n(r.Base)), iva: r2(n(r.Iva)), total: r2(n(r.Total)), forma: r.FormaPago || '', anulada: String(r.Estado) === '2' }));
  const { fac } = await import('../facturacion/base.js');
  const app = await fac(t, async c => c.q(`SELECT f.serie, f.numero, f.num_secuencia, f.fecha_expedicion, f.receptor, f.base_cent, f.cuota_cent, f.total_cent, f.forma_pago,
      EXISTS (SELECT 1 FROM fac_estado_actual a WHERE a.factura_id=f.id AND a.operacion='anulacion' AND a.estado IN ('aceptado','aceptado_errores')) AS anulada
    FROM fac_facturas f WHERE f.tenant_id=$1 AND f.entorno='prod' AND f.fecha_expedicion >= $2 AND f.fecha_expedicion < $3`, [t, p.desde, p.hasta])).catch(() => []);
  const deApp = app.map(r => ({ fecha: dia(r.fecha_expedicion), serie: String(r.serie || ''), numero: String(r.num_secuencia || r.numero || ''), cliente: (r.receptor || {}).nombre || '',
    codigo: String((r.receptor || {}).codigo || ''), base: e(r.base_cent), iva: e(r.cuota_cent), total: e(r.total_cent), forma: r.forma_pago || '', anulada: !!r.anulada, app: true }));
  return gem.concat(deApp).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero, 'es', { numeric: true }));
}
const pdfCliente = f => 'FACT ' + (f.serie ? f.serie + '_' : '') + f.numero + '.pdf';

// Facturas recibidas: las de GemiCar (facturas_proveedor) y las registradas en la app (facturas por foto), sin repetir las que están en las dos
async function recibidas(t, p) {
  return all(`SELECT * FROM (
      SELECT f.id, f.numero, f.ref_proveedor, f.fecha, f.base_cent, f.iva_cent, f.retencion_cent, f.total_cent, pv.nombre AS proveedor, pv.nif
      FROM facturas_proveedor f LEFT JOIN proveedores pv ON pv.id=f.proveedor_id
      WHERE f.tenant_id=$1 AND f.baja_en IS NULL AND f.fecha >= $2 AND f.fecha < $3
    UNION ALL
      SELECT -x.id, 'APP', x.ref_proveedor, x.fecha, x.base_cent, x.iva_cent, x.retencion_cent, x.total_cent, COALESCE(pv.nombre, x.proveedor_nombre), COALESCE(NULLIF(pv.nif,''), x.proveedor_nif)
      FROM facturas_proveedor_foto x LEFT JOIN proveedores pv ON pv.id=x.proveedor_id
      WHERE x.tenant_id=$1 AND x.estado='registrada' AND x.fecha >= $2 AND x.fecha < $3
        AND NOT EXISTS (SELECT 1 FROM facturas_proveedor g WHERE g.tenant_id=x.tenant_id AND g.baja_en IS NULL AND g.proveedor_id=x.proveedor_id AND x.ref_proveedor <> ''
          AND regexp_replace(upper(g.ref_proveedor), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(x.ref_proveedor), '[^A-Z0-9]', '', 'g'))
    ) r ORDER BY r.fecha, r.id`, [t, p.desde, p.hasta]);
}
// Cobros: recibos de clientes con vencimiento en el trimestre o cobrados en él (banco o caja)
async function cobros(t, p) {
  return all(`SELECT r.id, r.serie, r.numero, r.factura, r.cliente, r.emision, r.vencimiento, r.importe_cent, r.forma_pago, r.pagado,
      COALESCE((SELECT min(m.fecha) FROM banco_enlaces be JOIN banco_movimientos m ON m.id=be.movimiento_id WHERE be.cobro_id=r.id),
               (SELECT min(k.fecha)::date FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)) AS cobrado_en,
      CASE WHEN EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.cobro_id=r.id) THEN 'banco' WHEN EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL) THEN 'caja' ELSE '' END AS por
    FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND ((r.vencimiento >= $2 AND r.vencimiento < $3) OR (r.emision >= $2 AND r.emision < $3))
    ORDER BY r.vencimiento, r.id`, [t, p.desde, p.hasta]);
}
async function pagos(t, p) {
  return all(`SELECT g.id, g.numero, f.ref_proveedor, pv.nombre AS proveedor, g.emision, g.vencimiento, g.importe_cent, g.pagado,
      COALESCE((SELECT min(m.fecha) FROM banco_enlaces be JOIN banco_movimientos m ON m.id=be.movimiento_id WHERE be.pago_id=g.id),
               (SELECT min(k.fecha)::date FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL), g.pagado_en) AS pagado_fecha,
      CASE WHEN EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) THEN 'banco' WHEN EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL) THEN 'caja' ELSE '' END AS por
    FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
    WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND ((g.vencimiento >= $2 AND g.vencimiento < $3) OR (g.emision >= $2 AND g.emision < $3))
    ORDER BY g.vencimiento, g.id`, [t, p.desde, p.hasta]);
}
async function cuentas(t, p) {
  return all(`SELECT c.id, c.iban, c.nombre, c.tipo, count(m.id)::int AS movimientos, min(m.fecha) AS primero, max(m.fecha) AS ultimo
    FROM banco_cuentas c LEFT JOIN banco_movimientos m ON m.cuenta_id=c.id AND m.fecha >= $2 AND m.fecha < $3 WHERE c.tenant_id=$1 GROUP BY c.id ORDER BY c.tipo, c.id`, [t, p.desde, p.hasta]);
}

const csv = (cab, filas) => '﻿' + [cab.join(';')].concat(filas.map(f => f.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';'))).join('\r\n');
const num = x => String(r2(Number(x) || 0)).replace('.', ',');
const LISTADOS = {
  async facturas_emitidas(t, p) {
    const l = await emitidas(t, p);
    return csv(['Fecha', 'Serie', 'Número', 'Cliente', 'Base', 'IVA', 'Total', 'Forma de pago', 'Anulada', 'PDF'], l.map(f => [f.fecha, f.serie, f.numero, f.cliente, num(f.base), num(f.iva), num(f.total), f.forma, f.anulada ? 'Sí' : '', pdfCliente(f)]));
  },
  async facturas_recibidas(t, p) {
    const l = await recibidas(t, p);
    return csv(['Fecha', 'Proveedor', 'NIF', 'Nº factura proveedor', 'Nº interno', 'Base', 'IVA', 'Retención', 'Total'], l.map(f => [dia(f.fecha), f.proveedor, f.nif, f.ref_proveedor, f.numero, num(e(f.base_cent)), num(e(f.iva_cent)), num(e(f.retencion_cent)), num(e(f.total_cent))]));
  },
  async cobros(t, p) {
    const l = await cobros(t, p);
    return csv(['Vencimiento', 'Emisión', 'Factura', 'Cliente', 'Importe', 'Forma de pago', 'Cobrado', 'Fecha de cobro', 'Por'], l.map(r => [dia(r.vencimiento), dia(r.emision), (r.serie ? r.serie + '/' : '') + (r.factura || r.numero), r.cliente, num(e(r.importe_cent)), r.forma_pago, r.pagado || r.por ? 'Sí' : 'No', dia(r.cobrado_en), r.por]));
  },
  async pagos(t, p) {
    const l = await pagos(t, p);
    return csv(['Vencimiento', 'Emisión', 'Proveedor', 'Factura', 'Importe', 'Pagado', 'Fecha de pago', 'Por'], l.map(g => [dia(g.vencimiento), dia(g.emision), g.proveedor, g.ref_proveedor || g.numero, num(e(g.importe_cent)), g.pagado || g.por ? 'Sí' : 'No', dia(g.pagado_fecha), g.por]));
  },
  async caja(t, p) {
    const l = await all(`SELECT k.fecha, k.tipo, k.concepto, k.categoria, k.importe_cent, k.anulado_en, c.nombre AS caja FROM caja_movimientos k LEFT JOIN cajas c ON c.id=k.caja_id WHERE k.tenant_id=$1 AND k.tipo <> 'traspaso' AND k.fecha >= $2 AND k.fecha < $3 ORDER BY k.fecha, k.id`, [t, p.desde, p.hasta]);
    const sg = { entrada: 1, retirada_banco: 1, salida: -1, ingreso_banco: -1, traspaso: 0 };
    return csv(['Fecha', 'Caja', 'Tipo', 'Concepto', 'Categoría', 'Importe', 'Anulado'], l.map(k => [new Date(k.fecha).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }), k.caja, k.tipo, k.concepto, k.categoria, num(e(k.importe_cent) * sg[k.tipo]), k.anulado_en ? 'Sí' : '']));
  },
  async extracto(t, p, cuenta) {
    const l = await all(`SELECT m.fecha, m.fecha_valor, m.concepto, m.importe_cent, m.saldo_cent, m.categoria, m.estado, m.ref1, m.ref2, c.tipo FROM banco_movimientos m JOIN banco_cuentas c ON c.id=m.cuenta_id
      WHERE c.tenant_id=$1 AND c.id=$2 AND m.fecha >= $3 AND m.fecha < $4 ORDER BY m.fecha, m.ref1, m.id`, [t, Number(cuenta), p.desde, p.hasta]);
    if (l.length && l[0].tipo === 'tarjeta') return csv(['Fecha', 'Hora', 'Concepto', 'Importe', 'Situación'], l.map(m => [dia(m.fecha), m.ref1, m.concepto, num(e(m.importe_cent)), m.ref2]));
    return csv(['Fecha', 'Fecha valor', 'Concepto', 'Importe', 'Saldo', 'Categoría', 'Estado'], l.map(m => [dia(m.fecha), dia(m.fecha_valor), m.concepto, num(e(m.importe_cent)), m.saldo_cent == null ? '' : num(e(m.saldo_cent)), m.categoria, m.estado]));
  }
};

export function registrarGestoria(app) {
  const ver = { preHandler: requiere('banco.ver') };

  app.get('/api/banco/gestoria', ver, async req => {
    const t = req.tenant.id, p = trimestreDe((req.query || {}).t);
    const [fe, fr, co, pa, cu] = await Promise.all([emitidas(t, p), recibidas(t, p), cobros(t, p), pagos(t, p), cuentas(t, p)]);
    const sum = (l, k) => r2(l.reduce((s, x) => s + (Number(x[k]) || 0), 0));
    const vivas = fe.filter(f => !f.anulada);
    const ret = new Map();
    for (const f of fr) if (Number(f.retencion_cent)) { const k = f.proveedor || '—'; ret.set(k, (ret.get(k) || 0) + Number(f.retencion_cent)); }
    const paq = await one(`SELECT g.*, u.nombre AS quien FROM gestoria_paquetes g LEFT JOIN users u ON u.id=g.pedido_por WHERE g.tenant_id=$1 AND g.trimestre=$2 ORDER BY g.pedido_en DESC LIMIT 1`, [t, p.clave]);
    return { ok: true, trimestre: { clave: p.clave, ano: p.ano, tr: p.tr, desde: p.desde, hasta: p.hasta, meses: p.meses, carpeta: p.carpeta },
      emitidas: { n: vivas.length, anuladas: fe.length - vivas.length, base: sum(vivas, 'base'), iva: sum(vivas, 'iva'), total: sum(vivas, 'total') },
      recibidas: { n: fr.length, base: e(sum(fr, 'base_cent')), iva: e(sum(fr, 'iva_cent')), retencion: e(sum(fr, 'retencion_cent')), total: e(sum(fr, 'total_cent')) },
      retenciones: [...ret].map(([proveedor, c]) => ({ proveedor, importe: e(c) })).sort((a, b) => b.importe - a.importe),
      cobros: { n: co.length, total: e(sum(co, 'importe_cent')), pendientes: co.filter(r => !r.pagado && !r.por).length },
      pagos: { n: pa.length, total: e(sum(pa, 'importe_cent')), pendientes: pa.filter(g => !g.pagado && !g.por).length },
      cuentas: cu.map(c => ({ id: c.id, iban: c.iban, nombre: c.nombre, tipo: c.tipo, movimientos: c.movimientos, primero: dia(c.primero), ultimo: dia(c.ultimo) })),
      paquete: paq ? { estado: paq.estado, pedido: paq.pedido_en, hecho: paq.hecho_en, quien: paq.quien || '', carpeta: paq.carpeta, resultado: paq.resultado } : null };
  });

  app.get('/api/banco/gestoria/listado/:tipo', ver, async (req, reply) => {
    const f = LISTADOS[req.params.tipo];
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
    const p = trimestreDe((req.query || {}).t);
    const nombre = `${req.params.tipo}${req.query.cuenta ? '-' + Number(req.query.cuenta) : ''}_${p.ano}T${p.tr}.csv`;
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${nombre}"`).send(await f(req.tenant.id, p, req.query.cuenta));
  });

  // Marcar una cuenta como tarjeta (sus extractos van aparte en el paquete)
  app.post('/api/banco/cuentas/:id', { preHandler: requiere('banco.conciliar') }, async (req, reply) => {
    const b = req.body || {};
    const r = await one(`UPDATE banco_cuentas SET tipo=COALESCE($3, tipo), nombre=COALESCE($4, nombre) WHERE tenant_id=$1 AND id=$2 RETURNING id`,
      [req.tenant.id, Number(req.params.id), ['cuenta', 'tarjeta'].includes(b.tipo) ? b.tipo : null, typeof b.nombre === 'string' ? b.nombre.trim().slice(0, 60) : null]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    return { ok: true };
  });

  // Preparar la carpeta del trimestre en OneDrive (n8n copia los PDF y guarda los listados)
  app.post('/api/banco/gestoria/carpeta', ver, async (req, reply) => {
    const t = req.tenant.id, p = trimestreDe((req.body || {}).t);
    const c = (req.tenant.config || {}).n8n || {};
    if (!c.url) return reply.code(400).send({ ok: false, error: 'La integración con n8n no está configurada' });
    const fe = (await emitidas(t, p)).filter(f => !f.anulada);
    const cu = await cuentas(t, p);
    // La gestoría (18/11/2026) quiere: PDF de proveedores y los Excel de facturas de clientes y proveedores, cobros, pagos, banco y tarjetas (no los PDF de clientes ni la caja)
    const listados = [['Facturas emitidas', 'facturas_emitidas'], ['Facturas recibidas', 'facturas_recibidas'], ['Cobros', 'cobros'], ['Pagos', 'pagos']];
    const archivos = [];
    for (const [nom, k] of listados) archivos.push({ nombre: `${nom} ${p.ano} T${p.tr}.csv`, base64: Buffer.from(await LISTADOS[k](t, p)).toString('base64') });
    for (const x of cu.filter(x => x.movimientos)) archivos.push({ nombre: `Extracto ${x.tipo === 'tarjeta' ? 'tarjeta' : 'cuenta'} ${x.nombre || x.iban.slice(-4)} ${p.ano} T${p.tr}.csv`, base64: Buffer.from(await LISTADOS.extracto(t, p, x.id)).toString('base64') });
    // PDF de las facturas de proveedor registradas en la app (01/12/2026): están en COMPRAS/FACTURAS PROVEEDOR/<año>/<proveedor>/
    const idsApp = (await recibidas(t, p)).filter(f => Number(f.id) < 0).map(f => -Number(f.id));
    const proveedoresApp = idsApp.length ? (await all(`SELECT ruta_onedrive FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id = ANY($2) AND ruta_onedrive <> ''`, [t, idsApp]))
      .map(r => '01_TALLERES REYMAN/' + r.ruta_onedrive) : [];
    const g = await one(`INSERT INTO gestoria_paquetes(tenant_id, trimestre, carpeta, pedido_por) VALUES ($1,$2,$3,$4) RETURNING id`, [t, p.clave, p.carpeta, req.user.id]);
    try {
      const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-gestoria'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
        body: JSON.stringify({ paquete: g.id, taller: req.tenant.slug, ano: p.ano, trimestre: p.tr, carpeta: p.carpeta, meses: p.meses,
          clientes: [], listados: archivos, proveedoresApp }),
        signal: AbortSignal.timeout(30000)
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || 'n8n respondió ' + r.status);
    } catch (err) {
      await q(`UPDATE gestoria_paquetes SET estado='error', resultado=$2, hecho_en=now() WHERE id=$1`, [g.id, JSON.stringify({ error: String(err.message || err) })]);
      return reply.code(502).send({ ok: false, error: 'No se pudo pedir a n8n: ' + (err.message || err) });
    }
    await auditar(t, req.user.id, 'gestoria_paquete', { trimestre: p.clave });
    return { ok: true, id: g.id, listados: archivos.length };
  });

  // n8n avisa al terminar: {paquete, copiados:{clientes, proveedores, listados}, faltan:[nombres], carpetaUrl}
  app.post('/api/ingest/gestoria', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body || {};
    const r = await one(`UPDATE gestoria_paquetes SET estado=$3, resultado=$4, hecho_en=now() WHERE tenant_id=$1 AND id=$2 RETURNING id`,
      [req.tenant.id, Number(b.paquete), b.error ? 'error' : 'hecho', JSON.stringify({ copiados: b.copiados || {}, faltan: (Array.isArray(b.faltan) ? b.faltan : []).slice(0, 500), carpetaUrl: /^https:\/\//.test(String(b.carpetaUrl || '')) ? b.carpetaUrl : '', error: String(b.error || b.aviso || '').slice(0, 300) })]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe ese paquete' });
    return { ok: true };
  });
}
