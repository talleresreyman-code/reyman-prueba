// Módulo Ajustes: usuarios (alta, rol, situaciones, PIN), permisos de cada rol e historial de cambios
const necesita2 = u => { const p = u.rol_permisos || []; return p.includes('*') || p.includes('admin.usuarios') || p.includes('admin.*') || p.includes('personal.gestionar') || p.includes('personal.*'); };
const ACCIONES = {
  entrar: d => 'Ha entrado en la app' + (d.tablet ? ' (📱 ' + d.tablet + ')' : ''),
  tablet_alta: d => '📱 Ha autorizado la tablet «' + (d.nombre || '') + '»',
  tablet_editar: d => '📱 Tablet «' + (d.nombre || '') + '»: cierre de sesión a los ' + (d.inactividad || '') + ' s',
  tablet_baja: d => '📱 Ha quitado la tablet «' + (d.nombre || '') + '»',
  pin_fallido: () => 'PIN incorrecto',
  pin_bloqueado: () => 'Bloqueado 15 min por 5 PIN incorrectos',
  crear_pin: () => 'Ha creado su PIN',
  crear_usuario: d => 'Ha creado el usuario ' + (d.nombre || d.usuario || ''),
  editar_usuario: d => 'Ha editado el usuario ' + (d.nombre || ''),
  reiniciar_pin: d => 'Ha reiniciado el PIN de ' + (d.nombre || ''),
  mfa_activado: d => 'Ha activado la verificación en dos pasos (' + (d.metodo === 'correo' ? 'correo' : 'app') + ')',
  mfa_ok: d => 'Verificación en dos pasos correcta' + (d.como === 'recuperacion' ? ' con código de recuperación' : d.como === 'correo' ? ' por correo' : ''),
  mfa_fallido: () => 'Código de verificación incorrecto',
  mfa_bloqueado: () => 'Bloqueado 15 min por 5 códigos de verificación incorrectos',
  mfa_reiniciado: d => 'Ha reiniciado la verificación en dos pasos de ' + (d.nombre || d.usuario || ''),
  mfa_recuperacion: () => 'Ha generado códigos de recuperación nuevos',
  mfa_olvidar_dispositivos: () => 'Ha quitado sus dispositivos de confianza',
  limpiar_prueba: d => '🧪 Ha limpiado las pruebas de ' + (d.nombre || '') + ' (' + (d.fichajes || 0) + ' fichajes, ' + (d.notas || 0) + ' notas, ' + (d.fotos || 0) + ' fotos)',
  editar_rol: d => 'Ha cambiado los permisos del rol ' + (d.rol || ''),
  aviso_hecho: d => 'Aviso hecho: ' + (d.titulo || ''),
  aviso_reabierto: d => 'Aviso reabierto: ' + (d.titulo || ''),
  accion_aviso: d => 'Botón «' + (d.boton || d.d || '') + '» en: ' + (d.titulo || ''),
  ia_total: d => d.activo ? '🤖 IA total activada' : '⏸ IA total desactivada',
  contacto_alta: d => 'Alta contacto especial: ' + (d.nombre || '') + ' (' + (d.telefono || '') + ')',
  contacto_baja: d => 'Baja contacto especial: ' + (d.telefono || ''),
  fichaje_manual: d => 'Tramo añadido a ' + (d.quien || '') + ' · ' + (d.mat || '') + ' · ' + h2(d.inicio) + '–' + h2(d.fin) + ' · ' + (d.nota || ''),
  fichaje_corregido: d => 'Tramo de ' + (d.quien || '') + ' · ' + (d.mat || '') + ': ' + h2((d.antes || {}).inicio) + '–' + h2((d.antes || {}).fin) + ' → ' + h2((d.despues || {}).inicio) + '–' + h2((d.despues || {}).fin) + ' · ' + (d.nota || ''),
  app_actualizar: d => 'Ha pedido actualizar la app (desde ' + (d.de || '') + ')',
  app_forzar_recarga: () => 'Ha forzado la recarga de la app en todos los dispositivos',
  acuerdo_firmado: d => 'Ha firmado el acuerdo de uso (' + (d.dispositivo === 'propio' ? 'móvil personal' : 'dispositivo de la empresa') + ')',
  acuerdo_reenviado: d => 'Ha reenviado el acuerdo de uso de ' + (d.quien || ''),
  vigilante_config: d => '🛡️ Vigilante IA ' + (d.activo ? 'configurado' : 'apagado'),
  vigilante_reactivar: d => '🛡️ Vigilante: vuelve a avisar de ' + (d.clave || ''),
  vigilante_probar: d => '🛡️ Vigilante: tarea de IA lanzada a mano (' + (d.tarea || '') + ')',
  indicadores_config: () => '📊 Ha cambiado los ajustes de los indicadores',
  indicadores_mes: d => '📊 Datos del mes ' + (d.mes || '') + ' (coste de personal / presencia)',
  indicadores_ausencia: d => '📊 Ausencia de ' + (d.quien || '') + ' ' + (d.desde || '') + '→' + (d.hasta || '') + ' (' + (d.tipo || '') + ')',
  indicadores_ausencia_borrada: d => '📊 Ausencia quitada (' + (d.desde || '') + '→' + (d.hasta || '') + ')',
  indicadores_informe: d => '📊 Informe de indicadores ' + (d.mes || '') + ' enviado a ' + (d.para || ''),
  indicadores_exportar: d => '📊 Exportación de indicadores (' + (d.que || '') + ') ' + (d.desde || '') + '→' + (d.hasta || ''),
  ot_nota: d => '📝 Nota en ' + (d.mat || 'OT ' + (d.ot || '')) + ': ' + (d.texto || ''),
  ot_terminado: d => '✅ Coche terminado ' + (d.mat || 'OT ' + (d.ot || '')) + (d.nota ? ': ' + d.nota : ''),
  fichaje_anulado: d => 'Tramo anulado de ' + (d.quien || '') + ' · ' + (d.mat || '') + ' · ' + h2(d.inicio) + '–' + h2(d.fin) + ' · ' + (d.nota || '')
};
const wa = m => 'https://wa.me/' + (String(m).startsWith('+') ? String(m).slice(1) : '34' + m);
function h2(iso) { if (!iso) return 'en marcha'; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
const ICONO = { mfa_activado: '🔐', mfa_ok: '🔐', mfa_fallido: '⚠️', mfa_bloqueado: '⛔', mfa_reiniciado: '🔐', mfa_recuperacion: '🗝️', mfa_olvidar_dispositivos: '🔐', fichaje_manual: '⏱️', fichaje_corregido: '⏱️', fichaje_anulado: '⏱️', crear_pin: '🔑', crear_usuario: '👤', editar_usuario: '👤', reiniciar_pin: '🔑', editar_rol: '🛡️', entrar: '🔑', pin_fallido: '⚠️', pin_bloqueado: '⛔', ia_total: '💬', contacto_alta: '💬', contacto_baja: '💬', aviso_hecho: '✅', aviso_reabierto: '↩️', accion_aviso: '👆' };
export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const verUsuarios = ctx.puede('admin.usuarios'), verHist = ctx.puede('admin.historial'), verVersion = ctx.puede('admin.actualizar'), verVig = ctx.puede('admin.vigilante');
    const st = { acuerdos: {}, d: null, vista: verUsuarios ? 'usuarios' : verHist ? 'historial' : verVersion ? 'version' : 'vigilante', vig: null, ver: null, vtimer: null, editando: null, rolSel: null, hist: null, quien: '', entradas: false };
    const SIT = (ctx.taller.taller || {}).situaciones || {};

    async function cargar() {
      if (st.vista === 'historial') return cargarHistorial();
      if (st.vista === 'version') return cargarVersion();
      if (st.vista === 'vigilante') return cargarVig();
      if (st.vista === 'tablets') return cargarTablets();
      const r = await api('GET', '/api/admin/usuarios');
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      const ac = await api('GET', '/api/admin/acuerdos').catch(() => null);
      st.acuerdos = ac && ac.ok ? Object.fromEntries(ac.acuerdos.map(a => [a.user_id, a])) : {};
      st.d = r; if (!st.rolSel && r.roles.length) st.rolSel = r.roles[0].id; pintar();
    }

    function formUsuario(u) {
      const nuevo = !u; u = u || { nombre: '', usuario: '', role_id: (st.d.roles.find(r => r.clave === 'mecanico') || st.d.roles[0]).id, config: {}, activo: true };
      const sits = (u.config && u.config.situaciones) || [];
      return '<div class="lista"><div class="form" id="fUsu">' +
        '<label>Nombre<input name="nombre" value="' + esc(u.nombre) + '" placeholder="Bryhan"></label>' +
        (nuevo ? '<label>Usuario (sin espacios)<input name="usuario" placeholder="bryhan" autocapitalize="off"></label>' : '') +
        '<label>Correo (para la copia del acuerdo y los informes)<input name="email" type="email" value="' + esc((u.config || {}).email || '') + '" placeholder="nombre@correo.com"></label>' +
        '<label>Móvil (para avisarle por WhatsApp)<input name="movil" type="tel" inputmode="tel" value="' + esc((u.config || {}).movil || '') + '" placeholder="600123456"></label>' +
        '<label>Rol<select name="role_id">' + st.d.roles.map(r => '<option value="' + r.id + '"' + (r.id === u.role_id ? ' selected' : '') + '>' + esc(r.nombre) + '</option>').join('') + '</select></label>' +
        '<div class="flbl">Situaciones de GemiCar que son "suyas" (para Mis coches). Marca todas las que quieras:<div class="u-sits">' +
        Object.entries(SIT).map(([k, v]) => '<label class="' + (sits.includes(k) ? 'on' : '') + '"><input type="checkbox" name="sit" value="' + esc(k) + '"' + (sits.includes(k) ? ' checked' : '') + '> ' + esc(v[0]) + '</label>').join('') + '</div></div>' +
        '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="solo_horario" style="width:auto"' + ((u.config || {}).solo_horario ? ' checked' : '') + '> Notificaciones solo en horario laboral (desconexión digital)</label>' +
        '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="prueba" style="width:auto"' + ((u.config || {}).prueba ? ' checked' : '') + '> 🧪 Usuario de prueba: no firma el acuerdo, no avisa a nadie, no recibe ni envía notificaciones ni correos y no cuenta en los indicadores</label>' +
        (!nuevo ? '<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="activo" style="width:auto"' + (u.activo ? ' checked' : '') + '> Usuario activo</label>' : '') +
        (!nuevo && st.acuerdos[u.id] ? '<div class="fnota">📝 Acuerdo de uso firmado el ' + new Date(st.acuerdos[u.id].cuando).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' · ' + (st.acuerdos[u.id].dispositivo === 'propio' ? 'móvil personal' : 'dispositivo de la empresa') + (st.acuerdos[u.id].enviado_a ? ' · enviado a ' + esc(st.acuerdos[u.id].enviado_a) : ' · sin enviar por correo') + (st.acuerdos[u.id].vigente ? '' : ' · <b>versión antigua: lo firmará de nuevo al entrar</b>') +
          '<div style="margin-top:6px;display:flex;gap:6px"><a class="bt sec" href="/api/admin/acuerdos/' + st.acuerdos[u.id].id + '/pdf">⬇ PDF</a><button class="bt sec" data-reenviaracu="' + st.acuerdos[u.id].id + '">📧 Reenviar</button></div></div>' : '') +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="bt pri" data-guardar="' + (nuevo ? 'nuevo' : u.id) + '">' + (nuevo ? 'Crear usuario' : 'Guardar') + '</button>' +
        (!nuevo && u.tiene_pin ? '<button class="bt sec" data-reiniciar="' + u.id + '">Reiniciar PIN</button>' : '') +
        '<button class="bt sec" data-cancelar="1">Cancelar</button></div></div></div>';
    }

    async function cargarHistorial() {
      const r = await api('GET', '/api/admin/historial');
      if (!r.ok) { el.innerHTML = cabecera() + '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      st.hist = r.historial; pintar();
    }

    function cabecera() {
      const b = (v, t) => '<button data-vista="' + v + '" class="' + (st.vista === v ? 'on' : '') + '">' + t + '</button>';
      return '<div class="seg">' + (verUsuarios ? b('usuarios', 'Usuarios') + b('roles', 'Permisos') + b('tablets', '📱 Tablets') : '') + (verHist ? b('historial', 'Historial') : '') + (verVersion ? b('version', 'Versión') : '') + (verVig ? b('vigilante', '🛡️ Vigilante') : '') + '</div>';
    }

    // ----- Tablets del taller (modo tablet) -----
    async function cargarTablets() {
      const r = await api('GET', '/api/admin/tablets');
      if (!r.ok) { el.innerHTML = cabecera() + '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      st.tabs = r; pintar();
    }
    function pintarTablets() {
      const r = st.tabs, fd = iso => iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca';
      let h = '<div class="fnota">En la tablet del taller cada mecánico entra con su nombre y su PIN, no recibe notificaciones personales y la sesión se cierra sola al dejar de tocarla. Administración y oficina no pueden entrar desde la tablet.</div>';
      if (st.tabNueva) {
        const n = st.tabNueva;
        h += '<div class="lista"><div class="form"><b>Abre este enlace en la tablet (una sola vez)</b>' +
          '<div class="tqr"><div class="qr">' + n.qr + '</div><div class="enl">Escanéalo con la cámara de la tablet, o envíatelo y ábrelo en Chrome.<br><br>' + esc(n.enlace) + '<br><br><b style="color:var(--rojo)">Solo se muestra ahora.</b> Si lo pierdes, quita la tablet y autorízala de nuevo.</div></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="bt sec" data-tabcopiar="1">📋 Copiar enlace</button><a class="bt sec" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(n.enlace) + '">💬 Enviar por WhatsApp</a><button class="bt pri" data-tabhecho="1">Hecho</button></div></div></div>';
      } else h += '<div style="display:flex;justify-content:flex-end;margin:8px 0"><button class="bt pri" data-tabnueva="1">+ Autorizar una tablet</button></div>';
      h += '<div class="lista">' + (r.tablets.length ? r.tablets.map(t => '<div class="fila" style="' + (t.activo ? '' : 'opacity:.5') + '"><div class="n"><b>📱 ' + esc(t.nombre) + '</b><small>Autorizada el ' + new Date(t.created_at).toLocaleDateString('es-ES') + ' · último uso: ' + fd(t.ultimo_uso) + '</small></div>' +
        (t.activo ? '<label style="display:flex;gap:6px;align-items:center;font-size:13px">Cerrar sesión a los<select data-tabina="' + t.id + '">' + r.opciones.map(o => '<option value="' + o + '"' + (o === t.inactividad ? ' selected' : '') + '>' + (o < 120 ? o + ' s' : (o / 60) + ' min') + '</option>').join('') + '</select></label><button class="bt sec" data-tabbaja="' + t.id + '">Quitar</button>' : '<span class="etq">Quitada</span>') + '</div>').join('')
        : '<div class="vacio" style="padding:20px">Ninguna tablet autorizada todavía.</div>') + '</div>';
      return h;
    }

    function pintarHistorial() {
      const todos = st.hist || [];
      const personas = [...new Set(todos.map(x => x.quien))].sort();
      const l = todos.filter(x => (!st.quien || x.quien === st.quien) && (st.entradas || x.accion !== 'entrar'));
      let h = '<div class="chips"><button class="chip' + (!st.quien ? ' on' : '') + '" data-quien="">Todos</button>' +
        personas.map(p => '<button class="chip' + (st.quien === p ? ' on' : '') + '" data-quien="' + esc(p) + '">' + esc(p) + '</button>').join('') +
        '<button class="chip' + (st.entradas ? ' on' : '') + '" data-entradas="1">🔑 Entradas</button></div>';
      if (!l.length) return h + '<div class="lista"><div class="vacio" style="padding:20px">No hay cambios registrados con este filtro.</div></div>';
      let dia = '', filas = '';
      for (const x of l) {
        const d = new Date(x.cuando);
        const dd0 = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }), dd = dd0.charAt(0).toUpperCase() + dd0.slice(1);
        if (dd !== dia) { if (filas) filas += '</div>'; filas += '<div class="asis-cab"><h3>' + esc(dd) + '</h3></div><div class="lista hist">'; dia = dd; }
        const texto = (ACCIONES[x.accion] || (() => x.accion))(x.detalle || {});
        filas += '<div class="fila"><span class="hora">' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) + '</span><span>' + (ICONO[x.accion] || '•') + '</span><div class="n"><b>' + esc(x.quien) + '</b><small>' + esc(texto) + '</small></div></div>';
      }
      return h + filas + '</div>';
    }

    // ----- Versión de la app -----
    const fh = iso => iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
    async function cargarVersion() {
      const r = await api('GET', '/api/admin/version');
      if (!r.ok) { el.innerHTML = cabecera() + '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      st.ver = r; pintar();
      clearTimeout(st.vtimer);
      // mientras se actualiza, se refresca sola (el servidor se reinicia por el camino)
      if (st.vista === 'version' && (r.pedido || (r.ultima && r.ultima.estado === 'actualizando'))) st.vtimer = setTimeout(() => cargarVersion().catch(() => { st.vtimer = setTimeout(cargarVersion, 5000); }), 5000);
    }
    function pintarVersion() {
      const v = st.ver, i = v.instalada, d = v.disponible;
      const enCurso = v.pedido || (v.ultima && v.ultima.estado === 'actualizando');
      let h = '<div class="lista"><div class="vbloque"><small>VERSIÓN INSTALADA EN EL SERVIDOR</small><b>' + esc(i.commit) + '</b><span>' + esc(i.mensaje || '') + '</span><small>Publicada ' + fh(i.fecha) + (i.instalada ? ' · instalada ' + fh(i.instalada) : '') + ' · en marcha desde ' + fh(i.arranque) + '</small></div></div>';
      if (!v.actualizador.activo) {
        h += '<div class="fnota err">El actualizador del servidor no está activo. Entra una vez en el servidor y ejecuta <b>/opt/reyman-prueba/deploy/actualizar.sh</b>: a partir de ahí ya se podrá actualizar desde aquí.</div>';
      } else if (v.errorComprobar) {
        h += '<div class="fnota err">No se ha podido consultar GitHub: ' + esc(v.errorComprobar) + '</div>';
      } else if (d) {
        h += '<div class="lista"><div class="vbloque"><small>ÚLTIMA DISPONIBLE EN GITHUB · comprobado ' + fh(d.comprobado) + '</small><b>' + esc(d.commit) + (v.alDia ? ' <span class="etq ok">Al día</span>' : ' <span class="etq err">Hay versión nueva</span>') + '</b><span>' + esc(d.mensaje || '') + '</span><small>Publicada ' + fh(d.fecha) + '</small>' +
          (!v.alDia && d.cambios && d.cambios.length ? '<div style="margin-top:8px"><small>CAMBIOS PENDIENTES (' + d.cambios.length + ')</small>' + d.cambios.map(c => '<div style="font-size:13px;padding:4px 0;border-bottom:1px dashed var(--line)"><b style="font-size:13px">' + esc(c.commit) + '</b> · ' + esc(c.mensaje) + '</div>').join('') + '</div>' : '') + '</div></div>';
      }
      h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">' +
        (enCurso ? '<button class="bt pri" disabled>⏳ Actualizando el servidor…</button>' : '<button class="bt pri" data-actualizar="1"' + (v.actualizador.activo ? '' : ' disabled') + '>⬆ Actualizar el servidor' + (v.alDia ? ' (reinstalar)' : '') + '</button>') +
        '<button class="bt sec" data-comprobar="1"' + (v.actualizador.activo ? '' : ' disabled') + '>🔍 Comprobar ahora</button></div>';
      h += '<div class="asis-cab"><h3>Móviles y ordenadores del equipo</h3></div><div class="lista"><div class="vbloque"><span>Cada dispositivo mira cada minuto si el servidor tiene una versión nueva y muestra el aviso «Hay una versión nueva · Actualizar». Si quieres que todos se recarguen ya, sin esperar a que lo pulsen:</span>' +
        '<div><button class="bt pri" data-forzar="1" style="margin-top:6px">🔄 Forzar recarga en todos</button></div>' + (v.forzar ? '<small>Última recarga forzada: ' + fh(v.forzar) + '</small>' : '') + '</div></div>';
      if (v.ultima) {
        const u = v.ultima;
        h += '<div class="asis-cab"><h3>Última actualización</h3></div><div class="lista"><div class="vbloque"><b>' + (u.estado === 'ok' ? '✅ Correcta' : u.estado === 'error' ? '⛔ Con error' : '⏳ En curso') + '</b><small>' + esc(u.quien || '') + ' · ' + fh(u.inicio) + (u.fin ? ' → ' + fh(u.fin) : '') + (u.de ? ' · ' + esc(u.de) + (u.a ? ' → ' + esc(u.a) : '') : '') + '</small>' +
          (u.log ? '<div class="vlog">' + esc(u.log) + '</div>' : '') + '</div></div>';
      }
      return h;
    }


    // ----- Vigilante IA -----
    async function cargarVig() {
      const r = await api('GET', '/api/vigilante');
      if (!r.ok) { el.innerHTML = cabecera() + '<div class="vacio"><b>⚠️</b>' + esc(r.error) + '</div>'; return; }
      st.vig = r; pintar();
    }
    const usd = n => (Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
    function pintarVig() {
      const v = st.vig, c = v.config, g = v.gasto;
      const sw = (attr, on, dis) => '<label class="sw"><input type="checkbox" ' + attr + (on ? ' checked' : '') + (dis ? ' disabled' : '') + '><span></span></label>';
      const pct = c.limiteMes ? Math.min(100, Math.round(g.mes / c.limiteMes * 100)) : 0;
      let h = '<div class="lista"><div class="fila vig-top"><div class="n"><b>Vigilante IA</b><small>' + (c.activo ? 'Vigilando' : 'Apagado') + (v.ultimaRevision ? ' · última revisión ' + fh(v.ultimaRevision) : '') + '</small></div>' + sw('data-vigtodo="1"', c.activo) + '</div></div>';
      h += '<div class="seg-bot"><button class="bt sec" data-vigtodos="1">✅ Activar todo</button><button class="bt sec" data-vigtodos="0">⏸ Apagar todo</button><button class="bt sec" data-vigrevisar="1">🔍 Revisar ahora</button></div>';
      h += '<div class="asis-cab"><h3>Sectores</h3></div><div class="lista">' + Object.entries(v.sectores).map(([k, s]) => {
        const cs = c.sectores[k] || {}, n = v.porSector[k] || 0;
        return '<div class="fila vig-sec' + (c.activo ? '' : ' apagado') + '"><div class="n"><b>' + esc(s.t) + (n ? ' <span class="etq aviso">' + n + ' abierto' + (n > 1 ? 's' : '') + '</span>' : '') + '</b><small>' + esc(s.d) + '</small>' +
          (s.ia ? '<div class="vig-mod"><select data-vigmodelo="' + k + '">' + Object.entries(v.modelos).map(([mk, m]) => '<option value="' + mk + '"' + (cs.modelo === mk ? ' selected' : '') + '>' + esc(m.t) + '</option>').join('') + '</select>' +
            '<button class="bt sec" data-vigprobar="' + k + '">Probar ahora</button></div>' : '<small class="vig-gratis">Sin IA · sin coste</small>') +
          '</div>' + sw('data-vigsec="' + k + '"', cs.activo) + '</div>';
      }).join('') + '</div>';
      h += '<div class="asis-cab"><h3>Gasto en IA</h3></div><div class="lista"><div class="vbloque"><small>ESTE MES</small><b>' + usd(g.mes) + ' de ' + usd(c.limiteMes) + '</b>' +
        '<div class="vig-barra"><i style="width:' + pct + '%;background:' + (pct >= 90 ? 'var(--rojo)' : pct >= 60 ? 'var(--ambar)' : 'var(--verde)') + '"></i></div>' +
        '<small>Hoy: ' + g.hoy + ' de ' + c.limiteDia + ' llamadas' + (g.porTarea.length ? ' · ' + g.porTarea.map(t => esc(t.tarea) + ' (' + esc(t.modelo) + '): ' + t.llamadas + ' · ' + usd(t.coste)).join(' · ') : '') + '</small>' +
        '<div class="vig-lim"><label>Tope al mes ($)<input type="number" min="0" max="50" step="0.5" data-viglim="limiteMes" value="' + c.limiteMes + '"></label><label>Llamadas al día<input type="number" min="0" max="200" step="1" data-viglim="limiteDia" value="' + c.limiteDia + '"></label></div>' +
        '<small>Al llegar a un tope, la IA se para y te llega un aviso; las reglas siguen vigilando.</small></div></div>';
      const U = c.umbrales;
      h += '<details class="sec"><summary>Umbrales de las reglas</summary><div class="lista"><div class="vig-lim" style="padding:12px">' +
        [['recambioDias', 'Días esperando recambio'], ['paradoDias', 'Días parado'], ['presupuestoDias', 'Días sin hacer presupuesto'], ['avisarDias', 'Días acabado sin avisar'], ['entregarDias', 'Días acabado sin recoger'], ['exceso', 'Exceso sobre tiempo previsto (1,5 = +50 %)']]
          .map(([k, t]) => '<label>' + t + '<input type="number" step="0.5" data-vigumb="' + k + '" value="' + U[k] + '"></label>').join('') + '</div></div></details>';
      h += '<div class="asis-cab"><h3>Lo que has pedido no avisar</h3></div><div class="lista">' + (v.silencios.length ? v.silencios.map(x =>
        '<div class="fila"><span>' + (x.tipo === 'regla' ? '⛔' : '🔕') + '</span><div class="n"><b>' + esc(x.titulo || x.clave) + '</b><small>' + (x.tipo === 'regla' ? 'Todo este tipo de avisos' : 'Solo este caso') + ' · ' + esc(x.quien || '') + ' · ' + fh(x.created_at) + '</small></div><button class="bt sec" data-vigreact="' + esc(x.clave) + '">Volver a avisar</button></div>').join('')
        : '<div class="vacio" style="padding:16px">Nada silenciado. En cada aviso del vigilante tienes «🔕 Esto no» y «⛔ Este tipo no».</div>') + '</div>';
      if (v.abiertos.length) h += '<div class="asis-cab"><h3>Abierto ahora</h3></div><div class="lista hist">' + v.abiertos.map(a =>
        '<div class="fila"><span>🛡️</span><div class="n"><b>' + esc(a.titulo) + '</b><small>' + esc(v.reglas[a.regla] || a.regla) + ' · desde ' + fh(a.primera) + (a.util ? ' · 👍' : '') + '</small></div></div>').join('') + '</div>';
      return h;
    }
    async function guardarVig(cambio, msg) {
      const r = await api('PUT', '/api/vigilante', cambio);
      if (!r.ok) return toast(r.error || 'No se pudo guardar');
      toast(msg || 'Guardado'); return cargarVig();
    }

    function pintar() {
      const d = st.d;
      let h = cabecera();
      if (st.vista === 'version') { el.innerHTML = h + pintarVersion(); return; }
      if (st.vista === 'vigilante') { el.innerHTML = h + pintarVig(); return; }
      if (st.vista === 'historial') { el.innerHTML = h + pintarHistorial(); return; }
      if (st.vista === 'tablets') { el.innerHTML = h + pintarTablets(); return; }
      if (st.vista === 'usuarios') {
        if (st.editando) h += formUsuario(st.editando === 'nuevo' ? null : d.usuarios.find(u => u.id === st.editando));
        else {
          h += '<div style="display:flex;justify-content:flex-end;margin-bottom:8px"><button class="bt pri" data-nuevo="1">+ Nuevo usuario</button></div><div class="lista">' + d.usuarios.map(u =>
            '<div class="fila u-fila" style="' + (u.activo ? '' : 'opacity:.5') + '"><div class="n"><b>' + esc(u.nombre) + ((u.config || {}).prueba ? ' 🧪' : '') + '</b><small>' + esc(u.usuario) + ' · ' + esc(u.rol) + ((u.config || {}).movil ? ' · 📱 ' + esc(u.config.movil) : '') +
            ((u.config || {}).situaciones && u.config.situaciones.length ? ' · ' + u.config.situaciones.map(s => esc((SIT[s] || [s])[0])).join(', ') : '') + '</small></div>' +
            (u.rol !== 'Administración' && !(u.config || {}).prueba ? (st.acuerdos[u.id] && st.acuerdos[u.id].vigente ? '<span class="etq ok">Acuerdo ✓</span>' : '<span class="etq err">Sin firmar</span>') : '') + '<span class="etq">' + (u.activo ? (u.tiene_pin ? 'Con PIN' : 'Sin PIN') : 'Inactivo') + '</span>' +
            ((u.config || {}).movil ? '<a class="bt sec" href="' + wa(u.config.movil) + '" target="_blank" rel="noopener" title="WhatsApp">💬</a>' : '') +
            (necesita2(u) ? (u.mfa ? '<span class="etq ok">🔐 2 pasos</span>' : '<span class="etq err">🔐 Sin activar</span>') : '') +
            (u.tiene_pin && u.id !== ctx.yo.id ? '<button class="bt sec" data-reiniciar="' + u.id + '" title="Reiniciar PIN">🔑</button>' : '') +
            (u.mfa && u.id !== ctx.yo.id ? '<button class="bt sec" data-reiniciar2="' + u.id + '" title="Reiniciar verificación en dos pasos">🔐</button>' : '') +
            ((u.config || {}).prueba ? '<button class="bt sec" data-limpiar="' + u.id + '" title="Borrar lo que ha hecho">🧹 Limpiar</button>' : '') +
            '<button class="bt sec" data-editar="' + u.id + '">Editar</button></div>').join('') + '</div>';
        }
      } else {
        h += '<div class="chips">' + d.roles.map(r => '<button class="chip' + (st.rolSel === r.id ? ' on' : '') + '" data-rol="' + r.id + '">' + esc(r.nombre) + '</button>').join('') + '</div>';
        const r = d.roles.find(x => x.id === st.rolSel);
        if (r) {
          const todo = r.permisos.includes('*');
          const tiene = p => todo || r.permisos.includes(p) || r.permisos.includes(p.split('.')[0] + '.*');
          h += '<div class="lista">' + (todo ? '<div class="permiso">Este rol tiene todos los permisos.</div>' : '') +
            Object.entries(d.permisos).map(([p, t]) => '<label class="permiso"><input type="checkbox" data-perm="' + p + '"' + (tiene(p) ? ' checked' : '') + (todo ? ' disabled' : '') + '><span><b>' + esc(t) + '</b><br><small style="color:var(--mut)">' + p + '</small></span></label>').join('') + '</div>' +
            (!todo ? '<div style="margin-top:10px"><button class="bt pri" data-guardarrol="' + r.id + '">Guardar permisos</button></div>' : '');
        }
      }
      el.innerHTML = h;
    }

    async function guardarUsuario(id) {
      const f = el.querySelector('#fUsu');
      const val = n => f.querySelector('[name="' + n + '"]');
      const body = { nombre: val('nombre').value.trim(), role_id: Number(val('role_id').value),
        config: { situaciones: Array.from(f.querySelectorAll('[name="sit"]:checked')).map(o => o.value), solo_horario: val('solo_horario').checked, prueba: val('prueba').checked, email: val('email').value.trim(), movil: val('movil').value.trim() } };
      if (id === 'nuevo') body.usuario = val('usuario').value.trim();
      else body.activo = val('activo').checked;
      const r = id === 'nuevo' ? await api('POST', '/api/admin/usuarios', body) : await api('PATCH', '/api/admin/usuarios/' + id, body);
      if (!r.ok) return toast(r.error || 'No se pudo guardar');
      toast(id === 'nuevo' ? 'Usuario creado. Elegirá su PIN al entrar.' : 'Guardado');
      st.editando = null; cargar();
    }

    const onClick = async e => {
      let t;
      if ((t = e.target.closest('[data-vista]'))) { st.vista = t.dataset.vista; st.editando = null; st.tabNueva = null; clearTimeout(st.vtimer); return (st.vista === 'historial' || st.vista === 'version' || st.vista === 'vigilante' || st.vista === 'tablets' || !st.d) ? cargar() : pintar(); }
      if ((t = e.target.closest('[data-tabnueva]'))) {
        const nombre = prompt('Nombre de la tablet', 'Tablet del taller'); if (!nombre) return;
        const r = await api('POST', '/api/admin/tablets', { nombre }); if (!r.ok) return toast(r.error);
        st.tabNueva = r; return cargarTablets();
      }
      if ((t = e.target.closest('[data-tabcopiar]'))) { try { await navigator.clipboard.writeText(st.tabNueva.enlace); toast('Enlace copiado'); } catch (x) { prompt('Copia el enlace', st.tabNueva.enlace); } return; }
      if ((t = e.target.closest('[data-tabhecho]'))) { st.tabNueva = null; return pintar(); }
      if ((t = e.target.closest('[data-tabbaja]'))) {
        if (!confirm('¿Quitar esta tablet? Se cerrará la sesión que tenga abierta y no se podrá entrar desde ella.')) return;
        const r = await api('POST', '/api/admin/tablets/' + t.dataset.tabbaja + '/baja'); toast(r.ok ? 'Tablet quitada' : r.error); return cargarTablets();
      }
      if ((t = e.target.closest('[data-actualizar]'))) {
        if (!confirm('¿Actualizar el servidor a la última versión? La app estará parada 1 o 2 minutos mientras se reinicia.')) return;
        const r = await api('POST', '/api/admin/actualizar'); toast(r.ok ? 'Pedido. El servidor empezará en menos de 1 minuto.' : r.error); return cargarVersion();
      }
      if ((t = e.target.closest('[data-comprobar]'))) { const r = await api('POST', '/api/admin/comprobar'); toast(r.ok ? 'Comprobando en GitHub… (menos de 1 minuto)' : r.error); setTimeout(cargarVersion, 65000); return; }
      if ((t = e.target.closest('[data-forzar]'))) {
        if (!confirm('¿Recargar la app en todos los móviles y ordenadores? Lo harán en menos de 1 minuto.')) return;
        const r = await api('POST', '/api/admin/forzar-recarga'); toast(r.ok ? 'Hecho. Todos recargarán en menos de 1 minuto.' : r.error); return cargarVersion();
      }
      if ((t = e.target.closest('[data-vigtodos]'))) {
        const on = t.dataset.vigtodos === '1';
        return guardarVig({ activo: on, sectores: Object.fromEntries(Object.keys(st.vig.sectores).map(k => [k, { activo: on }])) }, on ? 'Vigilante activado en todos los sectores' : 'Vigilante apagado');
      }
      if ((t = e.target.closest('[data-vigrevisar]'))) { const r = await api('POST', '/api/vigilante/revisar'); toast(r.ok ? 'Revisado: ' + r.nuevos + ' aviso' + (r.nuevos === 1 ? '' : 's') + ' nuevo' + (r.nuevos === 1 ? '' : 's') : r.error); return cargarVig(); }
      if ((t = e.target.closest('[data-vigprobar]'))) {
        if (!confirm('¿Lanzar ahora esta tarea con IA? Cuenta para el gasto (céntimos).')) return;
        t.disabled = true; const r = await api('POST', '/api/vigilante/probar/' + t.dataset.vigprobar);
        toast(r.ok ? 'Hecho (' + usd(r.coste) + '). Lo tienes en Avisos.' : r.error); return cargarVig();
      }
      if ((t = e.target.closest('[data-vigreact]'))) { const r = await api('DELETE', '/api/vigilante/silencios/' + encodeURIComponent(t.dataset.vigreact)); toast(r.ok ? 'Volverá a avisar' : r.error); return cargarVig(); }
      if ((t = e.target.closest('[data-quien]'))) { st.quien = t.dataset.quien; return pintar(); }
      if ((t = e.target.closest('[data-entradas]'))) { st.entradas = !st.entradas; return pintar(); }
      if ((t = e.target.closest('[data-nuevo]'))) { st.editando = 'nuevo'; return pintar(); }
      if ((t = e.target.closest('[data-editar]'))) { st.editando = Number(t.dataset.editar); return pintar(); }
      if ((t = e.target.closest('[data-cancelar]'))) { st.editando = null; return pintar(); }
      if ((t = e.target.closest('[data-guardar]'))) return guardarUsuario(t.dataset.guardar === 'nuevo' ? 'nuevo' : Number(t.dataset.guardar));
      if ((t = e.target.closest('[data-reiniciar]'))) {
        const uu = st.d.usuarios.find(x => String(x.id) === String(t.dataset.reiniciar));
        if (!confirm('¿Reiniciar el PIN de ' + (uu ? uu.nombre : 'este usuario') + '? La próxima vez que entre elegirá uno nuevo.')) return;
        const r = await api('POST', '/api/admin/usuarios/' + t.dataset.reiniciar + '/reiniciar-pin');
        toast(r.ok ? 'PIN reiniciado' : r.error); st.editando = null; return cargar();
      }
      if ((t = e.target.closest('[data-reiniciar2]'))) {
        const uu = st.d.usuarios.find(x => String(x.id) === String(t.dataset.reiniciar2));
        if (!confirm('¿Reiniciar la verificación en dos pasos de ' + (uu ? uu.nombre : 'este usuario') + '? (Por ejemplo, si ha perdido el móvil.) Se cerrarán sus sesiones y la configurará de nuevo al entrar.')) return;
        const r = await api('POST', '/api/admin/usuarios/' + t.dataset.reiniciar2 + '/reiniciar-2fa');
        toast(r.ok ? 'Verificación reiniciada' : r.error); return cargar();
      }
      if ((t = e.target.closest('[data-limpiar]'))) {
        const uu = st.d.usuarios.find(x => String(x.id) === String(t.dataset.limpiar));
        if (!confirm('¿Borrar todo lo que ha hecho ' + (uu ? uu.nombre : 'el usuario de prueba') + '? Se anulan sus fichajes y se borran sus notas y fotos. No se puede deshacer.')) return;
        const r = await api('POST', '/api/admin/usuarios/' + t.dataset.limpiar + '/limpiar-prueba');
        if (!r.ok) return toast(r.error);
        alert('Limpieza hecha:\n· ' + r.fichajes + ' fichajes anulados\n· ' + r.notas + ' notas borradas\n· ' + r.fotos + ' fotos/vídeos borrados' +
          (r.onedrive.length ? '\n\nYa estaban copiadas en OneDrive (bórralas allí si quieres):\n' + r.onedrive.join('\n') : '') +
          (r.jornada ? '\n\nTiene ' + r.jornada + ' fichajes de jornada: el registro de jornada es legal y no se puede borrar.' : ''));
        return cargar();
      }
      if ((t = e.target.closest('[data-reenviaracu]'))) { const r = await api('POST', '/api/admin/acuerdos/' + t.dataset.reenviaracu + '/reenviar'); toast(r.ok ? 'Reenviado' : r.error); return cargar(); }
      if ((t = e.target.closest('[data-rol]'))) { st.rolSel = Number(t.dataset.rol); return pintar(); }
      if ((t = e.target.closest('[data-guardarrol]'))) {
        const permisos = Array.from(el.querySelectorAll('[data-perm]:checked')).map(x => x.dataset.perm);
        const r = await api('PATCH', '/api/admin/roles/' + t.dataset.guardarrol, { permisos });
        toast(r.ok ? 'Permisos guardados' : r.error); return cargar();
      }
    };
    el.addEventListener('click', onClick);
    const onChange = async e => {
      if (e.target.name === 'sit') { e.target.closest('label').classList.toggle('on', e.target.checked); return; }
      const t = e.target;
      if (t.matches('[data-tabina]')) { const r = await api('PATCH', '/api/admin/tablets/' + t.dataset.tabina, { inactividad: Number(t.value) }); toast(r.ok ? 'Guardado. Se aplica en la próxima entrada.' : r.error); return cargarTablets(); }
      if (t.matches('[data-vigtodo]')) return guardarVig({ activo: t.checked }, t.checked ? 'Vigilante activado' : 'Vigilante apagado');
      if (t.matches('[data-vigsec]')) return guardarVig({ sectores: { [t.dataset.vigsec]: { activo: t.checked } } }, (st.vig.sectores[t.dataset.vigsec] || {}).t + (t.checked ? ': activado' : ': apagado'));
      if (t.matches('[data-vigmodelo]')) return guardarVig({ sectores: { [t.dataset.vigmodelo]: { modelo: t.value } } });
      if (t.matches('[data-viglim]')) return guardarVig({ [t.dataset.viglim]: Number(t.value) });
      if (t.matches('[data-vigumb]')) return guardarVig({ umbrales: { [t.dataset.vigumb]: Number(t.value) } });
    };
    el.addEventListener('change', onChange);
    await cargar();
    return { destroy() { clearTimeout(st.vtimer); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); } };
  }
};
