// 📞 El teléfono dentro de la app (28/11/2026, propuesta aprobada por José).
// Cada sesión espera cambios de SU fijo (/api/llamadas/vivo, petición larga) y, cuando suena:
//  · ventanita pequeña en una esquina, que no tapa ni bloquea nada (se sigue trabajando en la app);
//  · «Ampliar» abre un panel lateral con todo: cliente, coches, OT abiertas, último presupuesto, cobros, historial y nota;
//  · contestar, pasar la llamada y colgar desde la app (lo hace OFICINA2 con telefono_app.ps1 v5);
//  · al colgar, «¿Qué quería?» para dejar la nota en la ficha o en la OT;
//  · en la cabecera, si los otros fijos están libres o hablando.
// Lo que sale y los botones se configuran en Llamadas → ⚙️ (administración). Cada usuario puede cambiar en su dispositivo
// la esquina, el pitido o no ver la ventanita (⚙️ dentro del panel).
import { esc, leer, guardar } from './lib.js';

const P = { pos: 'rey_tel_pos', son: 'rey_tel_sonido', off: 'rey_tel_off' };
const st = { ver: 0, d: null, ficha: new Map(), oculta: '', amplia: false, nota: null, notaHecha: 0, timer: null, parado: false, ctx: null, ultimoEstado: 'libre', orden: false };
const dormir = ms => new Promise(r => setTimeout(r, ms));
const $id = id => document.getElementById(id);
const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const fecha = s => s ? new Date(s).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const fh = s => s ? new Date(s).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const euros = n => Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const telBonito = n => /^[6789]\d{8}$/.test(n || '') ? n.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : (n || 'Número oculto');
const SVG_TEL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
const ESTADO = { sonando: 'Sonando en tu fijo', llamando: 'Llamando', hablando: 'En llamada' };
const ESTADO_OTRO = { libre: 'libre', sonando: 'sonando', llamando: 'llamando', hablando: 'hablando' };

export function arrancarTelefono(ctx) {
  if (st.ctx) return;
  st.ctx = ctx;
  bucle();
  document.addEventListener('click', alClic);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.amplia) { st.amplia = false; pintar(); } });
  setInterval(() => { if (!document.hidden) pintarCabecera(); }, 15000);
}

async function bucle() {
  const { api } = st.ctx;
  for (;;) {
    if (st.parado) return;
    const r = await api('GET', '/api/llamadas/vivo?espera=25&ver=' + st.ver).catch(() => null);
    if (!r || !r.ok) { await dormir(r && r.salir ? 60000 : 5000); continue; }
    st.ver = r.ver; st.d = r;
    try { await pintar(); } catch (e) { console.error('teléfono', e); }
    if (!r.mio && !(r.otros || []).length) await dormir(120000);        // sin fijo: se vuelve a mirar cada 2 min
  }
}

const cfg = () => (st.d && st.d.cfg) || {};
const pos = () => leer(P.pos) || cfg().posicion || 'abajo-derecha';
const conSonido = () => leer(P.son) != null ? leer(P.son) === '1' : !!cfg().sonido;
const claveDe = m => m ? (m.sonandoDesde || m.desde || 0) + '|' + (m.numero || '') : '';

async function fichaDe(numero) {
  if (!st.d || !st.d.veCliente) return null;
  const c = st.ficha.get(numero);
  if (c && Date.now() - c.en < 60000) return c.v;
  const r = await st.ctx.api('GET', '/api/llamadas/ficha?numero=' + encodeURIComponent(numero)).catch(() => null);
  const v = r && r.ok ? r : null;
  st.ficha.set(numero, { en: Date.now(), v });
  return v;
}

function pitido() {
  try {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const a = new A(), o = a.createOscillator(), g = a.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(a.destination); o.start();
    setTimeout(() => { o.frequency.value = 660; }, 180); setTimeout(() => { o.stop(); a.close(); }, 420);
  } catch (e) { /* sin sonido */ }
}

