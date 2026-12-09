// Imprimir un documento del archivo (OR, presupuesto, entrega, albarán) en la impresora del taller.
// En el ordenador: el PDF se carga oculto y se abre el diálogo de impresión del navegador (tamaño A4, escala 100 %).
// En la app del iPhone o en el móvil: se abre el PDF y desde ahí se comparte a la impresora (AirPrint).
// La petición lleva ?imprimir=1: el servidor lo apunta en el registro del documento.
import { esMovil } from './lib.js';
import { abrirDocumento, usarVisor } from './visor.js';

const conImprimir = url => url + (url.includes('?') ? '&' : '?') + 'imprimir=1&t=' + Date.now();

export async function imprimir(url, toast = () => {}) {
  const u = conImprimir(url);
  // iPhone/iPad (app o web) y app instalada: visor propio con «✕ Cerrar» y «🖨️ Imprimir» (AirPrint)
  if (usarVisor()) return abrirDocumento(u, '', { imprimir: true });
  if (esMovil()) { window.open(u, '_blank'); return; }
  toast('Preparando el documento…');
  const r = await fetch(u, { credentials: 'same-origin' }).catch(() => null);
  if (!r || !r.ok) { let e = 'No se pudo preparar el documento'; try { e = (await r.json()).error || e; } catch { /* sin detalle */ } return toast(e, 'error'); }
  const blob = await r.blob();
  const obj = URL.createObjectURL(blob);
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  f.src = obj;
  f.onload = () => {
    setTimeout(() => {
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch { window.open(obj, '_blank'); }
      setTimeout(() => { f.remove(); URL.revokeObjectURL(obj); }, 60000);
    }, 300);
  };
  document.body.appendChild(f);
}

// Botones «👁 Ver» y «🖨️ Imprimir» de un documento
export const botonesDoc = (url, ver = '👁 Ver PDF') =>
  '<a class="bt sec" href="' + url + (url.includes('?') ? '&' : '?') + 't=' + Date.now() + '" target="_blank" rel="noopener">' + ver + '</a>' +
  '<button class="bt pri" type="button" data-imprimir="' + url + '">🖨️ Imprimir</button>';

// Delegación: cualquier [data-imprimir] dentro de «raiz»
export function activarImprimir(raiz, toast) {
  raiz.addEventListener('click', e => { const b = e.target.closest('[data-imprimir]'); if (b) { e.preventDefault(); imprimir(b.dataset.imprimir, toast); } });
}
