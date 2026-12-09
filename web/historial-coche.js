// Historial del coche en una hoja (20/11/2026): para llegar desde un aviso (revisiones, ITV, presupuestos…) a todo lo
// que se sabe del coche sin que tenga una OT abierta: datos, próxima revisión, cliente y contacto, visitas y piezas.
// Abajo, los botones del aviso para gestionarlo ahí mismo (los pinta y atiende quien llama: avisos.js).
const fA = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
const kmTxt = k => k ? Number(k).toLocaleString('de-DE') + ' km' : '';
const eur = c => (Number(c || 0) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const movil = t => { const d = String(t || '').replace(/\D/g, '').replace(/^0034/, '').replace(/^34(?=\d{9}$)/, ''); return /^[67]\d{8}$/.test(d) ? '34' + d : ''; };

export async function hojaHistorialCoche({ api, esc, toast }, matricula, { pie = '', alClic = null, docs = false } = {}) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja hc-hoja';
  capa.innerHTML = '<div><h3>🕘 Historial · <span class="plate">' + esc(matricula) + '</span></h3><div class="vacio">Cargando…</div></div>';
  document.body.appendChild(capa);
  const f = await api('GET', '/api/vehiculos/historial?mat=' + encodeURIComponent(matricula)).catch(() => ({ ok: false, error: 'Sin conexión' }));
  const fila = (t, v) => v ? '<div><span>' + esc(t) + '</span><b>' + v + '</b></div>' : '';
  let h = '<h3>🕘 Historial · <span class="plate">' + esc(matricula) + '</span></h3>' + (docs ? '<button class="bt pri" data-hcdocs="1" style="width:100%;margin-bottom:8px">📁 Documentos del coche (OT, presupuestos, albaranes, facturas, Autel…)</button>' : '');
  if (!f.ok) h += '<div class="otf-estado"><div>⚠️ ' + esc(f.error || 'No se pudo cargar') + '</div></div>';
  else if (!f.encontrado) h += '<div class="vacio" style="padding:12px"><b>🚗</b>Este coche no está en la base de la app.<br><small>Se carga cada noche desde GemiCar.</small></div>';
  else {
    const x = f.vehiculo, r = f.revision, c = f.cliente;
    h += '<div class="otf-estado"><div><b>' + esc([x.marca, x.modelo].filter(Boolean).join(' ') || 'Vehículo') + '</b>' + (x.combustible ? ' · ' + esc(x.combustible) : '') + '</div>' +
      '<div>' + [x.km_ultimo ? 'Últimos ' + kmTxt(x.km_ultimo) + (x.km_fecha ? ' (' + fA(x.km_fecha) + ')' : '') : '', x.ultima_itv ? 'ITV ' + fA(x.ultima_itv) : '', x.fecha_matriculacion ? 'Matriculado ' + fA(x.fecha_matriculacion) : ''].filter(Boolean).join(' · ') + '</div></div>';
    // Datos del coche (24/11/2026): bastidor, motor, versión… para consultarlos desde el presupuesto o el albarán sin salir
    h += '<div class="otf-tit">Datos del coche</div><div class="veh-datos">' + fila('Matrícula', esc(x.matricula || matricula)) +
      (x.bastidor ? '<div><span>Bastidor (VIN)</span><b>' + esc(x.bastidor) + ' <button class="bt sec mini" data-hccopiar="' + esc(x.bastidor) + '">📋 Copiar</button></b></div>' : '') +
      fila('Marca', esc(x.marca)) + fila('Modelo', esc(x.modelo)) + fila('Versión', esc(x.version)) + fila('Motor', esc(x.motor || x.motor_codigo)) +
      (x.motor_codigo && x.motor && x.motor_codigo !== x.motor ? fila('Código de motor', esc(x.motor_codigo)) : '') +
      fila('Combustible', esc(x.combustible)) + fila('1ª matriculación', fA(x.fecha_matriculacion)) + fila('Últimos km', x.km_ultimo ? kmTxt(x.km_ultimo) + (x.km_fecha ? ' <small>(' + fA(x.km_fecha) + ')</small>' : '') : '') +
      fila('Última ITV', fA(x.ultima_itv)) + fila('Color', esc(x.color)) + fila('Neumáticos', esc(x.neumaticos)) + fila('Código llave', esc(x.llave)) + fila('Código radio', esc(x.radio)) + '</div>';
    if (r && r.dias != null) h += '<div class="otf-estado' + (r.dias < 0 ? ' tarde' : '') + '"><div>🛠️ <b>Próxima revisión:</b> ' + fA(r.prevista) + (r.dias < 0 ? ' · <b>vencida hace ' + (-r.dias) + ' días</b>' : ' · en ' + r.dias + ' días') + (r.motivo ? ' <small>(' + (r.motivo === 'km' ? 'por km' : 'por tiempo') + ')</small>' : '') +
      (r.ultima && r.ultima.fecha ? '<br><small>Última: ' + fA(r.ultima.fecha) + (r.ultima.km ? ' a ' + kmTxt(r.ultima.km) : '') + (r.ultima.ot ? ' · OT ' + esc(r.ultima.ot) : '') + '</small>' : '') + (r.kmAno ? '<br><small>Hace unos ' + kmTxt(r.kmAno) + ' al año</small>' : '') + '</div></div>';
    if (c) {
      const m = movil(c.movil);
      h += '<div class="otf-tit">Cliente' + (c.codigo ? ' <small>· nº ' + esc(c.codigo) + '</small>' : '') + '</div><div class="veh-datos">' + fila('Nombre', esc(c.nombre)) +
        fila('Móvil', c.movil ? esc(c.movil) : '') + fila('Teléfono', c.telefono ? esc(c.telefono) : '') + fila('Visitas', c.visitas ? c.visitas + (c.ultima ? ' · última ' + fA(c.ultima) : '') : '') + '</div>' +
        ((c.movil || c.telefono || m) ? '<div class="fbt">' + (c.movil || c.telefono ? '<a class="bt sec" href="tel:' + esc(c.movil || c.telefono) + '">📞 Llamar</a>' : '') + (m ? '<a class="bt sec" href="https://wa.me/' + m + '" target="_blank" rel="noopener">💬 WhatsApp</a>' : '') + '</div>' : '') +
        (c.bloqueado ? '<div class="otf-estado tarde"><div>⛔ <b>Cliente bloqueado</b>' + (c.motivo_bloqueo ? ': ' + esc(c.motivo_bloqueo) : '') + '</div></div>' : '');
    }
    h += '<div class="otf-tit">🔧 Visitas al taller · ' + f.visitas_total + '</div><div class="otf-lineas">' + f.visitas.map((v, i) =>
      '<details class="otf-linea vis"' + (i === 0 ? ' open' : '') + '><summary><div><span>' + fA(v.entrada) + ' · OT ' + esc(String(v.numero)) + '</span><small>' + [kmTxt(v.km), v.estado === 'abierta' ? 'abierta' : '', v.lineas ? v.lineas + ' líneas' : ''].filter(Boolean).join(' · ') + '</small></div>' + (f.precios && v.importe_cent ? '<b>' + eur(v.importe_cent) + '</b>' : '') + '</summary>' +
      (v.averia ? '<div class="averia">' + esc(v.averia) + '</div>' : '') + (v.trabajos ? '<small>🔧 ' + esc(v.trabajos) + '</small>' : '') + '</details>').join('') + '</div>';
    if (f.materiales.length) h += '<details class="sec"><summary>🔩 Piezas usadas · ' + f.materiales.length + '</summary><div class="mats"><ul>' + f.materiales.map(m =>
      '<li><b>' + (m.veces > 1 ? m.veces + '×' : '') + '</b><span>' + esc(m.descripcion || '') + (m.referencia ? '<small>' + esc(m.referencia) + '</small>' : '') + '<small>Última: ' + fA(m.ultima) + (m.km ? ' · ' + kmTxt(m.km) : '') + ' · OT ' + esc(String(m.ot)) + '</small></span></li>').join('') + '</ul></div></details>';
  }
  h += (pie ? '<div class="hc-pie">' + pie + '</div>' : '') + '<button class="bt sec" data-hccerrar="1" style="width:100%;margin-top:10px">Cerrar</button>';
  capa.firstElementChild.innerHTML = h;
  capa.addEventListener('click', e => {
    if (e.target === capa || e.target.closest('[data-hccerrar]')) return capa.remove();
    const cp = e.target.closest('[data-hccopiar]');
    if (e.target.closest('[data-hcdocs]')) { import('./docs-ficha.js').then(m => m.hojaDocumentos({ api, esc, toast: toast || (() => {}) }, { mat: matricula })); return; }
    if (cp) { const t = cp.dataset.hccopiar; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { cp.textContent = '✅ Copiado'; }).catch(() => { cp.textContent = t; }); return; }
    if (alClic) alClic(e, capa);
  });
  return capa;
}
