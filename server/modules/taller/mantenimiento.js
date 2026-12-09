// Libro de mantenimiento del vehículo: historial de GemiCar (historial_vehiculos.csv, OFICINA2 historial_app.ps1),
// clasificado en operaciones de mantenimiento (revisiones, filtros, frenos, neumáticos, batería…) y otras reparaciones,
// con el estado de cada elemento (semáforo) y el próximo mantenimiento. PDF con el diseño de Reyman (HTML → Chromium). Sin precios.
import { empresa, archivoDataUrl } from '../../empresa.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { enviarCorreo } from '../../n8n.js';
import { dataset } from './routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.join(__dirname, '../../..');

// ---------- Clasificación ----------
// meses/km: intervalo orientativo; siempre: se muestra aunque no haya registro; desgaste: «Revisar» en vez de «Toca»
export const CATS = [
  { k: 'caja', n: 'Aceite de la caja de cambios', i: '⚙️', re: /ACEITE.*(CAJA|CAMBIO|DSG|ATF|TRANSMIS|DIFERENC|ENGRANAJ)|(CAJA|CAMBIO|DSG|DIFERENC).*ACEITE|\bATF\b/, meses: 60, km: 60000 },
  { k: 'liq_frenos', n: 'Líquido de frenos', i: '💧', re: /LIQUIDO (DE )?FRENO|\bDOT ?[45]\b|DOT4|PURGA.*FRENO/, meses: 24, siempre: true },
  { k: 'aceite', n: 'Aceite y filtro de aceite', i: '🛢️', re: /FILTRO (DE )?ACEITE|ACEITE|CAMBIO DE ACEITE/, no: /HIDRA|DIRECC|LIMPIA|AMORTIG/, meses: 12, km: 15000, siempre: true },
  { k: 'f_aire', n: 'Filtro de aire', i: '💨', re: /FILTRO (DE )?AIRE(?! ACONDIC)/, meses: 24, km: 30000, siempre: true },
  { k: 'f_hab', n: 'Filtro de habitáculo', i: '🌬️', re: /HABITACULO|POLEN|CABINA|CARBON ACTIVO/, meses: 12, km: 15000, siempre: true },
  { k: 'f_comb', n: 'Filtro de combustible', i: '⛽', re: /FILTRO (DE )?(COMBUSTIBLE|GASOIL|GASOLEO|GASOLINA)/, meses: 24, km: 30000 },
  { k: 'pas_del', n: 'Pastillas de freno delanteras', i: '🛑', meses: 24, km: 30000, siempre: true, desgaste: true },
  { k: 'pas_tras', n: 'Pastillas de freno traseras', i: '🛑', meses: 36, km: 50000, siempre: true, desgaste: true },
  { k: 'dis_del', n: 'Discos de freno delanteros', i: '🛑', km: 60000, desgaste: true },
  { k: 'dis_tras', n: 'Discos de freno traseros', i: '🛑', km: 80000, desgaste: true },
  { k: 'neum', n: 'Neumáticos', i: '🛞', re: /NEUMATIC|\b\d{3}\/\d{2}\s*Z?R\s*\d{2}\b/, no: /PRESION|NFU|GESTION|PINCHAZO|REPARAR/, meses: 60, km: 40000, desgaste: true },
  { k: 'alin', n: 'Alineación de la dirección', i: '📐', re: /PARALELO|ALINEA|GEOMETR|AJUSTE DEL EJE/ },
  { k: 'distr', n: 'Distribución', i: '⚙️', re: /DISTRIBUC|CORREA DENTADA/, meses: 60, km: 100000 },
  { k: 'correa', n: 'Correa de servicios', i: '🔗', re: /CORREA (DE )?(SERVICIO|ACCESORIO|ALTERNADOR|POLI)|\bPK\b|KIT CORREA/, meses: 60, km: 80000 },
  { k: 'bateria', n: 'Batería', i: '🔋', re: /BATERIA/, no: /DIAG|CONSUMO|CARGAR|REVISAR/, meses: 60 },
  { k: 'refrig', n: 'Líquido refrigerante', i: '🌡️', re: /ANTICONGELANTE|LIQUIDO REFRIGERANTE|CIRCUITO DE REFRIGERACION/, meses: 48 },
  { k: 'bujias', n: 'Bujías', i: '🔥', re: /BUJIA/, meses: 48, km: 60000 },
  { k: 'calent', n: 'Calentadores', i: '🔥', re: /CALENTADOR/ },
  { k: 'escob', n: 'Escobillas limpiaparabrisas', i: '🧽', re: /ESCOBILL/, meses: 12 },
  { k: 'amort', n: 'Amortiguadores', i: '🔧', re: /AMORTIGUADOR/, km: 100000 },
  { k: 'ac', n: 'Aire acondicionado', i: '❄️', re: /GAS REFRIGERANTE|CARGA DE GAS|\bA\/C\b|AIRE ACONDICIONADO|R134|R1234|HFO/, meses: 24 },
  { k: 'adblue', n: 'AdBlue', i: '🧪', re: /ADBLUE/ },
  { k: 'itv', n: 'ITV', i: '📋', re: /\bITV\b/ },
  { k: 'revision', n: 'Servicio de mantenimiento', i: '🛠️', re: /SERV(ICIO)?\.?\s*(DE\s*)?(INSPECC|MANTEN)|REVISION GENERAL|MANTENIMIENTO|CAMBIO ACEITE/ }
];
const MENOR = /SIGAUS|\bNFU\b|ARANDELA|LIMPIAPARABRISAS|TAPON|GESTION DE RESIDUOS|\bSIG\.|^-+$/;
// orden en el que se muestra el estado
const ORDEN = ['aceite', 'f_aire', 'f_hab', 'f_comb', 'pas_del', 'pas_tras', 'dis_del', 'dis_tras', 'liq_frenos', 'neum', 'bateria', 'distr', 'correa', 'refrig', 'bujias', 'escob', 'ac', 'caja', 'amort'];
const POR = Object.fromEntries(CATS.map(c => [c.k, c]));
const norm = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const frase = s => { const t = String(s || '').replace(/^[\s\-–·.]+/, '').replace(/\s+/g, ' ').trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

function catDe(desc, eje) {
  const d = norm(desc);
  if (/PASTILL|ZAPATA|AVISADOR|SENSOR DE DESGASTE/.test(d)) return /TRAS/.test(d) ? 'pas_tras' : /DEL/.test(d) ? 'pas_del' : (eje === 'tras' ? 'pas_tras' : 'pas_del');
  if (/DISCO/.test(d) && !/EMBRAG/.test(d)) return /TRAS/.test(d) ? 'dis_tras' : /DEL/.test(d) ? 'dis_del' : (eje === 'tras' ? 'dis_tras' : 'dis_del');
  for (const c of CATS) if (c.re && c.re.test(d) && !(c.no && c.no.test(d))) return c.k;
  return null;
}

// ---------- Historial → libro ----------
const ms = d => Date.parse(d + 'T12:00:00');
// Tipo de motor: por el combustible de la ficha de GemiCar o, si no está, por el modelo (TDI, HDi, dCi… / MPI, TSI…)
export function tipoMotor(combustible, modelo) {
  const c = norm(combustible), m = norm(modelo);
  if (/ELECTRIC/.test(c) && !/HIBRID|HYBRID/.test(c)) return 'electrico';
  if (/DIES|GASOIL|GASOLEO/.test(c)) return 'diesel';
  if (/GASOL|NAFTA|HIBRID|HYBRID|GLP|GNC/.test(c)) return 'gasolina';
  if (/\b(TDI|CDI|HDI|BLUEHDI|DCI|CRDI|TDCI|JTD|JTDM|MULTIJET|D4D|D-4D|DIESEL|SDI|TDDI|\d\.\dD|\d{3}D|CRD|DID|I-DTEC|SKYACTIV-D|ECOBLUE)\b/.test(m)) return 'diesel';
  if (/\b(MPI|TSI|TFSI|FSI|GTI|VTEC|GDI|T-GDI|TCE|PURETECH|ECOBOOST|VVT|VVT-I|MULTIAIR|SKYACTIV-G|THP|TJET|FIRE|HYBRID|HIBRIDO|E-HYBRID|SCE)\b/.test(m)) return 'gasolina';
  return '';
}
export function construirLibro(lineas, { hoy = new Date(), intervalos = {}, cita = null, marca = '', modelo = '', matricula = '', combustible = '', primeraMatric = '' } = {}) {
  const motor = tipoMotor(combustible, modelo);
  // bujías: en los de gasolina se recomiendan aunque no consten (como el aceite o los filtros)
  const cat = k => Object.assign({}, POR[k], k === 'bujias' && motor === 'gasolina' ? { siempre: true } : {}, intervalos[k] || {});
  // visitas por albarán
  const porAlb = new Map();
  for (const l of lineas) {
    const k = l.Fecha + '|' + l.NumAlbaran;
    if (!porAlb.has(k)) porAlb.set(k, { fecha: l.Fecha, km: Number(l.KM) > 100 ? Number(l.KM) : null, ot: Number(l.NumOT) ? String(l.NumOT) : '', averia: l.Averia || '', lineas: [] });
    porAlb.get(k).lineas.push(l);
  }
  const visitas = [];
  for (const v of [...porAlb.values()].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const txt = norm(v.averia + ' ' + v.lineas.map(l => l.Descripcion).join(' '));
    const eje = /TRAS/.test(txt) && !/DEL/.test(txt) ? 'tras' : 'del';
    const cats = new Set(), items = [], otros = [];
    for (const l of v.lineas) {
      const d = String(l.Descripcion || '').trim(); if (!d || /^-{3,}/.test(d)) continue;
      const c = catDe(d, eje), mo = /^MO/i.test(l.TipoArticulo || '') || /^MO/i.test(l.Codigo || '');
      if (c) cats.add(c);
      if (MENOR.test(norm(d)) && !c) { if (/LIMPIAPARABRISAS/.test(norm(d))) items.push({ i: '💧', t: 'Líquido limpiaparabrisas', mo: false }); continue; }
      if (c === 'revision') continue; // la línea genérica del servicio da el título
      const u = Number(l.Unidades) || 0;
      if (c) items.push({ i: POR[c].i, t: frase(d) + (c === 'aceite' && u > 1 && !mo && /ACEITE/.test(norm(d)) ? ' · ' + String(u).replace('.', ',') + ' L' : ''), c, mo });
      else otros.push(frase(d));
    }
    const mant = [...cats].some(k => k !== 'itv' || cats.size > 1);
    const servicio = cats.has('revision') || cats.has('aceite');
    // sin repetir: si hay pieza de una categoría, no se pone también la mano de obra de esa categoría
    const conPieza = new Set(items.filter(x => !x.mo && x.c).map(x => x.c));
    const its = []; const vistos = new Set();
    for (const x of items) { if (x.mo && conPieza.has(x.c)) continue; const key = norm(x.t); if (vistos.has(key)) continue; vistos.add(key); its.push(x); }
    const titulo = frase(v.averia) || (servicio ? 'Servicio de mantenimiento' : its[0] ? its[0].t : otros[0] || 'Trabajos en el taller');
    const etiqueta = servicio ? 'Mantenimiento' : cats.has('pas_del') || cats.has('pas_tras') || cats.has('dis_del') || cats.has('dis_tras') || cats.has('liq_frenos') ? 'Frenos'
      : cats.has('neum') || cats.has('alin') ? 'Neumáticos' : cats.has('bateria') ? 'Batería' : cats.has('distr') || cats.has('correa') ? 'Distribución' : cats.has('itv') ? 'ITV' : mant ? 'Mantenimiento' : 'Reparación';
    visitas.push({ fecha: v.fecha, km: v.km, ot: v.ot, titulo, etiqueta, mant, servicio, cats: [...cats], items: its.map(({ i, t }) => ({ i, t })), otros: [...new Set(otros)].slice(0, 12) });
  }
  // kilómetros al año y km estimados hoy
  const conKm = visitas.filter(v => v.km);
  let kmAnual = null;
  if (conKm.length >= 2) {
    const a = conKm[0], b = conKm[conKm.length - 1], anos = (ms(b.fecha) - ms(a.fecha)) / (365.25 * 864e5);
    if (anos >= 0.5 && b.km > a.km) kmAnual = Math.round((b.km - a.km) / anos / 500) * 500;
  }
  const kmA = Math.min(60000, Math.max(3000, kmAnual || 15000));
  const ult = conKm[conKm.length - 1] || null;
  const hoyMs = hoy.getTime();
  const kmHoy = ult ? Math.round(ult.km + kmA * Math.max(0, (hoyMs - ms(ult.fecha)) / (365.25 * 864e5))) : null;
  // estado de cada elemento
  const hayMant = visitas.some(v => v.mant);
  const estado = [];
  for (const c0 of CATS) {
    const c = cat(c0.k);
    if (!c.meses && !c.km) continue;
    const ultV = [...visitas].reverse().find(v => v.cats.includes(c.k));
    if (!ultV) {
      if (!c.siempre || !hayMant) continue;
      // sin cambio registrado: si por km o por tiempo ya tendría que haberse hecho, «toca ahora». El tiempo se cuenta desde la
      // primera matriculación (ficha de GemiCar) o, si no está, desde la primera visita al taller. Las piezas de desgaste dependen de cómo estén.
      const desde = /^\d{4}-\d\d-\d\d/.test(primeraMatric || '') ? primeraMatric.slice(0, 10) : (visitas[0] && visitas[0].fecha);
      const mesesDesde = desde ? (hoyMs - ms(desde)) / (30.44 * 864e5) : 0;
      const yaToca = !c.desgaste && ((c.km && kmHoy && kmHoy >= c.km) || (c.meses && mesesDesde >= c.meses));
      estado.push({ k: c.k, n: c.n, i: c.i, est: yaToca ? 'toca' : 'sinreg', txt: 'Sin cambio registrado en el taller' + (yaToca ? (c.km && kmHoy >= c.km ? ' · más de ' + (c.km / 1000) + '.000 km' : ' · más de ' + Math.round(c.meses / 12) + ' años') : '') });
      continue;
    }
    const meses = (hoyMs - ms(ultV.fecha)) / (30.44 * 864e5);
    const kmDesde = ultV.km && kmHoy ? kmHoy - ultV.km : null;
    const fr = Math.max(c.meses ? meses / c.meses : 0, c.km && kmDesde != null ? kmDesde / c.km : 0);
    const est = fr >= 1 ? 'toca' : fr >= 0.85 ? 'pronto' : 'ok';
    const pieza = ultV.items.find(x => POR[catDe(x.t, 'del')] && catDe(x.t, 'del') === c.k);
    estado.push({ k: c.k, n: c.n, i: c.i, est, desgaste: !!c.desgaste, fecha: ultV.fecha, km: ultV.km, txt: pieza && c.k === 'aceite' ? pieza.t : '' });
  }
  estado.sort((a, b) => ORDEN.indexOf(a.k) - ORDEN.indexOf(b.k));
  // próximo mantenimiento: servicio anual (aceite) y lo que toque con él
  const ultServ = [...visitas].reverse().find(v => v.servicio);
  const ca = cat('aceite');
  let proximo = null;
  if (ultServ) {
    const f = new Date(ms(ultServ.fecha)); f.setMonth(f.getMonth() + (ca.meses || 12));
    const kmP = ultServ.km ? ultServ.km + (ca.km || 15000) : null;
    const vencido = f.getTime() <= hoyMs || (kmP && kmHoy && kmHoy >= kmP);
    proximo = { fecha: f.toISOString().slice(0, 10), km: kmP, vencido, items: estado.filter(e => e.k !== 'aceite' && (e.est === 'toca' || e.est === 'pronto' || (e.est === 'sinreg' && e.k === 'liq_frenos'))).map(e => e.n) };
  }
  const mantV = visitas.filter(v => v.mant).reverse(), otras = visitas.filter(v => !v.mant).reverse();
  return {
    matricula, marca, modelo, desde: visitas[0] ? visitas[0].fecha : null, visitas: visitas.length, servicios: visitas.filter(v => v.servicio).length,
    motor, kmAnual, kmHoy, ultimo: ult ? { fecha: ult.fecha, km: ult.km } : null, ultServicio: ultServ ? ultServ.fecha : null, cita,
    proximo, estado, mantenimiento: mantV, otras: otras.map(v => ({ fecha: v.fecha, km: v.km, ot: v.ot, titulo: v.titulo, trabajos: v.otros.slice(0, 4) }))
  };
}

// ---------- PDF ----------
export const b64 = f => { try { return fs.readFileSync(f).toString('base64'); } catch (e) { return ''; } };
let FUENTES = null;
export function fuentes() {
  if (FUENTES) return FUENTES;
  const f = (w, n) => { const d = b64(path.join(RAIZ, 'server/assets/fonts/Poppins-' + n + '.ttf')); return d ? `@font-face{font-family:Poppins;font-weight:${w};src:url(data:font/ttf;base64,${d}) format('truetype')}` : ''; };
  FUENTES = f(400, 'Regular') + f(500, 'Medium') + f(700, 'Bold');
  return FUENTES;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fCorta = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
const fMedia = d => d ? Number(d.slice(8, 10)) + ' ' + MESES[Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4) : '';
const fMes = d => d ? MESL[Number(d.slice(5, 7)) - 1].replace(/^./, c => c.toUpperCase()) + ' ' + d.slice(0, 4) : '';
const kmF = n => n == null ? '' : Math.round(n).toLocaleString('de-DE') + ' km';
const SEM = { ok: ['ok', 'Al día'], pronto: ['av', 'Pronto'], toca: ['av', 'Toca ahora'], sinreg: ['no', 'Recomendado'] };

export function htmlLibro(L, tenant, img = {}) {
  const emp = empresa(tenant);
  const hoy = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });
  const plate = String(L.matricula || '').replace(/^(\d{4})([A-Z]{3})$/, '$1 $2');
  const p = L.proximo;
  const cab = (t, sub) => `<div class="cab">${img.logo ? `<img src="${img.logo}" alt="">` : `<b style="font-size:16pt;color:#005898">${esc(emp.nombre)}</b>`}<div class="t"><h1>${t}</h1><div>${sub}</div></div></div>`;
  let h = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${fuentes()}
*{box-sizing:border-box}body{margin:0;font-family:Poppins,Arial,sans-serif;color:#1F2732;font-size:10.3pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cab{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #005898;padding-bottom:4mm}.cab img{height:16mm}
.cab .t{text-align:right}.cab .t h1{margin:0;font-size:20pt;color:#005898;font-weight:700;letter-spacing:-.3px}.cab .t div{font-size:8.8pt;color:#6b7480}
.veh{display:flex;align-items:center;gap:7mm;margin:6mm 0 4.5mm;background:#f2f6fa;border-radius:4mm;padding:5mm 6mm}
.plate{background:#fff;border:2px solid #111;border-radius:2mm;font:700 19pt/1 'Courier New',monospace;padding:2.5mm 4mm 2.5mm 9mm;position:relative;letter-spacing:1px;white-space:nowrap;flex:0 0 auto}
.plate:before{content:"E";position:absolute;left:0;top:0;bottom:0;width:6mm;background:#0a3fa8;color:#fff;font:700 7pt/1 Arial;display:flex;align-items:flex-end;justify-content:center;padding-bottom:1.5mm;border-radius:1.5mm 0 0 1.5mm}
.veh .m b{display:block;font-size:14pt;line-height:1.2}.veh .m span{color:#6b7480;font-size:9.5pt}
.veh .km{margin-left:auto;text-align:right;white-space:nowrap}.veh .km b{display:block;font-size:16pt;color:#005898}.veh .km span{font-size:8.3pt;color:#6b7480}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:3.5mm;margin-bottom:4.5mm}
.tile{border:1px solid #dfe3e8;border-radius:3mm;padding:3.2mm 4mm}.tile b{display:block;font-size:16pt;line-height:1.15}.tile span{font-size:8.3pt;color:#6b7480}
.prox{background:#005898;color:#fff;border-radius:4mm;padding:5mm 6mm;margin-bottom:5mm;display:flex;gap:5mm;align-items:center;break-inside:avoid}
.prox .ico{font-size:24pt}.prox h2{margin:0 0 1mm;font-size:12.5pt}.prox p{margin:0;font-size:9.3pt;line-height:1.45}
.prox .f{margin-left:auto;background:#fff;color:#005898;border-radius:3mm;padding:3mm 4mm;text-align:center;min-width:40mm}.prox .f b{display:block;font-size:12.5pt}.prox .f span{font-size:8pt;display:block}
h3{font-size:11.5pt;margin:0 0 3mm;color:#005898}
.est{display:grid;grid-template-columns:1fr 1fr;gap:2.4mm 4mm}
.e{display:flex;align-items:center;gap:3mm;border:1px solid #e6e9ee;border-radius:3mm;padding:2.5mm 3.5mm;break-inside:avoid}
.e .i{font-size:14pt;width:8mm;text-align:center}.e .x{flex:1}.e .x b{display:block;font-size:9.8pt}.e .x span{font-size:8.1pt;color:#6b7480}
.sem{font-size:7.8pt;font-weight:700;border-radius:10mm;padding:1mm 3mm;white-space:nowrap}.ok{background:#e3f4ea;color:#1a7f3c}.av{background:#fff3df;color:#b46a00}.no{background:#fde8e6;color:#c0392b}
.ley{margin-top:3mm;font-size:7.8pt;color:#6b7480}
.salto{break-before:page}
.tl{position:relative;margin:5mm 0 0 4mm;padding-left:9mm}.tl:before{content:"";position:absolute;left:2.6mm;top:2mm;bottom:2mm;width:2px;background:#cfdbe7}
.v{position:relative;margin-bottom:4mm;border:1px solid #dfe3e8;border-radius:3.5mm;padding:3.3mm 4.5mm;break-inside:avoid}
.v:before{content:"";position:absolute;left:-9.1mm;top:4mm;width:4.4mm;height:4.4mm;border-radius:50%;background:#fff;border:3px solid var(--c,#005898)}
.v .h{display:flex;align-items:baseline;gap:3mm}.v .h .d{font-weight:700;font-size:10.8pt}.v .h .k{color:#6b7480;font-size:8.8pt}
.tag{margin-left:auto;font-size:7.8pt;font-weight:700;color:#fff;background:var(--c,#005898);border-radius:10mm;padding:.8mm 3mm;white-space:nowrap}
.v .tit{font-weight:500;margin:1mm 0 2mm;font-size:9.8pt}
.it{display:grid;grid-template-columns:1fr 1fr;gap:1.2mm 5mm}.it div{font-size:8.9pt;display:flex;gap:2mm;align-items:baseline}.it div i{font-style:normal;width:5mm;text-align:center}
.nota{font-size:8.3pt;color:#6b7480;margin-top:2mm}
table.otr{width:100%;border-collapse:collapse;font-size:8.8pt;margin-top:3mm}table.otr td,table.otr th{border-bottom:1px solid #e6e9ee;padding:2mm 1.5mm;text-align:left;vertical-align:top}table.otr th{color:#6b7480;font-weight:500;font-size:8pt}
</style></head><body>`;
  h += cab('Libro de mantenimiento', 'Historial del vehículo en ' + esc(emp.nombre) + ' · ' + hoy);
  h += `<div class="veh"><div class="plate">${esc(plate)}</div><div class="m"><b>${esc(String(L.marca || '').toLowerCase().replace(/(^|[\s-])(\w)/g, (a, x, y) => x + y.toUpperCase()) + ' ' + (L.modelo || ''))}</b><span>${L.desde ? 'Cliente de ' + esc(emp.nombre) + ' desde ' + esc(fMes(L.desde).toLowerCase()) : ''}</span></div>` +
    (L.ultimo && L.ultimo.km ? `<div class="km"><b>${kmF(L.ultimo.km)}</b><span>en la última visita · ${fCorta(L.ultimo.fecha)}</span></div>` : '') + '</div>';
  h += `<div class="tiles"><div class="tile"><b>${L.visitas}</b><span>visitas al taller</span></div><div class="tile"><b>${L.servicios}</b><span>servicios de mantenimiento</span></div>` +
    `<div class="tile"><b>${L.kmAnual ? '≈ ' + L.kmAnual.toLocaleString('de-DE') : '—'}</b><span>km al año de media</span></div><div class="tile"><b>${L.ultServicio ? esc(fMes(L.ultServicio).replace(/^(\w{3})\w*/, '$1')) : '—'}</b><span>último servicio de mantenimiento</span></div></div>`;
  if (p) {
    const extra = p.items.length ? ' Aprovechar para: ' + p.items.map(x => '<b>' + esc(x.toLowerCase()) + '</b>').join(', ') + '.' : '';
    h += `<div class="prox"><div class="ico">🛠️</div><div><h2>Próximo mantenimiento</h2><p>Servicio de mantenimiento: cambio de aceite y filtro, revisión general y de niveles.${extra}</p></div>` +
      `<div class="f"><b>${p.vencido ? 'Ya toca' : esc(fMes(p.fecha))}</b><span>${p.vencido ? 'desde ' + esc(fMes(p.fecha).toLowerCase()) : ''}${p.km ? (p.vencido ? ' · ' : 'o hacia los ') + kmF(p.km) : ''}</span>${L.cita ? '<span>· cita ' + esc(L.cita) + ' ·</span>' : ''}</div></div>`;
  }
  if (L.estado.length) {
    h += '<h3>🔎 Estado de los elementos de mantenimiento</h3><div class="est">' + L.estado.map(e => {
      const s = SEM[e.est]; const lab = e.desgaste && (e.est === 'toca' || e.est === 'pronto') ? 'Revisar' : s[1];
      return `<div class="e"><div class="i">${e.i}</div><div class="x"><b>${esc(e.n)}</b><span>${e.fecha ? fCorta(e.fecha) + (e.km ? ' · ' + kmF(e.km) : '') + (e.txt ? ' · ' + esc(e.txt.length > 42 ? e.txt.slice(0, 40) + '…' : e.txt) : '') : esc(e.txt)}</span></div><span class="sem ${s[0]}">${lab}</span></div>`;
    }).join('') + '</div>';
    h += `<div class="ley">🟢 Al día · 🟠 Toca pronto o conviene revisarlo · 🔴 Recomendado: no consta que se haya hecho en nuestro taller. Indicaciones orientativas según el uso del coche${L.kmAnual ? ' (≈ ' + L.kmAnual.toLocaleString('de-DE') + ' km/año)' : ''} y los intervalos de mantenimiento habituales; siga siempre el plan del fabricante.</div>`;
  }
  // historial de mantenimiento
  if (L.mantenimiento.length) {
    h += '<div class="salto"></div>' + cab('Historial de mantenimiento', esc(plate) + ' · ' + esc([L.marca, L.modelo].filter(Boolean).join(' ')));
    h += '<div class="tl">' + L.mantenimiento.map(v => {
      const col = v.servicio ? '#005898' : '#e08a2e';
      return `<div class="v" style="--c:${col}"><div class="h"><span class="d">${esc(fMedia(v.fecha))}</span><span class="k">${v.km ? kmF(v.km) : ''}${v.ot ? ' · OT ' + esc(v.ot) : ''}</span><span class="tag">${esc(v.etiqueta)}</span></div>` +
        `<div class="tit">${esc(v.titulo)}</div><div class="it">${v.items.map(x => `<div><i>${x.i}</i>${esc(x.t)}</div>`).join('')}</div>` +
        (v.otros.length ? `<div class="nota">También: ${v.otros.map(esc).join(' · ')}</div>` : '') + '</div>';
    }).join('') + '</div>';
  }
  if (L.otras.length) {
    h += `<h3 style="margin-top:6mm">🔧 Otras reparaciones</h3><table class="otr"><tr><th>Fecha</th><th>Km</th><th>Trabajo</th></tr>` +
      L.otras.map(v => `<tr><td style="white-space:nowrap">${fCorta(v.fecha)}</td><td style="white-space:nowrap">${v.km ? kmF(v.km) : ''}</td><td><b>${esc(v.titulo)}</b>${v.trabajos.length ? '<br><span style="color:#6b7480">' + v.trabajos.map(esc).join(' · ') + '</span>' : ''}</td></tr>`).join('') + '</table>';
  }
  h += '<div class="nota" style="margin-top:4mm">Registro elaborado a partir de las órdenes de trabajo de ' + esc(emp.nombre) + '. No incluye trabajos hechos en otros talleres.</div></body></html>';
  return h;
}

// Navegador para los PDF: uno solo para toda la app (antes se abría uno por documento, ~250 MB cada vez),
// como mucho 2 PDF a la vez (el resto espera su turno) y se cierra tras 5 min sin uso para devolver la memoria.
const PDF_A_LA_VEZ = 2, PDF_CIERRE_MS = 5 * 60000;
let navegador = null, enCurso = 0, tCierre = null;
const cola = [];
async function turnoPdf() {
  if (enCurso < PDF_A_LA_VEZ) { enCurso++; return; }
  await new Promise(r => cola.push(r)); // el que termina le pasa su turno
}
function soltarPdf() {
  const sig = cola.shift();
  if (sig) return sig(); // el turno pasa al siguiente sin bajar el contador
  enCurso--;
  if (!enCurso) { clearTimeout(tCierre); tCierre = setTimeout(cerrarNavegador, PDF_CIERRE_MS); tCierre.unref && tCierre.unref(); }
}
async function cerrarNavegador() {
  const b = navegador; navegador = null;
  if (b) { try { (await b).close(); } catch {} }
}
async function lanzar() {
  const exe = process.env.CHROMIUM_PATH || ['/usr/bin/chromium-browser', '/usr/bin/chromium'].find(f => fs.existsSync(f));
  if (!exe) throw new Error('Falta Chromium en el servidor para generar el PDF');
  const puppeteer = (await import('puppeteer-core')).default;
  const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none'] });
  const pb = navegador; // la promesa con la que se guardó (para no borrar otra nueva)
  b.on('disconnected', () => { if (navegador === pb) navegador = null; });
  return b;
}
async function abrirNavegador() {
  clearTimeout(tCierre);
  if (navegador) {
    const p = navegador;
    try { const b = await p; if (b.connected) return b; } catch {}
    if (navegador === p) navegador = null;
    if (navegador) return navegador;
  }
  // la promesa se guarda en el acto: si piden dos PDF a la vez, los dos esperan al mismo navegador
  const p = lanzar();
  navegador = p;
  try { return await p; } catch (e) { if (navegador === p) navegador = null; throw e; }
}

// opts.margen: márgenes propios; opts.pie: texto del pie (empresa(tenant).pie); opts.sinPie: sin el pie de página (la hoja de recepción lleva los datos del taller arriba)
export async function htmlAPdf(html, opts = {}) {
  await turnoPdf();
  let pg = null;
  try {
    const b = await abrirNavegador();
    pg = await b.newPage();
    await pg.setContent(html, { waitUntil: 'load', timeout: 30000 });
    const margin = opts.margen || { top: '12mm', bottom: '15mm', left: '13mm', right: '13mm' };
    const hacer = () => pg.pdf({ format: 'A4', printBackground: true, timeout: 60000, margin, displayHeaderFooter: !opts.sinPie,
      headerTemplate: '<span></span>',
      footerTemplate: opts.footer || ('<div style="font-family:Arial;font-size:7.5pt;color:#8a929c;width:100%;margin:0 13mm;display:flex;justify-content:space-between;border-top:1px solid #dfe3e8;padding-top:2mm"><span>' + String(opts.pie || '').replace(/[&<>"]/g, '') + '</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>') });
    let buf = Buffer.from(await hacer());
    // Documentos con textos legales al pie (molde.js, .hoja/.al-pie): si ocupan varias páginas, los legales van abajo de la última
    const paginas = (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
    if (paginas > 1 && html.includes('class="hoja"')) {
      const util = 297 - parseFloat(margin.top) - parseFloat(margin.bottom);
      const ok = await pg.evaluate((n, util) => {
        const h = document.querySelector('.hoja'), l = h && h.querySelector(':scope > .al-pie');
        if (!l) return false;
        const alto = l.getBoundingClientRect().height + 14;
        h.style.cssText = 'display:block;position:relative;min-height:' + (n * util - 0.6) + 'mm;padding-bottom:' + alto + 'px';
        l.style.cssText += ';position:absolute;left:0;right:0;bottom:0;margin:0';
        return true;
      }, paginas, util).catch(() => false);
      if (ok) {
        const otro = Buffer.from(await hacer());
        // solo si no ha salido una página de más
        if ((otro.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length === paginas) buf = otro;
      }
    }
    return buf;
  } finally {
    if (pg) await pg.close().catch(() => {});
    soltarPdf();
  }
}
// Al parar la app (pruebas, reinicio) se cierra el navegador
export const cerrarNavegadorPdf = cerrarNavegador;

// ---------- Datos y rutas ----------
const normMat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');   // como en Clientes: «1234.ABC» = 1234ABC (05/12/2026)
export async function guardarHistorial(tenantId, filas) {
  const por = new Map();
  for (const f of filas) { const m = normMat(f.Matricula); if (!/^[A-Z0-9]{4,10}$/.test(m)) continue; if (!por.has(m)) por.set(m, []); por.get(m).push(f); }
  for (const [m, ls] of por) {
    const l0 = ls[ls.length - 1];
    const lineas = ls.map(f => ({ Fecha: f.Fecha, NumAlbaran: f.NumAlbaran, KM: f.KM, NumOT: f.NumOT, Averia: f.Averia, TipoArticulo: f.TipoArticulo, Codigo: f.Codigo, Descripcion: f.Descripcion, Unidades: f.Unidades }));
    await q(`INSERT INTO vehiculo_historial(tenant_id,matricula,marca,modelo,lineas,actualizado) VALUES ($1,$2,$3,$4,$5,now())
      ON CONFLICT (tenant_id, matricula) DO UPDATE SET marca=EXCLUDED.marca, modelo=EXCLUDED.modelo, lineas=EXCLUDED.lineas, actualizado=now()`, [tenantId, m, l0.Marca || '', l0.Modelo || '', JSON.stringify(lineas)]);
  }
  return { ok: true, vehiculos: por.size, lineas: filas.length };
}

// ---------- Supervisión de mantenimientos: próxima revisión de todos los vehículos ----------
// Revisión = línea de servicio del albarán («SERV DE INSPECCION/MANTENIMIENTO 15000KM/12M», «…/24M», «SERV CAMBIO ACEITE/REV NIVELES»…)
// o trabajo 031/032/033 de GemiCar (lTrabajosOT, fila «T031»…). Toca a los 12 meses o 15.000 km (lo que llegue antes);
// si la línea dice 24M, a los 24 meses; si dice otros km (30000KM), esos km. Los km/año, por los km de las visitas.
const RE_REV = /SERV(ICIO)?\.?\s*(DE\s*)?(INSPEC|MANTEN)|\bMANTENIMIENTO\b|CAMBIO\s*(DE\s*)?ACEITE|REV(ISION)?\.?\s*(DE\s*)?NIVELES|REVISION GENERAL|\(TRABAJO 03[123]\)/;
const NO_REV = /AIRE ACOND|\bA\/C\b|CLIMA|BATERIA|\bDPF\b|\bFAP\b|INYECT|CAJA|CAMBIO AUTOM|DSG|ATF|DIFERENC|HIBRID|HYBRID/;
export const esRevision = l => /^T03[123]$/i.test(String(l.Codigo || '').trim()) || (RE_REV.test(norm(l.Descripcion)) && !NO_REV.test(norm(l.Descripcion)));
const sumaMeses = (iso, m) => { const d = new Date(ms(iso)); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10); };
export function proximaRevision(lineas, { hoy = new Date() } = {}) {
  const visitas = new Map();
  for (const l of lineas) {
    if (!/^\d{4}-\d\d-\d\d/.test(l.Fecha || '')) continue;
    const k = l.Fecha + '|' + l.NumAlbaran;
    if (!visitas.has(k)) visitas.set(k, { fecha: l.Fecha.slice(0, 10), km: Number(l.KM) > 100 ? Number(l.KM) : null, ot: Number(l.NumOT) ? String(l.NumOT) : '', rev: [] });
    if (esRevision(l)) visitas.get(k).rev.push(String(l.Descripcion || '').trim());
  }
  const vs = [...visitas.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const revs = vs.filter(v => v.rev.length);
  if (!revs.length) return null;
  const u = revs[revs.length - 1], txt = norm(u.rev.join(' '));
  const meses = /\b24\s*M(ESES)?\b/.test(txt) ? 24 : 12;
  const mKm = txt.match(/\b(\d{1,3})[.\s]?000\s*KM/);
  const plazoKm = mKm && +mKm[1] >= 5 && +mKm[1] <= 60 ? +mKm[1] * 1000 : 15000;
  // km al año: entre la primera y la última visita con km (como en el libro de mantenimiento)
  const conKm = vs.filter(v => v.km); let kmAnual = null;
  if (conKm.length >= 2) {
    const a = conKm[0], b = conKm[conKm.length - 1], anos = (ms(b.fecha) - ms(a.fecha)) / (365.25 * 864e5);
    if (anos >= 0.5 && b.km > a.km) kmAnual = Math.min(60000, Math.max(3000, Math.round((b.km - a.km) / anos / 500) * 500));
  }
  const porTiempo = sumaMeses(u.fecha, meses);
  // por km: cuándo hará los km del plazo al ritmo de uso; si una visita posterior ya los pasa, esa fecha
  let porKm = null;
  if (u.km && kmAnual) porKm = new Date(ms(u.fecha) + plazoKm / kmAnual * 365.25 * 864e5).toISOString().slice(0, 10);
  const pasada = u.km ? vs.find(v => v.fecha > u.fecha && v.km && v.km - u.km >= plazoKm) : null;
  if (pasada && (!porKm || pasada.fecha < porKm)) porKm = pasada.fecha;
  const prevista = porKm && porKm < porTiempo ? porKm : porTiempo;
  const ult = vs[vs.length - 1], hoyMs = hoy.getTime();
  const kmHoy = ult.km && kmAnual ? Math.round(ult.km + kmAnual * Math.max(0, (hoyMs - ms(ult.fecha)) / (365.25 * 864e5))) : (ult.km || null);
  return { ultima: { fecha: u.fecha, km: u.km, ot: u.ot, texto: (u.rev.find(x => !/\(TRABAJO 03/.test(x)) || u.rev[0]).slice(0, 120) }, plazoMeses: meses, plazoKm, kmAnual, kmHoy,
    porTiempo, porKm, prevista, motivo: prevista === porTiempo ? 'tiempo' : 'km', dias: Math.round((ms(prevista) - hoyMs) / 864e5), ultimaVisita: ult.fecha };
}
export async function guardarRevisiones(tenantId, filas) {
  const por = new Map();
  for (const f of filas) {
    const m = normMat(f.Matricula); if (!/^[A-Z0-9]{4,10}$/.test(m)) continue;
    if (!por.has(m)) por.set(m, { matricula: m, marca: '', modelo: '', lineas: [] });
    const v = por.get(m); if (f.Marca) v.marca = f.Marca; if (f.Modelo) v.modelo = f.Modelo;
    v.lineas.push({ Fecha: f.Fecha, NumAlbaran: f.NumAlbaran, KM: f.KM, NumOT: f.NumOT, Codigo: f.Codigo, Descripcion: f.Descripcion });
  }
  // un envío incompleto no borra lo que hay
  if (por.size < 50) return { ok: false, error: 'Envío con muy pocos vehículos (' + por.size + '): no se guarda' };
  const t0 = new Date();
  await q(`INSERT INTO vehiculo_revisiones(tenant_id, matricula, marca, modelo, lineas, actualizado)
    SELECT $1, x.matricula, x.marca, x.modelo, x.lineas, $3 FROM jsonb_to_recordset($2::jsonb) AS x(matricula text, marca text, modelo text, lineas jsonb)
    ON CONFLICT (tenant_id, matricula) DO UPDATE SET marca=EXCLUDED.marca, modelo=EXCLUDED.modelo, lineas=EXCLUDED.lineas, actualizado=EXCLUDED.actualizado`, [tenantId, JSON.stringify([...por.values()]), t0]);
  const b = await q('DELETE FROM vehiculo_revisiones WHERE tenant_id=$1 AND actualizado < $2', [tenantId, t0]);
  return { ok: true, vehiculos: por.size, lineas: filas.length, quitados: b.rowCount };
}
// Vehículos cuya revisión vence en los próximos `dias` días o venció hace como mucho `vencidos` días
export async function proximasRevisiones(tenantId, { dias = 21, vencidos = 120, hoy = new Date() } = {}) {
  const rs = await all('SELECT matricula, marca, modelo, lineas, actualizado FROM vehiculo_revisiones WHERE tenant_id=$1', [tenantId]);
  const out = [];
  for (const r of rs) {
    const p = proximaRevision(r.lineas || [], { hoy });
    if (!p || p.dias > dias || p.dias < -vencidos) continue;
    out.push(Object.assign({ matricula: r.matricula, marca: r.marca, modelo: r.modelo, vehiculo: [r.marca, r.modelo].filter(Boolean).join(' ') }, p));
  }
  out.sort((a, b) => a.dias - b.dias || a.matricula.localeCompare(b.matricula));
  const ult = rs.reduce((m, r) => (!m || r.actualizado > m ? r.actualizado : m), null);
  return { vehiculos: rs.length, actualizado: ult, lista: out };
}

async function libroDeOT(tenant, otId) {
  const ots = await dataset(tenant.id, 'ots_abiertas');
  const o = ((ots && ots.filas) || []).find(x => String(x.idOT) === String(otId));
  if (!o) return { error: 'Esa OT ya no está abierta', code: 404 };
  const mat = normMat(o.Matricula);
  // historial: de las tablas propias (OT importadas de GemiCar + OT de la app); si no hay, de las copias de GemiCar (01/12/2026)
  const H = await historialDe(tenant, mat);
  const ent = String(o.FechaEntrada || '');
  const cita = ent && Date.parse(ent.replace(' ', 'T')) > Date.now() ? new Date(Date.parse(ent.replace(' ', 'T'))).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : null;
  // combustible y primera matriculación: ficha del vehículo de la app o, si no está, la de GemiCar (ots_vehiculos)
  const vehs = await dataset(tenant.id, 'ots_vehiculos');
  const fv = ((vehs && vehs.filas) || []).find(f => normMat(f.Matricula || f.MATRICULA) === mat) || {};
  const campo = re => { const k = Object.keys(fv).find(x => re.test(x)); return k ? String(fv[k] || '').trim() : ''; };
  const v = H.v;
  const L = construirLibro(H.lineas, { intervalos: ((tenant.config || {}).mantenimiento || {}).intervalos || {}, cita, matricula: mat, marca: H.marca || o.Marca || '', modelo: H.modelo || o.Modelo || '',
    combustible: (v && v.combustible) || campo(/combustible/i),
    primeraMatric: v && v.fecha_matriculacion ? new Date(v.fecha_matriculacion).toISOString().slice(0, 10) : campo(/primeramatric|fechamatric/i).replace(/^(\d{2})\/(\d{2})\/(\d{4}).*/, '$3-$2-$1') });
  return { o, L, actualizado: H.actualizado };
}

// Historial de un coche (01/12/2026). Antes el libro de la OT leía solo vehiculo_historial, que OFICINA2 rellenaba con los coches
// que tenían OT abierta en GemiCar: con GemiCar apagado, los coches nuevos se quedaban sin historial. Ahora se mira, por este orden:
// 1) tablas propias (OT importadas de GemiCar y OT de la app), 2) vehiculo_historial, 3) vehiculo_revisiones; y se usa la que tenga más visitas.
const nVisitas = ls => new Set(ls.map(l => String(l.Fecha || '').slice(0, 10) + '|' + l.NumAlbaran)).size;
export async function historialDe(tenant, mat) {
  let v = await one('SELECT v.*, m.nombre AS marca FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.matricula=$2 AND v.baja_en IS NULL ORDER BY (v.fusionado_en IS NULL) DESC LIMIT 1', [tenant.id, mat]);
  while (v && v.fusionado_en) v = await one('SELECT v.*, m.nombre AS marca FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.id=$1 AND v.tenant_id=$2', [v.fusionado_en, tenant.id]);
  const fuentes = [];
  if (v) {
    // visitas ya hechas (no las citas futuras ni las anuladas); una «visita» por OT
    const filas = await all(`SELECT o.id, o.numero, o.km, to_char(o.entrada AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS fecha, o.averia,
        l.tipo, l.referencia, l.descripcion, l.unidades, NULL::text AS tcod
      FROM ots o JOIN ot_lineas l ON l.ot_id=o.id AND l.baja_en IS NULL
      WHERE o.tenant_id=$1 AND o.vehiculo_id=$2 AND o.estado <> 'anulada' AND o.entrada IS NOT NULL AND o.entrada <= now()
      UNION ALL
      SELECT o.id, o.numero, o.km, to_char(o.entrada AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD'), o.averia, 'mano_obra', '', t.descripcion, 1, t.codigo
      FROM ots o JOIN ot_trabajos t ON t.ot_id=o.id AND t.estado <> 'anulado'
      WHERE o.tenant_id=$1 AND o.vehiculo_id=$2 AND o.estado <> 'anulada' AND o.entrada IS NOT NULL AND o.entrada <= now()`, [tenant.id, v.id]);
    fuentes.push({ lineas: filas.map(f => ({ Fecha: f.fecha, NumAlbaran: 'ot' + f.id, KM: f.km, NumOT: f.numero, Averia: f.averia || '',
      TipoArticulo: f.tipo === 'mano_obra' ? 'MO' : '', Codigo: f.tcod ? 'T' + String(f.tcod).padStart(3, '0') : (f.referencia || ''), Descripcion: f.descripcion || '', Unidades: Number(f.unidades) || 0 })),
      marca: v.marca || '', modelo: v.modelo || '', actualizado: new Date().toISOString() });
  }
  for (const tabla of ['vehiculo_historial', 'vehiculo_revisiones']) {
    const h = await one(`SELECT marca, modelo, lineas, actualizado FROM ${tabla} WHERE tenant_id=$1 AND matricula=$2`, [tenant.id, mat]);
    if (h && Array.isArray(h.lineas) && h.lineas.length) fuentes.push({ lineas: h.lineas, marca: h.marca || '', modelo: h.modelo || '', actualizado: h.actualizado });
  }
  let mejor = { lineas: [], marca: '', modelo: '', actualizado: null };
  for (const f of fuentes) if (nVisitas(f.lineas) > nVisitas(mejor.lineas)) mejor = f;
  return { v, lineas: mejor.lineas, marca: (v && v.marca) || mejor.marca, modelo: (v && v.modelo) || mejor.modelo, actualizado: mejor.actualizado };
}

// ---------- Reyman Connect: libro de mantenimiento de los coches del cliente (solo lectura, sin precios) ----------
// Sale de las tablas propias (OT, trabajos y líneas que importa GemiCar). Si el coche no tiene OT importadas, del historial de revisiones.
// Lo pide solo n8n («Área clientes · Mi taller») con las matrículas del cliente que ya ha comprobado por su enlace o clave del móvil.
const MAX_LIBROS = 20;
export async function libroDeMatricula(tenant, matricula, { hoy = new Date() } = {}) {
  const mat = normMat(matricula);
  if (!/^[A-Z0-9]{4,10}$/.test(mat)) return null;
  const { v, lineas, marca, modelo } = await historialDe(tenant, mat);
  if (!v && !lineas.length) return null;
  const L = construirLibro(lineas, { hoy, intervalos: ((tenant.config || {}).mantenimiento || {}).intervalos || {}, matricula: mat, marca, modelo,
    combustible: v ? v.combustible || '' : '', primeraMatric: v && v.fecha_matriculacion ? new Date(v.fecha_matriculacion).toISOString().slice(0, 10) : '' });
  // para el cliente: sin números de OT internos
  return Object.assign(L, {
    mantenimiento: L.mantenimiento.map(({ ot, ...x }) => x),
    otras: L.otras.map(({ ot, ...x }) => x),
    revision: (() => { const p = lineas.length ? proximaRevision(lineas, { hoy }) : null; if (p) delete p.ultima.ot; return p; })()
  });
}

export function registrarMantenimiento(app) {
  // n8n → Reyman Connect: libro de mantenimiento de varias matrículas (?mats=1234ABC,5678DEF)
  app.get('/api/ingest/libro-connect', { preHandler: requiereApiKey }, async (req, reply) => {
    const mats = [...new Set(String((req.query || {}).mats || '').split(',').map(normMat).filter(m => /^[A-Z0-9]{4,10}$/.test(m)))];
    if (!mats.length) return reply.code(400).send({ ok: false, error: 'Faltan las matrículas' });
    if (mats.length > MAX_LIBROS) return reply.code(400).send({ ok: false, error: 'Como mucho ' + MAX_LIBROS + ' matrículas' });
    const libros = {};
    for (const m of mats) { try { const L = await libroDeMatricula(req.tenant, m); if (L) libros[m] = L; } catch (e) { req.log.error(e, 'libro connect ' + m); } }
    return { ok: true, libros };
  });
  const pre = { preHandler: requiere('taller.docs_enviar') };
  const rango = qy => ({ dias: Math.min(120, Math.max(0, Number(qy.dias) || 21)), vencidos: Math.min(730, Math.max(0, qy.vencidos == null ? 120 : Number(qy.vencidos) || 0)) });
  // n8n (supervisión de mantenimientos): los que vencen en ~21 días o ya han vencido. Cliente y móvil los pone n8n (vehiculos_clientes.csv).
  app.get('/api/ingest/mantenimientos', { preHandler: requiereApiKey }, async req => ({ ok: true, ...await proximasRevisiones(req.tenant.id, rango(req.query || {})) }));
  // Pantalla Taller → «🛠️ Revisiones»: próximos mantenimientos
  app.get('/api/taller/mantenimientos', pre, async req => ({ ok: true, ...await proximasRevisiones(req.tenant.id, rango(req.query || {})) }));
  app.get('/api/taller/:ot/mantenimiento', pre, async (req, reply) => {
    const r = await libroDeOT(req.tenant, req.params.ot);
    if (r.error) return reply.code(r.code).send({ ok: false, error: r.error });
    return { ok: true, libro: r.L, actualizado: r.actualizado, email: '' };
  });
  async function generar(req, reply) {
    const r = await libroDeOT(req.tenant, req.params.ot);
    if (r.error) { reply.code(r.code).send({ ok: false, error: r.error }); return null; }
    if (!r.L.visitas) { reply.code(404).send({ ok: false, error: 'Este coche no tiene historial en el taller' }); return null; }
    let pdf;
    try { pdf = await htmlAPdf(htmlLibro(r.L, req.tenant, { logo: await archivoDataUrl(req.tenant, 'logo') }), { pie: empresa(req.tenant).pie }); } catch (e) { req.log.error(e, 'libro pdf'); reply.code(500).send({ ok: false, error: e.message }); return null; }
    const fila = await one('INSERT INTO libros_mantenimiento(tenant_id,matricula,ot_id,datos,creado_por) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.tenant.id, r.L.matricula, String(req.params.ot), JSON.stringify(r.L), req.user.id]);
    return { r, pdf, id: fila.id, nombre: 'Libro de mantenimiento ' + r.L.matricula + '.pdf' };
  }
  app.get('/api/taller/:ot/mantenimiento/pdf', pre, async (req, reply) => {
    const g = await generar(req, reply); if (!g) return;
    return reply.type('application/pdf').header('Cache-Control', 'no-store').header('Content-Disposition', (req.query.descargar ? 'attachment' : 'inline') + '; filename="' + g.nombre + '"').send(g.pdf);
  });
  // 04/12/2026: por WhatsApp. El libro queda con un enlace público imposible de adivinar (token en datos) y se abre
  // WhatsApp en el móvil con el texto y el enlace, como las fotos.
  app.post('/api/taller/:ot/mantenimiento/whatsapp', pre, async (req, reply) => {
    const { normTel, recordarTel } = await import('./telefonos.js');
    const tel = normTel((req.body || {}).telefono);
    if (!tel) return reply.code(400).send({ ok: false, error: 'Ese teléfono no es válido' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const g = await generar(req, reply); if (!g) return;
    const token = (await import('node:crypto')).randomBytes(18).toString('base64url');
    await q("UPDATE libros_mantenimiento SET datos = datos || jsonb_build_object('token', $1::text), enviado=$2 WHERE id=$3", [token, 'whatsapp +' + tel, g.id]);
    const { config } = await import('../../config.js');
    const enlace = config.urlPublica + '/lm/' + token;
    const veh = [g.r.L.marca, g.r.L.modelo].filter(Boolean).join(' ');
    const texto = 'Hola, te enviamos el libro de mantenimiento de tu ' + (veh || 'vehículo') + ' (' + g.r.L.matricula + '): el historial de lo que te hemos hecho y lo que le toca próximamente.\n' + enlace + '\n' + empresa(req.tenant).nombre;
    const o = ((((await dataset(req.tenant.id, 'ots_abiertas')) || {}).filas) || []).find(x => String(x.idOT) === String(req.params.ot));
    if (o) await recordarTel(req.tenant.id, o, tel, req.user.id).catch(() => {});
    await auditar(req.tenant.id, req.user.id, 'libro_mantenimiento_enviado', { mat: g.r.L.matricula, canal: 'whatsapp' });
    return { ok: true, enlace, telefono: tel, texto, whatsapp: 'https://wa.me/' + tel + '?text=' + encodeURIComponent(texto) };
  });
  app.get('/lm/:token', async (req, reply) => {
    const tk = String(req.params.token || '');
    const f = /^[\w-]{20,40}$/.test(tk) ? await one("SELECT * FROM libros_mantenimiento WHERE datos->>'token'=$1 AND created_at > now() - interval '2 years'", [tk]) : null;
    if (!f) return reply.code(404).type('text/html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:20px">Este enlace ya no está disponible.</p>');
    const t = await one('SELECT * FROM tenants WHERE id=$1', [f.tenant_id]);
    const pdf = await htmlAPdf(htmlLibro(f.datos, t, { logo: await archivoDataUrl(t, 'logo') }), { pie: empresa(t).pie });
    return reply.type('application/pdf').header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex').header('Content-Disposition', 'inline; filename="Libro de mantenimiento ' + String(f.matricula || '').replace(/[^\w]/g, '') + '.pdf"').send(pdf);
  });
  app.get('/api/taller/:ot/mantenimiento/contactos', pre, async (req, reply) => {
    const o = ((((await dataset(req.tenant.id, 'ots_abiertas')) || {}).filas) || []).find(x => String(x.idOT) === String(req.params.ot));
    if (!o) return { ok: true, telefonos: [], emails: [] };
    const { telefonosDe, emailsDe } = await import('./telefonos.js');
    return { ok: true, telefonos: await telefonosDe(req.tenant.id, o).catch(() => []), emails: await emailsDe(req.tenant.id, o).catch(() => []) };
  });
  app.post('/api/taller/:ot/mantenimiento/correo', pre, async (req, reply) => {
    const email = String((req.body || {}).email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply.code(400).send({ ok: false, error: 'Pon el correo del cliente' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const g = await generar(req, reply); if (!g) return;
    const veh = [g.r.L.marca, g.r.L.modelo].filter(Boolean).join(' ');
    const texto = 'Hola,\n\nLe enviamos el libro de mantenimiento de su ' + (veh || 'vehículo') + ' (' + g.r.L.matricula + '): el historial de revisiones y trabajos hechos en nuestro taller y lo que le toca próximamente.\n\nQuedamos a su disposición para cualquier duda.\n' + empresa(req.tenant).firmaTexto;
    const e = await enviarCorreo(req.tenant, { para: email, asunto: 'Libro de mantenimiento de su vehículo ' + g.r.L.matricula, texto, remitente: empresa(req.tenant).nombre, adjuntos: [{ nombre: g.nombre, tipo: 'application/pdf', datos: g.pdf }] });
    if (!e.ok) return reply.code(502).send({ ok: false, error: e.error || 'No se pudo enviar el correo' });
    await q('UPDATE libros_mantenimiento SET enviado=$1 WHERE id=$2', ['correo ' + email, g.id]);
    await auditar(req.tenant.id, req.user.id, 'libro_mantenimiento_enviado', { mat: g.r.L.matricula, canal: 'correo' });
    return { ok: true, msg: 'Enviado por correo a ' + email };
  });
}
