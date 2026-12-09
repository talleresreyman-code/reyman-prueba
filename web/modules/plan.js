// Planificación: carga del taller (pestaña principal, la ven todos), reparto del trabajo por día (oficina asigna, cada mecánico ve su día), tiempo perdido y turnos frente a la demanda.
const DS = ['', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const DL = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const AUS = { vacaciones: '🏖️ Vacaciones', baja: '🤒 Baja', permiso: '📄 Permiso', otro: 'Ausente' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const gestion = ctx.puede('plan.ver');
    const st = { vista: 'carga', ia: null, iaNo: null, iaEdit: null, iaOcupado: false, cg: null, cgDesde: '', cgDia: '', cgCfg: false, dia: '', d: null, p: null, dem: null, abierta: null, prop: null, perDesde: '', perHasta: '' };
    if (ctx.subruta === 'ajustes') { st.vista = 'carga'; st.cgCfg = true; }
    const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const dowDe = d => new Date(d + 'T12:00:00Z').getUTCDay() || 7;
    const fD = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
    const nomDia = d => DL[dowDe(d)] + ' ' + fD(d);
    const H = min => { const m = Math.round(min || 0), s = m < 0 ? '-' : '', a = Math.abs(m); return s + Math.floor(a / 60) + ':' + String(a % 60).padStart(2, '0') + ' h'; };
    const P = v => v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
    const barra = (a, cap) => { const p = cap ? Math.min(100, a / cap * 100) : (a ? 100 : 0), c = !cap ? 'var(--mut)' : a > cap * 1.05 ? 'var(--rojo)' : a >= cap * 0.8 ? 'var(--verde)' : 'var(--ambar)'; return '<div class="ind-rep-b pl-barra"><i style="width:' + p + '%;background:' + c + '"></i></div>'; };

    async function cargar() {
      el.classList.add('cargando');
      try {
        if (st.vista === 'carga') { const r = await api('GET', '/api/plan/carga' + (st.cgDesde ? '?desde=' + st.cgDesde : '')); if (!r.ok) return fallo(r); st.cg = r; if (!st.cgDia || !r.semana.includes(st.cgDia)) st.cgDia = r.semana.includes(r.hoy) ? r.hoy : r.semana[0]; if (gestion) { const ia = await api('GET', '/api/plan/ia'); st.ia = ia.ok ? ia : null; } }
        else if (st.vista === 'reparto') { const r = await api('GET', '/api/plan/dia' + (st.dia ? '?dia=' + st.dia : '')); if (!r.ok) return fallo(r); st.d = r; st.dia = r.dia; }
        else if (st.vista === 'perdido') { const r = await api('GET', '/api/plan/perdido' + (st.perDesde ? '?desde=' + st.perDesde + '&hasta=' + st.perHasta : '')); if (!r.ok) return fallo(r); st.p = r; st.perDesde = r.desde; st.perHasta = r.hasta; }
        else { const r = await api('GET', '/api/plan/demanda'); if (!r.ok) return fallo(r); st.dem = r; }
        pintar();
      } finally { el.classList.remove('cargando'); }
    }
    const fallo = r => { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; };

    function cabecera() {
      let h = '';
      h += '<div class="seg ind-seg">' + [['carga', '📊 Carga'], ['reparto', gestion ? '🗓️ Reparto' : '🗓️ Mi día']].concat(gestion ? [['perdido', '⏳ Tiempo perdido'], ['demanda', '📈 Turnos y demanda']] : []).map(([k, t]) => '<button data-v="' + k + '" class="' + (st.vista === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>';
      if (st.vista === 'reparto' && st.d) {
        const hoy = st.d.hoy;
        h += '<div class="ind-fil pl-dias"><button class="bt sec" data-dia="' + sumaDias(st.dia, -1) + '">‹</button><input type="date" data-fdia="1" value="' + st.dia + '"><button class="bt sec" data-dia="' + sumaDias(st.dia, 1) + '">›</button>' +
          (st.dia !== hoy ? '<button class="bt sec" data-dia="' + hoy + '">Hoy</button>' : '') + '</div>';
      }
      return h;
    }

    // ---------- Carga (principal) ----------
    const hH = m => { const v = Math.round((m || 0) / 6) / 10; return v.toLocaleString('es-ES') + ' h'; };
    const color = pct => pct == null ? 'cg-x' : pct > 95 ? 'cg-r' : pct >= 70 ? 'cg-a' : 'cg-v';
    const fDH = s => !s ? '' : s === 'hecho' ? 'hecho' : (s.slice(0, 10) === st.cg.hoy ? 'hoy' : DS[dowDe(s.slice(0, 10))] + ' ' + fD(s.slice(0, 10))) + (s.length > 10 && s.slice(11, 16) !== '00:00' ? ' ' + s.slice(11, 16) : '');
    function celdaCg(x, extra) {
      if (!x || x.pasado) return '<td class="cg-c cg-x" data-cdia="' + (x ? x.dia : '') + '">—</td>';
      if (x.ausencia) return '<td class="cg-c cg-x" data-cdia="' + x.dia + '">' + (AUS[x.ausencia] || 'Ausente') + '</td>';
      if (x.cap === 0 && !x.carga) return '<td class="cg-c cg-x" data-cdia="' + x.dia + '">' + (x.dia === st.cg.hoy && (x.capDia || x.capDia === undefined) ? 'jornada acabada' : 'no trabaja') + '</td>';
      return '<td class="cg-c ' + color(x.pct) + (x.dia === st.cgDia ? ' sel' : '') + '" data-cdia="' + x.dia + '"><b>' + (x.libre < 0 ? '−' + hH(-x.libre) : hH(x.libre)) + '</b><small>' + hH(x.carga) + ' de ' + hH(x.cap) + (extra || '') + '</small></td>';
    }
    function pCarga() {
      const g = st.cg, hoy = g.hoy, sem = g.semana;
      const lunesHoy = sumaDias(hoy, 1 - dowDe(hoy));
      let h = '<div class="ind-fil pl-dias"><button class="bt sec" data-cgsem="' + sumaDias(sem[0], -7) + '">‹</button>' +
        '<button class="bt ' + (sem[0] === lunesHoy ? 'pri' : 'sec') + '" data-cgsem="' + lunesHoy + '">Esta semana</button>' +
        '<button class="bt ' + (sem[0] === sumaDias(lunesHoy, 7) ? 'pri' : 'sec') + '" data-cgsem="' + sumaDias(lunesHoy, 7) + '">Próxima</button>' +
        '<input type="date" data-cgfecha="1" value="' + st.cgDia + '"><button class="bt sec" data-cgsem="' + sumaDias(sem[0], 7) + '">›</button></div>';
      if (gestion && st.ia) h += pIA();
      h += '<div class="t-plazas' + (g.enTaller > g.config.plazas ? ' lleno' : g.enTaller >= g.config.plazas * 0.9 ? ' justo' : '') + '">🅿️ <b>' + g.enTaller + '</b> coches en el taller de <b>' + g.config.plazas + '</b> plazas</div>';
      h += '<div class="cg-leyenda"><span class="cg-v">hay hueco</span><span class="cg-a">justo</span><span class="cg-r">lleno</span><small>Cada casilla: horas libres · trabajo de capacidad (turno − ' + g.config.reserva + ' % de reserva). Toca un día para ver el detalle.</small></div>';
      h += '<div class="cg-scroll"><table class="cg-tabla"><tr><th></th>' + sem.map(d => '<th class="' + (d === hoy ? 'hoy' : '') + '" data-cdia="' + d + '">' + DS[dowDe(d)] + ' ' + fD(d) + '</th>').join('') + '</tr>';
      h += '<tr class="cg-tot"><td class="cg-n">TALLER</td>' + g.taller.map(x => celdaCg(x)).join('') + '</tr>';
      h += g.mecanicos.map(m => '<tr><td class="cg-n">' + esc(m.nombre) + '</td>' + m.dias.map(x => celdaCg(x, x.oficina ? ' · 🗂️ ' + hH(x.oficina) + ' oficina' : '')).join('') + '</tr>').join('');
      if (g.sinAsignar.some(x => x.min)) h += '<tr><td class="cg-n">Sin mecánico</td>' + g.sinAsignar.map(x => '<td class="cg-c cg-s" data-cdia="' + x.dia + '">' + (x.min ? '<b>' + hH(x.min) + '</b><small>' + x.ots.length + ' coche' + (x.ots.length > 1 ? 's' : '') + '</small>' : '') + '</td>').join('') + '</tr>';
      h += '<tr class="cg-sep"><td></td></tr><tr class="cg-tot"><td class="cg-n">OFICINA<small>' + esc(g.oficinaPersonas.map(p => p.nombre.split(' ')[0]).join(', ')) + '</small></td>' + g.oficina.map(x => celdaCg(x, x.tareas && x.tareas.length ? ' · ' + x.tareas.length + ' tareas' : '')).join('') + '</tr>' +
        (g.oficinaFilas || []).map(p => '<tr><td class="cg-n">🗂️ ' + esc(p.nombre.split(' ')[0]) + (p.compartido ? '<small>máx. ' + hH(g.config.oficinaMaxCompartido) + '/día</small>' : '') + '</td>' + p.dias.map(x => celdaCg(x, x.tareas && x.tareas.length ? ' · ' + x.tareas.length + ' tareas' : '')).join('') + '</tr>').join('') + '</table></div>';
      // avisos
      const ico = { tarde: '🔴', sintiempo: '❔', pasado: '⚠️', hueco: '🟢', sinmec: '👤' };
      if (g.alertas.length) h += '<div class="asis-cab"><h3>Lo que hay que mirar</h3></div><div class="lista"><div class="vbloque cg-alertas">' + g.alertas.map(a => '<div>' + (ico[a.tipo] || '•') + ' ' + esc(a.txt) + '</div>').join('') + '</div></div>';
      h += pDiaCg();
      h += pCochesCg();
      if (g.puedeConfig) h += pConfigCg();
      h += '<div class="ay-pie">El tiempo de cada coche sale de la mano de obra de la OT en GemiCar (menos lo ya fichado); si la OT no la trae, apúntalo aquí. El mecánico: el que elijas aquí; si no, el de «Num. llave» de la OT (AL, JOS, BRY…); si no, el de su situación (051/052/053). El trabajo se coloca lo antes posible desde que el coche entra, por orden de entrega. Cada situación de GemiCar cuenta para el taller, la oficina o nada según ⚙️ Ajustes de la carga. Oficina: cada cita, ' + (g.config.prepCita ?? 10) + ' min de preparación el día que se crea, ' + (g.config.recepcion ?? 8) + ' min de recepción a la hora de la cita y ' + (g.config.recogida ?? 8) + ' min de recogida a la hora prevista (o al pasar a 09 / 10); el resto según la situación (⚙️ Ajustes); reserva ' + g.config.reservaOficina + ' % para lo que no se puede medir.</div>';
      return h;
    }
    function pIA() {
      const ia = st.ia, rs = ia.recos;
      const cab = rs.find(r => r.estado === 'info' && r.tanda !== 'pregunta'), preg = rs.find(r => r.estado === 'info' && r.tanda === 'pregunta');
      const TANDA = { manana: 'de las 7:40', tarde: 'de las 13:30', manual: 'pedida a mano' };
      const hora = iso => new Date(iso).toLocaleString('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
      const nPend = rs.filter(r => r.estado === 'pendiente' && r.texto).length;
      // plegado por defecto: solo la cabecera con cuántas propuestas hay; se abre tocando
      let h = '<div class="vbloque cg-ia' + (st.iaAbierto ? '' : ' plegado') + '"><div class="cg-ia-cab"><button class="cg-ia-tog" data-iatog="1"><b>' + (st.iaAbierto ? '▾' : '▸') + ' 🤖 Supervisión IA</b>' + (nPend ? '<span class="cg-ia-n">' + nPend + ' propuesta' + (nPend > 1 ? 's' : '') + '</span>' : '') + '</button><small>' + (cab ? 'Revisión ' + (TANDA[cab.tanda] || '') + ' · ' + hora(cab.created_at) : 'Aún sin revisiones') + ' · gasto del mes ' + ia.gastoMes.toLocaleString('es-ES') + ' $ de ' + ia.config.limiteMes + ' $' + (ia.config.activo ? '' : ' · <b>apagada</b>') + '</small>' +
        '<button class="bt sec" data-iaan="1"' + (st.iaOcupado ? ' disabled' : '') + '>' + (st.iaOcupado ? '⏳ Pensando…' : '🔄 Analizar ahora') + '</button></div>';
      if (!st.iaAbierto) return h + (cab && cab.resumen ? '<div class="cg-ia-res1" data-iatog="1" title="Toca para ver las propuestas">' + esc(cab.resumen) + '</div>' : '') + '</div>';
      if (!ia.n8n) h += '<small class="pl-sub">⚠️ La conexión con n8n no está configurada: la IA no puede trabajar.</small>';
      if (cab && cab.resumen) h += '<div class="cg-ia-res">' + esc(cab.resumen) + '</div>';
      const pend = rs.filter(r => r.estado === 'pendiente' && r.texto);
      h += pend.map(r => '<div class="cg-reco"><div>' + (r.tanda === 'pregunta' ? '💬 ' : '') + esc(r.texto) + '</div>' +
        (st.iaNo === Number(r.id) ? '<div class="cg-reco-no"><input id="iaMotivo" placeholder="¿Por qué no? (la IA aprende de esto)" maxlength="300"><button class="bt pri" data-iano2="' + r.id + '">Enviar</button><button class="bt sec" data-iano="0">✕</button></div>'
          : '<div class="cg-reco-bt"><button class="bt pri" data-iaok="' + r.id + '">✅ ' + (r.accion ? 'Aplicar' : 'Hecho') + '</button><button class="bt sec" data-iano="' + r.id + '">❌ No</button></div>') + '</div>').join('');
      if (!pend.length && cab) h += '<small class="pl-sub">Sin recomendaciones pendientes.</small>';
      const hechas = rs.filter(r => (r.estado === 'aplicada' || r.estado === 'rechazada') && r.texto).slice(0, 4);
      if (hechas.length) h += '<details class="cg-ia-hist"><summary>Últimas decisiones</summary>' + hechas.map(r => '<small class="pl-sub">' + (r.estado === 'aplicada' ? '✅ ' : '❌ ') + esc(r.texto) + (r.motivo ? ' — <i>' + esc(r.motivo) + '</i>' : '') + (r.resuelto_por ? ' (' + esc(r.resuelto_por) + ')' : '') + '</small>').join('') + '</details>';
      h += '<div class="cg-ia-preg"><input id="iaPreg" placeholder="Pregúntale a la IA: «me entra un embrague para el viernes, ¿quién lo hace?»" maxlength="500"><button class="bt pri" data-iapreg="1"' + (st.iaOcupado ? ' disabled' : '') + '>Preguntar</button></div>';
      if (preg) h += '<div class="cg-ia-res"><small>💬 ' + esc(preg.pregunta) + '</small>' + esc(preg.resumen) + '</div>';
      h += '<details class="cg-ia-notas"' + (st.iaNotas ? ' open' : '') + '><summary data-ianotast="1">📒 Lo aprendido (' + ia.notas.length + ')</summary><small class="pl-sub">Lo que la IA ha aprendido de cómo trabajáis (se repasa cada lunes). Corrige o quita lo que no sea así: lo que escribe o corrige una persona (👤) la IA no lo cambia.</small>' +
        ia.notas.map(n => st.iaEdit === Number(n.id) ? '<div class="cg-nota"><input id="iaNotaEd" value="' + esc(n.texto) + '" maxlength="400"><button class="bt pri" data-ianotag="' + n.id + '">Guardar</button></div>'
          : '<div class="cg-nota"><span>' + (n.origen === 'equipo' ? '👤 ' : '🤖 ') + esc(n.texto) + '</span><button class="bt sec" data-ianotae="' + n.id + '" title="Corregir">✏️</button><button class="bt sec" data-ianotab="' + n.id + '" title="Quitar">✕</button></div>').join('') +
        '<div class="cg-nota"><input id="iaNotaN" placeholder="Añadir algo que deba saber (p. ej. «Las distribuciones las hace Alex»)" maxlength="400"><button class="bt sec" data-ianotan="1">Añadir</button></div>' +
        '<div class="cg-ia-cfg"><label><input type="checkbox" id="iaAct"' + (ia.config.activo ? ' checked' : '') + '> Revisiones automáticas (7:40 y 13:30)</label><label>Modelo <select id="iaMod">' + Object.entries(ia.modelos).map(([k, t]) => '<option value="' + k + '"' + (ia.config.modelo === k ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>' +
        '<label>Tope al mes ($) <input type="number" min="0" max="50" id="iaTope" value="' + ia.config.limiteMes + '"></label><div class="ind-bts"><button class="bt sec" data-iaapr="1">📒 Repasar lo aprendido ahora</button><button class="bt pri" data-iacfg="1">Guardar</button></div></div></details>';
      return h + '</div>';
    }
    async function iaAccion(fn, ok) {
      st.iaOcupado = true; pintar();
      try { const r = await fn(); if (!r.ok) toast(r.error || 'No se pudo'); else if (ok) toast(typeof ok === 'function' ? ok(r) : ok); } finally { st.iaOcupado = false; }
      return cargar();
    }
    function pDiaCg() {
      const g = st.cg, d = st.cgDia, i = g.semana.indexOf(d);
      if (i < 0) return '';
      let h = '<div class="asis-cab"><h3>Detalle · ' + (d === g.hoy ? 'hoy' : nomDia(d)) + '</h3>' + (d >= g.hoy && (gestion || ctx.puede('plan.propio')) ? '<button class="bt sec" data-cgausf="1">➕ ' + (gestion ? 'Ausencia' : 'Apuntar mi ausencia') + '</button>' : '') + '</div><div class="lista"><div class="vbloque">';
      // ausencia por horas (médico, imprevisto…): se apunta aquí y se descuenta de la capacidad de ese día
      const quienes = gestion ? g.equipo.concat((g.oficinaPersonas || []).filter(p => !g.equipo.some(m => m.id === p.id))) : [{ id: ctx.yo.id, nombre: ctx.yo.nombre }]; // el mecánico, solo la suya
      if (st.cgAusF && d >= g.hoy) h += '<div class="cg-ausf"><label>Quién<select id="cgAusU">' + quienes.map(m => '<option value="' + m.id + '">' + esc(m.nombre) + '</option>').join('') + '</select></label>' +
        '<label>De<input type="time" id="cgAusD" value="10:00"></label><label>A<input type="time" id="cgAusH" value="12:00"></label>' +
        '<label>Motivo<select id="cgAusT"><option value="permiso">Permiso (médico…)</option><option value="otro">Imprevisto / otro</option><option value="baja">Baja</option></select></label>' +
        '<label>Nota<input id="cgAusN" maxlength="200" placeholder="Ej.: cita médica"></label><label class="cg-ausdia"><input type="checkbox" id="cgAusDia"> Todo el día</label>' +
        '<div class="ind-bts"><button class="bt pri" data-cgausg="1">Guardar</button><button class="bt sec" data-cgausf="1">Cancelar</button></div></div>';
      if (d < g.hoy) return h + '<small>Día pasado. Lo fichado de verdad está en KPIs y en «Tiempo perdido».</small></div></div>';
      const fil = g.mecanicos.map(m => ({ m, x: m.dias[i] })).filter(f => f.x && !f.x.pasado);
      // oficina «pura» (Alba): su propia línea de tiempo
      const filO = (g.oficinaFilas || []).filter(p => !p.compartido).map(p => ({ m: { id: 'o' + p.id, nombre: p.nombre, ofi: true }, x: p.dias[i] && p.dias[i].linea ? Object.assign({ turno: true }, p.dias[i].linea, { libre: (p.dias[i].libre || 0) }) : { turno: false } })).filter(f => f.x);
      const aM = s => { const p = String(s || '').split(':'); return Number(p[0]) * 60 + Number(p[1] || 0); };
      const todas = fil.concat(filO);
      let ini = Math.min(...todas.filter(f => f.x.turno).map(f => aM(f.x.ini)), 480), fin = Math.max(...todas.filter(f => f.x.turno).map(f => aM(f.x.finTurno)), 960);
      st.tl = { ini, fin, dia: d, i };
      const pos = v => ((aM(v) - ini) / (fin - ini) * 100).toFixed(2) + '%';
      const ancho = (a, b) => ((aM(b) - aM(a)) / (fin - ini) * 100).toFixed(2) + '%';
      let horas = ''; for (let m = Math.ceil(ini / 60) * 60; m < fin; m += 60) horas += '<span style="left:' + ((m - ini) / (fin - ini) * 100).toFixed(2) + '%">' + (m / 60) + ':00</span>';
      h += '<div class="cg-tl"><div class="cg-hrs">' + horas + '</div>';
      for (const { m, x } of todas) {
        if (m.ofi && m === filO[0].m) h += '<div class="cg-sep">Oficina</div>';
        const man = !m.ofi && x.bloques && x.bloques.some(b => b.man);
        h += '<div class="cg-fila"><div class="cg-lab">' + esc(m.nombre) + (m.ofi && x.turno ? '<small class="cg-ol">libre ' + hH(Math.max(0, x.libre || 0)) + '</small>' : '') + (man ? '<button class="lnk cg-auto" data-cgauto="' + m.id + '" title="Quitar el orden puesto a mano">↺ auto</button>' : '') + '</div><div class="cg-pista"' + (m.ofi ? '' : ' data-u="' + m.id + '"') + '>';
        if (x.ausencia) h += '<span class="cg-aus">' + (AUS[x.ausencia] || 'Ausente') + '</span>';
        else if (!x.turno) h += '<span class="cg-aus">No trabaja</span>';
        else {
          for (const b of x.bloques) h += '<span class="cg-b ' + b.tipo + (b.ot && ['taller', 'cita', 'fijo'].includes(b.tipo) ? ' arr" data-ot="' + esc(b.ot) + '" data-u="' + m.id + '" data-desde="' + b.desde : b.aus && (gestion || m.id === ctx.yo.id) ? '" data-ausq="' + b.aus : '') + '" style="left:' + pos(b.desde) + ';width:' + ancho(b.desde, b.hasta) + '" title="' + esc((b.mat ? b.mat + ' · OT ' + (b.num || '') + ' · ' : '') + (b.partes ? b.partes.filter(Boolean).join(' + ') : (b.texto || '')) + ' · ' + b.desde + '–' + b.hasta + (b.hora ? ' (a las ' + b.hora + ')' : '') + (b.ot && ['taller', 'cita', 'fijo'].includes(b.tipo) ? ' · arrástralo para cambiar el orden' : '')) + '">' + (b.man ? '📌 ' : '') + esc((b.mat || '') + ' ' + (b.texto || '')) + '</span>';
          const bt = x.bloques.filter(b => b.tipo !== 'ausente' && (b.tipo !== 'fija' || b.texto.includes('Sacar')));
          const finTrab = bt.length ? bt.reduce((m, b) => b.hasta > m ? b.hasta : m, '00:00') : (d === g.hoy && g.ahora > x.ini ? g.ahora : x.ini);
          const finCap = x.finCap || (() => { const v = aM(x.ini) + x.capDia; return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0'); })();
          if (!m.ofi && x.libre > 0 && aM(finCap) > aM(finTrab)) h += '<span class="cg-b libre" style="left:' + pos(finTrab) + ';width:' + ancho(finTrab, finCap) + '">libre ' + hH(aM(finCap) - aM(finTrab)) + '</span>';
          if (x.reserva > 0) h += '<span class="cg-b reserva" style="left:' + pos(finCap) + ';width:' + ancho(finCap, x.finRes || x.finTurno) + '" title="Reserva para imprevistos"></span>';
        }
        if (d === g.hoy && aM(g.ahora) > ini && aM(g.ahora) < fin) h += '<i class="cg-ahora" style="left:' + pos(g.ahora) + '"></i>';
        h += '</div></div>';
      }
      h += '</div><small class="pl-sub">↔️ Arrastra un trabajo a otra posición (o a otro mecánico) para cambiar el orden. 📌 = orden puesto a mano.</small>';
      const sa = g.sinAsignar[i];
      if (sa && sa.ots.length) h += '<small class="pl-sub"><b>Sin mecánico este día:</b> ' + sa.ots.map(o => esc((o.mat || 'OT ' + o.num) + ' ' + hH(o.min))).join(' · ') + '</small>';
      for (const p of (g.oficinaFilas || [])) { const x = p.dias[i]; if (!x || !x.tareas || !x.tareas.length) continue;
        const cab = '🗂️ ' + esc(p.nombre) + ' (' + hH(x.carga) + ' de ' + hH(x.cap) + ')';
        if (x.linea) h += '<details class="pl-sub cg-oft"><summary><b>' + cab + '</b> · ver tareas</summary>' + x.linea.bloques.map(b => '<div>' + b.desde + ' ' + esc(b.texto) + (b.hora ? ' <small>(a las ' + b.hora + ')</small>' : '') + '</div>').join('') + '</details>';
        else h += '<small class="pl-sub"><b>' + cab + ':</b> ' + x.tareas.map(esc).join(' · ') + '</small>'; }
      if (i === g.semana.indexOf(g.hoy) && g.oficinaSinHueco && g.oficinaSinHueco.length) h += '<small class="pl-sub"><b>⚠️ Oficina sin hueco:</b> ' + g.oficinaSinHueco.slice(0, 30).map(esc).join(' · ') + '</small>';
      return h + '</div></div>';
    }
    function pCochesCg() {
      const g = st.cg, tarde = new Set(g.alertas.filter(a => a.tipo === 'tarde').map(a => a.ot));
      const opts = (c) => '<option value="auto"' + (c.por !== 'app' ? ' selected' : '') + '>Automático' + (c.por !== 'app' && c.respNombre ? ': ' + esc(c.respNombre) + ' (' + c.por + ')' : c.por !== 'app' ? ': sin mecánico' : '') + '</option>' +
        g.equipo.map(m => '<option value="' + m.id + '"' + (c.por === 'app' && c.resp === m.id ? ' selected' : '') + '>' + esc(m.nombre) + '</option>').join('') + '<option value="nadie"' + (c.por === 'app' && !c.resp ? ' selected' : '') + '>Sin mecánico</option>';
      const grupos = [['taller', '🔧 Trabajo de taller'], ['cita', '📅 Citas'], ['oficina', '🗂️ Solo oficina'], ['espera', '⏸️ En el taller, parados (sin carga)']];
      const TAR = { presupuesto: 'presupuesto', avisar: 'avisar al cliente', entrega: 'entrega', facturar: 'facturar', informe: 'informe' };
      let h = '<div class="asis-cab"><h3>Coches y asignación</h3></div>';
      for (const [k, t] of grupos) {
        const cs = g.coches.filter(c => c.tipo === k); if (!cs.length) continue;
        h += '<div class="pl-gr">' + t + ' · ' + cs.length + '</div><div class="lista">' + cs.map(c => '<div class="vbloque cg-coche' + (tarde.has(c.id) ? ' tarde' : '') + '"><div class="cg-coche-a"><div><b>' + esc(c.mat || '') + '</b> <small>OT ' + esc(c.num || '') + ' · ' + esc(c.vehiculo) + (c.llave ? ' · 🔑 ' + esc(c.llave) : '') + '</small>' +
          '<small>' + esc(c.sitNombre) + (c.entrada ? ' · entra ' + fDH(c.entrada) : '') + (c.entrega ? ' · entrega ' + fDH(c.entrega) : ' · sin fecha de entrega') + '</small>' +
          (k !== 'espera' && k !== 'oficina' && !c.sinTiempo ? '<small>' + (c.fin === 'hecho' ? 'Trabajo hecho' : c.fin ? 'Se termina: <b' + (tarde.has(c.id) ? ' style="color:var(--rojo)"' : '') + '>' + fDH(c.fin) + '</b>' : c.pend ? '<b style="color:var(--rojo)">No cabe en las próximas semanas</b>' : '') + '</small>' : '') + '</div>' +
          '<div class="cg-tiempo">' + (k === 'oficina' ? '<b>' + c.oficinaMin + ' min</b><small>' + (TAR[c.oficinaTarea] || 'oficina') + '</small>' : k === 'espera' ? '' : c.por === 'pruebas' ? '<b>' + hH(c.pend) + '</b><small>prueba / lavado</small>' : c.conTiempos ? '<b>' + hH(c.pend) + '</b><small>de ' + hH(c.previsto) + '</small>' : '<label><input type="number" min="0" step="0.5" inputmode="decimal" placeholder="h" data-cgmin="' + esc(c.id) + '" value="' + (c.minutosApp ? Math.round(c.minutosApp / 6) / 10 : '') + '"><small>' + (c.sinTiempo ? '❔ sin tiempos' : 'h (app)') + '</small></label>') + '</div></div>' +
          ((k === 'taller' || k === 'cita') && c.por !== 'pruebas' ? '<div class="cg-div">' + (c.dividir ? '<button class="bt pri" data-cgdiv="' + esc(c.id) + '|0">✂️ Desmontar / montar</button><label>Montar a las <select data-cgesp="' + esc(c.id) + '">' + [[2, '2 h'], [4, '4 h'], [24, '1 día'], [48, '2 días'], [72, '3 días'], [120, '5 días'], [168, '7 días']].map(([v, t]) => '<option value="' + v + '"' + (c.esperaH === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
            '<small>' + (c.desmontado ? 'Ya desmontado: queda el montaje' : 'Mitad para desmontar, mitad para montar') + (c.montarDesde ? ' · montaje desde ' + fDH(c.montarDesde) : '') + '</small>'
            : '<button class="bt sec" data-cgdiv="' + esc(c.id) + '|1" title="El trabajo se hace en dos veces: desmontar y, pasado un tiempo, montar">✂️ Desmontar / montar</button>') + '</div>' : '') +
          (k === 'oficina' || k === 'espera' ? '' : c.por === 'pruebas' ? '<small class="pl-sub">Prueba / lavado: ' + esc(c.respNombre || 'sin mecánico de pruebas') + '</small>' : '<select data-cgresp="' + esc(c.id) + '">' + opts(c) + '</select>') + '</div>').join('') + '</div>';
      }
      return h;
    }
    function pConfigCg() {
      const c = st.cg.config;
      let h = '<details class="vbloque cg-cfg"' + (st.cgCfg ? ' open' : '') + '><summary data-cgcfgt="1">⚙️ Ajustes de la carga</summary>';
      h += '<label>Reserva del taller para imprevistos (%) <input type="number" min="0" max="60" id="cgRes" value="' + c.reserva + '"></label>' +
        '<label>Reserva de oficina para lo que no se puede medir (%) <input type="number" min="0" max="60" id="cgResO" value="' + c.reservaOficina + '"></label>' +
        '<label>🗂️ Preparar la cita (material, presupuesto…), el día que se crea (min) <input type="number" min="0" max="120" id="cgPrep" value="' + (c.prepCita ?? 10) + '"></label>' +
        '<label>📥 Recepción del coche, a la hora de la cita (min) <input type="number" min="0" max="120" id="cgRecep" value="' + (c.recepcion ?? 8) + '"></label>' +
        '<label>🔑 Recogida, a la hora prevista o al pasar a 09 / 10 (min) <input type="number" min="0" max="120" id="cgRecog" value="' + (c.recogida ?? 8) + '"></label>' +
        '<label>Plazas del taller (coches que caben) <input type="number" min="1" max="200" id="cgPlz" value="' + c.plazas + '"></label>' +
        '<label>De ellas, elevadores (salen primero en el plano del taller) <input type="number" min="0" max="50" id="cgElev" value="' + (c.elevadores ?? 4) + '"></label>' +
        '<label><span><input type="checkbox" id="cgSacOn"' + (c.fijas.sacar.activo ? ' checked' : '') + '> 🚗 Sacar coches: quien entra a las</span><span><input type="time" id="cgSacH" value="' + esc(c.fijas.sacar.hora) + '" style="width:110px"> <input type="number" min="0" max="120" id="cgSacM" value="' + c.fijas.sacar.min + '"> min</span></label>' +
        '<label><span><input type="checkbox" id="cgMetOn"' + (c.fijas.meter.activo ? ' checked' : '') + '> 🅿️ Meter coches: los mecánicos, antes de salir</span><span><input type="number" min="0" max="120" id="cgMetM" value="' + c.fijas.meter.min + '"> min</span></label>' +
        '<label>Máximo de oficina al día para quien también está en el taller (min) <input type="number" min="0" max="600" id="cgOfMax" value="' + c.oficinaMaxCompartido + '"></label>' +
        '<label>Mecánico de prueba / lavado (08) <select id="cgMecPr"><option value="">Automático (José)</option>' + st.cg.equipo.map(m => '<option value="' + m.id + '"' + (Number(c.mecPruebas) === m.id ? ' selected' : '') + '>' + esc(m.nombre) + '</option>').join('') + '</select></label>' +
        '<div class="cg-sits"><small>Qué hace cada situación de GemiCar (en el taller = cuenta como coche en el taller en toda la app; «solo Alba» = esa tarea no pasa al tiempo de quien también está en el taller)</small><table><tr><th>Situación</th><th>En taller</th><th>Taller</th><th>Oficina</th><th>min</th><th>Solo Alba</th></tr>' +
        st.cg.reglas.map(r => '<tr data-sit="' + esc(r.id) + '"><td>' + esc(r.nombre) + '</td><td><input type="checkbox" data-k="taller"' + (r.taller ? ' checked' : '') + '></td>' +
          '<td><select data-k="mec">' + [['no', '—'], ['ot', 'Trabajo de la OT'], ['pruebas', 'Prueba / lavado']].map(([v, t]) => '<option value="' + v + '"' + (r.mec === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></td>' +
          '<td><select data-k="ofi">' + [['no', '—'], ['ciclo', 'Recepción + presupuesto + entrega'], ['presupuesto', 'Presupuesto'], ['avisar', 'Avisar al cliente'], ['entrega', 'Entrega'], ['facturar', 'Facturar'], ['informe', 'Informe']].map(([v, t]) => '<option value="' + v + '"' + (r.ofi === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></td>' +
          '<td><input type="number" min="0" max="240" data-k="min" value="' + (r.min || 0) + '"></td><td><input type="checkbox" data-k="alba"' + (r.alba ? ' checked' : '') + '></td></tr>').join('') + '</table></div>' +
        '<div><small>Mecánicos que cuentan en la carga</small>' + st.cg.oficinaPosibles.map(p => '<label class="pa-chk"><input type="checkbox" data-cgmec="' + p.id + '"' + (st.cg.equipo.some(x => x.id === p.id) ? ' checked' : '') + '> ' + esc(p.nombre) + '</label>').join('') + '</div>' +
        '<div><small>Personas de oficina</small>' + st.cg.oficinaPosibles.map(p => '<label class="pa-chk"><input type="checkbox" data-cgofi="' + p.id + '"' + (st.cg.oficinaPersonas.some(x => x.id === p.id) ? ' checked' : '') + '> ' + esc(p.nombre) + '</label>').join('') + '</div>' +
        '<div class="ind-bts"><button class="bt pri" data-cgguardar="1">Guardar</button></div></details>';
      return h;
    }

    // ---------- Reparto ----------
    function tarjetaMec(m, editable) {
      const t = m.turno;
      let h = '<div class="vbloque pl-mec"><div class="pl-mec-cab"><b>' + esc(m.nombre) + '</b><small>' +
        (t.ausencia ? AUS[t.ausencia] || 'Ausente' : t.libre ? 'Libre' : (t.entrada ? t.entrada + '–' + t.salida + ' · ' : '') + H(m.capacidad)) + '</small></div>';
      if (m.capacidad) h += barra(m.asignado, m.capacidad) + '<small class="pl-sub">Asignado ' + H(m.asignado) + ' de ' + H(m.capacidad) + ' · ' + (m.capacidad - m.asignado >= 0 ? 'libre ' + H(m.capacidad - m.asignado) : '<b style="color:var(--rojo)">se pasa ' + H(m.asignado - m.capacidad) + '</b>') +
        (st.dia <= st.d.hoy && (m.fichadoOT || m.fichadoNP) ? ' · fichado ' + H(m.fichadoOT) + (m.fichadoNP ? ' + ' + H(m.fichadoNP) + ' sin OT' : '') : '') + '</small>';
      if (!m.asignaciones.length) h += '<small class="pl-vacio">' + (editable ? 'Sin trabajo asignado' : 'Hoy no tienes trabajo asignado en la planificación. Mira «Mis coches» en Taller.') + '</small>';
      h += m.asignaciones.map(a => '<div class="pl-asig' + (a.cerrada ? ' cerrada' : a.pend === 0 && a.hecho ? ' hecha' : '') + '"><div><b>' + esc(a.mat || '') + '</b> <small>OT ' + esc(a.num || '') + ' · ' + esc(a.vehiculo || a.sit) + '</small><span>' + esc(a.texto) + '</span>' +
        '<small>' + (a.cerrada ? 'OT cerrada en GemiCar' : a.hecho != null && a.hecho ? 'Fichado ' + H(a.hecho) + ' · queda ' + H(a.pend) : 'Previsto ' + H(a.min)) + (a.nota ? ' · ' + esc(a.nota) : '') + '</small></div>' +
        (editable ? '<div class="pl-acc"><select data-mover="' + a.id + '" title="Pasar a otro mecánico"><option value="">↔</option>' + st.d.mecanicos.filter(x => x.id !== m.id).map(x => '<option value="' + x.id + '">' + esc(x.nombre) + '</option>').join('') + '<option value="manana">Mañana</option></select><button class="bt sec" data-quitar="' + a.id + '" title="Quitar">✕</button></div>' : '') + '</div>').join('');
      return h + '</div>';
    }
    function pReparto() {
      const d = st.d;
      if (!d.verTodo) {
        const m = d.mecanicos[0];
        return '<div class="asis-cab"><h3>' + (st.dia === d.hoy ? 'Mi día' : nomDia(st.dia)) + '</h3></div><div class="lista">' + (m ? tarjetaMec(m, false) : '') + '</div><div class="ay-pie">Para empezar un trabajo, ve a «Taller» y pulsa en el coche. Oficina reparte el trabajo desde aquí.</div>';
      }
      const cap = d.mecanicos.reduce((a, m) => a + m.capacidad, 0), asig = d.mecanicos.reduce((a, m) => a + m.asignado, 0);
      const sinAsig = d.pendientes.filter(o => o.tipo !== 'espera').reduce((a, o) => a + o.sinAsignar, 0);
      let h = '<div class="ind-cards"><div class="ind-card"><small>Horas de taller ' + (st.dia === d.hoy ? 'hoy' : nomDia(st.dia)) + '</small><b>' + H(cap) + '</b><small>' + d.mecanicos.filter(m => m.capacidad).length + ' mecánicos</small></div>' +
        '<div class="ind-card"><small>Asignado</small><b>' + H(asig) + '</b>' + barra(asig, cap) + '</div>' +
        '<div class="ind-card"><small>Pendiente sin asignar</small><b>' + H(sinAsig) + '</b><small>' + d.pendientes.filter(o => o.tipo !== 'espera').length + ' coches</small></div></div>';
      if (st.dia >= d.hoy) h += '<div class="ind-bts"><button class="bt pri" data-proponer="1">✨ Proponer reparto</button></div>';
      if (st.prop) {
        h += '<div class="asis-cab"><h3>Propuesta de reparto</h3></div><div class="lista"><div class="vbloque">' + (st.prop.length ? st.prop.map((x, i) => '<label class="pa-chk"><input type="checkbox" data-pi="' + i + '" checked> <b>' + esc(x.mat || '') + '</b> OT ' + esc(x.num || '') + ' → <b>' + esc(x.nombre) + '</b> · ' + H(x.min) + ' <small>(' + esc(x.motivo) + ')</small></label>').join('') +
          '<div class="ind-bts"><button class="bt sec" data-propcancel="1">Cancelar</button><button class="bt pri" data-propok="1">Asignar lo marcado</button></div>' : '<small>No hay nada que repartir con hueco libre.</small><div class="ind-bts"><button class="bt sec" data-propcancel="1">Cerrar</button></div>') + '</div></div>';
      }
      h += '<div class="asis-cab"><h3>Mecánicos</h3></div><div class="pl-grid">' + d.mecanicos.map(m => tarjetaMec(m, st.dia >= d.hoy)).join('') + '</div>';
      const grupos = [['taller', '🔧 En el taller'], ['cita', '📅 Citas'], ['espera', '⏸️ En espera (recambio / presupuesto)']];
      h += '<div class="asis-cab"><h3>Trabajo sin asignar</h3></div>';
      if (!d.pendientes.length) h += '<div class="vacio"><b>👍</b>Todo el trabajo pendiente está asignado.</div>';
      for (const [k, t] of grupos) {
        const os = d.pendientes.filter(o => o.tipo === k); if (!os.length) continue;
        h += '<div class="pl-gr">' + t + ' · ' + os.length + '</div><div class="lista">' + os.map(o => pendiente(o)).join('') + '</div>';
      }
      h += '<div class="ay-pie">El tiempo previsto sale de las líneas de trabajo de la OT en GemiCar, menos lo que ya se ha fichado. La capacidad, del turno de cada mecánico en Jornada, quitando festivos y ausencias. Al asignar para hoy, el mecánico recibe un aviso en el móvil.</div>';
      return h;
    }
    function pendiente(o) {
      const atras = o.entrega && o.entrega < st.d.hoy, hoyE = o.entrega === st.dia;
      const opts = st.d.mecanicos.filter(m => m.capacidad).map(m => '<option value="' + m.id + '">' + esc(m.nombre) + ' · libre ' + H(m.capacidad - m.asignado) + ((m.situaciones || []).map(String).includes(String(o.sit)) ? ' ★' : '') + '</option>').join('');
      const abierta = st.abierta === o.id, editable = st.dia >= st.d.hoy;
      let h = '<div class="vbloque pl-ot"><div class="pl-ot-cab" data-abrir="' + esc(o.id) + '"><div><b>' + esc(o.mat || '') + '</b> <small>OT ' + esc(o.num || '') + ' · ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>' +
        '<small>' + esc(o.sitNombre) + (o.entrega ? ' · entrega <span style="color:' + (atras ? 'var(--rojo)' : hoyE ? 'var(--ambar)' : 'inherit') + '">' + fD(o.entrega) + (atras ? ' (atrasado)' : '') + '</span>' : '') + (o.tipo === 'cita' && o.entrada ? ' · cita ' + fD(o.entrada.slice(0, 10)) : '') + '</small></div>' +
        '<span class="pl-min">' + (o.lineas.length ? H(o.sinAsignar) : '<small>sin tiempos</small>') + '</span></div>';
      if (editable) h += '<div class="pl-asignar"><select data-asig="' + esc(o.id) + '"><option value="">Asignar la OT a…</option>' + opts + '</select></div>';
      if (abierta) h += '<div class="pl-lineas">' + (o.averia ? '<small>' + esc(o.averia) + '</small>' : '') + o.lineas.map(l => '<div class="pl-linea' + (l.asignada ? ' asignada' : '') + '"><span>' + esc(l.t) + '</span><small>' + H(l.m) + (l.hecho ? ' · fichado ' + H(l.hecho) : '') + (l.asignada ? ' · asignada' : '') + '</small>' +
        (editable && !l.asignada && l.pend > 0 ? '<select data-asigl="' + esc(o.id) + '|' + esc(l.id) + '"><option value="">A…</option>' + st.d.mecanicos.filter(m => m.capacidad).map(m => '<option value="' + m.id + '">' + esc(m.nombre) + '</option>').join('') + '</select>' : '') + '</div>').join('') + '</div>';
      return h + '</div>';
    }

    // ---------- Tiempo perdido ----------
    function pPerdido() {
      const p = st.p, t = p.total;
      let h = '<div class="ind-fil"><input type="date" id="plD" value="' + p.desde + '"><input type="date" id="plH" value="' + p.hasta + '"><button class="bt sec" data-perver="1">Ver</button></div>';
      h += '<div class="ind-kpis eco-kpis"><div class="ind-kpi"><i>🧍</i><small>Presencia</small><b>' + H(t.presencia) + '</b><em>' + fD(p.desde) + ' – ' + fD(p.hasta) + '</em></div>' +
        '<div class="ind-kpi"><i>🔧</i><small>Fichado en OT</small><b>' + H(t.ot) + '</b><em>ocupación ' + P(t.ocupacion) + '</em></div>' +
        '<div class="ind-kpi"><i>⏳</i><small>Sin fichar</small><b style="color:' + (t.sinFichar > t.presencia * 0.15 ? 'var(--rojo)' : 'inherit') + '">' + H(t.sinFichar) + '</b><em>' + P(t.presencia ? Math.round(t.sinFichar / t.presencia * 1000) / 10 : null) + ' de la presencia · sin OT ' + H(t.np) + '</em></div></div>';
      h += '<div class="ind-tabla"><table><tr><th>Mecánico</th><th>Presencia</th><th>En OT</th><th>Sin OT</th><th>Sin fichar</th><th>Ocupación</th><th>Cierres auto.</th></tr>' +
        p.personas.map(x => '<tr><td><b>' + esc(x.nombre) + '</b>' + (x.origenPresencia === 'turno' ? ' <small title="Algún día sin fichar la jornada: se usa su turno">*</small>' : '') + '</td><td>' + H(x.presencia) + '</td><td>' + H(x.ot) + '</td><td>' + H(x.np) + (x.np_por.length ? '<br><small>' + x.np_por.slice(0, 3).map(n => esc(n.k) + ' ' + H(n.min)).join(' · ') + '</small>' : '') + '</td><td><b style="color:' + (x.sinFichar > x.presencia * 0.15 ? 'var(--rojo)' : 'inherit') + '">' + H(x.sinFichar) + '</b></td><td>' + P(x.ocupacion) + '</td><td>' + (x.autoCierres || '—') + '</td></tr>').join('') + '</table></div>';
      if (p.npTotal.length) { const max = p.npTotal[0].min || 1; h += '<div class="asis-cab"><h3>Tiempo sin OT por motivo</h3></div><div class="lista"><div class="vbloque"><div class="ind-rank">' + p.npTotal.map(n => '<div class="ind-rank-f eco-rank"><span>' + esc(n.k) + '</span><div class="ind-rank-b"><i style="width:' + n.min / max * 100 + '%;background:var(--ambar)"></i></div><b>' + H(n.min) + '</b></div>').join('') + '</div></div></div>'; }
      if (p.semana.length) h += '<div class="asis-cab"><h3>Por día de la semana</h3></div><div class="ind-tabla"><table><tr><th>Día</th><th>Presencia</th><th>En OT</th><th>Ocupación</th></tr>' + p.semana.map(s => '<tr><td>' + DL[s.dow] + '</td><td>' + H(s.presencia) + '</td><td>' + H(s.ot) + '</td><td><b>' + P(s.ocupacion) + '</b></td></tr>').join('') + '</table></div>';
      if (p.peoresDias.length) h += '<div class="asis-cab"><h3>Días con más tiempo sin fichar</h3></div><div class="ind-tabla"><table><tr><th>Día</th><th>Mecánico</th><th>Presencia</th><th>En OT</th><th>Sin OT</th><th>Sin fichar</th></tr>' + p.peoresDias.map(x => '<tr><td>' + DS[dowDe(x.dia)] + ' ' + fD(x.dia) + '</td><td>' + esc(x.nombre) + '</td><td>' + H(x.presencia) + (x.origen === 'turno' ? ' <small>(turno)</small>' : '') + '</td><td>' + H(x.ot) + '</td><td>' + H(x.np) + '</td><td><b>' + H(x.sinFichar) + '</b></td></tr>').join('') + '</table></div>';
      if (p.exceso.length) h += '<div class="asis-cab"><h3>Trabajos que se pasan del tiempo previsto</h3></div><div class="ind-tabla"><table><tr><th>Coche</th><th>Trabajo</th><th>Previsto</th><th>Fichado</th><th>De más</th><th>Quién</th></tr>' + p.exceso.map(x => '<tr><td>' + esc(x.mat || '') + ' <small>OT ' + esc(x.ot || '') + '</small></td><td>' + esc(x.linea || '') + '</td><td>' + H(x.objetivo) + '</td><td>' + H(x.min) + '</td><td style="color:var(--rojo)"><b>+' + H(x.exceso) + '</b></td><td>' + esc(x.quien) + '</td></tr>').join('') + '</table></div>';
      h += '<div class="ay-pie">Presencia = jornada fichada (entrada a salida, sin pausas); si ese día no fichó la jornada, su turno (*). Sin fichar = presencia − fichado en OT − fichado sin OT: tiempo en el taller que no está en ningún trabajo. Solo días ya terminados.</div>';
      return h;
    }

    // ---------- Turnos y demanda ----------
    function pDemanda() {
      const d = st.dem;
      const max = Math.max(1, ...d.dias.map(x => Math.max(x.capacidad, x.carga)));
      let h = '<div class="lista"><div class="vbloque"><small>Para cada día: horas de los mecánicos según su turno (quitando ausencias) frente al trabajo que ya hay: lo asignado, las citas y las OT con entrega ese día que aún no están asignadas. El primer día suma además lo atrasado.' + (d.espera.ots ? ' En espera de recambio o presupuesto: ' + d.espera.ots + ' coches (' + H(d.espera.min) + '), no cuentan.' : '') + '</small></div></div>';
      h += '<div class="lista">' + d.dias.map(x => {
        const est = !x.capacidad ? 'Sin turno' : x.carga > x.capacidad * 1.1 ? '🔴 Falta gente' : x.carga < x.capacidad * 0.6 ? '🟡 Sobra tiempo' : '🟢 Equilibrado';
        return '<div class="vbloque pl-dem"><div class="pl-mec-cab"><b>' + DL[x.dow] + ' ' + fD(x.dia) + '</b><small>' + est + '</small></div>' +
          '<div class="pl-dem-b"><span>Capacidad</span><div class="ind-rep-b"><i style="width:' + x.capacidad / max * 100 + '%;background:var(--azul)"></i></div><b>' + H(x.capacidad) + '</b></div>' +
          '<div class="pl-dem-b"><span>Trabajo</span><div class="ind-rep-b"><i style="width:' + x.carga / max * 100 + '%;background:' + (x.carga > x.capacidad * 1.1 ? 'var(--rojo)' : 'var(--ambar)') + '"></i></div><b>' + H(x.carga) + '</b></div>' +
          '<small class="pl-sub">' + [x.asignado ? 'asignado ' + H(x.asignado) : '', x.citas ? x.citas + ' citas' + (x.citasSinTiempo ? ' (' + x.citasSinTiempo + ' sin tiempos)' : '') : '', x.entregas ? x.entregas + ' entregas' : '', x.atrasado ? 'atrasado ' + H(x.atrasado) : ''].filter(Boolean).join(' · ') + '</small>' +
          (x.ausentes.length ? '<small class="pl-sub">Ausentes: ' + x.ausentes.map(esc).join(', ') + '</small>' : '') + (x.libres.length ? '<small class="pl-sub">Libran: ' + x.libres.map(esc).join(', ') + '</small>' : '') +
          '<small class="pl-sub">' + x.personas.filter(p => p.min).map(p => esc(p.nombre) + ' ' + (p.entrada ? p.entrada + '–' + p.salida : H(p.min)) + (p.parciales || []).map(a => ' (🩺 fuera ' + a.desde + '–' + a.hasta + ')').join('')).join(' · ') + '</small></div>';
      }).join('') + '</div>';
      h += '<div class="ay-pie">Las citas sin líneas de trabajo en GemiCar no suman tiempo: si se meten los trabajos al dar la cita, la previsión es mucho mejor. Para mover turnos o ausencias: Jornada (horarios) e Indicadores (ausencias).</div>';
      return h;
    }

    function pintar() {
      let h = cabecera();
      h += st.vista === 'carga' ? pCarga() : st.vista === 'reparto' ? pReparto() : st.vista === 'perdido' ? pPerdido() : pDemanda();
      el.innerHTML = h;
    }

    async function asignar(lista) {
      const r = await api('POST', '/api/plan/asignar', { dia: st.dia, lista });
      if (!r.ok) { toast(r.error || 'No se pudo asignar'); return cargar(); }
      toast('Asignado: ' + r.lineas + ' trabajo' + (r.lineas === 1 ? '' : 's') + ' · ' + H(r.min) + (r.errores && r.errores.length ? ' (' + r.errores.length + ' no se pudieron)' : ''));
      return cargar();
    }
    const onClick = async e => {
      const ia = e.target.closest('[data-iatog],[data-iaan],[data-iaok],[data-iano],[data-iano2],[data-iapreg],[data-ianotast],[data-ianotae],[data-ianotab],[data-ianotag],[data-ianotan],[data-iacfg],[data-iaapr]');
      if (ia) {
        const d = ia.dataset, val = id => (el.querySelector('#' + id) || {}).value || '';
        if (d.iaan) { st.iaAbierto = true; } if (d.iaan) return iaAccion(() => api('POST', '/api/plan/ia/analizar'), r => '🤖 ' + r.recomendaciones + ' recomendaciones');
        if (d.iaok) return iaAccion(() => api('POST', '/api/plan/ia/reco/' + d.iaok, { accion: 'aplicar' }), '✅ Hecho');
        if (d.iano !== undefined) { st.iaNo = Number(d.iano) || null; pintar(); const x = el.querySelector('#iaMotivo'); if (x) x.focus(); return; }
        if (d.iano2) { const motivo = val('iaMotivo'); st.iaNo = null; return iaAccion(() => api('POST', '/api/plan/ia/reco/' + d.iano2, { accion: 'rechazar', motivo }), 'Anotado: la IA lo tendrá en cuenta'); }
        if (d.iapreg) { const p = val('iaPreg').trim(); if (!p) return; return iaAccion(() => api('POST', '/api/plan/ia/preguntar', { pregunta: p })); }
        if (d.iatog) { st.iaAbierto = !st.iaAbierto; return pintar(); }
        if (d.ianotast) { e.preventDefault(); st.iaNotas = !st.iaNotas; return pintar(); }
        if (d.ianotae) { st.iaEdit = Number(d.ianotae); return pintar(); }
        if (d.ianotag) { const texto = val('iaNotaEd'); st.iaEdit = null; return iaAccion(() => api('PUT', '/api/plan/ia/notas/' + d.ianotag, { texto }), 'Nota corregida'); }
        if (d.ianotab) return iaAccion(() => api('DELETE', '/api/plan/ia/notas/' + d.ianotab), 'Nota quitada');
        if (d.ianotan) { const tx = val('iaNotaN').trim(); if (!tx) return; return iaAccion(() => api('POST', '/api/plan/ia/notas', { texto: tx }), 'Nota añadida'); }
        if (d.iaapr) return iaAccion(() => api('POST', '/api/plan/ia/aprender'), r => '📒 ' + r.notas + ' notas aprendidas');
        if (d.iacfg) { const b = { activo: el.querySelector('#iaAct').checked, modelo: val('iaMod'), limiteMes: val('iaTope') }; return iaAccion(() => api('PUT', '/api/plan/ia/config', b), 'Guardado'); }
      }
      const af = e.target.closest('[data-cgausf],[data-cgausg],[data-ausq]');
      if (af) {
        if (af.dataset.cgausf) { st.cgAusF = !st.cgAusF; return pintar(); }
        if (af.dataset.ausq) { if (!confirm('¿Quitar esta ausencia? Vuelve a contar ese tiempo de trabajo.')) return; const r = await api('DELETE', '/api/indicadores/ausencias/' + af.dataset.ausq); toast(r.ok ? 'Ausencia quitada' : r.error || 'No se pudo'); return cargar(); }
        const v = id => el.querySelector('#' + id).value, todo = el.querySelector('#cgAusDia').checked;
        const r = await api('POST', '/api/indicadores/ausencias', { user_id: Number(v('cgAusU')), tipo: v('cgAusT'), desde: st.cgDia, hasta: st.cgDia, hora_desde: todo ? '' : v('cgAusD'), hora_hasta: todo ? '' : v('cgAusH'), nota: v('cgAusN') });
        toast(r.ok ? (gestion ? 'Ausencia apuntada: se descuenta de su tiempo' : 'Ausencia apuntada. La oficina recibe un aviso') : r.error || 'No se pudo'); if (r.ok) st.cgAusF = false; return cargar();
      }
      const au = e.target.closest('[data-cgauto]');
      if (au) {
        const uid = Number(au.dataset.cgauto), g = st.cg;
        const ots = [...new Set([...g.coches.filter(c => c.orden != null && c.resp === uid).map(c => c.id), ...g.mecanicos.filter(m => m.id === uid).flatMap(m => m.dias.flatMap(x => ((x && x.bloques) || []).filter(b => b.man).map(b => b.ot)))])];
        if (!ots.length) return;
        const r = await api('POST', '/api/plan/carga/orden', { limpiar: ots }); toast(r.ok ? 'Vuelve al orden automático' : r.error || 'No se pudo'); return cargar();
      }
      const dv = e.target.closest('[data-cgdiv]');
      if (dv) { const [ot, on] = dv.dataset.cgdiv.split('|'); const r = await api('POST', '/api/plan/carga/ot/' + encodeURIComponent(ot), { dividir: on === '1' }); if (!r.ok) toast(r.error || 'No se pudo'); return cargar(); }
      const c = e.target.closest('[data-cgsem],[data-cdia],[data-cgguardar],[data-cgcfgt]');
      if (c) {
        if (c.dataset.cgsem) { st.cgDesde = c.dataset.cgsem; st.cgDia = ''; return cargar(); }
        if (c.dataset.cdia) { st.cgDia = c.dataset.cdia; pintar(); const x = el.querySelector('.cg-tl'); if (x) x.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
        if (c.dataset.cgcfgt) { st.cgCfg = !st.cgCfg; return; }
        if (c.dataset.cgguardar) { const v = id => el.querySelector('#' + id).value; const r = await api('PUT', '/api/plan/carga/config', { reserva: v('cgRes'), reservaOficina: v('cgResO'), prepCita: v('cgPrep'), recepcion: v('cgRecep'), recogida: v('cgRecog'), plazas: v('cgPlz'), elevadores: v('cgElev'), oficinaMaxCompartido: v('cgOfMax'), fijas: { sacar: { activo: el.querySelector('#cgSacOn').checked, hora: v('cgSacH'), min: v('cgSacM') }, meter: { activo: el.querySelector('#cgMetOn').checked, min: v('cgMetM') } }, mecPruebas: v('cgMecPr') || null, situaciones: Object.fromEntries([...el.querySelectorAll('[data-sit]')].map(tr => { const g = k => tr.querySelector('[data-k="' + k + '"]'); return [tr.dataset.sit, { taller: g('taller').checked, mec: g('mec').value, ofi: g('ofi').value, min: g('min').value, alba: g('alba').checked }]; })), mecanicos: [...el.querySelectorAll('[data-cgmec]')].filter(x => x.checked).map(x => Number(x.dataset.cgmec)), oficina: [...el.querySelectorAll('[data-cgofi]')].filter(x => x.checked).map(x => Number(x.dataset.cgofi)) }); toast(r.ok ? 'Ajustes guardados' : (r.error || 'No se pudo')); return cargar(); }
      }
      const t = e.target.closest('[data-v],[data-dia],[data-quitar],[data-proponer],[data-propok],[data-propcancel],[data-abrir],[data-perver]'); if (!t) return;
      if (t.dataset.v) { st.vista = t.dataset.v; st.prop = null; return cargar(); }
      if (t.dataset.dia) { st.dia = t.dataset.dia; st.prop = null; return cargar(); }
      if (t.dataset.abrir) { st.abierta = st.abierta === t.dataset.abrir ? null : t.dataset.abrir; return pintar(); }
      if (t.dataset.quitar) { const r = await api('DELETE', '/api/plan/asignacion/' + t.dataset.quitar); if (!r.ok) toast(r.error || 'No se pudo'); return cargar(); }
      if (t.dataset.proponer) { const r = await api('POST', '/api/plan/proponer', { dia: st.dia }); if (!r.ok) return toast(r.error || 'No se pudo'); st.prop = r.propuesta; return pintar(); }
      if (t.dataset.propcancel) { st.prop = null; return pintar(); }
      if (t.dataset.propok) { const sel = [...el.querySelectorAll('[data-pi]')].filter(x => x.checked).map(x => st.prop[Number(x.dataset.pi)]); st.prop = null; if (!sel.length) return pintar(); return asignar(sel.map(x => ({ user_id: x.user_id, ot_id: x.ot }))); }
      if (t.dataset.perver) { st.perDesde = el.querySelector('#plD').value; st.perHasta = el.querySelector('#plH').value; return cargar(); }
    };
    const onChange = async e => {
      const t = e.target;
      if (t.dataset.cgfecha) { if (t.value) { st.cgDesde = t.value; st.cgDia = t.value; return cargar(); } return; }
      if (t.dataset.cgesp) { const r = await api('POST', '/api/plan/carga/ot/' + encodeURIComponent(t.dataset.cgesp), { espera_h: Number(t.value) }); if (!r.ok) toast(r.error || 'No se pudo'); return cargar(); }
      if (t.dataset.cgresp) { const r = await api('POST', '/api/plan/carga/ot/' + encodeURIComponent(t.dataset.cgresp), { user_id: t.value }); if (!r.ok) toast(r.error || 'No se pudo'); return cargar(); }
      if (t.dataset.cgmin !== undefined) { const h = parseFloat(String(t.value).replace(',', '.')); const r = await api('POST', '/api/plan/carga/ot/' + encodeURIComponent(t.dataset.cgmin), { minutos: t.value === '' ? null : Math.round((h || 0) * 60) }); if (!r.ok) toast(r.error || 'No se pudo'); return cargar(); }
      if (t.dataset.fdia) { if (t.value) { st.dia = t.value; st.prop = null; return cargar(); } return; }
      if (t.dataset.asig && t.value) return asignar([{ user_id: Number(t.value), ot_id: t.dataset.asig }]);
      if (t.dataset.asigl && t.value) { const [ot, l] = t.dataset.asigl.split('|'); return asignar([{ user_id: Number(t.value), ot_id: ot, linea_id: l }]); }
      if (t.dataset.mover && t.value) {
        const b = t.value === 'manana' ? { dia: sumaDias(st.dia, 1) } : { user_id: Number(t.value) };
        const r = await api('POST', '/api/plan/asignacion/' + t.dataset.mover, b); if (!r.ok) toast(r.error || 'No se pudo'); return cargar();
      }
    };
    // ---- Arrastrar trabajos en la barra de tiempo (Carga → detalle del día) ----
    const aMin = s => { const p = String(s || '').split(':'); return Number(p[0]) * 60 + Number(p[1] || 0); };
    // orden actual de los trabajos de un mecánico desde hoy: OT por orden de aparición
    function secuencia(uid) {
      const g = st.cg, m = g.mecanicos.find(x => x.id === uid), out = [], diaDe = {};
      if (!m) return { out, diaDe };
      m.dias.forEach((x, i) => { if (!x || x.pasado || g.semana[i] < g.hoy) return; for (const b of (x.bloques || []).slice().sort((a, b) => aMin(a.desde) - aMin(b.desde))) if (b.ot && ['taller', 'cita', 'fijo'].includes(b.tipo) && !out.includes(b.ot)) { out.push(b.ot); diaDe[b.ot] = g.semana[i]; } });
      return { out, diaDe };
    }
    async function soltar(ot, deU, aU, minuto) {
      const g = st.cg, d = st.tl.dia, i = st.tl.i, mov = g.mecanicos.find(x => x.id === aU);
      const fila = ((mov && mov.dias[i] && mov.dias[i].bloques) || []).filter(b => b.ot && b.ot !== ot && ['taller', 'cita', 'fijo'].includes(b.tipo)).sort((a, b) => aMin(a.desde) - aMin(b.desde));
      const { out, diaDe } = secuencia(aU); const seq = out.filter(x => x !== ot);
      const objetivo = fila.find(b => (aMin(b.desde) + aMin(b.hasta)) / 2 > minuto);
      let k;
      if (objetivo) k = seq.indexOf(objetivo.ot);
      else if (fila.length) k = seq.indexOf(fila[fila.length - 1].ot) + 1;
      else { k = seq.findIndex(x => diaDe[x] > d); if (k < 0) k = seq.length; }
      if (k < 0) k = seq.length;
      seq.splice(k, 0, ot);
      const r = await api('POST', '/api/plan/carga/orden', { user_id: aU, ots: seq, mover: aU !== deU ? ot : undefined });
      if (!r.ok) toast(r.error || 'No se pudo');
      else toast(aU !== deU ? 'Trabajo pasado a ' + mov.nombre : 'Orden cambiado');
      return cargar();
    }
    let arr = null; const ac = new AbortController(), sig = { signal: ac.signal };
    const finArr = () => { if (!arr) return; clearTimeout(arr.timer); if (arr.fan) arr.fan.remove(); if (arr.b) arr.b.classList.remove('arrastrando'); el.querySelectorAll('.cg-pista.sobre').forEach(x => x.classList.remove('sobre')); arr = null; };
    el.addEventListener('pointerdown', e => {
      const b = e.target.closest('.cg-b.arr'); if (!b || e.button > 0) return;
      arr = { b, x0: e.clientX, y0: e.clientY, activo: false, touch: e.pointerType !== 'mouse', id: e.pointerId };
      // en el móvil: mantener pulsado un momento para arrastrar (si no, la pantalla se desplaza normal)
      if (arr.touch) arr.timer = setTimeout(() => { if (arr) empezar(e.clientX, e.clientY); }, 350);
    }, sig);
    function empezar(x, y) {
      arr.activo = true; arr.b.classList.add('arrastrando');
      const r = arr.b.getBoundingClientRect();
      arr.dx = x - r.left; arr.fan = arr.b.cloneNode(true); arr.fan.className = arr.b.className + ' cg-fantasma';
      Object.assign(arr.fan.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', bottom: 'auto' });
      document.body.appendChild(arr.fan);
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) {}
    }
    el.addEventListener('pointermove', e => {
      if (!arr) return;
      if (!arr.activo) {
        const lejos = Math.abs(e.clientX - arr.x0) + Math.abs(e.clientY - arr.y0) > 8;
        // en el móvil, si se mueve antes de mantener pulsado, es que quiere desplazar la pantalla: se desplaza a mano
        if (arr.touch) { if (lejos || arr.desliza) { clearTimeout(arr.timer); arr.desliza = true; window.scrollBy(0, (arr.yU ?? arr.y0) - e.clientY); arr.yU = e.clientY; } return; }
        if (!lejos) return; empezar(e.clientX, e.clientY);
      }
      arr.fan.style.left = (e.clientX - arr.dx) + 'px'; arr.fan.style.top = (e.clientY - 12) + 'px';
      arr.fan.style.display = 'none'; const deb = document.elementFromPoint(e.clientX, e.clientY); arr.fan.style.display = '';
      el.querySelectorAll('.cg-pista.sobre').forEach(x => x.classList.remove('sobre'));
      const p = deb && deb.closest('.cg-pista[data-u]'); if (p) p.classList.add('sobre');
    }, sig);
    el.addEventListener('touchmove', e => { if (arr && arr.activo) e.preventDefault(); }, { passive: false, signal: ac.signal });
    el.addEventListener('pointerup', e => {
      if (!arr) return; const a = arr;
      if (!a.activo) return finArr();
      a.fan.style.display = 'none'; const deb = document.elementFromPoint(e.clientX, e.clientY);
      const p = deb && deb.closest('.cg-pista[data-u]');
      finArr();
      if (!p || !st.tl) return;
      const deU = Number(a.b.dataset.u), aU = Number(p.dataset.u), ot = a.b.dataset.ot;
      if (aU !== deU && a.b.classList.contains('fijo')) return toast('Este trabajo está fijado en Reparto: cámbialo de mecánico desde la pestaña Reparto');
      const r = p.getBoundingClientRect(), minuto = st.tl.ini + Math.max(0, Math.min(1, (e.clientX - a.dx - r.left) / r.width)) * (st.tl.fin - st.tl.ini);
      soltar(ot, deU, aU, minuto);
    }, sig);
    el.addEventListener('pointercancel', () => finArr(), sig);

    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    await cargar().catch(() => toast('No se pudo cargar la planificación'));
    if (st.cgCfg) { const d = el.querySelector('.cg-cfg'); if (d) d.scrollIntoView({ block: 'start' }); }
    return { destroy() { ac.abort(); finArr(); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); } };
  }
};
