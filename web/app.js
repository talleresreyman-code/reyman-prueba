// App Reyman · armazón: entrada con PIN, menú de módulos según el rol, notificaciones push
import { api, esc, leer, guardar, tabletToken } from './lib.js';
import { mostrarAcuerdo } from './acuerdo.js';
import { mostrarMfa } from './mfa.js';

const ICONOS = { clock: '⏱️', chat: '💬', bell: '🔔', car: '🚗', settings: '⚙️', calendar: '📅', file: '🧾', users: '👥', chart: '📊', help: '❓', user: '👤', book: '📚', money: '💶' };
const $ = id => document.getElementById(id);
// el contenido se desplaza dentro de <main>; la ventana siempre queda arriba (iOS la mueve al abrir el teclado)
const arriba = () => { $('main').scrollTop = 0; window.scrollTo(0, 0); };
const recolocar = () => { if (window.scrollY) window.scrollTo(0, 0); };
document.addEventListener('focusout', () => setTimeout(recolocar, 60));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => setTimeout(recolocar, 60));
window.addEventListener('orientationchange', () => setTimeout(recolocar, 300));
const st = { yo: null, modulos: [], taller: null, actual: null, montado: null, timer: null, tablet: null };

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
  $('toastTxt').textContent = txt;
  const b = $('toastBtn');
  if (deshacer) { b.classList.remove('hide'); b.onclick = () => { $('toast').classList.remove('ver'); deshacer(); }; } else b.classList.add('hide');
  $('toast').classList.add('ver'); clearTimeout(tt);
  tt = setTimeout(() => $('toast').classList.remove('ver'), deshacer ? 5000 : 3200);
}

/* ---------- Entrada ---------- */
let pin = '', modo = 'entrar', primerPin = '', quien = null;
async function pantallaLogin() {
  $('app').classList.add('hide'); $('login').classList.remove('hide');
  $('pinBox').classList.add('hide'); $('gente').classList.remove('hide'); $('lTit').textContent = '¿Quién eres?';
  $('gente').innerHTML = '<div style="opacity:.6;text-align:center">Cargando…</div>';
  try {
    const r = await api('GET', '/api/publico');
    if (r.tabletInvalida) { guardar('rey_tablet', null); document.body.classList.remove('modo-tablet'); toast('Esta tablet ya no está autorizada. Pide en oficina que la vuelvan a autorizar.'); }
    if (r.taller) $('lLogo').textContent = r.taller.nombre.toUpperCase();
    $('lTablet').classList.toggle('hide', !r.tablet); if (r.tablet) $('lTablet').textContent = '📱 ' + r.tablet.nombre + ' · toca tu nombre';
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
  quien = u; pin = ''; primerPin = ''; modo = u.tienePin ? 'entrar' : 'crear';
  $('gente').classList.add('hide'); $('pinBox').classList.remove('hide'); $('lErr').textContent = '';
  $('lTit').textContent = u.tienePin ? 'Hola, ' + u.nombre + '. Tu PIN' : 'Hola, ' + u.nombre + '. Elige un PIN de 4 a 6 números';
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
  if (pin.length < 4) { $('lErr').textContent = 'Mínimo 4 números'; return; }
  if (modo === 'crear') {
    if (!primerPin) { primerPin = pin; pin = ''; pintarPin(); $('lTit').textContent = 'Repite el PIN'; return; }
    if (primerPin !== pin) { primerPin = ''; pin = ''; pintarPin(); $('lErr').textContent = 'No coinciden. Empieza otra vez'; $('lTit').textContent = 'Elige un PIN de 4 a 6 números'; return; }
  }
  $('pinBox').classList.add('cargando');
  const r = await api('POST', modo === 'crear' ? '/api/crear-pin' : '/api/entrar', { usuario: quien.usuario, pin }).catch(() => ({ ok: false, error: 'Sin conexión' }));
  $('pinBox').classList.remove('cargando');
  if (r.ok) return arrancar();
  if (r.tabletInvalida) { guardar('rey_tablet', null); document.body.classList.remove('modo-tablet'); }
  pin = ''; primerPin = ''; pintarPin(); $('lErr').textContent = r.error || 'Error';
  if (r.crearPin) { modo = 'crear'; $('lTit').textContent = 'Elige un PIN de 4 a 6 números'; }
}

/* ---------- Armazón ---------- */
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
  st.yo = r.yo; st.modulos = r.modulos; st.taller = r.taller; st.pushServidor = r.push; st.tablet = r.tablet || null;
  $('bAvisosPush').classList.toggle('hide', !!st.tablet);
  $('login').classList.add('hide'); $('app').classList.remove('hide');
  $('quien').textContent = r.yo.nombre + (r.yo.prueba ? ' · 🧪 PRUEBA' : '');
  $('marcaTxt').textContent = ((r.taller.marca && r.taller.marca.nombreCorto) ? r.taller.marca.nombreCorto.charAt(0) + r.taller.marca.nombreCorto.slice(1).toLowerCase() : 'Reyman') + ' App';
  // La Ayuda va en la cabecera (❓), no en el menú de abajo
  $('bAyuda').classList.toggle('hide', !st.modulos.some(m => m.id === 'ayuda'));
  const menu = st.modulos.filter(m => m.id !== 'ayuda');
  $('tabs').innerHTML = menu.map(m => '<button data-mod="' + m.id + '"><span class="ic">' + (ICONOS[m.icono] || '•') + '</span><span class="tx">' + esc(menu.length > 6 ? (m.corto || m.titulo) : m.titulo) + '</span><span class="badge hide" id="badge-' + m.id + '"></span></button>').join('');
  $('tabs').classList.toggle('hide', menu.length < 2);
  $('tabs').classList.toggle('muchos', menu.length > 6);
  // Acuerdo de uso: hay que firmarlo antes de usar la app
  const ac = await api('GET', '/api/acuerdo').catch(() => null);
  if (ac && ac.ok && ac.pendiente) {
    $('tabs').classList.add('hide'); $('modTit').textContent = 'Acuerdo de uso';
    await mostrarAcuerdo($('main'), ac, { api, esc, toast });
    $('tabs').classList.toggle('hide', menu.length < 2); arriba();
  }
  registrarSW();
  if (st.tablet) { $('banner').classList.add('hide'); vigilarInactividad(); despierta(); }
  else revisarPush();
  // en la tablet cada uno empieza siempre en el Taller (no se recuerda el módulo del anterior)
  const inicio = st.tablet ? (st.modulos.some(m => m.id === 'taller') ? 'taller' : st.modulos[0] && st.modulos[0].id) : (location.hash.replace(/^#\//, '').split('/')[0] || leer('rey_mod') || (st.modulos[0] && st.modulos[0].id));
  irA(inicio);
  clearInterval(st.timer);
  st.timer = setInterval(() => { if (!document.hidden) { insignias(); comprobarVersion(); } }, 30000);
  insignias();
  comprobarVersion(true);
}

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
export const recargarApp = recargar;

async function irA(id) {
  const m = st.modulos.find(x => x.id === id) || st.modulos[0];
  if (!m) { $('main').innerHTML = '<div class="vacio"><b>🔒</b>Tu usuario no tiene ningún módulo asignado.<br>Pide a administración que te lo active.</div>'; return; }
  if (st.montado && st.montado.destroy) st.montado.destroy();
  st.actual = m.id; if (!st.tablet) guardar('rey_mod', m.id);
  if (location.hash !== '#/' + m.id) history.replaceState(null, '', '#/' + m.id);
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.mod === m.id));
  $('bAyuda').classList.toggle('on', m.id === 'ayuda');
  $('modTit').textContent = m.titulo;
  $('main').innerHTML = '<div class="vacio">Cargando…</div>';
  try {
    const mod = await import('/modules/' + m.id + '.js');
    $('main').innerHTML = '';
    st.montado = await mod.default.mount($('main'), ctx);
  } catch (e) {
    console.error(e);
    $('main').innerHTML = '<div class="vacio"><b>⚠️</b>No se pudo abrir este módulo.</div>';
  }
}

