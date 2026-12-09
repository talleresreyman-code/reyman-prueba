// Panel de datos: todos los listados de la app en un sitio, con filtros y descarga en Excel.
import { leer, guardar } from '../lib.js';

const eur = n => Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const haceDias = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };

export default {
  async mount(el, ctx) {
    const { api, esc } = ctx;
    const st = { lista: [], id: leer('datos_id') || '', desde: haceDias(30), hasta: hoy(), q: '', foco: false };
    const r = await api('GET', '/api/datos');
    if (!r.ok) { el.innerHTML = '<div class="vacio">⚠️ ' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
    st.lista = r.listados;
    if (!st.lista.length) { el.innerHTML = '<div class="vacio"><b>📑</b>No tienes ningún listado disponible.</div>'; return; }
    if (!st.lista.some(l => l.id === st.id)) st.id = st.lista[0].id;
    const grupos = [...new Set(st.lista.map(l => l.g))];
    // orden de cada listado (tocando el título de la columna): se recuerda para la próxima vez
    const ordenDe = id => { try { const o = JSON.parse(leer('datos_orden_' + id) || 'null'); return o && o.k ? o : null; } catch (e) { return null; } };
    const qs = L => { const o = ordenDe(L.id); return new URLSearchParams(Object.assign({ q: st.q }, L.fechas ? { desde: st.desde, hasta: st.hasta } : {}, o ? { orden: o.k, dir: o.dir } : {})).toString(); };
    const editaFichas = ['citas.gestionar', 'taller.recepcion', 'materiales.gestionar', 'facturacion.borradores'].some(k => ctx.puede && ctx.puede(k));
    const celda = (v, tipo) => tipo === 'eur' ? (v === '' ? '' : eur(v)) : tipo === 'num' ? (v === '' ? '' : Number(v).toLocaleString('es-ES')) : esc(v);

    async function pintar() {
      const L = st.lista.find(l => l.id === st.id);
      el.innerHTML = '<div class="dt-cab"><select id="dtL">' + grupos.map(g => '<optgroup label="' + esc(g) + '">' + st.lista.filter(l => l.g === g).map(l => '<option value="' + l.id + '"' + (l.id === st.id ? ' selected' : '') + '>' + esc(l.t) + '</option>').join('') + '</optgroup>').join('') + '</select>' +
        (L.fechas ? '<input type="date" id="dtD" value="' + st.desde + '"><input type="date" id="dtH" value="' + st.hasta + '">' : '') +
        '<input type="search" id="dtQ" placeholder="Buscar…" value="' + esc(st.q) + '">' +
        (L.editar && editaFichas ? '<button class="bt sec" data-dtnuevo="1">' + (L.editar === 'cliente' ? '➕ Cliente nuevo' : '➕ Coche nuevo') + '</button>' : '') +
        '<a class="bt pri" href="/api/datos/' + L.id + '/csv?' + qs(L) + '" download>⬇️ Excel</a></div><div id="dtR"><div class="vacio">Cargando…</div></div>';
      if (st.foco) { const i = el.querySelector('#dtQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); st.foco = false; }
      const d = await api('GET', '/api/datos/' + L.id + '?' + qs(L));
      const box = el.querySelector('#dtR'); if (!box) return;
      if (!d.ok) { box.innerHTML = '<div class="vacio">⚠️ ' + esc(d.error || 'Error') + '</div>'; return; }
      box.innerHTML = '<small style="color:var(--mut);display:block;margin:6px 0">' + d.total.toLocaleString('es-ES') + ' filas' + (d.total > d.mostrados ? ' · se ven las ' + d.mostrados + ' primeras; el Excel lleva todas' : '') +
        (d.sumas && Object.keys(d.sumas).length ? ' · ' + L.cols.filter(c => d.sumas[c.k] != null).map(c => esc(c.t) + ': <b>' + eur(d.sumas[c.k]) + '</b>').join(' · ') : '') + '</small>' +
        (d.filas.length ? '<div class="dt-tabla"><table><thead><tr>' + L.cols.map(c => { const o = ordenDe(L.id), on = o && o.k === c.k;
            return '<th data-dtorden="' + c.k + '" style="cursor:pointer;white-space:nowrap' + (on ? ';color:var(--acc)' : '') + '"' + (c.tipo === 'eur' || c.tipo === 'num' ? ' class="n"' : '') + ' title="Ordenar">' + esc(c.t) + (on ? (o.dir === 'desc' ? ' ▼' : ' ▲') : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
          d.filas.map(f => '<tr' + (L.editar && editaFichas && f._id ? ' data-dtfila="' + f._id + '" style="cursor:pointer"' : '') + '>' + L.cols.map(c => '<td' + (c.tipo === 'eur' || c.tipo === 'num' ? ' class="n"' : '') + '>' + celda(f[c.k], c.tipo) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
          : '<div class="vacio">No hay nada con estos filtros.</div>');
    }
    el.addEventListener('click', async e => {
      const L = st.lista.find(l => l.id === st.id); let t;
      if ((t = e.target.closest('[data-dtorden]'))) {
        // 1er toque: de menor a mayor · 2º: de mayor a menor · 3º: el orden de siempre
        const o = ordenDe(L.id), k = t.dataset.dtorden;
        const n = !o || o.k !== k ? { k, dir: 'asc' } : o.dir === 'asc' ? { k, dir: 'desc' } : null;
        guardar('datos_orden_' + L.id, n ? JSON.stringify(n) : null);
        return pintar();
      }
      if ((t = e.target.closest('[data-dtfila],[data-dtnuevo]'))) {
        const { hojaCliente, hojaVehiculo } = await import('../fichas-edit.js');
        const id = t.dataset.dtfila ? Number(t.dataset.dtfila) : null;
        return L.editar === 'cliente' ? hojaCliente(ctx, { id, alGuardar: () => pintar() }) : hojaVehiculo(ctx, { id, alGuardar: () => pintar() });
      }
    });
    el.addEventListener('change', e => {
      if (e.target.id === 'dtL') { st.id = e.target.value; guardar('datos_id', st.id); return pintar(); }
      if (e.target.id === 'dtD') { st.desde = e.target.value; return pintar(); }
      if (e.target.id === 'dtH') { st.hasta = e.target.value; return pintar(); }
    });
    let t; el.addEventListener('input', e => { if (e.target.id === 'dtQ') { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; st.foco = true; pintar(); }, 400); } });
    await pintar();
    return { destroy() { } };
  }
};
