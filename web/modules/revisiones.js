import { haySeleccion, esNativa, esMovil } from '../lib.js';
// Revisiones: acceso desde la App Reyman a la app de inspecciones (/revisiones/), que va aparte con su propio icono.
// Aquí solo se ve lo pendiente (en curso y para enviar) y se abre la app.
// Dentro de la app instalada «Reyman» se abre la app instalada «Revisiones» (reymanrev://, carcasa en reyman-diag/apps/revisiones-nativo);
// si no está instalada, a los 1,5 s se abre la web de Revisiones dentro de la propia App Reyman.
function abrirRevisiones(ruta) {
  const web = '/revisiones/' + (ruta ? '#/' + ruta : '');
  if (!esNativa()) { location.href = web; return; }
  let fuera = false;
  const vis = () => { if (document.hidden) fuera = true; };
  document.addEventListener('visibilitychange', vis);
  location.href = 'reymanrev://abrir' + (ruta ? '?ruta=' + encodeURIComponent(ruta) : '');
  setTimeout(() => { document.removeEventListener('visibilitychange', vis); if (!fuera && !document.hidden) location.href = web; }, 1500);
}
export default {
  async mount(el, ctx) {
    const { api, esc } = ctx;
    const VER = { apto: 'Apto', reparar: 'Apto tras reparar', no: 'No recomendable' };
    const fila = i => {
      const id = i.matricula || (i.bastidor ? '…' + i.bastidor.slice(-8) : '—');
      const plazo = i.plazo && i.plazo.quedan <= 12 ? ' · <b style="color:var(--rojo)">' + (i.plazo.quedan <= 0 ? 'fuera de plazo' : 'quedan ' + i.plazo.quedan + ' h') + '</b>' : '';
      return '<a href="/revisiones/#/i/' + i.id + '" data-abrir="i/' + i.id + '" style="display:flex;gap:10px;align-items:center;padding:11px 14px;border-bottom:1px solid var(--line);text-decoration:none;color:inherit">' +
        '<span class="plate" style="font-size:14px">' + esc(id) + '</span><span style="flex:1;min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc([i.marca, i.modelo].filter(Boolean).join(' ') || 'Vehículo') + '</b>' +
        '<small style="color:var(--mut)">' + esc(i.clienteNombre || 'Sin cliente') + ' · ' + (i.estado === 'borrador' ? i.recuento.hechos + '/' + i.recuento.total + ' puntos' : (VER[i.veredicto] || 'terminada')) + plazo + '</small></span>›</a>';
    };
    const pintar = async () => {
      const r = await api('GET', '/api/revisiones?estado=pendientes');
      const ins = (r && r.inspecciones) || [];
      const curso = ins.filter(i => i.estado === 'borrador'), envio = ins.filter(i => i.estado === 'terminada');
      el.innerHTML = '<div style="background:var(--marino);color:#fff;border-radius:14px;padding:16px;margin:8px 0 12px;display:flex;gap:14px;align-items:center">' +
        '<img src="/revisiones/icono-192.png" width="56" height="56" style="border-radius:13px" alt=""><div style="flex:1"><b style="font-size:16px">Revisiones</b><br><small style="opacity:.8">Inspección visual de vehículos (Trend Cars y flotas)</small></div></div>' +
        '<a class="bt" href="/revisiones/" data-abrir="" style="display:block;background:var(--azul);color:#fff;padding:14px;font-size:15px;margin:0 0 12px">🔍 Abrir la app de revisiones</a>' +
        (envio.length ? '<h3 style="margin:14px 4px 8px;font-size:14px">Para enviar al cliente · ' + envio.length + '</h3><div class="lista">' + envio.map(fila).join('') + '</div>' : '') +
        (curso.length ? '<h3 style="margin:14px 4px 8px;font-size:14px">En curso · ' + curso.length + '</h3><div class="lista">' + curso.map(fila).join('') + '</div>' : '') +
        (!ins.length ? '<div class="vacio"><b>✅</b>No hay inspecciones pendientes.</div>' : '') +
        '<p style="color:var(--mut);font-size:12.5px;margin:16px 4px">' + (esNativa() ? 'Si tienes instalada la app «Revisiones», se abre ella; si no, se abre aquí dentro.' : esMovil()
          ? 'Consejo: instala la app «Revisiones» (iPhone/iPad por TestFlight, Android con el APK), como la app «Reyman». Entras con el mismo PIN.'
          : 'También está como app «Revisiones» para iPhone, iPad y Android. Entras con el mismo PIN.') + '</p>';
      el.querySelectorAll('[data-abrir]').forEach(a => a.onclick = e => { if (!esNativa()) return; e.preventDefault(); abrirRevisiones(a.dataset.abrir); });
      if (ctx.insignia) ctx.insignia('revisiones', envio.length);
    };
    await pintar();
    const t = setInterval(() => { if (!haySeleccion(el)) pintar(); }, 120000);
    return { destroy() { clearInterval(t); } };
  }
};
