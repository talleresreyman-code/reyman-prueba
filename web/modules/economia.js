// Economía del taller (solo dirección): resumen del mes, evolución, clientes, proveedores, personal y cobros/pagos.
// Datos de GemiCar (economia_*.csv desde OFICINA2) + coste de personal que se mete en Ajustes.
const VISTAS = [['resumen', 'Resumen'], ['evolucion', 'Evolución'], ['rentab', 'Rentabilidad OT'], ['dtos', 'Descuentos MO'], ['familias', 'M.O. por familia'], ['perdidos', 'Presupuestos'], ['clientes', 'Clientes'], ['proveedores', 'Proveedores'], ['personal', 'Personal'], ['cobros', 'Cobros y pagos']];
const ANALISIS = ['rentab', 'dtos', 'familias', 'perdidos'];
const TIPOS = { mecanico: '🔧 Mecánico', oficina: '🗂️ Oficina', otro: '• Otro' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { vista: 'resumen', mes: '', d: null, aj: null, edit: null, a: null, periodo: '12m', orden: 'venta', verTodas: false };
    if (ctx.subruta === 'ajustes') st.vista = 'ajustes';
    // de-DE: mismos separadores que en España, pero agrupa también los miles de 4 cifras (2.700 €)
    const E = (v, dec = 0) => v == null ? '—' : (Number(v) || 0).toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + ' €';
    const E2 = v => E(v, 2);
    const H = v => v == null ? '—' : (Number(v) || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h';
    const P = v => v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
    const nomMes = m => { if (!m) return ''; const [y, mm] = m.split('-'); return MESES[Number(mm) - 1] + ' ' + y; };
    const corto = m => MESES[Number(m.slice(5)) - 1] + (m.slice(5) === '01' ? " '" + m.slice(2, 4) : '');
    const dif = (a, b, txt) => {
      if (b == null || !b) return '<em>' + txt + ' —</em>';
      const p = Math.round((a - b) / Math.abs(b) * 1000) / 10;
      return '<em>' + txt + ' <span style="color:' + (p >= 0 ? '#7ee2a0' : '#ffb3b3') + '">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p).toLocaleString('es-ES') + ' %</span></em>';
    };
    const difC = (a, b) => { if (!b) return ''; const p = Math.round((a - b) / Math.abs(b) * 1000) / 10; return ' <small class="ind-dif" style="color:' + (p >= 0 ? 'var(--verde)' : 'var(--rojo)') + '">' + (p >= 0 ? '▲' : '▼') + ' ' + Math.abs(p).toLocaleString('es-ES') + ' %</small>'; };

    async function cargar() {
      el.classList.add('cargando');
      try {
        if (st.vista === 'ajustes') { const r = await api('GET', '/api/economia/ajustes'); if (!r.ok) return fallo(r); st.aj = r; }
        else if (ANALISIS.includes(st.vista)) { const r = await api('GET', '/api/economia/analisis?periodo=' + st.periodo + (st.mes ? '&mes=' + st.mes : '')); if (!r.ok) return fallo(r); st.a = r; st.mes = r.mes; }
        else { const r = await api('GET', '/api/economia' + (st.mes ? '?mes=' + st.mes : '')); if (!r.ok) return fallo(r); st.d = r; st.mes = r.mes; }
        pintar();
      } finally { el.classList.remove('cargando'); }
    }
    const fallo = r => { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; };

    function cabecera() {
      let h = '<div class="seg ind-seg">' + VISTAS.map(([k, t]) => '<button data-v="' + k + '" class="' + (st.vista === k ? 'on' : '') + '">' + t + '</button>').join('') + '<button data-v="ajustes" class="' + (st.vista === 'ajustes' ? 'on' : '') + '">⚙️</button></div>';
      if (ANALISIS.includes(st.vista) && st.a) {
        const ms = st.a.meses.slice().reverse();
        h += '<div class="ind-fil"><select data-mes="1">' + ms.map(m => '<option value="' + m + '"' + (m === st.mes ? ' selected' : '') + '>' + (st.periodo === '12m' ? '12 meses hasta ' : '') + nomMes(m) + '</option>').join('') + '</select>' +
          '<div class="seg eco-per"><button data-per="12m" class="' + (st.periodo === '12m' ? 'on' : '') + '">12 meses</button><button data-per="mes" class="' + (st.periodo === 'mes' ? 'on' : '') + '">Solo el mes</button></div></div>';
      } else if (st.vista !== 'ajustes' && st.vista !== 'evolucion' && st.vista !== 'cobros' && st.d) {
        const ms = st.d.meses.map(m => m.mes).reverse();
        h += '<div class="ind-fil"><select data-mes="1">' + ms.map(m => '<option value="' + m + '"' + (m === st.mes ? ' selected' : '') + '>' + nomMes(m) + (m === st.d.enCurso ? ' (en curso)' : '') + '</option>').join('') + '</select></div>';
      }
      return h;
    }

    // Barras apiladas: mano de obra (oscuro) + recambio y otros (claro); línea = ventas del mismo mes del año anterior
    function barras(meses) {
      if (!meses.length) return '';
      const W = 380, Hh = 200, pad = 30, bw = (W - pad - 6) / meses.length;
      const prev = m => (st.d.meses.find(x => x.mes === (Number(m.slice(0, 4)) - 1) + m.slice(4)) || {}).ventas || null;
      const max = Math.max(1, ...meses.map(m => Math.max(m.ventas, prev(m.mes) || 0))) * 1.08;
      const y = v => Hh - 22 - (v / max) * (Hh - 34);
      let s = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" class="ind-svg" role="img" aria-label="Ventas por mes">';
      const paso = max > 40000 ? 20000 : 10000;
      for (let g = paso; g < max; g += paso) s += '<line x1="' + pad + '" x2="' + W + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="var(--line)"/><text x="' + (pad - 3) + '" y="' + (y(g) + 3) + '" text-anchor="end" class="ind-tx">' + (g / 1000) + 'k</text>';
      const pts = [];
      meses.forEach((m, i) => {
        const x = pad + i * bw + bw * 0.15, w = bw * 0.7;
        s += '<rect x="' + x + '" y="' + y(m.ventas) + '" width="' + w + '" height="' + (y(m.mo) - y(m.ventas)) + '" rx="2" fill="#9fc3df" class="ind-barra"><title>' + esc(nomMes(m.mes) + ' · recambio y otros ' + E(m.recambio)) + '</title></rect>';
        s += '<rect x="' + x + '" y="' + y(m.mo) + '" width="' + w + '" height="' + Math.max(0, Hh - 22 - y(m.mo)) + '" rx="2" fill="#005898" class="ind-barra"><title>' + esc(nomMes(m.mes) + ' · mano de obra ' + E(m.mo) + ' (' + H(m.horas) + ')') + '</title></rect>';
        if (meses.length <= 13 || i % 2 === 0) s += '<text x="' + (x + w / 2) + '" y="' + (Hh - 8) + '" text-anchor="middle" class="ind-tx">' + corto(m.mes) + '</text>';
        const p = prev(m.mes); if (p) pts.push([x + w / 2, y(p)]);
      });
      if (pts.length > 1) s += '<path d="' + pts.map((q, i) => (i ? 'L' : 'M') + q[0] + ' ' + q[1]).join(' ') + '" fill="none" stroke="var(--ambar)" stroke-width="2" stroke-dasharray="4 3"/>';
      return s + '</svg><div class="ind-ley"><span><i style="background:#005898"></i>Mano de obra</span><span><i style="background:#9fc3df"></i>Recambio y otros</span><span><i style="background:var(--ambar)"></i>Ventas un año antes</span></div>';
    }
    function lineas(meses, campo, fmt, color, etiqueta) {
      const pts = meses.map(m => m[campo]).filter(v => v != null);
      if (pts.length < 2) return '';
      const W = 380, Hh = 150, pad = 30, n = meses.length;
      const min = Math.min(...pts) * 0.9, max = Math.max(...pts) * 1.08;
      const x = i => pad + i * (W - pad - 10) / (n - 1), y = v => Hh - 22 - ((v - min) / (max - min || 1)) * (Hh - 40);
      let s = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" class="ind-svg" role="img" aria-label="' + esc(etiqueta) + '">';
      const ps = meses.map((m, i) => m[campo] == null ? null : [x(i), y(m[campo]), m]).filter(Boolean);
      s += '<path d="' + ps.map((q, i) => (i ? 'L' : 'M') + q[0] + ' ' + q[1]).join(' ') + '" fill="none" stroke="' + color + '" stroke-width="2.5" stroke-linejoin="round" class="ind-linea"/>';
      ps.forEach(([px, py, m], i) => { s += '<circle cx="' + px + '" cy="' + py + '" r="3.5" fill="' + color + '"><title>' + esc(nomMes(m.mes) + ': ' + fmt(m[campo])) + '</title></circle>'; if (i === ps.length - 1 || i % 3 === 0) s += '<text x="' + px + '" y="' + (py - 8) + '" text-anchor="middle" class="ind-tv">' + esc(fmt(m[campo]).replace(/ (€|%|h)$/, '')) + '</text>'; });
      meses.forEach((m, i) => { if (n <= 13 || i % 2 === 0) s += '<text x="' + x(i) + '" y="' + (Hh - 6) + '" text-anchor="middle" class="ind-tx">' + corto(m.mes) + '</text>'; });
      return s + '</svg>';
    }
    const barraH = (lista, campo, fmt, max) => '<div class="ind-rank">' + lista.map(o => '<div class="ind-rank-f eco-rank"><span title="' + esc(o.nombre || o.cod) + '">' + esc(o.nombre || ('Cliente ' + o.cod)) + '</span><div class="ind-rank-b"><i style="width:' + (max ? o[campo] / max * 100 : 0) + '%;background:var(--azul)"></i></div><b>' + fmt(o[campo]) + '</b></div>').join('') + '</div>';

    function pResumen() {
      const d = st.d, a = d.actual, an = d.anterior, aa = d.anioAnterior, p = d.personal;
      let h = '<div class="ind-kpis eco-kpis">' +
        '<div class="ind-kpi"><i>💶</i><small>Ventas (albaranes)</small><b>' + E(a.ventas) + '</b>' + dif(a.ventas, an.ventas, 'mes ant.') + dif(a.ventas, aa.ventas, 'hace 1 año') + '</div>' +
        '<div class="ind-kpi"><i>🔧</i><small>Mano de obra</small><b>' + E(a.mo) + '</b><em>' + H(a.horas) + ' · ' + E2(a.precioHora) + '/h</em>' + dif(a.mo, aa.mo, 'hace 1 año') + '</div>' +
        '<div class="ind-kpi"><i>🔩</i><small>Recambio y otros</small><b>' + E(a.recambio) + '</b><em>margen ' + P(a.margenPct) + ' ≈ ' + E(a.margenRec) + '</em>' + dif(a.recambio, aa.recambio, 'hace 1 año') + '</div></div>';
      h += '<div class="ind-cards">' +
        '<div class="ind-card"><small>Facturado (base)</small><b>' + E(a.baseFact) + '</b><small>' + a.facturas + ' facturas</small></div>' +
        '<div class="ind-card"><small>Albaranes</small><b>' + a.albaranes + '</b><small>ticket medio ' + E(a.albaranes ? a.ventas / a.albaranes : 0) + '</small></div>' +
        '<div class="ind-card"><small>Presupuestos</small><b>' + a.presupuestos + '</b><small>' + P(a.aceptacion) + ' pasan a albarán</small></div></div>';
      // Mano de obra frente al personal
      h += '<div class="asis-cab"><h3>Mano de obra frente al personal</h3></div><div class="lista"><div class="vbloque">';
      if (!p.costeTotal) h += '<small>Mete el coste de cada persona en ⚙️ Ajustes para ver esta parte.</small>';
      else {
        const cub = p.coberturaMO || 0;
        h += '<div class="eco-fila"><span>Coste de personal del mes</span><b>' + E2(p.costeTotal) + '</b></div>' +
          '<div class="eco-fila"><span>· Mecánicos</span><b>' + E2(p.costeMecanicos) + '</b></div><div class="eco-fila"><span>· Oficina y dirección</span><b>' + E2(p.costeOficina) + '</b></div>' +
          '<div class="eco-fila"><span>Coste de mecánicos por hora vendida</span><b>' + E2(p.costeHoraVendida) + '</b></div>' +
          '<div class="eco-fila"><span>Coste de todo el personal por hora vendida</span><b>' + E2(p.costeTotalHoraVendida) + '</b></div>' +
          '<div class="eco-fila"><span>Precio medio de venta de la hora</span><b>' + E2(a.precioHora) + '</b></div>' +
          '<div class="eco-cub"><small>La mano de obra cubre el <b>' + P(p.coberturaMO) + '</b> del coste de personal</small><div class="ind-rep-b"><i style="width:' + Math.min(100, cub) + '%;background:' + (cub >= 100 ? 'var(--verde)' : 'var(--ambar)') + '"></i></div></div>' +
          '<div class="eco-fila fuerte"><span>Mano de obra + margen de recambios − personal</span><b style="color:' + (p.contribucion >= 0 ? 'var(--verde)' : 'var(--rojo)') + '">' + E(p.contribucion) + '</b></div>' +
          '<small>Lo que queda para alquiler, suministros y demás gastos. El margen de recambios es aproximado (se calcula con las líneas que tienen coste en GemiCar).</small>' +
          (p.horasEquilibrio != null ? '<small>Para cubrir el personal con el margen de recambios de este mes hacen falta <b>' + p.horasEquilibrio + ' h</b> vendidas a ' + E2(a.precioHora) + ' (vendidas: ' + H(a.horas) + ').</small>' : '');
      }
      h += '</div></div>';
      // Año en curso
      const y = d.ytd, ya = d.ytdAnterior;
      h += '<div class="asis-cab"><h3>Año ' + y.anio + ' hasta ' + nomMes(d.mes) + '</h3></div><div class="ind-tabla"><table><tr><th></th><th>' + y.anio + '</th><th>' + (Number(y.anio) - 1) + '</th><th></th></tr>' +
        [['Ventas', 'ventas', E], ['Mano de obra', 'mo', E], ['Horas vendidas', 'horas', H], ['Margen de recambios ≈', 'margenRec', E]].map(([t, k, f]) => '<tr><td>' + t + '</td><td><b>' + f(y[k]) + '</b></td><td>' + f(ya[k]) + '</td><td>' + difC(y[k], ya[k]) + '</td></tr>').join('') + '</table></div>';
      if (a.coberturaCoste != null && a.coberturaCoste < 85) h += '<div class="lista"><div class="vbloque"><small>⚠️ Solo el ' + P(a.coberturaCoste) + ' de lo vendido en recambio tiene precio de coste en GemiCar: el margen de este mes puede no ser exacto.</small></div></div>';
      return h;
    }

    function pEvolucion() {
      const ms = st.d.meses.filter(m => m.ventas > 0);
      const ult = ms.slice(-25);
      let h = '<div class="asis-cab"><h3>Ventas por mes</h3></div><div class="lista"><div class="vbloque">' + barras(ult) + '</div></div>';
      h += '<div class="asis-cab"><h3>Margen de recambios</h3></div><div class="lista"><div class="vbloque">' + lineas(ult, 'margenPct', P, 'var(--verde)', 'Margen de recambios') + '</div></div>';
      h += '<div class="asis-cab"><h3>Horas de mano de obra vendidas</h3></div><div class="lista"><div class="vbloque">' + lineas(ult, 'horas', H, '#005898', 'Horas vendidas') + '</div></div>';
      h += '<div class="asis-cab"><h3>Precio medio de la hora</h3></div><div class="lista"><div class="vbloque">' + lineas(ult, 'precioHora', E2, 'var(--ambar)', 'Precio de la hora') + '</div></div>';
      h += '<div class="ind-tabla"><table><tr><th>Mes</th><th>Ventas</th><th>M.O.</th><th>Horas</th><th>€/h</th><th>Recambio</th><th>Margen</th><th>Facturado</th><th>Presup.</th><th>% alb.</th></tr>' +
        ms.slice().reverse().map(m => '<tr><td>' + nomMes(m.mes) + '</td><td><b>' + E(m.ventas) + '</b></td><td>' + E(m.mo) + '</td><td>' + H(m.horas) + '</td><td>' + E2(m.precioHora) + '</td><td>' + E(m.recambio) + '</td><td>' + P(m.margenPct) + '</td><td>' + E(m.baseFact) + '</td><td>' + m.presupuestos + '</td><td>' + P(m.aceptacion) + '</td></tr>').join('') + '</table></div>';
      return h;
    }

    function pClientes() {
      const c = st.d.clientes;
      let h = '<div class="ind-cards"><div class="ind-card"><small>Facturado 12 meses</small><b>' + E(c.total12) + '</b></div><div class="ind-card"><small>Clientes con factura</small><b>' + c.nClientes12 + '</b></div><div class="ind-card"><small>Los 10 primeros suponen</small><b>' + P(c.top10Pct) + '</b></div></div>';
      h += '<div class="asis-cab"><h3>Mejores clientes · últimos 12 meses</h3></div><div class="lista"><div class="vbloque">' + (c.doce.length ? barraH(c.doce, 'importe', E, c.doce[0].importe) : '<small>Sin datos</small>') + '</div></div>';
      h += '<div class="asis-cab"><h3>Mejores clientes · ' + nomMes(st.d.mes) + '</h3></div><div class="lista"><div class="vbloque">' + (c.mes.length ? barraH(c.mes, 'importe', E, c.mes[0].importe) : '<small>Sin facturas este mes</small>') + '</div></div>';
      return h;
    }
    function pProveedores() {
      const p = st.d.proveedores;
      const tot = p.mes.reduce((s, x) => s + x.importe, 0);
      let h = '<div class="ind-cards"><div class="ind-card"><small>Compras y gastos ' + nomMes(st.d.mes) + '</small><b>' + E(st.d.actual.compras) + '</b><small>facturas de proveedor (base)</small></div></div>';
      h += '<div class="asis-cab"><h3>' + nomMes(st.d.mes) + '</h3></div><div class="lista"><div class="vbloque">' + (p.mes.length ? barraH(p.mes, 'importe', E, p.mes[0].importe) : '<small>Sin compras</small>') + '</div></div>';
      h += '<div class="asis-cab"><h3>Últimos 12 meses</h3></div><div class="lista"><div class="vbloque">' + (p.doce.length ? barraH(p.doce, 'importe', E, p.doce[0].importe) : '<small>Sin compras</small>') + '</div></div>';
      h += '<div class="ay-pie">Incluye todo lo que entra en GemiCar como factura de proveedor: recambios, neumáticos, alquiler, asesoría, renting… ' + (tot ? '' : '') + '</div>';
      return h;
    }
    function pPersonal() {
      const p = st.d.personal;
      if (!p.lista.length) return '<div class="vacio"><b>👥</b>Todavía no hay personal.<br>Añade a cada persona con su coste mensual en ⚙️ Ajustes.</div>';
      let h = '<div class="ind-cards"><div class="ind-card"><small>Mecánicos</small><b>' + E(p.costeMecanicos) + '</b></div><div class="ind-card"><small>Oficina y dirección</small><b>' + E(p.costeOficina) + '</b></div><div class="ind-card"><small>Total mes</small><b>' + E(p.costeTotal) + '</b><small>' + E(p.costeTotal * 12) + ' al año</small></div></div>';
      h += '<div class="ind-tabla"><table><tr><th>Persona</th><th>Tipo</th><th>Coste/mes</th><th>Fichado en OT</th><th>€/h fichada</th></tr>' +
        p.lista.map(x => '<tr' + (x.cuenta ? '' : ' style="opacity:.5"') + '><td><b>' + esc(x.nombre) + '</b>' + (x.cuenta ? '' : ' <small>(no cuenta este mes)</small>') + '</td><td>' + TIPOS[x.tipo] + '</td><td>' + E2(x.coste) + '</td><td>' + (x.fichadas == null ? '<small>sin usuario</small>' : H(x.fichadas)) + '</td><td>' + E2(x.costeHoraFichada) + '</td></tr>').join('') + '</table></div>';
      h += '<div class="lista"><div class="vbloque"><div class="eco-fila"><span>Horas vendidas en ' + nomMes(st.d.mes) + '</span><b>' + H(st.d.actual.horas) + '</b></div><div class="eco-fila"><span>Coste de mecánicos por hora vendida</span><b>' + E2(p.costeHoraVendida) + '</b></div><div class="eco-fila"><span>Coste de todo el personal por hora vendida</span><b>' + E2(p.costeTotalHoraVendida) + '</b></div></div></div>';
      h += '<div class="ay-pie">El € por hora fichada sale de lo que cada mecánico ficha en las OT con la app ese mes. Si una persona no tiene usuario asociado, elígelo en ⚙️ Ajustes.</div>';
      return h;
    }
    function tramos(t) {
      const max = Math.max(1, ...Object.values(t));
      return '<div class="ind-rank">' + Object.entries(t).map(([k, v], i) => '<div class="ind-rank-f eco-rank"><span>' + k + '</span><div class="ind-rank-b"><i style="width:' + v / max * 100 + '%;background:' + ['var(--verde)', 'var(--azul)', 'var(--ambar)', '#e8833a', 'var(--rojo)'][i] + '"></i></div><b>' + E(v) + '</b></div>').join('') + '</div>';
    }
    function pCobros() {
      const c = st.d.cobros, p = st.d.pagos;
      let h = c.fiable ? '' : '<div class="eco-aviso">⚠️ <b>GemiCar no está al día</b>: hay cobros y pagos que ya están hechos pero no se han marcado. Estas cifras son orientativas y no entran en ningún indicador. Cuando lo pongas al día, márcalo en ⚙️ Ajustes.</div>';
      h += '<div class="ind-cards"><div class="ind-card"><small>Pendiente de cobro</small><b>' + E(c.total) + '</b><small>' + c.n + ' recibos</small></div><div class="ind-card"><small>Pendiente de pago</small><b>' + E(p.total) + '</b><small>' + p.n + ' pagos</small></div></div>';
      h += '<div class="asis-cab"><h3>Cobros pendientes por antigüedad</h3></div><div class="lista"><div class="vbloque">' + tramos(c.tramos) + '</div></div>';
      h += '<div class="ind-tabla"><table><tr><th>Cliente</th><th>Factura</th><th>Vence</th><th>Días</th><th>Importe</th></tr>' + c.lista.slice(0, 60).map(r => '<tr><td>' + esc(r.cliente || r.cod) + '</td><td>' + esc(r.factura) + '</td><td>' + esc(String(r.vence || '').split('-').reverse().join('/')) + '</td><td>' + (r.dias > 0 ? r.dias : '—') + '</td><td><b>' + E2(r.importe) + '</b></td></tr>').join('') + '</table></div>';
      h += '<div class="asis-cab"><h3>Pagos pendientes a proveedores</h3></div><div class="lista"><div class="vbloque">' + tramos(p.tramos) + '</div></div>';
      h += '<div class="ind-tabla"><table><tr><th>Proveedor</th><th>Factura</th><th>Vence</th><th>Importe</th></tr>' + p.lista.slice(0, 60).map(r => '<tr><td>' + esc(r.proveedor) + '</td><td>' + esc(r.factura) + '</td><td>' + esc(String(r.vence || '').split('-').reverse().join('/')) + '</td><td><b>' + E2(r.importe) + '</b></td></tr>').join('') + '</table></div>';
      return h;
    }
    const fD = f => String(f || '').split('-').reverse().join('/');
    const periodoTxt = () => st.a.periodo === '12m' ? 'de ' + nomMes(st.a.desde) + ' a ' + nomMes(st.a.mes) : nomMes(st.a.mes);
    const sinAnalisis = '<div class="vacio"><b>📊</b>Todavía no han llegado las líneas de albarán y de presupuesto de GemiCar.<br>Se envían desde OFICINA2 con la economía, de lunes a viernes a las 16:35.</div>';
    const colorPct = (v, ok, mal) => v == null ? '' : ' style="color:' + (v >= ok ? 'var(--verde)' : v < mal ? 'var(--rojo)' : 'var(--ambar)') + '"';
    function pRentab() {
      const a = st.a; if (!a.hayDatos) return sinAnalisis;
      const r = a.rentabilidad;
      let h = '<div class="ind-kpis eco-kpis">' +
        '<div class="ind-kpi"><i>🧾</i><small>OT con albarán · ' + periodoTxt() + '</small><b>' + r.ots.toLocaleString('es-ES') + '</b><em>ticket medio ' + E(r.ticket) + '</em></div>' +
        '<div class="ind-kpi"><i>🔧</i><small>Mano de obra</small><b>' + E(r.mo) + '</b><em>' + H(r.horas) + ' · ' + E2(r.precioHora) + '/h</em></div>' +
        '<div class="ind-kpi"><i>💶</i><small>M.O. + margen de recambio</small><b>' + E(r.contribucion) + '</b><em>' + P(r.contribucionPct) + ' de lo vendido · margen recambio ' + P(r.margenRecPct) + '</em></div></div>';
      if (r.peores.length) h += '<div class="asis-cab"><h3>OT que menos dejan</h3></div><div class="ind-tabla"><table><tr><th>OT</th><th>Fecha</th><th>Coche</th><th>Cliente</th><th>Venta</th><th>€/h</th><th>Margen rec.</th><th>Deja</th></tr>' +
        r.peores.map(o => '<tr><td><b>' + esc(o.ot) + '</b></td><td>' + fD(o.fecha) + '</td><td>' + esc(o.matricula) + ' <small>' + esc(o.marca) + '</small></td><td>' + esc(o.cliente) + '</td><td>' + E(o.venta) + '</td><td>' + E2(o.precioHora) + '</td><td' + colorPct(o.margenRecPct, 35, 15) + '>' + P(o.margenRecPct) + '</td><td' + colorPct(o.contribucionPct, 50, 25) + '><b>' + E(o.contribucion) + '</b> <small>' + P(o.contribucionPct) + '</small></td></tr>').join('') + '</table></div>';
      if (r.bajoCoste.n) h += '<div class="asis-cab"><h3>Recambio vendido por debajo del coste</h3></div><div class="lista"><div class="vbloque"><small>' + r.bajoCoste.n + ' líneas · ' + E(r.bajoCoste.perdida) + ' por debajo del coste. Revisa el PVP de la ficha del artículo en GemiCar.</small></div></div>' +
        '<div class="ind-tabla"><table><tr><th>Fecha</th><th>OT</th><th>Artículo</th><th>Uds</th><th>Venta</th><th>Coste</th><th>Pierde</th></tr>' +
        r.bajoCoste.lista.map(x => '<tr><td>' + fD(x.fecha) + '</td><td>' + esc(x.ot) + '</td><td>' + esc(x.desc) + ' <small>' + esc(x.codigo) + '</small></td><td>' + x.uds.toLocaleString('es-ES') + '</td><td>' + E2(x.venta) + '</td><td>' + E2(x.coste) + '</td><td style="color:var(--rojo)"><b>' + E2(x.perdida) + '</b></td></tr>').join('') + '</table></div>';
      const ORD = { venta: ['Más venta', (x, y) => y.venta - x.venta], contrib: ['Lo que menos deja', (x, y) => x.contribucionPct - y.contribucionPct], hora: ['€/hora más bajo', (x, y) => (x.precioHora == null ? 1e9 : x.precioHora) - (y.precioHora == null ? 1e9 : y.precioHora)], dto: ['Más descuento en M.O.', (x, y) => y.dtoMO - x.dtoMO], fecha: ['Más recientes', (x, y) => y.fecha.localeCompare(x.fecha)] };
      const filas = r.lista.slice().sort(ORD[st.orden][1]);
      const ver = st.verTodas ? filas : filas.slice(0, 40);
      h += '<div class="asis-cab"><h3>Todas las OT</h3><select data-orden="1">' + Object.entries(ORD).map(([k, [t]]) => '<option value="' + k + '"' + (k === st.orden ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></div>' +
        '<div class="ind-tabla"><table><tr><th>OT</th><th>Fecha</th><th>Coche</th><th>Cliente</th><th>Venta</th><th>M.O.</th><th>€/h</th><th>Recambio</th><th>Margen rec.</th><th>Dto. M.O.</th><th>Deja</th></tr>' +
        ver.map(o => '<tr><td><b>' + esc(o.ot) + '</b></td><td>' + fD(o.fecha) + '</td><td>' + esc(o.matricula) + ' <small>' + esc(o.marca) + '</small></td><td>' + esc(o.cliente) + '</td><td>' + E(o.venta) + '</td><td>' + E(o.mo) + ' <small>' + H(o.horas) + '</small></td><td>' + E2(o.precioHora) + '</td><td>' + E(o.rec) + (o.sinCoste ? ' <small title="Líneas sin precio de coste en GemiCar">⚠️' + o.sinCoste + '</small>' : '') + '</td><td' + colorPct(o.margenRecPct, 35, 15) + '>' + P(o.margenRecPct) + '</td><td>' + (o.dtoMO ? E(o.dtoMO) : '—') + '</td><td' + colorPct(o.contribucionPct, 50, 25) + '><b>' + E(o.contribucion) + '</b></td></tr>').join('') + '</table></div>' +
        (filas.length > 40 ? '<button class="bt sec" data-todas="1" style="width:100%">' + (st.verTodas ? 'Ver menos' : 'Ver las ' + filas.length + (r.ots > filas.length ? ' de más venta' : '') ) + '</button>' : '');
      h += '<div class="ay-pie">«Deja» = mano de obra + (recambio − coste). Sin descontar el personal ni los gastos del taller. El margen de recambio solo cuenta las líneas con precio de coste en GemiCar' + (r.lineasSinCoste ? ' (' + r.lineasSinCoste + ' líneas sin coste, marcadas con ⚠️)' : '') + '.</div>';
      return h;
    }
    function pDtos() {
      const a = st.a; if (!a.hayDatos) return sinAnalisis;
      const d = a.descuentos;
      let h = '<div class="ind-kpis eco-kpis">' +
        '<div class="ind-kpi"><i>🔧</i><small>Precio real de la hora · ' + periodoTxt() + '</small><b>' + E2(d.precioHora) + '</b><em>' + H(d.horas) + ' vendidas' + (d.tarifa ? ' · tarifa ' + E2(d.tarifa) : '') + '</em></div>' +
        '<div class="ind-kpi"><i>✂️</i><small>Descuento por encima del ' + d.politica + ' %</small><b style="color:' + (d.exceso ? 'var(--rojo)' : 'inherit') + '">' + E(d.exceso) + '</b><em>' + d.lineas + ' líneas de mano de obra</em></div>' +
        '<div class="ind-kpi"><i>🎁</i><small>M.O. regalada (100 %)</small><b>' + E(d.regalado) + '</b><em>' + H(d.horasRegaladas) + ' · montajes, pre-ITV, garantías…</em></div></div>';
      h += '<div class="lista"><div class="vbloque"><small>Todo lo descontado en mano de obra: <b>' + E(d.descontado) + '</b>. Aquí se cuenta como «por encima» solo lo que pasa del ' + d.politica + ' % (una hora de ' + E2(d.tarifa || 56.5) + ' al 30 % suma ' + E2((d.tarifa || 56.5) * 0.2) + '). El 100 % va aparte.</small></div></div>';
      if (d.tramos.length) {
        const max = Math.max(...d.tramos.map(x => x.exceso), 1);
        h += '<div class="asis-cab"><h3>Por porcentaje de descuento</h3></div><div class="lista"><div class="vbloque"><div class="ind-rank">' + d.tramos.map(x => '<div class="ind-rank-f eco-rank"><span>' + esc(x.tramo) + ' <small>' + x.lineas + ' lín. · ' + H(x.horas) + '</small></span><div class="ind-rank-b"><i style="width:' + x.exceso / max * 100 + '%;background:var(--ambar)"></i></div><b>' + E(x.exceso) + '</b></div>').join('') + '</div></div></div>';
      }
      if (d.clientes.length) {
        const max = d.clientes[0].exceso || 1;
        h += '<div class="asis-cab"><h3>Clientes con más descuento</h3></div><div class="lista"><div class="vbloque"><div class="ind-rank">' + d.clientes.map(c => '<div class="ind-rank-f eco-rank"><span title="' + esc(c.nombre) + '">' + esc(c.nombre) + ' <small>' + c.lineas + ' lín. · casi siempre ' + c.dto.toLocaleString('es-ES') + ' %</small></span><div class="ind-rank-b"><i style="width:' + c.exceso / max * 100 + '%;background:var(--azul)"></i></div><b>' + E(c.exceso) + '</b></div>').join('') + '</div></div></div>';
      }
      if (d.lista.length) h += '<div class="asis-cab"><h3>Líneas con más del ' + d.politica + ' %</h3></div><div class="ind-tabla"><table><tr><th>Fecha</th><th>OT</th><th>Coche</th><th>Cliente</th><th>Trabajo</th><th>Horas</th><th>Dto.</th><th>Por encima</th></tr>' +
        d.lista.map(x => '<tr><td>' + fD(x.fecha) + '</td><td>' + esc(x.ot) + '</td><td>' + esc(x.matricula) + ' <small>' + esc(x.marca) + '</small></td><td>' + esc(x.cliente) + '</td><td>' + esc(x.desc) + '</td><td>' + H(x.horas) + '</td><td><b>' + x.dto.toLocaleString('es-ES') + ' %</b></td><td>' + E2(x.exceso) + '</td></tr>').join('') + '</table></div>';
      else h += '<div class="vacio"><b>👍</b>Ningún descuento de mano de obra por encima del ' + d.politica + ' % en este periodo.</div>';
      return h;
    }
    // Mano de obra por familia (catálogo de trabajos): sustituye al reparto por códigos MO00x
    function pFamilias() {
      const a = st.a; if (!a.hayDatos) return sinAnalisis;
      const f = a.familias; if (!f || !f.lineas) return '<div class="vacio"><b>🔧</b>No hay líneas de mano de obra en este periodo.</div>';
      const max = Math.max(1, ...f.lista.map(x => x.base));
      let h = '<div class="ind-kpis eco-kpis"><div class="ind-kpi"><i>🔧</i><small>Mano de obra · ' + periodoTxt() + '</small><b>' + E(f.base) + '</b><em>' + f.lineas.toLocaleString('es-ES') + ' líneas</em></div>' +
        '<div class="ind-kpi"><i>🗂️</i><small>Clasificadas por la descripción</small><b>' + f.reclasificadas.toLocaleString('es-ES') + '</b><em>líneas con el código antiguo (MO00, MC…)</em></div></div>';
      h += '<div class="asis-cab"><h3>Por familia</h3></div><div class="lista"><div class="vbloque"><div class="ind-rank">' + f.lista.map(x => '<div class="ind-rank-f eco-rank"><span>' + esc(x.icono + ' ' + x.nombre) + ' <small>' + H(x.horas) + ' · ' + E2(x.precioHora) + '/h · ' + P(x.pct) + '</small></span><div class="ind-rank-b"><i style="width:' + x.base / max * 100 + '%;background:' + (x.id ? 'var(--azul)' : 'var(--ambar)') + '"></i></div><b>' + E(x.base) + '</b></div>').join('') + '</div></div></div>';
      h += '<div class="ind-tabla"><table><tr><th>Familia</th><th>Código MO</th><th>Líneas</th><th>Horas</th><th>Venta</th><th>€/h</th><th>Dto. medio</th><th>Peso</th></tr>' +
        f.lista.map(x => '<tr><td><b>' + esc(x.icono + ' ' + x.nombre) + '</b></td><td>' + esc(x.codigoMO || '—') + '</td><td>' + x.lineas + '</td><td>' + H(x.horas) + '</td><td>' + E(x.base) + '</td><td>' + E2(x.precioHora) + '</td><td>' + P(x.dtoPct) + '</td><td>' + P(x.pct) + '</td></tr>').join('') + '</table></div>';
      const ids = f.lista.map(x => x.id);
      if (f.meses.length > 1) h += '<div class="asis-cab"><h3>Mes a mes (12 meses)</h3></div><div class="ind-tabla"><table><tr><th>Mes</th>' + f.lista.map(x => '<th>' + esc(x.icono) + ' <small>' + esc(x.nombre) + '</small></th>').join('') + '</tr>' +
        f.meses.map(m => '<tr><td>' + nomMes(m.mes) + '</td>' + ids.map(id => { const v = m.fam[id]; return '<td>' + (v ? E(v.base) + ' <small>' + H(v.horas) + '</small>' : '—') + '</td>'; }).join('') + '</tr>').join('') + '</table></div>';
      if (f.sinFamilia.length) h += '<div class="asis-cab"><h3>Sin familia: añade sus palabras en Catálogo → Familias</h3></div><div class="ind-tabla"><table><tr><th>Descripción</th><th>Líneas</th><th>Venta</th></tr>' +
        f.sinFamilia.map(z => '<tr><td>' + esc(z.desc) + '</td><td>' + z.lineas + '</td><td>' + E(z.base) + '</td></tr>').join('') + '</table></div>';
      h += '<div class="ay-pie">Cada línea de mano de obra de los albaranes de GemiCar va a la familia de su código (MO001 Mecánica, MO003 Diagnosis…). Las del código genérico antiguo se reparten por la descripción con las palabras de cada familia (Catálogo → Familias). Mientras convivan, la cifra total es la de lo facturado en GemiCar.</div>';
      return h;
    }
    function pPerdidos() {
      const a = st.a; if (!a.hayPresupuestos) return sinAnalisis;
      const p = a.presupuestos;
      let h = '<div class="ind-kpis eco-kpis">' +
        '<div class="ind-kpi"><i>📋</i><small>Presupuestos · ' + periodoTxt() + '</small><b>' + p.n.toLocaleString('es-ES') + '</b><em>' + P(p.aceptacion) + ' acaban en trabajo' + (p.pendientes ? ' · ' + p.pendientes + ' aún pendientes' : '') + '</em></div>' +
        '<div class="ind-kpi"><i>❌</i><small>Perdidos</small><b style="color:var(--rojo)">' + E(p.basePerdida) + '</b><em>' + p.perdidos + ' presupuestos</em></div>' +
        '<div class="ind-kpi"><i>🧩</i><small>Líneas aceptadas que no se hicieron</small><b>' + E(p.parciales.base) + '</b><em>' + p.parciales.lineas + ' líneas · se pueden recordar</em></div></div>';
      h += '<div class="asis-cab"><h3>Por importe</h3></div><div class="ind-tabla"><table><tr><th>Importe</th><th>Presupuestos</th><th>Aceptación</th><th>Perdidos</th><th>Importe perdido</th></tr>' +
        p.tramos.filter(x => x.n).map(x => '<tr><td>' + x.tramo + '</td><td>' + x.n + '</td><td' + colorPct(x.aceptacion, 88, 75) + '><b>' + P(x.aceptacion) + '</b></td><td>' + x.perdidos + '</td><td>' + E(x.basePerdida) + '</td></tr>').join('') + '</table></div>';
      if (p.marcas.length) h += '<div class="asis-cab"><h3>Por marca</h3></div><div class="ind-tabla"><table><tr><th>Marca</th><th>Presupuestos</th><th>Aceptación</th><th>Perdido</th></tr>' +
        p.marcas.map(m => '<tr><td>' + esc(m.marca) + '</td><td>' + m.n + '</td><td' + colorPct(m.aceptacion, 88, 75) + '>' + P(m.aceptacion) + '</td><td>' + E(m.basePerdida) + '</td></tr>').join('') + '</table></div>';
      if (p.lista.length) h += '<div class="asis-cab"><h3>Presupuestos perdidos</h3></div><div class="ind-tabla"><table><tr><th>Fecha</th><th>PRE</th><th>Coche</th><th>Cliente</th><th>Trabajos principales</th><th>Situación de la OT</th><th>Importe</th></tr>' +
        p.lista.map(x => '<tr><td>' + fD(x.fecha) + '</td><td>' + esc(x.num) + (x.ot ? ' <small>OT ' + esc(x.ot) + '</small>' : '') + '</td><td>' + esc(x.matricula) + ' <small>' + esc(x.vehiculo) + '</small></td><td>' + esc(x.cliente) + '</td><td><small>' + x.trabajos.map(esc).join('<br>') + '</small></td><td><small>' + esc(x.situacion) + '</small></td><td><b>' + E(x.base) + '</b></td></tr>').join('') + '</table></div>';
      if (p.parciales.lineas) {
        const max = p.parciales.cats[0].base || 1;
        h += '<div class="asis-cab"><h3>Aceptados a medias: lo que no se hizo</h3></div><div class="lista"><div class="vbloque"><div class="ind-rank">' + p.parciales.cats.map(c => '<div class="ind-rank-f eco-rank"><span>' + esc(c.cat) + ' <small>' + c.lineas + ' lín.</small></span><div class="ind-rank-b"><i style="width:' + c.base / max * 100 + '%;background:var(--azul)"></i></div><b>' + E(c.base) + '</b></div>').join('') + '</div></div></div>' +
          '<div class="ind-tabla"><table><tr><th>Fecha</th><th>PRE</th><th>Coche</th><th>Cliente</th><th>Línea no hecha</th><th>Importe</th></tr>' +
          p.parciales.lista.slice(0, st.verTodas ? 100 : 30).map(x => '<tr><td>' + fD(x.fecha) + '</td><td>' + esc(x.num) + '</td><td>' + esc(x.matricula) + ' <small>' + esc(x.vehiculo) + '</small></td><td>' + esc(x.cliente) + '</td><td>' + esc(x.desc) + ' <small>' + esc(x.cat) + '</small></td><td>' + E(x.base) + '</td></tr>').join('') + '</table></div>' +
          (p.parciales.lista.length > 30 ? '<button class="bt sec" data-todas="1" style="width:100%">' + (st.verTodas ? 'Ver menos' : 'Ver más') + '</button>' : '');
      }
      h += '<div class="ay-pie">Aceptado = el presupuesto o su OT tiene albarán (el «Aceptado» de GemiCar no se marca siempre). Los de menos de ' + p.diasPendiente + ' días o con la OT abierta cuentan como pendientes, no como perdidos. Una línea cuenta como hecha si pasó al albarán o si el mismo artículo aparece en un albarán de la OT.</div>';
      return h;
    }
    function pAjustes() {
      const a = st.aj, e = st.edit || {};
      const usOpts = sel => '<option value="">— Sin usuario —</option>' + a.usuarios.map(u => '<option value="' + u.id + '"' + (Number(sel) === u.id ? ' selected' : '') + '>' + esc(u.nombre) + '</option>').join('');
      let h = '<div class="asis-cab"><h3>Coste de personal</h3></div><div class="lista">' +
        (a.personal.length ? a.personal.map(p => '<div class="vbloque eco-pers"><div><b>' + esc(p.nombre) + '</b><small>' + TIPOS[p.tipo] + ' · ' + E2(p.coste) + '/mes' + (p.hasta ? ' · hasta ' + nomMes(p.hasta) : '') + (p.desde && p.desde !== '2000-01' ? ' · desde ' + nomMes(p.desde) : '') + '</small></div><div class="bi-bts"><button class="bt sec" data-pe="' + p.id + '">✏️</button><button class="bt sec" data-pq="' + p.id + '">🗑</button></div></div>').join('') : '<div class="vbloque"><small>Sin personal todavía.</small></div>') + '</div>';
      h += '<div class="pa-form eco-form"><label>' + (e.id ? 'Cambiar' : 'Añadir persona') + '</label>' +
        '<input type="text" id="ecN" placeholder="Nombre" maxlength="80" value="' + esc(e.nombre || '') + '">' +
        '<div class="eco-dos"><select id="ecT">' + Object.entries(TIPOS).map(([k, t]) => '<option value="' + k + '"' + ((e.tipo || 'mecanico') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
        '<input type="number" id="ecC" step="0.01" min="0" placeholder="Coste total empresa al mes (€)" value="' + (e.coste != null ? e.coste : '') + '"></div>' +
        '<small style="color:var(--mut)">Coste total empresa: nómina + Seguridad Social de la empresa (o cuota de autónomo). Con pagas extra prorrateadas.</small>' +
        '<label>Usuario de la app (para cruzar con sus fichajes)</label><select id="ecU">' + usOpts(e.user_id) + '</select>' +
        '<div class="eco-dos"><div><label>Desde (opcional)</label><input type="month" id="ecD" value="' + (e.desde && e.desde !== '2000-01' ? e.desde : '') + '"></div><div><label>Hasta (si ya no está)</label><input type="month" id="ecH" value="' + (e.hasta || '') + '"></div></div>' +
        '<div class="ind-bts">' + (e.id ? '<button class="bt sec" data-pcancel="1">Cancelar</button>' : '') + '<button class="bt pri" data-pguardar="1">' + (e.id ? 'Guardar' : 'Añadir') + '</button></div></div>';
      h += '<div class="asis-cab"><h3>Quién ve Economía</h3></div><div class="lista"><div class="vbloque">' +
        a.usuarios.filter(u => u.puede).map(u => '<label class="pa-chk"><input type="checkbox" data-acc="' + u.id + '"' + (u.acceso ? ' checked' : '') + '> ' + esc(u.nombre) + '</label>').join('') +
        '<small style="color:var(--mut)">Solo salen las personas con rol de administración. Nadie más la ve.</small></div></div>';
      h += '<div class="asis-cab"><h3>Cobros y pagos</h3></div><div class="lista"><div class="vbloque"><label class="pa-chk"><input type="checkbox" id="ecF"' + (a.cobrosFiables ? ' checked' : '') + '> GemiCar ya está al día con los cobros y pagos</label><small style="color:var(--mut)">Mientras no lo marques, salen con aviso y no entran en ningún indicador.</small></div></div>';
      return h;
    }

    function pintar() {
      let h = cabecera();
      if (ANALISIS.includes(st.vista)) h += ({ rentab: pRentab, dtos: pDtos, familias: pFamilias, perdidos: pPerdidos })[st.vista]();
      else if (st.vista !== 'ajustes' && st.d && !st.d.hayDatos) h += '<div class="vacio"><b>💶</b>Todavía no han llegado los datos de GemiCar.<br>Se envían desde OFICINA2 de lunes a viernes a las 16:35.</div>';
      else h += ({ resumen: pResumen, evolucion: pEvolucion, clientes: pClientes, proveedores: pProveedores, personal: pPersonal, cobros: pCobros, ajustes: pAjustes })[st.vista]();
      if (ANALISIS.includes(st.vista) && st.a && st.a.actualizado) h += '<div class="ay-pie">Datos de GemiCar del ' + new Date(st.a.actualizado).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '. Solo lo ves tú.</div>';
      else if (st.vista !== 'ajustes' && st.d && st.d.actualizado) h += '<div class="ay-pie">Datos de GemiCar del ' + new Date(st.d.actualizado).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '. Solo lo ves tú.</div>';
      el.innerHTML = h;
    }

    const onClick = async e => {
      const t = e.target.closest('[data-v],[data-pe],[data-pq],[data-pguardar],[data-pcancel],[data-per],[data-todas]'); if (!t) return;
      if (t.dataset.v) { st.vista = t.dataset.v; st.edit = null; st.verTodas = false; return cargar(); }
      if (t.dataset.per) { st.periodo = t.dataset.per; return cargar(); }
      if (t.dataset.todas) { st.verTodas = !st.verTodas; return pintar(); }
      if (t.dataset.pe) { st.edit = st.aj.personal.find(p => p.id === Number(t.dataset.pe)); pintar(); el.querySelector('#ecN').focus(); return; }
      if (t.dataset.pcancel) { st.edit = null; return pintar(); }
      if (t.dataset.pq) { const p = st.aj.personal.find(x => x.id === Number(t.dataset.pq)); if (!confirm('¿Quitar a ' + p.nombre + '? Si ya no trabaja aquí es mejor poner «Hasta» para que los meses anteriores sigan contando.')) return; const r = await api('DELETE', '/api/economia/personal/' + p.id); toast(r.ok ? 'Quitado' : r.error || 'No se pudo'); return cargar(); }
      if (t.dataset.pguardar) {
        const b = { id: st.edit && st.edit.id, nombre: el.querySelector('#ecN').value, tipo: el.querySelector('#ecT').value, coste: el.querySelector('#ecC').value.replace(',', '.'), user_id: el.querySelector('#ecU').value, desde: el.querySelector('#ecD').value, hasta: el.querySelector('#ecH').value };
        const r = await api('POST', '/api/economia/personal', b);
        if (!r.ok) return toast(r.error || 'No se pudo');
        toast('Guardado'); st.edit = null; return cargar();
      }
    };
    const onChange = async e => {
      const t = e.target;
      if (t.dataset.mes) { st.mes = t.value; return cargar(); }
      if (t.dataset.orden) { st.orden = t.value; return pintar(); }
      if (t.dataset.acc) {
        const ids = [...el.querySelectorAll('[data-acc]')].filter(x => x.checked).map(x => Number(x.dataset.acc));
        const r = await api('POST', '/api/economia/config', { usuarios: ids });
        if (!r.ok) { toast(r.error || 'No se pudo'); return cargar(); }
        return toast('Acceso guardado');
      }
      if (t.id === 'ecF') { const r = await api('POST', '/api/economia/config', { cobrosFiables: t.checked }); toast(r.ok ? 'Guardado' : r.error || 'No se pudo'); }
    };
    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    await cargar().catch(() => toast('No se pudo cargar la economía'));
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); } };
  }
};
