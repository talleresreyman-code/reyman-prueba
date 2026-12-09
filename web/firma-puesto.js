// Motor del puesto de firma con la Wacom STU (24/11/2026; en segundo plano desde el 25/11/2026).
// Se activa una vez en el PC que tiene la Wacom (en Reyman, OFICINA 3) desde «✍️ Puesto de firma» y desde entonces
// trabaja solo mientras haya abierta cualquier pestaña de la app en ese PC, esté en la pantalla que esté, aunque Chrome
// esté minimizado o se use la app para otras cosas:
// · reloj en un Worker (Chrome no lo frena en segundo plano como a los temporizadores de la página);
// · Web Lock: solo una pestaña hace de puesto (si se cierra, la siguiente toma el relevo) y Chrome no congela esa pestaña;
// · aviso flotante mientras el cliente firma, con «Cancelar».
// Habla con la Wacom a través de STU SigCaptX (servicio local wss://localhost:9000; librería de Wacom en /vendor/wacom,
// licencia MIT). Solo se conecta a la Wacom mientras hay una firma en curso: así GemiCar la puede seguir usando.
// No guarda los datos del trazo (presión, tiempos), solo la imagen.
import { api, esc, leer, guardar } from './lib.js';

export const CLAVE_ACTIVO = 'rey_firma_puesto_on';
export const CLAVE_NOMBRE = 'rey_firma_puesto';
export const CLAVE_TIPO = 'rey_firma_puesto_tipo';   // wacom | pantalla (01/12/2026: móvil, iPad o tablet, se firma con el dedo)

const espera = ms => new Promise(r => setTimeout(r, ms));
const conTiempo = (p, ms, txt) => Promise.race([Promise.resolve(p), espera(ms).then(() => { throw new Error(txt || 'No responde'); })]);
const TEXTO_BTN = ['Aceptar', 'Borrar', 'Cancelar'];
export const ESTADOS = { pendiente: '⏳ En cola', en_curso: '✍️ Firmando', firmada: '✅ Firmada', cancelada: '✖️ Cancelada', anulada: '↩️ Anulada', caducada: '⌛ Caducada', error: '⚠️ Error' };

function cargarScript(src) {
  return new Promise((ok, ko) => {
    if (document.querySelector('script[data-wacom="' + src + '"]')) return ok();
    const s = document.createElement('script'); s.src = src; s.dataset.wacom = src;
    s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
}
async function cargarSdk() {
  await cargarScript('/vendor/wacom/q.js');
  await cargarScript('/vendor/wacom/wgssStuSdk.js');
  return window.WacomGSS;
}

class Ocupada extends Error { constructor(m) { super(m); this.ocupada = true; } }

// Texto en varias líneas que quepan en el ancho
function lineas(g, txt, ancho, max) {
  const out = []; let l = '';
  for (const p of String(txt || '').split(/\s+/).filter(Boolean)) {
    const prueba = l ? l + ' ' + p : p;
    if (g.measureText(prueba).width > ancho && l) { out.push(l); l = p; } else l = prueba;
  }
  if (l) out.push(l);
  if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].replace(/.{0,2}$/, '…'); }
  return out;
}

// Pantalla de la Wacom: texto arriba, recuadro de firma con su línea y tres botones abajo
export function pantallaWacom(W, H, texto) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#000'; g.textBaseline = 'top';
  const f = Math.max(12, Math.round(H * 0.07));
  g.font = 'bold ' + f + 'px Arial';
  const ls = lineas(g, texto, W - 12, 3);
  ls.forEach((l, i) => g.fillText(l, 6, 4 + i * (f + 2)));
  const yBtn = Math.floor(H * 6 / 7), hBtn = H - yBtn;
  // línea de firma
  const yLin = yBtn - Math.round(H * 0.12);
  g.strokeStyle = '#000'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(Math.round(W * 0.08), yLin); g.lineTo(Math.round(W * 0.92), yLin); g.stroke();
  g.font = 'bold ' + Math.round(f * 1.2) + 'px Arial'; g.fillText('X', Math.round(W * 0.03), yLin - Math.round(f * 1.3));
  // botones
  const anchos = [W - 2 * Math.floor(W / 3), Math.floor(W / 3), Math.floor(W / 3)];
  const botones = []; let x = 0;
  g.font = 'bold ' + Math.round(hBtn * 0.5) + 'px Arial'; g.textBaseline = 'middle';
  anchos.forEach((w, i) => {
    g.fillStyle = i === 0 ? '#000' : '#fff'; g.fillRect(x, yBtn, w, hBtn);
    g.strokeStyle = '#000'; g.strokeRect(x + 0.5, yBtn + 0.5, w - 1, hBtn - 1);
    g.fillStyle = i === 0 ? '#fff' : '#000';
    g.fillText(TEXTO_BTN[i], x + (w - g.measureText(TEXTO_BTN[i]).width) / 2, yBtn + hBtn / 2);
    botones.push({ x, y: yBtn, w, h: hBtn }); x += w;
  });
  return { cv, botones, yFirma: yBtn };
}

