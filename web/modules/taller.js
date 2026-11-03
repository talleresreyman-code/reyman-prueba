// Módulo Taller: "Mis coches" (por situación de GemiCar) y "Taller" (todos los coches por grupos)
import { hora } from '../lib.js';
import { cargarJornada, tarjetaJornada, marcarJornada } from '../jornada-ficha.js';
import { crearMedios } from '../medios-ot.js';
import { abrirDocsOT } from '../biblioteca-comun.js';
import { hojaDocsCliente } from '../docs-cliente.js';

const fecha = s => { if (!s) return ''; const m = s.match(/^(\d{4})-(\d\d)-(\d\d)(?: (\d\d:\d\d))?/); return m ? m[3] + '/' + m[2] + (m[4] && m[4] !== '00:00' ? ' ' + m[4] : '') : s; };
const pasada = s => { if (!s) return false; const t = Date.parse(s.replace(' ', 'T')); return t && t < Date.now(); };
const horas = min => { const h = Math.floor(min / 60), m = min % 60; return (h ? h + ' h ' : '') + (m ? m + ' min' : (h ? '' : '0 min')); };
const hoyStr = () => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
const orden = a => a.slice().sort((x, y) => String(x.entrega || '9').localeCompare(String(y.entrega || '9')) || String(x.entrada).localeCompare(String(y.entrada)));

