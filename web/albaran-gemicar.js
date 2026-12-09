// «🧾 Pasar a GemiCar» (permiso gemicar.albaran): cliente, coche, km y líneas de la OT → albarán en GemiCar para facturarlo allí.
// La app no escribe en GemiCar: deja el albarán en cola y OFICINA2 lo crea en un par de minutos. El total se calcula igual
// que GemiCar (albaran-calculo.js, copia exacta de server/modules/taller/albaran-calculo.js); si no cuadra, OFICINA2 no escribe.
import { calcular, aEscala, DEC } from './albaran-calculo.js';
import { elegirTrabajo, fichaMaterial } from './selector-trabajo.js';
import { filaPlegable, resumenLinea, botonesAnadir, engancharPlegables } from './lineas-plegables.js';
import { botonesRecambios, engancharRecambios } from './buscar-recambios.js';

const fH = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const eur = t => t == null || t === '' ? '' : Number(t).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const coma = v => v == null ? '' : String(v).replace('.', ',');

// Línea de estado para el Resumen de la OT
export function lineaAlbaran(a, esc) {
  if (!a) return '';
  const cls = a.estado === 'hecho' ? 'ok' : ['pendiente', 'bloqueada'].includes(a.estado) ? 'pend' : 'mal';
  return '<div class="sitp ' + cls + '">🧾 ' + esc(a.texto) + (a.estado === 'pendiente' || a.estado === 'bloqueada' ? ' · pedido ' + fH(a.creado) : a.resultado ? ' · ' + fH(a.resultado) : '') + '</div>';
}