// Imagen de la firma: trazos en coordenadas 0..1 de la pantalla → PNG transparente recortado a la firma
export function pngDeTrazos(trazos, aspecto) {
  const AN = 900, AL = Math.round(AN / aspecto);
  const pts = trazos.flat(); if (!pts.length) return null;
  const xs = pts.map(p => p.x * AN), ys = pts.map(p => p.y * AL);
  const m = 14, x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m;
  const w = Math.max(40, Math.max(...xs) + m - x0), h = Math.max(30, Math.max(...ys) + m - y0);
  const cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h);
  const g = cv.getContext('2d'); g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111'; g.fillStyle = '#111';
  for (const t of trazos) {
    if (t.length === 1) { g.beginPath(); g.arc(t[0].x * AN - x0, t[0].y * AL - y0, 1.8, 0, 7); g.fill(); continue; }
    g.beginPath(); g.moveTo(t[0].x * AN - x0, t[0].y * AL - y0);
    for (const p of t.slice(1)) g.lineTo(p.x * AN - x0, p.y * AL - y0);
    g.stroke();
  }
  return cv.toDataURL('image/png');
}

// Una firma en la Wacom. ctl.abortar(motivo) la corta desde fuera. Devuelve { resultado: firmada|cancelada|anulada, firma }.
async function capturar(texto, vista, ctl) {
  const WG = window.WacomGSS, S = WG.STU, p = new S.Protocol();
  if (!S.isServiceReady()) throw new Error('El programa de la Wacom (STU SigCaptX) no responde en este PC');
  if (!(await conTiempo(S.isDCAReady(), 4000, 'SigCaptX no responde'))) {
    S.Reinitialize(); await espera(1500);
    if (!(await conTiempo(S.isDCAReady(), 4000, 'SigCaptX no responde'))) throw new Ocupada('El programa de la Wacom no está listo');
  }
  const devs = await conTiempo(S.getUsbDevices(), 5000, 'No se pudo buscar la Wacom');
  if (!devs || !devs.length) throw new Error('No se encuentra la Wacom conectada a este PC');
  let tablet = null, imgData = null;
  try {
    const intf = new S.UsbInterface();
    await intf.Constructor();
    try { await conTiempo(intf.connect(devs[0], true), 6000, 'La Wacom no responde'); }
    catch (e) { throw new Ocupada('No se pudo conectar con la Wacom: ' + (e.message || e)); }
    tablet = new S.Tablet();
    await tablet.Constructor(intf, undefined, undefined);
    const umbral = await tablet.getInkThreshold();
    const cap = await tablet.getCapability();
    const pid = await tablet.getProductId();
    const flag = await S.ProtocolHelper.simulateEncodingFlag(pid, cap.encodingFlag);
    let modo;
    if ((flag & p.EncodingFlag.EncodingFlag_24bit) !== 0) modo = (await tablet.supportsWrite()) ? p.EncodingMode.EncodingMode_24bit_Bulk : p.EncodingMode.EncodingMode_24bit;
    else if ((flag & p.EncodingFlag.EncodingFlag_16bit) !== 0) modo = (await tablet.supportsWrite()) ? p.EncodingMode.EncodingMode_16bit_Bulk : p.EncodingMode.EncodingMode_16bit;
    else modo = p.EncodingMode.EncodingMode_1bit;
    await tablet.setClearScreen();
    if (await tablet.isSupported(p.ReportId.ReportId_PenDataOptionMode)) {
      const P = WG.STU.ProductId;
      const m = pid === P.ProductId_520A ? p.PenDataOptionMode.PenDataOptionMode_TimeCount
        : [P.ProductId_430, P.ProductId_530, P.ProductId_540].includes(pid) ? p.PenDataOptionMode.PenDataOptionMode_TimeCountSequence : p.PenDataOptionMode.PenDataOptionMode_None;
      await tablet.setPenDataOptionMode(m);
    } else modo = p.EncodingMode.EncodingMode_1bit;
    const W = cap.screenWidth, H = cap.screenHeight;
    const pant = pantallaWacom(W, H, texto);
    imgData = await S.ProtocolHelper.resizeAndFlatten(pant.cv.toDataURL('image/jpeg'), 0, 0, 0, 0, W, H, modo, 1, false, 0, true);
    await tablet.writeImage(modo, imgData);
    vista.empezar(pant.cv);
    await tablet.setInkingMode(p.InkingMode.InkingMode_On);

    const trazos = []; let actual = null, abajo = false, enBoton = -1, ultimo = null;
    const dentro = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    return await new Promise((resolve, reject) => {
      let terminado = false;
      const acabar = r => { if (terminado) return; terminado = true; resolve(r); };
      ctl.abortar = motivo => acabar({ resultado: motivo || 'anulada' });
      ctl.fallo = e => { if (!terminado) { terminado = true; reject(e); } };
      const borrar = () => { trazos.length = 0; actual = null; vista.borrar(); tablet.writeImage(modo, imgData).then(null, () => {}); };
      const pulsar = i => {
        if (i === 0) {
          if (!trazos.length) { vista.aviso('Falta la firma'); return; }
          acabar({ resultado: 'firmada', firma: pngDeTrazos(trazos, W / H) });
        } else if (i === 1) borrar();
        else acabar({ resultado: 'cancelada' });
      };
      vista.botones = pulsar;   // los mismos botones en el monitor (con el ratón)
      const punto = r => {
        if (terminado || !r) return;
        const x = W * r.x / cap.tabletMaxX, y = H * r.y / cap.tabletMaxY;
        const ahora = abajo ? !(r.pressure <= umbral.offPressureMark) : r.pressure > umbral.onPressureMark;
        const btn = pant.botones.findIndex(b => dentro(b, x, y));
        if (!abajo && ahora) {                       // apoya el lápiz
          enBoton = y >= pant.yFirma ? btn : -1;
          if (enBoton < 0) { actual = [{ x: x / W, y: y / H }]; trazos.push(actual); ultimo = { x, y }; vista.punto(x / W, y / H, true); }
        } else if (abajo && ahora) {                 // dibuja
          if (actual && y < pant.yFirma && (Math.abs(x - ultimo.x) + Math.abs(y - ultimo.y) >= 1)) { actual.push({ x: x / W, y: y / H }); ultimo = { x, y }; vista.punto(x / W, y / H, false); }
        } else if (abajo && !ahora) {                // levanta
          if (enBoton >= 0 && btn === enBoton) pulsar(btn);
          enBoton = -1; actual = null;
        }
        abajo = ahora;
      };
      const rh = new S.ProtocolHelper.ReportHandler();
      rh.onReportPenData = punto;
      rh.onReportPenDataOption = punto;
      rh.onReportPenDataTimeCountSequence = punto;
      rh.onReportPenDataEncrypted = r => { punto(r.penData[0]); punto(r.penData[1]); };
      rh.onReportPenDataEncryptedOption = rh.onReportPenDataEncrypted;
      rh.onReportPenDataTimeCountSequenceEncrypted = punto;
      rh.onReportDevicePublicKey = () => {}; rh.onReportEncryptionStatus = () => {}; rh.decrypt = () => {};
      Promise.resolve(rh.startReporting(tablet, true)).catch(e => ctl.fallo(e));
    });
  } finally {
    // soltar la Wacom siempre (para que GemiCar la pueda usar)
    ctl.abortar = null; vista.botones = null;
    if (tablet) {
      try { await conTiempo(tablet.setInkingMode(p.InkingMode.InkingMode_Off), 3000); } catch (e) { }
      try { await conTiempo(tablet.endCapture(), 3000); } catch (e) { }
      try { if (imgData) await conTiempo(imgData.remove(), 3000); } catch (e) { }
      try { await conTiempo(tablet.setClearScreen(), 3000); } catch (e) { }
      try { await conTiempo(tablet.disconnect(), 3000); } catch (e) { }
    }
  }
}


