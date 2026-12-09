// Módulo Taller: "Mis coches" (por situación de GemiCar) y "Taller" (todos los coches por grupos)
import { hora, haySeleccion, esNativa, esMovil, abrirOtraApp } from '../lib.js';
import { cargarJornada, tarjetaJornada, marcarJornada } from '../jornada-ficha.js';
import { crearMedios } from '../medios-ot.js';
import { abrirDocsOT } from '../biblioteca-comun.js';
import { hojaDocsCliente } from '../docs-cliente.js';
import { hojaInformeOT } from '../informe-ot.js';
import { hojaLibroMantenimiento } from '../libro-mantenimiento.js';
import { hojaRecepcion } from '../recepcion-ot.js';
import { hojaSituacion, lineaPeticion } from '../situacion-ot.js';
import { hojaAlbaran, lineaAlbaran } from '../albaran-gemicar.js';
import { botonesRecambios, engancharRecambios } from '../buscar-recambios.js';
import { botonesDoc } from '../imprimir.js';
import { hojaNuevaOT } from '../nueva-ot.js';
import { hojaPresupuestosOT } from '../presupuestos-ot.js';
import { elegirTrabajo } from '../selector-trabajo.js';
import { hojaOrden } from '../orden.js';
import { hojaEntrega } from '../entrega-ot.js';
import { hojaAmpliacion } from '../ampliacion-ot.js';
import { hojaExpediente } from '../expediente-ot.js';
import { crearVistas } from '../taller-vistas.js';
import { kpisDisponibles, kpisElegidos, configurarKpis } from '../taller-kpis.js';
import { vistaGuardada } from '../lib.js';
import { htmlCoste } from './compras.js';

const fecha = s => { if (!s || typeof s !== 'string') return ''; const m = s.match(/^(\d{4})-(\d\d)-(\d\d)(?: (\d\d:\d\d))?/); return m ? m[3] + '/' + m[2] + (m[4] && m[4] !== '00:00' ? ' ' + m[4] : '') : s; };
const pasada = s => { if (!s || typeof s !== 'string') return false; const t = Date.parse(s.replace(' ', 'T')); return t && t < Date.now(); };
const horas = min => { const h = Math.floor(min / 60), m = min % 60; return (h ? h + ' h ' : '') + (m ? m + ' min' : (h ? '' : '0 min')); };
const hoyStr = () => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
// Taller: por orden de llegada (fecha de entrada, la más antigua primero; las citas, la más próxima primero)
const porEntrada = a => a.slice().sort((x, y) => String(x.entrada || '9').localeCompare(String(y.entrada || '9')) || String(x.num).localeCompare(String(y.num)));
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const fechaEntrada = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/); if (!m) return ''; const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return DIAS[d.getDay()] + ' ' + m[3] + '/' + m[2] + (+m[1] !== new Date().getFullYear() ? '/' + m[1].slice(2) : '') + (m[4] && m[4] !== '00:00' ? ' ' + m[4] : ''); };
const orden = a => a.slice().sort((x, y) => String(x.entrega || '9').localeCompare(String(y.entrega || '9')) || String(x.entrada).localeCompare(String(y.entrada)));

