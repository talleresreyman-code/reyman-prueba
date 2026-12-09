// Botón «📲 Firmar en…» junto a un recuadro de firma (24/11/2026; desde el 01/12/2026 a cualquier dispositivo): pide la firma a
// un puesto de firma, que puede ser el PC con la Wacom STU (p. ej. OFICINA 3) o un móvil, iPad o tablet donde se firma con el dedo.
// Si hay varios puestos se elige a cuál se manda. Cuando el cliente firma allí, pone la imagen en el recuadro.
// Solo sale si el usuario puede pedir firmas (firma.pedir) y el taller tiene algún puesto de firma dado de alta.
// botonWacom(cv, { tipo, ref, titulo, texto, textoWacom, nombre: () => 'quien firma', alFirmar: () => {…} })
import { api, esc } from './lib.js';

let cache = null, cacheEn = 0;
export const ENLACE = '__enlace__';   // destino «cualquier móvil» (firma por enlace, 03/12/2026)
async function estado() {
  if (!cache || Date.now() - cacheEn > 30000) { cacheEn = Date.now(); cache = api('GET', '/api/firma/estado').catch(() => ({ ok: false })); }
  return cache;
}

// Pinta la imagen (data URL) dentro del recuadro, centrada y sin deformar
export function ponerEnRecuadro(cv, dataUrl) {
  return new Promise(ok => {
    const img = new Image();
    img.onload = () => {
      const g = cv.getContext('2d');
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      const m = Math.round(Math.min(cv.width, cv.height) * 0.06);
      const k = Math.min((cv.width - 2 * m) / img.width, (cv.height - 2 * m) / img.height);
      const w = img.width * k, h = img.height * k;
      g.drawImage(img, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
      g.restore(); ok(true);
    };
    img.onerror = () => ok(false);
    img.src = dataUrl;
  });
}

// Espera la firma en una capa encima de todo. Devuelve { firma, firmante } o null.
export function pedirFirmaWacom(op) {
  return new Promise(async resolve => {
    const capa = document.createElement('div'); capa.className = 'pa-hoja'; capa.style.zIndex = 60;
    const nomDest = op.destino || 'el puesto de firma';
    capa.innerHTML = '<div><h3>📲 Firma en ' + esc(nomDest) + '</h3><div id="fwEst" style="padding:18px 6px;text-align:center;line-height:1.6;color:var(--ink)">Enviando…</div>' +
      '<button class="bt sec" data-fwx="1" style="width:100%;margin-top:8px">Anular</button></div>';
    document.body.appendChild(capa);
    const est = capa.querySelector('#fwEst');
    let id = null, vivo = true, t = null;
    const fin = v => { vivo = false; clearTimeout(t); capa.remove(); resolve(v); };
    capa.addEventListener('click', async e => {
      if (!e.target.closest('[data-fwx]')) return;
      if (id) await api('POST', '/api/firma/solicitudes/' + id + '/anular').catch(() => {});
      fin(null);
    });
    const enlace = op.destino === ENLACE;
    const r = await api('POST', '/api/firma/solicitudes', { tipo: op.tipo, ref: op.ref, titulo: op.titulo, texto: op.texto, textoWacom: op.textoWacom, firmante: op.firmante, destino: enlace ? '' : (op.destino || ''), enlace }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!vivo) return;
    if (!r.ok) { est.innerHTML = '⚠️ ' + esc(r.error || 'No se pudo pedir la firma'); return; }
    id = r.id;
    if (enlace) {
      // 03/12/2026: firma en cualquier móvil por QR o WhatsApp, sin darlo de alta
      capa.querySelector('h3').textContent = '📱 Firma en el móvil';
      const txtWa = 'Hola, te escribimos de ' + (r.taller || 'el taller') + '. Para firmar «' + String(op.titulo || 'el documento').replace(/^[^\p{L}\p{N}]+/u, '') + '», abre este enlace: ' + r.enlace;
      est.innerHTML = '<div style="max-width:260px;margin:0 auto">' + r.qr + '</div>' +
        '<div style="margin-top:6px">Escanéalo con la cámara del móvil (el del cliente o uno del taller).</div>' +
        '<div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin-top:8px">' +
        '<a class="bt sec" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(txtWa) + '">💬 Por WhatsApp</a>' +
        '<button class="bt sec" data-fwmail="1">✉️ Por correo</button>' +
        '<button class="bt sec" data-fwcop="1">📋 Copiar enlace</button></div>' +
        '<div id="fwEn" style="margin-top:10px;color:var(--mut)">⏳ Esperando la firma (el enlace vale ' + (r.minutos || 10) + ' minutos)…</div>';
      est.querySelector('[data-fwmail]').onclick = async () => {
        const email = prompt('Correo del cliente para mandarle el enlace de firma'); if (!email) return;
        const x = await api('POST', '/api/firma/solicitudes/' + r.id + '/correo', { email: email.trim(), enlace: r.enlace }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        est.querySelector('[data-fwmail]').textContent = x.ok ? '✅ Enviado' : '✉️ Por correo';
        if (!x.ok) alert(x.error || 'No se pudo enviar');
      };
      est.querySelector('[data-fwcop]').onclick = () => { try { navigator.clipboard.writeText(r.enlace); est.querySelector('[data-fwcop]').textContent = '✅ Copiado'; } catch (e) { prompt('Copia el enlace', r.enlace); } };
    }
    const pto = (r.puestos || []).find(p => op.destino ? p.nombre === op.destino : p.listo) || (r.puestos || [])[0];
    const nombre = pto ? pto.nombre : 'el puesto de firma';
    const pantalla = pto && pto.tipo === 'pantalla';
    const aviso = r.listo ? '' : '<br><small style="color:var(--rojo)">⚠️ ' + (!pto || !pto.vivo ? (pantalla ? 'Ese dispositivo no tiene la app abierta ahora mismo: ábrela allí (cualquier pantalla vale) y la firma le llegará.' : 'El puesto de firma no está funcionando ahora mismo: abre la app en el PC de la Wacom (cualquier pantalla vale).')
      : !pto.servicio ? 'El puesto no encuentra el programa de la Wacom (STU SigCaptX).' : 'El puesto no encuentra la Wacom conectada.') + '</small>';
    const pinta = s => {
      if (enlace) { const e2 = est.querySelector('#fwEn'); if (e2) e2.innerHTML = s.estado === 'en_curso' ? '✍️ El cliente tiene abierta la firma en el móvil…' : '⏳ Esperando a que abran el enlace…'; return; }
      if (s.estado === 'pendiente') est.innerHTML = '⏳ Esperando a que <b>' + esc(nombre) + '</b> recoja la firma…' + aviso;
      else if (s.estado === 'en_curso') est.innerHTML = '✍️ El cliente está firmando en <b>' + esc(s.puesto || nombre) + '</b>…';
    };
    pinta({ estado: 'pendiente' });
    const mirar = async () => {
      if (!vivo) return;
      const x = await api('GET', '/api/firma/solicitudes/' + id).catch(() => null);
      if (!vivo) return;
      if (x && x.ok) {
        const s = x.solicitud;
        if (s.estado === 'firmada' && s.firma) return fin({ firma: s.firma, firmante: s.firmante });
        if (['cancelada', 'anulada', 'caducada', 'error'].includes(s.estado)) {
          est.innerHTML = (s.estado === 'cancelada' ? '✖️ El cliente ha cancelado la firma.' : '⚠️ No se ha firmado: ' + esc(s.detalle || s.estado)) +
            '<br><button class="bt pri" data-fwotra="1" style="margin-top:10px">Volver a pedirla</button>';
          est.querySelector('[data-fwotra]').onclick = () => { capa.remove(); vivo = false; pedirFirmaWacom(op).then(resolve); };
          return;
        }
        pinta(s);
      }
      t = setTimeout(mirar, 2000);
    };
    t = setTimeout(mirar, 1500);
  });
}

// Pone el botón junto a la etiqueta del recuadro (o encima, si no tiene etiqueta)
export async function botonWacom(cv, op = {}) {
  if (!cv) return;
  const r = await estado();
  if (!r || !r.ok || !cv.isConnected) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'bt sec'; b.textContent = (r.puestos || []).length ? '📲 Firmar en…' : '📱 Firmar en el móvil';
  b.title = 'Mandar la firma a otro dispositivo (Wacom, móvil, iPad o tablet)';
  b.style.marginLeft = '6px';
  const lab = cv.previousElementSibling;
  if (lab && lab.tagName === 'LABEL') lab.appendChild(b); else cv.parentNode.insertBefore(b, cv);
  b.addEventListener('click', async e => {
    e.preventDefault(); e.stopPropagation();
    const firmante = typeof op.nombre === 'function' ? op.nombre() : (op.nombre || '');
    cache = null;
    const destino = await elegirPuesto();
    if (destino === null) return;
    const x = await pedirFirmaWacom(Object.assign({}, op, { firmante, destino }));
    if (!x) return;
    if (await ponerEnRecuadro(cv, x.firma) && op.alFirmar) op.alFirmar(x);
  });
}

// Elegir a qué puesto se manda la firma (si solo hay uno, ese). Devuelve el nombre, '' (el primero libre) o null (cancelado).
export function elegirPuesto() {
  return new Promise(async resolve => {
    const r = await estado();
    const ps = (r && r.puestos) || [];
    if (!ps.length) return resolve(ENLACE);
    const capa = document.createElement('div'); capa.className = 'pa-hoja'; capa.style.zIndex = 60;
    const ic = p => p.tipo === 'pantalla' ? '📲' : '🖊️';
    const est = p => p.listo ? '<small style="color:var(--verde)">🟢 Listo</small>' : '<small style="color:var(--mut)">' + (p.vivo ? '🔴 Sin Wacom' : '⚪ App cerrada ahora') + '</small>';
    capa.innerHTML = '<div><h3>📲 ¿Dónde firma el cliente?</h3><div class="lista">' +
      '<button class="fila" data-fwp="' + ENLACE + '"><span style="font-size:22px">📱</span><div class="n"><b>Cualquier móvil</b><small>Con un QR o por WhatsApp, sin darlo de alta</small></div><small style="color:var(--verde)">🟢 Listo</small></button>' +
      ps.map(p => '<button class="fila" data-fwp="' + esc(p.nombre) + '"><span style="font-size:22px">' + ic(p) + '</span><div class="n"><b>' + esc(p.nombre) + '</b>' +
        '<small>' + (p.tipo === 'pantalla' ? 'Con el dedo en la pantalla' : 'Wacom') + '</small></div>' + est(p) + '</button>').join('') + '</div>' +
      '<button class="bt sec" data-fwpx="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
    document.body.appendChild(capa);
    capa.addEventListener('click', e => {
      const b = e.target.closest('[data-fwp]');
      if (b) { capa.remove(); return resolve(b.dataset.fwp); }
      if (e.target === capa || e.target.closest('[data-fwpx]')) { capa.remove(); resolve(null); }
    });
  });
}
