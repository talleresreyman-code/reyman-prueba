// Planificación del taller: repartir el trabajo entre los mecánicos según su turno, ver dónde se pierde tiempo
// y ajustar los turnos a la demanda. Sin IA ni coste.
//  - Capacidad: turno de Jornada (jornada_calendario) − festivos − ausencias (indicadores_ausencias).
//  - Trabajo pendiente: líneas de las OT de GemiCar (ots_trabajos, minutos previstos) − lo ya fichado en la app.
//  - Reparto: plan_asignaciones (día, mecánico, OT y línea). Oficina asigna (plan.ver); cada mecánico ve su día (plan.propio).
//  - Tiempo perdido: presencia (marcajes de Jornada, o turno si no ficha jornada) frente a lo fichado en OT y sin OT.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { dataset } from '../taller/routes.js';
import { diaLocal } from '../../horario.js';
import { turnoDelDia, resumenDia } from '../jornada/calculo.js';
import { cargar as cargarJornada, festivos as festivosDe } from '../jornada/datos.js';
import { mecanicos as mecanicosInd } from '../indicadores/routes.js';
import { NO_PRODUCTIVO, npEtiquetas } from '../tiempos/routes.js';
import { registrarCarga, reglasSit } from './carga.js';
import { registrarIA, evento } from './carga_ia.js';

export const modulo = { id: 'plan', titulo: 'Planificación', corto: 'Plan', icono: 'plan', orden: 26, menu: true, permisos: ['plan.ver', 'plan.propio'] };

const DIA = /^\d{4}-\d\d-\d\d$/;
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay() || 7;
const hoy = () => diaLocal(new Date());
const pct = (a, b) => b > 0 ? Math.round(a / b * 1000) / 10 : null;
const r0 = v => Math.round(v);

