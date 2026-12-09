// 09/12/2026 (José): pasar una OT de la app a otro cliente (p. ej. la garantía no acepta la reparación y paga el cliente).
// Buscar un cliente que ya existe o crear uno nuevo; si la OT tiene albaranes sin facturar, se pregunta si pasan también.
export function cambiarClienteOT({ api, esc, toast }, o, alHecho) {
  const st = { cli: null, lista: [] };
  const h = document.createElement('div'); h.className = 'pa-hoja';
  const pinta = () => {
    h.innerHTML = '<div><h3>👤 Cambiar el cliente · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">Ahora: ' + esc(o.cliente || 'sin cliente') + '</small><div class="form" style="margin-top:8px">' +
      (st.cli ? '<div class="no-cli"><b>' + esc(st.cli.nombre) + '</b> ' + esc(st.cli.movil || '') + ' <button type="button" class="bt sec mini" data-ocq="1">Cambiar</button></div>'
        : '<label>Buscar cliente <small>(nombre, móvil o NIF)</small><input id="ocBus" autocomplete="off"></label>' +
          (st.lista.length ? '<div class="no-lista">' + st.lista.map((x, i) => '<button type="button" class="bt sec" data-occ="' + i + '">' + esc(x.nombre) + (x.movil ? ' · ' + esc(x.movil) : '') + '</button>').join('') + '</div>' : '') +
          '<div class="otf-tit" style="margin-top:6px">…o crear un cliente nuevo</div><div style="display:flex;gap:6px"><label style="flex:2">Nombre<input id="ocNom"></label><label style="flex:1">Móvil<input id="ocMov" inputmode="tel"></label></div>') +
      '<small style="color:var(--mut)">Los presupuestos se quedan como están. Los datos del cliente nuevo (NIF, dirección) se completan luego en «Cambiar datos del cliente».</small>' +
      '<div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="bt sec" data-ocx="1" style="flex:1">Cancelar</button><button type="button" class="bt pri" data-ocg="1" style="flex:2">Cambiar el cliente</button></div></div></div>';
  };
  let tB;
  h.addEventListener('input', e => {
    if (e.target.id !== 'ocBus') return; clearTimeout(tB); const qq = e.target.value.trim();
    tB = setTimeout(async () => {
      if (qq.length < 3) return;
      const x = await api('GET', '/api/ots-app/buscar?cliente=' + encodeURIComponent(qq)).catch(() => null);
      st.lista = x && x.ok ? x.clientes : []; pinta();
      const i = h.querySelector('#ocBus'); if (i) { i.value = qq; i.focus(); }
    }, 350);
  });
  h.addEventListener('click', async e => {
    let t;
    if (e.target === h || e.target.closest('[data-ocx]')) return h.remove();
    if ((t = e.target.closest('[data-occ]'))) { st.cli = st.lista[+t.dataset.occ]; st.lista = []; return pinta(); }
    if (e.target.closest('[data-ocq]')) { st.cli = null; return pinta(); }
    const g = e.target.closest('[data-ocg]'); if (!g) return;
    const v = id => { const x = h.querySelector('#' + id); return x ? x.value.trim() : ''; };
    const body = st.cli ? { cliente: { id: st.cli.id } } : v('ocNom') ? { cliente: { nombre: v('ocNom'), movil: v('ocMov') } } : null;
    if (!body) return toast('Elige un cliente o escribe el nombre del nuevo', 'err');
    const al = await api('GET', '/api/albaranes?ot=' + encodeURIComponent(o.id)).catch(() => null);
    const abiertos = ((al && al.albaranes) || []).filter(a => a.estado === 'abierto');
    if (abiertos.length) body.albaranes = confirm('Esta OT tiene ' + abiertos.length + (abiertos.length === 1 ? ' albarán sin facturar' : ' albaranes sin facturar') + '. ¿Lo pasas también al cliente nuevo? (Aceptar = sí, Cancelar = se queda como está)');
    g.disabled = true;
    const x = await api('PATCH', '/api/ots-app/' + encodeURIComponent(o.id) + '/cliente-coche', body).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!x.ok) { g.disabled = false; return toast(x.error || 'No se pudo cambiar', 'err'); }
    toast('Cliente cambiado' + (x.albaranes ? ' · ' + x.albaranes + (x.albaranes === 1 ? ' albarán' : ' albaranes') + ' también' : ''));
    h.remove(); alHecho && alHecho();
  });
  pinta(); document.body.appendChild(h);
}
