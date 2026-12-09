// Botones «Buscar en Docnet» y «Buscar en Partslink24» (22/11/2026). Sin integración: copian el dato al portapapeles
// y abren la web en una pestaña nueva, donde cada usuario tiene su sesión. La app no guarda contraseñas ni lee el catálogo.
// Ninguna de las dos webs acepta búsqueda directa por URL (comprobado el 22/11/2026): por eso se copia y se pega.
//   botonesRecambios({ matricula, vin, ref }, esc) → html
//   engancharRecambios(contenedor, toast) → escucha los clics (una vez por contenedor)
export const WEBS = {
  docnet: { nombre: 'Docnet', url: 'https://b2b.docnet.es/' },
  pl24: { nombre: 'Partslink24', url: 'https://www.partslink24.com/' }
};
const limpio = s => String(s || '').toUpperCase().replace(/[\s.-]/g, '');

export function botonesRecambios({ matricula = '', vin = '', ref = '' } = {}, esc, { mini = false } = {}) {
  const at = 'data-brmat="' + esc(limpio(matricula)) + '" data-brvin="' + esc(limpio(vin)) + '" data-brref="' + esc(String(ref || '').trim()) + '"';
  const c = 'bt sec' + (mini ? ' mini' : '');
  return '<span class="br-rec"><button type="button" class="' + c + '" data-brweb="docnet" ' + at + '>🔎 Buscar en Docnet</button>' +
    '<button type="button" class="' + c + '" data-brweb="pl24" ' + at + '>🔎 Buscar en Partslink24</button></span>';
}

// Qué se copia: la referencia OE si es una línea de material; si no, Partslink24 → bastidor (busca por VIN) y Docnet → matrícula.
// Lo que falte se completa con el otro dato. En el aviso se dice qué se ha copiado.
export function queCopiar(web, { matricula, vin, ref }) {
  if (ref) return { texto: ref, que: 'Referencia ' + ref };
  const orden = web === 'pl24' ? [['VIN', vin], ['Matrícula', matricula]] : [['Matrícula', matricula], ['VIN', vin]];
  const [que, texto] = orden.find(([, v]) => v) || ['', ''];
  return texto ? { texto, que } : null;
}

async function copiar(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {}
  try {
    const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select();
    const ok = document.execCommand('copy'); a.remove(); return ok;
  } catch { return false; }
}

export function engancharRecambios(cont, toast) {
  if (!cont || cont._brRec) return;
  cont._brRec = true;
  cont.addEventListener('click', e => {
    const b = e.target.closest('[data-brweb]'); if (!b || !cont.contains(b)) return;
    e.preventDefault(); e.stopPropagation();
    const w = WEBS[b.dataset.brweb]; if (!w) return;
    const c = queCopiar(b.dataset.brweb, { matricula: b.dataset.brmat, vin: b.dataset.brvin, ref: b.dataset.brref });
    // la pestaña se abre en el mismo clic (si no, el navegador la bloquea) y se copia a la vez
    window.open(w.url, '_blank', 'noopener');
    if (!c) return toast('Sin matrícula ni VIN: se abre ' + w.nombre);
    copiar(c.texto).then(ok => toast(ok ? '📋 ' + c.que + (/^(Matrícula|Referencia)/.test(c.que) ? ' copiada' : ' copiado') + ', pega en el buscador de ' + w.nombre : 'No se pudo copiar: ' + c.texto, ok ? '' : 'err'));
  }, true);
}
