// Crear una cita o una OT en la app (de momento marcadas PRUEBA: serie APP, nunca van a GemiCar).
// La cita es la OT en 01/02 (por confirmar) o 03 (con día y hora), igual que en GemiCar.
// hojaNuevaOT(ctx, { modo: 'cita' | 'ot', motivos, alCrear(id) })
import { elegirTrabajo } from './selector-trabajo.js';
import { hojaCliente, hojaVehiculo } from './fichas-edit.js';
const norm = s => String(s || '').toUpperCase().replace(/[\s-]/g, '');

// inicial (02/12/2026, atajo desde Avisos): { matricula, telefono, averia, motivo (texto a buscar en los motivos), situacion: '01' }
export function hojaNuevaOT(ctx, { modo = 'ot', motivos = [], alCrear, inicial = null } = {}) {
  const { api, toast, esc } = ctx;
  const SIT = ((ctx.taller || {}).taller || {}).situaciones || {};
  const sits = Object.entries(SIT).map(([id, v]) => ({ id: String(id), n: String(v[0] || ''), c: v[1] || '#999' })).sort((a, b) => a.n.localeCompare(b.n, 'es', { numeric: true }));
  const porCodigo = cod => (sits.find(s => s.n.startsWith(cod + ' ')) || {}).id || '';
  const st = { veh: null, cli: null, clientes: [], buscando: false, trabajos: [{ t: '', h: '' }] };
  const capa = document.createElement('div'); capa.className = 'pa-hoja nueva-ot';
  document.body.appendChild(capa);
  const cerrar = () => capa.remove();
  const val = id => { const x = capa.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };
  // 30/11/2026: en la cita no se pone sola en 03 CITA CONFIRMADA: la situación la elige quien la crea
  const sitDefecto = modo === 'cita' ? (inicial && inicial.situacion ? porCodigo(inicial.situacion) : '') : (porCodigo('05') || porCodigo('04'));

  function pintar() {
    const cita = modo === 'cita';
    const cli = st.cli
      ? '<div class="no-cli"><b>' + esc(st.cli.nombre) + '</b> ' + (st.cli.movil ? '<small>' + esc(st.cli.movil) + '</small>' : '') + ' <button class="bt sec mini" data-noedcli="1">✏️ Datos</button> <button class="bt sec mini" data-nocambiar="1">Cambiar</button></div>'
      : '<label>Buscar cliente <small>(nombre, móvil o NIF)</small><input id="noBuscaCli" autocomplete="off" placeholder="Escribe al menos 3 letras"></label>' +
        (st.clientes.length ? '<div class="no-lista">' + st.clientes.map((c, i) => '<button class="bt sec" data-nocli="' + i + '">' + esc(c.nombre) + (c.movil ? ' · ' + esc(c.movil) : '') + '</button>').join('') + '</div>' : '') +
        '<div class="no-fila"><label style="flex:2">…o cliente nuevo: nombre<input id="noNom"></label><label style="flex:1">Móvil<input id="noMov" inputmode="tel"></label></div>' +
        '<button class="bt sec mini" data-nonuevocli="1">➕ Cliente nuevo con todos sus datos (NIF, dirección, correo…)</button>';
    const reales = !!((ctx.taller || {}).taller || {}).otsReales;
    capa.innerHTML = '<div><h3>' + (cita ? '📅 Nueva cita' : '➕ Nueva OT') + (reales ? '' : ' <span class="et-prueba">PRUEBA</span>') + '</h3>' +
      (reales ? '<div class="fnota">Se crea en la app con el número siguiente de la serie A de GemiCar (Ajustes → Series y numeración). No está en GemiCar: el albarán entra en GemiCar sin OT y allí se factura.</div>'
        : '<div class="fnota">Se crea en la app con número APP-… y la marca PRUEBA. No va a GemiCar. La puedes anular cuando acabes.</div>') +
      '<div class="form">' +
      '<div class="no-fila"><label style="flex:1">Matrícula<input id="noMat" autocapitalize="characters" value="' + esc(st.mat || '') + '"></label>' +
      '<label style="flex:1">Marca<input id="noMarca" value="' + esc(st.veh ? st.veh.marca : st.marca || '') + '"' + (st.veh ? ' disabled' : '') + '></label>' +
      '<label style="flex:1">Modelo<input id="noModelo" value="' + esc(st.veh ? st.veh.modelo : st.modelo || '') + '"' + (st.veh ? ' disabled' : '') + '></label></div>' +
      (st.veh ? '<small style="color:var(--verde)">✓ Coche que ya tenemos en las fichas</small> <button class="bt sec mini" data-noedveh="1">✏️ Datos del coche</button>'
        : st.mat ? '<small style="color:var(--mut)">Coche nuevo: se da de alta con estos datos</small> <button class="bt sec mini" data-nonuevoveh="1">📋 Con todos sus datos (VIN, motor…)</button>' : '') +
      cli +
      '<label>Situación<select id="noSit">' + (cita ? '<option value=""' + (!(st.sit || sitDefecto) ? ' selected' : '') + '>— Elige la situación —</option>' : '') + sits.map(s => '<option value="' + esc(s.id) + '"' + (s.id === (st.sit || sitDefecto) ? ' selected' : '') + '>' + esc(s.n) + '</option>').join('') + '</select></label>' +
      (cita
        ? '<div class="no-fila"><label style="flex:1">Día<input type="date" id="noDia" value="' + esc(st.dia || '') + '"></label><label style="flex:1">Hora<input type="time" id="noHora" value="' + esc(st.hora || '08:30') + '"></label></div>' +
          '<small style="color:var(--mut)">En la agenda salen las OT en 01 y 02 (por confirmar) y en 03 (cita confirmada, con su día y hora).</small>' +
          '<label>Motivo<select id="noMot"><option value="">—</option>' + motivos.map(m => '<option value="' + esc(m.t) + '" data-h="' + m.h + '"' + (m.t === st.mot ? ' selected' : '') + '>' + esc(m.t) + (m.h ? ' (' + m.h + ' h)' : '') + '</option>').join('') + '</select></label>' +
          '<div class="no-fila"><label style="flex:1">Horas previstas<input id="noHoras" inputmode="decimal"></label><label style="flex:1">Tipo<select id="noTipo"><option value="deja">🔑 Deja el coche</option><option value="espera">⏳ Espera en el taller</option></select></label></div>' +
          '<label>Km<input id="noKm" inputmode="numeric" value="' + esc(st.km || '') + '"></label>' +
          '<label class="aj-si"><input type="checkbox" id="noSus"> 🚙 Necesita coche de sustitución</label>'
        : '<div class="no-fila"><label style="flex:1">Km<input id="noKm" inputmode="numeric" value="' + esc(st.km || '') + '"></label><label style="flex:2">Entrada<input type="datetime-local" id="noEnt" value="' + esc(st.ent || ahora()) + '"></label></div>') +
      '<label>Avería / lo que pide el cliente<textarea id="noAve" rows="' + (st.ave ? 4 : 2) + '">' + esc(st.ave || '') + '</textarea></label>' +
      '<div class="otf-tit">Trabajos <small>(para que los mecánicos fichen)</small></div>' +
      st.trabajos.map((w, i) => '<div class="no-fila">' + (w.trabajoId
        ? '<div style="flex:3;align-self:center"><b>🧰 ' + esc(w.t) + '</b>' + (w.mecNombre ? '<small style="display:block;color:var(--mut)">👤 ' + esc(w.mecNombre) + '</small>' : '') + '</div>'
        : '<input data-notr="' + i + '" value="' + esc(w.t) + '" placeholder="Trabajo (p. ej. CAMBIO DE ACEITE Y FILTRO)" style="flex:3">') +
        '<input data-noh="' + i + '" value="' + esc(w.h) + '" placeholder="Horas" inputmode="decimal" style="flex:1">' + (w.trabajoId ? '<button class="bt sec mini" data-noquitar="' + i + '">✕</button>' : '') + '</div>').join('') +
      '<div style="display:flex;gap:6px">' + (ctx.puede && ctx.puede('catalogo.ver') ? '<button class="bt pri mini" data-nocat="1">🧰 Trabajo del catálogo</button>' : '') + '<button class="bt sec mini" data-noaddtr="1">➕ Trabajo escrito a mano</button></div>' +
      '<button class="bt pri" data-nocrear="1" style="width:100%;margin-top:10px">' + (cita ? 'Crear la cita' : 'Crear la OT') + '</button>' +
      '<button class="bt sec" data-nocerrar="1" style="width:100%;margin-top:6px">Cancelar</button></div></div>';
  }
  function ahora() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  // guarda lo escrito antes de repintar
  function recoger() {
    st.mat = val('noMat'); st.marca = val('noMarca'); st.modelo = val('noModelo'); st.sit = val('noSit');
    st.dia = val('noDia'); st.hora = val('noHora'); st.ent = val('noEnt'); st.ave = val('noAve'); st.mot = val('noMot'); st.km = val('noKm');
    capa.querySelectorAll('[data-notr]').forEach(x => { st.trabajos[+x.dataset.notr].t = x.value; });
    capa.querySelectorAll('[data-noh]').forEach(x => { st.trabajos[+x.dataset.noh].h = x.value; });
  }
  async function buscarCoche() {
    recoger();
    const m = norm(st.mat); if (m.length < 4) return;
    const r = await api('GET', '/api/ots-app/buscar?mat=' + encodeURIComponent(m)).catch(() => null);
    st.veh = r && r.ok ? r.vehiculo : null;
    if (r && r.ok && r.cliente && !st.cli) st.cli = r.cliente;
    pintar();
  }
  let tBus = null;
  capa.addEventListener('input', e => {
    if (e.target.id === 'noBuscaCli') {
      clearTimeout(tBus); const q = e.target.value.trim();
      tBus = setTimeout(async () => {
        if (q.length < 3) return;
        const r = await api('GET', '/api/ots-app/buscar?cliente=' + encodeURIComponent(q)).catch(() => null);
        recoger(); st.clientes = r && r.ok ? r.clientes : []; pintar();
        const i = capa.querySelector('#noBuscaCli'); if (i) { i.value = q; i.focus(); }
      }, 350);
    }
  });
  capa.addEventListener('change', e => {
    if (e.target.id === 'noMat') buscarCoche();
    if (e.target.id === 'noMot') { const h = e.target.selectedOptions[0] && e.target.selectedOptions[0].dataset.h; const x = capa.querySelector('#noHoras'); if (x && h && !x.value) x.value = h; }
  });
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-nocerrar]')) return cerrar();
    const t = e.target.closest('[data-nocli],[data-nocambiar],[data-noaddtr],[data-nocrear],[data-nocat],[data-noquitar],[data-noedcli],[data-nonuevocli],[data-noedveh],[data-nonuevoveh]'); if (!t) return;
    // fichas completas de cliente y coche (alta o cambio de datos)
    const ponVeh = v => { st.veh = { id: v.id, matricula: v.matricula, marca: v.marca, modelo: v.modelo, km: v.km || null }; st.mat = v.matricula; st.marca = v.marca; st.modelo = v.modelo; if (v.titular) st.cli = v.titular; pintar(); };
    if (t.dataset.noedcli) { recoger(); return hojaCliente(ctx, { id: st.cli.id, alGuardar: c => { st.cli = c; pintar(); } }); }
    if (t.dataset.nonuevocli) { recoger(); return hojaCliente(ctx, { inicial: { nombre: val('noNom'), movil: val('noMov') }, alGuardar: c => { st.cli = c; st.clientes = []; pintar(); } }); }
    if (t.dataset.noedveh) { recoger(); return hojaVehiculo(ctx, { id: st.veh.id, alGuardar: ponVeh }); }
    if (t.dataset.nonuevoveh) { recoger(); return hojaVehiculo(ctx, { inicial: { matricula: st.mat, marca: st.marca, modelo: st.modelo, titular: st.cli }, alGuardar: ponVeh }); }
    if (t.dataset.nocat) {
      recoger();
      const r = await elegirTrabajo(ctx, { conMecanico: true, soloTrabajos: true, titulo: '🧰 Trabajo para ' + (modo === 'cita' ? 'la cita' : 'la OT') });
      if (!r) return;
      const mec = r.mecanicoId ? (await api('GET', '/api/catalogo').catch(() => ({ mecanicos: [] }))).mecanicos.find(m => m.id === r.mecanicoId) : null;
      const vacio = st.trabajos.findIndex(w => !w.trabajoId && !String(w.t || '').trim());
      const fila = { t: r.desc, h: String(Math.round((r.horas || 0) * 100) / 100).replace('.', ','), trabajoId: r.tipo === 'trabajo' ? r.trabajoId : null, mecanicoId: r.mecanicoId, mecNombre: mec ? mec.nombre : '' };
      if (vacio >= 0) st.trabajos[vacio] = fila; else st.trabajos.push(fila);
      return pintar();
    }
    if (t.dataset.noquitar) { recoger(); st.trabajos.splice(+t.dataset.noquitar, 1); if (!st.trabajos.length) st.trabajos.push({ t: '', h: '' }); return pintar(); }
    if (t.dataset.nocli) { recoger(); st.cli = st.clientes[+t.dataset.nocli]; st.clientes = []; return pintar(); }
    if (t.dataset.nocambiar) { recoger(); st.cli = null; return pintar(); }
    if (t.dataset.noaddtr) { recoger(); st.trabajos.push({ t: '', h: '' }); return pintar(); }
    if (t.dataset.nocrear) {
      recoger();
      const cita = modo === 'cita';
      if (!st.sit) return toast('Elige la situación');
      const entrada = cita ? (st.dia ? st.dia + 'T' + (st.hora || '08:00') : null) : (st.ent || null);
      const body = { matricula: st.mat, marca: st.marca, modelo: st.modelo, situacion: st.sit, entrada: entrada ? new Date(entrada).toISOString() : null,
        cliente: st.cli ? { id: st.cli.id } : { nombre: val('noNom'), movil: val('noMov') }, averia: val('noAve') || val('noMot'), km: val('noKm'),   // 03/12/2026: sin avería escrita, va el motivo
        motivo: val('noMot'), horas: modo !== 'cita' ? '' : val('noHoras') || String(st.trabajos.reduce((a, w) => a + (parseFloat(String(w.h || '').replace(',', '.')) || 0), 0) || ''), tipo: val('noTipo'), sustitucion: val('noSus'), trabajos: st.trabajos.filter(w => w.t.trim()) };
      t.disabled = true; t.textContent = 'Creando…';
      const r = await api('POST', '/api/ots-app', body).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { t.disabled = false; t.textContent = cita ? 'Crear la cita' : 'Crear la OT'; return toast(r.error || 'No se pudo crear'); }
      toast((cita ? 'Cita creada: ' : 'OT creada: ') + r.numero);
      cerrar(); if (alCrear) alCrear(r.id);
    }
  });
  pintar();
  // atajo desde un aviso: matrícula, cliente (por la matrícula o el móvil), motivo y lo que pidió
  if (inicial) (async () => {
    st.mat = inicial.matricula || ''; st.ave = inicial.averia || '';
    if (inicial.motivo) {
      const palabras = String(inicial.motivo).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z0-9]+/).filter(w => w.length > 3);
      const m = motivos.find(x => palabras.some(w => String(x.t).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(w)));
      if (m) st.mot = m.t;
    }
    pintar();
    if (st.mat) await buscarCoche();
    if (!st.cli && inicial.telefono) {
      const r = await api('GET', '/api/ots-app/buscar?cliente=' + encodeURIComponent(String(inicial.telefono).replace(/\D/g, '').slice(-9))).catch(() => null);
      if (r && r.ok && r.clientes.length === 1) st.cli = r.clientes[0]; else if (r && r.ok) st.clientes = r.clientes;
      pintar();
    }
    const h = capa.querySelector('#noHoras'), mo = capa.querySelector('#noMot');
    if (h && mo && mo.selectedOptions[0] && mo.selectedOptions[0].dataset.h && !h.value) h.value = mo.selectedOptions[0].dataset.h;
  })();
}
