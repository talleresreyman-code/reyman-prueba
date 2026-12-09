// Catálogo de trabajos (fase 1, 22/11/2026): trabajos con familia, tiempo, precio, descuento, materiales y ofertas;
// familias de mano de obra (lo que en GemiCar eran MO001, MO002…) y tipos de cliente para las ofertas.
import { leer, guardar } from '../lib.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const n2 = n => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 });
const h2 = min => n2((Number(min) || 0) / 60) + ' h';
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
const SEG = s => s.charAt(0).toUpperCase() + s.slice(1);

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { pest: leer('cat_pest') || 'trab', q: '', fam: '', info: null, lista: null, ed: null, ofertas: null, edOf: null, edFam: null };
    let timer = null;
    const val = (c, id) => { const x = c.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };
    const PEST = [['trab', '🔧 Trabajos'], ['fam', '🗂️ Familias'], ['of', '🏷️ Ofertas'], ['seg', '👥 Tipos de cliente']].concat(ctx.puede('materiales.ver') ? [['mat', '🔩 Materiales']] : []);

    async function cargar() {
      const r = await api('GET', '/api/catalogo');
      if (!r.ok) { el.innerHTML = '<div class="vacio">' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
      st.info = r; pintar();
    }
    function pintar() {
      const g = st.info.puede.gestionar;
      el.innerHTML = '<div class="seg co-tabs">' + PEST.map(([k, t]) => '<button data-pest="' + k + '" class="' + (st.pest === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
        '<small style="display:block;color:var(--mut);margin:6px 4px 8px">Precio de la mano de obra: ' + eur(st.info.precioHora) + ' la hora con ' + n2(st.info.dtoMO) + ' % de descuento (Ajustes → Presupuesto rápido), salvo que la familia o el trabajo digan otra cosa.' + (g ? '' : ' Solo oficina y administración cambian el catálogo.') + '</small>' +
        '<div id="catC"></div>';
      const c = el.querySelector('#catC');
      ({ trab: vTrabajos, fam: vFamilias, of: vOfertas, seg: vSegmentos }[st.pest] || vTrabajos)(c);
    }

    // ---------- Trabajos ----------
    async function vTrabajos(c) {
      if (st.ed) return editor(c);
      const p = new URLSearchParams({ q: st.q, familia: st.fam });
      const r = await api('GET', '/api/catalogo/trabajos?' + p);
      if (!r.ok) { c.innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
      const fs = st.info.familias;
      c.innerHTML = (st.info.puede.gestionar ? '<button class="bt pri" data-tnuevo="1" style="width:100%;margin-bottom:8px">➕ Nuevo trabajo</button>' : '') +
        '<input type="search" id="tQ" placeholder="🔍 Busca por nombre o código (distribución, 113…)" value="' + esc(st.q) + '" style="width:100%;margin:4px 0">' +
        '<div class="chips" style="margin:6px 0">' + '<button class="chip' + (!st.fam ? ' on' : '') + '" data-tfam="">Todas</button>' +
        fs.filter(f => f.activo).map(f => '<button class="chip' + (String(st.fam) === String(f.id) ? ' on' : '') + '" data-tfam="' + f.id + '">' + esc(f.icono + ' ' + f.nombre) + ' · ' + f.n + '</button>').join('') +
        (st.info.sinFamilia ? '<button class="chip' + (st.fam === 'sin' ? ' on' : '') + '" data-tfam="sin">❔ Sin familia · ' + st.info.sinFamilia + '</button>' : '') + '</div>' +
        '<div class="lista">' + (r.trabajos.length ? r.trabajos.map(x => '<button class="fila" data-tab="' + x.id + '"><span style="font-size:20px">' + esc(x.icono) + '</span><div class="n"><b>' + esc(x.descripcion) +
          (x.precio.oferta ? ' <span class="et-of">Oferta</span>' : '') + (x.activo ? '' : ' <small>(de baja)</small>') + '</b><small>' + esc([x.codigo, x.familia || 'sin familia', h2(x.minutos), x.precioTipo === 'cerrado' ? 'precio cerrado' : 'por horas', x.nMateriales ? x.nMateriales + ' materiales' : ''].filter(Boolean).join(' · ')) + '</small></div>' +
          '<b>' + eur(x.precio.final) + '</b></button>').join('') : '<div class="vacio" style="padding:14px">Nada con esa búsqueda.</div>') + '</div>' +
        (r.trabajos.length === 300 ? '<small style="color:var(--mut)">Se ven los 300 primeros: afina la búsqueda.</small>' : '');
      const qi = c.querySelector('#tQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { st.q = qi.value.trim(); await vTrabajos(c); const n = c.querySelector('#tQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 350); });
    }
    function nuevoTrabajo() { return { id: null, codigo: '', descripcion: '', familiaId: st.fam && st.fam !== 'sin' ? Number(st.fam) : null, minutos: 60, precioTipo: 'hora', precioCerrado: null, dto: null, especialidad: '', mecanicoId: null, notas: '', activo: true, materiales: [], ofertas: [], porSegmento: [] }; }
    function editor(c) {
      const x = st.ed, g = st.info.puede.gestionar, dis = g ? '' : ' disabled', fs = st.info.familias;
      let h = '<div style="display:flex;gap:6px;align-items:center;margin:6px 0"><button class="bt sec" data-tvolver="1">‹ Volver</button><b style="flex:1">' + (x.id ? esc(x.descripcion) : 'Nuevo trabajo') + '</b></div>' +
        '<div class="form">' +
        '<label>Nombre del trabajo (en mayúsculas, como sale en el presupuesto)<input id="eDesc" value="' + esc(x.descripcion) + '"' + dis + '></label>' +
        '<div class="no-fila"><label style="flex:1">Código' + (x.id ? '' : ' <small>(vacío = automático)</small>') + '<input id="eCod" value="' + esc(x.codigo) + '"' + (x.id ? ' disabled' : dis) + '></label>' +
        '<label style="flex:2">Familia<select id="eFam"' + dis + '><option value="">— sin familia —</option>' + fs.map(f => '<option value="' + f.id + '"' + (f.id === x.familiaId ? ' selected' : '') + '>' + esc(f.icono + ' ' + f.nombre) + '</option>').join('') + '</select></label></div>' +
        '<div class="no-fila"><label style="flex:1">Tiempo previsto (horas)<input id="eHoras" inputmode="decimal" value="' + n2((x.minutos || 0) / 60) + '"' + dis + '></label>' +
        '<label style="flex:1">Precio<select id="eTipo"' + dis + '><option value="hora"' + (x.precioTipo !== 'cerrado' ? ' selected' : '') + '>Por horas</option><option value="cerrado"' + (x.precioTipo === 'cerrado' ? ' selected' : '') + '>Precio cerrado</option></select></label>' +
        '<label style="flex:1">Precio cerrado (€ sin IVA)<input id="eCerr" inputmode="decimal" value="' + (x.precioCerrado == null ? '' : n2(x.precioCerrado)) + '"' + dis + '></label></div>' +
        '<div class="no-fila"><label style="flex:1">Descuento % <small>(vacío = el de la familia o el general)</small><input id="eDto" inputmode="decimal" value="' + (x.dto == null ? '' : n2(x.dto)) + '"' + dis + '></label>' +
        '<label style="flex:1">Especialidad<input id="eEsp" value="' + esc(x.especialidad || '') + '" placeholder="electricidad, diagnosis…"' + dis + '></label>' +
        '<label style="flex:1">Mecánico preferente<select id="eMec"' + dis + '><option value="">—</option>' + st.info.mecanicos.map(m => '<option value="' + m.id + '"' + (m.id === x.mecanicoId ? ' selected' : '') + '>' + esc(m.nombre) + '</option>').join('') + '</select></label></div>' +
        '<label>Notas<textarea id="eNot" rows="2"' + dis + '>' + esc(x.notas || '') + '</textarea></label>' +
        '<label class="aj-si"><input type="checkbox" id="eAct"' + (x.activo !== false ? ' checked' : '') + dis + '> Activo (si no, no sale al elegir trabajos)</label></div>';
      // materiales del trabajo
      h += '<div class="otf-tit" style="margin-top:12px">🔩 Materiales que lleva <small>(se añaden solos al elegir el trabajo; en cada OT se pueden quitar o cambiar)</small></div><div class="lista">' +
        (x.materiales.length ? x.materiales.map((m, i) => '<div class="fila"><div class="n"><b>' + esc(m.referencia || '—') + ' · ' + esc(m.descripcion || '') + '</b><small>' + (m.materialId ? 'del catálogo' + (m.pvp != null ? ' · PVP ' + eur(m.pvp) : '') : 'escrito a mano') + '</small></div>' +
          '<input data-mu="' + i + '" value="' + n2(m.unidades) + '" inputmode="decimal" style="width:64px"' + dis + '>' + (g ? '<button class="bt sec mini" data-mq="' + i + '">✕</button>' : '') + '</div>').join('') : '<div class="vacio" style="padding:10px">Sin materiales.</div>') + '</div>';
      if (g) h += '<input type="search" id="eMat" placeholder="🔍 Añadir material del catálogo (referencia o descripción)" style="width:100%;margin:6px 0"><div class="lista" id="eMatL" style="max-height:220px;overflow:auto"></div>' +
        '<button class="bt sec mini" data-mlibre="1">✏️ Material escrito a mano</button>';
      // precio por tipo de cliente y ofertas
      if (x.id && x.porSegmento.length) h += '<div class="otf-tit" style="margin-top:12px">💶 Precio según el tipo de cliente</div><div class="lista">' + x.porSegmento.map(p => '<div class="fila"><div class="n"><b>' + esc(SEG(p.segmento)) + '</b><small>' +
        (p.oferta ? '🏷️ ' + esc(p.oferta.nombre || 'oferta') + (p.oferta.hasta ? ' hasta ' + dm(p.oferta.hasta) : '') : (x.precioTipo === 'cerrado' ? 'precio cerrado' : n2(p.horas) + ' h × ' + eur(p.precioHora) + (p.dto ? ' − ' + n2(p.dto) + ' %' : ''))) + '</small></div><b>' + eur(p.final) + '</b></div>').join('') + '</div>' +
        (g ? '<button class="bt sec mini" data-ofnueva="t' + x.id + '">🏷️ Nueva oferta para este trabajo</button>' : '');
      if (g) h += '<button class="bt pri" data-tguardar="1" style="width:100%;margin-top:12px">💾 Guardar</button>';
      c.innerHTML = h;
      const mi = c.querySelector('#eMat');
      if (mi) mi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
        const txt = mi.value.trim(), l = c.querySelector('#eMatL'); if (txt.length < 2) { l.innerHTML = ''; return; }
        const r = await api('GET', '/api/materiales/buscar?q=' + encodeURIComponent(txt)).catch(() => ({}));
        l._r = (r.catalogo || []).slice(0, 20);
        l.innerHTML = l._r.map((m, i) => '<button class="fila" data-madd="' + i + '"><div class="n"><b>' + esc(m.codigo) + ' · ' + esc(m.descripcion) + '</b><small>' + (m.marca ? esc(m.marca) + ' · ' : '') + 'PVP ' + eur(m.pvp) + '</small></div></button>').join('') || '<div class="vacio" style="padding:8px">Nada en el catálogo. Añádelo escrito a mano.</div>';
      }, 300); });
    }
    function leerEd(c) {
      const x = st.ed; if (!x) return;
      if (c.querySelector('#eDesc')) {
        x.descripcion = val(c, 'eDesc'); x.codigo = val(c, 'eCod') || x.codigo; x.familiaId = val(c, 'eFam') ? Number(val(c, 'eFam')) : null;
        x.minutos = Math.round((parseFloat(val(c, 'eHoras').replace(',', '.')) || 0) * 60); x.precioTipo = val(c, 'eTipo');
        x.precioCerrado = val(c, 'eCerr') === '' ? null : parseFloat(val(c, 'eCerr').replace(',', '.')); x.dto = val(c, 'eDto') === '' ? null : parseFloat(val(c, 'eDto').replace(',', '.'));
        x.especialidad = val(c, 'eEsp'); x.mecanicoId = val(c, 'eMec') ? Number(val(c, 'eMec')) : null; x.notas = val(c, 'eNot'); x.activo = val(c, 'eAct');
      }
      c.querySelectorAll('[data-mu]').forEach(i => { x.materiales[+i.dataset.mu].unidades = parseFloat(i.value.replace(',', '.')) || 1; });
    }

    // ---------- Familias ----------
    function vFamilias(c) {
      const g = st.info.puede.gestionar;
      if (st.edFam) {
        const f = st.edFam, dis = g ? '' : ' disabled';
        c.innerHTML = '<div style="display:flex;gap:6px;align-items:center;margin:6px 0"><button class="bt sec" data-fvolver="1">‹ Volver</button><b style="flex:1">' + (f.id ? esc(f.nombre) : 'Nueva familia') + '</b></div><div class="form">' +
          '<div class="no-fila"><label style="flex:0 0 80px">Icono<input id="fIco" value="' + esc(f.icono || '🔧') + '"' + dis + '></label><label style="flex:1">Nombre<input id="fNom" value="' + esc(f.nombre || '') + '"' + dis + '></label></div>' +
          '<div class="no-fila"><label style="flex:1">Código MO al pasar a GemiCar<input id="fMO" value="' + esc(f.codigoMO || '') + '"' + dis + '></label><label style="flex:2">Códigos de GemiCar que entran aquí <small>(separados por comas)</small><input id="fCods" value="' + esc((f.codigosGemicar || []).join(', ')) + '"' + dis + '></label></div>' +
          '<label>Palabras para reconocer los trabajos de esta familia <small>(separadas por comas)</small><textarea id="fPal" rows="2"' + dis + '>' + esc((f.palabras || []).join(', ')) + '</textarea></label>' +
          '<div class="no-fila"><label style="flex:1">Precio por hora propio <small>(vacío = el general)</small><input id="fPre" inputmode="decimal" value="' + (f.precioHora == null ? '' : n2(f.precioHora)) + '"' + dis + '></label>' +
          '<label style="flex:1">Descuento propio % <small>(vacío = el general)</small><input id="fDto" inputmode="decimal" value="' + (f.dto == null ? '' : n2(f.dto)) + '"' + dis + '></label>' +
          '<label style="flex:0 0 90px">Orden<input id="fOrd" inputmode="numeric" value="' + (f.orden || 0) + '"' + dis + '></label></div>' +
          '<label class="aj-si"><input type="checkbox" id="fAct"' + (f.activo !== false ? ' checked' : '') + dis + '> Activa</label></div>' +
          (g ? '<button class="bt pri" data-fguardar="1" style="width:100%;margin-top:10px">💾 Guardar</button>' : '');
        return;
      }
      c.innerHTML = '<small style="display:block;color:var(--mut);margin:0 4px 8px">Las familias clasifican la mano de obra (lo que en GemiCar eran MO001, MO002…). Salen de GemiCar y se pueden cambiar. Al pasar un albarán a GemiCar se usa el código MO de la familia.</small>' +
        '<div class="lista">' + st.info.familias.map(f => '<button class="fila" data-fab="' + f.id + '"><span style="font-size:20px">' + esc(f.icono) + '</span><div class="n"><b>' + esc(f.nombre) + (f.activo ? '' : ' <small>(de baja)</small>') + '</b><small>' +
          esc(['MO ' + (f.codigoMO || '—'), 'GemiCar: ' + (f.codigosGemicar.join(', ') || '—'), f.precioHora != null ? eur(f.precioHora) + '/h' : 'precio general', f.dto != null ? n2(f.dto) + ' %' : ''].filter(Boolean).join(' · ')) + '</small></div><b>' + f.n + '</b></button>').join('') + '</div>' +
        (g ? '<div style="display:flex;gap:6px;margin-top:8px"><button class="bt sec" data-fnueva="1" style="flex:1">➕ Nueva familia</button><button class="bt sec" data-fclas="1" style="flex:1">🔎 Poner familia a los trabajos sin familia</button></div>' : '');
    }

    // ---------- Ofertas ----------
    async function vOfertas(c) {
      const g = st.info.puede.gestionar;
      if (st.edOf) return editorOferta(c);
      const r = await api('GET', '/api/catalogo/ofertas');
      if (!r.ok) { c.innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
      const fam = id => (st.info.familias.find(f => f.id === id) || {}).nombre || '';
      const vigente = o => o.activo && (!o.desde || o.desde <= r.hoy) && (!o.hasta || o.hasta >= r.hoy);
      c.innerHTML = (g ? '<button class="bt pri" data-ofnueva="1" style="width:100%;margin-bottom:8px">➕ Nueva oferta</button>' : '') +
        '<div class="lista">' + (r.ofertas.length ? r.ofertas.map(o => '<button class="fila" data-ofab="' + o.id + '"' + (vigente(o) ? '' : ' style="opacity:.55"') + '><div class="n"><b>' + esc(o.nombre || 'Oferta') + '</b><small>' +
          esc([o.trabajo ? 'Trabajo: ' + o.trabajo : 'Familia: ' + fam(o.familiaId), o.segmentos.length ? o.segmentos.map(SEG).join(', ') : 'todos los clientes', (o.desde ? 'desde ' + dm(o.desde) : '') + (o.hasta ? ' hasta ' + dm(o.hasta) : ''), vigente(o) ? 'en vigor' : 'no está en vigor'].filter(Boolean).join(' · ')) + '</small></div>' +
          '<b>' + (o.precio != null ? eur(o.precio) : '−' + n2(o.dto) + ' %') + '</b></button>').join('') : '<div class="vacio" style="padding:14px">Todavía no hay ofertas.</div>') + '</div>';
      st.ofertas = r.ofertas;
    }
    function editorOferta(c) {
      const o = st.edOf, segs = st.info.segmentos;
      c.innerHTML = '<div style="display:flex;gap:6px;align-items:center;margin:6px 0"><button class="bt sec" data-ofvolver="1">‹ Volver</button><b style="flex:1">' + (o.id ? esc(o.nombre || 'Oferta') : 'Nueva oferta') + '</b></div><div class="form">' +
        '<label>Nombre<input id="oNom" value="' + esc(o.nombre || '') + '" placeholder="Ej.: Revisión de invierno"></label>' +
        (o.trabajoId ? '<div><b>Trabajo:</b> ' + esc(o.trabajo || '') + '</div>' : '<label>Familia<select id="oFam">' + st.info.familias.map(f => '<option value="' + f.id + '"' + (f.id === o.familiaId ? ' selected' : '') + '>' + esc(f.icono + ' ' + f.nombre) + '</option>').join('') + '</select></label>') +
        '<div class="no-fila"><label style="flex:1">Precio de oferta (€ sin IVA)<input id="oPre" inputmode="decimal" value="' + (o.precio == null ? '' : n2(o.precio)) + '"></label><label style="flex:1">…o descuento %<input id="oDto" inputmode="decimal" value="' + (o.dto == null ? '' : n2(o.dto)) + '"></label></div>' +
        '<div class="no-fila"><label style="flex:1">Desde<input type="date" id="oDes" value="' + esc(o.desde || '') + '"></label><label style="flex:1">Hasta<input type="date" id="oHas" value="' + esc(o.hasta || '') + '"></label></div>' +
        '<div class="otf-tit">Para qué clientes <small>(ninguno marcado = todos)</small></div><div class="chips">' + segs.map(s => '<label class="chip' + ((o.segmentos || []).includes(s) ? ' on' : '') + '"><input type="checkbox" data-oseg="' + esc(s) + '"' + ((o.segmentos || []).includes(s) ? ' checked' : '') + ' style="display:none">' + esc(SEG(s)) + '</label>').join('') + '</div>' +
        '<label class="aj-si"><input type="checkbox" id="oAct"' + (o.activo !== false ? ' checked' : '') + '> Activa</label></div>' +
        '<button class="bt pri" data-ofguardar="1" style="width:100%;margin-top:10px">💾 Guardar</button>';
      c.querySelectorAll('[data-oseg]').forEach(i => i.addEventListener('change', () => i.parentElement.classList.toggle('on', i.checked)));
    }

    // ---------- Tipos de cliente ----------
    function vSegmentos(c) {
      const g = st.info.puede.gestionar;
      c.innerHTML = '<small style="display:block;color:var(--mut);margin:0 4px 8px">Los tipos de cliente sirven para dar ofertas y descuentos distintos (particular, empresa, flota, taller…). El tipo de cada cliente se pone en su ficha.</small>' +
        '<div class="form"><label>Tipos de cliente <small>(uno por línea)</small><textarea id="sLis" rows="8"' + (g ? '' : ' disabled') + '>' + esc(st.info.segmentos.join('\n')) + '</textarea></label></div>' +
        (g ? '<button class="bt pri" data-sguardar="1" style="width:100%;margin-top:8px">💾 Guardar</button>' : '');
    }

    el.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      const c = el.querySelector('#catC');
      if (b.dataset.pest === 'mat') { location.hash = '#/materiales'; return; }
      if (b.dataset.pest) { st.pest = b.dataset.pest; guardar('cat_pest', st.pest); st.ed = st.edOf = st.edFam = null; return pintar(); }
      // trabajos
      if (b.dataset.tfam !== undefined) { st.fam = b.dataset.tfam; return vTrabajos(c); }
      if (b.dataset.tnuevo) { st.ed = nuevoTrabajo(); return vTrabajos(c); }
      if (b.dataset.tab) { const r = await api('GET', '/api/catalogo/trabajos/' + b.dataset.tab); if (!r.ok) return toast(r.error || 'No se pudo abrir', 'err'); st.ed = r.trabajo; return vTrabajos(c); }
      if (b.dataset.tvolver) { st.ed = null; return vTrabajos(c); }
      if (b.dataset.madd) { leerEd(c); const m = c.querySelector('#eMatL')._r[+b.dataset.madd]; st.ed.materiales.push({ materialId: m.id, referencia: m.codigo, descripcion: m.descripcion, unidades: 1, pvp: m.pvp }); return editor(c); }
      if (b.dataset.mlibre) { leerEd(c); const d = prompt('Material (por ejemplo: ACEITE 5W30 o KIT DISTRIBUCION)'); if (!d) return; st.ed.materiales.push({ materialId: null, referencia: '', descripcion: d.toUpperCase(), unidades: 1 }); return editor(c); }
      if (b.dataset.mq) { leerEd(c); st.ed.materiales.splice(+b.dataset.mq, 1); return editor(c); }
      if (b.dataset.tguardar) {
        leerEd(c); const x = st.ed;
        const body = { codigo: x.codigo, descripcion: x.descripcion, familiaId: x.familiaId, horas: (x.minutos || 0) / 60, precioTipo: x.precioTipo, precioCerrado: x.precioCerrado, dto: x.dto, especialidad: x.especialidad, mecanicoId: x.mecanicoId, notas: x.notas, activo: x.activo,
          materiales: x.materiales.map(m => ({ materialId: m.materialId, referencia: m.referencia, descripcion: m.descripcion, unidades: m.unidades })) };
        b.disabled = true;
        const r = await api(x.id ? 'PUT' : 'POST', '/api/catalogo/trabajos' + (x.id ? '/' + x.id : ''), body);
        b.disabled = false;
        if (!r.ok) return toast(r.error || 'No se pudo guardar', 'err');
        const y = await api('GET', '/api/catalogo/trabajos/' + r.id); if (y.ok) st.ed = y.trabajo;
        toast('Guardado'); await cargarInfo(); return editor(c);
      }
      // familias
      if (b.dataset.fab) { st.edFam = Object.assign({}, st.info.familias.find(f => String(f.id) === b.dataset.fab)); return vFamilias(c); }
      if (b.dataset.fnueva) { st.edFam = { id: null, nombre: '', icono: '🔧', codigoMO: '', codigosGemicar: [], palabras: [], activo: true, orden: 0 }; return vFamilias(c); }
      if (b.dataset.fvolver) { st.edFam = null; return vFamilias(c); }
      if (b.dataset.fguardar) {
        const body = { icono: val(c, 'fIco'), nombre: val(c, 'fNom'), codigoMO: val(c, 'fMO'), codigosGemicar: val(c, 'fCods'), palabras: val(c, 'fPal'), precioHora: val(c, 'fPre'), dto: val(c, 'fDto'), orden: val(c, 'fOrd'), activo: val(c, 'fAct') };
        let r = st.edFam.id ? await api('PUT', '/api/catalogo/familias/' + st.edFam.id, body) : await api('POST', '/api/catalogo/familias', body);
        if (r.ok && !st.edFam.id) r = await api('PUT', '/api/catalogo/familias/' + r.id, body);
        if (!r.ok) return toast(r.error || 'No se pudo guardar', 'err');
        toast('Guardado'); st.edFam = null; await cargarInfo(); return vFamilias(c);
      }
      if (b.dataset.fclas) { const r = await api('POST', '/api/catalogo/clasificar'); toast(r.ok ? r.clasificados + ' trabajos con familia nueva' : r.error); await cargarInfo(); return vFamilias(c); }
      // ofertas
      if (b.dataset.ofnueva) {
        const t = b.dataset.ofnueva.startsWith('t') ? st.ed : null;
        st.edOf = t ? { id: null, nombre: '', trabajoId: t.id, trabajo: t.descripcion, segmentos: [], activo: true } : { id: null, nombre: '', familiaId: (st.info.familias[0] || {}).id, segmentos: [], activo: true };
        if (t) { st.pest = 'of'; guardar('cat_pest', 'of'); st.ed = null; pintar(); return; }
        return vOfertas(c);
      }
      if (b.dataset.ofab) { st.edOf = Object.assign({}, (st.ofertas || []).find(o => String(o.id) === b.dataset.ofab)); return vOfertas(c); }
      if (b.dataset.ofvolver) { st.edOf = null; return vOfertas(c); }
      if (b.dataset.ofguardar) {
        const o = st.edOf;
        const body = { nombre: val(c, 'oNom'), trabajoId: o.trabajoId || null, familiaId: o.trabajoId ? null : val(c, 'oFam'), precio: val(c, 'oPre'), dto: val(c, 'oDto'), desde: val(c, 'oDes'), hasta: val(c, 'oHas'), activo: val(c, 'oAct'),
          segmentos: [...c.querySelectorAll('[data-oseg]')].filter(i => i.checked).map(i => i.dataset.oseg) };
        const r = await api(o.id ? 'PUT' : 'POST', '/api/catalogo/ofertas' + (o.id ? '/' + o.id : ''), body);
        if (!r.ok) return toast(r.error || 'No se pudo guardar', 'err');
        toast('Guardado'); st.edOf = null; return vOfertas(c);
      }
      // tipos de cliente
      if (b.dataset.sguardar) {
        const r = await api('PUT', '/api/catalogo/segmentos', { segmentos: val(c, 'sLis').split('\n') });
        if (!r.ok) return toast(r.error || 'No se pudo guardar', 'err');
        toast('Guardado'); await cargarInfo(); return vSegmentos(c);
      }
    });
    async function cargarInfo() { const r = await api('GET', '/api/catalogo'); if (r.ok) st.info = r; }

    el.innerHTML = '<div class="vacio">Cargando…</div>';
    await cargar();
    return { destroy() { clearTimeout(timer); } };
  }
};
