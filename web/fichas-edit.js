// Fichas de cliente y de coche (24/11/2026): alta nueva o cambio de datos, desde la cita, la OT, el presupuesto libre
// y la ficha de la OT. Lo cambiado se queda en la app (GemiCar es solo lectura).
// hojaCliente(ctx, { id, inicial, alGuardar(cliente) })
// hojaVehiculo(ctx, { id, matricula, inicial, alGuardar(vehiculo) })   (con su titular: elegir, crear o cambiar datos)

const ESTILO_CAPA = 'pa-hoja nueva-ot';

function capaNueva() {
  const capa = document.createElement('div'); capa.className = ESTILO_CAPA;
  capa.style.zIndex = 1200;
  document.body.appendChild(capa);
  return capa;
}
const campo = (esc, id, t, v, extra = '') => '<label style="flex:1">' + t + '<input id="' + id + '" value="' + esc(v == null ? '' : v) + '"' + extra + '></label>';

export function hojaCliente(ctx, { id = null, inicial = {}, alGuardar } = {}) {
  const { api, toast, esc } = ctx;
  const capa = capaNueva();
  const cerrar = () => capa.remove();
  const val = k => { const x = capa.querySelector('#fc' + k); return x ? x.value.trim() : ''; };
  let c = { tipo: 'particular', ...inicial }, sig = '';
  function pintar() {
    const gc = c.origen === 'gemicar';
    capa.innerHTML = '<div><h3>' + (id ? '👤 Datos del cliente' + (c.codigo ? ' · nº ' + esc(c.codigo) : '') : '👤 Cliente nuevo') + '</h3>' +
      (gc ? '<div class="fnota">Cliente de GemiCar: lo que cambies se queda en la app (GemiCar no se toca). Si después lo cambian en GemiCar, manda GemiCar.</div>' : '') +
      '<div class="form">' +
      '<div class="no-fila">' + campo(esc, 'fccodigo', 'Nº de cliente', c.codigo, ' autocapitalize="characters" inputmode="numeric"' + (id ? '' : ' placeholder="' + esc(sig ? sig + ' (automático)' : 'automático') + '"')) + '</div>' +
      (id ? '<small style="color:var(--mut)">Si cambias el nº, la carpeta de OneDrive de los documentos nuevos irá con el nº nuevo (la antigua se queda como está).</small>' : '') +
      '<div class="no-fila"><label style="flex:1">Tipo<select id="fctipo"><option value="particular"' + (c.tipo !== 'empresa' ? ' selected' : '') + '>Particular</option><option value="empresa"' + (c.tipo === 'empresa' ? ' selected' : '') + '>Empresa</option></select></label>' +
      campo(esc, 'fcnif', 'NIF / CIF', c.nif, ' autocapitalize="characters"') + '</div>' +
      (c.nif_estado === 'revisar' ? '<small style="color:var(--rojo)">⚠️ La letra del NIF no cuadra: revísalo</small>' : '') +
      '<div class="no-fila">' + campo(esc, 'fcnombre', 'Nombre y apellidos / razón social *', c.nombre, ' autocapitalize="characters"') + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fcnombre_comercial', 'Nombre comercial', c.nombre_comercial) + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fcmovil', 'Móvil', c.movil, ' inputmode="tel"') + campo(esc, 'fctelefono', 'Teléfono fijo', c.telefono, ' inputmode="tel"') + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fcemail', 'Correo', c.email, ' inputmode="email"') + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fcdireccion', 'Dirección', c.direccion) + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fccp', 'C. P.', c.cp, ' inputmode="numeric" style="max-width:90px"') + campo(esc, 'fcpoblacion', 'Población', c.poblacion) + campo(esc, 'fcprovincia', 'Provincia', c.provincia) + '</div>' +
      '<label>Observaciones<textarea id="fcobservaciones" rows="2">' + esc(c.observaciones || '') + '</textarea></label>' +
      (id ? '<label class="chk" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="fcfinmes"' + (c.factura_fin_mes ? ' checked' : '') + '> Factura a fin de mes (flota)</label>' : '') +
      (id ? '<button class="bt sec" data-fccampos="1" style="width:100%;margin-top:10px">🧩 Más datos</button>' : '') +
      '<button class="bt pri" data-fcok="1" style="width:100%;margin-top:10px">' + (id ? 'Guardar cambios' : 'Dar de alta el cliente') + '</button>' +
      '<button class="bt sec" data-fcx="1" style="width:100%;margin-top:6px">Cancelar</button></div></div>';
  }
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-fcx]')) return cerrar();
    if (e.target.closest('[data-fccampos]')) { const { hojaCamposFicha } = await import('./campos-fichas.js'); return hojaCamposFicha(ctx, 'cliente', id, (c && c.nombre) || ''); }
    const b = e.target.closest('[data-fcok]'); if (!b) return;
    const body = { codigo: val('codigo'), tipo: val('tipo'), nif: val('nif'), nombre: val('nombre'), nombre_comercial: val('nombre_comercial'), movil: val('movil'), telefono: val('telefono'),
      email: val('email'), direccion: val('direccion'), cp: val('cp'), poblacion: val('poblacion'), provincia: val('provincia'), observaciones: val('observaciones') };
    const fm = capa.querySelector('#fcfinmes'); if (fm) body.factura_fin_mes = fm.checked;
    if (!body.nombre) return toast('Falta el nombre');
    b.disabled = true;
    const r = await api(id ? 'PUT' : 'POST', '/api/fichas/clientes' + (id ? '/' + id : ''), body).catch(() => ({ ok: false, error: 'Sin conexión' }));
    b.disabled = false;
    if (!r.ok && r.cliente && confirm((r.error || '') + '\n\n¿Usar ese cliente?')) { cerrar(); if (alGuardar) alGuardar(r.cliente); return; }
    if (!r.ok) return toast(r.error || 'No se pudo guardar');
    toast(id ? (r.cambios || (fm && fm.checked !== !!(c && c.factura_fin_mes)) ? 'Datos del cliente guardados' : 'Sin cambios') : 'Cliente dado de alta: nº ' + r.cliente.codigo);
    cerrar(); if (alGuardar) alGuardar(r.cliente);
  });
  if (id) {
    capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
    api('GET', '/api/fichas/clientes/' + id).then(r => { if (!r || !r.ok) { toast((r && r.error) || 'No se pudo abrir'); return cerrar(); } c = r.cliente; pintar(); }).catch(() => { toast('Sin conexión'); cerrar(); });
  } else { pintar(); api('GET', '/api/fichas/clientes/siguiente').then(r => { if (r && r.ok && capa.isConnected) { sig = r.codigo; const x = capa.querySelector('#fccodigo'); if (x && !x.value) x.placeholder = sig + ' (automático)'; } }).catch(() => {}); }
}

