// Selector «➕ Añadir trabajo / material» (fase 2 del catálogo, 22/11/2026): el mismo en la cita, la OT, el presupuesto y el albarán.
// elegirTrabajo(ctx, { ot, segmento, conMecanico, soloTrabajos, titulo }) → Promise de:
//   { tipo: 'trabajo', trabajoId, desc, horas, mecanicoId, lineas }  (lineas: mano de obra con el código MO de su familia + materiales)
//   { tipo: 'libre', desc, horas, mecanicoId, lineas }                 (trabajo escrito a mano; si se guarda en el catálogo, pasa a 'trabajo')
//   { tipo: 'material', lineas }                                       (una pieza del catálogo de materiales o de las tarifas)
//   null si se cierra sin elegir.
// fichaMaterial(ctx, { id, codigo }): ficha rápida de una pieza desde cualquier línea (precios, stock, compras y proveedores).
// avisoMaterial(linea): «por debajo del coste» o «sin stock» para las líneas que llevan _coste / _stock.
const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const n2 = n => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 });
const nf = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
const SEG = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';

export function avisoMaterial(l) {
  if (!l || l.tipo === 'mo') return '';
  const neto = nf(l.precio) * (1 - nf(l.dto) / 100);
  if (l._coste != null && l._coste > 0 && neto < l._coste) return '⚠️ Por debajo del coste (' + eur(l._coste) + ')';
  if (l._stock != null && l._stock <= 0) return '⚠️ Sin stock';
  return '';
}
// línea de presupuesto de una pieza encontrada en /api/materiales/buscar (k: 'm' catálogo, 't' tarifa)
export function lineaMaterial(x, dtoDe) {
  const m = x.m;
  return { tipo: 'material', ref: m.codigo, desc: String(m.descripcion || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''), uds: 1, precio: m.pvp || 0, dto: x.k === 'm' && dtoDe ? dtoDe(m.tipoId) : 0, iva: m.iva || 21,
    material_id: x.k === 'm' ? m.id : null, tarifa_id: x.k === 't' ? m.id : null, _coste: x.k === 'm' ? (m.ultCompraPrecio || m.precioMedio || null) : (m.precioMedio || null), _stock: x.k === 'm' && m.controlaStock ? m.stockGemicar : null };
}

