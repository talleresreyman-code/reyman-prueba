// Módulo Jornada: registro diario de jornada (art. 34.9 ET), separado del fichaje por trabajo.
// - El mecánico ficha Entrar · Pausa · Vuelvo · Salir desde su móvil o desde la tablet del taller.
// - La hora la pone el servidor. Nada se cierra solo y nada se borra: las correcciones son registros nuevos.
// - Marcajes y correcciones van encadenados con SHA-256; una tarea diaria comprueba la cadena.
// - Oficina corrige con motivo; el trabajador ve cada corrección y responde conforme / no conforme.
// - La Inspección entra con un código de un solo uso y caducidad; cada consulta queda registrada.
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar, pinOk, reservarIntentoPin, pinBueno, sha256 as sha } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { config } from '../../config.js';
import { horaLocal, diaLocal, finDeJornada } from '../../horario.js';
import { pararPorJornada, empezarAdministracion } from '../tiempos/routes.js';
import { TIPOS, MOTIVOS, contenidoMarcaje, contenidoCorreccion, encadenar, resumenDia, minutosTeoricos, turnoDelDia, hhmm, sha256 } from './calculo.js';
import { configJornada, cargar, estadoActual, festivos } from './datos.js';
import { crearExtras } from './extras.js';
import { crearPuntualidad } from './puntualidad.js';
import { llamarIA } from '../vigilante/routes.js';

export const modulo = {
  id: 'jornada', titulo: 'Jornada', icono: 'jornada', orden: 22, menu: true,
  permisos: ['jornada.ver_propio', 'jornada.ver_todos'],
  // Oculto hasta que se active; administración lo ve siempre para poder probarlo
  visible: (tenant, user) => configJornada(tenant).activo || (user.permisos || []).includes('*')
};

const TZ = 'Europe/Madrid';
const ipDe = req => String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60);
const uaDe = req => String(req.headers['user-agent'] || '').slice(0, 200);
const diaValido = v => /^\d{4}-\d\d-\d\d$/.test(v || '');
const hm = d => d ? new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '';
const fecha10 = v => String(v instanceof Date ? v.toISOString() : v).slice(0, 10);
const fechaLarga = dia => new Date(dia + 'T12:00:00Z').toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const ESTADO_TXT = { fuera: 'Fuera', dentro: 'Trabajando', pausa: 'En pausa' };
const INC_TXT = { sin_salida: 'Sin salida', sin_entrada: 'Salida o pausa sin entrada', pausa_abierta: 'Pausa sin cerrar', fuera_de_horario: 'Fichaje fuera de horario', desfase_offline: 'Fichado sin conexión con desfase', fuera_del_taller: 'Fichaje fuera del taller', llegada_tarde: 'Llegada tarde', entrada_repetida: 'Entrada repetida', pausa_sin_inicio: 'Vuelta de pausa sin pausa' };

// Siguiente estado válido según el actual
const PERMITIDO = { entrada: ['fuera'], inicio_pausa: ['dentro'], fin_pausa: ['pausa'], salida: ['dentro', 'pausa'] };
const ERROR_TRANSICION = {
  entrada: 'Ya tienes la jornada abierta', inicio_pausa: 'Para hacer una pausa primero tienes que entrar',
  fin_pausa: 'No estás en pausa', salida: 'No tienes la jornada abierta'
};

