// App de Revisiones (inspección visual de vehículos para Trend Cars y otros clientes flota).
// Aparte de la App Reyman pero con los mismos usuarios, sesión y OT. Rutas: #/ · #/nueva · #/i/<id>[/datos|puntos|fotos|fin] · #/clientes
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const main = $('main');
const st = { yo: null, lista: null, clientes: null, filtro: 'ots', q: '', ins: null, fotos: [], cliente: null, puede: {}, propuesto: null, tab: 'puntos', abiertas: new Set(), cola: {}, timer: null, guardando: false, crono: null };
const H = m => { m = Math.max(0, Math.round(m || 0)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const fecha = d => d ? new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const fechaHora = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const VER = { apto: 'Apto para la venta', reparar: 'Apto tras reparar', no: 'No recomendable' };
const EST = [['ok', '✓ Bien'], ['aviso', '! Vigilar'], ['mal', '✗ Reparar'], ['na', 'N/A']];
const PRI = { antes: 'Antes de vender', recomendable: 'Recomendable', vigilar: 'Vigilar' };

async function api(metodo, url, cuerpo, binario) {
  const h = binario ? { 'Content-Type': binario.type || 'image/jpeg' } : cuerpo ? { 'Content-Type': 'application/json' } : {};
  let r;
  try { r = await fetch(url, { method: metodo, credentials: 'same-origin', headers: h, body: binario || (cuerpo ? JSON.stringify(cuerpo) : undefined) }); }
  catch (e) { return { ok: false, error: 'Sin conexión', red: true }; }
  const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta no válida' }));
  if (r.status === 401 && j.salir) { pantallaLogin(); }
  return j;
}
function toast(t, err) {
  const d = document.createElement('div'); d.className = 'toast' + (err ? ' err' : ''); d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), err ? 4200 : 2600);
}
function estado(t) { const e = $('estado'); if (!t) { e.classList.add('hide'); return; } e.textContent = t; e.classList.remove('hide'); }
const plate = i => i.matricula ? '<span class="plate">' + esc(i.matricula) + '</span>' : i.bastidor ? '<span class="plate vin">…' + esc(i.bastidor.slice(-8)) + '</span>' : '<span class="plate vin">SIN MATR.</span>';
const veh = i => [i.marca, i.modelo].filter(Boolean).join(' ') || 'Vehículo';
function cabecera(t, sub, volver = '#/') {
  $('tit').innerHTML = esc(t) + '<small>' + esc(sub || '') + '</small>';
  $('bVolver').classList.toggle('hide', !volver); if (volver) $('bVolver').href = volver;
  $('crono').innerHTML = ''; pie('');
}
function pie(html) { $('pie').innerHTML = html; $('pie').classList.toggle('hide', !html); }

/* ---------- Entrar (mismo PIN que la App Reyman) ---------- */
async function pantallaLogin() {
  clearInterval(st.crono);
  cabecera('Revisiones', 'Talleres Reyman', null);
  const p = await api('GET', '/api/publico');
  const us = (p.usuarios || []).filter(u => !u.prueba || true);
  main.innerHTML = '<div class="login"><h1>¿Quién eres?</h1><p class="mut">Entra con tu PIN de la App Reyman.</p><div class="nombres">' +
    us.map((u, k) => '<button data-k="' + k + '">' + esc(u.nombre) + '</button>').join('') + '</div></div>';
  main.querySelectorAll('[data-k]').forEach(b => b.onclick = () => pin(us[Number(b.dataset.k)]));
}
function pin(u) {
  let v = '', primero = '', crear = !u.tienePin;
  const pinta = () => {
    main.innerHTML = '<div class="login"><h1>' + esc(u.nombre) + '</h1><p class="mut" id="lt">' + (crear ? (primero ? 'Repite el PIN' : 'Elige un PIN de 4 a 6 números') : 'Escribe tu PIN') + '</p>' +
      '<div class="pin">' + [0, 1, 2, 3, 4, 5].map(k => '<i class="' + (k < v.length ? 'on' : '') + (k > 3 && v.length <= k ? ' hide' : '') + '"></i>').join('') + '</div>' +
      '<div class="teclado">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0', 'OK'].map(t => '<button data-t="' + t + '">' + t + '</button>').join('') + '</div>' +
      '<div class="err" id="le"></div><p style="text-align:center"><button class="btn" id="otro">Otra persona</button></p></div>';
    main.querySelectorAll('[data-t]').forEach(b => b.onclick = () => tecla(b.dataset.t));
    $('otro').onclick = pantallaLogin;
  };
  const tecla = async t => {
    if (t === '←') { v = v.slice(0, -1); return pinta(); }
    if (t !== 'OK') { if (v.length < 6) v += t; pinta(); if (v.length < 6) return; }
    if (v.length < 4) return;
    if (crear && !primero) { primero = v; v = ''; return pinta(); }
    if (crear && primero !== v) { primero = ''; v = ''; pinta(); $('le').textContent = 'No coinciden. Empieza otra vez'; return; }
    const r = await api('POST', crear ? '/api/crear-pin' : '/api/entrar', { usuario: u.usuario, pin: v });
    if (r.ok) return arrancar();
    v = ''; primero = ''; if (r.crearPin) crear = true; pinta(); $('le').textContent = r.error || 'Error';
  };
  pinta();
}