export function elegirTrabajo(ctx, { ot = '', otId = '', segmento = '', conMecanico = false, soloTrabajos = false, titulo = '➕ Añadir trabajo' } = {}) {
  const { api, toast, esc } = ctx;
  return new Promise(resolve => {
    const st = { pest: 'trab', q: '', fam: '', soloOfertas: false, info: null, lista: [], elegido: null, segmento, libre: false, mats: [] };
    let timer = null, hecho = false;
    const capa = document.createElement('div'); capa.className = 'pa-hoja sel-trab';
    capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">' + esc(titulo) + '</h3><button class="bt sec mini" data-scerrar="1">✕</button></div><div data-scuerpo="1"><div class="vacio">Cargando…</div></div></div>';
    document.body.appendChild(capa);
    const cuerpo = capa.querySelector('[data-scuerpo]');
    const fin = v => { if (hecho) return; hecho = true; clearTimeout(timer); capa.remove(); resolve(v); };
    const val = id => { const x = capa.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };

    async function inicio() {
      const r = await api('GET', '/api/catalogo').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { cuerpo.innerHTML = '<div class="vacio">' + esc(r.error || 'No puedes usar el catálogo de trabajos') + '</div>'; return; }
      st.info = r; await buscar();
    }
    let nBus = 0;
    async function buscar() {
      const n = ++nBus;
      const p = new URLSearchParams({ q: st.q.trim(), familia: st.fam });
      if (st.segmento) p.set('segmento', st.segmento);
      if (ot) p.set('ot', ot); else if (otId) p.set('otId', otId);
      const r = await api('GET', '/api/catalogo/trabajos?' + p).catch(() => ({ ok: false }));
      if (n !== nBus) return;   // llegó tarde: ya se buscó otra cosa
      st.lista = r.ok ? r.trabajos : [];
      if (r.ok && !st.segmento) st.segmento = r.segmento || '';
      pintar();
    }
    function pintar() {
      const foco = document.activeElement && document.activeElement.id;
      let h = soloTrabajos ? '' : '<div class="seg co-tabs" style="margin-bottom:6px"><button data-spest="trab" class="' + (st.pest === 'trab' ? 'on' : '') + '">🔧 Trabajos</button><button data-spest="mat" class="' + (st.pest === 'mat' ? 'on' : '') + '">🔩 Materiales</button></div>';
      if (st.pest === 'mat') {
        h += '<input type="search" id="sMq" placeholder="🔍 Referencia, descripción o marca" value="' + esc(st.qm || '') + '" style="width:100%;margin:4px 0">' +
          '<div class="lista">' + (st.mats.length ? st.mats.map((x, i) => { const l = lineaMaterial(x), av = avisoMaterial(l);
            return '<button class="fila" data-smat="' + i + '"><div class="n"><b>' + esc(x.m.codigo) + ' · ' + esc(x.m.descripcion) + '</b><small>' + (x.k === 't' ? '🏷️ tarifa' : '📦 catálogo') + (x.m.marca ? ' · ' + esc(x.m.marca) : '') +
              (x.k === 'm' && x.m.controlaStock && x.m.stockGemicar != null ? ' · stock ' + n2(x.m.stockGemicar) : '') + (x.k === 'm' && x.m.ultCompra ? ' · comprado ' + dm(x.m.ultCompra) + (x.m.proveedor ? ' ' + esc(x.m.proveedor) : '') : '') + (av ? ' · <span class="sel-av">' + av + '</span>' : '') + '</small></div><b>' + eur(x.m.pvp) + '</b></button>'; }).join('')
            : '<div class="vacio" style="padding:12px">' + ((st.qm || '').length < 2 ? 'Escribe al menos 2 letras.' : 'Nada en el catálogo ni en las tarifas.') + '</div>') + '</div>';
        cuerpo.innerHTML = h;
      } else if (st.elegido || st.libre) {
        const x = st.elegido;
        h += '<div class="sel-el"><b>' + (x ? esc(x.icono + ' ' + x.descripcion) : '✏️ Trabajo libre') + '</b>' + (x ? '<small>' + esc([x.codigo, x.familia, x.nMateriales ? x.nMateriales + ' materiales' : 'sin materiales', x.precio.oferta ? '🏷️ ' + (x.precio.oferta.nombre || 'oferta') : ''].filter(Boolean).join(' · ')) + '</small>' : '') + '</div><div class="form">' +
          (x ? '' : '<label>Trabajo<input id="sDesc" value="' + esc(st.desc || st.q.toUpperCase()) + '" placeholder="Ej.: SUSTITUCION BOMBA DE AGUA"></label>') +
          '<div class="no-fila"><label style="flex:1">Tiempo (horas)<input id="sHoras" inputmode="decimal" value="' + esc(st.horas != null ? st.horas : x ? n2(x.minutos / 60) : '1') + '"></label>' +
          (conMecanico ? '<label style="flex:2">Mecánico<select id="sMec"><option value="">— sin asignar —</option>' + st.info.mecanicos.map(m => '<option value="' + m.id + '"' + (String(m.id) === String(st.mec != null ? st.mec : x ? x.mecanicoId || '' : '') ? ' selected' : '') + '>' + esc(m.nombre) + '</option>').join('') + '</select></label>' : '') + '</div>' +
          (x && x.especialidad ? '<small style="color:var(--mut)">Especialidad: ' + esc(x.especialidad) + '</small>' : '') +
          (!x && st.info.puede.gestionar ? '<label class="aj-si"><input type="checkbox" id="sGuardar"> Guardar también en el catálogo' + '</label><label id="sFamL" style="display:none">Familia<select id="sFam">' + st.info.familias.filter(f => f.activo).map(f => '<option value="' + f.id + '">' + esc(f.icono + ' ' + f.nombre) + '</option>').join('') + '</select></label>' : '') + '</div>' +
          (x ? '<div class="sel-precio">' + (x.precioTipo === 'cerrado' ? 'Precio cerrado' : 'Por horas') + ' · para ' + esc(SEG(st.segmento) || 'cualquier cliente') + ': <b>' + eur(x.precio.final) + '</b>' + (x.precio.oferta ? ' <span class="et-of">Oferta</span>' : '') + '<br><small>Se añade la mano de obra' + (x.nMateriales ? ' y sus materiales (quítalos o cambia la referencia si hace falta)' : '') + '.</small></div>' : '') +
          '<div style="display:flex;gap:6px;margin-top:10px"><button class="bt sec" data-svolver="1" style="flex:1">‹ Otro</button><button class="bt pri" data-sok="1" style="flex:2">Añadir</button></div>';
        cuerpo.innerHTML = h;
        const g = capa.querySelector('#sGuardar'); if (g) g.addEventListener('change', () => { capa.querySelector('#sFamL').style.display = g.checked ? '' : 'none'; });
      } else {
        const fs = st.info.familias.filter(f => f.activo);
        h += '<input type="search" id="sQ" placeholder="🔍 Busca: frenos, distribución, 113…" value="' + esc(st.q) + '" style="width:100%;margin:4px 0">' +
          '<div class="chips" style="margin:6px 0"><button class="chip' + (!st.fam && !st.soloOfertas ? ' on' : '') + '" data-sfam="">Todas</button><button class="chip' + (st.soloOfertas ? ' on' : '') + '" data-sofer="1">🏷️ Ofertas</button>' +
          fs.map(f => '<button class="chip' + (String(st.fam) === String(f.id) ? ' on' : '') + '" data-sfam="' + f.id + '">' + esc(f.icono + ' ' + f.nombre) + '</button>').join('') + '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;margin:2px 0 6px"><small style="color:var(--mut)">Precio para</small><select id="sSeg" style="flex:1">' + st.info.segmentos.map(s => '<option value="' + esc(s) + '"' + (s === st.segmento ? ' selected' : '') + '>' + esc(SEG(s)) + '</option>').join('') + '</select></div>';
        const ls = st.soloOfertas ? st.lista.filter(x => x.precio.oferta) : st.lista;
        h += '<div class="lista" style="max-height:48vh;overflow:auto">' + (ls.length ? ls.slice(0, 80).map(x => '<button class="fila" data-sel="' + x.id + '"><span style="font-size:20px">' + esc(x.icono) + '</span><div class="n"><b>' + esc(x.descripcion) + (x.precio.oferta ? ' <span class="et-of">Oferta</span>' : '') + '</b><small>' +
          esc([x.codigo, n2(x.minutos / 60) + ' h', x.precioTipo === 'cerrado' ? 'precio cerrado' : '', x.nMateriales ? x.nMateriales + ' materiales' : ''].filter(Boolean).join(' · ')) + '</small></div><b>' + eur(x.precio.final) + '</b></button>').join('')
          : '<div class="vacio" style="padding:12px">Nada en el catálogo con esa búsqueda.</div>') + '</div>' +
          '<button class="bt sec" data-slibre="1" style="width:100%;margin-top:8px">✏️ Trabajo libre (no está en el catálogo)</button>';
        cuerpo.innerHTML = h;
      }
      if (foco) { const f = capa.querySelector('#' + foco); if (f && f.tagName === 'INPUT' && f.type === 'search') { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }
    }
    capa.addEventListener('input', e => {
      if (e.target.id === 'sQ') { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value; buscar(); }, 300); }
      if (e.target.id === 'sMq') { clearTimeout(timer); timer = setTimeout(async () => {
        st.qm = e.target.value.trim();
        if (st.qm.length < 2) { st.mats = []; return pintar(); }
        const r = await api('GET', '/api/materiales/buscar?q=' + encodeURIComponent(st.qm)).catch(() => ({}));
        st.mats = [...(r.catalogo || []).map(m => ({ k: 'm', m })), ...(r.tarifas || []).map(m => ({ k: 't', m }))]; pintar();
      }, 300); }
    });
    capa.addEventListener('change', e => { if (e.target.id === 'sSeg') { st.segmento = e.target.value; buscar(); } });
    capa.addEventListener('click', async e => {
      if (e.target === capa || e.target.closest('[data-scerrar]')) return fin(null);
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.spest) { st.pest = b.dataset.spest; return pintar(); }
      if (b.dataset.sfam !== undefined) { st.fam = b.dataset.sfam; st.soloOfertas = false; return buscar(); }
      if (b.dataset.sofer) { st.soloOfertas = !st.soloOfertas; st.fam = ''; return buscar(); }
      if (b.dataset.sel) { st.elegido = st.lista.find(x => String(x.id) === b.dataset.sel); st.horas = null; st.mec = null; return pintar(); }
      if (b.dataset.slibre) { st.libre = true; st.elegido = null; st.horas = null; return pintar(); }
      if (b.dataset.svolver) { st.elegido = null; st.libre = false; return pintar(); }
      if (b.dataset.smat) { const x = st.mats[+b.dataset.smat]; return fin({ tipo: 'material', lineas: [lineaMaterial(x)] }); }
      if (b.dataset.sok) {
        const horas = nf(val('sHoras')), mecanicoId = conMecanico && val('sMec') ? Number(val('sMec')) : null;
        let x = st.elegido;
        if (!x) {
          const desc = val('sDesc').toUpperCase();
          if (!desc) return toast('Escribe el trabajo');
          if (val('sGuardar')) {
            b.disabled = true;
            const r = await api('POST', '/api/catalogo/trabajos', { descripcion: desc, horas, familiaId: val('sFam') || null });
            b.disabled = false;
            if (!r.ok) return toast(r.error || 'No se pudo guardar en el catálogo', 'err');
            toast('Guardado en el catálogo');
            x = { id: r.id, descripcion: desc };
          } else {
            const cf = st.info;
            return fin({ tipo: 'libre', desc, horas, mecanicoId, lineas: [{ tipo: 'mo', ref: '', desc, uds: horas || 1, precio: cf.precioHora, dto: cf.dtoMO, iva: 21 }] });
          }
        }
        b.disabled = true;
        const p = new URLSearchParams({ horas: String(horas || '') }); if (st.segmento) p.set('segmento', st.segmento);
        if (ot) p.set('ot', ot); else if (otId) p.set('otId', otId);   // la OT también da las condiciones especiales del cliente
        const r = await api('GET', '/api/catalogo/trabajos/' + x.id + '/lineas?' + p).catch(() => ({ ok: false, error: 'Sin conexión' }));
        b.disabled = false;
        if (!r.ok) return toast(r.error || 'No se pudo', 'err');
        return fin({ tipo: 'trabajo', trabajoId: x.id, desc: x.descripcion, horas: horas || (r.minutos || 0) / 60, mecanicoId, lineas: r.lineas });
      }
    });
    inicio();
  });
}