const COMB = [['', '—'], ['gasolina', 'Gasolina'], ['diesel', 'Diésel'], ['hibrido', 'Híbrido'], ['electrico', 'Eléctrico'], ['glp', 'GLP'], ['gnc', 'GNC'], ['hidrogeno', 'Hidrógeno']];

export function hojaVehiculo(ctx, { id = null, matricula = '', inicial = {}, alGuardar } = {}) {
  const { api, toast, esc } = ctx;
  const capa = capaNueva();
  const cerrar = () => capa.remove();
  const val = k => { const x = capa.querySelector('#fv' + k); return x ? x.value.trim() : ''; };
  let v = { matricula, ...inicial }, tit = inicial.titular || null, buscando = [], datos = {};
  const recoger = () => { for (const k of ['matricula', 'bastidor', 'marca', 'modelo', 'version', 'motor_codigo', 'combustible', 'fecha_matriculacion', 'km', 'color', 'llave', 'radio', 'neumaticos']) if (capa.querySelector('#fv' + k)) datos[k] = val(k); };
  function pintar() {
    const x = { ...v, ...datos };
    const gc = v.origen === 'gemicar';
    capa.innerHTML = '<div><h3>' + (id ? '🚗 Datos del coche' : '🚗 Coche nuevo') + '</h3>' +
      (gc ? '<div class="fnota">Coche de GemiCar: lo que cambies se queda en la app (GemiCar no se toca). Si después lo cambian en GemiCar, manda GemiCar.</div>' : '') +
      '<div class="form">' +
      '<div class="no-fila">' + campo(esc, 'fvmatricula', 'Matrícula *', x.matricula, ' autocapitalize="characters"') + campo(esc, 'fvbastidor', 'Bastidor (VIN)', x.bastidor, ' autocapitalize="characters" maxlength="17"') + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fvmarca', 'Marca', x.marca, ' autocapitalize="characters"') + campo(esc, 'fvmodelo', 'Modelo', x.modelo, ' autocapitalize="characters"') + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fvversion', 'Versión', x.version) + campo(esc, 'fvmotor_codigo', 'Motor (código)', x.motor_codigo, ' autocapitalize="characters"') + '</div>' +
      '<div class="no-fila"><label style="flex:1">Combustible<select id="fvcombustible">' + COMB.map(([k, t]) => '<option value="' + k + '"' + ((x.combustible || '') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
      '<label style="flex:1">1ª matriculación<input type="date" id="fvfecha_matriculacion" value="' + esc(x.fecha_matriculacion || '') + '"></label>' + campo(esc, 'fvkm', 'Km', x.km, ' inputmode="numeric"') + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fvcolor', 'Color', x.color) + campo(esc, 'fvneumaticos', 'Neumáticos', x.neumaticos) + '</div>' +
      '<div class="no-fila">' + campo(esc, 'fvllave', 'Código de llave', x.llave) + campo(esc, 'fvradio', 'Código de radio', x.radio) + '</div>' +
      '<div class="otf-tit" style="margin-top:8px">Titular</div>' +
      (tit
        ? '<div class="no-cli"><b>' + esc(tit.nombre) + '</b> ' + (tit.movil ? '<small>' + esc(tit.movil) + '</small>' : '') + ' <button class="bt sec mini" data-fvedcli="1">✏️ Datos</button> <button class="bt sec mini" data-fvcamb="1">Cambiar</button></div>'
        : '<label>Buscar cliente <small>(nombre, móvil o NIF)</small><input id="fvbuscli" autocomplete="off" placeholder="Escribe al menos 3 letras"></label>' +
          (buscando.length ? '<div class="no-lista">' + buscando.map((c, i) => '<button class="bt sec" data-fvcli="' + i + '">' + esc(c.nombre) + (c.movil ? ' · ' + esc(c.movil) : '') + '</button>').join('') + '</div>' : '') +
          '<button class="bt sec mini" data-fvnuevocli="1">➕ Cliente nuevo</button>') +
      (id && x.matricula ? '<button class="bt sec" data-fvhist="1" style="width:100%;margin-top:10px">🕘 Historial del coche</button>' : '') +
      (id ? '<button class="bt sec" data-fvcampos="1" style="width:100%;margin-top:6px">🧩 Más datos</button>' : '') +
      '<button class="bt pri" data-fvok="1" style="width:100%;margin-top:10px">' + (id ? 'Guardar cambios' : 'Dar de alta el coche') + '</button>' +
      '<button class="bt sec" data-fvx="1" style="width:100%;margin-top:6px">Cancelar</button></div></div>';
  }
  let tBus = null;
  capa.addEventListener('input', e => {
    if (e.target.id !== 'fvbuscli') return;
    clearTimeout(tBus); const q = e.target.value.trim();
    tBus = setTimeout(async () => {
      if (q.length < 3) return;
      const r = await api('GET', '/api/fichas/clientes?q=' + encodeURIComponent(q)).catch(() => null);
      recoger(); buscando = r && r.ok ? r.clientes : []; pintar();
      const i = capa.querySelector('#fvbuscli'); if (i) { i.value = q; i.focus(); }
    }, 350);
  });
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-fvx]')) return cerrar();
    let t;
    if (e.target.closest('[data-fvcampos]')) { recoger(); const { hojaCamposFicha } = await import('./campos-fichas.js'); return hojaCamposFicha(ctx, 'vehiculo', id, v.matricula || ''); }
    if (e.target.closest('[data-fvhist]')) { recoger(); const { hojaHistorialCoche } = await import('./historial-coche.js'); return hojaHistorialCoche({ api, esc }, v.matricula); }
    if ((t = e.target.closest('[data-fvcli]'))) { recoger(); tit = buscando[+t.dataset.fvcli]; buscando = []; return pintar(); }
    if (e.target.closest('[data-fvcamb]')) { recoger(); tit = null; return pintar(); }
    if (e.target.closest('[data-fvnuevocli]')) { recoger(); return hojaCliente(ctx, { alGuardar: c => { tit = c; pintar(); } }); }
    if (e.target.closest('[data-fvedcli]')) { recoger(); return hojaCliente(ctx, { id: tit.id, alGuardar: c => { tit = c; pintar(); } }); }
    if (!(t = e.target.closest('[data-fvok]'))) return;
    recoger();
    if (!datos.matricula) return toast('Falta la matrícula');
    const body = { ...datos, clienteId: tit ? tit.id : null };
    t.disabled = true;
    const r = await api(id ? 'PUT' : 'POST', '/api/fichas/vehiculos' + (id ? '/' + id : ''), body).catch(() => ({ ok: false, error: 'Sin conexión' }));
    t.disabled = false;
    if (!r.ok) return toast(r.error || 'No se pudo guardar');
    toast(id ? 'Datos del coche guardados' : 'Coche dado de alta');
    cerrar(); if (alGuardar) alGuardar(r.vehiculo);
  });
  const cargar = url => api('GET', url).then(r => {
    if (!r || !r.ok) { toast((r && r.error) || 'No se pudo abrir'); return cerrar(); }
    if (r.vehiculo) { v = r.vehiculo; id = v.id; tit = v.titular || null; }
    pintar();
  }).catch(() => { toast('Sin conexión'); cerrar(); });
  if (id) { capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>'; cargar('/api/fichas/vehiculos/' + id); }
  else if (matricula) { capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>'; cargar('/api/fichas/vehiculos?mat=' + encodeURIComponent(matricula)); }
  else pintar();
  return { titular: c => { tit = c; pintar(); } };
}
