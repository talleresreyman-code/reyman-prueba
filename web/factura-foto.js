// Facturas de proveedor por foto (22/11/2026): foto con el móvil o PDF → la IA la lee → se revisa, se eligen los albaranes y se registra.
// La factura queda en la app (no va a GemiCar). nuevaFacturaFoto(ctx, alCambiar) · hojaFacturaFoto(ctx, id, alCambiar) · listaFacturasFoto(ctx)
// 24/11/2026: la foto se recorta en el móvil como un escaneado (web/escaner.js) y se guarda en PDF.
import { escanear } from './escaner.js';
const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
// Estado del pago (01/12/2026): efectivo se confirma al apuntarlo (sale de la caja); el resto, al conciliar el banco
export function estadoPago(f) {
  const pg = f.pago || {}, c = pg.confirmado;
  if (c && c.como === 'banco') return '✅ pagada · confirmada con el banco el ' + dm(c.fecha);
  if (c && c.como === 'caja') return '✅ pagada en efectivo · salió de la caja el ' + dm(c.fecha);
  if (c) return '✅ pagada' + (pg.forma ? ' (' + pg.forma.toLowerCase() + ')' : '');
  if (pg.pagada) return '⏳ pago apuntado' + (pg.forma ? ' (' + pg.forma.toLowerCase() + ')' : '') + (/efectivo/i.test(pg.forma) ? ' · falta sacarlo de la caja' : ' · pendiente de confirmar con el banco');
  return 'sin pagar';
}
const n2 = v => v == null ? '' : String(v).replace('.', ',');
const EST = { revisar: ['🟡', 'Por revisar'], registrada: ['✅', 'Registrada'], anulada: ['✖️', 'Anulada'] };

export async function nuevaFacturaFoto(ctx, alCambiar) {
  const { api, toast, esc } = ctx;
  const r0 = await escanear({ esc, titulo: '📷 Escanear factura de proveedor', ayuda: 'Si tiene varias hojas, escanéalas todas.' });
  if (!r0) return;
  const espera = document.createElement('div'); espera.className = 'pa-hoja';
  espera.innerHTML = '<div><div class="vacio" style="padding:16px">🤖 Leyendo la factura… puede tardar hasta un minuto. No cierres la app.</div></div>';
  document.body.appendChild(espera);
  const r = await api('POST', '/api/compras/facturas-foto', r0.pdf ? r0.pdf : { paginas: r0.paginas }).catch(() => ({ ok: false, error: 'Sin conexión' }));
  espera.remove();
  if (!r.ok) return toast(r.error || 'No se pudo subir');
  if (alCambiar) alCambiar();
  return pintarHoja(ctx, r, alCambiar);
}

export async function hojaFacturaFoto(ctx, id, alCambiar) {
  const r = await ctx.api('GET', '/api/compras/facturas-foto/' + id).catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) return ctx.toast(r.error || 'No se pudo abrir');
  pintarHoja(ctx, r, alCambiar);
}

