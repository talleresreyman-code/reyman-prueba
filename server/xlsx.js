// Lector mínimo de Excel (.xlsx) sin dependencias: abre el zip con zlib y lee la primera hoja como filas de texto/número.
// Vale para los extractos de los bancos (textos en línea o compartidos, números). No lee fórmulas ni formatos.
import zlib from 'node:zlib';

function entradasZip(buf) {
  // fin del directorio central
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('No es un archivo Excel (.xlsx)');
  const n = buf.readUInt16LE(eocd + 10), off = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  let p = off;
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const metodo = buf.readUInt16LE(p + 10), tam = buf.readUInt32LE(p + 20);
    const ln = buf.readUInt16LE(p + 28), le = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + ln);
    out.set(nombre, { metodo, tam, local });
    p += 46 + ln + le + lc;
  }
  return {
    leer(nombre) {
      const e = out.get(nombre); if (!e) return null;
      const ini = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
      const datos = buf.subarray(ini, ini + e.tam);
      return (e.metodo === 8 ? zlib.inflateRawSync(datos) : datos).toString('utf8');
    },
    nombres: () => [...out.keys()]
  };
}
const xmlTexto = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const col = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export function leerXlsx(buf) {
  const z = entradasZip(buf);
  const ss = z.leer('xl/sharedStrings.xml');
  const compartidos = ss ? [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlTexto(m[1])) : [];
  const hoja = z.leer('xl/worksheets/sheet1.xml') || z.leer(z.nombres().find(x => /^xl\/worksheets\/.+\.xml$/.test(x)));
  if (!hoja) throw new Error('El Excel no tiene hojas');
  const filas = [];
  for (const m of hoja.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const fila = [];
    for (const c of m[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], cuerpo = c[2] || '';
      const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
      const t = (attrs.match(/\bt="(\w+)"/) || [])[1];
      let v = null;
      if (t === 'inlineStr') v = xmlTexto((cuerpo.match(/<is>([\s\S]*?)<\/is>/) || [])[1] || '');
      else {
        const raw = (cuerpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (raw != null) v = t === 's' ? compartidos[Number(raw)] : t === 'str' || t === 'b' ? xmlTexto(raw) : Number(raw);
      }
      fila[ref ? col(ref) : fila.length] = v;
    }
    filas.push(Array.from(fila, x => x === undefined ? null : x));
  }
  return filas;
}
