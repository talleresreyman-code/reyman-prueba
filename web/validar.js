// Campos obligatorios o con formato mal (24/11/2026, José): cuando algo no se puede guardar o continuar, además del aviso de abajo,
// se marcan en rojo en la ventana abierta los campos que faltan o están mal, con el motivo y el formato correcto debajo de cada uno,
// y se lleva al primero. Funciona en toda la app sin tocar cada formulario:
//  · el servidor puede decir el campo: { ok:false, error, campo | campos: ['id' | {campo, error, formato}] } (id, name o data-k del campo)
//  · si no lo dice, se busca por el texto del error («Falta el número del albarán» → el campo «Nº de albarán»)
// Lo llaman api() (lib.js) con los errores 4xx de lo que se guarda y toast() (app.js) con los avisos de «Falta / Pon / Escribe / Elige…».
const sinAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const VACIAS = new Set(('falta faltan pon poner escribe escribir elige elegir indica marca marcar anade rellena introduce completa debes hay que tienes es son el la los las lo de del al a un una unos unas ' +
  'y o u en con sin para por que no ni su sus tu tus este esta ese esa valido valida validos validas correcto correcta obligatorio obligatoria al menos ' +
  'se le ya aqui o bien como mas menos solo pulsa toca antes despues encuentro existe esta estan puede puedes').split(' '));
const SINONIMOS = { n: 'numero', no: 'numero', num: 'numero', nº: 'numero', numero: 'numero', movil: 'telefono', tel: 'telefono', telefono: 'telefono', telefonos: 'telefono',
  email: 'correo', mail: 'correo', correo: 'correo', dni: 'nif', cif: 'nif', nie: 'nif', nif: 'nif', mat: 'matricula', matricula: 'matricula', kilometros: 'km', km: 'km',
  ot: 'ot', orden: 'ot', importe: 'importe', euros: 'importe', precio: 'precio', uds: 'unidades', unidades: 'unidades', cantidad: 'unidades', ref: 'referencia', referencia: 'referencia',
  desc: 'descripcion', descripcion: 'descripcion', concepto: 'descripcion', proveedor: 'proveedor', cliente: 'cliente', fecha: 'fecha', dia: 'fecha', hora: 'hora', nombre: 'nombre' };
const tokens = s => sinAcento(String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/\bn\s?[º°]\s*/g, 'numero ').split(/[^a-z0-9ñ]+/)
  .filter(w => w && !VACIAS.has(w)).map(w => SINONIMOS[w] || w);

// Formato correcto según el tipo de campo (o lo que se sabe por su nombre)
export function formatoDe(el) {
  const t = sinAcento([el.id, el.name, el.dataset.k, el.placeholder, etiqueta(el)].join(' '));
  if (el.type === 'date') return 'una fecha: toca el campo y elige el día';
  if (el.type === 'time') return 'una hora: HH:MM (por ejemplo 09:30)';
  if (el.type === 'datetime-local') return 'fecha y hora: elige el día y la hora';
  if (el.type === 'email' || /correo|email/.test(t)) return 'un correo: nombre@dominio.es';
  if (el.type === 'tel' || /movil|telefono|\btel\b/.test(t)) return '9 cifras, sin prefijo (600 123 456) o con él (+34 600 123 456)';
  if (/\bnif\b|\bcif\b|\bdni\b|\bnie\b/.test(t)) return 'DNI 8 números y letra (12345678Z), NIE (X1234567L) o CIF (B12345678)';
  if (/matricula/.test(t)) return 'matrícula: 4 números y 3 letras (1234ABC); las antiguas, como vienen (M1234AB)';
  if (/bastidor|vin\b/.test(t)) return 'bastidor (VIN): 17 letras y números, sin I, O ni Q';
  if (/\bot\b|orden/.test(t)) return 'nº de OT: 1-A-261573 (o solo 261573) o la matrícula';
  if (/\bkm\b|kilomet/.test(t)) return 'solo números, sin puntos (125000)';
  if (/iban/.test(t)) return 'IBAN: ES y 22 números (ES12 3456 7890 1234 5678 9012)';
  if (/\bcp\b|postal/.test(t)) return '5 cifras (28500)';
  if (el.getAttribute('inputmode') === 'decimal' || el.type === 'number') return 'un número; los decimales con coma (12,50)';
  if (el.getAttribute('inputmode') === 'numeric') return 'solo números';
  if (el.pattern) return el.title || 'el formato indicado';
  if (el.tagName === 'SELECT') return 'elige una opción de la lista';
  if (el.type === 'checkbox') return 'marca la casilla';
  return '';
}
function etiqueta(el) {
  const l = el.closest('label');
  let t = l ? [...l.childNodes].filter(n => n.nodeType === 3 || (n.nodeType === 1 && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(n.tagName))).map(n => n.textContent).join(' ') : '';
  if (!t && el.id) { const f = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (f) t = f.textContent; }
  return [t, el.getAttribute('aria-label'), el.title].filter(Boolean).join(' ');
}
const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
// La ventana que está delante: la última hoja abierta con campos; si no, la pantalla
function contenedor() {
  const capas = [...document.body.children].filter(el => el.nodeType === 1 && visible(el) && el.querySelector('input, select, textarea') && !/^(SCRIPT|STYLE)$/.test(el.tagName));
  const hojas = capas.filter(el => /hoja|otf|modal|capa|panel/.test(el.className || ''));
  return hojas[hojas.length - 1] || document.getElementById('app') || document.body;
}
const camposDe = raiz => [...raiz.querySelectorAll('input, select, textarea')].filter(el => visible(el) && !el.disabled && !el.readOnly && !['hidden', 'search', 'file', 'button', 'submit'].includes(el.type));

