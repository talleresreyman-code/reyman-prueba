// Planificador de citas (fase 1 del flujo del coche, docs/DISENO_FLUJO_COCHE.md).
// La cita ES la OT de GemiCar: en 01 PENDIENTE CONFIRMAR CITA / 02 PENDIENTE CONFIRMAR FECHA está «por confirmar» y en
// 03 CITA CONFIRMADA tiene su día y hora (FechaEntrada). GemiCar es solo lectura: la app no crea ni cambia citas en GemiCar.
// La app añade lo que GemiCar no tiene (tabla citas): motivo, tipo (deja el coche / espera), horas previstas, coche de
// sustitución, el hueco que propone la app, la respuesta del cliente al recordatorio, «no vino» y anulada, y notas.
// Los huecos salen de la carga de trabajo de Planificación (calcularCarga): horas libres del taller por día, con el
// máximo de citas al día, la franja de entrada y el margen que se ponen en Ajustes → Agenda de citas (config.citas).
import { all, one, q, siFalla } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset, olvidarDataset } from '../taller/routes.js';
import { calcularCarga } from '../plan/carga.js';
import { pendientes } from '../plan/routes.js';
import { fichaOT } from '../taller/ficha.js';

// Diferencia de Madrid con UTC (ms) para una fecha y hora locales 'AAAA-MM-DDTHH:MM'
function offsetMadrid(local) {
  const d = new Date(local + ':00Z');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime();
}

export const modulo = { id: 'citas', titulo: 'Citas', icono: 'cita', orden: 19, menu: true, permisos: ['citas.ver'] };

export const CITAS_BASE = {
  maxDia: 4, franjaDesde: '08:00', franjaHasta: '09:30', paso: 30, margenHoras: 2, cochesSustitucion: 1, diasBusqueda: 20,
  motivos: ['REVISIÓN / MANTENIMIENTO | 2', 'DIAGNOSIS | 1', 'PRE-ITV | 1', 'FRENOS | 2', 'NEUMÁTICOS | 1', 'DISTRIBUCIÓN | 6', 'EMBRAGUE | 6', 'AIRE ACONDICIONADO | 1', 'OTROS | 2'],
  // Ajustes → Recordatorios y canales (22/11/2026). La app solo guarda los ajustes y se los da a n8n
  // (/api/ingest/citas/ajustes): el envío del recordatorio lo hará un flujo de n8n, que aún no existe (lleva estudio de coste).
  recordatorio: false, recordatorioDias: 1, recordatorioHora: '18:00', recordatorioCanal: 'whatsapp', recordatorioFinde: false,
  canales: ['whatsapp', 'web', 'telefono']
};
export const CANALES_CITA = [['whatsapp', 'WhatsApp (asistente)'], ['web', 'Formulario de la web'], ['connect', 'Reyman Connect'], ['telefono', 'Teléfono u oficina']];
export function ajustesCanales(tenant) {
  const c = configCitas(tenant);
  return {
    recordatorio: { activo: !!c.recordatorio, diasAntes: Number(c.recordatorioDias) || 1, hora: c.recordatorioHora || '18:00', canal: c.recordatorioCanal === 'correo' ? 'correo' : 'whatsapp', finDeSemana: !!c.recordatorioFinde },
    canales: (Array.isArray(c.canales) ? c.canales : CITAS_BASE.canales).filter(x => CANALES_CITA.some(o => o[0] === x))
  };
}
export const configCitas = tenant => Object.assign({}, CITAS_BASE, ((tenant && tenant.config) || {}).citas || {});
export const motivosDe = cfg => (cfg.motivos || []).map(s => { const [t, h] = String(s).split('|'); return { t: t.trim(), h: Number(String(h || '').replace(',', '.')) || 0 }; }).filter(m => m.t);

const SISTEMA = { id: 0, nombre: 'Citas', permisos: ['plan.ver'], config: {} };
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaLocal = d => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const lunes = d => { const x = new Date(d + 'T12:00:00Z'); const w = (x.getUTCDay() + 6) % 7; return sumaDias(d, -w); };
const fechaOK = v => { const x = String(v || '').trim(); return !x || /^(1899|1900)/.test(x) ? '' : x.replace('T', ' ').slice(0, 16); };
const aMin = h => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// 01 / 02 → por confirmar · 03 → confirmada. Por el nombre de la situación («01 …», «03 …»); si no hay nombres, los id de Reyman.
function tipoSituacion(tenant) {
  const S = (((tenant.config || {}).taller || {}).situaciones) || {};
  return id => {
    const n = String((S[String(id)] || [''])[0]).trim();
    const c = (n.match(/^(\d{2})(?!\d)/) || [])[1];
    if (c) return c === '01' || c === '02' ? 'pendiente' : c === '03' ? 'confirmada' : null;
    return ['2', '3'].includes(String(id)) ? 'pendiente' : ['4', '5', '25'].includes(String(id)) ? 'confirmada' : null;
  };
}
const nombreSit = (tenant, id) => String(((((tenant.config || {}).taller || {}).situaciones || {})[String(id)] || [''])[0]) || 'Situación ' + id;

