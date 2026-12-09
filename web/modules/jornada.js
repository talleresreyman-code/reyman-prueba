// Módulo Jornada: registro de jornada. Pestañas según el rol:
// Mi registro (trabajador) · Hoy y Corregir (oficina) · Informes · Puntualidad · Horarios · Inspección · Configuración (administración)
import { cargarJornada, tarjetaJornada, marcarJornada } from '../jornada-ficha.js';
import { crearVistaPuntualidad } from '../jornada-puntualidad.js';

const hm = d => d ? new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '—';
const hhmm = m => { const v = Math.round(m || 0), s = v < 0 ? '−' : ''; const a = Math.abs(v); return s + Math.floor(a / 60) + ':' + ('0' + (a % 60)).slice(-2); };
const fecha = d => new Date(d + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const hoyL = () => new Date().toLocaleDateString('en-CA');
const iniMes = () => hoyL().slice(0, 8) + '01';
const MARCA = { entrada: 'Entrada', inicio_pausa: 'Pausa', fin_pausa: 'Vuelta', salida: 'Salida' };
const MOTIVOS = { olvido: 'Olvido de fichaje', error_boton: 'Error de botón', caida_sistema: 'Caída del sistema', otro: 'Otro' };
const INC = { sin_salida: 'Sin salida', sin_entrada: 'Sin entrada', pausa_abierta: 'Pausa sin cerrar', fuera_de_horario: 'Fuera de horario', desfase_offline: 'Sin conexión con desfase', fuera_del_taller: 'Fuera del taller', llegada_tarde: 'Llegada tarde', entrada_repetida: 'Entrada repetida', pausa_sin_inicio: 'Vuelta sin pausa' };
const DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const P = p => ctx.puede(p);
    const pestanas = [
      P('jornada.ver_propio') && ['mio', 'Mi registro'],
      P('jornada.ver_todos') && ['hoy', 'Hoy'],
      P('jornada.corregir') && ['corregir', 'Corregir'],
      P('jornada.ver_todos') && ['informes', 'Informes'],
      P('jornada.ver_todos') && ['puntualidad', 'Puntualidad'],
      P('jornada.config') && ['horarios', 'Horarios'],
      P('jornada.config') && ['extras', 'Horas extra'],
      P('jornada.inspeccion') && ['inspeccion', 'Inspección'],
      P('jornada.config') && ['config', 'Configuración']
    ].filter(Boolean);
    const st = { vista: pestanas[0][0], desde: iniMes(), hasta: hoyL(), abiertos: {}, user: null, dia: hoyL(), d: {}, ocupado: false, edit: null };
    if (P('jornada.ver_todos') && !P('jornada.fichar')) st.vista = 'hoy';
    if (pestanas.some(p => p[0] === ctx.subruta)) st.vista = ctx.subruta;

    const cab = () => '<div class="chips">' + pestanas.map(([k, t]) => '<button class="chip' + (st.vista === k ? ' on' : '') + '" data-vista="' + k + '">' + t + '</button>').join('') + '</div>';
    const rangoHtml = (extra) => '<div class="rango"><label>Desde<input type="date" id="jDesde" value="' + st.desde + '"></label><label>Hasta<input type="date" id="jHasta" value="' + st.hasta + '"></label><button class="bt pri" data-aplicar="1">Ver</button>' + (extra || '') + '</div>';
    const motivoHtml = () => '<label>Motivo<select name="motivo_tipo">' + Object.entries(MOTIVOS).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select></label><label>Explicación (obligatoria)<input name="motivo" placeholder="Ej.: se le olvidó fichar la salida; salió a las 16:00"></label>';
    const marcajeTxt = m => (MARCA[m.tipo] || m.tipo) + ' ' + hm(m.ts) + (m.origen === 'terminal' ? ' · tablet' : m.origen === 'offline' ? ' · sin conexión' : m.origen === 'manual_oficina' ? ' · alta de oficina' : '') + (m.geo_ok === false ? ' · fuera del taller' : '');

    // ---------- Mi registro ----------
    async function cargarMio() {
      const [j, r] = await Promise.all([P('jornada.fichar') ? cargarJornada(api) : null, api('GET', '/api/jornada/mi-registro?desde=' + st.desde + '&hasta=' + st.hasta)]);
      st.d.j = j; st.d.mio = r;
      st.d.mx = await api('GET', '/api/jornada/mi-extras?mes=' + (st.mesMio || hoyL().slice(0, 7))).catch(() => null);
    }
    function diaFila(d, conConformidad, k) {
      k = k || d.dia;
      const ab = st.abiertos[k];
      const badge = d.estado === 'incidencia' ? '<span class="etq err">' + esc((d.problemas.map(p => INC[p] || p)[0]) || 'Incidencia') + '</span>' : d.estado === 'corregido' ? '<span class="etq">Corregido</span>' : '';
      let h = '<div class="jdia"><div class="fila" data-abrir="' + k + '"><div class="n"><b>' + esc(fecha(d.dia)) + '</b><small>' + (d.entrada ? hm(d.entrada) + ' – ' + (d.salida ? hm(d.salida) : '…') : 'Sin fichajes') + (d.pausas ? ' · pausas ' + hhmm(d.pausas) : '') + '</small></div>' + badge +
        '<div class="tder"><b>' + hhmm(d.efectivas) + '</b><small>' + (d.teoricas ? 'de ' + hhmm(d.teoricas) : 'no laborable') + (d.extra > 0 ? ' · +' + hhmm(d.extra) : '') + '</small></div></div>';
      if (ab) {
        h += '<div class="jdet">' + (d.marcajes.length ? d.marcajes.map(m => '<div class="mk"><b class="' + (m.anulado ? 'an' : '') + '">' + (MARCA[m.tipo] || m.tipo) + '</b><span class="' + (m.anulado ? 'an' : '') + '">' + hm(m.ts) + '</span>' +
          (m.corregido ? '<small style="color:var(--mut)">antes ' + hm(m.original.ts) + '</small>' : '') + (m.anulado ? '<span class="etq">Anulado</span>' : '') + (m.alta ? '<span class="etq">Alta de oficina</span>' : '') +
          (m.origen === 'terminal' ? '<small style="color:var(--mut)">tablet</small>' : m.origen === 'offline' ? '<small style="color:var(--mut)">sin conexión</small>' : '') + '</div>').join('') : '<div style="color:var(--mut)">Sin fichajes este día.</div>');
        for (const i of d.incidencias) h += '<div class="fnota' + (i.estado === 'abierta' ? ' err' : '') + '" style="margin-top:6px">' + esc(INC[i.tipo] || i.tipo) + (i.estado === 'resuelta' ? ' · resuelta' : '') + (i.detalle ? '<br><small>' + esc(i.detalle) + '</small>' : '') + '</div>';
        for (const k of d.correcciones) {
          h += '<div class="jcorr"><b>' + ({ alta: 'Fichaje añadido', cambio: 'Hora cambiada', anulacion: 'Fichaje anulado' }[k.accion]) + '</b> por ' + esc(k.autor) + ' · ' + new Date(k.cuando).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) +
            '<br>' + (k.anterior ? 'Antes: ' + (MARCA[k.anterior.tipo] || '') + ' ' + hm(k.anterior.ts) : '') + (k.nuevo ? (k.anterior ? ' → ' : '') + 'Ahora: ' + (MARCA[k.nuevo.tipo] || '') + ' ' + hm(k.nuevo.ts) : '') +
            '<br><small>' + esc(MOTIVOS[k.motivo_tipo] || '') + ': ' + esc(k.motivo) + '</small>';
          if (k.conformidad) h += '<div style="margin-top:4px"><span class="etq ' + (k.conformidad.conforme ? 'ok' : 'err') + '">' + (k.conformidad.conforme ? 'Conforme' : 'No conforme') + '</span>' + (k.conformidad.comentario ? ' <small>' + esc(k.conformidad.comentario) + '</small>' : '') + '</div>';
          else if (conConformidad) h += '<div class="acc"><button class="bt pri" data-conf="' + k.id + '" data-si="1">✓ Conforme</button><button class="bt sec" data-conf="' + k.id + '" data-si="0">No conforme</button></div>';
          else h += '<div style="margin-top:4px"><span class="etq">Pendiente de respuesta del trabajador</span></div>';
          h += '</div>';
        }
        if (conConformidad) h += '<div style="margin-top:8px">' + (P('jornada.corregir') && ctx.yo ? '<button class="bt sec" data-editar="' + ctx.yo.id + '" data-fecha="' + d.dia + '">✏️ Corregir este día</button>' : '<button class="lnk" data-solicitar="' + d.dia + '">Pedir una corrección de este día</button>') + '</div>';
        h += '</div>';
      }
      return h + '</div>';
    }
    function pintarMio() {
      const r = st.d.mio;
      let h = tarjetaJornada(st.d.j, esc);
      if (!r || !r.ok) return h + '<div class="vacio">' + esc((r && r.error) || 'No se pudo cargar') + '</div>';
      const p = r.registro;
      const mx = st.d.mx;
      if (mx && mx.ok && mx.fila) {
        const f = mx.fila, nm = new Date(mx.mes + '-15T12:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
        h += '<div class="lista" style="margin-bottom:10px"><div class="vbloque"><div style="display:flex;align-items:center;gap:6px"><button class="bt sec" data-mesmio="-1">‹</button><b style="flex:1;text-align:center">Resumen de ' + esc(nm) + (mx.enCurso ? ' <small style="font-weight:500">(hasta hoy)</small>' : '') + '</b><button class="bt sec" data-mesmio="1">›</button></div>' +
          '<span>Trabajadas <b>' + hhmm(f.efectivas) + ' h</b> · ordinarias ' + hhmm(f.ordinaria) + ' h (' + f.laborables + ' días)</span>' +
          '<span>Horas extra del mes <b>' + hhmm(f.extra) + ' h</b>' + (f.importe != null ? ' · ' + f.importe.toFixed(2).replace('.', ',') + ' € brutos' : '') + '</span>' +
          '<small>Acumulado del año ' + hhmm(f.acumulado) + ' h de ' + mx.tope + ' h' + (f.cerrado ? ' · mes cerrado' : '') + '</small>' +
          '<div><a class="bt sec" href="/api/jornada/mi-extras.pdf?mes=' + mx.mes + '">⬇ Resumen del mes (PDF)</a></div></div></div>';
      }
      h += rangoHtml('<a class="bt sec" href="/api/jornada/mi-registro.pdf?desde=' + st.desde + '&hasta=' + st.hasta + '">⬇ PDF</a>');
      h += '<div class="asis-cab"><h3>Total ' + hhmm(p.totales.efectivas) + ' h</h3><small style="color:var(--mut)">teóricas ' + hhmm(p.totales.teoricas) + (p.totales.extra ? ' · extra ' + hhmm(p.totales.extra) : '') + '</small></div>';
      const dias = p.dias.filter(d => d.marcajes.length || d.incidencias.length || d.correcciones.length).reverse();
      h += '<div class="lista">' + (dias.length ? dias.map(d => diaFila(d, true)).join('') : '<div class="vacio" style="padding:20px">Sin registros en estas fechas.</div>') + '</div>';
      if (r.solicitudes.length) h += '<div class="asis-cab"><h3>Mis peticiones de corrección</h3></div><div class="lista">' + r.solicitudes.map(s => '<div class="fila"><div class="n"><b>' + esc(fecha(s.fecha)) + '</b><small>' + esc(s.texto) + '</small></div><span class="etq">' + (s.estado === 'pendiente' ? 'Pendiente' : 'Atendida') + '</span></div>').join('') + '</div>';
      return h;
    }

    // ---------- Hoy (oficina) ----------
    async function cargarHoy() { st.d.hoy = await api('GET', '/api/jornada/hoy'); }
    function pintarHoy() {
      const r = st.d.hoy;
      if (!r.ok) return '<div class="vacio">' + esc(r.error) + '</div>';
      let h = r.activo ? '' : '<div class="fnota">El registro de jornada está <b>en pruebas</b>: solo lo ve administración. Actívalo en Configuración.</div>';
      const EST = { fuera: ['Fuera', ''], dentro: ['Trabajando', 'on'], pausa: ['En pausa', 'pau'] };
      h += '<div class="lista">' + (r.personas.length ? r.personas.map(p => '<div class="fila"><span class="punto ' + EST[p.estado][1] + '"></span><div class="n"><b>' + esc(p.nombre) + '</b><small>' + (p.turno ? '🕘 ' + p.turno + ' · ' : '') + EST[p.estado][0] + (p.entrada ? ' · entrada ' + hm(p.entrada) : '') + (p.ultimo && p.estado === 'fuera' && p.entrada ? ' · salida ' + hm(p.ultimo) : '') + '</small></div><b class="tmin">' + hhmm(p.efectivas) + ' h</b>' +
        (P('jornada.corregir') ? '<button class="lnk" data-editar="' + p.id + '" data-fecha="' + r.hoy + '">Ver</button>' : '') + '</div>').join('') : '<div class="vacio" style="padding:20px">No hay trabajadores con fichaje de jornada.</div>') + '</div>';
      h += '<div class="asis-cab"><h3>Incidencias abiertas · ' + r.incidencias.length + '</h3></div><div class="lista">' + (r.incidencias.length ? r.incidencias.map(i => '<div class="fila"><div class="n"><b>' + esc(i.quien) + ' · ' + esc(fecha(i.fecha)) + '</b><small>' + esc(i.texto) + (i.detalle ? ' · ' + esc(i.detalle) : '') + '</small></div>' +
        (P('jornada.corregir') ? '<button class="bt sec" data-editar="' + i.user_id + '" data-fecha="' + i.fecha + '">Corregir</button>' + (['sin_salida', 'sin_entrada', 'pausa_abierta'].includes(i.tipo) ? '' : '<button class="lnk" data-revisada="' + i.id + '">Revisada</button>') : '') + '</div>').join('') : '<div class="vacio" style="padding:16px">Ninguna 👍</div>') + '</div>';
      if (r.solicitudes.length) h += '<div class="asis-cab"><h3>Peticiones de corrección · ' + r.solicitudes.length + '</h3></div><div class="lista">' + r.solicitudes.map(s => '<div class="fila"><div class="n"><b>' + esc(s.quien) + ' · ' + esc(fecha(s.fecha)) + '</b><small>' + esc(s.texto) + '</small></div>' +
        (P('jornada.corregir') ? '<button class="bt sec" data-editar="' + s.user_id + '" data-fecha="' + s.fecha + '">Corregir</button><button class="lnk" data-atendida="' + s.id + '">Atendida</button>' : '') + '</div>').join('') + '</div>';
      return h;
    }

    // ---------- Corregir un día ----------
    async function cargarCorregir() {
      if (!st.d.hoy) await cargarHoy();
      if (!st.user && st.d.hoy.trabajadores && st.d.hoy.trabajadores[0]) st.user = st.d.hoy.trabajadores[0].id;
      st.d.dia = st.user ? await api('GET', '/api/jornada/dia?user=' + st.user + '&fecha=' + st.dia) : null;
    }
    function pintarCorregir() {
      const ts = ((st.d.hoy && st.d.hoy.trabajadores) || []).slice();
      // Quien corrige también puede corregir su propio registro aunque no salga en la lista
      if (ctx.yo && !ts.some(t => t.id === ctx.yo.id)) ts.push({ id: ctx.yo.id, nombre: ctx.yo.nombre + ' (yo)' });
      let h = '<div class="rango"><label>Trabajador<select id="jUser">' + ts.map(t => '<option value="' + t.id + '"' + (t.id === st.user ? ' selected' : '') + '>' + esc(t.nombre) + '</option>').join('') + '</select></label><label>Día<input type="date" id="jDia" value="' + st.dia + '"></label><button class="bt pri" data-verdia="1">Ver</button></div>';
      const r = st.d.dia;
      if (!r) return h + '<div class="vacio">Elige trabajador y día.</div>';
      if (!r.ok) return h + '<div class="vacio">' + esc(r.error) + '</div>';
      const d = r.dia;
      h += '<div class="lista">' + diaFila(Object.assign({}, d, { dia: d.dia || st.dia }), false, 'c|' + st.dia) + '</div>';
      h += '<div class="asis-cab"><h3>Fichajes del día</h3></div><div class="lista">' + ((d.marcajes || []).length ? d.marcajes.map(m => '<div class="fila"><div class="n"><b class="' + (m.anulado ? 'an' : '') + '">' + esc(marcajeTxt(m)) + '</b>' + (m.corregido ? '<small>Original: ' + hm(m.original.ts) + '</small>' : '') + '</div>' +
        (!m.anulado && m.marcaje_id ? '<button class="bt sec" data-cambiar="' + m.marcaje_id + '" data-tipo="' + m.tipo + '" data-ts="' + new Date(m.ts).toISOString() + '">Cambiar hora</button><button class="lnk" data-anular="' + m.marcaje_id + '">Anular</button>' : (m.anulado ? '<span class="etq">Anulado</span>' : '<span class="etq">Alta</span>')) + '</div>').join('') : '<div class="vacio" style="padding:16px">Sin fichajes.</div>') + '</div>';
      if (st.edit) {
        const e = st.edit;
        h += '<div class="lista" style="margin-top:10px"><div class="form" id="fCorr"><b>' + ({ alta: 'Añadir un fichaje', cambio: 'Cambiar la hora', anulacion: 'Anular el fichaje' }[e.accion]) + '</b>' +
          (e.accion === 'alta' ? '<label>Tipo<select name="tipo">' + Object.entries(MARCA).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select></label>' : '') +
          (e.accion !== 'anulacion' ? '<label>Hora<input type="time" name="hora" value="' + (e.ts ? hm(e.ts) : '') + '"></label>' : '') +
          motivoHtml() + '<small style="color:var(--mut)">El fichaje original no se borra: queda guardado con esta corrección y el trabajador recibe un aviso para dar su conformidad.</small>' +
          '<div style="display:flex;gap:8px"><button class="bt pri" data-guardarcorr="1">Guardar corrección</button><button class="bt sec" data-cancelar="1">Cancelar</button></div></div></div>';
      } else h += '<div style="margin-top:10px"><button class="bt pri" data-alta="1">+ Añadir fichaje</button></div>';
      return h;
    }

    // ---------- Informes ----------
    async function cargarInformes() { st.d.inf = await api('GET', '/api/jornada/informe?desde=' + st.desde + '&hasta=' + st.hasta + (st.userInf ? '&user=' + st.userInf : '')); }
    function pintarInformes() {
      const r = st.d.inf;
      if (!r.ok) return '<div class="vacio">' + esc(r.error) + '</div>';
      const q = 'desde=' + st.desde + '&hasta=' + st.hasta + (st.userInf ? '&user=' + st.userInf : '');
      let h = rangoHtml('<label>Trabajador<select id="jUserInf"><option value="">Todos</option>' + r.trabajadores.map(t => '<option value="' + t.id + '"' + (t.id === st.userInf ? ' selected' : '') + '>' + esc(t.nombre) + (t.activo ? '' : ' (baja)') + '</option>').join('') + '</select></label>' +
        (r.puedeExportar ? '<a class="bt sec" href="/api/jornada/exportar.pdf?' + q + '">⬇ PDF</a><a class="bt sec" href="/api/jornada/exportar.csv?' + q + '">⬇ Excel</a>' : ''));
      h += '<div class="lista tscroll"><table class="tabla"><tr><th>Trabajador</th><th class="num">Días</th><th class="num">Efectivas</th><th class="num">Teóricas</th><th class="num">Extra</th><th class="num">En trabajos (OT)</th><th class="num">Incidencias</th></tr>' +
        r.informe.map(p => { const dias = p.dias.filter(d => d.marcajes.length).length, inc = p.dias.filter(d => d.estado === 'incidencia').length, pct = p.totales.efectivas ? Math.round(p.totales.trabajos / p.totales.efectivas * 100) : 0;
          return '<tr><td><b>' + esc(p.nombre) + '</b>' + (p.tipoJornada === 'parcial' ? ' <small>(parcial)</small>' : '') + '</td><td class="num">' + dias + '</td><td class="num"><b>' + hhmm(p.totales.efectivas) + '</b></td><td class="num">' + hhmm(p.totales.teoricas) + '</td><td class="num" style="color:' + (p.totales.extra > 0 ? 'var(--ambar)' : 'inherit') + '">' + hhmm(p.totales.extra) + '</td><td class="num">' + hhmm(p.totales.trabajos) + ' <small>(' + pct + ' %)</small></td><td class="num">' + (inc ? '⚠️ ' + inc : '—') + '</td></tr>'; }).join('') + '</table></div>' +
        '<small style="display:block;color:var(--mut);margin-top:6px">«En trabajos» es el tiempo fichado en las OT: solo para uso interno, no forma parte del registro legal.</small>';
      for (const p of r.informe) {
        h += '<div class="asis-cab"><h3>' + esc(p.nombre) + '</h3></div><div class="lista">' + (p.dias.filter(d => d.marcajes.length || d.incidencias.length).slice().reverse().map(d => diaFila(d, false, p.id + '|' + d.dia)).join('') || '<div class="vacio" style="padding:14px">Sin fichajes.</div>') + '</div>';
      }
      return h;
    }

    // ---------- Horarios: horario de cada uno (fijo o por turnos alternos) y teórico frente a cumplido, de lunes a viernes ----------
    const LV = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
    const LVc = ['L', 'M', 'X', 'J', 'V'];
    async function cargarHorarios() { st.d.cal = await api('GET', '/api/jornada/calendario' + (st.semana ? '?semana=' + st.semana : '')); }
    const masMin = (t, m) => { const [h, mi] = t.split(':').map(Number); const x = h * 60 + mi + m; return ('0' + Math.floor(x / 60)).slice(-2) + ':' + ('0' + x % 60).slice(-2); };
    function semanasDe(p) {
      const v = p.vigente;
      if (v && v.horario && v.horario.semanas && v.horario.semanas.length) return v.horario.semanas;
      const m = (v && v.minutos) || { 1: 480, 2: 480, 3: 480, 4: 480, 5: 420 };
      const s = {}; for (let d = 1; d <= 5; d++) if (Number(m[d])) s[d] = ['08:00', masMin('08:00', Number(m[d]))];
      return [s];
    }
    function editorHorario(p, r) {
      const sems = semanasDe(p), alterno = sems.length > 1 || st.horAlterno === p.id;
      const inicio = (p.vigente && p.vigente.horario && p.vigente.horario.inicio) || r.semana[0];
      const tabla = (k, s) => '<div class="hsem"><b>' + (alterno ? (k === 0 ? 'Semana A' : 'Semana B') : 'Horario') + '</b><table class="tabla htabla"><tr><th></th><th>Entra</th><th>Sale</th></tr>' +
        LV.map((n, i) => { const t = (s || {})[i + 1] || ['', '']; return '<tr><td>' + n + '</td><td><input type="time" class="hinput" name="s' + k + 'e' + (i + 1) + '" value="' + esc(t[0]) + '"></td><td><input type="time" class="hinput" name="s' + k + 's' + (i + 1) + '" value="' + esc(t[1]) + '"></td></tr>'; }).join('') + '</table></div>';
      return '<div class="heditor">' + tabla(0, sems[0]) + (alterno ? tabla(1, sems[1] || sems[0]) : '') +
        '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="alterno" data-alterno="' + p.id + '" style="width:auto"' + (alterno ? ' checked' : '') + '> Turno alterno: una semana A y la siguiente B</label>' +
        (alterno ? '<label>La semana A empieza el lunes<input type="date" name="inicio" value="' + esc(String(inicio).slice(0, 10)) + '"></label>' : '') +
        '<small style="color:var(--mut)">Para dejar un día libre, deja vacías sus horas. Las horas teóricas salen de la entrada a la salida.</small></div>';
    }
    function pintarHorarios() {
      const r = st.d.cal;
      if (!r.ok) return '<div class="vacio">' + esc(r.error) + '</div>';
      const f = d => new Date(d + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
      let h = '<div class="rango" style="align-items:center"><button class="bt sec" data-semana="-7">‹</button><b style="flex:1;text-align:center">Semana del ' + f(r.semana[0]) + ' al ' + f(r.semana[4]) + '</b><button class="bt sec" data-semana="7">›</button>' +
        (r.semana.includes(r.hoy) ? '' : '<button class="bt sec" data-semana="0">Hoy</button>') + '</div>';
      h += r.personas.map(p => {
        let tT = 0, tC = 0, tTp = 0, tCp = 0, filas = '';
        const alt = p.dias[0].turno != null && p.vigente && p.vigente.horario && p.vigente.horario.semanas.length > 1;
        p.dias.slice(0, 5).forEach((d, i) => {
          const fest = r.festivos.includes(d.dia), dif = d.cumplidas - d.teoricas;
          tT += d.teoricas; tC += d.cumplidas;
          if (!d.futuro && d.dia !== r.hoy) { tTp += d.teoricas; tCp += d.cumplidas; }
          filas += '<tr' + (d.dia === r.hoy ? ' class="hoyfila"' : '') + '><td><b>' + LVc[i] + '</b> <small>' + f(d.dia) + '</small></td>' +
            '<td>' + (fest ? '<small>Festivo</small>' : d.entrada ? esc(d.entrada) + '–' + esc(d.salida) : '<small>—</small>') + '</td>' +
            '<td class="num">' + hhmm(d.teoricas) + '</td>' +
            '<td class="num">' + (d.futuro ? '—' : '<b>' + hhmm(d.cumplidas) + '</b>' + (d.incidencia ? ' ⚠️' : '')) + '</td>' +
            '<td class="num" style="color:' + (d.futuro || d.dia === r.hoy ? 'var(--mut)' : dif < -5 ? 'var(--rojo)' : dif > 5 ? 'var(--ambar)' : 'var(--verde)') + '">' + (d.futuro || d.dia === r.hoy ? '' : (dif > 0 ? '+' : '') + hhmm(dif)) + '</td></tr>';
        });
        const finde = p.dias.slice(5).reduce((a, d) => a + d.cumplidas, 0);
        tC += finde;
        const hayPasado = p.dias.slice(0, 5).some(d => !d.futuro && d.dia !== r.hoy);
        const dT = tCp + finde - tTp, editando = st.editHor === p.id;
        return '<div class="lista" style="margin-bottom:12px"><div class="form" data-hor="' + p.id + '" style="gap:8px"><b>' + esc(p.nombre) +
          (alt ? ' <span class="etq">Turno ' + (p.dias[0].turno === 0 ? 'A' : 'B') + ' esta semana</span>' : '') + ' <small style="color:var(--mut);font-weight:500">' + (p.vigente ? 'desde ' + esc(String(p.vigente.desde).slice(0, 10)) : 'horario por defecto') + '</small></b>' +
          '<table class="tabla htabla"><tr><th></th><th>Horario</th><th class="num">Teórico</th><th class="num">Cumplido</th><th class="num">Dif.</th></tr>' + filas +
          (finde ? '<tr><td colspan="3"><small>Fin de semana</small></td><td class="num"><b>' + hhmm(finde) + '</b></td><td></td></tr>' : '') +
          '<tr class="htotal"><td colspan="2"><b>Semana</b></td><td class="num"><b>' + hhmm(tT) + '</b></td><td class="num"><b>' + hhmm(tC) + '</b></td><td class="num">' + (hayPasado ? (dT > 0 ? '+' : '') + hhmm(dT) : '') + '</td></tr></table>' +
          (editando ? editorHorario(p, r) +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end"><label>Jornada<select name="tipo"><option value="completa"' + ((p.vigente || {}).tipo !== 'parcial' ? ' selected' : '') + '>Completa</option><option value="parcial"' + ((p.vigente || {}).tipo === 'parcial' ? ' selected' : '') + '>Parcial</option></select></label><label>Se aplica desde<input type="date" name="desde" value="' + r.semana[0] + '"></label><button class="bt pri" data-guardarhor="' + p.id + '">Guardar horario</button><button class="bt sec" data-edithor="0">Cancelar</button></div>'
            : '<div><button class="bt sec" data-edithor="' + p.id + '">✏️ Cambiar horario</button></div>') + '</div></div>';
      }).join('');
      return h;
    }

    // ---------- Horas extra (administración) ----------
    const mesDe = (m, n) => { const d = new Date(m + '-15T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };
    const eur = n => n == null ? '—' : n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    async function cargarExtras() { st.d.ex = await api('GET', '/api/jornada/extras?mes=' + (st.mesEx || hoyL().slice(0, 7))); }
    function pintarExtras() {
      const r = st.d.ex;
      if (!r.ok) return '<div class="vacio">' + esc(r.error) + '</div>';
      const c = r.config, nm = new Date(r.mes + '-15T12:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
      const cerrado = r.filas.length && r.filas.every(f => f.cierre), enviado = r.filas.find(f => f.cierre && f.cierre.enviado_en);
      let h = '<div class="rango" style="align-items:center"><button class="bt sec" data-mesex="-1">‹</button><b style="flex:1;text-align:center">' + esc(nm.charAt(0).toUpperCase() + nm.slice(1)) + '</b><button class="bt sec" data-mesex="1">›</button></div>';
      h += '<div class="fnota">' + r.laborables + ' días laborables' + (r.enCurso ? ' hasta hoy' : '') + ' × ' + hhmm(c.ordinaria) + ' h = jornada ordinaria. Horas extra = horas fichadas − jornada ordinaria.' +
        (cerrado ? ' <b>Mes cerrado' + (enviado ? ' y enviado a ' + esc(enviado.cierre.enviado_a) + ' el ' + new Date(enviado.cierre.enviado_en).toLocaleDateString('es-ES') : '') + '.</b>' : '') + '</div>';
      let tE = 0, tI = 0, tC = 0;
      h += '<div class="lista tscroll"><table class="tabla"><tr><th>Trabajador</th><th class="num">Trabajadas</th><th class="num">Ordinarias</th><th class="num">Extra mes</th><th class="num">Año</th><th class="num">Importe</th><th class="num">Coste</th><th></th></tr>' +
        r.filas.map(f => {
          const v = f.cierre || f; tE += v.extra; tI += v.importe || 0; tC += v.coste || 0;
          const pct = Math.min(100, Math.round(f.acumulado / (c.tope * 60) * 100)), col = f.acumulado >= c.tope * 60 ? 'var(--rojo)' : f.acumulado >= c.aviso * 60 ? 'var(--ambar)' : 'var(--verde)';
          return '<tr><td><b>' + esc(f.nombre) + '</b>' + (f.ajuste ? '<br><small style="color:var(--ambar)">Corregido después del cierre: ' + (f.ajuste > 0 ? '+' : '') + hhmm(f.ajuste) + '</small>' : '') + '</td><td class="num">' + hhmm(v.efectivas) + '</td><td class="num">' + hhmm(v.ordinaria) + '</td><td class="num"><b>' + hhmm(v.extra) + '</b>' + (f.diferencia < 0 && !f.cierre ? '<br><small style="color:var(--mut)">' + hhmm(f.diferencia) + '</small>' : '') + '</td>' +
            '<td class="num"><span style="color:' + col + ';font-weight:700">' + hhmm(f.acumulado) + '</span><div class="tbarra" style="width:70px;margin-left:auto"><i style="width:' + pct + '%;background:' + col + '"></i></div></td>' +
            '<td class="num">' + eur(v.importe) + '</td><td class="num">' + eur(v.coste) + '</td><td><a class="lnk" href="/api/jornada/extras/resumen.pdf?mes=' + r.mes + '&user=' + f.id + '">Resumen</a></td></tr>';
        }).join('') + '<tr><td><b>Total</b></td><td></td><td></td><td class="num"><b>' + hhmm(tE) + '</b></td><td></td><td class="num"><b>' + eur(Math.round(tI * 100) / 100) + '</b></td><td class="num"><b>' + eur(Math.round(tC * 100) / 100) + '</b></td><td></td></tr></table></div>';
      h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">' +
        (cerrado ? (enviado ? '' : '<button class="bt sec" data-exreabrir="1">↩ Reabrir mes</button>') : '<button class="bt pri" data-excerrar="1">🔒 Cerrar mes</button>') +
        '<button class="bt pri" data-exenviar="1"' + (c.gestoria.email ? '' : ' disabled') + '>📧 ' + (enviado ? 'Reenviar' : 'Enviar') + ' a la gestoría</button>' +
        '<a class="bt sec" href="/api/jornada/extras/exportar.pdf?mes=' + r.mes + '">⬇ PDF</a><a class="bt sec" href="/api/jornada/extras/exportar.csv?mes=' + r.mes + '">⬇ Excel</a></div>';
      // ajustes
      const ts = r.filas;
      h += '<div class="asis-cab"><h3>Ajustes de horas extra</h3></div><div class="lista"><div class="form" id="fEx">' +
        '<b>Precio bruto de la hora extra</b><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' + ts.map(f => '<label>' + esc(f.nombre) + '<input name="precio" data-uid="' + f.id + '" inputmode="decimal" placeholder="€/h" value="' + (c.precios[f.id] != null ? String(c.precios[f.id]).replace('.', ',') : '') + '"></label>').join('') + '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><label>Jornada ordinaria por día (h:mm)<input name="ordinaria" value="' + hhmm(c.ordinaria) + '"></label><label>Coste empresa (× bruto)<input name="coef" inputmode="decimal" value="' + String(c.coef).replace('.', ',') + '"></label>' +
        '<label>Tope anual (h)<input name="tope" inputmode="numeric" value="' + c.tope + '"></label><label>Avisar al llegar a (h)<input name="aviso" inputmode="numeric" value="' + c.aviso + '"></label></div>' +
        '<b>Resumen que recibe el trabajador</b><div class="seg" style="margin:0"><button type="button" class="' + (c.resumen !== 'importe' ? 'on' : '') + '" data-exres="horas">Solo horas</button><button type="button" class="' + (c.resumen === 'importe' ? 'on' : '') + '" data-exres="importe">Horas e importe</button></div>' +
        '<b>Gestoría</b><label>Correo de la gestoría<input name="email" type="email" placeholder="nominas@gestoria.es" value="' + esc(c.gestoria.email || '') + '"></label>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><label>Día de envío de cada mes<input name="dia" type="number" min="1" max="31" value="' + c.gestoria.dia + '"></label>' +
        '<label>Qué se envía<select name="mesenv"><option value="actual"' + (c.gestoria.mes !== 'anterior' ? ' selected' : '') + '>El mes en curso (hasta ese día)</option><option value="anterior"' + (c.gestoria.mes === 'anterior' ? ' selected' : '') + '>El mes anterior completo</option></select></label></div>' +
        '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="auto" style="width:auto"' + (c.gestoria.auto ? ' checked' : '') + '> Enviarlo solo cada mes ese día (desde las 9:00), cerrando el mes</label>' +
        '<small style="color:var(--mut)">Se envía desde talleresreyman@gmail.com con el PDF y el Excel. Si el día no existe en un mes (p. ej. 31), se envía el último día.</small>' +
        '<button class="bt pri" data-exguardar="1">Guardar ajustes</button></div></div>';
      return h;
    }

    // ---------- Inspección ----------
    async function cargarInspeccion() { st.d.ins = await api('GET', '/api/jornada/inspectores'); }
    function pintarInspeccion() {
      const r = st.d.ins;
      if (!r.ok) return '<div class="vacio">' + esc(r.error) + '</div>';
      let h = '<div class="lista"><div class="form" id="fIns"><b>Dar acceso a la Inspección de Trabajo</b><small style="color:var(--mut)">Se genera un código de un solo uso. El inspector entra en <b>' + esc(location.host) + '/inspeccion</b>, lo escribe y puede consultar y exportar el registro de todos los trabajadores (solo lectura) hasta que caduque o lo revoques.</small>' +
        '<label>Nombre o referencia<input name="nombre" placeholder="Ej.: ITSS Madrid · requerimiento 15/11"></label><label>Días de validez<input name="dias" type="number" value="30" min="1" max="90"></label><button class="bt pri" data-crearins="1">Generar código</button>' +
        (st.codigo ? '<div class="codigo">' + esc(st.codigo) + '</div><small style="color:var(--rojo)">Apúntalo ahora: no se vuelve a mostrar.</small>' : '') + '</div></div>';
      h += '<div class="asis-cab"><h3>Accesos creados</h3></div><div class="lista">' + (r.inspectores.length ? r.inspectores.map(i => {
        const vivo = !i.revocado && new Date(i.valido_hasta) > new Date();
        return '<div class="fila"><div class="n"><b>' + esc(i.nombre) + '</b><small>Hasta ' + new Date(i.valido_hasta).toLocaleDateString('es-ES') + ' · ' + (i.codigo_usado ? 'código usado el ' + new Date(i.codigo_usado).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'código sin usar') + '</small></div>' +
          (i.revocado ? '<span class="etq">Revocado</span>' : vivo ? '<button class="bt sec" data-revocar="' + i.id + '">Revocar</button>' : '<span class="etq">Caducado</span>') + '</div>';
      }).join('') : '<div class="vacio" style="padding:14px">Ninguno.</div>') + '</div>';
      h += '<div class="asis-cab"><h3>Registro de consultas y exportaciones</h3></div><div class="lista tscroll"><table class="tabla"><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Periodo</th><th>Trabajadores</th></tr>' +
        r.accesos.map(a => '<tr><td class="num">' + new Date(a.cuando).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</td><td>' + esc(a.quien) + '</td><td>' + esc(a.accion) + (a.huella ? '<br><small style="font-family:monospace">' + esc(a.huella.slice(0, 16)) + '…</small>' : '') + '</td><td>' + esc(a.periodo) + '</td><td><small>' + esc(a.trabajadores) + '</small></td></tr>').join('') + '</table></div>';
      return h;
    }

    // ---------- Configuración ----------
    async function cargarConfig() { st.d.cfg = await api('GET', '/api/jornada/config'); }
    function pintarConfig() {
      const r = st.d.cfg;
      if (!r.ok) return '<div class="vacio">' + esc(r.error) + '</div>';
      const c = r.config, g = c.geo || {};
      let h = '<div class="lista"><div class="form" id="fCfg">' +
        '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="activo" style="width:auto"' + (c.activo ? ' checked' : '') + '> <b>Registro de jornada activado</b></label>' +
        '<small style="color:var(--mut)">Mientras está desactivado, solo administración ve el módulo (en pruebas). Al activarlo, los trabajadores ven el botón Entrar y no pueden fichar trabajos sin haber fichado la entrada.</small>' +
        '<hr style="border:0;border-top:1px solid var(--line);width:100%">' +
        '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="geo" style="width:auto"' + (g.activo ? ' checked' : '') + '> <b>Comprobar si fichan en el taller</b></label>' +
        '<div class="fnota err">Antes de activarla hay que informar a la plantilla de forma previa y expresa (art. 90 LOPDGDD). Solo se guarda «en el taller sí/no», nunca las coordenadas, y solo en el momento de fichar.</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><label style="flex:1">Latitud del taller<input name="lat" value="' + (g.lat ?? '') + '"></label><label style="flex:1">Longitud<input name="lng" value="' + (g.lng ?? '') + '"></label><label style="width:110px">Radio (m)<input name="radio" type="number" value="' + (g.radio || 150) + '"></label></div>' +
        '<div><button class="lnk" data-miubic="1">📍 Usar mi ubicación actual (hazlo desde el taller)</button></div>' +
        '<button class="bt pri" data-guardarcfg="1">Guardar configuración</button></div></div>';
      h += '<div class="asis-cab"><h3>Tablet del taller</h3><button class="bt sec" data-crearterm="1">+ Autorizar tablet</button></div>';
      if (st.term) h += '<div class="fnota">Abre este enlace <b>en la tablet</b> (una sola vez) y añádela a la pantalla de inicio:<br><b style="word-break:break-all">' + esc(location.origin + st.term) + '</b></div>';
      h += '<div class="lista">' + (r.terminales.length ? r.terminales.map(t => '<div class="fila"><div class="n"><b>' + esc(t.nombre) + '</b><small>Autorizada el ' + new Date(t.created_at).toLocaleDateString('es-ES') + '</small></div>' + (t.activo ? '<button class="bt sec" data-bajaterm="' + t.id + '">Quitar</button>' : '<span class="etq">Quitada</span>') + '</div>').join('') : '<div class="vacio" style="padding:14px">Ninguna tablet autorizada.</div>') + '</div>';
      h += '<div class="asis-cab"><h3>Integridad del registro</h3><button class="bt sec" data-verificar="1">Comprobar ahora</button></div><div class="lista"><div class="fila"><div class="n"><small>Cada noche se comprueba la cadena de huellas SHA-256 de todos los fichajes y correcciones. Si alguien tocara la base de datos por fuera de la app, se detectaría y llegaría un aviso urgente.</small>' +
        (r.verificacion ? '<b style="margin-top:6px">' + (r.verificacion.resultado === 'verificar_ok' ? '✅ ' : '⛔ ') + esc(r.verificacion.detalle) + '</b><small>' + new Date(r.verificacion.cuando).toLocaleString('es-ES') + '</small>' : '') + '</div></div></div>';
      return h;
    }

    // ---------- Pintar y cargar ----------
    const VISTAS = { mio: [cargarMio, pintarMio], hoy: [cargarHoy, pintarHoy], corregir: [cargarCorregir, pintarCorregir], informes: [cargarInformes, pintarInformes], horarios: [cargarHorarios, pintarHorarios], extras: [cargarExtras, pintarExtras], inspeccion: [cargarInspeccion, pintarInspeccion], config: [cargarConfig, pintarConfig] };
    const vp = crearVistaPuntualidad({ api, toast, esc, st, el, rango: rangoHtml, recargar: soloPintar => soloPintar ? pintar() : ocupado(cargar) });
    VISTAS.puntualidad = [vp.cargar, vp.pintar];
    function pintar() { el.innerHTML = cab() + VISTAS[st.vista][1](); }
    async function cargar() { await VISTAS[st.vista][0](); pintar(); }
    async function ocupado(fn) { if (st.ocupado) return; st.ocupado = true; el.classList.add('cargando'); try { await fn(); } finally { st.ocupado = false; el.classList.remove('cargando'); } }
    const aHoraISO = (dia, hhmmTxt) => new Date(dia + 'T' + hhmmTxt).toISOString();
    const leerMin = v => { const m = String(v || '').trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/); return m ? Number(m[1]) * 60 + Number(m[2] || 0) : 0; };

    const onClick = async e => {
      let t;
      if (st.vista === 'puntualidad' && !e.target.closest('[data-vista],[data-aplicar]') && await vp.onClick(e)) return;
      if ((t = e.target.closest('[data-vista]'))) { st.vista = t.dataset.vista; st.edit = null; st.codigo = null; st.term = null; st.puCfg = false; return ocupado(cargar); }
      if ((t = e.target.closest('[data-jor]'))) return ocupado(async () => { await marcarJornada(api, t.dataset.jor, st.d.j, toast); await cargar(); });
      if ((t = e.target.closest('[data-aplicar]'))) { const a = el.querySelector('#jDesde').value, b = el.querySelector('#jHasta').value; if (a && b) { st.desde = a <= b ? a : b; st.hasta = a <= b ? b : a; } const u = el.querySelector('#jUserInf'); if (u) st.userInf = Number(u.value) || null; return ocupado(cargar); }
      if ((t = e.target.closest('[data-abrir]'))) { const k = t.dataset.abrir; st.abiertos[k] = !st.abiertos[k]; return pintar(); }
      if ((t = e.target.closest('[data-conf]'))) {
        const si = t.dataset.si === '1';
        const comentario = si ? '' : prompt('¿Por qué no estás conforme? (obligatorio)');
        if (!si && !comentario) return;
        return ocupado(async () => { const r = await api('POST', '/api/jornada/conformidad', { correccion_id: Number(t.dataset.conf), conforme: si, comentario }); toast(r.ok ? 'Respuesta guardada' : r.error); await cargar(); });
      }
      if ((t = e.target.closest('[data-solicitar]'))) {
        const texto = prompt('¿Qué hay que corregir el ' + fecha(t.dataset.solicitar) + '? (por ejemplo: «salí a las 16:00 y no fiché»)');
        if (!texto) return;
        return ocupado(async () => { const r = await api('POST', '/api/jornada/solicitud', { fecha: t.dataset.solicitar, texto }); toast(r.ok ? 'Petición enviada a oficina' : r.error); await cargar(); });
      }
      if ((t = e.target.closest('[data-editar]'))) { st.vista = 'corregir'; st.user = Number(t.dataset.editar); st.dia = t.dataset.fecha; st.edit = null; return ocupado(cargar); }
      if ((t = e.target.closest('[data-verdia]'))) { st.user = Number(el.querySelector('#jUser').value); st.dia = el.querySelector('#jDia').value || hoyL(); st.edit = null; return ocupado(cargar); }
      if ((t = e.target.closest('[data-alta]'))) { st.edit = { accion: 'alta' }; return pintar(); }
      if ((t = e.target.closest('[data-cambiar]'))) { st.edit = { accion: 'cambio', marcaje_id: Number(t.dataset.cambiar), tipo: t.dataset.tipo, ts: t.dataset.ts }; return pintar(); }
      if ((t = e.target.closest('[data-anular]'))) { st.edit = { accion: 'anulacion', marcaje_id: Number(t.dataset.anular) }; return pintar(); }
      if ((t = e.target.closest('[data-cancelar]'))) { st.edit = null; return pintar(); }
      if ((t = e.target.closest('[data-guardarcorr]'))) {
        const f = el.querySelector('#fCorr'), v = n => (f.querySelector('[name=' + n + ']') || {}).value;
        const body = { user_id: st.user, accion: st.edit.accion, marcaje_id: st.edit.marcaje_id, motivo_tipo: v('motivo_tipo'), motivo: (v('motivo') || '').trim() };
        if (!body.motivo) return toast('Escribe la explicación');
        if (st.edit.accion !== 'anulacion') { if (!v('hora')) return toast('Pon la hora'); body.ts = aHoraISO(st.dia, v('hora')); body.tipo = st.edit.accion === 'alta' ? v('tipo') : st.edit.tipo; }
        if (st.edit.accion === 'anulacion' && !confirm('¿Anular este fichaje? Seguirá guardado como anulado.')) return;
        return ocupado(async () => { const r = await api('POST', '/api/jornada/corregir', body); toast(r.ok ? (r.propia ? 'Corrección guardada en tu registro.' : 'Corrección guardada. El trabajador recibirá un aviso.') : r.error); if (r.ok) { st.edit = null; st.d.hoy = null; await cargar(); } });
      }
      if ((t = e.target.closest('[data-revisada]'))) { const nota = prompt('Nota de revisión (obligatoria)'); if (!nota) return; return ocupado(async () => { const r = await api('POST', '/api/jornada/incidencias/' + t.dataset.revisada + '/resolver', { nota }); toast(r.ok ? 'Marcada como revisada' : r.error); await cargar(); }); }
      if ((t = e.target.closest('[data-atendida]'))) return ocupado(async () => { const r = await api('POST', '/api/jornada/solicitudes/' + t.dataset.atendida + '/atender'); toast(r.ok ? 'Petición atendida' : r.error); await cargar(); });
      if ((t = e.target.closest('[data-semana]'))) {
        const n = Number(t.dataset.semana);
        if (!n) st.semana = null; else { const d = new Date(((st.d.cal && st.d.cal.semana[0]) || hoyL()) + 'T12:00:00'); d.setDate(d.getDate() + n); st.semana = d.toLocaleDateString('en-CA'); }
        return ocupado(cargar);
      }
      if ((t = e.target.closest('[data-mesmio]'))) { st.mesMio = mesDe(st.mesMio || hoyL().slice(0, 7), Number(t.dataset.mesmio)); return ocupado(cargar); }
      if ((t = e.target.closest('[data-mesex]'))) { st.mesEx = mesDe(st.mesEx || hoyL().slice(0, 7), Number(t.dataset.mesex)); return ocupado(cargar); }
      if ((t = e.target.closest('[data-exres]'))) { el.querySelectorAll('[data-exres]').forEach(b => b.classList.toggle('on', b === t)); return; }
      if ((t = e.target.closest('[data-excerrar]'))) { if (!confirm('¿Cerrar el mes? Se guardan las horas extra tal como están para pasarlas a la gestoría.')) return; return ocupado(async () => { const r = await api('POST', '/api/jornada/extras/cerrar', { mes: st.d.ex.mes }); toast(r.ok ? 'Mes cerrado' : r.error); await cargar(); }); }
      if ((t = e.target.closest('[data-exreabrir]'))) { if (!confirm('¿Reabrir el mes?')) return; return ocupado(async () => { const r = await api('POST', '/api/jornada/extras/reabrir', { mes: st.d.ex.mes }); toast(r.ok ? 'Mes reabierto' : r.error); await cargar(); }); }
      if ((t = e.target.closest('[data-exenviar]'))) { if (!confirm('¿Enviar las horas extra de este mes a ' + st.d.ex.config.gestoria.email + '? Si el mes no está cerrado, se cierra.')) return; return ocupado(async () => { const r = await api('POST', '/api/jornada/extras/enviar', { mes: st.d.ex.mes }); toast(r.ok ? '📧 Enviado a ' + r.email : r.error); await cargar(); }); }
      if ((t = e.target.closest('[data-exguardar]'))) {
        const f = el.querySelector('#fEx'), v = n => (f.querySelector('[name=' + n + ']') || {}).value || '';
        const precios = {}; f.querySelectorAll('[name=precio]').forEach(i => { if (i.value.trim()) precios[i.dataset.uid] = i.value.trim(); });
        const body = { precios, ordinaria: leerMin(v('ordinaria')), coef: v('coef'), tope: v('tope'), aviso: v('aviso'), resumen: (f.querySelector('[data-exres].on') || {}).dataset.exres || 'horas',
          gestoria: { email: v('email').trim(), dia: v('dia'), mes: v('mesenv'), auto: f.querySelector('[name=auto]').checked } };
        return ocupado(async () => { const r = await api('POST', '/api/jornada/extras/config', body); toast(r.ok ? 'Ajustes guardados' : r.error); await cargar(); });
      }
      if ((t = e.target.closest('[data-edithor]'))) { st.editHor = Number(t.dataset.edithor) || null; st.horAlterno = null; return pintar(); }
      if ((t = e.target.closest('[data-alterno]'))) { st.horAlterno = t.checked ? Number(t.dataset.alterno) : null; if (!t.checked) { const p = st.d.cal.personas.find(x => x.id === Number(t.dataset.alterno)); if (p && p.vigente && p.vigente.horario) p.vigente.horario.semanas = p.vigente.horario.semanas.slice(0, 1); } return pintar(); }
      if ((t = e.target.closest('[data-guardarhor]'))) {
        const f = el.querySelector('[data-hor="' + t.dataset.guardarhor + '"]'), v = n => (f.querySelector('[name=' + n + ']') || {}).value || '';
        const alterno = f.querySelector('[name=alterno]').checked, semanas = [];
        for (let k = 0; k < (alterno ? 2 : 1); k++) { const s = {}; for (let d = 1; d <= 5; d++) if (v('s' + k + 'e' + d) || v('s' + k + 's' + d)) s[d] = [v('s' + k + 'e' + d), v('s' + k + 's' + d)]; semanas.push(s); }
        const body = { user_id: Number(t.dataset.guardarhor), tipo: v('tipo'), desde: v('desde'), horario: { semanas, inicio: alterno ? v('inicio') : v('desde') } };
        return ocupado(async () => { const r = await api('POST', '/api/jornada/calendario', body); toast(r.ok ? 'Horario guardado' : r.error); if (r.ok) { st.editHor = null; st.horAlterno = null; } await cargar(); });
      }

      if ((t = e.target.closest('[data-crearins]'))) {
        const f = el.querySelector('#fIns');
        return ocupado(async () => { const r = await api('POST', '/api/jornada/inspectores', { nombre: f.querySelector('[name=nombre]').value, dias: Number(f.querySelector('[name=dias]').value) }); if (!r.ok) return toast(r.error); st.codigo = r.codigo; await cargar(); });
      }
      if ((t = e.target.closest('[data-revocar]'))) { if (!confirm('¿Revocar este acceso? El inspector dejará de poder entrar.')) return; return ocupado(async () => { await api('POST', '/api/jornada/inspectores/' + t.dataset.revocar + '/revocar'); toast('Acceso revocado'); await cargar(); }); }
      if ((t = e.target.closest('[data-miubic]'))) {
        if (!navigator.geolocation) return toast('Este dispositivo no da la ubicación');
        if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && !/ReymanApp\/ubicacion/.test(navigator.userAgent || '')) return toast('Hazlo desde el navegador: esta versión de la app «Reyman» aún no puede pedir la ubicación');
        navigator.geolocation.getCurrentPosition(p => { const f = el.querySelector('#fCfg'); f.querySelector('[name=lat]').value = p.coords.latitude.toFixed(6); f.querySelector('[name=lng]').value = p.coords.longitude.toFixed(6); toast('Ubicación copiada. Pulsa Guardar.'); }, () => toast('No se pudo obtener la ubicación'), { enableHighAccuracy: true, timeout: 10000 });
        return;
      }
      if ((t = e.target.closest('[data-guardarcfg]'))) {
        const f = el.querySelector('#fCfg'), v = n => f.querySelector('[name=' + n + ']');
        const body = { activo: v('activo').checked, geo: { activo: v('geo').checked, lat: v('lat').value, lng: v('lng').value, radio: Number(v('radio').value) } };
        if (body.geo.activo && (!body.geo.lat || !body.geo.lng)) return toast('Pon la ubicación del taller para activar la comprobación');
        if (body.activo && !st.d.cfg.config.activo && !confirm('¿Activar el registro de jornada? Todos los trabajadores verán el botón Entrar y tendrán que fichar la entrada antes de fichar trabajos.')) return;
        return ocupado(async () => { const r = await api('POST', '/api/jornada/config', body); toast(r.ok ? 'Configuración guardada' : r.error); await cargar(); });
      }
      if ((t = e.target.closest('[data-crearterm]'))) { const nombre = prompt('Nombre de la tablet', 'Tablet del taller'); if (!nombre) return; return ocupado(async () => { const r = await api('POST', '/api/jornada/terminales', { nombre }); if (!r.ok) return toast(r.error); st.term = r.enlace; await cargar(); }); }
      if ((t = e.target.closest('[data-bajaterm]'))) { if (!confirm('¿Quitar esta tablet? Dejará de poder fichar.')) return; return ocupado(async () => { await api('POST', '/api/jornada/terminales/' + t.dataset.bajaterm + '/baja'); await cargar(); }); }
      if ((t = e.target.closest('[data-verificar]'))) return ocupado(async () => { const r = await api('POST', '/api/jornada/verificar'); toast(r.ok ? (r.resultado.ok ? '✅ ' : '⛔ ') + r.resultado.detalle : r.error); await cargar(); });
    };
    el.addEventListener('click', onClick);
    el.innerHTML = '<div class="vacio">Cargando…</div>';
    await cargar();
    return { destroy() { el.removeEventListener('click', onClick); } };
  }
};
