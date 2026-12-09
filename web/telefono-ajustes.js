// Ajustes del teléfono (28/11/2026). «☎️ Teléfonos fijos» (antes dentro de 👥 Clientes) y «⚙️ El teléfono en la app».
const hora = s => s ? new Date(s).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

// ⚙️ Teléfonos fijos (administración): IP, usuario y contraseña de la web del Yealink y de quién es cada uno
export async function hojaFijos({ api, esc, toast }) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  const pintarF = async () => {
    const r = await api('GET', '/api/telefono/fijos').catch(() => null);
    if (!r || !r.ok) { capa.innerHTML = '<div><div class="vacio">' + esc((r && r.error) || 'No se pudo cargar') + '</div></div>'; return; }
    const form = (f = {}) => '<div class="lista" style="padding:10px;margin-bottom:8px" data-ffila="' + (f.id || '') + '">' +
      '<label>Nombre<input data-fk="nombre" value="' + esc(f.nombre || '') + '" placeholder="Teléfono de Alba"></label>' +
      '<label>IP del teléfono<input data-fk="ip" value="' + esc(f.ip || '') + '" placeholder="192.168.1.21" inputmode="decimal"></label>' +
      '<label>De quién es<select data-fk="user_id"><option value="">—</option>' + r.usuarios.map(u => '<option value="' + u.id + '"' + (f.userId === u.id ? ' selected' : '') + '>' + esc(u.nombre) + '</option>').join('') + '</select></label>' +
      '<label>Usuario de la web del teléfono<input data-fk="usuario" value="' + esc(f.usuario || 'admin') + '"></label>' +
      '<label>Contraseña de la web del teléfono<input data-fk="clave" type="password" autocomplete="new-password" placeholder="' + (f.conClave ? '•••••• (déjalo vacío para no cambiarla)' : 'la que te dé QuickTalk') + '"></label>' +
      (f.id ? '<small style="color:var(--mut)">' + (f.ultimoOk ? '✅ Última llamada bien: ' + hora(f.ultimoOk) : 'Todavía no ha marcado ninguna') + (f.ultimoError ? '<br><span style="color:var(--rojo)">⚠️ ' + esc(f.ultimoError) + '</span>' : '') + '</small>' : '') +
      '<button class="bt pri" data-fguardar="1" style="width:100%;margin-top:6px">💾 Guardar</button></div>';
    const ag = await api('GET', '/api/telefono/agenda').catch(() => null);
    capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">☎️ Teléfonos fijos</h3><button class="bt sec mini" data-ffx="1">✕</button></div>' +
      '<small style="color:var(--mut)">Cada usuario llama desde su teléfono con «☎️ Desde el fijo». El ordenador OFICINA2 le pasa la orden al teléfono (programa telefono_app.ps1).</small>' +
      r.fijos.map(form).join('') + '<div class="asis-cab"><h3>➕ Añadir otro</h3></div>' + form() + (ag && ag.ok ? hojaAgenda(ag) : '') + '</div>';
  };
  // 📇 Agenda en los teléfonos (27/11/2026): el Yealink descarga cada hora los contactos de la app y enseña el nombre al llamar
  const hojaAgenda = ag => '<div class="asis-cab"><h3>📇 Agenda en los teléfonos</h3><small style="color:var(--mut)">' + ag.contactos + ' contactos · ' + (ag.numeros || 0) + ' números' + (ag.fuera ? ' · ' + ag.fuera + ' fuera por el límite' : '') + '</small></div>' +
    '<div class="lista" style="padding:10px"><small style="color:var(--mut)">Cuando llama un cliente o un proveedor, el teléfono enseña su nombre y su matrícula. Los contactos salen de la app y el teléfono los descarga cada hora.</small>' +
    '<label>Dirección para la web del teléfono (Directorio → Agenda remota)<input readonly value="' + esc(ag.url) + '" onclick="this.select()"></label>' +
    '<button class="bt sec mini" data-agcopiar="' + esc(ag.url) + '">📋 Copiar</button> <button class="bt sec mini" data-agreg="1">🔑 Cambiar la clave</button>' +
    '<label style="margin-top:8px">IP pública del taller (solo desde ella se puede descargar)<input data-agips value="' + esc((ag.ips || []).join(', ')) + '" placeholder="la IP de internet del taller"></label>' +
    '<small style="color:var(--mut)">Tu IP ahora: <b>' + esc(ag.tuIp) + '</b>' + ((ag.ips || []).includes(ag.tuIp) ? ' ✅' : ' · <button class="bt sec mini" data-agmiip="' + esc(ag.tuIp) + '">Usar esta (solo si estás en el taller)</button>') + '</small>' +
    '<label style="margin-top:8px">Cómo van los números<select data-agfmt>' + [['nacional', '600111222 (9 cifras)'], ['internacional', '+34600111222'], ['ambos', 'Las dos formas (ocupa el doble)']].map(([v, tx]) => '<option value="' + v + '"' + (ag.formato === v ? ' selected' : '') + '>' + tx + '</option>').join('') + '</select></label>' +
    '<small style="color:var(--mut)">Los Yealink admiten unos 5.000 números: si no caben todos, se quedan fuera los clientes que hace más que no vienen.</small>' +
    '<label style="margin-top:8px">Internos (uno por línea: NOMBRE = número)<textarea data-agint rows="3">' + esc((ag.internos || []).map(i => i.nombre + ' = ' + i.numero).join('\n')) + '</textarea></label>' +
    '<button class="bt pri" data-agguardar="1" style="width:100%;margin-top:6px">💾 Guardar la agenda</button>' +
    '<small style="color:var(--mut);display:block;margin-top:8px"><b>Últimas descargas</b><br>' + (ag.descargas.length ? ag.descargas.map(d => (d.ok ? '✅ ' : '⛔ ') + hora(d.en) + ' · ' + esc(d.ip) + (d.ok ? ' · ' + d.contactos + ' contactos' : ' · rechazada (' + esc(d.motivo) + ')')).join('<br>') : 'Ninguna todavía') + '</small></div>';
  const guardarAgenda = async b => {
    const x = await api('POST', '/api/telefono/agenda', b).catch(() => null);
    if (!x || !x.ok) return toast((x && x.error) || 'No se pudo guardar', 'err');
    toast('Agenda guardada'); pintarF();
  };
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-ffx]')) return capa.remove();
    let a;
    if ((a = e.target.closest('[data-agcopiar]'))) { try { await navigator.clipboard.writeText(a.dataset.agcopiar); toast('Copiada'); } catch { toast('Cópiala a mano', 'err'); } return; }
    if (e.target.closest('[data-agreg]')) { if (!confirm('Al cambiar la clave hay que poner la dirección nueva en los dos teléfonos. ¿Seguro?')) return; return guardarAgenda({ regenerar: true }); }
    if ((a = e.target.closest('[data-agmiip]'))) { const i = capa.querySelector('[data-agips]'); i.value = [i.value, a.dataset.agmiip].filter(Boolean).join(', '); return; }
    if (e.target.closest('[data-agguardar]')) {
      const ips = capa.querySelector('[data-agips]').value.split(/[\s,;]+/).filter(Boolean);
      const internos = capa.querySelector('[data-agint]').value.split('\n').map(l => l.split('=')).filter(p => p.length === 2).map(([n, v]) => ({ nombre: n.trim(), numero: v.trim() }));
      return guardarAgenda({ ips, internos, formato: capa.querySelector('[data-agfmt]').value });
    }
    const g = e.target.closest('[data-fguardar]'); if (!g) return;
    const fila = g.closest('[data-ffila]'), b = {}; fila.querySelectorAll('[data-fk]').forEach(i => { b[i.dataset.fk] = i.value.trim(); });
    if (fila.dataset.ffila) b.id = Number(fila.dataset.ffila);
    const x = await api('POST', '/api/telefono/fijos', b).catch(() => null);
    if (!x || !x.ok) return toast((x && x.error) || 'No se pudo guardar', 'err');
    toast('Teléfono guardado'); pintarF();
  });
  document.body.appendChild(capa); await pintarF();
}

