// Editor del presupuesto de la app (presupuestos_rapidos), compartido por Materiales → Presupuestos y por la ficha de la OT.
// Piezas del catálogo y tarifas de marcas, mano de obra, diagnosis (siempre se cobra), totales, PDF para el cliente y para GemiCar,
// estado (borrador / pasado a GemiCar / anulado) y respuesta del cliente (pendiente / aceptado / rechazado).
// crearEditorPresupuesto({ api, toast, esc, info, ed, fijo, alCambiar, alGuardado, alEnviar }) → { pintar(c) }
//   info: respuesta de GET /api/materiales/presupuestos (config, tipos, puede, gt); ed: el presupuesto (o nuevoPresupuesto()).
//   fijo: la OT viene dada (desde su ficha): no se busca otra.
import { elegirTrabajo, fichaMaterial, avisoMaterial, lineaMaterial } from './selector-trabajo.js';
import { filaPlegable, resumenLinea, botonesAnadir, engancharPlegables } from './lineas-plegables.js';
import { pedirFirma } from './firma-hoja.js';
import { botonesRecambios, engancharRecambios } from './buscar-recambios.js';
import { repasoAntesDeEnviar } from './repaso-pre.js';
import { crearRejilla } from './rejilla-doc.js';
const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const r2 = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const nf = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const sinAcentos = t => String(t || '').toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

export function nuevoPresupuesto(o = {}) { return Object.assign({ id: null, otId: null, ot: '', matricula: '', vehiculo: '', vin: '', km: null, titulo: '', notas: '', estado: 'borrador', lineas: [] }, o); }

