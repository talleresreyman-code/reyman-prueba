// Gestor de avisos automáticos · motor (fase 1, 23/11/2026, migración 086; docs/DISENO_GESTOR_AVISOS.md).
// Cada regla = disparador + condiciones + acciones. La app decide qué mandar y cuándo, mirando la FASE de cada OT
// (Ajustes → Fases de la OT), no los números de situación de GemiCar. Sirve igual para OT de GemiCar y de la app.
// Modos: simulación (apunta lo que habría mandado), prueba (solo envía si el móvil es el de prueba) y real. La entrega la hace n8n (envio.js).
// Las reglas que aún hace n8n y no se pueden evaluar aquí llevan disparador «pendiente» (se ven, pero no se evalúan).
import { all, one, q } from '../../db.js';
import { dataset } from '../taller/routes.js';
import { faseDeSituacion } from '../taller/fases.js';
import { festivosDe } from '../../horario.js';
import { ajustesCanales } from '../citas/routes.js';
import { ejecutar, telefonoPrueba } from './envio.js';

const ZONA = 'Europe/Madrid';
export const MODOS = ['apagada', 'simulacion', 'prueba', 'real'];
export const TIPOS_DISPARADOR = {
  entra_fase: 'Entra en una fase',
  tiempo_en_fase: 'Lleva tiempo en una fase',
  antes_cita: 'Antes de la cita',
  horas_antes_cita: 'Horas antes de la cita',
  sale_taller: 'Al cerrar la OT (entrega)',
  fecha_itv: 'Días antes de la ITV del coche',
  revision_libro: 'Revisión del libro de mantenimiento',
  llega_recambio: 'Llega un albarán de proveedor para la OT',
  presupuesto_app_sin_respuesta: 'Presupuesto de la app enviado con enlace y sin respuesta',
  evento: 'Llega un suceso de fuera (llamada perdida de QuickTalk)',
  pendiente: 'Todavía en n8n (no se evalúa aquí)'
};
const EXCLUIR = ['1', '5877']; // 1 = cliente genérico · 5877 = TREND CARS
const HORARIO = { laborable: true, desde: '08:00', hasta: '16:00' };