// Firma con el dedo en la pantalla de este dispositivo (móvil, iPad, tablet). Capa a pantalla completa con el documento,
// el recuadro y Borrar / Cancelar / Aceptar. ctl.abortar(motivo) la corta desde fuera. Devuelve { resultado, firma }.
function capturarPantalla(sol, ctl) {
  return new Promise(resolve => {
    try { if (navigator.vibrate) navigator.vibrate([120, 80, 120]); } catch (e) { }
    const capa = document.createElement('div');
    capa.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff;color:#111;display:flex;flex-direction:column;padding:max(12px,env(safe-area-inset-top)) 14px max(12px,env(safe-area-inset-bottom));font-family:inherit;touch-action:none;overscroll-behavior:none';
    capa.innerHTML = '<div style="overflow:auto;max-height:38vh;flex:none;touch-action:pan-y">' +
      '<div style="font-size:22px;font-weight:800;margin-bottom:4px">✍️ ' + esc(sol.titulo || 'Firma') + '</div>' +
      (sol.firmante ? '<div style="font-size:16px;margin-bottom:6px">Firma: <b>' + esc(sol.firmante) + '</b></div>' : '') +
      (sol.texto ? '<div style="white-space:pre-wrap;font-size:16px;line-height:1.45;color:#333">' + esc(sol.texto) + '</div>' : '') + '</div>' +
      '<div style="font-weight:700;margin:10px 0 6px;font-size:16px">Firme con el dedo dentro del recuadro y pulse «Aceptar».</div>' +
      '<div style="position:relative;flex:1;min-height:180px;border:2px solid #1F2732;border-radius:12px;background:#fff">' +
      '<canvas id="fpdC" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none"></canvas>' +
      '<div style="position:absolute;left:6%;right:6%;bottom:22%;border-bottom:1.5px solid #999;pointer-events:none"></div>' +
      '<div style="position:absolute;left:3%;bottom:23%;font:700 22px Arial;color:#999;pointer-events:none">X</div>' +
      '<div id="fpdAv" style="position:absolute;left:0;right:0;top:8px;text-align:center;color:#c0392b;font-weight:700;pointer-events:none"></div></div>' +
      '<div style="display:flex;gap:10px;margin-top:10px;flex:none">' +
      '<button data-fpd="2" style="flex:1;padding:16px;font:700 17px inherit;border-radius:12px;border:2px solid #1F2732;background:#fff;color:#1F2732">Cancelar</button>' +
      '<button data-fpd="1" style="flex:1;padding:16px;font:700 17px inherit;border-radius:12px;border:2px solid #1F2732;background:#fff;color:#1F2732">Borrar</button>' +
      '<button data-fpd="0" style="flex:2;padding:16px;font:800 18px inherit;border-radius:12px;border:0;background:#1F2732;color:#fff">Aceptar</button></div>';
    document.body.appendChild(capa);
    const cv = capa.querySelector('#fpdC'), g = cv.getContext('2d');
    const medir = () => { const r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1; cv.width = Math.round(r.width * k); cv.height = Math.round(r.height * k);
      g.setTransform(k, 0, 0, k, 0, 0); g.lineWidth = 2.8; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#1a4fd6'; redibujar(); };
    const trazos = []; let actual = null, terminado = false;
    const redibujar = () => { const r = cv.getBoundingClientRect(); g.clearRect(0, 0, r.width, r.height);
      for (const t of trazos) { g.beginPath(); t.forEach((p, i) => i ? g.lineTo(p.x * r.width, p.y * r.height) : g.moveTo(p.x * r.width, p.y * r.height)); g.stroke(); } };
    const pos = e => { const r = cv.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { } actual = [pos(e)]; trazos.push(actual); });
    cv.addEventListener('pointermove', e => { if (!actual) return; e.preventDefault(); const p = pos(e), u = actual[actual.length - 1]; if (Math.abs(p.x - u.x) + Math.abs(p.y - u.y) < 0.002) return;
      actual.push(p); const r = cv.getBoundingClientRect(); g.beginPath(); g.moveTo(u.x * r.width, u.y * r.height); g.lineTo(p.x * r.width, p.y * r.height); g.stroke(); });
    const soltar = () => { actual = null; };
    cv.addEventListener('pointerup', soltar); cv.addEventListener('pointercancel', soltar); cv.addEventListener('pointerleave', soltar);
    const alGirar = () => setTimeout(medir, 150);
    window.addEventListener('resize', alGirar);
    const acabar = r => { if (terminado) return; terminado = true; window.removeEventListener('resize', alGirar); capa.remove(); ctl.abortar = null; resolve(r); };
    ctl.abortar = motivo => acabar({ resultado: motivo || 'anulada' });
    capa.addEventListener('click', e => {
      const b = e.target.closest('[data-fpd]'); if (!b) return;
      const i = Number(b.dataset.fpd);
      if (i === 0) {
        if (!trazos.length || trazos.flat().length < 3) { const a = capa.querySelector('#fpdAv'); a.textContent = 'Falta la firma'; setTimeout(() => { a.textContent = ''; }, 2500); return; }
        const r = cv.getBoundingClientRect();
        acabar({ resultado: 'firmada', firma: pngDeTrazos(trazos, r.width / r.height) });
      } else if (i === 1) { trazos.length = 0; redibujar(); }
      else acabar({ resultado: 'cancelada' });
    });
    requestAnimationFrame(medir);
  });
}

