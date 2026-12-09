// App Reyman · armazón: entrada con PIN, menú de módulos según el rol, notificaciones push
import { api, esc, leer, guardar, tabletToken, esNativa, vistaGuardada, modoActual, modoForzado, aplicarModo } from './lib.js';
import { mostrarAcuerdo } from './acuerdo.js';
import { activarVisorNativo } from './visor.js';
import { activarImprimir } from './imprimir.js';
import { mostrarMfa } from './mfa.js';
import { hojaOrden } from './orden.js';
import { activarLlamarFijo } from './llamar-fijo.js';
import { arrancarTelefono } from './telefono-vivo.js';
import { activarIconos, ESTILOS, ESTILO_SERIE, svgIcono } from './iconos.js';

const ICONOS = { people: '👥', wrench: '🧰', archive: '🗄️', tag: '🏷️', clip: '🗂️', table: '📑', cash: '💵', bank: '🏦', box: '📦', cita: '🗓️', plan: '📋', jornada: '🕘', clock: '⏱️', chat: '💬', bell: '🔔', car: '🚗', settings: '⚙️', calendar: '📅', file: '🧾', users: '👥', chart: '📊', help: '❓', phone: '📞', user: '👤', book: '📚', money: '💶', search: '🔍', diag: '🩺', firma: '✍️', check: '✅' };
const $ = id => document.getElementById(id);
// el contenido se desplaza dentro de <main>; la ventana siempre queda arriba (iOS la mueve al abrir el teclado)
const arriba = () => { $('main').scrollTop = 0; window.scrollTo(0, 0); };
const recolocar = () => { if (window.scrollY) window.scrollTo(0, 0); };
document.addEventListener('focusout', () => setTimeout(recolocar, 60));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => setTimeout(recolocar, 60));
window.addEventListener('orientationchange', () => setTimeout(recolocar, 300));
// Ventanas (hojas que se cierran al tocar fuera): si se pulsa dentro (p. ej. para seleccionar un texto o un número) y se
// suelta fuera, el navegador manda el «clic» al fondo y la ventana se cerraba. Ese clic se anula: solo cierra un toque que
// empieza y acaba en el fondo, y nunca con texto seleccionado.
let pulsadoEn = null;
document.addEventListener('pointerdown', e => { pulsadoEn = e.target; }, true);
document.addEventListener('click', e => {
  const t = e.target;
  if (!t || t.parentElement !== document.body || t.id === 'main') return;   // solo el fondo de una ventana
  if (t.tagName === 'INPUT' || t.tagName === 'LABEL') return;   // 26/11/2026: los selectores de fotos viven en el <body>; anular su clic impedía abrir la cámara y la galería
  const sel = (window.getSelection && String(window.getSelection())) || '';
  if ((pulsadoEn && pulsadoEn !== t) || sel.trim()) { e.stopPropagation(); e.preventDefault(); }
}, true);
activarVisorNativo(); // app instalada: documentos y descargas en un visor propio
activarImprimir(document.body, t => toast(t)); // botones «🖨️ Imprimir» de los documentos
const st = { yo: null, modulos: [], taller: null, actual: null, montado: null, timer: null, tablet: null, menu: null, enMas: [], badges: {} };

/* ---------- Modo tablet ----------
   La tablet del taller se autoriza abriendo una vez el enlace /tablet#<token> de Ajustes → Tablets.
   Desde ahí: entran solo mecánicos (nombre + PIN), sin notificaciones personales, la pantalla no se apaga
   y la sesión se cierra sola tras unos segundos sin tocar. */
let activandoTablet = false;
if (location.pathname.replace(/\/$/, '') === '/tablet') {
  const tk = location.hash.slice(1);
  if (/^tab_[\w-]{20,}$/.test(tk)) { guardar('rey_tablet', tk); activandoTablet = true; }
  history.replaceState(null, '', '/');
}
const esTablet = () => !!tabletToken();
document.body.classList.toggle('modo-tablet', esTablet());

/* ---------- Avisos flotantes ---------- */
let tt = null;
export function toast(txt, deshacer) {
  if (typeof deshacer !== 'function') deshacer = null;   // toast(texto, 'err'): solo el texto
  $('toastTxt').textContent = txt;
  const b = $('toastBtn');
  if (deshacer) { b.classList.remove('hide'); b.onclick = () => { $('toast').classList.remove('ver'); deshacer(); }; } else b.classList.add('hide');
  $('toast').classList.add('ver'); clearTimeout(tt);
  // aviso de un dato que falta o está mal: además, se marca el campo (validar.js)
  if (!deshacer) import('./validar.js').then(m => { if (m.esAvisoDeDato(txt)) setTimeout(() => m.senalar(txt), 30); }).catch(() => {});
  tt = setTimeout(() => $('toast').classList.remove('ver'), deshacer ? 5000 : 3200);
}

