// Vistas visuales de Taller: Tablero (columnas por estado), Por mecánico y Plano de plazas.
// Solo construyen HTML: los clics los recoge el módulo Taller (data-abrirot, data-empezar, data-tk…, data-plz…).

// Color de cada columna (por la clave del grupo de Ajustes); si no, el color de GemiCar de su primera situación
const COL = { hoy: '#0E7490', rep: '#1E7B3C', par: '#6B7280', pru: '#BE185D', aca: '#7E22CE', trend: '#0369A1', otras: '#8A919A' };
const ORDEN = ['hoy', 'rep', 'par', 'pru', 'trend', 'aca'];

const dia = s => String(s || '').slice(0, 10);
const diasDesde = s => { const t = Date.parse(String(s || '').replace(' ', 'T')); return t ? Math.max(0, Math.floor((Date.now() - t) / 864e5)) : null; };
const h1 = min => { const h = min / 60; return (h >= 10 ? Math.round(h) : Math.round(h * 10) / 10).toString().replace('.', ',') + ' h'; };
const hm = min => Math.floor(min / 60) + ':' + ('0' + Math.round(min % 60)).slice(-2);
export const iniciales = n => { const p = String(n || '').trim().split(/\s+/); return (p.length > 1 && p[1].length > 2 ? p[0][0] + p[1][0] : p[0].slice(0, 2)).toUpperCase(); };