// Pantalla siempre encendida mientras el dispositivo es puesto de firma (si el navegador lo permite)
let bloqueoPantalla = null;
async function mantenerEncendida(si) {
  try {
    if (si && !bloqueoPantalla && navigator.wakeLock && document.visibilityState === 'visible') { bloqueoPantalla = await navigator.wakeLock.request('screen'); bloqueoPantalla.addEventListener('release', () => { bloqueoPantalla = null; }); }
    if (!si && bloqueoPantalla) { await bloqueoPantalla.release(); bloqueoPantalla = null; }
  } catch (e) { bloqueoPantalla = null; }
}

// Reloj que no se frena en segundo plano: un Worker manda un «tic» cada ms (si no hay Worker, setInterval normal)
function reloj(ms, fn) {
  try {
    const url = URL.createObjectURL(new Blob(['let t=null;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}'], { type: 'text/javascript' }));
    const w = new Worker(url); w.onmessage = () => fn(); w.postMessage(ms);
    return { parar() { w.terminate(); URL.revokeObjectURL(url); } };
  } catch (e) { const t = setInterval(fn, ms); return { parar() { clearInterval(t); } }; }
}

const NADA = { empezar() {}, punto() {}, borrar() {}, aviso() {}, botones: null };
const subs = new Set();
const st = {
  activo: leer(CLAVE_ACTIVO) === '1', enMarcha: false, relevo: false, puesto: leer(CLAVE_NOMBRE) || 'OFICINA 3', tipo: leer(CLAVE_TIPO) === 'pantalla' ? 'pantalla' : 'wacom',
  servicio: false, wacom: false, modelo: '', error: '', sdk: null, comprobado: 0, reintento: 0,
  actual: null, ocupado: false, inicioFirma: 0, pendientes: 0, ultimas: [], resultado: null
};
export const estadoPuesto = st;
export let vistaActual = null;           // la pantalla «Puesto de firma», si está abierta, dibuja la firma en directo
export function ponerVista(v) { vistaActual = v; }
const vista = new Proxy({}, { get: (o, k) => k === 'botones' ? (vistaActual || NADA).botones : (...a) => { const v = vistaActual || NADA; return v[k] && v[k](...a); },
  set: (o, k, v) => { if (vistaActual) vistaActual[k] = v; NADA[k] = v; return true; } });
