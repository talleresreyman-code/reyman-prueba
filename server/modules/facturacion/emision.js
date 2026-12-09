// Facturación · borradores, emisión (número sin huecos), envío a Hacienda por el proveedor, cola de reintentos con incidencia,
// consulta de respaldo, webhook, XML propios, rectificativas, anulación, subsanación y cobros.
// Regla de Verifacti (20/11/2026): no se expide la factura sin registro. Si la API no responde, la app da un JUSTIFICANTE
// PROVISIONAL (no es factura), deja el envío en cola y lo reenvía con incidencia = S cuando vuelve el servicio.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { all, one, q } from '../../db.js';
import { config } from '../../config.js';
import { aEscala, divR, euros, textoDec, DEC } from '../taller/albaran-calculo.js';
import { reglaNif } from '../taller/importador.js';
import { fac, log, emisorDe, emisorCopia, asegurarSeries, numeroDe, anioMadrid, hoyMadrid, descifrar, estable } from './base.js';
import { crearVerifacti, payloadAlta, payloadAnulacion } from './proveedores/verifacti.js';

export const BACKOFF_MIN = [1, 5, 15, 60, 180, 360];       // espera creciente entre reintentos
export const configFacturacion = tenant => Object.assign({ limiteSimplificada: 400, avisoFallos: 3, produccion: [] }, ((tenant && tenant.config) || {}).facturacion || {});
const r2 = v => Math.round(v * 100) / 100;
const asciiUp = s => String(s || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const TIPOS_LINEA = ['material', 'mano_obra', 'libre', 'suplido'];
const SERIE_DE = t => t === 'F2' ? 'simplificada' : /^R/.test(t) ? 'rectificativa' : 'ordinaria';

// ---------- Cálculo (igual que GemiCar por tipo de IVA: líneas redondeadas, descuento general, IVA sobre la base) ----------
export function calcular(lineas, dtoGlobal = 0) {
  const dg = aEscala(dtoGlobal || 0, DEC.dto);
  if (dg == null || dg < 0n || dg > 10000n) throw Object.assign(new Error('Descuento general no válido'), { code: 400 });
  const out = [], grupos = new Map();
  lineas.forEach((l, i) => {
    const u = aEscala(l.cantidad, DEC.unidades), p = aEscala(l.precio, DEC.precio), d = aEscala(l.dto_pct || 0, DEC.dto);
    if (u == null || p == null || d == null) throw Object.assign(new Error('Línea ' + (i + 1) + ': número no válido (cantidad hasta 3 decimales, precio hasta 4, dto hasta 2)'), { code: 400 });
    if (d < 0n || d > 10000n) throw Object.assign(new Error('Línea ' + (i + 1) + ': descuento no válido'), { code: 400 });
    const bruto = divR(u * p, 10n ** 5n), base = bruto - divR(bruto * d, 10n ** 4n);
    const iva = Number(l.iva_pct == null || l.iva_pct === '' ? 21 : l.iva_pct);
    if (![0, 4, 5, 10, 21].includes(iva)) throw Object.assign(new Error('Línea ' + (i + 1) + ': tipo de IVA no válido'), { code: 400 });
    out.push(Object.assign({}, l, { importe_cent: Number(base), iva_pct: iva }));
    const k = iva + '|' + (l.exencion || '');
    grupos.set(k, (grupos.get(k) || 0n) + base);
  });
  const desglose = [...grupos.entries()].map(([k, tb]) => {
    const [iva, exencion] = k.split('|');
    const base = tb - divR(tb * dg, 10n ** 4n);
    const cuota = exencion ? 0n : divR(base * BigInt(Math.round(Number(iva) * 100)), 10000n);
    return { iva_pct: Number(iva), base_cent: Number(base), cuota_cent: Number(cuota), calificacion: exencion ? '' : 'S1', exencion: exencion || '' };
  }).sort((a, b) => b.iva_pct - a.iva_pct);
  const base = desglose.reduce((s, d) => s + d.base_cent, 0), cuota = desglose.reduce((s, d) => s + d.cuota_cent, 0);
  return { lineas: out, desglose, base_cent: base, cuota_cent: cuota, total_cent: base + cuota };
}

// Datos del cliente para la factura (copia fija)
export function receptorDe(c = {}) {
  const n = reglaNif(c.nif || c.id || '');
  const id = n.nif || '';
  return { tipo: id ? (n.tipo === 'nie' ? 'nie' : n.tipo === 'otro' ? 'otro_id' : 'nif') : 'sin_id', id, id_valido: id ? n.estado === 'ok' : false,
    nombre: String(c.nombre || '').trim().slice(0, 120), direccion: String(c.direccion || '').slice(0, 150), cp: String(c.cp || '').slice(0, 10),
    municipio: String(c.poblacion || c.municipio || '').slice(0, 80), provincia: String(c.provincia || '').slice(0, 60), pais: c.pais || 'ES',
    email: String(c.email || '').slice(0, 120), telefono: String(c.telefono || '').slice(0, 30), codigo: String(c.codigo || '').slice(0, 20) };
}

function limpiarLineas(ls) {
  return (Array.isArray(ls) ? ls : []).slice(0, 300).map(l => ({
    tipo: TIPOS_LINEA.includes(l.tipo) ? l.tipo : l.tipo === 'MO' || l.tipo === 'mo' ? 'mano_obra' : 'material',
    referencia: asciiUp(l.referencia || l.codigo || l.ref || '').slice(0, 40), descripcion: asciiUp(l.descripcion || l.desc || '').slice(0, 200),
    cantidad: textoDec(String(l.cantidad ?? l.unidades ?? l.uds ?? 1).replace(',', '.'), 3) ?? String(l.cantidad), precio: textoDec(String(l.precio ?? 0).replace(',', '.'), 4) ?? String(l.precio),
    dto_pct: textoDec(String(l.dto_pct ?? l.dto ?? 0).replace(',', '.'), 2) ?? String(l.dto_pct), iva_pct: Number(l.iva_pct ?? l.iva ?? 21), exencion: String(l.exencion || '').slice(0, 2)
  })).filter(l => l.descripcion || l.referencia);
}

// ---------- Una OT se factura en un solo sitio (app o GemiCar) ----------
// Devuelve los motivos por los que las OT ya parecen facturadas: factura viva de la app (F1/F2 no anulada, en ese entorno),
// albarán hecho en GemiCar (líneas «alb:» del importador) o albarán mandado desde la app a GemiCar.
// soloSinAlbaran: al facturar albaranes de la app solo cuentan las facturas hechas desde la OT (las de otros albaranes
// de la misma OT son legítimas: ya los marca como facturados la emisión)
export async function yaFacturadas(tenant, refs, entorno, { soloSinAlbaran = false } = {}) {
  const t = tenant.id, rs = [...new Set((refs || []).map(String).filter(Boolean))];
  if (!rs.length) return [];
  const motivos = [];
  const apps = await fac(t, async c => c.q(`SELECT f.numero, f.origen FROM fac_facturas f
    WHERE f.tenant_id=$1 AND f.entorno=$2 AND f.tipo_factura IN ('F1','F2')
      AND (f.origen->>'ot_ref' = ANY($3) OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(f.origen->'ots','[]'::jsonb)) x WHERE x->>'ot_ref' = ANY($3)))
      AND (NOT $4::boolean OR jsonb_array_length(coalesce(f.origen->'albaranes','[]'::jsonb)) = 0)
      AND NOT EXISTS (SELECT 1 FROM fac_estado_actual a WHERE a.factura_id=f.id AND a.operacion='anulacion' AND a.estado IN ('aceptado','aceptado_errores'))`, [t, entorno, rs, soloSinAlbaran]));
  for (const f of apps) motivos.push('la factura ' + f.numero + ' de la app (OT ' + ((f.origen || {}).ot_num || '') + ')');
  for (const ref of rs) {
    if (Number(ref) >= 900000000) continue;
    const o = await one(`SELECT id, numero FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2`, [t, ref]);
    const n = o ? Number((await one(`SELECT count(*)::int AS n FROM ot_lineas WHERE tenant_id=$1 AND ot_id=$2 AND origen='gemicar' AND origen_id LIKE 'alb:%' AND baja_en IS NULL`, [t, o.id])).n) : 0;
    const g = await one(`SELECT ot_num FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 AND estado IN ('hecho','pendiente','bloqueada') LIMIT 1`, [t, ref]);
    if (n || g) motivos.push('un albarán en GemiCar de la OT ' + ((g && g.ot_num) || (o && o.numero) || ref));
  }
  return motivos;
}

// ---------- Borradores ----------
// Líneas propuestas de una OT: las del albarán (presupuesto aceptado, líneas de la OT o compras + trabajos), el cliente y el coche
export async function propuestaDeOT(tenant, ref) {
  const { datosOT, fuentes, clienteDe, vehiculoDe } = await import('../taller/albaran.js');
  const t = tenant.id;
  let d = await datosOT(tenant, ref).catch(() => null);
  let cliente = null, vehiculo = null, otNum = '', fs = [];
  if (d) { cliente = clienteDe(d); vehiculo = vehiculoDe(d); otNum = d.num || ''; fs = await fuentes(tenant, d); }
  else {
    const { esApp, BASE_ID } = await import('../taller/ots-app.js');
    if (!esApp(ref)) return null;
    const o = await one("SELECT o.*, v.matricula, v.modelo, m.nombre AS marca FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id WHERE o.tenant_id=$1 AND o.origen='app' AND o.id=$2", [t, Number(ref) - BASE_ID]);
    if (!o) return null;
    const c = o.cliente_id ? await one('SELECT * FROM clientes WHERE id=$1 AND tenant_id=$2', [o.cliente_id, t]) : null;
    cliente = c ? { nif: c.nif, nombre: c.nombre, direccion: c.direccion, poblacion: c.poblacion, cp: c.cp, provincia: c.provincia, telefono: c.movil || c.telefono, email: c.email, codigo: c.codigo } : {};
    vehiculo = { matricula: o.matricula, marca: o.marca, modelo: o.modelo };
    otNum = (await import('../taller/ots-app.js')).numOT(o);   // serie A como GemiCar o APP- en las de prueba
    const ls = await all(`SELECT tipo, referencia, descripcion, unidades::text AS uds, precio_cent, dto_pct::text AS dto FROM ot_lineas WHERE tenant_id=$1 AND ot_id=$2 AND baja_en IS NULL ORDER BY orden, id`, [t, o.id]);
    if (ls.length) fs = [{ clave: 'ot', nombre: 'Líneas de la OT', lineas: ls.map(l => ({ tipo: l.tipo === 'mano_obra' ? 'MO' : 'RE', codigo: l.referencia, descripcion: l.descripcion, unidades: l.uds, precio: (Number(l.precio_cent) / 100).toFixed(2), dto: l.dto })) }];
  }
  return { cliente, vehiculo, otNum, fuentes: fs };
}

export async function crearBorrador(tenant, user, { otRef = '', otRefs = null, fuente = '', lineas = null, receptor = null, tipo = 'F1', rectifica = null, albaranes = null } = {}) {
  const t = tenant.id;
  let origen = {}, ls = lineas, rec = receptor, dtoGlobal = 0;
  // 30/11/2026: de uno o varios albaranes de la app (flotas y particulares). Solo abiertos y del mismo cliente.
  const albIds = (Array.isArray(albaranes) ? albaranes : []).map(Number).filter(n => n > 0).slice(0, 40);
  if (albIds.length) {
    const { albaranesParaFactura, numeroAlbaran } = await import('../materiales/albaranes.js');
    const as = await albaranesParaFactura(t, albIds);
    const nifs = [...new Set(as.map(a => String((a.cliente || {}).nif || '').toUpperCase().replace(/[\s-]/g, '')))];
    if (nifs.length > 1) throw Object.assign(new Error('Los albaranes son de clientes distintos (' + nifs.map(n => n || 'sin NIF').join(', ') + '): una factura es de un solo cliente'), { code: 400 });
    const dgs = [...new Set(as.map(a => Number(a.dto_general) || 0))];
    dtoGlobal = dgs.length === 1 ? dgs[0] : 0;
    ls = [];
    for (const a of as) {
      if (as.length > 1) ls.push({ tipo: 'libre', descripcion: numeroAlbaran(a) + (a.ot_num ? ' · OT ' + a.ot_num : '') + (a.matricula ? ' · ' + a.matricula : ''), cantidad: '0', precio: '0' });
      const dg = dgs.length === 1 ? 0 : Number(a.dto_general) || 0;   // descuentos generales distintos: se meten en cada línea
      for (const l of a.lineas || []) ls.push({ tipo: l.tipo === 'mo' ? 'mano_obra' : l.tipo === 'libre' ? 'libre' : 'material', referencia: l.tipo === 'mo' ? (l.codigo_mo || '') : (l.ref || ''), descripcion: l.desc,
        cantidad: String(l.uds), precio: String(l.precio), dto: String(dg ? Math.round((1 - (1 - (Number(l.dto) || 0) / 100) * (1 - dg / 100)) * 10000) / 100 : Number(l.dto) || 0), iva: l.iva == null ? 21 : Number(l.iva) });
    }
    rec = rec || as[0].cliente;
    const ots = as.map(a => ({ ot_ref: a.ot_ref, ot_num: a.ot_num, matricula: a.matricula, vehiculo: a.vehiculo, albaran: numeroAlbaran(a) }));
    const unicas = [...new Map(ots.map(o => [o.ot_ref, o])).values()];
    origen = Object.assign({}, unicas[0], { albaranes: as.map(a => Number(a.id)), albaranes_num: as.map(numeroAlbaran) },
      unicas.length > 1 ? { ots: unicas, ot_num: unicas.map(x => x.ot_num).join(', '), matricula: [...new Set(unicas.map(x => x.matricula).filter(Boolean))].join(', '), vehiculo: '' } : {});
  }
  // de una OT o de varias (flotas: una factura con los albaranes de varias OT del mismo cliente)
  const refs = (Array.isArray(otRefs) && otRefs.length ? otRefs : otRef ? [otRef] : []).map(String).slice(0, 40);
  if (refs.length && !albIds.length) {
    const todas = [];
    ls = ls ? ls.slice() : [];
    for (const ref of refs) {
      const p = await propuestaDeOT(tenant, ref);
      if (!p) throw Object.assign(new Error('No encuentro la OT ' + ref), { code: 404 });
      const f = (p.fuentes.find(x => x.clave === fuente) || p.fuentes.find(x => x.lineas.length) || { lineas: [] });
      if (!lineas) {
        if (refs.length > 1) ls.push({ tipo: 'libre', descripcion: 'OT ' + p.otNum + ((p.vehiculo || {}).matricula ? ' · ' + p.vehiculo.matricula : ''), cantidad: '0', precio: '0' });
        ls.push(...f.lineas);
      }
      rec = rec || p.cliente;
      todas.push({ ot_ref: String(ref), ot_num: p.otNum, matricula: (p.vehiculo || {}).matricula || '', vehiculo: [(p.vehiculo || {}).marca, (p.vehiculo || {}).modelo].filter(Boolean).join(' '), fuente: f.clave || '' });
    }
    origen = Object.assign({}, todas[0], todas.length > 1 ? { ots: todas, ot_num: todas.map(x => x.ot_num).join(', '), matricula: todas.map(x => x.matricula).filter(Boolean).join(', '), vehiculo: '' } : {});
  }
  return fac(t, async c => {
    const e = await emisorDe(c, tenant);
    const r = receptorDe(rec || {});
    const b = await c.one(`INSERT INTO fac_borradores(tenant_id, emisor_id, entorno, tipo_factura, receptor, origen, rectifica, lineas, creado_por, descuento_global_pct) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [t, e.id, e.entorno, ['F1', 'F2', 'R1', 'R2', 'R3', 'R4', 'R5'].includes(tipo) ? (tipo === 'F1' && albIds.length && !r.id_valido ? 'F2' : tipo) : (r.id_valido ? 'F1' : 'F2'), r, origen, rectifica, JSON.stringify(limpiarLineas(ls)), user ? user.id : null, dtoGlobal]);
    await log(c, t, e.entorno, { user, accion: 'borrador_crear', detalle: { borrador: Number(b.id), ot: origen.ot_num || null } });
    return Number(b.id);
  });
}

// ---------- Emitir: una sola transacción (número, totales, copias, factura, líneas, registro de alta y registro legal) ----------
export async function emitirBorrador(tenant, user, borradorId, req = null, { confirmarDuplicada = false } = {}) {
  const t = tenant.id, cfg = configFacturacion(tenant);
  // ¿alguna de sus OT ya está facturada (en la app o con albarán en GemiCar)? Se avisa y hay que confirmarlo
  const b0 = await fac(t, async c => c.one('SELECT origen, entorno, tipo_factura FROM fac_borradores WHERE tenant_id=$1 AND id=$2', [t, borradorId]));
  const albsB = ((b0 && b0.origen) || {}).albaranes || [];
  if (albsB.length) await (await import('../materiales/albaranes.js')).albaranesParaFactura(t, albsB);   // siguen abiertos (no facturados ni anulados)
  if (b0 && !/^R/.test(b0.tipo_factura) && !confirmarDuplicada) {
    const o = b0.origen || {}, refs = [o.ot_ref, ...((o.ots || []).map(x => x.ot_ref))];
    const m = await yaFacturadas(tenant, refs, b0.entorno, { soloSinAlbaran: albsB.length > 0 });
    if (m.length) throw Object.assign(new Error('Ojo: ya hay ' + m.join(' y ') + '. Si emites esta factura, se cobraría dos veces. ¿Seguro que quieres emitirla?'), { code: 409, confirmar: 'duplicada' });
  }
  const r = await fac(t, async c => {
    const b = await c.one('SELECT * FROM fac_borradores WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [t, borradorId]);
    if (!b) throw Object.assign(new Error('Ese borrador ya no existe (¿ya se emitió?)'), { code: 404 });
    const e = await emisorDe(c, tenant);
    if (b.entorno !== e.entorno) throw Object.assign(new Error('El borrador es de ' + (b.entorno === 'test' ? 'pruebas' : 'producción') + ' y ahora se factura en ' + (e.entorno === 'test' ? 'pruebas' : 'producción') + '. Haz uno nuevo.'), { code: 409 });
    const lineas = limpiarLineas(b.lineas);
    if (!lineas.length) throw Object.assign(new Error('La factura no tiene líneas'), { code: 400 });
    const calc = calcular(lineas, b.descuento_global_pct);
    const rec = b.receptor || {}, tipo = b.tipo_factura;
    // reglas del tipo de factura
    if (tipo === 'F1' && (!rec.id || !rec.id_valido)) throw Object.assign(new Error('Factura completa (F1): falta un NIF válido del cliente. Sin NIF, solo factura simplificada.'), { code: 400 });
    if (tipo === 'F1' && !rec.nombre) throw Object.assign(new Error('Falta el nombre o razón social del cliente'), { code: 400 });
    if (tipo === 'F2' && calc.total_cent > Math.round(Number(cfg.limiteSimplificada) * 100)) throw Object.assign(new Error('Una factura simplificada no puede pasar de ' + cfg.limiteSimplificada + ' € con IVA: pon el NIF del cliente'), { code: 400 });
    if (!/^R/.test(tipo) && calc.total_cent <= 0) throw Object.assign(new Error('El total tiene que ser mayor que cero'), { code: 400 });
    let rectifica = null;
    if (/^R/.test(tipo)) {
      const rb = b.rectifica || {};
      // FOR UPDATE: dos rectificativas de la misma factura a la vez se emiten una detrás de otra y la segunda ve la primera
      const o = rb.factura_id ? await c.one('SELECT * FROM fac_facturas WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [t, rb.factura_id]) : null;
      if (!o) throw Object.assign(new Error('Una rectificativa tiene que decir qué factura rectifica'), { code: 400 });
      if (o.entorno !== e.entorno) throw Object.assign(new Error('La factura rectificada es de otro entorno'), { code: 400 });
      // 05/12/2026 (FAC 1.0.6): no se abona más de lo facturado ni se sustituye dos veces (las rectificativas anuladas no cuentan)
      const prev = await c.q(`SELECT r.numero, r.total_cent, r.rectifica->>'modo' AS modo FROM fac_facturas r WHERE r.tenant_id=$1 AND (r.rectifica->>'factura_id')::bigint=$2
        AND NOT EXISTS (SELECT 1 FROM fac_estado_actual a WHERE a.factura_id=r.id AND a.operacion='anulacion' AND a.estado IN ('aceptado','aceptado_errores'))`, [t, o.id]);
      const sust = prev.find(x => x.modo === 'S');
      if (rb.modo === 'S' && sust) throw Object.assign(new Error('Esta factura ya tiene una rectificativa por sustitución (' + sust.numero + ')'), { code: 409 });
      const queda = Number(o.total_cent) + prev.filter(x => x.modo !== 'S').reduce((s, x) => s + Number(x.total_cent), 0);
      if (rb.modo !== 'S' && queda + calc.total_cent < 0) throw Object.assign(new Error('Con esta rectificativa se abonaría más de lo facturado: de la factura ' + o.numero + ' quedan ' + (queda / 100).toFixed(2).replace('.', ',') + ' € (' + prev.map(x => x.numero).join(', ') + ')'), { code: 409 });
      rectifica = { modo: rb.modo === 'S' ? 'S' : 'I', motivo: String(rb.motivo || '').slice(0, 300), factura_id: Number(o.id), base_cent: Number(o.base_cent), cuota_cent: Number(o.cuota_cent),
        facturas: [{ id: Number(o.id), serie: o.serie, numero: o.numero, num_secuencia: o.num_secuencia, fecha_expedicion: String(o.fecha_expedicion instanceof Date ? o.fecha_expedicion.toISOString() : o.fecha_expedicion).slice(0, 10) }] };
    }
    // número: contador de la serie bloqueado mientras se usa
    const ejercicio = anioMadrid();
    await asegurarSeries(c, t, e, ejercicio);
    const s = await c.one('SELECT * FROM fac_series WHERE tenant_id=$1 AND emisor_id=$2 AND entorno=$3 AND tipo=$4 AND ejercicio=$5 AND activa ORDER BY id LIMIT 1 FOR UPDATE', [t, e.id, e.entorno, SERIE_DE(tipo), ejercicio]);
    if (!s) throw Object.assign(new Error('No hay serie activa para este tipo de factura'), { code: 409 });
    const n = s.siguiente, numero = numeroDe(s, n);
    await c.query('UPDATE fac_series SET siguiente=siguiente+1 WHERE id=$1', [s.id]);
    const hoy = hoyMadrid();
    // 04/12/2026 (FAC 1.0.4): la fecha de operación (la del trabajo) no puede ser posterior a hoy: la AEAT solo la admite
    // para regímenes especiales, y no es la fecha de pago ni de vencimiento
    if (b.fecha_operacion && diaISO(b.fecha_operacion) > hoy) throw Object.assign(new Error('La fecha de operación (el día del trabajo) no puede ser posterior a hoy. Si es la fecha de pago o de vencimiento, déjala en blanco.'), { code: 400 });
    const origen = Object.assign({}, b.origen || {}, { descripcion: 'Reparación y mantenimiento de vehículos' + (b.origen && b.origen.ot_num ? ' · OT ' + b.origen.ot_num : '') + (b.origen && b.origen.matricula ? ' · ' + b.origen.matricula : '') });
    const contenido = { serie: s.codigo, numero, num_secuencia: n, fecha_expedicion: hoy, tipo_factura: tipo, emisor: emisorCopia(e), receptor: rec, rectifica, desglose: calc.desglose,
      base_cent: calc.base_cent, cuota_cent: calc.cuota_cent, total_cent: calc.total_cent, lineas: calc.lineas, origen, observaciones: b.observaciones };
    const huella = crypto.createHash('sha256').update(estable(contenido)).digest('hex');
    const f = await c.one(`INSERT INTO fac_facturas(tenant_id, emisor_id, serie_id, entorno, serie, numero, num_secuencia, fecha_expedicion, fecha_operacion, tipo_factura, emisor, receptor, rectifica,
        base_cent, cuota_cent, total_cent, descuento_global_pct, desglose, origen, forma_pago, vencimientos, observaciones, huella_contenido, emitida_por)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING *`,
      [t, e.id, s.id, e.entorno, s.codigo, numero, n, hoy, b.fecha_operacion, tipo, emisorCopia(e), rec, rectifica, calc.base_cent, calc.cuota_cent, calc.total_cent,
        b.descuento_global_pct, JSON.stringify(calc.desglose), origen, b.forma_pago, JSON.stringify(b.vencimientos || []), b.observaciones, huella, user ? user.id : null]);
    let i = 0;
    for (const l of calc.lineas) await c.query(`INSERT INTO fac_factura_lineas(tenant_id, entorno, factura_id, orden, tipo, referencia, descripcion, cantidad, precio_cent, precio_txt, dto_pct, iva_pct, exencion, importe_cent)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [t, e.entorno, f.id, ++i, l.tipo, l.referencia, l.descripcion, l.cantidad, Math.round(Number(l.precio) * 100), String(l.precio), l.dto_pct, l.iva_pct, l.exencion, l.importe_cent]);
    const reg = await c.one(`INSERT INTO fac_registros(tenant_id, entorno, factura_id, operacion, clave_idempotencia, creado_por) VALUES ($1,$2,$3,'alta',$4,$5) RETURNING id`, [t, e.entorno, f.id, crypto.randomUUID(), user ? user.id : null]);
    await c.query(`INSERT INTO fac_registro_eventos(tenant_id, entorno, registro_id, estado, via) VALUES ($1,$2,$3,'pendiente','app')`, [t, e.entorno, reg.id]);
    await log(c, t, e.entorno, { user, accion: 'emitir', factura: Number(f.id), detalle: { numero, total: calc.total_cent, tipo, huella }, req });
    await c.query('DELETE FROM fac_borradores WHERE id=$1', [b.id]);
    // sus albaranes de la app quedan facturados en esta misma transacción (solo en producción; en pruebas siguen abiertos):
    // si otro ya los facturó a la vez, no sale la factura. albaranes_venta no es de facturación: se marca con el rol normal.
    const albs = ((b.origen || {}).albaranes || []).map(Number);
    if (albs.length && e.entorno === 'prod') {
      await c.query('RESET ROLE');
      const n = await (await import('../materiales/albaranes.js')).marcarAlbaranesFacturados(t, albs, { id: f.id, numero }, c);
      if (n !== new Set(albs).size) throw Object.assign(new Error('Alguno de los albaranes ya está facturado o anulado: no se ha emitido la factura'), { code: 409 });
      await c.query('SET LOCAL ROLE fac_app');
    }
    return { facturaId: Number(f.id), registroId: Number(reg.id), numero };
  });
  // envío inmediato (fuera de la transacción: la factura ya existe pase lo que pase)
  const env = await enviarRegistro(tenant, r.registroId).catch(err => ({ ok: false, error: err.message }));
  return Object.assign(r, { envio: env });
}

// ---------- Proveedor (clave descifrada) ----------
let fetchPruebas = null;
export function _fijarFetchPruebas(fn) { fetchPruebas = fn; }
export async function proveedorDe(tenant, entorno) {
  const p = await fac(tenant.id, async c => {
    const e = await emisorDe(c, tenant);
    return c.one('SELECT * FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND entorno=$3 AND activo', [tenant.id, e.id, entorno || e.entorno]);
  });
  if (!p || !p.clave_cifrada) return { error: 'Falta la API key de ' + ((entorno || 'test') === 'test' ? 'pruebas' : 'producción') + ' de Verifacti (Facturación → Ajustes)' };
  const clave = descifrar(p.clave_cifrada);
  if (!clave) return { error: 'No se puede descifrar la API key: revisa la clave maestra del servidor (FAC_CLAVE_MAESTRA)' };
  const op = p.opciones || {};
  const url = op.simularCaida ? 'http://127.0.0.1:9' : (op.url || config.verifactiUrl);
  return { api: crearVerifacti({ apiKey: clave, url, fetchImpl: fetchPruebas || fetch, timeoutMs: op.simularCaida ? 3000 : 25000 }), fila: p };
}

// ---------- Envío de un registro (alta, anulación o subsanación) ----------
const uuidDe = s => { const h = crypto.createHash('sha256').update(s).digest('hex'); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32); };
const ESTADOS_FINALES = ['aceptado', 'aceptado_errores', 'rechazado'];
const diaISO = d => d instanceof Date ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : String(d || '').slice(0, 10);

