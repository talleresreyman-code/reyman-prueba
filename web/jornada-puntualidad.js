// Jornada → Puntualidad: ¿fichan y entran y salen a su hora según su turno? Análisis del periodo, lectura de la IA y ajustes.
const TIPO = { sin_fichar: ['🚫', 'Sin fichar'], tarde: ['⏰', 'Tarde'], antes: ['🏃', 'Salió antes'], tardia: ['🌙', 'Salió muy tarde'], pausa: ['☕', 'Pausa larga'], sin_salida: ['❓', 'Sin salida'] };
const fecha = d => new Date(d + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const hhmm = m => { const a = Math.round(m || 0); return Math.floor(a / 60) + ':' + ('0' + (a % 60)).slice(-2); };

export function crearVistaPuntualidad({ api, toast, esc, st, rango, recargar, el }) {
  const col = v => v == null ? 'var(--mut)' : v >= 90 ? 'var(--verde)' : v >= 75 ? 'var(--ambar)' : 'var(--rojo)';

  async function cargar() {
    if (st.puCfg) { const r = await api('GET', '/api/jornada/puntualidad/config'); st.d.pc = r.ok ? r : null; return; }
    st.d.pu = await api('GET', '/api/jornada/puntualidad?desde=' + st.desde + '&hasta=' + st.hasta);
  }

  function tarjeta(p) {
    const t = p.totales, ab = st.abiertos['pu' + p.id];
    let h = '<div class="pu-per' + (p.destacado ? ' dest' : '') + '"><div class="pu-cab" data-puab="' + p.id + '"><div><b>' + esc(p.nombre) + '</b><small>' + t.conTurno + ' días con turno · fichó ' + t.fichados + (t.ausencias ? ' · ' + t.ausencias + ' de ausencia' : '') + '</small></div>' +
      '<div class="pu-pct" style="color:' + col(p.puntualidad) + '">' + (p.puntualidad == null ? '—' : Math.round(p.puntualidad) + '%') + '<small>a su hora</small></div></div>';
    h += '<div class="pu-cifras">' +
      [['🚫', 'Sin fichar', t.sinFichar, t.sinFichar ? 'err' : ''], ['⏰', 'Tarde', t.tarde + (t.tarde ? ' · ' + p.mediaTarde + ' min de media' : ''), t.tarde >= st.d.pu.config.umbralTarde ? 'err' : t.tarde ? 'av' : ''],
       ['🏃', 'Salió antes', t.antes, t.antes ? 'av' : ''], ['❓', 'Sin salida', t.sinSalida, t.sinSalida ? 'av' : ''], ['☕', 'Pausas largas', t.pausasLargas, t.pausasLargas ? 'av' : ''], ['🌙', 'Salió muy tarde', t.tardias, ''], ['✏️', 'Corregidos', t.corregidos, '']]
        .map(([i, tx, v, c]) => '<span class="' + c + '">' + i + ' ' + tx + ' <b>' + v + '</b></span>').join('') + '</div>';
    const malos = p.porDia.filter(x => x.tarde).sort((a, b) => b.tarde - a.tarde);
    if (malos.length) h += '<small class="pu-pat">Retrasos por día: ' + malos.map(x => x.dia + ' ' + x.tarde + '/' + x.dias).join(' · ') + '</small>';
    if (p.porTurno.length > 1) h += '<small class="pu-pat">Por turno: ' + p.porTurno.map(x => x.turno + ' → ' + x.tarde + ' tarde de ' + x.dias).join(' · ') + '</small>';
    if (ab) h += '<div class="pu-det">' + (p.detalle.length ? p.detalle.map(x => '<div><span>' + (TIPO[x.tipo] || ['•'])[0] + ' ' + esc(fecha(x.dia)) + '</span><small>' + esc(x.txt) + '</small></div>').join('') : '<small>Todo en orden: ningún retraso ni olvido.</small>') + '</div>';
    else if (p.detalle.length) h += '<button class="bt sec pu-ver" data-puab="' + p.id + '">Ver los ' + p.detalle.length + ' días</button>';
    return h + '</div>';
  }

  function pintar() {
    if (st.puCfg) return pintarCfg();
    const d = st.d.pu;
    if (!d || !d.ok) return '<div class="vacio"><b>⚠️</b>' + esc((d && d.error) || 'No se pudo cargar') + '</div>';
    const c = d.config;
    let h = rango((d.puedeConfig ? '<button class="bt sec" data-pucfg="1">⚙️</button>' : ''));
    h += '<div class="pu-crit">Cuenta como tarde a partir de <b>' + c.toleranciaEntrada + ' min</b> de su hora · salida antes de hora con más de <b>' + c.toleranciaSalida + ' min</b> · pausa larga más de <b>' + c.pausaMax + ' min</b>. Analizado hasta el ' + esc(fecha(d.hasta)) + ' (el día de hoy no cuenta hasta que termina).</div>';
    if (!d.personas.length) return h + '<div class="vacio"><b>🕘</b>No hay nadie con turno en estas fechas.<br>Los turnos se ponen en Jornada → Horarios.</div>';
    h += d.personas.slice().sort((a, b) => (a.puntualidad ?? 101) - (b.puntualidad ?? 101)).map(tarjeta).join('');
    // IA
    h += '<div class="asis-cab"><h3>🤖 Lectura de la IA</h3></div><div class="lista"><div class="vbloque">' +
      (c.ia.activo ? '<button class="bt pri" data-puia="1" style="width:100%">Analizar este periodo con IA</button><small style="color:var(--mut)">Busca patrones (días, turnos, olvidos) y propone qué hacer. Coste aproximado: ' + (c.ia.modelo === 'sonnet' ? '2 céntimos' : 'menos de 1 céntimo') + ' por análisis, dentro de los topes del Vigilante IA.</small>' : '<small>La IA está desactivada para la puntualidad (⚙️).</small>') +
      (st.puTexto ? '<div class="pu-ia">' + esc(st.puTexto).replace(/\n/g, '<br>') + '</div>' : '') + '</div></div>';
    const lect = (d.lecturas || []).filter(l => !st.puTexto || l.texto !== st.puTexto);
    if (lect.length) h += '<div class="lista">' + lect.map(l => '<div class="vbloque"><small>' + (l.automatico ? '📅 Informe automático' : '👤 ' + esc(l.autor || '')) + ' · ' + esc(fecha(l.desde)) + ' – ' + esc(fecha(l.hasta)) + '</small><details><summary>Ver</summary><div class="pu-ia">' + esc(l.texto).replace(/\n/g, '<br>') + '</div></details></div>').join('') + '</div>';
    return h;
  }

  function pintarCfg() {
    const r = st.d.pc;
    if (!r) return '<div class="vacio"><b>⚠️</b>No se pudo cargar la configuración</div>';
    const c = r.config;
    const n = (id, t, v, ayuda, min, max) => '<label>' + t + '<input type="number" id="' + id + '" min="' + min + '" max="' + max + '" value="' + v + '">' + (ayuda ? '<small>' + ayuda + '</small>' : '') + '</label>';
    return '<div class="ind-bts"><button class="bt sec" data-pucfg="0">← Volver</button></div><div class="pa-form pu-form">' +
      '<h3>Criterios</h3>' +
      n('puTe', 'Cortesía en la entrada (min)', c.toleranciaEntrada, 'Más tarde de esto cuenta como llegada tarde.', 0, 60) +
      n('puTs', 'Cortesía en la salida (min)', c.toleranciaSalida, 'Salir antes de su hora más de esto cuenta como salida antes de hora.', 0, 60) +
      n('puSt', 'Salida muy tarde (min)', c.salidaTardia, 'Salir más tarde de esto se señala (posibles horas extra sin avisar).', 5, 240) +
      n('puPm', 'Pausa máxima al día (min)', c.pausaMax, '', 0, 240) +
      n('puUt', 'Retrasos para destacar a alguien', c.umbralTarde, 'En el periodo que se mire.', 1, 31) +
      '<h3>Aviso de «no ha fichado»</h3><label class="pa-chk"><input type="checkbox" id="puAv"' + (c.avisoSinFichar ? ' checked' : '') + '> Avisar a oficina si alguien no ha fichado la entrada</label>' +
      n('puSf', 'Minutos después de su hora de entrada', c.sinFicharMin, 'No avisa si tiene una ausencia apuntada (vacaciones, baja…).', 5, 120) +
      '<h3>A quién se analiza</h3><small>Si no marcas a nadie, entran todos los que fichan jornada y tienen turno.</small>' +
      r.trabajadores.map(u => '<label class="pa-chk"><input type="checkbox" data-puu="' + u.id + '"' + (c.usuarios.includes(u.id) ? ' checked' : '') + '> ' + esc(u.nombre) + '</label>').join('') +
      '<h3>IA</h3><label class="pa-chk"><input type="checkbox" id="puIa"' + (c.ia.activo ? ' checked' : '') + '> Usar la IA para analizar</label>' +
      '<label>Modelo<select id="puMo"><option value="haiku"' + (c.ia.modelo === 'haiku' ? ' selected' : '') + '>Haiku (económico, menos de 1 céntimo)</option><option value="sonnet"' + (c.ia.modelo === 'sonnet' ? ' selected' : '') + '>Sonnet (mejor análisis, unos 2 céntimos)</option></select></label>' +
      '<label>Informe automático<select id="puIn"><option value="no"' + (c.ia.informe === 'no' ? ' selected' : '') + '>No</option><option value="semanal"' + (c.ia.informe === 'semanal' ? ' selected' : '') + '>Cada lunes (semana anterior)</option><option value="mensual"' + (c.ia.informe === 'mensual' ? ' selected' : '') + '>El día 1 (mes anterior)</option></select><small>Llega a Avisos hacia las 8:40.</small></label>' +
      '<label>Indicaciones para la IA (opcional)<textarea id="puNo" maxlength="500" placeholder="Ej.: los viernes salen a las 15:00; Alex tiene permiso para llegar 15 min tarde los martes">' + esc(c.ia.notas || '') + '</textarea></label>' +
      '<button class="bt pri" data-puguardar="1">Guardar</button></div>';
  }

  async function onClick(e) {
    const t = e.target.closest('[data-puab],[data-pucfg],[data-puia],[data-puguardar]'); if (!t) return false;
    if (t.dataset.puab) { st.abiertos['pu' + t.dataset.puab] = !st.abiertos['pu' + t.dataset.puab]; recargar(true); return true; }
    if (t.dataset.pucfg) { st.puCfg = t.dataset.pucfg === '1'; recargar(); return true; }
    if (t.dataset.puia) {
      t.disabled = true; t.textContent = 'Analizando… (unos segundos)';
      const r = await api('POST', '/api/jornada/puntualidad/ia', { desde: st.desde, hasta: st.hasta }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { toast(r.error || 'No se pudo'); t.disabled = false; t.textContent = 'Analizar este periodo con IA'; return true; }
      st.puTexto = r.texto; recargar(true); return true;
    }
    if (t.dataset.puguardar) {
      const v = id => el.querySelector('#' + id);
      const b = { toleranciaEntrada: v('puTe').value, toleranciaSalida: v('puTs').value, salidaTardia: v('puSt').value, pausaMax: v('puPm').value, umbralTarde: v('puUt').value,
        avisoSinFichar: v('puAv').checked, sinFicharMin: v('puSf').value, usuarios: [...el.querySelectorAll('[data-puu]')].filter(x => x.checked).map(x => Number(x.dataset.puu)),
        ia: { activo: v('puIa').checked, modelo: v('puMo').value, informe: v('puIn').value, notas: v('puNo').value } };
      const r = await api('POST', '/api/jornada/puntualidad/config', b);
      toast(r.ok ? 'Guardado' : r.error || 'No se pudo');
      if (r.ok) { st.puCfg = false; recargar(); }
      return true;
    }
    return false;
  }
  return { cargar, pintar, onClick };
}
