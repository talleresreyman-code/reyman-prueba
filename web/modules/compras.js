// Compras: proveedores, albaranes y facturas de proveedor (de GemiCar, solo lectura), lo que hay que revisar
// (albaranes sin OT, sin facturar, facturas que no cuadran, vencimientos) y, solo para administración, el coste
// y el margen real de cada OT. En la app se pone la OT a las líneas de albarán que llegaron sin ella.
import { leer, guardar } from '../lib.js';
import { nuevaFacturaFoto, hojaFacturaFoto, listaFacturasFoto } from '../factura-foto.js';
import { nuevoAlbaranFoto, hojaAlbaranFoto, listaAlbaranesFoto } from '../albaran-foto.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
const pct = n => n == null ? '—' : n.toLocaleString('es-ES') + ' %';
const colorPct = n => n == null ? '' : n < 0 ? 'var(--rojo)' : n < 20 ? 'var(--ambar)' : 'var(--verde)';
const AUTO = { referencia: '🤖 por la pieza', matricula: '🤖 por la matrícula', lector: '📥 del albarán', aviso: '🔔 desde el aviso' };
const pl = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const LLEGADA = [['', 'Sin indicar'], ['lector', 'Lector automático (n8n)'], ['correo', 'Por correo (PDF)'], ['portal', 'Portal del proveedor'], ['papel', 'En papel con la pieza'], ['otro', 'Otro']];

