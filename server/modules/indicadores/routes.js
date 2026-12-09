// Indicadores de taller: ocupación, eficiencia y productividad por mecánico, semana y mes.
//  - Horas fichadas: fichaje por trabajo de la app (fichajes; ot_id 'NP' = tiempo no productivo).
//  - Horas vendidas: líneas de mano de obra de GemiCar (indicadores_vendidas, ots_horas_vendidas.csv desde OFICINA2),
//    en el mes en que la OT se factura o se cierra. Se reparten entre los mecánicos según lo que ha fichado cada uno en esa OT.
//  - Presencia: turnos de Jornada (jornada_calendario) − festivos − ausencias (indicadores_ausencias).
//    Para meses sin turnos, administración puede poner las horas de presencia del taller a mano (indicadores_meses).
// Sin IA ni coste. Solo administración y oficina (indicadores.ver). Los mecánicos no los ven.
import PDFDocument from 'pdfkit';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { enviarCorreo } from '../../n8n.js';
import { notificar } from '../../push.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { minutosTeoricos } from '../jornada/calculo.js';
import { diaLocal } from '../../horario.js';
import { NO_PRODUCTIVO, npEtiquetas } from '../tiempos/routes.js';

export const modulo = { id: 'indicadores', corto: 'KPIs', titulo: 'Indicadores', icono: 'chart', orden: 27, menu: true, permisos: ['indicadores.ver'] };

// ---------- Configuración (tenants.config.indicadores) ----------
const BASE = { objetivo: 85, ambar: 75, precioHora: 56.5, usuarios: null, inicio: null, desvioPct: 25, desvioH: 0.5, informe: { activo: true, email: '' } };
export function configDe(tenant) {
  const c = ((tenant && tenant.config) || {}).indicadores || {};
  return Object.assign({}, BASE, c, { informe: Object.assign({}, BASE.informe, c.informe || {}) });
}

// ---------- Utilidades de fechas ----------
const DIA = /^\d{4}-\d\d-\d\d$/;
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const lunes = d => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
const finMes = mes => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const mesAnterior = mes => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 7); };
const h2 = min => Math.round(min / 60 * 100) / 100;
const pct = (a, b) => b > 0 ? Math.round(a / b * 1000) / 10 : null;

// Periodo a partir de la consulta: ?mes=YYYY-MM | ?semana=YYYY-MM-DD (cualquier día de la semana) | ?desde&hasta
export function periodo(qs = {}) {
  const hoy = diaLocal(new Date());
  if (DIA.test(qs.desde || '') && DIA.test(qs.hasta || '') && qs.desde <= qs.hasta) return { desde: qs.desde, hasta: qs.hasta, tipo: 'rango', etiqueta: qs.desde + ' a ' + qs.hasta };
  if (DIA.test(qs.semana || '')) { const l = lunes(qs.semana); return { desde: l, hasta: sumaDias(l, 6), tipo: 'semana', etiqueta: 'Semana del ' + l.split('-').reverse().join('/') }; }
  const mes = /^\d{4}-\d\d$/.test(qs.mes || '') ? qs.mes : hoy.slice(0, 7);
  return { desde: mes + '-01', hasta: finMes(mes), tipo: 'mes', mes, etiqueta: mes };
}

// ---------- Mecánicos que entran en los indicadores ----------
export async function mecanicos(tenant) {
  const cfg = configDe(tenant);
  const us = await all(`SELECT u.id, u.nombre, u.activo, u.config, r.clave AS rol FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 ORDER BY u.nombre`, [tenant.id]);
  const conSit = u => (Array.isArray((u.config || {}).situaciones) && u.config.situaciones.length > 0) || !!(u.config || {}).mecanico;
  const posibles = us.filter(u => u.activo && !(u.config || {}).prueba && (conSit(u) || u.rol === 'mecanico'));
  const pruebas = new Set(us.filter(u => (u.config || {}).prueba).map(u => u.id));
  const incluidos = Array.isArray(cfg.usuarios) ? cfg.usuarios.map(Number).filter(i => !pruebas.has(i)) : posibles.filter(u => u.rol === 'mecanico').map(u => u.id);
  return { posibles: posibles.map(u => ({ id: u.id, nombre: u.nombre, situaciones: (u.config || {}).situaciones || [], incluido: incluidos.includes(u.id) })), ids: incluidos };
}

// ---------- Presencia ----------
const diaTxt = v => v instanceof Date ? v.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : String(v).slice(0, 10);
async function presenciaMin(tenantId, userIds, desde, hasta) {
  const hoy = diaLocal(new Date());
  const tope = hasta < hoy ? hasta : hoy; // no se cuenta presencia futura
  const fest = await one("SELECT filas FROM datasets WHERE tenant_id=$1 AND clave='festivos'", [tenantId]);
  const festivos = new Set(((fest && fest.filas) || []).map(r => String(r.fecha || r).slice(0, 10)));
  const cal = {};
  for (const c of await all('SELECT * FROM jornada_calendario WHERE tenant_id=$1 AND user_id = ANY($2) ORDER BY desde DESC, id DESC', [tenantId, userIds])) (cal[c.user_id] = cal[c.user_id] || []).push(c);
  const aus = await all(`SELECT user_id, desde, hasta, tipo, EXTRACT(EPOCH FROM (hora_hasta - hora_desde)) / 60 AS parcial FROM indicadores_ausencias WHERE tenant_id=$1 AND user_id = ANY($2) AND hasta >= $3 AND desde <= $4`, [tenantId, userIds, desde, hasta]);
  const out = {};
  for (const id of userIds) {
    const r = out[id] = { min: 0, ausenciaMin: 0, porDia: {} };
    for (let d = desde; d <= tope; d = sumaDias(d, 1)) {
      const m = minutosTeoricos(cal[id] || [], d, festivos);
      if (!m) continue;
      const delDia = aus.filter(a => a.user_id === id && diaTxt(a.desde) <= d && diaTxt(a.hasta) >= d);
      if (delDia.some(a => a.parcial == null)) { r.ausenciaMin += m; continue; }
      const p = Math.min(m, delDia.reduce((s, a) => s + Number(a.parcial || 0), 0)); // ausencia por horas: solo ese tramo
      r.ausenciaMin += p; r.min += m - p; r.porDia[d] = m - p;
    }
  }
  return out;
}

