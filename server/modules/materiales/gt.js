// PDF importable en GemiCar (formato de valoración GT Estimate de GT Motive), 18/11/2026.
// Traducción a Node del generador probado en octubre de 2026 (GENERADOR_gt_pdf_gemicar.py, con pikepdf): toma la valoración
// GT original (plantilla, Audi A6 nº 2023110000004) y solo cambia los datos dentro del flujo de la página, con las mismas
// fuentes y el mismo orden. GemiCar lee el PDF a nivel de bytes: textos en WinAnsi con «€» como byte 0x80, sin escapes octales.
// Reglas (gemicar.md): descripciones en MAYÚSCULAS sin acentos y en una línea; sin pintura; mano de obra T1 (entra como MC);
// a PVP, sin descuentos. Modos: completo (piezas + mano de obra) o solo piezas.
// La plantilla va en server/assets/gt/plantilla_gt.pdf (no se publica: es una valoración real).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../assets/gt');
export const RUTA_PLANTILLA = path.join(DIR, 'plantilla_gt.pdf');
export const hayPlantilla = () => fs.existsSync(RUTA_PLANTILLA);

const ORIG = { num: '2023110000004', alta: '22/11/2023 8:38:02', calc: '22/11/2023 8:54:50',
  modelo: 'AUDI A6/S6 \\(4G\\) 4P/AVANT \\(14-18\\)', mat: '0011JGJ', vin: 'WAUZZZ4G7GN030907',
  cum: 'AU02503', km: '284.145', cambio: 'AUTOMATICO 7 VELOCIDADES DSG 4X4 - G1D',
  motor: 'TURBO-DIESEL 2967CC 200KW \\(272\\) - CRTD', tarifa: '01/11/2023' };

// Los flujos se manejan como cadenas «binarias» (un carácter = un byte, latin1)
const deBytes = b => Buffer.from(b).toString('latin1');
const aBytes = s => Buffer.from(s, 'latin1');
// Texto → bytes WinAnsi (cp1252): solo hace falta el «€»; el resto ya va en mayúsculas sin acentos
const cp = s => String(s).replace(/€/g, '\x80').replace(/[^\x00-\xff]/g, '?');
const enc = s => cp(String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'));
export const asciiUp = s => String(s || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean).join(' ');
const unesc = s => s.replace(/\\(.)/g, '$1');
const f3 = n => Number(n).toFixed(3);
function fmt(v, sym = false) {
  const [e, d] = Math.abs(v).toFixed(2).split('.');
  const s = (v < 0 ? '-' : '') + e.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d;
  return sym ? s + ' €' : s;
}
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
// Texto → cadena hex Identity-H con los GID de Microsoft Sans Serif
function hexcid(s) {
  const esp = { 'º': 0x9E, 'ó': 0x79, 'á': 0x69, 'í': 0x74, 'ñ': 0x78, 'Ñ': 0x66 };
  return '<' + [...s].map(c => (esp[c] != null ? esp[c] : c.charCodeAt(0) - 29).toString(16).padStart(4, '0')).join('') + '>';
}
const reemplazarTodo = (s, a, b) => s.split(a).join(b);
const rindex = (s, sub, fin) => { const i = s.lastIndexOf(sub, fin - sub.length); if (i < 0) throw new Error('Plantilla GT: no encuentro ' + sub); return i; };
const index = (s, sub, desde = 0) => { const i = s.indexOf(sub, desde); if (i < 0) throw new Error('Plantilla GT: no encuentro ' + sub); return i; };
// Inicio de la línea «q … re W n» que precede al marcador
const blockStart = (st, marca) => rindex(st, '\r\nq ', index(st, marca)) + 2;
const blockEnd = (st, ini) => index(st, 'Q\r\n', index(st, 'ET', ini)) + 3;

function shift(seg, dy) {
  seg = seg.replace(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re/g, (m, x, y, w, h) => `${x} ${f3(parseFloat(y) + dy)} ${w} ${h} re`);
  return seg.replace(/([\d.]+) ([\d.]+) Td/g, (m, x, y) => `${x} ${f3(parseFloat(y) + dy)} Td`);
}
const dropImages = seg => seg.replace(/q [\d. ]+re W n [\d. ]+cm \/Im\d+ Do Q\r\n/g, '');
const TXT = /([\d.]+) ([\d.]+) Td ((?:2 Tr [\d.]+ w [\d. ]+ RG )?)\(((?:\\.|[^\\)])*)\) Tj/g;

