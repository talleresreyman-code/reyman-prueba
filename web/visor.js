// Visor de documentos para la app instalada «Reyman» (iPhone, iPad y Android · 18/11/2026).
// Dentro de la app (WKWebView / WebView de Capacitor) los enlaces «_blank», window.open y las descargas no hacen nada.
// Aquí se recogen y el documento se abre en una ventana propia: PDF con pdf.js (todas las páginas), imágenes y texto;
// con «Compartir» (guardar en Archivos, WhatsApp, imprimir…) cuando el sistema lo permite. En el navegador no se toca nada.
import { esNativa, esIOS } from './lib.js';

// Dónde se usa el visor propio: la app «Reyman» y cualquier iPhone o iPad (también la web añadida a la pantalla de inicio)
export const usarVisor = () => esNativa() || esIOS();

const PDFJS = '/vendor/pdfjs/'; // pdf.js 3.11.174 (versión «legacy», va también en iPhone antiguos), servido por la propia app
let pdfjs = null;
function cargarPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = () => { pdfjs = null; ko(new Error('No se pudo cargar el visor de PDF (¿sin conexión?)')); };
    document.head.appendChild(s);
  });
  return pdfjs;
}
const mismoSitio = u => { try { const x = new URL(u, location.href); return x.origin === location.origin || x.protocol === 'blob:' || x.protocol === 'data:'; } catch (e) { return false; } };
const nombreDe = (url, res, porDefecto) => {
  const cd = res && res.headers.get('content-disposition');
  const m = cd && (cd.match(/filename\*=UTF-8''([^;]+)/i) || cd.match(/filename="?([^";]+)"?/i));
  if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
  if (porDefecto) return porDefecto;
  try { const u = new URL(url, location.href); return u.searchParams.get('n') || decodeURIComponent(u.pathname.split('/').pop() || 'documento'); } catch (e) { return 'documento'; }
};

