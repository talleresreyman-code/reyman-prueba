// Economía del taller (solo dirección): resumen del mes, evolución, clientes, proveedores, personal y cobros/pagos.
// Datos de GemiCar (economia_*.csv desde OFICINA2) + coste de personal que se mete en Ajustes.
const VISTAS = [['resumen', 'Resumen'], ['evolucion', 'Evolución'], ['clientes', 'Clientes'], ['proveedores', 'Proveedores'], ['personal', 'Personal'], ['cobros', 'Cobros y pagos']];
const TIPOS = { mecanico: '🔧 Mecánico', oficina: '🗂️ Oficina', otro: '• Otro' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { vista: 'resumen', mes: '', d: null, aj: null, edit: null };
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
        else { const r = await api('GET', '/api/economia' + (st.mes ? '?mes=' + st.mes : '')); if (!r.ok) return fallo(r); st.d = r; st.mes = r.mes; }
        pintar();
      } finally { el.classList.remove('cargando'); }
    }
    const fallo = r => { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; };

    function cabecera() {
      let h = '<div class="seg ind-seg">' + VISTAS.map(([k, t]) => '<button data-v="' + k + '" class="' + (st.vista === k ? 'on' : '') + '">' + t + '</button>').join('') + '<button data-v="ajustes" class="' + (st.vista === 'ajustes' ? 'on' : '') + '">⚙️</button></div>';
      if (st.vista !== 'ajustes' && st.vista !== 'evolucion' && st.vista !== 'cobros' && st.d) {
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
      if (st.vista !== 'ajustes' && st.d && !st.d.hayDatos) h += '<div class="vacio"><b>💶</b>Todavía no han llegado los datos de GemiCar.<br>Se envían desde OFICINA2 de lunes a viernes a las 16:35.</div>';
      else h += ({ resumen: pResumen, evolucion: pEvolucion, clientes: pClientes, proveedores: pProveedores, personal: pPersonal, cobros: pCobros, ajustes: pAjustes })[st.vista]();
      if (st.vista !== 'ajustes' && st.d && st.d.actualizado) h += '<div class="ay-pie">Datos de GemiCar del ' + new Date(st.d.actualizado).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '. Solo lo ves tú.</div>';
      el.innerHTML = h;
    }

    const onClick = async e => {
      const t = e.target.closest('[data-v],[data-pe],[data-pq],[data-pguardar],[data-pcancel]'); if (!t) return;
      if (t.dataset.v) { st.vista = t.dataset.v; st.edit = null; return cargar(); }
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
