// Páginas escaneadas en el móvil (JPEG ya recortado y con aspecto de escaneado, web/escaner.js) → un PDF, una página A4 por foto.
// Lo usan los albaranes y las facturas de proveedor por foto (24/11/2026).
import PDFDocument from 'pdfkit';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

const MAX = 12 * 1024 * 1024;
const ruta = rel => path.join(path.resolve(config.mediosDir), rel);

export const MAX_PAGINAS = 8;
export function paginasDe(lista) {
  const bufs = (Array.isArray(lista) ? lista : []).slice(0, MAX_PAGINAS)
    .map(x => Buffer.from(String(x || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64'))
    .filter(b => b.length > 1000 && b[0] === 0xff && b[1] === 0xd8);   // solo JPEG
  return bufs;
}
export function pdfDeImagenes(bufs, titulo = 'Documento escaneado') {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ autoFirstPage: false, info: { Title: titulo, Producer: 'App Reyman' } });
    const partes = [];
    doc.on('data', d => partes.push(d)); doc.on('end', () => ok(Buffer.concat(partes))); doc.on('error', mal);
    try {
      for (const b of bufs) {
        const img = doc.openImage(b);
        const horizontal = img.width > img.height * 1.15;
        doc.addPage({ size: 'A4', layout: horizontal ? 'landscape' : 'portrait', margin: 0 });
        const W = doc.page.width, H = doc.page.height, m = 10;
        doc.image(img, m, m, { fit: [W - 2 * m, H - 2 * m], align: 'center', valign: 'center' });
      }
      doc.end();
    } catch (e) { mal(e); }
  });
}

// Guarda el escaneado (páginas JPEG → PDF) o el PDF subido. Devuelve { rel, buf, mime, paginas, docs } (docs: lo que lee la IA)
export async function guardarEscaneado(t, b, carpeta) {
  const pags = paginasDe(b.paginas);
  let buf, paginas = 0, docs;
  if (pags.length) {
    if (pags.reduce((s, x) => s + x.length, 0) > MAX) { const er = new Error('El escaneado es demasiado grande (máximo 12 MB)'); er.statusCode = 413; throw er; }
    buf = await pdfDeImagenes(pags, 'Escaneado'); paginas = pags.length;
    docs = pags.map((x, i) => ({ tipo: 'imagen', mime: 'image/jpeg', titulo: 'Página ' + (i + 1), datos: x.toString('base64') }));
  } else if (String(b.tipo || '') === 'application/pdf' && b.base64) {
    buf = Buffer.from(String(b.base64).replace(/^data:[^,]*,/, ''), 'base64');
    if (buf.length > MAX) { const er = new Error('El PDF es demasiado grande (máximo 12 MB)'); er.statusCode = 413; throw er; }
    if (buf.slice(0, 4).toString() !== '%PDF') { const er = new Error('Ese archivo no es un PDF'); er.statusCode = 400; throw er; }
    docs = [{ tipo: 'pdf', mime: 'application/pdf', titulo: 'Documento', datos: buf.toString('base64') }];
  } else return null;
  const rel = carpeta + '/' + t + '/' + new Date().toISOString().slice(0, 7) + '/' + crypto.randomBytes(8).toString('hex') + '.pdf';
  await fsp.mkdir(path.dirname(ruta(rel)), { recursive: true });
  await fsp.writeFile(ruta(rel), buf);
  return { rel, buf, mime: 'application/pdf', paginas, docs };
}

