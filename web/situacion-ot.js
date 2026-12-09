// Cambiar la situación de la OT en GemiCar desde la app (oficina y administración, permiso taller.situacion).
// Se usa en la ficha de la OT («🔁 Cambiar situación») y al terminar la recepción («Pasar a reparación» con el mecánico).
// La app no escribe en GemiCar: la petición queda en cola y OFICINA2 la aplica en un minuto.
const fH = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

// Línea de estado para la ficha (petición en curso o último resultado)
export function lineaPeticion(p, esc, SIT) {
  if (!p) return '';
  const nom = (SIT[p.hasta] || ['Situación ' + p.hasta])[0];
  const mal = !['pendiente', 'bloqueada', 'hecho', 'ya_estaba'].includes(p.estado);
  return '<div class="sitp ' + (mal ? 'mal' : p.estado === 'hecho' || p.estado === 'ya_estaba' ? 'ok' : 'pend') + '">' + esc(p.texto) + ' · <b>' + esc(nom) + '</b>' +
    (p.estado === 'pendiente' || p.estado === 'bloqueada' ? ' · pedido ' + fH(p.creado) : p.resultado ? ' · ' + fH(p.resultado) : '') + '</div>';
}

// Pinta en «el» la elección de situación. opts: { origen: 'ficha'|'recepcion', soloMecanicos, titulo, alCambiar }
export async function montarSituacion(el, { api, toast, esc }, o, opts = {}) {
  el.innerHTML = '<div class="vacio">Cargando…</div>';
  const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/situacion').catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
  // Fase de la OT (Ajustes → Fases de la OT) con el tiempo que lleva en ella
  const hTxt = h => h == null ? '' : h < 24 ? Math.round(h) + ' h' : (Math.round(h / 24 * 10) / 10).toLocaleString('es-ES') + ' días';
  const fase = r.fase ? '<div class="sit-fase' + (r.fase.pasada ? ' mal' : '') + '">Fase: <b>' + esc(r.fase.nombre) + '</b>' +
    (r.fase.horas != null ? ' · lleva ' + hTxt(r.fase.horas) : '') + (r.fase.max ? ' · máx. ' + hTxt(r.fase.max) : '') + (r.fase.pasada ? ' ⚠️' : '') + '</div>' : '';
  if (!r.puede) { el.innerHTML = fase; return; }
  // Situaciones nuevas (01/12/2026): tras la recepción se elige el mecánico (pasa a 05 EN REPARACIÓN si no lo está)
  if (r.nuevas && opts.soloMecanicos) {
    el.innerHTML = '<div class="sit-cambio">' + (opts.titulo ? '<div class="otf-tit">' + esc(opts.titulo) + '</div>' : '') + '<div class="sit-act">Ahora: <b>' + esc(r.actual.nombre) + '</b></div>' + fase +
      (r.mecanicos.length ? '<div class="sit-ops">' + r.mecanicos.map(m => '<button class="bt sec sit-op" data-mec="' + m.id + '"' + (m.id === r.mecId ? ' style="border-left:6px solid var(--verde,#2e7d32)"' : '') + '>🔧 <b>' + esc(m.nombre) + '</b><small>05 EN REPARACIÓN</small></button>').join('') + '</div>'
        : '<small style="color:var(--mut)">No hay mecánicos (rol mecánico) en Usuarios.</small>') + '</div>';
    el.onclick = async e => {
      const t = e.target.closest('[data-mec]'); if (!t) return;
      el.querySelectorAll('[data-mec]').forEach(b => { b.disabled = true; });
      const x = await api('PUT', '/api/taller/' + encodeURIComponent(o.id) + '/mecanico', { user_id: Number(t.dataset.mec) }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      let y = { ok: true };
      if (x.ok && String(r.actual.id) !== '7') y = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/situacion', { hasta: '7', origen: opts.origen || 'ficha' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!x.ok || !y.ok) { el.querySelectorAll('[data-mec]').forEach(b => { b.disabled = false; }); return toast((x.ok ? y : x).error || 'No se pudo', 'error'); }
      toast('En reparación con ' + t.querySelector('b').textContent);
      await montarSituacion(el, { api, toast, esc }, o, opts);
      if (opts.alCambiar) opts.alCambiar();
    };
    return;
  }
  // con una petición en cola: se puede pedir otra (la anula) o volver a la actual (solo la anula)
  let ops = r.opciones.filter(x => x.id !== (r.pendiente ? r.pendiente.hasta : r.actual.id));
  if (opts.soloMecanicos) ops = ops.filter(x => x.mecanico);
  const p = r.pendiente;
  el.innerHTML = '<div class="sit-cambio">' + (opts.titulo ? '<div class="otf-tit">' + esc(opts.titulo) + '</div>' : '') +
    '<div class="sit-act">Ahora: <b>' + esc(r.actual.nombre) + '</b></div>' + fase +
    (p ? '<div class="sitp ' + (p.estado === 'bloqueada' ? 'mal' : 'pend') + '">' + esc(p.texto) + ' → <b>' + esc(p.nombre) + '</b> · ' + esc(p.quien) + ' · ' + fH(p.creado) +
      (p.estado === 'bloqueada' ? '<br><small>Ciérrala en GemiCar para que se aplique.</small>' : '') + ' <button class="bt sec mini" data-sitanular="' + p.id + '">Anular</button></div>' : '') +
    (ops.length ? '<div class="sit-ops">' + ops.map(x => '<button class="bt sec sit-op" data-sit="' + esc(x.id) + '" style="border-left:6px solid ' + esc(x.color) + '">' +
      (x.mecanico ? '🔧 <b>' + esc(x.mecanico) + '</b><small>' + esc(x.nombre) + '</small>' : x.terminado ? '🏁 <b>' + esc(x.nombre) + '</b>' : '<b>' + esc(x.nombre) + '</b>') + '</button>').join('') + '</div>'
      : '<small style="color:var(--mut)">' + (opts.soloMecanicos ? 'No hay situaciones de mecánico marcadas en Ajustes → Cambiar la situación desde la app.' : 'No hay otras situaciones permitidas.') + '</small>') +
    '<small style="color:var(--mut);display:block;margin-top:6px">Se aplica en GemiCar en un minuto. Si la OT está abierta en una pantalla de GemiCar, espera a que la cierren.</small></div>';
  el.onclick = async e => {
    let t;
    if ((t = e.target.closest('[data-sitanular]'))) {
      t.disabled = true;
      const x = await api('POST', '/api/taller/situacion/' + t.dataset.sitanular + '/anular').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!x.ok) { t.disabled = false; return toast(x.error || 'No se pudo anular', 'error'); }
      toast('Petición anulada'); montarSituacion(el, { api, toast, esc }, o, opts); if (opts.alCambiar) opts.alCambiar();
      return;
    }
    if ((t = e.target.closest('[data-sit]'))) {
      el.querySelectorAll('[data-sit]').forEach(b => { b.disabled = true; });
      const x = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/situacion', { hasta: t.dataset.sit, origen: opts.origen || 'ficha' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!x.ok) { el.querySelectorAll('[data-sit]').forEach(b => { b.disabled = false; }); return toast(x.error || 'No se pudo pedir', 'error'); }
      toast(x.msg || 'Pedido');
      await montarSituacion(el, { api, toast, esc }, o, opts);
      if (opts.alCambiar) opts.alCambiar();
    }
  };
}

// Hoja desde la ficha de la OT
export function hojaSituacion(ctx, o, alCambiar) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
  capa.innerHTML = '<div><h3>🔁 Cambiar situación · OT ' + ctx.esc(o.num || '') + '</h3><small style="color:var(--mut)">' + ctx.esc(o.mat || '') + ' · ' + ctx.esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>' +
    '<div data-sitcuerpo="1" style="margin-top:10px"></div><button class="bt sec" data-scerrar="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
  document.body.appendChild(capa);
  capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('[data-scerrar]')) capa.remove(); });
  montarSituacion(capa.querySelector('[data-sitcuerpo]'), ctx, o, { origen: 'ficha', alCambiar });
}
