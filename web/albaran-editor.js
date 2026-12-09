// Albarán de venta de la app (30/11/2026): misma pantalla que el presupuesto (cabecera, rejilla y totales), como GemiCar.
// Se guarda solo al cambiar. «Facturar ›» prepara el borrador de factura con este albarán (o con los marcados en la lista).
// crearEditorAlbaran(ctx, { a, info, alVolver, alCambiar }) → { pintar(c), guardarSiCambios() }
//   a: GET /api/albaranes/:id → albaran; info: GET /api/materiales/presupuestos (config del precio hora, permisos)
import { crearRejilla } from './rejilla-doc.js';
import { calcular } from './albaran-calculo.js';
import { lineaMaterial } from './selector-trabajo.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const nf = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const r2 = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const sinAcentos = t => String(t || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

// 05/12/2026: con el cálculo exacto de GemiCar (albaran-calculo.js), el mismo que la factura: en pantalla salen los mismos céntimos
export function totalesAlb(lineas, dg = 0) {
  if (lineas.every(l => l.iva == null || nf(l.iva) === 21)) {
    try {
      const c = calcular(lineas.map(l => ({ unidades: String(nf(l.uds)), precio: String(nf(l.precio)), dto: String(nf(l.dto)) })), String(nf(dg)));
      let mat = 0, mo = 0;
      c.lineas.forEach((x, i) => { if (lineas[i].tipo === 'mo') mo += x.baseCent; else mat += x.baseCent; });
      return { mat: mat / 100, mo: mo / 100, dto: Number(c.tdto), base: Number(c.base), iva: Number(c.iva), total: Number(c.total) };
    } catch { /* algún número a medio escribir: como antes */ }
  }
  let mat = 0, mo = 0, base = 0, iva = 0; const f = 1 - nf(dg) / 100;
  for (const l of lineas) { const i0 = r2(nf(l.uds) * nf(l.precio) * (1 - nf(l.dto) / 100)); if (l.tipo === 'mo') mo += i0; else mat += i0; const i = r2(i0 * f); base += i; iva += i * (l.iva == null ? 21 : nf(l.iva)) / 100; }
  return { mat: r2(mat), mo: r2(mo), dto: r2(mat + mo - base), base: r2(base), iva: r2(iva), total: r2(base + r2(iva)) };
}