// Ayudas comunes a las tres vistas
export function crearVistas(V) {
  const { esc } = V;
  const hoy = V.hoyStr();
  const colorGrupo = g => COL[g.k] || ((V.SIT[g.s[0]] || [])[1]) || '#8A919A';
  // Columnas: los grupos de Ajustes (Entran hoy primero) que este usuario puede ver
  const columnas = () => {
    const gs = V.grupos().slice().sort((a, b) => (ORDEN.indexOf(a.k) + 1 || 99) - (ORDEN.indexOf(b.k) + 1 || 99));
    return gs.map(g => ({ k: g.k, t: g.t, c: colorGrupo(g), g }));
  };
  const colDe = o => columnas().find(c => V.enGrupo(o, c.g)) || null;
  // Mecánicos: los que no son de oficina y quien tenga una situación «en reparación» propia (José, aunque sea dirección)
  const mecanicos = () => { const rep = (V.grupos().find(g => g.k === 'rep') || { s: [] }).s;
    return (V.d.mecanicos || []).filter(m => !m.agrupar || m.situaciones.some(s => rep.includes(String(s)))); };
  // Quién lleva el coche: el que lo está fichando, el planificado hoy o el de su situación (051 EN REP BRYHAN…)
  // 03/12/2026: con las situaciones nuevas manda el mecánico asignado a la OT; sin asignar, quien la ficha o la tiene planificada (nunca se deduce de la situación)
  const mecDe = o => {
    if (V.d.situacionesNuevas) {
      if (o.mecNombre) return o.mecNombre;
      if (o.fichaje && o.fichaje.de) return o.fichaje.de;
      const p = (o.plan || []).find(x => x.dia === hoy);
      return p ? p.quien : '';
    }
    if (o.fichaje && o.fichaje.de) return o.fichaje.de;
    const p = (o.plan || []).find(x => x.dia === hoy) || (o.plan || [])[0];
    if (p) return p.quien;
    const ms = mecanicos().filter(m => m.situaciones.includes(String(o.sit)));
    return ms.length === 1 ? ms[0].nombre : '';
  };
  const prevista = o => o.prevista || o.entrega || '';
  const tarde = o => { const p = dia(prevista(o)); return !!p && p < hoy && o.enTaller; };
  const entregaHoy = o => dia(prevista(o)) === hoy;
  const espRecambio = o => !!o.sitRec || /RECAMBIO/i.test((V.SIT[o.sit] || [''])[0]);
  const tiempos = o => { const prev = o.trabajos.reduce((a, t) => a + t.m, 0), hecho = o.trabajos.reduce((a, t) => a + (t.hecho || 0), 0);
    const pend = o.trabajos.filter(t => !t.terminado).reduce((a, t) => a + Math.max(0, t.m - (t.hecho || 0)), 0); return { prev, hecho, pend }; };
  const enTaller = () => V.d.ots.filter(o => o.enTaller && V.visible(o));
  const diasEnTaller = o => diasDesde(o.entrada);
  const diasTxt = n => n === null ? '' : n === 0 ? 'hoy' : n === 1 ? '1 día' : n + ' días';
  const avatar = (nombre, on, extra = '') => nombre
    ? '<span class="tk-avt' + (on ? ' on' : '') + extra + '" title="' + esc(nombre) + '">' + esc(iniciales(nombre)) + '</span>'
    : '<span class="tk-avt nadie" title="Sin asignar">—</span>';
  const etiqueta = (t, cls = '') => '<span class="tk-tag' + (cls ? ' ' + cls : '') + '">' + t + '</span>';

  // ---------- Tarjeta de un coche en el tablero ----------
  function tarjeta(o, col) {
    const ti = tiempos(o), mec = mecDe(o), run = !!o.fichaje, term = (o.notas || []).some(n => n.tipo === 'terminado');
    const yoMarcha = V.st.t && V.st.t.activo && V.st.t.activo.ot_id === o.id;
    const pct = ti.prev ? Math.min(100, Math.round(ti.hecho / ti.prev * 100)) : 0, pasa = ti.prev && ti.hecho > ti.prev;
    const tags = [];
    if (run) tags.push(etiqueta('● ' + esc(o.fichaje.de) + (o.fichaje.desde ? ' <b data-crono="' + esc(o.fichaje.desde) + '">' + V.crono(o.fichaje.desde) + '</b>' : ''), 'marcha'));
    if (col && col.g.s.length > 1) tags.push(etiqueta(esc(V.nombreSit((V.SIT[o.sit] || ['Sit. ' + o.sit])[0])), 'sit'));
    if (col && col.k === 'hoy' && o.entrada && String(o.entrada).slice(11, 16) > '00:00') tags.push(etiqueta('Cita ' + esc(String(o.entrada).slice(11, 16))));
    const p = prevista(o);
    if (p && col && col.k !== 'hoy') { const d = dia(p);
      if (d < hoy) tags.push(etiqueta('Entrega ' + V.fecha(p) + ' · pasada', 'tarde'));
      else if (d === hoy) tags.push(etiqueta('Entrega hoy' + (String(p).slice(11, 16) > '00:00' ? ' ' + String(p).slice(11, 16) : ''), 'hoy')); }
    if (espRecambio(o) && o.sitRec) tags.push(etiqueta('🔩 ' + esc(o.sitRec), 'rec'));
    if (term) tags.push(etiqueta('✅ Terminado', 'ok'));
    if (o.sust && !o.sust.devuelto) tags.push(etiqueta('🚗 Sustitución'));
    const sinRecoger = col && col.k === 'aca' ? diasDesde(o.sitDesde) : null;
    if (sinRecoger !== null && sinRecoger >= 2) tags.push(etiqueta(sinRecoger + ' días sin recoger', 'tarde'));
    const dT = o.enTaller ? diasEnTaller(o) : null;
    let h = '<article class="tk' + (run ? ' run' : '') + (tarde(o) ? ' late' : '') + '" style="--c:' + (col ? col.c : COL.otras) + '">' +
      '<div class="tk-main" data-abrirot="' + esc(o.id) + '">' +
      '<div class="tk-l1"><span class="plate sm">' + esc(o.mat || '—') + '</span><span class="tk-ot" title="OT ' + esc(o.num) + '">OT ' + esc(String(o.num || '').split('-').pop()) + '</span>' + (o.prueba ? '<span class="et-prueba">PRUEBA</span>' : '') + (V.sel ? V.sel(o) : '') + avatar(mec, run) + '</div>' +
      '<div class="tk-veh"><b>' + esc(o.marca || '') + '</b> ' + esc(o.modelo || '') + '</div>' +
      (o.averia ? '<div class="tk-txt">' + esc(o.averia) + '</div>' : '');
    if (ti.prev) h += '<div class="tk-bar' + (pasa ? ' pasa' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="tk-h"><span title="Fichado de lo previsto">⏱ ' + hm(ti.hecho) + ' / ' + hm(ti.prev) + ' h</span>' + (dT !== null ? '<span>' + (dT === 0 ? 'Entró hoy' : diasTxt(dT) + ' aquí') + '</span>' : '') + '</div>';
    else if (dT !== null) h += '<div class="tk-h"><span>' + (o.trabajos.length ? '' : 'Sin trabajos') + '</span><span>' + (dT === 0 ? 'Entró hoy' : diasTxt(dT) + ' aquí') + '</span></div>';
    if (tags.length) h += '<div class="tk-tags">' + tags.join('') + '</div>';
    h += '</div>';
    if (V.ficha && o.trabajos.length && (col && ['rep', 'pru'].includes(col.k) || yoMarcha))
      h += '<div class="tk-acc">' + (yoMarcha ? '<button class="bt parar" data-parar="1">⏸ Parar</button>' : '<button class="bt empezar" data-empezar="' + esc(o.id) + '">▶ Empezar</button>') + '</div>';
    return h + '</article>';
  }

  // ---------- Indicadores de arriba ----------
  function kpis(ids) {
    // Indicadores de arriba (30/11/2026): cuadrados pequeños, configurables (taller-kpis.js) y cada uno lleva a su pantalla (data-kpi)
    const enT = enTaller(), pl = V.d.plazas, cols = columnas();
    const out = [];
    const caja = (id, t, n, sub, extra = '', cls = '') => out.push('<button class="kq' + cls + '" data-kpi="' + id + '" title="' + esc(t) + '"><small>' + esc(t) + '</small><b>' + n + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + extra + '</button>');
    const term = o => (o.notas || []).some(x => x.tipo === 'terminado');
    for (const id of ids) {
      if (id === 'plazas') {
        const pct = pl ? Math.min(100, Math.round(enT.length / pl * 100)) : 0;
        caja(id, 'Plazas', enT.length + '<i>/' + pl + '</i>', enT.length > pl ? '<em class="rojo">' + (enT.length - pl) + ' de más</em>' : 'quedan ' + (pl - enT.length), '<div class="kq-bar"><i style="width:' + pct + '%' + (enT.length > pl ? ';background:var(--rojo)' : '') + '"></i></div>');
      } else if (id === 'entregas') {
        const hoyE = V.d.ots.filter(o => V.visible(o) && entregaHoy(o)), late = enT.filter(tarde);
        const listos = hoyE.filter(o => { const c = colDe(o); return c && c.k === 'aca'; }).length;
        caja(id, 'Entregas hoy', hoyE.length, late.length ? '<em class="rojo">' + late.length + ' pasada' + (late.length > 1 ? 's' : '') + '</em>' : listos + ' acabado' + (listos === 1 ? '' : 's'), '', late.length ? ' alerta' : '');
      } else if (id === 'pendiente') {
        let prev = 0, hecho = 0, pend = 0; for (const o of enT) { const x = tiempos(o); prev += x.prev; hecho += x.hecho; pend += x.pend; }
        caja(id, 'Trabajo pendiente', h1(pend), 'de ' + h1(prev), '<div class="kq-bar"><i style="width:' + (prev ? Math.min(100, Math.round(hecho / prev * 100)) : 0) + '%;background:var(--verde)"></i></div>');
      } else if (id === 'fichando') {
        const fich = [...new Set(V.d.ots.filter(o => o.fichaje && o.fichaje.de).map(o => o.fichaje.de))], mecs = mecanicos();
        caja(id, 'Fichando', fich.length + (mecs.length ? '<i>/' + mecs.length + '</i>' : ''), '', '<div class="kq-avs">' + (mecs.length ? mecs.map(m => avatar(m.nombre, fich.includes(m.nombre))).join('') : fich.map(n => avatar(n, true)).join('')) + '</div>');
      } else if (id === 'parados') {
        const gPar = cols.find(c => c.k === 'par'); if (!gPar) continue;
        const par = V.d.ots.filter(o => V.visible(o) && V.enGrupo(o, gPar.g)), d = par.map(o => diasDesde(o.sitDesde || o.entrada) || 0);
        caja(id, 'Parados', par.length, d.length ? 'media ' + String(Math.round(d.reduce((a, b) => a + b, 0) / d.length * 10) / 10).replace('.', ',') + ' días' : '');
      } else if (id === 'recambio') {
        caja(id, 'Esperan recambio', enT.filter(espRecambio).length, 'en el taller');
      } else if (id === 'sinmec') {
        const n = enT.filter(o => !mecDe(o)).length; caja(id, 'Sin mecánico', n, 'en el taller', '', n ? ' alerta' : '');
      } else if (id === 'terminados') {
        caja(id, 'Terminados', V.d.ots.filter(o => V.visible(o) && o.enTaller && term(o) && !o.hojaEntrega).length, 'sin entregar');
      } else if (id === 'entranhoy') {
        const g = V.grupos().find(x => x.hoy); caja(id, 'Entran hoy', g ? V.d.ots.filter(o => V.enGrupo(o, g)).length : 0, 'citas del día');
      } else if (id === 'porconf') {
        caja(id, 'Por confirmar', V.d.ots.filter(o => V.porConfirmar && V.porConfirmar(o) && !o.enTaller && V.visible(o)).length, 'citas');
      } else if (id === 'fuera') {
        caja(id, 'Fuera del taller', V.d.ots.filter(o => !o.enTaller && V.visible(o) && !(V.porConfirmar && V.porConfirmar(o))).length, 'OT abiertas');
      } else if (id === 'miscoches') {
        caja(id, 'Mis coches', V.misOts ? V.misOts().length : 0, 'asignados');
      } else if (id === 'mishoras') {
        if (!V.st.t) continue; caja(id, 'Mis horas hoy', hm(V.st.t.totalHoy || 0), 'fichadas');
      } else if (id === 'llamadas' || id === 'avisos') {
        const x = (V.st.kpiExtra || {})[id]; caja(id, id === 'llamadas' ? 'Llamadas' : 'Avisos', x == null ? '…' : x, id === 'llamadas' ? 'sin atender' : 'pendientes', '', x ? ' alerta' : '');
      }
    }
    return out.length ? '<div class="kq-fila">' + out.join('') + (V.kpiCfg ? '<button class="kq kq-cfg" data-kpicfg="1" title="Elegir y ordenar los indicadores" aria-label="Configurar indicadores">⚙</button>' : '') + '</div>' : '';
  }

  // ---------- Tablero ----------
  function tablero() {
    const cols = columnas(), f = V.st.tf;
    const pasa = o => V.busca(o) && (f === 'todos' || f === 'otras' || f === 'par' || (f === 'tarde' && (tarde(o) || entregaHoy(o))) ||
      (f === 'marcha' && !!o.fichaje) || (f === 'term' && (o.notas || []).some(x => x.tipo === 'terminado') && !o.hojaEntrega) || (f === 'rec' && espRecambio(o)) || (f === 'mios' && mecDe(o) === V.yoNombre) || (f === 'sinmec' && !mecDe(o)));
    const lista = cols.map(c => {
      let l = V.d.ots.filter(o => V.visible(o) && o.enTaller && V.enGrupo(o, c.g) && pasa(o));
      if (f === 'par' && c.k !== 'par') l = [];
      l.sort(c.k === 'hoy' ? (a, b) => String(a.entrada).localeCompare(String(b.entrada))
        : (a, b) => (!!b.fichaje - !!a.fichaje) || (tarde(b) - tarde(a)) || String(prevista(a) || '9').localeCompare(String(prevista(b) || '9')) || String(a.entrada).localeCompare(String(b.entrada)));
      return Object.assign({ l }, c);
    });
    // Columnas vacías que no son del recorrido normal (Trend Cars) no ocupan sitio
    // Solo coches que están en el taller: las columnas vacías no ocupan sitio salvo las del recorrido normal
    for (let i = lista.length - 1; i >= 0; i--) if (!lista[i].l.length && !['rep', 'par', 'pru', 'aca'].includes(lista[i].k)) lista.splice(i, 1);
    // en el taller pero en una situación sin columna: al final, para que ninguno se pierda
    const resto = V.d.ots.filter(o => V.visible(o) && o.enTaller && !colDe(o) && pasa(o));
    if (resto.length) lista.push({ k: 'otras', t: 'Otros en el taller', c: COL.otras, g: { s: [...new Set(resto.map(o => String(o.sit)))] }, l: resto });
    const dentro = o => V.visible(o) && o.enTaller;
    const n = k => k === 'todos' ? V.d.ots.filter(dentro).length
      : k === 'tarde' ? V.d.ots.filter(o => dentro(o) && (tarde(o) || entregaHoy(o))).length
      : k === 'marcha' ? V.d.ots.filter(o => dentro(o) && o.fichaje).length
      : k === 'rec' ? V.d.ots.filter(o => dentro(o) && espRecambio(o)).length
      : k === 'mios' ? V.d.ots.filter(o => dentro(o) && mecDe(o) === V.yoNombre).length
      : V.d.ots.filter(o => dentro(o) && !mecDe(o)).length;
    const chips = [['todos', 'Todos'], ['mios', 'Míos'], ['tarde', 'Entregas hoy y pasadas'], ['rec', 'Esperan recambio'], ['marcha', 'Fichando ahora'], ['sinmec', 'Sin mecánico']]
      .filter(([k]) => k !== 'mios' || V.yoNombre);
    let h = '';
    h += '<div class="chips tk-chips">' + chips.map(([k, t]) => '<button class="chip' + (f === k ? ' on' : '') + (k === 'tarde' ? ' rojo' : '') + '" data-tf="' + k + '">' + t + ' · ' + n(k) + '</button>').join('') + '</div>';
    // En el móvil se ve una columna cada vez: índice para saltar a cada una
    h += '<div class="tk-idx">' + lista.map(c => '<button data-tkcol="' + c.k + '" style="--c:' + c.c + '"><i></i>' + esc(c.t) + ' <b>' + c.l.length + '</b></button>').join('') + '</div>';
    // Cada columna, plegada por defecto: solo matrícula y OT; tocando el título se ven las tarjetas
    const abierta = k => !!(V.st.sitAbiertas || {})['col|' + k];
    h += '<div class="tk-cols">' + lista.map(c => '<section class="tk-col' + (abierta(c.k) ? ' abierto' : '') + '" id="tkcol-' + c.k + '" style="--c:' + c.c + '"><button class="tk-col-cab" data-sgk="col|' + c.k + '"><i></i><h3>' + (abierta(c.k) ? '▾ ' : '▸ ') + esc(c.t) + '</h3><b>' + c.l.length + '</b></button>' +
      (!c.l.length ? '<div class="tk-vacio">' + (V.st.q || f !== 'todos' ? 'Ningún coche coincide' : 'Ninguno ahora') + '</div>'
        : abierta(c.k) || !V.mini ? c.l.map(o => tarjeta(o, c.k === 'otras' ? null : c)).join('') : '<div class="mini-l">' + c.l.map(V.mini).join('') + '</div>') + '</section>').join('') + '</div>';
    return h;
  }

  // ---------- Por mecánico ----------
  function donut(partes, total, centro, sub) {
    const R = 15.9155, sum = partes.reduce((a, p) => a + p.n, 0) || 1; let acc = 0;
    const arcos = partes.filter(p => p.n).map(p => { const len = p.n / sum * 100; const c = '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="' + p.c + '" stroke-width="6" stroke-dasharray="' + len + ' ' + (100 - len) + '" stroke-dashoffset="' + (25 - acc) + '"></circle>'; acc += len; return c; }).join('');
    return '<svg class="tk-donut" viewBox="0 0 42 42" role="img" aria-label="' + esc(partes.map(p => p.t + ' ' + p.n).join(', ')) + '"><circle cx="21" cy="21" r="' + R + '" fill="none" stroke="var(--line)" stroke-width="6"></circle>' + arcos +
      '<text x="21" y="22" text-anchor="middle" font-size="9" font-weight="700" fill="currentColor">' + esc(String(centro)) + '</text><text x="21" y="28" text-anchor="middle" font-size="3" fill="currentColor" opacity=".7">' + esc(sub) + '</text></svg>';
  }
  function graficos() {
    const enT = enTaller(), cols = columnas();
    const partes = cols.filter(c => c.k !== 'hoy').map(c => ({ t: c.t, c: c.c, n: enT.filter(o => V.enGrupo(o, c.g)).length }));
    const sinCol = enT.filter(o => !colDe(o)).length; if (sinCol) partes.push({ t: 'Otras situaciones', c: COL.otras, n: sinCol });
    let h = '<section class="tk-panel"><h3>Dónde están los ' + enT.length + ' coches</h3><div class="tk-donut-w">' + donut(partes, enT.length, enT.length, 'de ' + V.d.plazas + ' plazas') +
      '<div class="tk-ley">' + partes.map(p => '<span><i style="background:' + p.c + '"></i>' + esc(p.t) + '<b>' + p.n + '</b></span>').join('') + '</div></div></section>';
    const B = [['Hoy', 0, 0], ['1–2 días', 1, 2], ['3–5 días', 3, 5], ['6–10 días', 6, 10], ['Más de 10', 11, 1e9]];
    const cuenta = B.map(([t, a, b]) => ({ t, n: enT.filter(o => { const d = diasEnTaller(o); return d !== null && d >= a && d <= b; }).length, rojo: a >= 6, amb: a === 3 }));
    const mx = Math.max(1, ...cuenta.map(x => x.n));
    const viejos = enT.map(o => ({ o, d: diasEnTaller(o) || 0 })).sort((a, b) => b.d - a.d).slice(0, 3).filter(x => x.d >= 6);
    h += '<section class="tk-panel"><h3>Cuánto llevan en el taller</h3>' + cuenta.map(x => '<div class="tk-hbar"><span>' + x.t + '</span><div><i style="width:' + Math.round(x.n / mx * 100) + '%;background:' + (x.rojo ? 'var(--rojo)' : x.amb ? 'var(--ambar)' : 'var(--acc)') + '"></i></div><b>' + x.n + '</b></div>').join('') +
      (viejos.length ? '<div class="tk-nota">' + viejos.map(x => '<button data-abrirot="' + esc(x.o.id) + '"><b>' + esc(x.o.mat) + '</b> ' + esc(x.o.marca + ' ' + x.o.modelo) + ' · ' + x.d + ' días · ' + esc(V.nombreSit((V.SIT[x.o.sit] || [''])[0])) + '</button>').join('') + '</div>' : '') + '</section>';
    // Entregas previstas de los próximos días laborables
    const dias = []; const dd = new Date(); while (dias.length < 6) { if (dd.getDay() !== 0 && dd.getDay() !== 6) dias.push(new Date(dd)); dd.setDate(dd.getDate() + 1); }
    const DS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    const ymd = d => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    const visibles = V.d.ots.filter(o => V.visible(o));
    const ent = dias.map((d, i) => ({ t: i === 0 ? 'Hoy' : DS[d.getDay()] + ' ' + d.getDate(), n: visibles.filter(o => dia(prevista(o)) === ymd(d) || (i === 0 && tarde(o))).length,
      c: visibles.filter(o => dia(o.entrada) === ymd(d) && !o.enTaller).length }));
    const mE = Math.max(1, ...ent.map(x => Math.max(x.n, x.c)));
    h += '<section class="tk-panel"><h3>Próximos días: citas y entregas</h3><div class="tk-vbars">' + ent.map(x => '<div><div class="b"><i style="height:' + Math.round(x.c / mE * 100) + '%;background:var(--acc)" title="' + x.c + ' citas"></i><i style="height:' + Math.round(x.n / mE * 100) + '%;background:#F59E0B" title="' + x.n + ' entregas"></i></div><small>' + x.t + '</small><small class="v">' + x.c + ' · ' + x.n + '</small></div>').join('') + '</div>' +
      '<div class="tk-ley fila"><span><i style="background:var(--acc)"></i>Citas (entran)</span><span><i style="background:#F59E0B"></i>Entregas previstas (hoy incluye las pasadas)</span></div></section>';
    return h;
  }
  function porMecanico() {
    const ti = V.st.ti, mecs = mecanicos();
    const nombres = [...new Set([...mecs.map(m => m.nombre), ...((ti && ti.personas) || []).map(p => p.nombre)])];
    const viernes = new Date().getDay() === 5, jornada = viernes ? 420 : 480;
    let h = '<div class="tk-mec-w"><div class="tk-mec-l">';
    if (!nombres.length) h += '<div class="vacio"><b>👷</b>No hay mecánicos con situaciones asignadas.<br>Se configuran en Ajustes → Usuarios.</div>';
    for (const n of nombres) {
      const m = mecs.find(x => x.nombre === n), p = ti && ti.personas.find(x => x.nombre === n);
      const act = p && p.activo, min = p ? p.minHoy : 0;
      const np = ti ? (ti.tramos || []).filter(t => t.quien === n && !t.anulado && t.ot_id === 'NP').reduce((a, t) => a + t.min, 0) : 0;
      const otMin = Math.max(0, min - np);
      const ultimo = ti ? (ti.tramos || []).filter(t => t.quien === n && !t.anulado && t.fin).map(t => t.fin).sort().pop() : null;
      const actOT = act && act.ot_id !== 'NP' ? V.d.ots.find(o => o.id === act.ot_id) : null;
      // Su cola: lo planificado (hoy y siguientes) y los coches de su situación, sin el que tiene en marcha
      const cola = [], vistos = new Set(act ? [act.ot_id] : []);
      const planes = V.d.ots.flatMap(o => (o.plan || []).filter(x => x.quien === n).map(x => ({ o, x }))).sort((a, b) => a.x.dia.localeCompare(b.x.dia));
      for (const { o, x } of planes) if (!vistos.has(o.id)) { vistos.add(o.id); cola.push({ o, cuando: x.dia === hoy ? 'HOY' : V.fecha(x.dia), t: hm(x.min) + ' h' }); }
      if (m) for (const o of V.d.ots.filter(o => m.situaciones.includes(String(o.sit)) && !vistos.has(o.id))) { vistos.add(o.id); cola.push({ o, cuando: 'SUYO', t: '' }); }
      h += '<section class="tk-mec"><div class="tk-mec-cab">' + avatar(n, !!act, ' big') + '<div class="nm"><b>' + esc(n) + '</b><small>' + (act ? 'Trabajando' : 'Sin fichar ahora') + '</small></div>' +
        '<div class="tk-mec-bar"><div class="t"><span>Hoy: fichado ' + hm(min) + ' de ' + hm(jornada) + '</span><b>' + Math.round(min / jornada * 100) + ' %</b></div><div class="b"><i style="width:' + Math.min(100, otMin / jornada * 100) + '%;background:var(--verde)"></i><i style="width:' + Math.min(100, np / jornada * 100) + '%;background:var(--ambar)"></i></div>' +
        '<div class="l"><span><i style="background:var(--verde)"></i>En OT ' + hm(otMin) + '</span><span><i style="background:var(--ambar)"></i>Sin OT ' + hm(np) + '</span></div></div></div>';
      h += '<div class="tk-mec-fila">';
      if (act) h += '<div class="tk-ahora on"' + (actOT ? ' data-abrirot="' + esc(actOT.id) + '"' : '') + '><small>AHORA</small><b>' + esc(act.ot_id === 'NP' ? '⏳ ' + (act.linea || 'Sin OT') : (act.mat || 'OT ' + act.ot_num) + (actOT ? ' · ' + actOT.marca + ' ' + actOT.modelo : '')) + '</b><span>' + esc(act.ot_id === 'NP' ? (act.nota || '') : act.linea || '') + '</span><em data-crono="' + esc(act.inicio) + '">' + V.crono(act.inicio) + '</em></div>';
      else h += '<div class="tk-ahora off"><small>AHORA</small><b>Sin fichar' + (ultimo ? ' desde ' + esc(new Date(ultimo).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })) : '') + '</b><span>' + (ti ? (min ? 'Lleva ' + hm(min) + ' h fichadas hoy' : 'Hoy no ha fichado trabajos') : '') + '</span></div>';
      h += cola.slice(0, 6).map(c => '<button class="tk-cola" data-abrirot="' + esc(c.o.id) + '"><small>' + esc(c.cuando) + (c.t ? ' · ' + c.t : '') + '</small><b>' + esc(c.o.mat || 'OT ' + c.o.num) + '</b><span>' + esc((c.o.marca + ' ' + c.o.modelo).trim()) + '</span></button>').join('') +
        (cola.length > 6 ? '<span class="tk-mas">+' + (cola.length - 6) + ' más</span>' : '') + (cola.length || act ? '' : '<span class="tk-mas">Nada asignado</span>');
      h += '</div></section>';
    }
    if (!ti) h += '<div class="tk-nota">Cargando los fichajes de hoy…</div>';
    h += '</div><div class="tk-mec-r">' + graficos() + '</div></div>';
    return h;
  }

  // ---------- Plano de plazas ----------
  function plano() {
    const enT = enTaller(), total = V.d.plazas, nE = Math.min(V.d.elevadores || 0, total);
    const porPlaza = {}; for (const o of enT) if (o.plaza && o.plaza <= total && !porPlaza[o.plaza]) porPlaza[o.plaza] = o;
    const sinPlaza = enT.filter(o => !o.plaza || o.plaza > total || porPlaza[o.plaza] !== o);
    const nombre = n => n <= nE ? 'Elevador ' + n : 'Plaza ' + (n - nE);
    const casilla = n => {
      const o = porPlaza[n];
      if (!o) return '<button class="pl-c libre" data-plzlibre="' + n + '"><small>' + nombre(n) + '</small><b>Libre</b><span>Toca para poner un coche</span></button>';
      const c = colDe(o) || { c: COL.otras }, mec = mecDe(o), d = diasEnTaller(o);
      return '<div class="pl-c' + (tarde(o) ? ' late' : '') + (o.fichaje ? ' run' : '') + '" style="--c:' + c.c + '"><div class="pl-m" data-abrirot="' + esc(o.id) + '"><small>' + nombre(n) + (d !== null ? '<em>' + diasTxt(d) + '</em>' : '') + '</small><b>' + esc(o.mat || '—') + '</b><span>' + esc((o.marca + ' ' + o.modelo).trim()) + '</span>' +
        '<span class="pl-e"><i></i>' + (o.fichaje ? esc(o.fichaje.de) + ' · <b data-crono="' + esc(o.fichaje.desde || '') + '">' + (o.fichaje.desde ? V.crono(o.fichaje.desde) : '') + '</b>' : esc(V.nombreSit((V.SIT[o.sit] || [''])[0])) + (mec ? ' · ' + esc(mec) : '')) + '</span></div>' +
        '<button class="pl-mov" data-plzmover="' + esc(o.id) + '" aria-label="Mover o quitar ' + esc(o.mat || '') + '" title="Mover o quitar">⇄</button></div>';
    };
    const rango = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };
    let h = '<div class="pl-cab"><div><b>' + enT.length + '</b> coches en el taller · <b>' + Object.keys(porPlaza).length + '</b> colocados · ' + (total - Object.keys(porPlaza).length) + ' plazas libres en el plano</div>' +
      (document.fullscreenEnabled ? '<button class="bt sec" data-plzfull="1">⛶ Pantalla completa (tele del taller)</button>' : '') + '</div>';
    h += '<div class="pl-ley">' + columnas().filter(c => c.k !== 'hoy').map(c => '<span><i style="background:' + c.c + '"></i>' + esc(c.t) + '</span>').join('') + '<span><i class="late"></i>Entrega pasada</span></div>';
    h += '<div class="pl-w"><div class="pl-l">';
    if (sinPlaza.length) h += '<div class="pl-sin"><div class="pl-tit">Sin plaza en el plano · ' + sinPlaza.length + ' <small>(toca uno para colocarlo)</small></div><div class="pl-sin-l">' +
      sinPlaza.map(o => { const c = colDe(o) || { c: COL.otras }; return '<button data-plzponer="' + esc(o.id) + '" style="--c:' + c.c + '"><i></i><b>' + esc(o.mat || 'OT ' + o.num) + '</b><span>' + esc(o.marca + ' ' + o.modelo) + '</span></button>'; }).join('') + '</div></div>';
    if (nE) h += '<div class="pl-tit">Elevadores</div><div class="pl-g">' + rango(1, nE).map(casilla).join('') + '</div>';
    if (total > nE) h += '<div class="pl-tit">Plazas</div><div class="pl-g">' + rango(nE + 1, total).map(casilla).join('') + '</div>';
    h += '</div><aside class="pl-r">';
    const gHoy = columnas().find(c => c.k === 'hoy');
    const llegan = gHoy ? V.d.ots.filter(o => V.visible(o) && V.enGrupo(o, gHoy.g)).sort((a, b) => String(a.entrada).localeCompare(String(b.entrada))) : [];
    h += '<section class="tk-panel"><h3>Entran hoy · ' + llegan.length + '</h3>' + (llegan.length ? llegan.map(o => '<button class="pl-li" data-abrirot="' + esc(o.id) + '"><b>' + esc(String(o.entrada || '').slice(11, 16) > '00:00' ? String(o.entrada).slice(11, 16) : '—') + '</b><span>' + esc(o.mat) + ' · ' + esc(o.marca + ' ' + o.modelo) + '</span></button>').join('') : '<div class="tk-nota">No hay citas para hoy.</div>') +
      (llegan.length ? '<div class="tk-nota' + (enT.length + llegan.length > total ? ' rojo' : '') + '">Con estas entradas: ' + (enT.length + llegan.length) + ' de ' + total + ' plazas' + (enT.length + llegan.length > total ? ' · no caben todos' : '') + '</div>' : '') + '</section>';
    const salen = V.d.ots.filter(o => V.visible(o) && o.enTaller && (entregaHoy(o) || tarde(o))).sort((a, b) => tarde(b) - tarde(a));
    h += '<section class="tk-panel"><h3>Salen hoy · ' + salen.length + '</h3>' + (salen.length ? salen.map(o => { const c = colDe(o) || { c: COL.otras }; return '<button class="pl-li" data-abrirot="' + esc(o.id) + '"><i style="background:' + (tarde(o) ? 'var(--rojo)' : c.c) + '"></i><span>' + esc(o.mat) + ' · ' + esc(o.marca + ' ' + o.modelo) + ' · ' + (tarde(o) ? 'iba el ' + V.fecha(prevista(o)) : esc(c.t || '')) + '</span></button>'; }).join('') : '<div class="tk-nota">Ninguna entrega prevista hoy.</div>') + '</section>';
    const sust = V.d.ots.filter(o => V.visible(o) && o.sust && !o.sust.devuelto);
    if (sust.length) h += '<section class="tk-panel"><h3>Coches de sustitución fuera · ' + sust.length + '</h3>' + sust.map(o => '<button class="pl-li" data-abrirot="' + esc(o.id) + '"><b>' + esc(o.sust.mat) + '</b><span>con ' + esc(o.mat) + (o.sust.prevista ? ' · vuelve ' + V.fecha(o.sust.prevista) : '') + '</span></button>').join('') + '</section>';
    return h + '</aside></div>';
  }

  // Hojas para colocar coches en el plano
  function hojaPlaza() {
    const p = V.st.plz; if (!p) return '';
    const enT = enTaller(), total = V.d.plazas, nE = Math.min(V.d.elevadores || 0, total);
    const nombre = n => n <= nE ? 'Elevador ' + n : 'Plaza ' + (n - nE);
    const ocup = {}; for (const o of enT) if (o.plaza) ocup[o.plaza] = o;
    let h = '<div class="hoja-fondo" data-cerrar="1"></div><div class="hoja">';
    if (p.tipo === 'libre') {
      const sin = enT.filter(o => !o.plaza), con = enT.filter(o => o.plaza);
      h += '<div class="hoja-tit"><b>' + nombre(p.n) + ': ¿qué coche está aquí?</b></div>' +
        (sin.length ? '<div class="hoja-sub">Sin plaza</div>' + sin.map(o => '<button class="op-linea" data-plzset="' + esc(o.id) + '|' + p.n + '"><span><b>' + esc(o.mat) + '</b> · ' + esc(o.marca + ' ' + o.modelo) + '</span><b>' + esc(V.nombreSit((V.SIT[o.sit] || [''])[0])) + '</b></button>').join('') : '') +
        (con.length ? '<div class="hoja-sub">Moverlo desde otra plaza</div>' + con.map(o => '<button class="op-linea" data-plzset="' + esc(o.id) + '|' + p.n + '"><span><b>' + esc(o.mat) + '</b> · ' + esc(o.marca + ' ' + o.modelo) + '</span><b>' + nombre(o.plaza) + '</b></button>').join('') : '') +
        (!enT.length ? '<div class="vacio">No hay coches en el taller.</div>' : '');
    } else {
      const o = V.d.ots.find(x => x.id === p.ot); if (!o) return '';
      const libres = []; for (let n = 1; n <= total; n++) if (!ocup[n] || ocup[n] === o) libres.push(n);
      h += '<div class="hoja-tit"><span class="plate">' + esc(o.mat || '—') + '</span><b>' + esc(o.marca + ' ' + o.modelo) + '</b></div><div class="hoja-sub">' + (o.plaza ? 'Ahora en ' + nombre(o.plaza) + '. ¿Adónde lo mueves?' : '¿Dónde está?') + '</div>' +
        '<div class="pl-elige">' + libres.map(n => '<button class="' + (o.plaza === n ? 'on' : '') + '" data-plzset="' + esc(o.id) + '|' + n + '">' + nombre(n) + '</button>').join('') + '</div>' +
        (o.plaza ? '<button class="bt sec" data-plzset="' + esc(o.id) + '|0" style="width:100%;margin-top:10px">Quitar del plano (ha salido o no sé dónde está)</button>' : '');
    }
    return h + '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
  }

  return { tablero, porMecanico, plano, hojaPlaza, mecDe, diasEnTaller, prevista, tarde, kpis };
}
