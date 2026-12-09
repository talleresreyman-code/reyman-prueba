import { one } from './db.js';

// Horario laboral del taller (por defecto el de Reyman). Configurable en tenants.config.horario
const HORARIO_BASE = { lj: [8, 16], v: [8, 15], visperas: 15, zona: 'Europe/Madrid' };

function partes(fecha, zona) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  const o = {}; for (const p of f.formatToParts(fecha)) o[p.type] = p.value;
  const dias = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return { dia: `${o.year}-${o.month}-${o.day}`, hora: Number(o.hour) % 24, minuto: Number(o.minute), semana: dias[o.weekday] };
}

export async function festivosDe(tenant) {
  const fest = await one("SELECT filas FROM datasets WHERE tenant_id=$1 AND clave='festivos'", [tenant.id]);
  return new Set(((fest && fest.filas) || []).map(r => String(r.fecha || r).slice(0, 10)));
}

// Fecha UTC de una hora (8, o '15:55') de un día (YYYY-MM-DD) en la zona del taller
export function horaLocal(dia, hora, zona = HORARIO_BASE.zona) {
  const [y, m, d] = dia.split('-').map(Number);
  const [hh, mm] = typeof hora === 'string' ? hora.split(':').map(Number) : [hora, 0];
  const t0 = Date.UTC(y, m - 1, d, hh, mm || 0, 0);
  const p = partes(new Date(t0), zona);
  const [py, pm, pd] = p.dia.split('-').map(Number);
  const desfase = Date.UTC(py, pm - 1, pd, p.hora, p.minuto) - t0;
  return new Date(t0 - desfase);
}

export const diaLocal = (fecha, zona = HORARIO_BASE.zona) => partes(fecha, zona).dia;

// Hora de cierre del taller el día en que cae "fecha" (null si ese día no se trabaja)
export async function finDeJornada(tenant, fecha) {
  const h = Object.assign({}, HORARIO_BASE, (tenant.config || {}).horario || {});
  const festivos = await festivosDe(tenant);
  const p = partes(fecha, h.zona);
  if (p.semana > 5 || festivos.has(p.dia)) return null;
  const manana = partes(new Date(horaLocal(p.dia, 12, h.zona).getTime() + 864e5), h.zona).dia;
  let fin = p.semana === 5 ? h.v[1] : h.lj[1];
  if (festivos.has(manana)) fin = Math.min(fin, h.visperas);
  return horaLocal(p.dia, fin, h.zona);
}

// true si en este momento es horario laboral (tiene en cuenta festivos y vísperas)
export async function esHorarioLaboral(tenant, ahora = new Date()) {
  const h = Object.assign({}, HORARIO_BASE, (tenant.config || {}).horario || {});
  const festivos = await festivosDe(tenant);
  const p = partes(ahora, h.zona);
  if (p.semana > 5 || festivos.has(p.dia)) return false;
  const manana = partes(new Date(ahora.getTime() + 864e5), h.zona).dia;
  const [ini, finLJ] = h.lj;
  let fin = p.semana === 5 ? h.v[1] : finLJ;
  if (festivos.has(manana)) fin = Math.min(fin, h.visperas);
  return p.hora >= ini && p.hora < fin;
}

// Días transcurridos entre dos fechas contando solo días laborables (sin sábados, domingos ni festivos), con decimales
export async function diasLaborables(tenant, desde, hasta = new Date(), festivos = null) {
  const h = Object.assign({}, HORARIO_BASE, (tenant.config || {}).horario || {});
  const fest = festivos || await festivosDe(tenant);
  let ms = 0, dia = partes(desde, h.zona).dia;
  for (let i = 0; i < 400; i++) {
    const ini = horaLocal(dia, 0, h.zona);
    if (ini >= hasta) break;
    const sig = partes(new Date(ini.getTime() + 36 * 36e5), h.zona).dia;
    const fin = horaLocal(sig, 0, h.zona);
    const p = partes(new Date(ini.getTime() + 12 * 36e5), h.zona);
    if (p.semana <= 5 && !fest.has(dia)) ms += Math.max(0, Math.min(fin, hasta) - Math.max(ini, desde));
    dia = sig;
  }
  return ms / 864e5;
}
