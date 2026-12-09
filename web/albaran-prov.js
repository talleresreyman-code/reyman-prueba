// Albarán del proveedor (25/11/2026, José: «se tiene que poder acceder al albarán desde todas las pestañas donde estén los materiales»).
// Hoja de solo lectura que se abre desde Recambios de la OT, el Expediente y el presupuesto. Para cambiar la OT de las líneas: Compras.
const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '';

export async function verAlbaranProv({ api, esc, toast }, id) {
  const r = await api('GET', '/api/compras/albaranes/' + encodeURIComponent(id)).catch(() => null);
  if (!r || !r.ok) return toast((r && r.error) || 'No se pudo abrir el albarán', 'err');
  const a = r.albaran;
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">📄 ' + esc(a.proveedor || 'Albarán') + '</h3><button class="bt sec mini" data-apx="1">✕</button></div>' +
    '<small style="color:var(--mut)">Albarán ' + esc(a.ref || '—') + (a.numero ? ' (GemiCar ' + esc(a.numero) + ')' : '') + ' · ' + dm(a.fecha) +
      (a.factura ? ' · factura ' + esc(a.factura.ref || a.factura.numero) : ' · sin facturar') + '</small>' +
    (a.foto ? '<a class="bt sec" href="/api/compras/albaranes-foto/' + a.foto + '/archivo" target="_blank" rel="noopener" style="display:block;text-align:center;margin-top:8px">📄 Ver el albarán escaneado (PDF)</a>' : '') +
    (a.total != null ? '<div class="co-kpi"><div><span>Base</span><b>' + eur(a.base) + '</b></div><div><span>IVA</span><b>' + eur(a.iva) + '</b></div><div><span>Total</span><b>' + eur(a.total) + '</b></div></div>' : '') +
    '<div class="lista">' + r.lineas.map(l => l.comentario ? '<div class="fila"><div class="n"><small>💬 ' + esc(l.descripcion) + '</small></div></div>' :
      '<div class="fila"><div class="n"><b>' + esc((l.referencia ? l.referencia + ' · ' : '') + l.descripcion) + '</b><small>' + String(l.unidades).replace('.', ',') +
        (l.precio != null ? ' × ' + eur(l.precio) + (l.dto ? ' −' + String(l.dto).replace('.', ',') + '%' : '') : ' ud') + ' · ' +
        (l.stock ? '📦 Almacén' : l.ot ? 'OT ' + esc(l.ot) : '<span style="color:var(--naranja,#b65c00)">sin OT</span>') + '</small></div>' + (l.importe != null ? '<b>' + eur(l.importe) + '</b>' : '') + '</div>').join('') + '</div>' +
    '<small style="display:block;color:var(--mut);margin-top:8px">Para cambiar la OT de una línea, ábrelo en Compras.</small>' +
    '<button class="bt sec" data-apx="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
  capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('[data-apx]')) capa.remove(); });
  document.body.appendChild(capa);
}