export function crearEditorPresupuesto({ api, toast, esc, info, ed, fijo = false, cerrable = false, alCambiar = null, alGuardado = null, alEnviar = null, alAlbaran = null, otRef = '', puedeCatalogo = true }) {
  const S = { ed, info }, PL = { abierta: -1 };
  const impL = l => r2(nf(l.uds) * nf(l.precio) * (1 - nf(l.dto) / 100));
  const resL = l => resumenLinea({ tipo: l.tipo === 'mo' ? 'mo' : l.tipo === 'libre' ? 'libre' : 'mat', ref: l.ref, desc: l.desc, cant: l.uds, precio: l.precio, dto: l.dto, importe: impL(l), aviso: avisoMaterial(l) }, esc);
  let timer = null;
  function totalesPre(lineas) {
    let mat = 0, mo = 0, iva = 0, pvp = 0;
    for (const l of lineas) { const imp = r2(nf(l.uds) * nf(l.precio) * (1 - nf(l.dto) / 100)); if (l.tipo === 'mo') mo += imp; else mat += imp; iva += imp * (l.iva == null ? 21 : nf(l.iva)) / 100; pvp += r2(nf(l.uds) * nf(l.precio)); }
    const base = r2(mat + mo); return { mat: r2(mat), mo: r2(mo), base, iva: r2(iva), total: r2(base + iva), pvp: r2(pvp) };
  }
  function nuevoPre() { return { id: null, otId: null, ot: '', matricula: '', vehiculo: '', vin: '', km: null, titulo: '', notas: '', estado: 'borrador', lineas: [] }; }
  // Condiciones especiales del cliente de la OT (precio hora, dto mano de obra, dto material): mandan sobre las generales
  const C = () => (S.cond && S.cond.c) || null;
  function cargarCond(c) {
    const p = S.ed, clave = p.otId ? 'id:' + p.otId : otRef ? 'ref:' + otRef : '';
    if (!clave) { S.cond = null; return; }
    if (S.cond && S.cond.clave === clave) return;
    S.cond = { clave, c: null };
    api('GET', '/api/materiales/presupuestos/condiciones?' + (p.otId ? 'otId=' + encodeURIComponent(p.otId) : 'ot=' + encodeURIComponent(otRef)))
      .then(r => { if (r && r.ok && S.cond && S.cond.clave === clave) { S.cond.c = r.condiciones || null; if (S.cond.c) editorPre(c); } }).catch(() => {});
  }
  function lineaMO(desc, horas) {
    const cf = S.info.config, k = C();
    return { tipo: 'mo', ref: '', desc: sinAcentos(desc || 'MANO DE OBRA'), uds: horas == null ? 1 : horas, precio: k && k.precioHora != null ? k.precioHora : cf.precioHora, dto: k && k.dtoMO != null ? k.dtoMO : cf.dtoMO, iva: 21 };
  }
  function dtoDe(tipoId) {
    const cf = S.info.config, t = (S.info.tipos || []).find(x => x.id === tipoId), k = C();
    if (k && k.dtoMaterial != null) return k.dtoMaterial;
    return t && t.clave === 'aceite' ? cf.dtoAceites : t && t.clave === 'consumible' ? cf.dtoConsumibles : 0;
  }
  function cargarAlbaranes(c) {
    const p = S.ed, k = p && (p.otId ? 'id:' + p.otId : otRef ? 'ref:' + otRef : '');
    if (!k || S.albClave === k) return;
    S.albClave = k;
    api('GET', '/api/materiales/presupuestos/piezas-ot?' + (p.otId ? 'otId=' + encodeURIComponent(p.otId) : 'ot=' + encodeURIComponent(otRef))).then(r => {
      if (!r || !r.ok) return;
      const nr = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      S.albDeRef = new Map(r.piezas.filter(x => x.albaranId && x.ref).map(x => [nr(x.ref), x.albaranId]));
      if (S.albDeRef.size && c.isConnected) editorPre(c);
    }).catch(() => {});
  }
  // 30/11/2026: pantalla como GemiCar: cabecera fija, rejilla de líneas (rejilla-doc.js) y a la derecha totales, la línea elegida y las acciones
  const R = crearRejilla({ esc, toast,
    lineas: () => S.ed.lineas,
    editable: () => !!S.gl,
    acepta: null,
    buscar: async txt => {
      const r = await api('GET', '/api/materiales/buscar?q=' + encodeURIComponent(txt));
      return [...(r.catalogo || []).map(m => ({ k: 'm', m })), ...(r.tarifas || []).map(m => ({ k: 't', m }))].slice(0, 30)
        .map(x => ({ t: x.m.codigo + ' · ' + x.m.descripcion, sub: (x.k === 't' ? '🏷️ tarifa' : '📦 catálogo') + (x.m.marca ? ' · ' + x.m.marca : '') + (x.k === 'm' && x.m.ultCompra ? ' · comprado ' + fdm(x.m.ultCompra) : ''), precio: x.m.pvp, x }));
    },
    deResultado: x => lineaMaterial(x, dtoDe),
    lineaMO: d => lineaMO(d, 1),
    lineaDiag: () => lineaMO((S.info.config.diagnosis || 'DIAGNOS').toUpperCase() === 'DIAGNOS' ? 'DIAGNOSIS' : S.info.config.diagnosis, 1),
    puedeQuitar: l => !(sinAcentos(l.desc).includes(sinAcentos(S.info.config.diagnosis || 'DIAGNOS')) && !S.info.puede.quitarDiagnosis),
    alCambiar: (estructura, k) => {
      const c = S.c; if (!c) return;
      const t = c.querySelector('#eTot'); if (t) t.innerHTML = kpiTot(totalesPre(S.ed.lineas));
      const eg = c.querySelector('[data-pestguard]'); if (eg) eg.textContent = estadoGuardado();
      if (estructura || ['precio', 'dto', 'ref', 'desc'].includes(k)) pedirAyuda(c);
    },
    alSeleccionar: i => { const el = S.c && S.c.querySelector('#ePay'); if (el) { el.dataset.pay = i; el.innerHTML = htmlLineaSel(i); } }
  });
  function htmlLineaSel(i) {
    const p = S.ed, l = p.lineas[i]; if (!l) return '<small class="dz-mut">Toca una línea para ver su ayuda (compras, PVP sugerido, horas fichadas).</small>';
    const nr = String(l.ref || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return '<b>' + esc(l.ref ? l.ref + ' · ' : '') + esc(l.desc || '') + '</b>' + (l.tipo === 'mo' && (l.codigo_mo || l.oferta) ? '<small class="dz-mut">' + esc([l.codigo_mo ? 'MO ' + l.codigo_mo : '', l.oferta ? '🏷️ ' + l.oferta : ''].filter(Boolean).join(' · ')) + '</small>' : '') +
      '<div class="pre-ayuda">' + htmlAyuda(l, i, S.gl) + '</div>' +
      (l.tipo !== 'mo' && l.ref ? '<div class="fbt" style="margin-top:4px"><button class="bt sec mini" data-pficha="' + i + '">🔍 Ficha</button>' + (S.albDeRef && S.albDeRef.has(nr) ? '<button class="bt sec mini" data-lalb="' + S.albDeRef.get(nr) + '">📄 Albarán</button>' : '') + '</div><div style="margin-top:4px">' + botonesRecambios({ matricula: p.matricula, vin: p.vin, ref: l.ref }, esc, { mini: true }) + '</div>' : '');
  }
  function editorPre(c, enfoca) {
    S.c = c;
    cargarAlbaranes(c);
    cargarCond(c); engancharRecambios(c, toast);
    const p = S.ed, g = S.info.puede.gestionar && p.estado !== 'anulado', tt = totalesPre(p.lineas);
    // 25/11/2026 (José): un presupuesto ACEPTADO no se puede cambiar (líneas, cantidades ni precios). Solo administración puede
    // desbloquearlo, y entonces es una versión nueva que el cliente tiene que volver a aceptar.
    const aceptado = !!(p.id && p.respuesta && p.respuesta.estado === 'aceptado'), gl = g && (!aceptado || S.desbloq === p.id);
    S.gl = gl;
    // aceptación en parte (30/11/2026): con el presupuesto pendiente se desmarca lo que el cliente no acepta; ya aceptado, se ve lo que quedó fuera
    const Rr = p.respuesta || { estado: 'pendiente' };
    if (S.noAcId !== p.id) { S.noAcId = p.id; S.noAc = new Set((Rr.noAceptadas || []).map(String)); S.motivos = Object.assign({}, Rr.motivos || {}); }
    R.acepta = p.id && p.estado !== 'anulado' && (Rr.estado === 'pendiente' ? g : (Rr.noAceptadas || []).length) ? { no: S.noAc, editable: g && Rr.estado === 'pendiente', alCambiar: (uid, no) => {
      if (no) { const m = prompt('¿Por qué no acepta esta línea? (opcional)', S.motivos[uid] || ''); if (m === null) { editorPre(c); return; } S.noAc.add(uid); S.motivos[uid] = m.trim(); }
      else { S.noAc.delete(uid); delete S.motivos[uid]; }
      editorPre(c);
    } } : null;
    const dmy = f => f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : '';
    const dis = g ? '' : ' disabled';
    let h = '<div class="dz-barra"><button class="bt sec" data-pvolver="1">‹ Volver</button><b class="dz-tit">' + (p.id ? 'PRE ' + p.numero : 'Nuevo presupuesto') + '</b>' +
      (p.estado === 'anulado' ? '<span class="dz-est mal">✖️ anulado</span>' : p.id ? '<span class="dz-est ' + esc(Rr.estado) + '">' + ({ pendiente: '⏳ pendiente', aceptado: S.noAc.size ? '👍 aceptado en parte' : '👍 aceptado', rechazado: '👎 no aceptado' }[Rr.estado] || '') + '</span>' : '') +
      '<small class="ga-ayuda dz-guard" data-pestguard="1">' + estadoGuardado() + '</small><span style="flex:1"></span>' +
      (p.matricula ? '<button class="bt sec" data-pcoche="1" title="Datos del coche sin salir del presupuesto">🚗 Coche</button>' : '') + (cerrable ? '<button class="bt sec" data-pocerrar="1">✕ Cerrar</button>' : '') + '</div>';
    // Cabecera fija: OT, coche, entrega prevista y título
    h += '<div class="dz-cab">' + (fijo ? '<div class="dz-campo"><small>OT</small><b>' + esc(p.ot || '—') + (p.matricula ? ' · ' + esc(p.matricula) : '') + '</b><span class="dz-mut">' + esc([p.vehiculo, p.km ? Number(p.km).toLocaleString('es-ES') + ' km' : ''].filter(Boolean).join(' · ')) + '</span></div>'
        : '<label class="dz-campo dz-ot"><small>OT (número o matrícula)</small><input id="eOt" value="' + esc(p.ot ? p.ot + (p.matricula ? ' · ' + p.matricula : '') : '') + '" placeholder="Busca la OT"' + dis + '><div class="lista dz-otl" id="eOtL"></div></label>' +
          (!p.otId ? '<label class="dz-campo"><small>Matrícula</small><input id="eMat" value="' + esc(p.matricula) + '"' + dis + '></label><label class="dz-campo"><small>Vehículo</small><input id="eVeh" value="' + esc(p.vehiculo) + '"' + dis + '></label>' : '<div class="dz-campo"><small>Vehículo</small><span>' + esc([p.vehiculo, p.km ? Number(p.km).toLocaleString('es-ES') + ' km' : ''].filter(Boolean).join(' · ')) + '</span></div>')) +
      '<label class="dz-campo"><small>Entrega prevista *' + (p.fechaPrevista ? '' : ' ⚠️') + '</small><input type="date" id="eFp" value="' + esc(p.fechaPrevista || '') + '"' + dis + '></label>' +
      '<label class="dz-campo dz-tit2"><small>Título (para ti)</small><input id="eTit" value="' + esc(p.titulo) + '" placeholder="Ej.: distribución y bomba de agua"' + dis + '></label>' +
      (g ? '<button class="bt sec mini dz-fichas" data-pfichas="1">🚗👤 Coche y cliente</button>' : '') + '</div>';
    if (C()) h += '<div class="ga-cond">🤝 Condiciones de <b>' + esc(C().cliente) + '</b>: ' + esc(C().texto) + '</div>';
    if (aceptado && g) h += '<div class="fnota" style="margin:6px 0">🔒 <b>Aceptado por el cliente: las líneas no se pueden cambiar.</b> Si hace falta algo más, usa «🔎 Comunicar al cliente» (ampliación) o haz un presupuesto nuevo.' + (S.info.puede.quitarDiagnosis && S.desbloq !== p.id ? ' <button class="bt sec mini" data-pdesbloq="1">🔓 Desbloquear (administración)</button>' : S.desbloq === p.id ? ' <b>Desbloqueado: al guardar será una versión nueva y el cliente tendrá que aceptarla otra vez.</b>' : '') + '</div>';
    // Rejilla y, debajo, los atajos para traer líneas
    h += '<div class="dz-main"><section class="dz-izq"><div id="eRej"></div>' +
      (gl ? '<div class="dz-atajos"><span class="dz-mut">Intro = siguiente casilla · ↑↓ elegir · Ctrl+Supr = quitar</span><span style="flex:1"></span>' +
        (p.otId || otRef ? '<button class="bt sec mini" data-padd="trot">⏱️ Trabajos de la OT</button><button class="bt sec mini" data-padd="ot">📦 Piezas de la OT</button>' : '') +
        (puedeCatalogo ? '<button class="bt sec mini" data-padd="cat">🧰 Del catálogo</button>' : '') + '<button class="bt sec mini" data-padd="diag">🩺 Diagnosis</button></div>' : '') +
      (R.acepta && R.acepta.editable ? '<small class="dz-mut" style="display:block;margin:4px 2px">✓ Desmarca lo que el cliente no acepta antes de pulsar «👍 Lo acepta»: no pasará al albarán ni a Trabajos.</small>' : '') +
      ((Rr.noAceptadas || []).length && Rr.estado === 'aceptado' ? '<div class="fnota" style="margin:6px 0">No acepta: ' + p.lineas.filter(l => S.noAc.has(String(l.uid))).map(l => esc(l.desc) + (S.motivos[l.uid] ? ' (' + esc(S.motivos[l.uid]) + ')' : '')).join(' · ') + '</div>' : '') +
      '</section><aside class="dz-lado">';
    // Totales
    h += '<div class="dz-caja"><div id="eAyTot">' + htmlAyudaTot() + '</div><div class="dz-tot" id="eTot">' + kpiTot(tt) + '</div>' +
      (S.noAc.size ? '<div class="dz-tot"><div><span>Lo aceptado (con IVA)</span><b>' + eur(totalesPre(p.lineas.filter(l => !S.noAc.has(String(l.uid)))).total) + '</b></div></div>' : '') + '</div>';
    h += '<div class="dz-caja" id="ePay" data-pay="' + R.sel + '">' + htmlLineaSel(R.sel) + '</div>';
    h += '<div class="dz-caja"><label class="dz-campo"><small>Notas (salen en el PDF)</small><textarea id="eNot" rows="2"' + dis + '>' + esc(p.notas || '') + '</textarea></label>' + (g ? '<button class="bt pri" data-pguardar="1" style="width:100%;margin-top:6px">💾 Guardar</button>' : '') + '</div>';
    if (p.id) {
      h += '<div class="dz-caja"><b>Cliente</b><div class="fbt"><button class="bt sec" data-ppdf="ver">👁 Ver PDF</button><button class="bt sec" data-ppdf="imprimir">🖨️ Imprimir</button>' + (alEnviar && p.estado !== 'anulado' ? '<button class="bt pri" data-penviar="1">📤 Enviar</button>' : '') + '</div>';
      if (p.estado !== 'anulado') {
        h += '<div class="pres-resp ' + esc(Rr.estado) + '" style="margin-top:6px">' + (Rr.en ? '<small>' + esc(new Date(Rr.en).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + (Rr.quien ? ' · ' + esc(Rr.quien) : '') + (Rr.firmada ? ' · ✍️ firmado por ' + esc(Rr.firmante) : Rr.estado === 'aceptado' ? ' · sin firma' : '') + (Rr.nota ? ' · ' + esc(Rr.nota) : '') + '</small>' : '') +
          (S.info.puede.gestionar ? '<div class="fbt">' + (Rr.estado !== 'aceptado' ? '<button class="bt ok" data-presp="aceptado">👍 Lo acepta' + (S.noAc.size ? ' (sin ' + S.noAc.size + ')' : '') + '</button>' : '') + (Rr.estado !== 'rechazado' ? '<button class="bt sec" data-presp="rechazado">👎 No</button>' : '') + (Rr.estado !== 'pendiente' ? '<button class="bt sec" data-presp="pendiente">↩️ Pendiente</button>' : '') + '</div>' : '') + '</div>';
      }
      h += '</div>';
      if (g && p.estado !== 'anulado' && S.info.puede.gestionar) h += '<button class="bt t-nueva dz-alb" data-palb="1">Pasar a albarán ›</button><small class="dz-mut" style="text-align:center">Copia al albarán las líneas aceptadas. El presupuesto queda tal cual.</small>';
      if (g) h += '<button class="bt sec mini" data-pest2="anulado" style="align-self:flex-start">✖️ Anular presupuesto</button>';
    }
    h += '</aside></div>';
    c.innerHTML = '<div class="dz">' + h + '</div>';
    R.pintar(c.querySelector('#eRej'), enfoca);
    pedirAyuda(c);
    // OT
    const io = c.querySelector('#eOt');
    if (io && g) io.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
      const txt = io.value.trim(); const l = c.querySelector('#eOtL'); if (txt.length < 2) { l.innerHTML = ''; return; }
      const r = await api('GET', '/api/materiales/presupuestos/ots?q=' + encodeURIComponent(txt));
      l.innerHTML = (r.ots || []).map(o => '<button class="fila" data-pot="' + o.id + '"><div class="n"><b>' + (o.abierta ? '🟢 ' : '') + 'OT ' + esc(o.ot) + ' · ' + esc(o.matricula) + '</b><small>' + esc([o.vehiculo, o.cliente].filter(Boolean).join(' · ')) + '</small></div></button>').join('') || '<div class="vacio" style="padding:8px">Ninguna OT.</div>';
      l._ots = r.ots || [];
    }, 300); });
    // 09/12/2026: matrícula nueva (presupuesto sin OT) que no está en las fichas → ofrecer darla de alta con su titular
    c.onchange = async ev => {
      if (ev.target.id !== 'eMat' || !ev.target.value.trim()) return;
      leerCab(c);
      const { ofrecerAltaCoche } = await import('./coche-nuevo.js');
      ofrecerAltaCoche({ api, toast, esc }, p.matricula, null, v => { p.matricula = v.matricula; p.vehiculo = [v.marca, v.modelo].filter(Boolean).join(' '); p.vin = v.bastidor || p.vin; toast('Coche dado de alta: pulsa Guardar'); editorPre(c); });
    };
    c.onclick = async ev => {
      const b = ev.target.closest('button'); if (!b) return;
      leerCab(c);
      if (b.dataset.payusar) { const [i, campo, v] = b.dataset.payusar.split('|'); const l = p.lineas[+i]; if (!l) return; l[campo] = Number(v); PL.abierta = +i; toast(campo === 'uds' ? 'Horas: ' + String(v).replace('.', ',') : 'Precio: ' + eur(Number(v))); return editorPre(c); }
      if (b.dataset.pot) { const o = (c.querySelector('#eOtL')._ots || []).find(x => String(x.id) === b.dataset.pot); if (o) Object.assign(p, { otId: o.id, ot: o.ot, matricula: o.matricula, vehiculo: o.vehiculo, vin: o.vin, km: o.km }); return editorPre(c); }
      if (b.dataset.pres) {
        const x = c.querySelector('#eBusL')._res[+b.dataset.pres];
        p.lineas.push(lineaMaterial(x, dtoDe)); PL.abierta = -1;
        return editorPre(c);
      }
      if (b.dataset.pdesbloq) {
        if (!confirm('Este presupuesto ya está ACEPTADO por el cliente.\n\nSi cambias las líneas será una versión nueva: quedará pendiente y el cliente tendrá que aceptarla otra vez. La aceptación anterior queda guardada.\n\n¿Desbloquearlo?')) return;
        S.desbloq = S.ed.id; return editorPre(c);
      }
      if (b.dataset.lalb) { const { verAlbaranProv } = await import('./albaran-prov.js'); return verAlbaranProv({ api, esc, toast }, b.dataset.lalb); }
      if (b.dataset.padd === 'trot') {
        const nuevas = await elegirTrabajosOT(p);
        if (!nuevas || (!nuevas.length && !(nuevas.subidas || []).length)) return;
        p.lineas.push(...nuevas); PL.abierta = -1;
        if ((nuevas.subidas || []).length) alert('⚠️ Se ha fichado más tiempo del previsto; la mano de obra sube:\n\n' + nuevas.subidas.join('\n'));
        else toast(nuevas.length === 1 ? '1 trabajo añadido' : nuevas.length + ' trabajos añadidos');
        return editorPre(c);
      }
      if (b.dataset.padd === 'ot') {
        const nuevas = await elegirPiezasOT(p);
        if (!nuevas || !nuevas.length) return;
        p.lineas.push(...nuevas); PL.abierta = -1;
        toast(nuevas.length === 1 ? '1 pieza añadida' : nuevas.length + ' piezas añadidas'); return editorPre(c);
      }
      if (b.dataset.padd === 'cat') {
        const r = await elegirTrabajo({ api, toast, esc }, { ot: otRef, otId: p.otId || '', titulo: '🧰 Añadir al presupuesto' });
        if (!r) return;
        p.lineas.push(...r.lineas); PL.abierta = -1;
        toast(r.tipo === 'material' ? 'Pieza añadida' : 'Añadido: ' + r.desc); return editorPre(c);
      }
      if (b.dataset.pficha) { const l = p.lineas[+b.dataset.pficha]; return fichaMaterial({ api, toast, esc }, { id: l.material_id, codigo: l.ref }); }
      if (b.dataset.padd === 'mat') { const ib2 = c.querySelector('#eBus'); if (ib2) { ib2.scrollIntoView({ block: 'center' }); ib2.focus(); } return; }
      if (b.dataset.padd === 'mo') { p.lineas.push(lineaMO('MANO DE OBRA', 1)); PL.abierta = p.lineas.length - 1; return editorPre(c); }
      if (b.dataset.padd === 'diag') { p.lineas.unshift(lineaMO((S.info.config.diagnosis || 'DIAGNOS').toUpperCase() === 'DIAGNOS' ? 'DIAGNOSIS' : S.info.config.diagnosis, 1)); PL.abierta = -1; return editorPre(c); }
      if (b.dataset.padd === 'libre') { p.lineas.push({ tipo: 'libre', ref: '', desc: '', uds: 1, precio: 0, dto: 0, iva: 21 }); PL.abierta = p.lineas.length - 1; return editorPre(c); }
      if (b.dataset.pquita) {
        const l = p.lineas[+b.dataset.pquita];
        if (sinAcentos(l.desc).includes(sinAcentos(S.info.config.diagnosis || 'DIAGNOS')) && !S.info.puede.quitarDiagnosis) return toast('La diagnosis siempre se cobra: solo administración puede quitarla', 'err');
        p.lineas.splice(+b.dataset.pquita, 1); PL.abierta = -1; return editorPre(c);
      }
      // PDF del cliente: antes se guarda lo cambiado y se pide la fecha prevista de entrega (obligatoria, RD 1457/1986)
      if (b.dataset.ppdf) {
        if (!p.fechaPrevista && !p.fechaPrevistaOT) {
          toast('Pon la fecha prevista de entrega del vehículo reparado (aquí o en «📅 Fechas y datos» de la OT): es obligatoria en el presupuesto', 'err');
          const f = c.querySelector('#eFp'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); }
          return;
        }
        const w = b.dataset.ppdf === 'ver' ? window.open('', '_blank') : null;
        if (!(await guardarSiCambios(c))) { if (w) w.close(); return; }
        const url = '/api/materiales/presupuestos/' + p.id + '/pdf';
        if (w) { w.location = url + '?t=' + Date.now(); return; }
        const { imprimir } = await import('./imprimir.js');
        return imprimir(url, toast);
      }
      if (b.dataset.pfac) {
        const ref = otRef || (p.otId ? String(900000000 + Number(p.otId)) : '');
        if (!confirm('¿Preparar la factura de esta OT? Se abre el borrador en Facturación para revisarlo antes de emitirlo.')) return;
        const x = await api('POST', '/api/facturacion/borradores', { otRef: ref }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) return toast(x.error || 'No se pudo preparar la factura', 'err');
        location.hash = '#/facturacion/borrador/' + x.id; return;
      }
      // 30/11/2026: «Pasar a albarán ›»: albarán de la app con las líneas aceptadas de este presupuesto
      if (b.dataset.palb) {
        if (!(await guardarSiCambios(c))) return;
        const pa = S.ed || p;
        const x = await api('GET', '/api/materiales/presupuestos/' + pa.id).catch(() => null);
        const ref = (x && x.ok && x.presupuesto.otRef) || otRef;
        if (!ref) { toast('Primero elige arriba la OT de este presupuesto y guarda'); const f = c.querySelector('#eOt'); if (f) f.focus(); return; }
        const R0 = (x && x.ok && x.presupuesto.respuesta) || pa.respuesta || {};
        if (R0.estado === 'rechazado') return toast('El cliente no aceptó este presupuesto', 'err');
        if (R0.estado !== 'aceptado' && !confirm('El cliente aún no ha aceptado este presupuesto. ¿Pasar al albarán todas sus líneas?')) return;
        b.disabled = true;
        const r = await api('POST', '/api/albaranes', { ot: ref, presupuestos: [pa.id] }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        b.disabled = false;
        if (!r.ok) return toast(r.error || 'No se pudo hacer el albarán', 'err');
        toast('Albarán ALB ' + r.numero + ' hecho');
        if (alAlbaran) return alAlbaran(r.id, ref);
        return;
      }
      if (b.dataset.pfichas) {
        leerCab(c);
        const { hojaVehiculo } = await import('./fichas-edit.js');
        const mat = String(p.matricula || '').replace(/[\s-]/g, '');
        return hojaVehiculo({ api, toast, esc }, { matricula: mat, inicial: { matricula: mat }, alGuardar: v => {
          if (!p.otId) { p.matricula = v.matricula; p.vehiculo = [v.marca, v.modelo].filter(Boolean).join(' '); }
          p.vin = v.bastidor || p.vin; if (v.km && !p.km) p.km = Number(v.km) || p.km;
          toast('Datos guardados' + (v.titular ? ' · titular: ' + v.titular.nombre : '') + (p.otId ? '' : ': pulsa Guardar'));
          editorPre(c);
        } });
      }
      if (b.dataset.pcoche) { const { hojaHistorialCoche } = await import('./historial-coche.js'); return hojaHistorialCoche({ api, esc }, p.matricula); }
      if (b.dataset.pguardar) {
        b.disabled = true;
        const ok = await guardar();
        b.disabled = false;
        if (!ok) return;
        toast('Guardado'); return editorPre(c);
      }
      if (b.dataset.pgt) { window.open('/api/materiales/presupuestos/' + p.id + '/gt.pdf?modo=' + b.dataset.pgt, '_blank'); return; }
      if (b.dataset.pcopiar) {
        const mat = p.lineas.filter(l => l.tipo !== 'mo'), mo = p.lineas.filter(l => l.tipo === 'mo');
        const imp = l => r2(nf(l.uds) * nf(l.precio) * (1 - nf(l.dto) / 100)).toFixed(2).replace('.', ',');
        const txt = 'MATERIAL\nREFERENCIA\tDESCRIPCION\tPVP\tCANTIDAD\tDTO\tPRECIO FINAL\n' + mat.map(l => [l.ref, sinAcentos(l.desc), nf(l.precio).toFixed(2).replace('.', ','), l.uds, l.dto + '%', imp(l)].join('\t')).join('\n') +
          '\n\nMANO DE OBRA\nCONCEPTO\tPRECIO\tCANTIDAD\tDTO\tPRECIO FINAL\n' + mo.map(l => [sinAcentos(l.desc), nf(l.precio).toFixed(2).replace('.', ','), l.uds, l.dto + '%', imp(l)].join('\t')).join('\n');
        try { await navigator.clipboard.writeText(txt); toast('Tablas copiadas'); } catch (e) { toast('No se pudo copiar', 'err'); }
        return;
      }
      if (b.dataset.pest2) {
        let motivo = '';
        if (b.dataset.pest2 === 'anulado') { motivo = prompt('Motivo de la anulación'); if (!motivo) return; }
        const r = await api('POST', '/api/materiales/presupuestos/' + p.id + '/estado', { estado: b.dataset.pest2, motivo });
        if (!r.ok) return toast(r.error || 'No se pudo', 'err');
        p.estado = b.dataset.pest2; toast('Hecho'); if (alGuardado) alGuardado(S.ed); return editorPre(c);
    }
    if (b.dataset.presp) {
      let nota = '';
      let fir = null;
      if (b.dataset.presp === 'aceptado') { fir = await pedirFirma({ esc, titulo: '👍 El cliente acepta el presupuesto PRE ' + p.numero, texto: 'Que firme aquí, en la pantalla. Si lo ha aceptado por teléfono o WhatsApp, pulsa «Sin firma» y apunta cómo.', nombre: '', wacom: { tipo: 'presupuesto', ref: 'PRE ' + p.numero, texto: 'Aceptación del presupuesto PRE ' + p.numero, textoWacom: 'Acepto el presupuesto PRE ' + p.numero },
        casilla: 'He leído y acepto el presupuesto y sus condiciones', condiciones: S.info.condiciones || '' }); if (!fir) return; nota = fir.nota; }
      else if (b.dataset.presp === 'rechazado') { nota = prompt('Nota (opcional): por qué no lo acepta', ''); if (nota === null) return; }
      const parte = b.dataset.presp === 'aceptado' && S.noAc && S.noAc.size ? { noAceptadas: [...S.noAc], motivos: S.motivos } : {};
      const r = await api('POST', '/api/materiales/presupuestos/' + p.id + '/respuesta', Object.assign({ respuesta: b.dataset.presp, nota }, parte, fir && fir.firma ? { firma: fir.firma, firmante: fir.firmante, acepto: !!fir.acepto } : {}));
      if (!r.ok) return toast(r.error || 'No se pudo', 'err');
      p.respuesta = { estado: b.dataset.presp, en: new Date().toISOString(), quien: 'tú', nota, firmada: !!(fir && fir.firma), firmante: fir ? fir.firmante : '', noAceptadas: b.dataset.presp === 'aceptado' ? [...(S.noAc || [])] : [], motivos: b.dataset.presp === 'aceptado' ? S.motivos || {} : {} }; S.noAcId = null; toast(fir && fir.firma ? 'Aceptado y firmado: el PDF ya lleva su firma y le llega el justificante por WhatsApp' : b.dataset.presp === 'aceptado' ? 'Aceptado: le llega el justificante por WhatsApp' : 'Apuntado'); if (alGuardado) alGuardado(S.ed); return editorPre(c);
    }
    if (b.dataset.penviar && alEnviar) {
      if (!(await guardarSiCambios(c))) return;
      const sigue = await repasoAntesDeEnviar({ api, esc, toast }, S.ed.id, { alCorregir: it => corregir(c, it) });
      if (sigue) return alEnviar(S.ed);
      return;
    }
    };
  }
  // Ayuda de cada línea (24/11/2026): últimas compras y PVP sugerido con el margen objetivo; horas fichadas de verdad en ese trabajo
  const n1 = v => String(v).replace('.', ',');
  const firmaL = l => [l.tipo, l.ref || '', l.desc || '', l.material_id || '', l.trabajo_id || ''].join('|');
  const fdm = f => f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(2, 4) : '';
  // 25/11/2026: trabajos de la pestaña Trabajos de la OT → líneas de mano de obra, con las horas fichadas de verdad (o las previstas)
  function elegirTrabajosOT(p) {
    return new Promise(async resolve => {
      const r = await api('GET', '/api/materiales/presupuestos/trabajos-ot?' + (p.otId ? 'otId=' + encodeURIComponent(p.otId) : 'ot=' + encodeURIComponent(otRef))).catch(() => null);
      if (!r || !r.ok) { toast((r && r.error) || 'No se pudieron cargar los trabajos de la OT', 'err'); return resolve(null); }
      if (!r.trabajos.length) { toast('Esta OT no tiene trabajos en la pestaña Trabajos.'); return resolve(null); }
      const nd = x => sinAcentos(String(x || '')).replace(/[^A-Z0-9]/g, '');
      const ya = new Set(p.lineas.filter(l => l.tipo === 'mo').flatMap(l => [l.uid ? 'u:' + l.uid : '', 'd:' + nd(l.desc)]));
      const esta = x => ya.has('u:' + x.uid) || ya.has('d:' + nd(x.desc));
      const h2 = m => Math.round(m / 60 * 100) / 100;
      // 03/12/2026: las horas de lo fichado solo cambian el tiempo si son MÁS que lo previsto (o que lo que ya tiene la línea), y se avisa
      const lineaDe = x => p.lineas.find(l => l.tipo === 'mo' && ((x.uid && l.uid === x.uid) || nd(l.desc) === nd(x.desc)));
      const mayor = x => Math.max(x.previsto || 0, x.fichado || 0);
      const filas = r.trabajos.map(x => ({ x, on: !esta(x), h: h2(mayor(x)) || 1, d: x.desc }));
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      document.body.appendChild(capa);
      const fin = v => { capa.remove(); resolve(v); };
      const hTxt = m => m ? String(h2(m)).replace('.', ',') + ' h' : '—';
      const pintar = () => {
        const n = filas.filter(f => f.on).length;
        const sube = filas.filter(f => esta(f.x) && !f.on && lineaDe(f.x) && h2(f.x.fichado || 0) > Number(lineaDe(f.x).uds || 0)).length;
        capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">⏱️ Trabajos de esta OT</h3><button class="bt sec mini" data-tox="1">✕</button></div>' +
          '<small style="color:var(--mut)">Marca los que pasan al presupuesto como mano de obra. Puedes cambiar el texto que verá el cliente. Las horas son las previstas; si se ha fichado más, las fichadas. Si un trabajo ya está en el presupuesto y se ha fichado más de lo que pone, se sube su tiempo. Puedes cambiarlas. Al aceptarse el presupuesto no se repiten en Trabajos.</small>' +
          '<div class="fbt" style="margin:8px 0"><button class="bt sec mini" data-toh="f">Usar horas fichadas</button><button class="bt sec mini" data-toh="p">Usar horas previstas</button></div><div class="lista">' +
          filas.map((f, i) => '<div class="fila"><input type="checkbox" data-toi="' + i + '"' + (f.on ? ' checked' : '') + ' style="width:22px;height:22px;flex:none">' +
            '<div class="n"><input data-tod="' + i + '" value="' + esc(f.d) + '" style="width:100%;font-weight:700;text-transform:uppercase" aria-label="Descripción en el presupuesto"><small>Previsto ' + hTxt(f.x.previsto) + ' · fichado ' + hTxt(f.x.fichado) + (f.x.quien ? ' (' + esc(f.x.quien) + ')' : '') + (f.x.fichado > (f.x.previsto || 0) && f.x.previsto ? ' · <b style="color:var(--rojo)">⚠️ fichado más de lo previsto</b>' : '') + (esta(f.x) ? ' · <b>ya está en el presupuesto</b>' + (lineaDe(f.x) && h2(f.x.fichado || 0) > Number(lineaDe(f.x).uds || 0) ? ' <b style="color:var(--rojo)">(tiene ' + n1(lineaDe(f.x).uds) + ' h: se sube a ' + n1(h2(f.x.fichado)) + ' h)</b>' : '') : '') + '</small></div>' +
            '<label style="width:84px;flex:none"><small>Horas</small><input data-toh2="' + i + '" inputmode="decimal" value="' + String(f.h).replace('.', ',') + '" style="width:100%"></label></div>').join('') + '</div>' +
          '<button class="bt pri" data-took="1" style="width:100%;margin-top:10px"' + (n || sube ? '' : ' disabled') + '>' + (n ? 'Añadir ' + n + (n === 1 ? ' trabajo' : ' trabajos') + ' al presupuesto' : '') + (n && sube ? ' y ' : '') + (sube ? 'subir el tiempo de ' + sube + (sube === 1 ? ' línea' : ' líneas') : '') + '</button></div>';
      };
      capa.addEventListener('change', e => {
        const t = e.target.closest('[data-toi]'); if (t) { filas[+t.dataset.toi].on = t.checked; return pintar(); }
        const dd = e.target.closest('[data-tod]'); if (dd) { filas[+dd.dataset.tod].d = dd.value.trim() || filas[+dd.dataset.tod].x.desc; return; }
        const hh = e.target.closest('[data-toh2]'); if (hh) { const v = parseFloat(hh.value.replace(',', '.')); if (v > 0) filas[+hh.dataset.toh2].h = Math.round(v * 100) / 100; }
      });
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-tox]')) return fin(null);
        const u = e.target.closest('[data-toh]');
        if (u) { filas.forEach(f => { const m = u.dataset.toh === 'f' ? mayor(f.x) : f.x.previsto || f.x.fichado; f.h = h2(m) || 1; }); return pintar(); }
        if (e.target.closest('[data-took]')) {
          capa.querySelectorAll('[data-tod]').forEach(x => { filas[+x.dataset.tod].d = x.value.trim() || filas[+x.dataset.tod].x.desc; });
          capa.querySelectorAll('[data-toh2]').forEach(x => { const v = parseFloat(x.value.replace(',', '.')); if (v > 0) filas[+x.dataset.toh2].h = Math.round(v * 100) / 100; });
        }
        if (e.target.closest('[data-took]')) {
          // las que ya están: solo se sube el tiempo si lo fichado es mayor
          const subidas = [];
          filas.filter(f => esta(f.x) && !f.on).forEach(f => { const l = lineaDe(f.x), hf = h2(f.x.fichado || 0); if (l && hf > Number(l.uds || 0)) { subidas.push(l.desc + ': ' + n1(l.uds) + ' → ' + n1(hf) + ' h'); l.uds = hf; } });
          const nuevas = filas.filter(f => f.on).map(f => Object.assign(lineaMO(f.d, f.h), { uid: f.x.uid, trabajo_id: f.x.trabajo_id || null, codigo_mo: f.x.codigo_mo || undefined }));
          filas.filter(f => f.on && f.x.fichado > (f.x.previsto || 0) && f.x.previsto && f.h > h2(f.x.previsto)).forEach(f => subidas.push(f.d + ': previsto ' + n1(h2(f.x.previsto)) + ' → fichado ' + n1(f.h) + ' h'));
          nuevas.subidas = subidas;
          fin(nuevas);
        }
      });
      pintar();
    });
  }

  // 25/11/2026: piezas compradas para esta OT (aviso del albarán, Compras, foto o GemiCar) → líneas de material a PVP.
  // Las que ya están en el presupuesto salen desmarcadas.
  function elegirPiezasOT(p) {
    return new Promise(async resolve => {
      const r = await api('GET', '/api/materiales/presupuestos/piezas-ot?' + (p.otId ? 'otId=' + encodeURIComponent(p.otId) : 'ot=' + encodeURIComponent(otRef))).catch(() => null);
      if (!r || !r.ok) { toast((r && r.error) || 'No se pudieron cargar las piezas de la OT', 'err'); return resolve(null); }
      if (!r.piezas.length) { toast('Esta OT no tiene piezas de proveedor puestas. Ponla en el aviso del albarán o en Compras.'); return resolve(null); }
      const nr = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      S.albDeRef = new Map(r.piezas.filter(x => x.albaranId && x.ref).map(x => [nr(x.ref), x.albaranId]));
      const ya = new Set(p.lineas.map(l => nr(l.ref)).filter(Boolean));
      const marc = r.piezas.map(x => !ya.has(nr(x.ref)));
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      document.body.appendChild(capa);
      const fin = v => { capa.remove(); resolve(v); };
      const pintar = () => {
        const n = marc.filter(Boolean).length;
        capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">📦 Piezas compradas para esta OT</h3><button class="bt sec mini" data-pox="1">✕</button></div>' +
          '<small style="color:var(--mut)">Marca las que pasan al presupuesto. Precio = PVP del albarán del proveedor, sin su descuento.</small><div class="lista" style="margin-top:8px">' +
          r.piezas.map((x, i) => '<label class="fila" style="cursor:pointer"><input type="checkbox" data-poi="' + i + '"' + (marc[i] ? ' checked' : '') + ' style="width:22px;height:22px;flex:none">' +
            '<div class="n"><b>' + esc((x.ref ? x.ref + ' · ' : '') + x.desc) + '</b><small>' + esc(String(x.uds).replace('.', ',') + ' ud · ' + x.proveedor + (x.albaran ? ' · alb. ' + x.albaran : '')) +
            (ya.has(nr(x.ref)) ? ' · <b>ya está en el presupuesto</b>' : '') + '</small>' + (x.albaranId ? '<button type="button" class="bt sec mini" data-poalb="' + x.albaranId + '" style="margin-top:3px">📄 Ver albarán</button>' : '') + '</div><div style="text-align:right;white-space:nowrap"><b>' + eur(x.precio) + '</b><br><small style="color:var(--mut)">' + (x.deCatalogo ? 'PVP catálogo' : x.precio ? 'PVP albarán' : 'sin precio') + '</small></div></label>').join('') + '</div>' +
          '<button class="bt pri" data-pook="1" style="width:100%;margin-top:10px"' + (n ? '' : ' disabled') + '>Añadir ' + n + (n === 1 ? ' pieza' : ' piezas') + ' al presupuesto</button></div>';
      };
      capa.addEventListener('change', e => { const t = e.target.closest('[data-poi]'); if (t) { marc[+t.dataset.poi] = t.checked; pintar(); } });
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-pox]')) return fin(null);
        const va = e.target.closest('[data-poalb]');
        if (va) { e.preventDefault(); import('./albaran-prov.js').then(m => m.verAlbaranProv({ api, esc, toast }, va.dataset.poalb)); return; }
        if (e.target.closest('[data-pook]')) fin(r.piezas.filter((_, i) => marc[i]).map(x => ({ tipo: 'material', ref: x.ref, desc: x.desc, uds: x.uds || 1, precio: x.precio || 0,
          dto: x.material_id ? dtoDe(x.tipoId) : 0, iva: x.iva || 21, material_id: x.material_id, tarifa_id: null, _coste: x._coste || null })));
      });
      pintar();
    });
  }

  function htmlAyuda(l, i, g) {
    const a = S.ay && S.ay.lineas && S.ay.lineas[i]; if (!a || (S.ay.firma || {})[i] !== firmaL(l)) return '';   // de otra línea (se ha quitado o movido)
    let h = '';
    if (a.tiempos) {
      const tm = a.tiempos;
      h += '<div>⏱️ Fichado de verdad: <b>' + n1(tm.horas) + ' h</b> <small>(mediana de ' + tm.veces + ' veces)</small>' + (tm.modelo ? ' · en ' + esc(tm.modelo.nombre) + ': <b>' + n1(tm.modelo.horas) + ' h</b> <small>(' + tm.modelo.veces + ')</small>' : '') + '</div>';
      if (g) h += '<div class="pre-ay-bts">' + (nf(l.uds) !== tm.horas ? '<button class="bt sec mini" data-payusar="' + i + '|uds|' + tm.horas + '">Usar ' + n1(tm.horas) + ' h</button>' : '') +
        (tm.modelo && tm.modelo.horas !== tm.horas && nf(l.uds) !== tm.modelo.horas ? '<button class="bt sec mini" data-payusar="' + i + '|uds|' + tm.modelo.horas + '">Usar ' + n1(tm.modelo.horas) + ' h (este modelo)</button>' : '') + '</div>';
    }
    if (a.pvpSugerido != null) {
      h += '<div>💡 PVP sugerido <b>' + eur(a.pvpSugerido) + '</b> <small>(margen ' + a.margenObjetivo + ' %)</small>' + (a.margenPct != null ? ' · ahora deja <b' + (a.margenBajo ? ' style="color:var(--rojo)"' : '') + '>' + n1(a.margenPct) + ' %</b>' : '') + '</div>';
      if (a.margenBajo) h += '<div style="color:var(--rojo)">⚠️ Este precio deja menos del ' + (S.ay.margenes || {}).minimo + ' % de margen.</div>';
      if (a.compras && a.compras.length) h += '<div><small>🛒 Compras: ' + a.compras.map(x => esc(x.proveedor) + ' ' + eur(x.precio) + ' (' + fdm(x.fecha) + ')').join(' · ') + '</small></div>';
      else if (a.coste != null) h += '<div><small>🛒 Coste de referencia: ' + eur(a.coste) + (a.costeDe === 'medio' ? ' (precio medio de GemiCar)' : ' (última compra)') + '</small></div>';
      if (g && Math.abs(nf(l.precio) - a.pvpSugerido) >= 0.05) h += '<div class="pre-ay-bts"><button class="bt sec mini" data-payusar="' + i + '|precio|' + a.pvpSugerido + '">Usar ' + eur(a.pvpSugerido) + '</button></div>';
    }
    return h;
  }
  function htmlAyudaTot() {
    const ls = S.ay && S.ay.lineas; if (!ls || !S.ed) return '';
    const bajos = Object.entries(ls).filter(([i, a]) => a.margenBajo && S.ed.lineas[+i] && (S.ay.firma || {})[i] === firmaL(S.ed.lineas[+i])).map(([i]) => S.ed.lineas[+i]);
    return bajos.length ? '<div class="fnota err" style="margin:6px 0">⚠️ ' + bajos.length + ' pieza' + (bajos.length > 1 ? 's dejan' : ' deja') + ' poco margen: ' + bajos.map(l => esc(l.ref || l.desc)).join(', ') + '. Tócala para ver el PVP sugerido.</div>' : '';
  }
  let tAy = null, ayClave = '';
  function pedirAyuda(c) {
    clearTimeout(tAy);
    tAy = setTimeout(async () => {
      const p = S.ed; if (!p) return;
      const ls = p.lineas.map((l, i) => ({ k: i, tipo: l.tipo, ref: l.ref, material_id: l.material_id, desc: l.desc, trabajo_id: l.trabajo_id, precio: l.precio, dto: l.dto, auto: !!l.auto }))
        .filter(l => l.tipo === 'mo' || (l.tipo === 'material' && !l.auto && (l.ref || l.material_id)));
      const clave = JSON.stringify([p.vehiculo, ls]);
      if (clave === ayClave) return;
      ayClave = clave;
      if (!ls.length) { S.ay = null; return; }
      const r = await api('POST', '/api/materiales/presupuestos/ayuda', { vehiculo: p.vehiculo || '', lineas: ls }).catch(() => null);
      if (!r || !r.ok || clave !== ayClave || S.ed !== p) return;
      S.ay = r; S.ay.firma = Object.fromEntries(p.lineas.map((l, i) => [i, firmaL(l)]));
      const g = S.info.puede.gestionar && p.estado !== 'anulado';
      { const el = c.querySelector('#ePay'); if (el && p.lineas[+el.dataset.pay]) el.innerHTML = htmlLineaSel(+el.dataset.pay); }
      // marca ⚠️ en el importe de las piezas con poco margen
      c.querySelectorAll('[data-rimp]').forEach(el => el.classList.toggle('rd-bajo', !!(r.lineas[el.dataset.rimp] && r.lineas[el.dataset.rimp].margenBajo)));
      c.querySelectorAll('[data-linab]').forEach(el => { const a = r.lineas[el.dataset.linab]; const ya = el.querySelector('.pre-ay-marca'); if (ya) ya.remove(); if (a && a.margenBajo) el.insertAdjacentHTML('beforeend', '<span class="pre-ay-marca" title="Poco margen">⚠️</span>'); });
      const t = c.querySelector('#eAyTot'); if (t) t.innerHTML = htmlAyudaTot();
    }, 450);
  }
  // «Ir» / «Corregir» del repaso: abre la cabecera y marca el campo, o abre la línea
  async function corregir(c, it) {
    if (!it) return;
    if (it.campo) {
      const { senalar } = await import('./validar.js'); setTimeout(() => senalar(it.texto, [it.campo]), 50);
      return;
    }
    const i = it.linea != null ? it.linea : (it.lineas || [])[0];
    if (i == null) return;
    R.sel = i; editorPre(c, [i, 'precio']);
    const el = c.querySelector('#ePay'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  // Guardado (24/11/2026): «💾 Guardar», y solo al salir (Volver, Cerrar o tocar fuera) si hay cambios sin guardar.
  // Así se puede dejar a medias y seguir más adelante (queda en borrador en la lista de presupuestos de la OT).
  const cuerpo = p => ({ otId: p.otId, ot: p.ot, matricula: p.matricula, vehiculo: p.vehiculo, vin: p.vin, km: p.km, titulo: p.titulo, notas: p.notas, lineas: p.lineas, fechaPrevista: p.fechaPrevista || '' });
  let guardadoComo = ed && ed.id ? JSON.stringify(cuerpo(ed)) : JSON.stringify(cuerpo(nuevoPre()));
  const hayCambios = () => S.ed && S.info.puede.gestionar && S.ed.estado !== 'anulado' && JSON.stringify(cuerpo(S.ed)) !== guardadoComo;
  function estadoGuardado() { return !S.info.puede.gestionar ? '' : hayCambios() ? '✏️ Cambios sin guardar: se guardan solos al salir' : S.ed && S.ed.id ? '💾 Guardado: puedes salir y seguir más adelante' : ''; }
  async function guardar() {
    const p = S.ed;
    const version = { modificado: p.modificado || null };   // si otra persona lo cambia mientras tanto, el servidor no lo pisa
    let r = await api(p.id ? 'PUT' : 'POST', '/api/materiales/presupuestos' + (p.id ? '/' + p.id : ''), Object.assign(cuerpo(p), version)).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok && r.confirmar) { if (!confirm(r.error)) return false; r = await api('PUT', '/api/materiales/presupuestos/' + p.id, Object.assign(cuerpo(p), version, { confirmarCambio: true })).catch(() => ({ ok: false, error: 'Sin conexión' })); }
    if (!r.ok && r.cambiado) {   // no se pisa lo de la otra persona; si quiere, se abre lo último (lo suyo de ahora se pierde)
      if (confirm(r.error + '\n\n¿Abrir ya la versión de la otra persona? (Cancelar = quedarte aquí para apuntar lo tuyo)')) {
        const x = await api('GET', '/api/materiales/presupuestos/' + p.id).catch(() => null);
        if (x && x.ok) { S.ed = x.presupuesto; guardadoComo = JSON.stringify(cuerpo(S.ed)); if (S.c) editorPre(S.c); }
      }
      return false;
    }
    if (!r.ok) { toast(r.error || 'No se pudo guardar', 'err'); return false; }
    const x = await api('GET', '/api/materiales/presupuestos/' + r.id).catch(() => null); if (x && x.ok) S.ed = x.presupuesto; else S.ed.id = r.id;
    guardadoComo = JSON.stringify(cuerpo(S.ed));
    if (alGuardado) alGuardado(S.ed);
    if (alCambiar) alCambiar(S.ed);
    return true;
  }
  // La llama quien abrió el editor antes de cerrarlo: guarda si hay cambios. Devuelve false si no se pudo (no se cierra).
  async function guardarSiCambios(c) {
    if (c) leerCab(c);
    if (!hayCambios()) return true;
    if (!S.ed.lineas.length && !S.ed.id) return true;          // presupuesto nuevo vacío: no se guarda nada
    const ok = await guardar();
    if (ok) toast('💾 Presupuesto guardado: lo tienes en borrador para seguir más adelante');
    return ok;
  }
  const kpiTot = t => '<div><span>Material</span><b>' + eur(t.mat) + '</b></div><div><span>Mano de obra</span><b>' + eur(t.mo) + '</b></div><div><span>Base imponible</span><b>' + eur(t.base) + '</b></div><div><span>IVA</span><b>' + eur(t.iva) + '</b></div><div class="dz-total"><span>TOTAL</span><b>' + eur(t.total) + '</b></div>' + (t.pvp !== t.base ? '<small class="dz-mut">a PVP sin descuentos: ' + eur(t.pvp) + '</small>' : '');
  function leerCab(c) {
    const p = S.ed; if (!p) return;
    const v2 = id => { const x = c.querySelector('#' + id); return x ? x.value.trim() : null; };
    if (v2('eTit') != null) p.titulo = v2('eTit');
    if (v2('eFp') != null) p.fechaPrevista = v2('eFp');
    if (v2('eNot') != null) p.notas = v2('eNot');
    if (v2('eMat') != null) p.matricula = v2('eMat').toUpperCase();
    if (v2('eVeh') != null) p.vehiculo = v2('eVeh');
  }

  return { pintar: c => { S.c = c; return editorPre(c); }, guardarSiCambios: () => guardarSiCambios(S.c), get ed() { return S.ed; } };
}
