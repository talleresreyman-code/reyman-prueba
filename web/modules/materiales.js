// Materiales: catálogo de trabajo (de GemiCar, de los albaranes o a mano), tarifas de marcas, tipos generales y compras por tipo.
// En la app se cambia el tipo, la casilla de stock, activo y notas; los dados de alta a mano se editan enteros.
import { leer, guardar } from '../lib.js';
import { crearEditorPresupuesto, nuevoPresupuesto } from '../presupuesto-editor.js';
// 03/12/2026: al repintar con los resultados se respeta lo que se ha seguido escribiendo en el buscador (antes se comía cifras)
const vivo = (c, id, d) => { const x = c && c.querySelector && c.querySelector('#' + id); return x ? x.value : d; };

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
const n2 = n => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 });
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const haceDias = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };
const ORIGEN = { gemicar: 'GemiCar', albaran: 'creado al llegar en un albarán', tarifa: 'pasado desde tarifas', mano: 'alta a mano' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { pest: leer('mat_pest') || 'cat', pq: '', pfab: '', pbajas: false, q: '', tipo: '', stock: false, bajas: false, info: null, tq: '', marca: '', desde: haceDias(365), hasta: hoy(), sf: 'todos', sq: '', so: '', inv: null };
    if (['cat', 'stock', 'pres', 'tar', 'tprov', 'tipos', 'compras', 'ind'].includes(ctx.subruta)) st.pest = ctx.subruta;
    // Desde la ficha de la OT: #/materiales/pres/nuevo/<nº de OT o matrícula> abre un presupuesto nuevo ya enlazado a esa OT
    const nuevoDeOT = (/^pres\/nuevo\/(.+)$/.exec(ctx.subruta || '') || [])[1] || '';
    if (nuevoDeOT) st.pest = 'pres';
    let timer = null;
    const hoja = html => { const c = document.createElement('div'); c.className = 'pa-hoja'; c.innerHTML = '<div>' + html + '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cerrar</button></div>'; document.body.appendChild(c);
      c.addEventListener('click', e => { if (e.target === c || e.target.closest('[data-cerrar]')) c.remove(); }); return c; };
    const v = (c, id) => { const x = c.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };

    function pestanas() {
      const p = [['cat', '📦 Catálogo'], ['stock', '📊 Stock'], ['pres', '🧮 Presupuestos'], ['tar', '🏷️ Tarifas'], ['tprov', '📥 Tarifas de proveedor'], ['tipos', '🗂️ Tipos']];
      if (st.info && st.info.puede.costes) p.push(['compras', '🧾 Compras por tipo'], ['ind', '📈 Indicadores']);
      return p;
    }
    async function cargar() {
      el.classList.add('cargando');
      try {
        await traerCatalogo();
        if (!st.info) return;
        if (!pestanas().some(([k]) => k === st.pest)) st.pest = 'cat';
        el.innerHTML = '<div class="seg co-tabs">' + pestanas().map(([k, t]) => '<button data-pest="' + k + '" class="' + (st.pest === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div><div id="maC"></div>';
        pintar();
      } finally { el.classList.remove('cargando'); }
    }
    async function traerCatalogo() {
      const p = new URLSearchParams({ q: st.q, tipo: st.tipo, stock: st.stock ? '1' : '', bajas: st.bajas ? '1' : '' });
      const r = await api('GET', '/api/materiales?' + p);
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; st.info = null; return; }
      st.info = r;
    }
    const cuerpo = () => el.querySelector('#maC');
    async function pintar() {
      const c = cuerpo(); if (!c) return;
      try { await ({ cat: vCatalogo, stock: vStock, pres: vPresupuestos, tar: vTarifas, tprov: vTprov, tipos: vTipos, compras: vCompras, ind: vIndicadores }[st.pest])(c); }
      catch (e) { c.innerHTML = '<div class="vacio">⚠️ ' + esc(e.message || 'No se pudo cargar') + '</div>'; }
    }
    const tipoDe = id => (st.info.tipos.find(x => x.id === id) || null);

    // ---------- Catálogo ----------
    function filaMat(m) {
      const t = tipoDe(m.tipoId);
      const extra = [t ? t.icono + ' ' + t.nombre : '❔ sin tipo', m.marca, m.pvp ? 'PVP ' + eur(m.pvp) : '', m.ultCompra ? 'compra ' + dm(m.ultCompra) + ' a ' + eur(m.ultCompraPrecio) + (m.proveedor ? ' (' + m.proveedor + ')' : '') : '', m.controlaStock ? '📊 stock' : ''].filter(Boolean).join(' · ');
      return '<button class="fila" data-mat="' + m.id + '"' + (m.activo ? '' : ' style="opacity:.55"') + '><div class="n"><b>' + esc(m.codigo) + ' · ' + esc(m.descripcion || '') + '</b><small>' + esc(extra) + '</small></div><span>›</span></button>';
    }
    async function vCatalogo(c) {
      const r = st.info, tot = r.totales;
      if (!tot.catalogo && !tot.tarifas) {
        c.innerHTML = '<div class="vacio"><b>📦</b>Todavía no han llegado los artículos de GemiCar.<br><small>Llegan con la copia de los maestros desde OFICINA2 (maestros_app.ps1). Mientras, las piezas de los albaranes de proveedor van creando su material solas.</small></div>' +
          (r.puede.gestionar ? '<button class="bt sec" data-nuevo="1" style="width:100%;margin-top:10px">➕ Nuevo material</button>' : '');
        return;
      }
      c.innerHTML = '<div class="co-kpi"><div><span>Catálogo</span><b>' + tot.catalogo.toLocaleString('es-ES') + '</b></div><div><span>En tarifas</span><b>' + tot.tarifas.toLocaleString('es-ES') + '</b></div>' +
        '<div><span>Creados por albarán (30 días)</span><b>' + tot.nuevos_albaran + '</b></div></div>' +
        '<input type="search" id="maQ" placeholder="Busca por código, descripción, marca o referencia" value="' + esc(vivo(c, 'maQ', st.q)) + '" style="width:100%;margin:4px 0">' +
        '<div class="seg" style="flex-wrap:wrap;gap:3px;margin:6px 0"><button data-tipo="" class="' + (st.tipo === '' ? 'on' : '') + '">Todos</button>' +
        r.tipos.filter(x => x.activo).map(x => '<button data-tipo="' + x.id + '" class="' + (String(st.tipo) === String(x.id) ? 'on' : '') + '">' + x.icono + ' ' + esc(x.nombre) + ' · ' + x.n + '</button>').join('') +
        (r.sinTipo ? '<button data-tipo="sin" class="' + (st.tipo === 'sin' ? 'on' : '') + '">❔ Sin tipo · ' + r.sinTipo + '</button>' : '') + '</div>' +
        '<label class="pa-chk" style="margin:4px;font-size:13px"><input type="checkbox" id="maS"' + (st.stock ? ' checked' : '') + '> Solo los que controlan stock</label>' +
        '<label class="pa-chk" style="margin:4px;font-size:13px"><input type="checkbox" id="maB"' + (st.bajas ? ' checked' : '') + '> Ver también los de baja</label>' +
        '<div class="lista" id="maL">' + (r.materiales.length ? r.materiales.map(filaMat).join('') : '<div class="vacio" style="padding:14px">Ningún material con esos filtros.</div>') + '</div>' +
        '<small style="display:block;color:var(--mut);margin:8px 4px">' + (r.total > r.materiales.length ? 'Se ven ' + r.materiales.length + ' de ' + r.total.toLocaleString('es-ES') + '. Afina la búsqueda para ver el resto.' : r.total + ' materiales.') + ' Primero los comprados hace menos.</small>' +
        (r.puede.gestionar ? '<button class="bt sec" data-nuevo="1" style="width:100%;margin-top:6px">➕ Nuevo material</button>' : '');
      const qi = c.querySelector('#maQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { st.q = qi.value.trim(); await traerCatalogo(); const l = c.querySelector('#maL'); if (l && st.info) vCatalogo(c).then(() => { const n = c.querySelector('#maQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 300); });
      c.querySelector('#maS').addEventListener('change', async e => { st.stock = e.target.checked; await traerCatalogo(); vCatalogo(c); });
      c.querySelector('#maB').addEventListener('change', async e => { st.bajas = e.target.checked; await traerCatalogo(); vCatalogo(c); });
    }

    async function hojaMaterial(id) {
      const r = await api('GET', '/api/materiales/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir', 'err');
      const m = r.material, s = r.resumen, g = r.puede.gestionar, mano = m.origen === 'app';
      const dato = (t, x) => x ? '<div><span>' + t + '</span><b>' + x + '</b></div>' : '';
      let h = '<h3>' + esc(m.codigo) + '</h3><p style="margin:0 0 6px">' + esc(m.descripcion) + '</p>' +
        '<small style="color:var(--mut)">' + esc([m.marca, m.familia, m.refProveedor ? 'ref. ' + m.refProveedor : '', m.tipoGemicar ? 'tipo GemiCar ' + m.tipoGemicar : '', ORIGEN[m.creadoPor] || ''].filter(Boolean).join(' · ')) + '</small>' +
        '<div class="co-kpi">' + dato('PVP', eur(m.pvp)) + dato('Última compra', m.ultCompra ? eur(m.ultCompraPrecio) + '<small>' + dm(m.ultCompra) + (m.proveedor ? ' · ' + esc(m.proveedor) : '') + '</small>' : '') +
        dato('Precio medio compra (12 m)', s.precioMedioCompra != null ? eur(s.precioMedioCompra) : '') + dato('Precio medio venta (12 m)', s.precioMedioVenta != null ? eur(s.precioMedioVenta) : '') +
        dato('Margen', s.margenPct != null ? s.margenPct.toLocaleString('es-ES') + ' %' : '') + dato('Compradas / vendidas (12 m)', n2(s.compradas) + ' / ' + n2(s.vendidas)) +
        dato('Stock según GemiCar', m.stockGemicar != null ? n2(m.stockGemicar) + (m.ubicacion ? '<small>' + esc(m.ubicacion) + '</small>' : '') : '') + dato('En depósito del proveedor', m.stockDeposito ? n2(m.stockDeposito) : '') + '</div>';
      const opts = '<option value="">❔ Sin tipo</option>' + r.tipos.map(x => '<option value="' + x.id + '"' + (x.id === m.tipoId ? ' selected' : '') + '>' + x.icono + ' ' + esc(x.nombre) + '</option>').join('');
      h += '<div class="form"><label>Tipo de material<select id="mT"' + (g ? '' : ' disabled') + '>' + opts + '</select></label>' +
        '<label class="pa-chk"><input type="checkbox" id="mS"' + (m.controlaStock ? ' checked' : '') + (g ? '' : ' disabled') + '> Controlar su stock (compras − ventas ± inventario)</label>' +
        (mano ? '<label>Descripción<input id="mD" value="' + esc(m.descripcion) + '"></label><label>Marca<input id="mM" value="' + esc(m.marca) + '"></label><label>PVP sin IVA<input id="mP" inputmode="decimal" value="' + (m.pvp || '') + '"></label>' : '') +
        // artículo que se añade solo con la misma cantidad (tasas como SIGAUS); si está vacío vale el de su tipo
        '<div style="display:flex;gap:6px;align-items:flex-end"><label style="flex:2">Lleva siempre (código del artículo asociado)<input id="mAs" value="' + esc(m.asociado ? m.asociado.codigo : '') + '" placeholder="' + esc(m.asociadoTipo ? m.asociadoTipo.codigo + ' (del tipo)' : 'p. ej. SIGAUS') + '"' + (g ? '' : ' disabled') + '></label>' +
          '<label style="flex:1">× cantidad<input id="mAf" inputmode="decimal" value="' + (m.asociado ? String(m.asociado.factor).replace('.', ',') : '1') + '"' + (g ? '' : ' disabled') + '></label></div>' +
        '<small style="display:block;color:var(--mut);margin:-4px 0 6px">' + (m.asociado ? 'Al usarlo se añade solo ' + esc(m.asociado.descripcion) + ' con la misma cantidad' + (m.asociado.factor !== 1 ? ' × ' + String(m.asociado.factor).replace('.', ',') : '') + '.'
          : m.asociadoTipo ? 'Por su tipo, al usarlo se añade solo ' + esc(m.asociadoTipo.descripcion) + ' con la misma cantidad. Escribe otro código para cambiarlo solo en este material.' : 'Por ejemplo, un aceite lleva SIGAUS (0,06 € por litro): pon SIGAUS y se añadirá solo en presupuestos y trabajos.') + '</small>' +
        '<label>Notas<textarea id="mN" rows="2"' + (g ? '' : ' disabled') + '>' + esc(m.notas || '') + '</textarea></label>' +
        '<label class="pa-chk"><input type="checkbox" id="mA"' + (m.activo ? ' checked' : '') + (g ? '' : ' disabled') + '> Activo (los de baja no salen en la lista)</label></div>' +
        (g ? '<button class="bt pri" id="mG" style="width:100%">Guardar</button>' : '') +
        (m.origen !== 'app' ? '<small style="display:block;color:var(--mut);margin-top:6px">Código, descripción y precios vienen de GemiCar (solo lectura). El tipo elegido aquí no lo cambia GemiCar.</small>' : '');
      h += '<div id="mStk"></div>';
      if (r.proveedores.length) h += '<div class="asis-cab"><h3>🏭 Proveedores</h3><small style="color:var(--mut)">último precio neto</small></div><div class="lista">' + r.proveedores.map(p =>
        '<div class="fila"><div class="n"><b>' + esc(p.nombre) + '</b><small>' + p.veces + (p.veces === 1 ? ' compra' : ' compras') + ' · última ' + dm(p.ultima) + '</small></div><b>' + eur(p.precio) + '</b></div>').join('') + '</div>';
      h += '<div class="asis-cab"><h3>🧾 Compras</h3></div><div class="lista">' + (r.compras.length ? r.compras.map(x =>
        '<div class="fila"><div class="n"><b>' + dm(x.fecha) + ' · ' + esc(x.proveedor) + '</b><small>alb. ' + esc(x.albaran || '') + ' · ' + n2(x.unidades) + ' × ' + eur(x.precio) + (x.dto ? ' −' + n2(x.dto) + '%' : '') + (x.ot ? ' · OT ' + esc(x.ot) : '') + '</small></div><b>' + eur(x.importe) + '</b></div>').join('')
        : '<div class="vacio" style="padding:12px">Sin compras en los albaranes de proveedor.</div>') + '</div>';
      h += '<div class="asis-cab"><h3>🔧 Ventas en OT</h3></div><div class="lista">' + (r.ventas.length ? r.ventas.map(x =>
        '<div class="fila"><div class="n"><b>OT ' + esc(x.ot) + (x.matricula ? ' · ' + esc(x.matricula) : '') + '</b><small>' + dm(x.fecha) + ' · ' + n2(x.unidades) + ' × ' + eur(x.precio) + (x.dto ? ' −' + n2(x.dto) + '%' : '') + '</small></div></div>').join('')
        : '<div class="vacio" style="padding:12px">No se ha vendido en ninguna OT.</div>') + '</div>';
      const c = hoja(h);
      pintarStockFicha(c, m, g);
      const gb = c.querySelector('#mG');
      if (gb) gb.addEventListener('click', async () => {
        const tipoId = v(c, 'mT');
        const b = { controlaStock: v(c, 'mS'), notas: v(c, 'mN'), activo: v(c, 'mA') };
        if (v(c, 'mAs') !== (m.asociado ? m.asociado.codigo : '') || (m.asociado && v(c, 'mAf') !== String(m.asociado.factor).replace('.', ','))) { b.asociado = v(c, 'mAs'); b.asociadoFactor = v(c, 'mAf'); }
        if (String(tipoId) !== String(m.tipoId || '')) b.tipoId = tipoId ? +tipoId : null;
        if (mano) Object.assign(b, { descripcion: v(c, 'mD'), marca: v(c, 'mM'), pvp: v(c, 'mP').replace(',', '.') });
        const x = await api('PUT', '/api/materiales/' + m.id, b);
        if (!x.ok) return toast(x.error || 'No se pudo guardar', 'err');
        toast('Guardado'); c.remove(); await traerCatalogo(); pintar();
      });
    }

    function hojaNuevo(pre = {}) {
      const opts = '<option value="">❔ Sin tipo</option>' + st.info.tipos.filter(x => x.activo).map(x => '<option value="' + x.id + '">' + x.icono + ' ' + esc(x.nombre) + '</option>').join('');
      const c = hoja('<h3>➕ Nuevo material</h3><div class="form"><label>Código (la referencia)<input id="nC" value="' + esc(pre.codigo || '') + '"></label><label>Descripción<input id="nD"></label>' +
        '<label>Tipo<select id="nT">' + opts + '</select></label><label>Marca<input id="nM"></label><label>PVP sin IVA<input id="nP" inputmode="decimal"></label><label>IVA %<input id="nI" inputmode="decimal" value="21"></label></div>' +
        '<small style="display:block;color:var(--mut);margin:4px 0 8px">La casilla de stock se pone según el tipo. Si ya hay compras o ventas con ese código, se enlazan solas.</small><button class="bt pri" id="nG" style="width:100%">Dar de alta</button>');
      c.querySelector('#nG').addEventListener('click', async () => {
        const r = await api('POST', '/api/materiales', { codigo: v(c, 'nC'), descripcion: v(c, 'nD'), tipoId: v(c, 'nT') ? +v(c, 'nT') : null, marca: v(c, 'nM'), pvp: v(c, 'nP').replace(',', '.'), iva: v(c, 'nI').replace(',', '.') });
        if (!r.ok) return toast(r.error || 'No se pudo dar de alta', 'err');
        toast('Material dado de alta'); c.remove(); await traerCatalogo(); pintar();
      });
    }

    // ---------- Stock en la ficha ----------
    async function pintarStockFicha(c, m, g) {
      const box = c.querySelector('#mStk'); if (!box) return;
      const r = await api('GET', '/api/materiales/' + m.id + '/stock');
      if (!r.ok) return;
      const s = r.stock;
      let h = '<div class="asis-cab"><h3>📊 Stock</h3></div>';
      if (!s) h += '<div class="lista"><div class="vacio" style="padding:12px">Este material no controla stock. ' + (g ? 'Marca «Controlar su stock» o haz un recuento.' : '') + '</div></div>';
      else {
        h += '<div class="co-kpi"><div><span>Stock' + (s.fuente === 'app' ? '' : ' (GemiCar)') + '</span><b style="color:' + (s.negativo ? 'var(--rojo)' : s.reponer ? 'var(--ambar)' : 'inherit') + '">' + (s.stock == null ? '—' : n2(s.stock)) + '</b>' +
          (s.recuento ? '<small>recuento ' + dm(s.recuento.fecha) + ': ' + n2(s.recuento.cantidad) + ' + ' + n2(s.recuento.compras) + ' comprado − ' + n2(s.recuento.ventas) + ' vendido' + (s.recuento.ajustes ? ' ± ' + n2(s.recuento.ajustes) + ' ajustes' : '') + '</small>' : '<small>sin recuento en la app</small>') + '</div>' +
          '<div><span>Mínimo</span><b>' + (s.minimo == null ? '—' : n2(s.minimo)) + '</b><small>' + (s.minimoApp ? 'puesto en la app' : s.minimo != null ? 'de GemiCar' : '') + '</small></div>' +
          (s.valor != null ? '<div><span>Valor</span><b>' + eur(s.valor) + '</b><small>a ' + eur(s.costeU) + '/ud</small></div>' : '') + '</div>';
      }
      if (g) h += '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="bt sec" data-rec="1" style="flex:1">📝 Recuento</button>' + (s && s.fuente === 'app' ? '<button class="bt sec" data-aju="1" style="flex:1">± Ajuste</button>' : '') + '<button class="bt sec" data-min="1" style="flex:1">Mínimo</button></div>';
      if (r.movimientos.length) h += '<div class="lista" style="margin-top:8px">' + r.movimientos.map(x => '<div class="fila"' + (x.anulado ? ' style="opacity:.5"' : '') + '><div class="n"><b>' + (x.tipo === 'inventario' ? '📝 Recuento: ' + n2(x.cantidad) : '± Ajuste: ' + (x.cantidad > 0 ? '+' : '') + n2(x.cantidad)) + '</b>' +
        '<small>' + dm(x.fecha) + ' · ' + esc(x.quien) + (x.tipo === 'inventario' && x.antes != null ? ' · la app calculaba ' + n2(x.antes) : '') + (x.motivo ? ' · ' + esc(x.motivo) : '') + (x.anulado ? ' · ANULADO: ' + esc(x.anulado.motivo) : '') + '</small></div>' +
        (g && !x.anulado ? '<button class="bt sec mini" data-anmov="' + x.id + '">Anular</button>' : '') + '</div>').join('') + '</div>';
      box.innerHTML = h;
      box.onclick = async e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.rec) {
          const x = hoja('<h3>📝 Recuento de ' + esc(m.codigo) + '</h3><div class="form"><label>Cantidad contada<input id="rC" inputmode="decimal" autofocus></label><label>Fecha (stock al cierre de ese día)<input type="date" id="rF" value="' + hoy() + '" max="' + hoy() + '"></label><label>Nota<input id="rN"></label></div><button class="bt pri" id="rG" style="width:100%">Guardar recuento</button>');
          x.querySelector('#rG').addEventListener('click', async () => {
            const rr = await api('POST', '/api/materiales/recuentos', { fecha: v(x, 'rF'), lineas: [{ id: m.id, cantidad: v(x, 'rC'), nota: v(x, 'rN') }] });
            if (!rr.ok) return toast(rr.error || 'No se pudo guardar', 'err');
            toast('Recuento guardado'); x.remove(); pintarStockFicha(c, m, g);
          });
        }
        if (b.dataset.aju) {
          const x = hoja('<h3>± Ajuste de ' + esc(m.codigo) + '</h3><div class="form"><label>Cantidad (en negativo si sale: −1)<input id="aC" inputmode="decimal"></label><label>Motivo<input id="aM" placeholder="Rotura, consumo del taller, devolución…"></label></div><button class="bt pri" id="aG" style="width:100%">Guardar ajuste</button>');
          x.querySelector('#aG').addEventListener('click', async () => {
            const rr = await api('POST', '/api/materiales/' + m.id + '/ajuste', { cantidad: v(x, 'aC').replace('−', '-'), motivo: v(x, 'aM') });
            if (!rr.ok) return toast(rr.error || 'No se pudo guardar', 'err');
            toast('Ajuste guardado'); x.remove(); pintarStockFicha(c, m, g);
          });
        }
        if (b.dataset.min) {
          const x = hoja('<h3>Mínimo de ' + esc(m.codigo) + '</h3><div class="form"><label>Stock mínimo (vacío = el de GemiCar)<input id="nM" inputmode="decimal" value="' + (m.minimo == null ? '' : m.minimo) + '"></label></div><button class="bt pri" id="nG" style="width:100%">Guardar</button>');
          x.querySelector('#nG').addEventListener('click', async () => {
            const rr = await api('PUT', '/api/materiales/' + m.id, { minimo: v(x, 'nM') });
            if (!rr.ok) return toast(rr.error || 'No se pudo guardar', 'err');
            m.minimo = v(x, 'nM') === '' ? null : Number(v(x, 'nM').replace(',', '.'));
            toast('Guardado'); x.remove(); pintarStockFicha(c, m, g);
          });
        }
        if (b.dataset.anmov) {
          const x = hoja('<h3>Anular</h3><div class="form"><label>Motivo<input id="xM"></label></div><button class="bt pri" id="xG" style="width:100%">Anular</button>');
          x.querySelector('#xG').addEventListener('click', async () => {
            const rr = await api('POST', '/api/materiales/stock/mov/' + b.dataset.anmov + '/anular', { motivo: v(x, 'xM') });
            if (!rr.ok) return toast(rr.error || 'No se pudo', 'err');
            toast('Anulado'); x.remove(); pintarStockFicha(c, m, g);
          });
        }
      };
    }

    // ---------- Stock ----------
    async function vStock(c) {
      const p = new URLSearchParams({ filtro: st.sf, q: st.sq, orden: st.so, limite: st.inv ? 1000 : 200 });
      const r = await api('GET', '/api/materiales/stock?' + p);
      if (!r.ok) throw new Error(r.error);
      const g = st.info.puede.gestionar, n = r.n;
      const fil = [['todos', 'Todos · ' + n.todos], ['reponer', '🟠 Por reponer · ' + n.reponer], ['negativo', '🔴 Negativos · ' + n.negativo], ['parado', '💤 Parados · ' + n.parado], ['sin_recuento', 'Sin recuento · ' + n.sin_recuento], ['recontados', 'Recontados · ' + n.recontados]];
      let h = '<div class="co-kpi"><div><span>Controlan stock</span><b>' + n.todos.toLocaleString('es-ES') + '</b></div><div><span>Por reponer</span><b style="color:var(--ambar)">' + n.reponer + '</b></div><div><span>Negativos</span><b style="color:var(--rojo)">' + n.negativo + '</b></div>' +
        (r.valor != null ? '<div><span>Valor del almacén</span><b>' + eur(r.valor) + '</b><small>a coste medio de compra</small></div>' : '') + '</div>' +
        '<small style="display:block;color:var(--mut);margin:0 4px 8px">Sin recuento, el stock es el que dice GemiCar. Desde el primer recuento lo calcula la app: recuento + compras − ventas en OT ± ajustes. Parados: con stock y sin venderse en ' + r.diasParado + ' días.</small>' +
        '<input type="search" id="sQ" placeholder="Busca por código, descripción, marca o ubicación" value="' + esc(vivo(c, 'sQ', st.sq)) + '" style="width:100%;margin:4px 0">' +
        '<div class="seg" style="flex-wrap:wrap;gap:3px;margin:6px 0">' + fil.map(([k, t]) => '<button data-sf="' + k + '" class="' + (st.sf === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
        '<div style="display:flex;gap:6px;margin:4px 0 8px"><select id="sO" style="flex:1"><option value="">Orden: primero los que hay que mirar</option><option value="codigo"' + (st.so === 'codigo' ? ' selected' : '') + '>Por código</option><option value="ubicacion"' + (st.so === 'ubicacion' ? ' selected' : '') + '>Por ubicación (para contar)</option>' + (r.valor != null ? '<option value="valor"' + (st.so === 'valor' ? ' selected' : '') + '>Por valor</option>' : '') + '</select>' +
        (g ? '<button class="bt ' + (st.inv ? 'pri' : 'sec') + '" data-inv="1">📝 ' + (st.inv ? 'Salir del inventario' : 'Hacer inventario') + '</button>' : '') + '</div>';
      if (st.inv) h += '<div class="form" style="margin-bottom:6px"><label>Fecha del inventario (stock al cierre de ese día)<input type="date" id="iF" value="' + st.inv.fecha + '" max="' + hoy() + '"></label></div><small style="display:block;color:var(--mut);margin:0 4px 6px">Escribe lo contado solo en los que cuentes; los vacíos no se tocan. Al guardar, la app apunta la diferencia con lo que calculaba.</small>';
      h += '<div class="lista">' + (r.materiales.length ? r.materiales.map(x => {
        const col = x.negativo ? 'var(--rojo)' : x.reponer ? 'var(--ambar)' : 'inherit';
        const info = [x.ubicacion ? '📍 ' + x.ubicacion : '', x.minimo != null ? 'mín. ' + n2(x.minimo) : '', x.fuente === 'app' ? 'recuento ' + dm(x.recuento.fecha) : 'GemiCar', x.parado ? '💤 sin venta desde ' + (x.ultVenta ? dm(x.ultVenta) : 'siempre') : '', x.valor ? eur(x.valor) : ''].filter(Boolean).join(' · ');
        return (st.inv ? '<div class="fila">' : '<button class="fila" data-mat="' + x.id + '">') + '<div class="n"><b>' + esc(x.codigo) + ' · ' + esc(x.descripcion) + '</b><small>' + esc(info) + '</small></div>' +
          (st.inv ? '<input data-cnt="' + x.id + '" inputmode="decimal" placeholder="' + (x.stock == null ? '' : n2(x.stock)) + '" value="' + esc(st.inv.cant[x.id] || '') + '" style="width:80px;text-align:right">' : '<b style="color:' + col + '">' + (x.stock == null ? '—' : n2(x.stock)) + '</b>') + (st.inv ? '</div>' : '</button>');
      }).join('') : '<div class="vacio" style="padding:14px">Nada con ese filtro.</div>') + '</div>' +
        (r.total > r.materiales.length ? '<small style="display:block;color:var(--mut);margin:6px 4px">Se ven ' + r.materiales.length + ' de ' + r.total + '. Afina la búsqueda.</small>' : '') +
        (st.inv ? '<button class="bt pri" id="iG" style="width:100%;margin-top:10px">Guardar inventario</button>' : '');
      c.innerHTML = h;
      const qi = c.querySelector('#sQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { st.sq = qi.value.trim(); await vStock(c); const n = c.querySelector('#sQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 350); });
      c.querySelector('#sO').addEventListener('change', e => { st.so = e.target.value; vStock(c); });
      c.querySelectorAll('[data-cnt]').forEach(i => i.addEventListener('input', () => { st.inv.cant[i.dataset.cnt] = i.value.trim(); }));
      const fi = c.querySelector('#iF'); if (fi) fi.addEventListener('change', () => { st.inv.fecha = fi.value || hoy(); });
      const ig = c.querySelector('#iG');
      if (ig) ig.addEventListener('click', async () => {
        const lineas = Object.entries(st.inv.cant).filter(([, q]) => q !== '').map(([id, cantidad]) => ({ id: +id, cantidad: cantidad.replace(',', '.') }));
        if (!lineas.length) return toast('No has escrito ninguna cantidad', 'err');
        ig.disabled = true;
        const rr = await api('POST', '/api/materiales/recuentos', { fecha: st.inv.fecha, lineas });
        ig.disabled = false;
        if (!rr.ok) return toast(rr.error || 'No se pudo guardar', 'err');
        toast(rr.guardados + ' recuentos guardados' + (rr.diferencias ? ' · ' + rr.diferencias + ' con diferencia' : ''));
        st.inv = null; vStock(c);
      });
    }

    // ---------- Indicadores ----------
    async function vIndicadores(c) {
      const r = await api('GET', '/api/materiales/indicadores?desde=' + st.desde + '&hasta=' + st.hasta);
      if (!r.ok) throw new Error(r.error);
      const t = r.totales, pc = x => x == null ? '—' : x.toLocaleString('es-ES') + ' %', col = x => x == null ? '' : x < 0 ? 'var(--rojo)' : x < 20 ? 'var(--ambar)' : 'var(--verde)';
      const fila = (x, der, sub) => '<button class="fila" data-mat="' + x.id + '"><div class="n"><b>' + esc(x.codigo + ' · ' + (x.descripcion || '')) + '</b><small>' + sub + '</small></div>' + der + '</button>';
      const bloque = (tit, nota, cuerpo) => '<div class="asis-cab"><h3>' + tit + '</h3>' + (nota ? '<small style="color:var(--mut)">' + nota + '</small>' : '') + '</div><div class="lista">' + (cuerpo || '<div class="vacio" style="padding:12px">Nada en estas fechas.</div>') + '</div>';
      let h = '<div class="form" style="display:flex;gap:8px;margin:6px 0"><label style="flex:1">Desde<input type="date" id="kD" value="' + st.desde + '"></label><label style="flex:1">Hasta<input type="date" id="kH" value="' + st.hasta + '"></label></div>' +
        '<div class="co-kpi"><div><span>Vendido en material</span><b>' + eur(t.venta) + '</b><small>' + t.materiales + ' materiales</small></div><div><span>Coste</span><b>' + eur(t.coste) + '</b></div>' +
        '<div><span>Margen</span><b style="color:' + col(t.margenPct) + '">' + eur(t.margen) + ' · ' + pc(t.margenPct) + '</b>' + (t.sinCoste ? '<small>' + eur(t.sinCoste) + ' vendido sin coste conocido (no cuenta)</small>' : '') + '</div>' +
        '<div><span>Ahorro posible</span><b>' + eur(r.ahorroTotal) + '</b><small>comprando al mejor proveedor</small></div></div>';
      h += bloque('🗂️ Margen por tipo', 'base sin IVA', r.tipos.map(x => '<div class="fila"><span style="font-size:20px">' + x.icono + '</span><div class="n"><b>' + esc(x.nombre) + '</b><small>vendido ' + eur(x.venta) + ' · coste ' + eur(x.coste) + ' · ' + x.materiales + ' materiales</small></div><b style="color:' + col(x.margenPct) + '">' + pc(x.margenPct) + '</b></div>').join(''));
      h += bloque('🔻 Vendido por debajo del coste', 'precio de venta medio menor que el coste medio de compra', r.bajoCoste.map(x => fila(x, '<b style="color:var(--rojo)">' + eur(x.margen) + '</b>', 'vendido a ' + eur(x.precioVenta) + ' · cuesta ' + eur(x.costeU) + ' · ' + n2(x.uds) + ' uds. en ' + x.ots + ' OT')).join(''));
      h += bloque('📈 Subidas de precio de compra', 'última compra más de un 10 % por encima de la media', r.subidas.map(x => fila(x, '<b style="color:var(--rojo)">+' + x.pct.toLocaleString('es-ES') + ' %</b>', dm(x.fecha) + ' · ' + esc(x.proveedor) + ' · ' + eur(x.precio) + ' (media ' + eur(x.media) + ')')).join(''));
      h += bloque('💡 Más barato en otro proveedor', 'comprado más de un 5 % por encima del mejor precio de los últimos 12 meses', r.ahorro.map(x => fila(x, '<b>' + eur(x.ahorro) + '</b>', esc(x.proveedores) + ' hasta ' + eur(x.pagado) + ' · ' + esc(x.mejorProveedor) + ' a ' + eur(x.mejor) + ' · ' + n2(x.uds) + ' uds.')).join(''));
      h += bloque('🏆 Lo que más deja', '', r.masDeja.map(x => fila(x, '<b style="color:' + col(x.margenPct) + '">' + eur(x.margen) + '</b>', eur(x.venta) + ' vendido · ' + pc(x.margenPct) + ' · ' + n2(x.uds) + ' uds.')).join(''));
      h += bloque('🔝 Lo más vendido', '', r.masVendido.map(x => fila(x, '<b>' + eur(x.venta) + '</b>', n2(x.uds) + ' uds. en ' + x.ots + ' OT' + (x.margenPct != null ? ' · margen ' + pc(x.margenPct) : ' · sin coste'))).join(''));
      h += '<small style="display:block;color:var(--mut);margin:8px 4px">Ventas: líneas de material de las OT. Coste: media de lo comprado en los 12 meses anteriores (neto, con descuento); si no hay compras, el último precio o el de GemiCar.</small>';
      c.innerHTML = h;
      const per = () => { st.desde = v(c, 'kD') || st.desde; st.hasta = v(c, 'kH') || st.hasta; vIndicadores(c); };
      c.querySelector('#kD').addEventListener('change', per); c.querySelector('#kH').addEventListener('change', per);
    }

    // ---------- Presupuesto rápido ----------
    const pr = { ed: null, info: null, q: '' };
    const r2 = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
    const nf = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
    const sinAcentos = t => String(t || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
    async function vPresupuestos(c) {
      if (pr.ed) return editorPre(c);
      const r = await api('GET', '/api/materiales/presupuestos?q=' + encodeURIComponent(pr.q));
      if (!r.ok) throw new Error(r.error);
      pr.info = r;
      const EST = { borrador: '📝 Borrador', pasado: '✅ Pasado a GemiCar', anulado: '✖️ Anulado' };
      c.innerHTML = '<small style="display:block;color:var(--mut);margin:6px 4px 8px">Prepara el presupuesto buscando las piezas en el catálogo y en las tarifas de marcas (sin darlas de alta), añade la mano de obra y descarga el PDF para importarlo en GemiCar.</small>' +
        (r.puede.gestionar ? '<button class="bt pri" data-pnuevo="1" style="width:100%;margin-bottom:8px">➕ Nuevo presupuesto</button>' : '') +
        '<input type="search" id="pQ" placeholder="Busca por matrícula, OT o título" value="' + esc(vivo(c, 'pQ', pr.q)) + '" style="width:100%;margin:4px 0">' +
        '<div class="lista">' + (r.presupuestos.length ? r.presupuestos.map(p => '<button class="fila" data-pab="' + p.id + '"><div class="n"><b>PRE ' + p.numero + (p.ot ? ' · OT ' + esc(p.ot) : '') + (p.matricula ? ' · ' + esc(p.matricula) : '') + '</b>' +
          '<small>' + esc([p.titulo, p.vehiculo, EST[p.estado], p.respuesta && p.respuesta.estado !== 'pendiente' ? (p.respuesta.estado === 'aceptado' ? '👍 aceptado' : '👎 no aceptado') : '', dm(String(p.modificado).slice(0, 10)), p.creadoPor].filter(Boolean).join(' · ')) + '</small></div><b>' + eur(p.totales.total) + '</b></button>').join('')
          : '<div class="vacio" style="padding:14px">Todavía no hay presupuestos.</div>') + '</div>';
      const qi = c.querySelector('#pQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { pr.q = qi.value.trim(); await vPresupuestos(c); const n = c.querySelector('#pQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 350); });
    }
    // El editor está en web/presupuesto-editor.js (lo usa también la ficha de la OT)
    function nuevoPre() { return nuevoPresupuesto(); }
    function editorPre(c) { pr.editor = crearEditorPresupuesto({ api, toast, esc, info: pr.info, ed: pr.ed, alCambiar: e => { pr.ed = e; }, puedeCatalogo: ctx.puede('catalogo.ver') }); pr.editor.pintar(c); }

    // ---------- Tarifas ----------
    async function vTarifas(c) {
      const p = new URLSearchParams({ q: st.tq, marca: st.marca });
      const r = await api('GET', '/api/materiales/tarifas?' + p);
      if (!r.ok) throw new Error(r.error);
      c.innerHTML = '<small style="display:block;color:var(--mut);margin:6px 4px 8px">Artículos de las tarifas de marcas cargadas en GemiCar que no se han comprado ni vendido. Sirven para presupuestar sin dar de alta el artículo. Si llegan en un albarán pasan solos al catálogo.</small>' +
        '<input type="search" id="tQ" placeholder="Busca por código, descripción o referencia (mín. 2 letras)" value="' + esc(vivo(c, 'tQ', st.tq)) + '" style="width:100%;margin:4px 0">' +
        '<select id="tM" style="width:100%;margin:4px 0"><option value="">Todas las marcas</option>' + r.marcas.map(x => '<option value="' + esc(x.marca) + '"' + (x.marca === st.marca ? ' selected' : '') + '>' + esc(x.marca || '(sin marca)') + ' · ' + x.n.toLocaleString('es-ES') + '</option>').join('') + '</select>' +
        '<div class="lista">' + (r.articulos.length ? r.articulos.map(x =>
          '<div class="fila"><div class="n"><b>' + esc(x.codigo) + ' · ' + esc(x.descripcion) + '</b><small>' + esc([x.marca, x.refProveedor ? 'ref. ' + x.refProveedor : '', 'PVP ' + eur(x.pvp), x.dto ? 'dto ' + n2(x.dto) + '%' : ''].filter(Boolean).join(' · ')) + '</small></div>' +
          (r.puede.gestionar ? '<button class="bt sec" data-pasar="' + x.id + '">Al catálogo</button>' : '') + '</div>').join('')
          : '<div class="vacio" style="padding:14px">' + (st.tq || st.marca ? 'Nada con esa búsqueda.' : 'Escribe algo o elige una marca.') + '</div>') + '</div>' +
        (r.articulos.length === 100 ? '<small style="display:block;color:var(--mut);margin:6px 4px">Se ven los 100 primeros: afina la búsqueda.</small>' : '');
      const qi = c.querySelector('#tQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { st.tq = qi.value.trim(); if (st.tq.length === 1) return; await vTarifas(c); const n = c.querySelector('#tQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 350); });
      c.querySelector('#tM').addEventListener('change', e => { st.marca = e.target.value; vTarifas(c); });
    }

    // ---------- Tarifas de proveedor (Docnet / Grupo Miguel) ----------
    const leerArchivo = f => new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = ko; fr.readAsDataURL(f); });
    const datosTxt = d => d ? [d.medida ? '🛞 ' + d.medida + (d.carga ? ' ' + d.carga + (d.vel || '') : '') + (d.modelo ? ' · ' + d.modelo : '') : '', d.ah ? '🔋 ' + (d.v ? d.v + ' V ' : '') + n2(d.ah) + ' Ah' : ''].filter(Boolean).join(' ') : '';
    const haceTxt = d => { if (!d) return ''; const n = Math.round((new Date(hoy()) - new Date(d)) / 86400000); return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : 'hace ' + n + ' días'; };
    async function vTprov(c) {
      const r = await api('GET', '/api/materiales/tprov');
      if (!r.ok) throw new Error(r.error);
      c._tprov = r;
      const g = r.puede.gestionar;
      let h = '<small style="display:block;color:var(--mut);margin:6px 4px 8px">Tarifas de los fabricantes descargadas de Docnet (Grupo Miguel). Se cargan a mano cuando Miguel las cambia; antes de aplicarlas ves qué sube, qué baja y qué desaparece. El PVP al cliente sale de las reglas de abajo.</small>';
      if (g) h += '<button class="bt pri" data-tpcargar="1" style="width:100%;margin-bottom:8px">📤 Cargar tarifa (CSV o Excel de Docnet)</button>';
      if (r.borradores.length) h += '<div class="lista">' + r.borradores.map(x => '<button class="fila" data-tpprev="' + x.id + '"><span style="font-size:20px">📝</span><div class="n"><b>Sin aplicar: ' + esc(x.fabricante) + ' · ' + x.lineas.toLocaleString('es-ES') + ' referencias</b><small>' +
        esc([dm(x.fecha), x.cargadaPor, (x.archivos || []).join(', ')].filter(Boolean).join(' · ')) + '</small></div><span>›</span></button>').join('') + '</div>';
      h += '<h4 style="margin:12px 4px 4px">Fabricantes cargados</h4><div class="lista">' + (r.fabricantes.length ? r.fabricantes.map(f => {
        const u = f.ultima, viejo = u && (new Date(hoy()) - new Date(u.fecha)) / 86400000 > 180;
        return '<button class="fila" data-tpfab="' + esc(f.fabricante) + '"><div class="n"><b>' + esc(f.fabricante) + ' · ' + f.activas.toLocaleString('es-ES') + ' referencias</b><small>' +
          esc([u ? 'tarifa del ' + dm(u.fecha) + ' (cargada ' + haceTxt(String(u.aplicada || '').slice(0, 10)) + ')' : '', f.bajas ? f.bajas + ' de baja' : ''].filter(Boolean).join(' · ')) + (viejo ? ' · ⚠️ tiene más de 6 meses' : '') + '</small></div><span>›</span></button>'; }).join('')
        : '<div class="vacio" style="padding:14px">Todavía no hay ninguna tarifa cargada.</div>') + '</div>';
      h += '<h4 style="margin:12px 4px 4px">Buscar en las tarifas</h4><input type="search" id="tpQ" placeholder="Referencia (con o sin prefijo), medida (2055516, 205/55 R16) o texto" value="' + esc(vivo(c, 'tpQ', st.pq)) + '" style="width:100%;margin:4px 0">' +
        '<div style="display:flex;gap:6px;align-items:center"><select id="tpF" style="flex:1"><option value="">Todos los fabricantes</option>' + r.fabricantes.map(f => '<option' + (f.fabricante === st.pfab ? ' selected' : '') + '>' + esc(f.fabricante) + '</option>').join('') + '</select>' +
        '<label class="pa-chk" style="white-space:nowrap"><input type="checkbox" id="tpB"' + (st.pbajas ? ' checked' : '') + '> Ver bajas</label></div><div id="tpRes"></div>';
      h += '<h4 style="margin:12px 4px 4px">PVP al cliente</h4><small style="display:block;color:var(--mut);margin:0 4px 6px">Al cliente, material a PVP sin descuento. Manda la regla más concreta (familia, luego fabricante). Sin regla: el PVP de la tarifa; si la línea viene a neto, sin PVP.</small><div class="lista">' +
        r.reglas.map(x => '<' + (g ? 'button data-tpregla="' + x.id + '"' : 'div') + ' class="fila"' + (x.activa ? '' : ' style="opacity:.55"') + '><div class="n"><b>' + esc([x.familia ? 'Familia ' + x.familia : '', x.fabricante, x.soloNetos ? 'solo netos' : ''].filter(Boolean).join(' · ') || 'Todo') + ' → ' + esc(x.texto) + '</b>' +
          (x.nota ? '<small>' + esc(x.nota) + '</small>' : '') + '</div>' + (g ? '<span>›</span>' : '') + '</' + (g ? 'button' : 'div') + '>').join('') + '</div>' +
        (g ? '<button class="bt sec" data-tpregla="nueva" style="width:100%;margin-top:6px">➕ Nueva regla</button>' : '');
      if (r.historial.length) h += '<details style="margin-top:12px"><summary>Cargas anteriores</summary><div class="lista">' + r.historial.map(x => '<div class="fila"><div class="n"><b>' + esc(x.fabricante) + ' · ' + dm(x.fecha) + (x.estado === 'sustituida' ? ' (sustituida)' : '') + '</b><small>' +
        esc([resumenTxt(x.resumen), x.cargadaPor].filter(Boolean).join(' · ')) + '</small></div></div>').join('') + '</div></details>';
      c.innerHTML = h;
      const qi = c.querySelector('#tpQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { st.pq = qi.value.trim(); buscarTprov(c); }, 350); });
      c.querySelector('#tpF').addEventListener('change', e => { st.pfab = e.target.value; buscarTprov(c); });
      c.querySelector('#tpB').addEventListener('change', e => { st.pbajas = e.target.checked; buscarTprov(c); });
      buscarTprov(c);
    }
    const resumenTxt = s => !s ? '' : s.primera ? (s.lineas || 0).toLocaleString('es-ES') + ' referencias (primera carga)'
      : [s.suben ? s.suben + ' suben' + (s.mediaSuben ? ' (+' + n2(s.mediaSuben) + ' %)' : '') : '', s.bajan ? s.bajan + ' bajan' : '', s.nuevas ? s.nuevas + ' nuevas' : '', s.bajas ? s.bajas + ' de baja' : ''].filter(Boolean).join(', ') || 'sin cambios';
    async function buscarTprov(c) {
      const res = c.querySelector('#tpRes'); if (!res) return;
      if (st.pq.length < 2 && !st.pfab) { res.innerHTML = ''; return; }
      const r = await api('GET', '/api/materiales/tprov/lineas?' + new URLSearchParams({ q: st.pq, fabricante: st.pfab, bajas: st.pbajas ? '1' : '' }));
      if (!r.ok) { res.innerHTML = '<div class="vacio">⚠️ ' + esc(r.error || 'No se pudo buscar') + '</div>'; return; }
      res.innerHTML = '<div class="lista">' + (r.lineas.length ? r.lineas.map(l => '<button class="fila" data-tplin="' + l.id + '"' + (l.activa ? '' : ' style="opacity:.55"') + '><div class="n"><b>' + esc(l.referencia) + ' · ' + esc(l.descripcion) + '</b><small>' +
        esc([datosTxt(l.datos), l.pvp != null ? 'PVP cliente ' + eur(l.pvp) : '⚠️ sin PVP (a neto)', l.neto != null ? 'neto ' + eur(l.neto) + (l.margen != null ? ' · margen ' + n2(l.margen) + ' %' : '') : '', l.activa ? '' : 'de baja desde ' + dm(l.baja)].filter(Boolean).join(' · ')) + '</small></div><span>›</span></button>').join('')
        : '<div class="vacio" style="padding:14px">Nada con esa búsqueda.</div>') + '</div>' + (r.total > r.lineas.length ? '<small style="display:block;color:var(--mut);margin:6px 4px">Se ven ' + r.lineas.length + ' de ' + r.total.toLocaleString('es-ES') + ': afina la búsqueda.</small>' : '');
    }
    async function hojaLinea(id) {
      const r = await api('GET', '/api/materiales/tprov/lineas/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir', 'err');
      const l = r.linea;
      hoja('<h3>' + esc(l.referencia) + '</h3><p style="margin:0 0 8px">' + esc(l.descripcion) + '</p><div class="co-kpi">' +
        '<div><span>PVP al cliente</span><b>' + (l.pvp != null ? eur(l.pvp) : '—') + '</b><small>' + esc(l.regla) + '</small></div>' +
        '<div><span>PVP de la tarifa</span><b>' + eur(l.pvpTarifa) + '</b><small>' + (l.esNeto ? 'viene a neto' : l.dto != null ? 'dto ' + n2(l.dto) + ' %' : '') + '</small></div>' +
        (l.neto != null ? '<div><span>Neto</span><b>' + eur(l.neto) + '</b><small>' + (l.margen != null ? 'margen ' + n2(l.margen) + ' %' : '') + '</small></div>' : '') + '</div>' +
        '<small style="display:block;color:var(--mut)">' + esc([l.fabricante, 'ref. fabricante ' + l.refFabricante, l.familia + (l.familiaNombre ? ' ' + l.familiaNombre : ''), datosTxt(l.datos), l.proveedor, 'en la tarifa desde ' + dm(l.alta), l.activa ? '' : 'de baja desde ' + dm(l.baja)].filter(Boolean).join(' · ')) + '</small>' +
        (r.cambios.length ? '<h4 style="margin:12px 0 4px">Cambios de precio</h4><div class="lista">' + r.cambios.map(x => { const p = x.netoAntes ? Math.round((x.netoAhora - x.netoAntes) / x.netoAntes * 1000) / 10 : null;
          return '<div class="fila"><div class="n"><b>' + dm(x.fecha) + ' · neto ' + eur(x.netoAntes) + ' → ' + eur(x.netoAhora) + (p != null ? ' (' + (p > 0 ? '+' : '') + n2(p) + ' %)' : '') + '</b></div></div>'; }).join('') + '</div>' : ''));
    }
    function hojaCargar() {
      const info = (cuerpo() || {})._tprov || { proveedores: [] };
      const c = hoja('<h3>📤 Cargar tarifa</h3><p style="margin:0 0 8px">Descarga en Docnet la tarifa del fabricante (CSV) y súbela aquí. Si un fabricante es muy grande (Brembo), descárgalo por familias y sube todos los archivos juntos: se unen en una sola tarifa.</p><div class="form">' +
        (info.proveedores.length > 1 ? '<label>De<select id="cgP">' + info.proveedores.map(p => '<option value="' + p.id + '">' + esc(p.nombre) + '</option>').join('') + '</select></label>' : '') +
        '<label>Fecha de la tarifa<input type="date" id="cgD" value="' + hoy() + '"></label>' +
        '<label class="bt sec" style="text-align:center">📄 Elegir archivos<input type="file" id="cgA" accept=".csv,.txt,.xlsx" multiple class="fsel"></label><small id="cgN" style="color:var(--mut)"></small></div>' +
        '<button class="bt pri" id="cgG" style="width:100%;margin-top:8px" disabled>Ver qué cambia</button>');
      const inp = c.querySelector('#cgA');
      inp.addEventListener('change', () => { c.querySelector('#cgN').textContent = [...inp.files].map(f => f.name).join(', '); c.querySelector('#cgG').disabled = !inp.files.length; });
      c.querySelector('#cgG').addEventListener('click', async e => {
        const bt = e.currentTarget; bt.disabled = true; bt.textContent = 'Leyendo…';
        try {
          const archivos = [];
          for (const f of inp.files) archivos.push({ nombre: f.name, datos: await leerArchivo(f) });
          const r = await api('POST', '/api/materiales/tprov/previa', { tprovId: v(c, 'cgP') || undefined, fecha: v(c, 'cgD'), archivos });
          if (!r.ok) { toast(r.error || 'No se pudo leer', 'err'); bt.disabled = false; bt.textContent = 'Ver qué cambia'; return; }
          c.remove(); hojaPrevia(r); pintar();
        } catch (err) { toast(err.message || 'No se pudo leer', 'err'); bt.disabled = false; bt.textContent = 'Ver qué cambia'; }
      });
    }
    function hojaPrevia(r) {
      const s = r.resumen, m = r.muestras || {}, g = ((cuerpo() || {})._tprov || { puede: {} }).puede.gestionar !== false;
      const lista = (tit, arr, f, n) => arr && arr.length ? '<details' + (n <= 10 ? ' open' : '') + '><summary><b>' + tit + '</b> (' + n.toLocaleString('es-ES') + ')</summary><div class="lista">' + arr.map(f).join('') + '</div>' + (n > arr.length ? '<small style="color:var(--mut)">Se ven ' + arr.length + '.</small>' : '') + '</details>' : '';
      const fila = (a, b) => '<div class="fila"><div class="n"><b>' + esc(a) + '</b>' + (b ? '<small>' + esc(b) + '</small>' : '') + '</div></div>';
      const pct = p => p == null ? '' : ' (' + (p > 0 ? '+' : '') + n2(p) + ' %)';
      const c = hoja('<h3>Tarifa ' + esc(r.fabricante) + ' · ' + dm(r.fecha) + '</h3><small style="color:var(--mut)">' + esc(r.proveedor || '') + '</small>' +
        '<div class="co-kpi"><div><span>Referencias</span><b>' + s.lineas.toLocaleString('es-ES') + '</b>' + (s.netos ? '<small>' + s.netos + ' a neto</small>' : '') + '</div>' +
        (s.primera ? '<div><span>Primera carga</span><b>' + esc(r.fabricante) + '</b></div>' :
          '<div><span>Suben</span><b>' + s.suben + '</b><small>' + (s.suben ? 'media +' + n2(s.mediaSuben) + ' %' : '') + '</small></div><div><span>Bajan</span><b>' + s.bajan + '</b><small>' + (s.bajan ? 'media ' + n2(s.mediaBajan) + ' %' : '') + '</small></div>' +
          '<div><span>Nuevas</span><b>' + s.nuevas + '</b></div><div><span>Se dan de baja</span><b>' + s.bajas + '</b></div>') +
        (s.errores ? '<div><span>⚠️ Con error</span><b>' + s.errores + '</b><small>no se cargan</small></div>' : '') + '</div>' +
        (s.neumaticos ? '<small style="display:block;color:var(--mut);margin-bottom:6px">Medida leída en ' + s.medidas + ' de ' + s.neumaticos + ' neumáticos.</small>' : '') +
        (s.repetidas ? '<small style="display:block;color:var(--mut);margin-bottom:6px">' + s.repetidas + ' referencias venían en más de un archivo: vale la del último.</small>' : '') +
        lista('📈 Suben', m.suben, x => fila(x.referencia + ' · ' + eur(x.antes) + ' → ' + eur(x.ahora) + pct(x.pct), x.descripcion), s.suben) +
        lista('📉 Bajan', m.bajan, x => fila(x.referencia + ' · ' + eur(x.antes) + ' → ' + eur(x.ahora) + pct(x.pct), x.descripcion), s.bajan) +
        (s.primera ? '' : lista('🆕 Nuevas', m.nuevas, x => fila(x.referencia + ' · neto ' + eur(x.neto) + (x.reactivada ? ' (vuelve)' : ''), x.descripcion), s.nuevas)) +
        lista('🗑️ Se dan de baja (ya no vienen)', m.bajas, x => fila(x.referencia, 'neto ' + eur(x.neto)), s.bajas) +
        lista('⚠️ Líneas con error (no se cargan)', m.errores, x => fila((x.referencia || 'fila ' + x.fila) + ' · ' + x.motivo, x.archivo ? x.archivo + ', fila ' + x.fila : 'fila ' + x.fila), s.errores) +
        lista('ℹ️ Avisos', m.avisos, x => fila((x.referencia || '') + ' · ' + x.motivo, 'fila ' + x.fila), s.avisos) +
        (g ? '<div style="display:flex;gap:6px;margin-top:10px"><button class="bt sec" id="pvD" style="flex:1">Descartar</button><button class="bt pri" id="pvA" style="flex:2">✅ Aplicar tarifa</button></div>' : ''));
      if (!g) return;
      c.querySelector('#pvA').addEventListener('click', async e => {
        e.currentTarget.disabled = true;
        const x = await api('POST', '/api/materiales/tprov/tarifas/' + r.id + '/aplicar');
        if (!x.ok) { e.currentTarget.disabled = false; return toast(x.error || 'No se pudo aplicar', 'err'); }
        toast('Tarifa ' + r.fabricante + ' aplicada'); c.remove(); st.pfab = r.fabricante; pintar();
      });
      c.querySelector('#pvD').addEventListener('click', async () => {
        const x = await api('POST', '/api/materiales/tprov/tarifas/' + r.id + '/descartar');
        if (!x.ok) return toast(x.error || 'No se pudo', 'err');
        toast('Descartada'); c.remove(); pintar();
      });
    }
    function hojaRegla(x) {
      const info = (cuerpo() || {})._tprov || { proveedores: [] };
      x = x || { tipo: 'neto_mas_fijo', valor: 0, fabricante: '', familia: '', soloNetos: false, redondeo: '', nota: '', activa: true, tprovId: null };
      const TIP = [['pvp_tarifa', 'PVP de la tarifa'], ['margen_sobre_neto', 'Neto + % de margen'], ['neto_mas_fijo', 'Neto + importe fijo (€)'], ['pvp_desde_dto', 'Neto ÷ (1 − % dto.): como si tuviera ese descuento']];
      const c = hoja('<h3>' + (x.id ? 'Regla de PVP' : 'Nueva regla de PVP') + '</h3><div class="form">' +
        '<label>Familia (vacío = todas)<input id="rgFa" value="' + esc(x.familia) + '" placeholder="NEC999"></label>' +
        '<label>Fabricante (prefijo, vacío = todos)<input id="rgFb" value="' + esc(x.fabricante) + '" placeholder="YUASA"></label>' +
        (info.proveedores.length > 1 ? '<label>Proveedor<select id="rgP"><option value="">Todos</option>' + info.proveedores.map(p => '<option value="' + p.id + '"' + (p.id === x.tprovId ? ' selected' : '') + '>' + esc(p.nombre) + '</option>').join('') + '</select></label>' : '') +
        '<label class="pa-chk"><input type="checkbox" id="rgN"' + (x.soloNetos ? ' checked' : '') + '> Solo para las líneas que vienen a neto (sin descuento)</label>' +
        '<label>Cómo se calcula<select id="rgT">' + TIP.map(([k, t]) => '<option value="' + k + '"' + (k === x.tipo ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        '<label>Valor (% o €)<input id="rgV" inputmode="decimal" value="' + String(x.valor).replace('.', ',') + '"></label>' +
        '<label>Redondeo<select id="rgR"><option value="">Al céntimo</option><option value="090"' + (x.redondeo === '090' ? ' selected' : '') + '>Hacia arriba a ,90</option><option value="euro"' + (x.redondeo === 'euro' ? ' selected' : '') + '>Hacia arriba al euro</option></select></label>' +
        '<label>Nota<input id="rgO" value="' + esc(x.nota) + '"></label><label class="pa-chk"><input type="checkbox" id="rgA"' + (x.activa ? ' checked' : '') + '> Activa</label></div>' +
        '<button class="bt pri" id="rgG" style="width:100%;margin-top:8px">Guardar</button>');
      c.querySelector('#rgG').addEventListener('click', async () => {
        const b = { familia: v(c, 'rgFa'), fabricante: v(c, 'rgFb'), tprovId: v(c, 'rgP') || null, soloNetos: v(c, 'rgN'), tipo: v(c, 'rgT'), valor: v(c, 'rgV'), redondeo: v(c, 'rgR'), nota: v(c, 'rgO'), activa: v(c, 'rgA') };
        const r = await api(x.id ? 'PUT' : 'POST', '/api/materiales/tprov/reglas' + (x.id ? '/' + x.id : ''), b);
        if (!r.ok) return toast(r.error || 'No se pudo guardar', 'err');
        toast('Guardada'); c.remove(); pintar();
      });
    }

    // ---------- Tipos ----------
    async function vTipos(c) {
      const r = await api('GET', '/api/materiales/tipos');
      if (!r.ok) throw new Error(r.error);
      const g = r.puede.gestionar;
      c.innerHTML = '<small style="display:block;color:var(--mut);margin:6px 4px 8px">Cada línea de compra y cada material va a un tipo: primero por las palabras de la descripción (aceites, líquidos…), después por el tipo de artículo de GemiCar. El tipo elegido a mano en un material no se cambia.</small>' +
        '<div class="lista">' + r.tipos.map(x => '<' + (g ? 'button data-tip="' + x.id + '"' : 'div') + ' class="fila"' + (x.activo ? '' : ' style="opacity:.55"') + '><span style="font-size:22px">' + x.icono + '</span><div class="n"><b>' + esc(x.nombre) + (x.controlaStock ? ' · 📊 stock' : '') + '</b>' +
          '<small>' + (x.asociado ? '➕ lleva ' + esc(x.asociado.codigo) + ' · ' : '') + 'GemiCar: ' + esc(x.codigos.join(', ') || '—') + (x.palabras.length ? ' · palabras: ' + esc(x.palabras.slice(0, 8).join(', ')) + (x.palabras.length > 8 ? '…' : '') : '') + '</small></div>' + (g ? '<span>›</span>' : '') + '</' + (g ? 'button' : 'div') + '>').join('') + '</div>' +
        (g ? '<button class="bt sec" data-tip="nuevo" style="width:100%;margin-top:10px">➕ Nuevo tipo</button><button class="bt sec" data-reclas="1" style="width:100%;margin-top:6px">🔄 Volver a clasificar materiales y compras</button>' : '');
      c._tipos = r.tipos;
    }
    function hojaTipo(x) {
      x = x || { nombre: '', icono: '📦', controlaStock: false, codigos: [], palabras: [], activo: true };
      const c = hoja('<h3>' + (x.id ? 'Tipo: ' + esc(x.nombre) : 'Nuevo tipo') + '</h3><div class="form"><label>Nombre<input id="yN" value="' + esc(x.nombre) + '"></label><label>Icono<input id="yI" value="' + esc(x.icono) + '" maxlength="4"></label>' +
        '<label class="pa-chk"><input type="checkbox" id="yS"' + (x.controlaStock ? ' checked' : '') + '> Controlar stock por defecto (al crear materiales de este tipo)</label>' +
        '<label>Tipos de artículo de GemiCar (separados por comas)<input id="yC" value="' + esc(x.codigos.join(', ')) + '" placeholder="RE, CI"></label>' +
        '<label>Palabras de la descripción (separadas por comas)<textarea id="yP" rows="3">' + esc(x.palabras.join(', ')) + '</textarea></label>' +
        '<div style="display:flex;gap:6px;align-items:flex-end"><label style="flex:2">Todo el material de este tipo lleva (código)<input id="yAs" value="' + esc(x.asociado ? x.asociado.codigo : '') + '" placeholder="p. ej. SIGAUS en los aceites"></label>' +
          '<label style="flex:1">× cantidad<input id="yAf" inputmode="decimal" value="' + (x.asociado ? String(x.asociado.factor).replace('.', ',') : '1') + '"></label></div>' +
        '<small style="display:block;color:var(--mut);margin:-4px 0 6px">Se añade solo con la misma cantidad en presupuestos y trabajos (p. ej. litros de aceite → SIGAUS a 0,06 €). Cada material puede tener el suyo.</small>' +
        '<label class="pa-chk"><input type="checkbox" id="yA"' + (x.activo ? ' checked' : '') + '> Activo</label></div>' +
        '<small style="display:block;color:var(--mut);margin:4px 0 8px">Las palabras solo cuentan en líneas de repuesto, «otros» o sin tipo, y no si es una pieza (filtro de aceite, retén, sensor…). Tras cambiar las reglas pulsa «Volver a clasificar».</small>' +
        '<button class="bt pri" id="yG" style="width:100%">Guardar</button>');
      c.querySelector('#yG').addEventListener('click', async () => {
        const b = { nombre: v(c, 'yN'), icono: v(c, 'yI'), controlaStock: v(c, 'yS'), codigos: v(c, 'yC'), palabras: v(c, 'yP'), activo: v(c, 'yA'), asociado: v(c, 'yAs'), asociadoFactor: v(c, 'yAf') };
        const r = await api(x.id ? 'PUT' : 'POST', '/api/materiales/tipos' + (x.id ? '/' + x.id : ''), b);
        if (!r.ok) return toast(r.error || 'No se pudo guardar', 'err');
        toast('Guardado'); c.remove(); await traerCatalogo(); pintar();
      });
    }
    function hojaReclasificar() {
      const c = hoja('<h3>🔄 Volver a clasificar</h3><p>Se vuelve a poner el tipo a los materiales y a las líneas de compra con las reglas de ahora. Los tipos elegidos a mano no se tocan.</p>' +
        '<label class="pa-chk" style="margin:8px 0"><input type="checkbox" id="rS"> Poner también la casilla de stock según el tipo (pisa la que tenga cada material)</label><button class="bt pri" id="rG" style="width:100%">Clasificar</button>');
      c.querySelector('#rG').addEventListener('click', async () => {
        const r = await api('POST', '/api/materiales/reclasificar', { stock: v(c, 'rS') });
        if (!r.ok) return toast(r.error || 'No se pudo', 'err');
        toast('Clasificado' + (r.stockCambiados ? ' · ' + r.stockCambiados + ' casillas de stock cambiadas' : '')); c.remove(); await traerCatalogo(); pintar();
      });
    }

    // ---------- Compras por tipo ----------
    async function vCompras(c) {
      const r = await api('GET', '/api/materiales/compras?desde=' + st.desde + '&hasta=' + st.hasta);
      if (!r.ok) throw new Error(r.error);
      const max = Math.max(...r.tipos.map(x => x.importe), 1);
      c.innerHTML = '<div class="form" style="display:flex;gap:8px;margin:6px 0"><label style="flex:1">Desde<input type="date" id="cD" value="' + st.desde + '"></label><label style="flex:1">Hasta<input type="date" id="cH" value="' + st.hasta + '"></label></div>' +
        '<div class="co-kpi"><div><span>Total compras (base sin IVA)</span><b>' + eur(r.total) + '</b></div></div>' +
        '<div class="lista">' + (r.tipos.length ? r.tipos.map(x => '<button class="fila" data-ctipo="' + (x.id == null ? 'sin' : x.id) + '"><span style="font-size:20px">' + x.icono + '</span><div class="n"><b>' + esc(x.nombre) + '</b>' +
          '<div class="co-bar" style="grid-template-columns:1fr 60px"><i style="width:' + Math.round(x.importe / max * 100) + '%"></i><span>' + x.pct.toLocaleString('es-ES') + ' %</span></div><small>' + x.lineas + ' líneas · ' + x.proveedores + ' proveedores</small></div><b>' + eur(x.importe) + '</b></button>').join('')
          : '<div class="vacio" style="padding:14px">Sin compras en esas fechas.</div>') + '</div>' +
        '<small style="display:block;color:var(--mut);margin:8px 4px">Líneas de los albaranes de proveedor. «Sin tipo»: líneas sin tipo de GemiCar ni palabras conocidas; ponles tipo en su material o añade reglas en Tipos.</small>';
      const per = () => { st.desde = v(c, 'cD') || st.desde; st.hasta = v(c, 'cH') || st.hasta; vCompras(c); };
      c.querySelector('#cD').addEventListener('change', per); c.querySelector('#cH').addEventListener('change', per);
    }
    async function hojaComprasTipo(tipo) {
      const r = await api('GET', '/api/materiales/compras/' + tipo + '?desde=' + st.desde + '&hasta=' + st.hasta);
      if (!r.ok) return toast(r.error || 'No se pudo abrir', 'err');
      const t = tipo === 'sin' ? { icono: '❔', nombre: 'Sin tipo' } : tipoDe(+tipo) || { icono: '', nombre: '' };
      const c = hoja('<h3>' + t.icono + ' ' + esc(t.nombre) + '</h3><small style="color:var(--mut)">' + dm(r.desde) + ' – ' + dm(r.hasta) + '</small>' +
        '<div class="asis-cab"><h3>🏭 Proveedores</h3></div><div class="lista">' + r.proveedores.map(x => '<div class="fila"><div class="n"><b>' + esc(x.nombre) + '</b><small>' + x.lineas + ' líneas</small></div><b>' + eur(x.importe) + '</b></div>').join('') + '</div>' +
        '<div class="asis-cab"><h3>📋 Lo que más se compra</h3></div><div class="lista">' + r.conceptos.map(x => '<' + (x.materialId ? 'button data-mat="' + x.materialId + '"' : 'div') + ' class="fila"><div class="n"><b>' + esc((x.referencia ? x.referencia + ' · ' : '') + (x.descripcion || '')) + '</b><small>' + x.lineas + ' líneas · ' + n2(x.unidades) + ' uds.</small></div><b>' + eur(x.importe) + '</b></' + (x.materialId ? 'button' : 'div') + '>').join('') + '</div>');
      c.addEventListener('click', e => { const b = e.target.closest('[data-mat]'); if (b) hojaMaterial(b.dataset.mat); });
    }

    el.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || !el.contains(b)) return;
      if (b.dataset.pest) { st.pest = b.dataset.pest; guardar('mat_pest', st.pest); el.querySelectorAll('.co-tabs button').forEach(x => x.classList.toggle('on', x === b)); return pintar(); }
      if (b.dataset.pnuevo) { pr.ed = nuevoPre(); return pintar(); }
      if (b.dataset.pab) { const x = await api('GET', '/api/materiales/presupuestos/' + b.dataset.pab); if (!x.ok) return toast(x.error || 'No se pudo abrir', 'err'); pr.ed = x.presupuesto; return pintar(); }
      if (b.dataset.pvolver) { if (pr.editor && !(await pr.editor.guardarSiCambios())) return; pr.ed = null; pr.editor = null; return pintar(); }
      if (b.dataset.sf) { st.sf = b.dataset.sf; return pintar(); }
      if (b.dataset.inv) { st.inv = st.inv ? null : { fecha: hoy(), cant: {} }; if (st.inv && !st.so) st.so = 'ubicacion'; return pintar(); }
      if (b.dataset.tipo !== undefined) { st.tipo = b.dataset.tipo; await traerCatalogo(); return pintar(); }
      if (b.dataset.mat) return hojaMaterial(b.dataset.mat);
      if (b.dataset.nuevo) return hojaNuevo();
      if (b.dataset.pasar) {
        b.disabled = true;
        const r = await api('POST', '/api/materiales/tarifas/' + b.dataset.pasar + '/catalogo');
        if (!r.ok) { b.disabled = false; return toast(r.error || 'No se pudo', 'err'); }
        toast('Pasado al catálogo'); await traerCatalogo(); pintar(); if (r.id) hojaMaterial(r.id); return;
      }
      if (b.dataset.tpcargar) return hojaCargar();
      if (b.dataset.tpprev) { const r = await api('GET', '/api/materiales/tprov/tarifas/' + b.dataset.tpprev); if (!r.ok) return toast(r.error || 'No se pudo abrir', 'err'); return hojaPrevia(r); }
      if (b.dataset.tpfab) { st.pfab = b.dataset.tpfab; st.pq = ''; const c = cuerpo(); const f = c && c.querySelector('#tpF'); if (f) { f.value = st.pfab; c.querySelector('#tpQ').value = ''; buscarTprov(c); c.querySelector('#tpRes').scrollIntoView({ behavior: 'smooth' }); } return; }
      if (b.dataset.tplin) return hojaLinea(b.dataset.tplin);
      if (b.dataset.tpregla) { const l = ((cuerpo() || {})._tprov || { reglas: [] }).reglas; return hojaRegla(b.dataset.tpregla === 'nueva' ? null : l.find(x => String(x.id) === b.dataset.tpregla)); }
      if (b.dataset.tip) { const lista = (cuerpo() || {})._tipos || []; return hojaTipo(b.dataset.tip === 'nuevo' ? null : lista.find(x => String(x.id) === b.dataset.tip)); }
      if (b.dataset.reclas) return hojaReclasificar();
      if (b.dataset.ctipo) return hojaComprasTipo(b.dataset.ctipo);
    });
    await cargar();
    if (nuevoDeOT) {
      const x = await api('GET', '/api/materiales/presupuestos/ots?q=' + encodeURIComponent(nuevoDeOT)).catch(() => null);
      const l = (x && x.ok && x.ots) || [];
      const o = l.find(y => String(y.ot).replace(/\D/g, '').endsWith(nuevoDeOT.replace(/\D/g, '')) && y.abierta) || l.find(y => y.abierta) || l[0];
      pr.ed = Object.assign(nuevoPre(), o ? { otId: o.id, ot: o.ot, matricula: o.matricula, vehiculo: o.vehiculo, vin: o.vin, km: o.km } : {});
      if (!o) toast('No encuentro esa OT en las fichas: elígela en el presupuesto');
      pintar();
    }
  }
};