async function arrancar() {
  const r = await api('GET', '/api/yo');
  if (!r || !r.ok) return pantallaLogin();
  if (r.mfa) {
    cabecera('Revisiones', r.yo.nombre, null);
    main.innerHTML = '<div class="card"><h3>Falta la verificación en dos pasos</h3><p class="mut">Ábrela en la App Reyman y vuelve aquí: la sesión es la misma.</p><a class="btn pri gr" href="/">Abrir la App Reyman</a></div>';
    return;
  }
  st.yo = r.yo;
  const pu = p => (r.yo.permisos || []).some(x => x === '*' || x === p || x === 'revisiones.*');
  st.yo.hacer = pu('revisiones.hacer'); st.yo.gestiona = pu('revisiones.gestionar');
  if (!st.yo.hacer && !st.yo.gestiona) {
    cabecera('Revisiones', r.yo.nombre, null);
    main.innerHTML = '<div class="vacio"><b>🔒</b>No tienes acceso a las revisiones. Pide en oficina que te lo den.</div>';
    return;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/revisiones/sw.js', { scope: '/revisiones/' }).catch(() => {});
  ruta();
}

/* ---------- Rutas ---------- */
window.addEventListener('hashchange', () => { if (st.yo) ruta(); });
async function ruta() {
  await vaciarCola();
  clearInterval(st.crono);
  const h = location.hash.replace(/^#\/?/, '').split('/');
  window.scrollTo(0, 0);
  if (h[0] === 'nueva') return pantallaNueva();
  if (h[0] === 'clientes' && st.yo.gestiona) return pantallaClientes();
  if (h[0] === 'i' && h[1]) return pantallaFicha(Number(h[1]), h[2]);
  return pantallaInicio();
}

/* ---------- Inicio ---------- */
async function pantallaInicio() {
  cabecera('Revisiones', 'Inspecciones de vehículos · ' + st.yo.nombre, null);
  pie(st.yo.hacer ? '<a class="btn pri gr" href="#/nueva">＋ Nueva inspección</a>' : '');
  // OT de GemiCar en 081 TREND CARS / INFORME que todavía no tienen inspección en la app
  const [r, ro] = await Promise.all([
    api('GET', '/api/revisiones?estado=' + (st.filtro === 'ots' ? 'curso' : st.filtro) + '&q=' + encodeURIComponent(st.q)),
    api('GET', '/api/revisiones/ots')
  ]);
  if (!r.ok) { main.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
  const b = st.q.toUpperCase().replace(/[\s-]/g, '');
  const ots = ((ro && ro.ots) || []).filter(o => o.sit === '27' && (!b || (o.mat + o.num + o.marca + o.modelo).toUpperCase().replace(/[\s-]/g, '').includes(b)));
  const c = r.cuenta || {};
  const chips = [['ots', 'Por inspeccionar', ((ro && ro.ots) || []).filter(o => o.sit === '27').length], ['curso', 'En curso', c.curso], ['terminada', 'Para enviar', c.terminada], ['enviada', 'Enviadas'], ['todas', 'Todas']];
  let lista;
  if (st.filtro === 'ots') {
    lista = ots.length ? '<p class="mut peq" style="margin:-4px 2px 8px">OT en 081 TREND CARS / INFORME. Toca una para empezar la inspección.</p><div class="lista">' + ots.map(o =>
      '<button class="ins" data-ot="' + esc(o.id) + '" style="width:100%;text-align:left">' + (o.mat ? '<span class="plate">' + esc(o.mat) + '</span>' : '') + '<span class="t"><b>' + esc([o.marca, o.modelo].filter(Boolean).join(' ') || 'Vehículo') + '</b>' +
      '<small class="mut">OT ' + esc(String(o.num).replace(/^1-A-/, '')) + (o.entrada ? ' · entró ' + fecha(o.entrada) : '') + '</small>' + (o.averia ? '<small class="mut">' + esc(o.averia) + '</small>' : '') + '</span>›</button>').join('') + '</div>'
      : '<div class="vacio"><b>✅</b>' + (st.q ? 'Nada con esa búsqueda.' : 'No hay coches en 081 TREND CARS / INFORME pendientes de inspeccionar.') + '</div>';
  } else lista = r.inspecciones.length ? '<div class="lista">' + r.inspecciones.map(filaIns).join('') + '</div>' : '<div class="vacio"><b>🔍</b>' + (st.q ? 'Nada con esa búsqueda.' : st.filtro === 'curso' ? 'No hay inspecciones en curso.' : 'No hay inspecciones aquí.') + '</div>';
  main.innerHTML = '<div class="chips">' + chips.map(([k, t, n]) => '<button class="chip' + (st.filtro === k ? ' on' : '') + '" data-f="' + k + '">' + t + (n ? ' · ' + n : '') + '</button>').join('') +
    (st.yo.gestiona ? '<a class="chip" href="#/clientes" style="text-decoration:none;color:inherit">⚙️ Clientes</a>' : '') + '</div>' +
    '<input id="buscar" placeholder="Buscar matrícula, bastidor, modelo u OT" value="' + esc(st.q) + '" autocomplete="off" style="margin:0 0 12px">' + lista;
  main.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { st.filtro = x.dataset.f; pantallaInicio(); });
  main.querySelectorAll('[data-ot]').forEach(x => x.onclick = async () => {
    if (!st.yo.hacer) return toast('No tienes permiso para hacer inspecciones', true);
    x.disabled = true;
    const res = await api('POST', '/api/revisiones', { ot: x.dataset.ot });
    if (!res.ok) { x.disabled = false; return toast(res.error || 'No se pudo crear', true); }
    location.hash = '#/i/' + res.inspeccion.id + '/datos';
  });
  let t; $('buscar').oninput = e => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; pantallaInicio().then(() => { const bb = $('buscar'); bb.focus(); bb.setSelectionRange(bb.value.length, bb.value.length); }); }, 400); };
}
function filaIns(i) {
  const rc = i.recuento;
  const plazo = i.plazo && i.estado !== 'enviada' ? (i.plazo.quedan <= 0 ? '<span class="tag urg">Fuera de plazo</span>' : i.plazo.quedan <= 12 ? '<span class="tag urg">Quedan ' + i.plazo.quedan + ' h</span>' : '') : '';
  const est = i.estado === 'borrador' ? '<span class="tag azul">' + rc.hechos + '/' + rc.total + '</span>' : i.estado === 'terminada' ? '<span class="tag gris">Para enviar</span>' : i.veredicto ? '<span class="tag ' + i.veredicto + '">' + VER[i.veredicto] + '</span>' : '';
  return '<a class="ins" href="#/i/' + i.id + '">' + plate(i) + '<span class="t"><b>' + esc(veh(i)) + '</b><small class="mut">' + esc(i.clienteNombre || 'Sin cliente') + ' · ' + (i.tipo === 'basica' ? 'básica' : 'completa') + ' · ' + fecha(i.creada) +
    (i.otNum ? ' · OT ' + esc(i.otNum) : '') + '</small><span class="sem"><i><span class="dot ok"></span>' + rc.ok + '</i><i><span class="dot aviso"></span>' + rc.aviso + '</i><i><span class="dot mal"></span>' + rc.mal + '</i>' +
    (i.fotos ? '<i>📷 ' + i.fotos + '</i>' : '') + '<i class="mut">⏱ ' + H(i.tiempo) + '</i></span>' + (est || plazo ? '<span class="tags">' + est + plazo + '</span>' : '') + '</span></a>';
}