// Las OT de GemiCar que son citas, con lo de la app
// 02/12/2026: las citas anuladas no salen en Citas (al anular se anula también la OT de la app)
async function citasDe(tenant, permisos) {
  return (await citasTodas(tenant, permisos)).filter(c => c.estado !== 'anulada');
}
async function citasTodas(tenant, permisos) {
  const t = tenant.id, tipoS = tipoSituacion(tenant);
  const d = await dataset(t, 'ots_abiertas');
  const filas = ((d && d.filas) || []).filter(o => o.Estado === '0' && tipoS(o.idSituacion));
  const ids = filas.map(o => String(o.idOT));
  const app = new Map((await all('SELECT c.*, u.nombre AS quien FROM citas c LEFT JOIN users u ON u.id=c.actualizado_por WHERE c.tenant_id=$1 AND c.ot_ref = ANY($2)', [t, ids])).map(r => [r.ot_ref, r]));
  const alta = new Map((await all(`SELECT ot_id, min(created_at) AS desde FROM ot_situaciones_log WHERE tenant_id=$1 AND ot_id = ANY($2) GROUP BY ot_id`, [t, ids])).map(r => [r.ot_id, r.desde]));
  const mo = new Map((await pendientes(tenant)).map(p => [p.id, p.previsto]));
  // 30/11/2026: día, hora y avería cambiados a mano en la app (ot_datos_app) mandan sobre los de GemiCar (GemiCar no se toca)
  const cambiado = new Map((await all('SELECT ot_ref, datos FROM ot_datos_app WHERE tenant_id=$1 AND ot_ref = ANY($2)', [t, ids]).catch(siFalla('citas:79', []))).map(r => [r.ot_ref, r.datos || {}]));
  const verCli = tiene(permisos, 'taller.ver_clientes'), verTel = tiene(permisos, 'taller.docs_enviar');
  const cfg = configCitas(tenant), mot = motivosDe(cfg);
  return filas.map(o => {
    const id = String(o.idOT), a = app.get(id) || {}, estadoS = tipoS(o.idSituacion), ca = cambiado.get(id) || {};
    const entGem = fechaOK(o.FechaEntrada), entApp = 'entrada' in ca ? fechaOK(ca.entrada) : null;
    const entrada = estadoS === 'confirmada' ? (entApp != null ? entApp : entGem) : '';
    const minGem = Number(mo.get(id)) || 0;
    const horasMot = (mot.find(m => m.t === a.motivo) || {}).h || 0;
    const horas = minGem ? Math.round(minGem / 6) / 10 : a.horas != null ? Number(a.horas) : horasMot || null;
    return {
      ot: id, num: o.NumOT || '', mat: o.Matricula || '', vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '), averia: String('averia' in ca ? ca.averia || '' : o.Averia || '').slice(0, 2000),
      app: Number(id) >= 900000000, cambiadaApp: estadoS === 'confirmada' && entApp != null && entApp !== entGem ? { gemicar: entGem } : null,
      cliente: verCli ? (o.NombreCliente || '') : '', movil: verTel ? String(o.Movil || '') : '',
      sit: String(o.idSituacion), sitNombre: nombreSit(tenant, o.idSituacion), estadoGemicar: estadoS,
      dia: entrada ? entrada.slice(0, 10) : '', hora: entrada && entrada.slice(11, 16) !== '00:00' ? entrada.slice(11, 16) : '',
      entrega: fechaOK(o.FechaPrevistaEntrega).slice(0, 10), pedida: alta.get(id) || null,
      horas, horasDe: minGem ? 'gemicar' : a.horas != null ? 'app' : horasMot ? 'motivo' : '',
      motivo: a.motivo || '', tipo: a.tipo || 'deja', sustitucion: !!a.sustitucion, confirmacion: a.confirmacion || 'sin', confirma: a.confirma || '',
      estado: a.estado || 'activa', motivoEstado: a.motivo_estado || '', notas: a.notas || '',
      propuesta: a.propuesta_dia ? { dia: diaLocal(new Date(a.propuesta_dia)), hora: a.propuesta_hora || '' } : null,
      actualizado: a.actualizado || null, quien: a.quien || ''
    };
  });
}

// Huecos libres del taller por día (de la carga de Planificación), desde `desde` durante `n` semanas
async function capacidad(tenant, desde, semanas) {
  const out = {};
  if (!calcularCarga) return out;
  // 04/12/2026: las semanas a la vez (antes una detrás de otra: Citas tardaba 1-2 s)
  const rs = await Promise.all(Array.from({ length: semanas }, (_, i) => calcularCarga(tenant, SISTEMA, sumaDias(desde, 7 * i)).catch(() => null)));
  for (const r of rs) {
    if (!r || !r.ok) continue;
    for (const x of r.taller || []) if (!x.pasado) out[x.dia] = { libre: x.libre, cap: x.cap, pct: x.pct };
  }
  return out;
}