// ---------- cabecera: los otros fijos ----------
function pintarCabecera() {
  let el = $id('cabTel');
  const cab = $id('cab');
  if (!el && cab) { el = document.createElement('div'); el.id = 'cabTel'; el.className = 'cab cab-tel'; cab.after(el); }
  if (!el) return;
  const d = st.d || {}, otros = d.otros || [], m = d.mio;
  let h = otros.map(o => '<span class="cchip ' + (o.estado === 'libre' ? '' : 'tel-ocu') + '" title="' + esc(o.nombre + (o.de ? ' · ' + o.de : '')) + '">☎️ <b>' + esc((o.nombre || o.de || 'Fijo').split(' ')[0]) + '</b> ' +
    (o.dnd && o.estado === 'libre' ? 'no molestar' : ESTADO_OTRO[o.estado] || o.estado) + (o.estado === 'hablando' && o.desde ? ' ' + mmss(Date.now() - o.desde) : '') + '</span>').join('');
  if (m && m.dnd) h = '<button class="cchip tel-ocu" data-teldnd="0" title="Quitar «no molestar» de tu fijo">🔕 No molestar</button>' + h;
  el.innerHTML = h;
}

// ---------- pintar ----------
async function pintar() {
  pintarCabecera();
  const d = st.d || {}, m = d.mio, c = cfg();
  const off = leer(P.off) === '1' || c.activo === false;
  const enCurso = m && m.estado !== 'libre';
  if (m && m.estado === 'sonando' && st.ultimoEstado !== 'sonando' && conSonido() && !off) pitido();
  if (enCurso && claveDe(m) !== st.clave) { st.clave = claveDe(m); st.amplia = !!c.ampliarSola; st.notaTxt = ''; st.motivo = ''; }
  st.ultimoEstado = m ? m.estado : 'libre';
  clearInterval(st.timer);

  // al colgar: «¿Qué quería?»
  const col = d.colgada;
  if (!enCurso && col && col.id !== st.notaHecha) {
    if (c.notaAlColgar !== false && !off && col.duracion >= (Number(c.notaMinSeg) || 0)) { st.nota = col; if (!st.amplia) return pintarNota(); }
    else { st.notaHecha = col.id; st.ctx.api('POST', '/api/llamadas/colgada/olvidar', { id: col.id }).catch(() => {}); }
  }
  if (!enCurso) {
    if (st.amplia && st.nota) return pintarPanel(st.nota);
    quitar(); return;
  }
  if (off || st.oculta === claveDe(m)) { quitar(); return; }
  const f = m.numero ? await fichaDe(m.numero) : null;
  if (st.amplia) return pintarPanel(null, f);
  pintarPeque(m, f);
}

function quitar() { const a = $id('telPeque'); if (a) a.remove(); const b = $id('telPanel'); if (b) b.remove(); clearInterval(st.timer); }
function caja(id, cls) {
  let el = $id(id);
  if (!el) { el = document.createElement('aside'); el.id = id; document.body.appendChild(el); }
  el.className = cls; return el;
}
const nombreDe = (m, f) => {
  const q = (f && f.quien) || m.quien || {};
  if (q.nombre) return q.nombre + (q.contacto ? ' (' + q.contacto + ')' : '');
  return m.nombreTel || (m.numero ? 'Número desconocido' : 'Número oculto');
};
function etiquetas(m, f) {
  const q = (f && f.quien) || m.quien || {}, out = [];
  if (q.tipo === 'interno') out.push('<span class="tel-et">Interno</span>');
  if (q.tipo === 'proveedor') out.push('<span class="tel-et">Proveedor</span>');
  if (f && f.ots && f.ots[0]) out.push('<span class="tel-et amb">OT ' + esc(f.ots[0].num) + (f.ots[0].situacion ? ' · ' + esc(f.ots[0].situacion.toLowerCase()) : ' en el taller') + (f.ots.length > 1 ? ' (+' + (f.ots.length - 1) + ')' : '') + '</span>');
  if (f && f.cobros) out.push('<span class="tel-et roj">Pendiente de cobro: ' + euros(f.cobros.total) + '</span>');
  return out.join('');
}
const tiempoDe = m => m.estado === 'hablando' ? mmss(Date.now() - (m.desde || Date.now())) : mmss(Date.now() - (m.sonandoDesde || m.desde || Date.now()));
function relojEn(el, m) { st.timer = setInterval(() => { const x = el.querySelector('[data-telreloj]'); if (x) x.textContent = tiempoDe(m); }, 1000); }