/* ---------- Nueva inspección ---------- */
async function pantallaNueva() {
  cabecera('Nueva inspección', 'Elige el coche', '#/');
  if (!st.clientes) st.clientes = ((await api('GET', '/api/revisiones/clientes')).clientes || []);
  const activos = st.clientes.filter(c => c.activo);
  const d = { cliente: activos[0] ? activos[0].id : '', tipo: activos[0] ? (activos[0].tipoPorDefecto || activos[0].config && activos[0].config.tipoPorDefecto || 'completa') : 'completa', ot: '' };
  const pintar = async () => {
    const ots = (await api('GET', '/api/revisiones/ots?cliente=' + d.cliente)).ots || [];
    main.innerHTML = '<div class="card"><div class="campo"><label class="c">Cliente</label><select id="nCli">' + activos.map(c => '<option value="' + c.id + '"' + (String(c.id) === String(d.cliente) ? ' selected' : '') + '>' + esc(c.nombre) + '</option>').join('') + '<option value="">Sin cliente</option></select></div>' +
      '<label class="c">Tipo de inspección</label><div class="tipo"><button data-t="completa" class="' + (d.tipo === 'completa' ? 'on' : '') + '"><b>Completa</b><small>Todos los puntos y prueba en carretera</small></button>' +
      '<button data-t="basica" class="' + (d.tipo === 'basica' ? 'on' : '') + '"><b>Básica</b><small>Lo esencial, en el taller</small></button></div></div>' +
      (ots.length ? '<div class="card"><h3>OT abiertas para inspeccionar</h3><p class="mut peq" style="margin:-6px 0 10px">Situación 081 Trend Cars / informe y OT del cliente. Toca una para empezar.</p>' +
        ots.map(o => '<button class="ot" data-ot="' + esc(o.id) + '">' + (o.mat ? '<span class="plate">' + esc(o.mat) + '</span>' : '') + '<span class="t"><b>' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</b><small>OT ' + esc(o.num) + ' · ' + esc(o.averia || '') + '</small></span>›</button>').join('') + '</div>' : '') +
      '<div class="card"><h3>' + (ots.length ? 'O escribe los datos' : 'Datos del coche') + '</h3>' +
      '<div class="rejilla r1m"><div class="campo"><label class="c">Matrícula</label><input id="nMat" autocomplete="off" autocapitalize="characters" placeholder="1234ABC"></div>' +
      '<div class="campo"><label class="c">Kilómetros</label><input id="nKm" inputmode="numeric" placeholder="123456"></div></div>' +
      '<div class="campo"><label class="c">Bastidor (VIN) · si no tiene matrícula</label><input id="nVin" autocomplete="off" autocapitalize="characters" maxlength="17" placeholder="17 caracteres"><div class="cnt" id="nVinC"></div></div>' +
      '<div id="nInfo" class="mut peq"></div>' +
      '<div class="rejilla r1m"><div class="campo"><label class="c">Marca</label><input id="nMarca" autocapitalize="characters"></div><div class="campo"><label class="c">Modelo</label><input id="nModelo" autocapitalize="characters"></div></div>' +
      '<button class="btn pri gr" id="nCrear">Empezar inspección</button></div>';
    $('nCli').onchange = e => { d.cliente = e.target.value; const c = activos.find(x => String(x.id) === d.cliente); if (c) d.tipo = c.tipoPorDefecto || 'completa'; pintar(); };
    main.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { d.tipo = b.dataset.t; main.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b)); });
    main.querySelectorAll('[data-ot]').forEach(b => b.onclick = () => crear({ ot: b.dataset.ot }));
    const vin = $('nVin');
    vin.oninput = () => { vin.value = vin.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); const n = vin.value.length; $('nVinC').textContent = n ? n + '/17' : ''; $('nVinC').classList.toggle('malo', n > 0 && n !== 17); };
    let tb; $('nMat').oninput = e => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      clearTimeout(tb); tb = setTimeout(async () => {
        const r = await api('GET', '/api/revisiones/buscar?mat=' + encodeURIComponent(e.target.value));
        let info = '';
        if (r.ot) { info += '🔗 OT ' + esc(r.ot.num) + ' abierta en GemiCar: se enlazará. '; if (!$('nMarca').value) $('nMarca').value = r.ot.marca; if (!$('nModelo').value) $('nModelo').value = r.ot.modelo; d.ot = r.ot.id; } else d.ot = '';
        if (r.vehiculo && r.vehiculo.bastidor && !vin.value) { vin.value = r.vehiculo.bastidor; vin.oninput(); }
        if (r.vehiculo && r.vehiculo.km && !$('nKm').value) $('nKm').value = r.vehiculo.km;
        if (r.anterior) info += '⚠️ Ya tiene una inspección del ' + fecha(r.anterior.fecha) + ' (<a href="#/i/' + r.anterior.id + '">ver</a>).';
        $('nInfo').innerHTML = info ? '<p style="margin:0 0 10px">' + info + '</p>' : '';
      }, 500);
    };
    $('nCrear').onclick = () => crear({ matricula: $('nMat').value, bastidor: vin.value, km: $('nKm').value, marca: $('nMarca').value, modelo: $('nModelo').value, ot: d.ot || undefined });
  };
  const crear = async extra => {
    const r = await api('POST', '/api/revisiones', Object.assign({ cliente: d.cliente || null, tipo: d.tipo }, extra));
    if (!r.ok) return toast(r.error || 'No se pudo crear', true);
    location.hash = '#/i/' + r.inspeccion.id + '/datos';
  };
  await pintar();
}

/* ---------- Ficha de la inspección ---------- */
let LISTA = null;
async function lista() { if (!LISTA) LISTA = await api('GET', '/api/revisiones/lista'); return LISTA; }
const seccionesDe = tipo => (LISTA.secciones || []).map(s => Object.assign({}, s, { items: s.items.filter(i => tipo !== 'basica' || i.b) })).filter(s => s.items.length);

