// Albaranes de proveedor escaneados o a mano (24/11/2026): escanear (recorte como escaneado → PDF) o meterlo a mano → la IA lo lee →
// se revisa (proveedor, nº, fecha, OT, líneas) → «Registrar» lo da de alta como albarán de proveedor de la app (no va a GemiCar).
// nuevoAlbaranFoto(ctx, alCambiar) · hojaAlbaranFoto(ctx, id, alCambiar) · listaAlbaranesFoto(ctx)
import { escanear } from './escaner.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
const n2 = v => v == null || v === '' ? '' : String(v).replace('.', ',');
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const EST = { revisar: ['🟡', 'Por revisar'], registrado: ['✅', 'Registrado'], anulado: ['✖️', 'Anulado'] };

export async function nuevoAlbaranFoto(ctx, alCambiar) {
  const { api, toast, esc } = ctx;
  const elige = await new Promise(ok => {
    const c = document.createElement('div'); c.className = 'pa-hoja';
    c.innerHTML = '<div><h3>📦 Albarán de proveedor</h3><p style="color:var(--mut);margin:4px 0 10px">Escanéalo con el móvil (queda en PDF como un escaneado y la IA lo lee) o mételo a mano.</p>' +
      '<button class="bt pri" data-o="esc" style="width:100%;margin-bottom:8px">📷 Escanear el albarán</button><button class="bt sec" data-o="mano" style="width:100%;margin-bottom:8px">✍️ Meterlo a mano</button>' +
      '<button class="bt sec" data-o="" style="width:100%">Cancelar</button></div>';
    document.body.appendChild(c);
    c.addEventListener('click', e => { const b = e.target.closest('[data-o]'); if (e.target === c || b) { c.remove(); ok(b ? b.dataset.o : ''); } });
  });
  if (!elige) return;
  let cuerpo = { manual: true };
  if (elige === 'esc') {
    const r = await escanear({ esc, titulo: '📷 Escanear albarán', ayuda: 'Si tiene varias hojas, escanéalas todas.' });
    if (!r) return;
    cuerpo = r.pdf ? r.pdf : { paginas: r.paginas };
  }
  const espera = document.createElement('div'); espera.className = 'pa-hoja';
  espera.innerHTML = '<div><div class="vacio" style="padding:16px">' + (cuerpo.manual ? '⏳ Preparando…' : '🤖 Leyendo el albarán… puede tardar hasta un minuto. No cierres la app.') + '</div></div>';
  document.body.appendChild(espera);
  const d = await api('POST', '/api/compras/albaranes-foto', cuerpo).catch(() => ({ ok: false, error: 'Sin conexión' }));
  espera.remove();
  if (!d.ok) return toast(d.error || 'No se pudo subir');
  if (alCambiar) alCambiar();
  pintarHoja(ctx, d, alCambiar);
}

export async function hojaAlbaranFoto(ctx, id, alCambiar) {
  const r = await ctx.api('GET', '/api/compras/albaranes-foto/' + id).catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) return ctx.toast(r.error || 'No se pudo abrir');
  pintarHoja(ctx, r, alCambiar);
}