/* ---------- Entrada ---------- */
let pin = '', modo = 'entrar', primerPin = '', quien = null, codigoAlta = '', enTablet = false;
async function pantallaLogin() {
  $('app').classList.add('hide'); $('login').classList.remove('hide');
  $('pinBox').classList.add('hide'); $('gente').classList.remove('hide'); $('lTit').textContent = '¿Quién eres?';
  $('gente').innerHTML = '<div style="opacity:.6;text-align:center">Cargando…</div>';
  try {
    const r = await api('GET', '/api/publico');
    if (r.tabletInvalida) { guardar('rey_tablet', null); document.body.classList.remove('modo-tablet'); toast('Esta tablet ya no está autorizada. Pide en oficina que la vuelvan a autorizar.'); }
    if (r.taller) $('lLogo').textContent = r.taller.nombre.toUpperCase();
    $('lTablet').classList.toggle('hide', !r.tablet); if (r.tablet) $('lTablet').textContent = '📱 ' + r.tablet.nombre + ' · toca tu nombre';
    enTablet = !!r.tablet;
    if (r.tablet) despierta();
    $('gente').innerHTML = '';
    r.usuarios.forEach(u => {
      const b = document.createElement('button');
      b.innerHTML = esc(u.nombre) + (u.prueba ? ' 🧪' : '') + '<small>' + (u.prueba ? 'Prueba' : u.tienePin ? 'Entrar' : 'Primera vez') + '</small>';
      b.onclick = () => elegir(u);
      $('gente').appendChild(b);
    });
  } catch (e) { $('gente').innerHTML = '<div class="err">Sin conexión con el servidor</div>'; }
}
function elegir(u) {
  quien = u; pin = ''; primerPin = ''; codigoAlta = '';
  // Primera vez fuera de la tablet del taller: antes del PIN, el código de alta que da oficina
  modo = u.tienePin ? 'entrar' : enTablet ? 'crear' : 'codigo';
  $('gente').classList.add('hide'); $('pinBox').classList.remove('hide'); $('lErr').textContent = '';
  $('lTit').textContent = u.tienePin ? 'Hola, ' + u.nombre + '. Tu PIN' : modo === 'codigo' ? 'Hola, ' + u.nombre + '. Escribe el código de alta que te da oficina (6 números)' : 'Hola, ' + u.nombre + '. Elige un PIN de 4 a 6 números';
  pintarPin();
}
function pintarPin() { let h = ''; for (let i = 0; i < Math.max(4, pin.length); i++) h += '<i class="' + (i < pin.length ? 'on' : '') + '"></i>'; $('puntos').innerHTML = h; }
(function teclado() {
  $('tecl').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map(k => '<button data-k="' + k + '" class="' + (k === '⌫' ? 'x' : k === 'OK' ? 'okb' : '') + '">' + k + '</button>').join('');
  $('tecl').addEventListener('click', e => {
    const k = e.target.getAttribute('data-k'); if (!k) return;
    if (k === '⌫') pin = pin.slice(0, -1); else if (k === 'OK') return enviarPin(); else if (pin.length < 6) pin += k;
    $('lErr').textContent = ''; pintarPin();
  });
  $('volver').onclick = pantallaLogin;
})();
async function enviarPin() {
  if (modo === 'codigo') {
    if (pin.length !== 6) { $('lErr').textContent = 'El código tiene 6 números'; return; }
    codigoAlta = pin; pin = ''; modo = 'crear'; pintarPin(); $('lTit').textContent = 'Ahora elige tu PIN de 4 a 6 números'; return;
  }
  if (pin.length < 4) { $('lErr').textContent = 'Mínimo 4 números'; return; }
  if (modo === 'crear') {
    if (!primerPin) { primerPin = pin; pin = ''; pintarPin(); $('lTit').textContent = 'Repite el PIN'; return; }
    if (primerPin !== pin) { primerPin = ''; pin = ''; pintarPin(); $('lErr').textContent = 'No coinciden. Empieza otra vez'; $('lTit').textContent = 'Elige un PIN de 4 a 6 números'; return; }
  }
  $('pinBox').classList.add('cargando');
  const r = await api('POST', modo === 'crear' ? '/api/crear-pin' : '/api/entrar', Object.assign({ usuario: quien.usuario, pin }, modo === 'crear' && codigoAlta ? { codigo: codigoAlta } : {})).catch(() => ({ ok: false, error: 'Sin conexión' }));
  $('pinBox').classList.remove('cargando');
  if (r.ok) return arrancar();
  if (r.tabletInvalida) { guardar('rey_tablet', null); document.body.classList.remove('modo-tablet'); }
  pin = ''; primerPin = ''; pintarPin(); $('lErr').textContent = r.error || 'Error';
  if (r.necesitaCodigo) { modo = 'codigo'; codigoAlta = ''; $('lTit').textContent = 'Escribe el código de alta que te da oficina (6 números)'; return; }
  if (r.crearPin) { modo = enTablet ? 'crear' : 'codigo'; codigoAlta = ''; $('lTit').textContent = modo === 'codigo' ? 'Escribe el código de alta que te da oficina (6 números)' : 'Elige un PIN de 4 a 6 números'; }
}

/* ---------- Armazón ---------- */
// Solo se vuelve a subdominios del propio taller (nunca a otra web)
function irAVolver() {
  let v = null;
  try { v = new URLSearchParams(location.search).get('volver'); } catch (e) { v = null; }
  if (!v) return false;
  let u;
  try { u = new URL(v); } catch (e) { return false; }
  const base = location.hostname.split('.').slice(-2).join('.');
  if (u.protocol !== 'https:' || u.hostname === location.hostname || !(u.hostname === base || u.hostname.endsWith('.' + base))) return false;
  history.replaceState(null, '', location.pathname + location.hash);
  location.href = u.href;
  return true;
}

