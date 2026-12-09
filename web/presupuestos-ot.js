// Documentos de venta de una OT, desde su ficha (21/11/2026; 30/11/2026 con pestañas PRE › ALB › FACT, como GemiCar):
// presupuestos (web/presupuesto-editor.js), albaranes de la app (web/albaran-editor.js) y facturas, sin salir de la OT.
// hojaPresupuestosOT(ctx, o, seg, { alCambiar, enviar, anadir, pestana: 'pre'|'alb'|'fac', nuevo })
//   o: la OT de la ficha (id, num, mat, marca, modelo); seg: GET /api/taller/:ot/seguimiento.
import { crearEditorPresupuesto, nuevoPresupuesto } from './presupuesto-editor.js';
import { crearEditorAlbaran, facturar } from './albaran-editor.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const RESP = { pendiente: '⏳ pendiente de respuesta', aceptado: '👍 aceptado', rechazado: '👎 no aceptado' };
const EST = { borrador: '', pasado: '✅ pasado a GemiCar', anulado: '✖️ anulado' };

export async function hojaPresupuestosOT(ctx, o, seg, { alCambiar, enviar, anadir = null, pestana = 'pre', nuevo = false } = {}) {
  const { api, toast, esc } = ctx;
  const puede = k => (typeof ctx.puede === 'function' ? ctx.puede(k) : false);
  const capa = document.createElement('div'); capa.className = 'pa-hoja pres-ot doc-ot';
  capa.innerHTML = '<div><div class="doc-tabs" id="docTabs"></div><div id="docBody"><div class="vacio">Cargando…</div></div></div>';
  document.body.appendChild(capa);
  const caja = capa.querySelector('#docBody');
  let cambiado = false, info = null, tab = pestana, albs = [], marc = new Set(), marcPre = new Set(), albEd = null, verAnul = false;
  const cerrar = () => { capa.remove(); if (cambiado && alCambiar) alCambiar(); };
  // Pestañas PRE › ALB › FACT con cuántos hay
  async function refrescarSeg() { const r = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/seguimiento').catch(() => null); if (r && r.ok) seg = r; }
  function pintarTabs() {
    const nP = (seg.presupuestos || []).length + (seg.presupuestosGemicar || []).length, nA = (seg.albaranesApp || []).length + (seg.albaranes || []).length, nF = (seg.facturas || []).filter(f => !f.anulada).length + (seg.facturasApp || []).filter(f => f.pruebas).length;
    const b = (k, t, n) => '<button data-doctab="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + t + (n ? ' <small>' + n + '</small>' : '') + '</button>';
    capa.querySelector('#docTabs').innerHTML = '<span class="doc-ot-t"><span class="plate sm">' + esc(o.mat || '—') + '</span> ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + ' · OT ' + esc(o.num || '') + '</span>' +
      b('pre', 'PRE', nP) + '<i>›</i>' + b('alb', 'ALB', nA) + '<i>›</i>' + b('fac', 'FACT', nF) + '<span style="flex:1"></span><button class="bt sec" data-pocerrar="1">✕ Cerrar</button>';
  }
  async function irA(k) {
    tab = k; editor = null; albEd = null; pintarTabs();
    if (k === 'pre') return cargar();
    if (k === 'alb') return listaAlb();
    return listaFac();
  }
  // ---------- ALB ----------
  const albsVer = () => albs.filter(a => verAnul || a.estado !== 'anulado');
  const nAnul = () => albs.filter(a => a.estado === 'anulado').length;
  async function listaAlb() {
    caja.innerHTML = '<div class="vacio">Cargando…</div>';
    const r = await api('GET', '/api/albaranes?ot=' + encodeURIComponent(o.id)).catch(() => null);
    albs = r && r.ok ? r.albaranes : [];
    marc = new Set([...marc].filter(id => albs.some(a => a.id === id && a.estado === 'abierto')));
    const gc = seg.albaranes || [];
    const prs = (seg.presupuestos || []).filter(p => p.respuesta !== 'rechazado');
    marcPre = new Set([...marcPre].filter(id => prs.some(p => p.id === id)));
    const puedeMarcar = puede('facturacion.borradores') || puede('materiales.gestionar');
    const nUnir = marc.size + marcPre.size;
    caja.innerHTML = '<div class="doc-lista">' +
      (puede('materiales.gestionar') ? '<div class="fbt"><button class="bt pri" data-albnuevo="">➕ Albarán vacío</button>' + prs.map(p => '<button class="bt sec" data-albnuevo="' + p.id + '">➕ Desde PRE ' + p.numero + (p.respuesta === 'aceptado' ? ' 👍' : ' ⏳') + '</button>').join('') + '</div>' : '') +
      '<div class="lista">' + (albsVer().length ? albsVer().map(a => '<div class="fila">' + (a.estado === 'abierto' && puedeMarcar ? '<input type="checkbox" data-albmarca="' + a.id + '"' + (marc.has(a.id) ? ' checked' : '') + ' style="width:22px;height:22px;flex:none" title="Marcar para facturar">' : '<span style="width:22px"></span>') +
          '<button class="n" data-albabrir="' + a.id + '" style="text-align:left;background:none;border:0;padding:0;font:inherit;color:inherit;flex:1"><b>' + esc(a.numeroTxt) + '</b><small>' + new Date(a.creado).toLocaleDateString('es-ES') + ' · ' + (a.estado === 'facturado' ? '✔ facturado ' + esc((a.factura || {}).numero || '') : a.estado === 'anulado' ? '✖️ anulado' : 'abierto') + ' · ' + a.lineas.length + ' líneas</small></button><b>' + eur(a.totales.total) + '</b></div>').join('')
        : '<div class="vacio" style="padding:12px">' + (albs.length ? 'Esta OT solo tiene albaranes anulados.' : 'Esta OT no tiene albaranes de la app.') + '</div>') + '</div>' +
      (nAnul() ? '<button class="bt sec mini" data-albanul="1" style="margin-top:6px">' + (verAnul ? 'Ocultar los anulados' : 'Ver ' + nAnul() + (nAnul() > 1 ? ' anulados' : ' anulado')) + '</button>' : '') +
      // 04/12/2026: unir varios albaranes y/o presupuestos en un solo albarán (para una sola factura)
      (puede('materiales.gestionar') && prs.length ? '<details style="margin-top:8px"' + (marcPre.size ? ' open' : '') + '><summary>🔗 Añadir presupuestos para unir</summary><div class="lista">' + prs.map(p => '<label class="fila" style="cursor:pointer"><input type="checkbox" data-premarca="' + p.id + '"' + (marcPre.has(p.id) ? ' checked' : '') + ' style="width:22px;height:22px;flex:none"><div class="n"><b>PRE ' + esc(String(p.numero)) + (p.respuesta === 'aceptado' ? ' 👍' : ' ⏳') + '</b></div>' + (p.total != null ? '<b>' + eur(p.total) + '</b>' : '') + '</label>').join('') + '</div></details>' : '') +
      (puede('materiales.gestionar') && nUnir >= 2 ? '<button class="bt pri" data-albunir="1" style="width:100%;margin-top:10px">🔗 Unir en 1 albarán (' + [marc.size ? marc.size + ' ALB' : '', marcPre.size ? marcPre.size + ' PRE' : ''].filter(Boolean).join(' + ') + ')</button>' : '') +
      (marc.size && !marcPre.size && puede('facturacion.borradores') ? '<button class="bt t-nueva" data-albfac="1" style="width:100%;margin-top:10px">Facturar ' + marc.size + (marc.size > 1 ? ' albaranes' : ' albarán') + ' ›</button>' : albs.some(a => a.estado === 'abierto') && puede('facturacion.borradores') ? '<small class="dz-mut" style="display:block;margin-top:6px">Marca uno o varios para facturarlos juntos. Para juntar albaranes de varias OT (flotas), en Facturación → «＋ De albaranes».</small>' : '') +
      (gc.length ? '<div class="otf-tit" style="margin-top:12px">Albaranes hechos en GemiCar (solo consulta)</div><div class="lista">' + gc.map(x => '<div class="fila"><div class="n"><b>ALB ' + esc(x.numero) + '</b><small>' + esc(String(x.fecha || '').split('-').reverse().join('/')) + '</small></div><b>' + eur(x.total) + '</b>' + (puede('materiales.gestionar') ? '<button class="bt sec mini" data-gcquitar="' + esc(x.numero) + '" title="Quitar de la OT (no se factura)">✖️ Quitar</button>' : '') + '</div>').join('') + '</div>' : '') + '</div>';
  }
  async function abrirAlb(id) {
    const x = await api('GET', '/api/albaranes/' + id).catch(() => null);
    if (!x || !x.ok) return toast((x && x.error) || 'No se pudo abrir el albarán', 'err');
    albEd = crearEditorAlbaran(ctx, { a: x.albaran, info, alCambiar: () => { cambiado = true; } });
    albEd.pintar(caja, x.albaran.estado === 'abierto' && !x.albaran.lineas.length ? 'nueva' : null);
  }
  // ---------- FACT ----------
  async function listaFac() {
    await refrescarSeg(); pintarTabs();
    const fa = seg.facturasApp || [], fg = (seg.facturas || []).filter(f => !f.app);
    const abiertos = (seg.albaranesApp || []).filter(a => a.estado === 'abierto');
    caja.innerHTML = '<div class="doc-lista">' +
      (abiertos.length && puede('facturacion.borradores') ? '<div class="fbt">' + abiertos.map(a => '<button class="bt pri" data-facalb="' + a.id + '">Facturar ' + esc(a.numero) + ' · ' + eur(a.total) + '</button>').join('') + (abiertos.length > 1 ? '<button class="bt sec" data-facalb="todos">Facturar los ' + abiertos.length + ' juntos</button>' : '') + '</div>' : '') +
      '<div class="lista">' + (fa.length ? fa.map(f => '<div class="fila"><div class="n"><b>Factura ' + esc(f.numero) + (f.pruebas ? ' (PRUEBAS)' : '') + (f.anulada ? ' · anulada' : '') + '</b><small>' + esc(String(f.fecha instanceof Date ? f.fecha.toISOString() : f.fecha || '').slice(0, 10).split('-').reverse().join('/')) + ' · ' + esc(f.tipo || '') + '</small></div><b>' + eur(f.total) + '</b><a class="bt sec mini" href="' + esc(f.url) + '" target="_blank" rel="noopener">👁 Ver</a></div>').join('')
        : '<div class="vacio" style="padding:12px">Esta OT no tiene facturas de la app.' + (abiertos.length ? '' : ' Primero haz el albarán (pestaña ALB).') + '</div>') + '</div>' +
      (fg.length ? '<div class="otf-tit" style="margin-top:12px">Facturas de GemiCar (solo consulta)</div><div class="lista">' + fg.map(f => '<div class="fila"><div class="n"><b>Factura ' + esc(f.numero) + (f.anulada ? ' · anulada' : '') + '</b><small>' + esc(String(f.fecha || '').split('-').reverse().join('/')) + '</small></div><b>' + eur(f.total) + '</b>' + (f.url ? '<a class="bt sec mini" href="' + esc(f.url) + '" target="_blank" rel="noopener">👁 Ver</a>' : '') + '</div>').join('') + '</div>' : '') + '</div>';
  }

  async function cargar() {
    const q = seg.otId ? '?otId=' + seg.otId : '?q=' + encodeURIComponent(o.mat || '');
    info = await api('GET', '/api/materiales/presupuestos' + q).catch(() => null);
    if (!info || !info.ok) { caja.innerHTML = '<div class="vacio">' + esc((info && info.error) || 'No se pudieron cargar los presupuestos') + '</div><button class="bt sec" data-pocerrar="1" style="width:100%">Cerrar</button>'; return; }
    // «➕ Añadir trabajo» desde la pestaña Trabajos: se suma al presupuesto en borrador sin responder, o a uno nuevo
    if (anadir) {
      const ls = anadir; anadir = null;
      const ps = seg.otId ? info.presupuestos : info.presupuestos.filter(p => p.matricula === String(o.mat || '').replace(/[\s-]/g, ''));
      const abierto = ps.find(p => p.estado === 'borrador' && ((p.respuesta || {}).estado || 'pendiente') === 'pendiente');
      if (abierto) {
        const x = await api('GET', '/api/materiales/presupuestos/' + abierto.id).catch(() => null);
        if (x && x.ok) {
          // el material que ya está en el presupuesto no se repite (las tasas como SIGAUS se recalculan solas al guardar)
          const nrm = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const pre = x.presupuesto.lineas || (x.presupuesto.lineas = []);
          const esta = l => l.tipo === 'material' && pre.some(q => !q.auto && q.tipo === 'material' && ((l.material_id && Number(q.material_id) === Number(l.material_id)) || (nrm(l.ref) && nrm(q.ref) === nrm(l.ref))));
          const nuevas = ls.filter(l => !l.auto && !esta(l)), repes = ls.filter(l => !l.auto && esta(l)).length;
          pre.push(...nuevas);
          toast('Añadido al PRE ' + abierto.numero + (repes ? ' (' + repes + ' material' + (repes > 1 ? 'es ya estaban' : ' ya estaba') + ', no se repite' + (repes > 1 ? 'n' : '') + ')' : '') + ': pulsa Guardar');
          return editar(x.presupuesto);
        }
      }
      toast('Presupuesto nuevo con el trabajo: pulsa Guardar');
      return editar(nuevoPresupuesto({ otId: seg.otId, ot: seg.ot || String(o.num || ''), matricula: String(o.mat || '').replace(/[\s-]/g, ''), vehiculo: [o.marca, o.modelo].filter(Boolean).join(' '), lineas: ls }));
    }
    lista();
  }
  function lista() {
    const ps = seg.otId ? info.presupuestos : info.presupuestos.filter(p => p.matricula === String(o.mat || '').replace(/[\s-]/g, ''));
    const gc = seg.presupuestosGemicar || [];
    caja.innerHTML = '<div class="doc-lista">' +
      '<small style="display:block;color:var(--mut);margin-bottom:8px">' + esc([o.mat, [o.marca, o.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ')) + '</small>' +
      (info.puede.gestionar ? '<button class="bt pri" data-ponuevo="1" style="width:100%;margin-bottom:8px">➕ Nuevo presupuesto</button>' : '') +
      '<div class="lista">' + (ps.length ? ps.map(p => '<button class="fila" data-poabrir="' + p.id + '"><div class="n"><b>PRE ' + p.numero + (p.titulo ? ' · ' + esc(p.titulo) : '') + '</b><small>' +
          esc([RESP[(p.respuesta || {}).estado || 'pendiente'], EST[p.estado]].filter(Boolean).join(' · ')) + '</small></div><b>' + eur(p.totales.total) + '</b></button>').join('')
        : '<div class="vacio" style="padding:12px">Todavía no hay presupuestos de la app en esta OT.</div>') + '</div>' +
      (gc.length ? '<div class="otf-tit" style="margin-top:12px">Presupuestos hechos en GemiCar</div><div class="lista">' + gc.map(x =>
        '<div class="fila"><div class="n"><b>PRE ' + esc(x.num) + '</b><small>' + esc(String(x.fecha || '').replace(/-/g, '/')) + (x.aceptado ? ' · 👍 aceptado' : '') + '</small></div><b>' + eur(x.total) + '</b>' +
        '<a class="bt sec mini" href="/api/taller/' + encodeURIComponent(o.id) + '/presupuesto-gemicar/' + encodeURIComponent(x.num) + '/pdf" target="_blank" rel="noopener">👁 Ver</a></div>').join('') + '</div>' : '') + '</div>';
  }
  let editor = null;
  function editar(ed) {
    const e = editor = crearEditorPresupuesto({ api, toast, esc, info, ed, fijo: !!ed.otId, cerrable: false, otRef: o.id,
      alGuardado: () => { cambiado = true; },
      alAlbaran: async id => { cambiado = true; await refrescarSeg(); tab = 'alb'; pintarTabs(); editor = null; return abrirAlb(id); },
      alEnviar: enviar ? () => { cerrar(); enviar(); } : null });
    e.pintar(caja);
  }
  capa.addEventListener('click', async ev => {
    const salir = ev.target === capa || ev.target.closest('[data-pocerrar]') || ev.target.closest('[data-pvolver]');
    if (salir) {
      ev.stopPropagation();
      if (editor && !(await editor.guardarSiCambios())) return;      // si no se pudo guardar, no se pierde lo hecho
      editor = null;
      if (ev.target.closest('[data-pvolver]')) return cargar();
      return cerrar();
    }
    if (ev.target.closest('[data-avolver]')) { ev.stopPropagation(); if (albEd && !(await albEd.guardarSiCambios())) return; albEd = null; await refrescarSeg(); pintarTabs(); return listaAlb(); }
    const mk = ev.target.closest('[data-albmarca]');
    if (mk) { const id = Number(mk.dataset.albmarca); if (mk.checked) marc.add(id); else marc.delete(id); return listaAlb(); }
    const mp = ev.target.closest('[data-premarca]');
    if (mp) { const id = Number(mp.dataset.premarca); if (mp.checked) marcPre.add(id); else marcPre.delete(id); return listaAlb(); }
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.doctab) {
      ev.stopPropagation();
      if (editor && !(await editor.guardarSiCambios())) return;
      if (albEd && !(await albEd.guardarSiCambios())) return;
      return irA(b.dataset.doctab);
    }
    if (b.dataset.albnuevo !== undefined) {
      const r = await api('POST', '/api/albaranes', { ot: o.id, presupuestos: b.dataset.albnuevo ? [Number(b.dataset.albnuevo)] : [] }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) return toast(r.error || 'No se pudo hacer el albarán', 'err');
      cambiado = true; toast('Albarán ALB ' + r.numero + ' hecho'); await refrescarSeg(); pintarTabs(); return abrirAlb(r.id);
    }
    if (b.dataset.albunir) {
      const txt = [...marc].map(id => (albs.find(a => a.id === id) || {}).numeroTxt).concat([...marcPre].map(id => 'PRE ' + ((seg.presupuestos || []).find(p => p.id === id) || {}).numero)).join(', ');
      if (!confirm('¿Unir ' + txt + ' en un albarán nuevo?' + (marc.size ? '\n\nLos albaranes unidos quedan anulados («Unido en ALB …»).' : ''))) return;
      b.disabled = true;
      const r = await api('POST', '/api/albaranes/unir', { ot: o.id, albaranes: [...marc], presupuestos: [...marcPre] }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { b.disabled = false; return toast(r.error || 'No se pudieron unir', 'err'); }
      marc.clear(); marcPre.clear(); cambiado = true; toast('Unidos en ALB ' + r.numero); await refrescarSeg(); pintarTabs(); return abrirAlb(r.id);
    }
    if (b.dataset.albanul) { verAnul = !verAnul; return listaAlb(); }
    if (b.dataset.gcquitar) {
      if (!confirm('¿Quitar el albarán ALB ' + b.dataset.gcquitar + ' de GemiCar de esta OT? Deja de salir en la OT y no se factura. GemiCar no se toca.')) return;
      const r = await api('POST', '/api/taller/' + encodeURIComponent(o.id) + '/albaran-gemicar-quitar', { numero: b.dataset.gcquitar }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) return toast(r.error || 'No se pudo quitar', 'err');
      cambiado = true; toast('Albarán quitado de la OT'); await refrescarSeg(); pintarTabs(); return listaAlb();
    }
    if (b.dataset.albabrir) return abrirAlb(b.dataset.albabrir);
    if (b.dataset.albfac) { if (!confirm('¿Preparar la factura de ' + marc.size + (marc.size > 1 ? ' albaranes' : ' albarán') + '? Se abre el borrador en Facturación para revisarlo antes de emitirlo.')) return; return facturar(ctx, [...marc]); }
    if (b.dataset.facalb) {
      const ids = b.dataset.facalb === 'todos' ? (seg.albaranesApp || []).filter(a => a.estado === 'abierto').map(a => a.id) : [Number(b.dataset.facalb)];
      if (!confirm('¿Preparar la factura? Se abre el borrador en Facturación para revisarlo antes de emitirlo.')) return;
      return facturar(ctx, ids);
    }
    if (b.dataset.ponuevo) {
      return editar(nuevoPresupuesto({ otId: seg.otId, ot: seg.ot || String(o.num || ''), matricula: String(o.mat || '').replace(/[\s-]/g, ''), vehiculo: [o.marca, o.modelo].filter(Boolean).join(' ') }));
    }
    if (b.dataset.poabrir) {
      const x = await api('GET', '/api/materiales/presupuestos/' + b.dataset.poabrir).catch(() => null);
      if (!x || !x.ok) return toast((x && x.error) || 'No se pudo abrir', 'err');
      return editar(x.presupuesto);
    }
  }, true);
  pintarTabs();
  if (tab === 'pre') { await cargar(); if (nuevo && info && info.puede && info.puede.gestionar && !anadir) editar(nuevoPresupuesto({ otId: seg.otId, ot: seg.ot || String(o.num || ''), matricula: String(o.mat || '').replace(/[\s-]/g, ''), vehiculo: [o.marca, o.modelo].filter(Boolean).join(' ') })); }
  else {
    const q = seg.otId ? '?otId=' + seg.otId : '?q=' + encodeURIComponent(o.mat || '');
    info = await api('GET', '/api/materiales/presupuestos' + q).catch(() => null);
    await irA(tab);
    if (tab === 'alb' && nuevo && puede('materiales.gestionar')) { const b0 = caja.querySelector('[data-albnuevo=""]'); if (b0) b0.click(); }
  }
}
