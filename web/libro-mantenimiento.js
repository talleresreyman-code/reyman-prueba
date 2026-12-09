import { botonesDoc } from './imprimir.js';
import { elegirEnvio } from './elegir-envio.js';
// Ficha de la OT → 📘 Libro de mantenimiento: historial del coche en el taller (de GemiCar), estado de cada elemento
// con semáforo y próximo mantenimiento. Se ve aquí, se abre en PDF (diseño Reyman) y se envía al cliente por WhatsApp (enlace) o por correo (adjunto).
const SEM = { ok: ['ok', 'Al día'], pronto: ['pronto', 'Pronto'], toca: ['toca', 'Toca ahora'], sinreg: ['sinreg', 'Recomendado'] };
const fC = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
const kmF = n => n == null ? '' : Math.round(n).toLocaleString('de-DE') + ' km';

export async function hojaLibroMantenimiento({ api, toast, esc }, o) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja lm-hoja';
  capa.innerHTML = '<div><div class="vacio">Cargando historial…</div></div>';
  document.body.appendChild(capa);
  const base = '/api/taller/' + encodeURIComponent(o.id) + '/mantenimiento';
  const cerrar = () => capa.remove();
  const r = await api('GET', base).catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div><button class="bt sec" data-lc="1" style="width:100%">Cerrar</button></div>'; }
  else {
    const L = r.libro, p = L.proximo;
    let h = '<div><h3>📘 Libro de mantenimiento</h3><small style="color:var(--mut)">' + esc(L.matricula) + ' · ' + esc([L.marca, L.modelo].filter(Boolean).join(' ')) + (r.actualizado ? ' · historial de GemiCar del ' + new Date(r.actualizado).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '') + '</small>';
    if (!L.visitas) h += '<div class="vacio" style="padding:16px"><b>📭</b>Todavía no hay historial de este coche en la app.<br>Llega de GemiCar cada 30 minutos (o con «🔄 Actualizar desde GemiCar»). Si es su primera visita, no tendrá historial.</div>';
    else {
      h += '<div class="lm-tiles"><div><b>' + L.visitas + '</b><span>visitas</span></div><div><b>' + L.servicios + '</b><span>servicios</span></div><div><b>' + (L.kmAnual ? '≈ ' + L.kmAnual.toLocaleString('de-DE') : '—') + '</b><span>km/año</span></div><div><b>' + (L.ultimo && L.ultimo.km ? kmF(L.ultimo.km) : '—') + '</b><span>última visita ' + fC(L.ultimo && L.ultimo.fecha) + '</span></div></div>';
      if (p) h += '<div class="lm-prox"><b>🛠️ Próximo mantenimiento: ' + (p.vencido ? 'ya toca' : fC(p.fecha)) + (p.km ? ' · ' + (p.vencido ? '' : 'o hacia los ') + kmF(p.km) : '') + '</b>' + (p.items.length ? '<span>Aprovechar para: ' + p.items.map(esc).join(', ').toLowerCase() + '</span>' : '') + '</div>';
      h += '<div class="lm-est">' + L.estado.map(e => { const s = SEM[e.est]; return '<div class="lm-e"><span class="lm-i">' + e.i + '</span><span class="lm-x"><b>' + esc(e.n) + '</b><small>' + (e.fecha ? fC(e.fecha) + (e.km ? ' · ' + kmF(e.km) : '') : esc(e.txt)) + '</small></span><span class="lm-s ' + s[0] + '">' + (e.desgaste && (e.est === 'toca' || e.est === 'pronto') ? 'Revisar' : s[1]) + '</span></div>'; }).join('') + '</div>';
      h += '<details class="lm-hist"><summary>Historial de mantenimiento (' + L.mantenimiento.length + ')' + (L.otras.length ? ' y otras reparaciones (' + L.otras.length + ')' : '') + '</summary>' +
        L.mantenimiento.map(v => '<div class="lm-v"><b>' + fC(v.fecha) + (v.km ? ' · ' + kmF(v.km) : '') + ' · ' + esc(v.etiqueta) + '</b><small>' + esc(v.titulo) + '</small><div>' + v.items.map(x => x.i + ' ' + esc(x.t)).join('<br>') + '</div></div>').join('') +
        (L.otras.length ? '<div class="lm-otr"><b>🔧 Otras reparaciones</b>' + L.otras.map(v => '<div>' + fC(v.fecha) + (v.km ? ' · ' + kmF(v.km) : '') + ' · ' + esc(v.titulo) + '</div>').join('') + '</div>' : '') + '</details>';
      h += '<div class="io-env">' + botonesDoc(base + '/pdf', '👁 Ver / descargar PDF') +
        '<button class="bt pri" data-lmail="1" style="width:100%;margin-top:6px">📤 Enviar al cliente (WhatsApp o correo)</button>' +
        '<small style="color:var(--mut)">Cada PDF que se genera queda guardado en la app. Sin precios.</small></div>';
    }
    h += '<button class="bt sec" data-lc="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
    capa.innerHTML = h;
  }
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-lc]')) return cerrar();
    const t = e.target.closest('[data-lmail]'); if (!t) return;
    // 04/12/2026: WhatsApp (enlace al PDF) o correo (PDF adjunto)
    const ct = await api('GET', base + '/contactos').catch(() => ({}));
    const dest = await elegirEnvio({ esc, titulo: 'Libro de mantenimiento de ' + (o.mat || o.matricula || 'el vehículo'), telefonos: ct.telefonos || [], emails: ct.emails || [] });
    if (!dest) return;
    t.disabled = true; t.textContent = 'Enviando…';
    const x = dest.canal === 'correo' ? await api('POST', base + '/correo', { email: dest.email }).catch(() => ({ ok: false, error: 'Sin conexión' }))
      : await api('POST', base + '/whatsapp', { telefono: dest.telefono }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    t.disabled = false; t.textContent = '📤 Enviar al cliente (WhatsApp o correo)';
    if (x.ok && x.whatsapp) { window.open(x.whatsapp, '_blank'); return toast('Se abre WhatsApp con el enlace al libro'); }
    toast(x.ok ? x.msg : x.error || 'No se pudo enviar');
  });
}