async function arrancar() {
  // al autorizar la tablet se cierra cualquier sesión que hubiera abierta en este navegador
  if (activandoTablet) { activandoTablet = false; await api('POST', '/api/salir', {}).catch(() => { }); toast('Tablet del taller activada ✅'); }
  const r = await api('GET', '/api/yo').catch(() => null);
  if (!r || !r.ok) return pantallaLogin();
  // en la tablet solo valen sesiones abiertas desde la propia tablet
  if (esTablet() && !r.tablet) { await api('POST', '/api/salir', {}).catch(() => { }); return pantallaLogin(); }
  // Administración y oficina: verificación en dos pasos antes de nada
  if (r.mfa) {
    clearInterval(st.timer);
    $('login').classList.add('hide'); $('app').classList.remove('hide'); $('tabs').classList.add('hide');
    $('quien').textContent = r.yo.nombre; $('modTit').textContent = 'Verificación en dos pasos'; $('bAyuda').classList.add('hide');
    await mostrarMfa($('main'), r.mfa, { api, esc, toast, salir: () => salir() });
    return arrancar();
  }
  st.yo = r.yo; st.modulos = r.modulos; st.taller = r.taller; activarIconos(((r.yo || {}).prefs || {}).iconos || ESTILO_SERIE); st.pushServidor = r.push; st.pushNativo = !!r.pushNativo; st.tablet = r.tablet || null;
  $('bAvisosPush').classList.toggle('hide', !!st.tablet);
  $('login').classList.add('hide'); $('app').classList.remove('hide');
  $('quien').textContent = r.yo.nombre + (r.yo.prueba ? ' · 🧪 PRUEBA' : '');
  // Si ya no puede usar la vista MEC (p. ej. otro usuario en este aparato), vuelve a la suya
  if (vistaGuardada() === 'mec' && !r.yo.puedeVista) { guardar('rey_vista', null); return location.reload(); }
  pintarVistaModo();
  $('marcaTxt').textContent = ((r.taller.marca && r.taller.marca.nombreCorto) ? r.taller.marca.nombreCorto.charAt(0) + r.taller.marca.nombreCorto.slice(1).toLowerCase() : 'Reyman') + ' App';
  // La Ayuda va en la cabecera (❓), no en el menú de abajo
  $('bAyuda').classList.toggle('hide', !st.modulos.some(m => m.id === 'ayuda'));
  const menu = st.modulos.filter(m => m.id !== 'ayuda');
  st.menu = menu; pintarMenu();
  $('tabs').classList.toggle('hide', menu.length < 2);
  // Acuerdo de uso: hay que firmarlo antes de usar la app
  const ac = await api('GET', '/api/acuerdo').catch(() => null);
  if (ac && ac.ok && ac.pendiente) {
    $('tabs').classList.add('hide'); $('modTit').textContent = 'Acuerdo de uso';
    await mostrarAcuerdo($('main'), ac, { api, esc, toast });
    $('tabs').classList.toggle('hide', menu.length < 2); arriba();
  }
  // Vuelta a otra app del taller tras entrar (p. ej. Reyman Diag: ?volver=https://diag.talleresreyman.es/...)
  if (!st.tablet && irAVolver()) return;
  registrarSW();
  if (st.tablet) { $('banner').classList.add('hide'); vigilarInactividad(); despierta(); }
  else if (esNativa()) pushNativo(true);
  else revisarPush();
  // en la tablet cada uno empieza siempre en el Taller (no se recuerda el módulo del anterior)
  const inicio = st.tablet ? (st.modulos.some(m => m.id === 'taller') ? 'taller' : st.modulos[0] && st.modulos[0].id) : (location.hash.replace(/^#\//, '').split('/')[0] || leer('rey_mod') || (st.modulos[0] && st.modulos[0].id));
  irA(inicio);
  arrancarPuestoFirma();
  if (!st.tablet) activarLlamarFijo({ api, toast });   // teléfonos pulsables: «☎️ Desde el fijo» o «📱 Desde este dispositivo»
  if (!st.tablet) arrancarTelefono(ctx);              // 28/11/2026: la ventanita del fijo de cada uno (telefono-vivo.js)
  clearInterval(st.timer);
  st.timer = setInterval(() => { if (!document.hidden) { insignias(); comprobarVersion(); } }, 30000);
  insignias();
  comprobarVersion(true);
}

/* ---------- Barra: vista ADM · MEC y modo PC · Tablet · Móvil (30/11/2026) ----------
   ADM/MEC: mismo usuario; en MEC la app pide los datos con la cabecera x-vista: mec y el servidor deja solo los permisos de mecánico.
   Modo: se pone solo según el ancho de la pantalla; tocando PC, Tablet o Móvil se fija en este aparato (otra vez el mismo: automático). */
const MODOS = [['pc', '🖥️', 'PC'], ['tablet', '▭', 'Tablet'], ['movil', '📱', 'Móvil']];
function pintarVistaModo() {
  const el = $('vmodo'); if (!el) return;
  const m = modoActual(), f = modoForzado(), v = vistaGuardada();
  el.innerHTML = (st.yo && st.yo.puedeVista && !st.tablet ? '<div class="vm-seg" role="group" aria-label="Vista"><button data-vvista="adm" class="' + (v === 'adm' ? 'on' : '') + '" title="Vista de administración">ADM</button><button data-vvista="mec" class="' + (v === 'mec' ? 'on' : '') + '" title="Ver la app como un mecánico">MEC</button></div>' : '') +
    '<div class="vm-seg vm-modos" role="group" aria-label="Tamaño de pantalla">' + MODOS.map(([k, ic, t]) => '<button data-vmodo="' + k + '" class="' + (m === k ? 'on' : '') + (f === k ? ' fijo' : '') + '" title="' + t + (f === k ? ' (fijado en este aparato; toca otra vez para automático)' : m === k ? ' (automático)' : '') + '"><span class="vm-ic">' + ic + '</span><span class="vm-t">' + t + '</span></button>').join('') + '</div>';
}
document.addEventListener('click', e => {
  let b;
  if ((b = e.target.closest && e.target.closest('[data-vvista]'))) {
    if (b.dataset.vvista === vistaGuardada()) return;
    guardar('rey_vista', b.dataset.vvista === 'mec' ? 'mec' : null);
    toast(b.dataset.vvista === 'mec' ? 'Vista de mecánico' : 'Vista de administración');
    return setTimeout(() => location.reload(), 300);
  }
  if ((b = e.target.closest && e.target.closest('[data-vmodo]'))) {
    // en el móvil solo se ve el modo actual: el primer toque enseña los tres
    const g = b.closest('.vm-modos');
    if (document.body.classList.contains('modo-movil') && g && !g.classList.contains('abierto')) { g.classList.add('abierto'); return; }
    guardar('rey_modo', modoForzado() === b.dataset.vmodo ? null : b.dataset.vmodo);
    aplicarModo(); pintarVistaModo(); window.dispatchEvent(new Event('rey:modo'));
  }
});
aplicarModo();
window.addEventListener('resize', () => { const a = document.body.className; aplicarModo(); if (document.body.className !== a) { pintarVistaModo(); window.dispatchEvent(new Event('rey:modo')); } });

/* ---------- Versión: aviso de versión nueva y recarga forzada desde Ajustes ---------- */
let ultimaVersion = 0;
async function comprobarVersion(inicio) {
  if (!inicio && Date.now() - ultimaVersion < 25000) return;
  ultimaVersion = Date.now();
  const r = await fetch('/api/version', { cache: 'no-store' }).then(x => x.json()).catch(() => null);
  if (!r || !r.ok) return;
  if (inicio || !st.version) { st.version = r.version; if (r.forzar && leer('rey_forzar') !== r.forzar) guardar('rey_forzar', r.forzar); return; }
  if (r.forzar && r.forzar !== leer('rey_forzar')) { guardar('rey_forzar', r.forzar); toast('Actualizando la app…'); return setTimeout(recargar, 800); }
  if (r.version !== st.version) avisoVersion();
}
function recargar() {
  // vuelve a pedir todo al servidor (sin caché) y abre la app de nuevo en el mismo módulo
  try { caches && caches.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {}); } catch (e) {}
  location.reload();
}
function avisoVersion() {
  if ($('aVersion')) return;
  const d = document.createElement('div');
  d.id = 'aVersion'; d.className = 'aversion';
  d.innerHTML = '<span>🔄 Hay una versión nueva de la app</span><button class="bt pri">Actualizar</button>';
  d.querySelector('button').onclick = recargar;
  document.body.appendChild(d);
}

// Puesto de firma con la Wacom (25/11/2026): si este PC está activado como puesto (OFICINA 3), trabaja en segundo plano
// en cualquier pantalla de la app, aunque se cambie de pestaña o se minimice Chrome (firma-puesto.js)
let puestoFirma = null;
function arrancarPuestoFirma() {
  if (st.tablet || leer('rey_firma_puesto_on') !== '1' || !ctx.puede('firma.puesto')) return;
  import('/firma-puesto.js').then(m => { puestoFirma = m; m.arrancarPuesto(ctx); }).catch(e => console.error('puesto de firma', e));
}

async function irA(id) {
  const m = st.modulos.find(x => x.id === id) || st.modulos[0];
  if (!m) { $('main').innerHTML = '<div class="vacio"><b>🔒</b>Tu usuario no tiene ningún módulo asignado.<br>Pide a administración que te lo active.</div>'; return; }
  if (st.montado && st.montado.destroy) st.montado.destroy();
  st.actual = m.id; if (!st.tablet) guardar('rey_mod', m.id);
  if (location.hash !== '#/' + m.id && !location.hash.startsWith('#/' + m.id + '/')) history.replaceState(null, '', '#/' + m.id);
  if (st.menu) pintarMenu();
  $('bAyuda').classList.toggle('on', m.id === 'ayuda');
  $('modTit').textContent = m.titulo;
  $('main').innerHTML = '<div class="vacio">Cargando…</div>';
  // 04/12/2026: cada pantalla se monta en su propio contenedor. Si mientras carga (servidor lento) se cambia a otra, la que
  // llega tarde pinta en un contenedor que ya no está y se desmonta sola: antes tapaba la pantalla nueva (Avisos → Taller)
  // y dejaba sus refrescos automáticos funcionando por detrás (la app se iba volviendo lenta).
  const tok = st.navTok = (st.navTok || 0) + 1;
  st.montado = null;
  try {
    const mod = await import('/modules/' + m.id + '.js');
    if (tok !== st.navTok) return;
    const host = document.createElement('div'); host.className = 'mod-host';
    $('main').innerHTML = ''; $('main').appendChild(host);
    const montado = await mod.default.mount(host, ctx);
    if (tok !== st.navTok || !host.isConnected) { if (montado && montado.destroy) try { montado.destroy(); } catch (e) { } return; }
    st.montado = montado;
  } catch (e) {
    console.error(e);
    if (tok === st.navTok) $('main').innerHTML = '<div class="vacio"><b>⚠️</b>No se pudo abrir este módulo.</div>';
  }
}

/* ---------- Menú de abajo ----------
   Si caben todos (pantalla ancha o pocos módulos), salen todos. Si no, los de abajo de cada uno + «☰ Más».
   Personalizar (22/11/2026): cada usuario ordena los de abajo, deja otros en «Más» y oculta los que no usa; se guarda
   en el servidor (sirve en todos sus dispositivos). Si no ha tocado nada, el orden de su rol (lo fija administración). */
const FAV_BASE = ['avisos', 'taller', 'clientes', 'citas', 'plan', 'jornada', 'personal', 'tiempos', 'revisiones', 'biblioteca'];
const huecosMenu = () => Math.max(4, Math.min(12, Math.floor(window.innerWidth / 78)));
function prefsMenu() {
  const y = st.yo || {}, p = y.prefs || {}, r = y.prefsRol || {};
  const antiguo = String(leer('rey_menu') || '').split(',').filter(Boolean);   // lo elegido antes en este dispositivo
  return { abajo: p.menu || (antiguo.length ? antiguo : r.menu || FAV_BASE), ocultos: p.ocultos || r.ocultos || [], propio: !!p.menu };
}
// los de abajo (en su orden), sin pasar de n
function favoritos(menu, n) {
  const ids = menu.map(m => m.id), pm = prefsMenu();
  let f = pm.abajo.filter(id => ids.includes(id) && !pm.ocultos.includes(id));
  if (!f.length) f = FAV_BASE.filter(id => ids.includes(id));
  // 25/11/2026: «Clientes y coches» sale abajo, junto a Taller, también a quien ya tenía su barra ordenada (si no lo ha ocultado)
  if (ids.includes('clientes') && !f.includes('clientes') && !pm.ocultos.includes('clientes') && !pm.abajo.includes('clientes')) { const i = f.indexOf('taller'); f.splice(i >= 0 ? i + 1 : 0, 0, 'clientes'); }
  return f.slice(0, n);
}
function botonMenu(m) {
  const b = st.badges[m.id] || {};
  return '<button data-mod="' + m.id + '"' + (st.actual === m.id ? ' class="on"' : '') + '><span class="ic">' + (ICONOS[m.icono] || '•') + '</span><span class="tx">' + esc(m.corto || m.titulo) + '</span>' +
    '<span class="badge' + (b.n ? '' : ' hide') + (b.color === 'amb' ? ' amb' : '') + '" id="badge-' + m.id + '">' + (b.n ? (b.n > 99 ? '99+' : b.n) : '') + '</span></button>';
}
function pintarMenu() {
  const menu = st.menu || [], cap = huecosMenu(), pm = prefsMenu();
  const vis = menu.filter(m => !pm.ocultos.includes(m.id));
  const orden = [...favoritos(menu, 99), ...vis.map(m => m.id)].filter((id, i, a) => a.indexOf(id) === i);
  if (vis.length <= cap && vis.length === menu.length) { st.enMas = []; $('tabs').innerHTML = orden.map(id => botonMenu(menu.find(m => m.id === id))).join(''); $('tabs').classList.remove('conmas'); return; }
  const fav = favoritos(menu, cap - 1);
  st.enMas = menu.filter(m => !fav.includes(m.id)).map(m => m.id);
  const nMas = st.enMas.reduce((a, id) => a + ((st.badges[id] || {}).n || 0), 0);
  $('tabs').innerHTML = fav.map(id => botonMenu(menu.find(m => m.id === id))).join('') +
    '<button data-mas="1"' + (st.enMas.includes(st.actual) ? ' class="on"' : '') + '><span class="ic">☰</span><span class="tx">' + (st.enMas.includes(st.actual) ? esc((menu.find(m => m.id === st.actual) || {}).corto || (menu.find(m => m.id === st.actual) || {}).titulo || 'Más') : 'Más') + '</span>' +
    '<span class="badge' + (nMas ? '' : ' hide') + '">' + (nMas > 99 ? '99+' : nMas) + '</span></button>';
  $('tabs').classList.add('conmas');
}
async function guardarPrefs(cambios) {
  const r = await api('PUT', '/api/yo/preferencias', cambios).catch(() => null);
  if (!r || !r.ok) { toast((r && r.error) || 'No se pudo guardar'); return false; }
  st.yo.prefs = r.prefs; guardar('rey_menu', null); return true;
}
function personalizarMenu() {
  const menu = st.menu || [], cap = huecosMenu() - 1, pm = prefsMenu();
  hojaOrden({ api, toast, esc, admin: (st.yo.permisos || []).some(p => p === '*' || p === 'admin.usuarios' || p === 'admin.*') }, { titulo: '✏️ Personalizar la barra de abajo', nota: 'Los de arriba salen abajo en ese orden (caben ' + cap + ' en esta pantalla); el resto, en «☰ Más». Los ocultos solo salen al final de «Más».',
    items: menu.map(m => ({ id: m.id, t: m.titulo, ic: ICONOS[m.icono] || '•' })), abajo: favoritos(menu, 99), ocultos: pm.ocultos, max: 0,
    alGuardar: async (A, O) => { const ok = await guardarPrefs(A === null ? { menu: null, ocultos: null } : { menu: A, ocultos: O }); if (ok) pintarMenu(); return ok; },
    alRol: (rol, A, O) => api('PUT', '/api/admin/preferencias-rol', { rol, menu: A, ocultos: O }).catch(() => null) });
}
function hojaMas() {
  const menu = st.menu || [], pm = prefsMenu();
  const vis = menu.filter(m => !pm.ocultos.includes(m.id)), ocu = menu.filter(m => pm.ocultos.includes(m.id));
  const capa = document.createElement('div'); capa.className = 'pa-hoja menu-mas';
  const boton = m => { const b = st.badges[m.id] || {};
    return '<button data-mmir="' + m.id + '" class="' + (st.actual === m.id ? 'on' : '') + '"><span class="ic">' + (ICONOS[m.icono] || '•') + '</span><span class="tx">' + esc(m.titulo) + '</span>' +
      (b.n ? '<span class="badge' + (b.color === 'amb' ? ' amb' : '') + '">' + (b.n > 99 ? '99+' : b.n) + '</span>' : '') + '</button>'; };
  capa.innerHTML = '<div><div class="mm-cab"><h3>Todos los apartados</h3><button class="bt sec" data-mmico="1">🎨 Iconos</button><button class="bt sec" data-mmedit="1">✏️ Personalizar</button></div>' +
    '<div class="mm-grid">' + vis.map(boton).join('') + '</div>' +
    (ocu.length ? '<div class="otf-tit" style="margin-top:10px">Ocultos</div><div class="mm-grid">' + ocu.map(boton).join('') + '</div>' : '') + '</div>';
  capa.addEventListener('click', e => {
    let t;
    if (e.target === capa) return capa.remove();
    if ((t = e.target.closest('[data-mmir]'))) { capa.remove(); irA(t.dataset.mmir); arriba(); return; }
    if (e.target.closest('[data-mmedit]')) { capa.remove(); return personalizarMenu(); }
    if (e.target.closest('[data-mmico]')) { capa.remove(); return elegirIconos(); }
  });
  document.body.appendChild(capa);
}
// 04/12/2026: cada usuario elige el estilo de los iconos (se guarda en sus preferencias y vale en todos sus dispositivos)
function elegirIconos() {
  const act = ((st.yo.prefs || {}).iconos) || ESTILO_SERIE;
  const muestra = ['taller', 'avisos', 'citas', 'coche', 'factura', 'enviar', 'llamar'];
  const EMOS = ['🔧', '🔔', '📅', '🚗', '🧾', '📤', '📞'];
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  capa.innerHTML = '<div><h3>🎨 Estilo de los iconos</h3><p style="color:var(--mut);margin:0 0 10px">Solo cambia cómo los ves tú; cada uno elige el suyo.</p>' +
    Object.entries(ESTILOS).map(([k, t]) => '<button class="ico-op' + (k === act ? ' on' : '') + '" data-icoest="' + k + '"><b>' + esc(t) + (k === ESTILO_SERIE ? ' <small>(de serie)</small>' : '') + '</b>' +
      '<span class="ico-mu" data-noico="1">' + muestra.map((m, i) => k === 'emoji' ? '<span>' + EMOS[i] + '</span>' : '<i class="ico" data-icoest-' + k + '>' + svgIcono(m, k) + '</i>').join('') + '</span></button>').join('') +
    '<button class="bt sec" data-icox="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-icox]')) return capa.remove();
    const b = e.target.closest('[data-icoest]'); if (!b) return;
    const k = b.dataset.icoest;
    activarIconos(k); st.yo.prefs = Object.assign({}, st.yo.prefs, { iconos: k });
    capa.querySelectorAll('.ico-op').forEach(x => x.classList.toggle('on', x === b));
    const r = await api('PUT', '/api/yo/preferencias', { iconos: k }).catch(() => null);
    toast(r && r.ok ? 'Iconos: ' + ESTILOS[k] : 'No se pudo guardar');
  });
  document.body.appendChild(capa);
}
let tMenu = null;
window.addEventListener('resize', () => { clearTimeout(tMenu); tMenu = setTimeout(() => { if (st.menu) pintarMenu(); }, 200); });

