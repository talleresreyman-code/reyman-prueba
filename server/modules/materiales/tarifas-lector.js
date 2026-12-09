// Lector de tarifas de fabricantes (fase 1, 27/11/2026). Sin base de datos: lo usan las rutas y las pruebas.
// Perfil Docnet (Grupo Miguel): CSV con «;», coma decimal y 10 columnas
//   REFERENCIA;DESCRIPCION;FAMILIA;DESCRIPCION;PVP;DTO 1;DTO 2;DTO 3;DTO TOTAL;NETO
// La referencia lleva delante el prefijo de 5 letras del fabricante (YUASAYBX3019, KUMHO2165303), igual que en los albaranes de
// Miguel y en GemiCar. También vale el mismo formato guardado como Excel (.xlsx).
import { leerXlsx } from '../../xlsx.js';

export const PERFIL_DOCNET = {
  separador: ';', decimal: ',',
  columnas: { referencia: 'REFERENCIA', descripcion: 'DESCRIPCION', familia: 'FAMILIA', familiaNombre: 'DESCRIPCION#2', pvp: 'PVP',
    dto1: 'DTO 1', dto2: 'DTO 2', dto3: 'DTO 3', dtoTotal: 'DTO TOTAL', neto: 'NETO' }
};

const limpio = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const mayus = s => limpio(s).toUpperCase();
export const busqueda = s => mayus(s).replace(/[\s.\-\/]/g, '');
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = limpio(v); if (!s) return null;
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
}
const r4 = n => Math.round(n * 10000) / 10000;

// Texto del archivo: UTF-8 si lo es; si no, Latin-1 (las exportaciones de Docnet son ASCII/ANSI)
export function textoDe(buf) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = buf.toString('latin1'); }
  return t.replace(/^﻿/, '');
}

// Filas de un archivo (CSV o Excel) como listas de celdas
export function filasDe(nombre, buf, perfil = PERFIL_DOCNET) {
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b) return leerXlsx(buf).map(f => f.map(x => x == null ? '' : x));
  const sep = perfil.separador || ';';
  return textoDe(buf).split(/\r?\n/).filter(l => l.trim() !== '').map(l => l.split(sep).map(c => c.replace(/^"(.*)"$/, '$1')));
}

// Medida del neumático en la descripción: 205/55R1691VHS52, 215-50 R18 92W, 225/40R1993(Y)PS72, 205R14109Q, 31X10.5R15109Q,
// 215/70R15C 109T, 225 40 19 93Y. Devuelve null si no se lee.
export function neumatico(desc) {
  const d = mayus(desc);
  let m = d.match(/(\d{3})\s*[\/\-]\s*(\d{2})\s*Z?R\s*(\d{2})\s*C?\s*(\d{2,3})(?:\/\d{2,3})?\s*\(?([A-Z])\)?\s*(.*)$/);
  if (m) return med(m[1], m[2], m[3], m[4], m[5], m[6]);
  m = d.match(/(\d{3})\s+(\d{2})\s+(\d{2})\s+(\d{2,3})\s*\(?([A-Z])\)?\s*(.*)$/);
  if (m) return med(m[1], m[2], m[3], m[4], m[5], m[6]);
  m = d.match(/(\d{3})\s*R\s*(\d{2})\s*C?\s*(\d{2,3})\s*\(?([A-Z])\)?\s*(.*)$/);   // sin perfil (80): 205R14109Q
  if (m) return med(m[1], '', m[2], m[3], m[4], m[5]);
  m = d.match(/(\d{2})X(\d{1,2}(?:[.,]\d{1,2})?)\s*R\s*(\d{2})\s*(\d{2,3})\s*\(?([A-Z])\)?\s*(.*)$/);   // 31X10.5R15109Q
  if (m) return { medida: m[1] + 'X' + m[2].replace(',', '.') + 'R' + m[3], ancho: m[1] + 'X' + m[2].replace(',', '.'), perfil: '', llanta: +m[3], carga: +m[4], vel: m[5], modelo: modelo(m[6]) };
  return null;
}
const modelo = s => limpio(String(s || '').replace(/^[^A-Z0-9]+/, '')).slice(0, 40);
function med(ancho, perfil, llanta, carga, vel, resto) {
  const ll = +llanta;
  if (ll < 10 || ll > 24) return null;
  return { medida: ancho + (perfil ? '/' + perfil : '') + 'R' + ll, ancho, perfil, llanta: ll, carga: +carga, vel, modelo: modelo(resto) };
}

