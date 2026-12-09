// Módulo Avisos: pendientes por categoría, Hecho compartido, botones de acción y "Para saber"
import { hace, hora, haySeleccion } from '../lib.js';

import { hojaCorreoAvisos } from '../avisos-correo.js';
import { hojaHistorialCoche } from '../historial-coche.js';
const CATS = [
  { k: 'clientes', t: 'Clientes', i: '🙋' }, { k: 'citas', t: 'Citas', i: '📅' }, { k: 'presupuestos', t: 'Presup. / OT', i: '🧾' },
  { k: 'recambios', t: 'Recambios', i: '📦' }, { k: 'correo', t: 'Correo', i: '✉️' }, { k: 'sistema', t: 'Sistema', i: '⚙️' }, { k: 'informes', t: 'Informes', i: '📊' }, { k: 'vigilante', t: 'Vigilante', i: '🛡️' }
];
const CN = Object.fromEntries(CATS.map(c => [c.k, c]));
const colorPr = p => p === 'urgente' ? 'var(--rojo)' : p === 'normal' ? 'var(--ambar)' : 'var(--gris)';

// móvil español → 34XXXXXXXXX para abrir el chat de WhatsApp (los fijos no tienen WhatsApp)
const movil = t => { const d = String(t || '').replace(/\D/g, '').replace(/^0034/, '').replace(/^34(?=\d{9}$)/, ''); return /^[67]\d{8}$/.test(d) ? '34' + d : ''; };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { d: null, f: 'todo', abiertos: {}, vistos: null, nuevos: {}, act: '', est: '' };
    // PC: una columna por tipo de aviso; arriba solo una línea con totales y filtros; abajo «Para saber» y «Resueltos»
    document.body.classList.add('avisos-ancho');
    el.innerHTML = '<div class="avk-top" id="avTop"></div><div class="avk-cols" id="avPend"></div>' +
      '<div class="avk-abajo"><details class="sec"><summary><span id="avSInfo">Para saber hoy</span></summary><div id="avInfo" class="avk-mini"></div></details>' +
      '<details class="sec"><summary><span id="avSHechos">Resueltos hoy</span></summary><div id="avHechos" class="avk-mini"></div></details></div>';
    const $ = id => el.querySelector('#' + id);
    const puedeResolver = ctx.puede('avisos.resolver'), puedeAcciones = ctx.puede('avisos.acciones');

    async function cargar(silencioso) {
      if (!silencioso) { st.est = 'Actualizando…'; pintarTop(); }
      const r = await api('GET', '/api/avisos').catch(() => null);
      if (!r || !r.ok) { st.est = (r && r.error) || 'Sin conexión'; pintarTop(); return; }
      let nuevosU = 0; st.nuevos = {};
      if (st.vistos) r.pendientes.forEach(a => { if (!st.vistos[a.id]) { st.nuevos[a.id] = 1; if (a.pr === 'urgente') nuevosU++; } });
      st.vistos = {}; r.pendientes.forEach(a => { st.vistos[a.id] = 1; });
      st.d = r; st.est = '';
      // si se está seleccionando texto para copiarlo, no se repinta ahora (se perdería la selección): ya lo hará la próxima vez
      if (silencioso && haySeleccion(el)) return;
      pintar();
      if (nuevosU) { try { navigator.vibrate && navigator.vibrate([150, 80, 150]); } catch (e) { } toast(nuevosU === 1 ? 'Nuevo aviso urgente' : nuevosU + ' avisos urgentes nuevos'); }
    }

    const verOT = ctx.puede('taller.ver_todo') || ctx.puede('taller.mis_coches');
    // Destino del aviso; la OT solo si se puede ver el taller
    function irDe(a) {
      const ir = a.ir; if (!ir) return null;
      if (ir.h && ir.h.startsWith('#/taller') && !verOT) return null;
      // solo pantallas que este usuario tiene en su menú
      if (ir.h && !(ctx.modulos || []).some(m => ir.h === '#/' + m.id || ir.h.startsWith('#/' + m.id + '/'))) return null;
      return ir;
    }
    // Botones del aviso: enlace (abre), copiar (al portapapeles) y acciones (n8n o la app; las «sigue» no cierran el aviso)
    function botonesOp(a, tipo) {
      return (a.op || []).map((x, i) => {
        if (x.url) return '<a class="bt sec op" href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.t) + '</a>';
        if (x.copiar) return '<button class="bt sec op" data-avcopiar="' + a.id + '" data-i="' + i + '">' + esc(x.t) + '</button>';
        if (!puedeAcciones || tipo === 'hecho') return '';
        if (x.hecho) return '<span class="bt op hecho" title="' + esc((x.hecho.por || '') + ' · ' + hora(x.hecho.en)) + '">✔ ' + esc(x.t) + '</span>';
        return '<button class="bt op" data-op="' + a.id + '" data-i="' + i + '">' + esc(x.t) + '</button>';
      }).join('') + (a.otMano && puedeAcciones && tipo !== 'hecho' ? '<button class="bt sec op" data-otmano="' + a.id + '">✍️ Otra OT…</button>' : '');
    }
    // Poner a mano la OT (o almacén) de un albarán o pedido que no se pudo enlazar
    function hojaOTMano(id) {
      const a = st.d.pendientes.concat(st.d.info).find(x => String(x.id) === String(id)); if (!a) return;
      const capa = document.createElement('div'); capa.className = 'pa-hoja'; capa.style.zIndex = 1200;
      let ots = [], tBus = null;
      const lista = () => ots.length ? ots.map(o => '<button class="fila" data-omot="' + esc(o.num) + '"><div class="n"><b>' + esc(String(o.num).replace(/^1-A-/, '')) + ' · ' + esc(o.mat) + '</b><small>' + esc([o.veh, o.cli].filter(Boolean).join(' · ')) + '</small></div></button>').join('') : '<div class="vacio" style="padding:10px">Sin OT abiertas con eso</div>';
      capa.innerHTML = '<div><h3>✍️ ¿A qué OT va?</h3><small style="color:var(--mut)">' + esc(a.titulo) + '</small>' +
        '<div class="form" style="margin-top:8px"><label>Nº de OT o matrícula<input id="omQ" autocomplete="off" placeholder="Ej.: 261568 o 1234ABC"></label></div>' +
        '<div class="lista" id="omL" style="max-height:300px;overflow:auto"></div>' +
        '<div style="display:flex;gap:6px;margin-top:8px"><button class="bt pri" data-omok="1" style="flex:1">Poner esa OT</button><button class="bt sec" data-omstock="1">📦 Almacén</button></div>' +
        '<button class="bt sec" data-omx="1" style="width:100%;margin-top:6px">Cancelar</button></div>';
      document.body.appendChild(capa);
      const buscar = async () => { const q = capa.querySelector('#omQ').value.trim(); const r = await api('GET', '/api/avisos/ots?q=' + encodeURIComponent(q)).catch(() => null); ots = r && r.ok ? r.ots : []; capa.querySelector('#omL').innerHTML = lista(); };
      capa.addEventListener('input', e => { if (e.target.id === 'omQ') { clearTimeout(tBus); tBus = setTimeout(buscar, 300); } });
      const enviar = async (body, txt) => {
        if (!confirm(txt + '\n\n¿Confirmas?')) return;
        const r = await api('POST', '/api/avisos/' + id + '/ot', body).catch(() => ({ ok: false, error: 'Sin conexión' }));
        toast(r.ok ? r.msg : (r.error || 'No se pudo hacer'));
        if (r.ok) { capa.remove(); mover(id, 'hechos', { por: ctx.yo.nombre, resuelto: new Date().toISOString(), op: [] }); }
      };
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-omx]')) return capa.remove();
        let t;
        if ((t = e.target.closest('[data-omot]'))) return enviar({ ot: t.dataset.omot }, 'Poner en la OT ' + t.dataset.omot.replace(/^1-A-/, ''));
        if (e.target.closest('[data-omstock]')) return enviar({ stock: true }, 'Es para almacén (stock)');
        if (e.target.closest('[data-omok]')) { const q = capa.querySelector('#omQ').value.trim(); if (!q) return toast('Escribe el nº de OT'); return enviar({ ot: q }, 'Poner en la OT ' + q); }
      });
      buscar();
      setTimeout(() => { const i = capa.querySelector('#omQ'); if (i) i.focus(); }, 50);
    }
    // Texto del aviso con los enlaces (https) que se pueden tocar
    const conEnlaces = t => esc(t).replace(/https:\/\/[^\s<>"']+/g, u => '<a href="' + u.replace(/&amp;/g, '&amp;') + '" target="_blank" rel="noopener" class="avk-link">' + (u.length > 48 ? u.slice(0, 45) + '…' : u) + '</a>');
    function fila(a, tipo) {
      const c = CN[a.cat] || { i: '•', t: a.cat };
      const viejo = tipo === 'pend' && a.pr === 'urgente' && (Date.now() - Date.parse(a.creado)) > 30 * 60000;
      const o = a.ot;
      // matrícula (si la OT está abierta y se puede ver el taller, abre la OT), coche, OT y situación de GemiCar
      const mat = a.mat ? (o && verOT ? '<button class="avk-mat" data-ot="' + esc(o.id) + '" title="Abrir la OT ' + esc(o.num) + '">' + esc(a.mat) + '</button>' : '<span class="avk-mat">' + esc(a.mat) + '</span>') : '';
      const veh = mat || o ? '<div class="avk-veh">' + mat + (o ? (o.veh ? '<span>' + esc(o.veh) + '</span>' : '') + (o.num ? '<span>OT ' + esc(o.num) + '</span>' : '') + (o.sit ? '<span class="avk-sit" style="--s:' + esc(o.color || '#8a919a') + '">' + esc(o.sit) + '</span>' : '') + (o.cliente ? '<span class="avk-cli">' + esc(o.cliente) + '</span>' : '') : '') + '</div>' : '';
      const pie = '<div class="avk-pie">' + (tipo === 'hecho' ? '<span>✔ ' + esc(a.por || '') + ' · ' + hora(a.resuelto) + '</span>' : '<span class="' + (viejo ? 'tarde' : '') + '">' + (viejo ? '⏱ ' : '') + (tipo === 'info' ? hora(a.creado) : hace(a.creado)) + '</span>') +
        (a.origen ? '<span>· ' + esc(a.origen) + '</span>' : '') + (tipo !== 'pend' ? '<span>· ' + c.i + ' ' + esc(c.t) + '</span>' : '') +
        (tipo === 'pend' && a.gestiona && !puedeResolver ? '<span class="gestm">👤 ' + esc(a.gestiona.nombre) + ' · ' + hace(a.gestiona.desde) + '</span>' : '') + '</div>';
      const abierto = !!st.abiertos[a.id];
      // tocar el aviso lleva a donde se resuelve (su OT, Compras, Citas, la reseña…); «▾ Ver todo» despliega el texto
      const ir = irDe(a);
      const irBt = ir ? (ir.url ? '<a class="bt sec ir" href="' + esc(ir.url) + '" target="_blank" rel="noopener">' + esc(ir.t) + '</a>' : '<button class="bt sec ir" data-ir="' + esc(ir.h) + '">' + esc(ir.t) + '</button>') : '';
      const det = a.detalle ? '<div class="avk-det' + (abierto ? ' abierto' : '') + '">' + conEnlaces(a.detalle) + '</div>' : '';
      let acc = '';
      // quién lo gestiona: «🙋 Me encargo» / «👤 Nombre» (mío: tocar para soltarlo)
      const g = a.gestiona, mio = g && g.id === ctx.yo.id;
      const gest = tipo === 'pend' && puedeResolver ? (g ? '<button class="bt sec gest' + (mio ? ' mio' : '') + '" data-gest="' + a.id + '" title="' + (mio ? 'Lo gestionas tú desde ' + hace(g.desde) + '. Toca para soltarlo' : 'Lo gestiona ' + esc(g.nombre) + ' desde ' + hace(g.desde) + '. Toca para quedártelo') + '">👤 ' + (mio ? 'Lo gestiono yo' : esc(g.nombre)) + '</button>' : '<button class="bt sec gest" data-gest="' + a.id + '">🙋 Me encargo</button>') : '';
      const ops = botonesOp(a, tipo);
      // historial del coche (revisiones, ITV…: el coche no tiene por qué estar en el taller)
      const hist = a.mat && verOT && tipo !== 'hecho' ? '<button class="bt sec" data-hist="' + a.id + '">🕘 Historial del coche</button>' : '';
      // 02/12/2026: atajo para dar cita desde el aviso de un cliente (avería, grúa, revisión…) si su coche no tiene OT abierta
      const citaBt = tipo === 'pend' && a.cat === 'clientes' && (a.mat || a.tel) && !a.ot && ctx.puede('citas.gestionar') ? '<button class="bt pri" data-avcita="' + a.id + '">📅 Crear cita</button>' : '';
      if (tipo === 'pend') acc = citaBt + irBt + (puedeResolver ? '<button class="bt ok" data-hecho="' + a.id + '">✓ Hecho</button>' : '') + hist + gest + (a.tel ? '<a class="bt sec" href="tel:' + esc(a.tel) + '">📞 Llamar</a>' : '') + (movil(a.tel) ? '<a class="bt sec" href="https://wa.me/' + movil(a.tel) + '" target="_blank" rel="noopener">💬 WhatsApp</a>' : '') + ops;
      else if (tipo === 'hecho') acc = irBt + (puedeResolver ? '<button class="bt sec" data-reabrir="' + a.id + '">Reabrir</button>' : '');
      else if (tipo === 'info') acc = irBt + (puedeResolver ? '<button class="bt sec" data-reabrir="' + a.id + '">Pendiente</button>' : '') + hist + ops;
      return '<div class="avk' + (tipo !== 'pend' ? ' mini' : '') + (tipo === 'pend' && a.pr === 'urgente' ? ' urg' : '') + (st.nuevos[a.id] ? ' nuevo' : '') + '" style="--c:' + (tipo === 'hecho' ? 'var(--verde)' : tipo === 'info' ? 'var(--acc)' : colorPr(a.pr)) + '">' +
        '<div class="avk-cuerpo"' + (ir ? (ir.url ? ' data-irurl="' + esc(ir.url) + '"' : ' data-ir="' + esc(ir.h) + '"') + ' title="' + esc(ir.t) + '"' : a.detalle ? ' data-abrir="' + a.id + '" title="' + (abierto ? 'Toca para plegar' : 'Toca para ver todo') + '"' : '') + '><div class="avk-t">' + esc(a.titulo) + (ir ? ' <span class="avk-ir">›</span>' : '') + '</div>' + veh + det +
          (ir && a.detalle ? '<button class="avk-mas" data-abrir="' + a.id + '">' + (abierto ? '▴ Plegar' : '▾ Ver todo') + '</button>' : '') + pie + '</div>' +
        (acc ? '<div class="avk-acc">' + acc + '</div>' : '') + '</div>';
    }

    // columnas: una por grupo de categorías (las vacías no salen)
    const COLS = [
      { t: 'Clientes · Citas', i: '🙋', cats: ['clientes', 'citas'] }, { t: 'Presup. / OT', i: '🧾', cats: ['presupuestos'] },
      { t: 'Recambios', i: '📦', cats: ['recambios'] }, { t: 'Correo', i: '✉️', cats: ['correo'] },
      { t: 'Sistema · Vigilante', i: '🛡️', cats: ['sistema', 'informes', 'vigilante'] }
    ];
    const enCol = new Set(COLS.flatMap(c => c.cats));
    function pintarTop() {
      const d = st.d, pend = d ? d.pendientes : [], nU = pend.filter(a => a.pr === 'urgente').length;
      const mios = pend.filter(a => a.gestiona && a.gestiona.id === ctx.yo.id).length, libres = pend.filter(a => !a.gestiona).length;
      const ch = (k, t) => '<button class="avk-f' + (st.f === k ? ' on' : '') + '" data-f="' + k + '">' + t + '</button>';
      $('avTop').innerHTML = '<b class="avk-tot">' + pend.length + ' pendiente' + (pend.length === 1 ? '' : 's') + (nU ? ' · <span class="u">' + nU + ' urgente' + (nU === 1 ? '' : 's') + '</span>' : '') + '</b>' +
        ch('todo', 'Todos') + ch('urg', '🔴 Solo urgentes · ' + nU) + (puedeResolver ? ch('mios', '🙋 Míos · ' + mios) + ch('libres', 'Sin asignar · ' + libres) : '') +
        '<span class="avk-der">' + esc(st.est || (d ? 'Actualizado ' + hora(d.ahora) : 'Cargando…')) + '<button class="avk-f" data-correo="1" title="Avisos por correo">✉️ Por correo</button></span>';
    }

    function pintar() {
      const d = st.d; if (!d) return;
      const pend = d.pendientes;
      const nU = pend.filter(a => a.pr === 'urgente').length;
      ctx.insignia('avisos', nU || pend.length, nU ? '' : 'amb');
      pintarTop();
      const filtro = a => st.f === 'urg' ? a.pr === 'urgente' : st.f === 'mios' ? a.gestiona && a.gestiona.id === ctx.yo.id : st.f === 'libres' ? !a.gestiona : true;
      const l = pend.filter(filtro);
      const cols = COLS.concat([{ t: 'Otros', i: '•', cats: [...new Set(l.map(a => a.cat).filter(c => !enCol.has(c)))] }])
        .map(c => ({ c, l: l.filter(a => c.cats.includes(a.cat)) })).filter(x => x.l.length);
      $('avPend').innerHTML = cols.length ? cols.map(({ c, l }) => { const u = l.filter(a => a.pr === 'urgente').length;
        return '<section class="avk-col"><h3>' + c.i + ' ' + esc(c.t) + (u ? '<span class="u">' + u + '</span>' : '') + '<span class="n">' + l.length + '</span></h3><div class="avk-lista">' + l.map(a => fila(a, 'pend')).join('') + '</div></section>'; }).join('')
        : '<div class="vacio"><b>✅</b>' + (pend.length ? 'Nada pendiente con este filtro.' : 'Todo al día. No hay avisos pendientes.') + '</div>';
      $('avSInfo').textContent = '💡 Para saber hoy · ' + d.info.length;
      $('avInfo').innerHTML = d.info.length ? d.info.map(a => fila(a, 'info')).join('') : '<div class="vacio" style="padding:16px">Nada por hoy.</div>';
      $('avSHechos').textContent = '✔ Resueltos hoy · ' + d.hechos.length;
      $('avHechos').innerHTML = d.hechos.length ? d.hechos.map(a => fila(a, 'hecho')).join('') : '<div class="vacio" style="padding:16px">Todavía nada.</div>';
    }

    function mover(id, destino, cambios) {
      const d = st.d; let x = null;
      ['pendientes', 'info', 'hechos'].forEach(k => { d[k] = d[k].filter(v => { if (String(v.id) === String(id)) { x = v; return false; } return true; }); });
      if (x) { Object.assign(x, cambios || {}); d[destino].unshift(x); }
      pintar();
    }
    async function cambiar(acc, id, deshacer) {
      if (acc === 'hecho') { mover(id, 'hechos', { por: ctx.yo.nombre, resuelto: new Date().toISOString(), op: [] }); toast('Marcado como hecho', () => cambiar('reabrir', id, true)); }
      else { mover(id, 'pendientes', {}); if (!deshacer) toast('Vuelve a pendientes'); }
      const r = await api('POST', '/api/avisos/' + id + '/' + acc).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { toast(r.error || 'No se pudo guardar'); cargar(true); } else if (acc === 'reabrir') cargar(true);
    }
    async function accion(id, i) {
      const a = st.d.pendientes.concat(st.d.info).find(x => String(x.id) === String(id));
      const o = a && a.op[i]; if (!o) return;
      if (!confirm(o.t + '\n\n¿Confirmas?')) return;
      if (o.sigue) {
        // no cierra el aviso: se marca solo este botón
        toast('Enviando: ' + o.t);
        const r = await api('POST', '/api/avisos/' + id + '/accion', { d: o.d }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        toast(r.ok ? (r.msg || 'Hecho') : (r.error || 'No se pudo hacer'));
        if (r.ok) o.hecho = { por: ctx.yo.nombre, en: new Date().toISOString() };
        pintar(); if (!r.ok) cargar(true);
        return;
      }
      mover(id, 'hechos', { por: ctx.yo.nombre, resuelto: new Date().toISOString(), op: (a.op || []).filter(x => x.url || x.copiar) });
      toast('Enviando: ' + o.t);
      const r = await api('POST', '/api/avisos/' + id + '/accion', { d: o.d }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      toast(r.ok ? (r.msg || 'Hecho') : (r.error || 'No se pudo hacer'));
      if (!r.ok) cargar(true);
    }

    // Historial del coche del aviso, con los botones del aviso abajo para resolverlo sin volver a la lista
    function historial(id) {
      const a = st.d.pendientes.concat(st.d.info).find(x => String(x.id) === String(id)); if (!a) return;
      const ops = botonesOp(a, 'pend');
      const pie = '<div class="avk-t">' + esc(a.titulo) + '</div>' + (puedeResolver ? '<button class="bt ok" data-hecho="' + a.id + '">✓ Hecho</button>' : '') + ops;
      hojaHistorialCoche(ctx, a.mat, { pie, alClic: (e, capa) => {
        const b = e.target.closest('[data-hecho],[data-op],[data-avcopiar]'); if (!b) return;
        onClick(e);
        setTimeout(() => { if (!st.d.pendientes.concat(st.d.info).some(x => String(x.id) === String(id))) capa.remove(); }, 400);
      } });
    }
    async function copiarOp(id, i) {
      const a = st.d.pendientes.concat(st.d.info, st.d.hechos || []).find(x => String(x.id) === String(id));
      const o = a && a.op[i]; if (!o || !o.copiar) return;
      try { await navigator.clipboard.writeText(o.copiar); toast('Copiado. Ya puedes pegarlo'); }
      catch (e) { prompt('Copia el texto', o.copiar); }
    }
    async function gestionar(id) {
      const a = st.d.pendientes.find(x => String(x.id) === String(id)); if (!a) return;
      const g = a.gestiona, mio = g && g.id === ctx.yo.id;
      if (g && !mio && !confirm('Lo está gestionando ' + g.nombre + '. ¿Te lo quedas tú?')) return;
      // 04/12/2026: «Me encargo» lo convierte en tarea: sale de Avisos y pasa a «✅ Tareas pendientes» a tu nombre
      const r = await api('POST', '/api/avisos/' + id + '/gestiono', { soltar: !!mio }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { toast(r.error || 'No se pudo guardar'); return cargar(true); }
      if (!mio) { st.d.pendientes = st.d.pendientes.filter(x => String(x.id) !== String(id)); pintar(); toast('✅ Pasa a tus Tareas pendientes'); }
      else { a.gestiona = null; pintar(); toast('Lo has soltado: queda libre'); }
    }
    // 02/12/2026: «📅 Crear cita» desde el aviso de un cliente, con matrícula, cliente, motivo y lo que pidió ya puestos
    async function crearCita(id) {
      const a = st.d.pendientes.find(x => String(x.id) === String(id)); if (!a) return;
      const c = await api('GET', '/api/citas').catch(() => null);
      const { hojaNuevaOT } = await import('../nueva-ot.js');
        const texto = String(a.detalle || '').replace(/\n*\(mensajes: \d+\)\s*$/, '').trim();
        return hojaNuevaOT(ctx, { modo: 'cita', motivos: (c && c.motivos) || [], inicial: { matricula: a.mat || '', telefono: a.tel || '', motivo: a.titulo || '', averia: (String(a.titulo || '').replace(/^[^A-Za-zÁÉÍÓÚÑ0-9]+/, '') + (texto ? ': ' + texto : '')).slice(0, 1000), situacion: '01' },
          alCrear: async () => { await api('POST', '/api/avisos/' + a.id + '/hecho', {}).catch(() => null); toast('Cita creada y aviso hecho'); cargar(); } });
    }
    const onClick = e => {
      let t;
      // al terminar de seleccionar texto no se abre, pliega ni pulsa nada (salvo botones y enlaces)
      if (haySeleccion(el) && !e.target.closest('button,a,input,select,textarea,label')) return;
      if (e.target.closest('a.avk-link')) return; // enlace dentro del texto: se abre sin plegar el aviso
      if ((t = e.target.closest('[data-avcopiar]'))) return copiarOp(t.dataset.avcopiar, Number(t.dataset.i));
      if ((t = e.target.closest('[data-gest]'))) return gestionar(t.dataset.gest);
      if ((t = e.target.closest('[data-hist]'))) return historial(t.dataset.hist);
      if ((t = e.target.closest('[data-avcita]'))) return crearCita(t.dataset.avcita);
      if (e.target.closest('[data-correo]')) return hojaCorreoAvisos(ctx);
      if ((t = e.target.closest('[data-ot]'))) { location.hash = '#/taller/ot/' + encodeURIComponent(t.dataset.ot); return; }
      if ((t = e.target.closest('[data-f]'))) { st.f = st.f === t.dataset.f ? 'todo' : t.dataset.f; return pintar(); }
      if ((t = e.target.closest('[data-otmano]'))) return hojaOTMano(t.dataset.otmano);
      if ((t = e.target.closest('[data-op]'))) return accion(t.dataset.op, Number(t.dataset.i));
      if ((t = e.target.closest('[data-hecho]'))) return cambiar('hecho', t.dataset.hecho);
      if ((t = e.target.closest('[data-reabrir]'))) return cambiar('reabrir', t.dataset.reabrir);
      if ((t = e.target.closest('[data-abrir]'))) { st.abiertos[t.dataset.abrir] = !st.abiertos[t.dataset.abrir]; return pintar(); }
      if ((t = e.target.closest('[data-ir]'))) { location.hash = t.dataset.ir; return; }
      if ((t = e.target.closest('[data-irurl]'))) { window.open(t.dataset.irurl, '_blank', 'noopener'); return; }
    };
    el.addEventListener('click', onClick);

    // Al tocar la notificación de un aviso (#/avisos/<id>): ese aviso solo, entero y con sus botones para resolverlo ahí mismo
    function abrirAviso(id) {
      const d = st.d; if (!d) return;
      const tipo = d.pendientes.some(a => String(a.id) === id) ? 'pend' : d.info.some(a => String(a.id) === id) ? 'info' : d.hechos.some(a => String(a.id) === id) ? 'hecho' : null;
      history.replaceState(null, '', '#/avisos');
      if (!tipo) return toast('Ese aviso ya no está pendiente');
      const a = d[tipo === 'pend' ? 'pendientes' : tipo === 'info' ? 'info' : 'hechos'].find(x => String(x.id) === id);
      st.abiertos[id] = true;
      const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja av-hoja';
      const pintarHoja = () => {
        const sigue = st.d.pendientes.concat(st.d.info).some(x => String(x.id) === id);
        capa.innerHTML = '<div>' + (tipo === 'hecho' || !sigue ? '<div class="sitp ok">✔ Resuelto' + (a.por ? ' por ' + esc(a.por) : '') + '</div>' : '') + fila(a, sigue ? tipo : 'hecho') +
          '<button class="bt sec" data-avcerrar="1" style="width:100%;margin-top:10px">' + (sigue ? 'Cerrar' : 'Volver a los avisos') + '</button></div>';
      };
      pintarHoja();
      document.body.appendChild(capa);
      capa.addEventListener('click', async e => {
        if (e.target === capa || e.target.closest('[data-avcerrar]')) return capa.remove();
        // 04/12/2026: «▾ Ver todo / ▴ Plegar» despliega el texto aquí mismo (antes llevaba a la OT)
        { const ab = e.target.closest('[data-abrir]'); if (ab) { st.abiertos[ab.dataset.abrir] = !st.abiertos[ab.dataset.abrir]; return pintarHoja(); } }
        const b = e.target.closest('[data-hecho],[data-op],[data-reabrir],[data-ot],[data-gest],[data-hist],[data-avcopiar],[data-ir],[data-irurl],[data-otmano]');
        if (!b || e.target.closest('a.avk-link')) return;
        if (b.dataset.ot || b.dataset.ir) capa.remove();
        await onClick(e);
        if (b.dataset.avcopiar) return;
        // tras resolverlo: se queda a la vista como resuelto un momento y se cierra (las acciones que no cierran el aviso, no)
        if (b.dataset.hecho || b.dataset.op) setTimeout(() => { if (capa.isConnected) { pintarHoja(); if (!st.d.pendientes.concat(st.d.info).some(x => String(x.id) === id)) setTimeout(() => capa.remove(), 1200); } }, 300);
        else if (b.dataset.gest) setTimeout(() => capa.isConnected && pintarHoja(), 300);
      });
    }
    const idAviso = () => { const m = /^(\d+)$/.exec(String(ctx.subruta || '')); return m ? m[1] : null; };
    const onHash = () => { const id = idAviso(); if (id) cargar(true).then(() => abrirAviso(id)); };
    window.addEventListener('hashchange', onHash);
    const onVis = () => { if (!document.hidden) cargar(true); };
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => { if (!document.hidden) cargar(true); }, 20000);
    await cargar();
    if (idAviso()) abrirAviso(idAviso());
    return { destroy() { document.body.classList.remove('avisos-ancho'); clearInterval(timer); el.removeEventListener('click', onClick); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('hashchange', onHash); document.querySelectorAll('.av-hoja').forEach(x => x.remove()); } };
  }
};
