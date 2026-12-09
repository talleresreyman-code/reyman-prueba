// Expediente de la OT (24/11/2026): documentos con todas sus versiones, respuestas del cliente (presupuestos y ampliaciones
// con medio, fecha, IP, versión aceptada y justificante), fotos y vídeos por momento y la procedencia de las piezas.
// Solo lectura. Botón «Índice en PDF» para entregarlo ante una reclamación.
const MOM = { recepcion: '🚗 Recepción', diagnostico: '🔍 Diagnóstico', final: '✅ Final', '': '📷 Sin momento' };
const dia = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

export async function hojaExpediente({ api, esc, toast }, o) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
  document.body.appendChild(capa);
  capa.innerHTML = '<div><h3>🗂️ Expediente · OT ' + esc(o.num || '') + '</h3><div class="vacio">Cargando…</div></div>';
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-exc]')) return capa.remove();
    const b = e.target.closest('[data-exalb]');
    if (b) { const { verAlbaranProv } = await import('./albaran-prov.js'); verAlbaranProv({ api, esc, toast }, b.dataset.exalb); }
  });
  const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/expediente').catch(() => null);
  if (!r || !r.ok) { toast((r && r.error) || 'No se pudo abrir el expediente'); return capa.remove(); }
  const fila = (izq, sub, der = '') => '<div class="fila"><div class="n"><b>' + izq + '</b><small>' + sub + '</small></div>' + der + '</div>';
  const ver = (url, t = '📄') => url ? '<a class="bt sec mini" href="' + esc(url) + '" target="_blank" rel="noopener">' + t + '</a>' : '';
  const sec = (t, filas, vacio) => '<div class="asis-cab"><h3>' + t + '</h3></div><div class="lista">' + (filas.length ? filas.join('') : '<div class="vacio" style="padding:10px">' + vacio + '</div>') + '</div>';

  const docs = r.documentos.map(d => fila(esc(d.nombre + ' ' + d.numero) + ' <small>v' + d.version + (d.borrado ? ' · anulado' : '') + '</small>',
    esc(dia(d.creado)) + (d.firmado ? ' · ✍️ firmado' : '') + (d.enviado ? ' · 📤 enviado ' + esc(dia(d.enviado)) : '') + '<br><code style="font-size:10px;word-break:break-all">' + esc(d.sha256) + '</code>', ver(d.url)));
  const resp = r.respuestas.map(a => fila((a.tipo === 'ampliacion' ? '🔎 Ampliación ' : '📋 Presupuesto ') + esc(a.presupuesto) + ' · ' + esc(a.estadoTxt),
    [a.respondido ? esc(a.medio) + ' · ' + esc(dia(a.respondido)) : 'Enviado ' + esc(dia(a.enviado || a.creado)) + (a.visto ? ' · visto ' + esc(dia(a.visto)) : ' · sin abrir'),
     [a.nombre, a.telefono ? '+' + a.telefono : '', a.ip ? 'IP ' + a.ip : ''].filter(Boolean).map(esc).join(' · '),
     a.aceptaCondiciones ? '☑ aceptó las condiciones' : '',
     a.documentos.length ? 'Versión: ' + a.documentos.map(d => esc((d.numero || '') + ' v' + (d.version || 1))).join(', ') : '',
     a.justificante ? '🧾 Justificante ' + (a.justificanteEnviado === 'enviado' ? 'enviado por WhatsApp' : a.justificanteEnviado ? '(' + esc(a.justificanteEnviado) + ')' : '') : ''].filter(Boolean).join('<br>'),
    ver(a.justificante, '🧾')));
  const grupos = {};
  r.medios.forEach(m => (grupos[m.momento] = grupos[m.momento] || []).push(m));
  const med = Object.keys(MOM).filter(k => grupos[k]).map(k => '<div style="margin:6px 0 2px"><b>' + MOM[k] + '</b> <small style="color:var(--mut)">(' + grupos[k].length + ')</small></div><div class="am-med">' +
    grupos[k].map(m => '<a href="' + esc(m.enlace) + '" target="_blank" rel="noopener" style="position:relative;display:block;aspect-ratio:1;border-radius:8px;overflow:hidden;background:#1F2732">' +
      (m.mini ? '<img src="' + esc(m.mini) + '" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">' : '') + (m.tipo === 'video' ? '<i style="position:absolute;inset:0;display:grid;place-items:center;color:#fff;font-style:normal">▶</i>' : '') + '</a>').join('') + '</div>').join('');
  const piezas = r.piezas.map(p => fila(esc(p.referencia + ' · ' + p.descripcion), esc(p.unidades + ' ud · ' + p.proveedor + ' · albarán ' + p.albaran + (p.fecha ? ' (' + p.fecha + ')' : '')) + '<br>' +
    (p.factura ? 'Factura del proveedor ' + esc(p.factura) : p.facturaFoto ? 'Factura escaneada en la app' : '<span style="color:var(--naranja,#b65c00)">Factura del proveedor pendiente</span>'),
    (p.albaranId ? '<button class="bt sec mini" data-exalb="' + p.albaranId + '">📄 Albarán</button>' : '') + ver(p.escaneado, '🧾') + ver(p.facturaFoto, '📄')));

  capa.innerHTML = '<div><h3>🗂️ Expediente · OT ' + esc(r.ot.num) + '</h3><small style="color:var(--mut)">' + esc([r.ot.matricula, r.ot.vehiculo, r.ot.cliente].filter(Boolean).join(' · ')) + '</small>' +
    '<a class="bt pri" style="display:block;text-align:center;margin-top:10px" href="/api/taller/' + encodeURIComponent(o.id) + '/expediente/pdf" target="_blank" rel="noopener">📄 Índice en PDF (con huellas)</a>' +
    sec('📑 Documentos', docs, 'Todavía no se ha emitido ningún documento.') +
    sec('✅ Respuestas del cliente', resp, 'No se le ha mandado nada para aceptar.') +
    '<div class="asis-cab"><h3>📷 Fotos y vídeos</h3></div>' + (med || '<div class="vacio" style="padding:10px">Sin fotos ni vídeos.</div>') +
    sec('🔩 Piezas y su procedencia', piezas, 'No hay piezas de proveedor puestas en esta OT.' + (r.diag ? '<br><small style="color:var(--mut)">Comprobación: OT ' + esc(r.diag.ref) + ' · ' + esc(r.diag.num || 'sin número') + ' · ' + (r.diag.otIds || []).length + ' enlazada(s) en la app</small>' : '')) +
    '<button class="bt sec" data-exc="1" style="width:100%;margin-top:12px">Cerrar</button></div>';
}
