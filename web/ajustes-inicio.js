// Ajustes → 🏠 Inicio: todos los ajustes del taller por secciones (catálogo en server/modules/admin/ajustes.js),
// los formularios genéricos (datos de la empresa, orden de reparación, informe de la OT…) y las imágenes (logo y sello).
// Las tarjetas que abren otra pestaña de Ajustes llevan data-vista (las atiende admin.js); las de otro módulo son enlaces #/modulo/vista.

export async function vistaAjustes(cont, ctx, sub, volver) {
  const { api, toast, esc } = ctx;
  const atras = '<button class="bt sec aj-atras" data-vista="inicio">← Todos los ajustes</button>';
  const fallo = r => { cont.innerHTML = atras + '<div class="vacio"><b>⚠️</b>' + esc((r && r.error) || 'Sin conexión') + '</div>'; };

  // ---------- Página principal ----------
  if (sub === 'inicio') {
    const r = await api('GET', '/api/ajustes').catch(() => null);
    if (!r || !r.ok) return fallo(r);
    const tarjeta = s => {
      const pronto = s.estado === 'proximamente';
      const cuerpo = '<span class="aj-ico">' + s.icono + '</span><span class="aj-t"><b>' + esc(s.titulo) + (pronto ? ' <span class="aj-pronto">Próximamente</span>' : '') + '</b><small>' + esc(s.desc) + '</small></span>' +
        (pronto ? '' : '<span class="aj-ir">›</span>');
      const data = 'data-buscar="' + esc((s.titulo + ' ' + s.desc).toLowerCase()) + '"';
      if (s.estado === 'proximamente') return '<div class="aj-card off" ' + data + '>' + cuerpo + '</div>';
      if (s.vista) return '<button class="aj-card" data-vista="' + esc(s.vista) + '" ' + data + '>' + cuerpo + '</button>';
      if (s.form) return '<button class="aj-card" data-ajform="' + esc(s.form) + '" ' + data + '>' + cuerpo + '</button>';
      if (s.imagenes) return '<button class="aj-card" data-ajimg="1" ' + data + '>' + cuerpo + '</button>';
      if (s.integraciones) return '<button class="aj-card" data-ajint="1" ' + data + '>' + cuerpo + '</button>';
      if (s.auto) return '<button class="aj-card" data-ajauto="1" ' + data + '>' + cuerpo + '</button>';
      if (s.pushApns) return '<button class="aj-card" data-ajpush="1" ' + data + '>' + cuerpo + '</button>';
      return '<a class="aj-card" href="' + esc(s.ir) + '" ' + data + '>' + cuerpo + '</a>';
    };
    cont.innerHTML = '<div class="aj-cab"><h3>⚙️ Ajustes de ' + esc(r.empresa.nombre) + '</h3><input type="search" id="ajBuscar" placeholder="Buscar un ajuste…" autocomplete="off"></div>' +
      // Índice: un toque lleva a cada grupo (numerados en el orden del día a día)
      '<div class="aj-indice">' + r.grupos.map((g, i) => '<button data-ajir="' + esc(g.id) + '">' + (i + 1) + ' ' + g.icono + ' ' + esc(g.titulo) + '</button>').join('') + '</div>' +
      r.grupos.map((g, i) => '<section class="aj-gr" id="ajg-' + esc(g.id) + '" data-grupo="' + esc(g.id) + '"><h4>' + (i + 1) + ' · ' + g.icono + ' ' + esc(g.titulo) + '</h4><div class="aj-grid">' + g.secciones.map(tarjeta).join('') + '</div></section>').join('') +
      '<div class="ay-pie">Los ajustes marcados como «Próximamente» se activarán a medida que se desarrollen esos módulos.</div>';
    const b = cont.querySelector('#ajBuscar');
    b.addEventListener('input', () => {
      const v = b.value.trim().toLowerCase();
      cont.querySelectorAll('.aj-card').forEach(c => { c.style.display = !v || c.dataset.buscar.includes(v) ? '' : 'none'; });
      cont.querySelectorAll('.aj-gr').forEach(g => { g.style.display = [...g.querySelectorAll('.aj-card')].some(c => c.style.display !== 'none') ? '' : 'none'; });
    });
    cont.onclick = e => {
      let t;
      if ((t = e.target.closest('[data-ajform]'))) return volver('form:' + t.dataset.ajform);
      if (e.target.closest('[data-ajimg]')) return volver('imagenes');
      if (e.target.closest('[data-ajpush]')) return volver('pushapns');
      if (e.target.closest('[data-ajauto]')) return volver('automaticos');
      if (e.target.closest('[data-ajint]')) return volver('integraciones');
      if ((t = e.target.closest('[data-ajir]'))) { const sec = cont.querySelector('#ajg-' + t.dataset.ajir); if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    };
    return;
  }

  // ---------- Formulario genérico ----------
  if (sub.startsWith('form:')) {
    const id = sub.slice(5);
    const r = await api('GET', '/api/ajustes/form/' + encodeURIComponent(id)).catch(() => null);
    if (!r || !r.ok) return fallo(r);
    const f = r.form;
    const listas = {}; // k → array de textos que se están editando
    f.campos.filter(c => c.tipo === 'lista').forEach(c => { listas[c.k] = (c.valor || []).slice(); });
    const campo = c => {
      const v = c.valor, ayuda = c.ayuda ? '<small>' + esc(c.ayuda) + '</small>' : '';
      if (c.tipo === 'si_no') return '<label class="aj-si"><input type="checkbox" data-k="' + c.k + '"' + (v ? ' checked' : '') + '> ' + esc(c.t) + '</label>';
      if (c.tipo === 'opciones') return '<label>' + esc(c.t) + '<select data-k="' + c.k + '">' + c.opciones.map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>' + ayuda + '</label>';
      if (c.tipo === 'marcas') return '<div class="aj-marcas" data-marcas="' + c.k + '"><div class="flbl">' + esc(c.t) + '</div>' + (c.opciones.length ? c.opciones.map(o => '<label class="aj-si"><input type="checkbox" value="' + esc(o[0]) + '"' + ((v || []).map(String).includes(o[0]) ? ' checked' : '') + '> ' + esc(o[1]) + '</label>').join('') : '<small>Todavía no han llegado las situaciones de GemiCar.</small>') + ayuda + '</div>';
      if (c.tipo === 'area') return '<label>' + esc(c.t) + '<textarea data-k="' + c.k + '" rows="4">' + esc(v) + '</textarea>' + ayuda + '</label>';
      if (c.tipo === 'lista') return '<div class="aj-lista" data-lista="' + c.k + '"><div class="flbl">' + esc(c.t) + (c.porDefecto ? ' <span class="aj-pronto aj-def">Textos por defecto</span>' : '') + '</div>' +
        listas[c.k].map((x, i) => '<div class="aj-li"><span>' + (i + 1) + '.</span><textarea data-li="' + i + '" rows="3">' + esc(x) + '</textarea><button class="bt sec" data-liquitar="' + i + '" title="Quitar">✕</button></div>').join('') +
        '<div class="aj-li-bts"><button class="bt sec" data-lianadir="1">+ Añadir</button>' + (c.defecto ? '<button class="bt sec" data-lidefecto="' + c.k + '">↺ Volver a los textos por defecto</button>' : '') + '</div></div>';
      return '<label>' + esc(c.t) + '<input data-k="' + c.k + '" type="' + (c.tipo === 'email' ? 'email' : c.tipo === 'tel' ? 'tel' : c.tipo === 'numero' ? 'number' : 'text') + '" value="' + esc(v) + '"' + (c.max && c.tipo !== 'numero' ? ' maxlength="' + c.max + '"' : '') + '>' + ayuda + '</label>';
    };
    const pintar = () => {
      cont.innerHTML = atras + '<div class="asis-cab"><h3>' + esc(f.titulo) + '</h3></div>' + (f.nota ? '<div class="fnota">' + esc(f.nota) + '</div>' : '') +
        '<div class="lista"><div class="form aj-form">' + f.campos.map(campo).join('') +
        '<button class="bt pri" data-ajguardar="1" style="width:100%">Guardar</button></div></div>' + (id === 'situacion_app' ? bloquePrueba() : '');
      if (id === 'situacion_app') pintarPruebas();
    };
    // Prueba con la empresa de prueba de GemiCar (GemiCar2) antes de activar en Reyman: OT que no está en la app
    const bloquePrueba = () => '<div class="lista"><div class="form aj-form"><div class="flbl">🧪 Probar con la empresa de prueba de GemiCar</div>' +
      '<small>Mientras OFICINA2 esté en la empresa de prueba (GemiCar2), pide aquí un cambio para una OT de esa empresa (por ejemplo idOT 2003). No toca la app ni avisa a nadie.</small>' +
      '<div class="rcp-g"><label>idOT<input id="pzOt" inputmode="numeric" value="2003"></label><label>Situación actual<input id="pzDe" inputmode="numeric" placeholder="(opcional)"></label><label>Nueva<input id="pzHa" inputmode="numeric"></label></div>' +
      '<button class="bt sec" data-pzenviar="1" style="width:100%">Enviar petición de prueba</button><div id="pzLista"></div></div></div>';
    async function pintarPruebas() {
      const el = cont.querySelector('#pzLista'); if (!el) return;
      const r = await api('GET', '/api/taller/situacion/pruebas').catch(() => null);
      if (!r || !r.ok || !cont.querySelector('#pzLista')) return;
      el.innerHTML = r.pruebas.map(x => '<div class="sitp ' + (['hecho', 'ya_estaba'].includes(x.estado) ? 'ok' : ['pendiente', 'bloqueada'].includes(x.estado) ? 'pend' : 'mal') + '">OT ' + esc(x.ot_ref) + ' · ' + esc(x.desde || '?') + ' → ' + esc(x.hasta) + ' · ' + esc(x.texto) +
        (x.bd ? ' · ' + esc(x.bd) : '') + (x.situacion_gemicar ? ' · en GemiCar: ' + esc(x.situacion_gemicar) : '') + (x.detalle ? '<br><small>' + esc(x.detalle) + '</small>' : '') + '</div>').join('') +
        (r.pruebas.length ? '<button class="bt sec mini" data-pzver="1" style="margin-top:6px">↻ Actualizar</button>' : '');
    }
    const leerListas = () => cont.querySelectorAll('[data-lista]').forEach(d => { listas[d.dataset.lista] = [...d.querySelectorAll('[data-li]')].map(t => t.value); });
    pintar();
    const restablecer = [];
    cont.onclick = async e => {
      let t;
      if ((t = e.target.closest('[data-lianadir]'))) { leerListas(); const k = t.closest('[data-lista]').dataset.lista; listas[k].push(''); const vals = leerSimples(); pintar(); ponerSimples(vals); const ts = cont.querySelectorAll('[data-lista="' + k + '"] [data-li]'); ts[ts.length - 1].focus(); return; }
      if ((t = e.target.closest('[data-liquitar]'))) { leerListas(); const k = t.closest('[data-lista]').dataset.lista; listas[k].splice(Number(t.dataset.liquitar), 1); const vals = leerSimples(); pintar(); ponerSimples(vals); return; }
      if ((t = e.target.closest('[data-lidefecto]'))) {
        if (!confirm('¿Volver a los textos por defecto? Se pierden los cambios.')) return;
        const c = f.campos.find(x => x.k === t.dataset.lidefecto); listas[c.k] = c.defecto.slice(); if (!restablecer.includes(c.k)) restablecer.push(c.k);
        const vals = leerSimples(); pintar(); ponerSimples(vals); return;
      }
      if (e.target.closest('[data-pzver]')) return pintarPruebas();
      if ((t = e.target.closest('[data-pzenviar]'))) {
        const v = k => (cont.querySelector(k) || {}).value || '';
        const x = await api('POST', '/api/taller/situacion/prueba', { idOT: v('#pzOt'), desde: v('#pzDe'), hasta: v('#pzHa') }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) return toast(x.error || 'No se pudo enviar');
        toast('Petición de prueba enviada: OFICINA2 la aplica en un minuto'); return pintarPruebas();
      }
      if (e.target.closest('[data-ajguardar]')) {
        leerListas();
        const valores = leerSimples();
        for (const c of f.campos) if (c.tipo === 'lista') { valores[c.k] = listas[c.k]; }
        cont.querySelectorAll('[data-marcas]').forEach(d => { valores[d.dataset.marcas] = [...d.querySelectorAll('input:checked')].map(x => x.value); });
        const r2 = await api('PUT', '/api/ajustes/form/' + encodeURIComponent(id), { valores, restablecer: restablecer.filter(k => JSON.stringify(listas[k]) === JSON.stringify((f.campos.find(c => c.k === k) || {}).defecto)) });
        if (!r2.ok) return toast(r2.error || 'No se pudo guardar');
        toast('Guardado'); return volver(sub);
      }
    };
    function leerSimples() {
      const o = {};
      cont.querySelectorAll('[data-k]').forEach(x => { o[x.dataset.k] = x.type === 'checkbox' ? x.checked : x.value; });
      return o;
    }
    function ponerSimples(o) { cont.querySelectorAll('[data-k]').forEach(x => { if (!(x.dataset.k in o)) return; if (x.type === 'checkbox') x.checked = o[x.dataset.k]; else x.value = o[x.dataset.k]; }); }
    return;
  }

  // ---------- Notificaciones del iPhone (clave APNs de Apple) ----------
  // ---------- Integraciones: qué ha llegado y cuándo ----------
  if (sub === 'integraciones') {
    const r = await api('GET', '/api/ajustes/integraciones').catch(() => null);
    if (!r || !r.ok) return fallo(r);
    const fH = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
    const hace = d => { if (!d) return ''; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 60 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' días'; };
    const semaforo = d => { if (!d) return '⚪'; const h = (Date.now() - new Date(d)) / 36e5; return h < 1 ? '🟢' : h < 26 ? '🟡' : '🔴'; };
    const c = r.colas, cola = (t, x) => '<tr><td>' + t + '</td><td>' + (x.n == null ? '—' : x.n ? '⏳ ' + x.n + ' pendiente' + (x.n === 1 ? '' : 's') + ' desde ' + fH(x.desde) : '✅ al día') + '</td></tr>';
    const ENV = { enviado: '✅ enviados', simulado: '🧪 simulados', omitido: '⏭️ omitidos', error: '⚠️ con error', pendiente: '⏳ enviando' };
    cont.innerHTML = atras + '<div class="aj-cab"><h3>🔌 Integraciones</h3></div>' +
      '<div class="ay-pie" style="margin:0 0 10px">Solo lectura. 🟢 llegó hace menos de 1 h · 🟡 hoy · 🔴 hace más de un día.</div>' +
      '<div style="margin:0 0 10px"><button class="bt sec mini" data-ajrepasar="1">📁 Repasar carpetas y documentos de las OT de la app</button> <small style="color:var(--mut)">saca los PRE y ALB que falten con el diseño de la app y los copia en la carpeta del cliente de OneDrive (se crea si no existe)</small></div>' +
      '<div class="otf-tit">n8n</div><table class="tb"><tr><td>Conexión con n8n</td><td>' + (r.n8n.configurado ? '✅ configurada' : '⚠️ sin configurar') + (r.n8n.clave ? '' : ' · ⚠️ sin clave') + '</td></tr>' +
      cola('Cambios de situación para GemiCar (OFICINA2)', c.situaciones) + cola('Albaranes para GemiCar (OFICINA2)', c.albaranes) + '</table>' +
      '<div class="otf-tit" style="margin-top:12px">Avisos automáticos (últimos 7 días)</div><table class="tb">' +
      (r.envios.length ? r.envios.map(e => '<tr><td>' + (ENV[e.estado] || esc(e.estado)) + '</td><td>' + e.n + ' · último ' + fH(e.ultimo) + '</td></tr>').join('') : '<tr><td>Sin movimiento</td><td></td></tr>') + '</table>' +
      '<div class="otf-tit" style="margin-top:12px">Datos recibidos (GemiCar y n8n)</div><table class="tb"><tr><th></th><th>Dato</th><th>Filas</th><th>Llegó</th></tr>' +
      r.datasets.map(d => '<tr><td>' + semaforo(d.recibido_en) + '</td><td>' + esc(d.clave) + '</td><td>' + d.filas + '</td><td>' + fH(d.recibido_en) + ' (hace ' + hace(d.recibido_en) + ')</td></tr>').join('') + '</table>';
    cont.onclick = async e => {
      const b = e.target.closest('[data-ajrepasar]'); if (!b) return;
      b.disabled = true; b.textContent = '⏳ Repasando…';
      const x = await api('POST', '/api/ajustes/repasar-carpetas').catch(() => ({ ok: false, error: 'Sin conexión' }));
      b.disabled = false; b.textContent = '📁 Repasar carpetas y documentos de las OT de la app';
      ctx.toast(x.ok ? x.ots + ' OT · ' + x.emitidos + ' documentos sacados · ' + x.copiados + ' copiados a OneDrive' + (x.errores.length ? ' · ⚠️ ' + x.errores.length + ' con error: ' + x.errores.slice(0, 2).join(' | ') : '') : (x.error || 'No se pudo'));
    };
    return;
  }

  // ---------- Avisos automáticos (gestor de avisos) ----------
  if (sub === 'automaticos') {
    const m = await import('./ajustes-automaticos.js');
    return m.montarAutomaticos(cont, ctx, atras);
  }

  if (sub === 'pushapns') {
    const r = await api('GET', '/api/ajustes/push-apns').catch(() => null);
    if (!r || !r.ok) return fallo(r);
    cont.innerHTML = atras + '<div class="asis-cab"><h3>🔔 Notificaciones del iPhone</h3></div>' +
      '<div class="fnota">Para que los avisos lleguen a la app «Reyman» instalada en iPhone y iPad hace falta una clave de Apple (APNs). Se crea una vez en la web de desarrolladores de Apple (Certificates, Identifiers &amp; Profiles → Keys → + → «Apple Push Notifications service»), se descarga el archivo .p8 y se sube aquí. Es gratis. El archivo no se vuelve a enseñar.</div>' +
      '<div class="lista"><div class="form aj-form">' +
      '<div>' + (r.configurada ? '✅ <b>Configurada</b> · Key ID ' + esc(r.key_id) + ' · ' + new Date(r.actualizado).toLocaleString('es-ES') : '⚠️ <b>Sin configurar</b>: en la app instalada no llegan avisos') + '</div>' +
      '<div><small>iPhone/iPad dados de alta: ' + r.dispositivos + (r.conError ? ' · con error en el último envío: ' + r.conError : '') + '</small></div>' +
      '<label>Key ID (10 letras y números)<input id="apK" maxlength="10" value="' + esc(r.key_id) + '"></label>' +
      '<label>Team ID (10 letras y números, arriba a la derecha en la web de Apple)<input id="apT" maxlength="10" value="' + esc(r.team_id) + '"></label>' +
      '<label>Identificador de la app<input id="apB" value="' + esc(r.bundle) + '"></label>' +
      '<label>Archivo .p8 de la clave' + (r.configurada ? ' (solo si la cambias)' : '') + '<input id="apF" type="file" accept=".p8,text/plain"></label>' +
      '<button class="bt pri" data-apguardar="1" style="width:100%">Guardar</button>' +
      (r.configurada ? '<button class="bt sec" data-approbar="1" style="width:100%;margin-top:8px">Enviarme una notificación de prueba</button><small>La prueba llega a tus iPhone/iPad con la app «Reyman» abierta al menos una vez y las notificaciones permitidas.</small>' : '') +
      '</div></div>';
    cont.onclick = async e => {
      if (e.target.closest('[data-apguardar]')) {
        const f = cont.querySelector('#apF').files[0];
        const p8 = f ? await f.text() : '';
        const x = await api('PUT', '/api/ajustes/push-apns', { key_id: cont.querySelector('#apK').value, team_id: cont.querySelector('#apT').value, bundle: cont.querySelector('#apB').value, p8 }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) return toast(x.error || 'No se pudo guardar');
        toast('Guardado'); return volver('pushapns');
      }
      if (e.target.closest('[data-approbar]')) {
        const x = await api('POST', '/api/ajustes/push-apns/prueba').catch(() => ({ ok: false, error: 'Sin conexión' }));
        if (!x.ok) return toast(x.error || 'No se pudo enviar');
        return toast(x.enviadas ? 'Enviada a ' + x.enviadas + ' dispositivo' + (x.enviadas > 1 ? 's' : '') : 'No ha llegado a ningún dispositivo' + (x.error ? ': ' + x.error : ' (abre la app «Reyman» en el iPhone y permite las notificaciones)'));
      }
    };
    return;
  }

  // ---------- Logo y sello ----------
  if (sub === 'imagenes') {
    const r = await api('GET', '/api/ajustes/imagenes').catch(() => null);
    if (!r || !r.ok) return fallo(r);
    const AYUDA = { logo: 'Sale arriba en todos los documentos. Mejor en PNG con el fondo transparente y apaisado.', sello: 'Va en el recuadro del taller de la orden de reparación (y en los documentos que se firmen). Si no hay sello, quien recibe el coche firma a mano en la tablet.' };
    cont.innerHTML = atras + '<div class="asis-cab"><h3>Logo y sello del taller</h3></div>' + r.imagenes.map(i =>
      '<div class="lista"><div class="vbloque aj-img"><b>' + esc(i.titulo) + '</b><small>' + esc(AYUDA[i.clave] || '') + '</small>' +
      '<div class="aj-prev">' + (i.url ? '<img src="' + i.url + '" alt="">' : '<span>Sin imagen</span>') + '</div>' +
      '<div class="aj-li-bts"><label class="bt pri">📷 Cambiar<input type="file" accept="image/png,image/jpeg" data-ajsubir="' + i.clave + '" class="fsel"></label>' +
      (i.propia ? '<button class="bt sec" data-ajquitar="' + i.clave + '">Quitar (volver al de la instalación)</button>' : '') + '</div></div></div>').join('');
    cont.onclick = async e => {
      const t = e.target.closest('[data-ajquitar]'); if (!t) return;
      if (!confirm('¿Quitar esta imagen?')) return;
      const x = await api('DELETE', '/api/ajustes/imagenes/' + t.dataset.ajquitar);
      toast(x.ok ? 'Quitada' : x.error || 'No se pudo'); return volver('imagenes');
    };
    cont.onchange = async e => {
      const inp = e.target.closest('[data-ajsubir]'); if (!inp || !inp.files[0]) return;
      try {
        const url = await reducir(inp.files[0]);
        const x = await api('PUT', '/api/ajustes/imagenes/' + inp.dataset.ajsubir, { imagen: url });
        toast(x.ok ? 'Imagen guardada' : x.error || 'No se pudo guardar');
      } catch (err) { toast('No se pudo leer la imagen'); }
      return volver('imagenes');
    };
  }
}

// Reduce la imagen a 1600 px de ancho como mucho. PNG si tiene transparencia o ya era PNG; si no, JPG.
function reducir(file) {
  return new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onerror = mal;
    fr.onload = () => {
      const img = new Image();
      img.onerror = mal;
      img.onload = () => {
        const k = Math.min(1, 1600 / img.width), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