export function buscarCampos(error, raiz = contenedor()) {
  const tk = tokens(error); if (!tk.length) return [];
  const lista = camposDe(raiz).map(el => {
    const ct = new Set(tokens([etiqueta(el), el.placeholder, el.id, el.name, el.dataset.k].join(' ')));
    if (el.type === 'date' || el.type === 'datetime-local') ct.add('fecha');
    if (el.type === 'time') ct.add('hora');
    // la primera palabra con sentido es lo que falta («Falta la FECHA del albarán»): pesa más que el resto
    let p = 0;
    tk.forEach((w, i) => { const k = i === 0 ? 3 : 1;
      if (ct.has(w)) p += 2 * k; else if (w.length >= 5 && [...ct].some(c => c.length >= 5 && (c.startsWith(w.slice(0, 5)) || w.startsWith(c.slice(0, 5))))) p += k; });
    return { el, p };
  }).filter(x => x.p > 0);
  if (!lista.length) return [];
  const max = Math.max(...lista.map(x => x.p));
  const mejores = lista.filter(x => x.p === max).map(x => x.el);
  // demasiados empatados (líneas de una tabla…): solo los vacíos; si siguen siendo muchos, no se marca nada
  const vacios = mejores.filter(el => el.type === 'checkbox' ? !el.checked : !String(el.value || '').trim());
  const out = mejores.length <= 3 ? mejores : vacios.length && vacios.length <= 3 ? vacios : [];
  return out;
}

export function limpiar(raiz = document) { raiz.querySelectorAll('.campo-err').forEach(x => x.remove()); raiz.querySelectorAll('.campo-mal').forEach(x => x.classList.remove('campo-mal')); }
function marcar(el, motivo, formato) {
  el.classList.add('campo-mal');
  const sitio = el.closest('label') || el;
  let nota = sitio.nextElementSibling && sitio.nextElementSibling.classList.contains('campo-err') ? sitio.nextElementSibling : null;
  if (!nota) { nota = document.createElement('div'); nota.className = 'campo-err'; sitio.insertAdjacentElement('afterend', nota); }
  nota.textContent = '';
  const b = document.createElement('b'); b.textContent = '⚠️ ' + motivo; nota.appendChild(b);
  if (formato) { const s = document.createElement('span'); s.textContent = ' · Formato: ' + formato; nota.appendChild(s); }
  const quitar = () => { el.classList.remove('campo-mal'); if (nota.isConnected) nota.remove(); el.removeEventListener('input', quitar); el.removeEventListener('change', quitar); };
  el.addEventListener('input', quitar); el.addEventListener('change', quitar);
}

let ultimo = { t: '', en: 0 };
// error: el texto del aviso. campos (opcional, del servidor): ['id'] o [{ campo, error, formato }]
export function senalar(error, campos) {
  const ahora = Date.now();
  if (!error || (ultimo.t === error && ahora - ultimo.en < 1500)) return 0;
  ultimo = { t: error, en: ahora };
  const raiz = contenedor();
  limpiar(raiz);
  const marcados = [];
  for (const c of [].concat(campos || []).filter(Boolean)) {
    const k = typeof c === 'string' ? c : c.campo;
    const el = raiz.querySelector('#' + CSS.escape(k)) || raiz.querySelector('[name="' + CSS.escape(k) + '"], [data-k="' + CSS.escape(k) + '"]');
    if (el && visible(el)) { marcar(el, (c && c.error) || error, (c && c.formato) || formatoDe(el)); marcados.push(el); }
  }
  if (!marcados.length) for (const el of buscarCampos(error, raiz)) { marcar(el, error, formatoDe(el)); marcados.push(el); }
  if (marcados.length) {
    const el = marcados[0];
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { el.scrollIntoView(); }
    if (el.type !== 'date' && el.tagName !== 'SELECT') setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) {} }, 250);
  }
  return marcados.length;
}

// ¿Es un aviso de dato que falta o está mal? (para el toast)
export const esAvisoDeDato = t => /^(⚠️\s*)?(falta|faltan|pon |escribe|elige|indica|marca (la|las|el|los)|añade|rellena|introduce|completa)\b|no (es|son|parece) (un |una )?v[aá]lid|formato|obligatori|debe(s)? (tener|ser|llevar)|no cuadra|demasiado (largo|corto)|incorrect/i.test(String(t || '').trim());
