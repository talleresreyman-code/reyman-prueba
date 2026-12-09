// Llamar desde el teléfono fijo del taller (26/11/2026): la app pide la llamada y OFICINA2 hace que el Yealink marque.
// El teléfono marca en manos libres: se descuelga el auricular y listo.
// 28/11/2026: en TODA la app, cualquier teléfono pulsable (enlace tel:) abre, si el usuario tiene un fijo asignado, un menú
// corto: «☎️ Desde el fijo» (primera opción) o «📱 Desde este dispositivo» (el tel: de siempre). Sin fijo, como siempre.
// Para que la llamada quede unida a su cliente o a la llamada perdida, el enlace (o un elemento que lo contenga) puede llevar
// data-fijocli="<id de cliente>" y data-fijoll="<id de la llamada perdida>".
let mio = null, mioEn = 0;
export async function tengoFijo(api, { fresco = false } = {}) {
  // se vuelve a preguntar cada 2 minutos: si administración le asigna un fijo, aparece sin recargar
  if (mio === null || fresco || Date.now() - mioEn > 120000) {
    mio = await api('GET', '/api/telefono/mio').then(r => (r && r.ok && r.fijo) || false).catch(() => mio || false);
    mioEn = Date.now();
  }
  return mio;
}

// Pide la llamada y va contando cómo va. «aviso(texto, error)» enseña el estado (por defecto, un toast)
export async function llamarFijo({ api, toast }, { numero, cliente_id = null, llamada_id = null, cliente = '' }, aviso = null) {
  const di = aviso || ((t, err) => toast(t, err ? 'err' : undefined));
  const r = await api('POST', '/api/telefono/llamar', { numero, cliente_id, llamada_id, cliente }).catch(() => null);
  if (!r || !r.ok) { di('⚠️ ' + ((r && r.error) || 'No se pudo pedir la llamada'), true); return false; }
  di('☎️ Marcando en el fijo…');
  for (let i = 0; i < 12; i++) {
    await new Promise(ok => setTimeout(ok, 1500));
    const e = await api('GET', '/api/telefono/llamar/' + r.id).catch(() => null);
    if (!e || !e.ok) continue;
    if (e.estado === 'hecha') { di('✔ Marcando: descuelga el auricular'); return true; }
    if (e.estado === 'error') { di('⚠️ ' + (e.error || 'El teléfono no ha podido marcar'), true); return false; }
    if (e.estado === 'caducada') { di('⚠️ No se llegó a marcar a tiempo', true); return false; }
  }
  di('⚠️ El ordenador OFICINA2 no ha recogido la llamada. ¿Está encendido y con telefono_app.ps1 abierto?', true);
  return false;
}

const escH = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function menuLlamar(ctx, { numero, href, cliente_id, llamada_id, alAcabar }) {
  document.querySelectorAll('.fijo-menu').forEach(x => x.remove());
  const capa = document.createElement('div'); capa.className = 'pa-hoja fijo-menu';
  capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">📞 ' + escH(numero) + '</h3><button class="bt sec mini" data-fmx="1">✕</button></div>' +
    '<button class="bt pri" data-fmfijo="1" style="width:100%;margin-top:8px">☎️ Desde el fijo (' + escH(ctx.fijo.nombre || 'tu teléfono') + ')</button>' +
    '<a class="bt sec" data-fmdisp="1" href="' + escH(href) + '" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;text-align:center">📱 Desde este dispositivo</a>' +
    '<div data-fmest style="margin-top:10px;min-height:1.4em;color:var(--mut)"></div></div>';
  const est = capa.querySelector('[data-fmest]');
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-fmx]')) return capa.remove();
    if (e.target.closest('[data-fmdisp]')) { setTimeout(() => capa.remove(), 300); return; }   // deja seguir al tel:
    const b = e.target.closest('[data-fmfijo]'); if (!b || b.disabled) return;
    b.disabled = true;
    const ok = await llamarFijo(ctx, { numero, cliente_id, llamada_id }, (t, err) => { est.textContent = t; est.style.color = err ? 'var(--rojo)' : 'var(--ok, inherit)'; });
    b.disabled = false;
    if (ok) { if (alAcabar) alAcabar(); setTimeout(() => capa.remove(), 2500); }
  });
  document.body.appendChild(capa);
}

// Se engancha una vez para toda la app (app.js). Va en captura: llega antes que los manejadores de cada pantalla.
let activo = false;
export function activarLlamarFijo({ api, toast }) {
  if (activo) return; activo = true;
  tengoFijo(api);
  document.addEventListener('click', async e => {
    const a = e.target.closest && e.target.closest('a[href^="tel:"]');
    if (!a || a.closest('.fijo-menu') || e.defaultPrevented || e.ctrlKey || e.metaKey) return;
    const href = a.getAttribute('href'), numero = decodeURIComponent(href.slice(4)).trim();
    if (!numero) return;
    const ya = mio !== null && Date.now() - mioEn <= 120000 ? mio : undefined;
    if (ya === false) return;                     // sin fijo: el tel: de siempre
    e.preventDefault(); e.stopPropagation();
    const fijo = ya || await tengoFijo(api);
    if (!fijo) { location.href = href; return; }
    const con = a.closest('[data-fijocli],[data-fijoll]') || a;
    menuLlamar({ api, toast, fijo }, { numero, href, cliente_id: con.dataset.fijocli || null, llamada_id: con.dataset.fijoll || null,
      alAcabar: () => document.dispatchEvent(new CustomEvent('llamada-fijo', { detail: { llamada_id: con.dataset.fijoll || null } })) });
  }, true);
}
