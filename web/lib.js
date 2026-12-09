// Utilidades compartidas por el armazón y los módulos
// Tablet del taller: la marca guardada en este dispositivo viaja en cada petición (cabecera x-tablet)
export const tabletToken = () => leer('rey_tablet') || '';
export async function api(metodo, url, cuerpo) {
  const h = cuerpo ? { 'Content-Type': 'application/json' } : {};
  const tk = tabletToken(); if (tk) h['x-tablet'] = tk;
  if (vistaGuardada() === 'mec') h['x-vista'] = 'mec';   // vista MEC (botón «ADM · MEC» de la barra)
  const r = await fetch(url, { method: metodo, credentials: 'same-origin', headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta no válida' }));
  if (r.status === 403 && j.mfa) window.dispatchEvent(new Event('rey:mfa'));
  if (r.status === 401 && j.salir && !/\/api\/(publico|entrar|crear-pin|yo)$/.test(url)) window.dispatchEvent(new Event('rey:salir'));
  // no se ha podido guardar por un dato: se marca el campo en la ventana abierta (validar.js)
  if (j && j.ok === false && j.error && metodo !== 'GET' && (r.status === 400 || r.status === 409 || r.status === 422) && !j.confirmar)
    setTimeout(() => import('./validar.js').then(m => m.senalar(j.error, j.campos || (j.campo ? [j.campo] : null))).catch(() => {}), 60);
  return j;
}
// ¿Hay texto seleccionado (dentro de raiz)? Para no repintar ni abrir/plegar mientras alguien selecciona para copiar
export function haySeleccion(raiz) {
  try {
    const s = window.getSelection(); if (!s || s.isCollapsed || !String(s).trim()) return false;
    return !raiz || [].concat(raiz).some(r => r && (r.contains(s.anchorNode) || r.contains(s.focusNode)));
  } catch (e) { return false; }
}
export const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Vista ADM/MEC y modo de pantalla PC/Tablet/Móvil (30/11/2026), recordados en cada aparato
export const vistaGuardada = () => leer('rey_vista') === 'mec' ? 'mec' : 'adm';
export const modoAuto = () => { const w = window.innerWidth || 1200; return w < 700 ? 'movil' : w < 1100 ? 'tablet' : 'pc'; };
export const modoForzado = () => { const m = leer('rey_modo'); return ['pc', 'tablet', 'movil'].includes(m) ? m : null; };
export const modoActual = () => modoForzado() || modoAuto();
export function aplicarModo() {
  const m = modoActual(), b = document.body; if (!b) return m;
  ['pc', 'tablet', 'movil'].forEach(x => b.classList.toggle('modo-' + x, x === m));
  return m;
}
export function leer(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
export function guardar(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { } }
export function hace(iso) {
  const t = Date.parse(iso); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'ahora'; if (m < 60) return 'hace ' + m + ' min';
  const h = Math.floor(m / 60); if (h < 24) return 'hace ' + h + ' h' + (m % 60 && h < 3 ? ' ' + (m % 60) + ' min' : '');
  const d = Math.floor(h / 24); return 'hace ' + d + ' día' + (d > 1 ? 's' : '');
}
export function hora(iso) { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); }

// App instalada (carcasa de Capacitor en reyman-diag/apps/reyman-nativo): la web se abre dentro de la app «Reyman»
export const esNativa = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// Móvil o tablet (iPhone, iPad, Android): ahí se abre la app Reyman Diag instalada en vez de la web
// iPhone o iPad (el iPad se presenta como Mac con pantalla táctil). Ahí un PDF abierto con _blank en la app instalada
// en la pantalla de inicio se queda a pantalla completa sin botón para volver: se usa el visor propio (visor.js)
export const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const esMovil = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// Abre otra app de Reyman por su enlace (reymandiag://…). Si no está instalada, a los 1,5 s abre la web.
export function abrirOtraApp(enlace, web) {
  let fuera = false;
  const vis = () => { if (document.hidden) fuera = true; };
  document.addEventListener('visibilitychange', vis);
  location.href = enlace;
  setTimeout(() => { document.removeEventListener('visibilitychange', vis); if (!fuera && !document.hidden && web) { const w = window.open(web, '_blank'); if (!w) location.href = web; } }, 1500);
}
