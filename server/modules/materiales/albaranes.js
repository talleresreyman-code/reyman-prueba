// Albaranes de venta de la app (30/11/2026, migración 106): presupuesto › albarán › factura en una sola pantalla, como GemiCar.
// · Varios por OT. Nacen de uno o varios presupuestos (solo las líneas aceptadas) o vacíos, y se completan en la misma rejilla.
// · Se corrigen mientras están «abierto». Al emitir su factura en producción quedan «facturado» y ya no se tocan.
// · Nada se borra: se anulan con motivo.
// Permisos: materiales.ver (ver), materiales.gestionar (hacer, cambiar y anular).
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { limpiarLineas, totales } from './presupuestos.js';
import { calcular as calcularFactura } from '../facturacion/emision.js';

// Limpia línea a línea y conserva de qué presupuesto viene cada una (pre)
const conPre = ls => ls.map(l => { const x = limpiarLineas([l])[0]; return x ? (/^\d+$/.test(String(l.pre || '')) ? Object.assign(x, { pre: Number(l.pre) }) : x) : null; }).filter(Boolean);
const cent = v => Math.round((Number(v) || 0) * 100);
export const numeroAlbaran = a => 'ALB ' + a.numero;
const refDeOT = o => o ? (o.origen === 'app' ? String(900000000 + Number(o.id)) : String(o.origen_id || '')) : '';

function salida(a) {
  const tt = totales(a.lineas || []);
  const dg = Number(a.dto_general) || 0;
  return { id: Number(a.id), numero: a.numero, numeroTxt: numeroAlbaran(a), otRef: a.ot_ref, ot: a.ot_num, matricula: a.matricula, vehiculo: a.vehiculo, km: a.km,
    cliente: a.cliente || {}, presupuestos: a.presupuestos || [], lineas: a.lineas || [], dtoGeneral: dg, notas: a.notas, estado: a.estado,
    totales: conDtoGeneral(tt, a.lineas || [], dg), factura: a.factura_id ? { id: Number(a.factura_id), numero: a.factura_numero, en: a.facturado_en } : null,
    creadoPor: a.quien || '', creado: a.creado_en, modificado: a.modificado_en, anulado: a.anulado_en ? { en: a.anulado_en, motivo: a.anulado_motivo } : null };
}
// El descuento general, con el mismo cálculo que la factura (calcular de facturación: sobre la base de cada tipo de IVA,
// no línea a línea), para que el albarán y su factura den los mismos céntimos (05/12/2026)
export function conDtoGeneral(tt, lineas, dg) {
  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
  try {
    const c = calcularFactura(lineas.map(l => ({ cantidad: String(l.uds), precio: String(l.precio), dto_pct: String(l.dto || 0), iva_pct: l.iva == null ? 21 : l.iva })), dg || 0);
    const bruto = c.lineas.reduce((x, l) => x + l.importe_cent, 0);
    return Object.assign({}, tt, dg ? { dtoGeneral: (bruto - c.base_cent) / 100 } : {}, { base: c.base_cent / 100, iva: c.cuota_cent / 100, total: c.total_cent / 100 });
  } catch {   // algún dato que la factura no admite (IVA raro…): como antes, línea a línea
    if (!dg) return tt;
    const f = 1 - dg / 100;
    let base = 0, iva = 0;
    for (const l of lineas) { const imp = r2(r2(l.uds * l.precio * (1 - l.dto / 100)) * f); base += imp; iva += imp * l.iva / 100; }
    return Object.assign({}, tt, { dtoGeneral: r2(tt.base - base), base: r2(base), iva: r2(iva), total: r2(base + r2(iva)) });
  }
}

// 04/12/2026: km del albarán si no se dan: los más altos entre los presupuestos que lleva, la recepción del coche y la OT
// (la de la app o la de GemiCar); si no hay ninguno, el último conocido del coche no se usa (podría ser de otra visita)
async function kmDeOT(t, ref, presIds) {
  const ks = [];
  if (presIds.length) ks.push(...(await all('SELECT km FROM presupuestos_rapidos WHERE tenant_id=$1 AND id = ANY($2::int[])', [t, presIds])).map(r => r.km));
  ks.push(...(await all('SELECT km FROM ot_recepciones WHERE tenant_id=$1 AND ot_ref=$2 AND anulada_en IS NULL', [t, String(ref)]).catch(() => [])).map(r => r.km));
  if (/^\d+$/.test(String(ref)) && Number(ref) >= 900000000) { const o = await one("SELECT km FROM ots WHERE tenant_id=$1 AND id=$2", [t, Number(ref) - 900000000]); if (o) ks.push(o.km); }
  else {
    const { dataset } = await import('../taller/routes.js');
    const o = (((await dataset(t, 'ots_abiertas').catch(() => null)) || {}).filas || []).find(x => String(x.idOT) === String(ref));
    if (o) ks.push(o.Km, o.KmEntrada);
  }
  const v = ks.map(Number).filter(n => Number.isFinite(n) && n > 1);
  return v.length ? Math.max(...v) : null;
}

