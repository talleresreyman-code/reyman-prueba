// Diagnosis: acceso desde la App Reyman a Reyman Diag (diagnosis OBD), que va aparte con su propio icono.
// En el móvil, la tablet o la app instalada abre la app Reyman Diag (reymandiag://); si no está instalada, la web.
// Entra con la misma sesión en la web; en la app Diag se entra una vez con el PIN.
import { esNativa, esMovil, abrirOtraApp } from '../lib.js';

export default {
  async mount(el, ctx) {
    const { api, esc } = ctx;
    const r = await api('GET', '/api/diag/acceso').catch(() => null);
    const url = (r && r.url) || 'https://diag.talleresreyman.es';
    const app = esNativa() || esMovil();
    el.innerHTML = '<div style="background:var(--marino);color:#fff;border-radius:14px;padding:16px;margin:8px 0 12px;display:flex;gap:14px;align-items:center">' +
      '<div style="font-size:40px;line-height:1">🩺</div><div style="flex:1"><b style="font-size:16px">Reyman Diag</b><br><small style="opacity:.8">Diagnosis OBD: averías, datos en vivo, pre-ITV, batería e informe</small></div></div>' +
      '<a class="bt" href="' + esc(url) + '" target="_blank" rel="noopener"' + (app ? ' data-diagapp="reymandiag://abrir"' : '') + ' style="display:block;background:var(--azul);color:#fff;padding:14px;font-size:15px;margin:0 0 8px">🩺 Abrir Reyman Diag' + (app ? ' (app)' : '') + '</a>' +
      (app ? '<a class="bt sec" href="' + esc(url) + '" target="_blank" rel="noopener" style="display:block;padding:12px;margin:0 0 12px">🌐 Abrir la versión web</a>' : '') +
      '<div class="fnota" style="margin-top:12px">Para diagnosticar un coche concreto, ábrelo desde su OT: Taller → la OT → pestaña 🩺 Diagnosis → «Abrir Reyman Diag con este coche». Así la lectura se guarda en esa OT.</div>' +
      '<p style="color:var(--mut);font-size:12.5px;margin:16px 4px">En la tablet o el móvil: conecta el adaptador Bluetooth (vLinker o WiCAN) en la toma OBD y pulsa «Bluetooth». ' +
      'En el portátil del taller, con la Autel V200, abre antes «Iniciar Reyman Diag».</p>';
    const onClick = e => { const t = e.target.closest('[data-diagapp]'); if (!t) return; e.preventDefault(); abrirOtraApp(t.dataset.diagapp, t.getAttribute('href')); };
    el.addEventListener('click', onClick);
    return { destroy() { el.removeEventListener('click', onClick); } };
  }
};