// Bloqueos de la agenda (días cerrados o con menos plazas): { 'AAAA-MM-DD': { plazas, motivo, quien } }
export async function bloqueosAgenda(tenantId, desde, hasta) {
  const out = {};
  for (const r of await all(`SELECT b.dia::text AS dia, b.plazas, b.motivo, u.nombre FROM agenda_bloqueos b LEFT JOIN users u ON u.id=b.user_id
    WHERE b.tenant_id=$1 AND b.dia BETWEEN $2 AND $3`, [tenantId, desde, hasta]).catch(siFalla('citas:122', []))) out[r.dia] = { plazas: r.plazas, motivo: r.motivo, quien: r.nombre || '' };
  return out;
}
// Plazas del día: las de Ajustes o las del bloqueo, si son menos
const plazasDia = (cfg, bloq, d) => Math.min(Number(cfg.maxDia) || 99, bloq && bloq[d] ? bloq[d].plazas : 99);

// Días y horas que la app propone para una cita por confirmar
function proponer(cita, lista, cap, cfg, hoy, bloq = {}) {
  const dias = Object.keys(cap).filter(d => d > hoy).sort();
  const h = Number(cita.horas) || 0, margen = (Number(cfg.margenHoras) || 0) * 60;
  const out = [];
  for (const d of dias) {
    const delDia = lista.filter(c => c.dia === d && c.estado === 'activa');
    if (delDia.length >= plazasDia(cfg, bloq, d)) continue;
    if (cap[d].libre - h * 60 < margen) continue;
    if (cita.sustitucion && delDia.filter(c => c.sustitucion).length >= (Number(cfg.cochesSustitucion) || 0)) continue;
    const ocupadas = new Set(delDia.map(c => c.hora).filter(Boolean));
    let hora = '';
    for (let m = aMin(cfg.franjaDesde) ?? 480; m <= (aMin(cfg.franjaHasta) ?? 570); m += Number(cfg.paso) || 30) if (!ocupadas.has(hm(m))) { hora = hm(m); break; }
    out.push({ dia: d, hora: hora || cfg.franjaDesde, libre: Math.round((cap[d].libre - h * 60) / 6) / 10, citas: delDia.length });
    if (out.length >= 3) break;
  }
  return out;
}