// ---------- Cálculo ----------
// Horas vendidas de la app (01/12/2026, sin GemiCar): la mano de obra de los albaranes de venta de la app (fecha: la de la factura
// si está facturado; si no, la del albarán). Se rehacen las del albarán cada vez; las de los anulados se quitan.
export async function vendidasApp(t) {
  const as = await all(`SELECT a.id, a.ot_ref, a.ot_num, a.matricula, a.lineas, a.dto_general, a.estado, coalesce(a.facturado_en, a.creado_en) AS fecha FROM albaranes_venta a WHERE a.tenant_id=$1`, [t]).catch(() => []);
  if (!as.length) return 0;
  const filas = [];
  for (const a of as) {
    if (a.estado === 'anulado') continue;
    const dia = new Date(a.fecha).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    (Array.isArray(a.lineas) ? a.lineas : []).forEach((l, i) => {
      if (!l || l.tipo !== 'mo') return;
      const imp = num(l.uds) * num(l.precio) * (1 - num(l.dto) / 100) * (1 - num(a.dto_general) / 100);
      filas.push({ id_ot: String(a.ot_ref || ''), id_linea: 'alb' + a.id + ':' + i, num_ot: a.ot_num || '', matricula: String(a.matricula || '').toUpperCase(), mes: dia.slice(0, 7), fecha: dia,
        codigo: l.codigo_mo || '', descripcion: String(l.desc || '').slice(0, 200), tipo: 'MO', tipo_desc: 'Mano de obra (app)', horas: num(l.uds), importe: Math.round(imp * 100) / 100 });
    });
  }
  await q(`DELETE FROM indicadores_vendidas v WHERE v.tenant_id=$1 AND v.id_linea LIKE 'alb%:%' AND NOT (v.id_linea = ANY($2))`, [t, filas.map(f => f.id_linea)]);
  if (filas.length) await q(`INSERT INTO indicadores_vendidas(tenant_id,id_ot,id_linea,num_ot,matricula,mes,fecha,codigo,descripcion,tipo,tipo_desc,horas,importe)
    SELECT $1, x.id_ot, x.id_linea, x.num_ot, x.matricula, x.mes, x.fecha::date, x.codigo, x.descripcion, x.tipo, x.tipo_desc, x.horas, x.importe
    FROM jsonb_to_recordset($2::jsonb) AS x(id_ot text, id_linea text, num_ot text, matricula text, mes text, fecha text, codigo text, descripcion text, tipo text, tipo_desc text, horas numeric, importe numeric)
    ON CONFLICT (tenant_id, id_ot, id_linea) DO UPDATE SET mes=EXCLUDED.mes, fecha=EXCLUDED.fecha, horas=EXCLUDED.horas, importe=EXCLUDED.importe, descripcion=EXCLUDED.descripcion, num_ot=EXCLUDED.num_ot`,
    [t, JSON.stringify(filas)]);
  return filas.length;
}