export function crearEditorAlbaran(ctx, { a, info, alVolver = null, alCambiar = null }) {
  const { api, toast, esc } = ctx;
  const S = { a, c: null, t: null, guardando: false, pend: false, sel: -1 };
  const cfg = (info && info.config) || {};
  const abierto = () => S.a.estado === 'abierto' && ctx.puede('materiales.gestionar');
  const lineaMO = (desc, horas) => ({ tipo: 'mo', ref: '', desc: sinAcentos(desc || 'MANO DE OBRA'), uds: horas == null ? 1 : horas, precio: cfg.precioHora || 0, dto: cfg.dtoMO || 0, iva: 21 });
  const R = crearRejilla({ esc, toast,
    lineas: () => S.a.lineas,
    editable: abierto,
    acepta: null,
    buscar: async txt => {
      const r = await api('GET', '/api/materiales/buscar?q=' + encodeURIComponent(txt));
      return [...(r.catalogo || []).map(m => ({ k: 'm', m })), ...(r.tarifas || []).map(m => ({ k: 't', m }))].slice(0, 30)
        .map(x => ({ t: x.m.codigo + ' · ' + x.m.descripcion, sub: x.k === 't' ? '🏷️ tarifa' : '📦 catálogo', precio: x.m.pvp, x }));
    },
    deResultado: x => lineaMaterial(x, () => 0),
    lineaMO: d => lineaMO(d, 1),
    lineaDiag: () => lineaMO((cfg.diagnosis || 'DIAGNOS').toUpperCase() === 'DIAGNOS' ? 'DIAGNOSIS' : cfg.diagnosis, 1),
    puedeQuitar: () => true,
    alCambiar: () => { pintarTot(); programar(); },
    alSeleccionar: i => { S.sel = i; }
  });
  function pintarTot() {
    const c = S.c; if (!c) return;
    const t = totalesAlb(S.a.lineas, S.a.dtoGeneral);
    const el = c.querySelector('#aTot'); if (el) el.innerHTML = '<div><span>Material</span><b>' + eur(t.mat) + '</b></div><div><span>Mano de obra</span><b>' + eur(t.mo) + '</b></div>' + (t.dto ? '<div><span>Dto general</span><b>-' + eur(t.dto) + '</b></div>' : '') +
      '<div><span>Base imponible</span><b>' + eur(t.base) + '</b></div><div><span>IVA</span><b>' + eur(t.iva) + '</b></div><div class="dz-total"><span>TOTAL</span><b>' + eur(t.total) + '</b></div>';
    const g = c.querySelector('#aGuard'); if (g) g.textContent = S.pend ? '✏️ Guardando…' : '💾 Guardado';
  }
  function leer() {
    const c = S.c; if (!c) return;
    const v = id => { const x = c.querySelector('#' + id); return x ? x.value : null; };
    if (v('aNot') != null) S.a.notas = v('aNot');
    if (v('aKm') != null) S.a.km = v('aKm').replace(/\D/g, '') || null;
    if (v('aDg') != null) S.a.dtoGeneral = r2(nf(v('aDg')));
    const cl = Object.assign({}, S.a.cliente || {});
    for (const k of ['nombre', 'nif', 'direccion', 'cp', 'poblacion', 'provincia', 'telefono', 'email']) { const x = v('aC_' + k); if (x != null) cl[k] = x.trim(); }
    S.a.cliente = cl;
  }
  // Se guarda solo (1 s después del último cambio)
  function programar() { if (!abierto()) return; S.pend = true; pintarTot(); clearTimeout(S.t); S.t = setTimeout(guardar, 1000); }
  async function guardar() {
    clearTimeout(S.t); if (!S.pend || !abierto()) return true;
    leer(); S.pend = false;
    const r = await api('PUT', '/api/albaranes/' + S.a.id, { lineas: S.a.lineas, notas: S.a.notas, km: S.a.km, dtoGeneral: S.a.dtoGeneral, cliente: S.a.cliente }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { S.pend = true; toast(r.error || 'No se pudo guardar el albarán', 'err'); pintarTot(); return false; }
    pintarTot(); if (alCambiar) alCambiar();
    return true;
  }
  async function reasignar(body, msg) {
    const r = await api('POST', '/api/albaranes/' + S.a.id + '/reasignar', body).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) return toast(r.error || 'No se pudo cambiar', 'err');
    S.a.cliente = r.cliente; S.a.matricula = r.matricula; S.a.vehiculo = r.vehiculo;
    toast(msg); if (alCambiar) alCambiar(); pintar(S.c);
    return true;
  }
  // Buscador de clientes (nombre, NIF, nº o teléfono)
  function elegirCliente() {
    return new Promise(res => {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><h3>🔁 Cambiar de cliente</h3><input id="acBus" type="search" placeholder="Nombre, NIF, nº de cliente o teléfono" autocomplete="off" style="width:100%">' +
        '<div id="acRes" class="lista" style="margin-top:8px"><div class="vacio" style="padding:10px">Escribe al menos 3 letras.</div></div><button class="bt sec" data-acx="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
      document.body.appendChild(capa);
      let lista = [], tmr = null;
      const inp = capa.querySelector('#acBus'); inp.focus();
      inp.oninput = () => { clearTimeout(tmr); tmr = setTimeout(async () => {
        const qq = inp.value.trim(); const res = capa.querySelector('#acRes');
        if (qq.length < 3) { res.innerHTML = '<div class="vacio" style="padding:10px">Escribe al menos 3 letras.</div>'; return; }
        const r = await api('GET', '/api/fichas/clientes?q=' + encodeURIComponent(qq)).catch(() => null);
        lista = r && r.ok ? r.clientes : [];
        res.innerHTML = lista.length ? lista.map((c0, i) => '<button class="fila" data-acel="' + i + '" style="width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--borde,#eee);padding:8px"><div class="n"><b>' + esc(c0.nombre) + '</b><small>nº ' + esc(c0.codigo || '') + ' · ' + esc(c0.nif || 'sin NIF') + (c0.movil ? ' · ' + esc(c0.movil) : '') + '</small></div></button>').join('')
          : '<div class="vacio" style="padding:10px">No hay clientes con eso. Si es nuevo, dalo de alta en 👥 Clientes.</div>';
      }, 300); };
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-acx]')) { capa.remove(); return res(null); }
        const x = e.target.closest('[data-acel]'); if (!x) return;
        capa.remove(); res(lista[Number(x.dataset.acel)]);
      });
    });
  }
  function pintar(c, enfoca) {
    S.c = c;
    const x = S.a, ed = abierto(), dis = ed ? '' : ' disabled', cl = x.cliente || {};
    const est = x.estado === 'facturado' ? '<span class="dz-est aceptado">✔ facturado · ' + esc((x.factura || {}).numero || '') + '</span>' : x.estado === 'anulado' ? '<span class="dz-est mal">✖️ anulado</span>' : '<span class="dz-est pendiente">abierto</span>';
    const campo = (k, t, w) => '<label class="dz-campo"' + (w ? ' style="flex:' + w + '"' : '') + '><small>' + t + '</small><input id="aC_' + k + '" value="' + esc(cl[k] || '') + '"' + dis + '></label>';
    let h = '<div class="dz-barra"><button class="bt sec" data-avolver="1">‹ Volver</button><b class="dz-tit">' + esc(x.numeroTxt) + '</b>' + est + (ed ? '<small class="ga-ayuda dz-guard" id="aGuard">💾 Guardado</small>' : '') + '<span style="flex:1"></span></div>';
    h += '<div class="dz-cab"><div class="dz-campo"><small>OT</small><b>' + esc(x.ot || '—') + (x.matricula ? ' · ' + esc(x.matricula) : '') + '</b><span class="dz-mut">' + esc(x.vehiculo || '') + '</span></div>' +
      '<label class="dz-campo"><small>Km</small><input id="aKm" inputmode="numeric" value="' + esc(x.km || '') + '"' + dis + ' style="width:110px"></label>' +
      '<div class="dz-campo" style="flex:2"><small>Cliente</small><b>' + esc(cl.nombre || 'Sin cliente') + '</b><span class="dz-mut">' + esc([cl.nif || 'sin NIF', cl.telefono].filter(Boolean).join(' · ')) + '</span></div>' +
      (ed ? '<div class="fbt" style="flex-direction:column;gap:4px"><button class="bt sec mini dz-fichas" data-acli="1">✏️ Datos del cliente</button><button class="bt sec mini" data-aotrocli="1">🔁 Cambiar de cliente</button><button class="bt sec mini" data-aotramat="1">🚗 Cambiar matrícula</button></div>' : '') + '</div>';
    if (S.verCli) h += '<div class="dz-cab dz-cli">' + campo('nombre', 'Nombre o razón social', 3) + campo('nif', 'NIF', 1) + campo('direccion', 'Dirección', 3) + campo('cp', 'CP', 1) + campo('poblacion', 'Población', 2) + campo('provincia', 'Provincia', 2) + campo('telefono', 'Teléfono', 1) + campo('email', 'Correo', 2) + '</div>';
    if (x.presupuestos && x.presupuestos.length) h += '<small class="dz-mut" style="display:block;margin:2px 0 6px">Sale de ' + x.presupuestos.map(p => 'PRE ' + (p && p.numero != null ? p.numero : p)).join(', ') + ' (solo las líneas aceptadas).</small>';
    h += '<div class="dz-main"><section class="dz-izq"><div id="aRej"></div>' + (ed ? '<div class="dz-atajos"><span class="dz-mut">Intro = siguiente casilla · ↑↓ elegir · Ctrl+Supr = quitar · se guarda solo</span></div>' : '') + '</section><aside class="dz-lado">' +
      '<div class="dz-caja"><div class="dz-tot" id="aTot"></div><label class="dz-campo" style="margin-top:6px"><small>Dto general %</small><input id="aDg" inputmode="decimal" value="' + esc(String(x.dtoGeneral || 0).replace('.', ',')) + '"' + dis + ' style="width:80px"></label></div>' +
      '<div class="dz-caja"><label class="dz-campo"><small>Observaciones (salen en el PDF)</small><textarea id="aNot" rows="2"' + dis + '>' + esc(x.notas || '') + '</textarea></label></div>' +
      '<div class="dz-caja"><b>Documento</b><div class="fbt"><button class="bt sec" data-apdf="ver">👁 Ver PDF</button><button class="bt sec" data-apdf="imprimir">🖨️ Imprimir</button></div></div>' +
      (x.estado === 'abierto' && ctx.puede('facturacion.borradores') ? '<button class="bt t-nueva dz-alb" data-afac="1">Facturar ›</button><small class="dz-mut" style="text-align:center">Prepara el borrador de la factura con este albarán. Para juntar varios, márcalos en la lista de albaranes.</small>' : '') +
      (x.estado === 'facturado' && x.factura ? '<a class="bt sec" href="/api/facturacion/facturas/' + x.factura.id + '/pdf" target="_blank" rel="noopener">📄 Ver la factura ' + esc(x.factura.numero) + '</a>' : '') +
      (ed ? '<button class="bt sec mini" data-aanular="1" style="align-self:flex-start">✖️ Anular albarán</button>' : '') + '</aside></div>';
    c.innerHTML = '<div class="dz">' + h + '</div>';
    R.pintar(c.querySelector('#aRej'), enfoca);
    pintarTot();
    c.oninput = e => { if (e.target.closest('.dz-cab') || e.target.closest('.dz-lado')) { if (e.target.id === 'aDg') { leer(); pintarTot(); } programar(); } };
    c.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.acli) { leer(); S.verCli = !S.verCli; return pintar(c); }
      if (b.dataset.aotrocli) {
        if (!(await guardar())) return;
        const cli = await elegirCliente();
        if (!cli) return;
        if (!confirm('¿Pasar el ' + S.a.numeroTxt + ' a ' + cli.nombre + (cli.nif ? ' (' + cli.nif + ')' : '') + '? Se le facturará a este cliente.')) return;
        return reasignar({ cliente_id: cli.id }, 'Ahora es de ' + cli.nombre);
      }
      if (b.dataset.aotramat) {
        if (!(await guardar())) return;
        const m = prompt('Matrícula nueva para el ' + S.a.numeroTxt + ':', S.a.matricula || '');
        if (!m || !m.trim()) return;
        if (!(await reasignar({ matricula: m.trim() }, 'Matrícula cambiada'))) return;
        // si ese coche no está en las fichas, ofrecer darlo de alta con su titular (y coger su marca y modelo)
        const { ofrecerAltaCoche } = await import('./coche-nuevo.js');
        return ofrecerAltaCoche(ctx, S.a.matricula, S.a.cliente, () => reasignar({ matricula: S.a.matricula }, 'Coche dado de alta'));
      }
      if (b.dataset.apdf) {
        if (!(await guardar())) return;
        const url = '/api/albaranes/' + S.a.id + '/pdf';
        if (b.dataset.apdf === 'ver') { window.open(url + '?t=' + Date.now(), '_blank'); return; }
        const { imprimir } = await import('./imprimir.js'); return imprimir(url, toast);
      }
      if (b.dataset.afac) {
        if (!(await guardar())) return;
        if (!S.a.lineas.length) return toast('El albarán no tiene líneas', 'err');
        if (!confirm('¿Preparar la factura de ' + S.a.numeroTxt + '? Se abre el borrador en Facturación para revisarlo antes de emitirlo.')) return;
        return facturar(ctx, [S.a.id]);
      }
      if (b.dataset.aanular) {
        const m = prompt('Motivo de la anulación del albarán'); if (!m) return;
        const r = await api('POST', '/api/albaranes/' + S.a.id + '/anular', { motivo: m }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!r.ok) return toast(r.error || 'No se pudo anular', 'err');
        toast('Albarán anulado'); S.a.estado = 'anulado'; if (alCambiar) alCambiar(); return pintar(c);
      }
    };
  }
  return { pintar: (c, f) => pintar(c, f), guardarSiCambios: () => { leer(); if (S.pend || S.t) { S.pend = true; return guardar(); } return Promise.resolve(true); }, get a() { return S.a; } };
}

// Borrador de factura con uno o varios albaranes de la app, y a Facturación para revisarlo y emitirlo
export async function facturar(ctx, ids) {
  const r = await ctx.api('POST', '/api/facturacion/borradores', { albaranes: ids }).catch(() => ({ ok: false, error: 'Sin conexión' }));
  if (!r.ok) { ctx.toast(r.error || 'No se pudo preparar la factura', 'err'); return false; }
  document.querySelectorAll('.pa-hoja.pres-ot').forEach(x => x.remove());
  location.hash = '#/facturacion/borrador/' + r.id;
  return true;
}
