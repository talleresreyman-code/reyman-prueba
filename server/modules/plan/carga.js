// Carga del taller (pestaña principal de Plan): cuánto trabajo tiene cada mecánico y la oficina, hoy y los próximos días,
// y dónde hay huecos. Sin IA ni coste.
//  - Tiempo de cada coche: líneas de la OT de GemiCar (minutos previstos − ya fichado). Si la OT no trae tiempos, el que se apunte en la app.
//  - Mecánico: el elegido en la app; si no, el de la llave (Num. llave de la OT, mapa en la configuración); si no, el de su situación (051/052/053).
//  - Reparto: lo antes posible desde que el coche está en el taller (o desde la hora de la cita), por orden de entrega prevista.
//    Lo asignado a un día concreto en «Reparto» va primero ese día. Los parados (recambio / presupuesto) no cuentan.
//  - Capacidad: turno de Jornada − festivos − ausencias, quitando una reserva para imprevistos (15 % por defecto).
//  - Oficina (José, 12/11/2026): cita = 10 min de preparación (material, presupuesto…) el día que se crea, 8 min de recepción el día
//    y a la hora de la cita y 8 min de recogida el día y hora de recogida (o en cuanto pasa a 09 / 10). Cada persona de oficina
//    tiene su línea de tiempo: lo que tiene hora va a su hora; lo demás, en los huecos.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { diaLocal } from '../../horario.js';
import { dataset } from '../taller/routes.js';
import { evento } from './carga_ia.js';

const DIA = /^\d{4}-\d\d-\d\d$/;
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay() || 7;
const lunes = d => sumaDias(d, 1 - dow(d));
const aMin = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.round(m) % 60).padStart(2, '0');
const r0 = v => Math.round(v);
// ausencias por horas dentro de un día de trabajo (c.aus = [[desde, hasta] en minutos]): el tiempo libre y los bloques las saltan
const absEn = (c, a, b) => (c.aus || []).reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
const libreC = c => Math.max(0, c.fin - c.cursor - absEn(c, c.cursor, c.fin));
const saltar = c => { let otra = true; while (otra) { otra = false; for (const [x, y] of c.aus || []) if (c.cursor >= x && c.cursor < y) { c.cursor = y; otra = true; } } };
// coloca min minutos desde el cursor, partiendo el bloque si hay una ausencia por medio
const colocar = (c, min, b) => { let resto = min; while (resto > 0) { saltar(c); const sig = (c.aus || []).map(([x]) => x).filter(x => x > c.cursor).sort((a, b) => a - b)[0]; const n = Math.min(resto, (sig ?? Infinity) - c.cursor); c.bloques.push(Object.assign({ desde: hm(c.cursor), hasta: hm(c.cursor + n) }, b)); c.cursor += n; resto -= n; } };
// Un coche, un bloque: los trozos seguidos de la misma OT (líneas fijadas en Reparto + el resto de la OT) se ven juntos.
//  El texto es el del coche; cada parte va en «partes» (se ve al pasar el ratón).
const DE_COCHE = ['taller', 'cita', 'fijo'];
export const juntar = bl => {
  const out = [];
  for (const b of bl.slice().sort((x, y) => x.desde.localeCompare(y.desde))) {
    const a = out[out.length - 1];
    if (a && a.ot && a.ot === b.ot && a.hasta === b.desde && DE_COCHE.includes(a.tipo) && DE_COCHE.includes(b.tipo)) {
      a.partes = (a.partes || [a.texto]).concat(b.texto); a.hasta = b.hasta; a.man = a.man || b.man;
      if (a.tipo === 'fijo' && b.tipo !== 'fijo') { a.tipo = b.tipo; a.texto = b.texto; } // el nombre del coche manda sobre la línea suelta
      continue;
    }
    out.push(Object.assign({}, b));
  }
  return out;
};
// Las pruebas fijan la hora del día (si no, fallan de noche o el viernes por la tarde, cuando ya no queda turno hoy)
let minutoFijo = null;
export function _fijarMinutoPruebas(m) { minutoFijo = m; }
// …y el día: en fin de semana, como si fuera el viernes anterior (si no, la semana que se ve ya ha pasado entera)
let diaFijo = null;
export function _fijarDiaPruebas(d) { diaFijo = d; }
const hoyCarga = () => diaFijo || diaLocal(new Date());
const ahoraMin = () => { if (minutoFijo != null) return minutoFijo; const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); return (Number(p.hour) % 24) * 60 + Number(p.minute); };
const fecha = v => { const x = String(v || '').trim(); return !x || /^(1899|1900)/.test(x) ? '' : x.slice(0, 16); };

// Qué hace cada situación de GemiCar en la carga (decidido por José, 09/11/2026). Se puede cambiar en Ajustes de la carga.
//  taller: el coche cuenta como «en el taller» (para toda la app)
//  mec: 'ot' = trabajo de la OT para su mecánico · 'pruebas' = prueba/lavado (min) para el mecánico de pruebas · 'no'
//  ofi: 'ciclo' = recepción y presupuesto al entrar + entrega · 'presupuesto' · 'avisar' · 'entrega' · 'facturar' · 'informe' · 'no' (min = minutos de esa tarea)
//  alba: la tarea de oficina es de la oficina «pura» (Alba): no pasa al tiempo de quien también está en el taller
export const SIT_BASE = {
  2: { taller: false, mec: 'no', ofi: 'no' }, 3: { taller: false, mec: 'no', ofi: 'no' },                            // 01 / 02 pendiente confirmar: ni cita ni carga
  4: { taller: false, mec: 'ot', ofi: 'ciclo' }, 5: { taller: false, mec: 'ot', ofi: 'ciclo' }, 25: { taller: false, mec: 'ot', ofi: 'ciclo' }, // 03 citas
  6: { taller: false, mec: 'no', ofi: 'presupuesto', min: 15 }, 22: { taller: false, mec: 'no', ofi: 'presupuesto', min: 15 },      // 04 / 041 presupuesto
  7: { taller: true, mec: 'ot', ofi: 'ciclo' }, 8: { taller: true, mec: 'ot', ofi: 'ciclo' }, 9: { taller: true, mec: 'ot', ofi: 'ciclo' },
  10: { taller: true, mec: 'ot', ofi: 'ciclo' }, 11: { taller: true, mec: 'ot', ofi: 'ciclo' },                     // 05 / 051 / 052 / 053 en reparación
  12: { taller: true, mec: 'no', ofi: 'presupuesto', min: 15 }, 26: { taller: true, mec: 'no', ofi: 'presupuesto', min: 15 },       // 06 / 061 parado presupuesto
  13: { taller: true, mec: 'no', ofi: 'no' },                                                                        // 07 espera recambio
  14: { taller: true, mec: 'pruebas', ofi: 'no', min: 15 },                                                          // 08 prueba / lavado (José)
  15: { taller: true, mec: 'no', ofi: 'avisar', min: 8, alba: true }, 16: { taller: true, mec: 'no', ofi: 'entrega', min: 8, alba: true }, // 09 / 10 acabados
  17: { taller: false, mec: 'no', ofi: 'no' }, 18: { taller: false, mec: 'no', ofi: 'facturar', min: 5, alba: true },             // 11 / 12 facturar
  19: { taller: false, mec: 'no', ofi: 'no' }, 20: { taller: false, mec: 'no', ofi: 'no' }, 21: { taller: false, mec: 'no', ofi: 'no' }, 23: { taller: false, mec: 'no', ofi: 'no' }, // 13 / 14 / 141 / 15
  27: { taller: false, mec: 'no', ofi: 'informe', min: 15 }                                                          // 081 Trend Cars / informe
};
export function reglasSit(tenant) {
  const c = ((((tenant.config || {}).plan || {}).carga) || {}).situaciones || {};
  const out = {}; for (const k of new Set([...Object.keys(SIT_BASE), ...Object.keys(c)])) out[k] = Object.assign({ taller: false, mec: 'no', ofi: 'no', min: 0 }, SIT_BASE[k] || {}, c[k] || {});
  return out;
}
const CITAS = new Set(['4', '5', '25']);

