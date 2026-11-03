// Módulo Gestión (App de prueba): buscador, fichas de vehículo, cliente y OT, documentos y presupuestos.
// Los datos vienen de GemiCar (copia, solo lectura). Lo creado aquí lleva la serie APP y no vuelve a GemiCar.
import { calcularTotales, importeLinea, euros } from '../gestion-calculo.js';

const fecha = s => { if (!s) return ''; const d = new Date(s.length === 10 ? s + 'T12:00:00' : s); return isNaN(d) ? '' : d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
const TIPOS_DOC = { P: 'Presupuesto', A: 'Albarán', F: 'Factura' };
const ICO_DOC = { P: '📝', A: '📦', F: '🧾' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const puedeEditar = ctx.puede('gestion.editar');
    const sits = ((ctx.taller || {}).taller || {}).situaciones || {};
    const st = { pila: [], cat: null, q: '', pestana: 'buscar', timer: null, vivo: true };
    const $ = s => el.querySelector(s);

    const catalogos = async () => st.cat || (st.cat = await api('GET', '/api/gestion/catalogos').then(r => r.ok ? r : { iva: [], recargos: {} }));
    const plate = m => '<span class="plate">' + esc(m || '—') + '</span>';
    const sitChip = k => sits[k] ? '<span class="sit" style="--c:' + esc(sits[k][1]) + '">' + esc(sits[k][0]) + '</span>' : '';
    const volver = () => st.pila.length > 1 ? '<button class="bt sec g-volver" data-volver>← Volver</button>' : '';

    function ir(vista, p = {}) { st.pila.push({ vista, p }); pintar(); }
    function atras() { st.pila.pop(); if (!st.pila.length) st.pila.push({ vista: 'inicio', p: {} }); pintar(); }
    function reemplazar(vista, p = {}) { st.pila.pop(); ir(vista, p); }

    el.addEventListener('click', e => {
      const t = e.target.closest('[data-volver],[data-ir]');
      if (!t) return;
      if (t.hasAttribute('data-volver')) return atras();
      const [vista, id] = t.getAttribute('data-ir').split(':');
      ir(vista, { id });
    });

    async function pintar() {
      const { vista, p } = st.pila[st.pila.length - 1];
      el.scrollTop = 0; (document.getElementById('main') || el).scrollTop = 0;
      try { await VISTAS[vista](p); } catch (e) { el.innerHTML = volver() + '<div class="vacio"><b>⚠️</b>' + esc(e.message || 'Error') + '</div>'; }
    }
    const pedir = async url => { const r = await api('GET', url); if (!r.ok) throw new Error(r.error || 'No se ha podido cargar'); return r; };

    /* ---------- Listas reutilizables ---------- */
    const filaVeh = v => '<div class="fila g-click" data-ir="vehiculo:' + v.id + '">' + plate(v.matricula) + '<div class="n"><b>' + esc([v.marca, v.modelo].filter(Boolean).join(' ') || 'Vehículo') + '</b><small>' + esc(v.cliente || v.bastidor || '') + (v.baja ? ' · antiguo' : '') + '</small></div><span class="g-fl">›</span></div>';
    const filaCli = c => '<div class="fila g-click" data-ir="cliente:' + c.id + '"><div class="n"><b>' + esc(c.nombre || '(sin nombre)') + '</b><small>' + esc([c.nif, c.movil || c.telefono, c.poblacion].filter(Boolean).join(' · ')) + (c.baja ? ' · antiguo propietario' : '') + '</small></div><span class="g-fl">›</span></div>';
    const filaOT = o => '<div class="fila g-click" data-ir="ot:' + o.id + '"><div class="n"><b>OT ' + esc(o.ref) + (o.matricula ? ' · ' + esc(o.matricula) : '') + '</b><small>' + esc(fecha(o.fecha_entrada)) + (o.km ? ' · ' + Number(o.km).toLocaleString('es-ES') + ' km' : '') + (o.cliente ? ' · ' + esc(o.cliente) : '') + (o.averias ? ' · ' + esc(String(o.averias).slice(0, 80)) : '') + '</small></div>' +
      (o.abierta ? sitChip(o.situacion) || '<span class="etq">Abierta</span>' : (Number(o.facturado) ? '<span class="g-imp">' + euros(o.facturado) + '</span>' : '<span class="etq">Cerrada</span>')) + '</div>';
    const filaDoc = d => '<div class="fila g-click" data-ir="doc:' + d.id + '"><span class="g-ico">' + ICO_DOC[d.tipo] + '</span><div class="n"><b>' + TIPOS_DOC[d.tipo] + ' ' + esc(d.ref) + (d.rectificativa ? ' · rectificativa' : '') + '</b><small>' + esc(fecha(d.fecha)) + (d.nombre_cliente ? ' · ' + esc(d.nombre_cliente) : '') + (d.matricula ? ' · ' + esc(d.matricula) : '') +
      (d.tipo === 'P' ? (d.estado === 1 ? ' · pasado a albarán' : d.estado === 2 ? ' · parcial' : d.aceptado ? ' · aceptado' : ' · pendiente') : d.tipo === 'A' ? (d.estado === 1 ? ' · facturado' : ' · sin facturar') : '') + '</small></div><span class="g-imp">' + euros(d.total) + '</span></div>';
    const bloque = (tit, filas, vacio) => '<h3 class="g-h">' + tit + '</h3><div class="lista">' + (filas.length ? filas.join('') : '<div class="vacio" style="padding:18px">' + (vacio || 'Nada') + '</div>') + '</div>';

    /* ---------- Buscador de cliente / vehículo para formularios ---------- */
    function selector(cont, tipo, alElegir) {
      cont.innerHTML = '<div class="t-buscar"><span>🔍</span><input placeholder="' + (tipo === 'cliente' ? 'Nombre, NIF o teléfono' : 'Matrícula o bastidor') + '" autocomplete="off"></div><div class="lista g-sel hide"></div>';
      const inp = cont.querySelector('input'), lista = cont.querySelector('.g-sel'); let tm = null;
      inp.addEventListener('input', () => {
        clearTimeout(tm); tm = setTimeout(async () => {
          const r = await api('GET', '/api/gestion/buscar?q=' + encodeURIComponent(inp.value.trim()));
          const items = r.ok ? (tipo === 'cliente' ? r.clientes : r.vehiculos) : [];
          lista.classList.toggle('hide', !inp.value.trim());
          lista.innerHTML = items.length ? items.map(x => '<div class="fila g-click" data-id="' + x.id + '">' + (tipo === 'cliente' ? '<div class="n"><b>' + esc(x.nombre) + '</b><small>' + esc([x.nif, x.movil].filter(Boolean).join(' · ')) + '</small></div>' : plate(x.matricula) + '<div class="n"><b>' + esc([x.marca, x.modelo].join(' ')) + '</b><small>' + esc(x.cliente || '') + '</small></div>') + '</div>').join('') : '<div class="vacio" style="padding:14px">Sin resultados</div>';
          lista.querySelectorAll('[data-id]').forEach(f => f.onclick = () => alElegir(items.find(x => String(x.id) === f.getAttribute('data-id'))));
        }, 250);
      });
      setTimeout(() => inp.focus(), 50);
    }

    /* ---------- Vistas ---------- */
    const VISTAS = {
      async inicio() {
        el.innerHTML = '<div class="g-prueba">🧪 App de prueba · datos copiados de GemiCar. Lo que hagas aquí no llega a GemiCar ni a la App Reyman.</div>' +
          '<div class="seg"><button data-p="buscar">🔍 Buscar</button><button data-p="abiertas">🚗 OT abiertas</button><button data-p="carga">📥 Datos</button></div><div id="gCuerpo"></div>';
        el.querySelectorAll('[data-p]').forEach(b => { b.classList.toggle('on', b.getAttribute('data-p') === st.pestana); b.onclick = () => { st.pestana = b.getAttribute('data-p'); VISTAS.inicio(); }; });
        const c = $('#gCuerpo');
        if (st.pestana === 'buscar') {
          c.innerHTML = '<div class="t-buscar"><span>🔍</span><input id="gQ" placeholder="Matrícula, cliente, NIF, teléfono o nº de OT / documento" autocomplete="off" value="' + esc(st.q) + '"></div>' +
            (puedeEditar ? '<div class="g-acc"><button class="bt pri" data-nuevo="ot">＋ Nueva OT</button><button class="bt sec" data-nuevo="cliente">＋ Cliente</button><button class="bt sec" data-nuevo="vehiculo">＋ Vehículo</button></div>' : '') + '<div id="gRes"></div>';
          c.querySelectorAll('[data-nuevo]').forEach(b => b.onclick = () => ir('nuevo_' + b.getAttribute('data-nuevo')));
          const inp = $('#gQ');
          const buscar = async () => {
            st.q = inp.value.trim();
            if (st.q.length < 2) { $('#gRes').innerHTML = '<div class="vacio"><b>🔎</b>Escribe al menos 2 letras o números.</div>'; return; }
            $('#gRes').innerHTML = '<div class="vacio">Buscando…</div>';
            const r = await api('GET', '/api/gestion/buscar?q=' + encodeURIComponent(st.q));
            if (!r.ok) { $('#gRes').innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
            let h = '';
            if (r.vehiculos.length) h += bloque('Vehículos', r.vehiculos.map(filaVeh));
            if (r.clientes.length) h += bloque('Clientes', r.clientes.map(filaCli));
            if (r.ot.length) h += bloque('Órdenes de trabajo', r.ot.map(filaOT));
            if (r.documentos.length) h += bloque('Documentos', r.documentos.map(filaDoc));
            $('#gRes').innerHTML = h || '<div class="vacio"><b>🤷</b>No hay nada con «' + esc(st.q) + '».</div>';
          };
          inp.addEventListener('input', () => { clearTimeout(st.timer); st.timer = setTimeout(buscar, 300); });
          buscar(); setTimeout(() => inp.focus(), 50);
        } else if (st.pestana === 'abiertas') {
          c.innerHTML = '<div class="vacio">Cargando…</div>';
          const r = await pedir('/api/gestion/ot');
          const orden = Object.keys(sits);
          const grupos = {};
          r.ot.forEach(o => { (grupos[o.situacion || ''] = grupos[o.situacion || ''] || []).push(o); });
          const claves = Object.keys(grupos).sort((a, b) => (orden.indexOf(a) + 1 || 999) - (orden.indexOf(b) + 1 || 999));
          c.innerHTML = '<div class="sub"><span>' + r.ot.length + ' OT abiertas</span></div>' + (claves.length ? claves.map(k => bloque((sits[k] ? esc(sits[k][0]) : 'Sin situación') + ' · ' + grupos[k].length, grupos[k].map(filaOT))).join('') : '<div class="vacio"><b>✅</b>No hay OT abiertas.</div>');
        } else {
          const r = await pedir('/api/gestion/estado');
          const k = r.cuentas, n = v => Number(v || 0).toLocaleString('es-ES');
          c.innerHTML = '<div class="lista"><table class="tabla g-tab"><tbody>' +
            [['Clientes', k.clientes], ['Vehículos', k.vehiculos], ['Órdenes de trabajo', k.ot + ' (' + n(k.ot_abiertas) + ' abiertas)'], ['Presupuestos', k.presupuestos], ['Albaranes', k.albaranes], ['Facturas', k.facturas], ['Líneas de documentos', k.lineas], ['Artículos', k.articulos], ['Citas', k.citas]]
              .map(([a, b]) => '<tr><td>' + a + '</td><td style="text-align:right"><b>' + (typeof b === 'number' ? n(b) : esc(b)) + '</b></td></tr>').join('') + '</tbody></table></div>' +
            '<h3 class="g-h">Últimas cargas desde GemiCar</h3><div class="lista">' + (r.ultimas.length ? '<table class="tabla g-tab"><tbody>' + r.ultimas.map(u => '<tr><td>' + esc(u.tabla) + '</td><td style="text-align:right">' + n(u.filas) + '</td><td style="text-align:right">' + esc(fecha(u.cuando)) + ' ' + new Date(u.cuando).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) + '</td></tr>').join('') + '</tbody></table>' : '<div class="vacio" style="padding:18px">Todavía no se ha cargado nada. Ejecuta en el PC de GemiCar el script importar_gemicar_prueba.ps1.</div>') + '</div>';
        }
      },

      async vehiculo({ id }) {
        const r = await pedir('/api/gestion/vehiculos/' + id), v = r.vehiculo;
        const actual = r.propietarios.find(p => !p.baja);
        el.innerHTML = volver() + '<div class="card"><div class="top" style="--c:var(--azul)">' + plate(v.matricula) + '<div class="veh">' + esc([v.marca, v.modelo].filter(Boolean).join(' ') || 'Vehículo') + '<small>' + esc([v.color, v.combustible].filter(Boolean).join(' · ')) + '</small></div></div>' +
          '<div class="body"><div class="meta">' + (v.bastidor ? '<span>Bastidor ' + esc(v.bastidor) + '</span>' : '') + (v.fecha_itv ? '<span>Última ITV ' + esc(fecha(v.fecha_itv)) + '</span>' : '') + '<span>' + r.ot.length + ' OT</span>' + (v.origen === 'app' ? '<span class="etq">Creado en la app</span>' : '') + '</div>' +
          (v.observaciones ? '<div class="averia">' + esc(v.observaciones) + '</div>' : '') +
          (puedeEditar ? '<div class="g-acc"><button class="bt pri" id="gNuevaOT">＋ Nueva OT</button><button class="bt sec" id="gProp">Cambiar propietario</button></div><div id="gPropSel"></div>' : '') + '</div></div>' +
          bloque('Propietario' + (r.propietarios.length > 1 ? 's' : ''), r.propietarios.map(filaCli), 'Sin propietario') +
          bloque('Historial de OT', r.ot.map(filaOT), 'Este vehículo no tiene OT');
        if (puedeEditar) {
          $('#gNuevaOT').onclick = () => ir('nuevo_ot', { vehiculo: v, cliente: actual });
          $('#gProp').onclick = () => selector($('#gPropSel'), 'cliente', async c => {
            const x = await api('POST', '/api/gestion/vehiculos/' + v.id + '/propietario', { cliente_id: c.id });
            if (!x.ok) return toast(x.error); toast('Propietario cambiado ✅'); pintar();
          });
        }
      },

      async cliente({ id }) {
        const r = await pedir('/api/gestion/clientes/' + id), c = r.cliente;
        el.innerHTML = volver() + '<div class="card"><div class="top" style="--c:var(--azul)"><div class="veh">' + esc(c.nombre || '(sin nombre)') + '<small>' + esc([c.codigo ? 'Cliente ' + c.codigo : '', c.nif].filter(Boolean).join(' · ')) + '</small></div>' + (c.bloqueado ? '<span class="sit" style="--c:var(--rojo)">BLOQUEADO</span>' : '') + '</div>' +
          '<div class="body"><div class="meta">' + [c.movil && '📱 <a href="tel:' + esc(c.movil) + '">' + esc(c.movil) + '</a>', c.telefono && '☎️ <a href="tel:' + esc(c.telefono) + '">' + esc(c.telefono) + '</a>', c.email && '✉️ ' + esc(c.email)].filter(Boolean).join('<span></span>') + '</div>' +
          '<div class="meta" style="margin-top:4px">' + esc([c.direccion, c.cp, c.poblacion, c.provincia].filter(Boolean).join(', ')) + '</div>' +
          '<div class="meta" style="margin-top:4px"><span>Forma de pago: ' + esc(c.forma_pago || '—') + '</span>' + (c.tipo_iva === 2 ? '<span>Recargo de equivalencia</span>' : '') + '<span>Facturado: ' + euros(r.facturado.total) + ' en ' + r.facturado.n + ' facturas</span></div>' +
          (c.observaciones ? '<div class="averia">' + esc(c.observaciones) + '</div>' : '') +
          (puedeEditar ? '<div class="g-acc"><button class="bt sec" id="gEditar">✏️ Editar datos</button><button class="bt sec" id="gVeh">＋ Vehículo</button><button class="bt pri" id="gPre">＋ Presupuesto</button></div>' : '') + '</div></div>' +
          bloque('Vehículos', r.vehiculos.map(filaVeh), 'Sin vehículos') + bloque('Órdenes de trabajo', r.ot.map(filaOT), 'Sin OT') + bloque('Documentos', r.documentos.map(filaDoc), 'Sin documentos');
        if (puedeEditar) {
          $('#gEditar').onclick = () => ir('nuevo_cliente', { cliente: c });
          $('#gVeh').onclick = () => ir('nuevo_vehiculo', { cliente: c });
          $('#gPre').onclick = () => ir('editor', { cliente: c });
        }
      },

      async ot({ id }) {
        const r = await pedir('/api/gestion/ot/' + id), o = r.ot, v = r.vehiculo || {}, c = r.cliente;
        const opciones = Object.entries(sits).map(([k, s]) => '<option value="' + esc(k) + '"' + (k === o.situacion ? ' selected' : '') + '>' + esc(s[0]) + '</option>').join('');
        const minutos = r.trabajos.reduce((s, t) => s + (Number(t.minutos_previstos) || 0), 0);
        el.innerHTML = volver() + '<div class="card"><div class="top" style="--c:' + esc((sits[o.situacion] || [])[1] || 'var(--azul)') + '">' + plate(v.matricula) + '<div class="veh">OT ' + esc(o.ref) + '<small>' + esc([v.marca, v.modelo].filter(Boolean).join(' ')) + '</small></div>' + (o.abierta ? sitChip(o.situacion) : '<span class="sit" style="--c:#555">CERRADA</span>') + '</div>' +
          '<div class="body"><div class="meta"><span>Entrada ' + esc(fecha(o.fecha_entrada)) + '</span>' + (o.fecha_prevista ? '<span>Prevista ' + esc(fecha(o.fecha_prevista)) + '</span>' : '') + (o.km ? '<span>' + Number(o.km).toLocaleString('es-ES') + ' km</span>' : '') + (o.aseguradora ? '<span>' + esc(o.aseguradora) + '</span>' : '') + (o.origen === 'app' ? '<span class="etq">Creada en la app</span>' : '') + (o.editado_app ? '<span class="etq">Cambiada en la app</span>' : '') + '</div>' +
          (c ? '<div class="meta" style="margin-top:4px"><a class="g-link" data-ir="cliente:' + c.id + '">👤 ' + esc(c.nombre) + '</a>' + (o.movil || c.movil ? '<a href="tel:' + esc(o.movil || c.movil) + '">📱 ' + esc(o.movil || c.movil) + '</a>' : '') + (v.id ? '<a class="g-link" data-ir="vehiculo:' + v.id + '">🚗 Historial del vehículo</a>' : '') + '</div>' : '') +
          (o.averias ? '<div class="averia"><b>Avería:</b> ' + esc(o.averias) + '</div>' : '') + (o.observaciones ? '<div class="averia">' + esc(o.observaciones) + '</div>' : '') +
          (puedeEditar ? '<div class="g-form2"><label>Situación<select id="gSit"><option value="">—</option>' + opciones + '</select></label><div class="g-acc"><button class="bt sec" id="gAbrir">' + (o.abierta ? 'Cerrar OT' : 'Reabrir OT') + '</button><button class="bt pri" id="gPre">＋ Presupuesto</button></div></div>' : '') + '</div></div>' +
          '<h3 class="g-h">Trabajos' + (minutos ? ' · ' + (minutos / 60).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' h previstas' : '') + '</h3><div class="lista">' + (r.trabajos.length ? r.trabajos.map(t => '<div class="fila"><div class="n"><b>' + esc(t.descripcion || 'Trabajo') + '</b><small>' + [t.operario && esc(t.operario), t.minutos_previstos ? (t.minutos_previstos / 60).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' h previstas' : ''].filter(Boolean).join(' · ') + '</small></div></div>').join('') : '<div class="vacio" style="padding:18px">Sin trabajos</div>') + '</div>' +
          bloque('Presupuestos, albaranes y facturas', r.documentos.map(filaDoc), 'Sin documentos');
        if (puedeEditar) {
          $('#gSit').onchange = async e => { const x = await api('PATCH', '/api/gestion/ot/' + o.id, { situacion: e.target.value }); toast(x.ok ? 'Situación cambiada (solo en la app de prueba)' : x.error); if (x.ok) pintar(); };
          $('#gAbrir').onclick = async () => { const x = await api('PATCH', '/api/gestion/ot/' + o.id, { abierta: !o.abierta }); toast(x.ok ? (o.abierta ? 'OT cerrada' : 'OT reabierta') : x.error); if (x.ok) pintar(); };
          $('#gPre').onclick = () => ir('editor', { ot: o, cliente: c, vehiculo: v });
        }
      },

      async doc({ id }) {
        const r = await pedir('/api/gestion/documentos/' + id), d = r.documento;
        const des = Array.isArray(d.desglose) ? d.desglose : [];
        el.innerHTML = volver() + '<div class="card"><div class="top" style="--c:var(--azul)"><span class="g-ico" style="font-size:26px">' + ICO_DOC[d.tipo] + '</span><div class="veh">' + TIPOS_DOC[d.tipo] + ' ' + esc(d.ref) + (d.rectificativa ? ' · rectificativa' : '') + '<small>' + esc(fecha(d.fecha)) + ' · ' + (d.origen === 'app' ? 'creado en la app de prueba' : 'de GemiCar (solo consulta)') + '</small></div><span class="g-imp" style="font-size:18px">' + euros(d.total) + '</span></div>' +
          '<div class="body"><div class="meta">' + (d.cliente_id ? '<a class="g-link" data-ir="cliente:' + d.cliente_id + '">👤 ' + esc(d.nombre_cliente) + '</a>' : '<span>' + esc(d.nombre_cliente) + '</span>') + (d.nif ? '<span>' + esc(d.nif) + '</span>' : '') + (d.matricula ? '<span>' + esc(d.matricula) + ' ' + esc(d.vehiculo) + '</span>' : '') + (d.km ? '<span>' + Number(d.km).toLocaleString('es-ES') + ' km</span>' : '') + '</div>' +
          '<div class="meta" style="margin-top:4px">' + (r.ot ? '<a class="g-link" data-ir="ot:' + r.ot.id + '">🔧 OT ' + esc(r.ot.ref) + '</a>' : '') + (r.presupuesto ? '<a class="g-link" data-ir="doc:' + r.presupuesto.id + '">📝 Presupuesto ' + esc(r.presupuesto.ref) + '</a>' : '') + r.albaranes.map(a => '<a class="g-link" data-ir="doc:' + a.id + '">📦 Albarán ' + esc(a.ref) + '</a>').join('') + (d.forma_pago ? '<span>' + esc(d.forma_pago) + '</span>' : '') + '</div>' +
          (d.observaciones ? '<div class="averia">' + esc(d.observaciones) + '</div>' : '') +
          (r.editable && puedeEditar ? '<div class="g-acc"><button class="bt sec" id="gEd">✏️ Editar</button><button class="bt sec" id="gAc">' + (d.aceptado ? '↩️ Quitar aceptado' : '👍 Marcar aceptado') + '</button><button class="bt pri" id="gAlb">📦 Pasar a albarán</button></div>' : '') +
          (d.tipo === 'F' ? '<div class="g-nota">La facturación sigue en GemiCar. Aquí solo se consulta.</div>' : '') + '</div></div>' +
          '<h3 class="g-h">Líneas · ' + r.lineas.length + '</h3><div class="lista g-lineas">' + (r.lineas.length ? r.lineas.map(l => {
            const imp = importeLinea(l), titulo = !Number(l.unidades) && !Number(l.precio);
            return '<div class="g-lin' + (titulo ? ' g-tit' : '') + '"><div class="g-ld"><span class="etq">' + esc(l.tipo_articulo || '··') + '</span> ' + (l.codigo ? '<code>' + esc(l.codigo) + '</code> ' : '') + esc(l.descripcion) + '</div>' +
              (titulo ? '' : '<div class="g-ln"><span>' + Number(l.unidades).toLocaleString('es-ES') + ' × ' + euros(l.precio) + (Number(l.dto) ? ' − ' + Number(l.dto).toLocaleString('es-ES') + ' %' : '') + ' · IVA ' + Number(l.iva) + ' %</span><b>' + euros(imp) + '</b></div>') + '</div>';
          }).join('') : '<div class="vacio" style="padding:18px">Sin líneas</div>') + '</div>' +
          '<div class="lista g-totales"><table class="tabla"><thead><tr><th>IVA</th><th style="text-align:right">Base</th><th style="text-align:right">Cuota</th>' + (d.recargo_eq ? '<th style="text-align:right">Recargo</th>' : '') + '<th style="text-align:right">Total</th></tr></thead><tbody>' +
          des.map(g => '<tr><td>' + Number(g.iva) + ' %</td><td style="text-align:right">' + euros(g.base) + '</td><td style="text-align:right">' + euros(g.cuota) + '</td>' + (d.recargo_eq ? '<td style="text-align:right">' + euros(g.cuotaRecargo) + '</td>' : '') + '<td style="text-align:right">' + euros(g.total) + '</td></tr>').join('') +
          '<tr class="g-tot"><td>Total</td><td style="text-align:right">' + euros(d.base) + '</td><td style="text-align:right">' + euros(d.cuota_iva) + '</td>' + (d.recargo_eq ? '<td style="text-align:right">' + euros(d.cuota_recargo) + '</td>' : '') + '<td style="text-align:right">' + euros(d.total) + '</td></tr></tbody></table>' +
          (Number(d.dto_especial) ? '<div class="g-nota">Descuento especial de cabecera: ' + Number(d.dto_especial).toLocaleString('es-ES') + ' %</div>' : '') + '</div>';
        if (r.editable && puedeEditar) {
          $('#gEd').onclick = () => ir('editor', { documento: d, lineas: r.lineas });
          $('#gAc').onclick = async () => { const x = await api('POST', '/api/gestion/documentos/' + d.id + '/aceptar', {}); toast(x.ok ? (x.aceptado ? 'Marcado como aceptado' : 'Ya no está aceptado') : x.error); if (x.ok) pintar(); };
          $('#gAlb').onclick = async () => {
            if (!confirmar($('#gAlb'), '¿Seguro? Pulsa otra vez')) return;
            const x = await api('POST', '/api/gestion/documentos/' + d.id + '/albaran', {});
            if (!x.ok) return toast(x.error); toast('Albarán creado ✅'); reemplazar('doc', { id: x.id });
          };
        }
      },

      // Editor de presupuesto (nuevo o de la app). Los totales se calculan igual que en GemiCar.
      async editor(p) {
        const cat = await catalogos();
        const doc = p.documento || null;
        const e = {
          cliente: p.cliente || (doc && doc.cliente_id ? { id: doc.cliente_id, nombre: doc.nombre_cliente, tipo_iva: doc.recargo_eq ? 2 : 0 } : null),
          ot: p.ot || (doc && doc.ot_id ? { id: doc.ot_id } : null),
          vehiculo: p.vehiculo || null,
          dto: doc ? Number(doc.dto_especial) : 0, obs: doc ? doc.observaciones : '',
          lineas: (p.lineas || []).map(l => ({ tipo_articulo: l.tipo_articulo, codigo: l.codigo, descripcion: l.descripcion, unidades: Number(l.unidades), precio: Number(l.precio), dto: Number(l.dto), iva: Number(l.iva), articulo_id: l.articulo_id }))
        };
        const ivas = [...new Set([21, 10, 4, 0, ...(cat.iva || []).map(i => Number(i.iva))])].sort((a, b) => b - a);
        const tipos = (cat.tipo_articulo || []).map(t => t.clave);
        el.innerHTML = volver() + '<h3 class="g-h" style="margin-top:4px">' + (doc ? 'Editar presupuesto ' + esc(doc.ref) : 'Nuevo presupuesto') + '</h3>' +
          '<div class="card"><div class="body" style="padding-top:12px"><div id="gCli"></div><div class="meta" id="gCtx" style="margin-top:6px"></div>' +
          '<div class="g-form2"><label>Dto. especial (%)<input id="gDto" inputmode="decimal" value="' + (e.dto || '') + '"></label><label>Observaciones<input id="gObs" value="' + esc(e.obs) + '"></label></div></div></div>' +
          '<h3 class="g-h">Líneas</h3><div id="gLin" class="lista g-lineas"></div>' +
          '<div class="g-acc"><button class="bt sec" id="gAddMO">＋ Mano de obra</button><button class="bt sec" id="gAddLibre">＋ Línea libre</button></div>' +
          '<div class="card" style="margin-top:10px"><div class="body" style="padding-top:12px"><b>Buscar artículo</b><div id="gArt" style="margin-top:6px"></div></div></div>' +
          '<div class="lista g-totales" id="gTot"></div><div class="g-acc" style="margin:12px 0 30px"><button class="bt ok" id="gGuardar" style="flex:1;padding:12px">💾 Guardar presupuesto</button></div>';

        function pintarCliente() {
          if (e.cliente) {
            $('#gCli').innerHTML = '<div class="fila" style="padding:0"><div class="n"><b>👤 ' + esc(e.cliente.nombre) + '</b><small>' + (e.cliente.tipo_iva === 2 ? 'Con recargo de equivalencia' : '') + '</small></div>' + (doc ? '' : '<button class="bt sec" id="gCambiaCli">Cambiar</button>') + '</div>';
            if (!doc) $('#gCambiaCli').onclick = () => { e.cliente = null; pintarCliente(); };
          } else selector($('#gCli'), 'cliente', async c => { const full = await api('GET', '/api/gestion/clientes/' + c.id); e.cliente = full.ok ? full.cliente : c; pintarCliente(); recalcular(); });
          $('#gCtx').innerHTML = (e.ot && e.ot.ref ? '<span>🔧 OT ' + esc(e.ot.ref) + '</span>' : e.ot ? '<span>🔧 Con OT</span>' : '') + (e.vehiculo && e.vehiculo.matricula ? '<span>🚗 ' + esc(e.vehiculo.matricula) + '</span>' : '');
        }
        function lineaHtml(l, i) {
          return '<div class="g-lin g-edit" data-i="' + i + '"><div class="g-ed1"><select data-k="tipo_articulo">' + ['', ...tipos].map(t => '<option' + (t === l.tipo_articulo ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' +
            '<input data-k="codigo" placeholder="Código" value="' + esc(l.codigo || '') + '"><button class="bt sec" data-quitar title="Quitar">✕</button></div>' +
            '<input data-k="descripcion" placeholder="Descripción" value="' + esc(l.descripcion || '') + '">' +
            '<div class="g-ed2"><label>Uds<input data-k="unidades" inputmode="decimal" value="' + (l.unidades ?? '') + '"></label><label>Precio<input data-k="precio" inputmode="decimal" value="' + (l.precio ?? '') + '"></label>' +
            '<label>Dto %<input data-k="dto" inputmode="decimal" value="' + (l.dto || '') + '"></label><label>IVA<select data-k="iva">' + ivas.map(v => '<option value="' + v + '"' + (Number(l.iva) === v ? ' selected' : '') + '>' + v + ' %</option>').join('') + '</select></label>' +
            '<b class="g-imp" data-imp>' + euros(importeLinea(l)) + '</b></div></div>';
        }
        function pintarLineas() {
          $('#gLin').innerHTML = e.lineas.length ? e.lineas.map(lineaHtml).join('') : '<div class="vacio" style="padding:18px">Añade mano de obra, una línea libre o busca un artículo.</div>';
          recalcular();
        }
        function recalcular() {
          const t = calcularTotales(e.lineas, { dtoEspecial: e.dto, recargoEq: !!(e.cliente && e.cliente.tipo_iva === 2), recargos: cat.recargos });
          $('#gTot').innerHTML = '<table class="tabla"><tbody>' +
            (t.dto ? '<tr><td>Importe</td><td style="text-align:right">' + euros(t.bruto) + '</td><td style="text-align:right">Dto. especial − ' + euros(t.dto) + '</td></tr>' : '') +
            t.desglose.map(g => '<tr><td>Base ' + g.iva + ' %</td><td style="text-align:right">' + euros(g.base) + '</td><td style="text-align:right">IVA ' + euros(g.cuota) + (g.cuotaRecargo ? ' + RE ' + euros(g.cuotaRecargo) : '') + '</td></tr>').join('') +
            '<tr class="g-tot"><td>Total</td><td style="text-align:right">' + euros(t.base) + '</td><td style="text-align:right"><b>' + euros(t.total) + '</b></td></tr></tbody></table>';
        }
        $('#gLin').addEventListener('input', ev => {
          const f = ev.target.closest('[data-i]'); const k = ev.target.getAttribute('data-k'); if (!f || !k) return;
          const l = e.lineas[Number(f.getAttribute('data-i'))];
          l[k] = ['unidades', 'precio', 'dto', 'iva'].includes(k) ? Number(String(ev.target.value).replace(',', '.')) || 0 : ev.target.value;
          f.querySelector('[data-imp]').textContent = euros(importeLinea(l)); recalcular();
        });
        $('#gLin').addEventListener('change', ev => { if (ev.target.tagName === 'SELECT') ev.target.dispatchEvent(new Event('input', { bubbles: true })); });
        $('#gLin').addEventListener('click', ev => { const b = ev.target.closest('[data-quitar]'); if (!b) return; e.lineas.splice(Number(b.closest('[data-i]').getAttribute('data-i')), 1); pintarLineas(); });
        $('#gDto').oninput = ev => { e.dto = Math.min(100, Math.max(0, Number(String(ev.target.value).replace(',', '.')) || 0)); recalcular(); };
        $('#gObs').oninput = ev => { e.obs = ev.target.value; };
        $('#gAddMO').onclick = () => { e.lineas.push({ tipo_articulo: 'MO', codigo: 'MO001', descripcion: 'Mano de obra', unidades: 1, precio: 56.5, dto: 0, iva: 21 }); pintarLineas(); };
        $('#gAddLibre').onclick = () => { e.lineas.push({ tipo_articulo: 'RE', codigo: '', descripcion: '', unidades: 1, precio: 0, dto: 0, iva: 21 }); pintarLineas(); };
        // Buscador de artículos
        $('#gArt').innerHTML = '<div class="t-buscar"><span>🔍</span><input placeholder="Código o descripción del artículo" autocomplete="off"></div><div class="lista g-sel hide"></div>';
        const ai = $('#gArt input'), al = $('#gArt .g-sel'); let tm = null;
        ai.addEventListener('input', () => {
          clearTimeout(tm); tm = setTimeout(async () => {
            const r = await api('GET', '/api/gestion/articulos?q=' + encodeURIComponent(ai.value.trim()));
            const arts = r.ok ? r.articulos : [];
            al.classList.toggle('hide', ai.value.trim().length < 2);
            al.innerHTML = arts.length ? arts.map(a => '<div class="fila g-click" data-a="' + a.id + '"><div class="n"><b>' + esc(a.descripcion) + '</b><small><code>' + esc(a.codigo) + '</code> · ' + esc(a.tipo_articulo || '') + ' · stock ' + Number(a.stock).toLocaleString('es-ES') + '</small></div><span class="g-imp">' + euros(a.pvp) + '</span></div>').join('') : '<div class="vacio" style="padding:14px">Sin artículos</div>';
            al.querySelectorAll('[data-a]').forEach(f => f.onclick = () => {
              const a = arts.find(x => String(x.id) === f.getAttribute('data-a'));
              e.lineas.push({ tipo_articulo: a.tipo_articulo || 'RE', codigo: a.codigo, descripcion: a.descripcion, unidades: 1, precio: Number(a.pvp), dto: 0, iva: Number(a.iva), articulo_id: a.id });
              ai.value = ''; al.classList.add('hide'); pintarLineas(); toast('Añadido: ' + a.descripcion);
            });
          }, 250);
        });
        $('#gGuardar').onclick = async () => {
          if (!e.cliente) return toast('Elige el cliente');
          if (!e.lineas.length) return toast('Añade al menos una línea');
          const cuerpo = { cliente_id: e.cliente.id, ot_id: e.ot && e.ot.id, vehiculo_id: e.vehiculo && e.vehiculo.id, dto_especial: e.dto, observaciones: e.obs, lineas: e.lineas };
          $('#gGuardar').classList.add('cargando');
          const x = await api(doc ? 'PUT' : 'POST', '/api/gestion/documentos' + (doc ? '/' + doc.id : ''), cuerpo);
          $('#gGuardar').classList.remove('cargando');
          if (!x.ok) return toast(x.error);
          toast('Presupuesto guardado · ' + euros(x.totales.total)); reemplazar('doc', { id: x.id });
        };
        pintarCliente(); pintarLineas();
      },

      async nuevo_ot(p) {
        const e = { vehiculo: p.vehiculo || null, cliente: p.cliente || null };
        const opciones = Object.entries(sits).map(([k, s]) => '<option value="' + esc(k) + '"' + (k === '7' ? ' selected' : '') + '>' + esc(s[0]) + '</option>').join('');
        el.innerHTML = volver() + '<h3 class="g-h" style="margin-top:4px">Nueva OT</h3><div class="card"><div class="body" style="padding-top:12px"><b>Vehículo</b><div id="gV" style="margin-top:6px"></div><div id="gC" style="margin-top:8px"></div>' +
          '<div class="g-form2"><label>Km<input id="gKm" inputmode="numeric"></label><label>Entrega prevista<input id="gPrev" type="date"></label><label>Situación<select id="gSit">' + opciones + '</select></label></div>' +
          '<label class="g-lab">Avería / trabajos pedidos<textarea id="gAv" rows="3"></textarea></label>' +
          '<div class="g-acc"><button class="bt ok" id="gCrear" style="flex:1;padding:12px">Crear OT</button></div></div></div>';
        const pv = () => {
          if (e.vehiculo) { $('#gV').innerHTML = '<div class="fila" style="padding:0">' + plate(e.vehiculo.matricula) + '<div class="n"><b>' + esc([e.vehiculo.marca, e.vehiculo.modelo].join(' ')) + '</b></div><button class="bt sec" id="gCv">Cambiar</button></div>'; $('#gCv').onclick = () => { e.vehiculo = null; pv(); }; }
          else { selector($('#gV'), 'vehiculo', async v => { const r = await api('GET', '/api/gestion/vehiculos/' + v.id); e.vehiculo = r.ok ? r.vehiculo : v; e.cliente = r.ok ? (r.propietarios.find(x => !x.baja) || null) : null; pv(); }); $('#gV').insertAdjacentHTML('beforeend', '<button class="bt sec" style="margin-top:6px" id="gNv">＋ Vehículo nuevo</button>'); $('#gNv').onclick = () => reemplazar('nuevo_vehiculo', { cliente: e.cliente, despues: 'ot' }); }
          $('#gC').innerHTML = e.cliente ? '<div class="meta">👤 ' + esc(e.cliente.nombre) + '</div>' : (e.vehiculo ? '<div class="meta" style="color:var(--rojo)">Este vehículo no tiene propietario: añádelo desde su ficha.</div>' : '');
        };
        pv();
        $('#gCrear').onclick = async () => {
          if (!e.vehiculo) return toast('Elige el vehículo');
          const x = await api('POST', '/api/gestion/ot', { vehiculo_id: e.vehiculo.id, cliente_id: e.cliente && e.cliente.id, km: $('#gKm').value.trim(), fecha_prevista: $('#gPrev').value || null, situacion: $('#gSit').value, averias: $('#gAv').value });
          if (!x.ok) return toast(x.error); toast('OT APP-' + x.numero + ' creada ✅'); reemplazar('ot', { id: x.id });
        };
      },

      async nuevo_cliente(p) {
        const c = p.cliente || {};
        const campo = (k, t, extra = '') => '<label>' + t + '<input data-c="' + k + '" value="' + esc(c[k] || '') + '" ' + extra + '></label>';
        el.innerHTML = volver() + '<h3 class="g-h" style="margin-top:4px">' + (c.id ? 'Editar cliente' : 'Nuevo cliente') + '</h3><div class="card"><div class="body" style="padding-top:12px"><div class="g-form2">' +
          campo('nombre', 'Nombre o razón social') + campo('nif', 'NIF / CIF') + campo('movil', 'Móvil', 'inputmode="tel"') + campo('telefono', 'Teléfono', 'inputmode="tel"') + campo('email', 'Correo', 'inputmode="email"') +
          campo('direccion', 'Dirección') + campo('cp', 'C. postal', 'inputmode="numeric"') + campo('poblacion', 'Población') + campo('provincia', 'Provincia') + '</div>' +
          '<label class="g-lab">Observaciones<textarea data-c="observaciones" rows="2">' + esc(c.observaciones || '') + '</textarea></label>' +
          (c.origen === 'gemicar' ? '<div class="g-nota">Los cambios se quedan en la app de prueba. Si se vuelve a cargar GemiCar, se sustituyen por los de GemiCar.</div>' : '') +
          '<div class="g-acc"><button class="bt ok" id="gG" style="flex:1;padding:12px">Guardar</button></div></div></div>';
        $('#gG').onclick = async () => {
          const b = {}; el.querySelectorAll('[data-c]').forEach(i => { b[i.getAttribute('data-c')] = i.value; });
          const x = await api(c.id ? 'PATCH' : 'POST', '/api/gestion/clientes' + (c.id ? '/' + c.id : ''), b);
          if (!x.ok) return toast(x.error); toast('Cliente guardado ✅'); reemplazar('cliente', { id: c.id || x.id });
        };
      },

      async nuevo_vehiculo(p) {
        const e = { cliente: p.cliente || null };
        const campo = (k, t) => '<label>' + t + '<input data-v="' + k + '"></label>';
        el.innerHTML = volver() + '<h3 class="g-h" style="margin-top:4px">Nuevo vehículo</h3><div class="card"><div class="body" style="padding-top:12px"><div class="g-form2">' +
          campo('matricula', 'Matrícula') + campo('marca', 'Marca') + campo('modelo', 'Modelo') + campo('bastidor', 'Bastidor') + campo('color', 'Color') + campo('combustible', 'Combustible') + '</div>' +
          '<b>Propietario</b><div id="gC" style="margin-top:6px"></div><div class="g-acc"><button class="bt ok" id="gG" style="flex:1;padding:12px">Guardar vehículo</button></div></div></div>';
        const pc = () => {
          if (e.cliente) { $('#gC').innerHTML = '<div class="fila" style="padding:0"><div class="n"><b>👤 ' + esc(e.cliente.nombre) + '</b></div><button class="bt sec" id="gCc">Cambiar</button></div>'; $('#gCc').onclick = () => { e.cliente = null; pc(); }; }
          else selector($('#gC'), 'cliente', c => { e.cliente = c; pc(); });
        };
        pc();
        $('#gG').onclick = async () => {
          const b = { cliente_id: e.cliente && e.cliente.id }; el.querySelectorAll('[data-v]').forEach(i => { b[i.getAttribute('data-v')] = i.value; });
          const x = await api('POST', '/api/gestion/vehiculos', b);
          if (!x.ok) { toast(x.error); if (x.id) reemplazar('vehiculo', { id: x.id }); return; }
          toast('Vehículo guardado ✅');
          if (p.despues === 'ot') { const r = await api('GET', '/api/gestion/vehiculos/' + x.id); reemplazar('nuevo_ot', { vehiculo: r.vehiculo, cliente: e.cliente }); }
          else reemplazar('vehiculo', { id: x.id });
        };
      }
    };

    // Doble pulsación para confirmar sin ventanas del navegador
    function confirmar(b, txt) {
      if (b.dataset.conf) return true;
      b.dataset.conf = '1'; const antes = b.textContent; b.textContent = txt;
      setTimeout(() => { if (b.isConnected) { delete b.dataset.conf; b.textContent = antes; } }, 4000);
      return false;
    }

    st.pila.push({ vista: 'inicio', p: {} });
    await pintar();
    return { destroy() { st.vivo = false; clearTimeout(st.timer); } };
  }
};
