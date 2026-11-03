// Módulo Ayuda: el manual de la app para el rol de cada uno (oficina y administración pueden ver también los otros),
// con buscador, capítulos desplegables y descarga en PDF.
export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { v: null, d: null, q: '', abierto: null };

    async function cargar() {
      const r = await api('GET', '/api/ayuda' + (st.v ? '?version=' + st.v : ''));
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar la ayuda') + '</div>'; return; }
      st.d = r; st.v = r.version; pintar();
    }
    const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const textoBloque = b => [b.p, b.ojo, ...(b.pasos || []), ...(b.lista || []), ...((b.faq || []).flat())].filter(Boolean).join(' ');
    function marcar(t) {
      const e = esc(t);
      if (!st.q) return e;
      const q = esc(st.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return e.replace(new RegExp('(' + q + ')', 'gi'), '<mark>$1</mark>');
    }
    function bloque(b) {
      let h = '';
      if (b.p) h += '<p>' + marcar(b.p) + '</p>';
      if (b.pasos) h += '<ol>' + b.pasos.map(x => '<li>' + marcar(x) + '</li>').join('') + '</ol>';
      if (b.lista) h += '<ul>' + b.lista.map(x => '<li>' + marcar(x) + '</li>').join('') + '</ul>';
      if (b.ojo) h += '<div class="ay-ojo">💡 ' + marcar(b.ojo) + '</div>';
      if (b.faq) h += b.faq.map(([p, r]) => '<div class="ay-faq"><b>' + marcar(p) + '</b><span>' + marcar(r) + '</span></div>').join('');
      return h;
    }
    function pintar() {
      const d = st.d, q = norm(st.q);
      let h = '';
      if (d.versiones.length > 1) h += '<div class="seg">' + d.versiones.map(x => '<button data-ver="' + x.k + '" class="' + (x.k === st.v ? 'on' : '') + '">' + esc(x.t.replace('Manual ', '').replace(/^de(l)? /, '')) + '</button>').join('') + '</div>';
      const info = d.versiones.find(x => x.k === st.v);
      h += '<div class="ay-cab"><div><b>' + esc(info.t) + '</b><small>' + esc(info.d) + '</small></div><a class="bt sec" href="/api/ayuda/manual.pdf?version=' + st.v + '" target="_blank" rel="noopener">⬇ PDF</a></div>';
      h += '<input class="ay-buscar" type="search" placeholder="🔍 Buscar en el manual (p. ej. fichar, PIN, notificaciones)" value="' + esc(st.q) + '">';
      const caps = d.capitulos.map(c => ({ ...c, secciones: c.secciones.filter(s => !q || norm(c.t + ' ' + s.t + ' ' + s.b.map(textoBloque).join(' ')).includes(q)) })).filter(c => c.secciones.length);
      if (!caps.length) h += '<div class="vacio"><b>🔍</b>No hay nada con «' + esc(st.q) + '».<br>Prueba con otra palabra.</div>';
      h += caps.map(c => '<details class="sec ay-cap"' + (q || st.abierto === c.id ? ' open' : '') + ' data-cap="' + c.id + '"><summary><span>' + c.icono + ' ' + marcar(c.t) + '</span></summary><div class="ay-cuerpo">' +
        c.secciones.map(s => '<h4>' + marcar(s.t) + '</h4>' + s.b.map(bloque).join('')).join('') + '</div></details>').join('');
      h += '<div class="ay-pie">¿No encuentras algo? Pregunta a administración.</div>';
      const foco = document.activeElement && document.activeElement.classList.contains('ay-buscar'), pos = foco ? document.activeElement.selectionStart : 0;
      el.innerHTML = h;
      if (foco) { const i = el.querySelector('.ay-buscar'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} }
    }
    const onClick = e => { const t = e.target.closest('[data-ver]'); if (t) { st.v = t.dataset.ver; st.q = ''; cargar(); } };
    const onInput = e => { if (e.target.classList.contains('ay-buscar')) { st.q = e.target.value; pintar(); } };
    const onToggle = e => { const d = e.target.closest && e.target.closest('details[data-cap]'); if (d && d.open && !st.q) st.abierto = d.dataset.cap; };
    el.addEventListener('click', onClick); el.addEventListener('input', onInput); el.addEventListener('toggle', onToggle, true);
    await cargar().catch(() => toast('No se pudo cargar la ayuda'));
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); el.removeEventListener('toggle', onToggle, true); } };
  }
};
