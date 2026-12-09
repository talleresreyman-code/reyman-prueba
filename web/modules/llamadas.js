// 📞 Llamadas (28/11/2026): cómo están los fijos, los números del día, las llamadas por devolver y las de hoy (habladas,
// hechas y perdidas, con su nota). «Llamar desde el fijo» sale al tocar cualquier número (llamar-fijo.js).
// Administración: ⚙️ El teléfono en la app y ☎️ Teléfonos fijos (telefono-ajustes.js).
const hora = s => s ? new Date(s).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }) : '';
const dh = s => s ? new Date(s).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const hoyISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { dia: hoyISO(), d: null, timer: null };
    const admin = ctx.puede('admin.taller');

    async function cargar() {
      const r = await api('GET', '/api/llamadas/resumen?dia=' + st.dia).catch(() => null);
      st.d = r && r.ok ? r : { error: (r && r.error) || 'No se pudo cargar' };
      pintar();
      ctx.insignia('llamadas', st.d.porDevolver ? st.d.porDevolver.length : 0, '');
    }
    const quien = l => (l.clienteId ? '<a href="#/clientes/' + l.clienteId + '">👤 ' + esc(l.nombre || 'Cliente') + '</a>' : esc(l.nombre || 'Sin cliente en la app'));
    const tel = (n, l = {}) => n ? '<a href="tel:' + esc(n) + '" data-fijoll="' + (l.tipo === 'perdida' || l.veces ? l.id : '') + '" data-fijocli="' + (l.clienteId || '') + '">' + esc(n) + '</a>' : 'número oculto';

    function pintar() {
      const d = st.d || {};
      if (d.error) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(d.error) + '</div>'; return; }
      const n = d.numeros || {}, esHoy = st.dia === hoyISO();
      let h = '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:10px"><div class="tel-fijos" style="flex:1;margin:0">' +
        (d.fijos || []).map(f => '<span class="tel-fijo ' + (f.estado === 'libre' ? '' : 'ocu') + '">☎️ ' + esc(f.nombre || f.de || 'Fijo') + ': ' + (f.estado === 'libre' ? (f.dnd ? 'no molestar' : 'libre') : esc(f.estado) + (f.quien ? ' · ' + esc(f.quien) : '')) + '</span>').join('') + '</div>' +
        '<input type="date" id="llDia" value="' + st.dia + '" style="width:auto">' +
        (admin ? '<button class="bt sec mini" data-llcfg="1">⚙️ El teléfono en la app</button><button class="bt sec mini" data-llfijos="1">☎️ Teléfonos fijos</button>' : '') + '</div>';
      h += '<div class="tel-num">' +
        '<div><small>Habladas' + (esHoy ? ' hoy' : '') + '</small><b>' + (n.habladas || 0) + '</b></div>' +
        '<div><small>Hechas desde los fijos</small><b>' + (n.salientes || 0) + '</b></div>' +
        '<div><small>Perdidas</small><b style="color:' + (n.perdidas ? 'var(--rojo)' : 'inherit') + '">' + (n.perdidas || 0) + '</b></div>' +
        '<div><small>Devueltas en</small><b>' + (n.devueltasMin == null ? '—' : n.devueltasMin + ' min') + '</b></div>' +
        '<div><small>Más perdidas</small><b>' + (n.peorFranja == null ? '—' : n.peorFranja + ':00–' + (n.peorFranja + 1) + ':00') + '</b></div>' +
        '<div><small>Minutos hablados</small><b>' + (n.minutos || 0) + '</b></div></div>';
      h += '<div class="asis-cab"><h3>📞 Por devolver · ' + d.porDevolver.length + '</h3></div><div class="lista">' + (d.porDevolver.map(l => '<div class="fila" style="align-items:flex-start"><div class="n"><b>' + quien(l) + '</b><small>' +
          tel(l.telefono, l) + ' · perdida ' + dh(l.cuando) + (l.veces > 1 ? ' · ' + l.veces + ' veces' : '') + (l.matricula ? ' · <span class="plate">' + esc(l.matricula) + '</span>' : '') + (l.opcion ? ' · ' + esc(l.opcion) : '') + '</small></div>' +
          '<div style="display:flex;flex-direction:column;gap:4px">' + (l.telefono ? '<a class="bt pri mini" href="tel:' + esc(l.telefono) + '" data-fijoll="' + l.id + '" data-fijocli="' + (l.clienteId || '') + '">📞 Llamar</a>' : '') +
          '<button class="bt sec mini" data-lldev="' + l.id + '">✔ Devuelta</button></div></div>').join('') || '<div class="vacio" style="padding:12px">✅ No hay llamadas por devolver.</div>') + '</div>';
      h += '<div class="asis-cab"><h3>🕘 ' + (esHoy ? 'Llamadas de hoy' : 'Llamadas del ' + st.dia.split('-').reverse().join('/')) + ' · ' + d.hoy.length + '</h3></div><div class="lista">' + (d.hoy.map(l => {
        const ico = l.tipo === 'perdida' ? '🔴' : l.tipo === 'saliente' ? '↗️' : '↙️';
        const que = l.tipo === 'perdida' ? (l.devuelta ? 'perdida · ✅ devuelta por ' + esc(l.devuelta.por || '—') : 'perdida · sin devolver') : (l.tipo === 'saliente' ? 'hecha' : 'recibida') +
          (l.duracion != null ? ' · ' + mmss(l.duracion) : l.resultado === 'no_contesta' ? ' · no contestó' : '') + (l.de ? ' · ' + esc(l.de) : '');
        const nota = [l.motivo, l.nota].filter(Boolean).join(': ');
        return '<div class="fila" style="align-items:flex-start"><div class="n"><b>' + ico + ' ' + hora(l.cuando) + ' · ' + quien(l) + '</b><small>' + tel(l.numero, l) + ' · ' + que + (nota ? '<br>📝 ' + esc(nota) + (l.ot ? ' (OT ' + esc(l.ot) + ')' : '') : '') + '</small></div></div>';
      }).join('') || '<div class="vacio" style="padding:12px">Ninguna.</div>') + '</div>';
      h += '<small style="color:var(--mut);display:block;margin-top:8px">Toca un número para llamar desde tu fijo. Las perdidas llegan solas de los fijos y de QuickTalk; las habladas, de los fijos.</small>';
      el.innerHTML = h;
    }

    const onClick = async e => {
      let t;
      if (e.target.closest('[data-llcfg]')) return import('../telefono-ajustes.js').then(m => m.hojaTelefonoApp({ api, esc, toast }));
      if (e.target.closest('[data-llfijos]')) return import('../telefono-ajustes.js').then(m => m.hojaFijos({ api, esc, toast }));
      if ((t = e.target.closest('[data-lldev]'))) {
        const nota = prompt('¿Algo que apuntar? (opcional: «cita el lunes», «no contesta»…)', '');
        if (nota === null) return;
        const x = await api('POST', '/api/clientes/llamadas/' + t.dataset.lldev + '/devuelta', { nota }).catch(() => null);
        if (!x || !x.ok) return toast((x && x.error) || 'No se pudo', 'err');
        toast('Apuntada como devuelta'); return cargar();
      }
    };
    const onChange = e => { if (e.target.id === 'llDia' && e.target.value) { st.dia = e.target.value; cargar(); } };
    const alFijo = () => cargar();
    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    document.addEventListener('llamada-fijo', alFijo);
    await cargar();
    st.timer = setInterval(() => { if (!document.hidden && !document.querySelector('.pa-hoja')) cargar(); }, 20000);
    return { destroy() { clearInterval(st.timer); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); document.removeEventListener('llamada-fijo', alFijo); } };
  }
};