// opts.imprimir: se abrió con «🖨️ Imprimir» (se resalta el botón y se explica qué pulsar)
export async function abrirDocumento(url, nombre, opts = {}) {
  const capa = document.createElement('div');
  capa.className = 'visor';
  capa.innerHTML = '<div class="visor-cab"><button class="bt sec" data-vcerrar>✕ Cerrar</button><b class="visor-tit">Cargando…</b>' +
    '<button class="bt ' + (opts.imprimir ? 'pri' : 'sec') + '" data-vimp hidden>🖨️ Imprimir</button><button class="bt sec" data-vcomp hidden>Compartir</button></div>' +
    (opts.imprimir ? '<div class="visor-ayuda" hidden>Pulsa <b>🖨️ Imprimir</b> y, en el menú que sale, elige <b>Imprimir</b>.</div>' : '') +
    '<div class="visor-cuerpo"><div class="vacio">Cargando…</div></div>';
  document.body.appendChild(capa);
  const cuerpo = capa.querySelector('.visor-cuerpo'), tit = capa.querySelector('.visor-tit');
  let cerrado = false;
  const cerrar = () => { cerrado = true; capa.remove(); document.body.classList.remove('visor-imprimiendo'); if (history.state && history.state.visor) history.back(); };
  capa.querySelector('[data-vcerrar]').onclick = cerrar;
  // el gesto o el botón «atrás» también cierran el visor (en vez de salir de la pantalla)
  try { history.pushState({ visor: true }, ''); } catch (e) { /* sin historial */ }
  const alVolver = () => { window.removeEventListener('popstate', alVolver); if (!cerrado) { cerrado = true; capa.remove(); document.body.classList.remove('visor-imprimiendo'); } };
  window.addEventListener('popstate', alVolver);
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) { let msg = 'No se pudo abrir (' + res.status + ')'; try { const j = await res.json(); if (j.error) msg = j.error; } catch (e) { /* no es JSON */ } throw new Error(msg); }
    const blob = await res.blob(), tipo = (blob.type || res.headers.get('content-type') || '').toLowerCase();
    const nom = nombreDe(url, res, nombre);
    tit.textContent = nom;
    // Compartir: guardar en Archivos, mandar por WhatsApp, imprimir…
    const fich = new File([blob], nom, { type: tipo || 'application/octet-stream' });
    const bc = capa.querySelector('[data-vcomp]'), bi = capa.querySelector('[data-vimp]'), ayuda = capa.querySelector('.visor-ayuda');
    const sePuedeCompartir = !!(navigator.canShare && navigator.canShare({ files: [fich] }));
    const esPdf = tipo.includes('pdf') || /\.pdf$/i.test(nom);
    if (sePuedeCompartir) {
      bc.hidden = false;
      bc.onclick = () => navigator.share({ files: [fich], title: nom }).catch(() => {});
    }
    // Imprimir: en iPhone/iPad, el menú de compartir del sistema trae «Imprimir» (AirPrint).
    // Si no se puede compartir, se imprime la propia página del visor (solo las hojas del documento).
    if (esPdf || tipo.startsWith('image/')) {
      if (sePuedeCompartir) { bi.hidden = false; bi.onclick = () => navigator.share({ files: [fich], title: nom }).catch(() => {}); if (ayuda) ayuda.hidden = false; }
      else if (!esNativa()) { bi.hidden = false; bi.onclick = () => { document.body.classList.add('visor-imprimiendo'); window.print(); setTimeout(() => document.body.classList.remove('visor-imprimiendo'), 1000); }; }
    }
    if (cerrado) return;
    if (esPdf) {
      const lib = await cargarPdfjs();
      const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      cuerpo.innerHTML = '';
      const ancho = Math.min(cuerpo.clientWidth || window.innerWidth, 1000) - 16, dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (let i = 1; i <= doc.numPages && !cerrado; i++) {
        const pag = await doc.getPage(i);
        const v1 = pag.getViewport({ scale: 1 }), esc = ancho / v1.width, vp = pag.getViewport({ scale: esc * dpr });
        const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height; cv.style.width = Math.round(vp.width / dpr) + 'px';
        cuerpo.appendChild(cv);
        await pag.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      }
    } else if (tipo.startsWith('image/')) {
      const img = document.createElement('img'); img.src = URL.createObjectURL(blob); img.style.maxWidth = '100%';
      cuerpo.innerHTML = ''; cuerpo.appendChild(img);
    } else if (tipo.startsWith('text/') || /\.(csv|txt|js)$/i.test(nom)) {
      const pre = document.createElement('pre'); pre.className = 'visor-txt'; pre.textContent = (await blob.text()).slice(0, 300000);
      cuerpo.innerHTML = ''; cuerpo.appendChild(pre);
    } else {
      cuerpo.innerHTML = '<div class="vacio">Este archivo no se puede ver aquí.' + (bc.hidden ? '' : ' Pulsa «Compartir» para guardarlo o abrirlo con otra app.') + '</div>';
    }
  } catch (e) {
    cuerpo.innerHTML = '<div class="vacio"><b>⚠️</b>' + String(e.message || e).replace(/</g, '&lt;') + '</div>';
    if (tit.textContent === 'Cargando…') tit.textContent = 'Documento';
  }
}

// En la app instalada y en iPhone/iPad: recoge enlaces «_blank» y descargas de la propia app, y window.open hacia la app
export function activarVisorNativo() {
  if (!usarVisor()) return;
  const quiere = a => a && a.href && (a.target === '_blank' || a.hasAttribute('download')) && mismoSitio(a.href);
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!quiere(a)) return;
    e.preventDefault(); e.stopPropagation();
    abrirDocumento(a.href, a.getAttribute('download') || '');
  }, true);
  // enlaces creados al vuelo y pulsados por código (descargas de Excel, códigos de recuperación…)
  const clickOriginal = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (quiere(this)) return abrirDocumento(this.href, this.getAttribute('download') || ''); return clickOriginal.call(this); };
  const abrirOriginal = window.open.bind(window);
  window.open = (url, destino, ...resto) => {
    if (url && !mismoSitio(url)) return abrirOriginal(url, destino, ...resto); // WhatsApp, Maps… los abre el sistema
    // window.open('') y luego w.location = url (se abre antes de saber la dirección)
    const falso = { closed: false, close() { this.closed = true; }, focus() {} };
    Object.defineProperty(falso, 'location', { set(v) { if (!falso.closed) abrirDocumento(String(v)); }, get() { return ''; } });
    if (url) abrirDocumento(url);
    return falso;
  };
}