function distanciaM(a, b) {
  const R = 6371000, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- Escritura encadenada ----------
async function insertarMarcaje(c, m) {
  await c.query('SELECT pg_advisory_xact_lock(4101, $1)', [m.tenant_id]);
  const prev = (await c.query('SELECT hash FROM jornada_marcajes WHERE tenant_id=$1 ORDER BY id DESC LIMIT 1', [m.tenant_id])).rows[0];
  const reg = Object.assign({ ts_dispositivo: null, ip: '', dispositivo: '', geo_ok: null }, m, { ts_servidor: new Date() });
  reg.hash_prev = prev ? prev.hash : 'inicio';
  reg.hash = encadenar(reg.hash_prev, contenidoMarcaje(reg));
  return (await c.query(`INSERT INTO jornada_marcajes(tenant_id,user_id,tipo,ts,ts_servidor,ts_dispositivo,origen,ip,dispositivo,geo_ok,hash_prev,hash)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [reg.tenant_id, reg.user_id, reg.tipo, reg.ts, reg.ts_servidor, reg.ts_dispositivo, reg.origen, reg.ip, reg.dispositivo, reg.geo_ok, reg.hash_prev, reg.hash])).rows[0];
}

async function insertarCorreccion(c, k) {
  await c.query('SELECT pg_advisory_xact_lock(4102, $1)', [k.tenant_id]);
  const prev = (await c.query('SELECT hash FROM jornada_correcciones WHERE tenant_id=$1 ORDER BY id DESC LIMIT 1', [k.tenant_id])).rows[0];
  const reg = Object.assign({ marcaje_id: null, valor_anterior: null, valor_nuevo: null }, k, { ts_servidor: new Date() });
  reg.hash_prev = prev ? prev.hash : 'inicio';
  reg.hash = encadenar(reg.hash_prev, contenidoCorreccion(reg));
  return (await c.query(`INSERT INTO jornada_correcciones(tenant_id,user_id,marcaje_id,accion,valor_anterior,valor_nuevo,motivo_tipo,motivo,autor_id,ts_servidor,hash_prev,hash)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [reg.tenant_id, reg.user_id, reg.marcaje_id, reg.accion, reg.valor_anterior && JSON.stringify(reg.valor_anterior), reg.valor_nuevo && JSON.stringify(reg.valor_nuevo),
      reg.motivo_tipo, reg.motivo, reg.autor_id, reg.ts_servidor, reg.hash_prev, reg.hash])).rows[0];
}

async function acceso(tenantId, { userId = null, inspectorId = null, accion, periodo = '', trabajadores = '', huella = '', ip = '' }) {
  await q(`INSERT INTO jornada_accesos(tenant_id,user_id,inspector_id,accion,periodo,trabajadores,huella,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [tenantId, userId, inspectorId, accion, periodo, trabajadores, huella, ip]);
}

async function incidencia(tenantId, userId, fecha, tipo, detalle) {
  return one(`INSERT INTO jornada_incidencias(tenant_id,user_id,fecha,tipo,detalle) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (tenant_id,user_id,fecha,tipo) DO NOTHING RETURNING *`, [tenantId, userId, fecha, tipo, detalle]);
}

// ---------- Fichar ----------
export async function marcar(tenant, user, tipo, { origen = 'app', tsDispositivo = null, geo = null, req = null } = {}) {
  if (!TIPOS.includes(tipo)) return { ok: false, codigo: 400, error: 'Tipo de fichaje no válido' };
  const ahora = new Date();
  const est = await estadoActual(tenant.id, user.id, ahora);
  if (!PERMITIDO[tipo].includes(est.estado)) return { ok: false, codigo: 409, error: ERROR_TRANSICION[tipo], estado: est.estado };
  // Sin conexión: cuenta la hora del móvil (si es razonable) y se guardan las dos
  let ts = ahora, tsDisp = null, org = origen;
  if (tsDispositivo) {
    const d = new Date(tsDispositivo);
    if (!isNaN(d) && d <= new Date(ahora.getTime() + 2 * 60000) && d > new Date(ahora.getTime() - 24 * 3600000)) { ts = d < ahora ? d : ahora; tsDisp = d; org = 'offline'; }
  }
  // nunca antes del último fichaje que cuenta (el orden de los marcajes no puede invertirse) ni en el futuro
  if (est.ultimo && ts <= est.ultimo.ts) ts = new Date(Math.max(est.ultimo.ts.getTime() + 1, Math.min(ahora.getTime(), est.ultimo.ts.getTime() + 1000)));
  const cj = configJornada(tenant);
  let geoOk = null;
  if (cj.geo && cj.geo.activo && geo && isFinite(geo.lat) && isFinite(geo.lng) && isFinite(cj.geo.lat) && isFinite(cj.geo.lng)) {
    geoOk = distanciaM({ lat: Number(geo.lat), lng: Number(geo.lng) }, { lat: Number(cj.geo.lat), lng: Number(cj.geo.lng) }) <= (Number(cj.geo.radio) || 150) + (Number(geo.precision) || 0);
  }
  const c = await pool.connect();
  let m;
  try {
    await c.query('BEGIN');
    m = await insertarMarcaje(c, { tenant_id: tenant.id, user_id: user.id, tipo, ts, ts_dispositivo: tsDisp, origen: org, ip: req ? ipDe(req) : '', dispositivo: req ? uaDe(req) : '', geo_ok: geoOk });
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  // El trabajo en marcha se para con la misma hora al hacer pausa o salir
  let trabajo = null;
  if (tipo === 'inicio_pausa' || tipo === 'salida') trabajo = await pararPorJornada(tenant.id, user.id, ts, tipo === 'salida' ? 'salida_jornada' : 'pausa_jornada', req);
  let admin = null;
  if (tipo === 'entrada' || tipo === 'fin_pausa') admin = await empezarAdministracion(tenant.id, user.id, ts, req).catch(() => null);
  const dia = diaLocal(ts);
  if (tsDisp && Math.abs(m.ts_servidor - tsDisp) > 10 * 60000) await incidencia(tenant.id, user.id, dia, 'desfase_offline', 'Fichado sin conexión: hora del móvil ' + hm(tsDisp) + ', llegó al servidor a las ' + hm(m.ts_servidor));
  if (tipo === 'entrada' && !(await finDeJornada(tenant, ts))) await incidencia(tenant.id, user.id, dia, 'fuera_de_horario', 'Entrada a las ' + hm(ts) + ' en día no laborable');
  if (tipo === 'entrada') {
    // Llegada tarde: más de 10 min después de su hora de entrada de ese día (según su turno)
    const t = turnoDelDia((await calendarios(tenant.id, [user.id]))[user.id], dia, await festivos(tenant.id));
    if (t && t.entrada && ts.getTime() > horaLocal(dia, t.entrada).getTime() + 10 * 60000) await incidencia(tenant.id, user.id, dia, 'llegada_tarde', 'Entrada a las ' + hm(ts) + '; su hora es las ' + t.entrada);
  }
  if (geoOk === false) await incidencia(tenant.id, user.id, dia, 'fuera_del_taller', 'Fichaje (' + tipo.replace('_', ' ') + ') a las ' + hm(ts) + ' fuera del taller');
  return { ok: true, marcaje: { id: Number(m.id), tipo, ts }, trabajoParado: trabajo ? { mat: trabajo.matricula, linea: trabajo.linea_txt } : null, administracion: !!admin, estado: (await estadoActual(tenant.id, user.id)).estado };
}

// ---------- Informe por persona y día ----------
async function calendarios(tenantId, userIds) {
  const cs = await all('SELECT * FROM jornada_calendario WHERE tenant_id=$1 AND user_id = ANY($2) ORDER BY desde DESC, id DESC', [tenantId, userIds]);
  const m = {}; for (const c of cs) (m[c.user_id] = m[c.user_id] || []).push(c); return m;
}

function diasEntre(desde, hasta) {
  const out = []; const d = new Date(desde + 'T12:00:00Z'), f = new Date(hasta + 'T12:00:00Z');
  while (d <= f && out.length < 400) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

export async function informe(tenantId, userIds, desde, hasta, { conTrabajos = false } = {}) {
  const datos = await cargar(tenantId, userIds, desde, hasta);
  const cal = await calendarios(tenantId, userIds);
  const fest = await festivos(tenantId);
  const hoy = diaLocal(new Date());
  const usuarios = await all('SELECT id, nombre, usuario, activo FROM users WHERE tenant_id=$1 AND id = ANY($2)', [tenantId, userIds]);
  const incs = await all('SELECT * FROM jornada_incidencias WHERE tenant_id=$1 AND user_id = ANY($2) AND fecha BETWEEN $3 AND $4', [tenantId, userIds, desde, hasta]);
  const conf = await all('SELECT DISTINCT ON (correccion_id) * FROM jornada_conformidades WHERE tenant_id=$1 AND user_id = ANY($2) ORDER BY correccion_id, ts_servidor DESC', [tenantId, userIds]);
  const autores = Object.fromEntries((await all('SELECT id, nombre FROM users WHERE tenant_id=$1', [tenantId])).map(u => [u.id, u.nombre]));
  let trabajos = {};
  if (conTrabajos) {
    const tr = await all(`SELECT user_id, to_char(inicio AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS dia, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::int AS min
      FROM fichajes WHERE tenant_id=$1 AND user_id = ANY($2) AND NOT anulado AND inicio >= $3 AND inicio < $4 GROUP BY 1, 2`, [tenantId, userIds, horaLocal(desde, 0), new Date(horaLocal(hasta, 0).getTime() + 864e5)]);
    trabajos = Object.fromEntries(tr.map(t => [t.user_id + '|' + t.dia, t.min]));
  }
  return usuarios.map(u => {
    const d = datos[u.id];
    const corrPorId = Object.fromEntries(d.correcciones.map(c => [Number(c.id), c]));
    const dias = diasEntre(desde, hasta).map(dia => {
      const lista = d.dias[dia] || [];
      const r = resumenDia(lista, { cerrado: dia < hoy });
      const teoricas = minutosTeoricos(cal[u.id], dia, fest);
      const corrs = [...new Set(lista.flatMap(m => m.correcciones))].map(id => corrPorId[id]).filter(Boolean).map(c => {
        const cf = conf.find(x => Number(x.correccion_id) === Number(c.id));
        return { id: Number(c.id), accion: c.accion, anterior: c.valor_anterior, nuevo: c.valor_nuevo, motivo_tipo: c.motivo_tipo, motivo: c.motivo, autor: autores[c.autor_id] || '', cuando: c.ts_servidor,
          conformidad: cf ? { conforme: cf.conforme, comentario: cf.comentario, cuando: cf.ts_servidor } : null };
      });
      return {
        dia, marcajes: lista.map(m => ({ id: m.id, marcaje_id: m.marcaje_id, tipo: m.tipo, ts: m.ts, origen: m.origen, geo_ok: m.geo_ok, anulado: m.anulado, corregido: m.corregido, alta: m.alta, original: m.original })),
        entrada: r.entrada, salida: r.salida, pausas: r.pausas, efectivas: r.efectivas, teoricas, extra: r.efectivas && dia < hoy ? r.efectivas - teoricas : 0,
        estado: r.problemas.length ? 'incidencia' : (r.corregido ? 'corregido' : (lista.length ? 'ok' : '')), problemas: r.problemas,
        incidencias: incs.filter(i => i.user_id === u.id && String(i.fecha instanceof Date ? i.fecha.toISOString() : i.fecha).slice(0, 10) === dia).map(i => ({ id: Number(i.id), tipo: i.tipo, detalle: i.detalle, estado: i.estado })),
        correcciones: corrs, trabajos: conTrabajos ? (trabajos[u.id + '|' + dia] || 0) : undefined
      };
    }).filter(x => x.marcajes.length || x.teoricas || x.incidencias.length);
    const tot = dias.reduce((a, x) => ({ efectivas: a.efectivas + x.efectivas, teoricas: a.teoricas + (x.dia < hoy ? x.teoricas : 0), extra: a.extra + x.extra, trabajos: a.trabajos + (x.trabajos || 0) }), { efectivas: 0, teoricas: 0, extra: 0, trabajos: 0 });
    return { id: u.id, nombre: u.nombre, activo: u.activo, dias, totales: tot, tipoJornada: (cal[u.id] && cal[u.id][0] && cal[u.id][0].tipo) || 'completa' };
  });
}

// ---------- Exportaciones ----------
const MARCA = { entrada: 'Entrada', inicio_pausa: 'Pausa', fin_pausa: 'Vuelta', salida: 'Salida' };
function filasCsv(inf) {
  const c = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const cab = ['Trabajador', 'Fecha', 'Entrada', 'Salida', 'Pausas (h:mm)', 'Horas efectivas', 'Horas teóricas', 'Horas extra', 'Marcajes', 'Incidencias', 'Correcciones'];
  const out = [cab.map(c).join(';')];
  for (const p of inf) for (const d of p.dias) {
    out.push([p.nombre, d.dia, hm(d.entrada), hm(d.salida), hhmm(d.pausas), hhmm(d.efectivas), hhmm(d.teoricas), hhmm(d.extra),
      d.marcajes.map(m => (MARCA[m.tipo] || m.tipo) + ' ' + hm(m.ts) + (m.anulado ? ' (anulado)' : m.alta ? ' (alta manual)' : m.corregido ? ' (corregido; original ' + hm(m.original.ts) + ')' : '') + (m.origen === 'offline' ? ' (sin conexión)' : m.origen === 'terminal' ? ' (tablet)' : '')).join(' | '),
      [...d.problemas.map(x => INC_TXT[x] || x), ...d.incidencias.filter(i => !d.problemas.includes(i.tipo)).map(i => (INC_TXT[i.tipo] || i.tipo) + (i.estado === 'resuelta' ? ' (resuelta)' : ''))].join(' | '),
      d.correcciones.map(k => k.accion + ': ' + (k.anterior ? (MARCA[k.anterior.tipo] || '') + ' ' + hm(k.anterior.ts) : '') + (k.nuevo ? ' → ' + (MARCA[k.nuevo.tipo] || '') + ' ' + hm(k.nuevo.ts) : '') + ' · ' + (MOTIVOS[k.motivo_tipo] || k.motivo_tipo) + ': ' + k.motivo + ' · ' + k.autor + (k.conformidad ? ' · trabajador ' + (k.conformidad.conforme ? 'conforme' : 'NO conforme') + (k.conformidad.comentario ? ': ' + k.conformidad.comentario : '') : ' · pendiente de respuesta del trabajador')).join(' | ')
    ].map(c).join(';'));
  }
  return out.join('\r\n');
}

function pdfInforme(inf, { taller, desde, hasta, generadoPor, huella }) {
  return new Promise(resolve => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, bufferPages: true, info: { Title: 'Registro de jornada ' + desde + ' a ' + hasta, Author: taller } });
    const trozos = []; doc.on('data', b => trozos.push(b)); doc.on('end', () => resolve(Buffer.concat(trozos)));
    const W = doc.page.width - 64;
    const col = [92, 52, 52, 52, 56, 56, 52, 0]; col[7] = W - col.slice(0, 7).reduce((a, b) => a + b, 0);
    const cab = ['Fecha', 'Entrada', 'Salida', 'Pausas', 'Efectivas', 'Teóricas', 'Extra', 'Observaciones'];
    for (const [i, p] of inf.entries()) {
      if (i) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(14).fillColor('#1F2732').text('Registro de jornada · ' + taller);
      doc.font('Helvetica').fontSize(10).fillColor('#333').text('Trabajador: ' + p.nombre + '    Jornada: ' + p.tipoJornada + '    Periodo: ' + desde + ' a ' + hasta);
      doc.moveDown(0.6);
      const fila = (vals, bold) => {
        const y0 = doc.y; let x = 32; let h = 0;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
        vals.forEach((v, k) => { const hh = doc.heightOfString(String(v), { width: col[k] - 4 }); h = Math.max(h, hh); });
        if (y0 + h + 8 > doc.page.height - 50) { doc.addPage(); return fila(vals, bold); }
        vals.forEach((v, k) => { doc.text(String(v), x + 2, doc.y === y0 ? y0 + 3 : y0 + 3, { width: col[k] - 4 }); x += col[k]; doc.y = y0; });
        doc.y = y0 + h + 6; doc.moveTo(32, doc.y - 1).lineTo(32 + W, doc.y - 1).strokeColor('#ddd').lineWidth(0.5).stroke();
      };
      fila(cab, true);
      for (const d of p.dias) {
        const obs = [
          ...d.problemas.map(x => '(!) ' + (INC_TXT[x] || x)),
          ...d.marcajes.filter(m => m.anulado || m.corregido || m.alta || m.origen !== 'app').map(m => (MARCA[m.tipo] || m.tipo) + ' ' + hm(m.ts) + (m.anulado ? ' anulado' : m.alta ? ' alta manual' : m.corregido ? ' corregido (original ' + hm(m.original.ts) + ')' : '') + (m.origen === 'offline' ? ' sin conexión' : m.origen === 'terminal' ? ' tablet' : '')),
          ...d.correcciones.map(k => 'Corrección: ' + (MOTIVOS[k.motivo_tipo] || '') + ' – ' + k.motivo + ' (' + k.autor + ')' + (k.conformidad ? ' · ' + (k.conformidad.conforme ? 'conforme' : 'NO conforme') : ' · sin respuesta'))
        ].join('\n');
        fila([fechaLarga(d.dia), hm(d.entrada), hm(d.salida), hhmm(d.pausas), hhmm(d.efectivas), hhmm(d.teoricas), hhmm(d.extra), obs]);
      }
      doc.moveDown(0.4).font('Helvetica-Bold').fontSize(9.5).text('Totales: efectivas ' + hhmm(p.totales.efectivas) + ' · teóricas ' + hhmm(p.totales.teoricas) + ' · extra ' + hhmm(p.totales.extra), 32);
    }
    const n = doc.bufferedPageRange().count;
    for (let i = 0; i < n; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(7).fillColor('#666').text('Generado el ' + new Date().toLocaleString('es-ES', { timeZone: TZ }) + ' por ' + generadoPor + ' · Huella SHA-256 del contenido: ' + huella + ' · Página ' + (i + 1) + ' de ' + n,
        32, doc.page.height - 30, { width: W, lineBreak: false });
    }
    doc.end();
  });
}

async function exportar(reply, tenant, inf, formato, { desde, hasta, generadoPor, quien }) {
  const csv = filasCsv(inf);
  const huella = sha256(csv);
  await acceso(tenant.id, Object.assign({ accion: 'exportar_' + formato, periodo: desde + '/' + hasta, trabajadores: inf.map(p => p.nombre).join(', '), huella }, quien));
  const nombre = `jornada_${desde}_${hasta}`;
  if (formato === 'csv') return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${nombre}.csv"`).header('x-huella', huella).send('﻿' + csv);
  const pdf = await pdfInforme(inf, { taller: tenant.nombre, desde, hasta, generadoPor, huella });
  return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${nombre}.pdf"`).header('x-huella', huella).send(pdf);
}

function rango(qs, maxDias = 400) {
  const hoy = diaLocal(new Date());
  const hasta = diaValido(qs.hasta) ? qs.hasta : hoy;
  let desde = diaValido(qs.desde) ? qs.desde : hasta.slice(0, 8) + '01';
  if (desde > hasta) desde = hasta;
  return { desde, hasta, ok: diasEntre(desde, hasta).length < maxDias };
}

async function trabajadores(tenantId, soloActivos = false) {
  const us = await all(`SELECT u.id, u.nombre, u.activo, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 ${soloActivos ? 'AND u.activo' : ''} ORDER BY u.nombre`, [tenantId]);
  return us.filter(u => tiene(u.permisos, 'jornada.fichar') && !u.permisos.includes('*'));
}

// ---------- Rutas ----------
// Permiso + módulo activado (mientras está oculto, solo administración puede usarlo para probar)
const EXTRAS = crearExtras({ informe: (...a) => informe(...a), trabajadores: (...a) => trabajadores(...a) });
export const extrasTareaDiaria = (...a) => EXTRAS.tareaDiaria(...a);
const PUNT = crearPuntualidad({ informe: (...a) => informe(...a), trabajadores: (...a) => trabajadores(...a), calendarios: (...a) => calendarios(...a), llamarIA });
export const puntualidadTarea = (...a) => PUNT.tarea(...a);

function gate(permiso) {
  const base = requiere(permiso);
  return { preHandler: async (req, reply) => {
    await base(req, reply);
    if (reply.sent) return reply;
    if (!configJornada(req.tenant).activo && !(req.user.permisos || []).includes('*')) return reply.code(403).send({ ok: false, error: 'El registro de jornada todavía no está activado' });
  } };
}

export function registrar(app) {
  const fichar = gate('jornada.fichar');
  const propio = gate('jornada.ver_propio');
  EXTRAS.registrar(app, { propio });
  const verTodos = gate('jornada.ver_todos');
  PUNT.registrar(app, { verTodos });
  const corregir = gate('jornada.corregir');
  const exportarP = gate('jornada.exportar');
  const inspeccion = { preHandler: requiere('jornada.inspeccion') };
  const configP = { preHandler: requiere('jornada.config') };

  app.get('/terminal', (req, reply) => reply.sendFile('terminal.html'));
  app.get('/inspeccion', (req, reply) => reply.sendFile('inspeccion.html'));

  // ----- Trabajador -----
  app.get('/api/jornada/yo', fichar, async req => {
    const cj = configJornada(req.tenant);
    const e = await estadoActual(req.tenant.id, req.user.id);
    const inc = await all(`SELECT id, fecha, tipo, detalle FROM jornada_incidencias WHERE tenant_id=$1 AND user_id=$2 AND estado='abierta' AND tipo IN ('sin_salida','sin_entrada','pausa_abierta') ORDER BY fecha DESC LIMIT 5`, [req.tenant.id, req.user.id]);
    const pend = await one(`SELECT count(*)::int AS n FROM jornada_correcciones c WHERE c.tenant_id=$1 AND c.user_id=$2 AND NOT EXISTS (SELECT 1 FROM jornada_conformidades f WHERE f.correccion_id=c.id)`, [req.tenant.id, req.user.id]);
    return { ok: true, activo: !!cj.activo, geo: !!(cj.geo && cj.geo.activo), estado: e.estado, entrada: e.entrada, efectivas: e.efectivas, pausas: e.pausas,
      marcajes: e.marcajes.filter(m => !m.anulado).map(m => ({ tipo: m.tipo, ts: m.ts })), incidencias: inc.map(i => ({ id: Number(i.id), fecha: String(i.fecha instanceof Date ? i.fecha.toISOString() : i.fecha).slice(0, 10), tipo: i.tipo, texto: INC_TXT[i.tipo] || i.tipo })),
      correccionesPendientes: pend.n };
  });

  app.post('/api/jornada/marcar', fichar, async (req, reply) => {
    const b = req.body || {};
    const r = await marcar(req.tenant, req.user, String(b.tipo || ''), { origen: 'app', tsDispositivo: b.offline ? b.ts_dispositivo : null, geo: b.geo || null, req });
    if (!r.ok) return reply.code(r.codigo).send(r);
    return r;
  });

  app.get('/api/jornada/mi-registro', propio, async req => {
    const r = rango(req.query || {}, 120);
    const [p] = await informe(req.tenant.id, [req.user.id], r.desde, r.hasta);
    const sol = await all(`SELECT id, fecha, texto, estado, created_at FROM jornada_solicitudes WHERE tenant_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 20`, [req.tenant.id, req.user.id]);
    return { ok: true, desde: r.desde, hasta: r.hasta, registro: p, solicitudes: sol.map(s => ({ id: Number(s.id), fecha: String(s.fecha instanceof Date ? s.fecha.toISOString() : s.fecha).slice(0, 10), texto: s.texto, estado: s.estado })) };
  });

  app.get('/api/jornada/mi-registro.pdf', propio, async (req, reply) => {
    const r = rango(req.query || {}, 400);
    const inf = await informe(req.tenant.id, [req.user.id], r.desde, r.hasta);
    return exportar(reply, req.tenant, inf, 'pdf', { desde: r.desde, hasta: r.hasta, generadoPor: req.user.nombre, quien: { userId: req.user.id, ip: ipDe(req) } });
  });

  app.post('/api/jornada/conformidad', propio, async (req, reply) => {
    const b = req.body || {};
    const c = await one('SELECT * FROM jornada_correcciones WHERE id=$1 AND tenant_id=$2 AND user_id=$3', [b.correccion_id, req.tenant.id, req.user.id]);
    if (!c) return reply.code(404).send({ ok: false, error: 'Corrección no encontrada' });
    const comentario = String(b.comentario || '').trim().slice(0, 500);
    if (b.conforme === false && !comentario) return reply.code(400).send({ ok: false, error: 'Explica por qué no estás conforme' });
    await q('INSERT INTO jornada_conformidades(tenant_id,correccion_id,user_id,conforme,comentario) VALUES ($1,$2,$3,$4,$5)', [req.tenant.id, c.id, req.user.id, b.conforme === true, comentario]);
    if (b.conforme === false) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,'Jornada',$4,'[]','pendiente')`,
      [req.tenant.id, '🕘 ' + req.user.nombre + ' no está conforme con una corrección de jornada', comentario, 'jornada-conf:' + c.id]);
    return { ok: true };
  });

  app.post('/api/jornada/solicitud', propio, async (req, reply) => {
    const b = req.body || {};
    const texto = String(b.texto || '').trim().slice(0, 500);
    if (!diaValido(b.fecha) || !texto) return reply.code(400).send({ ok: false, error: 'Indica el día y qué hay que corregir' });
    const s = await one('INSERT INTO jornada_solicitudes(tenant_id,user_id,fecha,texto) VALUES ($1,$2,$3,$4) RETURNING id', [req.tenant.id, req.user.id, b.fecha, texto]);
    await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,'Jornada',$4,'[]','pendiente')`,
      [req.tenant.id, '🕘 ' + req.user.nombre + ' pide corregir su jornada del ' + b.fecha.split('-').reverse().join('/'), texto, 'jornada-sol:' + s.id]);
    return { ok: true };
  });

  // ----- Oficina -----
  app.get('/api/jornada/hoy', verTodos, async req => {
    const ts = await trabajadores(req.tenant.id, true);
    const hoy = diaLocal(new Date());
    const datos = ts.length ? await cargar(req.tenant.id, ts.map(t => t.id), hoy, hoy) : {};
    const calH = ts.length ? await calendarios(req.tenant.id, ts.map(t => t.id)) : {};
    const festH = await festivos(req.tenant.id);
    const personas = ts.map(t => {
      const lista = (datos[t.id].dias[hoy] || []);
      const r = resumenDia(lista, { cerrado: false });
      const tu = turnoDelDia(calH[t.id], hoy, festH);
      return { id: t.id, nombre: t.nombre, estado: r.estado, entrada: r.entrada, efectivas: r.efectivas, pausas: r.pausas, ultimo: (lista.filter(m => !m.anulado).slice(-1)[0] || {}).ts || null,
        turno: tu && tu.entrada ? tu.entrada + '–' + tu.salida : null };
    });
    const nombres = Object.fromEntries(ts.map(t => [t.id, t.nombre]));
    const inc = await all(`SELECT * FROM jornada_incidencias WHERE tenant_id=$1 AND estado='abierta' ORDER BY fecha DESC, id DESC LIMIT 100`, [req.tenant.id]);
    const sol = await all(`SELECT * FROM jornada_solicitudes WHERE tenant_id=$1 AND estado='pendiente' ORDER BY created_at DESC`, [req.tenant.id]);
    const f = d => String(d instanceof Date ? d.toISOString() : d).slice(0, 10);
    return { ok: true, hoy, activo: !!configJornada(req.tenant).activo, personas,
      incidencias: inc.map(i => ({ id: Number(i.id), user_id: i.user_id, quien: nombres[i.user_id] || '', fecha: f(i.fecha), tipo: i.tipo, texto: INC_TXT[i.tipo] || i.tipo, detalle: i.detalle })),
      solicitudes: sol.map(s => ({ id: Number(s.id), user_id: s.user_id, quien: nombres[s.user_id] || '', fecha: f(s.fecha), texto: s.texto })),
      trabajadores: ts.map(t => ({ id: t.id, nombre: t.nombre })) };
  });

  app.get('/api/jornada/dia', verTodos, async (req, reply) => {
    const uid = Number((req.query || {}).user), dia = (req.query || {}).fecha;
    if (!uid || !diaValido(dia)) return reply.code(400).send({ ok: false, error: 'Falta trabajador o día' });
    const u = await one('SELECT id FROM users WHERE id=$1 AND tenant_id=$2', [uid, req.tenant.id]);
    if (!u) return reply.code(404).send({ ok: false, error: 'No existe' });
    const [p] = await informe(req.tenant.id, [uid], dia, dia);
    await acceso(req.tenant.id, { userId: req.user.id, accion: 'ver', periodo: dia, trabajadores: p.nombre, ip: ipDe(req) });
    return { ok: true, persona: { id: p.id, nombre: p.nombre }, dia: p.dias[0] || { dia, marcajes: [], correcciones: [], incidencias: [], problemas: [] } };
  });

  app.post('/api/jornada/corregir', corregir, async (req, reply) => {
    const b = req.body || {};
    const motivo = String(b.motivo || '').trim().slice(0, 500);
    if (!MOTIVOS[b.motivo_tipo]) return reply.code(400).send({ ok: false, error: 'Elige el motivo' });
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Explica el motivo de la corrección' });
    if (!['alta', 'cambio', 'anulacion'].includes(b.accion)) return reply.code(400).send({ ok: false, error: 'Acción no válida' });
    const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2', [b.user_id, req.tenant.id]);
    if (!u) return reply.code(400).send({ ok: false, error: 'Trabajador no válido' });
    let marcaje = null, anterior = null, nuevo = null;
    if (b.accion !== 'alta') {
      marcaje = await one('SELECT * FROM jornada_marcajes WHERE id=$1 AND tenant_id=$2 AND user_id=$3', [b.marcaje_id, req.tenant.id, u.id]);
      if (!marcaje) return reply.code(404).send({ ok: false, error: 'Marcaje no encontrado' });
      // valor anterior = el que cuenta ahora (con las correcciones previas)
      const d = (await cargar(req.tenant.id, [u.id], diaLocal(new Date(marcaje.ts)), diaLocal(new Date(marcaje.ts))))[u.id];
      const ef = d.lista.find(m => m.marcaje_id === Number(marcaje.id));
      if (ef && ef.anulado) return reply.code(409).send({ ok: false, error: 'Ese marcaje ya está anulado' });
      anterior = { tipo: ef ? ef.tipo : marcaje.tipo, ts: (ef ? ef.ts : new Date(marcaje.ts)).toISOString() };
    }
    if (b.accion !== 'anulacion') {
      const ts = new Date(b.ts);
      if (isNaN(ts)) return reply.code(400).send({ ok: false, error: 'Hora no válida' });
      if (ts > new Date(Date.now() + 60000)) return reply.code(400).send({ ok: false, error: 'No se pueden poner horas en el futuro' });
      const tipo = b.accion === 'alta' ? b.tipo : (b.tipo || anterior.tipo);
      if (!TIPOS.includes(tipo)) return reply.code(400).send({ ok: false, error: 'Tipo de marcaje no válido' });
      nuevo = { tipo, ts: ts.toISOString() };
    }
    const c = await pool.connect();
    let k;
    try {
      await c.query('BEGIN');
      k = await insertarCorreccion(c, { tenant_id: req.tenant.id, user_id: u.id, marcaje_id: marcaje ? marcaje.id : null, accion: b.accion, valor_anterior: anterior, valor_nuevo: nuevo, motivo_tipo: b.motivo_tipo, motivo, autor_id: req.user.id });
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    await auditar(req.tenant.id, req.user.id, 'jornada_correccion', { quien: u.nombre, accion: b.accion, anterior, nuevo, motivo });
    // Revisa las incidencias del día: las que ya no aplican quedan resueltas
    const dia = diaLocal(new Date((nuevo || anterior).ts));
    await revisarDia(req.tenant.id, u.id, dia, req.user.id);
    if (anterior && nuevo && diaLocal(new Date(anterior.ts)) !== dia) await revisarDia(req.tenant.id, u.id, diaLocal(new Date(anterior.ts)), req.user.id);
    const txt = { alta: 'añadido', cambio: 'cambiado', anulacion: 'anulado' }[b.accion];
    // Corrección de su propio registro: queda firmada como conforme por él mismo (no hay a quién avisar)
    if (u.id === req.user.id) {
      await q('INSERT INTO jornada_conformidades(tenant_id,correccion_id,user_id,conforme,comentario) VALUES ($1,$2,$3,true,$4)', [req.tenant.id, k.id, u.id, 'Corrección hecha por el propio trabajador']);
      return { ok: true, id: Number(k.id), propia: true };
    }
    notificar(req.tenant, { userIds: [u.id] }, { titulo: '🕘 Corrección en tu jornada', cuerpo: 'Se ha ' + txt + ' un fichaje del ' + dia.split('-').reverse().join('/') + '. Revísalo y dinos si estás conforme.', url: '/#/jornada', tag: 'jornada-corr-' + k.id }).catch(() => {});
    return { ok: true, id: Number(k.id) };
  });

  app.post('/api/jornada/incidencias/:id/resolver', corregir, async (req, reply) => {
    const nota = String((req.body || {}).nota || '').trim().slice(0, 300);
    if (!nota) return reply.code(400).send({ ok: false, error: 'Escribe una nota' });
    const r = await one(`UPDATE jornada_incidencias SET estado='resuelta', resuelta_por=$1, resuelta_en=now(), detalle = detalle || ' · Revisada: ' || $2 WHERE id=$3 AND tenant_id=$4 AND estado='abierta' RETURNING id`, [req.user.id, nota, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe o ya estaba resuelta' });
    await auditar(req.tenant.id, req.user.id, 'jornada_incidencia_revisada', { id: Number(req.params.id), nota });
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now() WHERE tenant_id=$2 AND ref=$3 AND estado<>'hecho'`, [req.user.nombre, req.tenant.id, 'jornada-inc:' + req.params.id]);
    return { ok: true };
  });

  app.post('/api/jornada/solicitudes/:id/atender', corregir, async (req, reply) => {
    const r = await one(`UPDATE jornada_solicitudes SET estado='atendida', atendida_por=$1, atendida_en=now() WHERE id=$2 AND tenant_id=$3 AND estado='pendiente' RETURNING id`, [req.user.id, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe o ya estaba atendida' });
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now() WHERE tenant_id=$2 AND ref=$3 AND estado<>'hecho'`, [req.user.nombre, req.tenant.id, 'jornada-sol:' + req.params.id]);
    return { ok: true };
  });

  app.get('/api/jornada/informe', verTodos, async (req, reply) => {
    const r = rango(req.query || {}, 120);
    if (!r.ok) return reply.code(400).send({ ok: false, error: 'Periodo demasiado largo (máximo 4 meses en pantalla; para más, exporta)' });
    const ts = await trabajadores(req.tenant.id);
    const uid = Number((req.query || {}).user) || null;
    const ids = ts.map(t => t.id).filter(id => !uid || id === uid);
    const inf = ids.length ? await informe(req.tenant.id, ids, r.desde, r.hasta, { conTrabajos: true }) : [];
    await acceso(req.tenant.id, { userId: req.user.id, accion: 'ver', periodo: r.desde + '/' + r.hasta, trabajadores: inf.map(p => p.nombre).join(', '), ip: ipDe(req) });
    return { ok: true, desde: r.desde, hasta: r.hasta, informe: inf, trabajadores: ts.map(t => ({ id: t.id, nombre: t.nombre, activo: t.activo })), puedeExportar: tiene(req.user.permisos, 'jornada.exportar') };
  });

  app.get('/api/jornada/exportar.:formato', exportarP, async (req, reply) => {
    const formato = req.params.formato === 'pdf' ? 'pdf' : 'csv';
    const r = rango(req.query || {}, 1500);
    const ts = await trabajadores(req.tenant.id);
    const uid = Number((req.query || {}).user) || null;
    const ids = ts.map(t => t.id).filter(id => !uid || id === uid);
    const inf = ids.length ? await informe(req.tenant.id, ids, r.desde, r.hasta) : [];
    return exportar(reply, req.tenant, inf, formato, { desde: r.desde, hasta: r.hasta, generadoPor: req.user.nombre, quien: { userId: req.user.id, ip: ipDe(req) } });
  });

  // ----- Horarios teóricos -----
  app.get('/api/jornada/calendario', verTodos, async req => {
    const ts = await trabajadores(req.tenant.id, true);
    const cal = await calendarios(req.tenant.id, ts.map(t => t.id));
    // Semana (lunes a domingo) para comparar lo teórico con lo cumplido
    const base = diaValido((req.query || {}).semana) ? (req.query || {}).semana : diaLocal(new Date());
    const d0 = new Date(base + 'T12:00:00Z'); d0.setUTCDate(d0.getUTCDate() - ((d0.getUTCDay() + 6) % 7));
    const dias = []; for (let i = 0; i < 7; i++) { const d = new Date(d0); d.setUTCDate(d0.getUTCDate() + i); dias.push(d.toISOString().slice(0, 10)); }
    const fest = await festivos(req.tenant.id);
    const inf = ts.length ? await informe(req.tenant.id, ts.map(t => t.id), dias[0], dias[6]) : [];
    const porPersona = Object.fromEntries(inf.map(p => [p.id, Object.fromEntries(p.dias.map(d => [d.dia, d]))]));
    const hoy = diaLocal(new Date());
    return { ok: true, semana: dias, hoy, festivos: dias.filter(d => fest.has(d)), personas: ts.map(t => ({ id: t.id, nombre: t.nombre, vigente: (cal[t.id] || [])[0] || null, historial: (cal[t.id] || []).slice(0, 5),
      dias: dias.map(dia => { const x = (porPersona[t.id] || {})[dia]; const tu = turnoDelDia(cal[t.id], dia, fest); return { dia, teoricas: minutosTeoricos(cal[t.id], dia, fest), cumplidas: x ? x.efectivas : 0, incidencia: !!(x && x.estado === 'incidencia'), futuro: dia > hoy, entrada: tu && tu.entrada || null, salida: tu && tu.salida || null, turno: tu ? tu.semana : null }; }) })) };
  });
  app.post('/api/jornada/calendario', configP, async (req, reply) => {
    const b = req.body || {};
    const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2', [b.user_id, req.tenant.id]);
    if (!u) return reply.code(400).send({ ok: false, error: 'Trabajador no válido' });
    const minutos = {}; for (let d = 1; d <= 7; d++) minutos[d] = Math.max(0, Math.min(720, Math.round(Number((b.minutos || {})[d]) || 0)));
    const desde = diaValido(b.desde) ? b.desde : diaLocal(new Date());
    // Horario con horas de entrada y salida (1 semana fija o 2 alternas)
    let horario = null;
    if (b.horario && Array.isArray(b.horario.semanas) && b.horario.semanas.length) {
      const hora = v => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v).padStart(5, '0') : null;
      const aM = v => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
      const semanas = [];
      for (const s of b.horario.semanas.slice(0, 2)) {
        const sem = {};
        for (let d = 1; d <= 7; d++) {
          const t = (s || {})[d]; if (!t) continue;
          const e = hora(t[0]), f = hora(t[1]);
          if (!e && !f) continue;
          if (!e || !f || aM(f) <= aM(e)) return reply.code(400).send({ ok: false, error: 'Revisa las horas: la salida tiene que ser después de la entrada' });
          sem[d] = [e, f];
        }
        semanas.push(sem);
      }
      horario = { semanas, inicio: diaValido(b.horario.inicio) ? b.horario.inicio : desde, pausa: Math.max(0, Math.min(180, Number(b.horario.pausa) || 0)) };
      for (let d = 1; d <= 7; d++) { const t = semanas[0][d]; minutos[d] = t ? aM(t[1]) - aM(t[0]) - horario.pausa : 0; }
    }
    await q('INSERT INTO jornada_calendario(tenant_id,user_id,minutos,tipo,desde,creado_por,horario) VALUES ($1,$2,$3,$4,$5,$6,$7)', [req.tenant.id, u.id, JSON.stringify(minutos), b.tipo === 'parcial' ? 'parcial' : 'completa', desde, req.user.id, horario ? JSON.stringify(horario) : null]);
    await auditar(req.tenant.id, req.user.id, 'jornada_horario', { quien: u.nombre, minutos, horario, desde, tipo: b.tipo });
    return { ok: true };
  });

  // ----- Configuración, tablet e integridad -----
  app.get('/api/jornada/config', configP, async req => {
    const terms = await all('SELECT id, nombre, activo, created_at FROM jornada_terminales WHERE tenant_id=$1 ORDER BY id', [req.tenant.id]);
    const ult = await one(`SELECT * FROM jornada_accesos WHERE tenant_id=$1 AND accion LIKE 'verificar%' ORDER BY id DESC LIMIT 1`, [req.tenant.id]);
    return { ok: true, config: configJornada(req.tenant), terminales: terms, verificacion: ult ? { cuando: ult.ts_servidor, resultado: ult.accion, detalle: ult.trabajadores } : null };
  });
  app.post('/api/jornada/config', configP, async req => {
    const b = req.body || {};
    const actual = configJornada(req.tenant);
    const nueva = { activo: b.activo === undefined ? actual.activo : !!b.activo, geo: Object.assign({}, actual.geo, b.geo ? {
      activo: !!b.geo.activo, lat: b.geo.lat === null || b.geo.lat === '' ? null : Number(b.geo.lat), lng: b.geo.lng === null || b.geo.lng === '' ? null : Number(b.geo.lng), radio: Math.max(30, Math.min(2000, Number(b.geo.radio) || 150)) } : {}) };
    await q(`UPDATE tenants SET config = config || jsonb_build_object('jornada', $1::jsonb) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    req.tenant.config = Object.assign({}, req.tenant.config, { jornada: nueva });
    const { limpiarCacheTenants } = await import('../../tenants.js'); limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'jornada_config', nueva);
    return { ok: true, config: nueva };
  });
  app.post('/api/jornada/terminales', configP, async (req, reply) => {
    const nombre = String((req.body || {}).nombre || 'Tablet del taller').trim().slice(0, 60);
    const token = 'term_' + crypto.randomBytes(24).toString('base64url');
    await q('INSERT INTO jornada_terminales(tenant_id,nombre,token_hash,creado_por) VALUES ($1,$2,$3,$4)', [req.tenant.id, nombre, sha(token), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'jornada_terminal_alta', { nombre });
    return { ok: true, token, enlace: '/terminal#' + token };
  });
  app.post('/api/jornada/terminales/:id/baja', configP, async req => {
    await q('UPDATE jornada_terminales SET activo=false WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    await auditar(req.tenant.id, req.user.id, 'jornada_terminal_baja', { id: Number(req.params.id) });
    return { ok: true };
  });
  app.post('/api/jornada/verificar', configP, async req => {
    const r = await verificarCadena(req.tenant.id);
    await acceso(req.tenant.id, { userId: req.user.id, accion: r.ok ? 'verificar_ok' : 'verificar_fallo', trabajadores: r.detalle, ip: ipDe(req) });
    return { ok: true, resultado: r };
  });

  // ----- Inspección (gestión) -----
  app.get('/api/jornada/inspectores', inspeccion, async req => {
    const ins = await all('SELECT id, nombre, codigo_usado, valido_desde, valido_hasta, revocado, created_at FROM inspectores WHERE tenant_id=$1 ORDER BY id DESC', [req.tenant.id]);
    const acc = await all(`SELECT a.*, u.nombre AS usuario, i.nombre AS inspector FROM jornada_accesos a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN inspectores i ON i.id=a.inspector_id WHERE a.tenant_id=$1 ORDER BY a.id DESC LIMIT 200`, [req.tenant.id]);
    return { ok: true, inspectores: ins, accesos: acc.map(a => ({ cuando: a.ts_servidor, quien: a.inspector ? 'Inspección: ' + a.inspector : (a.usuario || 'Sistema'), accion: a.accion, periodo: a.periodo, trabajadores: a.trabajadores, huella: a.huella })) };
  });
  app.post('/api/jornada/inspectores', inspeccion, async (req, reply) => {
    const b = req.body || {};
    const nombre = String(b.nombre || '').trim().slice(0, 80);
    if (!nombre) return reply.code(400).send({ ok: false, error: 'Indica el nombre del inspector o de la actuación' });
    const dias = Math.max(1, Math.min(90, Number(b.dias) || 30));
    const codigo = crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g).join('-');
    await q(`INSERT INTO inspectores(tenant_id,nombre,codigo_hash,valido_hasta,creado_por) VALUES ($1,$2,$3,now() + ($4 || ' days')::interval,$5)`, [req.tenant.id, nombre, sha(codigo.replace(/-/g, '')), String(dias), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'jornada_inspector_alta', { nombre, dias });
    return { ok: true, codigo, enlace: '/inspeccion', dias };
  });
  app.post('/api/jornada/inspectores/:id/revocar', inspeccion, async req => {
    await q('UPDATE inspectores SET revocado=now(), sesion_hash=NULL WHERE id=$1 AND tenant_id=$2 AND revocado IS NULL', [req.params.id, req.tenant.id]);
    await auditar(req.tenant.id, req.user.id, 'jornada_inspector_revocado', { id: Number(req.params.id) });
    return { ok: true };
  });

  // ----- Inspección (acceso externo, sin PIN de empleado) -----
  const COOKIE_I = 'rey_insp';
  async function inspector(req) {
    const t = req.cookies[COOKIE_I];
    if (!t) return null;
    return one('SELECT * FROM inspectores WHERE sesion_hash=$1 AND tenant_id=$2 AND revocado IS NULL AND now() BETWEEN valido_desde AND valido_hasta', [sha(t), req.tenant.id]);
  }
  const soloInspector = async (req, reply) => {
    req.inspector = await inspector(req);
    if (!req.inspector) return reply.code(401).send({ ok: false, error: 'Acceso caducado o no válido', salir: true });
  };
  app.post('/api/inspeccion/entrar', async (req, reply) => {
    const codigo = String((req.body || {}).codigo || '').toUpperCase().replace(/[^0-9A-F]/g, '');
    const i = codigo ? await one('SELECT * FROM inspectores WHERE codigo_hash=$1 AND tenant_id=$2', [sha(codigo), req.tenant.id]) : null;
    if (!i || i.revocado || i.codigo_usado || new Date(i.valido_hasta) < new Date()) {
      await new Promise(r => setTimeout(r, 800));
      return reply.code(401).send({ ok: false, error: 'Código no válido, ya usado o caducado' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    await q('UPDATE inspectores SET codigo_usado=now(), sesion_hash=$1 WHERE id=$2', [sha(token), i.id]);
    reply.setCookie(COOKIE_I, token, { path: '/api/inspeccion', httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, expires: new Date(i.valido_hasta) });
    await acceso(req.tenant.id, { inspectorId: i.id, accion: 'entrar', ip: ipDe(req) });
    return { ok: true, nombre: i.nombre, hasta: i.valido_hasta };
  });
  app.get('/api/inspeccion/yo', { preHandler: soloInspector }, async req => {
    const ts = await trabajadores(req.tenant.id);
    return { ok: true, nombre: req.inspector.nombre, hasta: req.inspector.valido_hasta, taller: req.tenant.nombre, trabajadores: ts.map(t => ({ id: t.id, nombre: t.nombre, activo: t.activo })) };
  });
  app.get('/api/inspeccion/informe', { preHandler: soloInspector }, async (req, reply) => {
    const r = rango(req.query || {}, 120);
    if (!r.ok) return reply.code(400).send({ ok: false, error: 'Periodo demasiado largo para pantalla; usa la exportación' });
    const ts = await trabajadores(req.tenant.id);
    const uid = Number((req.query || {}).user) || null;
    const ids = ts.map(t => t.id).filter(id => !uid || id === uid);
    const inf = ids.length ? await informe(req.tenant.id, ids, r.desde, r.hasta) : [];
    await acceso(req.tenant.id, { inspectorId: req.inspector.id, accion: 'ver', periodo: r.desde + '/' + r.hasta, trabajadores: inf.map(p => p.nombre).join(', '), ip: ipDe(req) });
    return { ok: true, desde: r.desde, hasta: r.hasta, informe: inf };
  });
  app.get('/api/inspeccion/exportar.:formato', { preHandler: soloInspector }, async (req, reply) => {
    const formato = req.params.formato === 'pdf' ? 'pdf' : 'csv';
    const r = rango(req.query || {}, 1500);
    const ts = await trabajadores(req.tenant.id);
    const uid = Number((req.query || {}).user) || null;
    const ids = ts.map(t => t.id).filter(id => !uid || id === uid);
    const inf = ids.length ? await informe(req.tenant.id, ids, r.desde, r.hasta) : [];
    return exportar(reply, req.tenant, inf, formato, { desde: r.desde, hasta: r.hasta, generadoPor: 'Inspección (' + req.inspector.nombre + ')', quien: { inspectorId: req.inspector.id, ip: ipDe(req) } });
  });
  app.post('/api/inspeccion/salir', async (req, reply) => { reply.clearCookie(COOKIE_I, { path: '/api/inspeccion' }); return { ok: true }; });

  // ----- Tablet del taller (sin sesión de empleado: nombre + PIN en cada fichaje) -----
  async function terminal(req) {
    const t = String(req.headers['x-terminal'] || '');
    return t ? one('SELECT * FROM jornada_terminales WHERE token_hash=$1 AND tenant_id=$2 AND activo', [sha(t), req.tenant.id]) : null;
  }
  const soloTerminal = async (req, reply) => {
    req.terminal = await terminal(req);
    if (!req.terminal) return reply.code(401).send({ ok: false, error: 'Esta tablet no está autorizada' });
    if (!configJornada(req.tenant).activo) return reply.code(403).send({ ok: false, error: 'El registro de jornada todavía no está activado' });
  };
  async function pinTerminal(req, reply) {
    const b = req.body || {};
    const u = await one(`SELECT u.*, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.id=$2 AND u.activo`, [req.tenant.id, b.user_id]);
    if (!u || !tiene(u.permisos, 'jornada.fichar')) { reply.code(404).send({ ok: false, error: 'Usuario no válido' }); return null; }
    if (!u.pin_hash) { reply.code(409).send({ ok: false, error: 'Primero crea tu PIN entrando en la app desde tu móvil o desde oficina' }); return null; }
    const r = await reservarIntentoPin(u.id);
    if (!r) { reply.code(429).send({ ok: false, error: 'Demasiados intentos. Espera 15 minutos.' }); return null; }
    if (!pinOk(String(b.pin || ''), u.pin_hash)) {
      await auditar(u.tenant_id, u.id, r.pin_fallos >= 5 ? 'pin_bloqueado' : 'pin_fallido', { terminal: req.terminal.nombre });
      reply.code(401).send({ ok: false, error: 'PIN incorrecto' }); return null;
    }
    await pinBueno(u.id);
    return u;
  }
  app.get('/api/terminal/usuarios', { preHandler: soloTerminal }, async req => {
    const ts = await trabajadores(req.tenant.id, true);
    return { ok: true, taller: req.tenant.nombre, terminal: req.terminal.nombre, activo: !!configJornada(req.tenant).activo, usuarios: ts.map(t => ({ id: t.id, nombre: t.nombre })) };
  });
  app.post('/api/terminal/estado', { preHandler: soloTerminal }, async (req, reply) => {
    const u = await pinTerminal(req, reply); if (!u) return;
    const e = await estadoActual(req.tenant.id, u.id);
    return { ok: true, nombre: u.nombre, estado: e.estado, efectivas: e.efectivas, entrada: e.entrada };
  });
  app.post('/api/terminal/marcar', { preHandler: soloTerminal }, async (req, reply) => {
    const u = await pinTerminal(req, reply); if (!u) return;
    const r = await marcar(req.tenant, u, String((req.body || {}).tipo || ''), { origen: 'terminal', req });
    if (!r.ok) return reply.code(r.codigo).send(r);
    return Object.assign(r, { nombre: u.nombre });
  });
}

// ---------- Tareas automáticas ----------
// Recordatorios al trabajador (Ajustes → Personal → Recordatorios, config.recordatorios · 20/11/2026), cada minuto:
//   entrada: X min después de su hora de entrada sin haber fichado (una vez al día)
//   salida:  X min después de su hora de salida y sigue dentro (una vez)
//   pausa:   lleva más de X min en pausa (una vez por pausa)
//   trabajo: está dentro, fuera de pausa, sin ningún trabajo fichado (coche o actividad sin OT) desde hace X min;
//            se repite cada Y min, como mucho Z veces al día. Solo a quien ficha trabajos (tiempos.fichar).
// Solo con el registro de jornada activado. Lo enviado queda en recordatorios_enviados.
// 04/12/2026 (José: «que se le recuerde constantemente si no está fichada la entrada, ninguna situación de trabajo, ningún
// coche»): la entrada se repite cada `entradaRepetir` min durante su turno hasta que fiche, y el de trabajo cada `trabajoRepetir`
// min sin límite (`trabajoMax` 0). No se avisa a quien tiene una ausencia ese día (vacaciones, baja… de Plan).
export const RECORDATORIOS_BASE = { entrada: true, entradaMin: 5, entradaRepetir: 5, salida: true, salidaMin: 15, pausa: true, pausaMin: 45, trabajo: true, trabajoMin: 5, trabajoRepetir: 5, trabajoMax: 0 };
export const configRecordatorios = t => Object.assign({}, RECORDATORIOS_BASE, ((t && t.config) || {}).recordatorios || {});
async function yaEnviado(t, u, dia, tipo) { return one('SELECT n, ultimo FROM recordatorios_enviados WHERE tenant_id=$1 AND user_id=$2 AND dia=$3 AND tipo=$4', [t, u, dia, tipo]); }
async function apuntar(t, u, dia, tipo) {
  await q(`INSERT INTO recordatorios_enviados(tenant_id, user_id, dia, tipo) VALUES ($1,$2,$3,$4)
    ON CONFLICT (tenant_id, user_id, dia, tipo) DO UPDATE SET n=recordatorios_enviados.n+1, ultimo=now()`, [t, u, dia, tipo]);
}
export async function recordarFichar(ahora = new Date()) {
  const tenants = await all("SELECT * FROM tenants WHERE activo AND (config->'jornada'->>'activo')::boolean IS TRUE");
  const hoy = diaLocal(ahora), t0 = ahora.getTime();
  let n = 0;
  for (const t of tenants) {
    const c = configRecordatorios(t);
    if (!c.entrada && !c.salida && !c.pausa && !c.trabajo) continue;
    const ts = await trabajadores(t.id, true);
    if (!ts.length) continue;
    const cal = await calendarios(t.id, ts.map(u => u.id));
    const fest = await festivos(t.id);
    const enviar = async (u, tipo, titulo, cuerpo, url = '/#/taller') => {
      await notificar(t, { userIds: [u.id] }, { titulo, cuerpo, url, tag: 'recordar-' + tipo + '-' + hoy }).catch(() => {});
      await apuntar(t.id, u.id, hoy, tipo); n++;
    };
    const ausentes = new Set((await all(`SELECT user_id FROM indicadores_ausencias WHERE tenant_id=$1 AND $2::date BETWEEN desde AND hasta AND hora_desde IS NULL`, [t.id, hoy]).catch(() => [])).map(r => Number(r.user_id)));
    for (const u of ts) {
      if (ausentes.has(Number(u.id))) continue;
      const tu = turnoDelDia(cal[u.id], hoy, fest);
      const ini = tu && tu.entrada ? horaLocal(hoy, tu.entrada).getTime() : null, fin = tu && tu.salida ? horaLocal(hoy, tu.salida).getTime() : null;
      const e = await estadoActual(t.id, u.id, ahora);
      const desde = e.ultimo ? new Date(e.ultimo.ts).getTime() : null;
      // entrada: entre X y X+55 min después de su hora sin ningún fichaje hoy
      if (c.entrada && ini && !e.marcajes.length && t0 >= ini + c.entradaMin * 60000 && t0 <= (fin || ini + 60 * 60000)) {
        const r = await yaEnviado(t.id, u.id, hoy, 'entrada'), rep = Number(c.entradaRepetir) || 0;
        if (!r || (rep > 0 && t0 - new Date(r.ultimo).getTime() >= rep * 60000))
          await enviar(u, 'entrada', '🕘 No has fichado la entrada', 'Hoy entras a las ' + tu.entrada + '. Sin la entrada no cuenta ningún trabajo ni ningún coche: ficha la entrada en la app o en la tablet.');
        continue;
      }
      if (e.estado === 'fuera') continue;
      // salida: sigue dentro X min después de su hora de salida (hasta 3 h después)
      if (c.salida && fin && t0 >= fin + c.salidaMin * 60000 && t0 <= fin + 3 * 3600e3 && !await yaEnviado(t.id, u.id, hoy, 'salida')) {
        await enviar(u, 'salida', '🏁 ¿Has fichado la salida?', 'Tu turno acababa a las ' + tu.salida + ' y sigues dentro. Si ya te has ido, ficha la salida.');
        continue;
      }
      // pausa: una vez por pausa (la clave lleva la hora de inicio)
      if (e.estado === 'pausa') {
        const k = 'pausa:' + desde;
        if (c.pausa && desde && t0 - desde >= c.pausaMin * 60000 && !await yaEnviado(t.id, u.id, hoy, k))
          await enviar(u, k, '☕ ¿Sigues en pausa?', 'Llevas ' + Math.round((t0 - desde) / 60000) + ' min en pausa. Si ya has vuelto, ficha «Vuelvo».');
        continue;
      }
      // trabajo: dentro de su turno, sin trabajo en marcha desde hace X min
      if (!c.trabajo || !tiene(u.permisos, 'tiempos.fichar')) continue;
      if (fin && t0 > fin - 10 * 60000) continue;
      if (await one('SELECT 1 FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND fin IS NULL AND NOT anulado', [t.id, u.id])) continue;
      const ult = await one('SELECT max(fin) AS fin FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND NOT anulado AND fin >= $3', [t.id, u.id, horaLocal(hoy, 0)]);
      const libreDesde = Math.max(desde || 0, ult && ult.fin ? new Date(ult.fin).getTime() : 0);
      if (!libreDesde || t0 - libreDesde < c.trabajoMin * 60000) continue;
      const r = await yaEnviado(t.id, u.id, hoy, 'trabajo');
      if (r && ((Number(c.trabajoMax) > 0 && r.n >= c.trabajoMax) || t0 - new Date(r.ultimo).getTime() < c.trabajoRepetir * 60000)) continue;
      await enviar(u, 'trabajo', '⏱️ No estás fichando ningún trabajo', 'Llevas ' + Math.round((t0 - libreDesde) / 60000) + ' min sin fichar. Ficha el coche en el que estás o una actividad sin OT.');
    }
  }
  return n;
}

// Incidencias de un día ya cerrado (olvidos): se crean las que aplican y se resuelven las que ya no
export async function revisarDia(tenantId, userId, dia, autorId = null) {
  if (dia >= diaLocal(new Date())) return;
  const d = (await cargar(tenantId, [userId], dia, dia))[userId];
  const r = resumenDia(d.dias[dia] || [], { cerrado: true });
  const graves = ['sin_salida', 'sin_entrada', 'pausa_abierta'];
  for (const p of r.problemas.filter(x => graves.includes(x))) {
    const nueva = await one(`INSERT INTO jornada_incidencias(tenant_id,user_id,fecha,tipo,detalle) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,user_id,fecha,tipo) DO UPDATE SET estado='abierta', resuelta_por=NULL, resuelta_en=NULL WHERE jornada_incidencias.estado='resuelta' AND jornada_incidencias.resuelta_por IS NULL RETURNING id, (xmax = 0) AS insertada`,
      [tenantId, userId, dia, p, INC_TXT[p] + ' el ' + dia.split('-').reverse().join('/')]);
    if (nueva && nueva.insertada) {
      const u = await one('SELECT nombre FROM users WHERE id=$1', [userId]);
      await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,'Jornada',$4,'[]','pendiente')`,
        [tenantId, '🕘 Jornada: ' + INC_TXT[p].toLowerCase() + ' · ' + u.nombre, 'Día ' + dia.split('-').reverse().join('/') + '. Corrígelo en Jornada con su motivo.', 'jornada-inc:' + nueva.id]);
    }
  }
  const abiertas = await all(`SELECT id, tipo FROM jornada_incidencias WHERE tenant_id=$1 AND user_id=$2 AND fecha=$3 AND estado='abierta' AND tipo = ANY($4)`, [tenantId, userId, dia, graves]);
  for (const i of abiertas) if (!r.problemas.includes(i.tipo)) {
    await q(`UPDATE jornada_incidencias SET estado='resuelta', resuelta_por=$1, resuelta_en=now() WHERE id=$2`, [autorId, i.id]);
    await q(`UPDATE avisos SET estado='hecho', resuelto_por='Corrección de jornada', resuelto_en=now() WHERE tenant_id=$1 AND ref=$2 AND estado<>'hecho'`, [tenantId, 'jornada-inc:' + i.id]);
  }
}