// ---------- Mecánicos, turnos y ausencias ----------
async function equipo(tenant) {
  const m = await mecanicosInd(tenant);
  const lista = m.posibles.filter(x => m.ids.includes(x.id));
  return lista.length ? lista : m.posibles;
}
async function calendarios(tenantId, ids, desde, hasta) {
  const cal = {};
  for (const c of await all('SELECT * FROM jornada_calendario WHERE tenant_id=$1 AND user_id = ANY($2) ORDER BY desde DESC, id DESC', [tenantId, ids])) (cal[c.user_id] = cal[c.user_id] || []).push(c);
  const aus = await all(`SELECT id, user_id, desde::text, hasta::text, tipo, nota, to_char(hora_desde, 'HH24:MI') AS hd, to_char(hora_hasta, 'HH24:MI') AS hh FROM indicadores_ausencias WHERE tenant_id=$1 AND user_id = ANY($2) AND hasta >= $3 AND desde <= $4`, [tenantId, ids, desde, hasta]);
  const fest = await festivosDe(tenantId);
  // turno de una persona un día: { entrada, salida, min, ausencia, parcial, parciales }
  //  ausencia = día entero; parciales = ausencias por horas dentro del turno (parcial = sus minutos; min sigue siendo el turno entero)
  const aMinH = v => { const m = String(v || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const hmH = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  return (uid, dia) => {
    const delDia = aus.filter(x => x.user_id === uid && x.desde.slice(0, 10) <= dia && x.hasta.slice(0, 10) >= dia);
    const a = delDia.find(x => !x.hd);
    const t = turnoDelDia(cal[uid] || [], dia, fest);
    let min = 0, entrada = null, salida = null;
    if (t && !t.libre) { min = t.minutos; entrada = t.entrada; salida = t.salida; }
    else if (!t && !fest.has(dia)) min = { 1: 480, 2: 480, 3: 480, 4: 480, 5: 420 }[dow(dia)] || 0; // sin horario: el del taller
    if (a) return { entrada, salida, min: 0, ausencia: a.tipo, teorico: min, parcial: 0, parciales: [] };
    const ini = aMinH(entrada) ?? 480, fin = ini + min, parciales = [];
    for (const x of delDia) { const d0 = Math.max(ini, aMinH(x.hd)), d1 = Math.min(fin, aMinH(x.hh)); if (min && d1 > d0) parciales.push({ id: Number(x.id), desde: hmH(d0), hasta: hmH(d1), min: d1 - d0, tipo: x.tipo, nota: x.nota || '' }); }
    const parcial = Math.min(min, parciales.reduce((s, p) => s + p.min, 0));
    return { entrada, salida, min, ausencia: null, libre: !min, parcial, parciales };
  };
}

// ---------- Trabajo pendiente ----------
const cfgTaller = tenant => ((tenant.config || {}).taller || {});
function clasificar(tenant) {
  // Según lo que hace cada situación en la carga (Ajustes de la carga): trabajo de mecánico (cita / taller), parado o fuera
  const sits = cfgTaller(tenant).situaciones || {}, RG = reglasSit(tenant);
  const g = cfgTaller(tenant).grupos || [];
  const acabados = new Set(g.filter(x => x.k === 'aca').flatMap(x => x.s));
  const citas = new Set(g.filter(x => x.hoy).flatMap(x => x.s));
  return { sits, tipo: s => { const r = RG[String(s)]; if (!r) return 'otro'; if (r.mec !== 'no') return citas.has(s) ? 'cita' : 'taller'; if (acabados.has(s)) return 'acabado'; return r.taller ? 'espera' : 'otro'; } };
}
export async function pendientes(tenant) {
  const t = tenant.id;
  const [ots, trs] = await Promise.all([dataset(t, 'ots_abiertas'), dataset(t, 'ots_trabajos')]);
  const abiertas = ((ots && ots.filas) || []).map(o => String(o.idOT));   // 05/12/2026: el historial solo de las OT abiertas
  const fich = await all(`SELECT ot_id, linea_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::float AS min FROM fichajes WHERE tenant_id=$1 AND ot_id = ANY($2::text[]) AND NOT anulado GROUP BY ot_id, linea_id`, [t, abiertas]);
  const hecho = {}; for (const f of fich) hecho[f.ot_id + '|' + f.linea_id] = f.min;
  const lineas = {};
  for (const l of ((trs && trs.filas) || [])) (lineas[l.idOT] = lineas[l.idOT] || []).push(l);
  // trabajos marcados como hechos en la OT: ya no queda nada pendiente de ellos
  const hechas = new Set((await all('SELECT ot_id, linea_id FROM ot_lineas_hechas WHERE tenant_id=$1 AND ot_id = ANY($2::text[])', [t, abiertas])).map(r => r.ot_id + '|' + r.linea_id));
  const C = clasificar(tenant);
  return ((ots && ots.filas) || []).filter(o => o.Estado === '0' && !['1', '24'].includes(o.idSituacion)).map(o => {
    const ls = (lineas[o.idOT] || []).map(l => { const m = Number(l.Minutos) || 0, h = Math.round(hecho[o.idOT + '|' + l.idLinea] || 0); const fin = hechas.has(o.idOT + '|' + l.idLinea); return { id: String(l.idLinea), t: String(l.Trabajo || '').trim(), m, hecho: h, pend: fin ? 0 : Math.max(0, m - h), terminado: fin }; });
    return { id: String(o.idOT), num: o.NumOT, mat: o.Matricula, marca: o.Marca, modelo: o.Modelo, sit: o.idSituacion, mecanico: o.Mecanico ? Number(o.Mecanico) : null, sitNombre: ((C.sits[o.idSituacion] || [])[0]) || '', tipo: C.tipo(o.idSituacion),
      entrada: String(o.FechaEntrada || '').slice(0, 16), entrega: String(o.FechaPrevistaEntrega || '').slice(0, 10), averia: String(o.Averia || '').slice(0, 160), lineas: ls,
      previsto: ls.reduce((a, l) => a + l.m, 0), pend: ls.reduce((a, l) => a + l.pend, 0) };
  });
}

// ---------- Reparto de un día ----------
async function asignacionesDesde(tenantId, desde, hasta = null) {
  return all(`SELECT id, dia::text, user_id, ot_id, ot_num, matricula, linea_id, texto, minutos, orden, nota FROM plan_asignaciones
    WHERE tenant_id=$1 AND dia >= $2 AND ($3::date IS NULL OR dia <= $3) ORDER BY dia, user_id, orden, id`, [tenantId, desde, hasta]);
}
async function fichadoDia(tenantId, ids, dia) {
  const rs = await all(`SELECT user_id, ot_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::float AS min FROM fichajes
    WHERE tenant_id=$1 AND NOT anulado AND user_id = ANY($2) AND (inicio AT TIME ZONE 'Europe/Madrid')::date = $3 GROUP BY user_id, ot_id`, [tenantId, ids, dia]);
  const out = {}; for (const r of rs) { const o = out[r.user_id] = out[r.user_id] || { ot: 0, np: 0 }; if (r.ot_id === 'NP') o.np += r.min; else o.ot += r.min; }
  return out;
}

export async function diaPlan(tenant, user, dia) {
  const t = tenant.id, verTodo = tiene(user.permisos, 'plan.ver');
  let eq = await equipo(tenant);
  if (!verTodo) eq = eq.filter(m => m.id === user.id).concat(eq.some(m => m.id === user.id) ? [] : [{ id: user.id, nombre: user.nombre, situaciones: (user.config || {}).situaciones || [] }]);
  const ids = eq.map(m => m.id);
  const turno = await calendarios(t, ids, dia, dia);
  const ots = await pendientes(tenant);
  const porOT = Object.fromEntries(ots.map(o => [o.id, o]));
  const asig = await asignacionesDesde(t, hoy() < dia ? hoy() : dia);
  const fich = await fichadoDia(t, ids, dia);
  // líneas ya asignadas (a cualquier día desde hoy): no salen como pendientes
  const asignadas = new Set(asig.filter(a => a.dia >= (dia < hoy() ? dia : hoy())).map(a => a.ot_id + '|' + (a.linea_id || '*')));
  const mecs = eq.map(m => {
    const tu = turno(m.id, dia);
    const mias = asig.filter(a => a.dia === dia && a.user_id === m.id).map(a => {
      const o = porOT[a.ot_id], l = o && a.linea_id ? o.lineas.find(x => x.id === a.linea_id) : null;
      const pend = l ? l.pend : (o ? o.pend : 0);
      return { id: Number(a.id), ot: a.ot_id, num: a.ot_num, mat: a.matricula, linea: a.linea_id, texto: a.texto, min: a.minutos, pend, hecho: l ? l.hecho : null, cerrada: !o, sit: o ? o.sitNombre : 'OT cerrada en GemiCar', nota: a.nota,
        vehiculo: o ? [o.marca, o.modelo].filter(Boolean).join(' ') : '' };
    });
    const f = fich[m.id] || { ot: 0, np: 0 };
    return { id: m.id, nombre: m.nombre, situaciones: m.situaciones || [], turno: tu, capacidad: tu.min - (tu.parcial || 0), asignado: mias.reduce((a, x) => a + (x.cerrada ? 0 : Math.min(x.min, x.pend || x.min)), 0),
      fichadoOT: r0(f.ot), fichadoNP: r0(f.np), asignaciones: mias };
  });
  const res = { ok: true, dia, hoy: hoy(), verTodo, mecanicos: mecs };
  if (verTodo) {
    res.pendientes = ots.filter(o => o.tipo !== 'acabado' && o.tipo !== 'otro' && o.tipo !== 'informe' && (o.tipo !== 'cita' || (o.entrada || '').slice(0, 10) <= dia))
      .map(o => Object.assign({}, o, { lineas: o.lineas.map(l => Object.assign(l, { asignada: asignadas.has(o.id + '|' + l.id) || asignadas.has(o.id + '|*') })) }))
      .map(o => Object.assign(o, { sinAsignar: o.lineas.filter(l => !l.asignada).reduce((a, l) => a + l.pend, 0) }))
      .filter(o => o.lineas.some(l => !l.asignada && l.pend > 0) || (!o.lineas.length && !asignadas.has(o.id + '|*')))
      .sort((a, b) => (a.tipo === 'espera') - (b.tipo === 'espera') || String(a.entrega || '9').localeCompare(String(b.entrega || '9')) || String(a.entrada).localeCompare(String(b.entrada)));
  }
  return res;
}

// Propuesta automática: por fecha de entrega, cada OT al mecánico que lleva su situación (o al que tenga más hueco)
export function proponer(dia, mecs, pend) {
  const libre = Object.fromEntries(mecs.map(m => [m.id, m.capacidad - m.asignado]));
  const out = [];
  for (const o of pend) {
    if (o.tipo === 'espera') continue;
    const ls = o.lineas.filter(l => !l.asignada && l.pend > 0);
    const min = ls.reduce((a, l) => a + l.pend, 0);
    if (!min) continue;
    const suyo = mecs.filter(m => m.capacidad > 0 && (m.situaciones || []).map(String).includes(String(o.sit)));
    const cand = (suyo.length ? suyo : mecs.filter(m => m.capacidad > 0)).sort((a, b) => libre[b.id] - libre[a.id]);
    const m = cand.find(x => libre[x.id] >= Math.min(min, 60)) || null;
    if (!m) continue;
    libre[m.id] -= min;
    out.push({ ot: o.id, num: o.num, mat: o.mat, user_id: m.id, nombre: m.nombre, min, motivo: suyo.includes(m) ? 'lleva esa situación' : 'más hueco' });
  }
  return out;
}

export async function asignar(tenant, actor, { dia, user_id, ot_id, linea_id }) {
  const t = tenant.id;
  const o = (await pendientes(tenant)).find(x => x.id === String(ot_id));
  if (!o) return { error: 'Esa OT ya no está abierta en GemiCar', code: 404 };
  const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2 AND activo', [Number(user_id), t]);
  if (!u) return { error: 'Mecánico no válido', code: 400 };
  const ya = new Set((await all('SELECT linea_id FROM plan_asignaciones WHERE tenant_id=$1 AND ot_id=$2 AND dia >= $3', [t, o.id, hoy() < dia ? hoy() : dia])).map(a => a.linea_id || '*'));
  let ls = linea_id ? o.lineas.filter(l => l.id === String(linea_id)) : o.lineas.filter(l => !ya.has(l.id) && l.pend > 0);
  if (linea_id && !ls.length) return { error: 'Ese trabajo ya no está en la OT', code: 404 };
  const ord = (await one('SELECT coalesce(max(orden), 0) + 1 AS o FROM plan_asignaciones WHERE tenant_id=$1 AND dia=$2 AND user_id=$3', [t, dia, u.id])).o;
  const filas = ls.length ? ls.map(l => [l.id, l.t, l.pend || l.m]) : [[null, o.averia || 'OT ' + o.num, 60]]; // OT sin trabajos en GemiCar: 1 h orientativa
  for (const [i, f] of filas.entries()) {
    await q(`INSERT INTO plan_asignaciones(tenant_id, dia, user_id, ot_id, ot_num, matricula, linea_id, texto, minutos, orden, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [t, dia, u.id, o.id, o.num || '', o.mat || '', f[0], String(f[1]).slice(0, 200), Math.max(5, Math.round(f[2])), ord + i, actor.id]);
  }
  const min = filas.reduce((a, f) => a + f[2], 0);
  if (dia === hoy() && u.id !== actor.id) notificar(tenant, { userIds: [u.id] }, { titulo: '🗓️ Trabajo asignado para hoy', cuerpo: (o.mat || '') + ' · OT ' + (o.num || '') + ' · ' + Math.round(min) + ' min', url: '/#/plan' }).catch(() => {});
  return { ok: true, lineas: filas.length, min: Math.round(min), nombre: u.nombre };
}

// ---------- Tiempo perdido ----------
export async function perdido(tenant, desde, hasta) {
  const t = tenant.id, eq = await equipo(tenant), ids = eq.map(m => m.id);
  const tope = hasta < hoy() ? hasta : sumaDias(hoy(), -1); // días cerrados
  const turno = await calendarios(t, ids, desde, tope);
  const jor = tope >= desde ? await cargarJornada(t, ids, desde, tope) : {};
  const fich = tope >= desde ? await all(`SELECT user_id, ot_id, ot_num, matricula, linea_id, linea_txt, objetivo_min, cierre, (inicio AT TIME ZONE 'Europe/Madrid')::date::text AS dia,
      EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60 AS min FROM fichajes WHERE tenant_id=$1 AND NOT anulado AND user_id = ANY($2)
      AND (inicio AT TIME ZONE 'Europe/Madrid')::date BETWEEN $3 AND $4`, [t, ids, desde, tope]) : [];
  const personas = [], dias = [], npTotal = {};
  const semana = {}; // por día de la semana: presencia y fichado en OT
  for (const m of eq) {
    const p = { id: m.id, nombre: m.nombre, presencia: 0, ot: 0, np: 0, sinFichar: 0, dias: 0, autoCierres: 0, np_por: {}, origenPresencia: 'jornada' };
    for (let d = desde; d <= tope; d = sumaDias(d, 1)) {
      const tu = turno(m.id, d);
      const marc = ((jor[m.id] || {}).dias || {})[d] || [];
      let pres = marc.length ? resumenDia(marc, { cerrado: true }).efectivas : 0, origen = 'jornada';
      if (!marc.length) { pres = tu.min - (tu.parcial || 0); origen = 'turno'; }
      const fs = fich.filter(f => f.user_id === m.id && f.dia === d);
      const ot = fs.filter(f => f.ot_id !== 'NP').reduce((a, f) => a + Number(f.min), 0);
      const np = fs.filter(f => f.ot_id === 'NP').reduce((a, f) => a + Number(f.min), 0);
      if (!pres && !ot && !np) continue;
      if (origen === 'turno') p.origenPresencia = 'turno';
      for (const f of fs.filter(x => x.ot_id === 'NP')) { const k = npEtiquetas(tenant)[f.linea_id] || 'Otros'; p.np_por[k] = (p.np_por[k] || 0) + Number(f.min); npTotal[k] = (npTotal[k] || 0) + Number(f.min); }
      p.autoCierres += fs.filter(f => f.cierre === 'auto').length;
      const sin = Math.max(0, pres - ot - np);
      p.presencia += pres; p.ot += ot; p.np += np; p.sinFichar += sin; p.dias++;
      dias.push({ dia: d, id: m.id, nombre: m.nombre, presencia: r0(pres), ot: r0(ot), np: r0(np), sinFichar: r0(sin), origen, ocupacion: pct(ot, pres) });
      const s = semana[dow(d)] = semana[dow(d)] || { dow: dow(d), presencia: 0, ot: 0, n: 0 }; s.presencia += pres; s.ot += ot; s.n++;
    }
    personas.push(Object.assign(p, { presencia: r0(p.presencia), ot: r0(p.ot), np: r0(p.np), sinFichar: r0(p.sinFichar), ocupacion: pct(p.ot, p.presencia),
      np_por: Object.entries(p.np_por).map(([k, v]) => ({ k, min: r0(v) })).sort((a, b) => b.min - a.min) }));
  }
  // líneas que se pasan del tiempo previsto (todo lo fichado en la línea, en el periodo)
  const porLinea = {};
  for (const f of fich.filter(x => x.ot_id !== 'NP' && Number(x.objetivo_min) > 0)) {
    const k = f.ot_id + '|' + f.linea_id, l = porLinea[k] = porLinea[k] || { ot: f.ot_num, mat: f.matricula, linea: f.linea_txt, objetivo: Number(f.objetivo_min), min: 0, quien: new Set() };
    l.min += Number(f.min); l.quien.add((eq.find(m => m.id === f.user_id) || {}).nombre || '');
  }
  const exceso = Object.values(porLinea).filter(l => l.min - l.objetivo >= 15 && l.min > l.objetivo * 1.25)
    .map(l => ({ ot: l.ot, mat: l.mat, linea: l.linea, objetivo: l.objetivo, min: r0(l.min), exceso: r0(l.min - l.objetivo), quien: [...l.quien].join(', ') })).sort((a, b) => b.exceso - a.exceso).slice(0, 40);
  const tot = personas.reduce((a, p) => ({ presencia: a.presencia + p.presencia, ot: a.ot + p.ot, np: a.np + p.np, sinFichar: a.sinFichar + p.sinFichar }), { presencia: 0, ot: 0, np: 0, sinFichar: 0 });
  return { ok: true, desde, hasta: tope, total: Object.assign(tot, { ocupacion: pct(tot.ot, tot.presencia) }), personas,
    npTotal: Object.entries(npTotal).map(([k, v]) => ({ k, min: r0(v) })).sort((a, b) => b.min - a.min),
    peoresDias: dias.filter(d => d.sinFichar >= 30).sort((a, b) => b.sinFichar - a.sinFichar).slice(0, 25), exceso,
    semana: [1, 2, 3, 4, 5, 6].map(i => semana[i]).filter(Boolean).map(s => ({ dow: s.dow, presencia: r0(s.presencia), ot: r0(s.ot), ocupacion: pct(s.ot, s.presencia), dias: s.n })) };
}

// ---------- Turnos y demanda (próximos días) ----------
export async function demanda(tenant, desde, n = 14) {
  const t = tenant.id, eq = await equipo(tenant), ids = eq.map(m => m.id);
  const hasta = sumaDias(desde, n - 1);
  const turno = await calendarios(t, ids, desde, hasta);
  const ots = await pendientes(tenant);
  const asig = await asignacionesDesde(t, desde, hasta);
  const asignadas = new Set(asig.map(a => a.ot_id + '|' + (a.linea_id || '*')));
  const pendSinAsig = o => o.lineas.filter(l => !asignadas.has(o.id + '|' + l.id) && !asignadas.has(o.id + '|*')).reduce((a, l) => a + l.pend, 0);
  const out = [];
  let atrasado = 0;
  for (const o of ots) if (o.tipo === 'taller' && (!o.entrega || o.entrega < desde)) atrasado += pendSinAsig(o);
  for (let d = desde; d <= hasta; d = sumaDias(d, 1)) {
    const personas = eq.map(m => Object.assign({ id: m.id, nombre: m.nombre }, turno(m.id, d)));
    const capacidad = personas.reduce((a, p) => a + p.min - (p.parcial || 0), 0);
    if (!capacidad && !personas.some(p => p.ausencia)) { if (dow(d) >= 6) continue; }
    const citas = ots.filter(o => o.tipo === 'cita' && (o.entrada || '').slice(0, 10) === d);
    const entregas = ots.filter(o => o.tipo !== 'cita' && o.tipo !== 'acabado' && o.entrega === d);
    const asignado = asig.filter(a => a.dia === d).reduce((a, x) => a + x.minutos, 0);
    const carga = asignado + citas.reduce((a, o) => a + pendSinAsig(o), 0) + entregas.reduce((a, o) => a + pendSinAsig(o), 0) + (d === desde ? atrasado : 0);
    out.push({ dia: d, dow: dow(d), capacidad, asignado, carga: r0(carga), citas: citas.length, citasSinTiempo: citas.filter(o => !o.previsto).length, entregas: entregas.length,
      atrasado: d === desde ? r0(atrasado) : 0, balance: r0(capacidad - carga), ausentes: personas.filter(p => p.ausencia).map(p => p.nombre + ' (' + p.ausencia + ')'),
      libres: personas.filter(p => !p.ausencia && !p.min).map(p => p.nombre), personas: personas.map(p => ({ nombre: p.nombre, min: p.min - (p.parcial || 0), entrada: p.entrada, salida: p.salida, ausencia: p.ausencia, parciales: p.parciales || [] })) });
  }
  const espera = ots.filter(o => o.tipo === 'espera');
  return { ok: true, desde, hasta, dias: out, espera: { ots: espera.length, min: r0(espera.reduce((a, o) => a + o.pend, 0)) } };
}

// ---------- Rutas ----------
export function registrar(app) {
  const verAlgo = { preHandler: async (req, reply) => { await requiere()(req, reply); if (reply.sent) return; if (!tiene(req.user.permisos, 'plan.ver') && !tiene(req.user.permisos, 'plan.propio')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' }); } };
  const gestion = { preHandler: requiere('plan.ver') };
  const diaDe = v => DIA.test(v || '') ? v : hoy();
  registrarCarga(app, { equipo, calendarios, pendientes, asignacionesDesde });
  registrarIA(app);

  app.get('/api/plan/dia', verAlgo, async req => diaPlan(req.tenant, req.user, diaDe(req.query.dia)));
  app.post('/api/plan/proponer', gestion, async req => {
    const d = await diaPlan(req.tenant, req.user, diaDe((req.body || {}).dia));
    return { ok: true, dia: d.dia, propuesta: proponer(d.dia, d.mecanicos, d.pendientes) };
  });
  app.post('/api/plan/asignar', gestion, async (req, reply) => {
    const b = req.body || {}, dia = diaDe(b.dia);
    if (dia < hoy()) return reply.code(400).send({ ok: false, error: 'No se puede planificar un día pasado' });
    const lista = Array.isArray(b.lista) ? b.lista : [b];
    let n = 0, min = 0; const errores = [];
    for (const x of lista.slice(0, 60)) { const r = await asignar(req.tenant, req.user, { dia, user_id: x.user_id, ot_id: x.ot_id, linea_id: x.linea_id }); if (r.error) errores.push(r.error); else { n += r.lineas; min += r.min; } }
    if (!n && errores.length) return reply.code(400).send({ ok: false, error: errores[0] });
    await auditar(req.tenant.id, req.user.id, 'plan_asignar', { dia, asignaciones: lista.length, lineas: n });
    await evento(req.tenant.id, req.user.id, 'reparto_asignar', { dia, asignaciones: lista.map(x => ({ ot: x.ot_id, linea: x.linea_id || null, mecanico_id: x.user_id })) });
    return { ok: true, lineas: n, min, errores };
  });
  app.post('/api/plan/asignacion/:id', gestion, async (req, reply) => {
    const b = req.body || {}, a = await one('SELECT * FROM plan_asignaciones WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No encontrada' });
    const dia = DIA.test(b.dia || '') ? b.dia : String(a.dia).slice(0, 10);
    if (dia < hoy()) return reply.code(400).send({ ok: false, error: 'No se puede planificar un día pasado' });
    const uid = b.user_id ? Number(b.user_id) : a.user_id;
    if (!(await one('SELECT 1 FROM users WHERE id=$1 AND tenant_id=$2 AND activo', [uid, req.tenant.id]))) return reply.code(400).send({ ok: false, error: 'Mecánico no válido' });
    const min = b.minutos != null ? Math.max(5, Math.min(900, Math.round(Number(b.minutos) || 0))) : a.minutos;
    await q('UPDATE plan_asignaciones SET dia=$1, user_id=$2, minutos=$3, nota=$4 WHERE id=$5', [dia, uid, min, b.nota != null ? String(b.nota).slice(0, 200) : a.nota, a.id]);
    await evento(req.tenant.id, req.user.id, 'reparto_mover', { ot: a.ot_id, matricula: a.matricula, trabajo: a.texto, de: { dia: String(a.dia).slice(0, 10), mecanico_id: a.user_id, min: a.minutos }, a: { dia, mecanico_id: uid, min } });
    return { ok: true };
  });
  app.delete('/api/plan/asignacion/:id', gestion, async (req, reply) => {
    const r = await one('DELETE FROM plan_asignaciones WHERE id=$1 AND tenant_id=$2 RETURNING ot_id, ot_num, matricula, texto, dia, user_id', [req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No encontrada' });
    await evento(req.tenant.id, req.user.id, 'reparto_quitar', { ot: r.ot_id, matricula: r.matricula, trabajo: r.texto, dia: String(r.dia).slice(0, 10), mecanico_id: r.user_id });
    return { ok: true };
  });
  app.get('/api/plan/perdido', gestion, async req => {
    const h = DIA.test(req.query.hasta || '') ? req.query.hasta : sumaDias(hoy(), -1);
    const d = DIA.test(req.query.desde || '') ? req.query.desde : sumaDias(h, -27);
    return perdido(req.tenant, d, h);
  });
  app.get('/api/plan/demanda', gestion, async req => demanda(req.tenant, DIA.test(req.query.desde || '') ? req.query.desde : hoy(), Math.min(28, Number(req.query.dias) || 14)));
}
