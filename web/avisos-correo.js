// Avisos → ✉️: qué avisos me llegan también por correo electrónico y cómo (al momento, resumen diario o mixto)
const PRIOS = [['urgente', '🔴 Urgentes'], ['normal', '🟡 Normales'], ['info', '🔵 Para saber (informes, resúmenes…)']];
const MODOS = [['mixto', 'Mixto: los urgentes al momento y el resto en un resumen diario'], ['inmediato', 'Todos al momento'], ['resumen', 'Solo un resumen diario']];

export async function hojaCorreoAvisos({ api, toast, esc }) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
  document.body.appendChild(capa);
  const r = await api('GET', '/api/avisos/correo').catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div><button class="bt sec" data-cc="1" style="width:100%">Cerrar</button></div>'; capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('[data-cc]')) capa.remove(); }); return; }
  const p = r.prefs;
  const ult = (r.ultimos || []).map(u => '<small>' + (u.ok ? '✔' : '⚠️') + ' ' + new Date(u.enviado_en).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' + (u.tipo === 'resumen' ? 'resumen' : 'al momento') + ' · ' + u.n + ' aviso' + (u.n === 1 ? '' : 's') + (u.error ? ' · ' + esc(u.error) : '') + '</small>').join('');
  capa.innerHTML = '<div><h3>✉️ Avisos por correo</h3><div class="pa-form" style="border:0;padding:0">' +
    '<label class="pa-chk"><input type="checkbox" id="acA"' + (p.activo ? ' checked' : '') + '> Enviarme también los avisos por correo</label>' +
    '<label>Correo</label><input type="text" id="acE" inputmode="email" value="' + esc(p.email) + '" placeholder="nombre@talleresreyman.es">' +
    '<label>Qué avisos</label><div class="ac-grid">' + Object.entries(r.grupos).map(([k, t]) => '<label class="pa-chk"><input type="checkbox" data-acg="' + k + '"' + (p.grupos.includes(k) ? ' checked' : '') + '> ' + esc(t) + '</label>').join('') + '</div>' +
    '<label>Prioridad</label>' + PRIOS.map(([k, t]) => '<label class="pa-chk"><input type="checkbox" data-acp="' + k + '"' + (p.prioridades.includes(k) ? ' checked' : '') + '> ' + t + '</label>').join('') +
    '<label>Cuándo</label><select id="acM">' + MODOS.map(([k, t]) => '<option value="' + k + '"' + (p.modo === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
    '<label>Hora del resumen diario</label><input type="time" id="acH" value="' + esc(p.hora) + '">' +
    '<small style="color:var(--mut)">Se envía desde el correo del taller. Los avisos se mandan unos 2 minutos después de aparecer en la app.</small>' +
    (ult ? '<label>Últimos envíos</label><div style="display:grid;gap:2px">' + ult + '</div>' : '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end"><button class="bt sec" data-acprueba="1">Enviar prueba</button><button class="bt sec" data-cc="1">Cancelar</button><button class="bt pri" data-acok="1">Guardar</button></div></div></div>';
  const $ = s => capa.querySelector(s);
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-cc]')) return capa.remove();
    if (e.target.closest('[data-acprueba]')) {
      const x = await api('POST', '/api/avisos/correo/prueba', { email: $('#acE').value }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      return toast(x.ok ? 'Correo de prueba enviado. Mira tu bandeja (y la de spam).' : x.error || 'No se pudo');
    }
    if (e.target.closest('[data-acok]')) {
      const b = { activo: $('#acA').checked, email: $('#acE').value, modo: $('#acM').value, hora: $('#acH').value,
        grupos: [...capa.querySelectorAll('[data-acg]')].filter(x => x.checked).map(x => x.dataset.acg),
        prioridades: [...capa.querySelectorAll('[data-acp]')].filter(x => x.checked).map(x => x.dataset.acp) };
      const x = await api('POST', '/api/avisos/correo', b).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!x.ok) return toast(x.error || 'No se pudo');
      toast(b.activo ? 'Guardado: te llegarán por correo' : 'Guardado: avisos por correo desactivados'); capa.remove();
    }
  });
}