// Recorre los últimos 7 días cerrados de todos los trabajadores de los talleres con la jornada activada
export async function revisarIncidencias() {
  const tenants = await all("SELECT id, config FROM tenants WHERE activo AND (config->'jornada'->>'activo')::boolean IS TRUE");
  const hoy = diaLocal(new Date());
  let n = 0;
  for (const t of tenants) {
    const ts = await trabajadores(t.id, true);
    for (const u of ts) for (let k = 1; k <= 7; k++) {
      const dia = diaLocal(new Date(horaLocal(hoy, 12).getTime() - k * 864e5));
      await revisarDia(t.id, u.id, dia); n++;
    }
  }
  return n;
}

// Comprueba la cadena de huellas de marcajes y correcciones
export async function verificarCadena(tenantId) {
  const fallos = [];
  for (const [tabla, contenido] of [['jornada_marcajes', contenidoMarcaje], ['jornada_correcciones', contenidoCorreccion]]) {
    const filas = await all(`SELECT * FROM ${tabla} WHERE tenant_id=$1 ORDER BY id`, [tenantId]);
    // tras una purga, el primer registro que queda enlaza con uno ya borrado: se parte de su eslabón
    let prev = filas.length ? filas[0].hash_prev : 'inicio';
    for (const f of filas) {
      if (f.hash_prev !== prev) fallos.push(tabla + ' #' + f.id + ': eslabón anterior no cuadra');
      if (encadenar(f.hash_prev, contenido(f)) !== f.hash) fallos.push(tabla + ' #' + f.id + ': contenido alterado');
      prev = f.hash;
    }
  }
  return { ok: !fallos.length, detalle: fallos.length ? fallos.slice(0, 20).join('; ') : 'Cadena correcta' };
}

