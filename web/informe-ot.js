import { imprimir } from './imprimir.js';
// Ficha de la OT → 📝 Informe para el cliente: la IA (Sonnet) redacta el informe de la reparación; oficina lo revisa,
// lo edita, elige qué fotos de la OT van al final del PDF y cómo enviarlo (WhatsApp con texto y PDF, solo PDF, correo o descargar). Nunca se envía solo.
const ESTILOS = [['normal', 'Normal'], ['corto', 'Corto'], ['detallado', 'Detallado']];
const AUTO = [['no', 'No'], ['terminado', 'Al pulsar ✅ Terminado'], ['situacion', 'Al pasar a una situación de GemiCar']];
const eur = v => v == null ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const cuando = d => new Date(d).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

import { elegirTelefono } from './tel-elegir.js';

export async function hojaInformeOT({ api, toast, esc }, o) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
  document.body.appendChild(capa);
  const base = '/api/taller/' + encodeURIComponent(o.id) + '/informe';
  const st = { d: null, inf: null, importes: false, estilo: 'normal', ocupado: false, ajustes: false, fotos: null, pre: null, pregunta: null, dA: null, dJ: null, cA: null, cJ: null, ind: null };
  const cerrar = () => capa.remove();

  async function cargar() {
    capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
    const r = await api('GET', base).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!r.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div><button class="bt sec" data-ic="1" style="width:100%">Cerrar</button></div>'; return; }
    const ac = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/aceptaciones').catch(() => null);
    st.ac = ac && ac.ok ? ac.aceptaciones : [];
    st.d = r; st.inf = st.inf ? r.informes.find(x => x.id === st.inf.id) || r.informes[0] || null : r.informes[0] || null;
    if (st.inf === undefined) st.inf = null;
    st.importes = st.inf ? st.inf.conImportes : r.config.importesPorDefecto && !!r.importes;
    // fotos elegidas: las del informe; sin informe, todas (hasta el máximo)
    // presupuesto para la reparación propuesta: el del informe, o el de la OT / el más reciente
    if (st.pre == null) st.pre = st.inf && st.inf.presupuesto ? st.inf.presupuesto : r.presupuestos.length ? r.presupuestos[0].num : 'ninguno';
    // documentos de la OT: los elegidos en el informe; si no hay informe, ninguno (para no gastar sin querer)
    st.dA = st.inf ? st.inf.docsAnalizar.slice() : (st.dA || []); st.dJ = st.inf ? st.inf.docsAdjuntar.slice() : (st.dJ || []);
    // carpeta del cliente: sin presupuesto en la app, se marca para analizar el PRE de esta OT (de ahí sale la reparación propuesta)
    if (st.inf) { st.cA = st.inf.carpetaAnalizar.slice(); st.cJ = st.inf.carpetaAdjuntar.slice(); }
    else if (st.cA == null) {
      const preOT = !r.presupuestos.length && ((r.carpeta || []).find(a => a.deEstaOT && /^PRE/i.test(a.tipo || a.nombre)) || (r.carpeta || []).find(a => a.probable)); st.cA = preOT ? [preOT.id] : []; st.cJ = [];
      // Diagnosis Autel de esta OT: el Pre-Scan más reciente para que la IA lea las averías y el Post-Scan para adjuntarlo
      const au = (r.carpeta || []).filter(a => a.tipo === 'AUTEL' && a.deEstaOT);
      const pre = au.find(a => /pre-?scan/i.test(a.autel || '')), post = au.find(a => /post-?scan/i.test(a.autel || ''));
      if (pre) st.cA.push(pre.id); if (post) st.cJ.push(post.id);
    }
    // indicaciones para la IA: las del informe abierto (o lo que se esté escribiendo)
    if (st.ind == null) st.ind = st.inf ? st.inf.indicaciones : '';
    st.fotos = st.inf ? st.inf.fotos.slice() : r.fotos.map(f => f.id).slice(-r.maxFotos);
    pintar();
  }

  // Lo que ha respondido el cliente al enlace del presupuesto
  function acHtml() {
    const a = (st.ac || []).find(x => x.estado !== 'sustituido' && x.tipo !== 'ampliacion');
    if (!a) return '';
    const E = { pendiente: ['⏳', a.visto ? 'Lo ha abierto, sin responder' : 'Enviado, sin abrir'], aceptado: ['✅', 'ACEPTADO'], parcial: ['🟡', 'Aceptado EN PARTE'], rechazado: ['❌', 'NO aceptado'] }[a.estado] || ['', a.estado];
    return '<div class="io-ac"><b>' + E[0] + ' Presupuesto ' + esc(a.presupuesto) + ': ' + E[1] + '</b><small> · ' + cuando(a.respondido || a.enviado) + ' · válido hasta ' + esc(a.caduca.split('-').reverse().join('/')) + '</small>' +
      (a.estado !== 'pendiente' ? '<div class="io-ac-l">' + a.lineas.map(l => '<div>' + (l.acepta ? '✅' : '❌') + ' ' + esc(l.t) + ' <small>' + eur(l.importe) + '</small></div>').join('') + '</div>'
        : '<div class="io-ac-l"><small>Prioridad de cada trabajo (la ve el cliente; lo que no acepte se le recordará):</small>' + a.lineas.map(l => '<div style="display:flex;gap:6px;align-items:center"><select data-acprio="' + a.id + ':' + l.i + '" style="max-width:130px">' +
          [['', '—'], ['u', 'Urgente'], ['r', 'Recomendable'], ['e', 'Puede esperar']].map(([k, t]) => '<option value="' + k + '"' + ((l.prio || '') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select><span>' + esc(l.t) + ' <small>' + eur(l.importe) + '</small></span></div>').join('') + '</div>') +
      (a.comentario ? '<div><small>💬 ' + esc(a.comentario) + '</small></div>' : '') + (a.nombre ? '<div><small>Firma: ' + esc(a.nombre) + '</small></div>' : '') +
      '<a href="' + esc(a.url) + '" target="_blank" rel="noopener"><small>Ver lo que ve el cliente</small></a></div>';
  }

  function pintar() {
    const tiA = capa.querySelector('#ioInd'); if (tiA) st.ind = tiA.value; // no perder lo escrito al repintar
    const d = st.d, i = st.inf;
    let h = '<div><h3>📝 Informe para el cliente</h3><small style="color:var(--mut)">' + esc(d.matricula) + ' · OT ' + esc(String(d.num).replace(/^1-A-/, '')) + ' · ' + esc(d.cliente) + '</small>';
    if (st.ajustes) return pintarAjustes();
    // opciones para redactar
    h += '<div class="io-op"><div class="seg">' + ESTILOS.map(([k, t]) => '<button data-ies="' + k + '" class="' + (st.estilo === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
      '<div class="seg"><button data-iim="0" class="' + (!st.importes ? 'on' : '') + '">Sin importes</button><button data-iim="1" class="' + (st.importes ? 'on' : '') + '"' + (d.importes ? '' : ' disabled title="Todavía no hay importe en GemiCar"') + '>Con importes</button></div>' +
      (d.importes ? '<small style="color:var(--mut)">Importe: mano de obra ' + eur(d.importes.manoObra) + ' + materiales ' + eur(d.importes.materiales) + ' = ' + eur(d.importes.base) + ' sin IVA' + (d.importes.totalConIva != null ? ' · factura: ' + eur(d.importes.totalConIva) + ' con IVA' : '') + '</small>' : '<small style="color:var(--mut)">Sin importes todavía: llegan de GemiCar cada día a las 16:35, cuando la OT está albaranada.</small>') +
      preHtml() + docsHtml() + fotosHtml() +
      '<div class="io-ind"><label for="ioInd"><b>✍️ Indicaciones para la IA</b> <small style="color:var(--mut)">(opcional, antes de redactar)</small></label>' +
      '<textarea id="ioInd" class="io-txt" style="min-height:90px" maxlength="3000" placeholder="Ej.: Destaca que el cliente trajo el coche con el testigo encendido. No menciones la batería. Añade que la prueba en carretera fue correcta. Tono más formal.">' + esc(st.ind || '') + '</textarea></div>' +
      '<button class="bt pri" data-igen="1" style="width:100%;padding:12px">' + (i ? '🔄 Volver a redactar' : '✨ Redactar con IA') + '</button></div>';
    if (i) {
      h += '<div class="io-cab"><small>' + (i.automatico ? '🤖 Preparado automáticamente' : '✍️ ' + esc(i.autor)) + ' · ' + cuando(i.creado) + (i.presupuesto ? ' · 🧾 PRE ' + esc(String(i.presupuesto).split(',').join(' + ')) : i.propuesta ? ' · 🤖 propuesta elegida' : '') + (i.estado === 'enviado' ? ' · <b style="color:var(--verde)">Enviado</b> ' + cuando(i.enviadoEn) + ' por ' + esc(i.enviadoPor) : ' · <b>Borrador</b>') + '</small></div>' +
        '<textarea id="ioTxt" class="io-txt">' + esc(i.texto) + '</textarea><small style="color:var(--mut)">Puedes corregirlo antes de enviarlo. Los títulos van con «## ».</small>' +
        acHtml() +
        '<div class="io-env"><b>Enviar</b>' +
        (i.presupuesto || d.presupuestos.length ? '<small style="color:var(--verde)">✅ Con el presupuesto pendiente, el mensaje lleva un enlace para que el cliente lo acepte (todo o por líneas).</small>' : '') +
        '<button class="bt pri" data-ienv="whatsapp">📱 WhatsApp: texto + PDF</button>' +
        '<button class="bt sec" data-ienv="whatsapp_pdf">📄 WhatsApp: solo el PDF</button>' +
        '<div class="io-mail"><input type="text" id="ioMail" inputmode="email" placeholder="Correo del cliente"><button class="bt sec" data-ienv="correo">✉️ Correo</button></div>' +
        '<button class="bt sec" data-iguardar="1">👁 Ver PDF</button><button class="bt sec" data-iimp="1">🖨️ Imprimir</button>' +
        '<small style="color:var(--mut)">' + (d.movil ? 'WhatsApp a +' + esc(d.movil) + ' (al enviar puedes elegir otro teléfono).' : 'La OT no tiene móvil en GemiCar: al enviar, escribe el teléfono.') + ' Si el cliente lleva más de 24 h sin escribir, solo puede ir el PDF (con el mensaje aprobado por Meta).</small></div>';
      h += '<button class="bt sec io-del" data-idel="' + i.id + '">🗑 Eliminar este informe</button>';
      if (d.informes.length > 1) h += '<details class="io-prev"><summary>Informes anteriores (' + (d.informes.length - 1) + ')</summary>' + d.informes.filter(x => x.id !== i.id).map(x => '<div class="io-ver"><button class="bt sec" data-iver="' + x.id + '">' + cuando(x.creado) + (x.estado === 'enviado' ? ' · enviado' : '') + '</button><button class="bt sec" data-idel="' + x.id + '" title="Eliminar">🗑</button></div>').join('') + '</details>';
    } else h += '<div class="vacio" style="padding:14px"><b>📝</b>La IA redacta el informe con la avería, los trabajos, los materiales y las notas de los mecánicos. Luego lo revisas y eliges cómo enviarlo.</div>';
    h += '<div style="display:flex;gap:8px;margin-top:10px">' + (d.puedeConfig ? '<button class="bt sec" data-iaj="1">⚙️ Ajustes</button>' : '') + '<button class="bt sec" data-ic="1" style="flex:1">Cerrar</button></div></div>';
    capa.innerHTML = h;
  }

  const fechaC = f => String(f || '').replace(/^(\d\d)-(\d\d)-\d{4}.*/, '$1/$2');
  function preHtml() {
    const ps = st.d.presupuestos || [];
    const preC = (st.d.carpeta || []).filter(a => /^PRE/i.test(a.tipo || a.nombre) && st.cA.includes(a.id));
    if (!ps.length && preC.length) return '<small style="color:var(--mut)">🧾 La reparación propuesta saldrá del presupuesto de la carpeta del cliente: <b>' + esc(preC.map(a => a.nombre).join(', ')) + '</b> (marcado en 🔍 Analizar).</small>';
    if (!ps.length) return '<div class="io-nopre"><small style="color:var(--mut)">🧾 No hay presupuesto de esta OT en la app: al redactar, la IA te preguntará qué reparación proponer. Si en GemiCar sí lo hay, tráelo:</small><button class="bt sec" data-isincro="1">🔄 Actualizar desde GemiCar</button></div>';
    return '<div class="io-pre"><b>🧾 Reparación propuesta según el presupuesto</b> <small style="color:var(--mut)">(puedes marcar uno o varios)</small><div class="seg io-seg">' + ps.map(p => '<button data-ipre="' + esc(p.num) + '" class="' + (String(st.pre).split(',').includes(p.num) ? 'on' : '') + '">' + (String(st.pre).split(',').includes(p.num) ? '☑ ' : '☐ ') + 'PRE ' + esc(p.num) + ' · ' + fechaC(p.fecha) + ' · ' + eur(p.total) + (p.deLaOT ? ' · el de la OT' : '') + '<small>' + esc(p.lineas.slice(0, 4).join(' · ')) + (p.lineas.length > 4 ? ' …' : '') + '</small></button>').join('') +
      '<button data-ipre="ninguno" class="' + (st.pre === 'ninguno' ? 'on' : '') + '">Sin presupuesto (elegir la propuesta)</button></div></div>';
  }
  // Sin presupuesto: la IA pregunta qué reparación proponer
  function pintarPregunta() {
    const q = st.pregunta;
    capa.innerHTML = '<div><h3>🤖 ' + esc(q.pregunta || '¿Qué reparación propongo al cliente?') + '</h3><small style="color:var(--mut)">No hay presupuesto en GemiCar para esta OT. Elige la opción que quieres que proponga el informe:</small>' +
      (q.cargando ? '<div class="vacio">La IA está preparando opciones…</div>' : '<div class="io-ops">' + (q.opciones || []).map((x, k) => '<button class="io-op1" data-iop="' + k + '"><b>' + esc(x.titulo) + '</b><span>' + esc(x.detalle) + '</span></button>').join('') + '</div>') +
      '<label style="display:block;margin-top:10px;font-weight:700">✍️ Otra (escríbela tú)</label><textarea id="ioProp" class="io-txt" style="min-height:80px" placeholder="Ej.: cambiar el embrague completo y el volante bimasa"></textarea>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="bt pri" data-iopok="1">Redactar con esta</button><button class="bt sec" data-iopno="1">Sin propuesta</button><button class="bt sec" data-iopx="1">Volver</button></div></div>';
  }
  async function redactar(extra) {
    if (st.ocupado) return; st.ocupado = true;
    const ti = capa.querySelector('#ioInd'); if (ti) st.ind = ti.value;
    const b = capa.querySelector('[data-igen],[data-iopok]'); if (b) { b.disabled = true; b.textContent = '✨ Redactando… (unos segundos)'; }
    const r = await api('POST', base, Object.assign({ indicaciones: st.ind || '', importes: st.importes, estilo: st.estilo, fotos: st.fotos, presupuesto: st.pre, docsAnalizar: st.dA, docsAdjuntar: st.dJ, carpetaAnalizar: st.cA, carpetaAdjuntar: st.cJ }, extra || {})).catch(() => ({ ok: false, error: 'Sin conexión' }));
    st.ocupado = false;
    if (!r.ok && r.necesitaPropuesta) {
      st.pregunta = { cargando: true }; pintarPregunta();
      const o = await api('POST', base + '/opciones', {}).catch(() => ({ ok: false }));
      st.pregunta = o.ok ? o : { pregunta: '¿Qué reparación propongo al cliente?', opciones: [] };
      if (!o.ok) toast(o.error || 'La IA no ha podido proponer opciones: escríbela tú');
      return pintarPregunta();
    }
    if (!r.ok) { toast(r.error || 'No se pudo'); st.pregunta = null; return pintar(); }
    if (r.sinImportes) toast('No hay importe de esta OT en GemiCar todavía: va sin importes');
    if ((r.omitidos || []).length) toast('No se ha analizado: ' + r.omitidos.join(', '));
    st.pregunta = null; st.inf = r.informe; return cargar();
  }

  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const TIPOC = { OR: '📋', PRE: '🧾', ALB: '📦', FACT: '💶', AUTEL: '🩺' };
  function carpetaHtml() {
    const cs = st.d.carpeta || [];
    if (!cs.length) return st.d.carpetaError ? '<small style="color:var(--mut)">📁 No se ha podido leer la carpeta del cliente: ' + esc(st.d.carpetaError) + '</small>' : '';
    return '<div class="io-docs"><b>📁 Carpeta del cliente y 🩺 diagnosis Autel (OneDrive)</b>' + cs.map(a => '<div class="io-doc"><span>' + (TIPOC[a.tipo] || '📄') + ' ' + esc(a.nombre) + (a.deEstaOT ? ' <small style="color:var(--acc,#005898);font-weight:700">· de esta OT</small>' : a.probable ? ' <small style="color:var(--acc,#005898);font-weight:700">· probablemente de esta OT</small>' : '') + '</span>' +
      '<button class="bt sec' + (st.cA.includes(a.id) ? ' on' : '') + '" data-ica="' + esc(a.id) + '">🔍 Analizar</button>' +
      '<button class="bt sec' + (st.cJ.includes(a.id) ? ' on' : '') + '" data-icj="' + esc(a.id) + '">📎 Adjuntar</button></div>').join('') + '</div>';
  }
  function docsHtml() {
    const ds = st.d.docs || [];
    if (!ds.length) return carpetaHtml() + '<small style="color:var(--mut)">📚 La OT no tiene documentos asociados. Si subes uno en «📚 Documentos» y lo asocias a esta OT, podrás hacer que la IA lo analice o adjuntarlo al informe.</small>';
    return carpetaHtml() + '<div class="io-docs"><b>📚 Documentos de la OT</b>' + ds.map(d => '<div class="io-doc"><span>' + esc(d.titulo) + ' <small>' + kb(d.bytes) + '</small></span>' +
      '<button class="bt sec' + (st.dA.includes(d.id) ? ' on' : '') + '" data-ida="' + d.id + '"' + (d.analizable ? '' : ' disabled title="Solo PDF, fotos o texto"') + '>🔍 Analizar</button>' +
      '<button class="bt sec' + (st.dJ.includes(d.id) ? ' on' : '') + '" data-idj="' + d.id + '"' + (d.adjuntable ? '' : ' disabled title="Solo PDF o fotos JPG/PNG"') + '>📎 Adjuntar</button></div>').join('') +
      '<small style="color:var(--mut)">🔍 Analizar: la IA lo lee para redactar (cada página de PDF encarece un poco el informe). 📎 Adjuntar: va al final del PDF del informe.</small></div>';
  }

  function fotosHtml() {
    const fs = st.d.fotos || [];
    if (!fs.length) return '<small style="color:var(--mut)">📷 Esta OT no tiene fotos. Si los mecánicos suben fotos (📷 Fotos y vídeos), podrás añadirlas al final del PDF.</small>';
    return '<div class="io-fotos"><div class="io-fcab"><b>📷 Fotos en el PDF: ' + st.fotos.length + ' de ' + fs.length + '</b><span><button class="bt sec" data-ifall="1">Todas</button><button class="bt sec" data-ifall="0">Ninguna</button></span></div>' +
      '<div class="io-fgrid">' + fs.map(f => '<button class="io-f' + (st.fotos.includes(f.id) ? ' on' : '') + '" data-ifo="' + f.id + '" title="' + esc(f.nota || '') + '"><img src="' + f.mini + '" loading="lazy" alt=""><i>' + (st.fotos.includes(f.id) ? '✓' : '') + '</i></button>').join('') + '</div>' +
      '<small style="color:var(--mut)">Toca una foto para quitarla o ponerla. Van al final del PDF con su nota (máximo ' + st.d.maxFotos + ').</small></div>';
  }

  function pintarAjustes() {
    const c = st.d.config;
    capa.innerHTML = '<div><h3>⚙️ Ajustes del informe</h3><div class="pa-form" style="border:0;padding:0">' +
      '<label>Preparar un borrador automáticamente</label><div class="seg io-seg">' + AUTO.map(([k, t]) => '<button data-iau="' + k + '" class="' + (c.auto === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
      (c.auto === 'situacion' ? '<label>Nº de situación de GemiCar (16 = 10 ACABADO / FACTURAR / ENTREGAR)</label><input type="text" id="ioSit" inputmode="numeric" value="' + esc(c.situacion) + '">' : '') +
      '<small style="color:var(--mut)">Te llega un aviso para revisarlo y enviarlo. Nunca se envía solo al cliente.</small>' +
      '<label>Importes por defecto</label><div class="seg"><button data-iid="0" class="' + (!c.importesPorDefecto ? 'on' : '') + '">Sin importes</button><button data-iid="1" class="' + (c.importesPorDefecto ? 'on' : '') + '">Con importes</button></div>' +
      '<label>Modelo de IA</label><div class="seg"><button data-imo="sonnet" class="' + (c.modelo === 'sonnet' ? 'on' : '') + '">Sonnet (mejor redacción, ~2 cént.)</button><button data-imo="haiku" class="' + (c.modelo === 'haiku' ? 'on' : '') + '">Haiku (&lt;1 cént.)</button></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt sec" data-iaj="0">Volver</button><button class="bt pri" data-iajok="1">Guardar</button></div></div></div>';
  }

  async function guardarTexto() {
    if (!st.inf) return true;
    const ta = capa.querySelector('#ioTxt'), b = {};
    if (ta && ta.value !== st.inf.texto) b.texto = ta.value;
    if (st.fotos.join() !== st.inf.fotos.join()) b.fotos = st.fotos;
    if (st.dJ.join() !== st.inf.docsAdjuntar.join()) b.docsAdjuntar = st.dJ;
    if (st.cJ.join() !== st.inf.carpetaAdjuntar.join()) b.carpetaAdjuntar = st.cJ;
    if (!Object.keys(b).length) return true;
    const r = await api('PATCH', base + '/' + st.inf.id, b);
    if (!r.ok) { toast(r.error || 'No se pudo guardar'); return false; }
    if (b.texto !== undefined) st.inf.texto = b.texto;
    if (b.fotos) st.inf.fotos = b.fotos.slice();
    if (b.docsAdjuntar) st.inf.docsAdjuntar = b.docsAdjuntar.slice();
    if (b.carpetaAdjuntar) st.inf.carpetaAdjuntar = b.carpetaAdjuntar.slice();
    return true;
  }
  // al cambiar las fotos se repinta conservando lo que se esté escribiendo
  function repintarFotos() {
    const ta = capa.querySelector('#ioTxt'), txt = ta ? ta.value : null;
    const ti = capa.querySelector('#ioInd'); if (ti) st.ind = ti.value;
    pintar();
    const ta2 = capa.querySelector('#ioTxt'); if (ta2 && txt != null) ta2.value = txt;
  }

  capa.addEventListener('change', async e => {
    const sel = e.target.closest('[data-acprio]'); if (!sel) return;
    const [id, i] = sel.dataset.acprio.split(':');
    const r = await api('PUT', '/api/taller/' + encodeURIComponent(o.id) + '/aceptaciones/' + id + '/prioridades', { prios: { [i]: sel.value } });
    if (!r.ok) return toast(r.error || 'No se pudo guardar');
    const ac = (st.ac || []).find(x => String(x.id) === id); if (ac) { const l = ac.lineas.find(x => String(x.i) === i); if (l) l.prio = sel.value; }
  });
  capa.addEventListener('click', async e => {
    if (e.target === capa) return cerrar();
    const t = e.target.closest('[data-ic],[data-ies],[data-iim],[data-igen],[data-ienv],[data-iver],[data-iguardar],[data-iimp],[data-iaj],[data-iau],[data-iid],[data-imo],[data-iajok],[data-ifo],[data-ifall],[data-ipre],[data-iop],[data-iopok],[data-iopno],[data-iopx],[data-ida],[data-idj],[data-isincro],[data-ica],[data-icj],[data-idel]'); if (!t || t.disabled) return;
    if (t.dataset.ifo) {
      const id = Number(t.dataset.ifo), k = st.fotos.indexOf(id);
      if (k >= 0) st.fotos.splice(k, 1); else if (st.fotos.length >= st.d.maxFotos) return toast('Máximo ' + st.d.maxFotos + ' fotos'); else st.fotos.push(id);
      repintarFotos(); guardarTexto(); return;
    }
    if (t.dataset.ifall) { st.fotos = t.dataset.ifall === '1' ? st.d.fotos.map(f => f.id).slice(-st.d.maxFotos) : []; repintarFotos(); guardarTexto(); return; }
    if (t.dataset.ic) { await guardarTexto(); return cerrar(); }
    if (t.dataset.ies) { await guardarTexto(); st.estilo = t.dataset.ies; return pintar(); }
    if (t.dataset.iim) { await guardarTexto(); st.importes = t.dataset.iim === '1'; return pintar(); }
    if (t.dataset.iver) { await guardarTexto(); st.inf = st.d.informes.find(x => x.id === Number(t.dataset.iver)); st.pre = null; st.ind = st.inf ? st.inf.indicaciones : ''; return cargar(); }
    if (t.dataset.iguardar) {
      const w = window.open('', '_blank'); // se abre ya (si no, el navegador lo bloquea) y se carga cuando está guardado
      if (!(await guardarTexto())) { if (w) w.close(); return; }
      const url = base + '/' + st.inf.id + '/pdf?t=' + Date.now();
      if (w) w.location = url; else location.href = url;
      return;
    }
    if (t.dataset.iimp) { if (!(await guardarTexto())) return; return imprimir(base + '/' + st.inf.id + '/pdf', x => toast(x)); }
    if (t.dataset.idel) {
      const id = Number(t.dataset.idel), x = st.d.informes.find(y => y.id === id);
      if (!confirm('¿Eliminar el informe del ' + cuando(x.creado) + (x.estado === 'enviado' ? ' (ya enviado al cliente)' : '') + '?')) return;
      const r = await api('DELETE', base + '/' + id).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) return toast(r.error || 'No se pudo eliminar');
      toast('Informe eliminado');
      if (st.inf && st.inf.id === id) { st.inf = null; st.dA = st.dJ = st.cA = st.cJ = null; st.fotos = null; st.pre = null; st.ind = null; }
      return cargar();
    }
    if (t.dataset.ica || t.dataset.icj) {
      const l = t.dataset.ica ? st.cA : st.cJ, id = t.dataset.ica || t.dataset.icj, k = l.indexOf(id);
      if (k >= 0) l.splice(k, 1); else if (l.length >= st.d.maxDocs) return toast('Máximo ' + st.d.maxDocs + ' documentos'); else l.push(id);
      if (t.dataset.ica && st.inf) toast('Para que la IA lo tenga en cuenta (o lo deje de tener), pulsa «Volver a redactar»');
      repintarFotos(); if (t.dataset.icj) guardarTexto(); return;
    }
    if (t.dataset.ida || t.dataset.idj) {
      const l = t.dataset.ida ? st.dA : st.dJ, id = Number(t.dataset.ida || t.dataset.idj), k = l.indexOf(id);
      if (k >= 0) l.splice(k, 1); else if (l.length >= st.d.maxDocs) return toast('Máximo ' + st.d.maxDocs + ' documentos'); else l.push(id);
      if (t.dataset.ida && st.inf) toast('Para que la IA lo tenga en cuenta (o lo deje de tener), pulsa «Volver a redactar»');
      repintarFotos(); if (t.dataset.idj) guardarTexto(); return;
    }
    if (t.dataset.isincro) {
      t.disabled = true; t.textContent = '⏳ Trayendo datos…';
      const r = await api('POST', '/api/taller/sincronizar', {}).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { t.disabled = false; t.textContent = '🔄 Actualizar desde GemiCar'; return toast(r.error || 'No se pudo'); }
      toast('Pedido a GemiCar. Si el presupuesto es nuevo, tarda 2-5 minutos (OFICINA2 encendido).');
      setTimeout(() => { st.pre = null; cargar(); }, 4000);
      return;
    }
    if (t.dataset.igen) return redactar();
    if (t.dataset.ipre) {
      await guardarTexto();
      if (t.dataset.ipre === 'ninguno') st.pre = 'ninguno';
      else {
        const l = st.pre && st.pre !== 'ninguno' ? String(st.pre).split(',').filter(Boolean) : [];
        const k = l.indexOf(t.dataset.ipre); k >= 0 ? l.splice(k, 1) : l.push(t.dataset.ipre);
        st.pre = l.length ? l.join(',') : 'ninguno';
      }
      return repintarFotos();
    }
    if (t.dataset.iop) { const x = st.pregunta.opciones[Number(t.dataset.iop)]; return redactar({ propuesta: x.titulo + ': ' + x.detalle }); }
    if (t.dataset.iopok) { const v = (capa.querySelector('#ioProp') || {}).value || ''; if (!v.trim()) return toast('Elige una opción o escribe la reparación'); return redactar({ propuesta: v }); }
    if (t.dataset.iopno) return redactar({ sinPropuesta: true });
    if (t.dataset.iopx) { st.pregunta = null; return pintar(); }
    if (t.dataset.ienv) {
      if (!(await guardarTexto())) return;
      const canal = t.dataset.ienv, email = (capa.querySelector('#ioMail') || {}).value || '';
      let telefono = '';
      if (canal === 'correo') { if (!confirm('¿Enviar el informe por correo a ' + email + '?')) return; }
      else { telefono = await elegirTelefono({ esc, titulo: canal === 'whatsapp' ? 'Informe por WhatsApp (texto y PDF)' : 'PDF del informe por WhatsApp', telefonos: st.d.telefonos || [] }); if (!telefono) return; }
      t.disabled = true; const antes = t.textContent; t.textContent = 'Enviando…';
      const r = await api('POST', base + '/' + st.inf.id + '/enviar', { canal, email, telefono }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { t.disabled = false; t.textContent = antes; return toast(r.error || 'No se pudo enviar'); }
      toast(r.msg || 'Enviado'); return cargar();
    }
    if (t.dataset.iaj) { await guardarTexto(); st.ajustes = t.dataset.iaj === '1'; return st.ajustes ? pintarAjustes() : pintar(); }
    if (t.dataset.iau) { st.d.config.auto = t.dataset.iau; return pintarAjustes(); }
    if (t.dataset.iid) { st.d.config.importesPorDefecto = t.dataset.iid === '1'; return pintarAjustes(); }
    if (t.dataset.imo) { st.d.config.modelo = t.dataset.imo; return pintarAjustes(); }
    if (t.dataset.iajok) {
      const sit = capa.querySelector('#ioSit');
      const r = await api('POST', '/api/taller/informe/config', Object.assign({}, st.d.config, sit ? { situacion: sit.value } : {}));
      toast(r.ok ? 'Guardado' : r.error || 'No se pudo');
      if (r.ok) { st.ajustes = false; return cargar(); }
    }
  });
  cargar();
}
