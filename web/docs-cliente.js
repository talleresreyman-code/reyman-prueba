// Enviar al cliente por WhatsApp sus documentos (OR, presupuesto, albarán, factura) desde la ficha de la OT.
// 01/12/2026: salen de la app (archivo de documentos). La carpeta del cliente en OneDrive solo se abre a petición,
// para documentos antiguos de GemiCar. n8n decide si va el PDF solo (ventana de 24 h abierta) o con la plantilla documento_cliente.
const TIPOS = { OR: ['🧾', 'OR'], PRE: ['💶', 'Presupuestos'], ALB: ['📦', 'Albaranes'], FACT: ['🧮', 'Facturas'], OTRO: ['📄', 'Otros'] };
const kb = n => !n ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const fecha = s => s ? new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

import { elegirEnvio } from './elegir-envio.js';
import { botonesDoc } from './imprimir.js';

export async function hojaDocsCliente({ api, toast, esc }, o) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  document.body.appendChild(capa);
  const st = { d: null, filtro: 'ota', enviados: new Set(), app: [], tel: { telefonos: [], emails: [], movil: '', cliente: '' }, carpeta: false, cargandoCarpeta: false, errCarpeta: '' };
  const cerrar = () => capa.remove();
  const base = '/api/taller/' + encodeURIComponent(o.id) + '/docs-cliente';

  function fila(a) {
    const t = TIPOS[a.tipo] || TIPOS.OTRO;
    const env = st.enviados.has(a.id);
    return '<div class="pa-fila"><span class="bi-ic">' + t[0] + '</span><div class="pa-info"><b>' + esc(a.nombre.replace(/\.pdf$/i, '')) + (a.deEstaOT ? ' <span class="pa-et pend">Esta OT</span>' : '') + (env ? ' <span class="pa-et ok">Enviado</span>' : '') + '</b>' +
      '<small>' + fecha(a.fecha) + (a.bytes ? ' · ' + kb(a.bytes) : '') + '</small></div><div class="bi-bts">' +
      '<a class="bt sec" href="' + base + '/' + encodeURIComponent(a.id) + '/ver?n=' + encodeURIComponent(a.nombre) + '" target="_blank" rel="noopener" title="Ver">👁</a>' +
      '<button class="bt pri" data-dcenv="' + esc(a.id) + '">📤 Enviar</button></div></div>';
  }

  function filaApp(a) {
    const env = st.enviados.has('app:' + a.clave);
    return '<div class="pa-fila"><span class="bi-ic">✨</span><div class="pa-info"><b>' + esc(a.t) + (env ? ' <span class="pa-et ok">Enviado</span>' : '') + '</b><small>' + esc(a.sub || '') + (a.aceptar ? ' · va con enlace para que lo acepte' : '') + '</small></div><div class="bi-bts">' +
      botonesDoc(a.url, '👁') + '<button class="bt pri" data-dcapp="' + esc(a.clave) + '">' + (a.aceptar ? '📤 Enviar para aceptar' : '📤 Enviar') + '</button></div></div>';
  }
  function pintarCarpeta() {
    const d = st.d;
    if (st.cargandoCarpeta) return '<div class="vacio" style="padding:12px">Buscando en la carpeta del cliente…</div>';
    if (st.errCarpeta) return '<div class="vacio" style="padding:12px"><b>⚠️</b>' + esc(st.errCarpeta) + '</div>';
    if (!d) return '';
    const de = d.archivos.filter(a => a.deEstaOT);
    if (st.filtro === 'ota' && !de.length) st.filtro = 'todos';
    const lista = d.archivos.filter(a => st.filtro === 'todos' || (st.filtro === 'ota' ? a.deEstaOT : a.tipo === st.filtro));
    const chip = (k, t, n) => n ? '<button class="chip' + (st.filtro === k ? ' on' : '') + '" data-dcf="' + k + '">' + t + ' · ' + n + '</button>' : '';
    return '<div class="chips" style="margin-top:10px">' + chip('ota', '🧾 De esta OT', de.length) + chip('todos', 'Todos', d.archivos.length) +
      Object.keys(TIPOS).map(k => chip(k, TIPOS[k][0] + ' ' + TIPOS[k][1], d.archivos.filter(a => a.tipo === k).length)).join('') + '</div>' +
      '<div style="margin:10px 0">' + (lista.length ? lista.map(fila).join('') : '<div class="vacio" style="padding:16px"><b>📂</b>' + (d.carpetas.length ? 'No hay PDF en la carpeta del cliente.' : 'No existe la carpeta del cliente en OneDrive (CLIENTES del año en curso).') + '</div>') + '</div>';
  }
  function pintar() {
    const tl = st.tel;
    capa.innerHTML = '<div><h3>📤 Enviar al cliente</h3><small style="color:var(--mut)">OT ' + esc(String(o.num || o.ot || '').replace(/^1-A-/, '')) + ' · ' + esc(tl.cliente || o.cliente || '') + '</small>' +
      (tl.movil ? '<div class="bi-otfija">📱 WhatsApp a +' + esc(tl.movil) + ' · al enviar eliges WhatsApp o correo</div>' : '<div class="bi-otfija" style="color:var(--rojo,#c0392b)">⚠️ La OT no tiene móvil del cliente: al enviar, escribe el teléfono.</div>') +
      '<div class="pa-cat" style="margin-top:12px">📄 Documentos de la OT</div>' +
      (st.app.length ? st.app.map(filaApp).join('') : '<div class="vacio" style="padding:12px">Esta OT aún no tiene documentos en la app.</div>') +
      '<div class="pa-cat" style="margin-top:12px">📂 Documentos antiguos de GemiCar</div>' +
      (st.carpeta ? pintarCarpeta() : '<button class="bt sec" data-dccarpeta="1" style="width:100%">Ver la carpeta del cliente en OneDrive</button>') +
      '<div class="ay-pie">Los documentos salen de la app, siempre con su última versión. Si el cliente ha escrito en las últimas 24 h le llega el PDF tal cual; si no, con el mensaje «Hola, le enviamos adjunto el documento… de Talleres Reyman». Los presupuestos pendientes van con el enlace para que el cliente los acepte (entero o por trabajos); su respuesta te llega en Avisos. Queda apuntado en las notas de la OT.</div>' +
      '<button class="bt sec" data-dccerrar="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
  }

  async function cargar() {
    capa.innerHTML = '<div><div class="vacio">Buscando los documentos de la OT…</div></div>';
    const [ap, tl] = await Promise.all([api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/imprimibles').catch(() => ({ ok: false })),
      api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/documentos/telefonos').catch(() => ({ ok: false }))]);
    if (!ap || !ap.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc((ap && ap.error) || 'No se pudo cargar') + '</div><button class="bt sec" data-dccerrar="1" style="width:100%">Cerrar</button></div>'; return; }
    st.app = ap.documentos.filter(x => x.clave);
    if (tl && tl.ok) st.tel = tl;
    pintar();
  }
  async function cargarCarpeta() {
    st.carpeta = true; st.cargandoCarpeta = true; pintar();
    const r = await api('GET', base).catch(() => ({ ok: false, error: 'Sin conexión' }));
    st.cargandoCarpeta = false;
    if (!r.ok) st.errCarpeta = r.error || 'No se pudo abrir la carpeta'; else st.d = r;
    pintar();
  }

  capa.addEventListener('click', async e => {
    if (e.target === capa) return cerrar();
    const t = e.target.closest('[data-dccerrar],[data-dcf],[data-dcenv],[data-dcapp],[data-dccarpeta]'); if (!t) return;
    if (t.dataset.dccerrar) return cerrar();
    if (t.dataset.dccarpeta) return cargarCarpeta();
    if (t.dataset.dcf) { st.filtro = t.dataset.dcf; return pintar(); }
    if (t.dataset.dcapp) {
      const a = st.app.find(x => x.clave === t.dataset.dcapp); if (!a) return;
      // presupuesto de la app: repaso antes de enviarlo
      if (/^pre:\d+$/.test(a.clave)) { const { repasoAntesDeEnviar } = await import('./repaso-pre.js'); if (!(await repasoAntesDeEnviar({ api, esc, toast }, a.clave.slice(4)))) return; }
      const ya = st.enviados.has('app:' + a.clave) ? '\n\nYa se lo has enviado hace un momento.' : '';
      // 04/12/2026: por WhatsApp o por correo
      const dest = await elegirEnvio({ esc, titulo: '«' + a.t + '» a ' + (st.tel.cliente || 'el cliente') + ya, telefonos: st.tel.telefonos || [], emails: st.tel.emails || [] });
      if (!dest) return;
      const cuerpo = dest.canal === 'correo' ? { clave: a.clave, canal: 'correo', email: dest.email } : { clave: a.clave, telefono: dest.telefono };
      t.disabled = true; t.textContent = 'Enviando…';
      let r = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/documentos/enviar', cuerpo).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok && r.confirmar && confirm(r.error + '\n\n¿Enviarlo igualmente' + (dest.canal === 'correo' ? ' por correo?' : ' por WhatsApp?'))) r = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/documentos/enviar', Object.assign({ confirmar: true }, cuerpo)).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { t.disabled = false; t.textContent = a.aceptar ? '📤 Enviar para aceptar' : '📤 Enviar'; return r.confirmar ? null : toast(r.error || 'No se pudo enviar'); }
      st.enviados.add('app:' + a.clave); toast(r.msg || 'Enviado'); return pintar();
    }
    const a = st.d.archivos.find(x => x.id === t.dataset.dcenv); if (!a) return;
    const ya = st.enviados.has(a.id) ? '\n\nYa se lo has enviado hace un momento.' : '';
    const dest = await elegirEnvio({ esc, titulo: '«' + a.nombre.replace(/\.pdf$/i, '') + '» a ' + (st.tel.cliente || st.d.cliente) + ya, telefonos: st.tel.telefonos || st.d.telefonos || [], emails: st.tel.emails || [] });
    if (!dest) return;
    t.disabled = true; t.textContent = 'Enviando…';
    const r = await api('POST', base + '/enviar', Object.assign({ file_id: a.id, nombre: a.nombre }, dest.canal === 'correo' ? { canal: 'correo', email: dest.email } : { telefono: dest.telefono })).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { t.disabled = false; t.textContent = '📤 Enviar'; return toast(r.error || 'No se pudo enviar'); }
    st.enviados.add(a.id); toast(r.msg || 'Enviado'); pintar();
  });
  cargar();
}
