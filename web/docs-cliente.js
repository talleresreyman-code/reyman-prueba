// Enviar al cliente por WhatsApp sus documentos (OR, presupuesto, albarán, factura) desde la ficha de la OT.
// Los PDF salen de la carpeta del cliente en OneDrive; n8n decide si va el PDF solo (ventana de 24 h abierta)
// o con la plantilla aprobada documento_cliente.
const TIPOS = { OR: ['🧾', 'OR'], PRE: ['💶', 'Presupuestos'], ALB: ['📦', 'Albaranes'], FACT: ['🧮', 'Facturas'], OTRO: ['📄', 'Otros'] };
const kb = n => !n ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const fecha = s => s ? new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export async function hojaDocsCliente({ api, toast, esc }, o) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  document.body.appendChild(capa);
  const st = { d: null, filtro: 'ota', enviados: new Set() };
  const cerrar = () => capa.remove();
  const base = '/api/taller/' + encodeURIComponent(o.id) + '/docs-cliente';

  function fila(a) {
    const t = TIPOS[a.tipo] || TIPOS.OTRO;
    const env = st.enviados.has(a.id);
    return '<div class="pa-fila"><span class="bi-ic">' + t[0] + '</span><div class="pa-info"><b>' + esc(a.nombre.replace(/\.pdf$/i, '')) + (a.deEstaOT ? ' <span class="pa-et pend">Esta OT</span>' : '') + (env ? ' <span class="pa-et ok">Enviado</span>' : '') + '</b>' +
      '<small>' + fecha(a.fecha) + (a.bytes ? ' · ' + kb(a.bytes) : '') + '</small></div><div class="bi-bts">' +
      '<a class="bt sec" href="' + base + '/' + encodeURIComponent(a.id) + '/ver?n=' + encodeURIComponent(a.nombre) + '" target="_blank" rel="noopener" title="Ver">👁</a>' +
      '<button class="bt pri" data-dcenv="' + esc(a.id) + '"' + (st.d.movil ? '' : ' disabled') + '>📤 Enviar</button></div></div>';
  }

  function pintar() {
    const d = st.d;
    const de = d.archivos.filter(a => a.deEstaOT);
    if (st.filtro === 'ota' && !de.length) st.filtro = 'todos';
    const lista = d.archivos.filter(a => st.filtro === 'todos' || (st.filtro === 'ota' ? a.deEstaOT : a.tipo === st.filtro));
    const chip = (k, t, n) => n ? '<button class="chip' + (st.filtro === k ? ' on' : '') + '" data-dcf="' + k + '">' + t + ' · ' + n + '</button>' : '';
    capa.innerHTML = '<div><h3>📤 Enviar al cliente</h3><small style="color:var(--mut)">OT ' + esc(String(d.num).replace(/^1-A-/, '')) + ' · ' + esc(d.cliente) + '</small>' +
      (d.movil ? '<div class="bi-otfija">📱 WhatsApp a +' + esc(d.movil) + '</div>' : '<div class="bi-otfija" style="color:var(--rojo,#c0392b)">⚠️ La OT no tiene móvil del cliente en GemiCar: no se puede enviar.</div>') +
      '<div class="chips" style="margin-top:10px">' + chip('ota', '🧾 De esta OT', de.length) + chip('todos', 'Todos', d.archivos.length) +
      Object.keys(TIPOS).map(k => chip(k, TIPOS[k][0] + ' ' + TIPOS[k][1], d.archivos.filter(a => a.tipo === k).length)).join('') + '</div>' +
      '<div style="margin:10px 0">' + (lista.length ? lista.map(fila).join('') : '<div class="vacio" style="padding:16px"><b>📂</b>' + (d.carpetas.length ? 'No hay PDF en la carpeta del cliente.' : 'No existe la carpeta del cliente en OneDrive (CLIENTES del año en curso).') + '</div>') + '</div>' +
      '<div class="ay-pie">Si el cliente ha escrito en las últimas 24 h le llega el PDF tal cual; si no, con el mensaje «Hola, le enviamos adjunto el documento… de Talleres Reyman». Queda apuntado en las notas de la OT.</div>' +
      '<button class="bt sec" data-dccerrar="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
  }

  async function cargar() {
    capa.innerHTML = '<div><div class="vacio">Buscando los documentos del cliente…</div></div>';
    const r = await api('GET', base).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div><button class="bt sec" data-dccerrar="1" style="width:100%">Cerrar</button></div>'; return; }
    st.d = r; pintar();
  }

  capa.addEventListener('click', async e => {
    if (e.target === capa) return cerrar();
    const t = e.target.closest('[data-dccerrar],[data-dcf],[data-dcenv]'); if (!t) return;
    if (t.dataset.dccerrar) return cerrar();
    if (t.dataset.dcf) { st.filtro = t.dataset.dcf; return pintar(); }
    const a = st.d.archivos.find(x => x.id === t.dataset.dcenv); if (!a) return;
    const ya = st.enviados.has(a.id) ? '\n\nYa se lo has enviado hace un momento.' : '';
    if (!confirm('¿Enviar «' + a.nombre.replace(/\.pdf$/i, '') + '» a ' + st.d.cliente + ' por WhatsApp (+' + st.d.movil + ')?' + ya)) return;
    t.disabled = true; t.textContent = 'Enviando…';
    const r = await api('POST', base + '/enviar', { file_id: a.id, nombre: a.nombre }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { t.disabled = false; t.textContent = '📤 Enviar'; return toast(r.error || 'No se pudo enviar'); }
    st.enviados.add(a.id); toast(r.msg || 'Enviado'); pintar();
  });
  cargar();
}