// Batería: «12V 95AH», «NP 7,2 AH», «80AMP»
export function bateria(desc) {
  const d = mayus(desc);
  const v = (d.match(/\b(6|12|24)\s*V\b/) || [])[1];
  const ah = (d.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:AH|AMP)\b/) || [])[1];
  if (!ah && !v) return null;
  const x = {};
  if (v) x.v = +v;
  if (ah) x.ah = Number(ah.replace(',', '.'));
  return x;
}
export const esNeumatico = (familia, desc) => /^NEC/.test(mayus(familia)) || /\bNEUMATIC/.test(mayus(desc));
export const esBateria = (familia, desc) => /^BAT/.test(mayus(familia)) || /\bBATERIA/.test(mayus(desc));

// Prefijo del fabricante: las 5 primeras letras más repetidas de las referencias
export function prefijoDe(refs) {
  const n = new Map();
  for (const r of refs) { const p = (mayus(r).match(/^[A-Z]{5}/) || [])[0]; if (p) n.set(p, (n.get(p) || 0) + 1); }
  let mejor = '', max = 0;
  for (const [p, k] of n) if (k > max) { mejor = p; max = k; }
  return mejor;
}

// Lee un archivo con el perfil. Devuelve { fabricante, lineas, errores, avisos, leidas }.
// Línea: { referencia, refFabricante, refBusqueda, descripcion, familia, familiaNombre, pvp, dto1, dto2, dto3, dtoTotal, neto, esNeto, datos }
export function leerTarifa(nombre, buf, { perfil = PERFIL_DOCNET, ceroEsNeto = true } = {}) {
  const filas = filasDe(nombre, buf, perfil);
  const hi = filas.findIndex(f => f.some(c => mayus(c) === mayus(perfil.columnas.referencia)));
  if (hi < 0) throw new Error(nombre + ': no encuentro la columna ' + perfil.columnas.referencia + ' (¿es una tarifa de Docnet?)');
  const cab = filas[hi].map(mayus);
  const col = nombreCol => {
    const [n, k] = String(nombreCol).split('#');
    let vistas = 0;
    for (let i = 0; i < cab.length; i++) if (cab[i] === mayus(n) && ++vistas === (+k || 1)) return i;
    return -1;
  };
  const ix = {}; for (const [k, v] of Object.entries(perfil.columnas)) ix[k] = col(v);
  for (const k of ['referencia', 'pvp']) if (ix[k] < 0) throw new Error(nombre + ': falta la columna ' + perfil.columnas[k]);
  const celda = (f, k) => ix[k] >= 0 ? f[ix[k]] : '';
  const cuerpo = filas.slice(hi + 1).filter(f => limpio(celda(f, 'referencia')));
  const fabricante = prefijoDe(cuerpo.map(f => celda(f, 'referencia')));
  const lineas = [], errores = [], avisos = [];
  const vistas = new Set();
  for (let i = 0; i < cuerpo.length; i++) {
    const f = cuerpo[i], fila = hi + 2 + i;
    const referencia = mayus(celda(f, 'referencia')).replace(/\s/g, '').slice(0, 60);
    const descripcion = mayus(celda(f, 'descripcion')).slice(0, 200);
    const pvp = num(celda(f, 'pvp')), d1 = num(celda(f, 'dto1')) || 0, d2 = num(celda(f, 'dto2')) || 0, d3 = num(celda(f, 'dto3')) || 0;
    let dt = num(celda(f, 'dtoTotal')); let neto = num(celda(f, 'neto'));
    if (dt == null) dt = r4((1 - (1 - d1 / 100) * (1 - d2 / 100) * (1 - d3 / 100)) * 100);
    if (pvp == null || pvp <= 0) { errores.push({ fila, referencia, motivo: 'Sin precio' }); continue; }
    if (neto == null) neto = r4(pvp * (1 - dt / 100));
    if (Math.abs(pvp * (1 - dt / 100) - neto) > 0.011) { errores.push({ fila, referencia, motivo: 'El neto no cuadra: ' + pvp + ' − ' + dt + ' % ≠ ' + neto }); continue; }
    if (vistas.has(referencia)) { errores.push({ fila, referencia, motivo: 'Referencia repetida en el archivo' }); continue; }
    vistas.add(referencia);
    const familia = mayus(celda(f, 'familia')).slice(0, 20), familiaNombre = mayus(celda(f, 'familiaNombre')).slice(0, 60);
    const conPrefijo = fabricante && referencia.startsWith(fabricante) && referencia.length > fabricante.length;
    const refFabricante = conPrefijo ? referencia.slice(fabricante.length) : referencia;
    if (!conPrefijo) avisos.push({ fila, referencia, motivo: 'No lleva el prefijo ' + fabricante });
    let datos = {};
    if (esNeumatico(familia, descripcion)) {
      const x = neumatico(descripcion);
      if (x) datos = x; else avisos.push({ fila, referencia, motivo: 'No leo la medida del neumático: «' + descripcion + '»' });
    } else if (esBateria(familia, descripcion)) datos = bateria(descripcion) || {};
    lineas.push({ referencia, refFabricante, refBusqueda: busqueda(refFabricante), descripcion, familia, familiaNombre,
      pvp: r4(pvp), dto1: d1, dto2: d2, dto3: d3, dtoTotal: r4(dt), neto: r4(neto), esNeto: ceroEsNeto && !(dt > 0), datos });
  }
  return { nombre, fabricante, lineas, errores, avisos, leidas: cuerpo.length };
}