async function cargarFicha(id) {
  const r = await api('GET', '/api/revisiones/' + id);
  if (!r.ok) { main.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return false; }
  st.ins = r.inspeccion; st.fotos = r.fotos; st.cliente = r.cliente; st.puede = r.puede; st.propuesto = r.propuesto; st.enlace = r.enlace;
  return true;
}
async function pantallaFicha(id, tab) {
  await lista();
  if (!st.ins || st.ins.id !== id) { st.abiertas = new Set(); st.recsTocadas = false; }
  if (!(await cargarFicha(id))) return;
  st.tab = tab || (st.ins.estado === 'borrador' ? 'puntos' : 'fin');
  pintarFicha();
}
function pintarFicha() {
  const i = st.ins, rc = i.recuento;
  cabecera(i.matricula || (i.bastidor ? 'VIN …' + i.bastidor.slice(-8) : 'Inspección'), veh(i) + ' · ' + (i.clienteNombre || 'sin cliente'), '#/');
  pintarCrono();
  const ro = !st.puede.editar;
  const tabs = [['datos', 'Datos'], ['puntos', 'Puntos ' + rc.hechos + '/' + rc.total], ['fotos', 'Fotos' + (st.fotos.length ? ' ' + st.fotos.length : '')], ['fin', 'Conclusión']];
  main.innerHTML = '<div class="tabs">' + tabs.map(([k, t]) => '<button data-tab="' + k + '" class="' + (st.tab === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
    '<div class="prog" style="margin:-6px 0 12px"><i style="width:' + Math.round(rc.hechos / rc.total * 100) + '%"></i></div>' +
    (i.estado !== 'borrador' ? '<div class="card" style="padding:10px 14px">' + (i.estado === 'enviada' ? '📤 Enviada ' + fechaHora(i.enviada) + (i.enviadaPor ? ' por ' + esc(i.enviadaPor) : '') : '✅ Terminada ' + fechaHora(i.terminada) + ' · falta enviarla') + (ro ? ' · solo lectura' : '') + '</div>' : '') +
    '<div id="cuerpo"></div>';
  main.querySelectorAll('[data-tab]').forEach(b => b.onclick = async () => {
    history.replaceState(null, '', '#/i/' + i.id + '/' + b.dataset.tab); st.tab = b.dataset.tab;
    // la conclusión propuesta sale de los puntos marcados: se recarga la ficha con lo último guardado
    if (st.tab === 'fin') { await vaciarCola(); await cargarFicha(i.id); }
    pintarFicha(); window.scrollTo(0, 0);
  });
  ({ datos: tabDatos, puntos: tabPuntos, fotos: tabFotos, fin: tabFin })[st.tab]($('cuerpo'), ro);
}
function pintarCrono() {
  clearInterval(st.crono);
  const i = st.ins;
  if (i.estado !== 'borrador') { $('crono').innerHTML = '<span class="crono" style="padding-right:10px">⏱ ' + H(i.tiempo) + '</span>'; return; }
  const base = i.tiempo, desde = i.cronoDesde ? Date.now() : null;
  const pinta = () => { const m = base + (desde ? (Date.now() - desde) / 60000 : 0); $('crono').innerHTML = '<span class="crono" title="Tiempo real de la inspección">⏱ ' + H(m) + '<button id="bCrono" aria-label="' + (desde ? 'Pausar' : 'Seguir') + '">' + (desde ? '❚❚' : '▶') + '</button></span>'; $('bCrono').onclick = cambiarCrono; };
  pinta(); if (desde) st.crono = setInterval(pinta, 20000);
}
async function cambiarCrono() {
  const r = await api('PATCH', '/api/revisiones/' + st.ins.id, { crono: st.ins.cronoDesde ? 'parar' : 'iniciar' });
  if (r.ok) { Object.assign(st.ins, { tiempo: r.inspeccion.tiempo, cronoDesde: r.inspeccion.cronoDesde }); pintarCrono(); toast(st.ins.cronoDesde ? 'Cronómetro en marcha' : 'Cronómetro en pausa'); }
}

/* Guardado: los cambios se juntan y se mandan a los 700 ms */
function encolar(cambios) {
  for (const [k, v] of Object.entries(cambios)) {
    if (k === 'items') { st.cola.items = st.cola.items || {}; for (const [id, x] of Object.entries(v)) st.cola.items[id] = x === null ? null : Object.assign({}, st.cola.items[id] || {}, x); }
    else st.cola[k] = v;
  }
  estado('Guardando…');
  clearTimeout(st.timer); st.timer = setTimeout(vaciarCola, 700);
}
async function vaciarCola() {
  clearTimeout(st.timer);
  if (!Object.keys(st.cola).length || !st.ins) return true;
  if (st.guardando) { st.timer = setTimeout(vaciarCola, 400); return false; }
  const envio = st.cola; st.cola = {}; st.guardando = true;
  const r = await api('PATCH', '/api/revisiones/' + st.ins.id, envio);
  st.guardando = false;
  if (!r.ok) {
    // se vuelve a poner en la cola y se reintenta
    for (const [k, v] of Object.entries(envio)) if (st.cola[k] === undefined) st.cola[k] = v;
    estado(r.red ? 'Sin conexión · se guardará al volver' : '⚠️ ' + (r.error || 'No se ha guardado'));
    if (r.red) st.timer = setTimeout(vaciarCola, 5000); else toast(r.error || 'No se ha guardado', true);
    return false;
  }
  if (r.inspeccion) { const it = r.inspeccion.items; Object.assign(st.ins, r.inspeccion); if (it) st.ins.items = Object.assign(it, aplicarCola(it)); }
  estado('Guardado ✓'); setTimeout(() => { if (!Object.keys(st.cola).length) estado(''); }, 1200);
  actualizarCabecera();
  return true;
}
// lo que sigue en la cola manda sobre lo que devuelve el servidor
function aplicarCola(items) { const c = st.cola.items || {}; for (const [id, x] of Object.entries(c)) { if (x === null) delete items[id]; else items[id] = Object.assign({}, items[id] || {}, x); } return items; }
function actualizarCabecera() {
  const rc = recuentoLocal();
  const t = main.querySelector('[data-tab="puntos"]'); if (t) t.textContent = 'Puntos ' + rc.hechos + '/' + rc.total;
  const p = main.querySelector('.prog i'); if (p) p.style.width = Math.round(rc.hechos / rc.total * 100) + '%';
}
function recuentoLocal() {
  const r = { total: 0, hechos: 0, ok: 0, aviso: 0, mal: 0, na: 0 };
  for (const s of seccionesDe(st.ins.tipo)) for (const it of s.items) { r.total++; const e = (st.ins.items[it.id] || {}).e; if (e) { r.hechos++; r[e]++; } }
  return r;
}

/* --- Datos del vehículo --- */
async function tabDatos(el, ro) {
  const i = st.ins;
  if (!st.clientes) st.clientes = ((await api('GET', '/api/revisiones/clientes')).clientes || []);
  const ots = st.puede.editar ? ((await api('GET', '/api/revisiones/ots?cliente=' + (i.cliente || ''))).ots || []) : [];
  const campo = (k, t, extra = '') => '<div class="campo"><label class="c">' + t + '</label><input data-k="' + k + '" value="' + esc(i[k] == null ? '' : i[k]) + '" ' + extra + (ro ? ' disabled' : '') + '></div>';
  el.innerHTML = '<div class="card"><div class="rejilla r1m">' +
    '<div class="campo"><label class="c">Cliente</label><select data-k="cliente"' + (ro ? ' disabled' : '') + '>' + st.clientes.map(c => '<option value="' + c.id + '"' + (c.id === i.cliente ? ' selected' : '') + '>' + esc(c.nombre) + '</option>').join('') + '<option value=""' + (!i.cliente ? ' selected' : '') + '>Sin cliente</option></select></div>' +
    '<div class="campo"><label class="c">Tipo</label><select data-k="tipo"' + (ro || i.estado !== 'borrador' ? ' disabled' : '') + '><option value="completa"' + (i.tipo === 'completa' ? ' selected' : '') + '>Completa</option><option value="basica"' + (i.tipo === 'basica' ? ' selected' : '') + '>Básica</option></select></div>' +
    campo('matricula', 'Matrícula', 'autocapitalize="characters" autocomplete="off"') + campo('km', 'Kilómetros', 'inputmode="numeric"') + '</div>' +
    campo('bastidor', 'Bastidor (VIN)', 'autocapitalize="characters" maxlength="17" autocomplete="off"') +
    '<div class="rejilla r1m">' + campo('marca', 'Marca', 'autocapitalize="characters"') + campo('modelo', 'Modelo', 'autocapitalize="characters"') +
    campo('motor', 'Motor (código)', 'autocapitalize="characters"') + campo('combustible', 'Combustible') + campo('anio', 'Año', 'inputmode="numeric" maxlength="4"') + campo('color', 'Color') + '</div>' +
    '<div class="campo"><label class="c">OT de GemiCar</label><select data-k="ot"' + (ro ? ' disabled' : '') + '><option value="">Sin OT</option>' +
    (i.ot ? '<option value="' + esc(i.ot) + '" selected>OT ' + esc(i.otNum) + '</option>' : '') + ots.map(o => '<option value="' + esc(o.id) + '">OT ' + esc(o.num) + ' · ' + esc(o.mat) + ' ' + esc(o.modelo) + '</option>').join('') + '</select>' +
    '<p class="mut peq" style="margin:4px 0 0">Si está enlazada, al terminar y al enviar queda una nota en la OT de la App Reyman.</p></div></div>' +
    (st.ins.estado === 'borrador' ? '<button class="btn pri gr" id="aPuntos">Seguir con los puntos →</button>' : '');
  el.querySelectorAll('[data-k]').forEach(x => x.onchange = () => {
    const k = x.dataset.k; let v = x.value;
    if (k === 'matricula' || k === 'bastidor') v = x.value = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (k === 'bastidor' && v && v.length !== 17) return toast('El bastidor tiene que tener 17 caracteres', true);
    if (k === 'tipo' && !confirm('¿Cambiar a inspección ' + (v === 'basica' ? 'básica' : 'completa') + '? Los puntos ya marcados se conservan.')) { x.value = st.ins.tipo; return; }
    st.ins[k] = v; encolar({ [k]: v });
    if (k === 'tipo') vaciarCola().then(() => pintarFicha());
  });
  const ap = $('aPuntos'); if (ap) ap.onclick = () => main.querySelector('[data-tab="puntos"]').click();
}

/* --- Puntos de la lista --- */
function tabPuntos(el, ro) {
  const i = st.ins;
  const secs = seccionesDe(i.tipo);
  // abierta: la primera sección con puntos sin marcar
  if (!st.abiertas.size) { const s = secs.find(s => s.items.some(x => !(i.items[x.id] || {}).e)); if (s) st.abiertas.add(s.id); }
  el.innerHTML = secs.map(s => '<details class="sec" data-s="' + s.id + '"' + (st.abiertas.has(s.id) ? ' open' : '') + '><summary><span>' + s.ic + '</span><span>' + esc(s.t) + '</span><span class="n" id="sn-' + s.id + '"></span></summary>' +
    (ro ? '' : '<div class="todo"><button class="btn" data-todo="' + s.id + '">✓ Marcar como bien lo que falta</button></div>') +
    s.items.map(it => '<div class="it" id="it-' + it.id + '"></div>').join('') + '</details>').join('') +
    (i.estado === 'borrador' ? '<button class="btn pri gr" id="aFin">Ir a la conclusión →</button>' : '');
  secs.forEach(s => { s.items.forEach(it => pintarItem(it, ro)); resumenSec(s); });
  el.querySelectorAll('details.sec').forEach(d => d.addEventListener('toggle', () => { if (d.open) st.abiertas.add(d.dataset.s); else st.abiertas.delete(d.dataset.s); }));
  el.querySelectorAll('[data-todo]').forEach(b => b.onclick = () => {
    const s = secs.find(x => x.id === b.dataset.todo), cambios = {};
    for (const it of s.items) if (!(st.ins.items[it.id] || {}).e) { cambios[it.id] = { e: 'ok' }; st.ins.items[it.id] = Object.assign({}, st.ins.items[it.id] || {}, { e: 'ok' }); }
    if (!Object.keys(cambios).length) return toast('Ya está todo marcado');
    encolar({ items: cambios }); s.items.forEach(it => pintarItem(it, ro)); resumenSec(s);
    // se pasa a la siguiente sección sin terminar
    const sig = secs.slice(secs.indexOf(s) + 1).find(x => x.items.some(y => !(st.ins.items[y.id] || {}).e));
    main.querySelector('details[data-s="' + s.id + '"]').open = false;
    if (sig) { const d = main.querySelector('details[data-s="' + sig.id + '"]'); d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  const af = $('aFin'); if (af) af.onclick = () => main.querySelector('[data-tab="fin"]').click();
}
function resumenSec(s) {
  const n = { ok: 0, aviso: 0, mal: 0, hechos: 0 };
  for (const it of s.items) { const e = (st.ins.items[it.id] || {}).e; if (e) { n.hechos++; if (n[e] != null) n[e]++; } }
  const el = $('sn-' + s.id); if (!el) return;
  el.innerHTML = (n.mal ? '<span class="dot mal"></span>' + n.mal : '') + (n.aviso ? ' <span class="dot aviso"></span>' + n.aviso : '') + ' ' + (n.hechos === s.items.length ? '✅' : n.hechos + '/' + s.items.length);
}
function pintarItem(it, ro) {
  const box = $('it-' + it.id); if (!box) return;
  const x = st.ins.items[it.id] || {};
  const fotos = st.fotos.filter(f => f.item === it.id);
  const verNota = x.e === 'aviso' || x.e === 'mal' || x.n || box.dataset.nota;
  let med = '';
  if (it.m === 'mm4') { const v = x.v || {}; med = '<div class="mm4">' + [['dd', 'Del. dcha'], ['di', 'Del. izq'], ['td', 'Tras. dcha'], ['ti', 'Tras. izq']].map(([k, t]) => '<div><label>' + t + '</label><input data-mm="' + k + '" inputmode="decimal" placeholder="mm" value="' + esc(v[k] || '') + '"' + (ro ? ' disabled' : '') + '></div>').join('') + '</div>'; }
  else if (it.m) med = '<input data-v inputmode="' + (it.m === 'txt' ? 'text' : 'decimal') + '" placeholder="' + ({ km: 'Km del cuadro', num: 'Cuántas', pct: '% que queda', v: 'Voltios o resultado del test', txt: it.id === 'doc_obd' ? 'Códigos o «sin averías»' : 'Detalle' })[it.m] + '" value="' + esc(x.v == null ? '' : x.v) + '"' + (ro ? ' disabled' : '') + '>';
  box.innerHTML = '<div class="q">' + (it.s ? '<span class="s" title="Seguridad">SEG</span>' : '') + '<span>' + esc(it.t) + '</span></div>' +
    '<div class="est">' + EST.map(([e, t]) => '<button class="' + e + (x.e === e ? ' on' : '') + '" data-e="' + e + '"' + (ro ? ' disabled' : '') + '>' + t + '</button>').join('') + '</div>' +
    '<div class="extra">' + med + (ro ? '' : '<label class="foto-b" title="Foto">📷' + (fotos.length ? '<span class="n">' + fotos.length + '</span>' : '') + '<input type="file" accept="image/*" capture="environment" class="hide" data-foto></label>') + '</div>' +
    (verNota ? '<div class="extra"><textarea data-n rows="2" placeholder="Qué has visto (sale en el informe)"' + (ro ? ' disabled' : '') + '>' + esc(x.n || '') + '</textarea></div>' : ro ? '' : '<button class="nota-b" data-vnota>+ Añadir nota</button>') +
    (fotos.length ? '<div class="minis">' + fotos.map(f => '<img src="' + f.mini + '" data-ver="' + f.id + '" loading="lazy" alt="">').join('') + '</div>' : '');
  const sec = () => seccionesDe(st.ins.tipo).find(s => s.items.includes(it) || s.items.some(y => y.id === it.id));
  box.querySelectorAll('[data-e]').forEach(b => b.onclick = () => {
    const e = x.e === b.dataset.e ? '' : b.dataset.e;
    st.ins.items[it.id] = Object.assign({}, st.ins.items[it.id] || {}, { e }); if (!e) delete st.ins.items[it.id].e;
    encolar({ items: { [it.id]: { e } } }); pintarItem(it, ro); resumenSec(sec());
    if ((e === 'aviso' || e === 'mal') && !x.n) setTimeout(() => { const t = box.querySelector('[data-n]'); if (t) t.focus(); }, 50);
  });
  const vn = box.querySelector('[data-vnota]'); if (vn) vn.onclick = () => { box.dataset.nota = '1'; pintarItem(it, ro); box.querySelector('[data-n]').focus(); };
  const n = box.querySelector('[data-n]'); if (n) n.oninput = () => { st.ins.items[it.id] = Object.assign({}, st.ins.items[it.id] || {}, { n: n.value }); encolar({ items: { [it.id]: { n: n.value } } }); };
  const v = box.querySelector('[data-v]'); if (v) v.oninput = () => { st.ins.items[it.id] = Object.assign({}, st.ins.items[it.id] || {}, { v: v.value }); encolar({ items: { [it.id]: { v: v.value } } }); };
  box.querySelectorAll('[data-mm]').forEach(inp => inp.oninput = () => {
    const val = {}; box.querySelectorAll('[data-mm]').forEach(y => { if (y.value) val[y.dataset.mm] = y.value; });
    st.ins.items[it.id] = Object.assign({}, st.ins.items[it.id] || {}, { v: val }); encolar({ items: { [it.id]: { v: val } } });
  });
  // al salir del dibujo, se pinta el estado que propone el servidor
  box.querySelectorAll('[data-mm]').forEach(inp => inp.onblur = () => setTimeout(async () => { await vaciarCola(); if (!box.contains(document.activeElement)) { pintarItem(it, ro); resumenSec(sec()); } }, 50));
  const fi = box.querySelector('[data-foto]'); if (fi) fi.onchange = () => subirFotos(fi.files, it.id).then(() => { fi.value = ''; pintarItem(it, ro); });
  box.querySelectorAll('[data-ver]').forEach(im => im.onclick = () => visor(Number(im.dataset.ver)));
}

/* --- Fotos --- */
async function reducir(f) {
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    return b && b.size < f.size ? b : f;
  } catch (e) { return f; }
}
async function subirFotos(files, item) {
  const lista = [...(files || [])]; if (!lista.length) return;
  let k = 0;
  for (const f of lista) {
    estado('Subiendo foto ' + (++k) + ' de ' + lista.length + '…');
    const b = await reducir(f);
    const r = await api('POST', '/api/revisiones/' + st.ins.id + '/fotos?item=' + encodeURIComponent(item || ''), null, b.type ? b : new Blob([b], { type: 'image/jpeg' }));
    if (!r.ok) { estado(''); toast(r.error || 'No se pudo subir la foto', true); return; }
    st.fotos.push(r.foto);
  }
  estado('Foto guardada ✓'); setTimeout(() => estado(''), 1200);
  const t = main.querySelector('[data-tab="fotos"]'); if (t) t.textContent = 'Fotos ' + st.fotos.length;
}
function tabFotos(el, ro) {
  const nombre = id => { for (const s of LISTA.secciones) for (const it of s.items) if (it.id === id) return it.t; return 'General'; };
  el.innerHTML = (ro ? '' : '<div class="card"><label class="btn pri gr">📷 Hacer fotos generales<input type="file" accept="image/*" capture="environment" class="hide" id="fGen"></label>' +
    '<label class="btn gr" style="margin-top:8px">🖼️ Elegir de la galería<input type="file" accept="image/*" multiple class="hide" id="fGal"></label>' +
    '<p class="mut peq" style="margin:8px 0 0">Para la foto de un punto concreto usa el 📷 de ese punto: sale con su nota en el informe. Las fotos generales (frontal, trasera, laterales, cuadro) van al final.</p></div>') +
    (st.fotos.length ? '<div class="galeria">' + st.fotos.map(f => '<div class="f"><img src="' + f.mini + '" data-ver="' + f.id + '" loading="lazy" alt="">' + (f.informe ? '' : '<span class="x">fuera del informe</span>') + '<small>' + esc(f.nota || nombre(f.item)) + '</small></div>').join('') + '</div>' : '<div class="vacio"><b>📷</b>Todavía no hay fotos.</div>');
  const sub = inp => inp && (inp.onchange = () => subirFotos(inp.files, '').then(() => tabFotos(el, ro)));
  sub($('fGen')); sub($('fGal'));
  el.querySelectorAll('[data-ver]').forEach(im => im.onclick = () => visor(Number(im.dataset.ver), () => tabFotos(el, ro)));
}
function visor(id, alCerrar) {
  const f = st.fotos.find(x => x.id === id); if (!f) return;
  const ro = !st.puede.editar;
  const d = document.createElement('div'); d.className = 'visor';
  d.innerHTML = '<div class="fila"><button class="btn" id="vC" style="background:#fff2;color:#fff">✕ Cerrar</button><span style="flex:1"></span>' +
    (ro ? '' : '<label class="fila peq" style="gap:6px"><input type="checkbox" id="vI" style="width:auto"' + (f.informe ? ' checked' : '') + '> En el informe</label>') + '</div>' +
    '<img src="' + f.url + '" alt="">' +
    (ro ? (f.nota ? '<div style="color:#fff">' + esc(f.nota) + '</div>' : '') : '<div class="fila"><input id="vN" placeholder="Nota de la foto" value="' + esc(f.nota) + '"><button class="btn peligro" id="vB">🗑</button></div>');
  document.body.appendChild(d);
  const cerrar = () => { d.remove(); if (alCerrar) alCerrar(); else if (st.tab === 'puntos') pintarFicha(); };
  d.querySelector('#vC').onclick = cerrar;
  const vi = d.querySelector('#vI'); if (vi) vi.onchange = async () => { const r = await api('PATCH', '/api/revisiones/fotos/' + id, { informe: vi.checked }); if (r.ok) f.informe = vi.checked; else toast(r.error, true); };
  const vn = d.querySelector('#vN'); if (vn) vn.onchange = async () => { const r = await api('PATCH', '/api/revisiones/fotos/' + id, { nota: vn.value }); if (r.ok) f.nota = vn.value; else toast(r.error, true); };
  const vb = d.querySelector('#vB'); if (vb) vb.onclick = async () => {
    if (!confirm('¿Borrar esta foto?')) return;
    const r = await api('DELETE', '/api/revisiones/fotos/' + id);
    if (!r.ok) return toast(r.error, true);
    st.fotos = st.fotos.filter(x => x.id !== id); cerrar();
  };
}

/* --- Conclusión, terminar y enviar --- */
function tabFin(el, ro) {
  const i = st.ins, rc = recuentoLocal(), prop = st.propuesto || {};
  if (!i.recomendaciones.length && i.estado === 'borrador' && !st.recsTocadas) i.recomendaciones = (prop.recomendaciones || []).map(r => Object.assign({}, r));
  const faltan = rc.total - rc.hechos;
  el.innerHTML = '<div class="card"><h3>Resultado</h3><div class="fila" style="gap:14px;margin:0 0 12px;flex-wrap:wrap"><span class="sem" style="font-size:14px"><i><span class="dot ok"></span>' + rc.ok + ' bien</i><i><span class="dot aviso"></span>' + rc.aviso + ' vigilar</i><i><span class="dot mal"></span>' + rc.mal + ' reparar</i>' + (rc.na ? '<i><span class="dot"></span>' + rc.na + ' n/a</i>' : '') + '</span>' +
    (faltan ? '<span class="tag urg">Faltan ' + faltan + ' puntos</span>' : '<span class="tag apto">Todos los puntos revisados</span>') + '</div>' +
    '<div class="ver">' + Object.entries(VER).map(([k, t]) => '<button class="' + k + (i.veredicto === k ? ' on' : '') + '" data-ver="' + k + '"' + (ro ? ' disabled' : '') + '>' + (prop.veredicto === k && i.veredicto !== k ? '<span class="pr">propuesto</span>' : '') + t + '</button>').join('') + '</div>' +
    '<div class="campo" style="margin-top:12px"><label class="c">Resumen para el cliente</label><textarea id="fRes" rows="3" placeholder="Ej.: Buen estado general. Antes de venderlo hay que cambiar discos y pastillas delanteros."' + (ro ? ' disabled' : '') + '>' + esc(i.resumen) + '</textarea></div></div>' +
    '<div class="card"><div class="fila" style="justify-content:space-between;margin:0 0 10px"><h3 style="margin:0">Reparaciones recomendadas</h3>' + (ro ? '' : '<button class="btn" id="fGen" style="min-height:36px;padding:6px 10px">↻ Desde los puntos</button>') + '</div>' +
    '<div id="recs"></div>' + (ro ? '' : '<button class="btn gr" id="fAdd">＋ Añadir reparación</button>') +
    '<p class="mut peq" style="margin:8px 0 0">Horas e importe son opcionales: si los pones, salen en el informe como presupuesto orientativo sin IVA.</p></div>' +
    '<div id="acciones"></div>';
  pintarRecs(ro);
  el.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => { i.veredicto = i.veredicto === b.dataset.ver ? '' : b.dataset.ver; encolar({ veredicto: i.veredicto }); tabFin(el, ro); });
  $('fRes').oninput = e => { i.resumen = e.target.value; encolar({ resumen: i.resumen }); };
  const g = $('fGen'); if (g) g.onclick = async () => {
    await vaciarCola(); const r = await api('GET', '/api/revisiones/' + i.id); if (r.ok) st.propuesto = r.propuesto;
    if (i.recomendaciones.length && !confirm('¿Sustituir la lista por la que sale de los puntos en rojo y ámbar?')) return;
    i.recomendaciones = (st.propuesto.recomendaciones || []).map(x => Object.assign({}, x)); st.recsTocadas = true; encolar({ recomendaciones: i.recomendaciones }); pintarRecs(ro);
  };
  const a = $('fAdd'); if (a) a.onclick = () => { i.recomendaciones.push({ t: '', p: 'recomendable', h: '', imp: '' }); st.recsTocadas = true; pintarRecs(ro); const ts = $('recs').querySelectorAll('textarea'); ts[ts.length - 1].focus(); };
  pintarAcciones(ro);
}
function pintarRecs(ro) {
  const i = st.ins, box = $('recs');
  box.innerHTML = i.recomendaciones.length ? i.recomendaciones.map((r, k) => '<div class="rec" data-r="' + k + '"><textarea data-c="t" rows="2" placeholder="Qué hay que reparar"' + (ro ? ' disabled' : '') + '>' + esc(r.t) + '</textarea>' +
    '<div class="fila"><select data-c="p"' + (ro ? ' disabled' : '') + '>' + Object.entries(PRI).map(([v, t]) => '<option value="' + v + '"' + (r.p === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
    '<input class="h" data-c="h" inputmode="decimal" placeholder="Horas" value="' + esc(r.h || '') + '"' + (ro ? ' disabled' : '') + '><input class="imp" data-c="imp" inputmode="decimal" placeholder="€ sin IVA" value="' + esc(r.imp || '') + '"' + (ro ? ' disabled' : '') + '>' +
    (ro ? '' : '<button class="btn peligro" data-del style="min-height:40px;padding:6px 10px">✕</button>') + '</div></div>').join('') : '<p class="mut">Sin reparaciones.</p>';
  box.querySelectorAll('.rec').forEach(d => {
    const k = Number(d.dataset.r);
    d.querySelectorAll('[data-c]').forEach(x => x.oninput = x.onchange = () => { i.recomendaciones[k][x.dataset.c] = x.value; st.recsTocadas = true; encolar({ recomendaciones: i.recomendaciones }); });
    const del = d.querySelector('[data-del]'); if (del) del.onclick = () => { i.recomendaciones.splice(k, 1); st.recsTocadas = true; encolar({ recomendaciones: i.recomendaciones }); pintarRecs(ro); };
  });
}
function pintarAcciones() {
  const i = st.ins, box = $('acciones'), c = st.cliente || {};
  let h = '';
  if (i.estado === 'borrador') {
    h = '<button class="btn ok gr" id="aTerm">✅ Terminar inspección</button><p class="mut peq" style="text-align:center">Al terminar se para el cronómetro y oficina recibe el aviso para enviarlo.</p>';
  } else {
    h = '<div class="card"><h3>Informe</h3><a class="btn gr" href="/api/revisiones/' + i.id + '/pdf" target="_blank" rel="noopener">📄 Ver el PDF</a>';
    if (st.puede.gestionar) {
      h += '<h3 style="margin:16px 0 8px">' + (i.estado === 'enviada' ? 'Volver a enviar' : 'Enviar a ' + esc(c.nombre || 'el cliente')) + '</h3>' +
        '<div class="campo"><label class="c">Correo</label><div class="fila"><input id="eMail" value="' + esc(c.emails || '') + '" placeholder="correo@cliente.es"><button class="btn pri" id="eCorreo">✉️ Enviar</button></div></div>' +
        '<div class="campo"><label class="c">WhatsApp</label><div class="fila"><input id="eMovil" inputmode="tel" value="' + esc(c.movil || '') + '" placeholder="600 000 000"><button class="btn pri" id="eWa">💬 Abrir</button></div></div>' +
        '<button class="btn gr" id="eEnl">🔗 ' + (st.enlace ? 'Copiar enlace del informe' : 'Crear y copiar enlace') + '</button>' +
        (c.enlace ? '<p class="mut peq" style="margin:10px 0 0">Portal del cliente con todos sus informes: <a href="' + esc(c.enlace) + '" target="_blank" rel="noopener">abrir</a></p>' : '');
    }
    h += '</div>';
    if (st.puede.editar && (i.estado === 'terminada' || st.puede.gestionar)) h += '<button class="btn gr" id="aReab">↩︎ Reabrir para cambiar algo</button>';
    if (st.puede.gestionar) h += '<button class="btn peligro gr" id="aBorrar" style="margin-top:10px">🗑 Borrar inspección</button>';
  }
  box.innerHTML = h;
  const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
  on('aTerm', async () => {
    await vaciarCola();
    const rc = recuentoLocal();
    if (rc.hechos < rc.total && !confirm('Quedan ' + (rc.total - rc.hechos) + ' puntos sin marcar. Saldrán como «sin revisar». ¿Terminar igualmente?')) return;
    if (!st.ins.veredicto && !confirm('No has elegido resultado. Se pondrá «' + VER[st.propuesto.veredicto] + '». ¿Seguir?')) return;
    const r = await api('POST', '/api/revisiones/' + i.id + '/terminar');
    if (!r.ok) return toast(r.error, true);
    toast('Inspección terminada ✅'); st.recsTocadas = false; await cargarFicha(i.id); st.tab = 'fin'; pintarFicha();
  });
  const enviar = async (canal, extra) => {
    const r = await api('POST', '/api/revisiones/' + i.id + '/enviar', Object.assign({ canal }, extra));
    if (!r.ok) return toast(r.error || 'No se pudo enviar', true);
    if (r.whatsapp) window.open(r.whatsapp, '_blank');
    if (canal === 'enlace' && r.enlace) { try { await navigator.clipboard.writeText(r.enlace); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace', r.enlace); } }
    else toast(r.msg || 'Enviado');
    await cargarFicha(i.id); pintarFicha();
  };
  on('eCorreo', () => enviar('correo', { para: $('eMail').value }));
  on('eWa', () => enviar('whatsapp', { movil: $('eMovil').value }));
  on('eEnl', async () => { if (st.enlace) { try { await navigator.clipboard.writeText(st.enlace); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace', st.enlace); } } else enviar('enlace'); });
  on('aReab', async () => { if (!confirm('¿Reabrir la inspección?' + (i.estado === 'enviada' ? ' El cliente sigue viendo el informe anterior hasta que la vuelvas a enviar.' : ''))) return; const r = await api('POST', '/api/revisiones/' + i.id + '/reabrir'); if (!r.ok) return toast(r.error, true); await cargarFicha(i.id); st.tab = 'puntos'; pintarFicha(); });
  on('aBorrar', async () => { if (!confirm('¿Borrar esta inspección? No se puede deshacer desde la app.')) return; const r = await api('DELETE', '/api/revisiones/' + i.id); if (!r.ok) return toast(r.error, true); toast('Borrada'); location.hash = '#/'; });
}

/* ---------- Clientes (oficina y administración) ---------- */
async function pantallaClientes() {
  cabecera('Clientes de revisiones', 'Correos, WhatsApp y enlace web', '#/');
  const r = await api('GET', '/api/revisiones/clientes');
  st.clientes = r.clientes || [];
  main.innerHTML = st.clientes.map(c => formCliente(c)).join('') + '<details class="card"><summary style="font-weight:700;cursor:pointer">＋ Nuevo cliente</summary><div style="margin-top:12px">' + formCliente({}, true) + '</div></details>';
  main.querySelectorAll('form').forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f).entries()); d.activo = !!f.querySelector('[name=activo]') ? f.querySelector('[name=activo]').checked : true;
    const id = f.dataset.id;
    const res = await api(id ? 'PATCH' : 'POST', '/api/revisiones/clientes' + (id ? '/' + id : ''), d);
    if (!res.ok) return toast(res.error, true);
    toast('Guardado'); st.clientes = null; pantallaClientes();
  });
  main.querySelectorAll('[data-copiar]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copiar); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace', b.dataset.copiar); } });
  main.querySelectorAll('[data-nuevo]').forEach(b => b.onclick = async () => {
    if (!confirm('El enlace actual dejará de funcionar. ¿Crear uno nuevo?')) return;
    const res = await api('PATCH', '/api/revisiones/clientes/' + b.dataset.nuevo, { nuevoEnlace: true }); if (!res.ok) return toast(res.error, true); toast('Enlace nuevo creado'); pantallaClientes();
  });
}
function formCliente(c, nuevo) {
  const cfg = c.config || {};
  const form = '<form data-id="' + (c.id || '') + '"><div class="rejilla r1m"><div class="campo"><label class="c">Nombre</label><input name="nombre" value="' + esc(c.nombre || '') + '" required></div>' +
    '<div class="campo"><label class="c">Código GemiCar</label><input name="codigo" inputmode="numeric" value="' + esc(c.codigo || '') + '"></div></div>' +
    '<div class="campo"><label class="c">Correos (separados por comas)</label><input name="emails" value="' + esc(c.emails || '') + '" placeholder="compras@cliente.es, otro@cliente.es"></div>' +
    '<div class="rejilla r1m"><div class="campo"><label class="c">Móvil para WhatsApp</label><input name="movil" inputmode="tel" value="' + esc(c.movil || '') + '"></div>' +
    '<div class="campo"><label class="c">Plazo de entrega del informe (h)</label><input name="plazoHoras" inputmode="numeric" value="' + esc(cfg.plazoHoras || 48) + '"></div></div>' +
    '<div class="rejilla r1m"><div class="campo"><label class="c">Inspección por defecto</label><select name="tipoPorDefecto"><option value="completa"' + (cfg.tipoPorDefecto !== 'basica' ? ' selected' : '') + '>Completa</option><option value="basica"' + (cfg.tipoPorDefecto === 'basica' ? ' selected' : '') + '>Básica</option></select></div>' +
    (nuevo ? '' : '<div class="campo"><label class="c">&nbsp;</label><label class="fila" style="gap:8px;padding:10px 0"><input type="checkbox" name="activo" style="width:auto"' + (c.activo ? ' checked' : '') + '> Activo</label></div>') + '</div>' +
    '<button class="btn pri gr">' + (nuevo ? 'Crear cliente' : 'Guardar') + '</button></form>';
  if (nuevo) return form;
  return '<div class="card"><h3>' + esc(c.nombre) + (c.activo ? '' : ' <span class="tag gris">inactivo</span>') + '</h3>' + form +
    '<div class="fila" style="margin-top:10px;flex-wrap:wrap"><button class="btn" data-copiar="' + esc(c.enlace) + '">🔗 Copiar enlace del portal</button><a class="btn" href="' + esc(c.enlace) + '" target="_blank" rel="noopener">Ver</a><button class="btn peligro" data-nuevo="' + c.id + '">Enlace nuevo</button></div></div>';
}

window.addEventListener('beforeunload', e => { if (Object.keys(st.cola).length) { vaciarCola(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') vaciarCola(); });
// App instalada «Revisiones» (carcasa en reyman-diag/apps/revisiones-nativo): el botón de la App Reyman abre la app «Reyman» (reyman://);
// si no está instalada, a los 1,5 s abre la App Reyman aquí dentro
const esNativa = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
$('bReyman').onclick = e => {
  if (!esNativa()) return;
  e.preventDefault();
  let fuera = false;
  const vis = () => { if (document.hidden) fuera = true; };
  document.addEventListener('visibilitychange', vis);
  location.href = 'reyman://';
  setTimeout(() => { document.removeEventListener('visibilitychange', vis); if (!fuera && !document.hidden) location.href = '/'; }, 1500);
};
arrancar();
