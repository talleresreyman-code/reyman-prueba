// Rejilla de líneas de los documentos de venta (30/11/2026): presupuesto y albarán, como en GemiCar.
// Columnas: Tipo (RE/MO/—) · Código · Descripción · Uds · Precio · Dto % · Importe. Se escribe con el teclado:
// Intro pasa a la siguiente casilla; en la última fila, escribe una referencia o una descripción y elige de la lista
// (catálogo y tarifas) con ↑↓ e Intro. «MO» (o «MO texto») añade mano de obra a tu precio hora; «DIAG», la diagnosis.
// Ctrl+Supr quita la línea. Las líneas son las de presupuestos_rapidos: { tipo: material|mo|libre, ref, desc, uds, precio, dto, iva, uid… }.
//
// crearRejilla({ esc, toast, lineas, editable, acepta, buscar, deResultado, lineaMO, lineaDiag, puedeQuitar, alCambiar, alSeleccionar })
//   acepta: null o { no: Set(uid), alCambiar(uid, noAcepta) }  → columna ✓ para marcar lo que el cliente no acepta
//   buscar(txt) → Promise<[{ t, sub, precio, x }]>; deResultado(x) → línea
//   devuelve { pintar(c), get sel }
const nf = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const r2 = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const imp = l => r2(nf(l.uds) * nf(l.precio) * (1 - nf(l.dto) / 100));
const num = (v, d = 2) => (v === '' || v == null) ? '' : String(v).replace('.', ',');
const eur = n => Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TIPO = { material: ['RE', 'rd-re'], mo: ['MO', 'rd-mo'], libre: ['—', 'rd-li'] };
const SIG = { material: 'mo', mo: 'libre', libre: 'material' };