export function suscribir(fn) { subs.add(fn); return () => subs.delete(fn); }
const avisar = () => { for (const f of subs) try { f(st); } catch (e) { } pintarBanner(); };
const ctl = {};
let relojV = null, soltarLock = null, enVuelta = false, ultimoMirar = 0, ctxApp = null;

// Aviso flotante (en cualquier pantalla de la app) mientras el cliente firma
function pintarBanner() {
  let b = document.getElementById('fpBanner');
  const verlo = st.tipo !== 'pantalla' && st.ocupado && st.actual && st.actual.id && !vistaActual;
  if (!verlo) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement('div'); b.id = 'fpBanner';
    b.style.cssText = 'position:fixed;left:12px;bottom:76px;z-index:70;background:#1F2732;color:#fff;border-radius:12px;padding:10px 12px;box-shadow:0 4px 14px #0005;max-width:min(420px,90vw);font-size:14px;display:flex;gap:10px;align-items:center';
    b.addEventListener('click', e => { if (e.target.closest('[data-fpbx]') && ctl.abortar) ctl.abortar('cancelada'); });
    document.body.appendChild(b);
  }
  b.innerHTML = '<span>✍️ <b>Wacom:</b> firmando «' + esc(st.actual.titulo || 'Firma') + '»' + (st.actual.firmante ? ' · ' + esc(st.actual.firmante) : '') + '</span>' +
    '<button data-fpbx="1" style="background:#e05252;color:#fff;border:0;border-radius:8px;padding:6px 10px;font:inherit;cursor:pointer">Cancelar</button>';
}

