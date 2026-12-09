// 📁 Documentos de un coche o de un cliente (26/11/2026): cada OT con sus documentos (OR, presupuestos, albaranes, facturas,
// hoja de entrega, informes, libro de mantenimiento, cortesía), la carpeta del cliente en OneDrive (PDF de GemiCar)
// y los informes de diagnosis de Autel del coche. Solo para consultar e imprimir.
// 27/11/2026: arriba, las facturas de GemiCar del cliente o del coche con el diseño nuevo (imprimir, ver, descargar).
import { botonesDoc, activarImprimir } from './imprimir.js';

const TIPO = { OR: '🧾', PRE: '💶', ALB: '📦', FACT: '🧮', OTRO: '📄' };
const ICO = { or: '🧾', pre: '💶', alb: '📦', fact: '🧮', entrega: '✅', inf: '📝', libro: '📘', cort: '🚙' };
const dia = s => s ? new Date(s).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: '2-digit' }) : '';

export async function hojaDocumentos({ api, esc, toast }, { mat = '', cliente = null, titulo = '' }) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
  const cab = '<div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">📁 Documentos · ' + (mat ? '<span class="plate">' + esc(mat) + '</span>' : esc(titulo)) + '</h3><button class="bt sec mini" data-dfx="1">✕</button></div>';
  capa.innerHTML = '<div>' + cab + '<div class="vacio">Cargando…</div></div>';
  document.body.appendChild(capa);
  activarImprimir(capa, toast);
  const r = await api('GET', '/api/clientes/documentos?' + (mat ? 'mat=' + encodeURIComponent(mat) : 'cliente=' + cliente)).catch(() => null);
  if (!r || !r.ok) { capa.firstElementChild.innerHTML = cab + '<div class="vacio"><b>⚠️</b>' + esc((r && r.error) || 'No se pudo cargar') + '</div>'; }
  const st = { porOT: {}, abiertas: new Set(), autel: null, filtro: mat ? 'este' : 'todos' };

  function docsOT(o) {
    const d = st.porOT[o.ref];
    if (!d) return '<div class="vacio" style="padding:8px">Cargando…</div>';
    if (!d.ok) return '<div class="vacio" style="padding:8px">⚠️ ' + esc(d.error || 'No se pudo cargar') + '</div>';
    if (!d.documentos.length) return '<div class="vacio" style="padding:8px">Esta OT no tiene documentos en la app.</div>';
    return d.documentos.map(x => '<div class="pa-fila"><span class="bi-ic">' + (ICO[x.k] || '📄') + '</span><div class="pa-info"><b>' + esc(x.t) + '</b><small>' + esc(x.sub || '') + '</small></div><div class="bi-bts">' + botonesDoc(x.url, '👁') + '</div></div>').join('');
  }
  const verOD = a => '/api/clientes/onedrive/' + encodeURIComponent(a.cod) + '/' + encodeURIComponent(a.id) + '/ver?n=' + encodeURIComponent(a.nombre);
  const verAu = a => '/api/clientes/autel/' + encodeURIComponent(a.num) + '/' + encodeURIComponent(a.id) + '/ver?mat=' + encodeURIComponent(mat) + '&n=' + encodeURIComponent(a.nombre || 'Autel.pdf');

  function pintar() {
    if (!r || !r.ok) return;
    let h = cab + '<small style="color:var(--mut)">' + esc(r.cliente || r.matricula || '') + '</small>';
    // Facturas de GemiCar con el diseño nuevo del taller (27/11/2026): para verlas, imprimirlas o descargarlas
    if (r.facturas) {
      const eu = v => Number(v || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
      const urlF = x => '/api/clientes/factura-gemicar/' + encodeURIComponent(x.id) + '/pdf?' + (mat ? 'mat=' + encodeURIComponent(mat) : 'cliente=' + cliente);
      h += '<div class="asis-cab"><h3>🧮 Facturas · ' + r.facturas.length + '</h3><small style="color:var(--mut)">con el diseño nuevo del taller</small></div><div class="lista">' +
        (r.facturas.map(x => '<div class="pa-fila"><span class="bi-ic">🧮</span><div class="pa-info"><b>Factura ' + esc(x.numero) + ' · ' + eu(x.total) + '</b><small>' +
          [dia(x.fecha), x.ot ? 'OT ' + esc(x.ot) : '', x.matricula && !mat ? '<span class="plate">' + esc(x.matricula) + '</span>' : '', x.cliente ? esc(x.cliente) : ''].filter(Boolean).join(' · ') +
          '</small></div><div class="bi-bts">' + botonesDoc(urlF(x), '👁') + '</div></div>').join('') ||
          '<div class="vacio" style="padding:10px">No hay facturas de GemiCar en la app' + (mat ? ' de este coche' : ' de este cliente') + '. Las de los últimos 45 días llegan solas; las anteriores, con el histórico del cierre de GemiCar.</div>') + '</div>';
    }
    // OT
    h += '<div class="asis-cab"><h3>🔧 Por OT · ' + r.ots.length + '</h3><small style="color:var(--mut)">toca una para ver sus documentos</small></div><div class="lista">' +
      (r.ots.map(o => { const ab = st.abiertas.has(o.ref);
        return '<div><button class="fila" data-dfot="' + esc(o.ref) + '" style="width:100%;text-align:left"><div class="n"><b>' + (ab ? '▾ ' : '▸ ') + 'OT ' + esc(o.ot) + ' · ' + dia(o.entrada) + (o.matricula && !mat ? ' · <span class="plate">' + esc(o.matricula) + '</span>' : '') + '</b><small>' + esc([o.estado, o.averia].filter(Boolean).join(' · ')) + '</small></div></button>' +
          (ab ? '<div style="padding:0 8px 8px">' + docsOT(o) + '</div>' : '') + '</div>'; }).join('') || '<div class="vacio" style="padding:10px">Sin OT.</div>') + '</div>';
    // Carpeta del cliente (OneDrive)
    if (r.onedrive) {
      const todos = r.onedrive.archivos, lista = todos.filter(a => st.filtro === 'todos' || a.deEste);
      h += '<div class="asis-cab"><h3>🗂️ Carpeta del cliente (OneDrive) · ' + lista.length + '</h3>' +
        (mat && todos.length !== todos.filter(a => a.deEste).length ? '<span class="seg"><button data-dff="este" class="' + (st.filtro === 'este' ? 'on' : '') + '">De este coche</button><button data-dff="todos" class="' + (st.filtro === 'todos' ? 'on' : '') + '">Todo el cliente</button></span>' : '') + '</div><div class="lista">' +
        (lista.map(a => '<div class="pa-fila"><span class="bi-ic">' + (TIPO[a.tipo] || TIPO.OTRO) + '</span><div class="pa-info"><b>' + esc(String(a.nombre).replace(/\.pdf$/i, '')) + '</b><small>' + [dia(a.fecha), a.ot ? 'OT ' + esc(a.ot) : ''].filter(Boolean).join(' · ') + '</small></div><div class="bi-bts">' + botonesDoc(verOD(a), '👁') + '</div></div>').join('') ||
          '<div class="vacio" style="padding:10px">' + (r.onedrive.errores.length ? '⚠️ ' + esc(r.onedrive.errores[0]) : 'No hay documentos' + (st.filtro === 'este' ? ' de este coche' : '') + ' en la carpeta del cliente.') + '</div>') + '</div>';
    }
    // Autel
    if (r.autel) {
      h += '<div class="asis-cab"><h3>🩺 Informes de Autel' + (st.autel && st.autel.ok ? ' · ' + st.autel.archivos.length : '') + '</h3></div><div class="lista">';
      if (!st.autel) h += '<div style="padding:10px"><button class="bt sec" data-dfautel="1">🔎 Buscar los informes de diagnosis de este coche</button></div>';
      else if (st.autel.cargando) h += '<div class="vacio" style="padding:10px">Buscando en OneDrive… (puede tardar un poco)</div>';
      else if (!st.autel.ok) h += '<div class="vacio" style="padding:10px">⚠️ ' + esc(st.autel.error || 'No se pudo buscar') + '</div>';
      else h += st.autel.archivos.map(a => '<div class="pa-fila"><span class="bi-ic">🩺</span><div class="pa-info"><b>' + esc(a.tipo || a.nombre || 'Informe') + '</b><small>' + [dia(a.fecha), a.ot ? 'OT ' + esc(a.ot) : 'por bastidor'].join(' · ') + '</small></div><div class="bi-bts">' + botonesDoc(verAu(a), '👁') + '</div></div>').join('') ||
        '<div class="vacio" style="padding:10px">' + (st.autel.error ? '⚠️ ' + esc(st.autel.error) : 'No hay informes de Autel de este coche.') + '</div>';
      h += '</div>';
    }
    capa.firstElementChild.innerHTML = h + '<button class="bt sec" data-dfx="1" style="width:100%;margin-top:10px">Cerrar</button>';
  }

  capa.addEventListener('click', async e => {
    let t;
    if (e.target === capa || e.target.closest('[data-dfx]')) return capa.remove();
    if ((t = e.target.closest('[data-dff]'))) { st.filtro = t.dataset.dff; return pintar(); }
    if ((t = e.target.closest('[data-dfot]'))) {
      const ref = t.dataset.dfot;
      if (st.abiertas.has(ref)) { st.abiertas.delete(ref); return pintar(); }
      st.abiertas.add(ref); pintar();
      if (!st.porOT[ref]) { st.porOT[ref] = await api('GET', '/api/taller/' + encodeURIComponent(ref) + '/imprimibles').catch(() => ({ ok: false, error: 'Sin conexión' })); pintar(); }
      return;
    }
    if (e.target.closest('[data-dfautel]')) {
      st.autel = { cargando: true }; pintar();
      st.autel = await api('GET', '/api/clientes/autel?mat=' + encodeURIComponent(mat)).catch(() => ({ ok: false, error: 'Sin conexión' }));
      return pintar();
    }
  });
  pintar();
  return capa;
}