// Contexto que reciben los módulos
const ctx = {
  api, toast, esc,
  get yo() { return st.yo; },
  get taller() { return st.taller; },
  get modulos() { return st.modulos; },
  // lo que va detrás del módulo en la dirección (#/plan/ajustes → 'ajustes'): enlaces directos desde Ajustes → Inicio
  get subruta() { return decodeURIComponent(location.hash.replace(/^#\/[^/]*\/?/, '')); },
  puede(p) { const ps = st.yo.permisos || []; return ps.includes('*') || ps.includes(p) || ps.includes(p.split('.')[0] + '.*'); },
  insignia(id, n, color) { st.badges[id] = { n: Number(n) || 0, color }; if (st.menu) pintarMenu(); },
  salir: () => salir(true)
};

// Cabecera: reloj y fichajes en marcha (los míos y, si veo los de todos, quién trabaja y en qué coche)
const dur = d => { const m = Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 60000)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
async function cabecera() {
  const r = await api('GET', '/api/cabecera').catch(() => null);
  st.cab = r && r.ok ? r : null; pintarCab();
}
function pintarCab() {
  const el = $('cab'); if (!el) return;
  const c = st.cab, h = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const chip = (txt, cls, ot) => '<button class="cchip ' + (cls || '') + '"' + (ot ? ' data-cabot="' + esc(ot) + '"' : '') + '>' + txt + '</button>';
  let html = '<span class="cchip reloj">🕗 ' + h + '</span>';
  if (c && c.mio !== undefined && !c.equipo) html += c.mio ? chip('🔧 ' + esc(c.mio.np ? 'Sin OT' : c.mio.mat || c.mio.ot_num) + ' · ' + dur(c.mio.inicio), 'on', c.mio.np ? 'NP' : c.mio.ot_id) : chip('⏸ Sin fichar', 'off');
  if (c && c.equipo) html += c.equipo.map(p => p.activo
    ? chip('<b>' + esc(p.nombre.split(' ')[0]) + '</b> ' + esc(p.activo.np ? 'sin OT' : p.activo.mat || p.activo.ot_num) + ' · ' + dur(p.activo.inicio), 'on', p.activo.np ? 'NP' : p.activo.ot_id)
    : chip('<b>' + esc(p.nombre.split(' ')[0]) + '</b> sin fichar', 'off')).join('');
  el.innerHTML = html;
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-cabot]'); if (!b) return;
  if (b.dataset.cabot === 'NP') { if (st.modulos.some(m => m.id === 'tiempos')) irA('tiempos'); return; }
  location.hash = '#/taller/ot/' + encodeURIComponent(b.dataset.cabot);
});
setInterval(() => { if (!document.hidden && st.cab !== undefined) pintarCab(); }, 30000);

// 04/12/2026 · Escribir en un buscador sin que lo estropeen los resultados (todas las pantallas): muchas pantallas, al llegar
// los resultados, vuelven a pintar la ventana entera con el buscador dentro; lo tecleado mientras tanto, los espacios del
// final o la posición del cursor se perdían. Si la casilla en la que se está escribiendo se sustituye por otra con el mismo
// id, se le devuelve lo escrito, el cursor y el foco. No actúa tras Intro, un clic o un rato sin teclear (así no se
// rellena una casilla que la pantalla vacía a propósito, p. ej. al enviar un mensaje).
(() => {
  let u = null;
  const esTexto = x => x && x.id && (x.tagName === 'TEXTAREA' || (x.tagName === 'INPUT' && /^(search|text|tel|email|url|)$/.test(x.type || '')));
  document.addEventListener('input', e => { const x = e.target; if (!esTexto(x)) return; u = { el: x, id: x.id, v: x.value, ss: x.selectionStart, se: x.selectionEnd, t: Date.now(), foco: document.activeElement === x }; }, true);
  const corta = e => { if (!u) return; if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== 'Escape') return; if (e.type === 'pointerdown' && e.target === u.el) return; u = null; };
  document.addEventListener('keydown', corta, true); document.addEventListener('pointerdown', corta, true);
  new MutationObserver(() => {
    if (!u || u.el.isConnected) return;
    if (Date.now() - u.t > 3000) { u = null; return; }
    const n = document.getElementById(u.id);
    if (!n || n === u.el || !esTexto(n)) return;
    u.el = n;
    if (n.value !== u.v) n.value = u.v;
    if (u.foco && document.activeElement !== n) n.focus({ preventScroll: true });
    try { if (u.foco) n.setSelectionRange(u.ss, u.se); } catch (e) { }
  }).observe(document.body, { childList: true, subtree: true });
})();

