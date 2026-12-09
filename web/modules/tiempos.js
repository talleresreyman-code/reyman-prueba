import { haySeleccion } from '../lib.js';
// Módulo Fichajes (administración): día (quién está en marcha, tramos y correcciones), informe por periodo con exportación a Excel y registro de todo lo ocurrido
const reloj = min => Math.floor(min / 60) + ':' + ('0' + (min % 60)).slice(-2);
const hm = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); };
const sumaDia = (dia, n) => { const d = new Date(dia + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
const aIso = (dia, hhmm) => hhmm ? new Date(dia + 'T' + hhmm).toISOString() : null;

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const puedeCorregir = ctx.puede('tiempos.corregir');
    const st = { d: null, dia: null, quien: null, editando: null, nuevo: false, ots: null, ocupado: false, vista: 'dia', inf: null, reg: null, desde: null, hasta: null, filtroLog: '' };
    const hoyLocal = () => new Date().toLocaleDateString('en-CA');
    const lunes = () => { const d = new Date(); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.toLocaleDateString('en-CA'); };
    st.desde = lunes(); st.hasta = hoyLocal();

    async function cargar() {
      if (st.vista === 'informe') return cargarInforme();
      if (st.vista === 'registro') return cargarRegistro();
      const r = await api('GET', '/api/tiempos' + (st.dia ? '?dia=' + st.dia : ''));
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
      st.d = r; st.dia = r.dia; pintar();
    }

    const etiqueta = f => f.anulado ? '<span class="etq">Anulado</span>' : f.cierre === 'auto' && !f.editado ? '<span class="etq aviso">Parado al cierre</span>' :
      f.origen === 'correccion' ? '<span class="etq">Añadido a mano</span>' : f.editado ? '<span class="etq">Corregido</span>' : '';

    function formTramo(f) {
      const enMarcha = !f.fin;
      return '<div class="form" data-form="' + f.id + '">' +
        '<div style="display:flex;gap:8px"><label style="flex:1">Empieza<input type="time" name="ini" value="' + hm(f.inicio) + '"></label>' +
        '<label style="flex:1">Termina<input type="time" name="fin" value="' + (enMarcha ? '' : hm(f.fin)) + '" placeholder="sigue"></label></div>' +
        (enMarcha ? '<small style="color:var(--mut)">Sigue en marcha. Pon la hora de fin para pararlo.</small>' : '') +
        '<label>Motivo (obligatorio)<input name="nota" placeholder="Ej.: se olvidó de parar, salió a las 14:00"></label>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="bt pri" data-guardar="' + f.id + '">Guardar</button><button class="bt sec" data-anular="' + f.id + '">Anular tramo</button><button class="bt sec" data-cancelar="1">Cancelar</button></div></div>';
    }

    function formNuevo() {
      if (!st.ots) return '<div class="lista"><div class="vacio" style="padding:16px">Cargando coches…</div></div>';
      const ps = st.d.personas.length ? st.d.personas : st.d.usuarios;
      return '<div class="lista" style="margin-bottom:12px"><div class="form" id="fNuevo"><b>Añadir un tramo a mano · ' + esc(new Date(st.dia + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })) + '</b>' +
        '<label>Mecánico<select name="user">' + ps.map(p => '<option value="' + p.id + '"' + (st.quien === p.id ? ' selected' : '') + '>' + esc(p.nombre) + '</option>').join('') + '</select></label>' +
        '<label>Coche<select name="ot"><option value="">Elige…</option>' + st.ots.map(o => '<option value="' + esc(o.id) + '">' + esc((o.mat || '—') + ' · OT ' + o.num + ' · ' + o.veh) + '</option>').join('') + '</select></label>' +
        '<label>Trabajo<select name="linea"><option value="">Elige primero el coche</option></select></label>' +
        '<div style="display:flex;gap:8px"><label style="flex:1">Empieza<input type="time" name="ini"></label><label style="flex:1">Termina<input type="time" name="fin"></label></div>' +
        '<label>Motivo (obligatorio)<input name="nota" placeholder="Ej.: no pudo fichar, móvil sin batería"></label>' +
        '<div style="display:flex;gap:8px"><button class="bt pri" data-crear="1">Añadir</button><button class="bt sec" data-cancelar="1">Cancelar</button></div></div></div>';
    }

    const ACC = { empezar: 'Empieza', cambio: 'Cambia de trabajo', parar: 'Para', auto: 'Parado automático', objetivo: 'Aviso tiempo previsto', manual: 'Añadido a mano', corregir: 'Corregido', anular: 'Anulado', exportar: 'Exportación' };
    function pestanas() {
      const b = (v, t) => '<button data-vista="' + v + '" class="' + (st.vista === v ? 'on' : '') + '">' + t + '</button>';
      return '<div class="seg">' + b('dia', 'Día') + b('informe', 'Informe') + b('registro', 'Registro') + '</div>';
    }
    function filtroRango(extra) {
      return '<div class="rango"><label>Desde<input type="date" id="tDesde" value="' + st.desde + '"></label><label>Hasta<input type="date" id="tHasta" value="' + st.hasta + '"></label>' +
        '<button class="bt sec" data-rango="semana">Esta semana</button><button class="bt sec" data-rango="mes">Este mes</button><button class="bt pri" data-aplicar="1">Ver</button>' + (extra || '') + '</div>';
    }
    async function cargarInforme() {
      const r = await api('GET', '/api/tiempos/informe?desde=' + st.desde + '&hasta=' + st.hasta);
      if (!r.ok) { el.innerHTML = pestanas() + '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      st.inf = r; pintar();
    }
    async function cargarRegistro() {
      const r = await api('GET', '/api/tiempos/registro?desde=' + st.desde + '&hasta=' + st.hasta);
      if (!r.ok) { el.innerHTML = pestanas() + '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      st.reg = r; pintar();
    }
    function pintarInforme() {
      const r = st.inf;
      let h = pestanas() + filtroRango('<a class="bt sec" href="/api/tiempos/exportar?desde=' + st.desde + '&hasta=' + st.hasta + '" download>⬇ Excel</a>');
      h += '<div class="asis-cab"><h3>Por mecánico · total ' + reloj(r.total) + ' h</h3></div><div class="lista tscroll"><table class="tabla"><tr><th>Mecánico</th><th class="num">Días</th><th class="num">Tramos</th><th class="num">Horas</th><th class="num">Parados solos</th></tr>' +
        (r.personas.length ? r.personas.map(p => '<tr><td><b>' + esc(p.nombre) + '</b></td><td class="num">' + p.dias + '</td><td class="num">' + p.tramos + '</td><td class="num"><b>' + reloj(p.min) + '</b></td><td class="num">' + (p.auto ? '⚠️ ' + p.auto : '—') + '</td></tr>').join('') : '<tr><td colspan="5" style="color:var(--mut)">Sin fichajes en estas fechas.</td></tr>') + '</table></div>';
      h += '<div class="asis-cab"><h3>Por trabajo · previsto frente a fichado</h3></div><div class="lista tscroll"><table class="tabla"><tr><th>Coche</th><th>Trabajo</th><th>Quién</th><th class="num">Previsto</th><th class="num">Fichado</th><th class="num">Dif.</th></tr>' +
        (r.lineas.length ? r.lineas.map(l => { const dif = l.objetivo ? l.min - l.objetivo : null; return '<tr><td><b>' + esc(l.mat || '—') + '</b><br><small style="color:var(--mut)">OT ' + esc(l.ot_num) + '</small></td><td>' + esc(l.linea) + '</td><td>' + esc(l.quienes.join(', ')) + '</td><td class="num">' + (l.objetivo ? reloj(l.objetivo) : '—') + '</td><td class="num"><b>' + reloj(l.min) + '</b></td><td class="num" style="color:' + (dif > 0 ? 'var(--rojo)' : 'var(--verde)') + '">' + (dif === null ? '—' : (dif > 0 ? '+' : '−') + reloj(Math.abs(dif))) + '</td></tr>'; }).join('') : '<tr><td colspan="6" style="color:var(--mut)">Sin fichajes.</td></tr>') + '</table></div>';
      el.innerHTML = h;
    }
    function detalleLog(x) {
      const d = x.datos || {}, f = d.fichaje || {};
      const base = [f.mat, f.ot_num ? 'OT ' + f.ot_num : '', f.linea].filter(Boolean).join(' · ');
      const hmx = v => v ? hm(v) : 'en marcha';
      if (x.accion === 'corregir') return base + ' · ' + hmx((d.antes || {}).inicio) + '–' + hmx((d.antes || {}).fin) + ' → ' + hmx((d.despues || {}).inicio) + '–' + hmx((d.despues || {}).fin) + ' · «' + (d.motivo || '') + '»';
      if (x.accion === 'anular' || x.accion === 'manual') return base + ' · ' + hmx(f.inicio) + '–' + hmx(f.fin) + ' · «' + (d.motivo || '') + '»';
      if (x.accion === 'auto') return base + ' · parado a las ' + hmx(d.parado_a);
      if (x.accion === 'objetivo') return base + ' · ' + reloj(d.llevado || 0) + ' de ' + reloj(d.objetivo || 0) + ' h';
      if (x.accion === 'exportar') return (d.desde || '') + ' a ' + (d.hasta || '') + ' · ' + (d.filas || 0) + ' tramos';
      if (x.accion === 'parar' || x.accion === 'cambio') return base + ' · ' + reloj(d.min || 0) + ' h';
      return base + (d.objetivo ? ' · previsto ' + reloj(d.objetivo) + ' h' : '');
    }
    function pintarRegistro() {
      const r = st.reg;
      const l = r.registro.filter(x => !st.filtroLog || x.accion === st.filtroLog || (st.filtroLog === 'cambios' && ['corregir', 'anular', 'manual'].includes(x.accion)));
      let h = pestanas() + filtroRango() + '<div class="chips"><button class="chip' + (!st.filtroLog ? ' on' : '') + '" data-flog="">Todo · ' + r.registro.length + '</button><button class="chip' + (st.filtroLog === 'cambios' ? ' on' : '') + '" data-flog="cambios">Correcciones</button><button class="chip' + (st.filtroLog === 'auto' ? ' on' : '') + '" data-flog="auto">Parados solos</button><button class="chip' + (st.filtroLog === 'objetivo' ? ' on' : '') + '" data-flog="objetivo">Avisos de tiempo</button></div>';
      h += '<div class="lista tscroll"><table class="tabla"><tr><th>Cuándo</th><th>Quién</th><th>Acción</th><th>Detalle</th></tr>' + (l.length ? l.map(x =>
        '<tr><td class="num">' + new Date(x.cuando).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '</td><td><b>' + esc(x.quien) + '</b>' + (x.mecanico && x.mecanico !== x.quien ? '<br><small style="color:var(--mut)">a ' + esc(x.mecanico) + '</small>' : '') + '</td><td><span class="log-acc ' + esc(x.accion) + '">' + esc(ACC[x.accion] || x.accion) + '</span></td><td>' + esc(detalleLog(x)) + '</td></tr>').join('') : '<tr><td colspan="4" style="color:var(--mut)">Nada registrado en estas fechas.</td></tr>') + '</table></div>' +
        '<small style="display:block;color:var(--mut);margin-top:8px">El registro no se puede modificar ni borrar. Guarda cada empezar, parar, cambio, parada automática, aviso de tiempo, corrección, anulación y exportación.</small>';
      el.innerHTML = h;
    }

    function pintar() {
      if (st.vista === 'informe') return pintarInforme();
      if (st.vista === 'registro') return pintarRegistro();
      const d = st.d;
      const esHoy = d.dia === d.hoy;
      const fechaTxt = new Date(d.dia + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
      let h = pestanas() + '<div class="tnav"><button class="bt sec" data-dia="-1">◀</button><div class="tdia"><b>' + esc(fechaTxt.charAt(0).toUpperCase() + fechaTxt.slice(1)) + '</b>' +
        (esHoy ? '<small>Hoy</small>' : '<button class="lnk" data-dia="hoy">Ir a hoy</button>') + '</div><button class="bt sec" data-dia="1"' + (esHoy ? ' disabled' : '') + '>▶</button></div>';

      // Personas
      h += '<div class="lista">' + (d.personas.length ? d.personas.map(p => {
        const a = p.activo;
        return '<button class="fila tper' + (st.quien === p.id ? ' sel' : '') + '" data-quien="' + p.id + '"><span class="punto ' + (a ? 'on' : '') + '"></span><div class="n"><b>' + esc(p.nombre) + '</b><small>' +
          (a ? '● ' + esc((a.mat || 'OT ' + a.ot_num) + (a.linea ? ' · ' + a.linea.slice(0, 40) : '')) + ' · desde ' + hm(a.inicio) : (esHoy ? 'Parado' : p.tramos + ' tramo' + (p.tramos === 1 ? '' : 's'))) + '</small></div>' +
          (p.auto ? '<span class="etq aviso">⚠️ ' + p.auto + '</span>' : '') + '<b class="tmin">' + reloj(p.minHoy) + ' h</b></button>';
      }).join('') : '<div class="vacio" style="padding:20px">Nadie ha fichado este día.</div>') + '</div>';

      // Tramos
      const tramos = d.tramos.filter(f => !st.quien || f.user_id === st.quien);
      const nombre = st.quien ? (d.personas.find(p => p.id === st.quien) || {}).nombre : '';
      h += '<div class="asis-cab"><h3>Tramos' + (nombre ? ' · ' + esc(nombre) : '') + '</h3>' + (puedeCorregir && !st.nuevo ? '<button class="bt sec" data-nuevo="1">+ Añadir a mano</button>' : '') + '</div>';
      if (st.nuevo) h += formNuevo();
      h += '<div class="lista">' + (tramos.length ? tramos.map(f =>
        '<div class="ttramo' + (f.anulado ? ' anulado' : '') + '"><div class="fila"><div class="thora">' + hm(f.inicio) + '<br>' + (f.fin ? hm(f.fin) : '<span class="vivo">en marcha</span>') + '</div><div class="n"><b>' + esc(f.mat || 'OT ' + f.ot_num) + ' <small>· OT ' + esc(f.ot_num) + '</small></b><small>' +
        (st.quien ? '' : esc(f.quien) + ' · ') + esc(f.linea || f.vehiculo || 'El coche en general') + '</small>' + (f.nota ? '<small class="tnota">' + esc(f.nota) + '</small>' : '') + '</div>' +
        '<div class="tder"><b>' + reloj(f.min) + '</b>' + etiqueta(f) + (puedeCorregir && !f.anulado && st.editando !== f.id ? '<button class="lnk" data-editar="' + f.id + '">Corregir</button>' : '') + '</div></div>' +
        (st.editando === f.id ? formTramo(f) : '') + '</div>').join('') : '<div class="vacio" style="padding:20px">Sin tramos.</div>') + '</div>';

      // Coches
      if (d.coches.length && !st.quien) {
        h += '<div class="asis-cab"><h3>Coches trabajados</h3></div><div class="lista">' + d.coches.map(c => {
          const pct = c.minPrevisto ? Math.min(100, Math.round(c.minTotal / c.minPrevisto * 100)) : 0;
          const pasa = c.minPrevisto && c.minTotal > c.minPrevisto;
          return '<div class="fila" style="display:block"><div style="display:flex;gap:10px"><div class="n"><b>' + esc(c.mat || '—') + ' <small>· OT ' + esc(c.ot_num) + '</small></b><small>' + esc(c.vehiculo) + ' · ' + esc(c.quienes.join(', ')) + '</small></div>' +
            '<div class="tder"><b>' + reloj(c.minHoy) + '</b><small>este día</small></div></div>' +
            (c.minPrevisto ? '<div class="tbarra"><i style="width:' + pct + '%;background:' + (pasa ? 'var(--rojo)' : 'var(--verde)') + '"></i></div><small style="color:' + (pasa ? 'var(--rojo)' : 'var(--mut)') + '">Total fichado ' + reloj(c.minTotal) + ' h de ' + reloj(c.minPrevisto) + ' h en la OT' + (pasa ? ' · se pasa ' + reloj(c.minTotal - c.minPrevisto) + ' h' : '') + '</small>' : '<small style="color:var(--mut)">Total fichado ' + reloj(c.minTotal) + ' h · la OT no tiene tiempos</small>') +
            '</div>';
        }).join('') + '</div>';
      }
      el.innerHTML = h;
      const fo = el.querySelector('#fNuevo [name=ot]');
      if (fo) fo.addEventListener('change', () => {
        const o = st.ots.find(x => x.id === fo.value);
        el.querySelector('#fNuevo [name=linea]').innerHTML = '<option value="">Elige el trabajo…</option>' + ((o && o.lineas) || []).map(l => '<option value="' + esc(l.id) + '">' + esc(l.t.slice(0, 70)) + '</option>').join('');
      });
    }

    async function ocupado(fn) {
      if (st.ocupado) return; st.ocupado = true; el.classList.add('cargando');
      try { await fn(); } finally { st.ocupado = false; el.classList.remove('cargando'); }
    }

    const onClick = async e => {
      if (haySeleccion(el) && !e.target.closest('button,a,input,select,textarea,label,summary')) return; // seleccionando texto
      let t;
      if ((t = e.target.closest('[data-vista]'))) { st.vista = t.dataset.vista; st.editando = null; st.nuevo = false; return cargar(); }
      if ((t = e.target.closest('[data-rango]'))) { if (t.dataset.rango === 'semana') st.desde = lunes(); else { const d = new Date(); d.setDate(1); st.desde = d.toLocaleDateString('en-CA'); } st.hasta = hoyLocal(); return cargar(); }
      if ((t = e.target.closest('[data-aplicar]'))) { const a = el.querySelector('#tDesde').value, b = el.querySelector('#tHasta').value; if (a && b) { st.desde = a <= b ? a : b; st.hasta = a <= b ? b : a; } return cargar(); }
      if ((t = e.target.closest('[data-flog]'))) { st.filtroLog = t.dataset.flog; return pintar(); }
      if ((t = e.target.closest('[data-dia]'))) { st.dia = t.dataset.dia === 'hoy' ? st.d.hoy : sumaDia(st.dia, Number(t.dataset.dia)); st.editando = null; st.nuevo = false; return cargar(); }
      if ((t = e.target.closest('[data-quien]'))) { const id = Number(t.dataset.quien); st.quien = st.quien === id ? null : id; st.editando = null; return pintar(); }
      if ((t = e.target.closest('[data-editar]'))) { st.editando = Number(t.dataset.editar); st.nuevo = false; return pintar(); }
      if ((t = e.target.closest('[data-cancelar]'))) { st.editando = null; st.nuevo = false; return pintar(); }
      if ((t = e.target.closest('[data-nuevo]'))) {
        st.nuevo = true; st.editando = null; pintar();
        if (!st.ots) { const r = await api('GET', '/api/tiempos/ots'); st.ots = r.ok ? r.ots : []; pintar(); }
        return;
      }
      if ((t = e.target.closest('[data-guardar]'))) {
        const id = Number(t.dataset.guardar), f = st.d.tramos.find(x => x.id === id), fm = el.querySelector('[data-form="' + id + '"]');
        const dia = f.inicio ? new Date(f.inicio).toLocaleDateString('en-CA') : st.dia;
        const ini = fm.querySelector('[name=ini]').value, fin = fm.querySelector('[name=fin]').value, nota = fm.querySelector('[name=nota]').value.trim();
        if (!nota) return toast('Escribe el motivo');
        if (!ini) return toast('Falta la hora de inicio');
        const body = { inicio: aIso(dia, ini), nota };
        if (fin) body.fin = aIso(dia, fin); else if (f.fin) return toast('Pon la hora de fin');
        return ocupado(async () => {
          const r = await api('PATCH', '/api/tiempos/' + id, body);
          toast(r.ok ? 'Corregido' : (r.error || 'No se pudo guardar'));
          if (r.ok) { st.editando = null; await cargar(); }
        });
      }
      if ((t = e.target.closest('[data-anular]'))) {
        const id = Number(t.dataset.anular), fm = el.querySelector('[data-form="' + id + '"]');
        const nota = fm.querySelector('[name=nota]').value.trim();
        if (!nota) return toast('Escribe el motivo para anular');
        if (!confirm('¿Anular este tramo? No contará en las horas, pero quedará en el historial.')) return;
        return ocupado(async () => {
          const r = await api('POST', '/api/tiempos/' + id + '/anular', { nota });
          toast(r.ok ? 'Tramo anulado' : (r.error || 'No se pudo anular'));
          if (r.ok) { st.editando = null; await cargar(); }
        });
      }
      if ((t = e.target.closest('[data-crear]'))) {
        const fm = el.querySelector('#fNuevo'), v = n => fm.querySelector('[name=' + n + ']').value;
        if (!v('ot')) return toast('Elige el coche');
        if (!v('linea')) return toast('Elige el trabajo');
        if (!v('ini') || !v('fin')) return toast('Pon la hora de inicio y de fin');
        if (!v('nota').trim()) return toast('Escribe el motivo');
        return ocupado(async () => {
          const r = await api('POST', '/api/tiempos/manual', { user_id: Number(v('user')), ot_id: v('ot'), linea_id: v('linea'), inicio: aIso(st.dia, v('ini')), fin: aIso(st.dia, v('fin')), nota: v('nota').trim() });
          toast(r.ok ? 'Tramo añadido' : (r.error || 'No se pudo añadir'));
          if (r.ok) { st.nuevo = false; await cargar(); }
        });
      }
    };
    el.addEventListener('click', onClick);

    const timer = setInterval(() => { if (!document.hidden && !haySeleccion(el) && st.vista === 'dia' && !st.editando && !st.nuevo && st.d && st.dia === st.d.hoy) cargar(); }, 60000);
    el.innerHTML = '<div class="vacio">Cargando…</div>';
    await cargar();
    return { destroy() { clearInterval(timer); el.removeEventListener('click', onClick); } };
  }
};