async function datosRegistro(t, registroId) {
  return fac(t, async c => {
    const reg = await c.one('SELECT * FROM fac_registros WHERE tenant_id=$1 AND id=$2', [t, registroId]);
    if (!reg) return null;
    const f = await c.one('SELECT * FROM fac_facturas WHERE id=$1', [reg.factura_id]);
    const ev = await c.q('SELECT * FROM fac_registro_eventos WHERE registro_id=$1 ORDER BY id', [reg.id]);
    const alta = reg.operacion === 'alta' ? null : await c.one(`SELECT e.* FROM fac_estado_actual e WHERE e.factura_id=$1 AND e.operacion IN ('alta','subsanacion') AND e.registro_id <> $2 ORDER BY e.id DESC LIMIT 1`, [reg.factura_id, reg.id]);
    // ¿Algún alta o subsanación anterior de esta factura llegó al proveedor? (si todas fallaron por datos, 4xx, no existe allí)
    const prev = await c.one(`SELECT count(*)::int AS n FROM fac_registro_eventos e JOIN fac_registros r ON r.id=e.registro_id
      WHERE r.factura_id=$1 AND r.id <> $2 AND r.operacion IN ('alta','subsanacion') AND (e.uuid_proveedor <> '' OR e.estado IN ('enviado','aceptado','aceptado_errores','rechazado'))`, [reg.factura_id, reg.id]);
    return { reg, f, ev, ultimo: ev[ev.length - 1] || null, alta, registradoAntes: prev.n > 0 };
  });
}
async function apuntar(t, entorno, registroId, ev) {
  return fac(t, async c => c.one(`INSERT INTO fac_registro_eventos(tenant_id, entorno, registro_id, estado, respuesta, enviado, uuid_proveedor, serie_proveedor, huella_aeat, qr_url, qr_imagen, codigo_error, mensaje, intento, incidencia, reintentar_en, via)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
    [t, entorno, registroId, ev.estado, ev.respuesta || {}, ev.enviado || null, ev.uuid || '', ev.serie || '', ev.huella || '', ev.url || '', ev.qr || '', ev.codigoError || '', String(ev.mensaje || '').slice(0, 1000),
      ev.intento || 0, !!ev.incidencia, ev.reintentar_en || null, ev.via || 'envio']));
}
const recorta = d => { if (!d || typeof d !== 'object') return d || {}; const x = JSON.parse(JSON.stringify(d)); if (x.qr && String(x.qr).length > 200) x.qr = '[qr ' + String(x.qr).length + ' car.]'; return x; };

export async function enviarRegistro(tenant, registroId) {
  const t = tenant.id;
  const D = await datosRegistro(t, registroId);
  if (!D) return { ok: false, error: 'No existe ese envío' };
  const { reg, f, ev, ultimo } = D;
  if (ultimo && ESTADOS_FINALES.includes(ultimo.estado)) return { ok: true, estado: ultimo.estado, yaEstaba: true };
  if (ultimo && ultimo.estado === 'enviado' && ultimo.uuid_proveedor) return consultarRegistro(tenant, registroId);
  const intentos = ev.filter(x => x.via === 'envio' && x.estado === 'error_envio').length;
  const huboCaida = ev.some(x => x.incidencia);
  const prov = await proveedorDe(tenant, f.entorno);
  if (prov.error) {
    const e = await apuntar(t, f.entorno, reg.id, { estado: 'error_envio', mensaje: prov.error, codigoError: 'config', intento: intentos + 1, incidencia: huboCaida, reintentar_en: new Date(Date.now() + 5 * 60000) });
    await avisar(tenant, f, reg, e, intentos + 1);
    return { ok: false, error: prov.error, estado: 'error_envio' };
  }
  const api = prov.api;
  // tras una caída: ¿llegó a registrarse? (así un reintento nunca duplica)
  if (huboCaida && reg.operacion === 'alta') {
    const cs = await api.consultarFactura({ serie: f.serie, numero: String(f.num_secuencia).padStart(4, '0'), fecha_expedicion: payloadAlta(f).fecha_expedicion });
    if (cs.ok && cs.norm.estado && !['rechazado'].includes(cs.norm.estado) && cs.norm.estadoProveedor.toLowerCase() !== 'factura inexistente') {
      const e = await apuntar(t, f.entorno, reg.id, { estado: cs.norm.estado, respuesta: recorta(cs.datos), uuid: cs.norm.uuid, serie: cs.norm.serie, huella: cs.norm.huella, url: cs.norm.url, qr: cs.norm.qr, via: 'consulta', intento: intentos, incidencia: true });
      return trasEnvio(tenant, f, reg, e);
    }
  }
  let payload, llamada;
  const rechazoPrevio = D.alta && D.alta.estado === 'rechazado';
  if (reg.operacion === 'alta') { payload = payloadAlta(f, { incidencia: huboCaida }); llamada = api.emitirAlta; }
  // 04/12/2026 (FAC 1.0.4): corrección de una factura cuyo alta el proveedor no admitió (datos, 4xx): no existe ni en Verifacti
  // ni en la AEAT, así que el registro corregido se envía como alta inicial
  else if (reg.operacion === 'subsanacion' && !D.registradoAntes) { payload = payloadAlta(f, { incidencia: huboCaida, correccion: reg.correccion }); llamada = api.emitirAlta; }
  else if (reg.operacion === 'subsanacion') { payload = Object.assign(payloadAlta(f, { incidencia: huboCaida, correccion: reg.correccion }), { rechazo_previo: rechazoPrevio ? 'S' : 'N' }); llamada = api.subsanar; }
  else { payload = payloadAnulacion(f, { incidencia: huboCaida, rechazoPrevio }); llamada = api.anular; }
  const clave = huboCaida ? uuidDe(reg.clave_idempotencia + ':incidencia') : reg.clave_idempotencia;
  const res = await llamada(payload, clave);
  let e;
  if (res.ok) e = await apuntar(t, f.entorno, reg.id, { estado: res.norm.estado || 'enviado', respuesta: recorta(res.datos), enviado: payload, uuid: res.norm.uuid, serie: res.norm.serie, huella: res.norm.huella, url: res.norm.url, qr: res.norm.qr,
    codigoError: res.norm.codigoError, mensaje: res.norm.mensaje, intento: intentos + 1, incidencia: huboCaida });
  else if (res.transporte || res.http === 409) {
    const espera = res.http === 409 ? 1 : BACKOFF_MIN[Math.min(intentos, BACKOFF_MIN.length - 1)];
    e = await apuntar(t, f.entorno, reg.id, { estado: 'error_envio', respuesta: recorta(res.datos), enviado: payload, codigoError: res.http ? String(res.http) : 'sin_respuesta', mensaje: res.error,
      intento: intentos + 1, incidencia: res.http !== 409, reintentar_en: new Date(Date.now() + espera * 60000) });
  } else {
    // datos que el proveedor no acepta (400, 401, 403, 422): no se reintenta solo, hay que corregir o revisar la configuración
    e = await apuntar(t, f.entorno, reg.id, { estado: 'error_envio', respuesta: recorta(res.datos), enviado: payload, codigoError: String(res.http), mensaje: res.error, intento: intentos + 1, incidencia: huboCaida });
  }
  if (e.estado === 'error_envio') await avisar(tenant, f, reg, e, intentos + 1);
  return trasEnvio(tenant, f, reg, e);
}

// Después de cada evento: PDF (factura con QR o justificante provisional) y avisos de rechazo
async function trasEnvio(tenant, f, reg, e) {
  const { asegurarPdf } = await import('./pdf.js');
  if (reg.operacion === 'alta' || reg.operacion === 'subsanacion') await asegurarPdf(tenant, Number(f.id)).catch(() => null);
  if (reg.operacion === 'anulacion' && ESTADOS_FINALES.includes(e.estado)) await asegurarPdf(tenant, Number(f.id)).catch(() => null);
  if (reg.operacion === 'anulacion' && ['aceptado', 'aceptado_errores'].includes(e.estado) && ((f.origen || {}).albaranes || []).length)
    await (await import('../materiales/albaranes.js')).reabrirAlbaranesDeFactura(tenant.id, Number(f.id)).catch(() => null);
  if (e.estado === 'rechazado' || e.estado === 'aceptado_errores') await avisar(tenant, f, reg, e, 0);
  return { ok: e.estado !== 'error_envio', estado: e.estado, mensaje: e.mensaje, codigo: e.codigo_error, reintentarEn: e.reintentar_en };
}

// Consulta de estado (respaldo del webhook)
export async function consultarRegistro(tenant, registroId, via = 'consulta') {
  const t = tenant.id;
  const D = await datosRegistro(t, registroId);
  if (!D || !D.ultimo) return { ok: false };
  const uuid = (D.ev.slice().reverse().find(x => x.uuid_proveedor) || {}).uuid_proveedor;
  if (!uuid) return { ok: false, error: 'Sin identificador del proveedor' };
  const prov = await proveedorDe(tenant, D.f.entorno);
  if (prov.error) return { ok: false, error: prov.error };
  const res = await prov.api.consultarEstado({ uuid });
  if (!res.ok || !res.norm.estado) return { ok: false, error: res.error || 'Sin estado' };
  if (res.norm.estado === D.ultimo.estado && res.norm.estado === 'enviado') {
    // sigue pendiente: se apunta como mucho una consulta cada 10 min para no llenar el historial
    if (Date.now() - new Date(D.ultimo.creado).getTime() < 10 * 60000) return { ok: true, estado: 'enviado' };
  }
  const e = await apuntar(t, D.f.entorno, D.reg.id, { estado: res.norm.estado, respuesta: recorta(res.datos), uuid, serie: res.norm.serie || D.ultimo.serie_proveedor, huella: res.norm.huella || D.ultimo.huella_aeat,
    url: res.norm.url || D.ultimo.qr_url, qr: res.norm.qr || D.ultimo.qr_imagen, codigoError: res.norm.codigoError, mensaje: res.norm.mensaje, via, intento: D.ultimo.intento, incidencia: D.ultimo.incidencia });
  return trasEnvio(tenant, D.f, D.reg, e);
}

// Webhook de Verifacti. Su formato de firma no está documentado, así que:
// - si la firma HMAC-SHA256 con el secreto cuadra, se apunta lo que dice;
// - si no, no se fía del contenido: con el identificador (uuid) se pregunta el estado a Verifacti (vía «webhook»).
// Se contesta 200 siempre que el aviso se haya podido leer, para que Verifacti no lo desactive.
const ultimosWebhooks = new Map();
export const ultimoWebhook = tenantId => ultimosWebhooks.get(tenantId) || null;
const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export async function webhook(tenant, crudo, cabeceras) {
  const t = tenant.id;
  const filas = await fac(t, async c => { const e = await emisorDe(c, tenant); return c.q('SELECT * FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND activo', [t, e.id]); });
  const nombresFirma = Object.keys(cabeceras).filter(k => /signature|firma/i.test(k));
  const firmas = nombresFirma.flatMap(k => String(cabeceras[k] || '').split(',')).map(x => x.trim().replace(/^(sha256|v1)=/i, '').trim()).filter(Boolean);
  const valida = firmas.length > 0 && filas.some(p => {
    const s = descifrar(p.webhook_secreto_cifrado); if (!s) return false;
    const hex = crypto.createHmac('sha256', s).update(crudo).digest('hex'), b64 = crypto.createHmac('sha256', s).update(crudo).digest('base64');
    return firmas.some(f => [hex, b64].some(x => x.length === f.length && crypto.timingSafeEqual(Buffer.from(x), Buffer.from(f))));
  });
  const texto = crudo.toString('utf8');
  let d = null; try { d = JSON.parse(texto); } catch (e) { d = null; }
  const info = { cuando: new Date().toISOString(), firmado: valida, cabecerasFirma: nombresFirma, procesados: 0 };
  ultimosWebhooks.set(t, info);
  const { normalizar } = await import('./proveedores/verifacti.js');
  const vistos = new Set();
  let n = 0;
  const items = !d ? [] : Array.isArray(d) ? d : Array.isArray(d.registros) ? d.registros : [d.data || d];
  if (valida) {
    for (const it of items.slice(0, 100)) {
      const nm = normalizar(it);
      if (!nm.uuid) continue;
      vistos.add(nm.uuid.toLowerCase());
      const ev = await fac(t, async c => c.one('SELECT e.*, r.id AS rid FROM fac_registro_eventos e JOIN fac_registros r ON r.id=e.registro_id WHERE e.tenant_id=$1 AND e.uuid_proveedor=$2 ORDER BY e.id DESC LIMIT 1', [t, nm.uuid]));
      if (!ev) continue;
      n++;
      if (!nm.estado) { await consultarRegistro(tenant, Number(ev.rid), 'webhook'); continue; }
      const D = await datosRegistro(t, Number(ev.rid));
      const e = await apuntar(t, D.f.entorno, D.reg.id, { estado: nm.estado, respuesta: recorta(it), uuid: nm.uuid, serie: nm.serie || ev.serie_proveedor, huella: nm.huella || ev.huella_aeat, url: nm.url || ev.qr_url, qr: nm.qr || ev.qr_imagen,
        codigoError: nm.codigoError, mensaje: nm.mensaje, via: 'webhook', intento: ev.intento, incidencia: ev.incidencia });
      await trasEnvio(tenant, D.f, D.reg, e);
    }
  }
  // Sin firma válida (o uuids que no venían en el formato esperado): se confirma con Verifacti
  const candidatos = items.slice(0, 100).map(it => (it && typeof it === 'object' ? normalizar(it).uuid : '') || '').filter(Boolean).map(String).concat(texto.match(RE_UUID) || []);
  const uuids = [...new Set(candidatos.map(x => x.toLowerCase()))].filter(u => !vistos.has(u)).slice(0, 20);
  for (const u of uuids) {
    const ev = await fac(t, async c => c.one('SELECT r.id AS rid FROM fac_registro_eventos e JOIN fac_registros r ON r.id=e.registro_id WHERE e.tenant_id=$1 AND lower(e.uuid_proveedor)=$2 ORDER BY e.id DESC LIMIT 1', [t, u]));
    if (!ev) continue;
    n++;
    await consultarRegistro(tenant, Number(ev.rid), 'webhook').catch(() => null);
  }
  info.procesados = n;
  return { ok: true, procesados: n };
}

// ---------- Avisos (en la app, categoría facturación) ----------
async function avisar(tenant, f, reg, e, intentos) {
  const cfg = configFacturacion(tenant);
  const op = { alta: 'el alta', anulacion: 'la anulación', subsanacion: 'la subsanación' }[reg.operacion];
  let titulo, prioridad = 'urgente';
  if (e.estado === 'rechazado') titulo = '🧾 Hacienda ha rechazado ' + op + ' de la factura ' + f.numero;
  else if (e.estado === 'aceptado_errores') { titulo = '🧾 Factura ' + f.numero + ' aceptada con errores: hay que subsanarla'; prioridad = 'normal'; }
  else if (e.codigo_error && !['sin_respuesta', '409'].includes(e.codigo_error) && !/^5/.test(e.codigo_error)) titulo = '🧾 No se pudo enviar ' + op + ' de la factura ' + f.numero;
  else if (intentos >= Number(cfg.avisoFallos || 3)) titulo = '🧾 Verifacti no responde: ' + op + ' de la factura ' + f.numero + ' sigue en cola';
  else return;
  const ref = 'fac:' + f.id + ':' + reg.id + ':' + e.estado;
  if (await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2 AND estado=$3', [tenant.id, ref, 'pendiente'])) return;
  await q(`INSERT INTO avisos(tenant_id, categoria, prioridad, titulo, detalle, origen, ref, estado) VALUES ($1,'facturacion',$2,$3,$4,'Facturación',$5,'pendiente')`,
    [tenant.id, prioridad, (f.entorno === 'test' ? '[PRUEBAS] ' : '') + titulo, [e.mensaje, e.codigo_error ? 'Código: ' + e.codigo_error : '', 'Ábrela en Facturación para reintentar, subsanar o ver la factura.'].filter(Boolean).join('\n'), ref]).catch(() => {});
}

// ---------- Rectificar, anular, subsanar, reintentar ----------
export async function rectificar(tenant, user, facturaId, { modo = 'I', motivo = '' } = {}) {
  const t = tenant.id;
  const f = await fac(t, async c => {
    const f = await c.one('SELECT * FROM fac_facturas WHERE tenant_id=$1 AND id=$2', [t, facturaId]);
    if (!f) throw Object.assign(new Error('No existe esa factura'), { code: 404 });
    f.lineas = await c.q('SELECT * FROM fac_factura_lineas WHERE factura_id=$1 ORDER BY orden', [f.id]);
    return f;
  });
  if (/^R/.test(f.tipo_factura)) throw Object.assign(new Error('Una rectificativa no se rectifica: rectifica la factura original'), { code: 400 });
  const signo = modo === 'S' ? 1 : -1;
  const lineas = f.lineas.map(l => ({ tipo: l.tipo, referencia: l.referencia, descripcion: l.descripcion, cantidad: String(signo * Number(l.cantidad)), precio: l.precio_txt, dto_pct: String(l.dto_pct), iva_pct: Number(l.iva_pct), exencion: l.exencion }));
  return crearBorrador(tenant, user, { lineas, receptor: Object.assign({ nif: (f.receptor || {}).id }, f.receptor), tipo: f.tipo_factura === 'F2' ? 'R5' : 'R4',
    rectifica: { factura_id: Number(f.id), modo: modo === 'S' ? 'S' : 'I', motivo: String(motivo || '').slice(0, 300) } }).then(async id => {
    await fac(t, async c => c.query('UPDATE fac_borradores SET origen=$2 WHERE id=$1', [id, f.origen || {}]));
    return id;
  });
}

export async function nuevoRegistro(tenant, user, facturaId, operacion, { correccion = {}, motivo = '' } = {}, req = null) {
  const t = tenant.id;
  const r = await fac(t, async c => {
    // FOR UPDATE: con un doble clic, la segunda petición espera a la primera y ve su registro (no salen dos anulaciones)
    const f = await c.one('SELECT * FROM fac_facturas WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [t, facturaId]);
    if (!f) throw Object.assign(new Error('No existe esa factura'), { code: 404 });
    const st = await c.q('SELECT * FROM fac_estado_actual WHERE factura_id=$1 ORDER BY registro_id', [f.id]);
    const alta = st.filter(x => x.operacion !== 'anulacion').pop(), anul = st.filter(x => x.operacion === 'anulacion').pop();
    if (anul && anul.estado !== 'rechazado') throw Object.assign(new Error('La factura ya está anulada (o la anulación está en curso)'), { code: 409 });
    if (st.some(x => !ESTADOS_FINALES.includes(x.estado) && x.estado !== 'error_envio')) throw Object.assign(new Error('Hay un envío de esta factura en curso: espera a que Hacienda conteste'), { code: 409 });
    const noAdmitida = alta && alta.estado === 'error_envio' && ['400', '422'].includes(String(alta.codigo_error || ''));   // el proveedor no admitió los datos
    if (operacion === 'subsanacion' && (!alta || !(['aceptado', 'aceptado_errores', 'rechazado'].includes(alta.estado) || noAdmitida))) throw Object.assign(new Error('Solo se puede subsanar una factura que Hacienda ya ha contestado o que el proveedor no admitió'), { code: 400 });
    const corr = {};
    // 04/12/2026 (FAC 1.0.4): fecha de operación (la del trabajo): vacía = la de la factura; nunca posterior a la fecha de la factura
    if (operacion === 'subsanacion' && 'fecha_operacion' in correccion) {
      const fo = String(correccion.fecha_operacion || '').slice(0, 10), fe = diaISO(f.fecha_expedicion);
      if (fo && !/^\d{4}-\d\d-\d\d$/.test(fo)) throw Object.assign(new Error('Fecha de operación no válida'), { code: 400 });
      if (fo && fo > fe) throw Object.assign(new Error('La fecha de operación no puede ser posterior a la de la factura (' + fe.split('-').reverse().join('/') + ')'), { code: 400 });
      corr.fecha_operacion = fo || fe;
    }
    if (correccion.nombre) corr.nombre = String(correccion.nombre).trim().slice(0, 120);
    if (correccion.nif) { const n = reglaNif(correccion.nif); if (n.estado !== 'ok') throw Object.assign(new Error('El NIF corregido no es válido'), { code: 400 }); corr.id = n.nif; }
    const reg = await c.one(`INSERT INTO fac_registros(tenant_id, entorno, factura_id, operacion, clave_idempotencia, correccion, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [t, f.entorno, f.id, operacion, crypto.randomUUID(), corr, user ? user.id : null]);
    await c.query(`INSERT INTO fac_registro_eventos(tenant_id, entorno, registro_id, estado, via) VALUES ($1,$2,$3,'pendiente','app')`, [t, f.entorno, reg.id]);
    await log(c, t, f.entorno, { user, accion: operacion, factura: Number(f.id), detalle: { numero: f.numero, motivo: String(motivo || '').slice(0, 300), correccion: corr }, req });
    return Number(reg.id);
  });
  const env = await enviarRegistro(tenant, r).catch(err => ({ ok: false, error: err.message }));
  return { registroId: r, envio: env };
}