// Ficha rápida de una pieza (desde cualquier línea): por id del catálogo de materiales o por su referencia
export async function fichaMaterial(ctx, { id = null, codigo = '' } = {}) {
  const { api, toast, esc } = ctx;
  if (!id && codigo) {
    const r = await api('GET', '/api/materiales/buscar?q=' + encodeURIComponent(codigo)).catch(() => ({}));
    const cod = String(codigo).toUpperCase().replace(/[\s.\-/]/g, '');
    const m = (r.catalogo || []).find(x => String(x.codigo).toUpperCase().replace(/[\s.\-/]/g, '') === cod);
    if (!m) { const t = (r.tarifas || []).find(x => String(x.codigo).toUpperCase().replace(/[\s.\-/]/g, '') === cod);
      return toast(t ? codigo + ': está en la tarifa de ' + (t.marca || 'la marca') + ' (PVP ' + eur(t.pvp) + '), todavía no en el catálogo' : 'La referencia ' + codigo + ' no está en el catálogo de materiales'); }
    id = m.id;
  }
  if (!id) return;
  const r = await api('GET', '/api/materiales/' + id).catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) return toast(r.error || 'No se pudo abrir', 'err');
  const m = r.material, s = r.resumen;
  const dato = (t, x) => x ? '<div><span>' + t + '</span><b>' + x + '</b></div>' : '';
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  capa.innerHTML = '<div><h3>🔩 ' + esc(m.codigo) + '</h3><p style="margin:0 0 6px">' + esc(m.descripcion) + '</p><small style="color:var(--mut)">' + esc([m.marca, m.familia].filter(Boolean).join(' · ')) + '</small>' +
    '<div class="co-kpi">' + dato('PVP', eur(m.pvp)) + dato('Última compra', m.ultCompra ? eur(m.ultCompraPrecio) + '<small>' + dm(m.ultCompra) + (m.proveedor ? ' · ' + esc(m.proveedor) : '') + '</small>' : '') +
    dato('Precio medio compra (12 m)', s.precioMedioCompra != null ? eur(s.precioMedioCompra) : '') + dato('Precio medio venta (12 m)', s.precioMedioVenta != null ? eur(s.precioMedioVenta) : '') +
    dato('Margen', s.margenPct != null ? s.margenPct.toLocaleString('es-ES') + ' %' : '') + dato('Compradas / vendidas (12 m)', n2(s.compradas) + ' / ' + n2(s.vendidas)) +
    dato('Stock', m.stockGemicar != null ? n2(m.stockGemicar) + (m.ubicacion ? '<small>' + esc(m.ubicacion) + '</small>' : '') : '') + '</div>' +
    (r.proveedores.length ? '<div class="otf-tit">🏭 Proveedores</div><div class="lista">' + r.proveedores.map(p => '<div class="fila"><div class="n"><b>' + esc(p.nombre) + '</b><small>' + p.veces + (p.veces === 1 ? ' compra' : ' compras') + ' · última ' + dm(p.ultima) + '</small></div><b>' + eur(p.precio) + '</b></div>').join('') + '</div>' : '') +
    (r.compras.length ? '<div class="otf-tit">🧾 Últimas compras</div><div class="lista">' + r.compras.slice(0, 5).map(x => '<div class="fila"><div class="n"><b>' + dm(x.fecha) + ' · ' + esc(x.proveedor) + '</b><small>' + n2(x.unidades) + ' × ' + eur(x.precio) + (x.ot ? ' · OT ' + esc(x.ot) : '') + '</small></div></div>').join('') + '</div>' : '') +
    (m.id ? '<button class="bt sec" data-fmcampos="1" style="width:100%;margin-top:10px">🧩 Más datos</button>' : '') +
    '<a class="bt sec" href="#/materiales" style="display:block;text-align:center;margin-top:10px" data-fmcerrar="1">Abrir en Materiales</a>' +
    '<button class="bt sec" data-fmcerrar="1" style="width:100%;margin-top:6px">Cerrar</button></div>';
  document.body.appendChild(capa);
  capa.addEventListener('click', e => {
    if (e.target === capa || e.target.closest('[data-fmcerrar]')) return capa.remove();
    if (e.target.closest('[data-fmcampos]')) import('./campos-fichas.js').then(x => x.hojaCamposFicha(ctx, 'material', m.id, m.codigo));
  });
}