// Coste y margen de una OT (también lo usa la ficha de la OT en Taller)
export function htmlCoste(r, esc) {
  const caja = (t, v, c) => '<div><span>' + t + '</span><b' + (c ? ' style="color:' + c + '"' : '') + '>' + v + '</b></div>';
  let h = '<div class="co-kpi">' + caja('Vendido', eur(r.venta.total)) + caja('Coste', eur(r.coste.total)) +
    caja('Margen', eur(r.margen.importe) + ' · ' + pct(r.margen.pct), colorPct(r.margen.pct)) + '</div>' +
    '<div class="lista"><div class="fila"><div class="n"><b>🔩 Piezas</b><small>Vendido ' + eur(r.venta.material) + ' · comprado ' + eur(r.coste.piezas) + '</small></div><b style="color:' + colorPct(r.margen.piezasPct) + '">' + pct(r.margen.piezasPct) + '</b></div>' +
    '<div class="fila"><div class="n"><b>🔧 Mano de obra</b><small>Vendida ' + eur(r.venta.manoObra) + ' · coste ' + eur(r.coste.manoObra) + ' (horas fichadas × coste/hora)</small></div></div></div>';
  if (r.coste.manoObraSinCoste) h += '<div class="fnota" style="margin-top:8px">Hay horas fichadas sin coste/hora: pon el coste de esa persona en Economía → Personal o un coste por defecto en Ajustes → Compras.</div>';
  if (r.noCobradas.length) h += '<div class="asis-cab"><h3>⚠️ Compradas para esta OT y no cobradas</h3></div><div class="lista">' + r.noCobradas.map(l =>
    '<button class="fila" data-albp="' + (l.albaranId || '') + '"><div class="n"><b>' + esc(l.referencia) + ' · ' + esc(l.descripcion) + '</b><small>' + esc(l.proveedor || '') + ' · ' + dm(l.fecha) + ' · 📄 ver albarán</small></div><b>' + eur(l.importe) + '</b></button>').join('') + '</div>' +
    '<small style="color:var(--mut)">La referencia no aparece en las líneas de la OT. Puede ser una devolución, una pieza cambiada de referencia o una pieza sin cobrar.</small>';
  h += '<div class="asis-cab"><h3>🧾 Compras de esta OT</h3></div>' + (r.compras.length ? '<div class="lista">' + r.compras.map(l =>
    '<button class="fila" data-albp="' + (l.albaranId || '') + '"><div class="n"><b>' + esc(l.referencia || '') + ' · ' + esc(l.descripcion) + '</b><small>' + esc(l.proveedor || '') + ' · 📄 alb. ' + esc(l.albaran || '') + ' · ' + dm(l.fecha) + ' · ' + l.unidades + ' × ' + eur(l.precio) + (l.dto ? ' −' + l.dto + '%' : '') + '</small></div><b>' + eur(l.importe) + '</b></button>').join('') + '</div>'
    : '<div class="lista"><div class="vacio" style="padding:14px">Ningún albarán de proveedor lleva esta OT.</div></div>');
  if (r.manoObra.length) h += '<div class="asis-cab"><h3>🕘 Horas fichadas</h3></div><div class="lista">' + r.manoObra.map(m =>
    '<div class="fila"><div class="n"><b>' + esc(m.nombre || '¿?') + '</b><small>' + m.mes + ' · ' + m.horas.toLocaleString('es-ES') + ' h × ' + eur(m.costeHora) + '/h</small></div><b>' + eur(m.coste) + '</b></div>').join('') + '</div>';
  return h;
}

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { pest: leer('co_pest') || 'rev', res: null, filtro: { q: '', sinot: '', pendiente: '' }, provQ: '' };

    function pestanas() {
      const p = [['rev', '🔎 Revisar'], ['alb', '📄 Albaranes'], ['fac', '🧾 Facturas'], ['ven', '📆 Pagos'], ['prov', '🏭 Proveedores']];
      if (st.res && st.res.costes) p.push(['cos', '💶 Costes']);
      return p;
    }

    async function cargar() {
      el.classList.add('cargando');
      try {
        const r = await api('GET', '/api/compras/resumen');
        if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
        st.res = r;
        const p = r.pendientes; ctx.insignia('compras', p.sinOT.albaranes + p.otNoEncontrada, 'amb');
        if (ctx.subruta === 'costes' && r.costes) st.pest = 'cos';
        if (!pestanas().some(([k]) => k === st.pest)) st.pest = 'rev';
        await pintar();
      } finally { el.classList.remove('cargando'); }
    }

    async function pintar() {
      const cab = '<div class="seg co-tabs">' + pestanas().map(([k, t]) => '<button data-pest="' + k + '" class="' + (st.pest === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div><div id="coCuerpo"><div class="vacio">Cargando…</div></div>';
      el.innerHTML = cab;
      const cu = el.querySelector('#coCuerpo');
      try { cu.innerHTML = await ({ rev: vRevisar, alb: vAlbaranes, fac: vFacturas, ven: vVencimientos, prov: vProveedores, cos: vCostes }[st.pest])(); }
      catch (e) { cu.innerHTML = '<div class="vacio"><b>⚠️</b>No se pudo cargar</div>'; }
    }

    // ---------- Revisar ----------
    async function vRevisar() {
      const r = st.res, p = r.pendientes, t = r.totales;
      if (!t.albaranes) return '<div class="vacio"><b>📦</b>Todavía no han llegado los albaranes de GemiCar.<br><small>Llegan con la copia de los maestros desde OFICINA2 (maestros_app.ps1).</small></div>';
      const tarjeta = (ico, tit, txt, accion, nivel) => '<button class="fila co-rev ' + (nivel || '') + '"' + (accion ? ' data-ir="' + accion + '"' : '') + '><span style="font-size:24px">' + ico + '</span><div class="n"><b>' + tit + '</b><small>' + txt + '</small></div>' + (accion ? '<span>›</span>' : '') + '</button>';
      let h = '<div class="lista">' +
        tarjeta('🧩', p.sinOT.lineas ? pl(p.sinOT.albaranes, 'albarán', 'albaranes') + ' con piezas sin OT' : 'Todas las piezas tienen OT', p.sinOT.lineas ? pl(p.sinOT.lineas, 'línea', 'líneas') + ' · ' + eur(p.sinOT.importe) + '. Sin OT no se sabe a qué coche van ni si se cobran.' : 'Últimos días revisados.', p.sinOT.lineas ? 'sinot' : '', p.sinOT.lineas ? 'av' : 'ok') +
        (p.sugeridas ? tarjeta('💡', pl(p.sugeridas, 'pieza', 'piezas') + ' con varias OT posibles', 'La misma pieza está en varias OT: elige la buena en el albarán.', 'sinot', 'av') : '') +
        (p.lector.n ? tarjeta('📥', pl(p.lector.n, 'albarán leído', 'albaranes leídos') + ' del correo sin meter en GemiCar', eur(p.lector.importe) + '. Llegaron hace más de 2 días y aún no están en GemiCar.', 'lector', 'av') : '') +
        (p.auto.lineas ? tarjeta('🤖', pl(p.auto.lineas, 'pieza', 'piezas') + ' con la OT puesta sola esta semana', 'En ' + pl(p.auto.albaranes, 'albarán', 'albaranes') + ', por la matrícula del albarán o porque la pieza está en esa OT. Échales un vistazo.', 'auto', '') : '') +
        (p.otNoEncontrada ? tarjeta('❓', pl(p.otNoEncontrada, 'línea', 'líneas') + ' con una OT que no existe', 'La OT escrita en GemiCar no está en la app (mal escrita o de otra serie).', 'sinot', 'av') : '') +
        tarjeta('📄', p.sinFacturar.n ? pl(p.sinFacturar.n, 'albarán', 'albaranes') + ' sin facturar desde hace más de ' + p.sinFacturar.dias + ' días' : 'Ningún albarán antiguo sin facturar', p.sinFacturar.n ? eur(p.sinFacturar.importe) + '. Reclama la factura o comprueba si es un abono.' : '', p.sinFacturar.n ? 'pendiente' : '', p.sinFacturar.n ? 'av' : 'ok') +
        tarjeta('⚖️', p.descuadres ? pl(p.descuadres, 'factura que no cuadra', 'facturas que no cuadran') + ' con sus albaranes' : 'Las facturas cuadran con sus albaranes', p.descuadres ? 'La base de la factura no coincide con la suma de los albaranes (último año).' : '', p.descuadres ? 'descuadre' : '', p.descuadres ? 'av' : 'ok') +
        tarjeta('📆', p.vencimientos.vencidos ? pl(p.vencimientos.vencidos, 'pago vencido', 'pagos vencidos') : 'Sin pagos vencidos', (p.vencimientos.vencidos ? eur(p.vencimientos.importeVencido) + ' · ' : '') + p.vencimientos.proximos + ' vencen en ' + p.vencimientos.dias + ' días (' + eur(p.vencimientos.importeProximo) + ')', 'ven', p.vencimientos.vencidos ? 'err' : '') +
        '</div>';
      if (r.gestionar) h += '<button class="bt sec" data-auto="1" style="width:100%;margin-top:10px">🤖 Buscar ya la OT de las piezas sin OT</button>';
      h += '<small style="display:block;color:var(--mut);margin:10px 4px">' + pl(t.proveedores, 'proveedor', 'proveedores') + ' · ' + pl(t.albaranes, 'albarán', 'albaranes') + ' · ' + pl(t.facturas, 'factura', 'facturas') + '. Datos de GemiCar (solo lectura).</small>';
      if (r.costes && r.top && r.top.length) h += '<div class="asis-cab"><h3>🏭 Lo que más compras este año</h3><small style="color:var(--mut)">base sin IVA</small></div><div class="lista">' +
        r.top.map(x => '<button class="fila" data-prov="' + x.id + '"><div class="n"><b>' + esc(x.nombre) + '</b><small>' + x.albaranes + ' albaranes</small></div><b>' + eur(x.base) + '</b></button>').join('') + '</div>';
      if (r.costes && r.mes && r.mes.length) {
        const max = Math.max(...r.mes.map(x => x.base), 1);
        h += '<div class="asis-cab"><h3>📈 Compras por mes</h3></div><div class="lista" style="padding:10px">' + r.mes.slice(-12).map(x =>
          '<div class="co-bar"><span>' + x.mes.slice(5) + '/' + x.mes.slice(2, 4) + '</span><i style="width:' + Math.round(x.base / max * 100) + '%"></i><b>' + eur(x.base) + '</b></div>').join('') + '</div>';
      }
      return h;
    }

    // ---------- Albaranes ----------
    async function vAlbaranes() {
      const f = st.filtro, qs = new URLSearchParams();
      if (f.q) qs.set('q', f.q); if (f.sinot) qs.set('sinot', '1'); if (f.pendiente) qs.set('pendiente', '1'); if (f.prov) qs.set('prov', f.prov);
      if (f.lector) qs.set('lector', '1'); if (f.auto) qs.set('auto', '1');
      const r = await api('GET', '/api/compras/albaranes?' + qs);
      let h = await listaAlbaranesFoto(ctx);
      h += '<div class="co-filtros"><input type="search" id="coQ" placeholder="Nº albarán, referencia, pieza u OT" value="' + esc(f.q) + '">' +
        '<div class="chips"><button class="chip' + (f.sinot ? ' on' : '') + '" data-f="sinot">🧩 Sin OT</button><button class="chip' + (f.pendiente ? ' on' : '') + '" data-f="pendiente">📄 Sin facturar</button>' +
        '<button class="chip' + (f.lector ? ' on' : '') + '" data-f="lector">📥 Del correo</button><button class="chip' + (f.auto ? ' on' : '') + '" data-f="auto">🤖 OT puesta sola</button>' +
        (f.prov ? '<button class="chip on" data-f="prov">🏭 ' + esc(f.provNombre || 'Proveedor') + ' ✕</button>' : '') + '</div></div>';
      if (!r.ok) return h + '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      if (!r.albaranes.length) return h + '<div class="lista"><div class="vacio" style="padding:14px">No hay albaranes con ese filtro' + (!f.q && !f.sinot && !f.pendiente && !f.lector && !f.auto ? ' en los últimos 60 días' : '') + '.</div></div>';
      return h + '<div class="lista">' + r.albaranes.map(a => '<button class="fila" data-alb="' + a.id + '"><div class="n"><b>' + esc(a.proveedor || '¿?') + '</b><small>' + dm(a.fecha) + ' · alb. ' + esc(a.ref || a.numero) + ' · ' + a.lineas + ' líneas' + (a.ots ? ' · OT ' + esc(a.ots) : '') + '</small></div>' +
        '<div style="text-align:right"><b>' + eur(a.base) + '</b><br>' + (a.sinOT ? '<span class="etq aviso">' + a.sinOT + ' sin OT</span>' : '') + (a.lector ? ' <span class="etq aviso">📥 del correo</span>' : a.facturado ? '' : ' <span class="etq">sin facturar</span>') + '</div></button>').join('') + '</div>' +
        (r.albaranes.length >= 300 ? '<small style="color:var(--mut)">Se muestran los 300 más recientes. Afina la búsqueda.</small>' : '');
    }

    async function abrirAlbaran(id) {
      const r = await api('GET', '/api/compras/albaranes/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const a = r.albaran, capa = document.createElement('div'); capa.className = 'pa-hoja';
      const sel = new Set();
      const pintarH = () => {
        capa.innerHTML = '<div><h3>📄 ' + esc(a.proveedor || '') + '</h3><small style="color:var(--mut)">Albarán ' + esc(a.ref || '—') + ' (GemiCar ' + esc(a.numero) + ') · ' + dm(a.fecha) +
          (a.factura ? ' · factura ' + esc(a.factura.ref || a.factura.numero) : ' · sin facturar') + '</small>' +
          (a.lector ? '<div class="fnota" style="margin-top:8px">' + (a.fuente === 'foto' ? '📷 Escaneado o metido a mano en la app.' : '📥 Leído del correo.') + ' Todavía no está en GemiCar: si se mete allí, la OT de aquí pasa sola.</div>' : '') +
          (a.foto ? '<a class="bt sec" href="/api/compras/albaranes-foto/' + a.foto + '/archivo" target="_blank" rel="noopener" style="display:block;text-align:center;margin-top:8px">📄 Ver el albarán escaneado (PDF)</a>' : '') +
          (a.pedido || a.matricula || a.pedidoPor ? '<small style="display:block;color:var(--mut);margin-top:4px">' + [a.pedido ? 'Pedido: ' + esc(a.pedido) : '', a.matricula ? 'Matrícula: ' + esc(a.matricula) : '', a.pedidoPor ? 'Pedido por ' + esc(a.pedidoPor) : ''].filter(Boolean).join(' · ') + '</small>' : '') +
          '<div class="co-kpi">' + '<div><span>Base</span><b>' + eur(a.base) + '</b></div><div><span>IVA</span><b>' + eur(a.iva) + '</b></div><div><span>Total</span><b>' + eur(a.total) + '</b></div></div>' +
          '<div class="lista">' + r.lineas.map(l => l.comentario ? '<div class="fila"><div class="n"><small>💬 ' + esc(l.descripcion) + '</small></div></div>' :
            '<label class="fila co-lin">' + (r.puede ? '<input type="checkbox" data-lin="' + l.id + '"' + (sel.has(l.id) ? ' checked' : '') + '>' : '') +
            '<div class="n"><b>' + esc(l.referencia || '') + ' · ' + esc(l.descripcion) + '</b><small>' + l.unidades + ' × ' + eur(l.precio) + (l.dto ? ' −' + l.dto + '%' : '') + ' · ' +
            (l.stock ? '📦 Almacén' + (l.otApp && l.puestaPor ? ' (' + esc(l.puestaPor) + ')' : '') : l.ot ? (l.otNoEncontrada ? '<span style="color:var(--rojo)">OT ' + esc(l.ot) + ' no existe</span>' : 'OT ' + esc(l.ot) + (l.otApp ? ' (puesta en la app' + (l.puestaPor ? ' por ' + esc(l.puestaPor) : '') + ')' : AUTO[l.auto] ? ' · ' + AUTO[l.auto] : '')) : (l.importe > 0 ? '<span style="color:var(--ambar)">Sin OT</span>' : 'Sin OT')) + '</small>' +
            (l.sugeridas && l.sugeridas.length ? '<span class="co-sug">💡 ' + l.sugeridas.map(o => (r.puede ? '<button class="chip" data-sugot="' + l.id + '|' + esc(o.ot) + '">' : '<span class="chip">') + 'OT ' + esc(o.ot) + (o.mat ? ' · ' + esc(o.mat) : '') + (r.puede ? '</button>' : '</span>')).join('') + '</span>' : '') +
            '</div><b>' + eur(l.importe) + '</b></label>').join('') + '</div>' +
          (r.puede ? '<div class="co-ponot"><div style="display:flex;gap:8px;margin-top:10px"><input id="coOt" placeholder="OT o matrícula" style="flex:1" autocomplete="off"><button class="bt pri" data-ponot="1"' + (sel.size ? '' : ' disabled') + '>Poner OT (' + sel.size + ')</button></div>' +
            '<div id="coOts" class="chips" style="margin-top:6px"></div>' +
            '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap"><button class="bt sec" data-todas="1">Marcar las que no tienen OT</button><button class="bt sec" data-stock="1"' + (sel.size ? '' : ' disabled') + '>📦 Almacén</button><button class="bt sec" data-quitot="1"' + (sel.size ? '' : ' disabled') + '>Quitar</button></div>' +
            '<small style="color:var(--mut)">Se guarda solo en la app; en GemiCar no cambia nada. Si después ponen la OT en GemiCar, manda la de GemiCar.</small></div>' : '') +
          (r.puede && a.editable ? '<button class="bt sec" data-modalb="1" style="width:100%;margin-top:12px">✏️ Modificar el albarán</button>' : '') +
          '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:12px">Cerrar</button></div>';
      };
      pintarH(); document.body.appendChild(capa);
      let tBus = null;
      const buscar = async () => {
        const v = (capa.querySelector('#coOt') || {}).value || '';
        const x = await api('GET', '/api/compras/ots?q=' + encodeURIComponent(v));
        const box = capa.querySelector('#coOts'); if (!box || !x.ok) return;
        box.innerHTML = x.ots.slice(0, 12).map(o => '<button class="chip" data-otsug="' + esc(o.ot) + '">' + (o.abierta ? '🟢 ' : '') + esc(o.ot) + ' · ' + esc(o.mat) + '<small> ' + esc(o.vehiculo) + '</small></button>').join('');
      };
      const guardarOT = async (ot, stock, lineas) => {
        const x = await api('PUT', '/api/compras/lineas/ot', { lineas: lineas || [...sel], ot, stock: !!stock });
        if (!x.ok) return toast(x.error || 'No se pudo guardar');
        toast(stock ? pl(x.lineas, 'línea', 'líneas') + ' para el almacén' : ot ? 'OT ' + x.ot + ' puesta en ' + pl(x.lineas, 'línea', 'líneas') : 'Quitado'); capa.remove(); abrirAlbaran(id); cargarResumen();
      };
      capa.addEventListener('click', async e => {
        let t;
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        if (e.target.closest('[data-modalb]')) { capa.remove(); return modificarAlbaran(r); }
        if ((t = e.target.closest('[data-otsug]'))) { capa.querySelector('#coOt').value = t.dataset.otsug; return; }
        if (e.target.closest('[data-todas]')) { r.lineas.forEach(l => { if (!l.comentario && !l.ot && !l.stock) sel.add(l.id); }); const v = capa.querySelector('#coOt').value; pintarH(); capa.querySelector('#coOt').value = v; return buscar(); }
        if (e.target.closest('[data-ponot]')) { const v = capa.querySelector('#coOt').value.trim(); if (!v) return toast('Escribe la OT'); return guardarOT(v); }
        if (e.target.closest('[data-quitot]')) return guardarOT('');
        if (e.target.closest('[data-stock]')) return guardarOT('', true);
        if ((t = e.target.closest('[data-sugot]'))) { e.preventDefault(); const [lin, ot] = t.dataset.sugot.split('|'); return guardarOT(ot, false, [Number(lin)]); }
      });
      capa.addEventListener('change', e => {
        const c = e.target.closest('[data-lin]'); if (!c) return;
        c.checked ? sel.add(Number(c.dataset.lin)) : sel.delete(Number(c.dataset.lin));
        const v = capa.querySelector('#coOt').value; pintarH(); capa.querySelector('#coOt').value = v; buscar();
      });
      capa.addEventListener('input', e => { if (e.target.id === 'coOt') { clearTimeout(tBus); tBus = setTimeout(buscar, 300); } });
      if (r.puede) buscar();
    }

    // 09/12/2026: modificar un albarán que no viene de GemiCar (del correo, escaneado o a mano). Las líneas que ya estaban guardan su OT.
    function modificarAlbaran(r) {
      const a = r.albaran, num = n => n == null ? '' : String(n).replace('.', ',');
      let ls = r.lineas.map(l => Object.assign({}, l));
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      const leer = () => capa.querySelectorAll('[data-ml]').forEach(f => { const [i, k] = f.dataset.ml.split('|'); ls[i][k] = f.value; });
      const pintar = () => {
        capa.innerHTML = '<div><h3>✏️ Modificar albarán · ' + esc(a.proveedor || '') + '</h3>' +
          '<div style="display:flex;gap:8px"><label style="flex:1">Nº de albarán<input id="maRef" value="' + esc(a.ref || '') + '"></label><label style="flex:1">Fecha<input id="maFecha" type="date" value="' + esc(a.fecha || '') + '"></label></div>' +
          '<div class="otf-tit" style="margin-top:10px">Líneas</div>' +
          ls.map((l, i) => '<div class="ma-lin"><div style="display:flex;gap:6px"><input data-ml="' + i + '|referencia" value="' + esc(l.referencia || '') + '" placeholder="Referencia" style="flex:1">' +
            '<button class="bt sec mini" data-maquita="' + i + '" title="Quitar la línea">🗑️</button></div>' +
            '<input data-ml="' + i + '|descripcion" value="' + esc(l.descripcion || '') + '" placeholder="Descripción">' +
            (l.comentario ? '' : '<div style="display:flex;gap:6px"><label>Uds<input data-ml="' + i + '|unidades" inputmode="decimal" value="' + num(l.unidades) + '"></label><label>Precio<input data-ml="' + i + '|precio" inputmode="decimal" value="' + num(l.precio) + '"></label>' +
              '<label>Dto %<input data-ml="' + i + '|dto" inputmode="decimal" value="' + num(l.dto) + '"></label><label>IVA %<input data-ml="' + i + '|iva" inputmode="decimal" value="' + num(l.iva == null ? 21 : l.iva) + '"></label></div>') +
            (l.ot || l.stock ? '<small style="color:var(--mut)">' + (l.stock ? '📦 Almacén' : 'OT ' + esc(l.ot)) + ' (se mantiene)</small>' : '') + '</div>').join('') +
          '<button class="bt sec" data-mamas="1" style="width:100%">➕ Añadir una línea</button>' +
          '<label style="margin-top:10px">Observaciones<textarea id="maObs" rows="2">' + esc(a.observaciones || '') + '</textarea></label>' +
          '<small style="color:var(--mut)">La base, el IVA y el total se recalculan con las líneas.</small>' +
          '<div style="display:flex;gap:8px;margin-top:12px"><button class="bt sec" data-macancel="1" style="flex:1">Cancelar</button><button class="bt pri" data-maok="1" style="flex:1">Guardar cambios</button></div></div>';
      };
      pintar(); document.body.appendChild(capa);
      capa.addEventListener('click', async e => {
        let t;
        if (e.target === capa || e.target.closest('[data-macancel]')) { capa.remove(); return abrirAlbaran(a.id); }
        if ((t = e.target.closest('[data-maquita]'))) { leer(); ls.splice(Number(t.dataset.maquita), 1); return pintar(); }
        if (e.target.closest('[data-mamas]')) { leer(); ls.push({ referencia: '', descripcion: '', unidades: 1, precio: 0, dto: 0, iva: 21 }); return pintar(); }
        if (!e.target.closest('[data-maok]')) return;
        leer();
        const b = e.target.closest('[data-maok]'); b.disabled = true;
        const x = await api('PUT', '/api/compras/albaranes/' + a.id, { ref: capa.querySelector('#maRef').value, fecha: capa.querySelector('#maFecha').value, observaciones: capa.querySelector('#maObs').value,
          lineas: ls.map(l => ({ id: l.id, referencia: l.referencia, descripcion: l.descripcion, comentario: !!l.comentario, unidades: l.unidades, precio: l.precio, dto: l.dto, iva: l.iva })) }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) { b.disabled = false; return toast(x.error || 'No se pudo guardar', 'err'); }
        toast('Albarán modificado'); capa.remove(); abrirAlbaran(a.id); cargarResumen();
      });
    }

    // ---------- Facturas ----------
    async function vFacturas() {
      const r = await api('GET', '/api/compras/facturas' + (st.soloDescuadre ? '?descuadre=1' : ''));
      let h = (st.soloDescuadre ? '' : await listaFacturasFoto(ctx)) + (st.soloDescuadre ? '' : '<div class="otf-tit">De GemiCar</div>') + '<div class="chips" style="margin-bottom:8px"><button class="chip' + (st.soloDescuadre ? '' : ' on') + '" data-fac="todas">Últimos 4 meses</button><button class="chip' + (st.soloDescuadre ? ' on' : '') + '" data-fac="descuadre">⚖️ No cuadran</button></div>';
      if (!r.ok) return h + '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      if (!r.facturas.length) return h + '<div class="lista"><div class="vacio" style="padding:14px">' + (st.soloDescuadre ? 'Todas las facturas cuadran con sus albaranes.' : 'No hay facturas en estos meses.') + '</div></div>';
      return h + '<div class="lista">' + r.facturas.map(f => '<button class="fila" data-fact="' + f.id + '"><div class="n"><b>' + esc(f.proveedor || '¿?') + '</b><small>' + dm(f.fecha) + ' · fra. ' + esc(f.ref || f.numero) + ' · ' + f.albaranes + ' albaranes' +
        (st.soloDescuadre ? ' (' + eur(f.baseAlbaranes) + ')' : '') + '</small></div><div style="text-align:right"><b>' + eur(st.soloDescuadre ? f.base : f.total) + '</b><br>' +
        (st.soloDescuadre ? '<span class="etq aviso">Dif. ' + eur(f.diferencia) + '</span>' : (f.descuadre ? '<span class="etq aviso">No cuadra</span>' : '') + (f.pagada === true ? ' <span class="etq ok">Pagada</span>' : f.pagada === false ? ' <span class="etq">Pendiente</span>' : '')) + '</div></button>').join('') + '</div>';
    }

    async function abrirFactura(id) {
      const r = await api('GET', '/api/compras/facturas/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const f = r.factura, c = r.cuadre, capa = document.createElement('div'); capa.className = 'pa-hoja';
      const ok = Math.abs(c.diferencia) < 0.01;
      capa.innerHTML = '<div><h3>🧾 ' + esc(f.proveedor || '') + '</h3><small style="color:var(--mut)">Factura ' + esc(f.ref || '—') + ' (GemiCar ' + esc(f.numero) + ') · ' + dm(f.fecha) + (f.contabilizada ? ' · contabilizada' : '') + '</small>' +
        '<div class="co-kpi"><div><span>Base</span><b>' + eur(f.base) + '</b></div><div><span>IVA</span><b>' + eur(f.iva) + '</b></div><div><span>Total</span><b>' + eur(f.total) + '</b></div></div>' +
        '<div class="fnota' + (ok ? '' : ' err') + '" style="' + (ok ? 'background:var(--verdeBg);color:var(--verde)' : '') + '">' + (ok ? '✅ Cuadra con sus albaranes (' + eur(c.baseAlbaranes) + ')' : '⚖️ No cuadra: albaranes ' + eur(c.baseAlbaranes) + ' · diferencia ' + eur(c.diferencia)) +
        (c.lineasSinAlbaran ? '<br>' + c.lineasSinAlbaran + ' líneas facturadas sin albarán (' + eur(c.importeSinAlbaran) + ')' : '') + '</div>' +
        '<div class="asis-cab"><h3>Albaranes</h3></div><div class="lista">' + (r.albaranes.length ? r.albaranes.map(a => '<button class="fila" data-alb="' + a.id + '"><div class="n"><b>Alb. ' + esc(a.ref || a.numero) + '</b><small>' + dm(a.fecha) + '</small></div><b>' + eur(a.base) + '</b></button>').join('') : '<div class="vacio" style="padding:12px">Sin albaranes</div>') + '</div>' +
        (r.pagos.length ? '<div class="asis-cab"><h3>Vencimientos</h3></div><div class="lista">' + r.pagos.map(p => '<div class="fila"><div class="n"><b>' + dm(p.vencimiento) + '</b><small>' + (p.pagado ? 'Pagado' + (p.pagadoEn ? ' el ' + dm(p.pagadoEn) : '') : 'Pendiente') + '</small></div><b>' + eur(p.importe) + '</b></div>').join('') + '</div>' : '') +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:12px">Cerrar</button></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', e => {
        let t;
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        if ((t = e.target.closest('[data-alb]'))) { capa.remove(); abrirAlbaran(t.dataset.alb); }
      });
    }

    // ---------- Vencimientos ----------
    async function vVencimientos() {
      const r = await api('GET', '/api/compras/vencimientos');
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      if (!r.vencimientos.length) return '<div class="lista"><div class="vacio" style="padding:14px">No hay pagos pendientes a proveedores.</div></div>';
      const grupos = [['Vencidos', x => x.vencimiento && x.vencimiento < r.hoy], ['Próximos 15 días', x => x.vencimiento >= r.hoy && x.vencimiento <= sumar(r.hoy, 15)], ['Más adelante', x => !x.vencimiento || x.vencimiento > sumar(r.hoy, 15)]];
      return grupos.map(([t, fn]) => { const xs = r.vencimientos.filter(fn); if (!xs.length) return '';
        return '<div class="asis-cab"><h3>' + t + '</h3><b>' + eur(xs.reduce((s, x) => s + x.importe, 0)) + '</b></div><div class="lista">' + xs.map(x =>
          '<button class="fila"' + (x.facturaId ? ' data-fact="' + x.facturaId + '"' : '') + '><div class="n"><b>' + esc(x.proveedor || '¿?') + '</b><small>' + (x.factura ? 'Fra. ' + esc(x.factura) + ' · ' : '') + 'vence ' + dm(x.vencimiento) + '</small></div><b' + (t === 'Vencidos' ? ' style="color:var(--rojo)"' : '') + '>' + eur(x.importe) + '</b></button>').join('') + '</div>';
      }).join('') + '<small style="display:block;color:var(--mut);margin:10px 4px">Los pagos se marcan en GemiCar; aquí se ven al día siguiente.</small>';
    }
    const sumar = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

    // ---------- Proveedores ----------
    async function vProveedores() {
      const r = await api('GET', '/api/compras/proveedores?q=' + encodeURIComponent(st.provQ));
      let h = '<input type="search" id="coProvQ" placeholder="Buscar proveedor o NIF" value="' + esc(st.provQ) + '" style="width:100%;margin-bottom:8px">';
      if (!r.ok) return h + '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      return h + '<div class="lista">' + (r.proveedores.length ? r.proveedores.map(p => '<button class="fila" data-prov="' + p.id + '"><div class="n"><b>' + esc(p.nombre) + (p.bloqueado ? ' 🔒' : '') + '</b><small>' + esc(p.poblacion || '') +
        (p.ultimo ? ' · último albarán ' + dm(p.ultimo) : '') + (p.llegada ? ' · ' + esc((LLEGADA.find(x => x[0] === p.llegada) || [])[1] || '') : '') + '</small></div>' +
        '<div style="text-align:right">' + (p.base_anio != null ? '<b>' + eur(p.base_anio) + '</b><br>' : '') + '<small style="color:var(--mut)">' + p.albaranes_anio + ' alb. este año</small></div></button>').join('') : '<div class="vacio" style="padding:14px">Ningún proveedor.</div>') + '</div>';
    }

    async function abrirProveedor(id) {
      const r = await api('GET', '/api/compras/proveedores/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const p = r.proveedor, x = p.datos_extra || {}, capa = document.createElement('div'); capa.className = 'pa-hoja';
      const dato = (t, v) => v ? '<div><span>' + t + '</span><b>' + esc(v) + '</b></div>' : '';
      const dis = r.puede ? '' : ' disabled';
      capa.innerHTML = '<div><h3>🏭 ' + esc(p.nombre) + '</h3><small style="color:var(--mut)">' + esc([p.nif, p.direccion, p.cp, p.poblacion].filter(Boolean).join(' · ')) + '</small>' +
        '<div class="ci-gem">' + dato('Teléfono', p.telefono) + dato('Móvil', p.movil) + dato('Correo', p.email) + dato('Contacto', p.contacto) + dato('Forma de pago', p.forma_pago) + dato('Observaciones', p.observaciones) + '</div>' +
        (r.anios.length ? '<div class="co-kpi">' + r.anios.map(a => '<div><span>' + a.anio + '</span><b>' + eur(a.base) + '</b><small>' + a.albaranes + ' alb.</small></div>').join('') + '</div>' : '') +
        '<div class="asis-cab"><h3>📥 Cómo llegan sus albaranes</h3></div><div class="form" style="padding:0">' +
        '<label>Llegada<select id="cpLl"' + dis + '>' + LLEGADA.map(([k, t]) => '<option value="' + k + '"' + (p.llegada === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        '<label>Correo desde el que manda los albaranes<input id="cpCo" value="' + esc(x.correo_albaranes || '') + '" placeholder="albaranes@proveedor.es"' + dis + '></label>' +
        '<label>IBAN para pagarle por transferencia (remesas)<input id="cpIb" value="' + esc(x.iban_app || p.iban || '') + '" placeholder="ES00 0000 0000 0000 0000 0000"' + dis + '></label>' +
        '<label>Cómo se le pide<input id="cpCa" value="' + esc(p.canal || '') + '" placeholder="Teléfono, portal B2B, WhatsApp…"' + dis + '></label>' +
        '<label>Nota interna<textarea id="cpNo"' + dis + '>' + esc(x.nota_app || '') + '</textarea></label>' +
        (r.puede ? '<button class="bt pri" data-gprov="1" style="width:100%">Guardar</button>' : '') + '</div>' +
        '<small style="color:var(--mut)">Con esto se prepara la lectura automática de albaranes por correo. Los datos de GemiCar no se cambian aquí.</small>' +
        (r.pendientePago.length ? '<div class="asis-cab"><h3>📆 Pendiente de pago</h3><b>' + eur(r.pendientePago.reduce((s, v) => s + v.importe, 0)) + '</b></div>' : '') +
        '<div class="asis-cab"><h3>📄 Últimos albaranes</h3></div><div class="lista">' + (r.albaranes.length ? r.albaranes.slice(0, 25).map(a => '<button class="fila" data-alb="' + a.id + '"><div class="n"><b>Alb. ' + esc(a.ref || a.numero) + '</b><small>' + dm(a.fecha) + (a.facturado ? '' : ' · sin facturar') + '</small></div>' +
          (a.sinOT ? '<span class="etq aviso">' + a.sinOT + ' sin OT</span>' : '') + '<b>' + eur(a.base) + '</b></button>').join('') : '<div class="vacio" style="padding:12px">Sin albaranes</div>') + '</div>' +
        '<button class="bt sec" data-provcampos="1" style="width:100%;margin-top:10px">🧩 Más datos</button>' +
        '<button class="bt sec" data-verprov="1" style="width:100%;margin-top:6px">Ver todos sus albaranes</button>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', async e => {
        let t;
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        if ((t = e.target.closest('[data-alb]'))) { capa.remove(); return abrirAlbaran(t.dataset.alb); }
        if (e.target.closest('[data-provcampos]')) { const { hojaCamposFicha } = await import('../campos-fichas.js'); return hojaCamposFicha({ api, esc, toast }, 'proveedor', p.id, p.nombre); }
        if (e.target.closest('[data-verprov]')) { capa.remove(); st.filtro = { q: '', prov: p.id, provNombre: p.nombre }; st.pest = 'alb'; return pintar(); }
        if (e.target.closest('[data-gprov]')) {
          const v = id => capa.querySelector(id).value;
          const x2 = await api('PUT', '/api/compras/proveedores/' + p.id, { llegada: v('#cpLl'), correo_albaranes: v('#cpCo'), canal: v('#cpCa'), nota: v('#cpNo'), iban: v('#cpIb') });
          if (!x2.ok) return toast(x2.error || 'No se pudo guardar');
          toast('Guardado'); capa.remove();
        }
      });
    }

    // ---------- Costes (solo administración) ----------
    async function vCostes() {
      const r = await api('GET', '/api/compras/margenes?dias=' + (st.dias || 60));
      let h = '<div class="chips" style="margin-bottom:8px">' + [30, 60, 120, 365].map(d => '<button class="chip' + ((st.dias || 60) === d ? ' on' : '') + '" data-dias="' + d + '">' + (d === 365 ? '1 año' : d + ' días') + '</button>').join('') + '</div>';
      if (!r.ok) return h + '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      const t = r.total;
      h += '<div class="co-kpi"><div><span>OT con compras</span><b>' + t.ots + '</b></div><div><span>Piezas compradas</span><b>' + eur(t.compras) + '</b></div><div><span>Piezas vendidas</span><b>' + eur(t.ventaMaterial) + '</b></div><div><span>Margen piezas</span><b style="color:' + colorPct(t.margenPct) + '">' + pct(t.margenPct) + '</b></div></div>';
      if (r.negativas) h += '<div class="fnota err">' + r.negativas + ' OT venden las piezas por menos de lo que costaron.</div>';
      h += '<div class="asis-cab"><h3>OT con menos margen en piezas</h3><small style="color:var(--mut)">toca una para ver el detalle</small></div>';
      return h + (r.ots.length ? '<div class="lista">' + r.ots.slice(0, 60).map(o => '<button class="fila" data-coste="' + esc(o.otId || o.ot) + '"><div class="n"><b>OT ' + esc(o.ot) + ' · ' + esc(o.mat) + '</b><small>' + dm(o.entrada) + ' · compra ' + eur(o.compras) + ' · venta ' + eur(o.ventaMaterial) + (o.estado === 'abierta' ? ' · abierta' : '') + '</small></div>' +
        '<b style="color:' + colorPct(o.margenPiezasPct) + '">' + (o.ventaMaterial ? pct(o.margenPiezasPct) : 'Sin vender') + '</b></button>').join('') + '</div>'
        : '<div class="lista"><div class="vacio" style="padding:14px">Ninguna OT con piezas compradas en este periodo.</div></div>') +
        '<small style="display:block;color:var(--mut);margin:10px 4px">Solo piezas con la OT puesta en el albarán. Las OT abiertas pueden tener piezas aún sin pasar a la OT.</small>';
    }

    async function abrirCoste(ot) {
      const r = await api('GET', '/api/compras/coste-ot/' + encodeURIComponent(ot));
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><h3>💶 Coste de la OT ' + esc((r.ot.serie !== 'A' ? r.ot.serie + '-' : '') + r.ot.numero) + '</h3>' + htmlCoste(r, esc) + '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:12px">Cerrar</button></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        const t = e.target.closest('[data-albp]'); if (t && t.dataset.albp) abrirAlbaran(t.dataset.albp);
      });
    }

    async function cargarResumen() { const r = await api('GET', '/api/compras/resumen').catch(() => null); if (r && r.ok) { st.res = r; ctx.insignia('compras', r.pendientes.sinOT.albaranes + r.pendientes.otNoEncontrada, 'amb'); if (st.pest === 'rev' || st.pest === 'alb') pintar(); } }

    let tQ = null;
    const onClick = e => {
      let t;
      if ((t = e.target.closest('[data-pest]'))) { st.pest = t.dataset.pest; guardar('co_pest', st.pest); return pintar(); }
      if (e.target.closest('[data-ffnueva]')) return nuevaFacturaFoto(ctx, () => { if (st.pest === 'fac') pintar(); });
      if ((t = e.target.closest('[data-ffabrir]'))) return hojaFacturaFoto(ctx, t.dataset.ffabrir, () => { if (st.pest === 'fac') pintar(); });
      if (e.target.closest('[data-apnuevo]')) return nuevoAlbaranFoto(ctx, () => { if (st.pest === 'alb') pintar(); cargarResumen(); });
      if ((t = e.target.closest('[data-apabrir]'))) return hojaAlbaranFoto(ctx, t.dataset.apabrir, () => { if (st.pest === 'alb') pintar(); cargarResumen(); });
      if (e.target.closest('[data-auto]')) {
        e.target.closest('[data-auto]').disabled = true;
        api('POST', '/api/compras/auto').then(x => { toast(x.ok ? (x.asignadas ? 'OT puesta en ' + pl(x.asignadas, 'pieza', 'piezas') : 'No he encontrado OT nuevas') + (x.sugeridas ? ' · ' + pl(x.sugeridas, 'pieza', 'piezas') + ' con varias posibles' : '') : x.error || 'Error'); cargar(); });
        return;
      }
      if ((t = e.target.closest('[data-ir]'))) {
        const k = t.dataset.ir;
        if (k === 'sinot') { st.filtro = { q: '', sinot: '1' }; st.pest = 'alb'; }
        else if (k === 'lector') { st.filtro = { q: '', lector: '1' }; st.pest = 'alb'; }
        else if (k === 'auto') { st.filtro = { q: '', auto: '1' }; st.pest = 'alb'; }
        else if (k === 'pendiente') { st.filtro = { q: '', pendiente: '1' }; st.pest = 'alb'; }
        else if (k === 'descuadre') { st.soloDescuadre = true; st.pest = 'fac'; }
        else if (k === 'ven') st.pest = 'ven';
        return pintar();
      }
      if ((t = e.target.closest('[data-f]'))) { const k = t.dataset.f; if (k === 'prov') { delete st.filtro.prov; delete st.filtro.provNombre; } else st.filtro[k] = st.filtro[k] ? '' : '1'; return pintar(); }
      if ((t = e.target.closest('[data-fac]'))) { st.soloDescuadre = t.dataset.fac === 'descuadre'; return pintar(); }
      if ((t = e.target.closest('[data-dias]'))) { st.dias = Number(t.dataset.dias); return pintar(); }
      if ((t = e.target.closest('[data-alb]'))) return abrirAlbaran(t.dataset.alb);
      if ((t = e.target.closest('[data-fact]'))) return abrirFactura(t.dataset.fact);
      if ((t = e.target.closest('[data-prov]'))) return abrirProveedor(t.dataset.prov);
      if ((t = e.target.closest('[data-coste]'))) return abrirCoste(t.dataset.coste);
    };
    const onInput = e => {
      if (e.target.id === 'coQ') { clearTimeout(tQ); tQ = setTimeout(() => { st.filtro.q = e.target.value.trim(); pintar().then(() => { const i = el.querySelector('#coQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 450); }
      if (e.target.id === 'coProvQ') { clearTimeout(tQ); tQ = setTimeout(() => { st.provQ = e.target.value.trim(); pintar().then(() => { const i = el.querySelector('#coProvQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 400); }
    };
    el.addEventListener('click', onClick); el.addEventListener('input', onInput);
    await cargar();
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); } };
  }
};
