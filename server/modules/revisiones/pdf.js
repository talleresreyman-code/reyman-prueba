// Informe de inspección en PDF (pdfkit): datos del vehículo, veredicto con semáforo, reparaciones recomendadas,
// medidas de neumáticos y frenos, detalle punto por punto y fotos (2 por página). Diseño de Talleres Reyman.
import { empresa, archivo } from '../../empresa.js';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { listaDe, recuento, medidaTexto, ESTADOS, VEREDICTOS, PRIORIDADES } from './lista.js';
export { medidaTexto };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FUENTES = path.join(__dirname, '../../assets/fonts');
const AZUL = '#005898', MARINO = '#1F2732', GRIS = '#6b7480', LINEA = '#dfe1e3', FONDO = '#F2F3F5';
const COLOR = { ok: '#12805c', aviso: '#d68a00', mal: '#c62828', na: '#9aa1a9', '': '#c5cad0' };
const FONDO_V = { apto: '#e6f4ee', reparar: '#fff4e0', no: '#fdecec' };
const COLOR_V = { apto: '#12805c', reparar: '#b26a00', no: '#c62828' };
const COLOR_P = { antes: '#c62828', recomendable: '#d68a00', vigilar: '#6b7480' };

const fecha = d => new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' });
const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : null; };
const eur = v => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const kmTxt = v => v == null || v === '' ? '' : Number(v).toLocaleString('de-DE') + ' km';

