import { botonesDoc } from './imprimir.js';
// Ficha de la OT → 🚗 Recepción: km, combustible, llave, estado del coche, objetos, trabajos pedidos, presupuesto previo
// o renuncia, contacto preferido, coche de sustitución y firma del cliente en la tablet. Sale la hoja de recepción en PDF.
import { montarSituacion } from './situacion-ot.js';
import { botonWacom } from './firma-wacom.js';
import { svgCoche, zonasXY, zonaCercana, TIPOS } from './carroceria.js';
const COMB = ['Reserva', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'Lleno'];
const fH = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

export async function hojaRecepcion({ api, toast, esc, abrirFotos, situacion }, o, alGuardar) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja rcp-hoja';
  capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
  document.body.appendChild(capa);
  const base = '/api/taller/' + encodeURIComponent(o.id) + '/recepcion';
  const cerrar = () => capa.remove();
  const r = await api('GET', base).catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div><button class="bt sec" data-rc="1" style="width:100%">Cerrar</button></div>'; capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('[data-rc]')) cerrar(); }); return; }

  const pdfBtn = botonesDoc(base + '/pdf', '👁 Ver la orden de reparación firmada');
  function resumen() {
    const x = r.recepcion;
    return '<div><h3>🚗 Recepción · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">' + esc(o.mat || '') + ' · ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>' +
      '<div class="otf-estado" style="margin-top:10px"><div>✅ <b>Recepción hecha</b> · ' + esc(x.quien || '') + ' · ' + fH(x.creado) + '</div>' +
      '<div>' + (x.km != null ? Number(x.km).toLocaleString('de-DE') + ' km' : '') + (x.combustible != null ? ' · combustible ' + COMB[x.combustible] : '') + (x.llave ? ' · 🔑 ' + esc(x.llave) : '') + '</div>' +
      ((x.danos || []).length ? '<div>⚠️ Golpes o marcas: ' + ((x.danos_puntos || []).length ? x.danos_puntos.map((p, i) => (i + 1) + ' ' + esc(p.zona) + (p.nota ? ' (' + esc(p.nota) + ')' : '')).join(', ') : x.danos.map(esc).join(', ')) + '</div>' +
        '<div class="rcp-dib">' + svgCoche(x.carroceria || r.carroceria || 'turismo', (x.danos_puntos || []).length ? x.danos_puntos.map((p, i) => ({ x: p.x, y: p.y, n: i + 1 })) : x.danos.map((z, i) => { const q = zonasXY(x.carroceria || r.carroceria)[z] || [105, 54]; return { x: q[0], y: q[1], n: i + 1 }; }), '#005898', { clase: 'rcp-svg' }) + '</div>' : '') +
      '<div>' + ({ previo: '📄 Pide presupuesto previo', renuncia: '✍️ Renuncia al presupuesto', hasta_importe: '✍️ Autoriza hasta ' + (Number(x.importe_max_cent || 0) / 100).toLocaleString('de-DE') + ' €' }[x.presupuesto]) + (x.piezas_cliente === false ? ' · renuncia a las piezas' : ' · se le entregan las piezas') + '</div>' +
      (x.sustitucion ? '<div>🚗 Coche de sustitución ' + esc(x.sustitucion.matricula) + '</div>' : '') + '</div>' +
      (r.puede ? '<div class="io-env">' + pdfBtn + '</div>' : '') +
      (situacion && recien ? '<div class="rcp-sit" data-rsit="1"></div>' : '') +
      (r.puede ? '<button class="bt sec" data-rehacer="1" style="width:100%;margin-top:8px">↻ Repetir la recepción</button>' : '') +
      '<button class="bt sec" data-rc="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
  }
  const ahoraLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  function formulario() {
    const p = r.propuesta || {}, x = r.recepcion || {};
    const v = (k, d = '') => esc(x[k] != null && x[k] !== '' ? x[k] : (p[k] != null ? p[k] : d));
    return '<div class="rcp"><h3>🚗 Recepción del coche · OT ' + esc(o.num || p.ot_num || '') + '</h3><small style="color:var(--mut)">' + esc(o.mat || p.matricula || '') + ' · ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>' +
      // 03/12/2026: fecha y hora de entrada del coche: sale la de ahora y se puede cambiar (pasa a la OT)
      '<div class="rcp-g"><label>Entrada del coche<input id="rEnt" type="datetime-local" value="' + esc(ahoraLocal()) + '"></label><span></span></div>' +
      '<div class="rcp-g"><label>Km<input id="rKm" inputmode="numeric" value="' + v('km') + '"></label><label>Nº de llave<input id="rLl" value="' + v('llave') + '"></label></div>' +
      '<div class="rcp-g"><label>Entrega prevista<input id="rFp" type="date" value="' + esc(String(x.fecha_prevista || p.fecha_prevista || '').slice(0, 10)) + '"></label><label>NIF del cliente<input id="rNif" value="' + v('cliente_nif') + '"></label></div>' +
      '<label class="rcp-l">Domicilio del cliente<input id="rDom" value="' + v('cliente_domicilio') + '"></label>' +
      '<label class="rcp-l rcp-fila"><span>Combustible: <b id="rCbT">' + (x.combustible != null ? COMB[x.combustible] : '—') + '</b></span></label><div class="rcp-comb" id="rCb">' + COMB.map((c, i) => '<button type="button" data-cb="' + i + '" class="' + (x.combustible === i ? 'on' : '') + '">' + c + '</button>').join('') + '</div>' +
      '<label class="rcp-l">Trabajos que pide el cliente<textarea id="rTr" rows="3">' + v('trabajos') + '</textarea></label>' +
      '<label class="rcp-l rcp-fila"><span>Estado del coche: golpes, arañazos o marcas ya existentes</span><select id="rCar" class="rcp-car">' + Object.entries(r.tipos || TIPOS).map(([k, t]) => '<option value="' + k + '"' + (k === tipoC ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>' +
      '<div class="rcp-dib' + (r.danosModo === 'dibujo' ? ' toca' : '') + '" id="rDib">' + dibujo() + '</div>' +
      (r.danosModo === 'dibujo'
        ? '<small style="color:var(--mut);display:block;margin:2px 0 4px">Toca el dibujo donde está cada golpe o marca. Debajo puedes cambiar la zona y escribir qué es.</small><div id="rPts">' + listaPuntos() + '</div>'
        : '<div class="rcp-z">' + r.zonas.map(z => '<button type="button" data-z="' + esc(z) + '" class="' + (zonasOn.includes(z) ? 'on' : '') + '">' + esc(z) + '</button>').join('') + '</div>') +
      '<input id="rDn" placeholder="Detalle (opcional): rayón puerta trasera izquierda…" value="' + esc(x.danos_nota || '') + '">' +
      (abrirFotos ? '<button type="button" class="bt sec" data-rfotos="1" style="width:100%;margin-top:6px">📷 Hacer fotos del estado del coche</button>' : '') +
      (r.fotosMin ? '<small style="color:var(--mut);display:block;margin-top:4px">Hacen falta al menos ' + r.fotosMin + ' fotos antes de firmar.</small>' : '') +
      '<label class="rcp-l">Objetos de valor en el coche (opcional)<input id="rOb" value="' + esc(x.objetos || '') + '"></label>' +
      '<label class="rcp-l">Presupuesto</label><div class="rcp-op">' +
      [['previo', 'Quiere presupuesto antes de reparar'], ['hasta_importe', 'Autoriza sin presupuesto hasta…'], ['renuncia', 'Renuncia al presupuesto']].map(([k, t]) => '<label><input type="radio" name="rPr" value="' + k + '"' + ((x.presupuesto || (r.defectos || {}).presupuesto || 'previo') === k ? ' checked' : '') + '> ' + t + '</label>').join('') +
      '<input id="rIm" inputmode="decimal" placeholder="Importe máximo € (IVA incluido)" value="' + (x.importe_max_cent ? x.importe_max_cent / 100 : '') + '"></div>' +
      '<label class="rcp-ck"><input type="checkbox" id="rPz"' + (x.piezas_cliente === false ? ' checked' : '') + '> Renuncia a que se le entreguen las piezas sustituidas <small>(por ley se le entregan si no renuncia)</small></label>' +
      '<label class="rcp-ck"><input type="checkbox" id="rCons"' + (x.consentimiento_digital && x.consentimiento_digital.si ? ' checked' : '') + '> Acepta recibir presupuesto y factura en formato electrónico <small>(en el móvil o correo de «Avisarle por»)</small></label>' +
      '<label class="rcp-l">Avisarle por</label><div class="rcp-g"><select id="rCt">' + [['whatsapp', 'WhatsApp'], ['llamada', 'Llamada'], ['correo', 'Correo']].map(([k, t]) => '<option value="' + k + '"' + ((x.contacto || (r.defectos || {}).contacto || 'whatsapp') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select><input id="rCd" placeholder="Móvil o correo" value="' + v('contacto_dato') + '"></div>' +
      '<details class="rcp-sus"' + (x.sustitucion ? ' open' : '') + '><summary>🚗 Le dejamos coche de sustitución</summary><div class="rcp-g"><input id="rSm" placeholder="Matrícula" value="' + esc((x.sustitucion || {}).matricula || '') + '"><input id="rSk" inputmode="numeric" placeholder="Km de salida" value="' + esc((x.sustitucion || {}).km || '') + '"></div>' +
      '<select id="rSc"><option value="">Combustible del coche de sustitución…</option>' + COMB.map((c, i) => '<option value="' + i + '"' + ((x.sustitucion || {}).combustible === i ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></details>' +
      '<label class="rcp-l">Nombre de quien firma<input id="rFn" value="' + v('firmante') + '"></label>' +
      '<label class="rcp-l rcp-fila">Firma del cliente <button type="button" class="bt sec rcp-borrar" data-fborrar="rFirma">Borrar</button></label><canvas id="rFirma" class="rcp-firma"></canvas>' +
      '<div id="rRen" class="fnota" style="margin-top:4px;display:' + (x.presupuesto === 'renuncia' ? 'block' : 'none') + '">✍️ Renuncia al presupuesto: el cliente escribe a mano en el recuadro <b>«RENUNCIO AL PRESUPUESTO»</b> y firma debajo.</div>' +
      '<small style="color:var(--mut)">Al firmar, el cliente acepta las condiciones de la orden de reparación (resguardo de depósito, pruebas en carretera, presupuesto, estancia, garantía y protección de datos). <b>Si renuncia al presupuesto, que escriba «RENUNCIO AL PRESUPUESTO» y firme.</b></small>' +
      (r.sello ? '<small style="color:var(--mut);display:block;margin-top:6px">🖋 La hoja lleva el sello y la firma del taller.</small>' : '<label class="rcp-l rcp-fila">Firma de quien recibe el coche (taller) <button type="button" class="bt sec rcp-borrar" data-fborrar="rFirmaT">Borrar</button></label><canvas id="rFirmaT" class="rcp-firma corta"></canvas>') +
      (r.recepcion ? '<input id="rMot" placeholder="Motivo de repetir la recepción" style="margin-top:8px">' : '') +
      '<button class="bt pri" data-rguardar="1" style="width:100%;margin-top:10px">✍️ Guardar recepción firmada</button>' +
      '<button class="bt sec" data-rc="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
  }

  let comb = r.recepcion ? r.recepcion.combustible : null;
  // Daños: tipo de coche del dibujo, zonas elegidas (modo lista) o puntos tocados (modo dibujo)
  let tipoC = r.carroceria || 'turismo';
  let zonasOn = r.recepcion && Array.isArray(r.recepcion.danos) ? r.recepcion.danos.slice() : [];
  let puntos = r.recepcion && Array.isArray(r.recepcion.danos_puntos) ? r.recepcion.danos_puntos.map(x => Object.assign({}, x)) : [];
  function marcasDib() {
    if (r.danosModo === 'dibujo') return puntos.map((p, i) => ({ x: p.x, y: p.y, n: i + 1 }));
    const xy = zonasXY(tipoC);
    return zonasOn.map((z, i) => { const p = xy[z] || [105, 54]; return { x: p[0], y: p[1], n: i + 1 }; });
  }
  const dibujo = () => svgCoche(tipoC, marcasDib(), '#005898', { clase: 'rcp-svg' });
  function listaPuntos() {
    if (!puntos.length) return '<small style="color:var(--mut)">Sin golpes marcados.</small>';
    return puntos.map((p, i) => '<div class="rcp-pt"><b>' + (i + 1) + '</b><select data-ptz="' + i + '">' + r.zonas.map(z => '<option' + (z === p.zona ? ' selected' : '') + '>' + esc(z) + '</option>').join('') + '</select>' +
      '<input data-ptn="' + i + '" value="' + esc(p.nota || '') + '" placeholder="Qué es: rayón, bollo, piloto roto…"><button type="button" class="bt sec mini" data-ptq="' + i + '">🗑</button></div>').join('');
  }
  function repintarDanos() {
    const d = capa.querySelector('#rDib'); if (d) d.innerHTML = dibujo();
    const l = capa.querySelector('#rPts'); if (l) l.innerHTML = listaPuntos();
  }
  let recien = false; // recién guardada: se ofrece pasar a reparación con el mecánico
  const firmado = {};
  function prepararFirma() {
    for (const id of ['rFirma', 'rFirmaT']) {
      const cv = capa.querySelector('#' + id); if (!cv) continue;
      firmado[id] = false;
      const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
      let dib = false;
      const pos = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
      cv.addEventListener('pointerdown', e => { dib = true; cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); e.preventDefault(); });
      cv.addEventListener('pointermove', e => { if (!dib) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); firmado[id] = true; e.preventDefault(); });
      const fin = () => { dib = false; };
      cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
      // firma del cliente: también en la Wacom del puesto de firma
      if (id === 'rFirma') botonWacom(cv, { tipo: 'recepcion', ref: 'OT ' + (o.num || ''), titulo: 'Recepción del vehículo ' + (o.mat || ''),
        texto: 'Orden de reparación OT ' + (o.num || '') + ' · ' + (o.mat || '') + ' ' + [o.marca, o.modelo].filter(Boolean).join(' '),
        textoWacom: 'Entrego el vehículo ' + (o.mat || '') + ' y autorizo la orden de reparación OT ' + (o.num || ''),
        nombre: () => ((capa.querySelector('#rFn') || {}).value || '').trim(),
        alFirmar: x => { firmado.rFirma = true; const n = capa.querySelector('#rFn'); if (n && !n.value.trim() && x.firmante) n.value = x.firmante; } });
    }
  }
  function pintar(form) {
    capa.innerHTML = form ? formulario() : resumen(); if (form) prepararFirma();
    const bs = capa.querySelector('[data-rsit]');
    if (bs) montarSituacion(bs, { api, toast, esc }, o, { origen: 'recepcion', soloMecanicos: true, titulo: '🔧 ¿Qué mecánico la repara? (opcional)', alCambiar: alGuardar });
  }
  pintar(!r.recepcion && r.puede);
  if (!r.recepcion && !r.puede) capa.innerHTML = '<div><div class="vacio"><b>🚗</b>Este coche todavía no tiene recepción.<br><small>La hace oficina al recibir el coche.</small></div><button class="bt sec" data-rc="1" style="width:100%">Cerrar</button></div>';

  capa.addEventListener('input', e => { const n = e.target.dataset.ptn; if (n != null && puntos[+n]) puntos[+n].nota = e.target.value; });
  capa.addEventListener('change', e => {
    if (e.target.id === 'rCar') { tipoC = e.target.value; return repintarDanos(); }
    if (e.target.dataset.ptz != null && puntos[+e.target.dataset.ptz]) { puntos[+e.target.dataset.ptz].zona = e.target.value; return; }
    if (e.target.name === 'rPr') { const d = capa.querySelector('#rRen'); if (d) d.style.display = e.target.value === 'renuncia' ? 'block' : 'none'; } });
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-rc]')) return cerrar();
    let t;
    if (e.target.closest('[data-rehacer]')) return pintar(true);
    if ((t = e.target.closest('[data-cb]'))) { comb = Number(t.dataset.cb); capa.querySelectorAll('[data-cb]').forEach(b => b.classList.toggle('on', b === t)); capa.querySelector('#rCbT').textContent = COMB[comb]; return; }
    if ((t = e.target.closest('[data-z]'))) { const z = t.dataset.z; t.classList.toggle('on'); zonasOn = t.classList.contains('on') ? zonasOn.concat(z) : zonasOn.filter(x => x !== z); return repintarDanos(); }
    if ((t = e.target.closest('[data-ptq]'))) { puntos.splice(Number(t.dataset.ptq), 1); return repintarDanos(); }
    // modo dibujo: tocar el coche añade un punto en ese sitio, con la zona más cercana
    if (r.danosModo === 'dibujo' && (t = e.target.closest('#rDib svg'))) {
      if (puntos.length >= 30) return toast('Como mucho 30 puntos');
      const b2 = t.getBoundingClientRect(), x = (e.clientX - b2.left) / b2.width * 210, y = (e.clientY - b2.top) / b2.height * 108;
      puntos.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, zona: zonaCercana(tipoC, x, y, r.zonas) || r.zonas[0], nota: '' });
      repintarDanos();
      const ins = capa.querySelectorAll('[data-ptn]'); if (ins.length) ins[ins.length - 1].focus({ preventScroll: true });
      return;
    }
    if ((t = e.target.closest('[data-fborrar]'))) { const cv = capa.querySelector('#' + t.dataset.fborrar); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); firmado[t.dataset.fborrar] = false; return; }
    if (e.target.closest('[data-rfotos]')) return abrirFotos && abrirFotos();
    if ((t = e.target.closest('[data-rguardar]'))) {
      const val = id => ((capa.querySelector('#' + id) || {}).value || '').trim();
      if (!val('rKm')) return toast('Pon los km del coche', 'error');
      if (comb == null) return toast('Marca el combustible', 'error');
      if (!val('rFp')) return toast('Pon la fecha prevista de entrega (obligatoria)', 'error');
      if (!firmado.rFirma) return toast('Falta la firma del cliente', 'error');
      if (!r.sello && !firmado.rFirmaT) return toast('Falta la firma de quien recibe el coche', 'error');
      const pr = (capa.querySelector('input[name="rPr"]:checked') || {}).value || 'previo';
      if (pr === 'hasta_importe' && !val('rIm')) return toast('Pon el importe máximo autorizado', 'error');
      const body = {
        km: val('rKm'), combustible: comb, llave: val('rLl'), trabajos: val('rTr'), danos: r.danosModo === 'dibujo' ? [] : zonasOn.slice(), danos_puntos: r.danosModo === 'dibujo' ? puntos : [], carroceria: tipoC, danos_nota: val('rDn'),
        objetos: val('rOb'), presupuesto: pr, importe_max: val('rIm'), piezas_cliente: !(capa.querySelector('#rPz') || {}).checked, fecha_prevista: val('rFp'), entrada: val('rEnt'), cliente_nif: val('rNif'), cliente_domicilio: val('rDom'), firma_taller: r.sello ? null : capa.querySelector('#rFirmaT').toDataURL('image/png'), contacto: val('rCt'), contacto_dato: val('rCd'), consentimiento_digital: !!(capa.querySelector('#rCons') || {}).checked,
        sustitucion: val('rSm') ? { matricula: val('rSm'), km: val('rSk'), combustible: val('rSc') } : null, firmante: val('rFn'), firma: capa.querySelector('#rFirma').toDataURL('image/png'), motivo: val('rMot')
      };
      t.disabled = true; t.textContent = 'Guardando…';
      const x = await api('POST', base, body).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!x.ok) { t.disabled = false; t.textContent = '✍️ Guardar recepción firmada'; return toast(x.error || 'No se pudo guardar', 'error'); }
      toast(x.situacion && x.situacion.ok ? 'Recepción guardada · OT pasada a ' + x.situacion.nombre + (x.situacion.aplicado ? '' : ' (pendiente de OFICINA2)') : x.situacion && x.situacion.error ? 'Recepción guardada · no se pudo cambiar la situación: ' + x.situacion.error : 'Recepción guardada');
      const r2 = await api('GET', base).catch(() => null);
      if (r2 && r2.ok) Object.assign(r, r2);
      recien = true;
      pintar(false);
      if (alGuardar) alGuardar();
    }
  });
}
