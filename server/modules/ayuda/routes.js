// Ayuda: manual de la app en tres versiones (mecánico, oficina, administración), consultable en pantalla y en PDF.
// Cada usuario ve su versión; oficina también puede ver la del mecánico y administración las tres.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { VERSIONES, manual } from './manual.js';

export const modulo = { id: 'ayuda', titulo: 'Ayuda', icono: 'help', orden: 99, menu: true, permisos: null };

export function versionesDe(user) {
  const p = (user && user.permisos) || [];
  if (tiene(p, 'admin.usuarios')) return ['admin', 'oficina', 'mecanico'];
  if (tiene(p, 'avisos.ver') || tiene(p, 'tiempos.ver_todo') || tiene(p, 'indicadores.ver')) return ['oficina', 'mecanico'];
  return ['mecanico'];
}

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web', 'img', 'icono-512.png');
// pdfkit con las fuentes estándar no tiene emojis: se quitan en el PDF
const sinEmoji = s => String(s || '').replace(/⋮/g, '(los tres puntos)').replace(/[\u{1F000}-\u{1FFFF}\u{2190}-\u{23FF}\u{25A0}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '').replace(/\s{2,}/g, ' ').trim();

export async function pdf(tenant, version) {
  const caps = manual(version), info = VERSIONES[version];
  const azul = ((tenant.config || {}).marca || {}).color || '#005898';
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, info: { Title: info.t + ' · App Reyman', Author: tenant.nombre } });
  const trozos = []; doc.on('data', b => trozos.push(b));
  const fin = new Promise(res => doc.on('end', () => res(Buffer.concat(trozos))));
  const ancho = doc.page.width - 100;

  // Portada
  if (fs.existsSync(LOGO)) doc.image(LOGO, 50, 90, { width: 90 });
  doc.fillColor(azul).fontSize(30).text('App Reyman', 50, 210);
  doc.fillColor('#1F2732').fontSize(20).text(info.t);
  doc.moveDown(0.6).fontSize(12).fillColor('#444').text(info.d, { width: ancho });
  doc.moveDown(2).fontSize(10).fillColor('#777').text(tenant.nombre + ' · app.talleresreyman.es');
  doc.text('Versión del manual: ' + new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }));
  doc.moveDown(0.5).text('También se puede consultar dentro de la app, en el apartado Ayuda.');

  // Índice
  doc.addPage().fillColor(azul).fontSize(18).text('Índice').moveDown(0.6);
  caps.forEach((c, i) => doc.fillColor('#1F2732').fontSize(12).text((i + 1) + '. ' + sinEmoji(c.t)).fontSize(10).fillColor('#666').text(c.secciones.map(s => sinEmoji(s.t)).join(' · '), { indent: 16, width: ancho - 16 }).moveDown(0.35));

  // Capítulos
  caps.forEach((c, i) => {
    if (i === 0 || doc.y > doc.page.height - 220) doc.addPage(); else { doc.moveDown(0.8); doc.moveTo(50, doc.y).lineTo(50 + ancho, doc.y).strokeColor('#dddddd').stroke(); doc.moveDown(0.8); }
    doc.x = 50; doc.fillColor(azul).fontSize(18).text((i + 1) + '. ' + sinEmoji(c.t)).moveDown(0.5);
    for (const s of c.secciones) {
      if (doc.y > doc.page.height - 140) doc.addPage();
      doc.fillColor('#1F2732').fontSize(13).text(sinEmoji(s.t)).moveDown(0.25);
      for (const b of s.b) {
        doc.fontSize(10.5).fillColor('#222');
        if (b.p) doc.text(sinEmoji(b.p), { width: ancho, align: 'left' }).moveDown(0.35);
        const item = (marca, x) => { const y = doc.y; doc.text(marca, 58, y, { width: 18, lineBreak: false }); doc.text(sinEmoji(x), 76, y, { width: ancho - 26 }); doc.x = 50; };
        if (b.pasos) { b.pasos.forEach((x, k) => item((k + 1) + '.', x)); doc.moveDown(0.35); }
        if (b.lista) { b.lista.forEach(x => item('•', x)); doc.moveDown(0.35); }
        if (b.ojo) {
          const t = sinEmoji(b.ojo), h = doc.heightOfString(t, { width: ancho - 24 }) + 14;
          if (doc.y + h > doc.page.height - 60) doc.addPage();
          const y = doc.y; doc.rect(50, y, ancho, h).fill('#FFF4E0'); doc.fillColor('#8A5300').text(t, 62, y + 7, { width: ancho - 24 }); doc.x = 50; doc.y = y + h + 6;
        }
        if (b.faq) for (const [pq, r] of b.faq) { doc.font('Helvetica-Bold').fillColor('#1F2732').text(sinEmoji(pq), { width: ancho }); doc.font('Helvetica').fillColor('#333').text(sinEmoji(r), { width: ancho }).moveDown(0.4); }
      }
      doc.moveDown(0.5);
    }
  });

  // Pie con número de página
  const r = doc.bufferedPageRange();
  for (let i = 1; i < r.count; i++) { doc.switchToPage(i); doc.fontSize(8).fillColor('#999').text('App Reyman · ' + info.t + ' · página ' + (i + 1), 50, doc.page.height - 35, { width: ancho, align: 'center', lineBreak: false }); }
  doc.end();
  return fin;
}

export function registrar(app) {
  app.get('/api/ayuda', { preHandler: requiere() }, async (req, reply) => {
    const permitidas = versionesDe(req.user);
    const v = String((req.query || {}).version || permitidas[0]);
    if (!permitidas.includes(v)) return reply.code(403).send({ ok: false, error: 'No tienes acceso a este manual' });
    return { ok: true, version: v, versiones: permitidas.map(k => ({ k, t: VERSIONES[k].t, d: VERSIONES[k].d })), capitulos: manual(v) };
  });
  app.get('/api/ayuda/manual.pdf', { preHandler: requiere() }, async (req, reply) => {
    const permitidas = versionesDe(req.user);
    const v = String((req.query || {}).version || permitidas[0]);
    if (!permitidas.includes(v)) return reply.code(403).send({ ok: false, error: 'No tienes acceso a este manual' });
    const buf = await pdf(req.tenant, v);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="Manual App Reyman - ${VERSIONES[v].t.replace('Manual ', '')}.pdf"`).send(buf);
  });
}