export async function generarGT(d, plantilla = null) {
  const bytes = plantilla || fs.readFileSync(RUTA_PLANTILLA);
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = pdf.context;
  const pags = pdf.getPages();
  const fuente = (pg, n) => { const f = pg.node.Resources().lookupMaybe(PDFName.of('Font'), PDFDict); return f ? f.lookupMaybe(PDFName.of(n), PDFDict) : null; };
  const F4 = fuente(pags[0], 'F4');
  if (!F4) throw new Error('Plantilla GT: falta la fuente F4');
  const W4 = F4.lookup(PDFName.of('Widths'), PDFArray).asArray().map(x => ctx.lookup(x).asNumber());
  const width = (s, size) => { let t = 0; for (const c of cp(s)) t += W4[c.charCodeAt(0)] || 0; return t * size / 1000; };
  // Fuentes WinAnsi sin incrustar (el subconjunto original no tiene todas las letras)
  for (const pg of pags) for (const n of ['F4', 'F6', 'F48']) {
    const f = fuente(pg, n); if (!f) continue;
    const fd = f.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
    if (fd && fd.has(PDFName.of('FontFile2'))) fd.delete(PDFName.of('FontFile2'));
  }
  const leer = pg => {
    const c = pg.node.Contents();
    const uno = s => s instanceof PDFRawStream ? deBytes(decodePDFRawStream(s).decode()) : deBytes(s.getContents());
    if (c instanceof PDFArray) return c.asArray().map(r => uno(ctx.lookup(r))).join('');
    return uno(c);
  };
  const s1 = leer(pags[0]), s2 = leer(pags[1]);

  function setTexts(seg, items) {
    let out = '', pos = 0, k = 0;
    for (const m of seg.matchAll(TXT)) {
      if (k >= items.length) break;
      const antes = seg.slice(0, m.index);
      const tf = [...antes.matchAll(/\/F\d+ ([\d.]+) Tf/g)];
      const size = tf.length ? parseFloat(tf[tf.length - 1][1]) : 7.999;
      const [txt, der] = items[k++];
      let x = parseFloat(m[1]);
      if (der) x = x + width(unesc(m[4]), size) - width(txt, size);
      out += seg.slice(pos, m.index) + `${f3(x)} ${m[2]} Td ${m[3]}(${enc(txt)}) Tj`;
      pos = m.index + m[0].length;
    }
    return out + seg.slice(pos);
  }

  const piezas = d.piezas || [], mo = (d.mano_obra || []).filter(m => m.horas);
  // ---------- trozos de la página 1 ----------
  const iMo = blockStart(s1, '(Mano de obra)'), iPz = blockStart(s1, '(Piezas)');
  const iFoot = blockStart(s1, hexcid('GtEstimate Web - 4.61 | Nº Valoración : ' + ORIG.num));
  const pre = s1.slice(0, iMo), moSec = s1.slice(iMo, iPz), pzSec = s1.slice(iPz, iFoot), tail = s1.slice(iFoot);
  const moHead = dropImages(moSec.slice(0, blockStart(moSec, '(T2)')));
  const pzHead = pzSec.slice(0, blockStart(pzSec, '(4G0199381LG)'));
  const k = index(moSec, '(19621901EM)');
  const r0 = rindex(moSec, '\r\nq ', rindex(moSec, '(T1)', k)) + 2;
  const r1 = index(moSec, '\r\nq ', index(moSec, '(38,49)')) + 2;
  const moRow = dropImages(moSec.slice(r0, r1));
  const pzRow = pzSec.slice(blockStart(pzSec, '(4G0199381LG)'), blockStart(pzSec, '(4G0199381LH)'));

  const Y_PZ_ROW0 = 501.171, PZ_STEP = 10.044, Y_MO_TITLE0 = 408.579, Y_MO_ROW_T = 296.907;
  let pzOut = pzHead, y = Y_PZ_ROW0;
  for (const p of piezas) {
    const tot = r2(p.uds * p.precio);
    pzOut += setTexts(shift(pzRow, y - Y_PZ_ROW0), [[p.ref, false], [asciiUp(p.desc), false], [fmt(p.uds) + '   ', true], [fmt(p.precio), true], [fmt(tot), true]]);
    y -= PZ_STEP;
  }
  const titleY = (y + PZ_STEP) - 22.248;
  let cur = shift(moHead, titleY - Y_MO_TITLE0);
  y = titleY - 15.624 - 9.864;
  const extra = [];
  mo.forEach((m, i) => {
    const cod = m.cod || 'MO' + String(i + 1).padStart(3, '0');
    if (y < 60) { extra.push(cur); cur = shift(moHead, 760 - Y_MO_TITLE0); y = 760 - 15.624 - 9.864; }
    const tot = r2(m.horas * m.precio);
    cur += setTexts(shift(moRow, y - Y_MO_ROW_T), [[d.cod_en_tipo ? cod : (m.tipo || 'T1'), false], [cod, false], [asciiUp(m.desc), false],
      [fmt(m.horas) + ' h', true], [fmt(m.precio), true], [fmt(tot), true]]);
    y -= 10.512;
  });
  extra.push(cur);
  const nPags = extra.length + 1;

  function headerTail(seg, pagina) {
    for (const [a, b] of [['num', 'num'], ['alta', 'fecha_alta'], ['calc', 'fecha_calc'], ['modelo', 'modelo'], ['mat', 'matricula'], ['vin', 'vin'], ['cum', 'cum']])
      seg = reemplazarTodo(seg, '(' + ORIG[a] + ')', '(' + enc(d[b] || '') + ')');
    seg = reemplazarTodo(seg, hexcid('GtEstimate Web - 4.61 | Nº Valoración : ' + ORIG.num), hexcid('GtEstimate Web - 4.61 | Nº Valoración : ' + d.num));
    seg = seg.replace(/<00330069004a004c0051004400030014>|<00330069004a004c0051004400030015>/g, hexcid('Página ' + pagina));
    return reemplazarTodo(seg, '(de  2)', '(de  ' + nPags + ')');
  }
  let pre2 = pre;
  for (const [a, b] of [['mat', 'matricula'], ['km', 'km'], ['cambio', 'cambio'], ['motor', 'motor']]) pre2 = reemplazarTodo(pre2, '(' + ORIG[a] + ')', '(' + enc(d[b] || '') + ')');
  pre2 = reemplazarTodo(pre2, hexcid('Nº SERIE 2016030907'), hexcid('Nº SERIE ' + (d.num_serie || '')));

  // ---------- página de resumen (sin pintura) ----------
  function sinPintura(s) {
    s = s.slice(0, blockStart(s, '(Pintura)')) + s.slice(blockStart(s, '(NOTAS)'));
    for (const [marca, n] of [['(Total pintura)', 2], ['(Pieza prepintada)', 1], ['(Material pintado de bajos)', 2]]) {
      const a = blockStart(s, marca); let e = a;
      for (let i = 0; i < n; i++) e = blockEnd(s, e);
      s = s.slice(0, a) + s.slice(e);
    }
    return s;
  }
  function resumen(s) {
    const tp = r2(piezas.reduce((t, p) => t + r2(p.uds * p.precio), 0));
    const hrs = r2(mo.reduce((t, m) => t + m.horas, 0)), tmo = r2(mo.reduce((t, m) => t + r2(m.horas * m.precio), 0));
    const base = r2(tp + tmo), iva = r2(base * 0.21), tot = r2(base + iva);
    const E = v => fmt(v, true);
    const vals = new Map([
      ['Total piezas|206.269', E(tp)], ['SubTotal|206.269', E(base)], ['Total mano de obra|206.269', E(tmo)],
      ['Base del impuesto|393.325', E(base)], ['IVA \\(21%\\)|393.325', E(iva)], ['Total sin franquicia|393.325', E(tot)], ['Total|393.325', E(tot)],
      ['Fecha tarifa|21.733', d.fecha_tarifa || ''], ['Subtotal|21.733', E(tp)], ['Total  sin descuentos|21.733', E(tp)], ['Total|21.733', E(tp)],
      ['Subtotal Horas MO|208.501', E(tmo)], ['Total  sin descuentos \\(5,30 h\\)|208.501', E(tmo)], ['Total|208.501', E(tmo)]
    ]);
    const pat = /\/F(\d+) ([\d.]+) Tf ([^\r]*?)([\d.]+) ([\d.]+) Td ((?:2 Tr [\d.]+ w [\d. ]+ RG )?)\(((?:\\.|[^\\)])*)\) Tj/dg;
    let out = '', pos = 0, prev = null;
    for (const m of s.matchAll(pat)) {
      const txt = m[7], x = parseFloat(m[4]), size = parseFloat(m[2]);
      let nuevo = null;
      if (prev != null && vals.has(prev)) { const v = vals.get(prev); nuevo = [v, x + width(unesc(txt), size) - width(v, size)]; }
      if (txt === 'Total  sin descuentos \\(5,30 h\\)') nuevo = ['Total  sin descuentos (' + fmt(hrs) + ' h)', x];
      if (nuevo) { out += s.slice(pos, m.indices[4][0]) + `${f3(nuevo[1])} ${m[5]} Td ${m[6]}(${enc(nuevo[0])}) Tj`; pos = m.index + m[0].length; }
      prev = txt + '|' + (Math.round(x * 1000) / 1000).toFixed(3);
    }
    return out + s.slice(pos);
  }

  const flujos = [pre2 + extra[0] + pzOut + headerTail(tail, 1)];
  extra.slice(1).forEach((seg, i) => flujos.push('\r\nq 14.173 55.086 566.929 674.324 re W n\r\n' + seg + headerTail(tail, i + 2)));
  flujos.push(headerTail(resumen(d.sin_pintura === false ? s2 : sinPintura(s2)), nPags));

  // Páginas: la 1, copias de la 1 para la mano de obra que no cabe y la de resumen
  while (pdf.getPageCount() > 2) pdf.removePage(2);
  for (let i = 0; i < flujos.length - 2; i++) { const [c] = await pdf.copyPages(pdf, [0]); pdf.insertPage(1 + i, c); }
  pdf.getPages().forEach((pg, i) => { pg.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(aBytes(flujos[i])))); });
  const out = Buffer.from(await pdf.save({ useObjectStreams: false, updateFieldAppearances: false }));
  // pdf-lib siempre escribe «%PDF-1.7»: se deja 1.3 como la valoración GT original (mismo largo, no mueve nada)
  if (out.slice(0, 8).toString('latin1') === '%PDF-1.7') out.write('%PDF-1.3', 0, 'latin1');
  return out;
}