// Reglas de partida: lo que hoy hace n8n con las situaciones de GemiCar (inventario del 23/11/2026)
export const REGLAS_BASE = [
  { clave: 'cita_confirmada', nombre: 'Cita confirmada', orden: 10, sustituye: 'Avisos OT · detectar cambios (cita 03)',
    descripcion: 'Al crear la cita en la app (o al confirmarla con día y hora) se manda al cliente la cita con el día y la hora. Si cambia la fecha, se vuelve a mandar. Mientras siga GemiCar, las citas de GemiCar las sigue mandando n8n (solo OT de la app).',
    disparador: { tipo: 'entra_fase', fases: ['Cita confirmada'], porFecha: true },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, necesitaHora: true, horario: HORARIO, soloOTApp: true },
    acciones: [{ tipo: 'whatsapp', plantilla: 'cita_confirmada', plantillaPorSituacion: { 5: 'cita_confirmada_sustitucion', 25: 'cita_reconfirmada' }, plantillaPorDato: { Sustitucion: 'cita_confirmada_sustitucion' }, variables: ['fecha_txt', 'hora_txt'] }] },
  { clave: 'recordatorio_cita', nombre: 'Recordatorio de la cita (48 h antes)', orden: 20, sustituye: '— (hoy solo si oficina pone la cita en verde)',
    descripcion: '48 horas antes de la cita se le recuerda al cliente (citas de la app y de GemiCar). No se manda si la cita se dio con menos de 48 h, si ya está reconfirmada o si faltan menos de 6 h.',
    disparador: { tipo: 'horas_antes_cita', fases: ['Cita confirmada'], horas: 48, minimoHoras: 6 },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, excluirSituaciones: ['25'], excluirSi: { Reconfirmada: '1' }, horario: { laborable: false, desde: '08:00', hasta: '21:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'cita_reconfirmada', variables: ['fecha_txt', 'hora_txt'] }] },
  { clave: 'en_reparacion', nombre: 'Coche en reparación', orden: 30, sustituye: 'Avisos OT · aviso de reparación con OR',
    descripcion: 'Al entrar en reparación con la recepción firmada (si no, espera a que se firme), una vez por OT, con la OR adjunta.',
    disparador: { tipo: 'entra_fase', fases: ['Reparación'] },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, horario: HORARIO, conRecepcion: true },
    acciones: [{ tipo: 'whatsapp', plantilla: 'vehiculo_en_reparacion_or', adjunto: 'OR', plantillaSinAdjunto: 'vehiculo_en_reparacion', variables: [] }] },
  { clave: 'reenvio_or', nombre: 'Reenvío de la OR', orden: 35, sustituye: 'Avisos OT · reenvío de OR pendiente',
    descripcion: 'Ya no hace falta: el aviso de reparación espera a la recepción firmada y siempre lleva la OR. Se queda apagada.',
    disparador: { tipo: 'pendiente', retirada: true }, condiciones: {}, acciones: [{ tipo: 'whatsapp', plantilla: 'documento_cliente', adjunto: 'OR' }] },
  { clave: 'presupuesto_enviado', nombre: 'Presupuesto enviado', orden: 40, sustituye: 'Avisos OT · enviar presupuesto (WhatsApp)',
    descripcion: 'Al pasar a «presupuesto enviado» (coche fuera o parado en el taller) se manda el PRE en PDF.',
    disparador: { tipo: 'entra_fase', fases: ['Esperando al cliente'] },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, horario: HORARIO },
    acciones: [{ tipo: 'whatsapp', plantilla: 'presupuesto_enviado', plantillaPorSituacion: { 26: 'presupuesto_vehiculo_parado' }, plantillaPorDato: { Dentro: 'presupuesto_vehiculo_parado' }, adjunto: 'PRE', variables: ['vehiculo'] }] },
  { clave: 'presupuesto_sin_respuesta', nombre: 'Presupuesto sin respuesta (coche fuera)', orden: 50, sustituye: 'Presupuestos · seguimiento sin respuesta (014)',
    descripcion: '7 días en «presupuesto enviado» con el coche fuera: recordatorio al cliente y aviso al equipo.',
    disparador: { tipo: 'tiempo_en_fase', fases: ['Esperando al cliente'], horas: 168, soloSituaciones: ['20'], soloSi: { Dentro: '0' } },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, horario: { laborable: true, desde: '09:00', hasta: '19:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'recordatorio_presupuesto', variables: ['vehiculo', 'enlace_presupuesto'] },
      { tipo: 'interno', titulo: '⏰ Presupuesto sin respuesta · 7 días', categoria: 'presupuestos' }] },
  { clave: 'recordatorio_presupuesto_app', nombre: 'Presupuesto de la app sin respuesta (48 h)', orden: 52, sustituye: '',
    descripcion: 'Presupuesto de la app enviado por WhatsApp con el enlace para aceptarlo: si a las 48 h el cliente no ha respondido, se le recuerda con el mismo enlace (una vez) y aviso al equipo.',
    disparador: { tipo: 'presupuesto_app_sin_respuesta', horas: 48, maxHoras: 120 },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, horario: { laborable: true, desde: '09:00', hasta: '19:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'recordatorio_presupuesto', variables: ['vehiculo', 'enlace_presupuesto'] },
      { tipo: 'interno', titulo: '⏰ Presupuesto sin respuesta · 48 h', categoria: 'presupuestos' }] },
  { clave: 'presupuesto_parado', nombre: 'Presupuesto sin respuesta (coche parado)', orden: 55, sustituye: 'Presupuestos · seguimiento sin respuesta (061)',
    descripcion: '23 h 30 min con el coche parado en el taller esperando la respuesta: recordatorio al cliente y aviso al equipo.',
    disparador: { tipo: 'tiempo_en_fase', fases: ['Esperando al cliente'], horas: 23.5, soloSituaciones: ['26'], soloSi: { Dentro: '1' } },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, horario: { laborable: true, desde: '09:00', hasta: '19:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'recordatorio_presupuesto_parado', variables: ['vehiculo', 'enlace_presupuesto'] },
      { tipo: 'interno', titulo: '⏰ Coche parado · presupuesto sin respuesta', categoria: 'presupuestos' }] },
  { clave: 'revisar_presupuesto', nombre: 'Revisar presupuesto (041)', orden: 60, sustituye: 'Reloj central · OT nuevas en 041',
    descripcion: 'Aviso interno a José cuando una OT pasa a revisión de presupuesto.',
    disparador: { tipo: 'entra_fase', fases: ['Presupuesto'], soloSituaciones: ['22'] },
    condiciones: { horario: { laborable: false, desde: '00:00', hasta: '24:00' } },
    acciones: [{ tipo: 'interno', titulo: '📝 Revisar presupuesto (041)', categoria: 'presupuestos' }] },
  { clave: 'llega_recambio', nombre: 'Llega el recambio', orden: 70, sustituye: 'Pedidos proveedores → OT · Albaranes Miguel → OT',
    descripcion: 'Entra un albarán de proveedor con piezas de una OT que está esperando pieza: aviso al equipo (una vez por albarán y OT).',
    disparador: { tipo: 'llega_recambio', fases: ['Esperando pieza'] },
    condiciones: { horario: { laborable: false, desde: '00:00', hasta: '24:00' } },
    acciones: [{ tipo: 'interno', titulo: '📦 Llega el recambio', categoria: 'recambios' }] },
  { clave: 'terminado', nombre: 'Coche terminado', orden: 80, sustituye: 'Avisos OT · ejecutar decisión con albarán',
    descripcion: 'Al pasar a terminado: aviso al cliente con el albarán previo de la app. Si aún no está hecho, el aviso espera; a las 2 h sin albarán, aviso a oficina. Si vuelve a terminado más tarde, se avisa otra vez.',
    disparador: { tipo: 'entra_fase', fases: ['Terminado'], cadaEntrada: true },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, horario: HORARIO, conAlbaran: true, esperaAlbaranHoras: 2 },
    acciones: [{ tipo: 'whatsapp', plantilla: 'vehiculo_terminado_albaran', adjunto: 'ALB', plantillaSinAdjunto: 'vehiculo_terminado', variables: [] }] },
  { clave: 'resena', nombre: 'Petición de reseña', orden: 90, sustituye: 'Reseñas · petición por WhatsApp',
    descripcion: 'Tras entregar el coche (OT cerrada después de terminado). Una vez por OT y como mucho una cada 90 días por teléfono.',
    disparador: { tipo: 'sale_taller', desdeFases: ['Terminado'], esperaHoras: 2 },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, maxCadaDiasTelefono: 90, horario: { laborable: true, desde: '09:00', hasta: '20:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'resena_google', variables: ['matricula'] }] },
  { clave: 'encuesta', nombre: 'Encuesta de satisfacción', orden: 100, sustituye: 'Encuesta satisfacción · selección semanal',
    descripcion: 'Entre 7 y 14 días después de entregar el coche (OT cerrada tras terminado). Una por móvil cada 90 días. Sale solo con tu visto bueno.',
    disparador: { tipo: 'sale_taller', desdeFases: ['Terminado'], esperaHoras: 168, maxHoras: 336 },
    condiciones: { excluirClientes: ['1', '2', '5877'], necesitaMovil: true, maxCadaDiasTelefono: 90, aprobacion: true, horario: { laborable: true, desde: '10:00', hasta: '14:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'encuesta_satisfaccion_ot', aprobacion: true, variables: ['nombre', 'coche'] }] },
  { clave: 'itv', nombre: 'Recordatorio de ITV', orden: 110, sustituye: 'Recordatorios ITV · avisos diarios',
    descripcion: '21-30 días antes de la ITV (calculada con la última ITV y la matriculación), si el coche no está en el taller ni tiene cita. Máximo 25 al día y uno por móvil.',
    disparador: { tipo: 'fecha_itv', diasDesde: 21, diasHasta: 30 },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, topeDia: 25, unoPorTelefono: true, horario: { laborable: true, desde: '10:00', hasta: '14:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'recordatorio_itv', variables: ['nombre', 'vehiculo', 'matricula', 'fecha_txt'] }] },
  { clave: 'revision', nombre: 'Recordatorio de revisión', orden: 120, sustituye: 'Mantenimiento · avisos de revisión',
    descripcion: 'Revisión del libro de mantenimiento que vence en 21 días o ya vencida (hasta 120 días), si el coche no está en el taller, no tiene cita ni aviso de ITV. Sale solo con tu visto bueno.',
    disparador: { tipo: 'revision_libro', dias: 21, vencidos: 120 },
    condiciones: { excluirClientes: EXCLUIR, necesitaMovil: true, aprobacion: true, unoPorTelefono: true, horario: { laborable: true, desde: '10:00', hasta: '14:00' } },
    acciones: [{ tipo: 'whatsapp', plantilla: 'recordatorio_revision', aprobacion: true, variables: ['nombre', 'vehiculo', 'matricula'] }] },
  { clave: 'llamada_perdida', nombre: 'Llamada perdida', orden: 130, sustituye: 'QuickTalk · Llamadas perdidas → WhatsApp',
    descripcion: 'n8n lee el correo de QuickTalk y pregunta a la app. Si el cliente escribió en 24 h, el asistente le contesta gratis (con el estado de su coche); si no, plantilla llamada_perdida. Una cada 12 h por teléfono; nunca a fijos, contactos especiales ni con la IA en pausa. Aviso en Avisos.',
    disparador: { tipo: 'evento', evento: 'llamada', modoInicial: 'real' }, condiciones: { horasEntreEnvios: 12 },
    acciones: [{ tipo: 'whatsapp', plantilla: 'llamada_perdida', variables: [] }] }
];

// Crea las reglas de partida que falten (nunca cambia las que ya existen)
export async function sembrarReglas(tenantId) {
  for (const r of REGLAS_BASE) {
    await q(`INSERT INTO avisos_reglas(tenant_id, clave, nombre, descripcion, modo, disparador, condiciones, acciones, sustituye, orden)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (tenant_id, clave) DO NOTHING`,
      [tenantId, r.clave, r.nombre, r.descripcion, r.disparador.modoInicial || (r.disparador.tipo === 'pendiente' ? 'apagada' : 'simulacion'), JSON.stringify(r.disparador),
        JSON.stringify(r.condiciones), JSON.stringify(r.acciones), r.sustituye, r.orden]);
    // regla que era «Todavía en n8n» y ahora la evalúa la app (23/11/2026): se pone al día entera, sin cambiar su modo
    // (la llamada perdida ya la mandaba n8n a clientes: sigue en real para no dejar de contestar)
    if (r.disparador.tipo !== 'pendiente') await q(`UPDATE avisos_reglas SET disparador=$3, condiciones=$4, acciones=$5, descripcion=$6,
        modo = CASE WHEN $7::text <> '' THEN $7 ELSE modo END, modo_desde = CASE WHEN $7::text <> '' THEN now() ELSE modo_desde END
      WHERE tenant_id=$1 AND clave=$2 AND disparador->>'tipo'='pendiente'`,
      [tenantId, r.clave, JSON.stringify(r.disparador), JSON.stringify(r.condiciones), JSON.stringify(r.acciones), r.descripcion, r.disparador.modoInicial || '']);
    if (r.disparador.retirada) await q(`UPDATE avisos_reglas SET disparador=$3, descripcion=$4, modo='apagada' WHERE tenant_id=$1 AND clave=$2 AND NOT (disparador ? 'retirada')`,
      [tenantId, r.clave, JSON.stringify(r.disparador), r.descripcion]);
    // recordatorio de la cita: de «el día antes a las 18:00» a «48 h antes» (24/11/2026), sin cambiar su modo
    if (r.clave === 'recordatorio_cita') await q(`UPDATE avisos_reglas SET disparador=$3, condiciones=$4, descripcion=$5, nombre=$6 WHERE tenant_id=$1 AND clave=$2 AND disparador->>'tipo'='antes_cita'`,
      [tenantId, r.clave, JSON.stringify(r.disparador), JSON.stringify(r.condiciones), r.descripcion, r.nombre]);
    // condiciones nuevas de una regla que ya existía (p. ej. conRecepcion, 23/11/2026): se añaden; lo guardado manda
    await q(`UPDATE avisos_reglas SET condiciones = $3::jsonb || condiciones, descripcion=$4 WHERE tenant_id=$1 AND clave=$2 AND NOT (condiciones ?& $5::text[])`,
      [tenantId, r.clave, JSON.stringify(r.condiciones), r.descripcion, Object.keys(r.condiciones)]);
  }
}

// ---------- utilidades de fecha (zona del taller) ----------
const partes = d => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, semana: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1 };
};
// '2026-11-24 08:30' (hora de Madrid) → Date
export function fechaLocal(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  const p = partes(guess);
  const desfase = (Date.UTC(+p.dia.slice(0, 4), +p.dia.slice(5, 7) - 1, +p.dia.slice(8, 10), +p.hm.slice(0, 2), +p.hm.slice(3, 5)) - guess.getTime());
  return new Date(guess.getTime() - desfase);
}
const laborable = (dia, festivos) => { const d = new Date(dia + 'T12:00:00Z').getUTCDay(); return d >= 1 && d <= 5 && !festivos.has(dia); };
const sumarDias = (dia, n) => { const d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaTxt = dia => { const d = new Date(dia + 'T12:00:00Z'); return DIAS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' de ' + MESES[d.getUTCMonth()]; };

// Día en que toca el recordatorio: N días laborables antes (o naturales si se manda también en fin de semana)
export function diaRecordatorio(diaCita, diasAntes, finDeSemana, festivos) {
  let d = diaCita, n = 0;
  while (n < diasAntes) { d = sumarDias(d, -1); if (finDeSemana || laborable(d, festivos)) n++; }
  return d;
}

export function enHorario(h, ahora, festivos) {
  if (!h) return true;
  const p = partes(ahora);
  if (h.laborable && !laborable(p.dia, festivos)) return false;
  return p.hm >= (h.desde || '00:00') && p.hm < (h.hasta || '24:00');
}

// ---------- textos ----------
const title = s => String(s || '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
export function nombrePila(n) {
  n = String(n || '').trim().replace(/\s+/g, ' ');
  if (!n) return 'cliente';
  const SUF = /[,\s]+(S\.?\s?L\.?\s?U?\.?|S\.?\s?A\.?\s?U?\.?|S\.?\s?C\.?|C\.?\s?B\.?)$/i;
  if (SUF.test(n)) return title(n.replace(SUF, '').replace(/[,.\s]+$/, ''));
  if (n.includes(',')) n = n.split(',')[1].trim() || n;
  return title(n.split(' ')[0]);
}
const vehiculoTxt = (ma, mo) => {
  const marca = String(ma || '').trim().toUpperCase(); let w = String(mo || '').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (w.length && w[0] === marca) w = w.slice(1);
  return title((marca + ' ' + (w[0] || '')).trim()) || 'vehículo';
};
export const movilDe = r => { const m = String(r.Movil || '').replace(/\D/g, ''); return m.length === 9 && /^[67]/.test(m) ? '34' + m : (m.length === 11 && m.startsWith('34') ? m : ''); };

export function variablesDe(o, extra = {}) {
  const fe = String(o.FechaEntrada || '');
  const dia = fe.slice(0, 10), hora = fe.slice(11, 16);
  return {
    nombre: nombrePila(o.NombreCliente), vehiculo: vehiculoTxt(o.Marca, o.Modelo), matricula: String(o.Matricula || ''),
    num_ot: String(o.NumOT || ''), fecha_txt: /^\d{4}-\d{2}-\d{2}$/.test(dia) ? fechaTxt(dia) : '', hora_txt: hora && hora !== '00:00' ? hora : '',
    coche: (vehiculoTxt(o.Marca, o.Modelo) + (o.Matricula ? ' (' + o.Matricula + ')' : '')).trim(),
    enlace_presupuesto: o._enlace || '(enlace del presupuesto online)', ...extra
  };
}

// Acciones de una regla para una OT concreta (lo usa «📱 Probar»: manda el mensaje al móvil de prueba sin esperar al disparador)
export function accionesPara(regla, o) {
  const sit = String(o.idSituacion || '');
  return (regla.acciones || []).map(a => {
    if (a.tipo !== 'whatsapp') return { tipo: a.tipo, titulo: a.titulo || '', categoria: a.categoria || '' };
    const porDato = a.plantillaPorDato ? Object.entries(a.plantillaPorDato).find(([k]) => String(o[k]) === '1') : null;
    const plantilla = porDato ? porDato[1] : (a.plantillaPorSituacion && a.plantillaPorSituacion[sit]) || a.plantilla;
    return { tipo: 'whatsapp', plantilla, plantillaSinAdjunto: a.plantillaSinAdjunto || '', adjunto: a.adjunto || '', variables: Object.fromEntries((a.variables || []).map(k => [k, variablesDe(o)[k] || ''])) };
  });
}

// Próxima ITV de un turismo ('YYYY-MM-DD' o null): a los 4 años de la matriculación, cada 2 años hasta los 10 y después cada año.
// Con la última ITV: +2 años mientras el coche no pase de 10 (si se pasa, +1). Sin matriculación no se calcula (mejor no avisar que avisar mal).
const masAnios = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const f = new Date(Date.UTC(y + n, m - 1, d)); if (f.getUTCMonth() !== m - 1) f.setUTCDate(0); return f.toISOString().slice(0, 10); };
export function proximaITV(ultima, matric, hoy) {
  const u = ultima ? String(ultima).slice(0, 10) : '', m = matric ? String(matric).slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m)) return null;
  const diez = masAnios(m, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(u) && u >= m) { const dos = masAnios(u, 2); return dos <= diez ? dos : masAnios(u, 1) > diez ? masAnios(u, 1) : diez; }
  const cuatro = masAnios(m, 4);
  return cuatro >= hoy ? cuatro : null;
}
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

// ---------- decisión (pura: recibe los datos y devuelve lo que habría que apuntar) ----------
// datos: { tenant, reglas, filas, ultimos: {ot: {sit, desde}}, cierres: [{ot_id, ot_num, matricula, sit_antes, created_at, contacto}],
//          claves: Set, recientes: [{telefono, regla_id, creado_en}], bajas: Set, festivos: Set, ahora, ajustesCitas }
export function decidir(d) {
  const out = [];
  const { tenant, ahora, festivos } = d;
  const porDia = {}, porTel = {};
  for (const regla of d.reglas) {
    if (regla.modo === 'apagada') continue;
    const dp = regla.disparador || {}, c = regla.condiciones || {};
    if (!TIPOS_DISPARADOR[dp.tipo] || dp.tipo === 'pendiente' || dp.tipo === 'evento') continue;
    const desdeModo = new Date(regla.modo_desde);
    const fases = (dp.fases || []).map(f => f.toLowerCase());
    // situaciones nuevas (01/12/2026): lo que antes decía la situación (5, 25, 26, 20…) lo dicen datos de la OT (Dentro, Sustitucion, Reconfirmada)
    const nuevas = !!((((tenant || {}).config || {}).taller || {}).situacionesNuevas);
    const cumple = (o, m) => Object.entries(m || {}).every(([k, v]) => String(o[k] == null ? '' : o[k]) === String(v));
    const candidatos = [];

    const hoyDia = partes(ahora).dia;
    if (dp.tipo === 'fecha_itv' || dp.tipo === 'revision_libro') {
      // coches en el taller o con cita: no se avisa (cualquier OT abierta con esa matrícula)
      const dentro = new Set(d.filas.filter(o => String(o.Estado) === '0').map(o => String(o.Matricula || '').toUpperCase().replace(/[\s-]/g, '')));
      const itvCerca = new Set();
      for (const v of d.vehiculos || []) {
        const f = proximaITV(v.ultima_itv, v.fecha_matriculacion, hoyDia);
        if (f) { const n = diasEntre(hoyDia, f); if (n >= 0 && n <= 30) itvCerca.add(v.matricula); v._itv = f; v._itvDias = n; }
      }
      const lista = dp.tipo === 'fecha_itv'
        ? (d.vehiculos || []).filter(v => v._itv && v._itvDias >= (dp.diasDesde || 21) && v._itvDias <= (dp.diasHasta || 30)).map(v => ({ v, fecha: v._itv }))
        : (d.revisiones || []).filter(x => x.dias <= (dp.dias || 21) && x.dias >= -(dp.vencidos || 120) && !itvCerca.has(x.matricula))
          .map(x => ({ v: (d.vehiculos || []).find(v => v.matricula === x.matricula) || { matricula: x.matricula, marca: x.marca, modelo: x.modelo }, fecha: x.prevista }));
      for (const { v, fecha } of lista) {
        if (dentro.has(v.matricula)) continue;
        const o = { idOT: '', NumOT: '', Matricula: v.matricula, Marca: v.marca || '', Modelo: v.modelo || '', NombreCliente: v.nombre || '', CodigoCliente: v.codigo || '', Movil: v.movil || '',
          FechaEntrada: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : '', _bloqueado: !!v.bloqueado };
        candidatos.push({ o, clave: regla.clave + '|' + v.matricula + '|' + fecha, sit: '' });
      }
    } else if (dp.tipo === 'llega_recambio') {
      const desdeDia = partes(desdeModo).dia;
      for (const x of d.recambios || []) {
        if (x.fecha && x.fecha < desdeDia) continue;
        const o = d.filas.find(f => String(f.idOT) === String(x.ot_ref) && String(f.Estado) === '0');
        if (!o || !fases.includes(faseDeSituacion(tenant, o.idSituacion).toLowerCase())) continue;
        candidatos.push({ o: { ...o, _detalle: x.proveedor + (x.numero ? ' · albarán ' + x.numero : '') + (x.piezas ? ' · ' + x.piezas : '') }, clave: regla.clave + '|' + x.albaran_id + '|' + o.idOT, sit: String(o.idSituacion || '') });
      }
    } else if (dp.tipo === 'presupuesto_app_sin_respuesta') {
      // enlace de un presupuesto de la app enviado hace más de X h sin respuesta, con la OT todavía abierta (una vez por enlace)
      for (const x of d.aceptacionesApp || []) {
        const env = new Date(x.enviado_en);
        const h = (ahora - env) / 36e5;
        if (h < (Number(dp.horas) || 48) || h > (Number(dp.maxHoras) || 120)) continue;
        const o = d.filas.find(f => String(f.idOT) === String(x.ot_id) && String(f.Estado) === '0');
        if (!o) continue;
        candidatos.push({ o: { ...o, _enlace: x.url, _detalle: 'Presupuesto ' + x.presupuesto + ' enviado el ' + env.toLocaleDateString('es-ES', { timeZone: ZONA }) }, clave: regla.clave + '|' + x.id, sit: String(o.idSituacion || '') });
      }
    } else if (dp.tipo === 'sale_taller') {
      const desdeF = (dp.desdeFases || []).map(f => f.toLowerCase());
      for (const x of d.cierres) {
        const t = new Date(x.created_at);
        if (t < desdeModo) continue;
        if (desdeF.length && !desdeF.includes(faseDeSituacion(tenant, x.sit_antes).toLowerCase())) continue;
        if (ahora - t < (Number(dp.esperaHoras) || 0) * 36e5) continue;
        if (dp.maxHoras && ahora - t > dp.maxHoras * 36e5) continue;
        const o = x.contacto || {};
        candidatos.push({ o: { idOT: x.ot_id, NumOT: x.ot_num, Matricula: x.matricula, ...o }, clave: regla.clave + '|' + x.ot_id, sit: x.sit_antes });
      }
    } else {
      for (const o of d.filas) {
        if (String(o.Estado) !== '0') continue;
        const sit = String(o.idSituacion || ''), fase = faseDeSituacion(tenant, sit).toLowerCase();
        if (!fases.includes(fase)) continue;
        if (o.TipoOT === 'interna') continue;                                  // OT interna (antes 00 y 15): nunca avisa
        if (nuevas && dp.soloSi) { if (!cumple(o, dp.soloSi)) continue; }
        else if (dp.soloSituaciones && dp.soloSituaciones.length && !dp.soloSituaciones.map(String).includes(sit)) continue;
        const u = d.ultimos[String(o.idOT)];
        const desde = u && String(u.sit) === sit ? new Date(u.desde) : null;
        if (dp.tipo === 'entra_fase') {
          if (!desde || desde < desdeModo) continue;              // solo lo que entra desde que la regla está activa
          if (!dp.porFecha && u.antes != null && faseDeSituacion(tenant, u.antes).toLowerCase() === fase) continue;
          if (dp.porFecha) { const f = fechaLocal(o.FechaEntrada); if (!f || f <= ahora) continue; }
          if (c.conRecepcion && d.recepciones && !d.recepciones.has(String(o.idOT))) continue;
          // terminado: espera al albarán previo de la app; a las X h sin él, aviso a oficina (una vez por entrada)
          if (nuevas && c.conAlbaran && d.albaranes && !d.albaranes.has(String(o.idOT))) {
            if (ahora - desde >= (Number(c.esperaAlbaranHoras) || 2) * 36e5) candidatos.push({ o: { ...o, _faltaAlbaran: true }, clave: regla.clave + '|' + o.idOT + '|' + desde.toISOString() + '|falta', sit });
            continue;
          }   // espera a la recepción firmada (no se apunta: sale al firmar)   // cita ya pasada o sin fecha: no se avisa (igual que n8n)   // cambio dentro de la misma fase (051 → 052): no es entrar
          const clave = regla.clave + '|' + o.idOT + (dp.porFecha ? '|' + String(o.FechaEntrada || '') + '|' + sit : '') + (dp.cadaEntrada ? '|' + desde.toISOString() : '');
          candidatos.push({ o, clave, sit });
        } else if (dp.tipo === 'tiempo_en_fase') {
          if (!desde) continue;
          const vence = new Date(desde.getTime() + (Number(dp.horas) || 0) * 36e5);
          if (ahora < vence || vence < desdeModo) continue;
          candidatos.push({ o, clave: regla.clave + '|' + o.idOT + '|' + desde.toISOString(), sit });
        } else if (dp.tipo === 'horas_antes_cita') {
          // X horas antes de la cita (48 h). Solo si la cita ya estaba dada antes de ese momento (si no, ya le llegó la confirmación)
          const cita = fechaLocal(o.FechaEntrada);
          if (!cita || cita <= ahora) continue;
          const momento = new Date(cita.getTime() - (Number(dp.horas) || 48) * 36e5);
          if (ahora < momento || cita - ahora < (Number(dp.minimoHoras) || 6) * 36e5) continue;
          if (desde && desde > momento) continue;
          candidatos.push({ o, clave: regla.clave + '|' + o.idOT + '|' + String(o.FechaEntrada || ''), sit });
        } else if (dp.tipo === 'antes_cita') {
          const cita = fechaLocal(o.FechaEntrada);
          if (!cita || cita <= ahora) continue;
          const aj = dp.usarAjustesCitas && d.ajustesCitas ? d.ajustesCitas : { diasAntes: dp.diasAntes, hora: dp.hora, finDeSemana: false };
          const diaRec = diaRecordatorio(String(o.FechaEntrada).slice(0, 10), Number(aj.diasAntes) || 1, !!aj.finDeSemana, festivos);
          const momento = fechaLocal(diaRec + ' ' + (aj.hora || '18:00'));
          if (!momento || ahora < momento) continue;
          if (partes(ahora).dia !== diaRec) continue;               // solo el día que toca (si se pasa, no se manda tarde)
          candidatos.push({ o, clave: regla.clave + '|' + o.idOT + '|' + String(o.FechaEntrada || ''), sit });
        }
      }
    }

    for (const { o, clave, sit } of candidatos) {
      if (d.claves.has(clave)) continue;
      if (o._faltaAlbaran) {   // solo aviso interno a oficina (no al cliente)
        d.claves.add(clave);
        out.push({ regla, clave, ot_ref: String(o.idOT || ''), ot_num: String(o.NumOT || ''), matricula: String(o.Matricula || ''), cliente: [o.NombreCliente, o.CodigoCliente ? '(cód. ' + o.CodigoCliente + ')' : ''].filter(Boolean).join(' '),
          telefono: '', canal: 'interno', plantilla: '', variables: {}, estado: regla.modo === 'real' ? 'pendiente' : 'simulado', motivo: '', destino: '',
          acciones: [{ tipo: 'interno', titulo: '⏳ Coche terminado sin albarán previo: el aviso al cliente espera', categoria: 'taller' }], nombre: '', regla_nombre: regla.nombre, detalle_txt: 'Haz el albarán previo y el aviso sale solo' });
        continue;
      }
      if (d.manuales && d.manuales.has(regla.id + '|' + String(o.idOT || ''))) continue;   // ya se mandó a mano desde la OT
      if (c.soloOTApp && !(Number(o.idOT) >= 900000000)) continue;   // mientras siga GemiCar, sus citas las manda n8n
      if (!enHorario(c.horario, ahora, festivos)) continue;            // se vuelve a mirar en la siguiente vuelta
      const tel = movilDe(o);
      const base = { regla, clave, ot_ref: String(o.idOT || ''), ot_num: String(o.NumOT || ''), matricula: String(o.Matricula || ''),
        cliente: [o.NombreCliente, o.CodigoCliente ? '(cód. ' + o.CodigoCliente + ')' : ''].filter(Boolean).join(' '), telefono: tel };
      let motivo = '';
      if ((c.excluirClientes || []).map(String).includes(String(o.CodigoCliente || ''))) motivo = 'cliente_excluido';
      else if (nuevas && c.excluirSi && Object.keys(c.excluirSi).length && cumple(o, c.excluirSi)) motivo = 'situacion_excluida';
      else if (!nuevas && (c.excluirSituaciones || []).map(String).includes(sit)) motivo = 'situacion_excluida';
      else if (c.necesitaHora && !variablesDe(o).hora_txt) motivo = 'cita_sin_hora';
      else if (c.necesitaMovil && !tel) motivo = 'sin_movil';
      else if (o._bloqueado) motivo = 'bloqueado';
      else if (tel && d.bajas.has(tel)) motivo = 'baja';
      else if (tel && c.unoPorTelefono && (porTel[regla.id + '|' + tel])) continue;   // otro coche del mismo cliente: otro día
      else if (tel && c.maxCadaDiasTelefono && d.recientes.some(x => x.telefono === tel && x.regla_id === regla.id && ahora - new Date(x.creado_en) < c.maxCadaDiasTelefono * 864e5)) motivo = 'reciente';
      else if (c.topeDia && (porDia[regla.id] || 0) >= c.topeDia) continue;
      d.claves.add(clave);
      const acciones = (regla.acciones || []).map(a => {
        if (a.tipo !== 'whatsapp') return { tipo: a.tipo, titulo: a.titulo || '', categoria: a.categoria || '' };
        const porDato = nuevas && a.plantillaPorDato ? Object.entries(a.plantillaPorDato).find(([k]) => String(o[k]) === '1') : null;
        const plantilla = porDato ? porDato[1] : (!nuevas && a.plantillaPorSituacion && a.plantillaPorSituacion[sit]) || a.plantilla;
        return { tipo: 'whatsapp', plantilla, plantillaSinAdjunto: a.plantillaSinAdjunto || '', adjunto: a.adjunto || '', variables: Object.fromEntries((a.variables || []).map(k => [k, variablesDe(o)[k] || ''])) };
      });
      const wa = acciones.find(a => a.tipo === 'whatsapp');
      if (!motivo) { porDia[regla.id] = (porDia[regla.id] || 0) + 1; if (tel) porTel[regla.id + '|' + tel] = 1; }
      // Modo: simulación apunta; prueba envía solo si el móvil es el de prueba (el resto, simulado); real envía
      let estado = motivo ? 'omitido' : 'simulado', destino = '';
      if (!motivo && regla.modo === 'real') { estado = 'pendiente'; destino = tel; }
      if (!motivo && regla.modo === 'prueba' && tel && tel === d.telPrueba) { estado = 'pendiente'; destino = tel; }
      if (estado === 'pendiente' && c.aprobacion) estado = 'aprobar';                // espera tu visto bueno en la lista de envíos
      out.push({ ...base, canal: wa ? 'whatsapp' : (acciones[0] || {}).tipo || '', plantilla: wa ? wa.plantilla : '', variables: wa ? wa.variables : {},
        estado, motivo, destino, acciones, nombre: variablesDe(o).nombre, regla_nombre: regla.nombre, detalle_txt: o._detalle || '' });
    }
  }
  return out;
}

// ---------- datos del taller y vuelta del motor ----------
export async function datosTenant(tenant, ahora) {
  const reglas = await all('SELECT * FROM avisos_reglas WHERE tenant_id=$1 AND modo <> $2 ORDER BY orden, id', [tenant.id, 'apagada']);
  if (!reglas.length) return null;
  const ds = await dataset(tenant.id, 'ots_abiertas');
  const filas = (ds && ds.filas) || [];
  const ultimos = {};
  for (const r of await all(`SELECT DISTINCT ON (ot_id) ot_id, sit_antes, sit_nueva, created_at FROM ot_situaciones_log
      WHERE tenant_id=$1 AND ot_id = ANY($2::text[]) AND sit_nueva IS NOT NULL ORDER BY ot_id, created_at DESC`, [tenant.id, filas.map(o => String(o.idOT))])) ultimos[r.ot_id] = { sit: r.sit_nueva, antes: r.sit_antes, desde: r.created_at };
  const cierres = await all(`SELECT l.ot_id, l.ot_num, l.matricula, l.sit_antes, l.created_at FROM ot_situaciones_log l
      WHERE l.tenant_id=$1 AND l.sit_nueva IS NULL AND l.created_at > now() - interval '15 days'`, [tenant.id]);
  // contacto de las OT cerradas: la ficha de la app (todas en una consulta) o lo último apuntado por el gestor para esa OT
  const fichas = new Map((await all(`SELECT DISTINCT ON (r.ref) r.ref, c.nombre, c.movil, c.codigo, v.matricula, v.modelo, m.nombre AS marca
      FROM unnest($2::text[]) r(ref) JOIN ots o ON o.tenant_id=$1 AND (o.origen_id=r.ref OR (o.origen='app' AND o.id = CASE WHEN r.ref ~ '^9[0-9]{8}$' THEN substr(r.ref,2)::int END))
      LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id ORDER BY r.ref, o.id`,
    [tenant.id, [...new Set(cierres.map(x => String(x.ot_id)))]]).catch(() => [])).map(r => [r.ref, r]));
  for (const x of cierres) {
    const c = fichas.get(String(x.ot_id)) || null;
    const e = c ? null : await one('SELECT cliente, telefono FROM avisos_envios WHERE tenant_id=$1 AND ot_ref=$2 AND telefono <> \'\' ORDER BY creado_en DESC LIMIT 1', [tenant.id, String(x.ot_id)]);
    x.contacto = c ? { NombreCliente: c.nombre, Movil: c.movil, CodigoCliente: c.codigo, Modelo: c.modelo || '', Marca: c.marca || '' }
      : e ? { NombreCliente: e.cliente.replace(/\s*\(cód\. \d+\)$/, ''), Movil: e.telefono.replace(/^34/, ''), CodigoCliente: (e.cliente.match(/cód\. (\d+)/) || [])[1] || '' } : {};
  }
  // OT con albarán previo de la app (el aviso de terminado lo espera)
  const albaranes = new Set((await all("SELECT DISTINCT ot_ref FROM albaranes_venta WHERE tenant_id=$1 AND estado <> 'anulado'", [tenant.id]).catch(() => [])).map(r => String(r.ot_ref)));
  const claves = new Set((await all('SELECT clave FROM avisos_envios WHERE tenant_id=$1 AND creado_en > now() - interval \'120 days\'', [tenant.id])).map(r => r.clave));
  const recientes = await all('SELECT telefono, regla_id, creado_en FROM avisos_envios WHERE tenant_id=$1 AND creado_en > now() - interval \'120 days\' AND telefono <> \'\'', [tenant.id]);
  const bajas = new Set((await all('SELECT telefono FROM avisos_bajas WHERE tenant_id=$1', [tenant.id])).map(r => r.telefono));
  // avisos mandados a mano desde la OT en los últimos 7 días: el automático no los repite
  const manuales = new Set((await all(`SELECT regla_id, ot_ref FROM avisos_envios WHERE tenant_id=$1 AND estado='enviado' AND modo='real' AND detalle->>'manual' = 'true'
    AND creado_en > now() - interval '7 days'`, [tenant.id])).map(r => r.regla_id + '|' + r.ot_ref));
  const festivos = await festivosDe(tenant);
  const aj = ajustesCanales(tenant).recordatorio;
  const tipos = new Set(reglas.map(r => (r.disparador || {}).tipo));
  let vehiculos = [], revisiones = [], recambios = [];
  if (tipos.has('fecha_itv') || tipos.has('revision_libro')) {
    vehiculos = await all(`SELECT v.matricula, v.modelo, m.nombre AS marca, to_char(v.ultima_itv,'YYYY-MM-DD') AS ultima_itv, to_char(v.fecha_matriculacion,'YYYY-MM-DD') AS fecha_matriculacion,
        c.nombre, c.codigo, c.movil, c.bloqueado
      FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id
      LEFT JOIN LATERAL (SELECT c.* FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id AND c.baja_en IS NULL
        WHERE vc.tenant_id=v.tenant_id AND vc.vehiculo_id=v.id AND vc.hasta IS NULL ORDER BY (vc.papel='titular') DESC, vc.id DESC LIMIT 1) c ON true
      WHERE v.tenant_id=$1 AND v.baja_en IS NULL AND v.fusionado_en IS NULL AND v.fecha_matriculacion IS NOT NULL`, [tenant.id]).catch(() => []);
  }
  if (tipos.has('revision_libro')) {
    const { proximasRevisiones } = await import('../taller/mantenimiento.js');
    revisiones = ((await proximasRevisiones(tenant.id, { dias: 21, vencidos: 120, hoy: ahora }).catch(() => null)) || {}).lista || [];
  }
  if (tipos.has('llega_recambio')) {
    recambios = await all(`SELECT a.id AS albaran_id, to_char(a.fecha,'YYYY-MM-DD') AS fecha, COALESCE(a.ref_proveedor, a.numero, '') AS numero, COALESCE(p.nombre,'') AS proveedor,
        CASE WHEN o.origen='app' THEN (900000000 + o.id)::text ELSE COALESCE(o.origen_id,'') END AS ot_ref,
        string_agg(DISTINCT NULLIF(l.descripcion,''), ', ') AS piezas
      FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id AND a.baja_en IS NULL
      JOIN ots o ON o.id=l.ot_id LEFT JOIN proveedores p ON p.id=a.proveedor_id
      WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND l.ot_id IS NOT NULL AND a.fecha >= current_date - 7
      GROUP BY a.id, a.fecha, a.ref_proveedor, a.numero, p.nombre, o.origen, o.id, o.origen_id`, [tenant.id]).catch(() => []);
  }
  let aceptacionesApp = [];
  if (tipos.has('presupuesto_app_sin_respuesta')) {
    const { urlAceptacion } = await import('../taller/aceptacion.js');
    aceptacionesApp = (await all(`SELECT id, token, ot_id, presupuesto, enviado_en FROM presupuesto_aceptaciones WHERE tenant_id=$1 AND pres_id IS NOT NULL AND estado='pendiente'
      AND enviado_en IS NOT NULL AND respondido_en IS NULL AND caduca >= current_date AND enviado_en > now() - interval '10 days'`, [tenant.id]).catch(() => [])).map(x => ({ ...x, url: urlAceptacion(x.token) }));
  }
  const recepciones = new Set((await all('SELECT DISTINCT ot_ref FROM ot_recepciones WHERE tenant_id=$1 AND anulada_en IS NULL', [tenant.id])).map(r => String(r.ot_ref)));
  return { tenant, reglas, filas, ultimos, cierres, claves, recientes, bajas, manuales, festivos, ahora, ajustesCitas: aj, telPrueba: telefonoPrueba(tenant), recepciones, albaranes, vehiculos, revisiones, recambios, aceptacionesApp };
}

// Una vuelta del motor para un taller. Primero se apunta (la clave única impide repetir) y después se envía lo «pendiente».
export async function revisarTenant(tenant, ahora = new Date()) {
  const d = await datosTenant(tenant, ahora);
  if (!d) return 0;
  const decisiones = decidir(d);
  let n = 0;
  for (const x of decisiones) {
    const r = await one(`INSERT INTO avisos_envios(tenant_id, regla_id, clave, ot_ref, ot_num, matricula, cliente, telefono, canal, plantilla, variables, modo, estado, motivo, detalle)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (tenant_id, clave) DO NOTHING RETURNING id`,
      [tenant.id, x.regla.id, x.clave, x.ot_ref, x.ot_num, x.matricula, x.cliente, x.telefono, x.canal, x.plantilla, JSON.stringify(x.variables),
        x.regla.modo, x.estado, x.motivo, JSON.stringify({ acciones: x.acciones, modo_regla: x.regla.modo })]);
    if (!r) continue;
    n++;
    if (x.estado === 'pendiente') await ejecutar(tenant, r.id, x, x.destino).catch(async e => {
      await q("UPDATE avisos_envios SET estado='error', motivo=$1 WHERE id=$2", [String(e.message || e).slice(0, 300), r.id]);
    });
  }
  return n;
}

// Cada noche: fuera los envíos de hace más de 1 año (el motor solo mira 120 días). Los de OT que siguen abiertas se quedan:
// su clave es la que impide repetir el aviso de esa OT (05/12/2026)
export async function limpiarEnvios() {
  const r = await q(`DELETE FROM avisos_envios e WHERE e.creado_en < now() - interval '1 year'
    AND NOT EXISTS (SELECT 1 FROM ots o WHERE o.tenant_id=e.tenant_id AND o.estado='abierta' AND (o.origen_id=e.ot_ref OR (900000000 + o.id)::text=e.ot_ref))`);
  return r.rowCount;
}

export async function revisarTodos(log = () => {}) {
  const ts = await all("SELECT DISTINCT t.* FROM tenants t JOIN avisos_reglas r ON r.tenant_id=t.id WHERE r.modo <> 'apagada'");
  for (const t of ts) { await sembrarReglas(t.id).catch(() => {}); await revisarTenant(t).catch(e => log(e, 'automaticos ' + t.id)); }
}

// ---------- Llamada perdida (23/11/2026): n8n lee el correo de QuickTalk y pregunta aquí qué hacer ----------
// b: { gmail_id, telefono, nombre, fecha, opcion, conversacion24h, pausaIA, especial }
// Devuelve { accion: LIBRE | PLANTILLA | NADA | DUPLICADO, motivo, mensaje (para el asistente si es LIBRE) }.
// La plantilla la manda la app (flujo genérico); el mensaje libre lo manda n8n por el asistente (gratis en 24 h).
const FRASE_FASE = {
  'solicitud': 'tenemos tu solicitud y en breve te confirmamos día y hora.',
  'presupuesto': 'estamos preparando el presupuesto y en breve te lo enviamos.',
  'reparación': 'está en reparación.',
  'esperando presupuesto': 'ya lo hemos diagnosticado y estamos preparando el presupuesto; en breve te lo enviamos.',
  'esperando pieza': 'estamos esperando recambios para continuar con la reparación.',
  'calidad, prueba y lavado': 'la reparación está hecha; está en pruebas finales y lavado.',
  'terminado': 'ya está terminado y puedes pasar a recogerlo en horario de atención.',
  'esperando al cliente': 'te hemos enviado el presupuesto; si tienes alguna duda, cuéntanos por aquí.'
};
export async function llamadaPerdida(tenant, b, ahora = new Date()) {
  await sembrarReglas(tenant.id);
  const regla = await one("SELECT * FROM avisos_reglas WHERE tenant_id=$1 AND clave='llamada_perdida'", [tenant.id]);
  let tel9 = String(b.telefono || '').replace(/\D/g, '');
  if (tel9.startsWith('0034')) tel9 = tel9.slice(4); else if (tel9.length === 11 && tel9.startsWith('34')) tel9 = tel9.slice(2);
  if (!/^[6789]\d{8}$/.test(tel9)) tel9 = '';
  const tel34 = tel9 ? '34' + tel9 : '';
  const clave = 'llamada_perdida|' + (String(b.gmail_id || '').trim() || tel34 + '|' + String(b.fecha || ''));
  if (await one('SELECT 1 FROM avisos_envios WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave])) return { ok: true, accion: 'DUPLICADO', motivo: 'llamada ya procesada' };
  // coche del cliente con OT abierta (de GemiCar o de la app)
  const ds = await dataset(tenant.id, 'ots_abiertas');
  const suyas = tel9 ? ((ds && ds.filas) || []).filter(o => String(o.Estado) === '0' && [o.Movil, o.Telefono, o.Fijo].map(x => String(x || '').replace(/\D/g, '').slice(-9)).includes(tel9)) : [];
  const fe = o => fechaLocal(o.FechaEntrada);
  const enCurso = suyas.filter(o => { const f = fe(o); return !f || f <= ahora; }), futuras = suyas.filter(o => { const f = fe(o); return f && f > ahora; });
  const lista = (enCurso.length ? enCurso : futuras).sort((a, b2) => String(b2.FechaEntrada).localeCompare(String(a.FechaEntrada)));
  const mats = [...new Set(lista.map(o => o.Matricula))];
  const sitTxt = o => ((((tenant.config || {}).taller || {}).situaciones || {})[String(o.idSituacion)] || ['situación ' + o.idSituacion])[0];
  const lineasVeh = mats.map(m => { const o = lista.find(x => x.Matricula === m); return '🚗 ' + o.Matricula + ' · ' + [o.Marca, o.Modelo].filter(Boolean).join(' ') + ' · OT ' + o.NumOT + ' · ' + sitTxt(o) + (fe(o) > ahora ? ' (cita futura)' : ' (en taller)'); });
  let relacion = '', o1 = null;
  if (mats.length === 1) {
    o1 = lista[0];
    const fase = faseDeSituacion(tenant, o1.idSituacion).toLowerCase();
    let frase = FRASE_FASE[fase] || '';
    if (fase === 'cita confirmada') { const v = variablesDe(o1); frase = v.fecha_txt ? 'tienes cita confirmada el ' + v.fecha_txt + (v.hora_txt ? ' a las ' + v.hora_txt : '') + '.' : FRASE_FASE.solicitud; }
    if (frase) relacion = ' Si llamabas por tu ' + vehiculoTxt(o1.Marca, o1.Modelo) + ': ' + frase;
  }
  const horas = Number(((regla || {}).condiciones || {}).horasEntreEnvios) || 12;
  const previa = tel34 && regla ? await one(`SELECT 1 FROM avisos_envios WHERE tenant_id=$1 AND regla_id=$2 AND telefono=$3 AND estado='enviado' AND creado_en > now() - ($4 || ' hours')::interval`, [tenant.id, regla.id, tel34, horas]) : null;
  const baja = tel34 ? await one('SELECT 1 FROM avisos_bajas WHERE tenant_id=$1 AND telefono=$2', [tenant.id, tel34]) : null;
  let accion, motivo;
  if (!regla || regla.modo === 'apagada') { accion = 'NADA'; motivo = 'regla apagada en la app'; }
  else if (!tel9) { accion = 'NADA'; motivo = 'número oculto o no válido'; }
  else if (b.especial) { accion = 'NADA'; motivo = 'contacto especial: no se le escribe'; }
  else if (previa) { accion = 'NADA'; motivo = 'ya se le escribió por otra llamada en las últimas ' + horas + ' h'; }
  else if (baja) { accion = 'NADA'; motivo = 'pidió no recibir avisos'; }
  else if (b.pausaIA) { accion = 'NADA'; motivo = 'el equipo lleva la conversación a mano (IA en pausa)'; }
  else if (b.conversacion24h) { accion = 'LIBRE'; motivo = 'escribió por WhatsApp en las últimas 24 h → mensaje normal (gratis)'; }
  else if (!/^[67]/.test(tel9)) { accion = 'NADA'; motivo = 'es un fijo: no tiene WhatsApp, hay que devolver la llamada'; }
  else { accion = 'PLANTILLA'; motivo = 'sin conversación en 24 h → plantilla llamada_perdida'; }
  // modo de la regla: en simulación no se manda nada; en prueba, solo a tu móvil
  const tp = telefonoPrueba(tenant);
  let estado = accion === 'NADA' ? 'omitido' : 'pendiente';
  if (estado === 'pendiente' && (regla.modo === 'simulacion' || (regla.modo === 'prueba' && tel34 !== tp))) { estado = 'simulado'; motivo = '(' + regla.modo + ') habría hecho: ' + motivo; accion = 'NADA'; }
  const mensaje = 'Hola de nuevo 👋 Hemos visto tu llamada y no hemos podido atenderte.' + relacion + ' Si es por otra cosa, cuéntanos por aquí y te ayudamos.';
  const cliente = (o1 && o1.NombreCliente) || String(b.nombre || '');
  const acciones = [{ tipo: 'whatsapp', plantilla: 'llamada_perdida', variables: {} }];
  const r = await one(`INSERT INTO avisos_envios(tenant_id, regla_id, clave, ot_ref, ot_num, matricula, cliente, telefono, canal, plantilla, variables, modo, estado, motivo, detalle)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'whatsapp',$9,'{}',$10,$11,$12,$13) ON CONFLICT (tenant_id, clave) DO NOTHING RETURNING id`,
    [tenant.id, regla ? regla.id : null, clave, o1 ? String(o1.idOT) : '', o1 ? String(o1.NumOT || '') : '', o1 ? String(o1.Matricula || '') : '', cliente, tel34,
      accion === 'LIBRE' ? 'mensaje libre (asistente)' : 'llamada_perdida', regla ? regla.modo : 'apagada', accion === 'LIBRE' ? 'enviado' : estado,
      accion === 'NADA' || estado === 'simulado' ? motivo.slice(0, 300) : '', JSON.stringify({ acciones, llamada: { fecha: b.fecha || '', opcion: b.opcion || '', nombre: b.nombre || '' }, mensaje: accion === 'LIBRE' ? mensaje : '' })]);
  if (!r) return { ok: true, accion: 'DUPLICADO', motivo: 'llamada ya procesada' };
  if (accion === 'LIBRE') (await import('../whatsapp/registro.js')).apuntarWhatsApp(tenant.id, { ot_ref: o1 ? String(o1.idOT) : '', ot_num: o1 ? String(o1.NumOT || '') : '', matricula: o1 ? o1.Matricula : '',
    telefono: tel34, que: 'Llamada perdida · mensaje del asistente', origen: 'llamada' });
  let que = { LIBRE: '✅ Se le contesta por WhatsApp (dentro de las 24 h, sin coste)', PLANTILLA: '✅ Enviada la plantilla de WhatsApp', NADA: '⏸ No se le escribe: ' + motivo }[accion];
  if (accion === 'PLANTILLA') {
    const res = await ejecutar(tenant, r.id, { clave, ot_ref: o1 ? String(o1.idOT) : '', cliente, telefono: tel34, acciones, regla_nombre: regla.nombre }, tel34).catch(e => ({ estado: 'error', error: String(e.message || e) }));
    if (res.estado !== 'enviado') { que = '⚠️ No se pudo enviar la plantilla: ' + (res.error || 'error') + ' → devolver la llamada'; accion = 'NADA'; }
  }
  // aviso en la app (sustituye al Telegram)
  const detalle = ['👤 ' + (b.nombre || cliente || 'sin nombre') + ' · 📞 ' + (tel9 || 'oculto'), b.fecha ? '🕒 ' + b.fecha : '',
    ...(lineasVeh.length ? lineasVeh : ['🚗 Sin coche con OT abierta para este teléfono']), que].filter(Boolean).join('\n');
  // 26/11/2026: la llamada queda registrada (ficha del cliente y 👥 Clientes → Llamadas), con botón «Devuelta» en el aviso
  const cli = tel9 ? await one(`SELECT id, nombre FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND (right(regexp_replace(coalesce(movil,''),'\\D','','g'),9)=$2 OR right(regexp_replace(coalesce(telefono,''),'\\D','','g'),9)=$2)
    ORDER BY id DESC LIMIT 1`, [tenant.id, tel9]).catch(() => null) : null;
  const ll = await one(`INSERT INTO llamadas(tenant_id, clave, fecha_txt, telefono, nombre, opcion, cliente_id, cliente, matricula, ot_num, accion, resultado, aviso_ref)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (tenant_id, clave) DO NOTHING RETURNING id`,
    [tenant.id, clave, String(b.fecha || '').slice(0, 60), tel9, String(b.nombre || '').slice(0, 120), String(b.opcion || '').slice(0, 80), cli ? cli.id : null,
      (cli && cli.nombre) || cliente, o1 ? String(o1.Matricula || '').toUpperCase() : '', o1 ? String(o1.NumOT || '') : '', accion, que.slice(0, 300), 'auto:' + clave]).catch(() => null);
  const botones = ll ? [{ t: '📞 La he devuelto', d: 'llam:' + ll.id }] : [];
  await q(`INSERT INTO avisos(categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado,tenant_id)
    VALUES ('clientes','normal',$1,$2,$3,$4,'Avisos automáticos',$5,$7,'pendiente',$6) ON CONFLICT DO NOTHING`,
    [('📞 Llamada perdida' + (b.opcion ? ' (' + b.opcion + ')' : '')).slice(0, 300), detalle, o1 ? String(o1.Matricula || '').toUpperCase() : '', tel9, 'auto:' + clave, tenant.id, JSON.stringify(botones)]).catch(() => {});
  return { ok: true, accion, motivo, mensaje: accion === 'LIBRE' ? mensaje : '', aviso: detalle };
}
