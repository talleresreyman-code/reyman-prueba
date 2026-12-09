// Líneas plegables para los editores de PRE, albarán y factura (estilo GemiCar):
// cada línea se ve en una fila resumida (tipo, referencia, descripción, cantidad × precio, dto e importe)
// y se abre al pulsarla para editarla. Solo hay una abierta a la vez; la recién añadida se abre sola.
//   filaPlegable(i, abierta, resumenHtml, editorHtml) → html
//   resumenLinea({ tipo: 'mo'|'mat'|'libre'|'sup', ref, desc, cant, precio, dto, importe, aviso }, esc) → html
//   botonesAnadir([{ clave, texto, clase }]) → barra de botones al principio (material / mano de obra diferenciados)
//   engancharPlegables(contenedor, estado) → estado.abierta = índice abierto (o -1); se mantiene al repintar
const eur = n => Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const num = n => { const x = Number(String(n ?? '').replace(',', '.')); return Number.isFinite(x) ? x.toLocaleString('es-ES', { maximumFractionDigits: 3 }) : String(n ?? ''); };
const ICONO = { mo: '🔧', mat: '🔩', libre: '✏️', sup: '📎' };

export function resumenLinea(l, esc) {
  const cant = num(l.cant), precio = Number(String(l.precio ?? 0).replace(',', '.')) || 0, dto = Number(String(l.dto ?? 0).replace(',', '.')) || 0;
  return '<span class="lr-ico lr-' + (l.tipo || 'mat') + '">' + (ICONO[l.tipo] || '🔩') + '</span>' +
    '<span class="lr-txt"><b>' + (l.ref ? '<span class="lr-ref">' + esc(l.ref) + '</span> ' : '') + esc(l.desc || (l.tipo === 'mo' ? 'MANO DE OBRA' : 'Sin descripción')) + '</b>' +
    '<small>' + cant + (l.tipo === 'mo' ? ' h' : ' ud') + ' × ' + eur(precio) + (dto ? ' · −' + num(dto) + ' %' : '') + (l.aviso ? ' · <span class="lr-av">' + esc(l.aviso) + '</span>' : '') + '</small></span>' +
    '<b class="lr-imp">' + (l.importe == null ? '—' : eur(l.importe)) + '</b><span class="lr-flecha">›</span>';
}

export function filaPlegable(i, abierta, resumenHtml, editorHtml) {
  return '<div class="lin-pl' + (abierta ? ' abierta' : '') + '" data-linpl="' + i + '"><button type="button" class="lin-res" data-linab="' + i + '">' + resumenHtml + '</button><div class="lin-ed">' + editorHtml + '</div></div>';
}

export function botonesAnadir(botones) {
  return '<div class="lin-add">' + botones.map(b => '<button type="button" class="bt ' + (b.clase || 'sec') + '" ' + b.attr + '>' + b.texto + '</button>').join('') + '</div>';
}

export function engancharPlegables(cont, estado) {
  if (cont._linPl) { cont._linPl.estado = estado; return; }
  cont._linPl = { estado };
  cont.addEventListener('click', e => {
    const b = e.target.closest('[data-linab]'); if (!b || !cont.contains(b)) return;
    e.stopPropagation();
    const i = Number(b.dataset.linab), st = cont._linPl.estado;
    st.abierta = st.abierta === i ? -1 : i;
    cont.querySelectorAll('[data-linpl]').forEach(d => d.classList.toggle('abierta', Number(d.dataset.linpl) === st.abierta));
    const ab = cont.querySelector('[data-linpl="' + st.abierta + '"] input, [data-linpl="' + st.abierta + '"] select');
    if (ab && ab.focus && window.matchMedia('(pointer:fine)').matches) ab.focus();
  }, true);
}