export async function verificarTodos() {
  const tenants = await all("SELECT id FROM tenants WHERE activo");
  for (const t of tenants) {
    const hay = await one('SELECT 1 FROM jornada_marcajes WHERE tenant_id=$1 LIMIT 1', [t.id]);
    if (!hay) continue;
    const r = await verificarCadena(t.id);
    await acceso(t.id, { accion: r.ok ? 'verificar_ok' : 'verificar_fallo', trabajadores: r.detalle });
    if (!r.ok) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','urgente','⛔ Registro de jornada: la cadena de huellas no cuadra',$2,'Jornada',$3,'[]','pendiente')`,
      [t.id, r.detalle, 'jornada-cadena:' + diaLocal(new Date())]);
  }
}

// Conservación: se purgan los registros con más de 4 años (y queda constancia)
export async function purgar() {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('jornada.purga', 'si', true)");
    const lim = "now() - interval '4 years'";
    const r1 = await c.query(`DELETE FROM jornada_conformidades WHERE ts_servidor < ${lim}`);
    const r2 = await c.query(`DELETE FROM jornada_correcciones WHERE ts_servidor < ${lim} AND NOT EXISTS (SELECT 1 FROM jornada_conformidades f WHERE f.correccion_id=jornada_correcciones.id)`);
    const r3 = await c.query(`DELETE FROM jornada_marcajes m WHERE ts_servidor < ${lim} AND NOT EXISTS (SELECT 1 FROM jornada_correcciones k WHERE k.marcaje_id=m.id)`);
    const r4 = await c.query(`DELETE FROM jornada_accesos WHERE ts_servidor < ${lim}`);
    await c.query('COMMIT');
    const total = r1.rowCount + r2.rowCount + r3.rowCount + r4.rowCount;
    if (total) for (const t of await all('SELECT id FROM tenants')) await acceso(t.id, { accion: 'purga', trabajadores: `Registros de más de 4 años eliminados: ${r3.rowCount} marcajes, ${r2.rowCount} correcciones, ${r1.rowCount} conformidades, ${r4.rowCount} accesos` });
    return total;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