export function hojaAlbaran(ctx, o, alCambiar, { pre = null } = {}) {
  const { api, toast, esc } = ctx;
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
  capa.innerHTML = '<div><h3>🧾 Pasar a GemiCar · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">' + esc(o.mat || '') + ' · ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>' +
    '<div data-gacuerpo="1" style="margin-top:10px"><div class="vacio">Cargando…</div></div><button class="bt sec" data-gacerrar="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
  document.body.appendChild(capa);
  const el = capa.querySelector('[data-gacuerpo]');
  engancharRecambios(el, toast);
  let d = null, lineas = [], fuente = 'mano';
  const PL = { abierta: -1 };
  const nn = x => Number(String(x ?? '').replace(',', '.'));
  const impLocal = l => { const v = nn(l.unidades) * nn(l.precio) * (1 - (nn(l.dto) || 0) / 100); return Number.isFinite(v) && String(l.precio ?? '') !== '' ? Math.round(v * 100) / 100 : null; };
  const resL = (l, imp) => resumenLinea({ tipo: l.tipo === 'MO' ? 'mo' : 'mat', ref: l.codigo, desc: l.descripcion, cant: l.unidades, precio: l.precio, dto: l.dto, importe: imp, aviso: l.sinPvp ? 'sin PVP' : '' }, esc);
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-gacerrar]')) { if (tGuardar) guardarBorrador(false); capa.remove(); return; }
    if (e.target.closest('[data-gacoche]')) { const { hojaHistorialCoche } = await import('./historial-coche.js'); hojaHistorialCoche({ api, esc }, String(o.mat || '').replace(/[\s-]/g, '')); }
  });

  const val = n => (el.querySelector('[data-ga="' + n + '"]') || {}).value || '';
  // Borrador: lo que se cambia se guarda solo en este dispositivo hasta enviarlo a GemiCar (y con «💾 Guardar»)
  const CLAVE = 'galb:' + o.id, CAMPOS = ['nif', 'nombre', 'direccion', 'cp', 'poblacion', 'provincia', 'telefono', 'email', 'bastidor', 'marca', 'modelo', 'km', 'dto', 'obs'];
  // Borrador (24/11/2026): en este dispositivo y en el servidor, para seguir más adelante o desde otro móvil/ordenador
  const leerLocal = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch { return null; } };
  const leerBorrador = () => {
    const l = leerLocal(), sv = d && d.borrador ? { ...d.borrador.datos, en: d.borrador.actualizado, quien: d.borrador.quien } : null;
    if (l && sv) return new Date(l.en) >= new Date(sv.en) ? l : sv;
    return l || sv;
  };
  const urlBorr = () => '/api/taller/' + encodeURIComponent(o.id) + '/albaran/borrador';
  let tGuardar = null;
  function guardarBorrador(avisar) {
    clearTimeout(tGuardar);
    if (!d || d.viva) return false;
    const campos = {}; for (const k of CAMPOS) { const x = el.querySelector('[data-ga="' + k + '"]'); if (x) campos[k] = x.value; }
    const datos = { lineas, fuente, campos, en: new Date().toISOString() };
    try { localStorage.setItem(CLAVE, JSON.stringify(datos)); } catch {}
    api('PUT', urlBorr(), datos).then(r => { if (r && r.ok && d) d.borrador = { datos, actualizado: r.actualizado, quien: 'tú' }; else if (avisar) toast((r && r.error) || 'Guardado solo en este dispositivo', 'error'); })
      .catch(() => { if (avisar) toast('Sin conexión: guardado solo en este dispositivo', 'error'); });
    const n = el.querySelector('[data-gaborr]'); if (n) n.innerHTML = notaBorrador(leerBorrador());
    if (avisar) toast('💾 Guardado. Cuando esté bien, pulsa «Enviar a GemiCar».');
    return true;
  }
  const guardarLuego = () => { clearTimeout(tGuardar); tGuardar = setTimeout(() => guardarBorrador(false), 600); };
  const borrarBorrador = () => { clearTimeout(tGuardar); try { localStorage.removeItem(CLAVE); } catch {} if (d) d.borrador = null; api('DELETE', urlBorr()).catch(() => {}); };
  const notaBorrador = b => b ? '💾 Guardado para seguir más adelante · ' + fH(b.en) + (b.quien && b.quien !== 'tú' ? ' · ' + esc(b.quien) : '') + ' <button class="bt sec mini" data-gadescartar="1">↩️ Volver a empezar</button>' : '';
  const totales = () => {
    try {
      const ok = lineas.every(l => aEscala(l.unidades, DEC.unidades) != null && aEscala(l.precio, DEC.precio) != null && aEscala(l.dto || 0, DEC.dto) != null);
      if (!ok || !lineas.length) return null;
      return calcular(lineas, (val('dto') || '0').replace(',', '.'));
    } catch { return null; }
  };
  const pintarTotales = () => {
    const c = totales(), t = el.querySelector('[data-gatot]');
    if (!t) return;
    lineas.forEach((l, i) => { const b = el.querySelector('[data-linab="' + i + '"]'); if (b) b.innerHTML = resL(l, c ? c.lineas[i].base : impLocal(l)); });
    t.innerHTML = c ? '<div><span>Suma de líneas</span><b>' + eur(c.tbruto) + '</b></div>' + (Number(c.tdto) ? '<div><span>Dto. general</span><b>−' + eur(c.tdto) + '</b></div>' : '') +
      '<div><span>Base imponible</span><b>' + eur(c.base) + '</b></div><div><span>IVA 21 %</span><b>' + eur(c.iva) + '</b></div><div class="ga-total"><span>TOTAL</span><b>' + eur(c.total) + '</b></div>'
      : '<div class="ga-err">Revisa los números de las líneas (unidades hasta 3 decimales, precio hasta 4, descuento hasta 2).</div>';
  };
  const filaLinea = (l, i) => filaPlegable(i, PL.abierta === i, resL(l, null), '<div class="ga-lin' + (l.sinPvp ? ' aviso' : '') + '" data-gai="' + i + '">' +
    '<div class="ga-l1"><select data-gac="tipo"><option value="RE"' + (l.tipo !== 'MO' ? ' selected' : '') + '>Material</option><option value="MO"' + (l.tipo === 'MO' ? ' selected' : '') + '>M. obra</option></select>' +
    '<input data-gac="codigo" placeholder="Referencia" value="' + esc(l.codigo || '') + '">' + (l.tipo !== 'MO' && l.codigo ? '<button class="bt sec mini" data-gaficha="' + i + '" title="Ficha de la pieza">🔍</button>' : '') + '<button class="bt sec mini" data-gaquitar="' + i + '" title="Quitar línea">🗑️</button></div>' +
    '<input data-gac="descripcion" placeholder="Descripción" value="' + esc(l.descripcion || '') + '">' +
    (l.tipo !== 'MO' ? '<div>' + botonesRecambios({ matricula: o.mat, vin: d && d.vehiculo && d.vehiculo.bastidor, ref: l.codigo }, esc, { mini: true }) + '</div>' : '') +
    '<div class="ga-l3"><label>Uds<input data-gac="unidades" inputmode="decimal" value="' + esc(coma(l.unidades)) + '"></label><label>Precio €<input data-gac="precio" inputmode="decimal" value="' + esc(coma(l.precio)) + '"></label>' +
    '<label>Dto %<input data-gac="dto" inputmode="decimal" value="' + esc(coma(l.dto)) + '"></label></div>' +
    (l.sinPvp ? '<small class="ga-err">Sin PVP en el catálogo: pon el precio de venta.</small>' : '') + '</div>');
  const pintarLineas = () => { engancharPlegables(el, PL); el.querySelector('[data-galineas]').innerHTML = lineas.map(filaLinea).join('') || '<div class="vacio" style="padding:14px">Sin líneas: añádelas con los botones de arriba.</div>'; pintarTotales(); };

  async function cargar() {
    el.innerHTML = '<div class="vacio">Cargando…</div>';
    const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/albaran' + (pre ? '?pre=' + pre : '')).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
    d = r;
    const f0 = (r.fuentes || []).find(f => f.lineas.length);
    fuente = f0 ? f0.clave : 'mano';
    lineas = f0 ? f0.lineas.map(l => ({ ...l })) : [];
    const bo = r.viva ? null : leerBorrador();
    // desde «🧾 Pasar a albarán» del presupuesto: salen sus líneas, no lo guardado antes
    if (bo && Array.isArray(bo.lineas) && !(pre && f0 && f0.clave === 'presupuesto')) { lineas = bo.lineas; fuente = bo.fuente || 'mano'; }
    const cl = r.cliente, ve = r.vehiculo;
    const inp = (n, t, v, extra = '') => '<label class="ga-c">' + t + '<input data-ga="' + n + '" value="' + esc(v == null ? '' : String(v)) + '"' + extra + '></label>';
    const hist = (r.historial || []).filter(h => h.estado !== 'pendiente' && h.estado !== 'bloqueada');
    el.innerHTML =
      (r.viva ? '<div class="sitp ' + (r.viva.estado === 'bloqueada' ? 'mal' : 'pend') + '">' + esc(r.viva.texto) + ' · ' + eur(r.viva.total) + ' · ' + esc(r.viva.quien) + ' · ' + fH(r.viva.creado) +
        (r.viva.detalle ? '<br><small>' + esc(r.viva.detalle) + '</small>' : '') + ' <button class="bt sec mini" data-gaanular="' + r.viva.id + '">Anular</button></div>' : '') +
      (hist.length ? '<div class="ga-hist">' + hist.slice(0, 2).map(h => '<div class="sitp ' + (h.estado === 'hecho' ? 'ok' : h.estado === 'anulada' ? '' : 'mal') + '">' + esc(h.texto) + ' · ' + eur(h.total) + ' · ' + esc(h.quien) + ' · ' + fH(h.creado) +
        (h.detalle && h.estado !== 'hecho' ? '<br><small>' + esc(h.detalle) + '</small>' : '') +
        (h.estado === 'hecho' ? ' <a class="bt sec mini" href="/api/gemicar/albaranes/' + h.id + '/pdf" target="_blank" rel="noopener">👁 PDF</a> <button class="bt sec mini" data-imprimir="/api/gemicar/albaranes/' + h.id + '/pdf">🖨️ Imprimir</button>' : '') + '</div>').join('') + '</div>' : '') +
      (r.condiciones ? '<div class="ga-cond">🤝 Condiciones de <b>' + esc(r.condiciones.cliente) + '</b>: ' + esc(r.condiciones.texto) + '</div>' : '') +
      (r.yaEnGemicar ? '<div class="ga-alerta">⚠️ Esta OT ya tiene <b>' + r.yaEnGemicar + ' líneas de albarán hechas en GemiCar</b>. Si pasas otro albarán, se facturaría dos veces.</div>' : '') +
      (r.viva ? '' :
        '<details class="lin-cab"' + (cl.nif && cl.nombre ? '' : ' open') + '><summary>👤 ' + esc(cl.nombre || 'Cliente sin datos') + (cl.nif ? ' · ' + esc(cl.nif) : '') + '<small>🚗 ' + esc([ve.matricula, [ve.marca, ve.modelo].filter(Boolean).join(' '), r.km ? r.km + ' km' : ''].filter(Boolean).join(' · ')) + ' · pulsa para ver o cambiar</small></summary><div class="form">' +
        '<div class="otf-tit">Cliente' + (r.clienteApp ? '' : ' <small>(no está en la ficha de la app: rellénalo)</small>') + '</div><div class="ga-grid">' +
        inp('nif', 'NIF / DNI / CIF *', cl.nif, ' autocapitalize="characters"') + inp('nombre', 'Nombre *', cl.nombre) + inp('direccion', 'Dirección', cl.direccion) + inp('cp', 'CP', cl.cp, ' inputmode="numeric"') +
        inp('poblacion', 'Población', cl.poblacion) + inp('provincia', 'Provincia', cl.provincia) + inp('telefono', 'Teléfono', cl.telefono, ' inputmode="tel"') + inp('email', 'Correo', cl.email, ' inputmode="email"') + '</div>' +
        '<small style="color:var(--mut)">Manda el NIF: si ya existe en GemiCar se usa ese cliente; si no, se da de alta.</small>' +
        '<div class="otf-tit">Coche</div><div class="ga-grid">' + inp('matricula', 'Matrícula', ve.matricula, ' readonly') + inp('bastidor', 'Bastidor', ve.bastidor, ' autocapitalize="characters"') +
        inp('marca', 'Marca', ve.marca) + inp('modelo', 'Modelo', ve.modelo) +
        inp('km', 'Km' + (r.kmFuente ? ' <small>(' + esc(r.kmFuente) + ')</small>' : ''), r.km, ' inputmode="numeric"') + inp('dto', 'Dto. general %', '0', ' inputmode="decimal"') + '</div></div></details>' +
        botonesAnadir([{ attr: 'data-gamas="RE"', texto: '🔩 Material', clase: 'lin-mat' }, { attr: 'data-gamas="MO"', texto: '🔧 Mano de obra', clase: 'lin-mo' }, { attr: 'data-gacat="1"', texto: '🧰 Del catálogo', clase: 'sec' }]) +
        ((r.fuentes || []).length > 1 ? '<div class="ga-fuentes">' + r.fuentes.map(f => '<button class="bt ' + (f.clave === fuente ? 'pri' : 'sec') + ' mini" data-gafuente="' + esc(f.clave) + '">' + esc(f.nombre) + ' (' + f.lineas.length + ')</button>').join('') + '</div>'
          : (r.fuentes || []).length ? '<small style="color:var(--mut)">De: ' + esc(r.fuentes[0].nombre) + '</small>' : '<small style="color:var(--mut)">La OT no tiene presupuesto rápido, líneas ni compras en la app: añade las líneas a mano.</small>') +
        '<div data-galineas="1"></div>' +

        '<div class="ga-tot" data-gatot="1"></div>' +
        '<label class="ga-c" style="margin-top:4px">Observaciones del albarán<input data-ga="obs" maxlength="250"></label>' +
        '<div class="ga-borr" data-gaborr="1" style="font-size:11.5px;color:var(--mut);margin-top:4px">' + notaBorrador(bo) + '</div>' +
        '<div style="display:flex;gap:6px;margin-top:6px"><button class="bt sec" data-gaguardar="1" style="flex:1">💾 Guardar</button><button class="bt pri" data-gaenviar="1" style="flex:2">🧾 Enviar a GemiCar</button></div>' +
        '<small class="ga-ayuda">Se crea en GemiCar en un par de minutos; luego se factura allí. MO sin código: ' + esc(r.codigoMO) + '.</small>');
    if (!r.viva) {
      if (bo && bo.campos) for (const [k, v] of Object.entries(bo.campos)) { const x = el.querySelector('[data-ga="' + k + '"]'); if (x && !x.readOnly) x.value = v; }
      pintarLineas();
    }
  }

  el.addEventListener('input', e => {
    const c = e.target.closest('[data-gac]');
    if (c) { const i = Number(c.closest('[data-gai]').dataset.gai); lineas[i][c.dataset.gac] = c.dataset.gac === 'tipo' ? c.value : c.value.replace(',', '.'); if (c.dataset.gac === 'precio') delete lineas[i].sinPvp; fuente = 'mano'; pintarTotales(); guardarLuego(); return; }
    if (e.target.dataset.ga === 'dto') pintarTotales();
    if (e.target.dataset.ga) guardarLuego();
  });
  el.addEventListener('change', e => { const c = e.target.closest('select[data-gac]'); if (c) { const i = Number(c.closest('[data-gai]').dataset.gai); lineas[i].tipo = c.value; pintarTotales(); guardarLuego(); } });
  el.addEventListener('click', async e => {
    let t;
    if (e.target.closest('[data-gaguardar]')) return guardarBorrador(true);
    if (e.target.closest('[data-gadescartar]')) {
      if (!confirm('¿Quitar los cambios guardados y volver a las líneas de la OT?')) return;
      borrarBorrador(); return cargar();
    }
    if ((t = e.target.closest('[data-gaquitar]'))) { lineas.splice(Number(t.dataset.gaquitar), 1); fuente = 'mano'; PL.abierta = -1; guardarLuego(); return pintarLineas(); }
    if (e.target.closest('[data-gacat]')) {
      const r = await elegirTrabajo(ctx, { ot: o.id, titulo: '🧰 Añadir al albarán' });
      if (!r) return;
      // mano de obra con el código MO de su familia (si queda vacío, el servidor pone el general)
      for (const l of r.lineas) lineas.push({ tipo: l.tipo === 'mo' ? 'MO' : 'RE', codigo: l.tipo === 'mo' ? (l.codigo_mo || '') : (l.ref || ''), descripcion: l.desc, unidades: String(l.uds), precio: String(l.precio), dto: String(l.dto || 0), sinPvp: l.tipo !== 'mo' && !Number(l.precio) });
      fuente = 'mano'; PL.abierta = -1; guardarLuego(); return pintarLineas();
    }
    if ((t = e.target.closest('[data-gaficha]'))) { const l = lineas[Number(t.dataset.gaficha)]; return fichaMaterial(ctx, { codigo: l.codigo }); }
    if ((t = e.target.closest('[data-gamas]'))) { const mo = t.dataset.gamas === 'MO'; lineas.push({ tipo: mo ? 'MO' : 'RE', codigo: '', descripcion: mo ? 'MANO DE OBRA' : '', unidades: '1', precio: mo && d.precioHora ? String(d.precioHora) : '', dto: d.condiciones ? String((mo ? d.dtoMO : d.dtoMaterial) || 0) : '0' }); fuente = 'mano'; PL.abierta = lineas.length - 1; guardarLuego(); return pintarLineas(); }
    if ((t = e.target.closest('[data-gafuente]'))) {
      const f = d.fuentes.find(x => x.clave === t.dataset.gafuente); if (!f) return;
      fuente = f.clave; lineas = f.lineas.map(l => ({ ...l })); PL.abierta = -1; guardarLuego();
      el.querySelectorAll('[data-gafuente]').forEach(b => { b.className = 'bt ' + (b.dataset.gafuente === fuente ? 'pri' : 'sec') + ' mini'; });
      return pintarLineas();
    }
    if ((t = e.target.closest('[data-gaanular]'))) {
      if (!confirm('¿Anular el albarán pendiente? No se creará en GemiCar.')) return;
      t.disabled = true;
      const x = await api('POST', '/api/gemicar/albaranes/' + t.dataset.gaanular + '/anular').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!x.ok) { t.disabled = false; return toast(x.error || 'No se pudo anular', 'error'); }
      toast('Anulado'); await cargar(); if (alCambiar) alCambiar(); return;
    }
    if ((t = e.target.closest('[data-gaenviar]'))) {
      const c = totales();
      if (!c) return toast('Revisa las líneas', 'error');
      const cuerpo = {
        cliente: { nif: val('nif'), nombre: val('nombre'), direccion: val('direccion'), cp: val('cp'), poblacion: val('poblacion'), provincia: val('provincia'), telefono: val('telefono'), telefono2: d.cliente.telefono2, email: val('email') },
        vehiculo: { ...d.vehiculo, bastidor: val('bastidor'), marca: val('marca'), modelo: val('modelo') },
        km: val('km'), dtoGeneral: (val('dto') || '0').replace(',', '.'), observaciones: val('obs'), lineas: lineas.map(({ sinPvp, ...l }) => l), fuente, totalVisto: c.total
      };
      if (!confirm('¿Enviar a GemiCar el albarán de ' + eur(c.total) + ' (IVA incluido) a nombre de ' + (cuerpo.cliente.nombre || '—') + ' (' + (cuerpo.cliente.nif || 'sin NIF') + ')?')) return;
      t.disabled = true;
      let x;
      for (let i = 0; i < 4; i++) {
        x = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/albaran', cuerpo).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (x.ok || !x.confirmar || !confirm(x.error)) break;
        if (x.confirmar === 'otro') cuerpo.otro = true;
        if (x.confirmar === 'gemicar') cuerpo.confirmarGemicar = true;
        if (x.confirmar === 'factura') cuerpo.confirmarFactura = true;
      }
      if (!x.ok) { t.disabled = false; if (!x.confirmar) toast(x.error || 'No se pudo enviar', 'error'); return; }
      borrarBorrador(); toast(x.msg || 'Enviado'); await cargar(); if (alCambiar) alCambiar();
    }
  });
  cargar();
}