export async function calcular(tenant, { desde, hasta, usuario = null, tipo = '' }) {
  await vendidasApp(tenant.id).catch(() => 0);
  const cfg = configDe(tenant), t = tenant.id;
  const mec = await mecanicos(tenant);
  let ids = mec.ids;
  const nombres = Object.fromEntries(mec.posibles.map(m => [m.id, m.nombre]));
  if (usuario) ids = ids.filter(i => i === Number(usuario));

  // Fichajes del periodo (por día de inicio, hora de Madrid)
  const fich = await all(`SELECT id, user_id, ot_id, ot_num, matricula, linea_id, linea_txt, inicio, fin, cierre, origen,
      (inicio AT TIME ZONE 'Europe/Madrid')::date::text AS dia, EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60 AS min
    FROM fichajes WHERE tenant_id=$1 AND NOT anulado AND (inicio AT TIME ZONE 'Europe/Madrid')::date BETWEEN $2 AND $3 ORDER BY inicio`, [t, desde, hasta]);

  // Horas vendidas del periodo (por fecha de factura o cierre) y su reparto por lo fichado en cada OT (en cualquier fecha)
  const vend = await all(`SELECT id_ot, num_ot, matricula, fecha::text, tipo, tipo_desc, horas::float, importe::float FROM indicadores_vendidas
    WHERE tenant_id=$1 AND fecha BETWEEN $2 AND $3 AND ($4 = '' OR tipo = $4)`, [t, desde, hasta, tipo || '']);
  const vendOT = {};
  for (const v of vend) { const o = vendOT[v.id_ot] = vendOT[v.id_ot] || { id_ot: v.id_ot, num_ot: v.num_ot, matricula: v.matricula, fecha: v.fecha, horas: 0, importe: 0 }; o.horas += v.horas; o.importe += v.importe; if (v.fecha > o.fecha) o.fecha = v.fecha; }
  const otIds = Object.keys(vendOT);
  const fichOT = otIds.length ? await all(`SELECT ot_id, user_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::float AS min FROM fichajes
    WHERE tenant_id=$1 AND NOT anulado AND ot_id = ANY($2) GROUP BY ot_id, user_id`, [t, otIds]) : [];
  const porOT = {};
  for (const f of fichOT) (porOT[f.ot_id] = porOT[f.ot_id] || {})[f.user_id] = f.min;
  const vendUser = {}, vendSinFichar = { h: 0, ots: 0 };
  let vendTotal = 0, importeTotal = 0;
  const desvios = [];
  for (const o of Object.values(vendOT)) {
    vendTotal += o.horas; importeTotal += o.importe;
    const reparto = porOT[o.id_ot] || {};
    const totalMin = Object.values(reparto).reduce((a, b) => a + b, 0);
    if (!totalMin) { vendSinFichar.h += o.horas; vendSinFichar.ots++; continue; }
    for (const [uid, m] of Object.entries(reparto)) vendUser[uid] = (vendUser[uid] || 0) + o.horas * m / totalMin;
    const fh = totalMin / 60, dif = fh - o.horas;
    // OT con desvío: lo fichado supera a lo vendido en más del 25 % o en más de 0,5 h (con un mínimo de 15 min para no llenar de ruido)
    if (dif >= 0.25 && (o.horas <= 0 || dif / o.horas * 100 > cfg.desvioPct || dif > cfg.desvioH)) {
      desvios.push({ ot: o.num_ot || o.id_ot, id_ot: o.id_ot, matricula: o.matricula, fecha: o.fecha, mecanicos: Object.keys(reparto).map(u => nombres[u] || 'Otro').join(', '),
        vendidas: Math.round(o.horas * 100) / 100, fichadas: Math.round(fh * 100) / 100, diferencia: Math.round(dif * 100) / 100, pct: o.horas > 0 ? Math.round(dif / o.horas * 100) : null });
    }
  }
  desvios.sort((a, b) => b.diferencia - a.diferencia);

  const pres = await presenciaMin(t, ids, desde, hasta);
  const npKeys = Object.keys(NO_PRODUCTIVO);
  const filas = ids.map(id => {
    const mios = fich.filter(f => f.user_id === id);
    const otMin = mios.filter(f => f.ot_id !== 'NP').reduce((a, f) => a + Number(f.min), 0);
    const np = {}; for (const k of npKeys) np[k] = 0;
    for (const f of mios.filter(f => f.ot_id === 'NP')) np[f.linea_id] = (np[f.linea_id] || 0) + Number(f.min);
    const npMin = Object.values(np).reduce((a, b) => a + b, 0);
    const presMin = pres[id] ? pres[id].min : 0;
    const vendidas = vendUser[id] || 0;
    // Semanas: productividad y ocupación de cada semana del periodo
    const semanas = {};
    for (let d = lunes(desde); d <= hasta; d = sumaDias(d, 7)) semanas[d] = { semana: d, presMin: 0, otMin: 0 };
    for (const [d, m] of Object.entries((pres[id] || {}).porDia || {})) { const s = semanas[lunes(d)]; if (s) s.presMin += m; }
    for (const f of mios.filter(f => f.ot_id !== 'NP')) { const s = semanas[lunes(f.dia)]; if (s) s.otMin += Number(f.min); }
    return {
      id, nombre: nombres[id] || '#' + id,
      presencia: h2(presMin), ausencia: h2(pres[id] ? pres[id].ausenciaMin : 0), fichadasOT: h2(otMin), noProductivo: h2(npMin), vendidas: Math.round(vendidas * 100) / 100,
      ocupacion: pct(otMin, presMin), ocupacionTotal: pct(otMin + npMin, presMin), eficiencia: pct(vendidas * 60, otMin), productividad: pct(vendidas * 60, presMin),
      np: Object.fromEntries(Object.entries(np).filter(([, m]) => m > 0).map(([k, m]) => [k, h2(m)])),
      autos: mios.filter(f => f.cierre === 'auto').length,
      semanas: Object.values(semanas).map(s => ({ semana: s.semana, presencia: h2(s.presMin), fichadas: h2(s.otMin), ocupacion: pct(s.otMin, s.presMin) }))
    };
  });

  const tot = filas.reduce((a, f) => ({ p: a.p + f.presencia, o: a.o + f.fichadasOT, n: a.n + f.noProductivo }), { p: 0, o: 0, n: 0 });
  // Presencia del taller: la de los turnos o, si administración la ha puesto a mano para ese mes, esa
  let presTaller = tot.p, presManual = false;
  const mes = desde.slice(0, 7);
  if (!usuario && desde === mes + '-01' && hasta === finMes(mes)) {
    const m = await one('SELECT presencia_h::float, coste_personal::float FROM indicadores_meses WHERE tenant_id=$1 AND mes=$2', [t, mes]);
    if (m && m.presencia_h) { presTaller = m.presencia_h; presManual = true; }
  }
  const vendidasTaller = usuario ? (vendUser[usuario] || 0) : vendTotal;
  const autos = fich.filter(f => f.cierre === 'auto' && ids.includes(f.user_id)).length;
  const npTaller = {};
  for (const f of filas) for (const [k, v] of Object.entries(f.np)) npTaller[k] = Math.round(((npTaller[k] || 0) + v) * 100) / 100;
  return {
    desde, hasta,
    resumen: {
      vendidas: Math.round(vendidasTaller * 100) / 100, fichadasOT: Math.round(tot.o * 100) / 100, noProductivo: Math.round(tot.n * 100) / 100,
      presencia: Math.round(presTaller * 100) / 100, presenciaManual: presManual,
      ocupacion: pct(tot.o, tot.p), eficiencia: pct(ids.reduce((a, i) => a + (vendUser[i] || 0), 0), tot.o), productividad: pct(vendidasTaller, presTaller),
      sinFichar: { horas: Math.round(vendSinFichar.h * 100) / 100, ots: vendSinFichar.ots }, ots: otIds.length, cierresAuto: autos, np: npTaller
    },
    mecanicos: filas, desvios,
    facturacion: { horas: Math.round(vendidasTaller * 100) / 100, precio: cfg.precioHora, importe: Math.round(vendidasTaller * cfg.precioHora * 100) / 100, importeGemiCar: Math.round(importeTotal * 100) / 100 }
  };
}