function pintarHoja(ctx, d0, alCambiar) {
  const { api, toast, esc } = ctx;
  const g = ctx.puede('compras.gestionar');
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  document.body.appendChild(capa);
  let d = d0, ls = (d.albaran.lineas || []).map(l => Object.assign({}, l));
  const val = id => { const x = capa.querySelector('#' + id); return x ? x.value.trim() : ''; };
  const importe = l => l.importe != null && l.importe !== '' ? num(l.importe) : Math.round(num(l.unidades) * num(l.precio) * (1 - num(l.dto) / 100) * 100) / 100;

  // 03/12/2026: antes de repintar (añadir o quitar línea) se recoge lo escrito en la cabecera para no perderlo
  const autoC = new Set();   // campos de totales rellenados solos
  function recoger() {
    if (!capa.querySelector('#apRef')) return;
    const a = d.albaran;
    a.ref = val('apRef'); a.fecha = val('apFec'); a.ot = val('apOt'); a.pedido = val('apPed'); a.observaciones = val('apObs');
    a.base = val('apBase'); a.iva = val('apIva'); a.total = val('apTot');
    const pv = val('apProv'); if (pv) a.proveedorId = Number(pv) || a.proveedorId;
  }
  function pintar() {
    recoger();
    const a = d.albaran, edita = g && a.estado === 'revisar', dis = edita ? '' : ' disabled';
    const url = '/api/compras/albaranes-foto/' + a.id + '/archivo';
    let h = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">' + EST[a.estado][0] + ' Albarán de proveedor</h3><button class="bt sec mini" data-apx="1">✕</button></div>' +
      '<small style="color:var(--mut)">' + EST[a.estado][1] + (a.escaneado ? ' · escaneado' + (a.paginas ? ' (' + a.paginas + ' pág.)' : '') : ' · a mano') + (a.creadoPor ? ' · por ' + esc(a.creadoPor) : '') + (a.enOneDrive ? ' · en OneDrive' : '') + '</small>' +
      (a.escaneado ? '<a class="bt sec" href="' + url + '" target="_blank" rel="noopener" style="display:block;text-align:center;margin:8px 0">📄 Ver el albarán escaneado (PDF)</a>' : '');
    if (a.lecturaError) h += '<div class="fnota err">⚠️ ' + esc(a.lecturaError) + (edita ? ' Puedes rellenarlo a mano o volver a leerlo.' : '') + '</div>';
    else if (a.legibilidad && a.legibilidad !== 'buena') h += '<div class="fnota">La IA dice que se lee ' + esc(a.legibilidad) + (a.notasIA ? ': ' + esc(a.notasIA) : '') + '. Repásalo con el PDF.</div>';
    else if (a.notasIA) h += '<div class="fnota">' + esc(a.notasIA) + '</div>';
    if (d.yaEsta) h += '<div class="fnota">ℹ️ Este albarán ya está ' + (d.yaEsta.donde === 'gemicar' ? 'en GemiCar (nº ' + esc(d.yaEsta.numero || '') + ')' : 'en la app') + ': al registrar no se duplica, solo se le une el escaneado y la OT.</div>';
    h += '<div class="form"><label>Proveedor<select id="apProv"' + dis + '><option value="">' + (a.proveedorNombre ? '— No está en las fichas: ' + esc(a.proveedorNombre) + ' —' : '— Elige —') + '</option>' +
      (a.proveedorId ? '<option value="' + a.proveedorId + '" selected>' + esc(a.proveedor) + '</option>' : '') +
      (d.candidatos || []).filter(p => p.id !== a.proveedorId).map(p => '<option value="' + p.id + '">' + esc(p.nombre) + (p.nif ? ' · ' + esc(p.nif) : '') + '</option>').join('') + '</select></label>' +
      (edita ? '<input type="search" id="apBusProv" placeholder="🔍 Buscar el proveedor en las fichas" style="width:100%;margin:-2px 0 6px"><div class="lista" id="apProvL" style="max-height:180px;overflow:auto"></div>' : '') +
      '<div class="no-fila"><label style="flex:1">Nº de albarán<input id="apRef" value="' + esc(a.ref || '') + '"' + dis + '></label><label style="flex:1">Fecha<input type="date" id="apFec" value="' + esc(a.fecha || '') + '"' + dis + '></label></div>' +
      '<div class="no-fila"><label style="flex:1">OT (o matrícula)<input id="apOt" value="' + esc(a.ot || '') + '" placeholder="1-A-261573" autocomplete="off"' + dis + '></label><label style="flex:1">Nº de pedido<input id="apPed" value="' + esc(a.pedido || '') + '"' + dis + '></label></div>' +
      (edita ? '<div id="apOts" class="chips" style="margin:-4px 0 6px"></div>' : '') + '</div>';
    // líneas
    h += '<div class="otf-tit">Líneas · ' + ls.length + '</div><div class="ap-lin cab"><span>Referencia</span><span class="ap-d">Descripción</span><span>Uds.</span><span>Precio</span><span>Dto %</span><span>IVA %</span><span></span></div>' +
      ls.map((l, i) => '<div class="ap-lin"><input data-l="' + i + '" data-k="referencia" value="' + esc(l.referencia || '') + '" placeholder="Ref."' + dis + '>' +
        '<input class="ap-d" data-l="' + i + '" data-k="descripcion" value="' + esc(l.descripcion || '') + '" placeholder="Descripción"' + dis + '>' +
        '<input data-l="' + i + '" data-k="unidades" inputmode="decimal" value="' + n2(l.unidades) + '" placeholder="Uds"' + dis + '>' +
        '<input data-l="' + i + '" data-k="precio" inputmode="decimal" value="' + n2(l.precio) + '" placeholder="Precio"' + dis + '>' +
        '<input data-l="' + i + '" data-k="dto" inputmode="decimal" value="' + n2(l.dto) + '" placeholder="Dto"' + dis + '>' +
        '<input data-l="' + i + '" data-k="iva" inputmode="decimal" value="' + n2(l.iva == null || l.iva === '' ? 21 : l.iva) + '" placeholder="IVA"' + dis + '>' +
        (edita ? '<button class="bt sec mini" data-apquita="' + i + '" title="Quitar">🗑</button>' : '<span></span>') + '</div>').join('') +
      (edita ? '<button class="bt sec" data-apmas="1" style="width:100%;margin:4px 0 8px">➕ Añadir línea</button>' : '') +
      '<div class="form"><div class="no-fila"><label style="flex:1">Base €<input id="apBase" inputmode="decimal" value="' + n2(a.base || '') + '" placeholder="suma de líneas"' + dis + '></label>' +
      '<label style="flex:1">IVA €<input id="apIva" inputmode="decimal" value="' + n2(a.iva || '') + '"' + dis + '></label><label style="flex:1">Total €<input id="apTot" inputmode="decimal" value="' + n2(a.total || '') + '"' + dis + '></label></div>' +
      '<div id="apSuma"></div><label>Observaciones<textarea id="apObs" rows="2"' + dis + '>' + esc(a.observaciones || '') + '</textarea></label></div>';
    if (edita) h += '<button class="bt pri" data-apreg="1" style="width:100%;margin-top:8px">✅ Registrar el albarán</button>' +
      '<div style="display:flex;gap:6px;margin-top:6px"><button class="bt sec" data-apguardar="1" style="flex:1">💾 Guardar sin registrar</button>' + (a.escaneado ? '<button class="bt sec" data-apleer="1" style="flex:1">🤖 Volver a leer</button>' : '') + '</div>' +
      '<button class="bt sec" data-apanular="1" style="width:100%;margin-top:6px">✖️ Anular</button>';
    if (a.estado === 'registrado' && a.albaranId) h += '<div class="fnota" style="background:var(--verdeBg);color:var(--verde)">✅ Dado de alta en Compras → Albaranes. Allí puedes cambiar la OT de cada línea.</div>';
    if (a.estado === 'anulado') h += '<div class="fnota">Anulado: ' + esc(a.anuladoMotivo || '') + '</div>';
    h += '<small style="display:block;color:var(--mut);margin-top:8px">Queda en la app, no en GemiCar. El PDF se guarda en OneDrive (COMPRAS / ALBARANES PROVEEDOR). Si el mismo albarán llega después por GemiCar o por correo, no se duplica.</small></div>';
    capa.innerHTML = h;
    suma();
  }
  // 03/12/2026: base, IVA y total se calculan solos con las líneas (si no se han escrito a mano)
  function suma(auto) {
    const el = capa.querySelector('#apSuma'); if (!el) return;
    const s = Math.round(ls.reduce((t, l) => t + importe(l), 0) * 100) / 100;
    const iv = Math.round(ls.reduce((t, l) => t + importe(l) * (l.iva == null || l.iva === '' ? 21 : num(l.iva)) / 100, 0) * 100) / 100;
    if (auto && d.albaran.estado === 'revisar') [['apBase', s], ['apIva', iv], ['apTot', Math.round((s + iv) * 100) / 100]].forEach(([id, v]) => {
      const x = capa.querySelector('#' + id); if (x && (autoC.has(id) || !x.value.trim())) { x.value = v ? n2(v) : ''; autoC.add(id); }
    });
    const base = num(val('apBase'));
    el.innerHTML = '<small style="color:var(--mut)">Suma de las líneas: <b>' + eur(s) + '</b>' + (base && Math.abs(base - s) > 0.05 ? ' · <span style="color:var(--rojo)">no coincide con la base (' + eur(base - s) + ')</span>' : '') + '</small>';
  }
  const cuerpo = () => ({ proveedorId: val('apProv') || null, proveedorNombre: d.albaran.proveedorNombre, proveedorNif: d.albaran.proveedorNif, ref: val('apRef'), fecha: val('apFec'),
    ot: val('apOt'), pedido: val('apPed'), base: val('apBase'), iva: val('apIva'), total: val('apTot'), observaciones: val('apObs'),
    lineas: ls.map(l => ({ referencia: l.referencia, descripcion: l.descripcion, unidades: num(l.unidades), precio: num(l.precio), dto: num(l.dto), iva: l.iva == null || l.iva === '' ? 21 : num(l.iva), importe: null })) });
  async function guardar(extra = {}) {
    const r = await api('PUT', '/api/compras/albaranes-foto/' + d.albaran.id, Object.assign(cuerpo(), extra)).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { toast(r.error || 'No se pudo guardar'); return null; }
    d = r; ls = (d.albaran.lineas || []).map(l => Object.assign({}, l)); pintar(); if (alCambiar) alCambiar(); return r;
  }
  let tP = null, tO = null;
  capa.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.l != null) { ls[Number(t.dataset.l)][t.dataset.k] = t.value; return suma(true); }
    if (['apBase', 'apIva', 'apTot'].includes(t.id)) autoC.delete(t.id);
    if (t.id === 'apBase') return suma();
    if (t.id === 'apBusProv') { clearTimeout(tP); tP = setTimeout(async () => {
      const v = t.value.trim(), l = capa.querySelector('#apProvL'); if (v.length < 2) { l.innerHTML = ''; return; }
      const r = await api('GET', '/api/compras/proveedores?q=' + encodeURIComponent(v)).catch(() => ({}));
      l.innerHTML = (r.proveedores || []).slice(0, 15).map(p => '<button class="fila" data-app="' + p.id + '" data-appn="' + esc(p.nombre) + '"><div class="n"><b>' + esc(p.nombre) + '</b><small>' + esc(p.nif || '') + '</small></div></button>').join('') || '<div class="vacio" style="padding:8px">Ninguno</div>';
    }, 300); }
    if (t.id === 'apOt') { clearTimeout(tO); tO = setTimeout(async () => {
      const box = capa.querySelector('#apOts'); if (!box) return;
      const x = await api('GET', '/api/compras/ots?q=' + encodeURIComponent(t.value.trim())).catch(() => ({}));
      box.innerHTML = ((x && x.ots) || []).slice(0, 8).map(o => '<button class="chip" data-apot="' + esc(o.ot) + '">' + (o.abierta ? '🟢 ' : '') + esc(o.ot) + ' · ' + esc(o.mat) + '</button>').join('');
    }, 300); }
  });
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-apx]')) return capa.remove();
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.app) { const s = capa.querySelector('#apProv'); s.insertAdjacentHTML('beforeend', '<option value="' + b.dataset.app + '">' + esc(b.dataset.appn) + '</option>'); s.value = b.dataset.app; return guardar(); }
    if (b.dataset.apot) { capa.querySelector('#apOt').value = b.dataset.apot; capa.querySelector('#apOts').innerHTML = ''; return; }
    if (b.dataset.apmas) { ls.push({ referencia: '', descripcion: '', unidades: 1, precio: '', dto: '', iva: ls.length ? ls[ls.length - 1].iva : 21 }); pintar(); const ins = capa.querySelectorAll('[data-k="referencia"]'); if (ins.length) ins[ins.length - 1].focus(); return; }
    if (b.dataset.apquita != null) { ls.splice(Number(b.dataset.apquita), 1); return pintar(); }
    if (b.dataset.apguardar) { if (await guardar()) toast('Guardado (sin registrar)'); return; }
    if (b.dataset.apreg) { b.disabled = true; const r = await guardar({ registrar: true }); if (r) toast(r.msg || '✅ Albarán registrado'); else b.disabled = false; return; }
    if (b.dataset.apleer) {
      b.disabled = true; b.textContent = '🤖 Leyendo…';
      const r = await api('POST', '/api/compras/albaranes-foto/' + d.albaran.id + '/leer').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { toast(r.error || 'No se pudo'); b.disabled = false; b.textContent = '🤖 Volver a leer'; return; }
      d = r; ls = (d.albaran.lineas || []).map(l => Object.assign({}, l)); return pintar();
    }
    if (b.dataset.apanular) {
      const m = prompt('¿Por qué se anula? (repetido, no es un albarán…)'); if (!m) return;
      const r = await api('POST', '/api/compras/albaranes-foto/' + d.albaran.id + '/anular', { motivo: m }).catch(() => ({ ok: false }));
      if (!r.ok) return toast(r.error || 'No se pudo'); toast('Anulado'); capa.remove(); if (alCambiar) alCambiar();
    }
  });
  capa.addEventListener('change', e => { if (e.target.id === 'apProv') guardar(); });
  pintar();
}