export async function pdfInspeccion(tenant, ins, { cliente, inspector, fotos = [] } = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: 'Informe de inspección ' + (ins.matricula || ins.bastidor), Author: tenant.nombre } });
  const trozos = []; doc.on('data', b => trozos.push(b));
  const fin = new Promise(res => doc.on('end', () => res(Buffer.concat(trozos))));
  const f = (n) => { try { doc.registerFont(n, path.join(FUENTES, 'Poppins-' + n + '.ttf')); return n; } catch (e) { return n === 'Bold' ? 'Helvetica-Bold' : 'Helvetica'; } };
  const R = f('Regular'), M = f('Medium'), B = f('Bold');
  const W = 515, X = 40, ABAJO = 790;
  const salto = h => { if (doc.y + h > ABAJO) { doc.addPage(); doc.y = 50; } };
  const tipoTxt = ins.tipo === 'basica' ? 'Inspección básica' : 'Inspección completa';
  const ident = ins.matricula || ins.bastidor || 'sin matrícula';

  // ---------- Cabecera ----------
  const emp = empresa(tenant), logo = await archivo(tenant, 'logo');
  try { if (logo) doc.image(logo.buf, X, 34, { width: 120 }); else doc.font(B).fontSize(15).fillColor(AZUL).text(emp.nombre, X, 40); } catch (e) { }
  doc.font(B).fontSize(19).fillColor(AZUL).text('Informe de inspección', 220, 36, { width: 335, align: 'right' });
  doc.font(R).fontSize(9.5).fillColor(GRIS).text(tipoTxt + ' · ' + fecha(ins.terminada_en || ins.updated_at || new Date()), 220, 62, { width: 335, align: 'right' });
  doc.moveTo(X, 92).lineTo(X + W, 92).strokeColor(AZUL).lineWidth(2).stroke();

  // ---------- Vehículo ----------
  const vehiculo = [ins.marca, ins.modelo].filter(Boolean).join(' ') || 'Vehículo';
  const datos = [
    ['Matrícula', ins.matricula || 'Sin matricular'], ['Bastidor', ins.bastidor], ['Kilómetros', kmTxt(ins.km)],
    ['Motor', ins.motor], ['Combustible', ins.combustible], ['Año', ins.anio], ['Color', ins.color],
    ['Cliente', cliente ? cliente.nombre : ''], ['Inspector', inspector || ''], ['Orden de trabajo', ins.ot_num]
  ].filter(d => d[1]);
  const filas = Math.ceil(datos.length / 2), alto = 34 + filas * 27;
  doc.roundedRect(X, 104, W, alto, 8).fill(FONDO);
  doc.font(B).fontSize(14).fillColor(MARINO).text(vehiculo, X + 14, 113, { width: W - 28 });
  datos.forEach((d, k) => {
    const cx = X + 14 + (k % 2) * (W / 2), cy = 140 + Math.floor(k / 2) * 27;
    doc.font(R).fontSize(7.5).fillColor(GRIS).text(d[0].toUpperCase(), cx, cy, { width: W / 2 - 20, characterSpacing: 0.4 });
    doc.font(M).fontSize(10).fillColor(MARINO).text(String(d[1]), cx, cy + 9.5, { width: W / 2 - 20, lineBreak: false, ellipsis: true });
  });
  doc.y = 104 + alto + 14;

  // ---------- Veredicto y semáforo ----------
  const rc = recuento(ins.tipo, ins.items);
  const ver = ins.veredicto || '';
  if (ver) {
    const yv = doc.y;
    const resumen = String(ins.resumen || '').trim();
    doc.font(R).fontSize(10);
    const hRes = resumen ? doc.heightOfString(resumen, { width: W - 36 }) + 8 : 0;
    const hV = 44 + hRes;
    doc.roundedRect(X, yv, W, hV, 8).fill(FONDO_V[ver]);
    doc.rect(X, yv, 5, hV).fill(COLOR_V[ver]);
    doc.font(B).fontSize(15).fillColor(COLOR_V[ver]).text(VEREDICTOS[ver].toUpperCase(), X + 18, yv + 12, { width: W - 36, characterSpacing: 0.5 });
    if (resumen) doc.font(R).fontSize(10).fillColor(MARINO).text(resumen, X + 18, yv + 38, { width: W - 36 });
    doc.y = yv + hV + 12;
  } else if (ins.resumen) {
    doc.font(R).fontSize(10).fillColor(MARINO).text(ins.resumen, X, doc.y, { width: W }); doc.moveDown(0.6);
  }
  // Recuento
  const yc = doc.y, cajas = [['ok', rc.ok, 'Correctos'], ['aviso', rc.aviso, 'Vigilar'], ['mal', rc.mal, 'Reparar'], ['', rc.total - rc.hechos + rc.na, 'Sin revisar / no aplica']];
  const cw = (W - 18) / 4;
  cajas.forEach(([e, n, t], k) => {
    const cx = X + k * (cw + 6);
    doc.roundedRect(cx, yc, cw, 46, 7).lineWidth(1).strokeColor(LINEA).stroke();
    doc.circle(cx + 16, yc + 23, 6).fill(COLOR[e]);
    doc.font(B).fontSize(17).fillColor(MARINO).text(String(n), cx + 28, yc + 9, { width: cw - 34 });
    doc.font(R).fontSize(7.5).fillColor(GRIS).text(t, cx + 28, yc + 30, { width: cw - 30, lineBreak: false, ellipsis: true });
  });
  doc.y = yc + 60;

  // ---------- Reparaciones recomendadas ----------
  const recs = (ins.recomendaciones || []).filter(r => r && r.t);
  if (recs.length) {
    salto(60);
    titulo('Reparaciones recomendadas');
    const conH = recs.some(r => num(r.h)), conImp = recs.some(r => num(r.imp));
    const wT = W - 110 - (conH ? 50 : 0) - (conImp ? 75 : 0);
    let total = 0, totalH = 0;
    for (const r of recs) {
      doc.font(R).fontSize(9.5);
      const h = Math.max(20, doc.heightOfString(r.t, { width: wT }) + 10);
      salto(h);
      const y = doc.y;
      doc.roundedRect(X, y + 4, 96, 13, 6.5).fill(COLOR_P[r.p] || GRIS);
      doc.font(M).fontSize(7.5).fillColor('#fff').text((PRIORIDADES[r.p] || '').toUpperCase(), X, y + 6.5, { width: 96, align: 'center', lineBreak: false });
      doc.font(R).fontSize(9.5).fillColor(MARINO).text(r.t, X + 106, y + 4, { width: wT });
      let cx = X + 106 + wT + 4;
      if (conH) { const hh = num(r.h); if (hh) totalH += hh; doc.text(hh ? String(hh).replace('.', ',') + ' h' : '', cx, y + 4, { width: 46, align: 'right' }); cx += 50; }
      if (conImp) { const im = num(r.imp); if (im) total += im; doc.text(im ? eur(im) : '', cx, y + 4, { width: 71, align: 'right' }); }
      doc.moveTo(X, y + h).lineTo(X + W, y + h).strokeColor(LINEA).lineWidth(0.5).stroke();
      doc.y = y + h + 2;
    }
    if (conImp && total) {
      doc.font(B).fontSize(10).fillColor(MARINO).text('Total orientativo (sin IVA): ' + eur(total) + (totalH ? '  ·  ' + String(Math.round(totalH * 10) / 10).replace('.', ',') + ' h' : ''), X, doc.y + 4, { width: W, align: 'right' });
      doc.font(R).fontSize(8).fillColor(GRIS).text('Importes orientativos. El presupuesto definitivo se confirma antes de reparar.', X, doc.y + 2, { width: W, align: 'right' });
    }
    doc.moveDown(0.8);
  }

  // ---------- Detalle punto por punto ----------
  salto(80);
  titulo('Detalle de la inspección');
  for (const s of listaDe(ins.tipo)) {
    salto(44);
    const ys = doc.y;
    doc.rect(X, ys, W, 18).fill('#e3eef7');
    doc.font(B).fontSize(9.5).fillColor(AZUL).text(s.t.toUpperCase(), X + 8, ys + 4.5, { width: W - 16, characterSpacing: 0.4 });
    doc.y = ys + 22;
    for (const i of s.items) {
      const x = (ins.items || {})[i.id] || {};
      const med = medidaTexto(i.m, x.v), nota = String(x.n || '').trim();
      const det = [med, nota].filter(Boolean).join(' — ');
      doc.font(R).fontSize(9);
      const hDet = det ? doc.heightOfString(det, { width: W - 292 }) : 0;
      const h = Math.max(16, hDet + 6);
      salto(h);
      const y = doc.y;
      doc.circle(X + 8, y + 7, 4.2).fill(COLOR[x.e || '']);
      doc.font(M).fontSize(9).fillColor(MARINO).text(i.t, X + 18, y + 1.5, { width: 208 });
      doc.font(B).fontSize(8).fillColor(COLOR[x.e || '']).text((ESTADOS[x.e] || 'Sin revisar').toUpperCase(), X + 230, y + 2.5, { width: 60 });
      if (det) doc.font(R).fontSize(9).fillColor('#333b45').text(det, X + 292, y + 1.5, { width: W - 292 });
      doc.font(M).fontSize(9);
      const hReal = Math.max(h, doc.heightOfString(i.t, { width: 208 }) + 6);
      doc.y = y + hReal;
      doc.moveTo(X + 18, doc.y - 1).lineTo(X + W, doc.y - 1).strokeColor('#eef0f2').lineWidth(0.5).stroke();
    }
    doc.y += 8;
  }

  // ---------- Fotos ----------
  const imgs = fotos.filter(x => x.ruta);
  imgs.forEach((im, k) => {
    const enPag = k % 2;
    if (enPag === 0) {
      doc.addPage();
      doc.font(B).fontSize(14).fillColor(AZUL).text('Fotos · ' + ident, X, 44);
      doc.moveTo(X, 66).lineTo(X + W, 66).strokeColor(AZUL).lineWidth(1).stroke();
    }
    const y = 78 + enPag * 352, H = 300;
    try { doc.image(im.ruta, X, y, { fit: [W, H], align: 'center', valign: 'center' }); } catch (e) { doc.rect(X, y, W, H).strokeColor(LINEA).stroke(); }
    const pie = [im.punto, im.nota].filter(Boolean).join(' — ');
    if (im.e) doc.circle(X + 6, y + H + 12, 4).fill(COLOR[im.e]);
    if (pie) doc.font(R).fontSize(9.5).fillColor('#333b45').text(pie.slice(0, 300), X + (im.e ? 16 : 0), y + H + 6, { width: W - 16, height: 28, ellipsis: true });
  });

  // ---------- Pie en todas las páginas ----------
  const rango = doc.bufferedPageRange();
  for (let p = 0; p < rango.count; p++) {
    doc.switchToPage(rango.start + p);
    const ab = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.font(R).fontSize(7.5).fillColor('#8a919a')
      .text(emp.pie, X, 812, { width: W - 70, lineBreak: false })
      .text('Página ' + (p + 1) + ' de ' + rango.count, X + W - 70, 812, { width: 70, align: 'right', lineBreak: false });
    doc.page.margins.bottom = ab;
  }
  doc.end();
  return fin;

  function titulo(t) {
    doc.font(B).fontSize(12.5).fillColor(AZUL).text(t, X, doc.y, { width: W });
    doc.moveTo(X, doc.y + 2).lineTo(X + W, doc.y + 2).strokeColor(AZUL).lineWidth(0.8).stroke();
    doc.y += 8;
  }
}
