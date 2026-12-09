import { botonesDoc } from './imprimir.js';
import { botonWacom } from './firma-wacom.js';
// Ficha de la OT → 🤝 Entrega: km, piezas sustituidas, explicación, forma de pago, coche de cortesía y firma del cliente.
// Sale la hoja de entrega en PDF con la garantía (3 meses o 2.000 km).
const fH = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const dia = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };

function padFirma(cv) {
  const st = { firmado: false };
  const dpr = window.devicePixelRatio || 1; cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  let dib = false; const pos = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  cv.addEventListener('pointerdown', e => { dib = true; cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); e.preventDefault(); });
  cv.addEventListener('pointermove', e => { if (!dib) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); st.firmado = true; e.preventDefault(); });
  const fin = () => { dib = false; }; cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
  st.borrar = () => { g.clearRect(0, 0, cv.width, cv.height); st.firmado = false; };
  st.png = () => cv.toDataURL('image/png');
  return st;
}

export async function hojaEntrega({ api, toast, esc }, o, alGuardar) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja rcp-hoja';
  capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
  document.body.appendChild(capa);
  const base = '/api/taller/' + encodeURIComponent(o.id) + '/entrega';
  const r = await api('GET', base).catch(() => ({ ok: false, error: 'Sin conexión' }));
  const cerrar = () => capa.remove();
  if (!r.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div><button class="bt sec" data-ec="1" style="width:100%">Cerrar</button></div>'; capa.addEventListener('click', e => { if (e.target.closest('[data-ec]')) cerrar(); }); return; }
  const p = r.propuesta;
  const cab = '<h3>🤝 Entrega · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">' + esc(o.mat || '') + ' · ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>';
  const cal = r.calidad ? '<div class="fnota" style="margin-top:8px' + (r.calidad.resultado === 'ok' ? '' : ';background:#fff4e5;color:#8a4b00') + '">' + (r.calidad.resultado === 'ok' ? '✔️ Control de calidad correcto' : '⚠️ Control de calidad con incidencias: ' + esc(r.calidad.incidencias.join(' · '))) + ' · ' + esc(r.calidad.quien) + ' · ' + fH(r.calidad.cuando) + '</div>'
    : '<div class="fnota" style="margin-top:8px;background:#fff4e5;color:#8a4b00">Este coche no tiene control de calidad.</div>';
  function resumen() {
    const x = r.entrega, d = x.datos || {};
    capa.innerHTML = '<div>' + cab + '<div class="otf-estado" style="margin-top:10px"><div>✅ <b>Entregado</b> · ' + esc(x.quien) + ' · ' + fH(x.cuando) + '</div><div>' + Number(x.km).toLocaleString('es-ES') + ' km · garantía hasta el ' + dia((d.garantia || {}).hasta) + '</div></div>' +
      '<div class="io-env">' + botonesDoc(base + '/pdf', '👁 Ver la hoja de entrega') + '</div>' +
      (r.puede ? '<button class="bt sec" data-erehacer="1" style="width:100%;margin-top:8px">↻ Repetir la entrega</button>' : '') + '<button class="bt sec" data-ec="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
  }
  let pad = null;
  function formulario() {
    capa.innerHTML = '<div class="rcp">' + cab + cal +
      (r.cortesia ? '<div class="fnota" style="background:#fdecea;color:#b3261e">🚙 Tiene el coche de cortesía ' + esc(r.cortesia.matricula) + ' sin devolver. Regístralo en Registros → Cortesía.</div>' : '') +
      '<div class="rcp-g"><label>Km a la entrega' + (p.kmFuente ? ' <small>(' + esc(p.kmFuente) + ')</small>' : '') + '<input id="eKm" inputmode="numeric" value="' + esc(p.km || '') + '"></label><label>Forma de pago<select id="ePg"><option value="">—</option>' + r.pagos.map(x => '<option>' + esc(x) + '</option>').join('') + '</select></label></div>' +
      '<label class="rcp-l">Trabajos realizados (uno por línea)<textarea id="eTr" rows="4">' + esc((p.trabajos || []).join('\n')) + '</textarea></label>' +
      '<label class="rcp-l">Piezas sustituidas<select id="ePz"><option value="">Elige</option><option value="entregadas"' + (p.piezas === 'entregadas' ? ' selected' : '') + '>Entregadas al cliente</option><option value="renuncia"' + (p.piezas === 'renuncia' ? ' selected' : '') + '>El cliente renuncia a ellas</option><option value="no_hay">No hay piezas sustituidas</option><option value="garantia">Se quedan para la garantía del proveedor</option></select></label>' +
      '<label class="cq-p" style="margin-top:6px"><input type="checkbox" id="eEx"> Le he explicado el trabajo al cliente</label>' +
      '<label class="rcp-l">Observaciones<input id="eNo"></label>' +
      '<div class="fnota" style="margin-top:6px">🛡️ Garantía: hasta el <b>' + dia(p.garantia.hasta) + '</b>' + (p.garantia.km ? ' o los <b>' + Number(p.garantia.km).toLocaleString('es-ES') + ' km</b>' : '') + ', lo que antes ocurra.</div>' +
      '<label class="rcp-l">Nombre de quien recoge<input id="eFn" value="' + esc(p.firmante || '') + '"></label>' +
      '<label class="rcp-l rcp-fila">Firma del cliente <button type="button" class="bt sec rcp-borrar" data-eborrar="1">Borrar</button></label><canvas id="eFi" class="rcp-firma"></canvas>' +
      '<button class="bt pri" data-eok="1" style="width:100%;margin-top:10px">Guardar entrega y ver la hoja</button><button class="bt sec" data-ec="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
    pad = padFirma(capa.querySelector('#eFi'));
    botonWacom(capa.querySelector('#eFi'), { tipo: 'entrega', ref: 'OT ' + (o.num || ''), titulo: 'Entrega del vehículo ' + (o.mat || ''),
      texto: 'Hoja de entrega OT ' + (o.num || '') + ' · ' + (o.mat || ''), textoWacom: 'Recibo el vehículo ' + (o.mat || '') + ' reparado (OT ' + (o.num || '') + ')',
      nombre: () => ((capa.querySelector('#eFn') || {}).value || '').trim(), alFirmar: () => { pad.firmado = true; } });
  }
  r.entrega ? resumen() : formulario();
  capa.addEventListener('click', async e => {
    if (e.target.closest('[data-ec]')) return cerrar();
    if (e.target.closest('[data-erehacer]')) return formulario();
    if (e.target.closest('[data-eborrar]')) return pad && pad.borrar();
    const b = e.target.closest('[data-eok]'); if (!b) return;
    if (!pad.firmado) return toast('Falta la firma del cliente');
    const v = id => (capa.querySelector('#' + id) || {}).value || '';
    const cuerpo = { km: v('eKm'), pago: v('ePg'), piezas: v('ePz'), explicado: capa.querySelector('#eEx').checked, nota: v('eNo'), firmante: v('eFn'), firma: pad.png(), trabajos: v('eTr').split('\n').map(x => x.trim()).filter(Boolean) };
    b.disabled = true;
    let x = await api('POST', base, cuerpo);
    if (!x.ok && x.cortesia && confirm(x.error + '\n\n¿Guardar la entrega igualmente?')) x = await api('POST', base, Object.assign(cuerpo, { forzar: true }));
    b.disabled = false;
    if (!x.ok) return toast(x.error || 'No se pudo guardar');
    toast('Entrega guardada'); window.open(base + '/pdf?t=' + Date.now(), '_blank');
    cerrar(); alGuardar && alGuardar();
  });
}
