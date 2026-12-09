// Fichaje de jornada desde el móvil: tarjeta de estado (Entrar · Pausa · Vuelvo · Salir) y cola sin conexión
import { leer, guardar, esNativa } from './lib.js';

const COLA = 'rey_jornada_cola';
const hora = d => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const hhmm = m => Math.floor((m || 0) / 60) + ':' + ('0' + Math.round((m || 0) % 60)).slice(-2);

function cola() { try { return JSON.parse(leer(COLA) || '[]'); } catch (e) { return []; } }
function guardarCola(c) { guardar(COLA, c.length ? JSON.stringify(c) : null); }

// La app instalada «Reyman» solo puede pedir la ubicación desde la versión con el permiso declarado (lo indica con
// «ReymanApp/ubicacion» en el user agent); en las anteriores, iPhone cierra la app al pedirla: se ficha sin ubicación.
const puedeUbicar = () => !esNativa() || /ReymanApp\/ubicacion/.test(navigator.userAgent || '');
function ubicacion() {
  return new Promise(res => {
    if (!navigator.geolocation || !puedeUbicar()) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.min(500, p.coords.accuracy || 0) }), () => res(null), { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 });
  });
}

// Envía los fichajes guardados sin conexión, en orden
export async function enviarPendientes(api) {
  const c = cola(); if (!c.length) return 0;
  let enviados = 0;
  while (c.length) {
    let r; try { r = await fetch('/api/jornada/marcar', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ offline: true }, c[0])) }); } catch (e) { break; }
    if (r.status >= 500) break;
    c.shift(); enviados++; guardarCola(c);
  }
  return enviados;
}

export async function cargarJornada(api) {
  await enviarPendientes(api).catch(() => 0);
  const r = await api('GET', '/api/jornada/yo').catch(() => null);
  return r && r.ok ? r : null;
}

export function tarjetaJornada(j, esc, extra = '') {
  if (!j) return '';
  const pend = cola();
  const EST = { fuera: ['Fuera', 'off'], dentro: ['Trabajando', 'on'], pausa: ['En pausa', 'pau'] };
  const e = EST[j.estado] || EST.fuera;
  let h = '<div class="jcard ' + e[1] + '"><div class="jtop"><div class="n"><small>JORNADA' + (j.activo ? '' : ' · EN PRUEBAS') + '</small><b>' + e[0] + '</b>' +
    '<span>' + (j.entrada ? 'Entrada ' + hora(j.entrada) + ' · ' : '') + 'Hoy ' + hhmm(j.efectivas) + ' h' + (j.pausas ? ' · pausas ' + hhmm(j.pausas) : '') + '</span></div>';
  if (j.estado === 'fuera') h += '<button class="bt jentrar" data-jor="entrada">▶ Entrar</button></div>';
  else if (j.estado === 'dentro') h += '<div class="jbts"><button class="bt sec" data-jor="inicio_pausa">⏸ Pausa</button><button class="bt jsalir" data-jor="salida">⏹ Salir</button></div></div>';
  else h += '<div class="jbts"><button class="bt jentrar" data-jor="fin_pausa">▶ Vuelvo</button><button class="bt jsalir" data-jor="salida">⏹ Salir</button></div></div>';
  if (extra) h += extra;   // Taller: «⏳ Tiempo sin OT» va dentro de la jornada (30/11/2026)
  if (pend.length) h += '<div class="fnota">📶 ' + pend.length + ' fichaje' + (pend.length > 1 ? 's' : '') + ' guardado' + (pend.length > 1 ? 's' : '') + ' sin conexión. Se enviará' + (pend.length > 1 ? 'n' : '') + ' al recuperar la red.</div>';
  for (const i of j.incidencias || []) h += '<div class="fnota err">⚠️ ' + esc(i.texto) + ' el ' + esc(i.fecha.split('-').reverse().join('/')) + '. Avisa a oficina o pide la corrección en Jornada.</div>';
  if (j.correccionesPendientes) h += '<a class="fnota" href="#/jornada" style="display:block;text-decoration:none">🕘 Tienes ' + j.correccionesPendientes + ' corrección' + (j.correccionesPendientes > 1 ? 'es' : '') + ' de jornada para revisar. Toca para verla' + (j.correccionesPendientes > 1 ? 's' : '') + '.</a>';
  return h + '</div>';
}

const CONFIRMA = { salida: '¿Fichar la salida? Si tienes un trabajo en marcha, se parará.', inicio_pausa: '¿Empezar la pausa? Si tienes un trabajo en marcha, se parará.' };

// Ficha; si no hay conexión, lo guarda con la hora del móvil y lo envía después
export async function marcarJornada(api, tipo, j, toast) {
  if (CONFIRMA[tipo] && !confirm(CONFIRMA[tipo])) return null;
  const geo = j && j.geo ? await ubicacion() : null;
  const cuerpo = { tipo, geo };
  let r;
  try {
    const res = await fetch('/api/jornada/marcar', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    r = await res.json().catch(() => ({ ok: false, error: 'Respuesta no válida' }));
  } catch (e) {
    const c = cola(); c.push({ tipo, ts_dispositivo: new Date().toISOString(), geo }); guardarCola(c);
    toast('Sin conexión: fichaje guardado con la hora ' + hora(new Date()) + '. Se enviará solo.');
    return { ok: true, offline: true };
  }
  const TXT = { entrada: 'Entrada fichada', inicio_pausa: 'Pausa', fin_pausa: 'De vuelta', salida: 'Salida fichada' };
  if (r.ok) { toast(TXT[tipo] + ' · ' + hora(r.marcaje.ts) + (r.trabajoParado ? ' · trabajo parado (' + (r.trabajoParado.mat || '') + ')' : '')); try { navigator.vibrate && navigator.vibrate(80); } catch (e) {} }
  else toast(r.error || 'No se pudo fichar');
  return r;
}

window.addEventListener('online', () => enviarPendientes().catch(() => 0));