const semaforo = (cfg, v) => v == null ? 'gris' : v >= cfg.objetivo ? 'verde' : v >= cfg.ambar ? 'ambar' : 'rojo';

async function evolucion(tenant, meses = 12) {
  const hoy = diaLocal(new Date()).slice(0, 7), out = [];
  let m = hoy;
  for (let i = 0; i < meses; i++) { out.unshift(m); m = mesAnterior(m); }
  const filas = [];
  for (const mes of out) {
    const r = await calcular(tenant, { desde: mes + '-01', hasta: finMes(mes) });
    filas.push({ mes, vendidas: r.resumen.vendidas, presencia: r.resumen.presencia, productividad: r.resumen.productividad, manual: r.resumen.presenciaManual });
  }
  return filas;
}

// ---------- Ingesta de las horas vendidas (OFICINA2 → n8n → app) ----------
// Cada envío trae uno o varios meses completos: se sustituyen las líneas de esos meses.
const num = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
export async function guardarVendidas(tenantId, filas) {
  const validas = (filas || []).map(f => ({
    id_ot: String(f.idOT || '').trim(), id_linea: String(f.idLinea || '').trim(), num_ot: String(f.NumOT || '').trim(), matricula: String(f.Matricula || '').trim().toUpperCase(),
    mes: String(f.Mes || '').trim(), fecha: String(f.Fecha || '').trim().slice(0, 10), codigo: String(f.Codigo || '').trim(), descripcion: String(f.Descripcion || '').trim().slice(0, 200),
    tipo: String(f.TipoArticulo || '').trim(), tipo_desc: String(f.TipoDesc || '').trim(), horas: num(f.Horas), importe: num(f.Importe)
  })).filter(f => f.id_ot && f.id_linea && /^\d{4}-\d\d$/.test(f.mes) && DIA.test(f.fecha));
  const meses = [...new Set(validas.map(f => f.mes))];
  if (!meses.length) return { filas: 0, meses: [] };
  const c = await (await import('../../db.js')).pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM indicadores_vendidas WHERE tenant_id=$1 AND mes = ANY($2)', [tenantId, meses]);
    for (let i = 0; i < validas.length; i += 500) {
      const lote = validas.slice(i, i + 500);
      await c.query(`INSERT INTO indicadores_vendidas(tenant_id,id_ot,id_linea,num_ot,matricula,mes,fecha,codigo,descripcion,tipo,tipo_desc,horas,importe)
        SELECT $1, x.id_ot, x.id_linea, x.num_ot, x.matricula, x.mes, x.fecha::date, x.codigo, x.descripcion, x.tipo, x.tipo_desc, x.horas, x.importe
        FROM jsonb_to_recordset($2::jsonb) AS x(id_ot text, id_linea text, num_ot text, matricula text, mes text, fecha text, codigo text, descripcion text, tipo text, tipo_desc text, horas numeric, importe numeric)
        ON CONFLICT (tenant_id, id_ot, id_linea) DO UPDATE SET mes=EXCLUDED.mes, fecha=EXCLUDED.fecha, horas=EXCLUDED.horas, importe=EXCLUDED.importe, tipo=EXCLUDED.tipo, tipo_desc=EXCLUDED.tipo_desc, descripcion=EXCLUDED.descripcion`,
        [tenantId, JSON.stringify(lote)]);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  return { filas: validas.length, meses };
}

// ---------- PDF del informe mensual ----------
async function pdfMes(tenant, mes) {
  const cfg = configDe(tenant);
  const r = await calcular(tenant, { desde: mes + '-01', hasta: finMes(mes) });
  const ant = await calcular(tenant, { desde: mesAnterior(mes) + '-01', hasta: finMes(mesAnterior(mes)) });
  const coste = await one('SELECT coste_personal::float FROM indicadores_meses WHERE tenant_id=$1 AND mes=$2', [tenant.id, mes]);
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: 'Indicadores de taller ' + mes, Author: tenant.nombre } });
  const trozos = []; doc.on('data', b => trozos.push(b));
  const fin = new Promise(res => doc.on('end', () => res(Buffer.concat(trozos))));
  const P = v => v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
  const H = v => (Number(v) || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h';
  const COL = { verde: '#1b7f3b', ambar: '#b26a00', rojo: '#c0392b', gris: '#777777' };
  doc.fontSize(18).fillColor('#005898').text(tenant.nombre + ' · Indicadores de taller', { continued: false });
  doc.fontSize(11).fillColor('#333').text('Mes: ' + mes + (inicioPrueba(cfg, mes + '-01') ? '   ·   Datos en periodo de adaptación' : '')).moveDown(0.6);
  const s = r.resumen, sa = ant.resumen;
  doc.fontSize(12).fillColor('#000').text('Resumen del mes', { underline: true }).moveDown(0.3).fontSize(10);
  doc.text(`Horas vendidas: ${H(s.vendidas)}   ·   Fichadas en OT: ${H(s.fichadasOT)}   ·   No productivo: ${H(s.noProductivo)}   ·   Presencia: ${H(s.presencia)}${s.presenciaManual ? ' (puesta a mano)' : ''}`);
  for (const [k, t] of [['ocupacion', 'Ocupación'], ['eficiencia', 'Eficiencia'], ['productividad', 'Productividad']]) {
    doc.fillColor(k === 'productividad' ? COL[semaforo(cfg, s[k])] : '#000').text(`${t}: ${P(s[k])}   (mes anterior ${P(sa[k])})`);
  }
  doc.fillColor('#000').text(`Objetivo de productividad: ${cfg.objetivo} %.   Horas vendidas sin fichajes en la app: ${H(s.sinFichar.horas)} en ${s.sinFichar.ots} OT.   Fichajes con cierre automático: ${s.cierresAuto}.`).moveDown(0.6);
  doc.fontSize(12).text('Por mecánico', { underline: true }).moveDown(0.3).fontSize(9);
  for (const m of r.mecanicos) {
    doc.fillColor('#000').text(`${m.nombre}: presencia ${H(m.presencia)} · fichado OT ${H(m.fichadasOT)} · no productivo ${H(m.noProductivo)} · vendidas ${H(m.vendidas)} · ocupación ${P(m.ocupacion)} · eficiencia ${P(m.eficiencia)} · `, { continued: true })
      .fillColor(COL[semaforo(cfg, m.productividad)]).text(`productividad ${P(m.productividad)}`);
    const np = Object.entries(m.np).map(([k, v]) => (npEtiquetas(tenant)[k] || k) + ' ' + H(v)).join(' · ');
    if (np) doc.fillColor('#555').text('   No productivo: ' + np);
  }
  doc.moveDown(0.6).fillColor('#000').fontSize(12).text('Facturación de mano de obra', { underline: true }).moveDown(0.3).fontSize(10);
  doc.text(`${H(r.facturacion.horas)} × ${cfg.precioHora.toLocaleString('es-ES')} €/h = ${r.facturacion.importe.toLocaleString('es-ES', { maximumFractionDigits: 2 })} €` +
    (coste && coste.coste_personal ? `   ·   Coste de personal: ${coste.coste_personal.toLocaleString('es-ES')} €   ·   Diferencia: ${(r.facturacion.importe - coste.coste_personal).toLocaleString('es-ES', { maximumFractionDigits: 2 })} €` : '   ·   Coste de personal sin introducir')).moveDown(0.6);
  doc.fontSize(12).text('OT con desvío (fichado > vendido)', { underline: true }).moveDown(0.3).fontSize(9);
  if (!r.desvios.length) doc.text('Ninguna.');
  for (const d of r.desvios.slice(0, 25)) doc.text(`OT ${d.ot} · ${d.matricula} · ${d.mecanicos} · vendidas ${H(d.vendidas)} · fichadas ${H(d.fichadas)} · +${H(d.diferencia)}${d.pct != null ? ' (' + d.pct + ' %)' : ''}`);
  doc.end();
  return { pdf: await fin, r };
}
const inicioPrueba = (cfg, desde) => !!cfg.inicio && desde < sumaDias(cfg.inicio, 31);

