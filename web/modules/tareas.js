// ✅ Tareas pendientes (04/12/2026): los avisos que alguien ha cogido con «🙋 Me encargo» salen de Avisos y vienen aquí,
// a nombre de quien los lleva, agrupados por fecha límite (vencidas, hoy, mañana, esta semana, más adelante, sin fecha).
// Botones: Hecha · Posponer · Pasar a… · Nota · Llamar · Abrir la OT (o su pantalla) · Devolver a Avisos. «➕ Nueva tarea» a mano.
const fmtD = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] : ''; };
const hace = s => { if (!s) return ''; const m = Math.round((Date.now() - new Date(s)) / 60000); if (m < 60) return 'hace ' + Math.max(1, m) + ' min'; const h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h'; return 'hace ' + Math.round(h / 24) + ' d'; };
const sumaDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    let filtro = 'todas'; try { filtro = localStorage.getItem('rey_tareas_f') || 'todas'; } catch (e) { }
    const st = { d: null, abiertas: {} };

    async function cargar() {
      const r = await api('GET', '/api/tareas').catch(() => null);
      if (!r || !r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc((r && r.error) || 'No se pudo cargar') + '</div>'; return; }
      st.d = r; pintar();
    }
    const grupo = (t, hoy) => {
      if (!t.vence) return 'sin';
      if (t.vence < hoy) return 'venc';
      if (t.vence === hoy) return 'hoy';
      if (t.vence === sumaDias(hoy, 1)) return 'man';
      return t.vence <= sumaDias(hoy, 6) ? 'sem' : 'mas';
    };
    const GRUPOS = [['venc', '⚠️ Vencidas'], ['hoy', '📅 Hoy'], ['man', '📅 Mañana'], ['sem', '🗓️ Esta semana'], ['mas', '🗓️ Más adelante'], ['sin', '📌 Sin fecha']];

    function tarjeta(t) {
      const d = st.d, venc = t.vence && t.vence < d.hoy, mia = t.gestiona && t.gestiona.id === d.yo;
      const ot = t.ot, ir = t.ir;
      const abierto = !!st.abiertas[t.id];
      const det = String(t.detalle || '');
      const notas = (t.notas || []).slice(-3);
      return '<div class="tp-card' + (venc ? ' venc' : '') + (t.pr === 'urgente' ? ' urg' : '') + '">' +
        '<div style="display:flex;gap:8px;align-items:flex-start"><div style="flex:1;min-width:0"><b>' + esc(t.titulo) + '</b>' +
        (t.pr === 'urgente' ? ' <span class="tp-tag urg">urgente</span>' : '') + (venc ? ' <span class="tp-tag venc">venció el ' + fmtD(t.vence) + '</span>' : t.vence ? ' <span class="tp-tag">para el ' + fmtD(t.vence) + '</span>' : '') +
        '<small class="tp-meta">' + (t.mat ? '<span class="plate">' + esc(t.mat) + '</span> ' : '') + esc([ot && ot.veh, ot && ot.cliente, ot && ot.num ? 'OT ' + ot.num : ''].filter(Boolean).join(' · ')) + '</small>' +
        (det ? '<small class="tp-meta tp-det' + (abierto ? ' ab' : '') + '" data-tpdet="' + t.id + '">' + esc(det) + '</small>' : '') +
        notas.map(n => '<small class="tp-meta">📝 ' + esc(n.t) + ' <i>· ' + esc(n.por || '') + ' ' + hace(n.en) + '</i></small>').join('') +
        '<small class="tp-meta" style="color:var(--mut)">' + (t.cat === 'tareas' ? 'Tarea a mano' : 'De un aviso') + ' del ' + fmtD(String(t.creado || '').slice(0, 10)) + ' · ' + (mia ? 'La llevas tú' : 'La lleva ' + esc(t.gestiona ? t.gestiona.nombre : '—')) + ' desde ' + hace(t.gestiona && t.gestiona.desde) + '</small>' +
        '</div><span class="tp-quien' + (mia ? ' mia' : '') + '">' + esc(t.gestiona ? t.gestiona.nombre : '') + '</span></div>' +
        (d.puede ? '<div class="tp-bts">' +
          '<button class="bt ok mini" data-tphecha="' + t.id + '">✓ Hecha</button>' +
          '<button class="bt sec mini" data-tppos="' + t.id + '">⏰ Posponer</button>' +
          '<button class="bt sec mini" data-tppasar="' + t.id + '">👤 Pasar a…</button>' +
          '<button class="bt sec mini" data-tpnota="' + t.id + '">📝 Nota</button>' +
          (t.tel ? '<a class="bt sec mini" href="tel:' + esc(t.tel) + '">📞 Llamar</a>' : '') +
          (ir ? (ir.url ? '<a class="bt sec mini" target="_blank" rel="noopener" href="' + esc(ir.url) + '">' + esc(ir.t) + '</a>' : '<a class="bt sec mini" href="' + esc(ir.h) + '">' + esc(ir.t) + '</a>') : '') +
          '<button class="bt sec mini" data-tpsoltar="' + t.id + '" title="Vuelve a Avisos sin nadie a cargo">↩️ Devolver a Avisos</button>' +
          '</div>' : '') +
        '</div>';
    }

    function pintar() {
      const d = st.d; if (!d) return;
      const ts = d.tareas;
      const mias = ts.filter(t => t.gestiona && t.gestiona.id === d.yo);
      const venc = ts.filter(t => t.vence && t.vence < d.hoy);
      const porP = {}; ts.forEach(t => { const k = t.gestiona ? t.gestiona.id : 0; porP[k] = (porP[k] || 0) + 1; });
      if (!['todas', 'mias', 'venc'].includes(filtro) && !porP[filtro]) filtro = 'todas';
      const lista = filtro === 'mias' ? mias : filtro === 'venc' ? venc : filtro === 'todas' ? ts : ts.filter(t => t.gestiona && String(t.gestiona.id) === String(filtro));
      const chip = (k, t, n) => '<button class="tp-chip' + (String(filtro) === String(k) ? ' on' : '') + '" data-tpf="' + k + '">' + esc(t) + ' · ' + n + '</button>';
      let h = '<div class="tp-kpis"><div><small>Mías</small><b>' + mias.length + '</b></div><div class="' + (venc.length ? 'rojo' : '') + '"><small>Vencidas</small><b>' + venc.length + '</b></div><div><small>Todas</small><b>' + ts.length + '</b></div><div><small>Hechas hoy</small><b>' + d.hechasHoy + '</b></div></div>' +
        '<div class="tp-chips">' + chip('todas', 'Todas', ts.length) + chip('mias', '🙋 Mías', mias.length) + (venc.length ? chip('venc', '⚠️ Vencidas', venc.length) : '') +
        d.personas.filter(p => porP[p.id] && p.id !== d.yo).map(p => chip(p.id, p.nombre, porP[p.id])).join('') +
        (d.puede ? '<button class="tp-chip" data-tpnueva="1">➕ Nueva tarea</button>' : '') + '</div>';
      if (!lista.length) h += '<div class="vacio"><b>✅</b>' + (ts.length ? 'Nada en este filtro.' : 'No hay tareas pendientes. Las crea «🙋 Me encargo» en un aviso, o «➕ Nueva tarea».') + '</div>';
      for (const [k, tit] of GRUPOS) {
        const g = lista.filter(t => grupo(t, d.hoy) === k);
        if (g.length) h += '<div class="tp-grp' + (k === 'venc' ? ' rojo' : '') + '">' + tit + ' · ' + g.length + '</div>' + g.map(tarjeta).join('');
      }
      el.innerHTML = '<div class="tp">' + h + '</div>';
    }

    function hoja(html) {
      const c = document.createElement('div'); c.className = 'pa-hoja';
      c.innerHTML = '<div>' + html + '<button class="bt sec" data-tpx="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
      document.body.appendChild(c);
      c.addEventListener('click', e => { if (e.target === c || e.target.closest('[data-tpx]')) c.remove(); });
      return c;
    }
    const hecho = async (r, msg) => { if (!r || !r.ok) return toast((r && r.error) || 'No se pudo', 'err'); toast(msg); await cargar(); };

    function posponer(id) {
      const hoy = st.d.hoy, op = [['Mañana', sumaDias(hoy, 1)], ['En 2 días', sumaDias(hoy, 2)], ['En una semana', sumaDias(hoy, 7)]];
      const c = hoja('<h3>⏰ ¿Para cuándo?</h3><div class="lista">' + op.map(([t, f]) => '<button class="fila" data-tpfe="' + f + '"><div class="n"><b>' + t + '</b><small>' + fmtD(f) + '</small></div></button>').join('') + '</div>' +
        '<label class="rcp-l" style="margin-top:8px">Otro día<input type="date" id="tpFe" min="' + hoy + '"></label><button class="bt pri" data-tpfeok="1" style="width:100%;margin-top:6px">Poner esa fecha</button>' +
        '<button class="bt sec" data-tpfe="" style="width:100%;margin-top:6px">Sin fecha límite</button>');
      c.addEventListener('click', async e => {
        const b = e.target.closest('[data-tpfe],[data-tpfeok]'); if (!b) return;
        const f = b.dataset.tpfeok ? c.querySelector('#tpFe').value : b.dataset.tpfe;
        if (b.dataset.tpfeok && !f) return toast('Elige el día');
        c.remove(); hecho(await api('POST', '/api/tareas/' + id + '/vence', { fecha: f || null }).catch(() => null), f ? 'Para el ' + fmtD(f) : 'Sin fecha límite');
      });
    }
    function pasar(id) {
      const c = hoja('<h3>👤 ¿A quién se la pasas?</h3><div class="lista">' + st.d.personas.map(p => '<button class="fila" data-tpa="' + p.id + '"><div class="n"><b>' + esc(p.nombre) + (p.id === st.d.yo ? ' (tú)' : '') + '</b></div><span>›</span></button>').join('') + '</div>');
      c.addEventListener('click', async e => {
        const b = e.target.closest('[data-tpa]'); if (!b) return;
        c.remove(); hecho(await api('POST', '/api/tareas/' + id + '/pasar', { user_id: Number(b.dataset.tpa) }).catch(() => null), 'Tarea pasada');
      });
    }
    async function nota(id) {
      const t = prompt('Nota de seguimiento (p. ej. «no contesta, volver a llamar a las 17 h»):', '');
      if (!t || !t.trim()) return;
      hecho(await api('POST', '/api/tareas/' + id + '/nota', { texto: t }).catch(() => null), 'Nota guardada');
    }
    function nueva() {
      const d = st.d;
      const c = hoja('<h3>➕ Nueva tarea</h3><label class="rcp-l">Qué hay que hacer<input id="tpT" placeholder="Llamar a Trend Cars por la factura de noviembre"></label>' +
        '<label class="rcp-l">Detalle (opcional)<textarea id="tpD" rows="3"></textarea></label>' +
        '<div style="display:flex;gap:6px"><label class="rcp-l" style="flex:1">Matrícula<input id="tpM"></label><label class="rcp-l" style="flex:1">Teléfono<input id="tpTel" inputmode="tel"></label></div>' +
        '<div style="display:flex;gap:6px"><label class="rcp-l" style="flex:1">Para<select id="tpP">' + d.personas.map(p => '<option value="' + p.id + '"' + (p.id === d.yo ? ' selected' : '') + '>' + esc(p.nombre) + '</option>').join('') + '</select></label>' +
        '<label class="rcp-l" style="flex:1">Para el día<input type="date" id="tpV" value="' + d.hoy + '"></label></div>' +
        '<label class="aj-si"><input type="checkbox" id="tpU"> 🔴 Urgente</label><button class="bt pri" data-tpcrear="1" style="width:100%;margin-top:8px">Crear la tarea</button>');
      setTimeout(() => c.querySelector('#tpT').focus(), 50);
      c.addEventListener('click', async e => {
        if (!e.target.closest('[data-tpcrear]')) return;
        const v = id => (c.querySelector('#' + id) || {}).value || '';
        const r = await api('POST', '/api/tareas', { titulo: v('tpT'), detalle: v('tpD'), matricula: v('tpM'), telefono: v('tpTel'), para: Number(v('tpP')), vence: v('tpV'), urgente: c.querySelector('#tpU').checked }).catch(() => null);
        if (!r || !r.ok) return toast((r && r.error) || 'No se pudo', 'err');
        c.remove(); toast('Tarea creada'); cargar();
      });
    }

    const onClick = async e => {
      let b;
      if ((b = e.target.closest('[data-tpf]'))) { filtro = b.dataset.tpf; try { localStorage.setItem('rey_tareas_f', filtro); } catch (er) { } return pintar(); }
      if (e.target.closest('[data-tpnueva]')) return nueva();
      if ((b = e.target.closest('[data-tpdet]'))) { st.abiertas[b.dataset.tpdet] = !st.abiertas[b.dataset.tpdet]; return pintar(); }
      if ((b = e.target.closest('[data-tphecha]'))) return hecho(await api('POST', '/api/avisos/' + b.dataset.tphecha + '/hecho', {}).catch(() => null), '✓ Tarea hecha');
      if ((b = e.target.closest('[data-tppos]'))) return posponer(b.dataset.tppos);
      if ((b = e.target.closest('[data-tppasar]'))) return pasar(b.dataset.tppasar);
      if ((b = e.target.closest('[data-tpnota]'))) return nota(b.dataset.tpnota);
      if ((b = e.target.closest('[data-tpsoltar]'))) { if (!confirm('¿Devolverla a Avisos, sin nadie a cargo?')) return; return hecho(await api('POST', '/api/avisos/' + b.dataset.tpsoltar + '/gestiono', { soltar: true }).catch(() => null), 'Devuelta a Avisos'); }
    };
    el.addEventListener('click', onClick);
    const onVis = () => { if (!document.hidden) cargar(); };
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => { if (!document.hidden && !document.querySelector('.pa-hoja')) cargar(); }, 60000);
    el.innerHTML = '<div class="vacio">Cargando…</div>';
    await cargar();
    return { destroy() { clearInterval(timer); el.removeEventListener('click', onClick); document.removeEventListener('visibilitychange', onVis); } };
  }
};