export default {
  async mount(el, ctx) {
    const { api, esc } = ctx;
    const SIT = (ctx.taller.taller || {}).situaciones || {};
    const GRUPOS = (ctx.taller.taller || {}).grupos || [];
    const st = { tf: 'todos', plz: null, ti: null, tabGuardada: (() => { try { return localStorage.getItem('taller.tab') || null; } catch (e) { return null; } })(), sitAbiertas: (() => { try { return JSON.parse(localStorage.getItem('taller.sitAbiertas') || '{}'); } catch (e) { return {}; } })(), d: null, tab: null, filtro: 'entaller', verComo: null, abiertos: {}, t: null, hoja: null, hn: null, q: '', ocupado: false, ot: null, otPush: false, hist: {}, autel: {}, rec: {}, ficha: {}, coste: {}, imp: {}, seg: {}, vista: (() => { try { return localStorage.getItem('taller.vista') || 'tarjetas'; } catch (e) { return 'tarjetas'; } })(), ord: { k: 'dias', asc: false } };
    const capa = document.createElement('div'); capa.id = 'tallerCapa'; document.body.appendChild(capa);
    const ficha = ctx.puede('tiempos.fichar');
    const fotos = ctx.puede('taller.fotos');
    const docsCli = ctx.puede('taller.docs_enviar');
    const editaFichas = ['citas.gestionar', 'taller.recepcion', 'materiales.gestionar', 'facturacion.borradores'].some(k => ctx.puede(k));
    const cambiaCli = ['citas.gestionar', 'taller.recepcion'].some(k => ctx.puede(k));
    const med = crearMedios({ api, esc, toast: ctx.toast, repintar: () => pintar() });
    const reloj = min => Math.floor(min / 60) + ':' + ('0' + (min % 60)).slice(-2);
    const crono = desde => { const s = Math.max(0, Math.floor((Date.now() - Date.parse(desde)) / 1000)); return Math.floor(s / 3600) + ':' + ('0' + Math.floor(s / 60) % 60).slice(-2) + ':' + ('0' + s % 60).slice(-2); };

    const enGrupo = (o, g) => g.s.includes(o.sit) && (!g.hoy || (o.entrada || '').slice(0, 10) === hoyStr());
    const grupos = () => GRUPOS.filter(g => !g.parados || st.d.permisos.verParados);
    const misSits = () => st.verComo ? st.verComo.situaciones : st.d.yo.situaciones;
    // situaciones nuevas (01/12/2026): los coches de un mecánico son los que tienen su nombre en la OT (un mecánico por OT)
    const miId = () => st.verComo ? st.verComo.id : st.d.yo.id;
    const esMecVista = () => st.verComo ? !!st.verComo.mecanico : !!st.d.yo.mecanico;
    const misOts = () => st.d.ots.filter(o => (misSits().includes(o.sit) || (esMecVista() && o.mecId && o.mecId === miId())) && !o.fuera && busca(o));
    // Pestaña Taller: oficina y dirección ven todas las situaciones; el resto, las de los grupos (como antes). Los parados solo con permiso.
    const sitParados = () => GRUPOS.filter(g => g.parados).flatMap(g => g.s);
    const visibleTaller = o => (st.d.permisos.verParados || !sitParados().includes(o.sit)) && (st.d.permisos.verTodo || grupos().some(g => enGrupo(o, g)));
    const otsTaller = () => st.d.ots.filter(o => visibleTaller(o) && busca(o));
    // Secciones por situación de GemiCar (las que se llaman igual, juntas), en el orden de su número
    const porSituacion = l => { const m = new Map();
      for (const o of l) { const n = (SIT[o.sit] || ['Situación ' + o.sit])[0]; if (!m.has(n)) m.set(n, { n, c: (SIT[o.sit] || [, '#999'])[1], l: [] }); m.get(n).l.push(o); }
      const cita = n => /CITA CONFIRMADA/i.test(n) ? 0 : 1; // las citas confirmadas, arriba del todo
      return [...m.values()].sort((a, b) => cita(a.n) - cita(b.n) || a.n.localeCompare(b.n, 'es', { numeric: false })); };

    // Situación: los mecánicos la ven sin el código interno de GemiCar («051 EN REP BRYHAN» → «En rep Bryhan»)
    const verCodigos = ctx.puede('taller.ver_clientes');
    const nombreSit = t => { if (verCodigos) return t; const x = String(t || '').replace(/^\d+\s+/, '').toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
    const puedeTerminar = ficha || ctx.puede('taller.ver_todo');
    const fh = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
    const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s-]/g, '');
    const busca = o => !st.q || [o.mat, o.num, o.marca, o.modelo, o.averia, o.cliente, nombreSit((SIT[o.sit] || [''])[0])].some(v => norm(v).includes(norm(st.q)));
    // Vistas visuales (Tablero, Por mecánico, Plano): web/taller-vistas.js
    const verMec = ctx.puede('tiempos.ver_todo');
    const vistas = crearVistas({ get d() { return st.d; }, st, esc, SIT, grupos, enGrupo, nombreSit, hoyStr, busca, crono, fecha, ficha, visible: o => visibleTaller(o), yoNombre: (ctx.yo || {}).nombre || '', mini: o => miniOT(o), sel: o => selTaller(o), porConfirmar: o => porConfirmar(o), misOts: () => misOts(), kpiCfg: true });
    document.body.classList.add('taller-ancho');

    function tarjeta(o) {
      const s = SIT[o.sit] || ['Situación ' + o.sit, '#999'];
      const tot = o.trabajos.reduce((a, t) => a + t.m, 0);
      const enMarcha = st.t && st.t.activo && st.t.activo.ot_id === o.id;
      const term = (o.notas || []).find(n => n.tipo === 'terminado');
      const fut = o.entrada && String(o.entrada).slice(0, 10) > hoyStr(), hoyE = o.entrada && String(o.entrada).slice(0, 10) === hoyStr();
      const fEnt = o.entrada ? '<span class="fent' + (fut ? ' fut' : hoyE ? ' hoy' : '') + '">📅 ' + (fut ? 'Cita ' : '') + (hoyE ? 'Hoy' + (String(o.entrada).slice(11, 16) > '00:00' ? ' ' + String(o.entrada).slice(11, 16) : '') : fechaEntrada(o.entrada)) + '</span>' : '';
      const enTaller = st.tab === 'tal' || !!(st.d && (st.verComo || st.d.yo).agrupar); // en Taller la situación ya va en el título del grupo: en su sitio, la fecha de entrada
      // Tarjeta: lo esencial. Al tocarla se abre la ficha de la OT; «Empezar» y «Parar» siguen aquí para fichar sin entrar.
      let h = '<div class="card' + (enMarcha ? ' marcha' : '') + '" style="--c:' + s[1] + '" data-id="' + esc(o.id) + '"><div class="top" data-abrirot="' + esc(o.id) + '"><span class="plate">' + esc(o.mat || '—') + '</span>' + (o.prueba ? ' <span class="et-prueba">PRUEBA</span>' : '') +
        '<div class="veh">' + esc(o.marca) + '<small>' + esc(o.modelo) + '</small></div>' + (enTaller ? fEnt : '<span class="sit">' + esc(nombreSit(s[0])) + '</span>') + (st.d && st.d.permisos.verTodo ? selTaller(o) : '') + '<span class="flecha">›</span></div>';
      h += '<div class="resumen" data-abrirot="' + esc(o.id) + '">' + (!enTaller ? fEnt : '') + '<span>OT ' + esc(o.num) + '</span>' + (o.entrega ? '<span class="' + (pasada(o.entrega) ? 'tarde' : '') + '">Entrega ' + fecha(o.entrega) + '</span>' : '') +
        (o.trabajos.length ? '<span>' + o.trabajos.length + ' trabajo' + (o.trabajos.length > 1 ? 's' : '') + ' · ' + horas(tot) + '</span>' : '') +
        (enMarcha ? '<span class="marcha">● En marcha</span>' : o.fichaje ? '<span class="marcha">● ' + esc(o.fichaje.de) + '</span>' : '') + (term ? '<span class="term">✅ Terminado</span>' : '') +
        ((o.notas || []).filter(n => n.tipo === 'nota').length ? '<span>📝 ' + o.notas.filter(n => n.tipo === 'nota').length + '</span>' : '') + '</div>';
      if (ficha) h += '<div class="card-fich">' + (enMarcha ? '<button class="bt parar" data-parar="1">⏸ Parar</button>' + (puedeTerminar && !term ? '<button class="bt term" data-terminar="' + esc(o.id) + '">✅ Terminado</button>' : '') : '<button class="bt empezar" data-empezar="' + esc(o.id) + '">▶ Empezar</button>') + '</div>';
      return h + '</div>';
    }

    // ---------- Ficha de la OT: ventana propia con pestañas (enlace #/taller/ot/<id>) ----------
    const PEST = [['res', 'Panel'], ['trab', 'Trabajos'], ['rec', '🔩 Recambios'], ['diag', '🩺 Diagnosis'], ['docs', 'Fotos y docs'], ['cli', 'Cliente'], ['veh', 'Vehículo'], ['vis', '🕘 Visitas y piezas'], ['hist', 'Historial'], ['cos', '💶 Coste']];
    const verCli = () => docsCli || st.d.permisos.infoCliente;
    const verCoste = ctx.puede('compras.costes');
    const pestDisponibles = () => PEST.filter(([k]) => (k !== 'cli' || verCli()) && (k !== 'cos' || verCoste));
    // Orden de las pestañas: el de cada uno (✏️ al final de la barra) o el de su rol; las ocultas no salen (Resumen siempre)
    const prefsPest = () => { const y = ctx.yo || {}, p = y.prefs || {}, r = y.prefsRol || {}; return { orden: p.otPest || r.otPest || [], ocultas: p.otOcultas || (p.otPest ? [] : r.otOcultas || []) }; };
    const pestanas = () => {
      const base = pestDisponibles(), pp = prefsPest();
      const ord = pp.orden.map(k => base.find(x => x[0] === k)).filter(Boolean);
      return [...ord, ...base.filter(x => !ord.includes(x))].filter(([k]) => k === 'res' || !pp.ocultas.includes(k));
    };
    function ordenarPestanas() {
      const base = pestDisponibles(), pp = prefsPest(), visibles = pestanas().map(x => x[0]);
      hojaOrden({ api, toast: ctx.toast, esc, admin: ctx.puede('admin.usuarios') }, { titulo: '✏️ Pestañas de la OT', nota: 'Salen en este orden. Las ocultas no salen (Panel siempre).',
        items: base.map(([k, t]) => ({ id: k, t })), abajo: visibles, ocultos: pp.ocultas, restoTxt: 'Sin colocar (salen al final)',
        alGuardar: async (A, O) => {
          const r = await api('PUT', '/api/yo/preferencias', A === null ? { otPest: null, otOcultas: null } : { otPest: A, otOcultas: (O || []).filter(k => k !== 'res') }).catch(() => null);
          if (!r || !r.ok) { ctx.toast('No se pudo guardar'); return false; }
          ctx.yo.prefs = r.prefs; pintar(); return true;
        },
        alRol: (rol, A, O) => api('PUT', '/api/admin/preferencias-rol', { rol, otPest: A, otOcultas: O }).catch(() => null) });
    }
    const pestInicial = () => 'res'; // de momento Resumen para todos (José, 08/11)
    function abrirOT(id, push = true) {
      st.ot = { id: String(id), pest: pestInicial() };
      if (push && location.hash !== '#/taller/ot/' + encodeURIComponent(id)) { history.pushState(null, '', '#/taller/ot/' + encodeURIComponent(id)); st.otPush = true; }
      pintar();
    }
    function cerrarOT() {
      if (!st.ot) return;
      if (st.otPush) { st.otPush = false; history.back(); return; } // el cambio de dirección cierra la ficha
      st.ot = null; history.replaceState(null, '', '#/taller'); pintar();
    }
    const otDeHash = () => { const m = location.hash.match(/^#\/taller\/ot\/([^/?#]+)/); return m ? decodeURIComponent(m[1]) : null; };

    function bloqueNotas(o) {
      return (o.notas || []).length ? '<div class="notas">' + o.notas.map(n => '<div class="nota' + (n.tipo === 'terminado' ? ' term' : '') + '"><small>' + (n.tipo === 'terminado' ? '✅ Terminado · ' : '📝 ') + esc(n.quien) + ' · ' + fh(n.cuando) + '</small>' + esc(n.texto || (n.tipo === 'terminado' ? 'Sin nota' : '')) + '</div>').join('') + '</div>' : '';
    }
    function bloqueInfoCliente(o) {
      if (!st.d.permisos.infoCliente) return '';
      return '<div class="icli"><div class="icli-tit"><span>💬 Info para el cliente (IA WhatsApp)</span><button class="bt sec" data-icli="' + esc(o.id) + '">' + (o.infoCliente ? '✏️ Cambiar' : '✏️ Escribir') + '</button></div>' +
        (o.infoCliente ? esc(o.infoCliente.texto) + '<small>' + esc(o.infoCliente.quien) + ' · ' + fh(o.infoCliente.cuando) + '</small>' : '<small>Vacío: si el cliente pregunta, el asistente solo dirá la situación de GemiCar.</small>') + '</div>';
    }
    const planTxt = o => (o.plan || []).map(p => (p.dia === hoyStr() ? 'Hoy' : fecha(p.dia)) + ': ' + esc(p.quien) + ' · ' + horas(p.min)).join(' · ');
    // Panel de control de la OT (30/11/2026, antes «Resumen»): a la izquierda el recorrido del coche por el taller, de la cita a la
    // entrega, con títulos iguales y un botón de acción a la derecha de cada paso; a la derecha, cliente, documentos y notas.
    function pRes(o) {
      const P = st.d.permisos, term = (o.notas || []).find(n => n.tipo === 'terminado');
      const bt = (attrs, txt, pri) => '<button class="bt ' + (pri ? 'pri' : 'sec') + ' mini" ' + attrs + '>' + txt + '</button>';
      const paso = (n, tit, est, filas, acc) => '<div class="rc-paso ' + est + '"><i>' + (est === 'ok' ? '✔' : est === 'act' ? '●' : '○') + '</i><b>' + n + ' · ' + tit + '</b><div class="rc-txt">' + filas.filter(Boolean).map(x => '<div>' + x + '</div>').join('') + '</div><div class="rc-acc">' + (acc || []).filter(Boolean).join('') + '</div></div>';
      const sub = (tit, txt, acc) => '<div class="rc-sub"><span>' + tit + '</span><div class="rc-txt">' + txt + '</div><div class="rc-acc">' + (acc || []).filter(Boolean).join('') + '</div></div>';
      const sd = (segDe(o) || {}).d, pp = sd && sd.pasos ? sd.pasos.presupuesto : null;
      const fut = o.entrada && String(o.entrada).slice(0, 10) > hoyStr();
      let h = '<div class="otp"><section class="rc"><div class="rc-cab">Recorrido del coche</div>';
      // 1 · Cita
      h += paso(1, 'Cita', fut ? 'act' : 'ok', [o.entrada ? (fut ? 'Entra el ' : 'Entrada ') + esc(fechaEntrada(o.entrada)) : 'Sin fecha de entrada'],
        [editaOT(o) ? bt('data-otapp="fechas" data-id="' + esc(o.id) + '"', '📅 Fechas') : '']);
      // 2 · Recepción
      h += paso(2, 'Recepción', o.recepcion ? 'ok' : 'pend', [
        o.recepcion ? 'Hecha ' + fh(o.recepcion.cuando) + (o.recepcion.km != null ? ' · <b>' + Number(o.recepcion.km).toLocaleString('de-DE') + ' km</b>' : '') : 'Sin recepción',
        P.verTodo ? '¿En el taller? ' + selTaller(o) + (o.manual ? ' <small>a mano' + (o.manual.quien ? ' por ' + esc(o.manual.quien) : '') + (o.manual.motivo ? ' · ' + esc(o.manual.motivo) : '') + '</small>' : '') : ''],
        [o.recepcion ? bt('data-recep="' + esc(o.id) + '"', 'Ver') : bt('data-recep="' + esc(o.id) + '"', P.recepcion ? '🚗 Hacer recepción' : 'Ver', P.recepcion)]);
      // 3 · Diagnosis y presupuesto
      h += paso(3, 'Diagnosis y presupuesto', pp === 'aceptado' ? 'ok' : pp === 'pendiente' || pp === 'rechazado' ? 'act' : 'pend', [
        pp === 'aceptado' ? 'Presupuesto aceptado' : pp === 'pendiente' ? 'Presupuesto pendiente de respuesta' : pp === 'rechazado' ? 'Presupuesto no aceptado' : verSeg ? 'Sin presupuesto' : ''],
        [bt('data-otpest="diag"', '🩺 Diagnosis'), P.docsEnviar ? bt('data-amplia="' + esc(o.id) + '"', '🔎 Avería oculta') : '']);
      // 4 · Reparación (situación, trabajos, recambios, coche de sustitución / cortesía)
      const nT = o.trabajos.length, prevM = o.trabajos.reduce((a, t) => a + t.m, 0), hechoM = o.trabajos.reduce((a, t) => a + (t.hecho || 0), 0);
      h += paso(4, 'Reparación', term ? 'ok' : o.fichaje || hechoM ? 'act' : 'pend', [
        '<b>' + esc(nombreSit((SIT[o.sit] || ['Situación ' + o.sit])[0])) + '</b>' + (o.sitDesde ? ' desde ' + fh(o.sitDesde) : ''),
        P.situacion ? lineaPeticion(o.sitPeticion, esc, SIT) : '',
        o.fichaje ? '● Fichando: <b>' + esc(o.fichaje.de) + '</b>' + (o.fichaje.desde ? ' desde ' + esc(String(o.fichaje.desde).slice(11, 16)) : '') : '',
        term ? '✅ <b>Terminado</b> · ' + esc(term.quien) + ' · ' + fh(term.cuando) : ''],
        [P.situacion ? bt('data-sitcambiar="' + esc(o.id) + '"', '🔁 Cambiar situación') : '']);
      h += sub('Trabajos', nT ? nT + ' trabajo' + (nT > 1 ? 's' : '') + ' · ' + horas(prevM) + ' previstas · fichado ' + horas(hechoM) + ((o.plan || []).length ? '<br>🗓️ ' + planTxt(o) : '') : 'Sin trabajos', [bt('data-otpest="trab"', 'Ver trabajos')]);
      h += sub('Recambios', o.sitRec ? esc(o.sitRec) + (o.recambios ? ' · ' + o.recambios + ' líneas de proveedor' : '') : o.recambios ? o.recambios + ' líneas de proveedor' : 'Sin pedidos', [bt('data-otpest="rec"', 'Ver')]);
      if (o.sust || P.cortesia) h += sub('Coche de cortesía', o.sust ? esc(o.sust.mat) + (o.sust.veh ? ' (' + esc(o.sust.veh) + ')' : '') + (o.sust.fecha ? (String(o.sust.tipo || '').toUpperCase() === 'D' ? ' · devuelto el ' : ' desde ') + fecha(o.sust.fecha) : '') + (o.sust.km ? ' · ' + o.sust.km.toLocaleString('de-DE') + ' km' : '') + (o.sust.otraOT ? ' · ahora en la OT ' + esc(o.sust.otraOT) : String(o.sust.tipo || '').toUpperCase() === 'D' || o.sust.devuelto ? '' : o.sust.prevista ? ' · devolución prevista ' + fecha(o.sust.prevista) : '') : 'No tiene',
        [P.cortesia ? bt('data-cortesia="' + esc(o.id) + '"', o.sust && o.sust.sinContrato ? '📄 Hacer el contrato de cesión' : o.sust && o.sust.prestamo ? '📄 Contrato' : 'Prestar') : '']);
      // 5 · Calidad
      h += paso(5, 'Calidad', o.calidad ? 'ok' : 'pend', [o.calidad ? (o.calidad.resultado === 'ok' ? 'Correcto' : '⚠️ Con incidencias') + ' · ' + fh(o.calidad.cuando)
        : P.recepcion ? '<label class="cq-sel"><input type="checkbox" data-calexige="' + esc(o.id) + '"' + (o.calidadExigida ? ' checked' : '') + '> exigido al terminar</label>' : o.calidadExigida ? 'Exigido al terminar' : 'Sin control'], []);
      // 6 · Entrega
      h += paso(6, 'Entrega', o.hojaEntrega ? 'ok' : 'pend', [
        o.hojaEntrega ? 'Entregado · ' + fh(o.hojaEntrega.cuando) : 'Sin entregar',
        P.verTodo && (o.kmEntrada || o.kmSalida) ? 'Km entrada ' + (o.kmEntrada ? Number(o.kmEntrada).toLocaleString('de-DE') : '—') + (o.kmSalida ? ' · <b>salida ' + Number(o.kmSalida).toLocaleString('de-DE') + '</b> <small>(' + esc(o.kmSalidaFuente) + ')</small>' : ' · salida: sin dato') : '',
        P.albaran && !(o.app && o.prueba) && o.albGemicar && o.albGemicar.estado !== 'hecho' ? lineaAlbaran(o.albGemicar, esc) : ''],
        [o.kmSalida && P.verTodo ? bt('data-copiar="' + o.kmSalida + '" title="Copiar los km de salida"', '📋 Km') : '',
         P.verTodo ? (o.hojaEntrega ? bt('data-entrega="' + esc(o.id) + '"', 'Ver') : P.recepcion ? bt('data-entrega="' + esc(o.id) + '"', 'Hacer entrega', true) : '') : '']);
      h += '</section><div class="otp-lado">';
      if (o.app) h += '<div class="otp-caja"><b>' + (o.prueba ? '🧪 OT de prueba de la app' : '🆕 OT creada en la app') + '</b>' + (P.recepcion ? '<div class="rc-acc">' + bt('data-otapp="trab" data-id="' + esc(o.id) + '"', '➕ Trabajo') + bt('data-otapp="cerrar" data-id="' + esc(o.id) + '"', '🏁 Cerrar OT') + bt('data-otapp="anular" data-id="' + esc(o.id) + '"', '🗑️ Anular') + '</div>' : '') + '</div>';
      if (o.app && st.d.situacionesNuevas) h += bloqueSituacionNueva(o);
      h += bloqueInfoCliente(o);
      { const f = fichaDe(o); if (f && f.revision && f.revision.dias != null && f.revision.dias <= 30) h += bloqueRevision(f); }
      h += bloqueImprimir(o);
      const ult = (o.notas || []).filter(n => n.tipo === 'nota').slice(0, 2);
      h += '<div class="otp-caja"><div class="otp-tit"><b>Notas</b><button class="bt sec mini" data-nota="' + esc(o.id) + '">📝 Nota</button>' + (puedeTerminar && !term ? '<button class="bt term mini" data-terminar="' + esc(o.id) + '">✅ Terminado</button>' : '') + '</div>' + (ult.length ? bloqueNotas({ notas: ult }) : '<small class="otp-vacio">Sin notas</small>') + '</div>';
      { const fv = fichaDe(o), vc = ((o.vehiculo && o.vehiculo.campos) || []).find(c => /bastidor|vin/i.test(c.t));
        h += '<div class="otp-caja"><b>Buscar recambios</b><div class="fbt br-fila">' + botonesRecambios({ matricula: o.mat, vin: (fv && fv.vehiculo && fv.vehiculo.bastidor) || (vc && vc.v) || '' }, esc) + '</div></div>'; }
      return h + '</div></div>';
    }
    // Situaciones nuevas (01/12/2026): mecánico de la OT (uno), marcas y «listo para revisar» (antes 051/052/053, 081 y 041)
    function bloqueSituacionNueva(o) {
      const P = st.d.permisos, puede = P.situacion || P.recepcion;
      const mecs = (st.d.mecanicos || []).filter(m => m.mecanico);
      let h = '<div class="otp-caja"><b>👨‍🔧 Mecánico</b> <span>' + esc(o.mecNombre || 'Sin asignar') + '</span>';
      if (puede && mecs.length) h += '<div class="chips" style="margin-top:6px">' + mecs.map(m => '<button class="chip' + (m.id === o.mecId ? ' on' : '') + '" data-otmec="' + esc(o.id) + '" data-uid="' + m.id + '">' + esc(m.nombre) + '</button>').join('') +
        (o.mecId ? '<button class="chip" data-otmec="' + esc(o.id) + '" data-uid="">Quitar</button>' : '') + '</div>';
      if (puede) h += '<div class="chips" style="margin-top:8px">' +
        '<button class="chip' + (o.informeFlota ? ' on' : '') + '" data-otmarca="informe_flota" data-id="' + esc(o.id) + '">📋 Informe para la flota</button>' +
        '<button class="chip' + (o.garantia ? ' on' : '') + '" data-otmarca="garantia" data-id="' + esc(o.id) + '">🛡️ Garantía</button>' +
        (String(o.sit) === '6' || o.revisar ? '<button class="chip' + (o.revisar ? ' on' : '') + '" data-otrevisar="' + esc(o.id) + '">' + (o.revisar ? '📝 Para revisar (quitar)' : '📝 Listo para revisar') + '</button>' : '') + '</div>';
      else h += (o.informeFlota ? ' · 📋 Informe para la flota' : '') + (o.garantia ? ' · 🛡️ Garantía' : '') + (o.revisar ? ' · 📝 Para revisar' : '');
      return h + '</div>';
    }
    function elegirCierre(o) {
      return new Promise(res => {
        const capa = document.createElement('div'); capa.className = 'pa-hoja';
        capa.innerHTML = '<div><h3>🏁 Cerrar la OT ' + esc(o.num) + '</h3><p style="color:var(--mut)">Deja de salir en Taller. ¿Cómo se cierra?</p>' +
          '<button class="bt pri" data-ci="entregado" style="width:100%;margin-top:6px">✅ Entregado</button>' +
          '<button class="bt sec" data-ci="no_vino" style="width:100%;margin-top:6px">🚫 No vino</button>' +
          '<button class="bt sec" data-ci="no_aceptado" style="width:100%;margin-top:6px">👎 Presupuesto no aceptado</button>' +
          '<button class="bt sec" data-ci="" style="width:100%;margin-top:14px">Cancelar</button></div>';
        document.body.appendChild(capa);
        capa.addEventListener('click', e => {
          const b = e.target.closest('[data-ci]'); if (!b && e.target !== capa) return;
          const c = b ? b.dataset.ci : ''; capa.remove();
          if (!c) return res(null);
          const motivo = c === 'entregado' ? '' : prompt(c === 'no_vino' ? '¿Por qué no vino? (opcional)' : '¿Por qué no lo aceptó? (opcional: precio, lo hace en otro sitio…)');
          if (motivo === null) return res(null);
          res({ cierre: c, motivo });
        });
      });
    }
    // PRE › ALB › FACT pequeños en la cabecera de la OT, cada uno con su «＋» para hacer uno nuevo (30/11/2026)
    function segCompacto(o) {
      const x = segDe(o); if (!verSeg) return '';
      if (!x || !x.d) return '<div class="sc"><small>Cargando…</small></div>';
      const d = x.d, P = d.pasos, nPre = d.presupuestos.length + (d.presupuestosGemicar || []).length;
      const fa = (d.facturasApp || []).filter(f => !f.anulada && !f.pruebas), f0 = fa[fa.length - 1] || d.facturas.find(f => !f.anulada);
      const albA = d.albaranesApp || [], albN = albA.length || d.albaranes.length || (d.peticion && d.peticion.estado === 'hecho' ? 1 : 0);
      const albAb = albA.filter(a => a.estado === 'abierto').length;
      const v = { aceptado: 'ok', pendiente: 'esp', rechazado: 'mal', hecho: 'ok', en_curso: 'esp', error: 'mal' };
      const chip = (k, t, cls, txt, puede, mas) => '<span class="sc-g"><button class="sc-p ' + (cls || '') + '" data-segpaso="' + k + '" data-id="' + esc(o.id) + '"' + (puede ? '' : ' disabled') + '><b>' + t + '</b>' + (txt ? ' ' + esc(txt) : '') + '</button>' +
        (mas ? '<button class="sc-mas" data-segpaso="' + k + '" data-segnuevo="1" data-id="' + esc(o.id) + '" title="Nuevo">＋</button>' : '') + '</span>';
      const pre = d.presupuestos[d.presupuestos.length - 1];
      const verDocs = ctx.puede('materiales.ver') || docsCli;
      return '<div class="sc">' +
        chip('pre', 'PRE', v[P.presupuesto], nPre ? (pre ? pre.numero : '') + (nPre > 1 ? ' (' + nPre + ')' : '') + (P.presupuesto === 'aceptado' ? ' 👍' : P.presupuesto === 'pendiente' ? ' ⏳' : P.presupuesto === 'rechazado' ? ' 👎' : '') : '', verDocs, ctx.puede('materiales.gestionar')) + '<i>›</i>' +
        chip('alb', 'ALB', albN ? (albAb ? 'esp' : 'ok') : '', albN ? (albA.length ? albA[albA.length - 1].numero.replace('ALB ', '') : '') + (albN > 1 ? ' (' + albN + ')' : '') + (albAb ? ' ⏳' : '') : '', verDocs, ctx.puede('materiales.gestionar')) + '<i>›</i>' +
        chip('fac', 'FACT', f0 ? 'ok' : '', f0 ? f0.numero : '', verDocs || ctx.puede('facturacion.ver'), ctx.puede('facturacion.borradores') && albAb > 0) + '</div>';
    }
    function pTrab(o) {
      const a = st.t && st.t.activo;
      let h = '';
      if (o.trabajos.length) {
        h += '<div class="otf-tit">Trabajos de la OT' + (ficha ? ' <small>· ▶ empezar · ✔ trabajo hecho (sin terminar el coche)</small>' : '') + '</div><div class="otf-lineas">' + o.trabajos.map(t => {
          const actual = a && a.ot_id === o.id && a.linea_id === t.id, pasa = t.m && t.hecho >= t.m;
          const fin = t.terminado;
          return '<div class="otf-linea' + (actual ? ' on' : '') + (pasa && !fin ? ' pasa' : '') + (fin ? ' hecha' : '') + '"><div><span>' + (fin ? '✔ ' : '') + esc(t.t) + '</span><small>Previsto ' + horas(t.m) + (t.hecho ? ' · fichado ' + horas(t.hecho) : '') + (actual ? ' · ● en marcha' : '') + '</small>' +
            // Quién lo ha fichado y cuánto cada uno
            ((t.quienes || []).length ? '<small class="lin-quien">👤 ' + t.quienes.map(x => '<b>' + esc(x.n || '¿?') + '</b> ' + horas(x.min)).join(' · ') + '</small>' : '') +
            // Hecho por quien lo fichó; marcado por quien lo corrige (si es otra persona)
            (fin ? '<small class="lin-hecho">✔ ' + (() => { const ns = (t.quienes || []).map(x => x.n).filter(Boolean);
              if (!ns.length) return 'Marcado como hecho' + (fin.quien ? ' por ' + esc(fin.quien) : '') + ' (nadie lo fichó)';
              return 'Hecho por ' + esc(ns.join(', ')) + (fin.quien && !ns.includes(fin.quien) ? ' · marcado por ' + esc(fin.quien) : ''); })() + ' · ' + fh(fin.cuando) + '</small>' : '') + '</div>' +
            (puedeTerminar ? '<button class="bt ' + (fin ? 'sec' : 'term') + ' lin-hecha" data-lhecha="' + esc(o.id) + '|' + esc(t.id) + '|' + (fin ? '0' : '1') + (actual ? '|p' : '') + '" title="' + (fin ? 'Volver a dejarlo pendiente' : 'Marcar este trabajo como hecho (el coche sigue abierto)') + '">' + (fin ? '↩' : '✔') + '</button>' : '') +
            // 🗑 quitar (oficina): solo los trabajos puestos en la app (a mano o desde el presupuesto), no los de GemiCar
            (st.d.permisos.recepcion && !fin && !actual && Number(t.id) >= 900000000 ? '<button class="bt sec lin-quitar" data-otapp="quitar" data-id="' + esc(o.id) + '" data-linea="' + esc(t.id) + '" title="Quitar este trabajo de la OT">🗑</button>' : '') +
            (ficha && !fin ? (actual ? '<button class="bt parar" data-parar="1">⏸</button>' : '<button class="bt empezar" data-ir="' + esc(o.id) + '" data-linea="' + esc(t.id) + '">▶</button>') : '') + '</div>';
        }).join('') + '</div><div class="tot"><span>Total</span><b>' + horas(o.trabajos.reduce((x, t) => x + t.m, 0)) + '</b></div>';
      } else h += '<div class="vacio" style="padding:16px"><b>📋</b>Esta OT no tiene trabajos' + (o.app ? '' : ' en GemiCar') + '.' + (ficha ? '<br>Pide a oficina que los añada para poder fichar.' : '') + '</div>';
      // «🧰 Añadir trabajo» (solo oficina y administración): en las OT de la app va a la OT (y a la carga del mecánico);
      // en las de GemiCar, al presupuesto de la OT (la app no escribe trabajos en GemiCar)
      if (ctx.puede('catalogo.ver')) {
        if (st.d.permisos.recepcion) h += '<button class="bt pri" data-otapp="trab" data-id="' + esc(o.id) + '" style="width:100%;margin-top:8px">🧰 Añadir trabajo</button>' +
          '<small style="display:block;color:var(--mut);margin-top:4px">La mano de obra del presupuesto de la app sale aquí sola cuando el cliente lo acepta. 🗑 quita un trabajo de la OT. Al añadir un trabajo, puedes sumarlo también al presupuesto.</small>';
        else if (ctx.puede('materiales.gestionar')) h += '<button class="bt sec" data-trabpre="' + esc(o.id) + '" style="width:100%;margin-top:8px">🧰 Añadir trabajo al presupuesto</button><small style="display:block;color:var(--mut);margin:4px">En las OT de GemiCar el trabajo va al presupuesto; al pasar el albarán entra en GemiCar con el código MO de su familia.</small>';
      }
      if ((o.plan || []).length) h += '<div class="otf-tit">🗓️ Planificación</div><div class="otf-estado"><div>' + planTxt(o) + '</div></div>';
      if (o.materiales && o.materiales.lineas.length) {
        const fmt = u => (Math.round(u * 100) / 100).toString().replace('.', ',');
        h += '<div class="mats"><div class="mats-tit">🔩 Materiales <small>· de la OT</small></div><ul>' +
          o.materiales.lineas.map(m => '<li><b>' + fmt(m.u) + '</b><span>' + esc(m.t) + (m.ref ? '<small>' + esc(m.ref) + '</small>' : '') + '</span></li>').join('') + '</ul></div>';
      }
      return h;
    }
    function pRec(o) {
      const r = st.rec[o.id];
      if (!r) { cargarRec(o.id); return '<div class="vacio">Cargando…</div>'; }
      if (r.error) return '<div class="otf-estado"><div>⚠️ ' + esc(r.error) + '</div></div>';
      const puedeSR = st.d.permisos.sitRec;
      let h = o.sitRec || puedeSR ? '<div class="otf-estado"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">🔩 <b>Situación de recambios:</b> ' + (o.sitRec ? esc(o.sitRec) : '<span style="color:var(--mut)">sin situación</span>') +
        (o.sitRec && !o.sitRecApp ? ' <small style="color:var(--mut)">(de GemiCar)</small>' : '') + (puedeSR ? ' <button class="bt sec mini" data-sitrec="' + esc(o.id) + '">✏️ Cambiar</button>' : '') + '</div></div>' : '';
      if (!r.lineas.length) return h + '<div class="vacio" style="padding:16px"><b>🔩</b>No hay albaranes ni pedidos de proveedor con esta OT apuntada.<br><small>Pon la OT en el aviso del albarán o en Compras (o en GemiCar, en cada línea del albarán).</small></div>';
      const grupos = {};
      for (const l of r.lineas) { const k = l.origen + '|' + l.doc + '|' + l.proveedor; (grupos[k] = grupos[k] || { l: [], c: l }).l.push(l); }
      h += Object.values(grupos).map(g => '<div class="otf-rec"><div class="otf-rec-cab"><b>' + (g.c.origen === 'pedido' ? '📝 Pedido ' : '📦 Albarán ') + esc(g.c.doc || '') + '</b><span>' + esc(g.c.proveedor || '') + ' · ' + fecha(g.c.fecha) + (g.c.refProv ? ' · ref. ' + esc(g.c.refProv) : '') + '</span>' +
          (r.verAlbaran && g.l.some(l => l.albaranId) ? '<button class="bt sec mini" data-albp="' + g.l.find(l => l.albaranId).albaranId + '">📄 Ver albarán</button>' : '') + '</div>' +
        g.l.map(l => '<div class="otf-rec-l"><span>' + esc(l.desc) + (l.codigo ? ' <small>' + esc(l.codigo) + '</small>' : '') + '</span><b>' + String(l.uds).replace('.', ',') + (l.recibidas != null ? ' <small>(' + String(l.recibidas).replace('.', ',') + ' recibidas)</small>' : '') + '</b>' + (r.precios ? '<i>' + (l.importe || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €</i>' : '') + '</div>').join('') + '</div>').join('');
      if (r.precios) h += '<div class="tot"><span>Coste de los albaranes (sin IVA)</span><b>' + (r.total || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €</b></div>';
      h += '<div class="ay-pie">De los albaranes y pedidos de proveedor con esta OT: los de GemiCar y los que se ponen en la app (aviso del albarán, Compras o foto).' + (r.precios ? ' Los precios solo los ve dirección.' : '') + '</div>';
      return h;
    }
    async function cargarRec(id) {
      if (st.recCargando === id) return; st.recCargando = id;
      const r = await api('GET', '/api/taller/' + encodeURIComponent(id) + '/recambios').catch(() => null);
      st.recCargando = null; st.rec[id] = r && r.ok ? r : { lineas: [], error: (r && r.error) || 'No se pudieron cargar los recambios' };
      if (st.ot && st.ot.id === id) pintar();
    }
    const ICO_AUTEL = t => /pre-?scan/i.test(t) ? '🔎' : /post-?scan/i.test(t) ? '✅' : /bater/i.test(t) ? '🔋' : /tbe|neum/i.test(t) ? '🛞' : '🩺';
    function pDiag(o) {
      const vin = ((o.vehiculo && o.vehiculo.campos) || []).find(c => /bastidor|vin/i.test(c.t));
      const url = st.d.diagUrl ? st.d.diagUrl + (st.d.diagUrl.includes('?') ? '&' : '?') + 'ot=' + encodeURIComponent(o.num || '') + '&mat=' + encodeURIComponent(o.mat || '') + (vin ? '&vin=' + encodeURIComponent(vin.v) : '') : '';
      // En el móvil, la tablet o la app instalada abre la app Reyman Diag (reymandiag://) con la OT, la matrícula y el bastidor;
      // si no está instalada, la web de Diag
      const enlace = 'reymandiag://abrir?ot=' + encodeURIComponent(o.num || '') + '&mat=' + encodeURIComponent(o.mat || '') + (vin ? '&vin=' + encodeURIComponent(vin.v) : '');
      // 03/12/2026: consulta técnica a Claude con los datos del coche, la avería y los informes de Autel
      let h = st.d.permisos.verTodo ? '<button class="bt sec otf-diag" data-consia="' + esc(o.id) + '" style="margin-bottom:6px">🤖 Consultar la avería a Claude</button>' : '';
      h += url ? '<a class="bt pri otf-diag" href="' + esc(url) + '" target="_blank" rel="noopener"' + (esNativa() || esMovil() ? ' data-diagapp="' + esc(enlace) + '"' : '') + '>🩺 Abrir Reyman Diag con este coche</a>' : '';
      // Informes de Autel (MS919 y TBE200) guardados en OneDrive por OT y, si no tenían OT, por bastidor
      const au = st.autel[o.id];
      h += '<div class="otf-tit">🩺 Diagnosis Autel' + (au && au.archivos ? ' · ' + au.archivos.length : '') + '</div>';
      if (!au) { cargarAutel(o.id); h += '<div class="vacio" style="padding:12px">Buscando informes…</div>'; }
      else if (au.error) h += '<div class="otf-estado"><div>⚠️ ' + esc(au.error) + '</div></div>';
      else if (!au.archivos.length) h += '<div class="otf-estado"><div>Esta OT no tiene informes de Autel. Al hacer el Pre-Scan o el Post-Scan, pon el número de OT en el Autel para que se archive aquí.</div></div>';
      else h += '<div class="otf-lineas">' + au.archivos.map(a => '<a class="otf-linea otf-autel" href="/api/taller/' + encodeURIComponent(o.id) + '/autel/' + encodeURIComponent(a.id) + '/ver?n=' + encodeURIComponent(a.nombre) + '" target="_blank" rel="noopener"><div><span>' + ICO_AUTEL(a.tipo) + ' ' + esc(a.tipo || 'Informe') + '</span><small>' + esc(fecha(a.fecha)) + (a.vehiculo ? ' · ' + esc(a.vehiculo) : '') + (a.origen === 'bastidor' ? ' · sin OT, por bastidor' : '') + '</small></div><b>PDF ›</b></a>').join('') + '</div>';
      h += '<div class="otf-prox"><b>Próximamente aquí</b><ul><li>Sesiones de Reyman Diag: averías leídas, datos en vivo, batería y arranque, pruebas de carretera.</li><li>Grabador de fallos intermitentes: préstamo al cliente y grabación con la marca del fallo.</li></ul>' +
        (url ? '' : '<small>El botón para abrir Reyman Diag aparecerá cuando Diag esté instalado en el servidor.</small>') + '</div>';
      return h;
    }
    async function cargarAutel(id) {
      if (st.autelCargando === id) return; st.autelCargando = id;
      const r = await api('GET', '/api/taller/' + encodeURIComponent(id) + '/autel').catch(() => null);
      st.autelCargando = null; st.autel[id] = r && r.ok ? { archivos: r.archivos } : { archivos: [], error: (r && r.error) || 'No se pudo consultar los informes de Autel' };
      if (st.ot && st.ot.id === id) pintar();
    }
    // Coste real de la OT (solo administración): piezas compradas con esta OT y horas fichadas, frente a lo vendido
    function pCoste(o) {
      const c = st.coste[o.id];
      if (!c) { cargarCoste(o.id); return '<div class="vacio" style="padding:12px">Calculando…</div>'; }
      if (c.error) return '<div class="otf-estado"><div>⚠️ ' + esc(c.error) + '</div></div>';
      return '<div style="padding:0 2px">' + htmlCoste(c, esc) + '</div>';
    }
    async function cargarCoste(id) {
      if (st.costeCargando === id) return; st.costeCargando = id;
      const r = await api('GET', '/api/compras/coste-ot/' + encodeURIComponent(id)).catch(() => null);
      st.costeCargando = null; st.coste[id] = r && r.ok ? r : { error: (r && r.error) || 'No se pudo calcular el coste' };
      if (st.ot && st.ot.id === id) pintar();
    }
    function pDocs(o) {
      let h = bloqueImprimir(o);
      if (fotos) h += '<button class="mbtn" data-fotos="' + esc(o.id) + '">📷 Fotos y vídeos' + (o.fotos ? ' · ' + o.fotos : '') + '</button>';
      h += '<div class="fbt"><button class="bt sec" data-docs="' + esc(o.id) + '">📚 Documentos de la OT' + (o.docs ? ' · ' + o.docs : '') + '</button></div>';
      if (docsCli) h += '<div class="fbt"><button class="bt sec" data-dcli="' + esc(o.id) + '">📤 OR / PRE / ALB / FACT (carpeta del cliente)</button></div>';
      return h;
    }
    // ---------- Ficha completa (tablas propias: cliente, vehículo, visitas, piezas, próxima revisión) ----------
    const fA = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
    const eur = c => (Number(c || 0) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';   // como en las facturas y el resto de pantallas
    const kmTxt = k => k ? Number(k).toLocaleString('de-DE') + ' km' : '';
    const NIF_EST = { ok: '✓', aeat: '✓ AEAT', pendiente: '⚠️ pendiente de verificar', revisar: '⚠️ revisar' };
    // Documentos para imprimir de la OT (OR, presupuestos, albarán, entrega, informe, libro, cortesía): Ver e Imprimir
    function impDe(o) {
      const x = st.imp[o.id];
      if (!x || Date.now() - x.t > 30000) cargarImp(o);
      return x;
    }
    async function cargarImp(o) {
      if (st.impCargando === o.id) return; st.impCargando = o.id;
      const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/imprimibles').catch(() => null);
      st.impCargando = null;
      const ant = st.imp[o.id];
      st.imp[o.id] = { t: Date.now(), docs: r && r.ok ? r.documentos : [] };
      if (st.ot && st.ot.id === o.id && JSON.stringify(ant && ant.docs) !== JSON.stringify(st.imp[o.id].docs)) pintar();
    }
    // Seguimiento: presupuesto → albarán → factura (GET /api/taller/:ot/seguimiento, caché 30 s)
    const verSeg = ctx.puede('materiales.ver') || ctx.puede('gemicar.albaran') || docsCli;
    function segDe(o) {
      if (!verSeg) return null;
      const x = st.seg[o.id];
      if (!x || Date.now() - x.t > 30000) cargarSeg(o);
      return x;
    }
    async function cargarSeg(o, forzar) {
      if (st.segCargando === o.id && !forzar) return; st.segCargando = o.id;
      const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/seguimiento').catch(() => null);
      st.segCargando = null;
      const ant = st.seg[o.id];
      st.seg[o.id] = { t: Date.now(), d: r && r.ok ? r : null };
      if (st.ot && st.ot.id === o.id && JSON.stringify(ant && ant.d) !== JSON.stringify(st.seg[o.id].d)) pintar();
    }
    const eurN = n => n == null ? '' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    function bloqueSeguimiento(o) {
      const x = segDe(o);
      if (!x || !x.d) return verSeg ? '<div class="seg-ot"><div class="seg-paso"><small>Cargando el seguimiento…</small></div></div>' : '';
      const d = x.d, P = d.pasos;
      const pAcep = d.presupuestos.find(p => p.respuesta === 'aceptado'), gAcep = (d.presupuestosGemicar || []).find(p => p.aceptado);
      const nPre = d.presupuestos.length + (d.presupuestosGemicar || []).length;
      // número y total del presupuesto (el último; si hay varios, cuántos)
      const todosPre = [...d.presupuestos.map(p => ({ n: 'PRE ' + p.numero, t: p.total })), ...(d.presupuestosGemicar || []).map(p => ({ n: 'PRE ' + p.num + ' (GemiCar)', t: p.total }))];
      const ultPre = todosPre[todosPre.length - 1];
      const txtPre = ultPre ? ultPre.n + (ultPre.t != null ? ' · ' + eurN(ultPre.t) : '') + (nPre > 1 ? ' · ' + nPre + ' presupuestos' : '') : '';
      const pre = P.presupuesto === 'aceptado' ? ['ok', '👍 Aceptado', pAcep ? 'PRE ' + pAcep.numero + ' · ' + eurN(pAcep.total) : 'PRE ' + gAcep.num + ' (GemiCar) · ' + eurN(gAcep.total)]
        : P.presupuesto === 'rechazado' ? ['mal', '👎 No aceptado', txtPre]
        : P.presupuesto === 'pendiente' ? ['esp', '⏳ Pendiente de respuesta', txtPre]
        : ['', 'Sin presupuesto', ctx.puede('materiales.gestionar') ? 'Toca para hacerlo' : ''];
      const pet = d.peticion;
      // número y total del albarán (si hay varios, todos los números y la suma)
      const albs = d.albaranes.length ? d.albaranes : pet && pet.estado === 'hecho' ? [{ numero: pet.numero, total: pet.total }] : [];
      const sumaAlb = albs.reduce((a, x) => a + (Number(x.total) || 0), 0);
      const txtAlb = albs.length ? (albs.length > 1 ? albs.length + ' albaranes ' : 'Nº ') + albs.map(x => x.numero).filter(Boolean).join(', ') + (sumaAlb ? ' · ' + eurN(sumaAlb) : '') : '';
      const alb = P.albaran === 'hecho' ? ['ok', '✔ En GemiCar', txtAlb]
        : P.albaran === 'en_curso' ? ['esp', '⏳ Pasando a GemiCar', (pet && pet.estado === 'bloqueada' ? 'la OT está abierta en GemiCar' : 'en unos minutos') + (pet && pet.total ? ' · ' + eurN(pet.total) : '')]
        : P.albaran === 'error' ? ['mal', '⚠️ Revisar', 'no se pudo pasar']
        : ['', 'Sin albarán', d.app && o.prueba ? 'OT de prueba: no va a GemiCar' : st.d.permisos.albaran ? (P.presupuesto === 'aceptado' ? 'Toca para pasarlo' : 'Cuando el cliente acepte') : ''];
      const f0 = d.facturas.find(f => !f.anulada);
      const fac = f0 ? ['ok', '✔ Facturada', 'Factura ' + f0.numero + ' · ' + fecha(f0.fecha) + (f0.total ? ' · ' + eurN(f0.total) : '') + (f0.url ? ' · toca para verla' : '')]
        : ['', 'Sin factura', P.albaran === 'hecho' ? 'Se factura en GemiCar: sale aquí a los 5 min' : ctx.puede('facturacion.borradores') ? 'Toca para facturar en la app (pruebas)' : ''];
      const paso = (k, icono, tit, v, clic) => '<button class="seg-paso ' + v[0] + '"' + (clic ? ' data-segpaso="' + k + '" data-id="' + esc(o.id) + '"' : ' disabled') + '><span>' + icono + ' ' + tit + '</span><b>' + esc(v[1]) + '</b><small>' + esc(v[2] || '') + '</small></button>';
      return '<div class="seg-ot">' +
        paso('pre', '💶', 'Presupuesto', pre, ctx.puede('materiales.ver') || nPre) + '<i>›</i>' +
        paso('alb', '🧾', 'Albarán', alb, st.d.permisos.albaran && !(d.app && o.prueba)) + '<i>›</i>' +
        paso('fac', '📄', 'Factura', fac, !!f0 || ctx.puede('facturacion.borradores')) +
        '</div>' + (st.d.permisos.albaran && !(d.app && o.prueba) && o.albGemicar && o.albGemicar.estado !== 'hecho' ? lineaAlbaran(o.albGemicar, esc) : '');
    }
    const btExp = o => docsCli || st.d.permisos.archivo ? '<button class="bt sec" data-expe="' + esc(o.id) + '">🗂️ Expediente</button>' : '';
    function bloqueImprimir(o) {
      const x = impDe(o);
      if (!x) return btExp(o) ? '<div class="fbt">' + btExp(o) + '</div>' : '';
      const btAviso = docsCli ? '<button class="bt sec" data-avman="' + esc(o.id) + '">📣 Enviar un aviso al cliente</button>' : '';
      if (!x.docs.length && !btAviso) return btExp(o) ? '<div class="fbt">' + btExp(o) + '</div>' : '';
      if (!x.docs.length) return btAviso ? '<div class="fbt">' + btAviso + '<button class="bt sec" data-wahist="' + esc(o.id) + '">💬 WhatsApp enviados</button>' + btExp(o) + '</div>' : '';
      return '<div class="otf-tit">🖨️ Documentos para imprimir</div><div class="otf-lineas imp-ot">' + x.docs.map(d =>
        '<div class="otf-linea"><div><span>' + esc(d.t) + '</span><small>' + esc(d.sub || '') + (d.impreso ? ' · 🖨️ impreso ' + fecha(d.impreso) : '') + '</small></div><div class="imp-bt">' + botonesDoc(d.url, '👁 Ver') + '</div></div>').join('') + '</div>' +
        '<div class="fbt">' + (docsCli && x.docs.some(d => d.clave) ? '<button class="bt sec" data-dcli="' + esc(o.id) + '">📤 Enviar al cliente por WhatsApp</button>' : '') +
          (docsCli || st.d.permisos.verTodo ? '<button class="bt sec" data-wahist="' + esc(o.id) + '">💬 WhatsApp enviados</button>' : '') + btAviso + btExp(o) + '</div>';
    }
    // Enviar a mano cualquier aviso automático de la OT, por si no salió solo (24/11/2026)
    async function hojaAvisoManual(o) {
      const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
      const cab = '<h3>📣 Enviar un aviso · OT ' + esc(o.num || '') + '</h3>';
      capa.innerHTML = '<div>' + cab + '<div class="vacio">Cargando…</div></div>';
      document.body.appendChild(capa);
      const fd = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      const EST = { enviado: '✅ enviado', simulado: '🧪 simulado', omitido: '⏭️ no salió', error: '⚠️ error', pendiente: '⏳ enviando', aprobar: '✋ esperando visto bueno' };
      let r = null;
      const pintar = () => {
        if (!r || !r.ok) { capa.innerHTML = '<div>' + cab + '<div class="otf-estado tarde"><div>⚠️ ' + esc((r && r.error) || 'No se pudo cargar') + '</div></div><button class="bt sec" data-amx="1" style="width:100%;margin-top:10px">Cerrar</button></div>'; return; }
        capa.innerHTML = '<div>' + cab + '<small style="color:var(--mut)">' + esc([r.cliente, r.telefono ? '📱 +' + r.telefono : '⚠️ sin móvil', r.matricula].filter(Boolean).join(' · ')) + '</small>' +
          (r.baja ? '<div class="otf-estado tarde"><div>⛔ Este cliente pidió no recibir avisos.</div></div>' : '') +
          '<div class="fnota" style="margin-top:6px">Sale al momento, aunque el aviso esté en simulación o prueba. Si ya salió solo, el cliente lo recibirá dos veces.</div>' +
          '<div class="lista">' + r.avisos.map(a => '<div class="fila" style="display:block"><div class="n"><b>' + esc(a.nombre) + '</b><small>' + esc(a.plantilla) +
            (a.ultimo ? ' · último: ' + (EST[a.ultimo.estado] || esc(a.ultimo.estado)) + (a.ultimo.manual ? ' (a mano)' : '') + ' ' + fd(a.ultimo.creado_en) + (a.ultimo.motivo ? ' · ' + esc(a.ultimo.motivo) : '') : ' · aún no ha salido') + '</small></div>' +
            '<div style="font-size:.9em;margin:4px 0;padding:6px 8px;border-radius:8px;background:var(--fondo2,#f4f6f8)">' + esc(a.texto) + '</div>' +
            (a.nota ? '<small style="display:block">' + esc(a.nota) + '</small>' : '') + (a.falta ? '<small style="display:block;color:var(--rojo,#c0392b)">⚠️ ' + esc(a.falta) + '</small>' : '') +
            '<div style="display:flex;gap:6px;margin-top:4px"><button class="bt pri mini" data-amenv="' + a.regla + '"' + (a.bloqueado ? ' disabled' : '') + '>📤 Enviar al cliente</button>' +
            '<button class="bt sec mini" data-amprueba="' + a.regla + '"' + (a.bloqueado ? ' disabled' : '') + '>🧪 A mi móvil</button></div></div>').join('') + '</div>' +
          '<button class="bt sec" data-amx="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
      };
      const cargarAv = async () => { r = await api('GET', '/api/automaticos/ot/' + encodeURIComponent(o.id) + '/manual').catch(() => ({ ok: false, error: 'Sin conexión' })); pintar(); };
      capa.addEventListener('click', async e => {
        if (e.target === capa || e.target.closest('[data-amx]')) return capa.remove();
        const b = e.target.closest('[data-amenv],[data-amprueba]'); if (!b) return;
        const prueba = !!b.dataset.amprueba, id = Number(b.dataset.amenv || b.dataset.amprueba);
        const a = r.avisos.find(x => x.regla === id);
        let cuerpo = { regla: id, prueba };
        if (!prueba) {
          // 04/12/2026: WhatsApp o correo, y a qué teléfono o correo
          const { elegirEnvio } = await import('../elegir-envio.js');
          const dest = await elegirEnvio({ esc, titulo: '«' + a.nombre + '» a ' + (r.cliente || 'el cliente'), telefonos: r.telefonos || [], emails: r.emails || [] });
          if (!dest) return;
          cuerpo = Object.assign(cuerpo, dest.canal === 'correo' ? { canal: 'correo', email: dest.email } : { telefono: dest.telefono });
        }
        b.disabled = true; b.textContent = 'Enviando…';
        const x = await api('POST', '/api/automaticos/ot/' + encodeURIComponent(o.id) + '/manual', cuerpo).catch(() => ({ ok: false, error: 'Sin conexión' }));
        ctx.toast(x.ok ? x.msg : (x.error || 'No se pudo enviar'));
        cargarAv();
      });
      cargarAv();
    }
    // ---------- Reyman Connect: móviles del cliente con la app (cerrar el acceso si pierde el móvil) ----------
    const fCx = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }); };
    function bloqueConnect(cod) {
      st.connect = st.connect || {};
      const x = st.connect[cod];
      let h = '<div class="otf-tit">📱 App Reyman Connect</div>';
      if (!x) return h + '<div class="fbt"><button class="bt sec" data-cnx-ver="' + esc(cod) + '">Ver sus móviles</button></div>';
      if (x.cargando) return h + '<div class="vacio" style="padding:8px">Consultando…</div>';
      if (x.error) return h + '<div class="otf-estado tarde"><div>' + esc(x.error) + '</div></div><div class="fbt"><button class="bt sec" data-cnx-ver="' + esc(cod) + '">Reintentar</button></div>';
      const act = x.moviles.filter(m => m.activo);
      if (!x.moviles.length) return h + '<div class="otf-estado"><div>No tiene la app en ningún móvil.</div></div>';
      h += '<div class="otf-lineas">' + x.moviles.map(m => '<div class="otf-linea"><div><span>' + esc(m.dispositivo || 'Móvil') + (m.activo ? ' <small>· activo</small>' : m.caducado ? ' <small>· caducado (90 días sin uso)</small>' : ' <small>· cerrado</small>') + '</span>' +
        '<small>Añadido ' + fCx(m.creado) + (m.ultimo_uso ? ' · último uso ' + fCx(m.ultimo_uso) : '') + (!m.activo && m.revocado_por ? ' · cerrado por ' + esc(String(m.revocado_por).split(' · ')[0]) : '') + '</small></div>' +
        (m.activo ? '<button class="bt sec mini" data-cnx-cerrar="' + esc(cod) + '|' + esc(m.id) + '">Cerrar</button>' : '') + '</div>').join('') + '</div>';
      if (act.length) h += '<div class="fbt"><button class="bt sec" data-cnx-cerrar="' + esc(cod) + '|todos">⛔ Cerrar en todos</button></div>';
      return h + '<div class="ay-pie">Si el cliente pierde el móvil o lo cambia, ciérralo aquí: la app borra su ficha en cuanto se abra con internet. Para volver a entrar necesitará un enlace nuevo por WhatsApp.</div>';
    }
    async function cargarConnect(cod) {
      st.connect = st.connect || {};
      st.connect[cod] = { cargando: true }; pintar();
      const r = await api('GET', '/api/taller/connect/' + encodeURIComponent(cod)).catch(() => null);
      st.connect[cod] = r && r.ok ? { moviles: r.moviles } : { error: (r && r.error) || 'No se pudo consultar' };
      pintar();
    }
    async function cerrarConnect(cod, id) {
      const todos = id === 'todos';
      if (!confirm(todos ? '¿Cerrar la app Reyman Connect en todos los móviles de este cliente? Necesitará un enlace nuevo para volver a entrar.' : '¿Cerrar la app Reyman Connect en este móvil?')) return;
      const r = await api('POST', '/api/taller/connect/' + encodeURIComponent(cod) + '/cerrar', { id: todos ? 'todos' : Number(id) }).catch(() => null);
      if (!r || !r.ok) return ctx.toast('⚠️ ' + ((r && r.error) || 'No se pudo cerrar'));
      ctx.toast(todos ? '⛔ Cerrado en todos sus móviles' : '⛔ Móvil cerrado');
      await cargarConnect(cod);
    }
    function fichaDe(o) { const f = st.ficha[o.id]; if (!f) cargarFicha(o); return f; }
    async function cargarFicha(o) {
      if (st.fichaCargando === o.id) return; st.fichaCargando = o.id;
      const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/ficha?mat=' + encodeURIComponent(o.mat || '')).catch(() => null);
      st.fichaCargando = null; st.ficha[o.id] = r && r.ok ? r : { error: (r && r.error) || 'No se pudo cargar la ficha' };
      if (st.ot && st.ot.id === o.id) pintar();
    }
    const filaDato = (t, v) => v ? '<div><span>' + esc(t) + '</span><b>' + v + '</b></div>' : '';
    function bloqueRevision(f) {
      const r = f && f.revision;
      if (!r || r.dias == null) return '';
      const venc = r.dias < 0, pronto = r.dias <= 30;
      return '<div class="otf-estado' + (venc ? ' tarde' : '') + '"><div>🛠️ <b>Próxima revisión:</b> ' + fA(r.prevista) + (venc ? ' · <b>vencida hace ' + (-r.dias) + ' días</b>' : pronto ? ' · <b>en ' + r.dias + ' días</b>' : ' · en ' + r.dias + ' días') +
        (r.motivo ? ' <small>(' + esc(r.motivo === 'km' ? 'por km' : 'por tiempo') + ')</small>' : '') + (r.ultima && r.ultima.fecha ? '<br><small>Última: ' + fA(r.ultima.fecha) + (r.ultima.km ? ' a ' + kmTxt(r.ultima.km) : '') + (r.ultima.ot ? ' · OT ' + esc(r.ultima.ot) : '') + '</small>' : '') + '</div></div>';
    }
    function pCli(o) {
      const f = fichaDe(o);
      let h = '';
      if (f && f.encontrado && f.cliente) {
        const c = f.cliente;
        h += '<div class="otf-tit">Cliente' + (c.codigo ? ' <small>· nº ' + esc(c.codigo) + '</small>' : '') + '</div>';
        if (c.bloqueado) h += '<div class="otf-estado tarde"><div>⛔ <b>Cliente bloqueado</b>' + (c.motivo_bloqueo ? ': ' + esc(c.motivo_bloqueo) : '') + '</div></div>';
        h += '<div class="veh-datos">' + filaDato('Nombre', esc(c.nombre)) +
          (f.contacto ? filaDato('NIF', c.nif ? esc(c.nif) + ' <small>' + (NIF_EST[c.nif_estado] || '') + '</small>' : '<small>Sin NIF (solo factura simplificada)</small>') +
            filaDato('Móvil', c.movil ? '<a href="tel:' + esc(c.movil) + '">' + esc(c.movil) + '</a>' : '') + filaDato('Teléfono', c.telefono ? '<a href="tel:' + esc(c.telefono) + '">' + esc(c.telefono) + '</a>' : '') +
            filaDato('Correo', c.email ? esc(c.email) : '') + filaDato('Dirección', c.direccion ? esc(c.direccion) : '') : '') +
          filaDato('Cliente desde', c.primera ? fA(c.primera) : (c.alta ? fA(c.alta) : '')) + filaDato('Visitas', c.visitas ? c.visitas + (c.ultima ? ' · última ' + fA(c.ultima) : '') : '') +
          (c.factura_agrupada ? filaDato('Facturación', 'Agrupa albaranes (flota)') : '') + filaSegmento(c) + '</div>';
        if (editaFichas && c.id) h += '<div class="fbt"><button class="bt sec" data-edcli="' + c.id + '" data-ot="' + esc(o.id) + '">✏️ Cambiar datos del cliente</button>' +
          (o.app && cambiaCli ? '<button class="bt sec" data-otcli="' + esc(o.id) + '">👤 Cambiar el cliente</button>' : '') + '</div>';
        h += bloqueCondiciones(c);
        if (c.observaciones) h += '<div class="averia">' + esc(c.observaciones) + '</div>';
        if ((c.contactos || []).length) h += '<div class="otf-tit">Personas de contacto</div><div class="otf-lineas">' + c.contactos.map(k => '<div class="otf-linea"><div><span>' + esc(k.nombre || '—') + (k.cargo ? ' <small>' + esc(k.cargo) + '</small>' : '') + '</span><small>' + [k.movil, k.telefono, k.email].filter(Boolean).map(esc).join(' · ') + '</small></div></div>').join('') + '</div>';
        if ((c.otros_coches || []).length) h += '<div class="otf-tit">Otros coches del cliente · ' + c.otros_coches.length + '</div><div class="otf-estado"><div>' + c.otros_coches.map(x => '<span class="plate">' + esc(x.matricula) + '</span> ' + esc([x.marca, x.modelo].filter(Boolean).join(' '))).join('<br>') + '</div></div>';
        if (docsCli && c.codigo) h += bloqueConnect(String(c.codigo));
      } else if (o.cliente) h += '<div class="otf-tit">Cliente</div><div class="otf-estado"><div><b>' + esc(o.cliente) + '</b></div></div>' +
        (o.app && cambiaCli ? '<div class="fbt"><button class="bt sec" data-otcli="' + esc(o.id) + '">👤 Cambiar el cliente</button></div>' : '');
      if (!f) h += '<div class="vacio" style="padding:8px">Cargando la ficha…</div>';
      h += bloqueInfoCliente(o);
      if (docsCli) h += '<div class="fbt"><button class="bt sec" data-inf="' + esc(o.id) + '">📝 Informe para el cliente</button><button class="bt sec" data-dcli="' + esc(o.id) + '">📤 Enviar OR / PRE / ALB / FACT</button></div>';
      return h;
    }
    // Condiciones especiales del cliente: precio de la hora y descuentos propios (presupuesto, albarán y factura)
    function bloqueCondiciones(c) {
      if (!c.id) return '';
      const k = c.condiciones || {}, v = x => x == null ? '' : String(x).replace('.', ',');
      const txt = [k.precioHora != null ? v(k.precioHora) + ' €/h' : '', k.dtoMO != null ? v(k.dtoMO) + ' % mano de obra' : '', k.dtoMaterial != null ? v(k.dtoMaterial) + ' % material' : ''].filter(Boolean).join(' · ');
      if (!ctx.puede('catalogo.gestionar')) return txt ? '<div class="ga-cond">🤝 Condiciones especiales: ' + esc(txt) + '</div>' : '';
      return '<details class="lin-cab"' + (st.condAbierta === c.id ? ' open' : '') + '><summary>🤝 Condiciones especiales<small>' + esc(txt || 'Las generales') + '</small></summary><div class="form">' +
        '<small style="color:var(--mut)">Vacío = lo general de Ajustes. Se aplican al presupuesto, al albarán a GemiCar y a la factura de sus coches.</small>' +
        '<div class="no-fila"><label style="flex:1">Precio hora (€)<input inputmode="decimal" data-ccp="precioHora" value="' + esc(v(k.precioHora)) + '" placeholder="General"></label>' +
        '<label style="flex:1">Dto. mano de obra %<input inputmode="decimal" data-ccp="dtoMO" value="' + esc(v(k.dtoMO)) + '" placeholder="General"></label>' +
        '<label style="flex:1">Dto. material %<input inputmode="decimal" data-ccp="dtoMaterial" value="' + esc(v(k.dtoMaterial)) + '" placeholder="General"></label></div>' +
        '<button class="bt pri" data-ccguardar="' + c.id + '">💾 Guardar condiciones</button></div></details>';
    }
    // Tipo de cliente (particular, empresa, flota, taller…): decide las ofertas del catálogo
    function filaSegmento(c) {
      if (!c.id) return '';
      const SEGN = x => x ? x.charAt(0).toUpperCase() + x.slice(1) : '';
      if (!ctx.puede('catalogo.gestionar')) return c.segmento ? filaDato('Tipo de cliente', esc(SEGN(c.segmento))) : '';
      if (!st.segmentos) { st.segmentos = []; api('GET', '/api/catalogo/segmentos').then(r => { if (r && r.ok) { st.segmentos = r.segmentos; pintar(); } }).catch(() => {}); }
      return filaDato('Tipo de cliente', '<select data-cliseg="' + c.id + '"><option value="">' + (c.tipo === 'empresa' ? '— (empresa)' : '— (particular)') + '</option>' +
        st.segmentos.map(x => '<option value="' + esc(x) + '"' + (x === c.segmento ? ' selected' : '') + '>' + esc(SEGN(x)) + '</option>').join('') + '</select>');
    }
    function pVis(o) {
      const f = fichaDe(o);
      if (!f) return '<div class="vacio">Cargando…</div>';
      if (f.error) return '<div class="otf-estado"><div>⚠️ ' + esc(f.error) + '</div></div>';
      if (!f.encontrado) return '<div class="vacio" style="padding:16px"><b>🕘</b>Este coche todavía no está en la base de la app.<br><small>Se carga cada noche desde GemiCar.</small></div>';
      let h = bloqueRevision(f);
      h += '<div class="otf-tit">🕘 Visitas al taller · ' + f.visitas_total + '</div><div class="otf-lineas">' + f.visitas.map(x =>
        '<details class="otf-linea vis' + (x.esta ? ' on' : '') + '"><summary><div><span>' + fA(x.entrada) + ' · OT ' + esc(String(x.numero)) + (x.esta ? ' <small>(esta)</small>' : '') + '</span><small>' + [kmTxt(x.km), x.estado === 'abierta' ? 'abierta' : '', x.lineas ? x.lineas + ' líneas' : ''].filter(Boolean).join(' · ') + '</small></div>' + (f.precios && x.importe_cent ? '<b>' + eur(x.importe_cent) + '</b>' : '') + '</summary>' +
        (x.averia ? '<div class="averia">' + esc(x.averia) + '</div>' : '') + (x.trabajos ? '<small>🔧 ' + esc(x.trabajos) + '</small>' : '') + '</details>').join('') + '</div>';
      if (f.visitas_total > f.visitas.length) h += '<small>Se muestran las ' + f.visitas.length + ' más recientes.</small>';
      if (f.materiales.length) {
        h += '<div class="otf-tit">🔩 Piezas usadas en este coche · ' + f.materiales.length + '</div><div class="mats"><ul>' + f.materiales.map(m =>
          '<li><b>' + (m.veces > 1 ? m.veces + '×' : '') + '</b><span>' + esc(m.descripcion || '') + (m.referencia ? '<small>' + esc(m.referencia) + '</small>' : '') +
          '<small>Última: ' + fA(m.ultima) + (m.km ? ' · ' + kmTxt(m.km) : '') + ' · OT ' + esc(String(m.ot)) + (f.precios && m.precio_cent ? ' · ' + eur(m.precio_cent) : '') + '</small></span></li>').join('') + '</ul></div>';
      }
      h += '<div class="ay-pie">Historial de GemiCar cargado en la app (se actualiza cada 15 minutos y cada noche).' + (f.precios ? ' Los importes solo los ve dirección.' : '') + '</div>';
      return h;
    }
    // Histórico de WhatsApp de la OT (24/11/2026): qué, cuándo, a quién y si se entregó o se leyó
    async function hojaWhatsApp(o) {
      const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
      capa.innerHTML = '<div><h3>💬 WhatsApp enviados · OT ' + esc(o.num || '') + '</h3><div class="vacio">Cargando…</div></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('[data-wacerrar]')) capa.remove(); if (e.target.closest('[data-waaviso]')) { capa.remove(); hojaAvisoManual(o); } });
      const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/whatsapp?mat=' + encodeURIComponent(o.mat || '')).catch(() => ({ ok: false, error: 'Sin conexión' }));
      const EST = { enviado: ['✓', 'Enviado'], entregado: ['✓✓', 'Entregado'], leido: ['<b style="color:#1d8cf8">✓✓</b>', 'Leído'], fallido: ['⚠️', 'No entregado'], error: ['⚠️', 'Error al enviar'] };
      const ORI = { automatico: '🤖 Aviso automático', prueba: '🧪 Prueba (a tu móvil)', documento: '📄 Documento', informe: '📝 Informe', llamada: '📞 Llamada perdida' };
      const lista = !r.ok ? '<div class="otf-estado tarde"><div>⚠️ ' + esc(r.error || 'No se pudo cargar') + '</div></div>'
        : !r.envios.length ? '<div class="vacio" style="padding:14px"><b>💬</b>Todavía no se ha enviado nada por WhatsApp a esta OT desde la app.</div>'
        : '<div class="lista">' + r.envios.map(w => { const e = EST[w.estado] || ['', w.estado];
            return '<div class="fila"><div class="n"><b>' + esc(w.que || 'Mensaje') + '</b><small>' + fh(w.creado_en) + ' · ' + esc(ORI[w.origen] || w.origen || '') + (w.quien ? ' · ' + esc(w.quien) : '') + ' · +' + esc(w.telefono) +
              (w.ot_ref !== String(o.id) ? ' · al coche' : '') + (w.error ? '<br><span style="color:var(--rojo,#c0392b)">' + esc(w.error) + '</span>' : '') + '</small></div>' +
              '<div style="text-align:right;white-space:nowrap">' + e[0] + '<br><small>' + e[1] + (w.estado_en ? ' ' + fh(w.estado_en) : '') + (!w.seguimiento && w.estado === 'enviado' ? '<br>(sin acuse)' : '') + '</small></div></div>'; }).join('') + '</div>';
      capa.innerHTML = '<div><h3>💬 WhatsApp enviados · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">✓ enviado · ✓✓ entregado · <b style="color:#1d8cf8">✓✓</b> leído · ⚠️ no llegó</small>' +
        '<div style="margin-top:8px">' + lista + '</div>' + (docsCli ? '<button class="bt sec" data-waaviso="1" style="width:100%;margin-top:10px">📣 Enviar un aviso al cliente</button>' : '') +
        '<button class="bt sec" data-wacerrar="1" style="width:100%;margin-top:6px">Cerrar</button></div>';
    }
    // Cambiar fecha de entrada (o de la cita), entrega prevista, km y avería de una OT de la app (24/11/2026)
    // Fechas, km y avería a mano: en las OT de la app y en las de GemiCar (estas se quedan en la app; GemiCar no se toca)
    function editaOT(o) { return !!(o && (st.d.permisos.recepcion || ctx.puede('citas.gestionar') || ctx.puede('taller.situacion'))); }
    function hojaFechasOT(o) {
      const dt = v => { const m = String(v || '').match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/); return m ? m[1] + 'T' + m[2] : /^\d{4}-\d\d-\d\d$/.test(String(v || '')) ? v + 'T08:00' : ''; };
      const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
      capa.innerHTML = '<div><h3>📅 Fechas y datos · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">' + esc([o.mat, o.marca, o.modelo].filter(Boolean).join(' · ')) + '</small>' +
        '<div class="form" style="margin-top:10px"><label>Fecha y hora de entrada (o de la cita)<input type="datetime-local" id="ofEnt" value="' + esc(dt(o.entrada)) + '"></label>' +
        '<label>Reparación<input type="datetime-local" id="ofRep" value="' + esc(dt(o.fechaRep)) + '"></label>' +
        '<label>Entrega prevista<input type="datetime-local" id="ofPrev" value="' + esc(dt(o.prevista || o.entrega)) + '"></label>' +
        '<label>Km<input id="ofKm" inputmode="numeric" value="' + esc(o.km || o.kmEntrada || '') + '"></label>' +
        '<label>Avería / trabajos que pide el cliente<textarea id="ofAv" rows="3">' + esc(o.averia || '') + '</textarea></label></div>' +
        '<small style="display:block;color:var(--mut);margin:4px 0 8px">' + (o.app ? 'Si la OT está en cita confirmada y cambias la fecha, al cliente le llega la confirmación con la fecha nueva (si ese aviso está encendido).'
          : 'OT de GemiCar: lo que cambies se queda en la app (GemiCar no se toca). La agenda de citas usa la fecha nueva; cámbiala también en GemiCar.') + '</small>' +
        '<div style="display:flex;gap:6px"><button class="bt sec" data-ofc="1" style="flex:1">Cancelar</button><button class="bt pri" data-ofg="1" style="flex:2">💾 Guardar</button></div></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', async e => {
        if (e.target === capa || e.target.closest('[data-ofc]')) return capa.remove();
        const b = e.target.closest('[data-ofg]'); if (!b) return;
        const v = id => capa.querySelector('#' + id).value;
        // solo lo que se ha cambiado (lo demás se queda como estaba)
        const body = {};
        if (v('ofEnt') !== dt(o.entrada)) body.entrada = v('ofEnt') ? new Date(v('ofEnt')).toISOString() : '';
        if (v('ofRep') !== dt(o.fechaRep)) body.reparacion = v('ofRep') ? new Date(v('ofRep')).toISOString() : '';
        if (v('ofPrev') !== dt(o.prevista || o.entrega)) body.prevista = v('ofPrev') ? new Date(v('ofPrev')).toISOString() : '';
        if (v('ofKm') !== String(o.km || o.kmEntrada || '')) body.km = v('ofKm');
        if (v('ofAv') !== String(o.averia || '')) body.averia = v('ofAv');
        if (!Object.keys(body).length) return capa.remove();
        b.disabled = true;
        const r = await api('PATCH', (o.app ? '/api/ots-app/' : '/api/taller/') + encodeURIComponent(o.id) + (o.app ? '' : '/datos'), body).catch(() => ({ ok: false, error: 'Sin conexión' }));
        b.disabled = false;
        if (!r.ok) return ctx.toast(r.error || 'No se pudo guardar');
        ctx.toast('Guardado'); capa.remove();
        if (st.seg[o.id]) st.seg[o.id].t = 0;
        return cargar();
      });
    }
    function pVeh(o) {
      const v = o.vehiculo, f = fichaDe(o);
      let h = '';
      if (f && f.encontrado) {
        const x = f.vehiculo;
        h += '<div class="veh-datos">' + filaDato('Matrícula', esc(x.matricula)) + filaDato('Bastidor', esc(x.bastidor)) + filaDato('Marca', esc(x.marca)) + filaDato('Modelo', esc(x.modelo)) +
          filaDato('Combustible', esc(x.combustible)) + filaDato('1ª matriculación', fA(x.fecha_matriculacion)) + filaDato('Últimos km', x.km_ultimo ? kmTxt(x.km_ultimo) + (x.km_fecha ? ' <small>(' + fA(x.km_fecha) + ')</small>' : '') : '') +
          filaDato('Motor', esc(x.motor)) + filaDato('Color', esc(x.color)) + filaDato('Neumáticos', esc(x.neumaticos)) + filaDato('Código llave', esc(x.llave)) + filaDato('Código radio', esc(x.radio)) + filaDato('Última ITV', fA(x.ultima_itv)) + '</div>';
        if (editaFichas && x.id) h += '<div class="fbt"><button class="bt sec" data-edveh="' + x.id + '" data-ot="' + esc(o.id) + '">✏️ Cambiar datos del coche o su titular</button></div>';
        h += '<div class="fbt br-fila">' + botonesRecambios({ matricula: x.matricula || o.mat, vin: x.bastidor }, esc) + '</div>';
        if ((x.revisar || []).length) h += '<div class="otf-estado tarde"><div>⚠️ ' + x.revisar.map(esc).join('<br>') + '</div></div>';
        h += bloqueRevision(f);
        if ((f.titulares || []).length) h += '<div class="otf-tit">Titulares</div><div class="otf-estado"><div>' + f.titulares.map(t => (t.actual ? '● ' : '○ ') + esc(t.nombre) + ' <small>' + esc(t.papel) + (t.actual ? '' : ' · hasta ' + fA(t.hasta)) + '</small>').join('<br>') + '</div></div>';
        if (v) h += '<details class="veh-otros"><summary>Datos de GemiCar de esta OT</summary><div class="veh-datos">' + v.campos.concat(v.otros || []).map(c => '<div><span>' + esc(c.t) + '</span><b>' + esc(c.v) + '</b></div>').join('') + '</div></details>';
        if (docsCli) h += '<div class="fbt"><button class="bt sec" data-libro="' + esc(o.id) + '">📘 Libro de mantenimiento</button></div>';
        return h;
      }
      if (!f) h += '<div class="vacio" style="padding:8px">Cargando la ficha…</div>';
      h += v ? '<div class="veh-datos">' + v.campos.map(c => '<div><span>' + esc(c.t) + '</span><b>' + esc(c.v) + '</b></div>').join('') + '</div>' +
        (v.otros && v.otros.length ? '<details class="veh-otros"><summary>Más datos de GemiCar (' + v.otros.length + ')</summary><div class="veh-datos">' + v.otros.map(c => '<div><span>' + esc(c.t) + '</span><b>' + esc(c.v) + '</b></div>').join('') + '</div></details>' : '')
        : '<div class="vacio" style="padding:16px"><b>🚗</b>No hay ficha de este vehículo en GemiCar.</div>';
      if (docsCli) h += '<div class="fbt"><button class="bt sec" data-libro="' + esc(o.id) + '">📘 Libro de mantenimiento</button></div>';
      return h;
    }
    const ICO_H = { nota: '📝', terminado: '✅', envio: '📤', fichaje: '⏱️', foto: '📷', plan: '🗓️', situacion: '🔁' };
    function pHist(o) {
      const hs = st.hist[o.id];
      if (!hs) { cargarHist(o.id); return '<div class="vacio">Cargando…</div>'; }
      if (!hs.length) return '<div class="vacio"><b>🕘</b>Todavía no hay nada en el historial de esta OT.</div>';
      return '<div class="otf-hist">' + hs.map(e => '<div class="otf-ev ' + e.tipo + '"><i>' + (ICO_H[e.tipo] || '•') + '</i><div><small>' + fh(e.cuando) + (e.quien ? ' · ' + esc(e.quien) : '') + '</small>' + esc(e.texto) + '</div></div>').join('') + '</div>';
    }
    async function cargarHist(id) {
      if (st.histCargando === id) return; st.histCargando = id;
      const r = await api('GET', '/api/taller/' + encodeURIComponent(id) + '/historial').catch(() => null);
      st.histCargando = null; st.hist[id] = (r && r.ok) ? r.eventos : [];
      if (st.ot && st.ot.id === id) pintar();
    }
    function fichaHtml() {
      const o = st.d.ots.find(x => x.id === st.ot.id);
      if (!o) return '<div class="otf-fondo" data-otcerrar="1"></div><div class="otf"><div class="otf-cab"><button class="otf-x" data-otcerrar="1">←</button><b>OT no encontrada</b></div><div class="otf-cuerpo"><div class="vacio"><b>🔎</b>Esta OT ya no está abierta en GemiCar o no tienes acceso a ella.</div></div></div>';
      const s = SIT[o.sit] || ['Situación ' + o.sit, '#999'];
      const enMarcha = st.t && st.t.activo && st.t.activo.ot_id === o.id;
      const prev = o.prevista || o.entrega;
      if (!pestanas().some(([k]) => k === st.ot.pest)) st.ot.pest = 'res';
      const cuerpo = { res: pRes, trab: pTrab, rec: pRec, diag: pDiag, docs: pDocs, cli: pCli, veh: pVeh, vis: pVis, hist: pHist, cos: pCoste }[st.ot.pest](o);
      // Cabecera (30/11/2026): matrícula grande; fechas juntas en una línea; la avería como título con su ✏️, junto a PRE › ALB › FACT y al fichaje
      const fichTxt = enMarcha ? '● En marcha: ' + esc((st.t.activo.linea || '').slice(0, 50)) : o.fichaje ? '● Fichado: ' + esc(o.fichaje.de) : 'Sin fichar ahora';
      return '<div class="otf-fondo" data-otcerrar="1"></div><div class="otf" style="--c:' + s[1] + '">' +
        '<div class="otf-cab"><div class="otf-l1"><button class="otf-x" data-otcerrar="1" title="Cerrar">←</button><span class="plate xl">' + esc(o.mat || '—') + '</span>' +
          '<div class="veh">' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '<small>OT ' + esc(o.num) + (o.prueba ? ' <span class="et-prueba">PRUEBA</span>' : '') + (o.cliente ? ' · ' + esc(o.cliente) : '') + ' · ' + (o.km ? o.km.toLocaleString('de-DE') + ' km' : 'sin km') + (o.llave ? ' · 🔑 ' + esc(o.llave) : '') +
          (o.sitRec ? ' · 🔩 ' + esc(o.sitRec) : '') + (o.sust && !o.sust.devuelto ? ' · 🚗 ' + esc(o.sust.mat) : '') + '</small></div>' +
          '<div class="otf-fechas"><div><small>Entrada</small><b>' + (o.entrada ? fecha(o.entrada) : '—') + '</b></div><div><small>Reparación</small><b>' + (o.fechaRep ? fecha(o.fechaRep) : '—') + '</b></div>' +
          '<div class="' + (prev && pasada(prev) ? 'tarde' : '') + '"><small>Entrega prevista</small><b>' + (prev ? fecha(prev) + (pasada(prev) ? ' ⚠️' : '') : 'Sin fecha') + '</b></div>' +
          (editaOT(o) ? '<button class="otf-fed" data-otapp="fechas" data-id="' + esc(o.id) + '" title="Cambiar las fechas">✏️</button>' : '') + '</div>' +
          '<span class="sit">' + esc(nombreSit(s[0])) + '</span></div>' +
        '<div class="otf-l2b"><div class="otf-av"><small>AVERÍA / MOTIVO</small><div><b>' + (o.averia ? esc(o.averia) : '<span class="otf-sin">Sin apuntar</span>') + '</b>' +
          (editaOT(o) ? '<button class="bt sec mini" data-otapp="fechas" data-id="' + esc(o.id) + '">✏️ Editar</button>' : '') + '</div></div>' +
          segCompacto(o) +
          (ficha ? '<div class="otf-fich"><span>' + fichTxt + '</span>' + (enMarcha ? '<button class="bt parar" data-parar="1">⏸ Parar</button>' : '<button class="bt empezar" data-empezar="' + esc(o.id) + '">▶ Empezar</button>') + '</div>'
            : (o.fichaje ? '<div class="otf-fich"><span>' + fichTxt + '</span></div>' : '')) + '</div>' +
        '</div><div class="seg otf-tabs">' + pestanas().map(([k, t]) => '<button data-otpest="' + k + '" class="' + (st.ot.pest === k ? 'on' : '') + '">' + t + (k === 'rec' && o.recambios ? ' · ' + o.recambios : '') + '</button>').join('') + '<button data-otpestcfg="1" class="otf-tabcfg" title="Ordenar las pestañas">✏️</button></div>' +
        '<div class="otf-cuerpo">' + cuerpo + '</div></div>';
    }

    // Hoja para escribir una nota o avisar de que el coche está terminado
    function hojaNota() {
      const o = st.d.ots.find(x => x.id === st.hn.id); if (!o) return '';
      if (st.hn.tipo === 'icli') return '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja"><div class="hoja-tit"><span class="plate">' + esc(o.mat || '—') + '</span><b>' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</b></div>' +
        '<div class="hoja-sub">💬 Info para el cliente (IA WhatsApp)</div>' +
        '<div class="fnota">Lo que escribas aquí se lo cuenta el asistente al cliente cuando pregunte cómo va su coche. Escríbelo como se lo dirías tú: sin precios ni datos internos. Ej.: «Esperando el paragolpes, llega el jueves; si llega, lo entregamos el viernes».</div>' +
        '<textarea id="hnTxt" maxlength="600" placeholder="Qué puede saber el cliente ahora mismo">' + esc((o.infoCliente || {}).texto || '') + '</textarea>' +
        '<button class="bt pri" data-hnok="1" style="width:100%;margin-top:10px">Guardar</button>' +
        (o.infoCliente ? '<button class="bt sec" data-iclib="1" style="width:100%;margin-top:8px">🗑 Borrar (el asistente vuelve a decir solo la situación)</button>' : '') +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
      const term = st.hn.tipo === 'term';
      return '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja"><div class="hoja-tit"><span class="plate">' + esc(o.mat || '—') + '</span><b>' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</b></div>' +
        '<div class="hoja-sub">' + (term ? '✅ Avisar a oficina de que el coche está terminado' : '📝 Nota para este coche') + '</div>' +
        (term && st.t && st.t.activo && st.t.activo.ot_id === o.id ? '<div class="fnota">Se parará el trabajo que tienes en marcha en este coche.</div>' : '') +
        (term && st.hn.cal ? calidadHtml(st.hn.cal) : '') +
        '<textarea id="hnTxt" maxlength="1000" placeholder="' + (term ? 'Algo que deba saber oficina (opcional): ruidos, piezas cambiadas, próxima revisión…' : 'Escribe lo que quieras apuntar') + '"></textarea>' +
        '<button class="bt ' + (term ? 'term' : 'pri') + '" data-hnok="1" style="width:100%;margin-top:10px">' + (term ? '✅ Avisar: terminado' : 'Guardar nota') + '</button>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
    }

    // Control de calidad dentro de «Terminado»
    function calidadHtml(c) {
      const a = c.auto || {}, cv = st.hn.cv || {}, ck = x => x ? ' checked' : '';
      const avisos = [].concat(a.fichajesAbiertos && a.fichajesAbiertos.length ? ['⏱️ Fichaje abierto: ' + a.fichajesAbiertos.map(f => f.nombre).join(', ')] : [],
        a.sinFichar && a.sinFichar.length ? ['🔧 Sin fichar: ' + a.sinFichar.slice(0, 4).join(', ')] : []);
      return '<div class="cq"><b>✅ Control de calidad' + (c.obligatoria ? '' : ' <small>(recomendado)</small>') + '</b>' +
        (avisos.length ? '<div class="fnota" style="background:#fff4e5;color:#8a4b00">' + avisos.map(esc).join('<br>') + '</div>' : '') +
        c.puntos.map((p, i) => '<label class="cq-p"><input type="checkbox" data-cqp="' + i + '"' + ck((cv.puntos || []).includes(p)) + '> ' + esc(p) + '</label>').join('') +
        '<div class="cq-g"><label>Prueba: km de entrada' + (a.kmEntrada ? ' <small>(de la OT)</small>' : '') + '<input id="cqKs" inputmode="numeric" value="' + esc(cv.kmSalida || a.kmEntrada || a.kmRecepcion || '') + '"></label><label>km de salida<input id="cqKl" inputmode="numeric" placeholder="Al volver de la prueba" value="' + esc(cv.kmLlegada || '') + '"></label></div>' +
        '<label class="cq-p"><input type="checkbox" id="cqSp"' + ck(cv.sinPrueba) + '> Sin prueba en carretera' + (a.pruebaNecesaria ? '' : ' (no hace falta en estos trabajos)') + '</label><input id="cqSpM" placeholder="Por qué no (si hacía falta)" style="width:100%" value="' + esc(cv.sinPruebaMotivo || '') + '">' +
        '<label class="cq-p"><input type="checkbox" id="cqLv"' + ck(cv.lavado) + '> Lavado hecho' + (a.lavadoObligatorio ? ' <b>(obligatorio: ' + esc(a.lavadoObligatorio.replace(/^Lleva /, '')) + ')</b>' : '') + '</label>' +
        (c.obligatoria ? '' : '<label class="cq-p"><input type="checkbox" id="cqNo"> Avisar sin control de calidad</label>') + '</div>';
    }
    function calidadValores() {
      const c = st.hn && st.hn.cal; if (!c) return null;
      if (capa.querySelector('#cqNo') && capa.querySelector('#cqNo').checked) return null;
      const v = id => (capa.querySelector('#' + id) || {}).value || '', chk = id => !!(capa.querySelector('#' + id) || {}).checked;
      return { puntos: [...capa.querySelectorAll('[data-cqp]')].filter(x => x.checked).map(x => c.puntos[Number(x.dataset.cqp)]),
        kmSalida: v('cqKs'), kmLlegada: v('cqKl'), sinPrueba: chk('cqSp'), sinPruebaMotivo: v('cqSpM'), lavado: chk('cqLv') };
    }

    // Barra fija arriba: qué tengo en marcha, cuánto llevo y el tiempo previsto del trabajo
    const llevado = a => (a.previoLinea || 0) + Math.max(0, Math.floor((Date.now() - Date.parse(a.inicio)) / 60000));
    function progreso(a) {
      if (!a || !a.objetivo) return '';
      const l = llevado(a), pct = Math.min(100, Math.round(l / a.objetivo * 100)), pasa = l >= a.objetivo;
      return '<div class="fobj' + (pasa ? ' pasa' : '') + '" id="fobj"><div class="tbarra"><i style="width:' + pct + '%"></i></div><span>' + (pasa ? '⚠️ Tiempo previsto cumplido: ' : 'Trabajo: ') + reloj(l) + ' de ' + reloj(a.objetivo) + ' h' + (pasa ? '. Si has terminado, para o cambia.' : '') + '</span></div>';
    }
    // Franja de arriba (30/11/2026): jornada (con «Tiempo sin OT» dentro), lo que tengo en marcha e indicadores, todo compacto en una fila
    function barra() {
      const npBt = ficha && st.t ? '<button class="bt sec np-mini" data-np="1" title="Espera, limpieza, ayuda…">⏳ Tiempo sin OT</button>' : '';
      const jh = st.j ? tarjetaJornada(st.j, esc, npBt) : '';
      let fb = '', bajo = '';
      if (ficha && st.t) {
        const a = st.t.activo;
        fb = a
          ? '<div class="fbar on' + (a.ot_id === 'NP' ? ' np' : '') + '"><div class="n"><small>' + (a.ot_id === 'NP' ? 'SIN OT' : 'EN MARCHA') + '</small><b>' + esc(a.ot_id === 'NP' ? '⏳' : (a.mat || 'OT ' + a.ot_num)) + '</b><span>' + esc(a.linea || a.vehiculo || '') + '</span></div><div class="crono" id="crono">' + crono(a.inicio) + '</div><button class="bt parar" data-parar="1">⏸ Parar</button>' + progreso(a) + '</div>'
          : '<div class="fbar"><div class="n"><small>EN MARCHA</small><b class="fbar-h">' + reloj(st.t.totalHoy) + ' h</b><span>Sin trabajo ahora</span></div>' + (st.j ? '' : npBt) + '</div>';
        // Botones rápidos del coche en marcha (sobre todo para el móvil): fotos, terminado y abrir la OT
        if (a && a.ot_id !== 'NP' && st.d && st.d.ots.some(o => o.id === a.ot_id)) {
          const ya = (st.d.ots.find(o => o.id === a.ot_id).notas || []).some(n => n.tipo === 'terminado');
          bajo += '<div class="fbar-acc">' + (fotos ? '<button class="bt sec" data-fotos="' + esc(a.ot_id) + '">📷 Fotos</button>' : '') + (puedeTerminar && !ya ? '<button class="bt term" data-terminar="' + esc(a.ot_id) + '">✅ Terminado</button>' : '') + '<button class="bt sec" data-abrirot="' + esc(a.ot_id) + '">Ver OT ›</button></div>';
        }
        if (st.t.tareaFija) bajo += '<div class="fija-bt"><span>Te toca: <b>' + esc(st.t.tareaFija.texto) + '</b> (' + st.t.tareaFija.min + ' min)</span><button class="bt pri" data-npir="' + esc(st.t.tareaFija.id) + '">▶ Fichar</button></div>';
        if (st.t.autoSinRevisar) bajo += '<div class="fnota">⚠️ Se te quedó un trabajo en marcha y se paró solo a las 15:55. Oficina lo revisará.</div>';
      }
      const kp = kpisHtml();
      return '<div class="t-top">' + jh + fb + (kp ? '<span class="t-sep"></span>' + kp : '') + '</div>' + bajo;
    }
    // Indicadores: los de la vista ADM o MEC de este usuario
    const vistaKpi = () => vistaGuardada();
    const dispKpis = () => kpisDisponibles({ d: st.d, tieneMios: ctx.puede('taller.mis_coches') && (st.d.yo.situaciones.length || st.d.yo.mecanico || st.d.mecanicos.length), ficha: ficha && !!st.t, modulos: (ctx.modulos || []).map(m => m.id) });
    function kpisHtml() {
      const ids = kpisElegidos(ctx.yo, vistaKpi(), dispKpis());
      cargarKpiExtra(ids);
      return vistas.kpis(ids);
    }
    // Llamadas y avisos: se piden aparte (cada minuto como mucho)
    async function cargarKpiExtra(ids) {
      const quiere = ids.filter(k => k === 'llamadas' || k === 'avisos');
      if (!quiere.length || st.kpiPidiendo || Date.now() - (st.kpiT || 0) < 60000) return;
      st.kpiPidiendo = true; st.kpiT = Date.now(); const x = Object.assign({}, st.kpiExtra);
      if (quiere.includes('llamadas')) { const r = await api('GET', '/api/clientes/llamadas').catch(() => null); if (r && r.ok) x.llamadas = r.pendientes || 0; }
      if (quiere.includes('avisos')) { const r = await api('GET', '/api/avisos/resumen').catch(() => null); if (r && r.ok) x.avisos = r.pendientes || 0; }
      st.kpiPidiendo = false; st.kpiExtra = x; pintar();
    }
    // Al tocar un indicador, a su pantalla
    function irKpi(id) {
      const mod = m => (ctx.modulos || []).some(x => x.id === m);
      const tab = (k, tf) => { st.tab = k; if (tf !== undefined) st.tf = tf; try { localStorage.setItem('taller.tab', k); } catch (e) {} if (k === 'mec' && !st.ti) api('GET', '/api/tiempos').then(t => { if (t && t.ok) { st.ti = t; pintar(); } }).catch(() => {}); pintar(); window.scrollTo(0, 0); };
      const tabTablero = tf => { st.vista = 'tarjetas'; tab('tab', tf); };
      const R = {
        plazas: () => tab('pla'), entregas: () => tabTablero('tarde'), pendiente: () => verMec ? tab('mec') : tabTablero('todos'),
        fichando: () => verMec ? tab('mec') : tabTablero('marcha'), parados: () => tabTablero('par'), recambio: () => tabTablero('rec'),
        sinmec: () => tabTablero('sinmec'), terminados: () => tabTablero('term'), porconf: () => tab('pc'), fuera: () => tab('fue'), miscoches: () => tab('mis'),
        entranhoy: () => mod('citas') ? (location.hash = '#/citas') : tab('mis'),
        mishoras: () => mod('tiempos') ? (location.hash = '#/tiempos') : null,
        llamadas: () => mod('llamadas') && (location.hash = '#/llamadas'), avisos: () => mod('avisos') && (location.hash = '#/avisos')
      };
      if (R[id]) R[id]();
    }

    // Hoja para elegir el trabajo (obligatorio)
    function hoja() {
      const o = st.d.ots.find(x => x.id === st.hoja); if (!o) return '';
      const a = st.t && st.t.activo;
      return '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja"><div class="hoja-tit"><span class="plate">' + esc(o.mat || '—') + '</span><b>' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</b></div>' +
        (a && a.ot_id !== o.id ? '<div class="fnota">Se parará lo que tienes en marcha (' + esc(a.mat || a.ot_num) + ').</div>' : '') +
        (o.trabajos.length
          ? '<div class="hoja-sub">¿Qué trabajo vas a hacer?</div>' + o.trabajos.map(t => {
            const pasa = t.m && t.hecho >= t.m, actual = a && a.ot_id === o.id && a.linea_id === t.id;
            return '<button class="op-linea' + (actual ? ' on' : '') + (pasa ? ' pasa' : '') + '" data-ir="' + esc(o.id) + '" data-linea="' + esc(t.id) + '"' + (actual ? ' disabled' : '') + '><span>' + (actual ? '● ' : '▶ ') + esc(t.t) + '</span><b>' + (t.hecho ? reloj(t.hecho) + ' / ' : '') + horas(t.m) + '</b></button>';
          }).join('')
          : '<div class="vacio" style="padding:18px"><b>📋</b>Esta OT no tiene trabajos en GemiCar.<br>Pide a oficina que los añada para poder fichar.</div>') +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
    }


    // Hoja para fichar tiempo sin OT (no productivo)
    const NP_DEF = [['sacar_coches', '🚗 Sacar coches'], ['meter_coches', '🅿️ Meter coches'], ['espera_recambio', '📦 Espera de recambio'], ['limpieza', '🧹 Limpieza / orden'], ['repaso', '🔁 Repaso o garantía'], ['ayuda', '🤝 Ayuda a compañero'], ['prueba', '🚗 Prueba de vehículo'], ['formacion', '🎓 Formación'], ['otros', '✏️ Otros']];
    function hojaNP() {
      const a = st.t && st.t.activo;
      // actividades configuradas en Ajustes → ⏳ Sin OT (si el servidor aún no las manda, las de siempre)
      const NP = st.t && Array.isArray(st.t.np) && st.t.np.length ? st.t.np.map(x => [x.k, x.i + ' ' + x.t]) : NP_DEF;
      const conCom = st.t && Array.isArray(st.t.np) ? st.t.np.filter(x => x.comentario).map(x => '«' + x.t + '»').join(', ') : '«Otros»';
      return '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja"><div class="hoja-tit"><b>Tiempo sin OT</b></div>' +
        (a ? '<div class="fnota">Se parará lo que tienes en marcha (' + esc(a.ot_id === 'NP' ? a.linea : (a.mat || a.ot_num)) + ').</div>' : '') +
        '<div class="hoja-sub">¿Qué vas a hacer?</div>' + NP.map(([k, t]) => '<button class="op-linea' + (a && a.ot_id === 'NP' && a.linea_id === k ? ' on' : '') + '" data-npir="' + k + '"><span>' + t + '</span></button>').join('') +
        '<label style="display:block;margin-top:8px;font-size:13px;color:var(--mut)">Comentario' + (conCom ? ' (obligatorio en ' + esc(conCom) + ')' : '') + '<input id="npCom" maxlength="140" placeholder="Ej.: esperando la grúa"></label>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
    }

    // Desplegables por situación (03 CITA CONFIRMADA arriba), por orden de llegada. Se recuerda cuáles están abiertos por pestaña.
    // Selector «En taller ✓ / ✗» de cada OT (oficina lo cambia con un toque; el resto lo ve)
    const puedeEnTaller = () => st.d.permisos.recepcion && st.d.permisos.verTodo;
    function selTaller(o) {
      const t = o.enTaller ? '✓ En taller' : '✗ Fuera', cls = 'ent-sel ' + (o.enTaller ? 'si' : 'no') + (o.manual ? ' man' : '');
      const tit = (o.manual ? 'Puesto a mano' + (o.manual.quien ? ' por ' + o.manual.quien : '') : 'Según la situación de GemiCar') + (puedeEnTaller() ? ' · toca para cambiarlo' : '');
      return puedeEnTaller() ? '<button class="' + cls + '" data-entaller="' + esc(o.id) + '" title="' + esc(tit) + '">' + t + '</button>' : '<span class="' + cls + '" title="' + esc(tit) + '">' + t + '</span>';
    }
    // Fila corta de una OT (grupos plegados): matrícula, OT y el selector; tocándola se abre la ficha
    const miniOT = o => '<div class="mini-ot" data-abrirot="' + esc(o.id) + '" style="--c:' + ((SIT[o.sit] || [, '#999'])[1]) + '"><span class="plate">' + esc(o.mat || '—') + '</span><span class="mini-n">OT ' + esc(String(o.num || '').replace(/^1-A-/, '')) + '</span>' + (o.prueba ? ' <span class="et-prueba">PRUEBA</span>' : '') +
      (o.fichaje ? '<span class="mini-m">●</span>' : '') + selTaller(o) + '</div>';
    // Grupo plegable: plegado se ve la lista corta (matrícula + OT); desplegado, las tarjetas como siempre
    function grupo(k, titulo, color, lista, porDefectoAbierto = false) {
      const abierto = st.sitAbiertas[k] === undefined ? porDefectoAbierto : !!st.sitAbiertas[k];
      return '<section class="sit-grp2' + (abierto ? ' abierto' : '') + '" style="--c:' + color + '"><button class="sg-cab" data-sgk="' + esc(k) + '"><span>' + (abierto ? '▾ ' : '▸ ') + esc(titulo) + '</span><b>' + lista.length + '</b></button>' +
        (abierto ? '<div class="t-cards">' + lista.map(o => tarjeta(o)).join('') + '</div>' : '<div class="mini-l">' + lista.map(miniOT).join('') + '</div>') + '</section>';
    }
    function gruposSit(lista) {
      const k = st.tab === 'mis' ? 'mis|' : '';
      return porSituacion(lista).map(x => grupo(k + x.n, nombreSit(x.n), x.c, porEntrada(x.l))).join('');
    }

    // ---------- 🛠️ Revisiones: próximos mantenimientos (supervisión de mantenimientos) ----------
    const fCm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
    async function cargarMant(forzar) {
      if ((st.man && !forzar && Date.now() - st.man.t < 300000) || st.manCargando) return;
      st.manCargando = true;
      const r = await api('GET', '/api/taller/mantenimientos?dias=' + (st.manDias || 30) + '&vencidos=120').catch(() => ({ ok: false, error: 'Sin conexión' }));
      st.manCargando = false; st.man = Object.assign({ t: Date.now() }, r); pintar();
    }
    function mantVista() {
      if (!st.man) { cargarMant(); return '<div class="vacio">Cargando revisiones…</div>'; }
      const m = st.man;
      if (!m.ok) return '<div class="vacio"><b>⚠️</b>' + esc(m.error || 'No se pudo cargar') + '</div>';
      const q = (st.q || '').toUpperCase().replace(/[\s-]/g, '');
      const lista = (m.lista || []).filter(x => !q || x.matricula.includes(q) || (x.vehiculo || '').toUpperCase().includes(q));
      const D = st.manDias || 30;
      let h = '<div class="mt-cab"><span>Revisión a los 12 meses o 15.000 km (24 meses si la línea dice 24M). ' + (m.vehiculos || 0) + ' vehículos con historial' + (m.actualizado ? ' · datos de ' + esc(hora(m.actualizado)) : '') + '</span>' +
        '<div class="seg">' + [21, 30, 60].map(n => '<button data-mandias="' + n + '" class="' + (D === n ? 'on' : '') + '">' + n + ' días</button>').join('') + '</div></div>';
      if (!m.vehiculos) return h + '<div class="vacio"><b>📭</b>Todavía no ha llegado el historial de mantenimiento de GemiCar (se envía cada noche desde OFICINA2).</div>';
      if (!lista.length) return h + '<div class="vacio"><b>✅</b>Ninguna revisión vence en los próximos ' + D + ' días.</div>';
      const fila = x => '<div class="mt-f' + (x.dias < 0 ? ' venc' : '') + '"><b class="mt-mat">' + esc(x.matricula) + '</b><span class="mt-v">' + esc(x.vehiculo || '') + '</span>' +
        '<span class="mt-u">Última: ' + fCm(x.ultima.fecha) + (x.ultima.km ? ' · ' + Math.round(x.ultima.km).toLocaleString('de-DE') + ' km' : '') + (x.plazoMeses === 24 ? ' · 24M' : '') + '</span>' +
        '<span class="mt-p">' + (x.dias < 0 ? '⚠️ Vencida hace ' + (-x.dias) + ' d' : x.dias === 0 ? 'Vence hoy' : 'En ' + x.dias + ' d') + ' · ' + fCm(x.prevista) + ' <small>(' + (x.motivo === 'km' ? 'por km' + (x.kmAnual ? ', ≈' + Math.round(x.kmAnual / 1000) + '.000 km/año' : '') : 'por tiempo') + ')</small></span></div>';
      const venc = lista.filter(x => x.dias < 0), prox = lista.filter(x => x.dias >= 0);
      if (prox.length) h += '<h4 class="mt-h">Próximas (' + prox.length + ')</h4><div class="mt-l">' + prox.map(fila).join('') + '</div>';
      if (venc.length) h += '<h4 class="mt-h">Vencidas en los últimos 4 meses (' + venc.length + ')</h4><div class="mt-l">' + venc.map(fila).join('') + '</div>';
      return h + '<small style="color:var(--mut);display:block;margin-top:8px">Los avisos por WhatsApp salen cada mañana (L-V) en Avisos para aprobarlos uno a uno o todos a la vez.</small>';
    }

    // ---------- Buscar una OT y vistas de lista (20/11/2026) ----------
    const diasDe = o => { const t = Date.parse(String(o.entrada || '').replace(' ', 'T')); return t ? Math.max(0, Math.floor((Date.now() - t) / 864e5)) : null; };
    // 25/11/2026: columnas a elegir (⚙️ Columnas) y anchura ajustable arrastrando el borde de cada título.
    // Se guarda en este dispositivo para todas las listas del Taller (Mis coches, En el taller, Fuera, Por confirmar y búsqueda).
    const fd = v => v ? fecha(v) : '';
    const COLS_T = [
      ['ent_t', 'En taller', o => o.enTaller ? 1 : 0],
      ['mat', 'Matrícula', o => o.mat || ''], ['veh', 'Vehículo', o => [o.marca, o.modelo].filter(Boolean).join(' ')], ['ot', 'OT', o => String(o.num || '')],
      ['cli', 'Cliente', o => o.cliente || ''], ['sit', 'Situación', o => nombreSit((SIT[o.sit] || [''])[0])], ['rec', 'Recambios', o => o.sitRec || ''],
      ['mec', 'Mecánico', o => vistas.mecDe(o) || ''], ['fich', 'Fichando', o => o.fichaje ? o.fichaje.de || '' : ''],
      ['trab', 'Trabajos', o => (o.trabajos || []).length ? (o.trabajos.filter(t => t.terminado).length + '/' + o.trabajos.length) : ''],
      ['dias', 'Días', o => diasDe(o)], ['entr', 'Entrada', o => o.entrada || ''], ['rep', 'Reparación', o => o.fechaRep || ''], ['ent', 'Entrega', o => o.prevista || o.entrega || ''],
      ['km', 'Km', o => o.km || null], ['averia', 'Avería', o => o.averia || ''], ['plaza', 'Plaza', o => o.plaza ? String(o.plaza) : ''],
      ['llave', 'Llave', o => o.llave || ''], ['fotos', 'Fotos', o => o.fotos || null], ['sust', 'Coche sustitución', o => o.sust && !o.sust.devuelto ? o.sust.mat || '' : '']
    ];
    const COLS_DEF = ['ent_t', 'mat', 'veh', 'ot', 'cli', 'sit', 'mec', 'dias', 'ent'];
    const leerLS = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? def : v; } catch (e) { return def; } };
    const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
    st.tcols = leerLS('taller.cols', COLS_DEF).filter(k => COLS_T.some(c => c[0] === k));
    if (!st.tcols.length) st.tcols = COLS_DEF.slice();
    st.tanchos = leerLS('taller.anchos', {});
    // 26/11/2026: cada pestaña puede tener sus propias columnas y su forma de agrupar (si no, las comunes)
    st.tcolsTab = leerLS('taller.colsTab', {});
    st.agr = leerLS('taller.agrupar', {});
    const colsDe = tk => (st.tcolsTab[tk] || st.tcols).filter(k => COLS_T.some(c => c[0] === k));
    const NOM_PEST = { mis: 'Mis coches', tab: 'En el taller', fue: 'Fuera del taller', pc: 'Por confirmar', bus: 'Búsqueda' };
    function hojaColumnas(tk) {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      let sel = colsDe(tk).slice(), soloEsta = !!st.tcolsTab[tk];
      const pintarH = () => {
        const orden = [...sel, ...COLS_T.map(c => c[0]).filter(k => !sel.includes(k))];
        capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">⚙️ Columnas de la lista</h3><button class="bt sec mini" data-tcx="1">✕</button></div>' +
          '<small style="color:var(--mut)">Marca las que quieres ver y ordénalas con ▲▼. La anchura se cambia arrastrando el borde derecho de cada título.</small><div class="lista" style="margin-top:8px">' +
          orden.map(k => { const c = COLS_T.find(x => x[0] === k), on = sel.includes(k), i = sel.indexOf(k);
            return '<div class="fila"><label style="display:flex;align-items:center;gap:10px;flex:1;cursor:pointer"><input type="checkbox" data-tcc="' + k + '"' + (on ? ' checked' : '') + ' style="width:20px;height:20px">' + esc(c[1]) + '</label>' +
              (on ? '<button class="bt sec mini" data-tcm="' + k + '|-1"' + (i ? '' : ' disabled') + '>▲</button><button class="bt sec mini" data-tcm="' + k + '|1"' + (i < sel.length - 1 ? '' : ' disabled') + '>▼</button>' : '') + '</div>'; }).join('') + '</div>' +
          '<label style="display:flex;align-items:center;gap:10px;margin-top:10px;cursor:pointer"><input type="checkbox" data-tcsolo="1"' + (soloEsta ? ' checked' : '') + ' style="width:20px;height:20px">Solo para «' + esc(NOM_PEST[tk] || tk) + '» (si no, para todas las pestañas)</label>' +
          '<div class="fbt" style="margin-top:10px"><button class="bt sec" data-tcdef="1">Volver a las de siempre</button><button class="bt sec" data-tcanch="1">Anchuras automáticas</button></div>' +
          '<button class="bt pri" data-tcok="1" style="width:100%;margin-top:8px">Aplicar</button></div>';
      };
      capa.addEventListener('change', e => { if (e.target.closest('[data-tcsolo]')) { soloEsta = e.target.checked; return; } const t = e.target.closest('[data-tcc]'); if (!t) return; sel = t.checked ? [...sel, t.dataset.tcc] : sel.filter(k => k !== t.dataset.tcc); pintarH(); });
      capa.addEventListener('click', e => {
        let t;
        if (e.target === capa || e.target.closest('[data-tcx]')) return capa.remove();
        if ((t = e.target.closest('[data-tcm]'))) { const [k, d] = t.dataset.tcm.split('|'); const i = sel.indexOf(k), j = i + Number(d); if (j >= 0 && j < sel.length) { [sel[i], sel[j]] = [sel[j], sel[i]]; pintarH(); } return; }
        if (e.target.closest('[data-tcdef]')) { sel = COLS_DEF.slice(); return pintarH(); }
        if (e.target.closest('[data-tcanch]')) { st.tanchos = {}; guardarLS('taller.anchos', {}); ctx.toast('Anchuras automáticas'); return; }
        if (e.target.closest('[data-tcok]')) {
          if (!sel.length) return ctx.toast('Marca al menos una columna', 'err');
          if (soloEsta) st.tcolsTab[tk] = sel; else { delete st.tcolsTab[tk]; st.tcols = sel; guardarLS('taller.cols', sel); }
          guardarLS('taller.colsTab', st.tcolsTab); capa.remove(); pintar();
        }
      });
      pintarH(); document.body.appendChild(capa);
    }
    // 26/11/2026: lista agrupada a elegir en cada pestaña (situación, mecánico, recambios, entrega, dentro/fuera o sin agrupar)
    const AGRUPAR = [['sit', 'Situación de la OT'], ['mec', 'Mecánico'], ['rec', 'Recambios'], ['ent', 'Fecha de entrega'], ['dentro', 'En taller / fuera'], ['no', 'Sin agrupar']];
    const agrupDe = tk => st.agr[tk] || (tk === 'bus' ? 'no' : 'sit');
    function gruposLista(lista, modo, tk) {
      if (modo === 'sit') {
        const out = [];
        if (tk === 'fue') { const am = lista.filter(o => o.fuera); if (am.length) out.push({ n: '🏠 Marcados fuera a mano', c: '#0E7490', l: am }); lista = lista.filter(o => !o.fuera); }
        return out.concat(porSituacion(lista).map(x => ({ n: nombreSit(x.n), c: x.c, l: x.l })));
      }
      const m = new Map(), add = (n, c, o, ord) => { if (!m.has(n)) m.set(n, { n, c, l: [], ord }); m.get(n).l.push(o); };
      const hoyD = hoyStr();
      for (const o of lista) {
        if (modo === 'mec') { const x = vistas.mecDe(o); add(x || 'Sin mecánico', x ? '#2F6FB3' : '#999', o, x ? 0 : 1); }
        else if (modo === 'rec') add(o.sitRec || 'Sin situación de recambios', o.sitRec ? '#C86A12' : '#999', o, o.sitRec ? 0 : 1);
        else if (modo === 'dentro') add(o.enTaller ? '✓ En el taller' : '✗ Fuera del taller', o.enTaller ? '#1E7F4F' : '#999', o, o.enTaller ? 0 : 1);
        else if (modo === 'ent') {
          const p = String(o.prevista || o.entrega || '').slice(0, 10), dd = p ? Math.round((Date.parse(p) - Date.parse(hoyD)) / 864e5) : null;
          if (dd === null || isNaN(dd)) add('Sin fecha de entrega', '#999', o, 9);
          else if (dd < 0) add('⚠️ Atrasados', '#B42318', o, 0); else if (dd === 0) add('Hoy', '#C86A12', o, 1);
          else if (dd === 1) add('Mañana', '#2F6FB3', o, 2); else if (dd <= 7) add('Próximos 7 días', '#2F6FB3', o, 3); else add('Más adelante', '#5A626C', o, 4);
        }
      }
      return [...m.values()].sort((a, b) => a.ord - b.ord || a.n.localeCompare(b.n, 'es'));
    }
    function listaAgrupada(lista, titulo, tk) {
      const modo = agrupDe(tk);
      const cab = '<div class="t-res-tit" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="flex:1">' + esc(titulo) + ' · ' + lista.length + '</span>' +
        '<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:400">Agrupar por<select data-tagr="' + tk + '" style="width:auto;padding:4px 8px">' + AGRUPAR.map(([k, t]) => '<option value="' + k + '"' + (modo === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        (modo !== 'no' ? '<button class="bt sec mini" data-tabrir="' + tk + '|1">▾ Abrir todos</button><button class="bt sec mini" data-tabrir="' + tk + '|0">▸ Cerrar todos</button>' : '') +
        '<button class="bt sec mini" data-tcols="' + tk + '">⚙️ Columnas</button></div>';
      if (!lista.length) return cab + '<div class="vacio"><b>🔍</b>' + (st.q ? 'Ninguna OT coincide con «' + esc(st.q) + '».' : 'No hay ninguna.') + '</div>';
      if (modo === 'no') return cab + tablaOTs(lista, '', { sinCab: true, tk });
      const gs = gruposLista(lista, modo, tk);
      st.ultGrupos = st.ultGrupos || {}; st.ultGrupos[tk] = gs.map(g => 'L|' + tk + '|' + modo + '|' + g.n);
      return cab + gs.map(g => {
        const k = 'L|' + tk + '|' + modo + '|' + g.n, abierto = st.sitAbiertas[k] === undefined ? true : !!st.sitAbiertas[k];
        return '<section class="sit-grp2' + (abierto ? ' abierto' : '') + '" style="--c:' + g.c + '"><button class="sg-cab" data-sgk="' + esc(k) + '"><span>' + (abierto ? '▾ ' : '▸ ') + esc(g.n) + '</span><b>' + g.l.length + '</b></button>' +
          (abierto ? tablaOTs(g.l, '', { sinCab: true, tk }) : '') + '</section>';
      }).join('');
    }
    function tablaOTs(l, titulo, { sinCab = false, tk = 'bus' } = {}) {
      const cols = colsDe(tk).map(k => COLS_T.find(x => x[0] === k)).filter(Boolean).filter(([k]) => k !== 'cli' || l.some(o => o.cliente));
      const c = COLS_T.find(x => x[0] === st.ord.k) || COLS_T.find(x => x[0] === 'dias');
      const v = o => c[2](o);
      const lista = l.slice().sort((a, b) => { const x = v(a), y = v(b); const r = (x === null || x === '' ? 1 : 0) - (y === null || y === '' ? 1 : 0) || (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })); return st.ord.asc ? r : -r; });
      const cab = sinCab ? '' : '<div class="t-res-tit" style="display:flex;align-items:center;gap:8px"><span style="flex:1">' + (titulo ? esc(titulo) + ' · ' + lista.length : '') + '</span><button class="bt sec mini" data-tcols="' + tk + '">⚙️ Columnas</button></div>';
      if (!lista.length) return cab + '<div class="vacio"><b>🔍</b>' + (st.q ? 'Ninguna OT coincide con «' + esc(st.q) + '».' : 'No hay ninguna.') + '</div>';
      const fijo = cols.some(([k]) => st.tanchos[k]);
      return cab + '<div class="t-tabla"><table' + (fijo ? ' class="t-fija"' : '') + '><thead><tr>' + cols.map(([k, t]) => '<th data-tord="' + k + '" class="' + (st.ord.k === k ? 'on' : '') + '"' + (st.tanchos[k] ? ' style="width:' + st.tanchos[k] + 'px"' : '') + '>' + t + (st.ord.k === k ? (st.ord.asc ? ' ▲' : ' ▼') : '') + '<i class="t-rsz" data-trsz="' + k + '" title="Arrastra para cambiar la anchura"></i></th>').join('') + '</tr></thead><tbody>' +
        lista.map(o => { const sc = (SIT[o.sit] || [, '#999'])[1], dd = diasDe(o), p = o.prevista || o.entrega;
          return '<tr data-abrirot="' + esc(o.id) + '" style="--c:' + sc + '">' + cols.map(([k, , f]) =>
            k === 'ent_t' ? '<td>' + selTaller(o) + '</td>'
            : k === 'mat' ? '<td><span class="plate">' + esc(o.mat || '—') + '</span></td>'
            : k === 'sit' ? '<td><span class="t-sit">' + esc(nombreSit((SIT[o.sit] || ['Situación ' + o.sit])[0])) + '</span>' + (o.fuera ? ' <small>🏠 fuera</small>' : '') + '</td>'
            : k === 'dias' ? '<td class="n' + (dd >= 6 && o.enTaller ? ' rojo' : '') + '">' + (dd === null ? '' : dd) + '</td>'
            : k === 'ent' ? '<td class="' + (p && pasada(p) ? 'rojo' : '') + '">' + (p ? fecha(p) : '') + '</td>'
            : k === 'entr' || k === 'rep' ? '<td>' + fd(f(o)) + '</td>'
            : k === 'km' ? '<td class="n">' + (o.km ? Number(o.km).toLocaleString('es-ES') : '') + '</td>'
            : k === 'fotos' ? '<td class="n">' + (o.fotos || '') + '</td>'
            : k === 'fich' ? '<td>' + (o.fichaje ? '🔧 ' + esc(o.fichaje.de || '') : '') + '</td>'
            : k === 'ot' ? '<td>' + esc(String(o.num || '').replace(/^1-A-/, '')) + (o.prueba ? ' <span class="et-prueba">PRUEBA</span>' : '') + '</td>'
            : '<td title="' + esc(f(o)) + '">' + esc(f(o)) + '</td>').join('') + '</tr>'; }).join('') + '</tbody></table></div>';
    }
    // arrastrar el borde de un título: cambia su anchura y la guarda
    el.addEventListener('pointerdown', e => {
      const h = e.target.closest('[data-trsz]'); if (!h) return;
      e.preventDefault(); e.stopPropagation();
      const th = h.parentElement, tabla = th.closest('table'), k = h.dataset.trsz, x0 = e.clientX, w0 = th.getBoundingClientRect().width;
      // al empezar, se fijan las anchuras actuales de todas las columnas para que no salten
      if (!tabla.classList.contains('t-fija')) { tabla.querySelectorAll('th').forEach(t => { t.style.width = Math.round(t.getBoundingClientRect().width) + 'px'; }); tabla.classList.add('t-fija'); }
      st.arrastrando = true;
      const mover = ev => { th.style.width = Math.max(40, Math.round(w0 + ev.clientX - x0)) + 'px'; };
      const soltar = () => {
        document.removeEventListener('pointermove', mover); document.removeEventListener('pointerup', soltar);
        tabla.querySelectorAll('th[data-tord]').forEach(t => { st.tanchos[t.dataset.tord] = Math.round(t.getBoundingClientRect().width); });
        guardarLS('taller.anchos', st.tanchos);
        setTimeout(() => { st.arrastrando = false; }, 50);
      };
      document.addEventListener('pointermove', mover); document.addEventListener('pointerup', soltar);
    });
    // Buscar en TODAS las OT abiertas (dentro y fuera del taller); Intro abre la ficha si solo hay una
    // 01 / 02 (pendiente de confirmar cita o fecha): aún no son citas, van aparte en «⏳ Por confirmar»
    const porConfirmar = o => { const m = String((SIT[o.sit] || [''])[0]).match(/^(\d{2})\b/); return m ? m[1] === '01' || m[1] === '02' : ['2', '3'].includes(String(o.sit)); };
    function porConfirmarVista() {
      const l = st.d.ots.filter(o => porConfirmar(o) && !o.enTaller && visibleTaller(o) && busca(o));
      if (st.vista === 'lista') return listaAgrupada(l, 'Pendientes de confirmar', 'pc');
      if (!l.length) return '<div class="vacio"><b>⏳</b>No hay OT pendientes de confirmar.</div>';
      return '<div class="t-res-ayuda">OT en 01 / 02: todavía no son citas confirmadas ni van a entrar al taller hasta confirmarlas.</div>' +
        porSituacion(l).map(g => grupo('pc|' + g.n, nombreSit(g.n), g.c, porEntrada(g.l))).join('');
    }
    const coincidencias = () => st.d.ots.filter(o => visibleTaller(o) && busca(o));
    function resultados() {
      const l = coincidencias();
      // 25/11/2026: si parece una matrícula, su historial completo sin abrir ninguna OT (aunque no tenga OT abierta)
      const mat = st.q.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const hist = mat.length >= 5 && /\d/.test(mat) && /[A-Z]/.test(mat) ? '<button class="bt sec" data-histmat="' + esc(mat) + '" style="width:100%;margin:6px 0">🕘 Historial del coche ' + esc(mat) + '</button>' : '';
      return '<div class="t-res-ayuda">Buscando en todas las OT abiertas' + (l.length === 1 ? ' · pulsa Intro para abrirla' : '') + '</div>' + hist + listaAgrupada(l, 'Resultados', 'bus');
    }
    const botonVista = () => '<div class="t-vista"><button class="chip' + (st.vista === 'tarjetas' ? ' on' : '') + '" data-tvista="tarjetas">▦ Tarjetas</button><button class="chip' + (st.vista === 'lista' ? ' on' : '') + '" data-tvista="lista">☰ Lista</button></div>';
    // Fuera del taller: por motivo (marcados a mano y por situación de GemiCar)
    function fueraVista() {
      const l = st.d.ots.filter(o => !o.enTaller && !porConfirmar(o) && visibleTaller(o) && busca(o));
      if (st.vista === 'lista') return listaAgrupada(l, 'Fuera del taller', 'fue');
      if (!l.length) return '<div class="vacio"><b>🚗</b>Todas las OT abiertas tienen el coche en el taller.</div>';
      let h = '';
      const aMano = l.filter(o => o.fuera);
      if (aMano.length) h += grupo('fue|__mano', '🏠 Marcados fuera a mano', '#0E7490', aMano);
      for (const g of porSituacion(l.filter(o => !o.fuera))) h += grupo('fue|' + g.n, nombreSit(g.n), g.c, g.l);
      return h;
    }

    function pintar() {
      const d = st.d; if (!d) return;
      const tieneMios = ctx.puede('taller.mis_coches') && (d.yo.situaciones.length || d.yo.mecanico || d.mecanicos.length);
      const TABS = [];
      if (tieneMios) TABS.push(['mis', 'Mis coches · ' + misOts().length]);
      if (d.permisos.verTodo) { TABS.push(['tab', '🚗 En el taller · ' + d.ots.filter(o => o.enTaller && visibleTaller(o)).length + '/' + d.plazas]); TABS.push(['fue', '📋 Fuera del taller · ' + d.ots.filter(o => !o.enTaller && !porConfirmar(o) && visibleTaller(o)).length]); if (verMec) TABS.push(['mec', '👷 Mecánicos']); TABS.push(['pla', '🅿️ Plano']); if (docsCli) TABS.push(['man', '🛠️ Revisiones']);
        const nPc = d.ots.filter(o => porConfirmar(o) && !o.enTaller && visibleTaller(o)).length; if (nPc || st.tab === 'pc') TABS.push(['pc', '⏳ Por confirmar · ' + nPc]); }
      if (!st.tab) st.tab = TABS.some(([k]) => k === st.tabGuardada) ? st.tabGuardada : tieneMios ? 'mis' : 'tab';
      if (!TABS.some(([k]) => k === st.tab)) st.tab = TABS.length ? TABS[0][0] : 'mis';
      el.classList.toggle('t-ancho', st.tab !== 'mis');
      const mis = misOts(), tal = otsTaller();
      // El buscador se crea una sola vez y no se vuelve a pintar al escribir: así el teclado del móvil no pierde el texto
      // ni selecciona las letras al pasar de números a letras en la matrícula.
      // 30/11/2026: debajo de la franja, a la izquierda la búsqueda (pequeña) y «Nueva OT» (grande); a la derecha las pestañas
      if (!el.querySelector('#tBuscar')) el.innerHTML = '<div id="tA"></div><div class="t-fila2"><div class="t-buscar"><span>🔍</span><input type="search" id="tBuscar" placeholder="Matrícula, OT, cliente…" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search"></div><span id="tNueva"></span><div id="tTabs"></div></div><div id="tB"></div>';
      const inp = el.querySelector('#tBuscar'); if (inp.value !== st.q && document.activeElement !== inp) inp.value = st.q;
      el.querySelector('#tA').innerHTML = barra();
      el.querySelector('#tNueva').innerHTML = d.permisos.recepcion && d.permisos.verTodo ? '<button class="bt t-nueva" data-nuevaot="1">＋ Nueva OT' + ((ctx.taller.taller || {}).otsReales ? '' : ' (prueba)') + '</button>' : '';
      let h = '';
      // GemiCar ya solo es de consulta (30/11/2026): la hora de los datos, en pequeño; «Actualizar desde GemiCar» está en Ajustes → GemiCar
      el.querySelector('#tTabs').innerHTML = (TABS.length > 1 ? '<div class="seg t-tabs">' + TABS.map(([k, t]) => '<button data-tab="' + k + '" class="' + (st.tab === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' : '') +
        (!d.gemicarApagado && d.actualizado ? '<small class="t-dato" title="Datos de GemiCar">GemiCar ' + hora(d.actualizado) + '</small>' : '');
      const buscaGlobal = d.permisos.verTodo && st.q.trim();
      if (buscaGlobal) h += resultados();
      else if (st.tab === 'fue') h += botonVista() + fueraVista();
      else if (st.tab === 'pc') h += botonVista() + porConfirmarVista();
      else if (st.tab === 'tab' && st.vista === 'lista') h += botonVista() + listaAgrupada(d.ots.filter(o => o.enTaller && visibleTaller(o) && busca(o)), 'Coches en el taller', 'tab');
      else if (st.tab === 'mis') {
        if (d.mecanicos.length) h += '<div class="chips">' + d.mecanicos.map((m, i) => {
          const on = st.verComo ? st.verComo.nombre === m.nombre : m.id === d.yo.id && (d.yo.situaciones.length > 0 || d.yo.mecanico);
          return '<button class="chip' + (on ? ' on' : '') + '" data-ver="' + i + '">' + esc(m.nombre) + '</button>';
        }).join('') + '</div>';
        // Coches que entran hoy (citas del día), arriba de «Mis coches» para que los mecánicos sepan qué llega. Abierto por defecto.
        const gHoy = grupos().find(x => x.hoy);
        const llegan = gHoy ? d.ots.filter(o => enGrupo(o, gHoy) && !porConfirmar(o) && busca(o)) : [];
        if (llegan.length) h += grupo('mis|__hoy', '📅 Entran hoy', '#0E7490', porEntrada(llegan));
        const agrupar = (st.verComo || d.yo).agrupar;
        h += botonVista();
        if (st.vista === 'lista') h += listaAgrupada(mis, 'Mis coches', 'mis');
        else if (agrupar && mis.length) h += gruposSit(mis); else
        h += mis.length ? '<div class="t-cards">' + orden(mis).map(o => tarjeta(o)).join('') + '</div>' : (st.q ? '<div class="vacio"><b>🔍</b>Ningún coche tuyo coincide con «' + esc(st.q) + '».</div>' : '<div class="vacio"><b>🔧</b>No hay coches asignados ahora mismo.<br>Cuando te pasen uno, aparecerá aquí.</div>');
      } else if (st.tab === 'mec') h += vistas.porMecanico();
      else if (st.tab === 'pla') h += vistas.plano();
      else if (st.tab === 'man') h += mantVista();
      else h += (d.permisos.verTodo ? botonVista() : '') + vistas.tablero();
      // Ficha de la OT, hojas y visor de fotos van en una capa colgada del body: dentro de <main> (que se desplaza)
      // iOS los recorta y quedan debajo de la cabecera y del menú
      let ov = '';
      if (st.ot) ov += fichaHtml();
      if (st.hn) ov += hojaNota(); else if (st.hoja === 'NP') ov += hojaNP(); else if (st.hoja) ov += hoja(); else if (st.plz) ov += vistas.hojaPlaza();
      if (med.abierto) ov += med.html();
      const cu = capa.querySelector('.otf-cuerpo'), scr = cu ? cu.scrollTop : 0, mismaPest = st.ot && st.otPintada === st.ot.id + '|' + st.ot.pest;
      // En el móvil se desplaza la ficha entera (.otf); se guarda también esa posición
      const fo = capa.querySelector('.otf'), mismaOT = st.ot && st.otPintada && st.otPintada.split('|')[0] === String(st.ot.id), scrF = fo ? fo.scrollTop : 0;
      el.querySelector('#tB').innerHTML = h;
      capa.innerHTML = ov;
      document.body.classList.toggle('otf-abierta', !!st.ot);
      st.otPintada = st.ot ? st.ot.id + '|' + st.ot.pest : null;
      const cu2 = capa.querySelector('.otf-cuerpo'); if (cu2 && mismaPest) cu2.scrollTop = scr;
      const fo2 = capa.querySelector('.otf');
      if (fo2 && mismaOT && scrF) {
        // misma pestaña: donde estaba; otra pestaña: las pestañas arriba del todo (sin volver a la cabecera)
        const tb = fo2.querySelector('.otf-tabs');
        fo2.scrollTop = mismaPest ? scrF : Math.min(scrF, tb ? tb.offsetTop - 4 : 0);
      }
    }

    async function cargarTiempos() {
      if (ctx.puede('jornada.fichar')) st.j = await cargarJornada(api);
      if (!ficha) return;
      const r = await api('GET', '/api/tiempos/yo').catch(() => null);
      if (r && r.ok) st.t = r;
    }
    // 04/12/2026: si el trabajo no empieza porque falta la entrada (o está en pausa), se dice bien claro y se ofrece
    // fichar la entrada (o «Vuelvo») ahí mismo; después se empieza el trabajo que había pulsado
    function faltaJornada(r, fn) {
      const fuera = r.jornada === 'fuera';
      const c = document.createElement('div'); c.className = 'pa-hoja';
      c.innerHTML = '<div><h3>' + (fuera ? '🕘 No has fichado la entrada' : '☕ Estás en pausa') + '</h3>' +
        '<p>' + (fuera ? 'Sin la entrada de la jornada no se puede fichar ningún coche ni ningún trabajo: <b>el tiempo no cuenta</b>.' : 'Mientras estás en pausa no se puede fichar ningún trabajo.') + '</p>' +
        '<button class="bt pri" data-fjok="1" style="width:100%;font-size:17px;padding:14px">' + (fuera ? '🕘 Fichar la entrada ahora y empezar' : '▶ Vuelvo de la pausa y empiezo') + '</button>' +
        '<button class="bt sec" data-fjx="1" style="width:100%;margin-top:8px">Ahora no</button></div>';
      document.body.appendChild(c);
      try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { }
      c.addEventListener('click', async e => {
        if (e.target === c || e.target.closest('[data-fjx]')) return c.remove();
        if (!e.target.closest('[data-fjok]')) return;
        c.remove();
        const m = await api('POST', '/api/jornada/marcar', { tipo: fuera ? 'entrada' : 'fin_pausa' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!m.ok) return ctx.toast(m.error || 'No se pudo fichar', 'err');
        ctx.toast(fuera ? '🕘 Entrada fichada' : '▶ Has vuelto');
        accion(fn);
      });
    }
    async function accion(fn) {
      if (st.ocupado) return; st.ocupado = true; el.classList.add('cargando');
      try {
        const r = await fn();
        if (!r.ok && (r.jornada === 'fuera' || r.jornada === 'pausa')) { st.ocupado = false; el.classList.remove('cargando'); faltaJornada(r, fn); return r; }
        if (!r.ok) ctx.toast(r.error || 'No se pudo hacer'); else { try { navigator.vibrate && navigator.vibrate(60); } catch (e) {} }
        st.hoja = null; await cargarTiempos(); pintar();
        return r;
      } finally { st.ocupado = false; el.classList.remove('cargando'); }
    }

    // Datos del vehículo (ficha de GemiCar)
    function hojaVehiculo(o) {
      const v = o && o.vehiculo; if (!v) return;
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><h3>🚗 ' + esc([o.marca, o.modelo].filter(Boolean).join(' ') || 'Vehículo') + '</h3><span class="plate">' + esc(o.mat || '—') + '</span>' +
        '<div class="veh-datos">' + v.campos.map(c => '<div><span>' + esc(c.t) + '</span><b>' + esc(c.v) + '</b></div>').join('') + '</div>' +
        (v.otros && v.otros.length ? '<details class="veh-otros"><summary>Más datos de GemiCar (' + v.otros.length + ')</summary><div class="veh-datos">' + v.otros.map(c => '<div><span>' + esc(c.t) + '</span><b>' + esc(c.v) + '</b></div>').join('') + '</div></details>' : '') +
        '<small style="color:var(--mut);display:block;margin:8px 0">Datos de la ficha del vehículo en GemiCar.</small><button class="bt sec" style="width:100%">Cerrar</button></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('button')) capa.remove(); });
    }

    async function cargar() {
      const r = await api('GET', '/api/taller').catch(() => null);
      if (!r || !r.ok) { if (!st.d) el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc((r && r.error) || 'Sin conexión') + '</div>'; return; }
      st.d = r; st.hist = {}; await cargarTiempos();
      if ((st.tab || st.tabGuardada) === 'mec' && verMec) { const t = await api('GET', '/api/tiempos').catch(() => null); if (t && t.ok) st.ti = t; }
      pintar();
    }
    // «Actualizar desde GemiCar»: n8n manda al momento lo último que tiene y OFICINA2 envía datos nuevos en 2-5 minutos
    async function sincronizar() {
      st.sincro = true; pintar();
      const r = await api('POST', '/api/taller/sincronizar', {}).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { st.sincro = false; pintar(); return ctx.toast(r.error || 'No se pudo pedir'); }
      ctx.toast('Pedido. Lo último de GemiCar llega ya; los cambios nuevos, en 2-5 minutos (si OFICINA2 está encendido).');
      setTimeout(() => cargar(), 4000);
      setTimeout(() => { st.sincro = false; cargar(); }, 180000);
    }
    const onClick = async e => {
      if (haySeleccion([el, capa]) && !e.target.closest('button,a,input,select,textarea,label,summary')) return; // seleccionando texto para copiarlo
      if (e.target.closest('[data-sincro]')) return sincronizar();
      const sg = e.target.closest('.sit-grp > summary');
      if (sg) { e.preventDefault(); const n = sg.parentElement.dataset.sitg; if (st.q) return; st.sitAbiertas[n] = !st.sitAbiertas[n]; try { localStorage.setItem('taller.sitAbiertas', JSON.stringify(st.sitAbiertas)); } catch (er) {} return pintar(); }
      let t;
      if (med.abierto) { if (await med.click(e)) return; }
      if ((t = e.target.closest('[data-fotos]'))) { const o = st.d.ots.find(x => x.id === t.dataset.fotos); return med.abrir(t.dataset.fotos, o); }
      if ((t = e.target.closest('[data-docs]'))) { const o = st.d.ots.find(x => x.id === t.dataset.docs); return abrirDocsOT(ctx, o, () => cargar()); }
      if ((t = e.target.closest('[data-inf]'))) { const o = st.d.ots.find(x => x.id === t.dataset.inf); return hojaInformeOT(ctx, o); }
      if ((t = e.target.closest('[data-cnx-ver]'))) return cargarConnect(t.dataset.cnxVer);
      if ((t = e.target.closest('[data-cnx-cerrar]'))) { const [c, i] = t.dataset.cnxCerrar.split('|'); return cerrarConnect(c, i); }
      // 09/12/2026: pasar la OT a otro cliente (p. ej. la garantía no acepta la reparación)
      if ((t = e.target.closest('[data-otcli]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.otcli); if (!o) return;
        const { cambiarClienteOT } = await import('../ot-cliente.js');
        return cambiarClienteOT(ctx, o, async () => { delete st.ficha[o.id]; await cargar(); });
      }
      if ((t = e.target.closest('[data-edcli],[data-edveh]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.ot);
        const { hojaCliente, hojaVehiculo } = await import('../fichas-edit.js');
        const recargar = () => { if (o) { delete st.ficha[o.id]; pintar(); } };
        return t.dataset.edcli ? hojaCliente(ctx, { id: Number(t.dataset.edcli), alGuardar: recargar }) : hojaVehiculo(ctx, { id: Number(t.dataset.edveh), alGuardar: recargar });
      }
      if ((t = e.target.closest('[data-trabpre]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.trabpre); if (!o) return;
        const x = await elegirTrabajo(ctx, { ot: o.id, titulo: '🧰 Añadir al presupuesto · OT ' + o.num }); if (!x) return;
        let sg = st.seg[o.id] && st.seg[o.id].d;
        if (!sg) { const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/seguimiento').catch(() => null); sg = r && r.ok ? r : { otId: null, ot: o.num, presupuestosGemicar: [] }; }
        return hojaPresupuestosOT(ctx, o, sg, { anadir: x.lineas, alCambiar: () => { cargarSeg(o, true); cargar(); } });
      }
      if ((t = e.target.closest('[data-segpaso]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.id); if (!o) return;
        const x = st.seg[o.id]; const d = x && x.d; if (!d) return;
        const refrescar = () => { cargarSeg(o, true); st.imp[o.id] = null; cargar(); };
        // 30/11/2026: PRE › ALB › FACT abren la misma ventana (pestañas como GemiCar); «＋» hace uno nuevo
        return hojaPresupuestosOT(ctx, o, d, { alCambiar: refrescar, enviar: docsCli ? () => hojaDocsCliente(ctx, o) : null, pestana: { pre: 'pre', alb: 'alb', fac: 'fac' }[t.dataset.segpaso] || 'pre', nuevo: !!t.dataset.segnuevo });
        return;
      }
      if ((t = e.target.closest('[data-dcli]'))) { const o = st.d.ots.find(x => x.id === t.dataset.dcli); return hojaDocsCliente(ctx, o); }
      if ((t = e.target.closest('[data-amplia]'))) { const o = st.d.ots.find(x => x.id === t.dataset.amplia); return hojaAmpliacion({ api, toast: ctx.toast, esc }, o); }
      if ((t = e.target.closest('[data-entrega]'))) { const o = st.d.ots.find(x => x.id === t.dataset.entrega); return hojaEntrega({ api, toast: ctx.toast, esc }, o, () => cargar()); }
      // 30/11/2026: acceso directo al préstamo del coche de cortesía con la OT ya puesta (Registros → Cortesía)
      if ((t = e.target.closest('[data-cortesia]'))) { const o = st.d.ots.find(x => x.id === t.dataset.cortesia); if (!o) return;
        if (o.sust && o.sust.prestamo && !o.sust.devuelto) { window.open('/api/registros/cortesia/prestamos/' + o.sust.prestamo + '/pdf', '_blank', 'noopener'); return; }
        // 03/12/2026: el coche puesto en la recepción va ya elegido en el préstamo
        try { sessionStorage.setItem('rey_cort_ot', JSON.stringify({ ot: String(o.num), mat: o.mat || '', cliente: o.cliente || '', coche: o.sust && o.sust.sinContrato ? o.sust.mat : '', km: o.sust && o.sust.sinContrato ? o.sust.km : null })); } catch (er) { }
        location.hash = '#/registros/cortesia'; return; }
      if ((t = e.target.closest('[data-recep]'))) { const o = st.d.ots.find(x => x.id === t.dataset.recep); return hojaRecepcion({ api, toast: ctx.toast, esc, abrirFotos: fotos ? () => med.abrir(o.id, Object.assign({}, o, { momento: 'recepcion' })) : null, situacion: st.d.permisos.situacion }, o, () => cargar()); }
      if ((t = e.target.closest('[data-fueraot]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.fueraot), v = t.checked;
        const motivo = v ? (prompt('¿Por qué no está el coche en el taller? (opcional, p. ej. «se lo lleva hasta que llegue el recambio»)') ?? null) : '';
        if (motivo === null) { t.checked = !v; return; }
        api('POST', '/api/taller/' + encodeURIComponent(t.dataset.fueraot) + '/fuera', { fuera: v, motivo }).then(r => {
          if (!r.ok) { t.checked = !v; return ctx.toast(r.error || 'No se pudo guardar'); }
          ctx.toast(v ? 'Marcado fuera del taller: ya no ocupa plaza' : 'El coche vuelve a contar en el taller'); cargar();
        }).catch(() => { t.checked = !v; ctx.toast('Sin conexión'); });
        return;
      }
      if ((t = e.target.closest('[data-calexige]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.calexige), v = t.checked;
        api('POST', '/api/taller/' + encodeURIComponent(t.dataset.calexige) + '/calidad/exigir', { exigir: v }).then(r => {
          if (!r.ok) { t.checked = !v; return ctx.toast(r.error || 'No se pudo guardar'); }
          if (o) o.calidadExigida = v; ctx.toast(v ? 'Control de calidad exigido en esta OT' : 'Esta OT se puede terminar sin control de calidad');
        }).catch(() => { t.checked = !v; ctx.toast('Sin conexión'); });
        return;
      }
      if ((t = e.target.closest('[data-copiar]'))) { const v = t.dataset.copiar; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => ctx.toast('Copiado: ' + v + ' km'), () => ctx.toast(v + ' km')); return; }
      if ((t = e.target.closest('[data-gaalb]'))) { const o = st.d.ots.find(x => x.id === t.dataset.gaalb); return hojaAlbaran({ api, toast: ctx.toast, esc }, o, () => cargar()); }
      if ((t = e.target.closest('[data-sitcambiar]'))) { const o = st.d.ots.find(x => x.id === t.dataset.sitcambiar); return hojaSituacion({ api, toast: ctx.toast, esc }, o, () => cargar()); }
      if ((t = e.target.closest('[data-libro]'))) { const o = st.d.ots.find(x => x.id === t.dataset.libro); return hojaLibroMantenimiento(ctx, o); }
      if ((t = e.target.closest('[data-veh]'))) { const o = st.d.ots.find(x => x.id === t.dataset.veh); return hojaVehiculo(o); }
      if ((t = e.target.closest('[data-cerrar]'))) { st.hoja = null; st.hn = null; st.plz = null; return pintar(); }
      if ((t = e.target.closest('[data-nota]'))) { st.hn = { tipo: 'nota', id: t.dataset.nota }; pintar(); const x = capa.querySelector('#hnTxt'); if (x) x.focus(); return; }
      if ((t = e.target.closest('[data-lhecha]'))) {
        const [ot, lin, on, parar] = t.dataset.lhecha.split('|');
        return accion(async () => {
          if (parar) { const p = await api('POST', '/api/tiempos/parar'); if (!p.ok) return p; } // si está en marcha, se para primero
          const r = await api('POST', '/api/taller/' + encodeURIComponent(ot) + '/linea/' + encodeURIComponent(lin) + '/hecha', { hecha: on === '1' });
          if (r.ok) { ctx.toast(on === '1' ? '✔ Trabajo hecho' : '↩ Trabajo pendiente otra vez'); await cargar(); }
          return r;
        });
      }
      if ((t = e.target.closest('[data-terminar]'))) {
        const id = t.dataset.terminar; st.hn = { tipo: 'term', id, cal: null }; pintar();
        api('GET', '/api/taller/' + encodeURIComponent(id) + '/calidad').then(r => { if (st.hn && st.hn.id === id && r.ok && r.activo) { st.hn.cal = r; pintar(); } }).catch(() => {});
        return;
      }
      if ((t = e.target.closest('[data-icli]'))) { st.hn = { tipo: 'icli', id: t.dataset.icli }; pintar(); const x = capa.querySelector('#hnTxt'); if (x) x.focus(); return; }
      if ((t = e.target.closest('[data-iclib]'))) {
        const hn = st.hn;
        return accion(async () => { const r = await api('POST', '/api/taller/' + encodeURIComponent(hn.id) + '/info-cliente', { texto: '' }); if (r.ok) { st.hn = null; ctx.toast('🗑 Info para el cliente borrada'); await cargar(); } return r; });
      }
      if ((t = e.target.closest('[data-hnok]'))) {
        const txt = (capa.querySelector('#hnTxt') || {}).value || '', hn = st.hn;
        if (hn.tipo === 'nota' && !txt.trim()) return ctx.toast('Escribe la nota');
        if (hn.tipo === 'icli') {
          if (!txt.trim()) return ctx.toast('Escribe la información o pulsa Borrar');
          return accion(async () => { const r = await api('POST', '/api/taller/' + encodeURIComponent(hn.id) + '/info-cliente', { texto: txt }); if (r.ok) { st.hn = null; ctx.toast('💬 Guardado: el asistente ya lo usará'); await cargar(); } return r; });
        }
        if (hn.tipo === 'term' && hn.cal) hn.cv = calidadValores() || hn.cv;
        return accion(async () => { const r = await api('POST', '/api/taller/' + encodeURIComponent(hn.id) + (hn.tipo === 'term' ? '/terminado' : '/nota'), hn.tipo === 'term' ? Object.assign({ nota: txt }, calidadValores() ? { calidad: Object.assign(calidadValores(), { nota: txt }) } : {}) : { texto: txt }); if (r.ok) { st.hn = null; ctx.toast(hn.tipo === 'term' ? '✅ Oficina avisada: coche terminado' : '📝 Nota guardada'); await cargar(); } return r; });
      }
      if ((t = e.target.closest('[data-otcerrar]'))) return cerrarOT();
      if (e.target.closest('[data-nuevaot]')) return hojaNuevaOT(ctx, { modo: 'ot', alCrear: async id => { await cargar(); abrirOT(id); } });
      if ((t = e.target.closest('[data-sitrec]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.sitrec); if (!o) return;
        const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja'; capa.style.zIndex = 1200;
        const ops = st.d.sitRecOpciones || [];
        capa.innerHTML = '<div><h3>🔩 Situación de recambios · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">' + esc([o.mat, o.marca, o.modelo].filter(Boolean).join(' · ')) + '</small>' +
          '<div class="lista" style="margin-top:8px">' + ops.map(x => '<button class="fila" data-srv="' + esc(x) + '"><div class="n"><b>' + (x === o.sitRec ? '✔ ' : '') + esc(x) + '</b></div></button>').join('') +
          '<button class="fila" data-srv=""><div class="n"><b>' + (!o.sitRec ? '✔ ' : '') + '— Sin situación</b></div></button></div>' +
          '<div class="form"><label>Otra<input id="srOtra" placeholder="Escribe otra situación"></label></div><button class="bt pri" data-srotra="1" style="width:100%">Guardar la escrita</button>' +
          '<button class="bt sec" data-srx="1" style="width:100%;margin-top:6px">Cancelar</button></div>';
        document.body.appendChild(capa);
        capa.addEventListener('click', async ev => {
          if (ev.target === capa || ev.target.closest('[data-srx]')) return capa.remove();
          const b = ev.target.closest('[data-srv],[data-srotra]'); if (!b) return;
          const estado = b.dataset.srotra ? capa.querySelector('#srOtra').value.trim() : b.dataset.srv;
          if (b.dataset.srotra && !estado) return ctx.toast('Escribe la situación');
          const r = await api('PUT', '/api/taller/' + encodeURIComponent(o.id) + '/sit-recambios', { estado }).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!r.ok) return ctx.toast(r.error || 'No se pudo guardar');
          o.sitRec = r.estado; o.sitRecApp = true; capa.remove(); ctx.toast('Situación de recambios: ' + (r.estado || 'sin situación')); pintar();
        });
        return;
      }
      if ((t = e.target.closest('[data-avman]'))) { const o = st.d.ots.find(x => x.id === t.dataset.avman); return hojaAvisoManual(o || { id: t.dataset.avman }); }
      if ((t = e.target.closest('[data-histmat]'))) { const { hojaHistorialCoche } = await import('../historial-coche.js'); return hojaHistorialCoche({ api, esc }, t.dataset.histmat); }
      if ((t = e.target.closest('[data-albp]')) && t.dataset.albp) { const { verAlbaranProv } = await import('../albaran-prov.js'); return verAlbaranProv({ api, esc, toast: ctx.toast }, t.dataset.albp); }
      if ((t = e.target.closest('[data-expe]'))) { const o = st.d.ots.find(x => x.id === t.dataset.expe); return hojaExpediente({ api, esc, toast: ctx.toast }, o || { id: t.dataset.expe }); }
      if ((t = e.target.closest('[data-wahist]'))) { const o = st.d.ots.find(x => x.id === t.dataset.wahist); return hojaWhatsApp(o || { id: t.dataset.wahist }); }
      if ((t = e.target.closest('[data-otmec]'))) {
        const r = await api('PUT', '/api/taller/' + encodeURIComponent(t.dataset.otmec) + '/mecanico', { user_id: t.dataset.uid ? Number(t.dataset.uid) : null }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!r.ok) return ctx.toast(r.error || 'No se pudo'); ctx.toast(t.dataset.uid ? 'Mecánico: ' + t.textContent : 'Sin mecánico'); return cargar();
      }
      if ((t = e.target.closest('[data-otmarca]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.id); if (!o) return;
        const k = t.dataset.otmarca, actual = k === 'informe_flota' ? o.informeFlota : o.garantia;
        const r = await api('PUT', '/api/taller/' + encodeURIComponent(o.id) + '/marcas', { [k]: !actual }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!r.ok) return ctx.toast(r.error || 'No se pudo'); return cargar();
      }
      if ((t = e.target.closest('[data-otrevisar]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.otrevisar); if (!o) return;
        const r = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/listo-revisar', { quitar: !!o.revisar }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!r.ok) return ctx.toast(r.error || 'No se pudo'); ctx.toast(o.revisar ? 'Quitado de «para revisar»' : 'Avisado: listo para revisar'); return cargar();
      }
      if ((t = e.target.closest('[data-otapp]'))) {
        const [acc, id] = [t.dataset.otapp, t.dataset.id]; const o = st.d.ots.find(x => x.id === id); if (!o) return;
        if (acc === 'fechas') return hojaFechasOT(o);
        if (acc === 'trab') {
          let body;
          if (ctx.puede('catalogo.ver')) {
            const x = await elegirTrabajo(ctx, { ot: id, conMecanico: true, soloTrabajos: true, titulo: '🧰 Añadir trabajo · OT ' + o.num });
            if (!x) return;
            body = { trabajoId: x.tipo === 'trabajo' ? x.trabajoId : null, t: x.tipo === 'trabajo' ? '' : x.desc, h: x.horas, mecanicoId: x.mecanicoId };
          } else {
            const tt = prompt('Trabajo (por ejemplo: CAMBIO DE ACEITE Y FILTRO)'); if (!tt) return;
            body = { t: tt, h: prompt('Horas previstas (por ejemplo 1,5)', '1') || '0' };
          }
          const r = await api('POST', '/api/ots-app/' + encodeURIComponent(id) + '/trabajos', body).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!r.ok) return ctx.toast(r.error || 'No se pudo');
          ctx.toast('Trabajo añadido' + (r.plan ? ' · en la carga de ' + r.plan.nombre : r.planError ? ' (no entra en el reparto: ' + r.planError + ')' : ''));
          if (st.seg[id]) st.seg[id].t = 0;
          // y, si se quiere, también al presupuesto (al borrador que haya o a uno nuevo)
          if (r.lineasPre && r.lineasPre.length && ctx.puede('materiales.gestionar') && confirm('¿Añadir también este trabajo al presupuesto de la OT?')) {
            let sg = st.seg[id] && st.seg[id].d;
            if (!sg) { const x = await api('GET', '/api/taller/' + encodeURIComponent(id) + '/seguimiento').catch(() => null); sg = x && x.ok ? x : { otId: null, ot: o.num, presupuestosGemicar: [] }; }
            return hojaPresupuestosOT(ctx, o, sg, { anadir: r.lineasPre, alCambiar: () => { cargarSeg(o, true); cargar(); } });
          }
          return cargar();
        }
        if (acc === 'quitar') {
          if (!confirm('¿Quitar este trabajo de la OT?\n\nSi viene del presupuesto, la línea sigue en el presupuesto pero ya no sale para fichar.')) return;
          const r = await api('DELETE', '/api/ots-app/' + encodeURIComponent(id) + '/trabajos/' + encodeURIComponent(t.dataset.linea)).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!r || !r.ok) return ctx.toast((r && r.error) || 'No se pudo quitar');
          ctx.toast('Trabajo quitado'); if (st.seg[id]) st.seg[id].t = 0; return cargar();
        }
        if (acc === 'cerrar' || acc === 'anular') {
          let body;
          if (acc === 'cerrar' && st.d.situacionesNuevas) { body = await elegirCierre(o); if (!body) return; }
          else {
            const motivo = acc === 'anular' ? prompt('¿Por qué se anula? (opcional)') : (confirm('¿Cerrar la OT ' + o.num + '? Deja de salir en Taller (como entregada).') ? '' : null);
            if (motivo === null) return; body = { motivo };
          }
          const r = await api('POST', '/api/ots-app/' + encodeURIComponent(id) + '/' + acc, body).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!r.ok) return ctx.toast(r.error || 'No se pudo'); ctx.toast(r.msg); cerrarOT(); return cargar();
        }
        return;
      }
      if ((t = e.target.closest('[data-entaller]'))) {
        e.stopPropagation();
        const o = st.d.ots.find(x => x.id === t.dataset.entaller); if (!o) return;
        const v = !o.enTaller; o.enTaller = v; o.manual = v === o.enTallerSit ? null : { quien: (ctx.yo || {}).nombre || '' }; o.fuera = v ? null : (o.manual || { quien: '' }); pintar();
        api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/en-taller', { dentro: v }).then(r => {
          if (!r.ok) { ctx.toast(r.error || 'No se pudo guardar'); return cargar(); }
          ctx.toast(o.mat + (v ? ': en el taller' : ': fuera del taller'));
        }).catch(() => { ctx.toast('Sin conexión'); cargar(); });
        return;
      }
      if ((t = e.target.closest('[data-sgk]'))) { const k = t.dataset.sgk, ab = t.parentElement.classList.contains('abierto'); st.sitAbiertas[k] = !ab; try { localStorage.setItem('taller.sitAbiertas', JSON.stringify(st.sitAbiertas)); } catch (er) {} return pintar(); }
      if ((t = e.target.closest('[data-kpi]'))) return irKpi(t.dataset.kpi);
      if (e.target.closest('[data-kpicfg]')) return configurarKpis(ctx, { vista: vistaKpi(), disp: dispKpis(), alGuardar: () => pintar() });
      if ((t = e.target.closest('[data-tf]'))) { st.tf = st.tf === t.dataset.tf ? 'todos' : t.dataset.tf; return pintar(); }
      if ((t = e.target.closest('[data-tvista]'))) { st.vista = t.dataset.tvista; try { localStorage.setItem('taller.vista', st.vista); } catch (x) {} return pintar(); }
      if (e.target.closest('[data-trsz]') || st.arrastrando) return;
      if ((t = e.target.closest('[data-tcols]'))) return hojaColumnas(t.dataset.tcols === '1' ? 'bus' : t.dataset.tcols);
      if ((t = e.target.closest('[data-tabrir]'))) { const [tk, v] = t.dataset.tabrir.split('|'); for (const k of (st.ultGrupos || {})[tk] || []) st.sitAbiertas[k] = v === '1'; try { localStorage.setItem('taller.sitAbiertas', JSON.stringify(st.sitAbiertas)); } catch (er) {} return pintar(); }
      if ((t = e.target.closest('[data-tord]'))) { st.ord = { k: t.dataset.tord, asc: st.ord.k === t.dataset.tord ? !st.ord.asc : t.dataset.tord !== 'dias' }; return pintar(); }
      if ((t = e.target.closest('[data-tkcol]'))) { const c = el.querySelector('#tkcol-' + t.dataset.tkcol); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' }); return; }
      if ((t = e.target.closest('[data-plzlibre]'))) { st.plz = { tipo: 'libre', n: +t.dataset.plzlibre }; return pintar(); }
      if ((t = e.target.closest('[data-plzmover]'))) { st.plz = { tipo: 'mover', ot: t.dataset.plzmover }; return pintar(); }
      if ((t = e.target.closest('[data-plzponer]'))) { st.plz = { tipo: 'mover', ot: t.dataset.plzponer }; return pintar(); }
      if ((t = e.target.closest('[data-plzfull]'))) { const x = el.closest('main') || el; try { document.fullscreenElement ? document.exitFullscreen() : x.requestFullscreen(); } catch (er) {} return; }
      if ((t = e.target.closest('[data-plzset]'))) {
        const [ot, n] = t.dataset.plzset.split('|');
        return accion(async () => { const r = await api('POST', '/api/taller/' + encodeURIComponent(ot) + '/plaza', { plaza: +n || null }); if (r.ok) { st.plz = null; await cargar(); } return r; });
      }
      if ((t = e.target.closest('[data-diagapp]'))) { e.preventDefault(); return abrirOtraApp(t.dataset.diagapp, t.getAttribute('href')); }
      if (e.target.closest('[data-otpestcfg]')) return ordenarPestanas();
      if ((t = e.target.closest('[data-consia]'))) {
        const o = st.d.ots.find(x => String(x.id) === t.dataset.consia); if (!o) return;
        const { consultarIA } = await import('../consulta-ia.js');
        const au = st.autel[o.id];
        return consultarIA(ctx, o, st.ficha[o.id] || null, au && au.archivos ? au.archivos : []);
      }
      if ((t = e.target.closest('[data-otpest]'))) { st.ot.pest = t.dataset.otpest; if (st.ot.pest === 'hist') delete st.hist[st.ot.id]; if (st.ot.pest === 'diag') delete st.autel[st.ot.id]; if (st.ot.pest === 'rec') delete st.rec[st.ot.id]; if (st.ot.pest === 'cos') delete st.coste[st.ot.id]; return pintar(); }
      if ((t = e.target.closest('[data-abrirot]'))) return abrirOT(t.dataset.abrirot);
      if ((t = e.target.closest('[data-jor]'))) return accion(() => marcarJornada(api, t.dataset.jor, st.j, ctx.toast).then(r => r || { ok: true }));
      if ((t = e.target.closest('[data-parar]'))) return accion(async () => { const r = await api('POST', '/api/tiempos/parar'); if (r.ok && r.parado) ctx.toast('Parado · ' + reloj(r.parado.min) + ' h en ' + (r.parado.ot_id === 'NP' ? (r.parado.linea || 'tiempo sin OT') : (r.parado.mat || 'OT ' + r.parado.ot_num))); return r; });
      if ((t = e.target.closest('[data-np]'))) { st.hoja = 'NP'; return pintar(); }
      if ((t = e.target.closest('[data-npir]'))) {
        const comentario = (capa.querySelector('#npCom') || {}).value || '';
        return accion(async () => { const r = await api('POST', '/api/tiempos/empezar', { ot_id: 'NP', linea_id: t.dataset.npir, comentario }); if (r.ok) ctx.toast('⏳ ' + ((r.activo && r.activo.linea) || 'Sin OT')); return r; });
      }
      if ((t = e.target.closest('[data-ccguardar]'))) {
        const caja = t.closest('details'), cuerpo = {};
        caja.querySelectorAll('[data-ccp]').forEach(x => { cuerpo[x.dataset.ccp] = x.value.trim(); });
        const id = t.dataset.ccguardar;
        t.disabled = true;
        const r = await api('PUT', '/api/catalogo/clientes/' + id + '/condiciones', cuerpo).catch(() => ({ ok: false, error: 'Sin conexión' }));
        t.disabled = false;
        if (!r.ok) return ctx.toast(r.error || 'No se pudo guardar', 'err');
        for (const f of Object.values(st.ficha || {})) if (f && f.cliente && String(f.cliente.id) === id) f.cliente.condiciones = r.condiciones;
        st.condAbierta = null; ctx.toast(r.texto ? '🤝 Condiciones guardadas: ' + r.texto : 'Vuelve a las condiciones generales'); return pintar();
      }
      if ((t = e.target.closest('[data-empezar]'))) {
        st.hoja = t.dataset.empezar; return pintar();
      }
      if ((t = e.target.closest('[data-ir]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.ir);
        return accion(async () => { const r = await api('POST', '/api/tiempos/empezar', { ot_id: t.dataset.ir, linea_id: t.dataset.linea }); if (r.ok) ctx.toast('▶ En marcha: ' + ((o && o.mat) || 'coche') + (r.activo && r.activo.linea ? ' · ' + r.activo.linea.slice(0, 40) : '')); return r; });
      }
      if ((t = e.target.closest('[data-tab]'))) { st.tab = t.dataset.tab; try { localStorage.setItem('taller.tab', st.tab); } catch (er) {} if (st.tab === 'mec' && verMec && !st.ti) cargar(); if (st.tab === 'man') cargarMant(); return pintar(); }
      if ((t = e.target.closest('[data-mandias]'))) { st.manDias = Number(t.dataset.mandias); cargarMant(true); return pintar(); }
      if ((t = e.target.closest('[data-f]'))) { st.filtro = t.dataset.f; return pintar(); }
      if ((t = e.target.closest('[data-ver]'))) {
        // tocar el mecánico seleccionado lo quita y se vuelve a los coches propios
        const m = st.d.mecanicos[+t.dataset.ver];
        st.verComo = (st.verComo && st.verComo.nombre === m.nombre) || m.id === st.d.yo.id ? null : m;
        return pintar();
      }
    };
    engancharRecambios(el, ctx.toast); engancharRecambios(capa, ctx.toast);
    el.addEventListener('click', onClick); capa.addEventListener('click', onClick);
    const onChange = async e => {
      const ag = e.target.closest && e.target.closest('[data-tagr]');
      if (ag) { st.agr[ag.dataset.tagr] = ag.value; guardarLS('taller.agrupar', st.agr); return pintar(); }
      const sg = e.target.closest && e.target.closest('[data-cliseg]');
      if (sg) {
        const r = await api('PUT', '/api/catalogo/clientes/' + sg.dataset.cliseg + '/segmento', { segmento: sg.value }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!r.ok) return ctx.toast(r.error || 'No se pudo', 'err');
        ctx.toast('Tipo de cliente guardado'); for (const f of Object.values(st.ficha || {})) if (f && f.cliente && String(f.cliente.id) === sg.dataset.cliseg) f.cliente.segmento = sg.value; return;
      }
      if (med.abierto) med.cambio(e).then(() => cargar());
    };
    el.addEventListener('change', onChange); capa.addEventListener('change', onChange);
    const onInput = e => { if (e.target.id === 'tBuscar') { st.q = e.target.value; pintar(); } };
    el.addEventListener('input', onInput);
    const timer = setInterval(() => { if (!document.hidden && !haySeleccion([el, capa]) && !st.hoja && !st.hn && !st.plz && !med.abierto && !(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))) cargar(); }, 60000);   // 03/12/2026: no se refresca mientras se escribe en cualquier casilla (se comía cifras)
    const tic = setInterval(() => { for (const x of el.querySelectorAll('[data-crono]')) if (x.dataset.crono) x.textContent = crono(x.dataset.crono); const c = el.querySelector('#crono'); if (c && st.t && st.t.activo) { c.textContent = crono(st.t.activo.inicio); const p = el.querySelector('#fobj'); if (p) p.outerHTML = progreso(st.t.activo); } }, 1000);
    const alVolver = () => { if (!document.hidden && !med.abierto) cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    // Enlace directo a una OT (#/taller/ot/<id>) y botón Atrás del móvil para cerrarla
    const onHash = () => { const id = otDeHash(); if (id && (!st.ot || st.ot.id !== id)) { st.otPush = false; abrirOT(id, false); } else if (!id && st.ot) { st.ot = null; st.otPush = false; pintar(); } };
    window.addEventListener('hashchange', onHash);
    const onKey = e => {
      if (e.key === 'Enter' && document.activeElement && document.activeElement.id === 'tBuscar' && st.d && st.q.trim()) {
        const l = st.d.permisos.verTodo ? coincidencias() : misOts();
        if (l.length === 1) { e.preventDefault(); document.activeElement.blur(); return abrirOT(l[0].id); }
      }
      if (e.key === 'Escape' && st.plz) { st.plz = null; return pintar(); }
      if (e.key === 'Escape' && st.ot && !st.hoja && !st.hn && !med.abierto) cerrarOT();
      const escribiendo = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (e.key === '/' && !escribiendo && !st.ot && !st.hoja && !st.hn) { const i = el.querySelector('#tBuscar'); if (i) { e.preventDefault(); i.focus(); i.select(); } }
    };
    document.addEventListener('keydown', onKey);
    await cargar();
    if (otDeHash()) abrirOT(otDeHash(), false);
    return { destroy() { document.body.classList.remove('taller-ancho'); window.removeEventListener('hashchange', onHash); document.removeEventListener('keydown', onKey); document.body.classList.remove('otf-abierta'); clearInterval(timer); clearInterval(tic); document.removeEventListener('visibilitychange', alVolver); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); el.removeEventListener('input', onInput); capa.remove(); } };
  }
};
