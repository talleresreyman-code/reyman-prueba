// Clientes y coches (25/11/2026): buscador rápido por matrícula, nombre, nº de cliente, NIF, teléfono o bastidor.
// Toca un coche → su historial completo (visitas, trabajos, piezas, presupuestos…); toca un cliente → sus datos, sus coches y sus OT.
// Sin buscar, salen los últimos coches que han pasado por el taller.
import { hojaHistorialCoche } from '../historial-coche.js';
import { llamarFijo } from '../llamar-fijo.js';

const dia = s => s ? new Date(s).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const tel = s => String(s || '').replace(/\D/g, '').replace(/^34(?=\d{9}$)/, '');

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    // 04/12/2026: lista de coches en columnas: cada usuario elige qué columnas, en qué orden y por cuál ordenar; se recuerda
    // (en su usuario, para todos sus equipos) junto con el nº de filas; la última búsqueda se recuerda en este equipo.
    const COLS = [
      { k: 'matricula', t: 'Matrícula', f: v => '<span class="plate">' + esc(v.matricula) + '</span>' },
      { k: 'vehiculo', t: 'Coche' }, { k: 'marca', t: 'Marca' }, { k: 'modelo', t: 'Modelo' }, { k: 'version', t: 'Versión' },
      { k: 'motor', t: 'Motor' }, { k: 'combustible', t: 'Combustible' }, { k: 'bastidor', t: 'Bastidor' },
      { k: 'matriculacion', t: 'Matriculación', tipo: 'fecha' }, { k: 'km', t: 'Km', tipo: 'num' },
      { k: 'ultimaItv', t: 'Última ITV', tipo: 'fecha' }, { k: 'proximaItv', t: 'Próxima ITV', tipo: 'fecha' },
      { k: 'titular', t: 'Cliente', f: v => v.cliId ? '<a href="#" data-cli="' + v.cliId + '">' + esc(v.titular) + '</a>' : esc(v.titular) },
      { k: 'cliCodigo', t: 'Nº cliente' }, { k: 'nif', t: 'NIF' }, { k: 'movil', t: 'Móvil', f: v => esc(tel(v.movil)) }, { k: 'telefono', t: 'Teléfono', f: v => esc(tel(v.telefono)) },
      { k: 'email', t: 'Correo' }, { k: 'poblacion', t: 'Población' }, { k: 'cliTipo', t: 'Tipo de cliente' },
      { k: 'visitas', t: 'Visitas', tipo: 'num' }, { k: 'primera', t: 'Primera visita', tipo: 'fecha' }, { k: 'ultima', t: 'Última visita', tipo: 'fecha' },
      { k: 'otAbierta', t: 'OT abierta' }, { k: 'alta', t: 'Alta en la app', tipo: 'fecha' },
    ];
    const DEF = { cols: ['matricula', 'vehiculo', 'titular', 'movil', 'bastidor', 'km', 'visitas', 'ultima'], orden: 'ultima', dir: 'desc', n: 25 };
    const leerLocal = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
    const prefV = ((ctx.yo || {}).prefs || {}).clientesVista;
    const vista = Object.assign({}, DEF, leerLocal('rey_cl_vista', null) || {}, prefV || {});
    vista.cols = (vista.cols || []).filter(k => COLS.some(c => c.k === k)); if (!vista.cols.length) vista.cols = DEF.cols.slice();
    let tGuardar = null;
    const guardarVista = () => {
      try { localStorage.setItem('rey_cl_vista', JSON.stringify(vista)); } catch (e) { }
      if (ctx.yo) ctx.yo.prefs = Object.assign({}, ctx.yo.prefs || {}, { clientesVista: Object.assign({}, vista) });
      clearTimeout(tGuardar); tGuardar = setTimeout(() => api('PUT', '/api/yo/preferencias', { clientesVista: vista }).catch(() => null), 800);
    };
    let qGuardada = ''; try { qGuardada = localStorage.getItem('rey_cl_q') || ''; } catch (e) { }
    const st = { q: qGuardada, d: null, cli: null, fijo: false };
    let timer = null, pedido = 0;

    async function cargar() {
      const n = ++pedido;
      try { localStorage.setItem('rey_cl_q', st.q); } catch (e) { }
      const r = await api('GET', '/api/clientes/buscar?q=' + encodeURIComponent(st.q) + '&n=' + vista.n).catch(() => null);
      if (n !== pedido) return;   // llegó tarde: ya se escribió otra cosa
      if (!r || !r.ok) { st.d = { error: (r && r.error) || 'No se pudo cargar' }; return pintarLista(); }
      st.d = r; pintarLista();
    }

    const filaCoche = v => '<button class="fila" data-coche="' + esc(v.matricula) + '"><div class="n"><b><span class="plate">' + esc(v.matricula) + '</span> ' + esc(v.vehiculo) + '</b><small>' +
      esc([v.titular, v.visitas ? v.visitas + (v.visitas === 1 ? ' visita' : ' visitas') : 'sin visitas', v.ultima ? 'última ' + dia(v.ultima) : '', v.km ? Number(v.km).toLocaleString('es-ES') + ' km' : ''].filter(Boolean).join(' · ')) +
      (v.anterior ? ' · <i>ya no es suyo</i>' : '') + '</small></div><span>🕘</span></button>';
    const filaCli = c => '<button class="fila" data-cli="' + c.id + '"><div class="n"><b>👤 ' + esc(c.nombre) + '</b><small>' +
      esc(['nº ' + c.codigo, c.nif, tel(c.movil || c.telefono), c.coches ? c.coches + (c.coches === 1 ? ' coche' : ' coches') : '', c.ultima ? 'última ' + dia(c.ultima) : ''].filter(Boolean).join(' · ')) + '</small></div><span>›</span></button>';

    const valorOrden = (v, c) => { const x = v[c.k]; if (c.tipo === 'num') return x == null || x === '' ? -Infinity : Number(x); if (c.tipo === 'fecha') return x ? String(x) : ''; return String(x || '').toLowerCase(); };
    const celda = (v, c) => {
      if (c.f) return c.f(v);
      const x = v[c.k];
      if (x == null || x === '') return '';
      if (c.tipo === 'fecha') return esc(dia(x));
      if (c.tipo === 'num') return esc(Number(x).toLocaleString('es-ES'));
      return esc(x);
    };
    function tablaCoches(vs) {
      const cs = vista.cols.map(k => COLS.find(c => c.k === k)).filter(Boolean);
      const co = COLS.find(c => c.k === vista.orden);
      const filas = co ? vs.slice().sort((a, b) => { const x = valorOrden(a, co), y = valorOrden(b, co); return (x < y ? -1 : x > y ? 1 : 0) * (vista.dir === 'asc' ? 1 : -1); }) : vs;
      return '<div class="cl-tabla"><table><thead><tr>' + cs.map(c => '<th data-clord="' + c.k + '" title="Ordenar por ' + esc(c.t) + '">' + esc(c.t) + (vista.orden === c.k ? (vista.dir === 'asc' ? ' ▲' : ' ▼') : '') + '</th>').join('') + '</tr></thead><tbody>' +
        filas.map(v => '<tr data-coche="' + esc(v.matricula) + '"' + (v.anterior ? ' class="cl-ant"' : '') + '>' + cs.map(c => '<td' + (c.tipo === 'num' ? ' class="n"' : '') + '>' + celda(v, c) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>';
    }
    const barraVista = () => '<div class="cl-barra"><button class="bt sec mini" data-clcols="1">🧱 Columnas</button>' +
      (st.d && st.d.recientes ? '<label>Ver <select id="clN">' + [25, 50, 100, 200].map(n => '<option' + (n === vista.n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select> últimos</label>' : '') + '</div>';
    function hojaColumnas() {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      const pintarH = () => {
        const fuera = COLS.filter(c => !vista.cols.includes(c.k));
        capa.innerHTML = '<div><h3>🧱 Columnas de la lista</h3><small style="color:var(--mut)">Marca las que quieres ver y ordénalas con las flechas. Toca el título de una columna en la lista para ordenar por ella.</small>' +
          '<div class="lista" style="margin-top:8px">' + vista.cols.map((k, i) => { const c = COLS.find(x => x.k === k); return '<div class="fila"><label class="aj-si" style="flex:1"><input type="checkbox" checked data-clcol="' + k + '"' + (k === 'matricula' ? ' disabled' : '') + '> ' + esc(c.t) + '</label>' +
            '<button class="bt sec mini" data-clsube="' + i + '"' + (i ? '' : ' disabled') + '>▲</button><button class="bt sec mini" data-clbaja="' + i + '"' + (i < vista.cols.length - 1 ? '' : ' disabled') + '>▼</button></div>'; }).join('') +
          fuera.map(c => '<div class="fila"><label class="aj-si" style="flex:1;color:var(--mut)"><input type="checkbox" data-clcol="' + c.k + '"> ' + esc(c.t) + '</label></div>').join('') + '</div>' +
          '<div style="display:flex;gap:6px;margin-top:10px"><button class="bt sec" data-cldefcol="1" style="flex:1">Volver a las de serie</button><button class="bt pri" data-clx="1" style="flex:1">Hecho</button></div></div>';
      };
      pintarH(); document.body.appendChild(capa);
      const cambio = () => { guardarVista(); pintarH(); pintarLista(); };
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-clx]')) return capa.remove();
        let b;
        if ((b = e.target.closest('[data-clsube]'))) { const i = Number(b.dataset.clsube); [vista.cols[i - 1], vista.cols[i]] = [vista.cols[i], vista.cols[i - 1]]; return cambio(); }
        if ((b = e.target.closest('[data-clbaja]'))) { const i = Number(b.dataset.clbaja); [vista.cols[i + 1], vista.cols[i]] = [vista.cols[i], vista.cols[i + 1]]; return cambio(); }
        if (e.target.closest('[data-cldefcol]')) { vista.cols = DEF.cols.slice(); vista.orden = DEF.orden; vista.dir = DEF.dir; return cambio(); }
      });
      capa.addEventListener('change', e => {
        const k = e.target.dataset.clcol; if (!k) return;
        if (e.target.checked) { if (!vista.cols.includes(k)) vista.cols.push(k); } else vista.cols = vista.cols.filter(x => x !== k);
        cambio();
      });
    }

    function pintarLista() {
      const d = st.d || {};
      let h = '';
      if (!d.vehiculos && !d.error) h = '<div class="vacio">Cargando…</div>';
      else if (d.error) h = '<div class="vacio"><b>⚠️</b>' + esc(d.error) + '</div>';
      else {
        if (d.recientes) h += '<div class="asis-cab"><h3>🚗 Últimos coches en el taller</h3></div>' + barraVista() + (d.vehiculos.length ? tablaCoches(d.vehiculos) : '<div class="vacio" style="padding:12px">Todavía no hay visitas.</div>');
        else {
          if (d.vehiculos.length) h += '<div class="asis-cab"><h3>🚗 Coches</h3></div>' + barraVista() + tablaCoches(d.vehiculos);
          if (d.clientes.length) h += '<div class="asis-cab"><h3>👤 Clientes</h3></div><div class="lista">' + d.clientes.map(filaCli).join('') + '</div>';
          if (!d.vehiculos.length && !d.clientes.length) h += '<div class="vacio"><b>🔍</b>No hay ningún coche ni cliente con «' + esc(st.q) + '».</div>';
        }
      }
      el.querySelector('#clRes').innerHTML = h;
    }

    // 📞 Llamadas perdidas (26/11/2026): registro de las que llegan de QuickTalk, sin devolver o todas, con «La he devuelto»
    const hora = s => s ? new Date(s).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const filaLlam = (l, conCli = true) => '<div class="fila" style="align-items:flex-start"><div class="n"><b>📞 ' + esc(l.fecha || hora(l.cuando)) + (l.veces > 1 ? ' · ' + l.veces + ' llamadas' : '') + (l.opcion ? ' · ' + esc(l.opcion) : '') + '</b><small>' +
      (conCli ? (l.clienteId ? '<a href="#" data-clicli="' + l.clienteId + '">👤 ' + esc(l.cliente || l.nombre) + '</a>' : '👤 ' + esc(l.cliente || l.nombre || 'Sin cliente en la app')) + ' · ' : '') +
      (l.telefono ? '<a href="tel:' + esc(l.telefono) + '" data-fijoll="' + l.id + '" data-fijocli="' + (l.clienteId || '') + '">' + esc(l.telefono) + '</a>' : 'número oculto') + (l.matricula ? ' · <span class="plate">' + esc(l.matricula) + '</span>' : '') +
      (l.resultado ? '<br>' + esc(l.resultado) : '') + (l.devuelta ? '<br>✅ Devuelta por ' + esc(l.devuelta.por || '—') + ' el ' + hora(l.devuelta.en) + (l.nota ? ' · ' + esc(l.nota) : '') : '') + '</small></div>' +
      (!l.devuelta ? '<div style="display:flex;flex-direction:column;gap:4px">' + (l.telefono ? '<a class="bt sec mini" href="tel:' + esc(l.telefono) + '" data-fijoll="' + l.id + '" data-fijocli="' + (l.clienteId || '') + '">📞 Llamar</a>' : '') + '<button class="bt pri mini" data-llamok="' + l.id + '">✔ Devuelta</button></div>' : '') + '</div>';
    async function devolver(id, alAcabar) {
      const nota = prompt('¿Algo que apuntar? (opcional: «cita el lunes», «no contesta»…)', '');
      if (nota === null) return;
      const x = await api('POST', '/api/clientes/llamadas/' + id + '/devuelta', { nota }).catch(() => null);
      if (!x || !x.ok) return toast((x && x.error) || 'No se pudo', 'err');
      toast('Apuntada como devuelta'); alAcabar(); contarLlamadas();
    }
    async function contarLlamadas() {
      const r = await api('GET', '/api/clientes/llamadas').catch(() => null);
      const b = el.querySelector('#clLlamBt'); if (b && r && r.ok) b.textContent = '📞 Llamadas' + (r.pendientes ? ' · ' + r.pendientes + ' sin devolver' : '');
      return r;
    }
    async function hojaLlamadas() {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      let todas = false;
      const pintarH = async () => {
        const r = await api('GET', '/api/clientes/llamadas' + (todas ? '?todas=1' : '')).catch(() => null);
        capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">📞 Llamadas perdidas</h3>' + (ctx.puede('admin.taller') ? '<button class="bt sec mini" data-llfijos="1">⚙️ Teléfonos fijos</button>' : '') + '<button class="bt sec mini" data-llx="1">✕</button></div>' +
          '<div class="seg" style="margin:6px 0"><button data-llt="0" class="' + (todas ? '' : 'on') + '">Sin devolver' + (r && r.ok && r.pendientes ? ' · ' + r.pendientes : '') + '</button><button data-llt="1" class="' + (todas ? 'on' : '') + '">Todas (30 días)</button></div>' +
          '<div class="lista">' + (!r || !r.ok ? '<div class="vacio">' + esc((r && r.error) || 'No se pudo cargar') + '</div>' : r.llamadas.map(l => filaLlam(l)).join('') || '<div class="vacio" style="padding:12px">' + (todas ? 'No hay llamadas perdidas en los últimos 30 días.' : '✅ Todas las llamadas están devueltas.') + '</div>') + '</div>' +
          '<small style="color:var(--mut);display:block;margin-top:6px">Llegan solas de QuickTalk. Al marcar una como devuelta se marcan también las anteriores del mismo número y se resuelve su aviso.</small></div>';
      };
      // devuelta desde el fijo (menú «☎️ Desde el fijo» de llamar-fijo.js): se repinta sola
      const alFijo = () => { if (!capa.isConnected) return document.removeEventListener('llamada-fijo', alFijo); contarLlamadas(); pintarH(); };
      document.addEventListener('llamada-fijo', alFijo);
      capa.addEventListener('click', async e => {
        let t;
        if (e.target === capa || e.target.closest('[data-llx]')) return capa.remove();
        if ((t = e.target.closest('[data-llt]'))) { todas = t.dataset.llt === '1'; return pintarH(); }
        if ((t = e.target.closest('[data-llamok]'))) return devolver(t.dataset.llamok, pintarH);
        if ((t = e.target.closest('[data-fijo]'))) { await llamarFijo({ api, toast }, { numero: t.dataset.fijo, llamada_id: t.dataset.fijoll || null, cliente_id: t.dataset.fijocli || null }); contarLlamadas(); return pintarH(); }
        if (e.target.closest('[data-llfijos]')) return hojaFijos();
        if ((t = e.target.closest('[data-clicli]'))) { e.preventDefault(); return abrirCliente(t.dataset.clicli); }
      });
      document.body.appendChild(capa); await pintarH();
    }

    const hojaFijos = () => import('../telefono-ajustes.js').then(m => m.hojaFijos({ api, esc, toast }));

    async function abrirCliente(id) {
      const r = await api('GET', '/api/clientes/' + id).catch(() => null);
      if (!r || !r.ok) return toast((r && r.error) || 'No se pudo abrir el cliente', 'err');
      const c = r.cliente, m = tel(c.movil), f = tel(c.telefono);
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">👤 ' + esc(c.nombre) + '</h3><button class="bt sec mini" data-clx="1">✕</button></div>' +
        '<small style="color:var(--mut)">' + esc(['nº ' + c.codigo, c.nif, c.email, c.direccion].filter(Boolean).join(' · ')) + '</small>' +
        (m || f ? '<div class="fbt" style="margin-top:8px" data-fijocli="' + c.id + '">' + (m ? '<a class="bt sec" href="tel:' + m + '">📞 ' + esc(m) + '</a><a class="bt sec" href="https://wa.me/34' + m + '" target="_blank" rel="noopener">💬 WhatsApp</a>' : '') +
          (f && f !== m ? '<a class="bt sec" href="tel:' + f + '">☎️ ' + esc(f) + '</a>' : '') + '</div>' : '') +
        (c.observaciones ? '<div class="fnota" style="margin-top:8px">' + esc(c.observaciones) + '</div>' : '') +
        '<div class="asis-cab"><h3>🚗 Sus coches</h3></div><div class="lista">' + (c.vehiculos.map(filaCoche).join('') || '<div class="vacio" style="padding:10px">Sin coches.</div>') + '</div>' +
        ((c.llamadas || []).length ? '<div class="asis-cab"><h3>📞 Llamadas perdidas · ' + c.llamadas.length + '</h3></div><div class="lista">' + c.llamadas.map(l => filaLlam(l, false)).join('') + '</div>' : '') +
        '<div class="asis-cab"><h3>🧾 Sus OT</h3></div><div class="lista">' + (c.ots.map(o => '<button class="fila" data-coche="' + esc(o.matricula) + '"' + (o.matricula ? '' : ' disabled') + '><div class="n"><b>OT ' + esc(o.ot) + ' · ' + dia(o.entrada) + '</b><small>' +
          esc([o.matricula, o.estado, o.averia].filter(Boolean).join(' · ')) + '</small></div></button>').join('') || '<div class="vacio" style="padding:10px">Sin OT.</div>') + '</div>' +
        '<button class="bt pri" data-cldocs="' + c.id + '" style="width:100%;margin-top:10px">📁 Documentos del cliente (OT, presupuestos, albaranes, facturas…)</button>' +
        '<button class="bt sec" data-clcampos="' + c.id + '" style="width:100%;margin-top:6px">🧩 Más datos</button>' +
        (st.d && st.d.editar ? '<button class="bt sec" data-cledit="' + c.id + '" style="width:100%;margin-top:6px">✏️ Cambiar datos del cliente</button>' : '') +
        '<button class="bt sec" data-clx="1" style="width:100%;margin-top:6px">Cerrar</button></div>';
      document.body.appendChild(capa);
      capa.addEventListener('click', async e => {
        if (e.target === capa || e.target.closest('[data-clx]')) return capa.remove();
        const co = e.target.closest('[data-coche]');
        if (co && co.dataset.coche) return hojaHistorialCoche({ api, esc, toast }, co.dataset.coche, { docs: true });
        const fj = e.target.closest('[data-fijo]'); if (fj) return llamarFijo({ api, toast }, { numero: fj.dataset.fijo, cliente_id: fj.dataset.fijocli || null, llamada_id: fj.dataset.fijoll || null });
        const lo = e.target.closest('[data-llamok]'); if (lo) return devolver(lo.dataset.llamok, () => { capa.remove(); abrirCliente(c.id); });
        if (e.target.closest('[data-cldocs]')) { const { hojaDocumentos } = await import('../docs-ficha.js'); return hojaDocumentos({ api, esc, toast }, { cliente: c.id, titulo: c.nombre }); }
        const cf = e.target.closest('[data-clcampos]');
        if (cf) { const { hojaCamposFicha } = await import('../campos-fichas.js'); return hojaCamposFicha({ api, esc, toast }, 'cliente', Number(cf.dataset.clcampos), c.nombre); }
        const ed = e.target.closest('[data-cledit]');
        if (ed) { const { hojaCliente } = await import('../fichas-edit.js'); hojaCliente({ api, toast, esc }, { id: Number(ed.dataset.cledit), alGuardar: () => { capa.remove(); abrirCliente(c.id); } }); }
      });
    }

    el.innerHTML = '<div style="display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px;margin-bottom:6px"><button class="bt sec mini" data-clllam="1" id="clLlamBt">📞 Llamadas</button><button class="bt sec mini" data-cldef="1">🧩 Campos de las fichas</button></div><div class="t-buscar"><span>🔍</span><input type="search" id="clBuscar" value="' + esc(st.q) + '" placeholder="Matrícula, nombre, nº de cliente, NIF, teléfono o bastidor" autocomplete="off" autocorrect="off" spellcheck="false"></div><div id="clRes"></div>';
    const onInput = e => {
      if (e.target.id !== 'clBuscar') return;
      st.q = e.target.value; clearTimeout(timer); timer = setTimeout(cargar, 300);
    };
    const onKey = e => {
      if (e.target.id !== 'clBuscar' || e.key !== 'Enter') return;
      const d = st.d || {};
      if (d.vehiculos && d.vehiculos.length === 1 && !(d.clientes || []).length) hojaHistorialCoche({ api, esc, toast }, d.vehiculos[0].matricula, { docs: true });
    };
    const onClick = e => {
      if (e.target.closest('[data-clcols]')) return hojaColumnas();
      const th = e.target.closest('[data-clord]');
      if (th) { const k = th.dataset.clord, c = COLS.find(x => x.k === k); if (vista.orden === k) vista.dir = vista.dir === 'asc' ? 'desc' : 'asc'; else { vista.orden = k; vista.dir = c && (c.tipo === 'num' || c.tipo === 'fecha') ? 'desc' : 'asc'; } guardarVista(); return pintarLista(); }
      { const a = e.target.closest('a[data-cli]'); if (a) { e.preventDefault(); return abrirCliente(a.dataset.cli); } }
      if (e.target.closest('[data-clllam]')) return hojaLlamadas();
      if (e.target.closest('[data-cldef]')) return import('../campos-fichas.js').then(x => x.hojaDefinirCampos({ api, esc, toast }));
      const co = e.target.closest('[data-coche]'); if (co && co.dataset.coche) return hojaHistorialCoche({ api, esc, toast }, co.dataset.coche, { docs: true });
      const cl = e.target.closest('[data-cli]'); if (cl) return abrirCliente(cl.dataset.cli);
    };
    const onChange = e => { if (e.target.id === 'clN') { vista.n = Number(e.target.value) || 25; guardarVista(); cargar(); } };
    el.addEventListener('input', onInput); el.addEventListener('keydown', onKey); el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    // #/clientes/<id> abre la ficha de ese cliente (28/11/2026: «Abrir ficha» de la ventanita del teléfono)
    const onHash = () => { const m = location.hash.match(/^#\/clientes\/(\d+)/); if (m) { abrirCliente(m[1]); history.replaceState(null, '', '#/clientes'); } };
    window.addEventListener('hashchange', onHash);
    await cargar();
    contarLlamadas();
    onHash();
    return { destroy() { clearTimeout(timer); el.removeEventListener('input', onInput); el.removeEventListener('keydown', onKey); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); window.removeEventListener('hashchange', onHash); } };
  }
};
