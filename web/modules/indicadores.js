// Módulo Indicadores de taller (solo administración y oficina): resumen del mes, por mecánico, evolución,
// OT con desvío, facturación de mano de obra y ajustes (objetivo, mecánicos, ausencias, datos del mes, informe).
const VISTAS = [['resumen', 'Resumen'], ['mecanicos', 'Por mecánico'], ['evolucion', 'Evolución'], ['desvios', 'OT con desvío'], ['facturacion', 'Facturación']];
const TIPOS_AUS = { vacaciones: '🏖️ Vacaciones', baja: '🤒 Baja', permiso: '📝 Permiso', otro: '• Otro' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const st = { vista: 'resumen', modo: 'mes', mes: hoy.slice(0, 7), semana: hoy, desde: hoy.slice(0, 8) + '01', hasta: hoy, usuario: '', tipo: '', d: null, evo: null, aus: null };
    if (ctx.subruta === 'ajustes') st.vista = 'ajustes';

    const H = v => (Number(v) || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h';
    const P = v => v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
    const E = v => (Number(v) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    const col = v => { const c = st.d.config; return v == null ? 'var(--mut)' : v >= c.objetivo ? 'var(--verde)' : v >= c.ambar ? 'var(--ambar)' : 'var(--rojo)'; };
    const flecha = (a, b) => a == null || b == null ? '' : '<small class="ind-dif" style="color:' + (a >= b ? 'var(--verde)' : 'var(--rojo)') + '">' + (a >= b ? '▲ ' : '▼ ') + Math.abs(Math.round((a - b) * 10) / 10).toLocaleString('es-ES') + ' pts</small>';
    const qs = () => {
      const p = new URLSearchParams();
      if (st.modo === 'mes') p.set('mes', st.mes); else if (st.modo === 'semana') p.set('semana', st.semana); else { p.set('desde', st.desde); p.set('hasta', st.hasta); }
      if (st.usuario) p.set('usuario', st.usuario); if (st.tipo) p.set('tipo', st.tipo);
      return p.toString();
    };

    async function cargar() {
      el.classList.add('cargando');
      try {
        if (st.vista === 'evolucion') { const r = await api('GET', '/api/indicadores/evolucion'); if (!r.ok) return fallo(r); st.evo = r; if (!st.d) { const d = await api('GET', '/api/indicadores?' + qs()); if (d.ok) st.d = d; } }
        else if (st.vista === 'ajustes') { const [d, a] = await Promise.all([api('GET', '/api/indicadores?' + qs()), api('GET', '/api/indicadores/ausencias')]); if (!d.ok) return fallo(d); st.d = d; st.aus = a.ok ? a.ausencias : []; }
        else { const r = await api('GET', '/api/indicadores?' + qs()); if (!r.ok) return fallo(r); st.d = r; }
        pintar();
      } finally { el.classList.remove('cargando'); }
    }
    const fallo = r => { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; };

    function filtros() {
      const d = st.d;
      let h = '<div class="seg ind-seg">' + VISTAS.map(([k, t]) => '<button data-v="' + k + '" class="' + (st.vista === k ? 'on' : '') + '">' + t + '</button>').join('') + (d && d.puedeConfig ? '<button data-v="ajustes" class="' + (st.vista === 'ajustes' ? 'on' : '') + '">⚙️</button>' : '') + '</div>';
      if (st.vista === 'evolucion' || st.vista === 'ajustes') return h;
      h += '<div class="ind-fil"><select data-modo="1"><option value="mes"' + (st.modo === 'mes' ? ' selected' : '') + '>Mes</option><option value="semana"' + (st.modo === 'semana' ? ' selected' : '') + '>Semana</option><option value="rango"' + (st.modo === 'rango' ? ' selected' : '') + '>Fechas</option></select>' +
        (st.modo === 'mes' ? '<input type="month" data-f="mes" value="' + st.mes + '">' : st.modo === 'semana' ? '<input type="date" data-f="semana" value="' + st.semana + '">' : '<input type="date" data-f="desde" value="' + st.desde + '"><input type="date" data-f="hasta" value="' + st.hasta + '">') +
        '<select data-f="usuario"><option value="">Todo el taller</option>' + ((d && d.mecanicosTodos) || []).filter(m => m.incluido).map(m => '<option value="' + m.id + '"' + (String(st.usuario) === String(m.id) ? ' selected' : '') + '>' + esc(m.nombre) + '</option>').join('') + '</select>' +
        (d && d.tipos.length ? '<select data-f="tipo"><option value="">Todo tipo de trabajo</option>' + d.tipos.map(t => '<option value="' + esc(t.k) + '"' + (st.tipo === t.k ? ' selected' : '') + '>' + esc(t.t) + '</option>').join('') + '</select>' : '') + '</div>';
      if (d && d.prueba) h += '<div class="fnota">🧪 Datos en periodo de adaptación: el primer mes los fichajes y los turnos se están ajustando.</div>';
      if (d && !d.vendidasDatos.lineas) h += '<div class="fnota err">Todavía no han llegado las horas vendidas de GemiCar (ots_horas_vendidas.csv desde OFICINA2). Las horas vendidas saldrán a 0 hasta entonces.</div>';
      return h;
    }

    function tarjeta(t, v, extra = '', color = '') { return '<div class="ind-card"' + (color ? ' style="border-top-color:' + color + '"' : '') + '><small>' + t + '</small><b' + (color ? ' style="color:' + color + '"' : '') + '>' + v + '</b>' + extra + '</div>'; }

    // ---------- Gráficas (SVG con los colores de la marca) ----------
    let uid = 0;
    // Medidor semicircular 0–120 %, con marca del objetivo
    function medidor(titulo, v, color, extra = '', objetivo = null) {
      const R = 54, cx = 70, cy = 66, max = 120, k = Math.max(0, Math.min(max, v || 0)) / max;
      const pt = f => { const a = Math.PI * (1 - f); return [cx + R * Math.cos(a), cy - R * Math.sin(a)]; };
      const [x1, y1] = pt(0), [x2, y2] = pt(k), largo = 0; // el arco nunca pasa de media vuelta
      let svg = '<svg viewBox="0 0 140 84" class="ind-gauge" role="img" aria-label="' + esc(titulo + ' ' + P(v)) + '">' +
        '<path d="M' + x1 + ' ' + y1 + ' A' + R + ' ' + R + ' 0 0 1 ' + pt(1)[0] + ' ' + pt(1)[1] + '" fill="none" stroke="var(--line)" stroke-width="12" stroke-linecap="round"/>' +
        (v ? '<path d="M' + x1 + ' ' + y1 + ' A' + R + ' ' + R + ' 0 ' + largo + ' 1 ' + x2 + ' ' + y2 + '" fill="none" stroke="' + color + '" stroke-width="12" stroke-linecap="round" class="ind-arco"/>' : '');
      if (objetivo) { const f = objetivo / max, a = Math.PI * (1 - f); svg += '<line x1="' + (cx + (R - 10) * Math.cos(a)) + '" y1="' + (cy - (R - 10) * Math.sin(a)) + '" x2="' + (cx + (R + 9) * Math.cos(a)) + '" y2="' + (cy - (R + 9) * Math.sin(a)) + '" stroke="var(--ink)" stroke-width="2"/>'; }
      svg += '<text x="70" y="62" text-anchor="middle" class="ind-gv" fill="' + color + '">' + (v == null ? '—' : Math.round(v) + '%') + '</text></svg>';
      return '<div class="ind-med"><small>' + titulo + '</small>' + svg + extra + '</div>';
    }
    // Barra apilada: en qué se va la presencia
    function reparto(pres, ot, np, vend) {
      if (!pres) return '';
      const pc = x => Math.max(0, Math.min(100, x / pres * 100)), libre = Math.max(0, pres - ot - np);
      return '<div class="ind-rep"><div class="ind-rep-b"><i style="width:' + pc(ot) + '%;background:var(--azul)" title="Fichado en OT"></i><i style="width:' + pc(np) + '%;background:var(--ambar)" title="Sin OT"></i><i style="width:' + pc(libre) + '%;background:var(--line)" title="Sin fichar"></i>' +
        (vend ? '<b style="left:' + pc(vend) + '%" title="Horas vendidas"></b>' : '') + '</div>' +
        '<div class="ind-ley"><span><i style="background:var(--azul)"></i>En OT ' + H(ot) + '</span><span><i style="background:var(--ambar)"></i>Sin OT ' + H(np) + '</span><span><i style="background:var(--line)"></i>Sin fichar ' + H(libre) + '</span>' + (vend ? '<span><i class="lin"></i>Vendidas ' + H(vend) + '</span>' : '') + '</div></div>';
    }
    // Rosco del tiempo sin OT
    const COLNP = ['#005898', '#E08A2E', '#12805c', '#1B2733', '#c62828', '#00AEAE', '#5d6672'];
    function rosco(np) {
      const e = Object.entries(np).sort((a, b) => b[1] - a[1]), tot = e.reduce((a, x) => a + x[1], 0);
      if (!tot) return '';
      const R = 42, C = 2 * Math.PI * R; let off = 0;
      let svg = '<svg viewBox="0 0 110 110" class="ind-rosco">' + e.map(([k, v], i) => { const l = v / tot * C, seg = '<circle cx="55" cy="55" r="' + R + '" fill="none" stroke="' + COLNP[i % COLNP.length] + '" stroke-width="16" stroke-dasharray="' + l + ' ' + (C - l) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 55 55)"><title>' + esc((st.d.noProductivo[k] || k) + ': ' + H(v)) + '</title></circle>'; off += l; return seg; }).join('') +
        '<text x="55" y="53" text-anchor="middle" class="ind-gv" style="font-size:16px">' + H(tot).replace(' h', '') + '</text><text x="55" y="68" text-anchor="middle" class="ind-tx">horas</text></svg>';
      return '<div class="ind-rosco-w">' + svg + '<div class="ind-ley col">' + e.map(([k, v], i) => '<span><i style="background:' + COLNP[i % COLNP.length] + '"></i>' + esc(st.d.noProductivo[k] || k) + ' · <b>' + H(v) + '</b></span>').join('') + '</div></div>';
    }
    // Barras verticales con degradado de marca y línea de objetivo
    function grafico(puntos, objetivo, etiqueta, colorear = true) {
      if (!puntos.length) return '';
      const id = 'g' + (++uid), W = 360, Hh = 170, pad = 24, bw = (W - pad * 2) / puntos.length, max = Math.max(110, ...puntos.map(p => p.v || 0));
      const y = v => Hh - pad - (v / max) * (Hh - pad * 2);
      let s = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" class="ind-svg" role="img" aria-label="' + esc(etiqueta) + '"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#005898"/><stop offset="1" stop-color="#005898"/></linearGradient></defs>';
      for (const g of [25, 50, 75, 100]) s += '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (pad - 4) + '" y="' + (y(g) + 3) + '" text-anchor="end" class="ind-tx">' + g + '</text>';
      puntos.forEach(p => {
        const i = puntos.indexOf(p), x = pad + i * bw + bw * 0.2, w = bw * 0.6, v = p.v || 0;
        s += '<rect x="' + x + '" y="' + y(v) + '" width="' + w + '" height="' + Math.max(0, Hh - pad - y(v)) + '" rx="5" fill="' + (p.v == null ? 'var(--line)' : colorear ? col(p.v) : 'url(#' + id + ')') + '" class="ind-barra"><title>' + esc(p.t + ': ' + P(p.v)) + '</title></rect>';
        if (p.v != null) s += '<text x="' + (x + w / 2) + '" y="' + (y(v) - 5) + '" text-anchor="middle" class="ind-tv">' + Math.round(v) + '%</text>';
        s += '<text x="' + (x + w / 2) + '" y="' + (Hh - 9) + '" text-anchor="middle" class="ind-tx">' + esc(p.c) + '</text>';
      });
      if (objetivo) s += '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y(objetivo) + '" y2="' + y(objetivo) + '" stroke="var(--verde)" stroke-dasharray="6 4" stroke-width="2"/><text x="' + (W - pad) + '" y="' + (y(objetivo) - 5) + '" text-anchor="end" class="ind-tv" fill="var(--verde)">objetivo ' + objetivo + '%</text>';
      return s + '</svg>';
    }
    // Área con línea (evolución)
    function area(puntos, objetivo) {
      const id = 'a' + (++uid), W = 360, Hh = 190, pad = 24, n = puntos.length, max = Math.max(110, ...puntos.map(p => p.v || 0));
      const x = i => pad + (n > 1 ? i * (W - pad * 2) / (n - 1) : (W - pad * 2) / 2), y = v => Hh - pad - (v / max) * (Hh - pad * 2);
      const pts = puntos.map((p, i) => p.v == null ? null : [x(i), y(p.v), p]).filter(Boolean);
      let s = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" class="ind-svg" role="img" aria-label="Productividad mes a mes"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#005898" stop-opacity=".15"/><stop offset="1" stop-color="#005898" stop-opacity=".15"/></linearGradient></defs>';
      for (const g of [25, 50, 75, 100]) s += '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="var(--line)"/><text x="' + (pad - 5) + '" y="' + (y(g) + 3) + '" text-anchor="end" class="ind-tx">' + g + '</text>';
      if (pts.length > 1) {
        const linea = pts.map((q, i) => (i ? 'L' : 'M') + q[0] + ' ' + q[1]).join(' ');
        s += '<path d="' + linea + ' L' + pts[pts.length - 1][0] + ' ' + (Hh - pad) + ' L' + pts[0][0] + ' ' + (Hh - pad) + ' Z" fill="url(#' + id + ')"/><path d="' + linea + '" fill="none" stroke="#005898" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" class="ind-linea"/>';
      }
      if (objetivo) s += '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y(objetivo) + '" y2="' + y(objetivo) + '" stroke="var(--verde)" stroke-dasharray="6 4" stroke-width="2"/>';
      for (const [px, py, p] of pts) s += '<circle cx="' + px + '" cy="' + py + '" r="5" fill="' + col(p.v) + '" stroke="var(--card)" stroke-width="2"><title>' + esc(p.t + ': ' + P(p.v)) + '</title></circle><text x="' + px + '" y="' + (py - 11) + '" text-anchor="middle" class="ind-tv">' + Math.round(p.v) + '</text>';
      puntos.forEach((p, i) => { s += '<text x="' + x(i) + '" y="' + (Hh - 9) + '" text-anchor="middle" class="ind-tx">' + esc(p.c) + '</text>'; });
      return s + '</svg>';
    }
    // Ranking horizontal de productividad por mecánico
    function ranking(mecs, objetivo) {
      const max = Math.max(110, ...mecs.map(m => m.productividad || 0));
      return '<div class="ind-rank">' + mecs.slice().sort((a, b) => (b.productividad || 0) - (a.productividad || 0)).map(m =>
        '<div class="ind-rank-f"><span>' + esc(m.nombre) + '</span><div class="ind-rank-b"><i style="width:' + ((m.productividad || 0) / max * 100) + '%;background:' + col(m.productividad) + '"></i><em style="left:' + (objetivo / max * 100) + '%"></em></div><b style="color:' + col(m.productividad) + '">' + P(m.productividad) + '</b></div>').join('') + '</div>';
    }

    function pResumen() {
      const d = st.d, s = d.resumen, a = d.anterior, c = d.config;
      let h = '<div class="ind-kpis">' +
        '<div class="ind-kpi"><i>🧾</i><small>Horas vendidas</small><b>' + H(s.vendidas) + '</b>' + (a ? '<em>antes ' + H(a.vendidas) + '</em>' : '') + '</div>' +
        '<div class="ind-kpi"><i>⏱️</i><small>Fichadas en OT</small><b>' + H(s.fichadasOT) + '</b><em>+ ' + H(s.noProductivo) + ' sin OT</em></div>' +
        '<div class="ind-kpi"><i>🕘</i><small>Presencia</small><b>' + H(s.presencia) + '</b><em>' + (s.presenciaManual ? 'puesta a mano' : a ? 'antes ' + H(a.presencia) : '') + '</em></div></div>';
      h += '<div class="ind-meds">' + medidor('Ocupación', s.ocupacion, 'var(--azul)', flecha(s.ocupacion, a && a.ocupacion)) + medidor('Eficiencia', s.eficiencia, 'var(--azul)', flecha(s.eficiencia, a && a.eficiencia)) +
        medidor('Productividad', s.productividad, col(s.productividad), flecha(s.productividad, a && a.productividad) + '<small>objetivo ' + c.objetivo + '%</small>', c.objetivo) + '</div>';
      h += '<div class="lista"><div class="vbloque"><small>EN QUÉ SE VA LA PRESENCIA</small>' + reparto(s.presencia, s.fichadasOT, s.noProductivo, s.vendidas) + '</div></div>';
      const avisos = [];
      if (s.sinFichar.ots) avisos.push(H(s.sinFichar.horas) + ' vendidas en ' + s.sinFichar.ots + ' OT sin fichajes en la app (cuentan para el taller, no para cada mecánico).');
      if (s.cierresAuto) avisos.push(s.cierresAuto + ' fichaje' + (s.cierresAuto > 1 ? 's' : '') + ' con cierre automático a las 15:55: revísalos en Fichajes.');
      if (avisos.length) h += '<div class="lista"><div class="vbloque">' + avisos.map(x => '<small>• ' + esc(x) + '</small>').join('') + '</div></div>';
      h += '<div class="asis-cab"><h3>Productividad por mecánico</h3></div><div class="lista"><div class="vbloque">' + (d.mecanicos.length ? ranking(d.mecanicos, c.objetivo) : '<small>No hay mecánicos incluidos. Elígelos en ⚙️.</small>') + '</div></div>';
      if (Object.keys(s.np).length) h += '<div class="asis-cab"><h3>Tiempo sin OT</h3></div><div class="lista"><div class="vbloque">' + rosco(s.np) + '</div></div>';
      h += '<div class="ind-bts"><a class="bt sec" href="/api/indicadores/exportar-ot.csv?' + qs() + '">⬇ Excel OT</a><a class="bt sec" href="/api/indicadores/exportar-fichajes.csv?' + qs() + '">⬇ Excel fichajes</a>' + (st.modo === 'mes' ? '<a class="bt sec" href="/api/indicadores/informe.pdf?mes=' + st.mes + '">⬇ PDF del mes</a>' : '') + '</div>';
      return h;
    }

    function pMecanicos() {
      const d = st.d, c = d.config;
      if (!d.mecanicos.length) return '<div class="vacio">No hay mecánicos incluidos. Elígelos en ⚙️.</div>';
      return d.mecanicos.map(m => '<div class="lista ind-mec"><div class="vbloque"><div class="ind-mec-cab"><span class="ind-av">' + esc(m.nombre.charAt(0)) + '</span><b>' + esc(m.nombre) + '</b>' + (m.ausencia ? '<span class="etq">' + H(m.ausencia) + ' de ausencias</span>' : '') + (m.autos ? '<span class="etq aviso">' + m.autos + ' cierre' + (m.autos > 1 ? 's' : '') + ' auto</span>' : '') + '</div>' +
        '<div class="ind-meds">' + medidor('Ocupación', m.ocupacion, 'var(--azul)', '<small>con sin OT ' + P(m.ocupacionTotal) + '</small>') + medidor('Eficiencia', m.eficiencia, 'var(--azul)') + medidor('Productividad', m.productividad, col(m.productividad), '', c.objetivo) + '</div>' +
        reparto(m.presencia, m.fichadasOT, m.noProductivo, m.vendidas) +
        '<small style="margin-top:8px">OCUPACIÓN POR SEMANA</small>' + grafico(m.semanas.map(s => ({ v: s.presencia ? s.ocupacion : null, c: s.semana.slice(8) + '/' + s.semana.slice(5, 7), t: 'Semana del ' + s.semana })), null, 'Ocupación semanal de ' + m.nombre, false) +
        (Object.keys(m.np).length ? '<small>TIEMPO SIN OT</small>' + rosco(m.np) : '') + '</div></div>').join('');
    }

    function pEvolucion() {
      const e = st.evo, MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      if (!st.d) st.d = { config: { objetivo: e.objetivo, ambar: e.objetivo - 10 } };
      const con = e.meses.filter(m => m.presencia), media = con.length ? con.reduce((a, m) => a + (m.productividad || 0), 0) / con.length : null;
      const mejor = con.slice().sort((a, b) => b.productividad - a.productividad)[0];
      let h = '<div class="ind-kpis"><div class="ind-kpi"><i>📈</i><small>Media 12 meses</small><b>' + P(media) + '</b><em><span class="ind-dot" style="background:' + col(media) + '"></span>' + (media >= e.objetivo ? 'en objetivo' : 'bajo objetivo') + '</em></div>' +
        '<div class="ind-kpi"><i>🏆</i><small>Mejor mes</small><b>' + (mejor ? P(mejor.productividad) : '—') + '</b><em>' + (mejor ? mejor.mes : '') + '</em></div>' +
        '<div class="ind-kpi"><i>🎯</i><small>Meses en objetivo</small><b>' + con.filter(m => m.productividad >= e.objetivo).length + ' / ' + con.length + '</b></div></div>';
      h += '<div class="lista"><div class="vbloque"><small>PRODUCTIVIDAD DEL TALLER MES A MES · línea verde: objetivo ' + e.objetivo + ' %</small>' +
        area(e.meses.map(m => ({ v: m.presencia ? m.productividad : null, c: MES[Number(m.mes.slice(5)) - 1], t: m.mes })), e.objetivo) + '</div></div>';
      const maxV = Math.max(1, ...e.meses.map(m => Math.max(m.vendidas, m.presencia)));
      h += '<div class="asis-cab"><h3>Horas vendidas y presencia</h3></div><div class="lista"><div class="vbloque ind-hm">' + e.meses.slice().reverse().map(m => '<div class="ind-hm-f"><span>' + MES[Number(m.mes.slice(5)) - 1] + ' ' + m.mes.slice(2, 4) + '</span><div><i class="v" style="width:' + (m.vendidas / maxV * 100) + '%"></i><i class="p" style="width:' + (m.presencia / maxV * 100) + '%"></i></div><b>' + H(m.vendidas) + ' / ' + H(m.presencia) + (m.manual ? '*' : '') + '</b></div>').join('') +
        '<div class="ind-ley"><span><i style="background:var(--azul)"></i>Vendidas</span><span><i style="background:#9fc3df"></i>Presencia</span><span>* presencia puesta a mano</span></div></div></div>';
      return h;
    }

    function pDesvios() {
      const l = st.d.desvios, c = st.d.config;
      let h = '<div class="sub"><span>OT con mano de obra vendida en el periodo donde lo fichado supera a lo vendido en más del ' + c.desvioPct + ' % o en más de ' + String(c.desvioH).replace('.', ',') + ' h</span></div>';
      if (!l.length) return h + '<div class="vacio"><b>✅</b>Ninguna OT con desvío en este periodo.</div>';
      return h + '<div class="ind-tabla"><table><thead><tr><th>OT</th><th>Matrícula</th><th>Mecánico</th><th>Vendidas</th><th>Fichadas</th><th>Diferencia</th></tr></thead><tbody>' +
        l.map(d => '<tr><td>' + esc(d.ot) + '</td><td>' + esc(d.matricula) + '</td><td>' + esc(d.mecanicos) + '</td><td>' + H(d.vendidas) + '</td><td>' + H(d.fichadas) + '</td><td style="color:var(--rojo);font-weight:700">+' + H(d.diferencia) + (d.pct != null ? ' <small>(' + d.pct + ' %)</small>' : '') + '</td></tr>').join('') + '</tbody></table></div>' +
        '<div class="ind-bts"><a class="bt sec" href="/api/indicadores/exportar-ot.csv?' + qs() + '">⬇ Excel</a></div>';
    }

    function pFacturacion() {
      const f = st.d.facturacion, m = st.d.mes || {};
      const coste = m.coste_personal;
      let h = '<div class="ind-cards">' + tarjeta('Mano de obra vendida', H(f.horas), '<small>× ' + E(f.precio).replace(' €', '') + ' €/h neto</small>') + tarjeta('Facturación de mano de obra', E(f.importe), '<small>en GemiCar: ' + E(f.importeGemiCar) + '</small>') +
        tarjeta('Coste de personal', coste != null ? E(coste) : '—', coste != null ? '<small>' + (f.importe >= coste ? 'cubre el coste' : 'no cubre el coste') + '</small>' : '<small>sin introducir</small>', coste != null ? (f.importe >= coste ? 'var(--verde)' : 'var(--rojo)') : '') + '</div>';
      if (coste != null) { const mx = Math.max(f.importe, coste, 1); h += '<div class="lista"><div class="vbloque"><small>FACTURACIÓN DE MANO DE OBRA FRENTE A COSTE DE PERSONAL</small><div class="ind-fac"><span>Mano de obra</span><div><i style="width:' + (f.importe / mx * 100) + '%;background:var(--azul)"></i></div><b>' + E(f.importe) + '</b><span>Coste personal</span><div><i style="width:' + (coste / mx * 100) + '%;background:var(--marino)"></i></div><b>' + E(coste) + '</b></div></div></div>'; }
      if (coste != null) h += '<div class="lista"><div class="vbloque"><b>Diferencia: ' + E(f.importe - coste) + '</b><small>Facturación de mano de obra (horas vendidas × precio neto) menos el coste de personal del mes.</small></div></div>';
      if (st.modo !== 'mes') h += '<div class="fnota">El coste de personal se mete por meses: elige «Mes» arriba para compararlo.</div>';
      else if (st.d.puedeConfig) h += '<div class="lista"><div class="vbloque"><small>DATOS DEL MES ' + st.mes + '</small><div class="vig-lim"><label>Coste de personal (€)<input type="number" step="0.01" data-mesc="coste_personal" value="' + (coste ?? '') + '" placeholder="de la nómina"></label><label>Presencia del taller (h), solo si no hay turnos en la app<input type="number" step="0.5" data-mesc="presencia_h" value="' + (m.presencia_h ?? '') + '"></label></div><button class="bt pri" data-guardarmes="1">Guardar</button></div></div>';
      return h;
    }

    function pAjustes() {
      const d = st.d, c = d.config;
      let h = '<div class="asis-cab"><h3>Objetivo y cálculo</h3></div><div class="lista"><div class="vbloque"><div class="vig-lim">' +
        '<label>Objetivo de productividad (%)<input type="number" data-cfg="objetivo" value="' + c.objetivo + '"></label><label>Ámbar desde (%)<input type="number" data-cfg="ambar" value="' + c.ambar + '"></label>' +
        '<label>Precio neto de la hora (€)<input type="number" step="0.01" data-cfg="precioHora" value="' + c.precioHora + '"></label><label>Desvío: más del (%)<input type="number" data-cfg="desvioPct" value="' + c.desvioPct + '"></label><label>o más de (h)<input type="number" step="0.25" data-cfg="desvioH" value="' + c.desvioH + '"></label>' +
        '<label>Inicio de los indicadores (el primer mes es de adaptación)<input type="date" data-cfg="inicio" value="' + (c.inicio || hoy) + '"></label></div></div></div>';
      h += '<div class="asis-cab"><h3>Mecánicos incluidos</h3></div><div class="lista">' + d.mecanicosTodos.map(m => '<label class="permiso"><input type="checkbox" data-incl="' + m.id + '"' + (m.incluido ? ' checked' : '') + '><span><b>' + esc(m.nombre) + '</b><br><small style="color:var(--mut)">Incluir en indicadores</small></span></label>').join('') + '</div>';
      h += '<div class="asis-cab"><h3>Informe mensual por correo</h3></div><div class="lista"><div class="vbloque"><label class="permiso" style="padding:0;border:0"><input type="checkbox" data-cfg="informe.activo"' + (c.informe.activo ? ' checked' : '') + '><span>Enviar el día 1 de cada mes el PDF del mes anterior (desde talleresreyman@gmail.com)</span></label>' +
        '<label>Correo de destino (vacío = el de administración en Ajustes → Usuarios)<input type="email" data-cfg="informe.email" value="' + esc(c.informe.email || '') + '"></label></div></div>';
      h += '<div class="ind-bts"><button class="bt pri" data-guardarcfg="1">Guardar ajustes</button><button class="bt sec" data-enviarinf="1">📧 Enviar ya el informe del mes pasado</button></div>';
      h += '<div class="asis-cab"><h3>Vacaciones, bajas y permisos</h3></div><div class="lista"><div class="vbloque"><div class="vig-lim">' +
        '<label>Trabajador<select id="ausU">' + d.mecanicosTodos.map(m => '<option value="' + m.id + '">' + esc(m.nombre) + '</option>').join('') + '</select></label>' +
        '<label>Tipo<select id="ausT">' + Object.entries(TIPOS_AUS).map(([k, t]) => '<option value="' + k + '">' + t + '</option>').join('') + '</select></label>' +
        '<label>Desde<input type="date" id="ausD" value="' + hoy + '"></label><label>Hasta<input type="date" id="ausH" value="' + hoy + '"></label><label>De (hora, opcional)<input type="time" id="ausHD"></label><label>A (hora)<input type="time" id="ausHH"></label><label>Nota<input id="ausN" maxlength="200"></label></div><button class="bt pri" data-ausnueva="1">+ Añadir</button></div>' +
        (st.aus || []).map(a => '<div class="fila"><span>' + (TIPOS_AUS[a.tipo] || '•').split(' ')[0] + '</span><div class="n"><b>' + esc(a.nombre) + '</b><small>' + a.desde.split('-').reverse().join('/') + (a.hasta !== a.desde ? ' → ' + a.hasta.split('-').reverse().join('/') : '') + (a.hora_desde ? ' · ' + a.hora_desde + '–' + a.hora_hasta : '') + ' · ' + esc((TIPOS_AUS[a.tipo] || a.tipo).replace(/^\S+ /, '')) + (a.nota ? ' · ' + esc(a.nota) : '') + '</small></div><button class="bt sec" data-ausborrar="' + a.id + '">Quitar</button></div>').join('') + '</div>';
      h += '<div class="fnota">La presencia sale de los turnos de cada trabajador (Jornada → Configuración → horario por turnos), menos festivos y estas ausencias.</div>';
      return h;
    }

    function pintar() {
      let h = filtros();
      if (st.vista === 'resumen') h += pResumen();
      else if (st.vista === 'mecanicos') h += pMecanicos();
      else if (st.vista === 'evolucion') h += pEvolucion();
      else if (st.vista === 'desvios') h += pDesvios();
      else if (st.vista === 'facturacion') h += pFacturacion();
      else if (st.vista === 'ajustes') h += pAjustes();
      el.innerHTML = h;
    }

    const onClick = async e => {
      let t;
      if ((t = e.target.closest('[data-v]'))) { st.vista = t.dataset.v; return cargar(); }
      if ((t = e.target.closest('[data-guardarcfg]'))) {
        const v = k => el.querySelector('[data-cfg="' + k + '"]');
        const body = { objetivo: v('objetivo').value, ambar: v('ambar').value, precioHora: v('precioHora').value, desvioPct: v('desvioPct').value, desvioH: v('desvioH').value, inicio: v('inicio').value,
          informe: { activo: v('informe.activo').checked, email: v('informe.email').value.trim() }, usuarios: Array.from(el.querySelectorAll('[data-incl]:checked')).map(x => Number(x.dataset.incl)) };
        const r = await api('PUT', '/api/indicadores/config', body); toast(r.ok ? 'Ajustes guardados' : r.error); return r.ok && cargar();
      }
      if ((t = e.target.closest('[data-enviarinf]'))) { if (!confirm('¿Enviar ahora el informe del mes pasado por correo?')) return; const r = await api('POST', '/api/indicadores/enviar-informe', {}); return toast(r.ok ? 'Enviado a ' + r.para : r.error); }
      if ((t = e.target.closest('[data-ausnueva]'))) {
        const r = await api('POST', '/api/indicadores/ausencias', { user_id: Number(el.querySelector('#ausU').value), tipo: el.querySelector('#ausT').value, desde: el.querySelector('#ausD').value, hasta: el.querySelector('#ausH').value, hora_desde: el.querySelector('#ausHD').value, hora_hasta: el.querySelector('#ausHH').value, nota: el.querySelector('#ausN').value });
        toast(r.ok ? 'Añadida' : r.error); return r.ok && cargar();
      }
      if ((t = e.target.closest('[data-ausborrar]'))) { if (!confirm('¿Quitar esta ausencia?')) return; const r = await api('DELETE', '/api/indicadores/ausencias/' + t.dataset.ausborrar); toast(r.ok ? 'Quitada' : r.error); return cargar(); }
      if ((t = e.target.closest('[data-guardarmes]'))) {
        const v = k => el.querySelector('[data-mesc="' + k + '"]').value;
        const r = await api('PUT', '/api/indicadores/mes/' + st.mes, { coste_personal: v('coste_personal'), presencia_h: v('presencia_h') }); toast(r.ok ? 'Guardado' : r.error); return r.ok && cargar();
      }
    };
    const onChange = e => {
      const t = e.target;
      if (t.matches('[data-modo]')) { st.modo = t.value; return cargar(); }
      if (t.matches('[data-f]')) { st[t.dataset.f] = t.value; return cargar(); }
    };
    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    await cargar();
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); } };
  }
};
