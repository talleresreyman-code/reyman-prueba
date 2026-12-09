// Ajustes → Comunicación → Avisos automáticos (gestor de avisos): modo de cada regla, «📱 Probar» y lo enviado.
// Lista de reglas (disparador, condiciones, acción), su modo y lo que habrían enviado.
const MODO = { apagada: ['⏸️', 'Apagada'], simulacion: ['🧪', 'Simulación'], prueba: ['📱', 'Prueba (a tu móvil)'], real: ['✅', 'Real'] };
const MOTIVO = { bloqueado: 'cliente bloqueado', descartado: 'descartado por ti', sin_movil: 'sin móvil → llamar', baja: 'pidió no recibir avisos', cliente_excluido: 'cliente excluido', situacion_excluida: 'cita ya reconfirmada',
  cita_sin_hora: 'la cita no tiene hora', reciente: 'ya se le mandó hace poco' };
const fH = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

export async function montarAutomaticos(cont, ctx, atras) {
  const { api, toast, esc } = ctx;
  let d = null, verRegla = null, envios = null;

  async function cargar() {
    d = await api('GET', '/api/automaticos').catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!d.ok) { cont.innerHTML = atras + '<div class="vacio"><b>⚠️</b>' + esc(d.error || 'No se pudo cargar') + '</div>'; return; }
    pintar();
  }
  async function cargarEnvios(id) {
    const r = await api('GET', '/api/automaticos/envios?dias=14' + (id ? '&regla=' + id : '')).catch(() => ({ ok: false }));
    envios = r.ok ? r.envios : []; pintar();
  }

  function resumenDisparador(r) {
    const dp = r.disparador || {};
    const f = (dp.fases || []).join(', ');
    if (dp.tipo === 'entra_fase') return 'Entra en «' + f + '»' + (dp.soloSituaciones ? ' (situación ' + dp.soloSituaciones.join(', ') + ')' : '');
    if (dp.tipo === 'tiempo_en_fase') return (dp.horas >= 48 ? Math.round(dp.horas / 24) + ' días' : dp.horas + ' h') + ' en «' + f + '»' + (dp.soloSituaciones ? ' (situación ' + dp.soloSituaciones.join(', ') + ')' : '');
    if (dp.tipo === 'horas_antes_cita') return (dp.horas || 48) + ' h antes de la cita';
    if (dp.tipo === 'presupuesto_app_sin_respuesta') return (dp.horas || 48) + ' h después de enviar el presupuesto de la app con el enlace, sin respuesta';
    if (dp.tipo === 'antes_cita') return 'Día laborable antes de la cita' + (dp.usarAjustesCitas ? ' (hora de «Recordatorios y canales»)' : ' a las ' + dp.hora);
    if (dp.tipo === 'sale_taller') return 'Al cerrar la OT después de «' + (dp.desdeFases || []).join(', ') + '»' + (dp.maxHoras ? ' · entre ' + Math.round(dp.esperaHoras / 24) + ' y ' + Math.round(dp.maxHoras / 24) + ' días después' : '');
    if (dp.tipo === 'fecha_itv') return 'Faltan ' + dp.diasDesde + '-' + dp.diasHasta + ' días para la ITV (L-V de 10 a 14 h)';
    if (dp.tipo === 'revision_libro') return 'Revisión del libro de mantenimiento en ' + dp.dias + ' días o vencida';
    if (dp.tipo === 'llega_recambio') return 'Albarán de proveedor de una OT en «' + f + '»';
    if (dp.tipo === 'evento') return 'Llamada perdida de QuickTalk (n8n lee el correo y pregunta a la app)';
    if (dp.retirada) return 'Retirada: ya no hace falta';
    return 'Todavía lo hace n8n';
  }
  function accionesTxt(r) {
    return (r.acciones || []).map(a => a.tipo === 'whatsapp'
      ? '💬 ' + a.plantilla + (a.plantillaPorDato ? ' / ' + Object.values(a.plantillaPorDato).join(' / ') : a.plantillaPorSituacion ? ' / ' + Object.values(a.plantillaPorSituacion).join(' / ') : '') + (a.adjunto ? ' + ' + a.adjunto : '') + (a.aprobacion ? ' (con tu visto bueno)' : '')
      : '🔔 aviso interno: ' + (a.titulo || '')).join(' · ');
  }

  function pintar() {
    const tarjeta = r => {
      const c = r.cuenta || {};
      const sel = '<select data-amodo="' + r.id + '"' + (r.evaluable ? '' : ' disabled') + '>' + d.modos.map(m => '<option value="' + m + '"' + (m === r.modo ? ' selected' : '') +
        (d.modosPermitidos.includes(m) ? '' : ' disabled') + '>' + MODO[m][0] + ' ' + MODO[m][1] + '</option>').join('') + '</select>';
      return '<div class="aj-auto' + (r.evaluable ? '' : ' off') + '"><div class="aj-auto-cab"><b>' + esc(r.nombre) + '</b>' + sel + '</div>' +
        '<small>' + esc(r.descripcion) + '</small>' +
        '<div class="aj-auto-l">⚡ ' + esc(resumenDisparador(r)) + '</div>' +
        '<div class="aj-auto-l">' + esc(accionesTxt(r)) + '</div>' +
        '<div class="aj-auto-l mut">Hoy lo hace: ' + esc(r.sustituye || '—') + '</div>' +
        (r.evaluable ? '<div class="aj-auto-l">Últimos 7 días: ✅ ' + (c.enviado || 0) + ' enviados · 🧪 ' + (c.simulado || 0) + ' simulados · ⏭️ ' + (c.omitido || 0) + ' omitidos' +
          (c.error ? ' · ⚠️ ' + c.error + ' con error' : '') + (c.aprobar ? ' · ✋ <b>' + c.aprobar + ' esperan tu visto bueno</b>' : '') + (r.modo !== 'apagada' ? ' · desde ' + fH(r.modo_desde) : '') + ' <button class="bt sec mini" data-aver="' + r.id + '">Ver</button></div>' +
          (d.otsPrueba.length ? '<div class="aj-auto-l"><select data-aprobot="' + r.id + '">' + d.otsPrueba.map(o => '<option value="' + esc(o.id) + '">' + esc(String(o.num || '').replace(/^1-A-/, '') + ' · ' + o.mat + ' · ' + o.sit) + '</option>').join('') +
            '</select> <button class="bt sec mini" data-aprobar="' + r.id + '">📱 Probar a mi móvil</button></div>' : '') : '') + '</div>';
    };
    const lista = envios ? '<div class="aj-auto-env"><div class="otf-tit">' + (verRegla ? esc((d.reglas.find(x => x.id === verRegla) || {}).nombre || '') : 'Todas las reglas') +
      ' · últimos 14 días <button class="bt sec mini" data-acerrar="1">Cerrar</button></div>' +
      (envios.length ? '<table class="tb"><tr><th>Cuándo</th><th>Regla</th><th>OT</th><th>Cliente</th><th>Qué</th><th>Estado</th></tr>' + envios.map(e =>
        '<tr><td>' + fH(e.creado_en) + '</td><td>' + esc(e.regla || '') + '</td><td>' + esc(String(e.ot_num || '').replace(/^1-A-/, '')) + ' ' + esc(e.matricula) + '</td><td>' + esc(e.cliente) +
        (e.telefono ? '<br><small>' + esc(e.telefono.replace(/^34/, '')) + '</small>' : '') + '</td><td>' + esc(e.plantilla || e.canal) +
        (Object.keys(e.variables || {}).length ? '<br><small>' + esc(Object.values(e.variables).join(' · ')) + '</small>' : '') + '</td><td>' +
        (e.estado === 'simulado' ? '🧪 habría enviado' : e.estado === 'omitido' ? '⏭️ ' + esc(MOTIVO[e.motivo] || e.motivo) : e.estado === 'enviado' ? '✅ enviado' + (e.modo === 'prueba' ? ' (prueba)' : '') :
          e.estado === 'error' ? '⚠️ ' + esc(e.motivo || 'error') : e.estado === 'pendiente' ? '⏳ enviando' :
          e.estado === 'aprobar' ? '✋ espera tu visto bueno<br><button class="bt pri mini" data-aenv="aprobar" data-aid="' + e.id + '">✅ Enviar</button> <button class="bt sec mini" data-aenv="descartar" data-aid="' + e.id + '">✖ No</button>' : esc(e.estado)) + '</td></tr>').join('') + '</table>'
        : '<div class="vacio" style="padding:12px">Todavía nada. El gestor mira cada 5 minutos; solo cuenta lo que pasa desde que la regla está en simulación.</div>') + '</div>' : '';
    cont.innerHTML = atras + '<div class="aj-cab"><h3>🤖 Avisos automáticos</h3></div>' +
      '<div class="ay-pie" style="margin:0 0 10px">La app decide qué mandar al cliente y cuándo según la <b>fase</b> de la OT (Ajustes → Fases de la OT), sea de GemiCar o de la app. ' +
      'Modos: 🧪 <b>Simulación</b> apunta lo que habría enviado sin mandar nada · 📱 <b>Prueba</b> solo manda a tu móvil (' + esc(String(d.telefonoPrueba).replace(/^34/, '')) + ') cuando la OT es de un cliente con ese móvil · ✅ <b>Real</b> manda a los clientes (solo después de una prueba que haya llegado bien). ' +
      '«📱 Probar a mi móvil» manda ya el mensaje de la regla con los datos de una OT tuya, sin esperar a que salte.' +
      (d.otsPrueba.length ? '' : ' <b>Para probar, abre una OT en la app con un cliente cuyo móvil sea el tuyo.</b>') + '</div>' +
      '<div style="display:flex;gap:6px;margin-bottom:10px"><button class="bt pri mini" data-arevisar="1">▶ Revisar ahora</button><button class="bt sec mini" data-aver="0">📋 Todo lo apuntado</button></div>' +
      lista + d.reglas.map(tarjeta).join('');
  }

  cont.onchange = async e => {
    const s = e.target.closest('[data-amodo]'); if (!s) return;
    if (s.value === 'real' && !confirm('En modo real se manda a los CLIENTES. ¿Seguro?')) { s.value = (d.reglas.find(x => String(x.id) === s.dataset.amodo) || {}).modo; return; }
    const r = await api('PUT', '/api/automaticos/reglas/' + s.dataset.amodo, { modo: s.value });
    toast(r.ok ? 'Guardado' : (r.error || 'No se pudo guardar'));
    await cargar();
  };
  cont.onclick = async e => {
    let t;
    if ((t = e.target.closest('[data-aver]'))) { verRegla = Number(t.dataset.aver) || null; return cargarEnvios(verRegla); }
    if (e.target.closest('[data-acerrar]')) { envios = null; verRegla = null; return pintar(); }
    if ((t = e.target.closest('[data-aprobar]'))) {
      const sel = cont.querySelector('[data-aprobot="' + t.dataset.aprobar + '"]');
      t.disabled = true;
      const r = await api('POST', '/api/automaticos/reglas/' + t.dataset.aprobar + '/probar', { ot: sel ? sel.value : '' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      toast(r.ok ? (r.msg || 'Enviado') : (r.error || 'No se pudo enviar'));
      t.disabled = false; await cargar(); return;
    }
    if ((t = e.target.closest('[data-aenv]'))) {
      // al enviar: elegir a qué teléfono (el del cliente, otro de la ficha u otro número)
      let body = {};
      if (t.dataset.aenv === 'aprobar') {
        const x = (envios || []).find(v => String(v.id) === String(t.dataset.aid)) || {};
        const { elegirTelefono } = await import('./tel-elegir.js');
        const tel = await elegirTelefono({ esc: ctx.esc, titulo: (x.cliente || '') + (x.matricula ? ' · ' + x.matricula : ''), telefonos: x.telefono ? [{ tel: String(x.telefono), etiqueta: 'Móvil del cliente', movil: true }] : [] });
        if (!tel) return;
        body = { telefono: tel };
      }
      t.disabled = true;
      const r = await api('POST', '/api/automaticos/envios/' + t.dataset.aid + '/' + t.dataset.aenv, body).catch(() => ({ ok: false, error: 'Sin conexión' }));
      toast(r.ok ? r.msg : (r.error || 'Error')); await cargar(); return cargarEnvios(verRegla);
    }
    if ((t = e.target.closest('[data-arevisar]'))) { t.disabled = true; const r = await api('POST', '/api/automaticos/revisar'); toast(r.ok ? 'Revisado: ' + r.nuevos + ' apunte' + (r.nuevos === 1 ? '' : 's') + ' nuevo' + (r.nuevos === 1 ? '' : 's') : (r.error || 'Error')); await cargar(); if (envios) await cargarEnvios(verRegla); }
  };
  await cargar();
}