// Bloque para la pestaña Albaranes de Compras: botón y los escaneados por revisar (y los últimos)
export async function listaAlbaranesFoto(ctx) {
  const { api, esc } = ctx;
  const r = await api('GET', '/api/compras/albaranes-foto').catch(() => ({ ok: false }));
  if (!r.ok) return '';
  let h = r.puede.gestionar ? '<button class="bt pri" data-apnuevo="1" style="width:100%;margin-bottom:8px">📷 Albarán de proveedor (escanear o a mano)</button>' : '';
  const pend = r.albaranes.filter(a => a.estado === 'revisar'), ult = r.albaranes.filter(a => a.estado !== 'revisar').slice(0, 5);
  const fila = a => '<button class="fila" data-apabrir="' + a.id + '"' + (a.estado === 'anulado' ? ' style="opacity:.5"' : '') + '><span style="font-size:18px">' + EST[a.estado][0] + '</span><div class="n"><b>' + esc(a.proveedor || 'Proveedor sin leer') + '</b><small>' +
    esc([EST[a.estado][1], a.ref ? 'alb. ' + a.ref : '', a.fecha ? dm(a.fecha) : '', a.ot ? 'OT ' + a.ot : '', a.escaneado ? '📄 escaneado' : 'a mano'].filter(Boolean).join(' · ')) + '</small></div><b>' + eur(a.base || a.total) + '</b></button>';
  if (pend.length) h += '<div class="otf-tit">📷 Por revisar</div><div class="lista" style="margin-bottom:10px">' + pend.map(fila).join('') + '</div>';
  if (ult.length) h += '<details style="margin-bottom:10px"><summary>Últimos escaneados o a mano</summary><div class="lista">' + ult.map(fila).join('') + '</div></details>';
  return h;
}