async function comprobar() {
  if (st.tipo === 'pantalla') { st.servicio = true; st.wacom = true; st.error = ''; st.modelo = 'pantalla'; if (st.enMarcha) mantenerEncendida(true); return; }
  try { if (!st.sdk) st.sdk = await cargarSdk(); }
  catch (e) { st.servicio = false; st.error = 'No se pudo cargar la librería de Wacom'; return; }
  const S = st.sdk.STU;
  st.servicio = !!S.isServiceReady();
  if (!st.servicio) {
    st.error = 'No responde';
    if (++st.reintento % 5 === 0) { try { S.Reinitialize(); } catch (e) { } }   // cada ~15 s vuelve a intentar conectar
    st.wacom = false; return;
  }
  st.error = '';
  if (Date.now() - st.comprobado < 10000) return;
  st.comprobado = Date.now();
  try {
    const d = await conTiempo(S.getUsbDevices(), 4000);
    st.wacom = !!(d && d.length);
    const P = S.ProductId || {};
    const nombre = d && d.length ? Object.keys(P).find(k => P[k] === d[0].idProduct) : '';
    st.modelo = nombre ? nombre.replace('ProductId_', 'STU-') : '';
  } catch (e) { st.wacom = false; }
}

const latido = tomar => api('POST', '/api/firma/puesto/latido', { puesto: st.puesto, servicio: st.servicio, wacom: st.wacom, tomar, tipo: st.tipo });

