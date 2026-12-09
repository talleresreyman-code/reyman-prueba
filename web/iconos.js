// 04/12/2026 (José): iconos propios de Talleres Reyman en lugar de los emojis, con tres estilos que cada usuario elige
// (Más → Todos los apartados → 🎨 Iconos; se guarda en sus preferencias): «linea» (línea técnica), «duotono» (azul y plata,
// el de serie), «senal» (macizo, de señalética) o «emoji» (como antes). Las pantallas siguen escribiendo emojis: aquí se
// cambian por el dibujo al pintarse, así no hay que tocar cada módulo. Los que no tienen dibujo se quedan como emoji.
// Geometría en rejilla de 24. f: superficie que se rellena (duotono/señalética); k: detalle que se «recorta» en señalética.
const G = {
  taller: [{ d: 'M14.6 3.4a5 5 0 0 0-4.7 6.9l-6.4 6.4a1.9 1.9 0 0 0 0 2.7l1.1 1.1a1.9 1.9 0 0 0 2.7 0l6.4-6.4a5 5 0 0 0 6.9-4.7l-3.1 3.1-2.7-.6-.6-2.7z', f: 1 }],
  avisos: [{ d: 'M5.5 17V11a6.5 6.5 0 0 1 13 0v6l1.5 1.5H4z', f: 1 }, { d: 'M10 21h4' }],
  citas: [{ d: 'M3.5 5.5h17v15h-17z', f: 1 }, { d: 'M3.5 10h17M8 3v4.5M16 3v4.5' }, { d: 'M7 13.5h3.5V17H7z', k: 1 }],
  clientes: [{ d: 'M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z', f: 1 }, { d: 'M2.5 20.5c.4-3.6 3.1-5.8 6.5-5.8s6.1 2.2 6.5 5.8z', f: 1 }, { d: 'M15.4 5.3a3 3 0 1 1 1.6 5.6M17.3 14.2c2.5.4 4 2.3 4.2 5.3' }],
  persona: [{ d: 'M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z', f: 1 }, { d: 'M5 20.5c.5-3.8 3.3-6 7-6s6.5 2.2 7 6z', f: 1 }],
  coche: [{ d: 'M3 17v-4.3l2.2-5.2h13.6l2.2 5.2V17z', f: 1 }, { d: 'M3.2 12.7h17.6' }, { d: 'M8.8 17.5a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 0 1 3.8 0zM19 17.5a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 0 1 3.8 0z', k: 1 }],
  elevador: [{ d: 'M5 21V4M19 21V4M3 21h18' }, { d: 'M5 13.5h14' }, { d: 'M7 10.5V9l1.4-3h7.2L17 9v1.5z', f: 1 }],
  factura: [{ d: 'M5.5 2.5h9l4 4v15h-13z', f: 1 }, { d: 'M14.5 2.5v4h4' }, { d: 'M8.5 11h7M8.5 14.5h7M8.5 18h4', k: 1 }],
  documento: [{ d: 'M5.5 2.5h9l4 4v15h-13z', f: 1 }, { d: 'M14.5 2.5v4h4' }, { d: 'M8.5 12h7M8.5 15.5h7', k: 1 }],
  fotos: [{ d: 'M3 7.5h4L9 5h6l2 2.5h4V19H3z', f: 1 }, { d: 'M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z', k: 1 }],
  enviar: [{ d: 'M3 11.3 21 3.5l-6.3 17.2-3.4-6.9z', f: 1 }, { d: 'M11.3 13.8 21 3.5', k: 1 }],
  correo: [{ d: 'M3 5.5h18v13H3z', f: 1 }, { d: 'M3.5 6.5 12 13l8.5-6.5', k: 1 }],
  mensaje: [{ d: 'M4 20l1.4-4A8 8 0 1 1 8.2 19z', f: 1 }, { d: 'M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01', k: 1, w: 2.6 }],
  llamar: [{ d: 'M6.2 3.5h3.2l1.6 4.6-2.1 1.6a11.5 11.5 0 0 0 5.4 5.4l1.6-2.1 4.6 1.6v3.2a2.2 2.2 0 0 1-2.2 2.2A16.3 16.3 0 0 1 4 5.7a2.2 2.2 0 0 1 2.2-2.2z', f: 1 }],
  movil: [{ d: 'M7 2.5h10v19H7z', f: 1 }, { d: 'M11 18.5h2', k: 1 }],
  fichar: [{ d: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z', f: 1 }, { d: 'M12 7v5l3.5 2.2', k: 1 }],
  espera: [{ d: 'M6.5 3.5h11M6.5 20.5h11' }, { d: 'M7.5 3.5c0 5 9 5 9 8.5s-9 3.5-9 8.5h9c0-5-9-5-9-8.5s9-3.5 9-8.5z', f: 1 }],
  mas: [{ d: 'M4 6.5h16M4 12h16M4 17.5h16' }],
  aviso: [{ d: 'M12 3.5 21.5 20h-19z', f: 1 }, { d: 'M12 9.5v4.5', k: 1 }, { d: 'M12 17.2h.01', k: 1, w: 2.6 }],
  hecho: [{ d: 'M3.5 3.5h17v17h-17z', f: 1 }, { d: 'M7.5 12.5l3 3 6-7', k: 1 }],
  ok: [{ d: 'M4.5 12.5l5 5 10-11' }],
  cerrar: [{ d: 'M6 6l12 12M18 6 6 18' }],
  anadir: [{ d: 'M12 5v14M5 12h14' }],
  ajustes: [{ d: 'M10.3 2.5h3.4l.6 2.6 1.8.8 2.3-1.4 2.4 2.4-1.4 2.3.8 1.8 2.6.6v3.4l-2.6.6-.8 1.8 1.4 2.3-2.4 2.4-2.3-1.4-1.8.8-.6 2.6h-3.4l-.6-2.6-1.8-.8-2.3 1.4-2.4-2.4 1.4-2.3-.8-1.8-2.6-.6v-3.4l2.6-.6.8-1.8-1.4-2.3 2.4-2.4 2.3 1.4 1.8-.8z', f: 1 }, { d: 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', k: 1 }],
  editar: [{ d: 'M4 20l1-4.5L15.5 5a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19z', f: 1 }, { d: 'M14 6.5l3.5 3.5', k: 1 }],
  firmar: [{ d: 'M5.5 16.5l.8-3.6L14.7 4.5a1.8 1.8 0 0 1 2.5 0l.8.8a1.8 1.8 0 0 1 0 2.5L9.6 16.2z', f: 1 }, { d: 'M3 20.5c3-1.5 5 1.5 8 0s5-1 10 0' }],
  guardar: [{ d: 'M4 4h13l3 3v13H4z', f: 1 }, { d: 'M8 4v5h7V4M7.5 20v-6h9v6', k: 1 }],
  ia: [{ d: 'M5 8.5h14v11H5z', f: 1 }, { d: 'M12 4.5v4M3 12.5v3M21 12.5v3' }, { d: 'M9 13h.01M15 13h.01', k: 1, w: 2.8 }, { d: 'M9.5 16.5h5', k: 1 }],
  buscar: [{ d: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z', f: 1 }, { d: 'M15.5 15.5 21 21' }],
  copiar: [{ d: 'M6 4.5h12v17H6z', f: 1 }, { d: 'M9 3h6v3H9z' }, { d: 'M9 11h6M9 14.5h6M9 18h3.5', k: 1 }],
  ver: [{ d: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', f: 1 }, { d: 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', k: 1 }],
  descargar: [{ d: 'M12 3.5v12M7 10.5l5 5 5-5M4.5 20.5h15' }],
  material: [{ d: 'M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z', f: 1 }, { d: 'M3.5 7.5 12 11.5l8.5-4M12 11.5v9', k: 1 }],
  borrar: [{ d: 'M6 7h12l-1 14H7z', f: 1 }, { d: 'M4 7h16M9.5 7V4h5v3' }, { d: 'M10 11v6M14 11v6', k: 1 }],
  dinero: [{ d: 'M2.5 6.5h19v11h-19z', f: 1 }, { d: 'M14.8 12a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z', k: 1 }, { d: 'M6 12h.01M18 12h.01', k: 1, w: 2.6 }],
  prueba: [{ d: 'M10.5 3.5v6l-5.5 9a1.5 1.5 0 0 0 1.3 2.3h11.4a1.5 1.5 0 0 0 1.3-2.3l-5.5-9v-6z', f: 1 }, { d: 'M8.5 3.5h7' }, { d: 'M7.5 15h9', k: 1 }],
  carpeta: [{ d: 'M3 5.5h6l2 2h10v12H3z', f: 1 }, { d: 'M3 10h18', k: 1 }],
  repetir: [{ d: 'M4 11a8 8 0 0 1 14-4.5M20 4v3.5h-3.5M20 13a8 8 0 0 1-14 4.5M4 20v-3.5h3.5' }],
  prohibido: [{ d: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z', f: 1 }, { d: 'M7.5 12h9', k: 1, w: 2.4 }],
  imprimir: [{ d: 'M6.5 9V3.5h11V9' }, { d: 'M3.5 9h17v8.5h-3v-3h-11v3h-3z', f: 1 }, { d: 'M6.5 14.5h11v6h-11z' }],
  llave: [{ d: 'M14.5 3.5a6 6 0 1 1-4.3 10.2l-6.7 6.8H3.5v-3h2.5V15h2.5l1.7-1.7A6 6 0 0 1 14.5 3.5z', f: 1 }, { d: 'M16 8h.01', k: 1, w: 2.8 }],
  grafico: [{ d: 'M4 20.5h16' }, { d: 'M6 11h3v9.5H6zM10.5 6h3v14.5h-3zM15 13.5h3v7h-3z', f: 1 }],
  diagnosis: [{ d: 'M6 3.5v5a5 5 0 0 0 10 0v-5' }, { d: 'M11 13.5v2.5a4.5 4.5 0 0 0 9 0v-1.5' }, { d: 'M22 12.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0z', f: 1 }],
  clip: [{ d: 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4' }],
  etiqueta: [{ d: 'M3.5 3.5h8l9 9-8 8-9-9z', f: 1 }, { d: 'M8 8h.01', k: 1, w: 2.8 }],
  pausa: [{ d: 'M8.5 5v14M15.5 5v14', w: 2.6 }],
  escudo: [{ d: 'M12 3 4.5 6v6c0 4.5 3.2 7.6 7.5 9 4.3-1.4 7.5-4.5 7.5-9V6z', f: 1 }, { d: 'M8.5 12l2.5 2.5 4.5-5', k: 1 }],
  candado: [{ d: 'M5.5 10.5h13v10h-13z', f: 1 }, { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' }, { d: 'M12 14.5v2.5', k: 1 }],
  ayuda: [{ d: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z', f: 1 }, { d: 'M9.6 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8v.4', k: 1 }, { d: 'M12 17h.01', k: 1, w: 2.6 }],
  libro: [{ d: 'M3.5 4.5h6a2.5 2.5 0 0 1 2.5 2.5v13.5a2 2 0 0 0-2-2H3.5z', f: 1 }, { d: 'M20.5 4.5h-6A2.5 2.5 0 0 0 12 7v13.5a2 2 0 0 1 2-2h6.5z', f: 1 }],
  banco: [{ d: 'M3 9.5 12 4l9 5.5z', f: 1 }, { d: 'M5.5 11v6.5M10 11v6.5M14 11v6.5M18.5 11v6.5M3 20.5h18' }],
  salir: [{ d: 'M12 3v8.5' }, { d: 'M7 5.8a8 8 0 1 0 10 0' }],
  subir: [{ d: 'M12 20.5v-12M7 13.5l5-5 5 5M4.5 3.5h15' }],
  tablero: [{ d: 'M3.5 3.5h7v7h-7zM13.5 3.5h7v7h-7zM3.5 13.5h7v7h-7zM13.5 13.5h7v7h-7z', f: 1 }]
};
// emoji → dibujo (con y sin el selector de variante)
const EMO = {
  '🔧': 'taller', '🧰': 'taller', '🔩': 'taller', '🛠': 'taller', '🔔': 'avisos', '📅': 'citas', '🗓': 'citas', '👥': 'clientes', '👤': 'persona', '🙋': 'persona',
  '🚗': 'coche', '🚙': 'coche', '🚘': 'coche', '🏗': 'elevador', '🧾': 'factura', '📄': 'documento', '📝': 'documento', '📑': 'documento', '📃': 'documento',
  '📷': 'fotos', '📸': 'fotos', '📤': 'enviar', '✉': 'correo', '📧': 'correo', '💬': 'mensaje', '📞': 'llamar', '☎': 'llamar', '📱': 'movil',
  '🕘': 'fichar', '⏱': 'fichar', '🕐': 'fichar', '⏰': 'fichar', '⏳': 'espera', '☰': 'mas', '⚠': 'aviso', '✅': 'hecho', '✔': 'ok', '✓': 'ok',
  '✕': 'cerrar', '✖': 'cerrar', '❌': 'cerrar', '➕': 'anadir', '⚙': 'ajustes', '✏': 'editar', '✍': 'firmar', '💾': 'guardar', '🤖': 'ia',
  '🔍': 'buscar', '🔎': 'buscar', '📋': 'copiar', '👁': 'ver', '⬇': 'descargar', '📥': 'descargar', '⬆': 'subir', '📦': 'material', '🗑': 'borrar',
  '💶': 'dinero', '💵': 'dinero', '💰': 'dinero', '🧪': 'prueba', '🗂': 'carpeta', '🗄': 'carpeta', '📁': 'carpeta', '📂': 'carpeta',
  '🔁': 'repetir', '🔄': 'repetir', '⛔': 'prohibido', '🚫': 'prohibido', '🖨': 'imprimir', '🔑': 'llave', '📊': 'grafico', '📈': 'grafico',
  '🩺': 'diagnosis', '📎': 'clip', '🏷': 'etiqueta', '⏸': 'pausa', '🛡': 'escudo', '🔐': 'candado', '🔒': 'candado', '❓': 'ayuda',
  '📚': 'libro', '📘': 'libro', '🏦': 'banco', '⏻': 'salir', '🧩': 'tablero'
};
export const ESTILOS = { duotono: 'Duotono Reyman', linea: 'Línea técnica', senal: 'Señalética', emoji: 'Emojis (como antes)' };
export const ESTILO_SERIE = 'duotono';
const cache = new Map();
export function svgIcono(k, estilo) {
  const id = k + '|' + estilo; if (cache.has(id)) return cache.get(id);
  const els = G[k]; if (!els) return '';
  const p = (e, a) => '<path d="' + e.d + '" ' + a + '/>';
  let s;
  if (estilo === 'linea') s = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">' +
    els.map(e => p(e, e.w ? 'stroke-width="' + e.w + '" stroke-linecap="round"' : '')).join('') + '</svg>';
  else if (estilo === 'senal') s = '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    els.map(e => e.f ? p(e, 'fill="currentColor" stroke="currentColor" stroke-width="1.2"') : e.k ? p(e, 'class="ico-k" stroke-width="' + (e.w || 1.9) + '"') : p(e, 'stroke="currentColor" stroke-width="' + (e.w || 2.4) + '"')).join('') + '</svg>';
  else s = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    els.map(e => p(e, (e.f ? 'class="ico-r"' : '') + (e.w ? ' stroke-width="' + e.w + '"' : ''))).join('') + '</svg>';
  cache.set(id, s); return s;
}
const RX = new RegExp('(' + Object.keys(EMO).sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\uFE0F?', 'gu');
const SALTAR = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'TITLE', 'svg', 'SVG', 'CODE', 'PRE', 'IFRAME']);
let estilo = ESTILO_SERIE;
function cambiarTexto(t) {
  const v = t.nodeValue; RX.lastIndex = 0;
  if (!v || !RX.test(v)) return;
  for (let e = t.parentNode; e && e !== document.body; e = e.parentNode) if (SALTAR.has(e.nodeName) || e.isContentEditable || (e.dataset && 'noico' in e.dataset)) return;
  const fr = document.createDocumentFragment(); let i = 0; RX.lastIndex = 0; let m;
  while ((m = RX.exec(v))) {
    if (m.index > i) fr.appendChild(document.createTextNode(v.slice(i, m.index)));
    const ic = document.createElement('i'); ic.className = 'ico'; ic.dataset.emo = m[0]; ic.innerHTML = svgIcono(EMO[m[1]], estilo);
    fr.appendChild(ic); i = m.index + m[0].length;
  }
  if (i < v.length) fr.appendChild(document.createTextNode(v.slice(i)));
  t.parentNode.replaceChild(fr, t);
}
function recorrer(raiz) {
  if (estilo === 'emoji' || !raiz) return;
  if (raiz.nodeType === 3) return cambiarTexto(raiz);
  if (raiz.nodeType !== 1 || SALTAR.has(raiz.nodeName)) return;
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT), lista = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) lista.push(n);
  lista.forEach(cambiarTexto);
}
let obs = null, pend = [], prog = false;
export function activarIconos(est) {
  estilo = ESTILOS[est] ? est : ESTILO_SERIE;
  document.documentElement.dataset.iconos = estilo;
  // los ya pintados: se cambian de estilo (o vuelven a ser emoji)
  document.querySelectorAll('i.ico[data-emo]').forEach(ic => { if (estilo === 'emoji') ic.replaceWith(document.createTextNode(ic.dataset.emo)); else ic.innerHTML = svgIcono(EMO[ic.dataset.emo.replace('️', '')], estilo); });
  recorrer(document.body);
  if (obs) return;
  obs = new MutationObserver(ms => {
    if (estilo === 'emoji') return;
    for (const m of ms) { if (m.type === 'characterData') pend.push(m.target); else m.addedNodes.forEach(n => pend.push(n)); }
    if (prog) return; prog = true;
    // en el mismo ciclo, antes de pintar: no se ve el emoji ni un instante
    queueMicrotask(() => { const l = pend; pend = []; prog = false; l.forEach(n => n.isConnected && recorrer(n)); });
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
}
