// Pantalla del acuerdo de uso: se muestra la primera vez que entra cada trabajador (y si cambia el texto).
// Lee el texto, marca las casillas, elige dispositivo y firma con el dedo.
export function mostrarAcuerdo(el, d, { api, esc, toast }) {
  return new Promise(resolve => {
    el.innerHTML = '<div class="acuerdo">' +
      d.texto.map(p => p.h === 1 ? '<h2>' + esc(p.t) + '</h2>' : p.h === 2 ? '<h3>' + esc(p.t) + '</h3>' : '<p>' + esc(p.t) + '</p>').join('') +
      '<div class="acu-form">' +
      '<label class="acu-check"><input type="checkbox" id="acAcepto"> Me comprometo a usar la app para mi trabajo y a cumplir este acuerdo, incluida la confidencialidad.</label>' +
      '<label class="acu-check"><input type="checkbox" id="acDatos"> He sido informado sobre el tratamiento de mis datos personales.</label>' +
      '<b>¿Desde qué dispositivo vas a usar la app?</b>' +
      '<label class="acu-op"><input type="radio" name="acDisp" value="propio"> <span><b>Mi móvil personal</b><br><small>Doy mi consentimiento para usarlo con la app.</small></span></label>' +
      '<label class="acu-op"><input type="radio" name="acDisp" value="empresa"> <span><b>Un dispositivo de Talleres Reyman</b><br><small>La empresa me lo proporciona.</small></span></label>' +
      '<b>Firma con el dedo</b><div class="acu-firma"><canvas id="acFirma"></canvas><button type="button" class="bt sec" id="acBorrar">Borrar</button></div>' +
      '<small style="color:var(--mut)">' + (d.email ? 'Recibirás una copia firmada en ' + esc(d.email) + '.' : 'La copia firmada se enviará al taller; pide a oficina que añada tu correo para recibirla tú también.') + '</small>' +
      '<button class="bt pri" id="acOk" style="padding:15px;font-size:16px">Aceptar y firmar</button></div></div>';
    const cv = el.querySelector('#acFirma'), cx = cv.getContext('2d');
    let trazos = 0, abajo = false;
    const ajustar = () => { const r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1; cv.width = r.width * k; cv.height = r.height * k; cx.setTransform(k, 0, 0, k, 0, 0); cx.lineWidth = 2.4; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.strokeStyle = '#111'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, r.width, r.height); trazos = 0; };
    ajustar();
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', e => { abajo = true; cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); cx.beginPath(); cx.moveTo(x, y); e.preventDefault(); });
    cv.addEventListener('pointermove', e => { if (!abajo) return; const [x, y] = pos(e); cx.lineTo(x, y); cx.stroke(); trazos++; e.preventDefault(); });
    const fin = () => { abajo = false; };
    cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
    el.querySelector('#acBorrar').onclick = ajustar;
    el.querySelector('#acOk').onclick = async () => {
      const disp = (el.querySelector('[name=acDisp]:checked') || {}).value;
      const acepto = el.querySelector('#acAcepto').checked, datos = el.querySelector('#acDatos').checked;
      if (!acepto || !datos) return toast('Marca las dos casillas');
      if (!disp) return toast('Elige desde qué dispositivo vas a usar la app');
      if (trazos < 15) return toast('Firma con el dedo en el recuadro');
      // la firma se reduce para que pese poco
      const c2 = document.createElement('canvas'); c2.width = 480; c2.height = Math.round(480 * cv.height / cv.width);
      c2.getContext('2d').drawImage(cv, 0, 0, c2.width, c2.height);
      const b = el.querySelector('#acOk'); b.disabled = true; b.textContent = 'Enviando…';
      const r = await api('POST', '/api/acuerdo/aceptar', { acepto, datos, dispositivo: disp, firma: c2.toDataURL('image/png') });
      if (!r.ok) { b.disabled = false; b.textContent = 'Aceptar y firmar'; return toast(r.error || 'No se pudo guardar'); }
      toast(r.enviado ? 'Firmado. Te hemos enviado la copia' + (r.email ? ' a ' + r.email : ' al taller') : 'Firmado. La copia por correo se enviará más tarde.');
      resolve();
    };
  });
}