function pintarHoja(ctx, d0, alCambiar) {
  const { api, toast, esc } = ctx;
  const g = ctx.puede('compras.gestionar');
  const capa = document.createElement('div'); capa.className = 'pa-hoja ff-hoja';
  document.body.appendChild(capa);
  let d = d0;
  const val = id => { const x = capa.querySelector('#' + id); return x ? x.value.trim() : ''; };
  function pintar() {
    const f = d.factura, c = d.cuadre, edita = g && f.estado === 'revisar', dis = edita ? '' : ' disabled';
    const url = '/api/compras/facturas-foto/' + f.id + '/archivo';
    const elegidos = new Set(f.albaranes);
    let h = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">' + EST[f.estado][0] + ' Factura de proveedor</h3><button class="bt sec mini" data-ffx="1">✕</button></div>' +
      '<small style="color:var(--mut)">' + EST[f.estado][1] + (f.creadoPor ? ' · subida por ' + esc(f.creadoPor) : '') + (f.registrada ? ' · registrada el ' + dm(String(f.registrada).slice(0, 10)) : '') + (f.enOneDrive ? ' · en OneDrive' : '') + '</small>' +
      '<div class="ff-foto">' + (f.mime === 'application/pdf' ? '<a class="bt sec" href="' + url + '" target="_blank" rel="noopener" style="display:block;text-align:center">📄 Ver la factura (PDF)</a>' : '<a href="' + url + '" target="_blank" rel="noopener"><img src="' + url + '" alt="Factura" loading="lazy"></a>') + '</div>';
    if (f.lecturaError) h += '<div class="fnota err">⚠️ ' + esc(f.lecturaError) + (edita ? ' Puedes rellenarla a mano o volver a leerla.' : '') + '</div>';
    else if (f.legibilidad && f.legibilidad !== 'buena') h += '<div class="fnota">La IA dice que se lee ' + esc(f.legibilidad) + (f.notasIA ? ': ' + esc(f.notasIA) : '') + '. Repásala con la foto.</div>';
    else if (f.notasIA) h += '<div class="fnota">' + esc(f.notasIA) + '</div>';
    if (d.duplicada) h += '<div class="fnota err">⚠️ ' + (d.duplicada.donde === 'gemicar' ? 'Esta factura ya está en GemiCar (nº ' + esc(d.duplicada.numero || '') + ').' : 'Esta factura ya está registrada en la app.') + '</div>';
    if (f.enGemicar && f.estado === 'registrada') h += '<div class="fnota" style="background:var(--verdeBg);color:var(--verde)">✅ Ya ha llegado también de GemiCar (nº ' + esc(f.enGemicar) + ').</div>';
    // proveedor
    h += '<div class="form"><label>Proveedor<select id="ffProv"' + dis + '><option value="">' + (f.proveedorNombre ? '— No está en las fichas: ' + esc(f.proveedorNombre) + ' —' : '— Elige —') + '</option>' +
      (f.proveedorId ? '<option value="' + f.proveedorId + '" selected>' + esc(f.proveedor) + '</option>' : '') +
      (d.candidatos || []).filter(p => p.id !== f.proveedorId).map(p => '<option value="' + p.id + '">' + esc(p.nombre) + (p.nif ? ' · ' + esc(p.nif) : '') + '</option>').join('') + '</select></label>' +
      (edita ? '<input type="search" id="ffBusProv" placeholder="🔍 Buscar otro proveedor de las fichas" style="width:100%;margin:-2px 0 6px"><div class="lista" id="ffProvL" style="max-height:180px;overflow:auto"></div>' : '') +
      '<div class="no-fila"><label style="flex:2">Nombre (como pone la factura)<input id="ffNom" value="' + esc(f.proveedorNombre) + '"' + dis + '></label><label style="flex:1">NIF<input id="ffNif" value="' + esc(f.proveedorNif) + '"' + dis + '></label></div>' +
      '<div class="no-fila"><label style="flex:1">Nº de factura<input id="ffRef" value="' + esc(f.ref) + '"' + dis + '></label><label style="flex:1">Fecha<input type="date" id="ffFec" value="' + esc(f.fecha || '') + '"' + dis + '></label><label style="flex:1">Vencimiento<input type="date" id="ffVen" value="' + esc(f.vencimiento || '') + '"' + dis + '></label></div>' +
      '<div class="no-fila"><label style="flex:1">Base €<input id="ffBase" inputmode="decimal" value="' + n2(f.base) + '"' + dis + '></label><label style="flex:1">IVA €<input id="ffIva" inputmode="decimal" value="' + n2(f.iva) + '"' + dis + '></label>' +
      '<label style="flex:1">Retención €<input id="ffRet" inputmode="decimal" value="' + n2(f.retencion) + '"' + dis + '></label><label style="flex:1">Total €<input id="ffTot" inputmode="decimal" value="' + n2(f.total) + '"' + dis + '></label></div>' +
      '<div id="ffCuadre"></div></div>';
    // albaranes
    if (f.proveedorId) h += '<div class="otf-tit">Albaranes que cubre <small>(marcados los que nombra la factura)</small></div><div class="lista">' + (d.albaranes.length ? d.albaranes.map(a =>
      '<label class="fila" style="align-items:flex-start"><input type="checkbox" data-ffalb="' + a.id + '"' + (elegidos.has(a.id) ? ' checked' : '') + dis + ' style="width:22px;height:22px;flex:none;margin-top:2px"><div class="n" style="min-width:0"><b>Alb. ' + esc(a.ref || a.numero) + (a.nombrado ? ' <span class="et-of">En la factura</span>' : '') + '</b>' +
        '<small>' + esc([dm(a.fecha), a.lineas ? a.lineas + (a.lineas === 1 ? ' línea' : ' líneas') : '', a.ots ? 'OT ' + a.ots : 'sin OT'].filter(Boolean).join(' · ')) + '</small>' +
        (a.piezas ? '<small style="display:block;color:var(--mut);white-space:normal">' + esc(a.piezas) + (a.lineas > 3 ? '…' : '') + '</small>' : '') + '</div>' +
        '<div style="text-align:right;flex:none"><b>' + eur(a.base) + '</b>' + (a.total && a.total !== a.base ? '<small style="display:block;color:var(--mut)">' + eur(a.total) + ' con IVA</small>' : '') + '</div></label>').join('')
      : '<div class="vacio" style="padding:10px">No hay albaranes sin facturar de este proveedor en los últimos 6 meses.</div>') + '</div>';
    if (f.lineas.length) h += '<details style="margin-top:8px"><summary>Líneas leídas (' + f.lineas.length + ')</summary><div class="lista">' + f.lineas.map(l => '<div class="fila"><div class="n"><b>' + esc([l.referencia, l.descripcion].filter(Boolean).join(' · ')) + '</b><small>' +
      esc([l.albaran ? 'alb. ' + l.albaran : '', l.unidades ? n2(l.unidades) + ' × ' + n2(l.precio) : '', l.dto ? '−' + n2(l.dto) + ' %' : ''].filter(Boolean).join(' · ')) + '</small></div><b>' + eur(l.importe) + '</b></div>').join('') + '</div></details>';
    h += '<div class="form"><label>Observaciones<textarea id="ffObs" rows="2"' + dis + '>' + esc(f.observaciones || '') + '</textarea></label></div>';
    // Pago (01/12/2026): opcional, se puede apuntar al registrar o después
    const pg = f.pago || {}, edP = g && f.estado !== 'anulada', disP = edP ? '' : ' disabled';
    const formas = d.formasPago || [];
    const formaSug = pg.forma || (formas.find(x => f.formaLeida && x.toLowerCase().slice(0, 5) === f.formaLeida.toLowerCase().slice(0, 5)) || '');
    h += '<details style="margin-top:8px"' + (pg.pagada ? ' open' : '') + '><summary><b>💶 Pago</b> <small>' + (pg.pagada || pg.confirmado ? esc(estadoPago(f)) : 'opcional · sin apuntar') + '</small></summary><div class="form">' +
      (f.formaLeida ? '<small style="color:var(--mut)">En la factura pone: ' + esc(f.formaLeida) + '</small>' : '') +
      '<label class="aj-si"><input type="checkbox" id="ffPagada"' + (pg.pagada ? ' checked' : '') + disP + '> Ya está pagada</label>' +
      '<div class="no-fila"><label style="flex:1">Fecha del pago<input type="date" id="ffPagFec" value="' + esc(pg.fecha || '') + '"' + disP + '></label>' +
      '<label style="flex:1">Forma de pago<select id="ffPagForma"' + disP + '><option value="">— Elige —</option>' + formas.map(x => '<option' + (x === formaSug ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label></div>' +
      '<label>Nota del pago (opcional)<input id="ffPagNota" value="' + esc(pg.nota || '') + '" placeholder="Nº de transferencia, últimos dígitos de la tarjeta…"' + disP + '></label>' +
      (edP && f.estado === 'registrada' ? '<button class="bt sec" data-ffpago="1" style="width:100%">💾 Guardar el pago</button>' : '') +
      '<small style="color:var(--mut)">No es obligatorio para registrar la factura. En <b>efectivo</b> se confirma al momento: sale de la caja del taller. Transferencia, tarjeta, recibo… quedan pendientes hasta que se concilian con el movimiento del banco.</small></div></details>';
    if (edita) h += '<button class="bt pri" data-ffreg="1" style="width:100%;margin-top:8px">✅ Registrar la factura</button>' +
      '<div style="display:flex;gap:6px;margin-top:6px"><button class="bt sec" data-ffguardar="1" style="flex:1">💾 Guardar sin registrar</button><button class="bt sec" data-ffleer="1" style="flex:1">🤖 Volver a leer</button></div>';
    if (g && f.estado !== 'anulada') h += '<button class="bt sec" data-ffanular="1" style="width:100%;margin-top:6px">✖️ Anular</button>';
    if (f.estado === 'anulada') h += '<div class="fnota">Anulada: ' + esc(f.anuladaMotivo || '') + '</div>';
    h += '<small style="display:block;color:var(--mut);margin-top:8px">Queda registrada en la app, no en GemiCar. La foto se guarda en OneDrive (COMPRAS / FACTURAS PROVEEDOR).</small></div>';
    capa.innerHTML = h;
    cuadre();
  }
  const num = id => { const n = parseFloat(val(id).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  function cuadre() {
    const el = capa.querySelector('#ffCuadre'); if (!el) return;
    const dif = Math.round((num('ffTot') - (num('ffBase') + num('ffIva') - num('ffRet'))) * 100) / 100;
    const sel = [...capa.querySelectorAll('[data-ffalb]:checked')].map(x => d.albaranes.find(a => a.id === Number(x.dataset.ffalb))).filter(Boolean);
    const baseAlb = Math.round(sel.reduce((s, a) => s + a.base, 0) * 100) / 100, difAlb = Math.round((num('ffBase') - baseAlb) * 100) / 100;
    el.innerHTML = (Math.abs(dif) > 0.02 ? '<div class="fnota err">⚖️ Base + IVA − retención no da el total (diferencia ' + eur(dif) + ')</div>' : '<div class="fnota" style="background:var(--verdeBg);color:var(--verde)">✅ Base + IVA − retención = total</div>') +
      (sel.length ? (Math.abs(difAlb) > 0.5 ? '<div class="fnota err">⚖️ Albaranes ' + eur(baseAlb) + ' · diferencia con la base ' + eur(difAlb) + '</div>' : '<div class="fnota" style="background:var(--verdeBg);color:var(--verde)">✅ Cuadra con ' + sel.length + ' albaranes (' + eur(baseAlb) + ')</div>') : '');
  }
  const cuerpo = () => ({ proveedorId: val('ffProv') || null, proveedorNombre: val('ffNom'), proveedorNif: val('ffNif'), ref: val('ffRef'), fecha: val('ffFec'), vencimiento: val('ffVen'),
    base: val('ffBase'), iva: val('ffIva'), retencion: val('ffRet'), total: val('ffTot'), observaciones: val('ffObs'), albaranes: [...capa.querySelectorAll('[data-ffalb]:checked')].map(x => Number(x.dataset.ffalb)), pago: pagoForm() });
  const pagoForm = () => { const c = capa.querySelector('#ffPagada'); return c ? { pagada: c.checked, fecha: val('ffPagFec'), forma: val('ffPagForma'), nota: val('ffPagNota') } : undefined; };
  async function guardarYVolver(extra = {}) {
    const r = await api('PUT', '/api/compras/facturas-foto/' + d.factura.id, Object.assign(cuerpo(), extra)).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) {
      if (r.duplicada && confirm(r.error + '. ¿Registrarla igualmente?')) return guardarYVolver(Object.assign(extra, { forzar: true }));
      return toast(r.error || 'No se pudo guardar');
    }
    d = r; pintar(); if (r.aviso) toast(r.aviso); if (alCambiar) alCambiar(); return r;
  }
  let timer = null;
  capa.addEventListener('input', e => {
    if (/^ff(Base|Iva|Ret|Tot)$/.test(e.target.id)) return cuadre();
    if (e.target.id === 'ffBusProv') { clearTimeout(timer); timer = setTimeout(async () => {
      const t = e.target.value.trim(), l = capa.querySelector('#ffProvL'); if (t.length < 2) { l.innerHTML = ''; return; }
      const r = await api('GET', '/api/compras/proveedores?q=' + encodeURIComponent(t)).catch(() => ({}));
      l.innerHTML = (r.proveedores || []).slice(0, 15).map(p => '<button class="fila" data-ffp="' + p.id + '" data-ffpn="' + esc(p.nombre) + '"><div class="n"><b>' + esc(p.nombre) + '</b><small>' + esc(p.nif || '') + '</small></div></button>').join('') || '<div class="vacio" style="padding:8px">Ninguno</div>';
    }, 300); }
  });
  capa.addEventListener('change', async e => {
    if (e.target.id === 'ffPagForma' || e.target.id === 'ffPagFec') { const c = capa.querySelector('#ffPagada'); if (c && e.target.value) c.checked = true; return; }
    if (e.target.matches('[data-ffalb]')) return cuadre();
    if (e.target.id === 'ffProv') { await guardarYVolver(); }
  });
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-ffx]')) return capa.remove();
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ffp) { const s = capa.querySelector('#ffProv'); s.insertAdjacentHTML('beforeend', '<option value="' + b.dataset.ffp + '">' + esc(b.dataset.ffpn) + '</option>'); s.value = b.dataset.ffp; return guardarYVolver(); }
    if (b.dataset.ffpago) {
      const p = pagoForm(); if (p.pagada && !p.forma && !confirm('No has elegido la forma de pago. ¿Guardar igualmente?')) return;
      const r = await api('POST', '/api/compras/facturas-foto/' + d.factura.id + '/pago', p).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) return toast(r.error || 'No se pudo'); d = r; pintar(); toast(r.aviso || (p.pagada ? (/efectivo/i.test(p.forma) ? '💵 Pagada en efectivo: salida apuntada en la caja' : '💶 Pago apuntado: se confirmará con el banco') : 'Pago quitado')); if (alCambiar) alCambiar(); return;
    }
    if (b.dataset.ffguardar) { if (await guardarYVolver()) toast('Guardada (sin registrar)'); return; }
    if (b.dataset.ffreg) { b.disabled = true; const r = await guardarYVolver({ registrar: true }); if (r) toast('✅ Factura registrada'); else b.disabled = false; return; }
    if (b.dataset.ffleer) {
      b.disabled = true; b.textContent = '🤖 Leyendo…';
      const r = await api('POST', '/api/compras/facturas-foto/' + d.factura.id + '/leer').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { toast(r.error || 'No se pudo'); b.disabled = false; b.textContent = '🤖 Volver a leer'; return; }
      d = r; return pintar();
    }
    if (b.dataset.ffanular) {
      const m = prompt('¿Por qué se anula? (foto repetida, no es una factura…)'); if (!m) return;
      const r = await api('POST', '/api/compras/facturas-foto/' + d.factura.id + '/anular', { motivo: m }).catch(() => ({ ok: false }));
      if (!r.ok) return toast(r.error || 'No se pudo'); toast('Anulada'); capa.remove(); if (alCambiar) alCambiar();
    }
  });
  pintar();
}

