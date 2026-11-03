// Cálculos del registro de jornada: marcajes efectivos (originales + correcciones), resumen del día, horas teóricas y huellas.
import crypto from 'node:crypto';
import { diaLocal } from '../../horario.js';

export const TIPOS = ['entrada', 'inicio_pausa', 'fin_pausa', 'salida'];
export const MOTIVOS = { olvido: 'Olvido de fichaje', error_boton: 'Error de botón', caida_sistema: 'Caída del sistema', otro: 'Otro' };

const iso = v => (v ? new Date(v).toISOString() : null);
export const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
// JSON con las claves ordenadas (Postgres reordena las de jsonb)
export function estable(v) {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return '[' + v.map(estable).join(',') + ']';
  if (typeof v === 'object' && !(v instanceof Date)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + estable(v[k])).join(',') + '}';
  return JSON.stringify(v instanceof Date ? v.toISOString() : v);
}

// Contenido que entra en la huella de cada registro (siempre en el mismo orden)
export function contenidoMarcaje(m) {
  return JSON.stringify([m.tenant_id, m.user_id, m.tipo, iso(m.ts), iso(m.ts_servidor), iso(m.ts_dispositivo), m.origen, m.ip || '', m.dispositivo || '', m.geo_ok === undefined ? null : m.geo_ok]);
}
export function contenidoCorreccion(c) {
  return estable([c.tenant_id, c.user_id, c.marcaje_id ? String(c.marcaje_id) : null, c.accion, c.valor_anterior || null, c.valor_nuevo || null, c.motivo_tipo, c.motivo, c.autor_id, iso(c.ts_servidor)]);
}
export const encadenar = (hashPrev, contenido) => sha256(hashPrev + contenido);

/**
 * Marcajes tal y como cuentan después de aplicar las correcciones.
 * El original nunca se toca: cada elemento lleva su original para poder enseñarlo.
 */
export function efectivos(marcajes, correcciones) {
  const porId = new Map();
  const lista = [];
  for (const m of marcajes) {
    const e = { id: 'm' + m.id, marcaje_id: Number(m.id), user_id: m.user_id, tipo: m.tipo, ts: new Date(m.ts), origen: m.origen, geo_ok: m.geo_ok,
      original: { tipo: m.tipo, ts: new Date(m.ts) }, corregido: false, anulado: false, alta: false, correcciones: [] };
    porId.set(Number(m.id), e); lista.push(e);
  }
  const ordenadas = [...correcciones].sort((a, b) => new Date(a.ts_servidor) - new Date(b.ts_servidor) || Number(a.id) - Number(b.id));
  for (const c of ordenadas) {
    if (c.accion === 'alta') {
      const v = c.valor_nuevo || {};
      lista.push({ id: 'c' + c.id, marcaje_id: null, user_id: c.user_id, tipo: v.tipo, ts: new Date(v.ts), origen: 'manual_oficina', geo_ok: null,
        original: null, corregido: false, anulado: false, alta: true, correcciones: [Number(c.id)] });
      continue;
    }
    const e = porId.get(Number(c.marcaje_id));
    if (!e) continue;
    e.correcciones.push(Number(c.id));
    if (c.accion === 'anulacion') e.anulado = true;
    else if (c.accion === 'cambio') {
      const v = c.valor_nuevo || {};
      if (v.ts) e.ts = new Date(v.ts);
      if (v.tipo) e.tipo = v.tipo;
      e.corregido = true;
    }
  }
  return lista.sort((a, b) => a.ts - b.ts);
}

/**
 * Resumen de un día a partir de sus marcajes efectivos (no anulados), ya ordenados.
 * Admite jornada partida (varias entradas y salidas).
 */
