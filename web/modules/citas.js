// Citas: agenda de la semana con las OT de GemiCar en 01 / 02 (por confirmar) y 03 (cita confirmada), los huecos libres
// del taller (carga de Planificación) y lo que la app añade a cada cita (motivo, tipo, horas, coche de sustitución,
// respuesta del cliente, no vino / anulada). GemiCar es solo lectura: el día y la hora de la cita se ponen en GemiCar.
import { leer, guardar } from '../lib.js';
import { hojaNuevaOT } from '../nueva-ot.js';
const DSEM = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nomDia = d => DSEM[(new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7];
const h1 = n => n == null ? '—' : (Math.round(n * 10) / 10).toLocaleString('es-ES') + ' h';
const CONF = { sin: '', confirmada: '<span class="ci-etq ok">✅ Confirmada por el cliente</span>', cambiar: '<span class="ci-etq av">⚠️ Pide cambiarla</span>' };
const EST = { no_vino: '<span class="ci-etq no">❌ No vino</span>', anulada: '<span class="ci-etq no">🚫 Anulada</span>' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { desde: '', d: null, plegado: leer('ci_plegado') === '1' };

    async function cargar() {
      el.classList.add('cargando');
      try {
        const r = await api('GET', '/api/citas' + (st.desde ? '?desde=' + st.desde : ''));
        if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
        st.d = r; st.desde = r.desde; pintar();
      } finally { el.classList.remove('cargando'); }
    }

    const iconos = c => (c.tipo === 'espera' ? '<span title="Espera en el taller">⏳</span>' : '<span title="Deja el coche">🔑</span>') + (c.sustitucion ? '<span title="Coche de sustitución">🚙</span>' : '');
    const tarjeta = c => '<button class="ci-card' + (c.estado !== 'activa' ? ' off' : '') + '" data-ci="' + esc(c.ot) + '">' +
      '<span class="ci-h">' + esc(c.hora || '—') + '</span><span class="ci-m"><span><b>' + esc(c.mat || 'OT ' + c.num) + '</b> ' + iconos(c) + '</span>' +
      '<small>' + esc(c.vehiculo || '') + (c.cliente ? ' · ' + esc(c.cliente) : '') + '</small>' +
      '<small>' + esc(c.motivo || c.averia || '') + (c.horas != null ? ' · ' + h1(c.horas) : '') + '</small>' + (EST[c.estado] || CONF[c.confirmacion] || '') + '</span></button>';

    function pintar() {
      const d = st.d, cfg = d.config;
      let h = '<div class="ci-nav"><button class="bt sec" data-sem="-7">‹</button><button class="bt ' + (d.desde <= d.hoy && d.hoy <= sumaDias(d.desde, 6) ? 'pri' : 'sec') + '" data-sem="0">Esta semana</button>' +
        '<button class="bt sec" data-sem="7">›</button><input type="date" id="ciFecha" value="' + d.desde + '">' + (d.puede ? '<button class="bt pri" data-cinueva="1">➕ Nueva cita</button>' : '') + '</div>';
      // Por confirmar
      h += '<button class="asis-cab ci-pleg" data-plegar="1"><h3>' + (st.plegado ? '▸' : '▾') + ' 📥 Por confirmar <span class="etq">' + d.pendientes.length + '</span></h3><small style="color:var(--mut)">01 pendiente de cita</small></button>';
      if (!st.plegado) h += d.pendientes.length ? '<div class="ci-pend">' + d.pendientes.map(c => '<button class="ci-card pend' + (c.estado !== 'activa' ? ' off' : '') + '" data-ci="' + esc(c.ot) + '"><span class="ci-m"><span><b>' + esc(c.mat || 'OT ' + c.num) + '</b> ' + iconos(c) + '</span>' +
        '<small>' + esc(c.vehiculo || '') + (c.cliente ? ' · ' + esc(c.cliente) : '') + '</small><small>' + esc(c.sitNombre) + (c.pedida ? ' · pedida el ' + dm(String(c.pedida).slice(0, 10)) : '') + '</small>' +
        (c.propuesta ? '<span class="ci-etq ok">📌 Propuesta: ' + nomDia(c.propuesta.dia) + ' ' + dm(c.propuesta.dia) + ' ' + esc(c.propuesta.hora) + '</span>' :
          (c.huecos && c.huecos.length ? '<span class="ci-etq">💡 Hueco: ' + nomDia(c.huecos[0].dia) + ' ' + dm(c.huecos[0].dia) + ' ' + c.huecos[0].hora + '</span>' : (c.estado === 'activa' ? '<span class="ci-etq av">Sin hueco en los próximos días</span>' : ''))) +
        (EST[c.estado] || '') + '</span></button>').join('') + '</div>' : '<div class="lista"><div class="vacio" style="padding:14px">No hay citas por confirmar.</div></div>';
      if (d.sinLlegar.length) h += '<div class="fnota" style="margin-top:10px">⚠️ ' + d.sinLlegar.length + ' cita' + (d.sinLlegar.length > 1 ? 's' : '') + ' de días pasados siguen en 03 en GemiCar: ' +
        d.sinLlegar.map(c => '<a href="#" data-ci="' + esc(c.ot) + '">' + esc(c.mat || c.num) + ' (' + dm(c.dia) + ')</a>').join(', ') + '. ¿Vinieron? Márcalas como «No vino» o cambia la situación en GemiCar.</div>';
      // Semana
      h += '<div class="asis-cab"><h3>📅 Semana del ' + dm(d.desde) + '</h3><small style="color:var(--mut)">Máx. ' + cfg.maxDia + ' citas/día · entrada ' + esc(cfg.franjaDesde) + '–' + esc(cfg.franjaHasta) + '</small>' +
        (d.puede ? '<button class="bt sec" data-bloqueos="1">🔒 Bloquear días</button>' : '') + '</div><div class="ci-sem">';
      h += d.dias.map(x => {
        const lleno = x.n >= (x.plazas != null ? x.plazas : cfg.maxDia), justo = x.libre != null && x.libre < (cfg.margenHoras || 0);
        const color = x.pasado ? '' : lleno || justo ? ' r' : x.libre != null && x.libre < (cfg.margenHoras || 0) + 4 ? ' a' : ' v';
        return '<div class="ci-dia' + (x.dia === d.hoy ? ' hoy' : '') + (x.pasado ? ' pasado' : '') + '"><div class="ci-dcab' + color + '"><b>' + nomDia(x.dia) + ' ' + dm(x.dia) + '</b>' +
          (x.bloqueo && !x.pasado ? '<span class="ci-etq ' + (x.bloqueo.plazas === 0 ? 'no' : 'av') + '">🔒 ' + (x.bloqueo.plazas === 0 ? 'Cerrado a citas' : 'Máx. ' + x.bloqueo.plazas + ' citas') + (x.bloqueo.motivo ? ' · ' + esc(x.bloqueo.motivo) : '') + '</span>' : '') +
          (x.pasado ? '' : '<small>' + x.n + '/' + (x.plazas != null ? x.plazas : cfg.maxDia) + ' citas · ' + (x.libre != null ? h1(x.libre) + ' libres' : 'sin datos de carga') + (x.sustitucion ? ' · 🚙 ' + x.sustitucion + '/' + cfg.cochesSustitucion : '') + '</small>') + '</div>' +
          (x.citas.length ? x.citas.map(tarjeta).join('') : '<div class="ci-vacio">Sin citas</div>') + '</div>';
      }).join('') + '</div>';
      h += '<div class="ay-pie">Las citas salen de GemiCar: 01 y 02 «por confirmar» y 03 con su día y hora. El día y la hora se ponen en GemiCar; aquí se apunta lo demás. Las horas libres salen de la carga de trabajo de Planificación.</div>';
      el.innerHTML = h;
    }

    // ---------- Bloquear días de la agenda (los respeta el asistente de WhatsApp y la web) ----------
    async function hojaBloqueos() {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
      document.body.appendChild(capa);
      let r = await api('GET', '/api/citas/bloqueos?dias=20').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { capa.firstElementChild.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; capa.onclick = () => capa.remove(); return; }
      const opciones = [['', 'Normal'], ...Array.from({ length: Math.max(0, r.maxDia - 1) }, (_, i) => [String(r.maxDia - 1 - i), String(r.maxDia - 1 - i)]), ['0', 'Cerrado']];
      const pinta = () => {
        capa.firstElementChild.innerHTML = '<h3>🔒 Bloquear días de la agenda</h3><small style="color:var(--mut)">Para dejar horas libres cuando hay trabajo acumulado. Lo respetan el asistente de WhatsApp, el formulario de la web y los huecos de esta pantalla. Las citas que ya hay no se tocan.</small>' +
          '<input id="blMot" placeholder="Motivo (opcional): trabajo acumulado, falta un mecánico…" style="width:100%;margin:10px 0">' +
          '<div class="bl-lista">' + r.dias.map(x => {
            const v = x.bloqueo ? String(x.bloqueo.plazas) : '';
            return '<div class="bl-dia' + (x.bloqueo ? (x.bloqueo.plazas === 0 ? ' cerrado' : ' menos') : '') + '"><div><b>' + nomDia(x.dia) + ' ' + dm(x.dia) + '</b><small>' + x.citas + ' cita' + (x.citas === 1 ? '' : 's') + (x.bloqueo && x.bloqueo.motivo ? ' · ' + esc(x.bloqueo.motivo) : '') + '</small></div>' +
              '<div class="chips">' + opciones.map(([k, t]) => '<button class="chip' + (v === k ? ' on' : '') + '" data-bl="' + x.dia + '|' + k + '">' + t + '</button>').join('') + '</div></div>';
          }).join('') + '</div><button class="bt sec" data-blcerrar="1" style="width:100%;margin-top:10px">Cerrar</button>';
      };
      pinta();
      capa.addEventListener('click', async e => {
        if (e.target === capa || e.target.closest('[data-blcerrar]')) { capa.remove(); return cargar(); }
        const b = e.target.closest('[data-bl]'); if (!b) return;
        const [dia, k] = b.dataset.bl.split('|'), mot = (capa.querySelector('#blMot') || {}).value || '';
        b.disabled = true;
        const x = await api('PUT', '/api/citas/bloqueos/' + dia, { plazas: k === '' ? null : Number(k), motivo: mot }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) { b.disabled = false; return toast(x.error || 'No se pudo guardar'); }
        const dd = r.dias.find(z => z.dia === dia); if (dd) dd.bloqueo = x.bloqueo;
        toast(k === '' ? nomDia(dia) + ' ' + dm(dia) + ': normal' : k === '0' ? nomDia(dia) + ' ' + dm(dia) + ': cerrado a citas' : nomDia(dia) + ' ' + dm(dia) + ': máximo ' + k + ' citas');
        const m = capa.querySelector('#blMot').value; pinta(); capa.querySelector('#blMot').value = m;
      });
    }

    // ---------- Cambiar la cita (30/11/2026): día y hora, situación, avería, trabajos y (las de la app) coche y cliente ----------
    // OT de la app: se cambia la OT. OT de GemiCar: día, hora y avería se quedan en la app (GemiCar es solo lectura) y la
    // situación va por la cola de OFICINA2 (escritura aprobada); el coche y el cliente se cambian en GemiCar.
    const SIT = () => (((ctx.taller || {}).taller || {}).situaciones) || {};
    const dtl = c => c.dia ? c.dia + 'T' + (c.hora || '08:30') : '';
    function bloqueCambiar(c, r) {
      const sits = Object.entries(SIT()).map(([id, v]) => [String(id), String(v[0] || '')]).sort((a, b) => a[1].localeCompare(b[1], 'es', { numeric: true }));
      const verEnt = c.app || c.estadoGemicar === 'confirmada';
      return '<div class="asis-cab"><h3>✏️ Cambiar la cita</h3></div><div class="form" style="padding:0 0 8px">' +
        (verEnt ? '<label>Día y hora de la cita<input type="datetime-local" id="ciEnt" value="' + esc(dtl(c)) + '"></label>' +
          (!c.app ? '<small style="color:var(--mut)">' + (c.cambiadaApp ? '📌 Cambiada en la app. En GemiCar sigue el ' + esc(String(c.cambiadaApp.gemicar || '').replace(/^(\d{4})-(\d\d)-(\d\d)/, '$3/$2/$1')) + ': cámbiala también allí. ' : '') +
            'El cambio se queda en la app (agenda y huecos); GemiCar no se toca.</small>' : '') : '') +
        (ctx.puede && ctx.puede('taller.situacion') && sits.length ? '<label>Situación<select id="ciSit">' + sits.map(([id, n]) => '<option value="' + esc(id) + '"' + (id === String(c.sit) ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' +
          (!c.app ? '<small style="color:var(--mut)">En GemiCar se aplica en un minuto (por OFICINA2).</small>' : '') : '') +
        '<label>Avería / lo que pide el cliente<textarea id="ciAve" rows="2" style="font:inherit;border:1px solid var(--line);border-radius:9px;padding:8px;background:var(--card);color:var(--ink)">' + esc(c.averia || '') + '</textarea></label>' +
        '<div class="otf-tit">Trabajos</div><div id="ciTrab">' + pintaTrab(r.trabajos) + '</div>' +
        (r.trabajos ? '<div style="display:flex;gap:6px"><input id="ciTrT" placeholder="Trabajo nuevo (p. ej. CAMBIO DE ACEITE Y FILTRO)" style="flex:3"><input id="ciTrH" placeholder="Horas" inputmode="decimal" style="flex:1"><button type="button" class="bt sec mini" data-citradd="1">➕</button></div>'
          : '<small style="color:var(--mut)">Esta OT de GemiCar aún no está en la app (se carga cada noche): los trabajos se añaden mañana o en GemiCar.</small>') +
        '<div class="otf-tit">Coche y cliente</div>' +
        (c.app ? '<div id="ciCC"><button type="button" class="bt sec mini" data-cicc="1">🚗👤 Cambiar el coche o el cliente</button></div>'
          : '<small style="color:var(--mut)">En las citas de GemiCar, el coche y el cliente se cambian en GemiCar.</small>') + '</div>';
    }
    function pintaTrab(ts) {
      if (!ts) return '';
      if (!ts.length) return '<small style="color:var(--mut)">Sin trabajos.</small>';
      return ts.map(w => '<div class="fila" style="display:flex;gap:6px;align-items:center"><span style="flex:1">' + esc(w.t) + (w.h ? ' <small>· ' + String(w.h).replace('.', ',') + ' h</small>' : '') + '</span>' +
        (w.quitar ? '<button type="button" class="bt sec mini" data-citrdel="' + esc(w.id) + '" title="Quitar">🗑</button>' : '') + '</div>').join('');
    }
    async function guardarCambios(c, capa) {
      const val = id => { const x = capa.querySelector('#' + id); return x ? x.value.trim() : null; };
      const errores = [];
      const ent = val('ciEnt'), ave = val('ciAve'), sit = val('ciSit');
      const datos = {};
      if (ent != null && ent !== dtl(c)) datos.entrada = ent ? new Date(ent).toISOString() : '';
      if (ave != null && ave !== String(c.averia || '')) datos.averia = ave;
      if (Object.keys(datos).length) {
        const x = await api('PATCH', c.app ? '/api/ots-app/' + encodeURIComponent(c.ot) : '/api/taller/' + encodeURIComponent(c.ot) + '/datos', datos).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) errores.push(x.error || 'No se pudo cambiar el día o la avería');
      }
      if (sit && sit !== String(c.sit)) {
        const x = await api('POST', '/api/taller/' + encodeURIComponent(c.ot) + '/situacion', { hasta: sit, origen: 'ficha' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) errores.push(x.error || 'No se pudo cambiar la situación');
      }
      return errores;
    }
    function hojaCocheCliente(c, alHecho) {
      const h = document.createElement('div'); h.className = 'pa-hoja';
      const st2 = { cli: null, lista: [] };
      const pinta = () => {
        h.innerHTML = '<div><h3>🚗👤 Coche y cliente · OT ' + esc(c.num) + '</h3><small style="color:var(--mut)">Ahora: ' + esc(c.mat) + (c.cliente ? ' · ' + esc(c.cliente) : '') + '</small><div class="form" style="margin-top:8px">' +
          '<div style="display:flex;gap:6px"><label style="flex:1">Matrícula<input id="ccMat" autocapitalize="characters" placeholder="' + esc(c.mat) + '"></label><label style="flex:1">Marca<input id="ccMar"></label><label style="flex:1">Modelo<input id="ccMod"></label></div>' +
          '<small style="color:var(--mut)">Déjala vacía si el coche está bien. Si la matrícula ya está en las fichas, se usa ese coche.</small>' +
          (st2.cli ? '<div class="no-cli"><b>' + esc(st2.cli.nombre) + '</b> ' + esc(st2.cli.movil || '') + ' <button type="button" class="bt sec mini" data-ccq="1">Cambiar</button></div>'
            : '<label>Otro cliente <small>(nombre, móvil o NIF; vacío si el cliente está bien)</small><input id="ccBus" autocomplete="off"></label>' +
              (st2.lista.length ? '<div class="no-lista">' + st2.lista.map((x, i) => '<button type="button" class="bt sec" data-ccc="' + i + '">' + esc(x.nombre) + (x.movil ? ' · ' + esc(x.movil) : '') + '</button>').join('') + '</div>' : '') +
              '<div style="display:flex;gap:6px"><label style="flex:2">…o cliente nuevo: nombre<input id="ccNom"></label><label style="flex:1">Móvil<input id="ccMov" inputmode="tel"></label></div>') +
          '<div style="display:flex;gap:6px"><button type="button" class="bt sec" data-ccx="1" style="flex:1">Cancelar</button><button type="button" class="bt pri" data-ccg="1" style="flex:2">💾 Guardar</button></div></div></div>';
      };
      let tB;
      h.addEventListener('input', e => { if (e.target.id !== 'ccBus') return; clearTimeout(tB); const qq = e.target.value.trim();
        tB = setTimeout(async () => { if (qq.length < 3) return; const x = await api('GET', '/api/ots-app/buscar?cliente=' + encodeURIComponent(qq)).catch(() => null);
          const m = [h.querySelector('#ccMat').value, h.querySelector('#ccMar').value, h.querySelector('#ccMod').value];
          st2.lista = x && x.ok ? x.clientes : []; pinta(); h.querySelector('#ccMat').value = m[0]; h.querySelector('#ccMar').value = m[1]; h.querySelector('#ccMod').value = m[2];
          const i = h.querySelector('#ccBus'); if (i) { i.value = qq; i.focus(); } }, 350); });
      h.addEventListener('click', async e => {
        let t;
        if (e.target === h || e.target.closest('[data-ccx]')) return h.remove();
        if ((t = e.target.closest('[data-ccc]'))) { st2.cli = st2.lista[+t.dataset.ccc]; st2.lista = []; return pinta(); }
        if (e.target.closest('[data-ccq]')) { st2.cli = null; return pinta(); }
        if (!e.target.closest('[data-ccg]')) return;
        const g = id => { const x = h.querySelector('#' + id); return x ? x.value.trim() : ''; };
        const body = {};
        if (g('ccMat')) Object.assign(body, { matricula: g('ccMat'), marca: g('ccMar'), modelo: g('ccMod') });
        if (st2.cli) body.cliente = { id: st2.cli.id }; else if (g('ccNom')) body.cliente = { nombre: g('ccNom'), movil: g('ccMov') };
        if (!Object.keys(body).length) return h.remove();
        const x = await api('PATCH', '/api/ots-app/' + encodeURIComponent(c.ot) + '/cliente-coche', body).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) return toast(x.error || 'No se pudo cambiar');
        toast('Cambiado'); h.remove(); alHecho();
      });
      pinta(); document.body.appendChild(h);
    }

    // ---------- Hoja de una cita ----------
    async function abrir(ot) {
      const r = await api('GET', '/api/citas/' + encodeURIComponent(ot));
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const c = r.cita, d = st.d, puede = d.puede;
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      const huecos = (d.pendientes.find(x => x.ot === c.ot) || {}).huecos || [];
      const sel = (v, o) => o.map(([k, t]) => '<option value="' + esc(k) + '"' + (v === k ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
      const dis = puede ? '' : ' disabled';
      capa.innerHTML = '<div><h3>📅 ' + esc(c.mat || '') + ' · OT ' + esc(c.num) + '</h3>' +
        '<small style="color:var(--mut)">' + esc(c.vehiculo) + (c.cliente ? ' · ' + esc(c.cliente) : '') + (c.movil ? ' · 📱 ' + esc(c.movil) : '') + '</small>' +
        '<div class="ci-gem"><div><span>GemiCar</span><b>' + esc(c.sitNombre) + '</b></div>' +
        '<div><span>Cita</span><b>' + (c.dia ? nomDia(c.dia) + ' ' + dm(c.dia) + (c.hora ? ' · ' + esc(c.hora) : '') : 'Sin día') + '</b></div>' +
        '<div><span>Avería</span><b>' + esc(c.averia || '—') + '</b></div>' +
        (c.horasDe === 'gemicar' ? '<div><span>Mano de obra</span><b>' + h1(c.horas) + ' (de la OT)</b></div>' : '') + '</div>' +
        (r.sugerencias.length ? '<div class="ci-sug">' + r.sugerencias.map(s => '<div>' + esc(s) + '</div>').join('') + '</div>' : '') +
        (c.estadoGemicar === 'pendiente' && c.estado === 'activa' ? '<div class="asis-cab"><h3>💡 Huecos libres</h3></div>' + (huecos.length ? '<div class="chips ci-huecos">' + huecos.map(x =>
          '<button class="chip' + (c.propuesta && c.propuesta.dia === x.dia ? ' on' : '') + '" data-hueco="' + x.dia + '|' + x.hora + '">' + nomDia(x.dia) + ' ' + dm(x.dia) + ' · ' + x.hora + '<small> · ' + h1(x.libre) + ' libres después</small></button>').join('') + '</div>' :
          '<div class="fnota">No hay hueco en los próximos días con los límites de Ajustes → Agenda de citas.</div>') +
          '<div class="rcp-g" style="display:flex;gap:8px"><label style="flex:1">Día propuesto<input type="date" id="ciPd" value="' + esc(c.propuesta ? c.propuesta.dia : '') + '"' + dis + '></label><label style="width:120px">Hora<input type="time" id="ciPh" value="' + esc(c.propuesta ? c.propuesta.hora : '') + '"' + dis + '></label></div>' +
          '<small style="color:var(--mut)">Cuando el cliente lo acepte, pon la cita en GemiCar (03 CITA CONFIRMADA) con ese día y hora: aparecerá en la agenda.</small>' : '') +
        '<div class="form" style="padding:12px 0 0">' +
        '<label>Motivo<select id="ciMot"' + dis + '><option value="">—</option>' + sel(c.motivo, d.motivos.map(m => [m.t, m.t + (m.h ? ' (' + h1(m.h) + ')' : '')])) + '</select></label>' +
        '<div style="display:flex;gap:8px"><label style="flex:1">Tipo<select id="ciTipo"' + dis + '>' + sel(c.tipo, [['deja', '🔑 Deja el coche'], ['espera', '⏳ Espera en el taller']]) + '</select></label>' +
        '<label style="width:130px">Horas previstas<input id="ciHoras" inputmode="decimal" value="' + (c.horasDe === 'app' ? esc(String(c.horas)) : '') + '" placeholder="' + (c.horas != null ? esc(String(c.horas).replace('.', ',')) : '') + '"' + (c.horasDe === 'gemicar' ? ' disabled title="Las pone la mano de obra de la OT"' : dis) + '></label></div>' +
        '<label class="aj-si"><input type="checkbox" id="ciSus"' + (c.sustitucion ? ' checked' : '') + dis + '> 🚙 Necesita coche de sustitución</label>' +
        (c.estadoGemicar === 'pendiente' ? '<label>¿Quién tiene que confirmar?<select id="ciQuien"' + dis + '>' + sel(c.confirma || '', [['', '—'], ['oficina', 'Oficina (lo pidió el cliente o el asistente)'], ['cliente', 'El cliente (le hemos propuesto fecha)']]) + '</select></label>' : '') +
        '<label>Respuesta del cliente<select id="ciConf"' + dis + '>' + sel(c.confirmacion, [['sin', 'Sin respuesta'], ['confirmada', '✅ Confirma la cita'], ['cambiar', '⚠️ Necesita cambiarla']]) + '</select></label>' +
        '<label>Notas<textarea id="ciNotas" rows="2" style="font:inherit;border:1px solid var(--line);border-radius:9px;padding:8px;background:var(--card);color:var(--ink)"' + dis + '>' + esc(c.notas) + '</textarea></label>' +
        (puede ? bloqueCambiar(c, r) : '') +
        (puede ? '<button class="bt pri" data-ciguardar="1" style="width:100%">Guardar</button>' : '') +
        (puede ? '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (c.estado === 'activa' ? '<button class="bt sec" data-ciest="no_vino">❌ No vino</button><button class="bt sec" data-ciest="anulada">🚫 Anulada</button>' :
          (EST[c.estado] || '') + ' <small>' + esc(c.motivoEstado) + '</small><button class="bt sec" data-ciest="activa">↺ Volver a activa</button>') + '</div>' : '') +
        '<a class="bt sec" href="#/taller/ot/' + encodeURIComponent(c.ot) + '" style="display:block">🚗 Abrir la OT</a>' +
        (c.quien ? '<small style="color:var(--mut)">Último cambio: ' + esc(c.quien) + ' · ' + new Date(c.actualizado).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</small>' : '') +
        '<button class="bt sec" data-cicerrar="1" style="width:100%">Cerrar</button></div></div>';
      document.body.appendChild(capa);
      const cerrar = () => capa.remove();
      capa.addEventListener('click', async e => {
        let t;
        if (e.target === capa || e.target.closest('[data-cicerrar]') || e.target.closest('a[href^="#/"]')) return cerrar();
        if (e.target.closest('[data-cicc]')) return hojaCocheCliente(c, () => { cerrar(); cargar(); abrir(c.ot); });
        if (e.target.closest('[data-citradd]')) {
          const tt = capa.querySelector('#ciTrT').value.trim(), hh = capa.querySelector('#ciTrH').value.trim();
          if (!tt) return toast('Escribe el trabajo');
          const x = await api('POST', '/api/ots-app/' + encodeURIComponent(c.ot) + '/trabajos', { t: tt, h: hh }).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!x.ok) return toast(x.error || 'No se pudo añadir');
          r.trabajos.push({ id: x.id, t: tt.toUpperCase(), h: Number(hh.replace(',', '.')) || 0, quitar: true });
          capa.querySelector('#ciTrab').innerHTML = pintaTrab(r.trabajos); capa.querySelector('#ciTrT').value = ''; capa.querySelector('#ciTrH').value = ''; return;
        }
        if ((t = e.target.closest('[data-citrdel]'))) {
          const x = await api('DELETE', '/api/ots-app/' + encodeURIComponent(c.ot) + '/trabajos/' + encodeURIComponent(t.dataset.citrdel)).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!x.ok) return toast(x.error || 'No se pudo quitar');
          r.trabajos = r.trabajos.filter(w => w.id !== t.dataset.citrdel); capa.querySelector('#ciTrab').innerHTML = pintaTrab(r.trabajos); return;
        }
        if ((t = e.target.closest('[data-hueco]'))) { const [di, ho] = t.dataset.hueco.split('|'); capa.querySelector('#ciPd').value = di; capa.querySelector('#ciPh').value = ho; capa.querySelectorAll('[data-hueco]').forEach(b => b.classList.toggle('on', b === t)); return; }
        if (e.target.closest('[data-ciguardar]')) {
          const v = id => ((capa.querySelector('#' + id) || {}).value || '').trim();
          const body = { motivo: v('ciMot'), tipo: v('ciTipo'), horas: c.horasDe === 'gemicar' ? null : v('ciHoras').replace(',', '.'), sustitucion: capa.querySelector('#ciSus').checked,
            confirmacion: v('ciConf'), confirma: document.getElementById('ciQuien') ? v('ciQuien') : undefined, notas: v('ciNotas'), propuesta_dia: v('ciPd'), propuesta_hora: v('ciPh') };
          const x = await api('PUT', '/api/citas/' + encodeURIComponent(c.ot), body);
          if (!x.ok) return toast(x.error || 'No se pudo guardar');
          const errs = await guardarCambios(c, capa);
          if (errs.length) { toast(errs.join(' · ')); return cargar(); }
          toast('Guardado'); cerrar(); return cargar();
        }
        if ((t = e.target.closest('[data-ciest]'))) {
          const est = t.dataset.ciest; let motivo = '';
          if (est !== 'activa') { motivo = prompt(est === 'no_vino' ? '¿Por qué no vino? (o lo que se sepa)' : '¿Por qué se anula?'); if (motivo == null) return; if (!motivo.trim()) return toast('Pon el motivo'); }
          const x = await api('POST', '/api/citas/' + encodeURIComponent(c.ot) + '/estado', { estado: est, motivo });
          if (!x.ok) return toast(x.error || 'No se pudo');
          toast('Hecho'); cerrar(); return cargar();
        }
      });
    }

    const onClick = e => {
      let t;
      if (e.target.closest('[data-bloqueos]')) return hojaBloqueos();
      if (e.target.closest('[data-cinueva]')) return hojaNuevaOT(ctx, { modo: 'cita', motivos: st.d.motivos || [], alCrear: () => cargar() });
      if (e.target.closest('[data-plegar]')) { st.plegado = !st.plegado; guardar('ci_plegado', st.plegado ? '1' : null); return pintar(); }
      if ((t = e.target.closest('[data-sem]'))) { const n = Number(t.dataset.sem); st.desde = n === 0 ? '' : sumaDias(st.desde, n); return cargar(); }
      if ((t = e.target.closest('[data-ci]'))) { e.preventDefault(); return abrir(t.dataset.ci); }
    };
    const onChange = e => { if (e.target.id === 'ciFecha' && e.target.value) { st.desde = e.target.value; cargar(); } };
    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    await cargar();
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); } };
  }
};
