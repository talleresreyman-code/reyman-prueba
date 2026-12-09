// Fases de la OT (22/11/2026, Ajustes → Fases de la OT; docs/DISENO_FLUJO_COCHE.md, puntos 1 y 5.1).
// Mientras siga GemiCar, la fase sale de la situación de la OT: cada situación (por su código, el número del principio
// del nombre: 05, 051, 141…) se empareja con una fase, y cada fase puede tener un tiempo máximo en horas.
// El tiempo en la fase se cuenta desde el último cambio de situación apuntado en ot_situaciones_log.
// Se guarda en tenants.config.fases (sin tablas nuevas). La tabla de la propuesta 5.1 es la de por defecto (decisión D6:
// José la revisa y la cambia aquí). Cuando la OT tenga su propia fase (ots.fase, ot_fases) esto pasa a ser la equivalencia.
import { one } from '../../db.js';

export const FASES_BASE = {
  equivalencias: [
    '00 | OT interna', '01 | Solicitud', '02 | Solicitud', '03 | Cita confirmada',
    '04 | Presupuesto', '041 | Presupuesto', '14 | Esperando al cliente', '141 | Presupuesto no aceptado',
    '05 | Reparación', '051 | Reparación', '052 | Reparación', '053 | Reparación', '081 | Reparación',
    '06 | Esperando presupuesto', '061 | Esperando al cliente', '07 | Esperando pieza',
    '08 | Calidad, prueba y lavado', '09 | Cierre', '10 | Terminado', '11 | Terminado', '12 | Terminado',
    '13 | Posventa', '15 | OT interna', '16 | Entregado'
  ],
  tiempos: [
    'Presupuesto | 24', 'Esperando presupuesto | 24', 'Esperando al cliente | 72', 'Esperando pieza | 72',
    'Reparación | 48', 'Calidad, prueba y lavado | 4', 'Cierre | 8', 'Terminado | 72'
  ]
};

const partes = s => String(s || '').split('|').map(x => x.trim());

// { mapa: código → fase, max: fase (minúsculas) → horas }
export function fasesDe(tenant) {
  const c = (tenant && tenant.config && tenant.config.fases) || {};
  const eq = Array.isArray(c.equivalencias) ? c.equivalencias : FASES_BASE.equivalencias;
  const ti = Array.isArray(c.tiempos) ? c.tiempos : FASES_BASE.tiempos;
  const mapa = {}, max = {};
  for (const l of eq) { const [cod, fase] = partes(l); if (cod && fase) mapa[cod.toUpperCase()] = fase; }
  for (const l of ti) { const [fase, h] = partes(l); const n = Number(String(h || '').replace(',', '.')); if (fase && n > 0) max[fase.toLowerCase()] = n; }
  return { mapa, max };
}

// Código de la situación: el primer trozo del nombre («05 EN REPARACION / TALLER» → «05»)
export function codigoSituacion(tenant, idSituacion) {
  const sit = ((tenant && tenant.config && tenant.config.taller) || {}).situaciones || {};
  const nombre = (sit[String(idSituacion)] || [''])[0] || '';
  const m = String(nombre).trim().match(/^([0-9A-Z]+)\b/i);
  return m ? m[1].toUpperCase() : '';
}

export function faseDeSituacion(tenant, idSituacion) {
  const { mapa } = fasesDe(tenant);
  const cod = codigoSituacion(tenant, idSituacion);
  if (!cod) return '';
  return mapa[cod] || mapa[cod.slice(0, 2)] || '';
}

// Fase de una OT abierta con el tiempo que lleva en ella: { nombre, desde, horas, max, pasada } o null
export async function faseOT(tenant, otId, idSituacion) {
  const nombre = faseDeSituacion(tenant, idSituacion);
  if (!nombre) return null;
  const r = await one(`SELECT created_at FROM ot_situaciones_log WHERE tenant_id=$1 AND ot_id=$2 AND sit_nueva=$3
    ORDER BY created_at DESC LIMIT 1`, [tenant.id, String(otId), String(idSituacion)]).catch(() => null);
  const desde = r ? r.created_at : null;
  const horas = desde ? Math.round((Date.now() - new Date(desde)) / 36e5 * 10) / 10 : null;
  const max = fasesDe(tenant).max[nombre.toLowerCase()] || null;
  return { nombre, desde, horas, max, pasada: !!(max && horas != null && horas > max) };
}