// Cliente, coche y número de OT de una referencia de OT (la misma propuesta que usa Facturación)
async function datosDeOT(tenant, ref) {
  const { propuestaDeOT } = await import('../facturacion/emision.js');
  const p = await propuestaDeOT(tenant, ref).catch(() => null);
  if (!p) return null;
  const v = p.vehiculo || {}, c = p.cliente || {};
  return { otNum: p.otNum || '', matricula: v.matricula || '', vehiculo: [v.marca, v.modelo].filter(Boolean).join(' '),
    cliente: { nif: c.nif || '', nombre: c.nombre || '', direccion: c.direccion || '', poblacion: c.poblacion || '', cp: c.cp || '', provincia: c.provincia || '', telefono: c.telefono || '', email: c.email || '', codigo: c.codigo || '' } };
}

async function siguienteNumero(c, tenant) {
  const sig = Number(((tenant.config || {}).numeracion || {}).albSiguiente) || 0;
  const r = await c.query('SELECT COALESCE(max(numero),0)+1 AS n FROM albaranes_venta WHERE tenant_id=$1', [tenant.id]);
  return Math.max(Number(r.rows[0].n) || 1, sig);
}

export function registrarAlbaranes(app) {
  const ver = { preHandler: requiere('materiales.ver') };
  const gest = { preHandler: requiere('materiales.gestionar') };
  const SEL = 'SELECT a.*, u.nombre AS quien FROM albaranes_venta a LEFT JOIN users u ON u.id=a.creado_por';

  // Los de una OT (?ot=<ref>) o los últimos
  app.get('/api/albaranes', ver, async req => {
    const t = req.tenant.id, ref = String((req.query || {}).ot || '').trim();
    if ((req.query || {}).abiertos) return { ok: true, albaranes: (await all(SEL + " WHERE a.tenant_id=$1 AND a.estado='abierto' ORDER BY a.cliente->>'nombre', a.numero LIMIT 300", [t])).map(salida) };
    const r = ref ? await all(SEL + ' WHERE a.tenant_id=$1 AND a.ot_ref=$2 ORDER BY a.creado_en', [t, ref])
      : await all(SEL + ' WHERE a.tenant_id=$1 ORDER BY a.creado_en DESC LIMIT 100', [t]);
    return { ok: true, albaranes: r.map(salida) };
  });
  app.get('/api/albaranes/:id(^\\d+$)', ver, async (req, reply) => {
    const a = await one(SEL + ' WHERE a.tenant_id=$1 AND a.id=$2', [req.tenant.id, req.params.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    // los abiertos que se hicieron sin km los cogen al abrirlos (04/12/2026)
    if (a.estado === 'abierto' && a.km == null && a.ot_ref) {
      const km = await kmDeOT(req.tenant.id, a.ot_ref, (a.presupuestos || []).map(x => Number(x.id)).filter(Boolean)).catch(() => null);
      if (km) { await q("UPDATE albaranes_venta SET km=$3 WHERE tenant_id=$1 AND id=$2 AND km IS NULL AND estado='abierto'", [req.tenant.id, a.id, km]); a.km = km; }
    }
    return { ok: true, albaran: salida(a) };
  });

  // Nuevo: de la OT (ot) y, si se dan, de unos presupuestos (presupuestos: [id]); solo sus líneas aceptadas
  app.post('/api/albaranes', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {}, ref = String(b.ot || '').trim();
    if (!ref) return reply.code(400).send({ ok: false, error: 'Falta la OT del albarán' });
    const d = await datosDeOT(req.tenant, ref);
    if (!d) return reply.code(404).send({ ok: false, error: 'No encuentro la OT ' + ref });
    const ids = (Array.isArray(b.presupuestos) ? b.presupuestos : []).map(Number).filter(n => n > 0).slice(0, 20);
    const lineas = [], usados = [];
    for (const id of ids) {
      const p = await one("SELECT p.*, o.origen, o.origen_id, o.id AS oid FROM presupuestos_rapidos p LEFT JOIN ots o ON o.id=p.ot_id WHERE p.tenant_id=$1 AND p.id=$2 AND p.estado <> 'anulado'", [t, id]);
      if (!p) return reply.code(404).send({ ok: false, error: 'No existe el presupuesto ' + id });
      if (p.oid && refDeOT({ id: p.oid, origen: p.origen, origen_id: p.origen_id }) !== ref) return reply.code(400).send({ ok: false, error: 'El presupuesto PRE ' + p.numero + ' es de otra OT' });
      if (p.respuesta === 'rechazado') return reply.code(400).send({ ok: false, error: 'El presupuesto PRE ' + p.numero + ' no está aceptado por el cliente' });
      const fuera = new Set(((p.respuesta_evidencia || {}).no_aceptadas || []).map(String));
      for (const l of p.lineas || []) if (!fuera.has(String(l.uid)) && !(l.auto && fuera.has(String(l.uid)))) lineas.push(Object.assign({}, l, { pre: Number(p.id) }));
      usados.push({ id: Number(p.id), numero: p.numero });
    }
    const ls = conPre(lineas);
    const tt = conDtoGeneral(totales(ls), ls, 0);   // base y total con el cálculo de la factura
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock($1, 106)', [t]);
      const n = await siguienteNumero(c, req.tenant);
      const km = /^\d+$/.test(String(b.km || '')) ? Number(b.km) : await kmDeOT(t, ref, usados.map(u => u.id));
      const r = await c.query(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, ot_num, matricula, vehiculo, km, cliente, presupuestos, lineas, base_cent, total_cent, creado_por)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [t, n, ref, d.otNum, d.matricula, d.vehiculo, km, d.cliente, JSON.stringify(usados), JSON.stringify(ls), cent(tt.base), cent(tt.total), req.user.id]);
      await c.query('COMMIT');
      await auditar(t, req.user.id, 'albaran_venta_crear', { id: Number(r.rows[0].id), numero: n, ot: d.otNum, presupuestos: usados, total: tt.total });
      return { ok: true, id: Number(r.rows[0].id), numero: n };
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  });

  // Cambiar líneas, notas, km, descuento general o el cliente (solo abierto)
  app.put('/api/albaranes/:id(^\\d+$)', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const a = await one('SELECT * FROM albaranes_venta WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    if (a.estado !== 'abierto') return reply.code(409).send({ ok: false, error: a.estado === 'facturado' ? 'Este albarán ya está facturado (' + a.factura_numero + '): no se puede cambiar. Si hace falta, se corrige con una factura rectificativa.' : 'Este albarán está anulado' });
    const prev = Array.isArray(a.lineas) ? a.lineas : [];
    const ls = 'lineas' in b ? conPre(Array.isArray(b.lineas) ? b.lineas.slice(0, 200) : []) : prev;
    const dg = 'dtoGeneral' in b ? Math.min(100, Math.max(0, Math.round((parseFloat(String(b.dtoGeneral).replace(',', '.')) || 0) * 100) / 100)) : Number(a.dto_general) || 0;
    const tt = conDtoGeneral(totales(ls), ls, dg);
    const cl = b.cliente && typeof b.cliente === 'object' ? Object.fromEntries(['nif', 'nombre', 'direccion', 'poblacion', 'cp', 'provincia', 'telefono', 'email', 'codigo'].map(k => [k, String(b.cliente[k] == null ? (a.cliente || {})[k] || '' : b.cliente[k]).trim().slice(0, 200)])) : a.cliente;
    const km = 'km' in b ? (/^\d+$/.test(String(b.km || '')) ? Number(b.km) : null) : a.km;
    await q(`UPDATE albaranes_venta SET lineas=$3, dto_general=$4, base_cent=$5, total_cent=$6, notas=$7, km=$8, cliente=$9, modificado_en=now() WHERE tenant_id=$1 AND id=$2 AND estado='abierto'`,
      [t, a.id, JSON.stringify(ls), dg, cent(tt.base), cent(tt.total), 'notas' in b ? String(b.notas || '').slice(0, 2000) : a.notas, km, cl]);
    await auditar(t, req.user.id, 'albaran_venta_cambiar', { id: Number(a.id), numero: a.numero, lineas: ls.length, total: tt.total });
    return { ok: true };
  });

  // Pasar un albarán abierto a otro cliente y/o otra matrícula (01/12/2026: para facturárselo a otro). El cliente se coge de la
  // ficha (con su nº de cliente); la matrícula, con la marca y el modelo de la ficha del coche si existe. Facturado: no (rectificativa).
  app.post('/api/albaranes/:id(^\\d+$)/reasignar', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const a = await one('SELECT * FROM albaranes_venta WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    if (a.estado !== 'abierto') return reply.code(409).send({ ok: false, error: a.estado === 'facturado' ? 'Ya está facturado (' + a.factura_numero + '): para cambiar el cliente hay que hacer una factura rectificativa' : 'Este albarán está anulado' });
    let cliente = a.cliente || {}, matricula = a.matricula, vehiculo = a.vehiculo;
    if (b.cliente_id) {
      const c = await one('SELECT * FROM clientes WHERE tenant_id=$1 AND id=$2 AND fusionado_en IS NULL AND baja_en IS NULL', [t, Number(b.cliente_id)]);
      if (!c) return reply.code(404).send({ ok: false, error: 'No encuentro ese cliente' });
      cliente = { nif: c.nif || '', nombre: c.nombre || '', direccion: c.direccion || '', poblacion: c.poblacion || '', cp: c.cp || '', provincia: c.provincia || '', telefono: c.movil || c.telefono || '', email: c.email || '', codigo: c.codigo || '' };
    }
    if (b.matricula != null && String(b.matricula).trim()) {
      const { normMatricula } = await import('../taller/importador.js');
      matricula = normMatricula(b.matricula).matricula;
      if (!matricula || matricula.length < 4) return reply.code(400).send({ ok: false, error: 'Matrícula no válida' });
      const v = await one('SELECT v.modelo, m.nombre AS marca FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.matricula=$2 AND v.fusionado_en IS NULL ORDER BY v.id DESC LIMIT 1', [t, matricula]).catch(() => null);
      vehiculo = v ? [v.marca, v.modelo].filter(Boolean).join(' ') : String(b.vehiculo || '').trim().toUpperCase().slice(0, 80);
    }
    await q('UPDATE albaranes_venta SET cliente=$3, matricula=$4, vehiculo=$5, modificado_en=now() WHERE tenant_id=$1 AND id=$2 AND estado=\'abierto\'', [t, a.id, cliente, matricula, vehiculo]);
    await auditar(t, req.user.id, 'albaran_venta_reasignar', { id: Number(a.id), numero: a.numero,
      cliente: { antes: (a.cliente || {}).nombre || '', ahora: cliente.nombre || '' }, matricula: { antes: a.matricula, ahora: matricula } });
    return { ok: true, cliente, matricula, vehiculo };
  });

  // 04/12/2026 (José): unir varios albaranes abiertos y/o presupuestos en UN albarán nuevo, para hacer una sola factura.
  // Del mismo cliente. Los albaranes unidos quedan anulados («Unido en ALB n»); de los presupuestos, solo las líneas aceptadas.
  app.post('/api/albaranes/unir', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const aIds = [...new Set((Array.isArray(b.albaranes) ? b.albaranes : []).map(Number).filter(n => n > 0))].slice(0, 30);
    const pIds = [...new Set((Array.isArray(b.presupuestos) ? b.presupuestos : []).map(Number).filter(n => n > 0))].slice(0, 30);
    if (aIds.length + pIds.length < 2) return reply.code(400).send({ ok: false, error: 'Marca al menos dos (albaranes o presupuestos) para unirlos' });
    const albs = aIds.length ? await all('SELECT * FROM albaranes_venta WHERE tenant_id=$1 AND id = ANY($2::bigint[]) ORDER BY numero', [t, aIds]) : [];
    if (albs.length !== aIds.length) return reply.code(404).send({ ok: false, error: 'Alguno de los albaranes no existe' });
    const mal = albs.find(a => a.estado !== 'abierto');
    if (mal) return reply.code(409).send({ ok: false, error: 'El ' + numeroAlbaran(mal) + (mal.estado === 'facturado' ? ' ya está facturado (' + mal.factura_numero + ')' : ' está anulado') + ': no se puede unir' });
    const dgs = [...new Set(albs.map(a => Number(a.dto_general) || 0))];
    if (dgs.length > 1) return reply.code(400).send({ ok: false, error: 'Los albaranes tienen distinto descuento general: ponlo igual en todos antes de unirlos' });
    // presupuestos: los de la OT de cada uno, no rechazados, solo las líneas aceptadas
    const pres = [];
    for (const id of pIds) {
      const p = await one("SELECT p.*, o.origen, o.origen_id, o.id AS oid FROM presupuestos_rapidos p LEFT JOIN ots o ON o.id=p.ot_id WHERE p.tenant_id=$1 AND p.id=$2 AND p.estado <> 'anulado'", [t, id]);
      if (!p) return reply.code(404).send({ ok: false, error: 'No existe el presupuesto ' + id });
      if (p.respuesta === 'rechazado') return reply.code(400).send({ ok: false, error: 'El presupuesto PRE ' + p.numero + ' no está aceptado por el cliente' });
      pres.push(Object.assign(p, { ref: p.oid ? refDeOT({ id: p.oid, origen: p.origen, origen_id: p.origen_id }) : '' }));
    }
    // OT y cliente del albarán nuevo: la OT indicada, o la del primer albarán, o la del primer presupuesto
    const ref = String(b.ot || (albs[0] && albs[0].ot_ref) || (pres[0] && pres[0].ref) || '').trim();
    if (!ref) return reply.code(400).send({ ok: false, error: 'No sé de qué OT es el albarán nuevo' });
    const d = await datosDeOT(req.tenant, ref);
    const base = albs.find(a => a.ot_ref === ref) || albs[0];
    const cliente = base ? base.cliente || {} : (d ? d.cliente : {});
    const clave = c => { c = c || {}; return String(c.nif || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || String(c.codigo || '') || String(c.nombre || '').toUpperCase().trim(); };
    const kc = clave(cliente);
    const ajenos = [];
    for (const a of albs) if (clave(a.cliente) !== kc) ajenos.push(numeroAlbaran(a) + ' (' + ((a.cliente || {}).nombre || 'sin cliente') + ')');
    for (const p of pres) if (p.ref && p.ref !== ref) { const dp = await datosDeOT(req.tenant, p.ref); if (dp && clave(dp.cliente) !== kc) ajenos.push('PRE ' + p.numero + ' (' + (dp.cliente.nombre || 'sin cliente') + ')'); }
    if (ajenos.length) return reply.code(400).send({ ok: false, error: 'Solo se unen los del mismo cliente (' + (cliente.nombre || 'sin cliente') + '). No es suyo: ' + ajenos.join(', ') });
    const lineas = [], usados = [];
    for (const a of albs) { for (const l of a.lineas || []) lineas.push(Object.assign({}, l)); for (const u of a.presupuestos || []) if (!usados.some(x => x.id === u.id)) usados.push(u); }
    for (const p of pres) {
      const fuera = new Set(((p.respuesta_evidencia || {}).no_aceptadas || []).map(String));
      for (const l of p.lineas || []) if (!fuera.has(String(l.uid))) lineas.push(Object.assign({}, l, { pre: Number(p.id) }));
      if (!usados.some(x => x.id === Number(p.id))) usados.push({ id: Number(p.id), numero: p.numero });
    }
    const ls = conPre(lineas).slice(0, 300);
    const dg = dgs[0] || 0;
    const tt = conDtoGeneral(totales(ls), ls, dg);
    const otrasOT = [...new Set(albs.filter(a => a.ot_ref !== ref && a.ot_num).map(a => a.ot_num).concat(pres.filter(p => p.ref && p.ref !== ref).map(p => p.ref)))];
    const notas = ['Une: ' + albs.map(numeroAlbaran).concat(pres.map(p => 'PRE ' + p.numero)).join(', ') + (otrasOT.length ? ' · también OT ' + otrasOT.join(', ') : '')]
      .concat(albs.map(a => String(a.notas || '').trim()).filter(Boolean)).join('\n').slice(0, 2000);
    const kms = albs.map(a => Number(a.km)).filter(n => n > 1);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock($1, 106)', [t]);
      const n = await siguienteNumero(c, req.tenant);
      const km = kms.length ? Math.max(...kms) : await kmDeOT(t, ref, usados.map(u => u.id)).catch(() => null);
      const r = await c.query(`INSERT INTO albaranes_venta(tenant_id, numero, ot_ref, ot_num, matricula, vehiculo, km, cliente, presupuestos, lineas, dto_general, base_cent, total_cent, notas, creado_por)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [t, n, ref, (base && base.ot_ref === ref ? base.ot_num : '') || (d && d.otNum) || '', (base && base.matricula) || (d && d.matricula) || '', (base && base.vehiculo) || (d && d.vehiculo) || '',
          km, cliente, JSON.stringify(usados), JSON.stringify(ls), dg, cent(tt.base), cent(tt.total), notas, req.user.id]);
      if (albs.length) {
        const u = await c.query(`UPDATE albaranes_venta SET estado='anulado', anulado_en=now(), anulado_motivo=$3, modificado_en=now() WHERE tenant_id=$1 AND id = ANY($2::bigint[]) AND estado='abierto'`,
          [t, albs.map(a => a.id), 'Unido en ALB ' + n]);
        if (u.rowCount !== albs.length) throw Object.assign(new Error('Alguno de los albaranes ha cambiado mientras tanto: vuelve a intentarlo'), { code: 409 });
      }
      await c.query('COMMIT');
      await auditar(t, req.user.id, 'albaran_venta_unir', { id: Number(r.rows[0].id), numero: n, albaranes: albs.map(a => a.numero), presupuestos: pres.map(p => p.numero), total: tt.total });
      return { ok: true, id: Number(r.rows[0].id), numero: n, total: tt.total };
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      if (e.code === 409) return reply.code(409).send({ ok: false, error: e.message });
      throw e;
    } finally { c.release(); }
  });

  app.post('/api/albaranes/:id(^\\d+$)/anular', gest, async (req, reply) => {
    const t = req.tenant.id, motivo = String((req.body || {}).motivo || '').trim().slice(0, 300);
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Pon el motivo de la anulación' });
    const r = await one(`UPDATE albaranes_venta SET estado='anulado', anulado_en=now(), anulado_motivo=$3, modificado_en=now() WHERE tenant_id=$1 AND id=$2 AND estado='abierto' RETURNING numero`, [t, req.params.id, motivo]);
    if (!r) return reply.code(409).send({ ok: false, error: 'Solo se puede anular un albarán abierto (no facturado)' });
    await auditar(t, req.user.id, 'albaran_venta_anular', { id: Number(req.params.id), numero: r.numero, motivo });
    return { ok: true };
  });
}

// Facturación: líneas y cliente de unos albaranes (abiertos, de la app) para el borrador de factura
export async function albaranesParaFactura(t, ids) {
  const rs = await all("SELECT * FROM albaranes_venta WHERE tenant_id=$1 AND id = ANY($2::bigint[]) ORDER BY numero", [t, ids.map(Number)]);
  if (rs.length !== new Set(ids.map(Number)).size) throw Object.assign(new Error('Alguno de los albaranes no existe'), { code: 404 });
  const mal = rs.find(a => a.estado !== 'abierto');
  if (mal) throw Object.assign(new Error('El albarán ' + numeroAlbaran(mal) + (mal.estado === 'facturado' ? ' ya está facturado (' + mal.factura_numero + ')' : ' está anulado')), { code: 409 });
  return rs;
}
// Al emitir la factura en producción, sus albaranes quedan facturados; si la factura se anula, vuelven a abiertos
// Con c, dentro de la transacción de quien llama. Devuelve cuántos albaranes ha marcado.
export async function marcarAlbaranesFacturados(t, ids, factura, c = null) {
  if (!ids || !ids.length) return 0;
  const r = await (c || { query: q }).query("UPDATE albaranes_venta SET estado='facturado', factura_id=$3, factura_numero=$4, facturado_en=now(), modificado_en=now() WHERE tenant_id=$1 AND id = ANY($2::bigint[]) AND estado='abierto'",
    [t, ids.map(Number), factura.id, factura.numero]);
  return r.rowCount;
}
export async function reabrirAlbaranesDeFactura(t, facturaId) {
  await q("UPDATE albaranes_venta SET estado='abierto', factura_id=NULL, factura_numero='', facturado_en=NULL, modificado_en=now() WHERE tenant_id=$1 AND factura_id=$2 AND estado='facturado'", [t, facturaId]);
}