export function resumenDia(lista, { cerrado = true, ahora = new Date() } = {}) {
  const v = lista.filter(m => !m.anulado);
  let estado = 'fuera', dentroDesde = null, pausaDesde = null, presencia = 0, pausas = 0;
  const problemas = [];
  const tramosPausa = [];
  for (const m of v) {
    if (m.tipo === 'entrada') {
      if (estado !== 'fuera') problemas.push('entrada_repetida');
      estado = 'dentro'; dentroDesde = m.ts; pausaDesde = null;
    } else if (m.tipo === 'inicio_pausa') {
      if (estado !== 'dentro') { problemas.push('sin_entrada'); continue; }
      estado = 'pausa'; pausaDesde = m.ts;
    } else if (m.tipo === 'fin_pausa') {
      if (estado !== 'pausa') { problemas.push('pausa_sin_inicio'); continue; }
      pausas += (m.ts - pausaDesde) / 60000; tramosPausa.push([pausaDesde, m.ts]); estado = 'dentro'; pausaDesde = null;
    } else if (m.tipo === 'salida') {
      if (estado === 'fuera') { problemas.push('sin_entrada'); continue; }
      if (estado === 'pausa') { pausas += (m.ts - pausaDesde) / 60000; tramosPausa.push([pausaDesde, m.ts]); }
      presencia += (m.ts - dentroDesde) / 60000; estado = 'fuera'; dentroDesde = null; pausaDesde = null;
    }
  }
  let abiertoMin = 0;
  if (estado !== 'fuera') {
    if (cerrado) problemas.push(estado === 'pausa' ? 'pausa_abierta' : 'sin_salida');
    else {
      abiertoMin = (ahora - dentroDesde) / 60000;
      if (estado === 'pausa') pausas += (ahora - pausaDesde) / 60000;
    }
  }
  const entradas = v.filter(m => m.tipo === 'entrada').map(m => m.ts);
  const salidas = v.filter(m => m.tipo === 'salida').map(m => m.ts);
  const efectivas = Math.max(0, Math.round(presencia + abiertoMin - pausas));
  return {
    estado, entrada: entradas[0] || null, salida: salidas.length ? salidas[salidas.length - 1] : null,
    pausas: Math.round(pausas), tramosPausa, efectivas, problemas: [...new Set(problemas)],
    corregido: lista.some(m => m.corregido || m.anulado || m.alta)
  };
}

// Agrupa los marcajes efectivos por día local
export function porDia(lista) {
  const dias = {};
  for (const m of lista) (dias[diaLocal(m.ts)] = dias[diaLocal(m.ts)] || []).push(m);
  return dias;
}

// Minutos teóricos de un día según el calendario vigente de la persona (o el del taller)
const BASE = { 1: 480, 2: 480, 3: 480, 4: 480, 5: 420, 6: 0, 7: 0 };
const aMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const lunesDe = dia => { const x = new Date(String(dia).slice(0, 10) + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; };
export const calendarioVigente = (calendarios, dia) => (calendarios || []).filter(c => String(c.desde instanceof Date ? c.desde.toISOString() : c.desde).slice(0, 10) <= dia)
  .sort((a, b) => String(b.desde instanceof Date ? b.desde.toISOString() : b.desde).localeCompare(String(a.desde instanceof Date ? a.desde.toISOString() : a.desde)) || Number(b.id || 0) - Number(a.id || 0))[0] || null;

// Turno de un día: hora de entrada y salida según el horario (con semanas alternas). null si no tiene horario con horas.
export function turnoDelDia(calendarios, dia, festivos) {
  const cal = calendarioVigente(calendarios, dia);
  const h = cal && cal.horario;
  if (!h || !Array.isArray(h.semanas) || !h.semanas.length) return null;
  const n = h.semanas.length;
  const sem = Math.round((lunesDe(dia) - lunesDe(h.inicio || cal.desde)) / (7 * 864e5));
  const idx = ((sem % n) + n) % n;
  const dow = new Date(dia + 'T12:00:00Z').getUTCDay() || 7;
  const t = h.semanas[idx][dow] || h.semanas[idx][String(dow)];
  if ((festivos && festivos.has(dia)) || !t || aMin(t[0]) == null || aMin(t[1]) == null) return { semana: idx, semanas: n, libre: true };
  return { semana: idx, semanas: n, entrada: t[0], salida: t[1], minutos: Math.max(0, aMin(t[1]) - aMin(t[0]) - (Number(h.pausa) || 0)) };
}

export function minutosTeoricos(calendarios, dia, festivos) {
  if (festivos && festivos.has(dia)) return 0;
  const cal = calendarioVigente(calendarios, dia);
  if (cal && cal.horario) { const t = turnoDelDia(calendarios, dia, festivos); return t && !t.libre ? t.minutos : 0; }
  const minutos = cal ? cal.minutos : BASE;
  const d = new Date(dia + 'T12:00:00Z').getUTCDay() || 7;
  return Number(minutos[d] ?? minutos[String(d)] ?? 0) || 0;
}

export const hhmm = min => { const m = Math.round(min || 0); const s = m < 0 ? '-' : ''; const a = Math.abs(m); return s + Math.floor(a / 60) + ':' + ('0' + (a % 60)).slice(-2); };