export function registrar(app) {
  const ver = { preHandler: requiere('citas.ver') };
  const gestionar = { preHandler: requiere('citas.gestionar') };

  // Agenda de la semana: citas confirmadas por día, por confirmar (con propuesta de hueco) y huecos del taller
  app.get('/api/citas', ver, async req => {
    const tenant = req.tenant, cfg = configCitas(tenant), hoy = diaLocal(new Date());
    // con coches de cortesía dados de alta en Registros, cuentan esos (los que se pueden prestar)
    const nc = await one(`SELECT count(*)::int AS n FROM cortesia_coches WHERE tenant_id=$1 AND activo`, [tenant.id]).catch(siFalla('citas:155', null));
    if (nc && nc.n) cfg.cochesSustitucion = nc.n;
    const desde = lunes(DIA.test(String(req.query.desde || '')) ? req.query.desde : hoy);
    const semana = [0, 1, 2, 3, 4].map(i => sumaDias(desde, i));
    const lista = await citasDe(tenant, req.user.permisos);
    const busca = Math.max(1, Math.ceil((Number(cfg.diasBusqueda) || 20) / 7));
    const [cap, capHoy] = await Promise.all([capacidad(tenant, lunes(hoy) > desde ? lunes(hoy) : desde, Math.max(2, busca)), desde <= hoy ? capacidad(tenant, desde, 1) : {}]);
    Object.assign(cap, capHoy);
    const pendientesL = lista.filter(c => c.estadoGemicar === 'pendiente' || (c.estadoGemicar === 'confirmada' && !c.dia));
    const bloq = await bloqueosAgenda(tenant.id, desde < hoy ? desde : hoy, sumaDias(hoy, 70));
    for (const c of pendientesL) if (c.estado === 'activa') c.huecos = proponer(c, lista, cap, cfg, hoy, bloq);
    const dias = semana.map(d => {
      const cs = lista.filter(c => c.dia === d).sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'));
      const act = cs.filter(c => c.estado === 'activa');
      return { dia: d, pasado: d < hoy, citas: cs, n: act.length, horas: Math.round(act.reduce((a, c) => a + (Number(c.horas) || 0), 0) * 10) / 10,
        sustitucion: act.filter(c => c.sustitucion).length, bloqueo: bloq[d] || null, plazas: plazasDia(cfg, bloq, d), libre: cap[d] ? Math.round(cap[d].libre / 6) / 10 : null, cap: cap[d] ? Math.round(cap[d].cap / 6) / 10 : null };
    });
    // citas de días ya pasados que siguen en 03 sin entrar en el taller
    const sinLlegar = lista.filter(c => c.estadoGemicar === 'confirmada' && c.dia && c.dia < hoy && c.estado === 'activa');
    return { ok: true, hoy, desde, semana, dias, pendientes: pendientesL, sinLlegar, config: { maxDia: cfg.maxDia, franjaDesde: cfg.franjaDesde, franjaHasta: cfg.franjaHasta, margenHoras: cfg.margenHoras, cochesSustitucion: cfg.cochesSustitucion },
      motivos: motivosDe(cfg), puede: tiene(req.user.permisos, 'citas.gestionar') };
  });

  // ---------- Bloqueos de la agenda (días cerrados o con menos plazas) ----------
  // Próximos días laborables con sus citas y su bloqueo, para la hoja «Bloquear días»
  app.get('/api/citas/bloqueos', ver, async req => {
    const cfg = configCitas(req.tenant), hoy = diaLocal(new Date()), dias = Math.min(60, Math.max(5, Number(req.query.dias) || 20));
    const fest = new Set((((await dataset(req.tenant.id, 'festivos')) || {}).filas || []).map(f => String(f.fecha || f).slice(0, 10)));
    const lista = (await citasDe(req.tenant, req.user.permisos)).filter(c => c.estado === 'activa');
    const fin = sumaDias(hoy, dias * 2), bloq = await bloqueosAgenda(req.tenant.id, hoy, fin);
    const out = [];
    for (let i = 0; out.length < dias && i < dias * 2; i++) {
      const d = sumaDias(hoy, i), w = new Date(d + 'T12:00:00Z').getUTCDay();
      if (w === 0 || w === 6 || fest.has(d)) continue;
      out.push({ dia: d, citas: lista.filter(c => c.dia === d).length, bloqueo: bloq[d] || null });
    }
    return { ok: true, maxDia: Number(cfg.maxDia) || 4, dias: out, puede: tiene(req.user.permisos, 'citas.gestionar') };
  });
  // plazas: 0 = cerrado; 1…maxDia-1 = menos plazas; null o vacío = día normal
  app.put('/api/citas/bloqueos/:dia', gestionar, async (req, reply) => {
    const d = String(req.params.dia), b = req.body || {}, hoy = diaLocal(new Date());
    if (!DIA.test(d) || d < hoy) return reply.code(400).send({ ok: false, error: 'Día no válido' });
    const motivo = String(b.motivo || '').trim().slice(0, 200);
    if (b.plazas == null || b.plazas === '') {
      await q('DELETE FROM agenda_bloqueos WHERE tenant_id=$1 AND dia=$2', [req.tenant.id, d]);
      await auditar(req.tenant.id, req.user.id, 'agenda_bloqueo', { dia: d, plazas: null });
      return { ok: true, bloqueo: null };
    }
    const plazas = Number(b.plazas);
    if (!Number.isInteger(plazas) || plazas < 0 || plazas > 30) return reply.code(400).send({ ok: false, error: 'Plazas no válidas' });
    await q(`INSERT INTO agenda_bloqueos(tenant_id, dia, plazas, motivo, user_id) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (tenant_id, dia) DO UPDATE SET plazas=EXCLUDED.plazas, motivo=EXCLUDED.motivo, user_id=EXCLUDED.user_id, creado_en=now()`, [req.tenant.id, d, plazas, motivo, req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'agenda_bloqueo', { dia: d, plazas, motivo });
    return { ok: true, bloqueo: { plazas, motivo, quien: req.user.nombre } };
  });
  // n8n: ajustes del recordatorio de cita y canales por los que se aceptan citas (Ajustes → Recordatorios y canales)
  app.get('/api/ingest/citas/ajustes', { preHandler: requiereApiKey }, async req => ({ ok: true, ...ajustesCanales(req.tenant) }));
  // Respuesta del cliente a la cita por WhatsApp (01/12/2026; n8n, asistente, botones «Allí estaré» / «Necesito cambiarla»):
  // { telefono, texto } → la cita confirmada más próxima de ese móvil queda reconfirmada (o «necesita cambiarla»).
  // Con la cita reconfirmada no sale el recordatorio de 48 h.
  app.post('/api/ingest/citas/respuesta', { preHandler: requiereApiKey }, async (req, reply) => {
    const r = await respuestaCita(req.tenant, req.body || {});
    return r.ok ? r : reply.code(r.code || 400).send(r);
  });
  // n8n (asistente de WhatsApp y formulario de la web): bloqueos de los próximos 60 días
  app.get('/api/ingest/citas/bloqueos', { preHandler: requiereApiKey }, async req => {
    const hoy = diaLocal(new Date()), bloq = await bloqueosAgenda(req.tenant.id, hoy, sumaDias(hoy, 60));
    return { ok: true, maxDia: Number(configCitas(req.tenant).maxDia) || 4, canales: ajustesCanales(req.tenant).canales, bloqueos: Object.entries(bloq).map(([fecha, b]) => ({ fecha, plazas: b.plazas, cerrado: b.plazas === 0, motivo: b.motivo })) };
  });

  // n8n («Citas · calendario», 01/12/2026): las OT abiertas de GemiCar y de la app con las columnas de ots_abiertas.csv, para el
  // calendario de Outlook. El día y la hora cambiados en la app mandan; las citas anuladas o que no vinieron en la app no salen (se borran).
  app.get('/api/ingest/citas/calendario', { preHandler: requiereApiKey }, async req => {
    const t = req.tenant.id;
    const filas = ((await dataset(t, 'ots_abiertas')) || {}).filas || [];
    const vivas = filas.filter(o => String(o.Estado || '0') === '0' && o.Prueba !== '1');
    const ids = vivas.map(o => String(o.idOT));
    const cambiado = new Map((await all('SELECT ot_ref, datos FROM ot_datos_app WHERE tenant_id=$1 AND ot_ref = ANY($2)', [t, ids]).catch(siFalla('citas:232', []))).map(r => [r.ot_ref, r.datos || {}]));
    const fuera = new Set((await all("SELECT ot_ref FROM citas WHERE tenant_id=$1 AND ot_ref = ANY($2) AND estado IN ('anulada','no_vino')", [t, ids]).catch(siFalla('citas:233', []))).map(r => r.ot_ref));
    const ots = vivas.filter(o => !fuera.has(String(o.idOT))).map(o => {
      const ca = cambiado.get(String(o.idOT)) || {};
      const ent = 'entrada' in ca && fechaOK(ca.entrada) ? fechaOK(ca.entrada) : fechaOK(o.FechaEntrada);
      return { idOT: String(o.idOT), NumOT: o.NumOT || '', idSituacion: String(o.idSituacion || ''), Estado: '0', Matricula: o.Matricula || '', Marca: o.Marca || '', Modelo: o.Modelo || '',
        NombreCliente: o.NombreCliente || '', CodigoCliente: o.CodigoCliente || '', Movil: o.Movil || '', Fijo: o.Fijo || o.Telefono || '', FechaEntrada: ent, App: Number(o.idOT) >= 900000000 ? '1' : '' };
    });
    return { ok: true, ots };
  });
  // n8n («Citas · gestor de agenda»): citas de la app por día, confirmadas y por confirmar con día (01/12/2026: las del asistente en 02 también ocupan) (las mismas que la pantalla Citas), para no ofrecer días llenos
  app.get('/api/ingest/citas/ocupacion', { preHandler: requiereApiKey }, async req => {
    const lista = await citasDe(req.tenant, ['*']);
    const dias = {};
    for (const c of lista) if (c.dia && (c.estadoGemicar === 'confirmada' || c.estadoGemicar === 'pendiente') && c.estado !== 'anulada' && c.estado !== 'no_vino')
      (dias[c.dia] = dias[c.dia] || []).push({ ot: c.ot, mat: c.mat, hora: c.hora || '08:00', horas: c.horas });
    return { ok: true, maxDia: Number(configCitas(req.tenant).maxDia) || 4, dias };
  });

  // n8n (asistente de WhatsApp, 01/12/2026): el asistente apunta la cita en la app en situación 02 (por confirmar) y la oficina
  // la confirma (pasándola a 03). Body: { nombre, telefono, matricula, marca?, modelo?, fecha 'AAAA-MM-DD', hora 'HH:MM', motivo?, averia?,
  // sustitucion?, tipo? 'deja'|'espera' }. Cliente: el titular del coche si ya existe; si no, el cliente con ese móvil; si no, uno nuevo.
  // Si el coche ya tiene una OT o cita abierta de la app, no se duplica: se devuelve esa.
  app.post('/api/ingest/citas/crear', { preHandler: requiereApiKey }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const { normMatricula } = await import('../taller/importador.js');
    const mat = (normMatricula ? normMatricula(b.matricula || '').matricula : String(b.matricula || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
    if (!mat || mat.length < 4) return reply.code(400).send({ ok: false, error: 'Falta la matrícula' });
    const fecha = String(b.fecha || '').slice(0, 10), hora = /^\d{1,2}:\d{2}$/.test(String(b.hora || '')) ? String(b.hora).padStart(5, '0') : '08:00';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return reply.code(400).send({ ok: false, error: 'Falta la fecha (AAAA-MM-DD)' });
    const entrada = new Date(new Date(fecha + 'T' + hora + ':00Z').getTime() - offsetMadrid(fecha + 'T' + hora));
    // la situación «02 …» por su nombre (las claves son los id de GemiCar: en Reyman, 3 = 02 PENDIENTE CONFIRMAR FECHA)
    const sits = (((req.tenant.config || {}).taller || {}).situaciones) || {};
    // situaciones nuevas (01/12/2026): 01 PENDIENTE DE CITA con «confirma oficina»
    const nuevasSit = !!(((req.tenant.config || {}).taller || {}).situacionesNuevas);
    const sit = nuevasSit ? (Object.keys(sits).find(k => /^01(?!\d)/.test(String((sits[k] || [''])[0]).trim())) || null)
      : Object.keys(sits).find(k => /^02(?!\d)/.test(String((sits[k] || [''])[0]).trim())) || (sits['3'] ? '3' : null);
    if (!sit) return reply.code(409).send({ ok: false, error: 'No existe la situación ' + (nuevasSit ? '01' : '02') + ' en Ajustes → Taller' });
    const ya = await one(`SELECT o.id, o.serie, o.numero, o.situacion FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id WHERE o.tenant_id=$1 AND v.matricula=$2 AND o.estado='abierta' AND o.origen='app' ORDER BY o.id DESC LIMIT 1`, [t, mat]);
    if (ya) return { ok: true, ya: true, id: String(900000000 + ya.id), numero: (ya.serie && ya.serie !== 'APP' ? '1-' + ya.serie + '-' : 'APP-') + ya.numero, situacion: ya.situacion };
    const movil = String(b.telefono || '').replace(/\D/g, '').slice(-9);
    let cliente = null;
    const tit = await one(`SELECT c.id FROM vehiculos v JOIN vehiculo_clientes vc ON vc.vehiculo_id=v.id AND vc.hasta IS NULL JOIN clientes c ON c.id=vc.cliente_id
      WHERE v.tenant_id=$1 AND v.matricula=$2 AND v.baja_en IS NULL AND v.fusionado_en IS NULL ORDER BY (vc.papel='titular') DESC, vc.id DESC LIMIT 1`, [t, mat]);
    if (tit) cliente = { id: tit.id };
    else if (movil.length === 9) { const c = await one(`SELECT id FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND baja_en IS NULL AND right(regexp_replace(coalesce(movil,''),'\\D','','g'),9)=$2 ORDER BY id DESC LIMIT 1`, [t, movil]); if (c) cliente = { id: c.id }; }
    if (!cliente) cliente = { nombre: String(b.nombre || '').trim() || 'CLIENTE WHATSAPP', movil };
    const { crearOtApp } = await import('../taller/ots-app.js');
    const r = await crearOtApp(req.tenant, null, { situacion: sit, matricula: mat, marca: b.marca, modelo: b.modelo, entrada: entrada.toISOString(), cliente,
      averia: String(b.averia || b.motivo || '').slice(0, 2000), motivo: String(b.motivo || 'CITA WHATSAPP').toUpperCase().slice(0, 120), tipo: b.tipo === 'espera' ? 'espera' : 'deja', sustitucion: !!b.sustitucion, horas: b.horas });
    if (!r.ok) return reply.code(r.code || 400).send({ ok: false, error: r.error });
    await q(`UPDATE citas SET confirma='oficina' WHERE tenant_id=$1 AND ot_ref=$2`, [t, String(r.id)]).catch(() => {});
    await auditar(t, null, 'cita_asistente', { ot: r.numero, mat, fecha, hora });
    const { avisoInterno } = await import('../automaticos/envio.js');
    await avisoInterno(req.tenant, { categoria: 'citas', titulo: '📅 Cita del asistente por confirmar: ' + fecha.split('-').reverse().join('/') + ' ' + hora },
      { clave: 'cita-asistente:' + r.id, ot_num: r.numero, matricula: mat, cliente: cliente.nombre || '', telefono: movil ? '34' + movil : '', detalle_txt: String(b.motivo || '') }).catch(() => {});
    return { ok: true, id: r.id, numero: r.numero, situacion: sit };
  });

  // Una cita con la ficha del coche y las sugerencias (revisión, visitas)
  app.get('/api/citas/:ot', ver, async (req, reply) => {
    const lista = await citasDe(req.tenant, req.user.permisos);
    const c = lista.find(x => x.ot === String(req.params.ot));
    if (!c) return reply.code(404).send({ ok: false, error: 'Esa OT no es una cita (01, 02 o 03) en GemiCar' });
    const f = await fichaOT(req.tenant.id, { ot: c.ot, matricula: c.mat }, req.user.permisos).catch(() => null);
    const sugerencias = [];
    if (f && f.encontrado) {
      const r = f.revision;
      if (r && r.dias != null && r.dias <= 60) sugerencias.push('🛠️ ' + (r.dias < 0 ? 'Revisión pasada' : 'Le toca revisión') + (r.prevista ? ' (' + String(r.prevista).slice(0, 10).split('-').reverse().join('/') + ')' : '') + (r.motivo === 'km' ? ' por km' : ' por tiempo'));
      if (f.vehiculo.ultima_itv) { const prox = new Date(f.vehiculo.ultima_itv); prox.setFullYear(prox.getFullYear() + 1); const dd = Math.round((prox - new Date()) / 864e5); if (dd <= 45) sugerencias.push('🔎 ITV: la última fue el ' + diaLocal(new Date(f.vehiculo.ultima_itv)).split('-').reverse().join('/') + ', revisar si le toca'); }
      if (f.visitas && f.visitas[1]) sugerencias.push('🕘 Última visita: ' + String(f.visitas[1].entrada || '').slice(0, 10).split('-').reverse().join('/') + (f.visitas[1].trabajos ? ' · ' + String(f.visitas[1].trabajos).slice(0, 120) : ''));
    }
    // trabajos de la OT (los de la app se pueden quitar; los de GemiCar, no)
    const { otParaTrabajos, BASE_ID } = await import('../taller/ots-app.js');
    const oT = await otParaTrabajos(req.tenant.id, c.ot).catch(() => null);
    const trabajos = oT ? (await all("SELECT id, descripcion, minutos, origen FROM ot_trabajos WHERE tenant_id=$1 AND ot_id=$2 AND estado <> 'anulado' ORDER BY orden, id", [req.tenant.id, oT.id]))
      .map(w => ({ id: String(BASE_ID + w.id), t: w.descripcion, h: Math.round((Number(w.minutos) || 0) / 6) / 10, quitar: w.origen !== 'gemicar' })) : null;
    return { ok: true, cita: c, ficha: f && f.encontrado ? { vehiculo: f.vehiculo, cliente: f.cliente, visitas_total: f.visitas_total } : null, sugerencias, trabajos };
  });

  // Guardar lo de la app (no toca GemiCar)
  app.put('/api/citas/:ot', gestionar, async (req, reply) => {
    const tenant = req.tenant, ref = String(req.params.ot), b = req.body || {};
    const c = (await citasDe(tenant, req.user.permisos)).find(x => x.ot === ref);
    if (!c) return reply.code(404).send({ ok: false, error: 'Esa OT no es una cita (01, 02 o 03) en GemiCar' });
    const horas = b.horas === '' || b.horas == null ? null : Number(String(b.horas).replace(',', '.'));
    if (horas != null && !(horas >= 0 && horas <= 200)) return reply.code(400).send({ ok: false, error: 'Horas no válidas' });
    const pDia = DIA.test(String(b.propuesta_dia || '')) ? b.propuesta_dia : null;
    const pHora = /^\d{2}:\d{2}$/.test(String(b.propuesta_hora || '')) ? b.propuesta_hora : '';
    const v = {
      motivo: String(b.motivo || '').trim().slice(0, 80), tipo: b.tipo === 'espera' ? 'espera' : 'deja', horas, sustitucion: !!b.sustitucion,
      confirmacion: ['sin', 'confirmada', 'cambiar'].includes(b.confirmacion) ? b.confirmacion : 'sin', notas: String(b.notas || '').trim().slice(0, 1000),
      confirma: ['oficina', 'cliente'].includes(b.confirma) ? b.confirma : (c.confirma || '')
    };
    await q(`INSERT INTO citas(tenant_id,ot_ref,ot_num,matricula,motivo,tipo,horas,sustitucion,confirmacion,notas,propuesta_dia,propuesta_hora,creado_por,actualizado_por,confirma)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$14)
      ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET ot_num=EXCLUDED.ot_num, matricula=EXCLUDED.matricula, motivo=EXCLUDED.motivo, tipo=EXCLUDED.tipo, horas=EXCLUDED.horas,
        sustitucion=EXCLUDED.sustitucion, confirmacion=EXCLUDED.confirmacion, notas=EXCLUDED.notas, propuesta_dia=EXCLUDED.propuesta_dia, propuesta_hora=EXCLUDED.propuesta_hora,
        confirma=EXCLUDED.confirma, actualizado=now(), actualizado_por=EXCLUDED.actualizado_por`,
      [tenant.id, ref, c.num, c.mat, v.motivo, v.tipo, v.horas, v.sustitucion, v.confirmacion, v.notas, pDia, pHora, req.user.id, v.confirma]);
    await auditar(tenant.id, req.user.id, 'cita_cambio', { ot: c.num, mat: c.mat, propuesta: pDia ? pDia + ' ' + pHora : '', motivo: v.motivo });
    return { ok: true };
  });

  // No vino / anulada / volver a activa (con motivo)
  app.post('/api/citas/:ot/estado', gestionar, async (req, reply) => {
    const tenant = req.tenant, ref = String(req.params.ot), b = req.body || {};
    const estado = ['activa', 'no_vino', 'anulada'].includes(b.estado) ? b.estado : null;
    if (!estado) return reply.code(400).send({ ok: false, error: 'Estado no válido' });
    const motivo = String(b.motivo || '').trim().slice(0, 300);
    if (estado !== 'activa' && !motivo) return reply.code(400).send({ ok: false, error: 'Pon el motivo' });
    const c = (await citasTodas(tenant, req.user.permisos)).find(x => x.ot === ref);
    if (!c) return reply.code(404).send({ ok: false, error: 'Esa OT no es una cita (01, 02 o 03) en GemiCar' });
    await q(`INSERT INTO citas(tenant_id,ot_ref,ot_num,matricula,estado,motivo_estado,creado_por,actualizado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$7)
      ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET estado=EXCLUDED.estado, motivo_estado=EXCLUDED.motivo_estado, actualizado=now(), actualizado_por=EXCLUDED.actualizado_por`,
      [tenant.id, ref, c.num, c.mat, estado, estado === 'activa' ? '' : motivo, req.user.id]);
    await auditar(tenant.id, req.user.id, 'cita_estado', { ot: c.num, mat: c.mat, estado, motivo });
    if (estado === 'anulada') await anularOtDeCita(tenant.id, ref, motivo, req.user.id).catch(() => {});
    return { ok: true };
  });
}

export function accionRespuesta(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  if (/alli estare|^confirmo|^si,? (alli|confirmo)|^confirmada/.test(t)) return 'confirmada';
  if (/cambiar|no puedo|anular/.test(t)) return 'cambiar';
  return '';
}
export async function respuestaCita(tenant, b) {
  const acc = accionRespuesta(b.texto);
  if (!acc) return { ok: true, ignorado: true };
  const tel = String(b.telefono || '').replace(/\D/g, '').slice(-9);
  if (tel.length !== 9) return { ok: false, code: 400, error: 'Falta el teléfono' };
  const tipoS = tipoSituacion(tenant);
  const ds = await dataset(tenant.id, 'ots_abiertas');
  const ahora = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16);
  const cands = ((ds && ds.filas) || []).filter(o => String(o.Estado) === '0' && tipoS(o.idSituacion) === 'confirmada' &&
    [o.Movil, o.Telefono].some(x => String(x || '').replace(/\D/g, '').slice(-9) === tel) && String(o.FechaEntrada || '') >= ahora.slice(0, 10))
    .sort((a, c) => String(a.FechaEntrada).localeCompare(String(c.FechaEntrada)));
  const o = cands[0];
  if (!o) return { ok: true, sinCita: true };
  const ref = String(o.idOT);
  await q(`INSERT INTO citas(tenant_id, ot_ref, ot_num, matricula, confirmacion) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET confirmacion=EXCLUDED.confirmacion, actualizado=now()`, [tenant.id, ref, o.NumOT || '', o.Matricula || '', acc]);
  if (acc === 'confirmada') await (await import('../taller/ots-app.js')).cerrarAvisoCita(tenant.id, ref, 'El cliente confirmó por WhatsApp').catch(() => {});
  await auditar(tenant.id, null, 'cita_respuesta_cliente', { ot: o.NumOT, respuesta: acc });
  return { ok: true, ot: o.NumOT, matricula: o.Matricula, confirmacion: acc };
}

// 02/12/2026: anular una cita quita la OT de la app que la sostiene (si no tiene albaranes vivos) y su aviso «por confirmar»
export async function anularOtDeCita(tenantId, ref, motivo, userId = null) {
  const id = Number(ref) - 900000000;
  if (!(id > 0)) return false;
  const o = await one(`SELECT id, serie, numero, situacion FROM ots WHERE tenant_id=$1 AND id=$2 AND origen='app' AND estado='abierta'`, [tenantId, id]);
  if (!o) return false;
  const alb = await one(`SELECT 1 FROM albaranes_venta WHERE tenant_id=$1 AND ot_ref=$2 AND estado <> 'anulado' LIMIT 1`, [tenantId, String(ref)]).catch(siFalla('citas:387', null));
  if (alb) return false;
  await q(`UPDATE ots SET estado='anulada', observaciones_internas=trim(observaciones_internas || ' ' || $3), modificado_en=now() WHERE tenant_id=$1 AND id=$2`,
    [tenantId, id, '[Cita anulada: ' + String(motivo || '').slice(0, 200) + ']']);
  const num = (o.serie && o.serie !== 'APP' ? '1-' + o.serie + '-' : 'APP-') + o.numero;
  await q(`INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva, user_id) VALUES ($1,$2,$3,'',$4,NULL,$5)`, [tenantId, String(ref), num, o.situacion, userId]).catch(() => {});
  try { olvidarDataset(tenantId, 'ots_abiertas'); } catch {}
  await (await import('../taller/ots-app.js')).cerrarAvisoCita(tenantId, ref, 'Cita anulada').catch(() => {});
  await auditar(tenantId, userId, 'ot_app_anular', { ot: num, por: 'cita anulada' });
  return true;
}
// Las que ya estaban anuladas con su OT abierta
export async function anularCitasAnuladas(tenantId) {
  let n = 0;
  for (const c of await all(`SELECT ot_ref, motivo_estado FROM citas WHERE tenant_id=$1 AND estado='anulada' AND ot_ref ~ '^9[0-9]{8,}$'`, [tenantId]))
    if (await anularOtDeCita(tenantId, c.ot_ref, c.motivo_estado)) n++;
  return n;
}
