// Utilidades compartidas por el armazón y los módulos
// Tablet del taller: la marca guardada en este dispositivo viaja en cada petición (cabecera x-tablet)
export const tabletToken = () => leer('rey_tablet') || '';
export async function api(metodo, url, cuerpo) {
  const h = cuerpo ? { 'Content-Type': 'application/json' } : {};
  const tk = tabletToken(); if (tk) h['x-tablet'] = tk;
  const r = await fetch(url, { method: metodo, credentials: 'same-origin', headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta no válida' }));
  if (r.status === 403 && j.mfa) window.dispatchEvent(new Event('rey:mfa'));
  if (r.status === 401 && j.salir && !/\/api\/(publico|entrar|crear-pin|yo)$/.test(url)) window.dispatchEvent(new Event('rey:salir'));
  return j;
}
export const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