export const CARGA_BASE = { reserva: 15, reservaOficina: 15, prepCita: 10, recepcion: 8, recogida: 8, mecPruebas: null, plazas: 20, elevadores: 4, oficinaMaxCompartido: 120,
  // tareas fijas de cada día: sacar los coches (quien entra a esa hora) y meterlos (los mecánicos, antes de salir)
  fijas: { sacar: { activo: true, hora: '07:00', min: 30 }, meter: { activo: true, min: 15 } }, oficina: null, llaves: {} };
export function configCarga(tenant) {
  const c = (((tenant.config || {}).plan || {}).carga) || {};
  const f = c.fijas || {};
  return Object.assign({}, CARGA_BASE, c, { llaves: Object.assign({}, c.llaves || {}),
    fijas: { sacar: Object.assign({}, CARGA_BASE.fijas.sacar, f.sacar || {}), meter: Object.assign({}, CARGA_BASE.fijas.meter, f.meter || {}) } });
}
// Quién saca los coches un día: el mecánico que entra a la hora de «sacar» (07:00); si nadie tiene esa entrada en su turno,
// el que entra antes; si no hay horas de entrada (solo minutos), el que tiene la jornada más larga ese día (semana de 9 h)
function sacadorDe(mecs, turnoFn, dia, F) {
  if (!F.sacar.activo) return null;
  // quien está ausente (día entero o al empezar su turno) no saca los coches
  const t = mecs.map(m => ({ id: m.id, tu: turnoFn(m.id, dia) })).filter(x => x.tu.min && !x.tu.ausencia && !(x.tu.parciales || []).some(p => aMin(p.desde) <= (aMin(x.tu.entrada) ?? 480)));
  if (!t.length) return null;
  const exacta = t.find(x => x.tu.entrada && aMin(x.tu.entrada) === aMin(F.sacar.hora)); if (exacta) return exacta.id;
  const conHora = t.filter(x => x.tu.entrada).sort((a, b) => aMin(a.tu.entrada) - aMin(b.tu.entrada));
  if (conHora.length) return conHora.length > 1 && aMin(conHora[0].tu.entrada) === aMin(conHora[1].tu.entrada) ? null : conHora[0].id;
  const max = t.slice().sort((a, b) => b.tu.min - a.tu.min);
  return max.length > 1 && max[0].tu.min === max[1].tu.min ? null : max[0].id;
}
// Tarea fija que le toca ahora a esta persona (para el botón rápido de fichar): sacar coches al entrar a esa hora, meterlos antes de salir
let DEPS = null;
export async function tareaFijaAhora(tenant, user) {
  if (!DEPS) return null;
  const cfg = configCarga(tenant), F = cfg.fijas, hoy = hoyCarga(), ya = ahoraMin();
  const mecs = await all(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND r.clave='mecanico' AND NOT coalesce((u.config->>'prueba')::boolean, false)`, [tenant.id]);
  const turnoFn = await DEPS.calendarios(tenant.id, [...new Set(mecs.map(m => m.id).concat([user.id]))], hoy, hoy);
  const tu = turnoFn(user.id, hoy);
  if (!tu.min || tu.ausencia) return null;
  const ini = aMin(tu.entrada) ?? 480, fin = ini + tu.min;
  const ya_hecha = async k => !!(await one(`SELECT 1 FROM fichajes WHERE tenant_id=$1 AND user_id=$2 AND ot_id='NP' AND linea_id=$3 AND NOT anulado AND (inicio AT TIME ZONE 'Europe/Madrid')::date = $4::date LIMIT 1`, [tenant.id, user.id, k, hoy]));
  if (sacadorDe(mecs, turnoFn, hoy, F) === user.id && ya >= ini - 15 && ya < ini + 90 && !await ya_hecha('sacar_coches')) return { id: 'sacar_coches', texto: '🚗 Sacar coches', min: Number(F.sacar.min) || 30 };
  const rol = (await one('SELECT r.clave FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1', [user.id]) || {}).clave;
  if (F.meter.activo && rol === 'mecanico' && ya >= fin - (Number(F.meter.min) || 15) - 20 && ya < fin && !await ya_hecha('meter_coches')) return { id: 'meter_coches', texto: '🅿️ Meter coches', min: Number(F.meter.min) || 15 };
  return null;
}

// La función que calcula la carga queda disponible para la supervisión con IA (carga_ia.js)
export let calcularCarga = null;

export function registrarCarga(app, { equipo, calendarios, pendientes, asignacionesDesde }) {
  DEPS = { calendarios };
  const verAlgo = { preHandler: async (req, reply) => { await requiere()(req, reply); if (reply.sent) return; if (!tiene(req.user.permisos, 'plan.ver') && !tiene(req.user.permisos, 'plan.propio')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' }); } };

  async function personasOficina(tenant, cfg) {
    const us = await all(`SELECT u.id, u.nombre, u.config, r.clave AS rol FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo ORDER BY u.nombre`, [tenant.id]);
    const validos = us.filter(u => !(u.config || {}).prueba);
    const ids = Array.isArray(cfg.oficina) ? cfg.oficina.map(Number) : validos.filter(u => u.rol === 'oficina' || u.rol === 'admin').map(u => u.id);
    return { lista: validos.filter(u => ids.includes(u.id)).map(u => ({ id: u.id, nombre: u.nombre })), posibles: validos.map(u => ({ id: u.id, nombre: u.nombre })), validos };
  }
  // Quién cuenta como mecánico en la carga: los elegidos en Ajustes de la carga; si no, todos los que tienen situación de taller
  // (051/052/053) o rol de mecánico, aunque no estén en los KPIs (José)
  async function equipoCarga(tenant, cfg, validos) {
    const sitDe = u => (Array.isArray((u.config || {}).situaciones) ? u.config.situaciones : []).map(String);
    const esMec = u => !!(u.config || {}).mecanico;
    if (Array.isArray(cfg.mecanicos)) { const ids = cfg.mecanicos.map(Number); return validos.filter(u => ids.includes(u.id)).map(u => ({ id: u.id, nombre: u.nombre, rol: u.rol, situaciones: sitDe(u) })); }
    const rolDe = id => (validos.find(u => u.id === id) || {}).rol;
    const base = (await equipo(tenant)).map(m => Object.assign({}, m, { rol: rolDe(m.id) })), ids = new Set(base.map(m => m.id));
    return base.concat(validos.filter(u => !ids.has(u.id) && u.rol !== 'oficina' && (sitDe(u).length || esMec(u) || u.rol === 'mecanico')).map(u => ({ id: u.id, nombre: u.nombre, rol: u.rol, situaciones: sitDe(u) })))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  async function carga(tenant, user, desdeVista) {
    const t = tenant.id, cfg = configCarga(tenant), hoy = hoyCarga(), ya = ahoraMin();
    const semIni = lunes(DIA.test(desdeVista || '') ? desdeVista : hoy), semana = [0, 1, 2, 3, 4].map(i => sumaDias(semIni, i));
    const fin = sumaDias(semana[4] > hoy ? semana[4] : hoy, 42); // se simula hasta 6 semanas después de lo que se ve
    const ofi = await personasOficina(tenant, cfg);
    const eq = await equipoCarga(tenant, cfg, ofi.validos), ids = eq.map(m => m.id);
    const turno = await calendarios(t, [...new Set([...ids, ...ofi.lista.map(o => o.id)])], hoy < semIni ? hoy : semIni, fin);
    const ots = await pendientes(tenant);
    const detD = await dataset(t, 'ots_detalle');
    const det = new Map(((detD && detD.filas) || []).map(f => [String(f.idOT), f]));
    const extra = new Map((await all('SELECT ot_id, user_id, sin_asignar, minutos, dividir, espera_h, orden FROM plan_ot WHERE tenant_id=$1', [t])).map(r => [r.ot_id, r]));
    const asig = (await asignacionesDesde(t, hoy, fin)).filter(a => ids.includes(a.user_id));
    // «Num. llave» de GemiCar es texto libre con las iniciales del mecánico (AL, JOS, BR, BRY…): el que tenga un nombre que empiece así
    const sinAcento = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const porIniciales = k => { if (!/^[A-Z]{2,}$/.test(sinAcento(k))) return null; const c = eq.filter(m => sinAcento(m.nombre).startsWith(sinAcento(k))); return c.length === 1 ? c[0].id : null; };
    // situación del mecánico: la que tiene puesta en su usuario; si no, la que lleva su nombre («053 EN REP JOSE»)
    const SITNOM = ((tenant.config || {}).taller || {}).situaciones || {};
    const porSit = sit => { const a = eq.filter(m => (m.situaciones || []).map(String).includes(String(sit))); if (a.length) return a;
      const n = sinAcento((SITNOM[String(sit)] || [''])[0]); if (!/\bREP\b/.test(n)) return [];
      return eq.filter(m => { const p = sinAcento(m.nombre).split(/\s+/)[0]; return p.length >= 3 && new RegExp('\\b' + p + '\\b').test(n); }); };
    const reserva = Math.min(60, Math.max(0, Number(cfg.reserva) || 0)) / 100;
    const turnoAcabado = uid => { const tu = turno(uid, hoy); return !tu.min || ya >= (aMin(tu.entrada) ?? 480) + tu.min; };
    const F = cfg.fijas;
    // mecánicos «de taller» (sacan y meten coches): rol Mecánico; si nadie lo tiene, los que no son de oficina
    let mecsRol = eq.filter(m => m.rol === 'mecanico'); if (!mecsRol.length) mecsRol = eq.filter(m => !ofi.lista.some(o => o.id === m.id));
    const RG = reglasSit(tenant);
    // mecánico de pruebas / lavado (08): el elegido en Ajustes; si no, el que se llame José
    const mecPruebas = (cfg.mecPruebas && eq.some(m => m.id === Number(cfg.mecPruebas))) ? Number(cfg.mecPruebas) : porIniciales('JOS');

    // ---- coches ----
    const coches = [];
    for (const o of ots) {
      const rg = RG[String(o.sit)] || { taller: false, mec: 'no', ofi: 'no' };
      // tipo para la lista: cita / taller (trabajo de mecánico) / oficina (solo oficina) / espera (en el taller, sin carga) / fuera (no sale)
      const tipo = rg.mec !== 'no' ? (CITAS.has(String(o.sit)) ? 'cita' : 'taller') : rg.ofi !== 'no' ? 'oficina' : rg.taller ? 'espera' : 'fuera';
      if (tipo === 'fuera') continue;
      const d = det.get(o.id), x = extra.get(o.id) || {};
      const llave = d ? String(d.NumLlave || '').trim() : '';
      const entrada = fecha(o.entrada) || fecha(d && d.FechaEntrada);
      const entrega = fecha(d && d.FechaPrevistaEntrega) || fecha(o.entrega);
      const kLl = llave.toUpperCase(), porLlave = kLl ? (Number(cfg.llaves[kLl]) || porIniciales(kLl)) : null;
      let resp = null, por = '';
      if (x.sin_asignar) por = 'app';
      else if (x.user_id && eq.some(m => m.id === x.user_id)) { resp = x.user_id; por = 'app'; }
      else if (o.mecanico && eq.some(m => m.id === o.mecanico)) { resp = o.mecanico; por = 'ot'; }   // mecánico de la OT (situaciones nuevas, 01/12/2026)
      else if (porLlave && eq.some(m => m.id === porLlave)) { resp = porLlave; por = 'llave'; }
      else { const s = porSit(o.sit); if (s.length === 1) { resp = s[0].id; por = 'situación'; } }
      // lo fijado en «Reparto» a un día y mecánico
      // lo fijado para hoy a quien ya ha acabado su turno no cuenta como fijo: vuelve a la cola (mañana)
      const fijos = asig.filter(a => a.ot_id === o.id && !(a.dia === hoy && turnoAcabado(a.user_id)));
      const fijasLineas = new Set(fijos.map(a => a.linea_id || '*'));
      const libres = o.lineas.filter(l => !fijasLineas.has(l.id) && !fijasLineas.has('*'));
      const conTiempos = o.lineas.length > 0;
      const resto = conTiempos ? libres.reduce((a, l) => a + l.pend, 0) : (fijasLineas.has('*') ? 0 : Number(x.minutos) || 0);
      const restoPr = rg.mec === 'pruebas' ? Number(rg.min) || 0 : null;
      if (rg.mec === 'pruebas') { resp = mecPruebas; por = 'pruebas'; }
      coches.push({ id: o.id, num: o.num, mat: o.mat, vehiculo: [o.marca, o.modelo].filter(Boolean).join(' '), sit: o.sit, sitNombre: o.sitNombre, tipo, rg, averia: o.averia,
        entrada, entrega, llave, resp, por, minutosApp: x.minutos ?? null, conTiempos, previsto: conTiempos ? o.previsto : (Number(x.minutos) || 0), pend: conTiempos ? o.pend : (Number(x.minutos) || 0),
        dividir: !!x.dividir, esperaH: Number(x.espera_h) || 24, orden: x.orden ?? null, resto: restoPr ?? (rg.mec === 'ot' ? resto : 0), sinTiempo: rg.mec === 'ot' && !conTiempos && !x.minutos, fijos: fijos.map(a => ({ dia: a.dia, user_id: a.user_id, min: a.minutos, texto: a.texto, linea: a.linea_id })) });
    }

    // ---- huecos de cada mecánico, día a día ----
    const dias = []; for (let d = hoy; d <= fin; d = sumaDias(d, 1)) dias.push(d);
    const fila = {}; // fila[uid][dia] = { ini, fin, cursor, cap, turno, carga, bloques, ausencia }
    for (const m of eq) {
      fila[m.id] = {};
      for (const d of dias.concat(semana.filter(s => s < hoy))) {
        const tu = turno(m.id, d), ini = aMin(tu.entrada) ?? 480;
        // tareas fijas: sacar coches al empezar (quien entra a esa hora) y meterlos al final (los mecánicos)
        const sacar = tu.min && sacadorDe(mecsRol, turno, d, F) === m.id ? Number(F.sacar.min) || 0 : 0;
        const meter = F.meter.activo && tu.min && mecsRol.some(x => x.id === m.id) ? Number(F.meter.min) || 0 : 0;
        const parc = tu.parciales || [], aus = parc.map(p => [aMin(p.desde), aMin(p.hasta)]);
        const cap = Math.max(0, r0((tu.min - (tu.parcial || 0) - sacar - meter) * (1 - reserva)));
        const c = { dia: d, turno: tu.min, cap, ini, fin: ini + sacar + cap, cursor: ini + sacar, carga: 0, bloques: [], ausencia: tu.ausencia || null, pasado: d < hoy, fijas: sacar + meter, meter, aus, parcial: tu.parcial || 0 };
        // la ausencia por horas: bloque en su hora; el final del trabajo se corre lo que dura (dentro del turno)
        c.fin += absEn(c, c.cursor, ini + tu.min - meter);
        for (const p of parc) c.bloques.push({ desde: p.desde, hasta: p.hasta, texto: '🩺 Ausente' + (p.nota ? ' · ' + p.nota : ''), tipo: 'ausente', aus: p.id });
        if (sacar) c.bloques.push({ desde: hm(ini), hasta: hm(ini + sacar), texto: '🚗 Sacar coches', tipo: 'fija' });
        if (meter) c.bloques.push({ desde: hm(ini + tu.min - meter), hasta: hm(ini + tu.min), texto: '🅿️ Meter coches', tipo: 'fija' });
        if (d === hoy) { c.cursor = Math.max(ini + sacar, Math.min(c.fin, ya)); c.capRestante = libreC(c); } // hoy: desde ahora, y nunca antes de sacar los coches
        fila[m.id][d] = c;
      }
    }
    // ---- oficina: tareas por coche, repartidas por días y por persona ----
    //  fijas (recepción, entrega, avisar) van su día; las demás (presupuestos, informes, facturar) lo antes posible, sin pasarse.
    //  Primero la oficina «pura» (Alba). Quien está también en el taller (José) coge lo que no cabe, hasta su máximo diario
    //  de oficina, y se le quita de su tiempo de taller. Lo marcado «solo Alba» nunca pasa a otra persona.
    //  Los informes de Trend Cars van siempre a quien está también en el taller (José), nunca a Alba.
    const resOf = Math.min(60, Math.max(0, Number(cfg.reservaOficina) || 0)) / 100;
    const mPrep = Number(cfg.prepCita) || 0, mRecep = Number(cfg.recepcion) || 0, mRecog = Number(cfg.recogida) || 0;
    const maxComp = Math.max(0, Number(cfg.oficinaMaxCompartido) || 0);
    const TAREA = { presupuesto: '📝 Presupuesto', facturar: '🧾 Facturar', informe: '📋 Informe Trend Cars' };
    const tareasOfi = [], sinFecha = [];
    // hora: minuto del día en que hay que hacerlo (recepción a la hora de la cita, recogida a la hora prevista); null = cuando haya hueco
    const tAdd = (d, min, texto, fija, alba, hora, ot) => {
      if (!d || !min) return;
      if (d < hoy) { d = hoy; hora = null; }
      if (d === hoy && hora != null && hora + min <= ya) return; // ya pasó (hecho)
      tareasOfi.push({ dia: d, min, texto, fija: !!fija, alba: !!alba, hora: hora ?? null, ot: ot || null, jose: texto.startsWith(TAREA.informe) });
    };
    const horaDe = v => { const h = aMin(String(v || '').slice(11)); return h ? h : null; }; // 00:00 = sin hora
    // día en que se creó cada OT (la app lo apunta al verla por primera vez)
    const creada = new Map((await all(`SELECT DISTINCT ON (ot_id) ot_id, sit_antes, to_char(created_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS dia
      FROM ot_situaciones_log WHERE tenant_id=$1 ORDER BY ot_id, created_at`, [t])).filter(r => r.sit_antes == null).map(r => [String(r.ot_id), r.dia]));
    for (const co of coches) {
      const rg = co.rg, nomC = co.mat || 'OT ' + co.num, e = (co.entrada || '').slice(0, 10), dEnt = (co.entrega || '').slice(0, 10);
      const recogida = () => {
        if (dEnt && dEnt >= hoy) tAdd(dEnt, mRecog, '🔑 Recogida ' + nomC, true, false, horaDe(co.entrega), co.id);
        else sinFecha.push(co); // sin fecha (o ya pasada): el día en que se termine
      };
      if (rg.ofi === 'ciclo') {
        if (CITAS.has(String(co.sit)) && creada.get(String(co.id)) === hoy) tAdd(hoy, mPrep, '🗂️ Preparar cita ' + nomC, false, false, null, co.id);
        if (e >= hoy) tAdd(e, mRecep, '📥 Recepción ' + nomC, true, false, horaDe(co.entrada), co.id);
        recogida();
      } else if (rg.ofi === 'avisar' || rg.ofi === 'entrega') {
        // 09 / 10 acabado: la recogida, una sola vez; a su día y hora si está prevista, si no, hoy
        const min = Number(rg.min) || mRecog;
        if (dEnt && dEnt >= hoy) tAdd(dEnt, min, '🔑 Recogida ' + nomC, true, !!rg.alba, horaDe(co.entrega), co.id);
        else tAdd(hoy, min, '🔑 Recogida ' + nomC, true, !!rg.alba, null, co.id);
      } else if (rg.ofi !== 'no' && TAREA[rg.ofi]) tAdd(e > hoy ? e : hoy, Number(rg.min) || 0, TAREA[rg.ofi] + ' ' + nomC, false, !!rg.alba, null, co.id);
    }
    const compartidos = ofi.lista.filter(p => ids.includes(p.id)), ofiExcl = ofi.lista.filter(p => !ids.includes(p.id));
    const ofiP = {}; // ofiP[persona][dia] = { cap, carga, tareas }
    for (const p of ofi.lista) { ofiP[p.id] = {}; for (const d of dias) {
      const comp = compartidos.some(x => x.id === p.id), c = comp ? fila[p.id][d] : null;
      const tu = turno(p.id, d), iniP = aMin(tu.entrada) ?? 480; // hoy: solo lo que queda de su turno
      const finP = iniP + (tu.min || 0), desdeP = d === hoy ? Math.max(iniP, ya) : iniP;
      const ausP = (tu.parciales || []).reduce((s, x) => s + Math.max(0, Math.min(finP, aMin(x.hasta)) - Math.max(desdeP, aMin(x.desde))), 0);
      const cap = comp ? (c ? Math.min(maxComp, libreC(c)) : 0) : r0(Math.max(0, finP - desdeP - ausP) * (1 - resOf));
      ofiP[p.id][d] = { cap, carga: 0, tareas: [] };
    } }
    const darA = (pid, d, t) => { const x = ofiP[pid][d]; x.carga += t.min; x.tareas.push(t.texto + ' · ' + r0(t.min) + ' min'); (x.lista = x.lista || []).push(t); t.quien = pid; t.hecha = d; };
    const libreP = (pid, d) => ofiP[pid][d].cap - ofiP[pid][d].carga;
    let pendOf = tareasOfi.slice().sort((a, b) => a.dia.localeCompare(b.dia) || (b.fija - a.fija) || (b.alba - a.alba));
    for (const d of dias) {
      const hoyT = pendOf.filter(t => t.dia <= d).sort((a, b) => (b.fija - a.fija) || a.dia.localeCompare(b.dia));
      for (const t of hoyT) {
        // los informes de Trend Cars los hace quien está también en el taller (José), no la oficina «pura»
        const ex = t.jose && compartidos.length ? null : ofiExcl.find(p => libreP(p.id, d) >= t.min) || null;
        const co = !t.alba ? compartidos.find(p => libreP(p.id, d) >= t.min) : null;
        if (ex) darA(ex.id, d, t); else if (co) darA(co.id, d, t);
        else if (t.fija) { const p = (t.alba ? ofiExcl : ofiExcl.concat(compartidos))[0]; if (p) darA(p.id, d, t); }
      }
      pendOf = pendOf.filter(t => !t.quien);
      if (!pendOf.length) break;
    }
    // lo que coge quien está también en el taller sale de su tiempo de taller ese día
    for (const p of compartidos) for (const d of dias) {
      const x = ofiP[p.id][d], c = fila[p.id][d]; if (!x.carga || !c) continue;
      const n = Math.min(x.carga, libreC(c)); if (n <= 0) continue;
      colocar(c, n, { texto: 'Oficina', tipo: 'oficina' }); c.oficina = (c.oficina || 0) + n;
    }
    const poner = (c, min, b) => { c.carga += min; colocar(c, min, b); };
    // 2) la cola de cada mecánico, lo antes posible: disponible desde la entrada; por entrega prevista y llegada.
    //    Trabajos «desmontar / montar» (p. ej. FAP a limpiar): el tiempo se parte en dos; el montaje no empieza hasta que pasa la espera.
    const libera = co => { const e = co.entrada || ''; const d = e.slice(0, 10); return !d || d < hoy ? { dia: hoy, min: 0 } : { dia: d, min: aMin(e.slice(11)) || 0 }; };
    const clave = co => (co.entrega || '9999') + '|' + (co.entrada || '');
    const cola = co => (co.rg.mec === 'ot' || co.rg.mec === 'pruebas') && co.resto > 0;
    const despues = (dia, min, h) => { const tot = min + Math.round(h * 60); return { dia: sumaDias(dia, Math.floor(tot / 1440)), min: tot % 1440 }; };
    const tareas = co => {
      const lib = libera(co);
      if (!co.dividir || co.rg.mec !== 'ot') return [{ co, falta: co.resto, lib, parte: 0 }];
      const mitad = co.previsto / 2, hecho = Math.max(0, co.previsto - co.pend);
      const p1 = Math.max(0, Math.min(co.resto, mitad - hecho)), p2 = co.resto - p1;
      const b = { co, falta: p2, lib: null, parte: 2 };
      if (p1 <= 0) { b.lib = lib; co.desmontado = true; return [b]; } // ya está desmontado: el montaje cuenta desde ya
      return [{ co, falta: p1, lib, parte: 1, sig: b }];
    };
    const etiqueta = t => t.co.rg.mec === 'pruebas' ? 'Prueba / lavado' : (t.parte === 1 ? '🔧 Desmontar · ' : t.parte === 2 ? '🔩 Montar · ' : '') + t.co.vehiculo;
    // Orden dentro del día: 1) lo que ya se ha empezado (no se deja a medias), 2) los coches en los que se está trabajando
    // (fichaje abierto o ya con tiempo fichado), 3) lo fijado en Reparto para ese día, 4) por entrega prevista y llegada.
    // Nada empieza antes de que el coche entre (hora de la cita).
    const enMarcha = new Set((await all(`SELECT DISTINCT ot_id FROM fichajes WHERE tenant_id=$1 AND fin IS NULL AND NOT anulado`, [t])).map(r => String(r.ot_id)));
    for (const co of coches) { co.ahora = enMarcha.has(String(co.id)); co.enCurso = co.ahora || (co.rg.taller && co.previsto > co.pend); }
    const prio = (x, d) => (x.empezada ? 0 : 10) + (x.co.enCurso ? 0 : 4) + (x.fijo === d ? 0 : 2);
    // Orden puesto a mano (arrastrando en la barra de tiempo): manda sobre lo automático; solo va delante
    // lo que se está fichando ahora mismo (no se para un trabajo en marcha)
    const rango = (x, d) => (x.co.ahora && d === hoy ? 0 : 2) + (x.co.orden != null ? 0 : 1);
    const ordenA = (a, b, d) => rango(a, d) - rango(b, d) || (a.co.orden != null && b.co.orden != null ? a.co.orden - b.co.orden : 0) || prio(a, d) - prio(b, d);
    const maxLib = (a, b) => (a.dia > b.dia || (a.dia === b.dia && a.min >= b.min)) ? a : b;
    for (const m of eq) {
      let pend = coches.filter(co => co.resp === m.id && cola(co)).flatMap(tareas).filter(t => t.falta > 0 || t.sig);
      // lo fijado en Reparto a este mecánico: ese día (o después si no da tiempo), nunca antes de que entre el coche
      for (const co of coches) for (const f of co.fijos) {
        if (f.user_id !== m.id || co.rg.mec !== 'ot' || f.dia < hoy) continue;
        const l = f.linea ? (ots.find(o => o.id === co.id) || { lineas: [] }).lineas.find(x => x.id === f.linea) : null;
        const min = l ? Math.min(f.min, l.pend) : (co.conTiempos ? Math.min(f.min, co.pend) : f.min); if (min <= 0) continue;
        pend.push({ co, falta: min, lib: maxLib(libera(co), { dia: f.dia, min: 0 }), parte: 0, fijo: f.dia, texto: f.texto });
      }
      let di = 0;
      while (pend.some(t => t.lib) && di < dias.length) {
        const d = dias[di], c = fila[m.id][d];
        if (!c || libreC(c) <= 0) { di++; continue; }
        const disp = pend.filter(t => t.lib && (t.lib.dia < d || (t.lib.dia === d && t.lib.min <= c.cursor))).sort((a, b) => ordenA(a, b, d) || clave(a.co).localeCompare(clave(b.co)) || a.parte - b.parte);
        if (!disp.length) {
          const sig = pend.filter(t => t.lib && t.lib.dia === d).map(t => t.lib.min).sort((a, b) => a - b)[0];
          if (sig != null && sig < c.fin) { c.cursor = Math.max(c.cursor, sig); continue; }
          di++; continue;
        }
        const t = disp[0], co = t.co;
        const n = Math.min(t.falta, libreC(c));
        if (n > 0) {
          saltar(c); const ini0 = hm(c.cursor);
          poner(c, n, { ot: co.id, mat: co.mat, num: co.num, man: co.orden != null, texto: t.fijo ? (t.texto || co.vehiculo) : etiqueta(t), tipo: t.fijo ? 'fijo' : co.tipo === 'cita' && t.lib.dia === d ? 'cita' : 'taller', entrega: co.entrega });
          t.empezada = true;
          if (!co.inicio) co.inicio = d + ' ' + ini0;
        }
        t.falta -= n;
        if (t.falta <= 0) {
          pend = pend.filter(x => x !== t);
          if (t.sig) { t.sig.lib = despues(d, c.cursor, co.esperaH); co.montarDesde = t.sig.lib.dia + ' ' + hm(t.sig.lib.min); pend.push(t.sig); }
          else if (!co.fin || d + ' ' + hm(c.cursor) > co.fin) co.fin = d + ' ' + hm(c.cursor);
        }
      }
      for (const x of pend) x.co.fin = null; // no cabe en las próximas semanas
    }
    // 3) sin mecánico: al hueco que quede en el taller ese día (todos juntos)
    const sinAsig = {};
    const libreDia = d => eq.reduce((a, m) => { const c = fila[m.id][d]; return a + (c ? libreC(c) : 0); }, 0);
    const usadoPool = {};
    const alPool = (t, desde) => {
      let falta = t.falta, co = t.co;
      for (const d of dias) {
        if (d < desde) continue;
        const hay = libreDia(d) - (usadoPool[d] || 0); if (hay <= 0) continue;
        const n = Math.min(falta, hay); usadoPool[d] = (usadoPool[d] || 0) + n; (sinAsig[d] = sinAsig[d] || []).push({ ot: co.id, mat: co.mat, num: co.num, min: r0(n), entrega: co.entrega, parte: t.parte });
        if (!co.inicio) co.inicio = d; falta -= n;
        if (falta <= 0) return d;
      }
      return null;
    };
    for (const co of coches.filter(co => !co.resp && cola(co)).sort((a, b) => (libera(a).dia + clave(a)).localeCompare(libera(b).dia + clave(b)))) {
      let fin = null;
      for (const t of tareas(co)) {
        let d = alPool(t, t.lib.dia);
        if (d && t.sig) { t.sig.lib = despues(d, 16 * 60, co.esperaH); co.montarDesde = t.sig.lib.dia; d = alPool(t.sig, t.sig.lib.dia); }
        fin = d;
      }
      co.fin = fin;
    }

    // entregas de coches sin fecha prevista: el día en que se termina
    for (const co of sinFecha) { const dEnt = (co.fin || '').slice(0, 10), p = ofiExcl[0] || ofi.lista[0]; if (dEnt && p && ofiP[p.id][dEnt < hoy ? hoy : dEnt]) darA(p.id, dEnt < hoy ? hoy : dEnt, { min: mRecog, texto: '🔑 Recogida ' + (co.mat || 'OT ' + co.num), hora: null, ot: co.id }); }
    // línea de tiempo de cada persona de oficina «pura»: lo que tiene hora, a su hora; lo demás, en los huecos (por la mañana)
    const lineaOfi = (pid, d) => {
      const tu = turno(pid, d), ini = aMin(tu.entrada) ?? 480, finT = ini + (tu.min || 0), x = ofiP[pid][d];
      if (!tu.min) return null;
      const bl = [], ocup = [];
      const libre = (a, b) => !ocup.some(o => a < o[1] && b > o[0]);
      for (const p of tu.parciales || []) { ocup.push([aMin(p.desde), aMin(p.hasta)]); bl.push({ desde: p.desde, hasta: p.hasta, texto: '🩺 Ausente' + (p.nota ? ' · ' + p.nota : ''), tipo: 'ausente', aus: p.id }); }
      const lista = (x.lista || []).slice();
      for (const t of lista.filter(t => t.hora != null).sort((a, b) => a.hora - b.hora)) {
        let a = Math.max(ini, Math.min(finT - t.min, t.hora)); while (!libre(a, a + t.min) && a + t.min < finT) a += 1;
        ocup.push([a, a + t.min]); bl.push({ desde: hm(a), hasta: hm(a + t.min), texto: t.texto, tipo: 'ofihora', ot: t.ot, hora: hm(t.hora) });
      }
      let cur = d === hoy ? Math.max(ini, Math.min(finT, ya)) : ini;
      for (const t of lista.filter(t => t.hora == null)) {
        let falta = t.min;
        while (falta > 0 && cur < finT) {
          const o = ocup.filter(o => o[1] > cur).sort((a, b) => a[0] - b[0])[0];
          if (o && o[0] <= cur) { cur = o[1]; continue; }
          const n = Math.min(falta, (o ? o[0] : finT) - cur);
          bl.push({ desde: hm(cur), hasta: hm(cur + n), texto: t.texto, tipo: 'oficina', ot: t.ot }); ocup.push([cur, cur + n]); cur += n; falta -= n;
        }
      }
      bl.sort((a, b) => aMin(a.desde) - aMin(b.desde));
      return { ini: hm(ini), finTurno: hm(finT), finCap: hm(ini + Math.round((tu.min - (tu.parcial || 0)) * (1 - resOf)) + (tu.parcial || 0)), bloques: bl, ausencia: tu.ausencia || null };
    };
    const sinHueco = pendOf.filter(t => !t.quien);

    // ---- vista de la semana ----
    const celda = (carga, cap) => ({ carga: r0(carga), cap: r0(cap), libre: r0(cap - carga), pct: cap > 0 ? Math.round(carga / cap * 100) : (carga > 0 ? 999 : null) });
    const mecanicos = eq.map(m => ({ id: m.id, nombre: m.nombre, dias: semana.map(d => {
      const c = fila[m.id][d];
      if (!c) return { dia: d, pasado: d < hoy };
      const cap = Math.max(0, (d === hoy ? c.capRestante : c.cap) - (c.oficina || 0));
      return Object.assign({ dia: d, pasado: d < hoy, turno: c.turno, capDia: c.cap, oficina: c.oficina || 0, ini: hm(c.ini), finTurno: hm(c.ini + c.turno), reserva: r0(c.turno - c.cap - (c.fijas || 0) - (c.parcial || 0)), parcial: c.parcial || 0, fijas: c.fijas || 0, finCap: hm(c.fin), finRes: hm(c.ini + c.turno - (c.meter || 0)), ausencia: c.ausencia, bloques: juntar(c.bloques) }, celda(c.carga, cap));
    }) }));
    const sinA = semana.map(d => ({ dia: d, min: r0((sinAsig[d] || []).reduce((a, x) => a + x.min, 0)), ots: sinAsig[d] || [] }));
    const taller = semana.map((d, i) => {
      if (d < hoy) return { dia: d, pasado: true };
      const cap = mecanicos.reduce((a, m) => a + (m.dias[i].cap || 0), 0), cg = mecanicos.reduce((a, m) => a + (m.dias[i].carga || 0), 0) + sinA[i].min;
      return Object.assign({ dia: d }, celda(cg, cap));
    });
    const oDia = (pid, d) => (ofiP[pid] || {})[d] || { cap: 0, carga: 0, tareas: [] };
    const oficina = semana.map(d => d < hoy ? { dia: d, pasado: true } : Object.assign({ dia: d, tareas: ofi.lista.flatMap(p => oDia(p.id, d).tareas.map(t => p.nombre.split(' ')[0] + ': ' + t)) },
      celda(ofi.lista.reduce((a, p) => a + oDia(p.id, d).carga, 0), ofi.lista.reduce((a, p) => a + oDia(p.id, d).cap, 0))));
    const oficinaFilas = ofi.lista.map(p => ({ id: p.id, nombre: p.nombre, compartido: compartidos.some(x => x.id === p.id),
      dias: semana.map(d => d < hoy ? { dia: d, pasado: true } : Object.assign({ dia: d, tareas: oDia(p.id, d).tareas }, celda(oDia(p.id, d).carga, oDia(p.id, d).cap),
        !compartidos.some(x => x.id === p.id) && ofiP[p.id] && ofiP[p.id][d] ? { linea: lineaOfi(p.id, d) } : {})) }));

    // ---- avisos ----
    const nom = id => (eq.find(m => m.id === id) || {}).nombre || 'sin asignar';
    const alertas = [];
    for (const co of coches.filter(cola)) {
      const fin = co.fin, ent = co.entrega && (co.entrega.length > 10 && co.entrega.slice(11) !== '00:00' ? co.entrega : co.entrega.slice(0, 10) + ' 23:59');
      if (ent && (!fin || (fin.length === 10 ? fin + ' 23:59' : fin) > ent)) alertas.push({ tipo: 'tarde', ot: co.id, txt: (co.mat || 'OT ' + co.num) + ' (' + co.vehiculo + '): entrega prevista ' + co.entrega.slice(8, 10) + '/' + co.entrega.slice(5, 7) + (co.entrega.slice(11, 16) && co.entrega.slice(11, 16) !== '00:00' ? ' ' + co.entrega.slice(11, 16) : '') + ', pero ' + (fin ? 'no se termina hasta el ' + fin.slice(8, 10) + '/' + fin.slice(5, 7) + (fin.length > 10 ? ' ' + fin.slice(11) : '') : 'no cabe en las próximas semanas') + ' (' + nom(co.resp) + ').' });
    }
    for (const co of coches.filter(co => co.sinTiempo)) alertas.push({ tipo: 'sintiempo', ot: co.id, txt: (co.mat || 'OT ' + co.num) + ': la OT no tiene tiempos de mano de obra. Apúntalo en la lista de coches para que cuente.' });
    for (const m of mecanicos) for (const x of m.dias) if (!x.pasado && x.libre < 0) alertas.push({ tipo: 'pasado', txt: m.nombre + ' el ' + x.dia.slice(8, 10) + '/' + x.dia.slice(5, 7) + ': tiene ' + Math.round(-x.libre / 6) / 10 + ' h más de lo que cabe en su turno (lo fijado en Reparto).' });
    for (const h of [120, 240]) {
      let hueco = null;
      for (const d of dias) { for (const m of eq) { const c = fila[m.id][d]; if (c && libreC(c) >= h && (!hueco)) hueco = { d, m: m.nombre, desde: hm(c.cursor) }; } if (hueco) break; }
      if (hueco) alertas.push({ tipo: 'hueco', txt: 'Primer hueco de ' + h / 60 + ' h seguidas para una cita: ' + (hueco.d === hoy ? 'hoy' : hueco.d.slice(8, 10) + '/' + hueco.d.slice(5, 7)) + ' desde las ' + hueco.desde + ' (' + hueco.m + ').' });
    }
    if (sinHueco.length) alertas.push({ tipo: 'pasado', txt: 'Oficina: ' + sinHueco.length + ' tareas (' + r0(sinHueco.reduce((a, t) => a + t.min, 0) / 6) / 10 + ' h) no caben en las próximas semanas con el tiempo de oficina que hay.' });
    const sinResp = coches.filter(co => !co.resp && cola(co));
    if (sinResp.length) alertas.push({ tipo: 'sinmec', txt: sinResp.length + ' coche' + (sinResp.length > 1 ? 's' : '') + ' sin mecánico (' + r0(sinResp.reduce((a, co) => a + co.resto, 0) / 6) / 10 + ' h). Asígnalos en la lista de coches.' });

    const SITN = ((tenant.config || {}).taller || {}).situaciones || {};
    const enTaller = ots.filter(o => (RG[String(o.sit)] || {}).taller).length;
    return { ok: true, hoy, ahora: hm(ya), semana, config: cfg, enTaller, reglas: Object.entries(RG).map(([k, v]) => Object.assign({ id: k, nombre: (SITN[k] || [k])[0] }, v)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })), mecPruebas, puedeConfig: tiene(user.permisos, 'plan.ver'),
      mecanicos, sinAsignar: sinA, taller, oficina, oficinaFilas, oficinaSinHueco: sinHueco.map(t => t.texto + ' · ' + r0(t.min) + ' min'), oficinaPersonas: ofi.lista, oficinaPosibles: tiene(user.permisos, 'plan.ver') ? ofi.posibles : [],
      equipo: eq.map(m => ({ id: m.id, nombre: m.nombre })),
      coches: coches.map(co => ({ id: co.id, num: co.num, mat: co.mat, vehiculo: co.vehiculo, sitNombre: co.sitNombre, tipo: co.tipo, averia: co.averia, entrada: co.entrada, entrega: co.entrega,
        llave: co.llave, resp: co.resp, respNombre: co.resp ? nom(co.resp) : '', por: co.por, conTiempos: co.conTiempos, minutosApp: co.minutosApp, previsto: r0(co.rg.mec === 'pruebas' ? co.resto : co.previsto), pend: r0(co.rg.mec === 'pruebas' ? co.resto : co.pend), sinTiempo: co.sinTiempo,
        dividir: co.dividir, esperaH: co.esperaH, orden: co.orden, montarDesde: co.montarDesde || null, desmontado: !!co.desmontado, inicio: co.inicio || null, oficinaTarea: co.rg.ofi, oficinaMin: co.rg.min || 0, fin: co.tipo === 'espera' || co.tipo === 'oficina' ? null : (co.fin || (co.resto > 0 ? null : 'hecho')) }))
        .sort((a, b) => String(a.entrega || '9').localeCompare(String(b.entrega || '9')) || String(a.entrada).localeCompare(String(b.entrada))),
      alertas };
  }

  calcularCarga = carga;
  app.get('/api/plan/carga', verAlgo, async req => carga(req.tenant, req.user, req.query.desde));

  // Cambiar el mecánico de un coche o apuntar su tiempo (todos los que ven Plan)
  app.post('/api/plan/carga/ot/:ot', verAlgo, async (req, reply) => {
    const b = req.body || {}, ot = String(req.params.ot).slice(0, 40);
    const ots = await dataset(req.tenant.id, 'ots_abiertas');
    if (!((ots && ots.filas) || []).some(o => String(o.idOT) === ot && o.Estado === '0')) return reply.code(404).send({ ok: false, error: 'Esa OT ya no está abierta en GemiCar' });
    const prev = await one('SELECT * FROM plan_ot WHERE tenant_id=$1 AND ot_id=$2', [req.tenant.id, ot]) || {};
    let user_id = prev.user_id ?? null, sin = !!prev.sin_asignar, minutos = prev.minutos ?? null;
    if (b.user_id !== undefined) {
      if (b.user_id === 'auto' || b.user_id === '' || b.user_id === null) { user_id = null; sin = false; }
      else if (b.user_id === 'nadie') { user_id = null; sin = true; }
      else {
        const u = await one('SELECT id FROM users WHERE id=$1 AND tenant_id=$2 AND activo', [Number(b.user_id), req.tenant.id]);
        if (!u) return reply.code(400).send({ ok: false, error: 'Mecánico no válido' });
        user_id = u.id; sin = false;
      }
    }
    let dividir = !!prev.dividir, espera = prev.espera_h ?? 24;
    if (b.dividir !== undefined) dividir = !!b.dividir;
    if (b.espera_h !== undefined) espera = Math.max(1, Math.min(24 * 15, Math.round(Number(b.espera_h) || 24)));
    if (b.minutos !== undefined) minutos = b.minutos === null || b.minutos === '' ? null : Math.max(0, Math.min(6000, Math.round(Number(b.minutos) || 0))) || null;
    await q(`INSERT INTO plan_ot(tenant_id, ot_id, user_id, sin_asignar, minutos, dividir, espera_h, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
      ON CONFLICT (tenant_id, ot_id) DO UPDATE SET user_id=EXCLUDED.user_id, sin_asignar=EXCLUDED.sin_asignar, minutos=EXCLUDED.minutos, dividir=EXCLUDED.dividir, espera_h=EXCLUDED.espera_h, updated_by=EXCLUDED.updated_by, updated_at=now(),
        orden = CASE WHEN plan_ot.user_id IS DISTINCT FROM EXCLUDED.user_id OR plan_ot.sin_asignar IS DISTINCT FROM EXCLUDED.sin_asignar THEN NULL ELSE plan_ot.orden END`, [req.tenant.id, ot, user_id, sin, minutos, dividir, espera, req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'plan_carga_ot', { ot, user_id, sin_asignar: sin, minutos, dividir, espera_h: espera });
    const o = ((ots && ots.filas) || []).find(x => String(x.idOT) === ot) || {};
    const nomU = user_id ? ((await one('SELECT nombre FROM users WHERE id=$1', [user_id])) || {}).nombre : null;
    if (b.user_id !== undefined) await evento(req.tenant.id, req.user.id, 'cambio_mecanico', { ot, matricula: o.Matricula, vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '), situacion: o.idSituacion, averia: String(o.Averia || '').slice(0, 100), antes: prev.user_id ?? (prev.sin_asignar ? 'sin mecánico' : 'automático'), ahora: nomU || (sin ? 'sin mecánico' : 'automático (llave/situación)') });
    if (b.dividir !== undefined || b.espera_h !== undefined) await evento(req.tenant.id, req.user.id, 'desmontar_montar', { ot, matricula: o.Matricula, vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '), averia: String(o.Averia || '').slice(0, 100), dividir, espera_horas: espera });
    if (b.minutos !== undefined) await evento(req.tenant.id, req.user.id, 'tiempo_apuntado', { ot, matricula: o.Matricula, vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '), averia: String(o.Averia || '').slice(0, 100), horas: minutos ? Math.round(minutos / 6) / 10 : null });
    return { ok: true };
  });

  // Orden a mano de los trabajos de un mecánico (arrastrar en la barra de tiempo del detalle del día).
  // body: { user_id, ots: [ot en el orden nuevo], mover?: ot que viene de otro mecánico } · { limpiar: [ots] } vuelve a automático
  app.post('/api/plan/carga/orden', verAlgo, async (req, reply) => {
    const b = req.body || {}, t = req.tenant.id;
    const lim = a => (Array.isArray(a) ? a : []).map(x => String(x).slice(0, 40)).filter(Boolean).slice(0, 80);
    const limpiar = lim(b.limpiar);
    if (limpiar.length) {
      await q('UPDATE plan_ot SET orden=NULL, updated_by=$3, updated_at=now() WHERE tenant_id=$1 AND ot_id = ANY($2)', [t, limpiar, req.user.id]);
      await evento(t, req.user.id, 'orden_automatico', { ots: limpiar.length });
      return { ok: true };
    }
    const lista = [...new Set(lim(b.ots))];
    if (!lista.length) return reply.code(400).send({ ok: false, error: 'Falta el orden' });
    const u = await one('SELECT id, nombre FROM users WHERE id=$1 AND tenant_id=$2 AND activo', [Number(b.user_id), t]);
    if (!u) return reply.code(400).send({ ok: false, error: 'Mecánico no válido' });
    const ots = await dataset(t, 'ots_abiertas'), filas = (ots && ots.filas) || [];
    const mover = b.mover ? String(b.mover).slice(0, 40) : null;
    if (mover && !filas.some(o => String(o.idOT) === mover && o.Estado === '0')) return reply.code(404).send({ ok: false, error: 'Esa OT ya no está abierta en GemiCar' });
    const prevM = mover ? await one('SELECT user_id FROM plan_ot WHERE tenant_id=$1 AND ot_id=$2', [t, mover]) : null;
    for (let i = 0; i < lista.length; i++) {
      const ot = lista[i];
      if (ot === mover) await q(`INSERT INTO plan_ot(tenant_id, ot_id, user_id, sin_asignar, orden, updated_by, updated_at) VALUES ($1,$2,$3,false,$4,$5,now())
        ON CONFLICT (tenant_id, ot_id) DO UPDATE SET user_id=EXCLUDED.user_id, sin_asignar=false, orden=EXCLUDED.orden, updated_by=EXCLUDED.updated_by, updated_at=now()`, [t, ot, u.id, i + 1, req.user.id]);
      else await q(`INSERT INTO plan_ot(tenant_id, ot_id, orden, updated_by, updated_at) VALUES ($1,$2,$3,$4,now())
        ON CONFLICT (tenant_id, ot_id) DO UPDATE SET orden=EXCLUDED.orden, updated_by=EXCLUDED.updated_by, updated_at=now()`, [t, ot, i + 1, req.user.id]);
    }
    const mat = id => (filas.find(o => String(o.idOT) === id) || {}).Matricula || id;
    await auditar(t, req.user.id, 'plan_carga_orden', { mecanico: u.nombre, ots: lista, mover });
    await evento(t, req.user.id, 'orden_manual', { mecanico: u.nombre, orden: lista.map(mat), movido_de_otro_mecanico: mover ? mat(mover) : null, antes: prevM && prevM.user_id ? prevM.user_id : null });
    return { ok: true };
  });

  // Configuración: reservas, minutos de oficina, quién es oficina y a qué mecánico corresponde cada valor de «Num. llave»
  app.put('/api/plan/carga/config', { preHandler: requiere('plan.ver') }, async req => {
    const b = req.body || {}, c = configCarga(req.tenant);
    const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def; };
    const nueva = { reserva: num(b.reserva, 0, 60, c.reserva), reservaOficina: num(b.reservaOficina, 0, 60, c.reservaOficina), prepCita: num(b.prepCita, 0, 120, c.prepCita), recepcion: num(b.recepcion, 0, 120, c.recepcion), recogida: num(b.recogida, 0, 120, c.recogida),
      oficina: Array.isArray(b.oficina) ? b.oficina.map(Number).filter(Number.isFinite).slice(0, 20) : c.oficina, llaves: c.llaves,
      plazas: num(b.plazas, 1, 200, c.plazas),
      elevadores: num(b.elevadores, 0, 50, c.elevadores ?? 4),
      oficinaMaxCompartido: num(b.oficinaMaxCompartido, 0, 600, c.oficinaMaxCompartido),
      fijas: b.fijas ? { sacar: { activo: !!(b.fijas.sacar || {}).activo, hora: /^\d{1,2}:\d{2}$/.test((b.fijas.sacar || {}).hora || '') ? b.fijas.sacar.hora : c.fijas.sacar.hora, min: num((b.fijas.sacar || {}).min, 0, 120, c.fijas.sacar.min) }, meter: { activo: !!(b.fijas.meter || {}).activo, min: num((b.fijas.meter || {}).min, 0, 120, c.fijas.meter.min) } } : c.fijas,
      mecanicos: Array.isArray(b.mecanicos) ? b.mecanicos.map(Number).filter(Number.isFinite).slice(0, 30) : (c.mecanicos ?? null),
      mecPruebas: b.mecPruebas !== undefined ? (Number(b.mecPruebas) || null) : (c.mecPruebas ?? null), situaciones: c.situaciones || {} };
    if (b.situaciones && typeof b.situaciones === 'object') {
      nueva.situaciones = {};
      for (const [k, v] of Object.entries(b.situaciones).slice(0, 60)) {
        if (!/^\d{1,3}$/.test(k) || !v) continue;
        nueva.situaciones[k] = { taller: !!v.taller, mec: ['ot', 'pruebas', 'no'].includes(v.mec) ? v.mec : 'no', ofi: ['ciclo', 'presupuesto', 'avisar', 'entrega', 'facturar', 'informe', 'no'].includes(v.ofi) ? v.ofi : 'no', min: num(v.min, 0, 240, 0), alba: !!v.alba };
      }
    }
    if (b.llaves && typeof b.llaves === 'object') { nueva.llaves = {}; for (const [k, v] of Object.entries(b.llaves).slice(0, 100)) { const kk = String(k).trim().toUpperCase().slice(0, 30); if (kk && Number(v)) nueva.llaves[kk] = Number(v); } }
    await q(`UPDATE tenants SET config = jsonb_set(config, '{plan}', coalesce(config->'plan', '{}'::jsonb) || jsonb_build_object('carga', $1::jsonb)) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'plan_carga_config', nueva);
    return { ok: true, config: nueva };
  });
}