// Une varios archivos de un mismo fabricante (Brembo por familias). Si una referencia sale en dos, vale la del último.
export function unirArchivos(leidos) {
  const fabs = [...new Set(leidos.map(x => x.fabricante).filter(Boolean))];
  if (fabs.length > 1) throw new Error('Los archivos son de fabricantes distintos (' + fabs.join(', ') + '): cárgalos por separado');
  const porRef = new Map(); let repetidas = 0;
  for (const x of leidos) for (const l of x.lineas) { if (porRef.has(l.referencia)) repetidas++; porRef.set(l.referencia, l); }
  return { fabricante: fabs[0] || '', lineas: [...porRef.values()], repetidas,
    errores: leidos.flatMap(x => x.errores.map(e => ({ archivo: x.nombre, ...e }))),
    avisos: leidos.flatMap(x => x.avisos.map(e => ({ archivo: x.nombre, ...e }))),
    leidas: leidos.reduce((s, x) => s + x.leidas, 0) };
}

// ---------- PVP al cliente ----------
// Regla: { tprovId, fabricante, familia, soloNetos, tipo, valor, redondeo, activa }
//   pvp_tarifa          → el PVP de la tarifa (no vale para líneas a neto)
//   margen_sobre_neto   → neto × (1 + valor %)
//   neto_mas_fijo       → neto + valor €
//   pvp_desde_dto       → neto / (1 − valor %)  (como si tuviera ese descuento sobre el PVP)
// Manda la más concreta (familia > fabricante > proveedor > solo netos). Sin regla: PVP de la tarifa; si es a neto, sin PVP.
export function reglaDe(linea, reglas) {
  let mejor = null, punt = -1;
  for (const r of reglas) {
    if (r.activa === false) continue;
    if (r.tprovId && r.tprovId !== linea.tprovId) continue;
    if (r.fabricante && r.fabricante !== linea.fabricante) continue;
    if (r.familia && r.familia !== linea.familia) continue;
    if (r.soloNetos && !linea.esNeto) continue;
    const p = (r.familia ? 8 : 0) + (r.fabricante ? 4 : 0) + (r.tprovId ? 2 : 0) + (r.soloNetos ? 1 : 0);
    if (p > punt) { mejor = r; punt = p; }
  }
  return mejor;
}
export function pvpCliente(linea, reglas) {
  const r = reglaDe(linea, reglas);
  const neto = Number(linea.neto), pvp = Number(linea.pvp);
  let x;
  if (!r || r.tipo === 'pvp_tarifa') x = linea.esNeto ? null : pvp;
  else if (r.tipo === 'margen_sobre_neto') x = neto * (1 + Number(r.valor) / 100);
  else if (r.tipo === 'neto_mas_fijo') x = neto + Number(r.valor);
  else if (r.tipo === 'pvp_desde_dto') x = Number(r.valor) < 100 ? neto / (1 - Number(r.valor) / 100) : null;
  if (x == null) return { pvp: null, regla: r };
  if (r && r.redondeo === '090') x = Math.ceil(x - 0.9 + 1e-9) + 0.9;
  else if (r && r.redondeo === 'euro') x = Math.ceil(x - 1e-9);
  return { pvp: Math.round(x * 100) / 100, regla: r };
}
export const textoRegla = r => !r ? '' : ({
  pvp_tarifa: 'PVP de la tarifa', margen_sobre_neto: 'neto + ' + Number(r.valor) + ' %', neto_mas_fijo: 'neto + ' + Number(r.valor).toLocaleString('es-ES') + ' €',
  pvp_desde_dto: 'neto ÷ ' + (1 - Number(r.valor) / 100).toLocaleString('es-ES', { maximumFractionDigits: 4 }) + ' (como un ' + Number(r.valor) + ' % de dto.)'
}[r.tipo] || r.tipo) + (r.redondeo === '090' ? ', a ,90' : r.redondeo === 'euro' ? ', al euro' : '');