async function insignias() {
  cabecera();
  if (st.modulos.some(m => m.id === 'avisos')) {
    const r = await api('GET', '/api/avisos/resumen').catch(() => null);
    if (r && r.ok) ctx.insignia('avisos', r.urgentes || r.pendientes, r.urgentes ? '' : 'amb');
    else if (r && r.salir) return salir(true);
  }
  if (st.modulos.some(m => m.id === 'tareas')) {
    const r = await api('GET', '/api/tareas/resumen').catch(() => null);
    if (r && r.ok) ctx.insignia('tareas', r.mias, r.vencidas ? '' : 'amb');
  }
  if (st.modulos.some(m => m.id === 'llamadas')) {
    const r = await api('GET', '/api/clientes/llamadas').catch(() => null);
    if (r && r.ok) ctx.insignia('llamadas', r.pendientes, '');
  }
  if (st.modulos.some(m => m.id === 'personal')) {
    const r = await api('GET', '/api/personal/resumen').catch(() => null);
    if (r && r.ok) ctx.insignia('personal', (r.sin_leer || 0) + (r.por_firmar || 0), r.por_firmar ? '' : 'amb');
  }
}

$('tabs').addEventListener('click', e => { if (e.target.closest('[data-mas]')) return hojaMas(false); const b = e.target.closest('[data-mod]'); if (b) { irA(b.dataset.mod); arriba(); } });
window.addEventListener('hashchange', () => { const id = location.hash.replace(/^#\//, '').split('/')[0]; if (id && id !== st.actual && st.yo) irA(id); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && st.yo) { insignias(); comprobarVersion(); } });
$('bAyuda').onclick = () => { irA('ayuda'); arriba(); };
$('bSalir').onclick = () => { if (st.tablet || confirm('¿Cerrar sesión en este dispositivo?')) salir(); };

/* ---------- Tablet: cierre por inactividad y pantalla encendida ---------- */
const AVISO_S = 15;
const ina = { t: null, aviso: null, cuenta: null, ultimo: 0 };
function vigilarInactividad() {
  const toque = () => {
    if (!st.tablet) return;
    const ahora = Date.now(); if (ahora - ina.ultimo < 1000 && !ina.aviso) return; ina.ultimo = ahora;
    quitarAviso(); clearTimeout(ina.t);
    const seg = Math.max(30, Number(st.tablet.inactividad) || 90);
    ina.t = setTimeout(avisoCierre, (seg - AVISO_S) * 1000);
  };
  if (!vigilarInactividad.puesto) {
    ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove'].forEach(ev => document.addEventListener(ev, toque, { passive: true, capture: true }));
    document.addEventListener('scroll', toque, { passive: true, capture: true });
    vigilarInactividad.puesto = toque;
  }
  ina.ultimo = 0; toque();
}
function avisoCierre() {
  if (!st.tablet) return;
  // un vídeo o una foto subiéndose no se corta: se espera a que termine
  if (document.querySelector('.msub')) { ina.t = setTimeout(avisoCierre, 5000); return; }
  let n = AVISO_S;
  const d = document.createElement('div'); d.className = 'aviso-cierre'; d.id = 'avisoCierre';
  d.innerHTML = '<b>¿Sigues ahí, ' + esc(st.yo.nombre) + '?</b><span>Se cierra tu sesión en <i id="aCierreN">' + n + '</i> s</span><button class="bt pri">Seguir</button>';
  document.body.appendChild(d); ina.aviso = d;
  ina.cuenta = setInterval(() => { n--; const e = $('aCierreN'); if (e) e.textContent = n; if (n <= 0) { quitarAviso(); salir(); } }, 1000);
}
function quitarAviso() { clearInterval(ina.cuenta); if (ina.aviso) { ina.aviso.remove(); ina.aviso = null; } }
function pararInactividad() { clearTimeout(ina.t); quitarAviso(); }
// Mantiene la pantalla encendida mientras la app está abierta (Chrome, con HTTPS)
let wake = null;
async function despierta() {
  try { if ('wakeLock' in navigator && !wake && !document.hidden) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { }
}
// al abrir la cámara la app queda en segundo plano: el reloj se para y vuelve a empezar al volver
document.addEventListener('visibilitychange', () => {
  if (!esTablet()) return;
  if (document.hidden) { if (st.tablet && !ina.aviso) clearTimeout(ina.t); return; }
  despierta();
  if (st.tablet && vigilarInactividad.puesto) { ina.ultimo = 0; vigilarInactividad.puesto(); }
});

async function salir(caducada) {
  clearInterval(st.timer); pararInactividad();
  if (st.montado && st.montado.destroy) st.montado.destroy();
  if (!caducada) {
    let endpoint = '';
    if (!st.tablet && !esNativa()) try { const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription(); if (s) { endpoint = s.endpoint; await s.unsubscribe(); } } catch (e) { }
    // en la app instalada, el iPhone deja de recibir los avisos de quien sale
    await api('POST', '/api/salir', { endpoint, tokenNativo: pushNativo.token || '' }).catch(() => { });
  }
  const eraTablet = !!st.tablet;
  if (puestoFirma) puestoFirma.pararPuesto();
  st.yo = null; st.montado = null; st.tablet = null;
  if (eraTablet) { history.replaceState(null, '', '/'); $('main').innerHTML = ''; }
  pantallaLogin();
}

/* ---------- Notificaciones push ---------- */
function registrarSW() { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { }); }
function b64u8(b) { const p = '='.repeat((4 - b.length % 4) % 4), r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }
const esApp = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;

async function suscribir(silencioso) {
  try {
    const pub = (await api('GET', '/api/publico')).vapid;
    if (!pub) { if (!silencioso) toast('Las notificaciones aún no están configuradas en el servidor'); return false; }
    const reg = await navigator.serviceWorker.ready;
    let s = await reg.pushManager.getSubscription();
    if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u8(pub) });
    const r = await api('POST', '/api/push/suscribir', { subscription: s.toJSON() });
    if (!silencioso) toast(r.ok ? 'Notificaciones activadas ✅' : (r.error || 'No se pudo activar'));
    return r.ok;
  } catch (e) { if (!silencioso) toast('No se pudieron activar: ' + (e.message || e)); return false; }
}
function revisarPush() {
  const b = $('banner');
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  b.classList.add('hide');
  if (!st.pushServidor) return;
  if (ios && !esApp()) {
    if (leer('rey_noaviso')) return;
    b.innerHTML = '<span>Para recibir notificaciones: botón Compartir → «Añadir a pantalla de inicio».</span><button>Entendido</button>';
    b.classList.remove('hide'); b.querySelector('button').onclick = () => { guardar('rey_noaviso', '1'); b.classList.add('hide'); };
    return;
  }
  if (!('Notification' in window) || !('PushManager' in window)) return;
  if (Notification.permission === 'granted') { suscribir(true); return; }
  if (Notification.permission === 'default') {
    b.innerHTML = '<span>Activa las notificaciones para enterarte de lo urgente.</span><button>Activar</button>';
    b.classList.remove('hide');
    b.querySelector('button').onclick = async () => { const p = await Notification.requestPermission(); b.classList.add('hide'); if (p === 'granted') suscribir(); };
  }
}
/* ---------- Notificaciones en la app instalada «Reyman» (iPhone/iPad, APNs · 20/11/2026) ----------
   La web se abre dentro de la app sin @capacitor/core: se habla con el plugin PushNotifications por el puente nativo
   (Capacitor.nativePromise / addListener). Las versiones de la app sin el plugin siguen sin notificaciones. */
const capPush = () => { const c = window.Capacitor; return c && c.nativePromise && (c.PluginHeaders || []).some(h => h.name === 'PushNotifications') && (!c.getPlatform || c.getPlatform() === 'ios') ? c : null; };
async function pushNativo(pedir) {
  const c = capPush();
  if (!c || st.tablet) return 'sin_plugin';
  if (!st.pushNativo) return 'sin_servidor';
  if (!pushNativo.oyentes) {
    pushNativo.oyentes = true;
    c.addListener('PushNotifications', 'registration', t => {
      pushNativo.token = t && t.value;
      if (pushNativo.token) api('POST', '/api/push/nativo', { token: pushNativo.token, plataforma: 'ios' }).then(r => pushNativo.fin && pushNativo.fin(r && r.ok ? 'ok' : 'error')).catch(() => pushNativo.fin && pushNativo.fin('error'));
    });
    c.addListener('PushNotifications', 'registrationError', e => {
      api('POST', '/api/push/nativo/error', { error: (e && (e.error || e.message)) || String(e) }).catch(() => { });
      if (pushNativo.fin) pushNativo.fin('error');
    });
    // al tocar la notificación: a su pantalla (avisos, coche…)
    c.addListener('PushNotifications', 'pushNotificationActionPerformed', a => { const u = a && a.notification && a.notification.data && a.notification.data.url; if (u && /^\/[^/]/.test(u)) location.href = u; });
  }
  try {
    let p = await c.nativePromise('PushNotifications', 'checkPermissions', {});
    if (p.receive !== 'granted' && p.receive !== 'denied' && pedir) p = await c.nativePromise('PushNotifications', 'requestPermissions', {});
    if (p.receive === 'denied') return 'denegado';
    if (p.receive !== 'granted') return 'sin_permiso';
    const fin = new Promise(res => { pushNativo.fin = res; setTimeout(() => res('sin_respuesta'), 12000); });
    await c.nativePromise('PushNotifications', 'register', {});
    return await fin;
  } catch (e) { return 'error'; }
}

$('bAvisosPush').onclick = async () => {
  if (esNativa()) {
    const r = await pushNativo(true);
    if (r === 'sin_plugin') return toast('Instala la última versión de la app «Reyman» (TestFlight) para recibir los avisos en el iPhone.');
    if (r === 'sin_servidor') return toast('Las notificaciones del iPhone aún no están configuradas (Ajustes → Notificaciones del iPhone).');
    if (r === 'denegado') return toast('Notificaciones bloqueadas: actívalas en Ajustes del iPhone → Notificaciones → Reyman.');
    if (r !== 'ok') return toast('No se pudieron activar las notificaciones. Vuelve a intentarlo en un momento.');
    const x = await api('POST', '/api/push/prueba').catch(() => ({}));
    return toast(x.enviadas ? 'Te he enviado una notificación de prueba' : 'Activadas, pero no se pudo enviar la prueba');
  }
  if (!('Notification' in window) || !('PushManager' in window)) return toast(esApp() ? 'Este móvil no admite notificaciones' : 'Abre la app desde el icono de la pantalla de inicio');
  if (Notification.permission === 'denied') return toast('Notificaciones bloqueadas: actívalas en los ajustes del móvil');
  const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (p !== 'granted') return toast('Permiso no concedido');
  if (await suscribir(true)) { const r = await api('POST', '/api/push/prueba'); toast(r.enviadas ? 'Te he enviado una notificación de prueba' : 'Activadas, pero no se pudo enviar la prueba'); }
};

window.addEventListener('rey:salir', () => salir(true));
window.addEventListener('rey:mfa', () => { if (st.yo) { st.yo = null; arrancar(); } });
arrancar();