// Bloque para la pestaña Facturas de Compras
export async function listaFacturasFoto(ctx) {
  const { api, esc } = ctx;
  const r = await api('GET', '/api/compras/facturas-foto').catch(() => ({ ok: false }));
  if (!r.ok) return '';
  let h = (r.puede.gestionar ? '<button class="bt pri" data-ffnueva="1" style="width:100%;margin-bottom:8px">📷 Factura de proveedor (escanear o PDF)</button>' : '');
  if (r.facturas.length) h += '<div class="otf-tit">Facturas por foto</div><div class="lista" style="margin-bottom:12px">' + r.facturas.slice(0, 40).map(f => '<button class="fila" data-ffabrir="' + f.id + '"' + (f.estado === 'anulada' ? ' style="opacity:.5"' : '') + '><span style="font-size:18px">' + EST[f.estado][0] + '</span><div class="n"><b>' + esc(f.proveedor || 'Proveedor sin leer') + '</b><small>' +
    esc([EST[f.estado][1], f.ref ? 'fra. ' + f.ref : '', f.fecha ? dm(f.fecha) : '', f.enGemicar ? 'también en GemiCar' : '', f.estado === 'registrada' ? estadoPago(f) : ''].filter(Boolean).join(' · ')) + '</small></div><b>' + eur(f.total) + '</b></button>').join('') + '</div>';
  return h;
}