// Contexto que reciben los módulos
const ctx = {
  api, toast, esc,
  get yo() { return st.yo; },
  get taller() { return st.taller; },
  puede(p) { const ps = st.yo.permisos || []; return ps.includes('*') || ps.includes(p) || ps.includes(p.split('.')[0] + '.*'); },
  insignia(id, n, color) { const b = $('badge-' + id); if (!b) return; b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hide', !n); b.classList.toggle('amb', color === 'amb'); },
  salir: () => salir(true)
};

async function insignias() {
  if (st.modulos.some(m => m.id === 'avisos')) {
    const r = await api('GET', '/api/avisos/resumen').catch(() => null);
    if (r && r.ok) ctx.insignia('avisos', r.urgentes || r.pendientes, r.urgentes ? '' : 'amb');
    else if (r && r.salir) return salir(true);
  }
  if (st.modulos.some(m => m.id === 'personal')) {
    const r = await api('GET', '/api/personal/resumen').catch(() => null);
    if (r && r.ok) ctx.insignia('personal', (r.sin_leer || 0) + (r.por_firmar || 0), r.por_firmar ? '' : 'amb');
  }
}

$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-mod]'); if (b) { irA(b.dataset.mod); arriba(); } });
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
    if (!st.tablet) try { const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription(); if (s) { endpoint = s.endpoint; await s.unsubscribe(); } } catch (e) { }
    await api('POST', '/api/salir', { endpoint }).catch(() => { });
  }
  const eraTablet = !!st.tablet;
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
$('bAvisosPush').onclick = async () => {
  if (!('Notification' in window) || !('PushManager' in window)) return toast(esApp() ? 'Este móvil no admite notificaciones' : 'Abre la app desde el icono de la pantalla de inicio');
  if (Notification.permission === 'denied') return toast('Notificaciones bloqueadas: actívalas en los ajustes del móvil');
  const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (p !== 'granted') return toast('Permiso no concedido');
  if (await suscribir(true)) { const r = await api('POST', '/api/push/prueba'); toast(r.enviadas ? 'Te he enviado una notificación de prueba' : 'Activadas, pero no se pudo enviar la prueba'); }
};

window.addEventListener('rey:salir', () => salir(true));
window.addEventListener('rey:mfa', () => { if (st.yo) { st.yo = null; arrancar(); } });
arrancar();