export function crearRejilla(o) {
  const S = { sel: -1, res: [], ri: 0, timer: null, c: null };
  const ls = () => o.lineas();
  const col = ['ref', 'desc', 'uds', 'precio', 'dto'];

  function fila(l, i) {
    const ed = o.editable(), [tt, tc] = TIPO[l.tipo] || TIPO.material;
    const no = o.acepta && o.acepta.no.has(String(l.uid));
    const inp = (k, v, cls = '') => ed ? '<input class="rd-in ' + cls + '" data-rk="' + k + '" data-ri="' + i + '" value="' + o.esc(v) + '"' + (k === 'uds' || k === 'precio' || k === 'dto' ? ' inputmode="decimal"' : '') + (l.auto && k !== 'uds' ? ' disabled' : '') + '>' : '<span class="rd-tx ' + cls + '">' + o.esc(v) + '</span>';
    return '<div class="rd-f' + (S.sel === i ? ' sel' : '') + (no ? ' no' : '') + (l.auto ? ' auto' : '') + '" data-rf="' + i + '">' +
      (o.acepta ? '<label class="rd-ac" title="' + (no ? 'El cliente NO acepta esta línea' : 'Aceptada') + '"><input type="checkbox" data-racep="' + o.esc(l.uid || '') + '"' + (no ? '' : ' checked') + (o.acepta.editable ? '' : ' disabled') + '></label>' : '') +
      '<button class="rd-tipo ' + tc + '" data-rtipo="' + i + '"' + (ed && !l.auto ? '' : ' disabled') + ' title="Material · mano de obra · línea libre">' + tt + '</button>' +
      (l.tipo === 'mo' ? '<span class="rd-tx rd-cod">' + o.esc(l.codigo_mo || 'MO') + '</span>' : inp('ref', l.ref || '', 'rd-cod')) +
      inp('desc', l.desc || '', 'rd-desc') + inp('uds', num(l.uds), 'rd-n') + inp('precio', l.precio === '' || l.precio == null ? '' : Number(nf(l.precio)).toFixed(2).replace('.', ','), 'rd-n') + inp('dto', num(l.dto), 'rd-n') +
      '<b class="rd-imp" data-rimp="' + i + '">' + eur(imp(l)) + '</b>' +
      (ed ? '<button class="rd-x" data-rquita="' + i + '" title="Quitar línea (Ctrl+Supr)">' + (o.puedeQuitar(l) ? '✕' : '🔒') + '</button>' : '<span></span>') + '</div>';
  }
  function html() {
    const L = ls(), ed = o.editable();
    const mat = L.map((l, i) => [l, i]).filter(([l]) => l.tipo !== 'mo'), mo = L.map((l, i) => [l, i]).filter(([l]) => l.tipo === 'mo');
    let h = '<div class="rd' + (o.acepta ? ' con-ac' : '') + '"><div class="rd-cab">' + (o.acepta ? '<span title="Acepta">✓</span>' : '') + '<span>TIPO</span><span>CÓDIGO</span><span>DESCRIPCIÓN</span><span class="n">UDS</span><span class="n">PRECIO</span><span class="n">DTO %</span><span class="n">IMPORTE</span><span></span></div>';
    if (mat.length) h += '<div class="rd-sec">MATERIAL</div>' + mat.map(([l, i]) => fila(l, i)).join('');
    if (mo.length) h += '<div class="rd-sec">MANO DE OBRA</div>' + mo.map(([l, i]) => fila(l, i)).join('');
    if (!L.length) h += '<div class="rd-vacio">Sin líneas todavía.' + (ed ? ' Escribe abajo una referencia, una descripción, «MO» o «DIAG».' : '') + '</div>';
    if (ed) h += '<div class="rd-f rd-nueva">' + (o.acepta ? '<span></span>' : '') + '<span class="rd-mas">＋</span><input class="rd-in rd-cod" id="rdCod" placeholder="Código" autocomplete="off"><input class="rd-in rd-desc" id="rdDesc" placeholder="Referencia, descripción, «MO» o «DIAG»… (busca en catálogo y tarifas)" autocomplete="off"><span></span><span></span><span></span><span></span><span></span></div>' +
      '<div class="rd-res" id="rdRes"></div>';
    return h + '</div>';
  }
  const foco = (i, k) => { const x = S.c.querySelector('[data-ri="' + i + '"][data-rk="' + k + '"]'); if (x) { x.focus(); x.select && x.select(); } };
  function pintar(c, enfoca) {
    S.c = c; c.innerHTML = html();
    if (enfoca === 'nueva') { const x = c.querySelector('#rdDesc'); if (x) x.focus(); }
    else if (enfoca) foco(enfoca[0], enfoca[1]);
  }
  function anadir(l) { ls().push(l); o.alCambiar(true); pintar(S.c, 'nueva'); }
  function pintarRes() {
    const r = S.c.querySelector('#rdRes'); if (!r) return;
    r.innerHTML = S.res.length ? S.res.map((x, i) => '<button class="rd-ri' + (i === S.ri ? ' on' : '') + '" data-rres="' + i + '"><span><b>' + o.esc(x.t) + '</b><small>' + o.esc(x.sub || '') + '</small></span><b>' + (x.precio != null ? eur(x.precio) + ' €' : '') + '</b></button>').join('') : '';
  }
  async function buscarYa(txt) {
    clearTimeout(S.timer);
    if (txt.length < 2 || /^(mo|diag)\b/i.test(txt)) { S.res = []; S.resQ = txt; return pintarRes(); }
    S.timer = setTimeout(async () => { const r = await o.buscar(txt).catch(() => []); const ahora = ((S.c.querySelector('#rdDesc') || {}).value || '').trim() || ((S.c.querySelector('#rdCod') || {}).value || '').trim(); if (ahora && ahora !== txt) return; S.res = r; S.resQ = txt; S.ri = 0; pintarRes(); }, 250);
  }
  // Intro en la fila nueva
  // 03/12/2026: Intro con la lista de una búsqueda anterior (se seguía tecleando la referencia) busca antes con lo escrito entero
  async function intro() {
    const cod = S.c.querySelector('#rdCod'), de = S.c.querySelector('#rdDesc');
    const tc = cod.value.trim(), td = de.value.trim(), txt = td || tc;
    if (txt.length >= 2 && !/^(mo|diag)\b/i.test(txt) && S.resQ !== txt) { clearTimeout(S.timer); S.res = await o.buscar(txt).catch(() => []); S.resQ = txt; S.ri = 0; pintarRes(); if (S.res.length > 1) return; }
    if (S.res.length && S.res[S.ri]) { const l = o.deResultado(S.res[S.ri].x); S.res = []; return anadir(l); }
    if (!txt) return;
    let m;
    if ((m = /^mo\b\s*(.*)$/i.exec(txt))) return anadir(o.lineaMO(m[1] || 'MANO DE OBRA'));
    if (/^diag/i.test(txt)) return anadir(o.lineaDiag());
    anadir({ tipo: tc ? 'material' : 'libre', ref: tc.toUpperCase(), desc: (td || '').toUpperCase(), uds: 1, precio: 0, dto: 0, iva: 21 });
    const i = ls().length - 1; setTimeout(() => foco(i, 'precio'), 0);
  }
  function enganchar(c) {
    c.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'rdCod' || t.id === 'rdDesc') return buscarYa(t.value.trim());
      if (!t.dataset.rk) return;
      const l = ls()[+t.dataset.ri]; if (!l) return;
      const k = t.dataset.rk;
      l[k] = k === 'desc' || k === 'ref' ? t.value.toUpperCase() : t.value;
      const b = c.querySelector('[data-rimp="' + t.dataset.ri + '"]'); if (b) b.textContent = eur(imp(l));
      o.alCambiar(false, k);
    });
    // al salir de la casilla, los números quedan como número
    c.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset && t.dataset.racep !== undefined && o.acepta) return o.acepta.alCambiar(t.dataset.racep, !t.checked);
      if (!t.dataset || !t.dataset.rk) return;
      const l = ls()[+t.dataset.ri]; if (!l) return;
      if (['uds', 'precio', 'dto'].includes(t.dataset.rk)) { l[t.dataset.rk] = r2(nf(t.value)); t.value = t.dataset.rk === 'precio' ? l.precio.toFixed(2).replace('.', ',') : num(l[t.dataset.rk]); }
      o.alCambiar(false, t.dataset.rk);
    });
    c.addEventListener('focusin', e => {
      const f = e.target.closest && e.target.closest('[data-rf]');
      if (f && f.dataset.rf !== undefined && !f.classList.contains('rd-nueva')) {
        const i = +f.dataset.rf; if (S.sel !== i) { c.querySelectorAll('.rd-f.sel').forEach(x => x.classList.remove('sel')); f.classList.add('sel'); S.sel = i; o.alSeleccionar(i); }
      }
    });
    c.addEventListener('keydown', e => {
      const t = e.target;
      if (t.id === 'rdCod' || t.id === 'rdDesc') {
        if (e.key === 'ArrowDown' && S.res.length) { e.preventDefault(); S.ri = Math.min(S.res.length - 1, S.ri + 1); return pintarRes(); }
        if (e.key === 'ArrowUp' && S.res.length) { e.preventDefault(); S.ri = Math.max(0, S.ri - 1); return pintarRes(); }
        if (e.key === 'Escape') { S.res = []; return pintarRes(); }
        if (e.key === 'Enter') { e.preventDefault(); return intro(); }
        if (e.key === 'F3') { e.preventDefault(); return buscarYa((t.value || '').trim()); }
        return;
      }
      if (!t.dataset || !t.dataset.rk) return;
      const i = +t.dataset.ri;
      if (e.key === 'Delete' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); return quitar(i); }
      if (e.key === 'Enter') {
        e.preventDefault(); t.dispatchEvent(new Event('change', { bubbles: true }));
        const ins = [...c.querySelectorAll('input.rd-in:not([disabled])')];
        const n = ins[ins.indexOf(t) + 1]; if (n) { n.focus(); n.select && n.select(); }
      }
    });
    c.addEventListener('click', e => {
      let b;
      if ((b = e.target.closest('[data-rres]'))) { const x = S.res[+b.dataset.rres]; S.res = []; return anadir(o.deResultado(x.x)); }
      if ((b = e.target.closest('[data-rtipo]'))) { const l = ls()[+b.dataset.rtipo]; if (!l) return; const nt = SIG[l.tipo] || 'material'; if (nt === 'mo') { Object.assign(l, o.lineaMO(l.desc), { uid: l.uid }); } else l.tipo = nt; o.alCambiar(true); return pintar(c, [+b.dataset.rtipo, 'desc']); }
      if ((b = e.target.closest('[data-rquita]'))) return quitar(+b.dataset.rquita);
    });
  }
  function quitar(i) {
    const l = ls()[i]; if (!l) return;
    if (!o.puedeQuitar(l)) return o.toast('La diagnosis siempre se cobra: solo administración puede quitarla', 'err');
    ls().splice(i, 1);
    // lo que se añadió solo con ella (SIGAUS…) se va con ella
    if (!l.auto && l.uid) for (let j = ls().length - 1; j >= 0; j--) if (ls()[j].auto && String(ls()[j].uid) === String(l.uid)) ls().splice(j, 1);
    S.sel = -1; o.alCambiar(true); pintar(S.c, 'nueva');
  }
  let enganchado = null;
  return {
    pintar(c, enfoca) { if (enganchado !== c) { enganchar(c); enganchado = c; } pintar(c, enfoca); },
    get sel() { return S.sel; }, set sel(v) { S.sel = v; },
    get acepta() { return o.acepta; }, set acepta(v) { o.acepta = v; }
  };
}