function botonesLlamada(m, peque) {
  const b = cfg().botones || {}, ds = cfg().destinos || [], out = [];
  if (m.estado === 'sonando' && b.contestar) out.push('<button class="bt sec" data-telorden="contestar">Contestar</button>');
  if (m.estado === 'hablando' && b.pasar && ds.length) {
    if (peque) out.push('<button class="bt sec" data-telpasarmenu="1">Pasar a…</button>');
    else ds.forEach(x => out.push('<button class="bt sec" data-telorden="pasar" data-telnum="' + esc(x.numero) + '">Pasar a ' + esc(x.nombre) + '</button>'));
  }
  if (m.estado !== 'sonando' && b.colgar) out.push('<button class="bt sec tel-colgar" data-telorden="colgar">Colgar</button>');
  return out;
}

function pintarPeque(m, f) {
  const pa = $id('telPanel'); if (pa) pa.remove();
  const el = caja('telPeque', 'tel-peque ' + pos());
  el.setAttribute('aria-label', 'Llamada');
  const coche = f && f.coches && f.coches[0];
  const linea = [coche ? coche.vehiculo + ' · ' + coche.matricula : '', f && f.quien && f.quien.desde ? 'cliente desde ' + new Date(f.quien.desde).getFullYear() : ''].filter(Boolean).join(' · ');
  el.innerHTML = '<div class="tel-cab">' + SVG_TEL + '<span>' + esc(ESTADO[m.estado] || 'Llamada') + ' · <span data-telreloj>' + tiempoDe(m) + '</span></span><button class="tel-x" data-telocultar="1" aria-label="Ocultar">×</button></div>' +
    '<div class="tel-cuerpo"><div class="tel-nom"><b>' + esc(nombreDe(m, f)) + '</b><small>' + esc(telBonito(m.numero)) + '</small></div>' +
    (linea ? '<div class="tel-lin">' + esc(linea) + '</div>' : '') + '<div class="tel-ets">' + etiquetas(m, f) + '</div>' +
    '<div class="tel-bts"><button class="bt pri" data-telampliar="1">Ampliar</button>' + botonesLlamada(m, true).slice(0, 2).join('') + '</div>' +
    '<div class="tel-menu hide" data-telmenu>' + (cfg().destinos || []).map(x => '<button class="bt sec mini" data-telorden="pasar" data-telnum="' + esc(x.numero) + '">' + esc(x.nombre) + '</button>').join('') + '</div></div>';
  relojEn(el, m);
}

function filaHist(h) {
  const tipo = h.tipo === 'perdida' ? '<span style="color:var(--rojo)">Perdida</span>' : h.tipo === 'saliente' ? '<span style="color:var(--acc)">Saliente</span>' : '<span style="color:var(--verde)">Entrante</span>';
  const dur = h.duracion != null ? mmss(h.duracion * 1000) : h.tipo === 'saliente' && h.resultado === 'no_contesta' ? 'no contestó' : '—';
  const txt = h.tipo === 'perdida' ? (h.devuelta ? 'Devuelta por ' + (h.devuelta.por || '—') + ' el ' + fh(h.devuelta.en) : 'Sin devolver') : [h.de, [h.motivo, h.nota].filter(Boolean).join(': ')].filter(Boolean).join(' · ');
  return '<div class="tel-hf"><span>' + fh(h.cuando) + '</span><span>' + tipo + '</span><span>' + dur + '</span><span>' + esc(txt) + '</span></div>';
}