// Reintento a mano (botón «Reintentar»): vuelve a mandar lo que esté en error
export async function reintentar(tenant, user, registroId) {
  const D = await datosRegistro(tenant.id, registroId);
  if (!D) throw Object.assign(new Error('No existe ese envío'), { code: 404 });
  await fac(tenant.id, c => log(c, tenant.id, D.f.entorno, { user, accion: 'reintentar', factura: Number(D.f.id), detalle: { registro: Number(registroId) } }));
  return enviarRegistro(tenant, registroId);
}

// ---------- Cobros ----------
export async function apuntarCobro(tenant, user, facturaId, { fecha, importe, forma = '', referencia = '', anula = null }) {
  const t = tenant.id;
  return fac(t, async c => {
    const f = await c.one('SELECT * FROM fac_facturas WHERE tenant_id=$1 AND id=$2', [t, facturaId]);
    if (!f) throw Object.assign(new Error('No existe esa factura'), { code: 404 });
    let cent, a = null;
    if (anula) {
      a = await c.one('SELECT * FROM fac_cobros WHERE factura_id=$1 AND id=$2', [f.id, anula]);
      if (!a || a.anula_a) throw Object.assign(new Error('Ese cobro no se puede anular'), { code: 400 });
      if (await c.one('SELECT 1 FROM fac_cobros WHERE anula_a=$1', [a.id])) throw Object.assign(new Error('Ese cobro ya está anulado'), { code: 409 });
      cent = -Number(a.importe_cent);
    } else {
      cent = Math.round(parseFloat(String(importe).replace(',', '.')) * 100);
      if (!Number.isFinite(cent) || cent === 0) throw Object.assign(new Error('Importe no válido'), { code: 400 });
    }
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(fecha || '')) ? fecha : hoyMadrid();
    const r = await c.one(`INSERT INTO fac_cobros(tenant_id, entorno, factura_id, fecha, importe_cent, forma, referencia, anula_a, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [t, f.entorno, f.id, dia, cent, String(forma).slice(0, 40), String(referencia).slice(0, 80), a ? a.id : null, user ? user.id : null]);
    await log(c, t, f.entorno, { user, accion: a ? 'cobro_anular' : 'cobro', factura: Number(f.id), detalle: { importe: cent, forma } });
    return Number(r.id);
  });
}

// ---------- XML propios (copia que no depende del proveedor) ----------
const dirXml = () => path.resolve(config.mediosDir, 'facturacion');
// La respuesta de /verifactu/downloadXML no está documentada: puede ser el XML, un ZIP o un JSON con el XML (texto o base64).
// Se prueba con la serie que devolvió Verifacti y con la nuestra; los fallos se reintentan cada 15 min y el último se enseña en Preparación.
const fallosXml = new Map();
export const ultimoFalloXml = t => fallosXml.get('t' + t) || null;
function xmlDeRespuesta(res) {
  if (res.bytes && res.bytes[0] === 0x50 && res.bytes[1] === 0x4b) return { buf: res.bytes, ext: 'zip' };
  if (res.datos) {
    const textos = [];
    const recorre = (v, prof) => { if (prof > 4 || v == null) return; if (typeof v === 'string') textos.push(v); else if (typeof v === 'object') for (const x of Object.values(v)) recorre(x, prof + 1); };
    recorre(res.datos, 0);
    const xml = textos.find(x => /^\s*</.test(x));
    if (xml) return { buf: Buffer.from(xml, 'utf8'), ext: 'xml' };
    for (const x of textos.filter(x => x.length > 40 && /^[A-Za-z0-9+/=\s]+$/.test(x))) {
      const dec = Buffer.from(x, 'base64');
      if (dec[0] === 0x50 && dec[1] === 0x4b) return { buf: dec, ext: 'zip' };
      if (/^\s*</.test(dec.toString('utf8', 0, 200))) return { buf: dec, ext: 'xml' };
    }
    return null;
  }
  const txt = res.crudo || (res.bytes ? res.bytes.toString('utf8') : '');
  return /^\s*</.test(txt) ? { buf: Buffer.from(txt, 'utf8'), ext: 'xml' } : null;
}
export async function guardarXmls(tenant, limite = 20) {
  const t = tenant.id;
  const pend = await fac(t, async c => c.q(`SELECT e.registro_id, e.factura_id, e.serie_proveedor, f.serie, f.num_secuencia, f.numero, f.entorno, f.fecha_expedicion FROM fac_estado_actual e JOIN fac_facturas f ON f.id=e.factura_id
    WHERE e.tenant_id=$1 AND e.estado IN ('aceptado','aceptado_errores') AND NOT EXISTS (SELECT 1 FROM fac_xml x WHERE x.registro_id=e.registro_id) ORDER BY e.registro_id LIMIT $2`, [t, limite]));
  let n = 0;
  const hechas = new Map();
  for (const p of pend) {
    const fr = fallosXml.get(p.registro_id);
    if (fr && Date.now() - fr < 15 * 60000) continue;
    const prov = await proveedorDe(tenant, p.entorno); if (prov.error) break;
    const num = String(p.num_secuencia).padStart(4, '0');
    const series = [...new Set([p.serie_proveedor, p.serie].filter(Boolean))];
    let got = null, ultimo = null;
    for (const serie of series) {
      const k = p.entorno + '|' + serie + '|' + num;
      if (hechas.has(k)) { got = hechas.get(k); break; }
      const res = await prov.api.descargarXML({ serie, numero: num });
      ultimo = { serie, numero: num, http: res.http, error: res.error, tipo: res.tipo, muestra: String(res.crudo || '').slice(0, 160) };
      if (!res.ok) continue;
      got = xmlDeRespuesta(res);
      if (got) { hechas.set(k, got); break; }
      ultimo.error = 'Respuesta sin XML reconocible';
    }
    if (!got) {
      fallosXml.set(p.registro_id, Date.now());
      fallosXml.set('t' + t, Object.assign({ cuando: new Date().toISOString(), factura: p.numero }, ultimo || {}));
      continue;
    }
    const fe = String(p.fecha_expedicion instanceof Date ? p.fecha_expedicion.toISOString() : p.fecha_expedicion).slice(0, 10);
    const rel = path.join(String(t), p.entorno, fe.slice(0, 4), fe.slice(5, 7), p.serie + '-' + num + '_r' + p.registro_id + '.' + got.ext);
    await fsp.mkdir(path.dirname(path.join(dirXml(), rel)), { recursive: true });
    await fsp.writeFile(path.join(dirXml(), rel), got.buf);
    const sha = crypto.createHash('sha256').update(got.buf).digest('hex');
    await fac(t, async c => c.query('INSERT INTO fac_xml(tenant_id, entorno, factura_id, registro_id, archivo, sha256, bytes) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (registro_id) DO NOTHING',
      [t, p.entorno, p.factura_id, p.registro_id, rel, sha, got.buf.length]));
    fallosXml.delete(p.registro_id);
    n++;
  }
  return n;
}
// Cuadre: registros aceptados frente a XML guardados (aviso si no cuadra un día después)
export async function cuadreXml(tenant, entorno) {
  return fac(tenant.id, async c => c.one(`SELECT
      (SELECT count(*)::int FROM fac_estado_actual e WHERE e.tenant_id=$1 AND e.entorno=$2 AND e.estado IN ('aceptado','aceptado_errores')) AS aceptados,
      (SELECT count(*)::int FROM fac_xml x WHERE x.tenant_id=$1 AND x.entorno=$2) AS xml,
      (SELECT count(*)::int FROM fac_estado_actual e WHERE e.tenant_id=$1 AND e.entorno=$2 AND e.estado IN ('aceptado','aceptado_errores') AND e.creado < now() - interval '1 day'
        AND NOT EXISTS (SELECT 1 FROM fac_xml x WHERE x.registro_id=e.registro_id)) AS atrasados`, [tenant.id, entorno]));
}
// OneDrive: 01_TALLERES REYMAN/FACTURACION/VERIFACTU/<año>/<mes>/ (flujo «documentos a OneDrive», ids «fx<id>»)
export async function xmlPendientesOneDrive(t) {
  const rs = await fac(t, async c => c.q("SELECT x.id, x.archivo, x.entorno FROM fac_xml x WHERE x.tenant_id=$1 AND x.copiado_en IS NULL ORDER BY x.id LIMIT 100", [t])).catch(() => []);
  return rs.map(x => { const p = x.archivo.split(path.sep); return { id: 'fx' + x.id, ruta: 'FACTURACION/VERIFACTU/' + (x.entorno === 'test' ? 'PRUEBAS/' : '') + p[2] + '/' + p[3] + '/' + p[4] }; });
}
export async function xmlArchivo(t, id, reply) {
  const x = await fac(t, async c => c.one('SELECT * FROM fac_xml WHERE tenant_id=$1 AND id=$2', [t, id]));
  const buf = x ? await fsp.readFile(path.join(dirXml(), x.archivo)).catch(() => null) : null;
  if (!buf) return reply.code(404).send({ ok: false, error: 'No existe' });
  return reply.header('Content-Type', x.archivo.endsWith('.zip') ? 'application/zip' : 'application/xml').send(buf);
}
export async function xmlCopiado(t, id, ruta, reply) {
  if (!String(ruta).startsWith('FACTURACION/VERIFACTU/')) return reply.code(400).send({ ok: false, error: 'Ruta no válida' });
  const r = await fac(t, async c => c.one('UPDATE fac_xml SET copiado_en=now(), ruta_onedrive=$3 WHERE tenant_id=$1 AND id=$2 RETURNING id', [t, id, ruta]));
  if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
  return { ok: true };   // el XML se queda también en el servidor (copia propia)
}

// ---------- Tarea de cada minuto: cola de envíos, consultas de respaldo y XML ----------
export async function tareaFacturacion(tenant) {
  const t = tenant.id;
  const hay = await fac(t, async c => c.one('SELECT 1 FROM fac_registros WHERE tenant_id=$1 LIMIT 1', [t])).catch(() => null);
  if (!hay) return;
  const cola = await fac(t, async c => c.q(`SELECT registro_id, estado, creado, reintentar_en, uuid_proveedor, codigo_error FROM fac_estado_actual WHERE tenant_id=$1 AND (
      (estado='pendiente' AND creado < now() - interval '30 seconds')
      OR (estado='error_envio' AND reintentar_en IS NOT NULL AND reintentar_en <= now())
      OR (estado='enviado' AND creado < now() - interval '90 seconds')) ORDER BY registro_id LIMIT 30`, [t]));
  for (const r of cola) {
    if (r.estado === 'enviado') await consultarRegistro(tenant, Number(r.registro_id)).catch(() => null);
    else await enviarRegistro(tenant, Number(r.registro_id)).catch(() => null);
  }
  await guardarXmls(tenant).catch(() => null);
}