export default {
  async mount(el, ctx) {
    const { api, esc } = ctx;
    const SIT = (ctx.taller.taller || {}).situaciones || {};
    const GRUPOS = (ctx.taller.taller || {}).grupos || [];
    const st = { d: null, tab: null, filtro: 'todos', verComo: null, abiertos: {}, t: null, hoja: null, hn: null, q: '', ocupado: false };
    const ficha = ctx.puede('tiempos.fichar');
    const fotos = ctx.puede('taller.fotos');
    const docsCli = ctx.puede('taller.docs_enviar');
    const med = crearMedios({ api, esc, toast: ctx.toast, repintar: () => pintar() });
    const reloj = min => Math.floor(min / 60) + ':' + ('0' + (min % 60)).slice(-2);
    const crono = desde => { const s = Math.max(0, Math.floor((Date.now() - Date.parse(desde)) / 1000)); return Math.floor(s / 3600) + ':' + ('0' + Math.floor(s / 60) % 60).slice(-2) + ':' + ('0' + s % 60).slice(-2); };

    const enGrupo = (o, g) => g.s.includes(o.sit) && (!g.hoy || (o.entrada || '').slice(0, 10) === hoyStr());
    const grupos = () => GRUPOS.filter(g => !g.parados || st.d.permisos.verParados);
    const misSits = () => st.verComo ? st.verComo.situaciones : st.d.yo.situaciones;
    const misOts = () => st.d.ots.filter(o => misSits().includes(o.sit) && busca(o));
    const otsTaller = () => st.d.ots.filter(o => grupos().some(g => enGrupo(o, g)) && busca(o));

    // Situación: los mecánicos la ven sin el código interno de GemiCar («051 EN REP BRYHAN» → «En rep Bryhan»)
    const verCodigos = ctx.puede('taller.ver_clientes');
    const nombreSit = t => { if (verCodigos) return t; const x = String(t || '').replace(/^\d+\s+/, '').toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
    const puedeTerminar = ficha || ctx.puede('taller.ver_todo');
    const fh = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
    const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s-]/g, '');
    const busca = o => !st.q || [o.mat, o.num, o.marca, o.modelo, o.averia, o.cliente, nombreSit((SIT[o.sit] || [''])[0])].some(v => norm(v).includes(norm(st.q)));

    function tarjeta(o) {
      const s = SIT[o.sit] || ['Situación ' + o.sit, '#999'];
      const tot = o.trabajos.reduce((a, t) => a + t.m, 0);
      const enMarcha = st.t && st.t.activo && st.t.activo.ot_id === o.id;
      const abierta = st.abiertos[o.id] !== undefined ? st.abiertos[o.id] : enMarcha;
      const term = (o.notas || []).find(n => n.tipo === 'terminado');
      let h = '<div class="card' + (enMarcha ? ' marcha' : '') + (abierta ? ' abierta' : '') + '" style="--c:' + s[1] + '" data-id="' + esc(o.id) + '"><div class="top" data-plegar="' + esc(o.id) + '"><span class="plate">' + esc(o.mat || '—') + '</span>' +
        '<div class="veh">' + esc(o.marca) + '<small>' + esc(o.modelo) + '</small></div><span class="sit">' + esc(nombreSit(s[0])) + '</span><span class="flecha">▾</span></div>';
      // Plegada: solo lo esencial
      h += '<div class="resumen" data-plegar="' + esc(o.id) + '"><span>OT ' + esc(o.num) + '</span>' + (o.entrega ? '<span class="' + (pasada(o.entrega) ? 'tarde' : '') + '">Entrega ' + fecha(o.entrega) + '</span>' : '') +
        (o.trabajos.length ? '<span>' + o.trabajos.length + ' trabajo' + (o.trabajos.length > 1 ? 's' : '') + ' · ' + horas(tot) + '</span>' : '') +
        (enMarcha ? '<span class="marcha">● En marcha</span>' : o.fichaje ? '<span class="marcha">● ' + esc(o.fichaje.de) + '</span>' : '') + (term ? '<span class="term">✅ Terminado</span>' : '') +
        ((o.notas || []).filter(n => n.tipo === 'nota').length ? '<span>📝 ' + o.notas.filter(n => n.tipo === 'nota').length + '</span>' : '') + '</div>';
      if (!abierta) return h + '</div>';
      h += '<div class="body"><div class="meta">' + (o.entrada ? '<span>Entrada ' + fecha(o.entrada) + '</span>' : '') + (o.cliente ? '<span>' + esc(o.cliente) + '</span>' : '') + '</div>';
      if (o.averia) h += '<div class="averia">' + esc(o.averia) + '</div>';
      if (o.fichaje) h += '<div class="fich">● Fichado: ' + esc(o.fichaje.de) + (o.fichaje.desde ? ' desde ' + esc(String(o.fichaje.desde).slice(11, 16)) : '') + '</div>';
      if (o.trabajos.length) h += '<ul class="trab">' + o.trabajos.map(t => '<li><span>' + esc(t.t) + '</span><b>' + horas(t.m) + '</b></li>').join('') + '</ul>' +
        '<div class="tot"><span>' + o.trabajos.length + ' trabajo' + (o.trabajos.length > 1 ? 's' : '') + '</span><b>' + horas(tot) + '</b></div>';
      if (o.materiales && o.materiales.lineas.length) {
        const fmt = u => (Math.round(u * 100) / 100).toString().replace('.', ',');
        h += '<div class="mats"><div class="mats-tit">🔩 Materiales <small>· de la OT</small></div><ul>' +
          o.materiales.lineas.map(m => '<li><b>' + fmt(m.u) + '</b><span>' + esc(m.t) + (m.ref ? '<small>' + esc(m.ref) + '</small>' : '') + '</span></li>').join('') + '</ul></div>';
      }
      if ((o.notas || []).length) h += '<div class="notas">' + o.notas.map(n => '<div class="nota' + (n.tipo === 'terminado' ? ' term' : '') + '"><small>' + (n.tipo === 'terminado' ? '✅ Terminado · ' : '📝 ') + esc(n.quien) + ' · ' + fh(n.cuando) + '</small>' + esc(n.texto || (n.tipo === 'terminado' ? 'Sin nota' : '')) + '</div>').join('') + '</div>';
      if (fotos) h += '<button class="mbtn" data-fotos="' + esc(o.id) + '">📷 Fotos y vídeos' + (o.fotos ? ' · ' + o.fotos : '') + '</button>';
      h += '<div class="fbt"><button class="bt sec" data-docs="' + esc(o.id) + '">📚 Documentos' + (o.docs ? ' · ' + o.docs : '') + '</button>' +
        (o.vehiculo ? '<button class="bt sec" data-veh="' + esc(o.id) + '">🚗 Datos del vehículo</button>' : '') + '</div>';
      if (docsCli) h += '<div class="fbt"><button class="bt sec" data-dcli="' + esc(o.id) + '">📤 Enviar OR / PRE / ALB / FACT al cliente</button></div>';
      h += '<div class="fbt"><button class="bt sec" data-nota="' + esc(o.id) + '">📝 Nota</button>' + (puedeTerminar ? '<button class="bt term" data-terminar="' + esc(o.id) + '">✅ Terminado</button>' : '') + '</div>';
      if (ficha) h += enMarcha
        ? '<div class="fbt"><button class="bt parar" data-parar="1">⏸ Parar</button>' + (o.trabajos.length ? '<button class="bt sec" data-empezar="' + esc(o.id) + '">Cambiar de trabajo</button>' : '') + '</div>'
        : '<div class="fbt"><button class="bt empezar" data-empezar="' + esc(o.id) + '">▶ Empezar</button></div>';
      return h + '</div></div>';
    }

    // Hoja para escribir una nota o avisar de que el coche está terminado
    function hojaNota() {
      const o = st.d.ots.find(x => x.id === st.hn.id); if (!o) return '';
      const term = st.hn.tipo === 'term';
      return '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja"><div class="hoja-tit"><span class="plate">' + esc(o.mat || '—') + '</span><b>' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</b></div>' +
        '<div class="hoja-sub">' + (term ? '✅ Avisar a oficina de que el coche está terminado' : '📝 Nota para este coche') + '</div>' +
        (term && st.t && st.t.activo && st.t.activo.ot_id === o.id ? '<div class="fnota">Se parará el trabajo que tienes en marcha en este coche.</div>' : '') +
        '<textarea id="hnTxt" maxlength="1000" placeholder="' + (term ? 'Algo que deba saber oficina (opcional): ruidos, piezas cambiadas, próxima revisión…' : 'Escribe lo que quieras apuntar') + '"></textarea>' +
        '<button class="bt ' + (term ? 'term' : 'pri') + '" data-hnok="1" style="width:100%;margin-top:10px">' + (term ? '✅ Avisar: terminado' : 'Guardar nota') + '</button>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
    }

    // Barra fija arriba: qué tengo en marcha, cuánto llevo y el tiempo previsto del trabajo
    const llevado = a => (a.previoLinea || 0) + Math.max(0, Math.floor((Date.now() - Date.parse(a.inicio)) / 60000));
    function progreso(a) {
      if (!a || !a.objetivo) return '';
      const l = llevado(a), pct = Math.min(100, Math.round(l / a.objetivo * 100)), pasa = l >= a.objetivo;
      return '<div class="fobj' + (pasa ? ' pasa' : '') + '" id="fobj"><div class="tbarra"><i style="width:' + pct + '%"></i></div><span>' + (pasa ? '⚠️ Tiempo previsto cumplido: ' : 'Trabajo: ') + reloj(l) + ' de ' + reloj(a.objetivo) + ' h' + (pasa ? '. Si has terminado, para o cambia.' : '') + '</span></div>';
    }
    function barra() {
      const jh = st.j ? tarjetaJornada(st.j, esc) : '';
      if (!ficha || !st.t) return jh;
      const a = st.t.activo;
      let h = a
        ? '<div class="fbar on' + (a.ot_id === 'NP' ? ' np' : '') + '"><div class="n"><small>' + (a.ot_id === 'NP' ? 'SIN OT · NO PRODUCTIVO' : 'EN MARCHA') + '</small><b>' + esc(a.ot_id === 'NP' ? '⏳' : (a.mat || 'OT ' + a.ot_num)) + '</b><span>' + esc(a.linea || a.vehiculo || '') + '</span></div><div class="crono" id="crono">' + crono(a.inicio) + '</div><button class="bt parar" data-parar="1">⏸ Parar</button>' + progreso(a) + '</div>'
        : '<div class="fbar"><div class="n"><small>SIN TRABAJO EN MARCHA</small><span>Toca ▶ Empezar en el coche que vas a hacer</span></div><div class="hoy"><small>HOY</small><b>' + reloj(st.t.totalHoy) + ' h</b></div></div>';
      h += '<div class="np-bt"><button class="bt sec" data-np="1">⏳ Tiempo sin OT (espera, limpieza, ayuda…)</button></div>';
      if (st.t.autoSinRevisar) h += '<div class="fnota">⚠️ Se te quedó un trabajo en marcha y se paró solo a las 15:55. Oficina lo revisará.</div>';
      return jh + h;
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
    const NP = [['espera_recambio', '📦 Espera de recambio'], ['limpieza', '🧹 Limpieza / orden'], ['repaso', '🔁 Repaso o garantía'], ['ayuda', '🤝 Ayuda a compañero'], ['prueba', '🚗 Prueba de vehículo'], ['formacion', '🎓 Formación'], ['otros', '✏️ Otros']];
    function hojaNP() {
      const a = st.t && st.t.activo;
      return '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja"><div class="hoja-tit"><b>Tiempo sin OT</b></div>' +
        (a ? '<div class="fnota">Se parará lo que tienes en marcha (' + esc(a.ot_id === 'NP' ? a.linea : (a.mat || a.ot_num)) + ').</div>' : '') +
        '<div class="hoja-sub">¿Qué vas a hacer?</div>' + NP.map(([k, t]) => '<button class="op-linea' + (a && a.ot_id === 'NP' && a.linea_id === k ? ' on' : '') + '" data-npir="' + k + '"><span>' + t + '</span></button>').join('') +
        '<label style="display:block;margin-top:8px;font-size:13px;color:var(--mut)">Comentario (obligatorio en «Otros»)<input id="npCom" maxlength="140" placeholder="Ej.: esperando la grúa"></label>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
    }

    function pintar() {
      const d = st.d; if (!d) return;
      const tieneMios = ctx.puede('taller.mis_coches') && (d.yo.situaciones.length || d.mecanicos.length);
      if (!st.tab) st.tab = tieneMios ? 'mis' : 'tal';
      const mis = misOts(), tal = otsTaller();
      let h = barra() + '<div class="sub"><span>' + (d.actualizado ? 'Datos de GemiCar · ' + hora(d.actualizado) : 'Sin datos de GemiCar todavía') + '</span></div>' +
        '<div class="t-buscar"><span>🔍</span><input type="search" id="tBuscar" placeholder="Buscar matrícula, OT, marca, modelo…" value="' + esc(st.q) + '" autocomplete="off"></div>';
      if (tieneMios && d.permisos.verTodo) h += '<div class="seg"><button data-tab="mis" class="' + (st.tab === 'mis' ? 'on' : '') + '">Mis coches · ' + mis.length + '</button><button data-tab="tal" class="' + (st.tab === 'tal' ? 'on' : '') + '">Taller · ' + tal.length + '</button></div>';
      if (st.tab === 'mis') {
        if (d.mecanicos.length) h += '<div class="chips">' + d.mecanicos.map((m, i) => {
          const on = st.verComo ? st.verComo.nombre === m.nombre : d.yo.situaciones.length > 0 && m.situaciones.join() === d.yo.situaciones.join();
          return '<button class="chip' + (on ? ' on' : '') + '" data-ver="' + i + '">' + esc(m.nombre) + '</button>';
        }).join('') + '</div>';
        h += mis.length ? orden(mis).map(o => tarjeta(o)).join('') : (st.q ? '<div class="vacio"><b>🔍</b>Ningún coche tuyo coincide con «' + esc(st.q) + '».</div>' : '<div class="vacio"><b>🔧</b>No hay coches asignados ahora mismo.<br>Cuando te pasen uno, aparecerá aquí.</div>');
      } else {
        h += '<div class="chips"><button class="chip' + (st.filtro === 'todos' ? ' on' : '') + '" data-f="todos">Todos</button>' +
          grupos().map(g => '<button class="chip' + (st.filtro === g.k ? ' on' : '') + '" data-f="' + g.k + '">' + esc(g.t) + ' · ' + d.ots.filter(o => enGrupo(o, g) && busca(o)).length + '</button>').join('') + '</div>';
        grupos().forEach(g => {
          if (st.filtro !== 'todos' && st.filtro !== g.k) return;
          const l = orden(d.ots.filter(o => enGrupo(o, g) && busca(o))); if (!l.length) return;
          h += '<h2 class="sec"><span>' + esc(g.t) + '</span><span>' + l.length + '</span></h2>' + l.map(o => tarjeta(o)).join('');
        });
        if (!tal.length) h += st.q ? '<div class="vacio"><b>🔍</b>Ningún coche coincide con «' + esc(st.q) + '».</div>' : '<div class="vacio"><b>🚗</b>No hay coches en el taller.</div>';
      }
      if (st.hn) h += hojaNota(); else if (st.hoja === 'NP') h += hojaNP(); else if (st.hoja) h += hoja();
      if (med.abierto) h += med.html();
      const foco = document.activeElement && document.activeElement.id === 'tBuscar', pos = foco ? document.activeElement.selectionStart : 0;
      el.innerHTML = h;
      if (foco) { const i = el.querySelector('#tBuscar'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} }
    }

    async function cargarTiempos() {
      if (ctx.puede('jornada.fichar')) st.j = await cargarJornada(api);
      if (!ficha) return;
      const r = await api('GET', '/api/tiempos/yo').catch(() => null);
      if (r && r.ok) st.t = r;
    }
    async function accion(fn) {
      if (st.ocupado) return; st.ocupado = true; el.classList.add('cargando');
      try {
        const r = await fn();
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
      st.d = r; await cargarTiempos(); pintar();
    }
    const onClick = async e => {
      let t;
      if (med.abierto) { if (await med.click(e)) return; }
      if ((t = e.target.closest('[data-fotos]'))) { const o = st.d.ots.find(x => x.id === t.dataset.fotos); return med.abrir(t.dataset.fotos, o); }
      if ((t = e.target.closest('[data-docs]'))) { const o = st.d.ots.find(x => x.id === t.dataset.docs); return abrirDocsOT(ctx, o, () => cargar()); }
      if ((t = e.target.closest('[data-dcli]'))) { const o = st.d.ots.find(x => x.id === t.dataset.dcli); return hojaDocsCliente(ctx, o); }
      if ((t = e.target.closest('[data-veh]'))) { const o = st.d.ots.find(x => x.id === t.dataset.veh); return hojaVehiculo(o); }
      if ((t = e.target.closest('[data-cerrar]'))) { st.hoja = null; st.hn = null; return pintar(); }
      if ((t = e.target.closest('[data-nota]'))) { st.hn = { tipo: 'nota', id: t.dataset.nota }; pintar(); const x = el.querySelector('#hnTxt'); if (x) x.focus(); return; }
      if ((t = e.target.closest('[data-terminar]'))) { st.hn = { tipo: 'term', id: t.dataset.terminar }; return pintar(); }
      if ((t = e.target.closest('[data-hnok]'))) {
        const txt = (el.querySelector('#hnTxt') || {}).value || '', hn = st.hn;
        if (hn.tipo === 'nota' && !txt.trim()) return ctx.toast('Escribe la nota');
        return accion(async () => { const r = await api('POST', '/api/taller/' + encodeURIComponent(hn.id) + (hn.tipo === 'term' ? '/terminado' : '/nota'), hn.tipo === 'term' ? { nota: txt } : { texto: txt }); if (r.ok) { st.hn = null; ctx.toast(hn.tipo === 'term' ? '✅ Oficina avisada: coche terminado' : '📝 Nota guardada'); await cargar(); } return r; });
      }
      if ((t = e.target.closest('[data-plegar]'))) { const id = t.dataset.plegar, card = t.closest('.card'); st.abiertos[id] = !(card && card.classList.contains('abierta')); return pintar(); }
      if ((t = e.target.closest('[data-jor]'))) return accion(() => marcarJornada(api, t.dataset.jor, st.j, ctx.toast).then(r => r || { ok: true }));
      if ((t = e.target.closest('[data-parar]'))) return accion(async () => { const r = await api('POST', '/api/tiempos/parar'); if (r.ok && r.parado) ctx.toast('Parado · ' + reloj(r.parado.min) + ' h en ' + (r.parado.ot_id === 'NP' ? (r.parado.linea || 'tiempo sin OT') : (r.parado.mat || 'OT ' + r.parado.ot_num))); return r; });
      if ((t = e.target.closest('[data-np]'))) { st.hoja = 'NP'; return pintar(); }
      if ((t = e.target.closest('[data-npir]'))) {
        const comentario = (el.querySelector('#npCom') || {}).value || '';
        return accion(async () => { const r = await api('POST', '/api/tiempos/empezar', { ot_id: 'NP', linea_id: t.dataset.npir, comentario }); if (r.ok) ctx.toast('⏳ ' + ((r.activo && r.activo.linea) || 'Sin OT')); return r; });
      }
      if ((t = e.target.closest('[data-empezar]'))) {
        st.hoja = t.dataset.empezar; return pintar();
      }
      if ((t = e.target.closest('[data-ir]'))) {
        const o = st.d.ots.find(x => x.id === t.dataset.ir);
        return accion(async () => { const r = await api('POST', '/api/tiempos/empezar', { ot_id: t.dataset.ir, linea_id: t.dataset.linea }); if (r.ok) ctx.toast('▶ En marcha: ' + ((o && o.mat) || 'coche') + (r.activo && r.activo.linea ? ' · ' + r.activo.linea.slice(0, 40) : '')); return r; });
      }
      if ((t = e.target.closest('[data-tab]'))) { st.tab = t.dataset.tab; return pintar(); }
      if ((t = e.target.closest('[data-f]'))) { st.filtro = t.dataset.f; return pintar(); }
      if ((t = e.target.closest('[data-ver]'))) {
        // tocar el mecánico seleccionado lo quita y se vuelve a los coches propios
        const m = st.d.mecanicos[+t.dataset.ver];
        st.verComo = (st.verComo && st.verComo.nombre === m.nombre) || m.situaciones.join() === st.d.yo.situaciones.join() ? null : m;
        return pintar();
      }
    };
    el.addEventListener('click', onClick);
    const onChange = e => { if (med.abierto) med.cambio(e).then(() => cargar()); };
    el.addEventListener('change', onChange);
    const onInput = e => { if (e.target.id === 'tBuscar') { st.q = e.target.value; pintar(); } };
    el.addEventListener('input', onInput);
    const timer = setInterval(() => { if (!document.hidden && !st.hoja && !st.hn && !med.abierto && !(document.activeElement && document.activeElement.id === 'tBuscar')) cargar(); }, 60000);
    const tic = setInterval(() => { const c = el.querySelector('#crono'); if (c && st.t && st.t.activo) { c.textContent = crono(st.t.activo.inicio); const p = el.querySelector('#fobj'); if (p) p.outerHTML = progreso(st.t.activo); } }, 1000);
    const alVolver = () => { if (!document.hidden && !med.abierto) cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    await cargar();
    return { destroy() { clearInterval(timer); clearInterval(tic); document.removeEventListener('visibilitychange', alVolver); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); el.removeEventListener('input', onInput); } };
  }
};
