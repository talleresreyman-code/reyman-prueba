// Hoja para recoger la firma del cliente en la pantalla (móvil o tablet): trazo en PNG, nombre de quien firma y nota.
// Botón «🖊️ Wacom» (24/11/2026): la firma también se puede pedir a la Wacom del puesto de firma (firma-wacom.js).
import { botonWacom } from './firma-wacom.js';
// pedirFirma({ esc, titulo, texto, nombre, conSinFirma, wacom }) → Promise<{ firma, firmante, nota } | null>
//   conSinFirma: deja apuntar la aceptación sin firma (por teléfono, WhatsApp…) con su nota; entonces firma = ''.
export function pedirFirma({ esc, titulo = '✍️ Firma del cliente', texto = '', nombre = '', conSinFirma = true, wacom = {}, casilla = '', condiciones = '' }) {
  return new Promise(resolve => {
    const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
    capa.innerHTML = '<div><h3>' + esc(titulo) + '</h3>' + (texto ? '<small style="color:var(--mut)">' + esc(texto) + '</small>' : '') +
      '<label class="rcp-l" style="margin-top:8px">Nombre de quien firma<input id="fhN" value="' + esc(nombre) + '"></label>' +
      '<label class="rcp-l rcp-fila">Firma <button type="button" class="bt sec rcp-borrar" data-fhb="1">Borrar</button></label><canvas id="fhC" class="rcp-firma"></canvas>' +
      '<label class="rcp-l">Nota (opcional)<input id="fhNota" placeholder="Ej.: en persona en recepción"></label>' +
      (condiciones ? '<details class="fh-cond"><summary>Condiciones</summary><p>' + esc(condiciones) + '</p></details>' : '') +
      (casilla ? '<label class="fh-casilla" id="fhCasL"><input type="checkbox" id="fhCas"> <span>' + esc(casilla) + '</span></label>' : '') +
      '<button class="bt pri" data-fhok="1" style="width:100%;margin-top:10px">✍️ Guardar con su firma</button>' +
      (conSinFirma ? '<button class="bt sec" data-fhsin="1" style="width:100%;margin-top:6px">Sin firma (por teléfono, WhatsApp…)</button>' : '') +
      '<button class="bt sec" data-fhx="1" style="width:100%;margin-top:6px">Cancelar</button></div>';
    document.body.appendChild(capa);
    const cv = capa.querySelector('#fhC');
    let firmado = false;
    const dpr = window.devicePixelRatio || 1;
    cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
    let dib = false;
    const pos = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.addEventListener('pointerdown', e => { dib = true; cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); e.preventDefault(); });
    cv.addEventListener('pointermove', e => { if (!dib) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); firmado = true; e.preventDefault(); });
    const fin = () => { dib = false; }; cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
    botonWacom(cv, Object.assign({ tipo: 'otro', titulo, texto }, wacom, { nombre: () => (capa.querySelector('#fhN').value || '').trim(),
      alFirmar: x => { firmado = true; if (x.firmante && !capa.querySelector('#fhN').value.trim()) capa.querySelector('#fhN').value = x.firmante; } }));
    const cerrar = v => { capa.remove(); resolve(v); };
    const val = id => (capa.querySelector('#' + id).value || '').trim();
    capa.addEventListener('click', e => {
      if (e.target === capa || e.target.closest('[data-fhx]')) return cerrar(null);
      if (e.target.closest('[data-fhb]')) { g.clearRect(0, 0, cv.width, cv.height); firmado = false; return; }
      if (e.target.closest('[data-fhsin]')) { const nota = val('fhNota') || prompt('¿Cómo lo ha aceptado? (teléfono, WhatsApp, en persona…)', ''); if (nota === null) return; return cerrar({ firma: '', firmante: '', nota }); }
      if (e.target.closest('[data-fhok]')) {
        if (!firmado) { alert('Falta la firma'); return; }
        if (!val('fhN')) { alert('Pon el nombre de quien firma'); return; }
        const cas = capa.querySelector('#fhCas');
        if (cas && !cas.checked) { const l = capa.querySelector('#fhCasL'); l.classList.add('mal'); l.scrollIntoView({ block: 'center' }); alert('Que el cliente marque la casilla «' + casilla + '»'); return; }
        return cerrar({ firma: cv.toDataURL('image/png'), firmante: val('fhN'), nota: val('fhNota'), acepto: !!(cas && cas.checked) });
      }
    });
  });
}