function bloqueNota(regId, f) {
  if (!regId) return '<small style="color:var(--mut)">La nota se puede apuntar en cuanto se conteste la llamada.</small>';
  const ots = (f && f.ots) || [];
  return '<div class="tel-chips">' + (cfg().motivos || []).map(x => '<button class="tel-chip' + (st.motivo === x ? ' on' : '') + '" data-telmotivo="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div>' +
    '<label class="tel-lbl" for="telNota">Nota</label><textarea id="telNota" rows="2" placeholder="Qué quería, qué se le ha dicho…">' + esc(st.notaTxt || '') + '</textarea>' +
    '<div class="tel-bts">' + ots.slice(0, 3).map(o => '<button class="bt pri" data-telguardar="' + esc(o.ref) + '">Guardar en OT ' + esc(o.num) + '</button>').join('') +
    '<button class="bt ' + (ots.length ? 'sec' : 'pri') + '" data-telguardar="">Guardar en la ficha</button></div>';
}

function pintarPanel(colgada, f) {
  const m = colgada ? { estado: 'libre', numero: colgada.numero, quien: colgada.quien, nombreTel: colgada.nombre, regId: colgada.id } : st.d.mio;
  const el = caja('telPanel', 'tel-panel');
  const pq = $id('telPeque'); if (pq) pq.remove();
  const go = async () => {
    const fi = f || (m.numero ? await fichaDe(m.numero) : null);
    const q = (fi && fi.quien) || m.quien || {}, v = cfg().ventana || {};
    const sec = (tit, cuerpo, cls = '') => '<section class="tel-sec ' + cls + '"><h4>' + tit + '</h4>' + cuerpo + '</section>';
    let h = '<div class="tel-pcab"><div><small>' + (colgada ? 'Llamada terminada · ' + mmss((colgada.duracion || 0) * 1000) : esc(ESTADO[m.estado] || '') + ' · <span data-telreloj>' + tiempoDe(m) + '</span>') + '</small>' +
      '<div class="tel-ptit">' + esc(nombreDe(m, fi)) + ' <span>· ' + esc(telBonito(m.numero)) + '</span></div></div>' +
      '<button class="bt sec mini" data-telpref="1" aria-label="Ajustes de la ventanita">⚙️</button><button class="bt sec mini" data-telreducir="1">' + (colgada ? 'Cerrar' : 'Reducir') + '</button></div>';
    const bts = colgada ? [] : botonesLlamada(m, false);
    if (q.clienteId) bts.push('<button class="bt sec" data-telcli="' + q.clienteId + '">Abrir ficha</button>');
    if (st.ctx.modulos.some(x => x.id === 'citas')) bts.push('<button class="bt sec" data-telir="citas">Nueva cita</button>');
    if (bts.length) h += '<div class="tel-pbts">' + bts.join('') + '</div>';
    h += '<div class="tel-pcuerpo">';
    if (!fi && st.d.veCliente === false) h += '<div class="vacio">No tienes permiso para ver los datos del cliente.</div>';
    if (q.observaciones) h += '<div class="fnota">' + esc(q.observaciones) + '</div>';
    if (fi && q.clienteId) {
      h += '<div class="tel-grid">';
      if (v.coches) h += sec('Coches', fi.coches.length ? fi.coches.map(c => '<button class="tel-fila" data-telcoche="' + esc(c.matricula) + '"><span class="plate">' + esc(c.matricula) + '</span> ' + esc(c.vehiculo) +
        '<small>' + esc([c.km ? Number(c.km).toLocaleString('es-ES') + ' km' : '', c.itv ? 'última ITV ' + fecha(c.itv) : ''].filter(Boolean).join(' · ')) + '</small></button>').join('') : '<small>Sin coches.</small>');
      if (v.ots) h += sec('OT abiertas', fi.ots.length ? fi.ots.map(o => '<button class="tel-fila" data-telot="' + esc(o.ref) + '"><b>OT ' + esc(o.num) + '</b> · ' + esc(o.averia || o.matricula) +
        '<small>' + esc([o.situacion, o.matricula, o.entrada ? 'entró el ' + fecha(o.entrada) : '', o.prevista ? 'prevista ' + fecha(o.prevista) : ''].filter(Boolean).join(' · ')) + '</small></button>').join('') : '<small>Ninguna.</small>');
      if (v.presupuesto) h += sec('Último presupuesto', fi.presupuesto ? '<div>' + esc(fi.presupuesto.numero) + (fi.presupuesto.ot ? ' · OT ' + esc(fi.presupuesto.ot) : '') + '</div><small>' +
        esc([fecha(fi.presupuesto.fecha), fi.presupuesto.estado, fi.presupuesto.total != null ? euros(fi.presupuesto.total) : ''].filter(Boolean).join(' · ')) + '</small>' : '<small>Ninguno.</small>');
      if (v.cobros) h += sec('Pendiente de cobro', fi.cobros ? '<div>' + euros(fi.cobros.total) + ' · ' + fi.cobros.n + (fi.cobros.n === 1 ? ' recibo' : ' recibos') + '</div><small>' + (fi.cobros.vencimiento ? 'vence o venció el ' + fecha(fi.cobros.vencimiento) : '') + '</small>' : '<small>Nada pendiente.</small>', fi.cobros ? 'roj' : '');
      h += '</div>';
    }
    if (fi) {
      if (v.historial) h += sec('Historial de llamadas', fi.historial.length ? fi.historial.map(filaHist).join('') : '<small>Es la primera vez que llama.</small>', 'ancha');
    }
    if (m.regId || colgada) h += sec('Nota de esta llamada', bloqueNota(m.regId, fi), 'ancha');
    h += '</div>';
    el.innerHTML = h;
    if (!colgada) relojEn(el, m);
  };
  return go();
}

function pintarNota() {
  const pa = $id('telPanel'); if (pa) pa.remove();
  const col = st.nota, el = caja('telPeque', 'tel-peque ' + pos());
  const go = async () => {
    const f = col.numero ? await fichaDe(col.numero) : null;
    el.innerHTML = '<div class="tel-cab fin">' + SVG_TEL + '<span>Llamada terminada · ' + mmss((col.duracion || 0) * 1000) + '</span><button class="tel-x" data-telnotano="1" aria-label="Cerrar">×</button></div>' +
      '<div class="tel-cuerpo"><div class="tel-nom"><b>' + esc(nombreDe({ numero: col.numero, quien: col.quien, nombreTel: col.nombre }, f)) + '</b><small>' + esc(telBonito(col.numero)) + '</small></div>' +
      '<div class="tel-lbl">¿Qué quería?</div>' + bloqueNota(col.id, f).replace('<div class="tel-bts">', '<div class="tel-bts"><button class="bt sec" data-telnotano="1">Ahora no</button>') +
      '<button class="tel-link" data-telampliar="1">Ver todo</button></div>';
  };
  return go();
}

// ---------- órdenes al teléfono ----------
async function orden(accion, numero) {
  const { api, toast } = st.ctx;
  if (st.orden) return; st.orden = true;
  try {
    const r = await api('POST', '/api/llamadas/orden', { accion, numero }).catch(() => null);
    if (!r || !r.ok) return toast((r && r.error) || 'No se pudo', 'err');
    toast({ contestar: 'Contestando…', colgar: 'Colgando…', pasar: 'Pasando la llamada…', noMolestarSi: 'Poniendo «no molestar»…', noMolestarNo: 'Quitando «no molestar»…' }[accion] || 'Hecho');
    for (let i = 0; i < 8; i++) {
      await dormir(1200);
      const e = await api('GET', '/api/telefono/llamar/' + r.id).catch(() => null);
      if (!e || !e.ok) continue;
      if (e.estado === 'hecha') return toast(accion === 'pasar' ? 'Llamada pasada' : accion === 'contestar' ? 'Descuelga el auricular o habla por el manos libres' : 'Hecho');
      if (e.estado === 'error') return toast('⚠️ ' + (e.error || 'El teléfono no lo ha hecho'), 'err');
      if (e.estado === 'caducada') return toast('⚠️ No llegó a tiempo al teléfono', 'err');
    }
    toast('⚠️ OFICINA2 no ha recogido la orden (¿telefono_app.ps1 v5 en marcha?)', 'err');
  } finally { st.orden = false; }
}

async function guardarNota(regId, otRef) {
  const { api, toast } = st.ctx;
  const ta = $id('telNota'), nota = ta ? ta.value.trim() : '';
  const r = await api('POST', '/api/llamadas/registro/' + regId + '/nota', { motivo: st.motivo || '', nota, ot_ref: otRef || null }).catch(() => null);
  if (!r || !r.ok) return toast((r && r.error) || 'No se pudo guardar la nota', 'err');
  toast(otRef ? 'Nota guardada en la OT' : 'Nota guardada en la ficha');
  st.notaHecha = regId; st.nota = null; st.motivo = ''; st.notaTxt = '';
  for (const k of st.ficha.keys()) st.ficha.delete(k);
  if (!st.d.mio || st.d.mio.estado === 'libre') { st.amplia = false; quitar(); } else pintar();
}

function preferencias() {
  const capa = document.createElement('div'); capa.className = 'pa-hoja'; capa.style.zIndex = 60;
  const p = pos();
  capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">⚙️ La ventanita del teléfono (en este dispositivo)</h3><button class="bt sec mini" data-px="1">✕</button></div>' +
    '<label>Esquina<select data-ppos>' + [['abajo-derecha', 'Abajo a la derecha'], ['abajo-izquierda', 'Abajo a la izquierda'], ['arriba-derecha', 'Arriba a la derecha'], ['arriba-izquierda', 'Arriba a la izquierda']]
      .map(([v, t]) => '<option value="' + v + '"' + (p === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
    '<label class="chk"><input type="checkbox" data-pson' + (conSonido() ? ' checked' : '') + '> Pitido en la app cuando suena</label>' +
    '<label class="chk"><input type="checkbox" data-poff' + (leer(P.off) === '1' ? ' checked' : '') + '> No enseñar la ventanita en este dispositivo</label>' +
    '<button class="bt pri" data-pok="1" style="width:100%;margin-top:10px">Guardar</button></div>';
  capa.addEventListener('click', e => {
    if (e.target === capa || e.target.closest('[data-px]')) return capa.remove();
    if (!e.target.closest('[data-pok]')) return;
    guardar(P.pos, capa.querySelector('[data-ppos]').value);
    guardar(P.son, capa.querySelector('[data-pson]').checked ? '1' : '0');
    guardar(P.off, capa.querySelector('[data-poff]').checked ? '1' : null);
    capa.remove(); st.ctx.toast('Guardado en este dispositivo'); pintar();
  });
  document.body.appendChild(capa);
}

// ---------- clics ----------
async function alClic(e) {
  const t = e.target.closest && e.target.closest('[data-telocultar],[data-telampliar],[data-telreducir],[data-telorden],[data-telpasarmenu],[data-telmotivo],[data-telguardar],[data-telnotano],[data-telcli],[data-telir],[data-telot],[data-telcoche],[data-telpref],[data-teldnd]');
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const ta = $id('telNota'); if (ta) st.notaTxt = ta.value;
  const ds = t.dataset, m = st.d && st.d.mio;
  if (ds.telocultar) { st.oculta = claveDe(m); return quitar(); }
  if (ds.telampliar) { st.amplia = true; return st.nota && (!m || m.estado === 'libre') ? pintarPanel(st.nota) : pintar(); }
  if (ds.telreducir) { st.amplia = false; if (st.nota && (!m || m.estado === 'libre')) { quitar(); return pintarNota(); } return pintar(); }
  if (ds.telpasarmenu) { const mn = t.closest('aside').querySelector('[data-telmenu]'); if (mn) mn.classList.toggle('hide'); return; }
  if (ds.telorden) return orden(ds.telorden, ds.telnum || '');
  if (ds.teldnd != null) return orden(ds.teldnd === '1' ? 'noMolestarSi' : 'noMolestarNo');
  if (ds.telmotivo != null) { st.motivo = st.motivo === ds.telmotivo ? '' : ds.telmotivo; t.closest('.tel-chips').querySelectorAll('.tel-chip').forEach(b => b.classList.toggle('on', b.dataset.telmotivo === st.motivo)); return; }
  if (ds.telguardar != null) { const id = (st.nota && (!m || m.estado === 'libre')) ? st.nota.id : m && m.regId; if (id) return guardarNota(id, ds.telguardar); return; }
  if (ds.telnotano) { const id = st.nota && st.nota.id; st.notaHecha = id; st.nota = null; st.amplia = false; quitar(); if (id) st.ctx.api('POST', '/api/llamadas/colgada/olvidar', { id }).catch(() => {}); return; }
  // al ir a otra pantalla, el panel se hace pequeño para no taparla
  if (ds.telcli || ds.telir || ds.telot || ds.telcoche) { st.amplia = false; if (st.nota && (!m || m.estado === 'libre')) { quitar(); pintarNota(); } else pintar(); }
  if (ds.telcli) { const h = '#/clientes/' + ds.telcli; if (location.hash === h) location.hash = '#/clientes'; setTimeout(() => { location.hash = h; }, 0); return; }
  if (ds.telir) { location.hash = '#/' + ds.telir; return; }
  if (ds.telot) { location.hash = '#/taller/ot/' + encodeURIComponent(ds.telot); return; }
  if (ds.telcoche) { const { hojaHistorialCoche } = await import('./historial-coche.js'); return hojaHistorialCoche(st.ctx, ds.telcoche, { docs: true }); }
  if (ds.telpref) return preferencias();
}
