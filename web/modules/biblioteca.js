// Documentos del taller: biblioteca compartida (manuales, esquemas, procedimientos…). Todos consultan y todos pueden añadir.
// Un documento puede ir asociado a una OT: entonces el operario lo ve también desde la ficha del coche en Taller.
import { filaDoc, hojaDocumento, quitarDocumento } from '../biblioteca-comun.js';

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { d: null, q: '', cat: 'todas' };
    const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

    async function cargar() {
      const r = await api('GET', '/api/biblioteca');
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
      st.d = r; pintar();
    }
    const busca = x => !st.q || norm([x.titulo, x.marca, x.descripcion, x.nombre, x.autor, (st.d.categorias[x.categoria] || {}).t, x.ot && ('OT ' + x.ot.num + ' ' + x.ot.mat)].join(' ')).includes(norm(st.q));

    function pintar() {
      const d = st.d, cats = d.categorias;
      const lista = d.documentos.filter(busca);
      const nOT = lista.filter(x => x.ot).length;
      let h = '<div class="bi-cab"><button class="bt pri" data-anadir="1">➕ Añadir documento</button></div>' +
        '<div class="t-buscar"><span>🔍</span><input type="search" id="biBuscar" placeholder="Buscar: título, marca, modelo, OT, matrícula…" value="' + esc(st.q) + '" autocomplete="off"></div>' +
        '<div class="chips"><button class="chip' + (st.cat === 'todas' ? ' on' : '') + '" data-cat="todas">Todos · ' + lista.length + '</button>' +
        (nOT ? '<button class="chip' + (st.cat === 'ot' ? ' on' : '') + '" data-cat="ot">🧾 De OT · ' + nOT + '</button>' : '') +
        Object.entries(cats).map(([k, c]) => { const n = lista.filter(x => x.categoria === k).length; return n ? '<button class="chip' + (st.cat === k ? ' on' : '') + '" data-cat="' + k + '">' + c.i + ' ' + esc(c.t) + ' · ' + n + '</button>' : ''; }).join('') + '</div>';
      const ver = lista.filter(x => st.cat === 'todas' || (st.cat === 'ot' ? !!x.ot : x.categoria === st.cat));
      if (!d.documentos.length) h += '<div class="vacio"><b>📚</b>Todavía no hay documentos.<br>Añade manuales, esquemas o procedimientos para que los tenga todo el taller.</div>';
      else if (!ver.length) h += '<div class="vacio"><b>🔍</b>No hay nada con «' + esc(st.q) + '».</div>';
      else if (st.cat === 'ot') {
        // agrupados por OT
        const grupos = {};
        for (const x of ver) (grupos[x.ot.id] = grupos[x.ot.id] || { ot: x.ot, xs: [] }).xs.push(x);
        for (const g of Object.values(grupos)) h += '<div class="pa-cat">🧾 OT ' + esc(g.ot.num) + (g.ot.mat ? ' · ' + esc(g.ot.mat) : '') + '</div>' + g.xs.map(x => filaDoc(x, esc, { conOT: false })).join('');
      } else {
        for (const k of Object.keys(cats)) {
          const xs = ver.filter(x => x.categoria === k);
          if (xs.length) h += '<div class="pa-cat">' + cats[k].i + ' ' + esc(cats[k].t) + '</div>' + xs.map(x => filaDoc(x, esc)).join('');
        }
      }
      h += '<div class="ay-pie">Los ve toda la plantilla. Los asociados a una OT salen también en la ficha del coche. Cada uno puede cambiar o quitar lo que ha subido; oficina y administración, cualquiera.</div>';
      const foco = document.activeElement && document.activeElement.id === 'biBuscar', pos = foco ? document.activeElement.selectionStart : 0;
      el.innerHTML = h;
      if (foco) { const i = el.querySelector('#biBuscar'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} }
    }

    const onClick = async e => {
      const t = e.target.closest('[data-anadir],[data-cat],[data-bieditar],[data-biquitar]'); if (!t) return;
      if (t.dataset.anadir) { if (await hojaDocumento(ctx, { categorias: st.d.categorias, ots: st.d.ots })) cargar(); return; }
      if (t.dataset.cat) { st.cat = t.dataset.cat; return pintar(); }
      const x = st.d.documentos.find(y => y.id === Number(t.dataset.bieditar || t.dataset.biquitar));
      if (t.dataset.bieditar) { if (await hojaDocumento(ctx, { doc: x, categorias: st.d.categorias, ots: st.d.ots })) cargar(); return; }
      if (t.dataset.biquitar && await quitarDocumento(ctx, x)) cargar();
    };
    const onInput = e => { if (e.target.id === 'biBuscar') { st.q = e.target.value; pintar(); } };
    el.addEventListener('click', onClick); el.addEventListener('input', onInput);
    await cargar().catch(() => toast('No se pudieron cargar los documentos'));
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); document.querySelectorAll('.pa-hoja').forEach(x => x.remove()); } };
  }
};