async function atender(sol, prueba) {
  st.ocupado = true; st.actual = sol; st.resultado = null; st.inicioFirma = Date.now(); avisar();
  let res;
  try { res = st.tipo === 'pantalla' ? await capturarPantalla(sol, ctl) : await capturar(sol.textoWacom || sol.titulo, vista, ctl); }
  catch (e) { res = { resultado: e.ocupada ? 'ocupada' : 'error', detalle: e.message || String(e) }; }
  if (prueba) st.resultado = { txt: res.resultado === 'firmada' ? (st.tipo === 'pantalla' ? '✅ Prueba correcta: se puede firmar en este dispositivo.' : '✅ Prueba correcta: la Wacom funciona.') : res.resultado === 'cancelada' ? '✖️ Prueba cancelada.' : '⚠️ ' + (res.detalle || res.resultado), firma: res.firma };
  else if (res.resultado === 'anulada') st.resultado = { txt: '↩️ La firma «' + sol.titulo + '» la han anulado desde la app.' };
  else {
    const r = await api('POST', '/api/firma/puesto/' + sol.id + '/resultado', { resultado: res.resultado, firma: res.firma, detalle: res.detalle }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    st.resultado = { txt: !r.ok ? '⚠️ No se pudo devolver la firma: ' + (r.error || '') : res.resultado === 'firmada' ? '✅ Firma enviada: ' + sol.titulo
      : res.resultado === 'cancelada' ? '✖️ Cancelada: ' + sol.titulo : '⚠️ ' + (res.detalle || 'Error'), firma: r.ok ? res.firma : null };
  }
  st.actual = null; st.ocupado = false; st.comprobado = 0;
  avisar();
}

// Cada 3 s (desde el Worker): señal de vida y, si está libre, coge la siguiente firma.
// Mientras firma: señal de vida, mira si la han anulado y corta a los 6 min.
async function vuelta() {
  if (enVuelta || !st.enMarcha) return;
  enVuelta = true;
  try {
    if (st.ocupado) {
      if (!st.actual || !st.actual.id) return;
      if (Date.now() - st.inicioFirma > 6 * 60000 && ctl.abortar) { ctl.abortar('cancelada'); return; }
      latido(false).catch(() => {});
      const x = await api('GET', '/api/firma/solicitudes/' + st.actual.id).catch(() => null);
      if (x && x.ok && x.solicitud.estado !== 'en_curso' && ctl.abortar) ctl.abortar('anulada');
      return;
    }
    await comprobar();
    const r = await latido(true).catch(() => null);
    if (r && r.ok) { st.pendientes = r.pendientes; st.ultimas = r.ultimas || []; }
    avisar();
    if (r && r.ok && r.solicitud && st.enMarcha) atender(r.solicitud);   // sin esperar: las vueltas siguen vigilando la anulación
  } catch (e) { console.error(e); }
  finally { enVuelta = false; }
}

// Arranca el puesto en esta pestaña (lo llama la app al entrar si este PC está activado como puesto)
export async function arrancarPuesto(ctx) {
  if (ctx) ctxApp = ctx;
  if (st.enMarcha || st.relevo || !st.activo) return;
  st.parado = false;
  const empezar = () => { st.enMarcha = true; st.relevo = false; relojV = reloj(3000, vuelta); vuelta(); avisar(); };
  if (navigator.locks && navigator.locks.request) {
    st.relevo = true; avisar();   // espera su turno si otra pestaña ya es el puesto
    navigator.locks.request('reyman-puesto-firma', () => new Promise(res => { soltarLock = res; if (!st.activo || st.parado) { soltarLock = null; st.relevo = false; return res(); } empezar(); })).catch(() => {});
  } else empezar();
}
export function pararPuesto() {
  mantenerEncendida(false);
  if (ctl.abortar) ctl.abortar('cancelada');
  if (relojV) relojV.parar(); relojV = null;
  st.enMarcha = false; st.relevo = false; st.parado = true;
  if (soltarLock) { soltarLock(); soltarLock = null; }
  avisar();
}
export function activarPuesto(si, nombre, tipo) {
  if (si && tipo) { st.tipo = tipo === 'pantalla' ? 'pantalla' : 'wacom'; guardar(CLAVE_TIPO, st.tipo); st.comprobado = 0; }
  if (nombre) { st.puesto = String(nombre).trim().slice(0, 40) || st.puesto; guardar(CLAVE_NOMBRE, st.puesto); }
  st.activo = !!si; guardar(CLAVE_ACTIVO, si ? '1' : null);
  if (si) arrancarPuesto(); else pararPuesto();
  avisar();
}
export function cambiarNombre(n) { if (n && n.trim()) { st.puesto = n.trim().slice(0, 40); guardar(CLAVE_NOMBRE, st.puesto); avisar(); } }
export function cancelarActual() { if (ctl.abortar) ctl.abortar('cancelada'); }
// Comprobar sin ser puesto (para ver si este PC tiene SigCaptX y Wacom antes de activarlo)
export async function comprobarAhora() { st.comprobado = 0; await comprobar(); avisar(); }
export function probar() {
  if (st.ocupado) return;
  const nombre = (ctxApp && ctxApp.taller && ctxApp.taller.nombre) || 'App';
  atender({ id: 0, titulo: st.tipo === 'pantalla' ? 'Prueba de firma' : 'Prueba de la Wacom', texto: 'Firma de prueba: no se guarda en ningún sitio.', textoWacom: 'Prueba de firma · ' + nombre, firmante: '' }, true);
}