// ⚙️ El teléfono en la app (administración): ventanita al sonar, qué datos salen, nota al colgar, botones y teclas
export async function hojaTelefonoApp({ api, esc, toast }) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  const chk = (k, txt, on) => '<label class="chk"><input type="checkbox" data-tk="' + k + '"' + (on ? ' checked' : '') + '> ' + txt + '</label>';
  const pintar = async () => {
    const r = await api('GET', '/api/llamadas/config').catch(() => null);
    if (!r || !r.ok) { capa.innerHTML = '<div><div class="vacio">' + esc((r && r.error) || 'No se pudo cargar') + '</div><button class="bt sec" data-tx="1" style="width:100%">Cerrar</button></div>'; return; }
    const c = r.cfg, v = c.ventana, b = c.botones, k = c.teclas;
    capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">⚙️ El teléfono en la app</h3><button class="bt sec mini" data-tx="1">✕</button></div>' +
      '<small style="color:var(--mut)">Cuando suena el fijo de alguien, su ventanita sale solo en su sesión. Cada uno puede cambiar en su dispositivo la esquina, el pitido o no verla.</small>' +
      '<div class="asis-cab"><h3>🪟 La ventanita</h3></div><div class="lista" style="padding:10px">' +
        chk('activo', 'Enseñar la ventanita cuando suena el teléfono', c.activo) + chk('ampliarSola', 'Abrirla directamente grande', c.ampliarSola) + chk('sonido', 'Pitido en la app al sonar', c.sonido) +
        '<label>Esquina por defecto<select data-tpos>' + [['abajo-derecha', 'Abajo a la derecha'], ['abajo-izquierda', 'Abajo a la izquierda'], ['arriba-derecha', 'Arriba a la derecha'], ['arriba-izquierda', 'Arriba a la izquierda']]
          .map(([x, t]) => '<option value="' + x + '"' + (c.posicion === x ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
        chk('verOtrosFijos', 'En la cabecera, si los otros fijos están libres o hablando', c.verOtrosFijos) + '</div>' +
      '<div class="asis-cab"><h3>📋 Qué se ve de quien llama</h3></div><div class="lista" style="padding:10px">' +
        chk('v.coches', 'Sus coches', v.coches) + chk('v.ots', 'OT abiertas y su situación', v.ots) + chk('v.presupuesto', 'Último presupuesto', v.presupuesto) +
        chk('v.cobros', 'Pendiente de cobro (de 💶 Cobros: si no están al día, puede salir de más)', v.cobros) + chk('v.historial', 'Historial de llamadas', v.historial) + '</div>' +
      '<div class="asis-cab"><h3>📝 Al colgar</h3></div><div class="lista" style="padding:10px">' +
        chk('notaAlColgar', 'Preguntar «¿Qué quería?» para dejar una nota', c.notaAlColgar) +
        '<label>Solo si la llamada duró al menos (segundos)<input data-tmin type="number" min="0" max="600" value="' + c.notaMinSeg + '"></label>' +
        '<label>Botones rápidos (uno por línea)<textarea data-tmot rows="4">' + esc(c.motivos.join('\n')) + '</textarea></label></div>' +
      '<div class="asis-cab"><h3>🔘 Botones de la llamada</h3></div><div class="lista" style="padding:10px">' +
        chk('b.contestar', 'Contestar', b.contestar) + chk('b.pasar', 'Pasar la llamada', b.pasar) + chk('b.colgar', 'Colgar', b.colgar) + chk('b.noMolestar', 'No molestar (desde la cabecera)', b.noMolestar) +
        '<label>A quién se puede pasar (uno por línea: Nombre = número o extensión)<textarea data-tdest rows="4">' + esc(c.destinos.map(d => d.nombre + ' = ' + d.numero).join('\n')) + '</textarea></label>' +
        '<details style="margin-top:8px"><summary>Teclas del teléfono (avanzado)</summary><small style="color:var(--mut)">Teclas del Yealink separadas por «;». {numero} son las cifras del destino. Ejemplos: OK, X, F_TRANSFER, F_HOLD, DNDOn, 0-9, STAR, POUND.</small>' +
          [['contestar', 'Contestar'], ['colgar', 'Colgar'], ['pasar', 'Pasar'], ['noMolestarSi', 'Poner no molestar'], ['noMolestarNo', 'Quitar no molestar']]
            .map(([x, t]) => '<label>' + t + '<input data-tecla="' + x + '" data-campo="tecla_' + x + '" value="' + esc(k[x]) + '"></label>').join('') + '</details></div>' +
      '<button class="bt pri" data-tok="1" style="width:100%;margin-top:10px">💾 Guardar</button>' +
      '<div class="asis-cab"><h3>🔧 Preparar los teléfonos</h3></div><div class="lista" style="padding:10px"><small style="color:var(--mut)">En la web de cada Yealink: <b>Funciones → URL de acción</b>, cada dirección en su evento (es la misma para los dos teléfonos: cada uno manda su IP). ' +
        'Las órdenes (contestar, colgar, pasar) las hace OFICINA2 con <b>telefono_app.ps1 v5</b>' + (r.puente ? ' · última orden hecha: ' + hora(r.puente) : ' · todavía no ha hecho ninguna') + '.</small>' +
        (r.urls.length ? r.urls.map(u => '<label>' + esc(u.evento) + '<input readonly value="' + esc(u.url) + '" onclick="this.select()"></label>').join('') : '<div class="vacio">Primero abre ☎️ Teléfonos fijos para crear la clave de la agenda.</div>') +
        '<small style="color:var(--mut);display:block;margin-top:6px">Teléfonos: ' + (r.fijos.map(f => esc(f.nombre || f.ip) + ' (' + esc(f.ip) + (f.de ? ', de ' + esc(f.de) : ', sin dueño') + ')').join(' · ') || 'ninguno') + '</small></div></div>';
  };
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-tx]')) return capa.remove();
    if (!e.target.closest('[data-tok]')) return;
    const g = sel => capa.querySelector(sel), on = kk => { const i = capa.querySelector('[data-tk="' + kk + '"]'); return !!(i && i.checked); };
    const cfg = { activo: on('activo'), ampliarSola: on('ampliarSola'), sonido: on('sonido'), posicion: g('[data-tpos]').value, verOtrosFijos: on('verOtrosFijos'),
      ventana: { coches: on('v.coches'), ots: on('v.ots'), presupuesto: on('v.presupuesto'), cobros: on('v.cobros'), historial: on('v.historial') },
      notaAlColgar: on('notaAlColgar'), notaMinSeg: Number(g('[data-tmin]').value) || 0, motivos: g('[data-tmot]').value.split('\n').map(x => x.trim()).filter(Boolean),
      botones: { contestar: on('b.contestar'), pasar: on('b.pasar'), colgar: on('b.colgar'), noMolestar: on('b.noMolestar') },
      destinos: g('[data-tdest]').value.split('\n').map(l => l.split('=')).filter(p => p.length === 2).map(([n, x]) => ({ nombre: n.trim(), numero: x.trim() })),
      teclas: Object.fromEntries([...capa.querySelectorAll('[data-tecla]')].map(i => [i.dataset.tecla, i.value.trim()])) };
    const x = await api('POST', '/api/llamadas/config', { cfg }).catch(() => null);
    if (!x || !x.ok) return toast((x && x.error) || 'No se pudo guardar', 'err');
    toast('Guardado'); pintar();
  });
  document.body.appendChild(capa); await pintar();
}