// ---------- CSV (Excel) ----------
const csv = filas => '﻿' + filas.map(f => f.map(v => { const s = String(v == null ? '' : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';')).join('\r\n');
const dec = v => v == null ? '' : String(Math.round(v * 100) / 100).replace('.', ',');

// ---------- Rutas ----------
export function registrar(app) {
  const ver = { preHandler: requiere('indicadores.ver') }, conf = { preHandler: requiere('indicadores.config') };
  // ausencias: también desde Plan → Carga («➕ Ausencia» en el detalle del día), quien gestiona la planificación
  const confAus = { preHandler: async (req, reply) => { await requiere(null)(req, reply); if (reply.sent) return reply;
    req.gestionAus = tiene(req.user.permisos, 'indicadores.config') || tiene(req.user.permisos, 'plan.ver');
    // el mecánico apunta (y quita) solo las suyas, de hoy en adelante
    if (!req.gestionAus && !tiene(req.user.permisos, 'plan.propio')) return reply.code(403).send({ ok: false, error: 'No tienes permiso para esto' }); } };

  app.get('/api/indicadores', ver, async req => {
    const p = periodo(req.query || {}), cfg = configDe(req.tenant);
    const r = await calcular(req.tenant, { desde: p.desde, hasta: p.hasta, usuario: Number((req.query || {}).usuario) || null, tipo: String((req.query || {}).tipo || '') });
    let anterior = null;
    if (p.tipo === 'mes') { const ma = mesAnterior(p.mes); anterior = (await calcular(req.tenant, { desde: ma + '-01', hasta: finMes(ma), usuario: Number((req.query || {}).usuario) || null, tipo: String((req.query || {}).tipo || '') })).resumen; }
    else if (p.tipo === 'semana') anterior = (await calcular(req.tenant, { desde: sumaDias(p.desde, -7), hasta: sumaDias(p.hasta, -7), usuario: Number((req.query || {}).usuario) || null })).resumen;
    const tipos = await all(`SELECT tipo, max(tipo_desc) AS t, sum(horas)::float h FROM indicadores_vendidas WHERE tenant_id=$1 AND fecha > now() - interval '400 days' AND tipo<>'' GROUP BY tipo ORDER BY h DESC`, [req.tenant.id]);
    const meses = p.tipo === 'mes' ? await one('SELECT coste_personal::float, presencia_h::float, nota FROM indicadores_meses WHERE tenant_id=$1 AND mes=$2', [req.tenant.id, p.mes]) : null;
    const ultima = await one('SELECT max(fecha)::text AS f, count(*)::int n FROM indicadores_vendidas WHERE tenant_id=$1', [req.tenant.id]);
    const mec = await mecanicos(req.tenant);
    return { ok: true, periodo: p, ...r, anterior, mes: meses, tipos: tipos.map(x => ({ k: x.tipo, t: x.t || x.tipo })),
      config: { objetivo: cfg.objetivo, ambar: cfg.ambar, precioHora: cfg.precioHora, desvioPct: cfg.desvioPct, desvioH: cfg.desvioH, informe: cfg.informe, inicio: cfg.inicio },
      prueba: inicioPrueba(cfg, p.desde), vendidasDatos: { hasta: ultima.f, lineas: ultima.n }, mecanicosTodos: mec.posibles, puedeConfig: req.user && (await import('../../permisos.js')).tiene(req.user.permisos, 'indicadores.config'),
      noProductivo: npEtiquetas(req.tenant) };
  });

  app.get('/api/indicadores/evolucion', ver, async req => ({ ok: true, objetivo: configDe(req.tenant).objetivo, meses: await evolucion(req.tenant, Math.min(24, Number((req.query || {}).meses) || 12)) }));

  // Excel: tabla de OT (vendido frente a fichado) y fichajes del periodo
  app.get('/api/indicadores/exportar-ot.csv', ver, async (req, reply) => {
    const p = periodo(req.query || {});
    const filas = await all(`SELECT v.id_ot, max(v.num_ot) num, max(v.matricula) mat, max(v.fecha)::text fecha, sum(v.horas)::float vendidas,
        (SELECT coalesce(sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 3600), 0) FROM fichajes f WHERE f.tenant_id=v.tenant_id AND f.ot_id=v.id_ot AND NOT f.anulado)::float fichadas,
        (SELECT string_agg(DISTINCT u.nombre, ', ') FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=v.tenant_id AND f.ot_id=v.id_ot AND NOT f.anulado) mecs
      FROM indicadores_vendidas v WHERE v.tenant_id=$1 AND v.fecha BETWEEN $2 AND $3 GROUP BY v.tenant_id, v.id_ot ORDER BY 4, 2`, [req.tenant.id, p.desde, p.hasta]);
    await auditar(req.tenant.id, req.user.id, 'indicadores_exportar', { que: 'ot', desde: p.desde, hasta: p.hasta });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="indicadores-ot-${p.desde}-${p.hasta}.csv"`)
      .send(csv([['OT', 'Matrícula', 'Fecha factura/cierre', 'Horas vendidas', 'Horas fichadas', 'Diferencia', 'Mecánicos'], ...filas.map(f => [f.num || f.id_ot, f.mat, f.fecha, dec(f.vendidas), dec(f.fichadas), dec(f.fichadas - f.vendidas), f.mecs || ''])]));
  });
  app.get('/api/indicadores/exportar-fichajes.csv', ver, async (req, reply) => {
    const p = periodo(req.query || {});
    const filas = await all(`SELECT u.nombre, f.ot_id, f.ot_num, f.matricula, f.linea_txt, f.inicio, f.fin, f.cierre, f.origen, EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 3600 AS h
      FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND NOT f.anulado AND (f.inicio AT TIME ZONE 'Europe/Madrid')::date BETWEEN $2 AND $3 ORDER BY f.inicio`, [req.tenant.id, p.desde, p.hasta]);
    const fh = d => d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '';
    await auditar(req.tenant.id, req.user.id, 'indicadores_exportar', { que: 'fichajes', desde: p.desde, hasta: p.hasta });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="indicadores-fichajes-${p.desde}-${p.hasta}.csv"`)
      .send(csv([['Mecánico', 'Tipo', 'OT', 'Matrícula', 'Trabajo / actividad', 'Inicio', 'Fin', 'Horas', 'Cierre', 'Origen'], ...filas.map(f => [f.nombre, f.ot_id === 'NP' ? 'No productivo' : 'OT', f.ot_num, f.matricula, f.linea_txt, fh(f.inicio), fh(f.fin), dec(Number(f.h)), f.cierre === 'auto' ? 'automático' : f.cierre, f.origen])]));
  });
  app.get('/api/indicadores/informe.pdf', ver, async (req, reply) => {
    const mes = /^\d{4}-\d\d$/.test((req.query || {}).mes || '') ? req.query.mes : diaLocal(new Date()).slice(0, 7);
    const { pdf } = await pdfMes(req.tenant, mes);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="indicadores-${mes}.pdf"`).send(pdf);
  });

  // Configuración: objetivo, precio, mecánicos incluidos, informe por correo
  app.put('/api/indicadores/config', conf, async (req, reply) => {
    const b = req.body || {}, act = ((req.tenant.config || {}).indicadores) || {};
    const n = (v, min, max, def) => { const x = Number(v); return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : def; };
    const cfg = configDe(req.tenant);
    const nueva = Object.assign({}, act, {
      objetivo: n(b.objetivo, 1, 200, cfg.objetivo), ambar: n(b.ambar, 1, 200, cfg.ambar), precioHora: n(b.precioHora, 0, 500, cfg.precioHora),
      desvioPct: n(b.desvioPct, 1, 500, cfg.desvioPct), desvioH: n(b.desvioH, 0, 24, cfg.desvioH),
      inicio: DIA.test(b.inicio || '') ? b.inicio : (act.inicio || diaLocal(new Date())),
      informe: { activo: b.informe ? !!b.informe.activo : cfg.informe.activo, email: b.informe && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.informe.email || '')) ? String(b.informe.email) : (b.informe && b.informe.email === '' ? '' : cfg.informe.email) }
    });
    if (Array.isArray(b.usuarios)) {
      const validos = new Set((await mecanicos(req.tenant)).posibles.map(m => m.id));
      nueva.usuarios = b.usuarios.map(Number).filter(i => validos.has(i));
    }
    if (nueva.ambar >= nueva.objetivo) return reply.code(400).send({ ok: false, error: 'El umbral ámbar tiene que ser menor que el objetivo' });
    await q(`UPDATE tenants SET config = jsonb_set(config, '{indicadores}', $1::jsonb) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'indicadores_config', { objetivo: nueva.objetivo, precioHora: nueva.precioHora, usuarios: nueva.usuarios });
    return { ok: true };
  });

  // Datos del mes: coste de personal y presencia del taller a mano (para meses sin turnos en la app)
  app.put('/api/indicadores/mes/:mes', conf, async (req, reply) => {
    const mes = req.params.mes; if (!/^\d{4}-\d\d$/.test(mes)) return reply.code(400).send({ ok: false, error: 'Mes no válido' });
    const b = req.body || {}, v = x => x === '' || x == null ? null : (Number.isFinite(Number(String(x).replace(',', '.'))) ? Number(String(x).replace(',', '.')) : null);
    const antes = await one('SELECT coste_personal::float, presencia_h::float FROM indicadores_meses WHERE tenant_id=$1 AND mes=$2', [req.tenant.id, mes]);
    await q(`INSERT INTO indicadores_meses(tenant_id,mes,coste_personal,presencia_h,nota,actualizado_por,updated_at) VALUES ($1,$2,$3,$4,$5,$6,now())
      ON CONFLICT (tenant_id,mes) DO UPDATE SET coste_personal=EXCLUDED.coste_personal, presencia_h=EXCLUDED.presencia_h, nota=EXCLUDED.nota, actualizado_por=EXCLUDED.actualizado_por, updated_at=now()`,
      [req.tenant.id, mes, v(b.coste_personal), v(b.presencia_h), String(b.nota || '').slice(0, 300), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'indicadores_mes', { mes, antes, despues: { coste_personal: v(b.coste_personal), presencia_h: v(b.presencia_h) } });
    return { ok: true };
  });

  // Ausencias (vacaciones, bajas, permisos) por trabajador
  app.get('/api/indicadores/ausencias', ver, async req => ({ ok: true, ausencias: await all(`SELECT a.id, a.user_id, u.nombre, a.desde::text, a.hasta::text, a.tipo, a.nota, to_char(a.hora_desde, 'HH24:MI') AS hora_desde, to_char(a.hora_hasta, 'HH24:MI') AS hora_hasta FROM indicadores_ausencias a JOIN users u ON u.id=a.user_id WHERE a.tenant_id=$1 AND a.hasta >= (now() - interval '400 days')::date ORDER BY a.desde DESC`, [req.tenant.id]) }));
  app.post('/api/indicadores/ausencias', confAus, async (req, reply) => {
    const b = req.body || {};
    const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2', [b.user_id, req.tenant.id]);
    if (!u) return reply.code(400).send({ ok: false, error: 'Elige el trabajador' });
    if (!req.gestionAus && u.id !== req.user.id) return reply.code(403).send({ ok: false, error: 'Solo puedes apuntar tus propias ausencias' });
    if (!req.gestionAus && b.tipo === 'vacaciones') return reply.code(400).send({ ok: false, error: 'Las vacaciones las apunta la oficina' });
    if (!req.gestionAus && String(b.desde || '') < diaLocal(new Date())) return reply.code(400).send({ ok: false, error: 'Solo de hoy en adelante. Para días pasados, díselo a la oficina' });
    if (!DIA.test(b.desde || '') || !DIA.test(b.hasta || '') || b.hasta < b.desde) return reply.code(400).send({ ok: false, error: 'Fechas no válidas' });
    if (!['vacaciones', 'baja', 'permiso', 'otro'].includes(b.tipo)) return reply.code(400).send({ ok: false, error: 'Tipo no válido' });
    // por horas (opcional): las dos o ninguna; solo ese tramo de cada día
    const HM = /^([01]?\d|2[0-3]):[0-5]\d$/, hd = String(b.hora_desde || '').trim(), hh = String(b.hora_hasta || '').trim();
    if ((hd || hh) && (!HM.test(hd) || !HM.test(hh) || hh.padStart(5, '0') <= hd.padStart(5, '0'))) return reply.code(400).send({ ok: false, error: 'Horas no válidas: pon la de inicio y la de fin (o ninguna para el día entero)' });
    const r = await one('INSERT INTO indicadores_ausencias(tenant_id,user_id,desde,hasta,tipo,nota,creado_por,hora_desde,hora_hasta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [req.tenant.id, u.id, b.desde, b.hasta, b.tipo, String(b.nota || '').slice(0, 200), req.user.id, hd || null, hh || null]);
    await auditar(req.tenant.id, req.user.id, 'indicadores_ausencia', { quien: u.nombre, desde: b.desde, hasta: b.hasta, tipo: b.tipo, horas: hd ? hd + '-' + hh : null });
    // la apunta el propio mecánico: aviso a la oficina (cuenta ya en la carga; si no procede, la quitan)
    if (!req.gestionAus) {
      const f = x => x.split('-').reverse().join('/');
      const titulo = '🩺 ' + u.nombre + ' ha apuntado una ausencia', detalle = (b.desde === b.hasta ? 'El ' + f(b.desde) : 'Del ' + f(b.desde) + ' al ' + f(b.hasta)) + (hd ? ', de ' + hd + ' a ' + hh : ', todo el día') + ' · ' + ({ vacaciones: 'vacaciones', baja: 'baja', permiso: 'permiso', otro: 'imprevisto / otro' }[b.tipo] || b.tipo) + (b.nota ? ' · ' + String(b.nota).slice(0, 200) : '') + '.\nYa se descuenta de su tiempo en Plan → Carga. Si no procede, quítala en el detalle del día (bloque gris) o en KPIs → Ajustes.';
      const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,'Ausencias',$4,'[]','pendiente') RETURNING id`, [req.tenant.id, titulo, detalle, 'aus:' + r.id]);
      notificar(req.tenant, { permiso: 'plan.ver' }, { titulo, cuerpo: detalle.split('\n')[0], url: '/#/avisos', tag: 'aviso-' + av.id }).catch(() => {});
    }
    return { ok: true, id: r.id };
  });
  app.delete('/api/indicadores/ausencias/:id', confAus, async (req, reply) => {
    const a = await one(`DELETE FROM indicadores_ausencias WHERE id=$1 AND tenant_id=$2 AND ($3 OR (user_id=$4 AND hasta >= $5::date)) RETURNING user_id, desde::text, hasta::text, tipo`, [req.params.id, req.tenant.id, !!req.gestionAus, req.user.id, diaLocal(new Date())]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe' });
    await auditar(req.tenant.id, req.user.id, 'indicadores_ausencia_borrada', a);
    return { ok: true };
  });

  // Enviar ahora el informe de un mes (prueba)
  app.post('/api/indicadores/enviar-informe', conf, async (req, reply) => {
    const mes = /^\d{4}-\d\d$/.test((req.body || {}).mes || '') ? req.body.mes : mesAnterior(diaLocal(new Date()).slice(0, 7));
    const r = await enviarInforme(req.tenant, mes);
    if (!r.ok) return reply.code(502).send(r);
    await auditar(req.tenant.id, req.user.id, 'indicadores_informe', { mes, para: r.para });
    return r;
  });

  // Ingesta (n8n): ots_horas_vendidas.csv
  app.post('/api/ingest/indicadores/vendidas', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body;
    const { parseCsv } = await import('../taller/routes.js');
    const filas = typeof b === 'string' ? parseCsv(b) : b && Array.isArray(b.filas) ? b.filas : b && typeof b.contenido === 'string' ? parseCsv(b.contenido) : null;
    if (!filas) return reply.code(400).send({ ok: false, error: 'Envía texto CSV, {contenido} o {filas}' });
    return { ok: true, ...await guardarVendidas(req.tenant.id, filas) };
  });
}

// ---------- Informe mensual por correo (día 1, desde talleresreyman@gmail.com vía n8n) ----------
async function destinatario(tenant) {
  const cfg = configDe(tenant);
  if (cfg.informe.email) return cfg.informe.email;
  // por defecto, el correo del primer administrador que lo tenga (José); si no, el del taller
  const u = await one(`SELECT u.config->>'email' AS email FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND r.clave='admin' AND coalesce(u.config->>'email','')<>'' ORDER BY u.id LIMIT 1`, [tenant.id]);
  return (u && u.email) || 'talleresreyman@gmail.com';
}
export async function enviarInforme(tenant, mes) {
  const { pdf, r } = await pdfMes(tenant, mes);
  const para = await destinatario(tenant);
  const s = r.resumen, P = v => v == null ? '—' : String(v).replace('.', ',') + ' %';
  const texto = `Indicadores del taller · ${mes}\n\nProductividad: ${P(s.productividad)} (objetivo ${configDe(tenant).objetivo} %)\nOcupación: ${P(s.ocupacion)}\nEficiencia: ${P(s.eficiencia)}\n\nHoras vendidas: ${String(s.vendidas).replace('.', ',')} h · Presencia: ${String(s.presencia).replace('.', ',')} h\n\nVa el detalle en PDF.\n\n${tenant.nombre}`;
  const e = await enviarCorreo(tenant, { para, asunto: `Indicadores del taller · ${mes}`, texto, adjuntos: [{ nombre: `indicadores-${mes}.pdf`, tipo: 'application/pdf', datos: pdf }] });
  return e.ok ? { ok: true, para } : { ok: false, error: e.error };
}
export async function tareaMensual() {
  const hoy = diaLocal(new Date()), hora = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }));
  if (hoy.slice(8) !== '01' || hora < 8) return;
  for (const t of await all('SELECT * FROM tenants WHERE activo')) {
    const cfg = configDe(t);
    if (!cfg.informe.activo || !cfg.inicio) continue;
    const ya = await one(`SELECT 1 FROM vigilante_tareas WHERE tenant_id=$1 AND tarea='indicadores_informe' AND ultima=$2`, [t.id, hoy]);
    if (ya) continue;
    await q(`INSERT INTO vigilante_tareas(tenant_id,tarea,ultima) VALUES ($1,'indicadores_informe',$2) ON CONFLICT (tenant_id,tarea) DO UPDATE SET ultima=EXCLUDED.ultima`, [t.id, hoy]);
    const r = await enviarInforme(t, mesAnterior(hoy.slice(0, 7)));
    if (!r.ok) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,estado) VALUES ($1,'sistema','normal',$2,$3,'Indicadores',$4,'pendiente')`,
      [t.id, '📊 No se pudo enviar el informe de indicadores', r.error || 'Error al enviar el correo', 'ind:informe:' + hoy]);
  }
}
