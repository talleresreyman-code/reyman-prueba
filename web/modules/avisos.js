// Módulo Avisos: pendientes por categoría, Hecho compartido, botones de acción y "Para saber"
import { hace, hora } from '../lib.js';

const CATS = [
  { k: 'clientes', t: 'Clientes', i: '🙋' }, { k: 'citas', t: 'Citas', i: '📅' }, { k: 'presupuestos', t: 'Presup. / OT', i: '🧾' },
  { k: 'recambios', t: 'Recambios', i: '📦' }, { k: 'correo', t: 'Correo', i: '✉️' }, { k: 'sistema', t: 'Sistema', i: '⚙️' }, { k: 'informes', t: 'Informes', i: '📊' }, { k: 'vigilante', t: 'Vigilante', i: '🛡️' }
];
const CN = Object.fromEntries(CATS.map(c => [c.k, c]));
const colorPr = p => p === 'urgente' ? 'var(--rojo)' : p === 'normal' ? 'var(--ambar)' : 'var(--gris)';

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { d: null, cat: null, soloU: false, abiertos: {}, vistos: null, nuevos: {} };
    el.innerHTML = '<div class="sub"><span id="avActu">Cargando…</span><span id="avEst"></span></div><div class="cats" id="avCats"></div><div class="chips" id="avBarra"></div><div id="avPend"></div>' +
      '<details class="sec"><summary><span id="avSInfo">Para saber hoy</span></summary><div id="avInfo"></div></details>' +
      '<details class="sec"><summary><span id="avSHechos">Resueltos hoy</span></summary><div id="avHechos"></div></details>';
    const $ = id => el.querySelector('#' + id);
    const puedeResolver = ctx.puede('avisos.resolver'), puedeAcciones = ctx.puede('avisos.acciones');

    async function cargar(silencioso) {
      if (!silencioso) $('avEst').textContent = 'Actualizando…';
      const r = await api('GET', '/api/avisos').catch(() => null);
      if (!r || !r.ok) { $('avEst').textContent = (r && r.error) || 'Sin conexión'; return; }
      let nuevosU = 0; st.nuevos = {};
      if (st.vistos) r.pendientes.forEach(a => { if (!st.vistos[a.id]) { st.nuevos[a.id] = 1; if (a.pr === 'urgente') nuevosU++; } });
      st.vistos = {}; r.pendientes.forEach(a => { st.vistos[a.id] = 1; });
      st.d = r; $('avEst').textContent = ''; pintar();
      if (nuevosU) { try { navigator.vibrate && navigator.vibrate([150, 80, 150]); } catch (e) { } toast(nuevosU === 1 ? 'Nuevo aviso urgente' : nuevosU + ' avisos urgentes nuevos'); }
    }

    function fila(a, tipo) {
      const c = CN[a.cat] || { i: '•', t: a.cat };
      const viejo = tipo === 'pend' && a.pr === 'urgente' && (Date.now() - Date.parse(a.creado)) > 30 * 60000;
      const m = '<span>' + c.i + ' ' + esc(c.t) + '</span>' + (a.mat ? '<span class="mat">' + esc(a.mat) + '</span>' : '') +
        (tipo === 'hecho' ? '<span>✔ ' + esc(a.por || '') + ' · ' + hora(a.resuelto) + '</span>' : '<span class="' + (viejo ? 'tarde' : '') + '">' + (tipo === 'info' ? hora(a.creado) : hace(a.creado)) + '</span>') +
        (a.origen ? '<span>' + esc(a.origen) + '</span>' : '');
      let acc = '';
      if (tipo === 'pend') acc = '<div class="acc">' + (puedeResolver ? '<button class="bt ok" data-hecho="' + a.id + '">✓ Hecho</button>' : '') + (a.tel ? '<a class="bt sec" href="tel:' + esc(a.tel) + '">📞 Llamar</a>' : '') + '</div>';
      else if (tipo === 'hecho' && puedeResolver) acc = '<div class="acc"><button class="bt sec" data-reabrir="' + a.id + '">Reabrir</button></div>';
      else if (tipo === 'info' && puedeResolver) acc = '<div class="acc"><button class="bt sec" data-reabrir="' + a.id + '">Pendiente</button></div>';
      const ops = (puedeAcciones && a.op && a.op.length && tipo !== 'hecho') ? '<div class="ops">' + a.op.map((o, i) => '<button class="bt op" data-op="' + a.id + '" data-i="' + i + '">' + esc(o.t) + '</button>').join('') + '</div>' : '';
      const det = st.abiertos[a.id] && a.detalle ? '<div class="det">' + esc(a.detalle) + '</div>' : (a.detalle && tipo === 'pend' ? '<div class="m" style="margin-top:2px">Toca para ver el detalle</div>' : '');
      return '<div class="av' + (tipo !== 'pend' ? ' mini' : '') + (tipo === 'pend' && a.pr === 'urgente' ? ' urg' : '') + (st.nuevos[a.id] ? ' nuevo' : '') + '" style="--c:' + colorPr(a.pr) + '"><div class="cuerpo" data-abrir="' + a.id + '"><div class="t">' + esc(a.titulo) + '</div><div class="m">' + m + '</div>' + det + ops + '</div>' + acc + '</div>';
    }

    function pintar() {
      const d = st.d; if (!d) return;
      $('avActu').textContent = 'Actualizado ' + hora(d.ahora);
      const pend = d.pendientes;
      const nU = pend.filter(a => a.pr === 'urgente').length;
      ctx.insignia('avisos', nU || pend.length, nU ? '' : 'amb');
      $('avCats').innerHTML = CATS.map(c => {
        const l = pend.filter(a => a.cat === c.k), u = l.filter(a => a.pr === 'urgente').length;
        const col = u ? 'var(--rojo)' : l.length ? 'var(--ambar)' : 'var(--verde)';
        return '<button class="cat' + (st.cat === c.k ? ' on' : '') + (u ? ' urg' : '') + '" data-cat="' + c.k + '" style="--c:' + col + ';--cn:' + (l.length ? col : 'var(--mut)') + '"><div class="l">' + c.i + ' ' + c.t + '</div><div class="n">' + l.length + '</div><div class="u">' + (u ? u + ' urgente' + (u > 1 ? 's' : '') : '&nbsp;') + '</div></button>';
      }).join('');
      $('avBarra').innerHTML = '<button class="chip' + (!st.cat && !st.soloU ? ' on' : '') + '" data-f="todo">Todos · ' + pend.length + '</button><button class="chip' + (st.soloU ? ' on' : '') + '" data-f="urg">🔴 Urgentes · ' + nU + '</button>' + (st.cat ? '<button class="chip on" data-f="todo">' + CN[st.cat].t + ' ✕</button>' : '');
      const l = pend.filter(a => (!st.cat || a.cat === st.cat) && (!st.soloU || a.pr === 'urgente'));
      $('avPend').innerHTML = '<div class="lista">' + (l.length ? l.map(a => fila(a, 'pend')).join('') : '<div class="vacio"><b>✅</b>' + (pend.length ? 'Nada pendiente con este filtro.' : 'Todo al día. No hay avisos pendientes.') + '</div>') + '</div>';
      $('avSInfo').textContent = 'Para saber hoy · ' + d.info.length;
      $('avInfo').innerHTML = d.info.length ? d.info.map(a => fila(a, 'info')).join('') : '<div class="vacio" style="padding:16px">Nada por hoy.</div>';
      $('avSHechos').textContent = 'Resueltos hoy · ' + d.hechos.length;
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
      mover(id, 'hechos', { por: ctx.yo.nombre, resuelto: new Date().toISOString(), op: [] });
      toast('Enviando: ' + o.t);
      const r = await api('POST', '/api/avisos/' + id + '/accion', { d: o.d }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      toast(r.ok ? (r.msg || 'Hecho') : (r.error || 'No se pudo hacer'));
      if (!r.ok) cargar(true);
    }

    const onClick = e => {
      let t;
      if ((t = e.target.closest('[data-cat]'))) { st.cat = st.cat === t.dataset.cat ? null : t.dataset.cat; st.soloU = false; return pintar(); }
      if ((t = e.target.closest('[data-f]'))) { if (t.dataset.f === 'todo') { st.cat = null; st.soloU = false; } else st.soloU = !st.soloU; return pintar(); }
      if ((t = e.target.closest('[data-op]'))) return accion(t.dataset.op, Number(t.dataset.i));
      if ((t = e.target.closest('[data-hecho]'))) return cambiar('hecho', t.dataset.hecho);
      if ((t = e.target.closest('[data-reabrir]'))) return cambiar('reabrir', t.dataset.reabrir);
      if ((t = e.target.closest('[data-abrir]'))) { st.abiertos[t.dataset.abrir] = !st.abiertos[t.dataset.abrir]; return pintar(); }
    };
    el.addEventListener('click', onClick);
    const onVis = () => { if (!document.hidden) cargar(true); };
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => { if (!document.hidden) cargar(true); }, 20000);
    await cargar();
    return { destroy() { clearInterval(timer); el.removeEventListener('click', onClick); document.removeEventListener('visibilitychange', onVis); } };
  }
};
