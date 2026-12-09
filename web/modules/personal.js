// Mi área: comunicados de la empresa, documentos personales (nóminas, contratos, RGPD…) y firma desde la app.
// Quien tiene personal.gestionar ve además "Gestión": enviar comunicados, subir documentos y ver quién ha leído y firmado.
export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { d: null, g: null, tab: 'com', sub: 'nuevo', abierto: null, enviando: false, adj: [] };
    const fecha = s => s ? new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const fh = s => s ? new Date(s).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    // **negrita** y listas, como en el correo
    function md(t) {
      let h = '', lista = '';
      const cerrar = () => { if (lista) { h += '</' + lista + '>'; lista = ''; } };
      const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      for (const l of String(t || '').split(/\r?\n/)) {
        const ul = /^\s*[-•]\s+(.*)$/.exec(l), ol = /^\s*\d+[.)]\s+(.*)$/.exec(l);
        if (ul || ol) { const tp = ul ? 'ul' : 'ol'; if (lista !== tp) { cerrar(); h += '<' + tp + '>'; lista = tp; } h += '<li>' + inl((ul || ol)[1]) + '</li>'; }
        else if (!l.trim()) cerrar(); else { cerrar(); h += '<p>' + inl(l) + '</p>'; }
      }
      cerrar(); return h;
    }
    const seg2 = ctx.puede('admin.usuarios') || ctx.puede('personal.gestionar');
    const navegador = ua => /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : 'Otro';
    function pintarSeguridad() {
      const s = st.seg;
      if (!s) return '<div class="vacio">Cargando…</div>';
      return '<div class="pa-form"><b>🔐 Verificación en dos pasos</b><span>Activa desde el ' + fecha(s.desde) + ' · ' + (s.metodo === 'correo' ? '📧 código por correo (' + esc(s.email) + ')' : '📱 app de autenticación') + '</span>' +
        '<span>Códigos de recuperación que te quedan: <b>' + s.recuperacion + '</b> de 8</span>' +
        '<div class="seg-bot"><button class="bt sec" id="sgRec">🗝️ Generar códigos nuevos</button><button class="bt sec" id="sgCambiar">📱 Cambiar de móvil o de método</button></div></div>' +
        '<div class="pa-form"><b>Dispositivos de confianza</b><span>En estos no se pide el código durante 30 días:</span>' +
        (s.dispositivos.length ? s.dispositivos.map(x => '<div class="pa-dest"><div><span>' + navegador(x.user_agent) + '</span><span>desde ' + fecha(x.created_at) + (x.ultimo_uso ? ' · último uso ' + fecha(x.ultimo_uso) : '') + '</span></div></div>').join('') + '<button class="bt sec" id="sgOlvidar">Quitar todos</button>' : '<span style="color:var(--mut)">Ninguno.</span>') +
        '</div><div class="ay-pie">Si pierdes el móvil, entra con un código de recuperación y pulsa «Cambiar de móvil». Si no tienes códigos, pide a administración que reinicie tu verificación.</div>';
    }
    async function cargarSeguridad() { const r = await api('GET', '/api/2fa/mio'); if (r.ok) st.seg = r; }
    // Widgets del iPhone / iPad (Scriptable): códigos de solo lectura, uno por dispositivo
    function pintarWidgets() {
      const w = st.wid;
      if (!w) return '<div class="vacio">Cargando…</div>';
      const nuevo = st.widNuevo ? '<div class="pa-form" style="border:2px solid var(--pri,#005898)"><b>🔑 Tu código nuevo</b><span>Cópialo ahora y pégalo en Scriptable. No se volverá a mostrar.</span>' +
        '<input readonly id="wgCodigo" value="' + esc(st.widNuevo) + '" style="font-family:monospace;font-size:13px"><div class="seg-bot"><button class="bt pri" id="wgCopiarCod">📋 Copiar código</button></div></div>' : '';
      return '<div class="pa-form"><b>📱 Widgets en la pantalla del iPhone / iPad</b>' +
        '<span>Con la app <b>Scriptable</b> puedes ver de un vistazo, sin abrir la App Reyman, lo que ya ves aquí: coches en el taller, avisos, quién está trabajando, tu trabajo en marcha o la productividad. El widget solo lee; no puede cambiar nada.</span>' +
        '<ol style="margin:4px 0 0 18px;padding:0;line-height:1.5"><li>Pulsa <b>Copiar el script</b>. En Scriptable toca <b>+</b>, pega y llámalo «Reyman Widget».</li>' +
        '<li>Pulsa <b>Crear código</b> y cópialo. Abre el script en Scriptable → «Pegar código de widget».</li>' +
        '<li>En la pantalla de inicio: mantén pulsado → <b>+</b> → Scriptable. En «Editar widget» elige el script y en <b>Parameter</b> escribe <code>resumen</code>, <code>taller</code>, <code>avisos</code>, <code>fichajes</code>, <code>mio</code> o <code>indicadores</code>.</li></ol>' +
        '<div class="seg-bot"><button class="bt sec" id="wgScript">📋 Copiar el script</button><a class="bt sec" href="/widget/Reyman-Widget.js" download="Reyman Widget.js">⬇ Descargar</a><button class="bt pri" id="wgCrear">🔑 Crear código</button></div></div>' +
        nuevo +
        '<div class="pa-form"><b>Mis códigos (' + w.codigos.length + ' de ' + w.max + ')</b>' +
        (w.codigos.length ? w.codigos.map(c => '<div class="pa-dest"><div><span>📱 ' + esc(c.nombre) + '</span><span>creado ' + fecha(c.creado) + ' · ' + (c.ultimo_uso ? 'último uso ' + fh(c.ultimo_uso) : 'sin usar todavía') + '</span></div><button class="bt sec" data-wganular="' + c.id + '">Anular</button></div>').join('')
          : '<span style="color:var(--mut)">Ninguno. Si pierdes el móvil, anula aquí su código.</span>') + '</div>';
    }
    async function cargarWidgets() { const r = await api('GET', '/api/widget/codigos'); if (r.ok) st.wid = r; }
    async function copiar(txt) {
      try { await navigator.clipboard.writeText(txt); return true; } catch (e) {
        const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
        let ok = false; try { ok = document.execCommand('copy'); } catch (x) {} ta.remove(); return ok;
      }
    }
    // Adjuntos de los comunicados (fotos, vídeos y documentos)
    const icoDoc = n => /\.pdf$/i.test(n) ? '📕' : /\.(xlsx?|ods|csv)$/i.test(n) ? '📊' : /\.(docx?|odt|txt)$/i.test(n) ? '📝' : '📄';
    function adjHtml(as) {
      if (!as || !as.length) return '';
      const fotos = as.filter(a => a.tipo === 'foto'), videos = as.filter(a => a.tipo === 'video'), docs = as.filter(a => a.tipo === 'doc');
      return '<div class="pa-adjv">' +
        (fotos.length ? '<div class="pa-adjf">' + fotos.map(a => '<a href="' + a.url + '" target="_blank" rel="noopener" title="' + esc(a.nombre) + '"><img src="' + a.url + '" loading="lazy" alt=""></a>').join('') + '</div>' : '') +
        videos.map(a => '<video src="' + a.url + '" controls playsinline preload="metadata"></video>').join('') +
        docs.map(a => '<div class="pa-fila"><div class="pa-info"><b>' + icoDoc(a.nombre) + ' ' + esc(a.nombre) + '</b><small>' + kb(a.bytes) + '</small></div><a class="bt sec" href="' + a.url + '" target="_blank" rel="noopener" title="Abrir">👁</a><a class="bt sec" href="' + a.url + '?descargar=1" title="Descargar">⬇</a></div>').join('') +
        '</div>';
    }
    function listaAdj() {
      if (!st.adj.length) return '';
      return st.adj.map((a, i) => '<div class="pa-adjq"><span>' + (a.tipo === 'foto' ? '🖼️' : a.tipo === 'video' ? '🎥' : icoDoc(a.nombre)) + ' ' + esc(a.nombre) + ' <small>' + kb(a.bytes) + (a.error ? ' · ⚠️ ' + esc(a.error) : a.id ? '' : ' · subiendo ' + (a.pct || 0) + '%') + '</small></span>' +
        (a.id || a.error ? '<button class="bt sec" data-adjq="' + i + '" title="Quitar">✕</button>' : '') + (!a.id && !a.error ? '<i style="width:' + (a.pct || 0) + '%"></i>' : '') + '</div>').join('');
    }
    const repintarAdj = () => { const c = el.querySelector('#gcAdjList'); if (c) c.innerHTML = listaAdj(); };
    function subirAdj(f) {
      const it = { nombre: f.name || 'archivo', bytes: f.size, tipo: /^image\//.test(f.type) ? 'foto' : /^video\//.test(f.type) ? 'video' : 'doc', pct: 0 };
      const max = it.tipo === 'video' ? 150 : 25;
      if (st.adj.filter(a => !a.error).length >= 10) return toast('Máximo 10 archivos por comunicado');
      st.adj.push(it);
      if (f.size > max * 1048576) { it.error = 'máx. ' + max + ' MB'; return repintarAdj(); }
      repintarAdj();
      const x = new XMLHttpRequest();
      x.open('POST', '/api/personal/adjuntos?nombre=' + encodeURIComponent(it.nombre) + '&mime=' + encodeURIComponent(f.type || ''));
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      x.upload.onprogress = e => { if (e.lengthComputable) { it.pct = Math.round(e.loaded / e.total * 100); repintarAdj(); } };
      x.onload = () => { let r = {}; try { r = JSON.parse(x.responseText); } catch (e) {} if (r.ok) Object.assign(it, r.adjunto); else it.error = r.error || 'no se pudo subir'; repintarAdj(); };
      x.onerror = () => { it.error = 'sin conexión'; repintarAdj(); };
      x.send(f);
    }
    const url = (id, extra) => '/api/personal/docs/' + id + '/archivo' + (extra ? '?' + extra : '');

    async function cargar() {
      const r = await api('GET', '/api/personal');
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
      st.d = r;
      if (r.gestiona && st.tab === 'gest') await cargarGestion();
      pintar(); insignia();
    }
    async function cargarGestion() { const r = await api('GET', '/api/personal/gestion'); if (r.ok) st.g = r; else toast(r.error || 'No se pudo cargar la gestión'); }
    function insignia() {
      const d = st.d; if (!d) return;
      const sinLeer = d.comunicados.filter(c => !c.leido).length, porFirmar = d.documentos.filter(x => x.firma_tipo !== 'no' && !x.firmado).length;
      ctx.insignia('personal', sinLeer + porFirmar, porFirmar ? '' : 'amb');
    }

    function pintar() {
      const d = st.d;
      const sinLeer = d.comunicados.filter(c => !c.leido).length;
      const pend = d.documentos.filter(x => x.firma_tipo !== 'no' && !x.firmado);
      let h = '<div class="seg"><button data-tab="com" class="' + (st.tab === 'com' ? 'on' : '') + '">📢 Comunicados' + (sinLeer ? ' (' + sinLeer + ')' : '') + '</button>' +
        '<button data-tab="doc" class="' + (st.tab === 'doc' ? 'on' : '') + '">📄 Mis documentos' + (pend.length ? ' (' + pend.length + ')' : '') + '</button>' +
        (d.gestiona ? '<button data-tab="gest" class="' + (st.tab === 'gest' ? 'on' : '') + '">🗂️ Gestión</button>' : '') +
        (seg2 ? '<button data-tab="seg" class="' + (st.tab === 'seg' ? 'on' : '') + '">🔐 Mi seguridad</button>' : '') +
        '<button data-tab="wid" class="' + (st.tab === 'wid' ? 'on' : '') + '">📱 Widgets</button></div>';
      if (pend.length && st.tab !== 'gest' && st.tab !== 'seg' && st.tab !== 'wid') {
        h += '<div class="pa-firmar"><b>✍️ Tienes ' + (pend.length === 1 ? 'un documento' : pend.length + ' documentos') + ' por firmar</b>' +
          pend.map(x => '<div class="pa-doc"><span>' + esc(x.titulo) + '</span><button class="bt pri" data-firmar="' + x.id + '">Firmar</button></div>').join('') + '</div>';
      }
      if (st.tab === 'com') h += pintarComunicados();
      else if (st.tab === 'doc') h += pintarDocumentos();
      else if (st.tab === 'seg') h += pintarSeguridad();
      else if (st.tab === 'wid') h += pintarWidgets();
      else h += pintarGestion();
      el.innerHTML = h;
    }

    function pintarComunicados() {
      const cs = st.d.comunicados;
      if (!cs.length) return '<div class="vacio"><b>📭</b>Todavía no tienes comunicados.<br>Aquí te llegarán los avisos y novedades de la empresa.</div>';
      return cs.map(c => {
        const ab = st.abierto === c.id;
        return '<div class="pa-com' + (c.leido ? '' : ' nuevo') + '" data-com="' + c.id + '"><h4>' + (c.leido ? '' : '<span class="pt"></span>') + (c.tipo === 'documento' ? '📄 ' : '') + esc(c.titulo) + '</h4>' +
          '<small>' + fh(c.enviado) + (c.autor ? ' · ' + esc(c.autor) : '') + ((c.adjuntos || []).length ? ' · 📎 ' + c.adjuntos.length : '') + '</small>' +
          (ab ? '<div class="pa-cuerpo">' + (c.tipo === 'documento' ? '<p>Tienes un documento nuevo en <b>Mis documentos</b>.</p>' : '') + md(c.cuerpo) +
            adjHtml(c.adjuntos) + (c.doc_id ? '<button class="bt pri" data-irdoc="1">Ver mis documentos</button>' : '') + '</div>' : '') + '</div>';
      }).join('');
    }

    function filaDoc(x) {
      const firma = x.firma_tipo !== 'no';
      const et = !firma ? '' : x.firmado ? '<span class="pa-et ok">Firmado ' + fecha(x.firmado) + '</span>' : '<span class="pa-et pend">Por firmar</span>';
      return '<div class="pa-fila"><div class="pa-info"><b>' + esc(x.titulo) + '</b><small>' + fecha(x.creado) + ' · ' + kb(x.bytes) + et + '</small></div>' +
        (firma && !x.firmado ? '<button class="bt pri" data-firmar="' + x.id + '">Firmar</button>' : '') +
        '<a class="bt sec" href="' + url(x.id) + '" target="_blank" rel="noopener" title="Abrir">👁</a>' +
        '<a class="bt sec" href="' + url(x.id, 'descargar=1') + '" title="Descargar">⬇</a></div>';
    }
    function pintarDocumentos() {
      const d = st.d, cats = d.categorias;
      let h = '';
      const grupos = {};
      for (const x of d.documentos) (grupos[x.categoria] = grupos[x.categoria] || []).push(x);
      const orden = Object.keys(cats);
      for (const k of orden) {
        const xs = grupos[k] || [];
        const extra = k === 'firmado' && d.acuerdo ? '<div class="pa-fila"><div class="pa-info"><b>Acuerdo de uso de la App</b><small>Firmado ' + fecha(d.acuerdo.cuando) + '<span class="pa-et ok">Firmado</span></small></div><a class="bt sec" href="/api/acuerdo/pdf" title="Descargar">⬇</a></div>' : '';
        if (!xs.length && !extra) continue;
        h += '<div class="pa-cat">' + cats[k].i + ' ' + esc(cats[k].t) + '</div>' + extra + xs.map(filaDoc).join('');
      }
      if (!h) h = '<div class="vacio"><b>📂</b>Aún no tienes documentos.<br>Aquí aparecerán tus nóminas, contratos y demás papeles.</div>';
      return h + '<div class="ay-pie">Solo tú y administración podéis ver tus documentos. Pulsa 👁 para abrirlo y ⬇ para guardarlo en el móvil.</div>';
    }

    // ---------- Firma ----------
    function hojaFirma(id) {
      const x = st.d.documentos.find(y => y.id === id); if (!x) return;
      const textos = st.d.firmas;
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><h3>✍️ ' + esc(x.titulo) + '</h3><small style="color:var(--mut)">' + esc(textos[x.firma_tipo].t) + '</small>' +
        '<div class="pa-paso' + (x.visto ? ' hecho' : '') + '" id="pfP1"><span class="n">1</span><div style="flex:1"><b>Abre el documento y léelo</b><br><small>Se abre en otra pestaña; luego vuelve aquí.</small></div><a class="bt sec" id="pfAbrir" href="' + url(x.id) + '" target="_blank" rel="noopener">Abrir</a></div>' +
        '<div class="pa-paso"><span class="n">2</span><label class="pa-chk" style="flex:1"><input type="checkbox" id="pfAcepto"> ' + esc(textos[x.firma_tipo].texto) + '</label></div>' +
        '<div style="padding:10px 0"><b>3. Firma con el dedo</b><div class="pa-firma" style="margin-top:6px"><canvas id="pfCanvas"></canvas></div>' +
        '<div style="display:flex;gap:8px;margin-top:8px"><button class="bt sec" id="pfBorrar">Borrar</button><span style="flex:1"></span><button class="bt sec" id="pfCerrar">Cancelar</button><button class="bt pri" id="pfOk">Firmar</button></div></div>' +
        '<small style="color:var(--mut)">La firma se estampa en el documento con la fecha y la hora. ' + (st.d.email ? 'Recibirás la copia firmada en ' + esc(st.d.email) + '.' : 'La copia firmada queda en Mis documentos.') + '</small></div>';
      document.body.appendChild(capa);
      let visto = !!x.visto;
      capa.querySelector('#pfAbrir').addEventListener('click', () => { visto = true; setTimeout(() => capa.querySelector('#pfP1').classList.add('hecho'), 400); });
      const cv = capa.querySelector('#pfCanvas'), cx = cv.getContext('2d');
      let trazos = 0, abajo = false;
      const ajustar = () => { const r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1; cv.width = r.width * k; cv.height = r.height * k; cx.setTransform(k, 0, 0, k, 0, 0); cx.lineWidth = 2.4; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.strokeStyle = '#111'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, r.width, r.height); trazos = 0; };
      requestAnimationFrame(ajustar);
      const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      cv.addEventListener('pointerdown', e => { abajo = true; cv.setPointerCapture(e.pointerId); const [a, b] = pos(e); cx.beginPath(); cx.moveTo(a, b); e.preventDefault(); });
      cv.addEventListener('pointermove', e => { if (!abajo) return; const [a, b] = pos(e); cx.lineTo(a, b); cx.stroke(); trazos++; e.preventDefault(); });
      cv.addEventListener('pointerup', () => { abajo = false; }); cv.addEventListener('pointercancel', () => { abajo = false; });
      capa.querySelector('#pfBorrar').onclick = ajustar;
      const cerrar = () => capa.remove();
      capa.querySelector('#pfCerrar').onclick = cerrar;
      capa.addEventListener('click', e => { if (e.target === capa) cerrar(); });
      capa.querySelector('#pfOk').onclick = async () => {
        if (!visto) return toast('Primero abre y lee el documento');
        if (!capa.querySelector('#pfAcepto').checked) return toast('Marca la casilla');
        if (trazos < 15) return toast('Firma con el dedo en el recuadro');
        const c2 = document.createElement('canvas'); c2.width = 480; c2.height = Math.round(480 * cv.height / cv.width);
        c2.getContext('2d').drawImage(cv, 0, 0, c2.width, c2.height);
        const b = capa.querySelector('#pfOk'); b.disabled = true; b.textContent = 'Firmando…';
        const r = await api('POST', '/api/personal/docs/' + x.id + '/firmar', { acepto: true, firma: c2.toDataURL('image/png') });
        if (!r.ok) { b.disabled = false; b.textContent = 'Firmar'; return toast(r.error || 'No se pudo firmar'); }
        cerrar(); toast(r.enviado ? 'Firmado. Te hemos enviado la copia' + (r.email ? ' a ' + r.email : '') : 'Firmado. Lo tienes en Mis documentos');
        st.tab = 'doc'; cargar();
      };
    }

    // ---------- Gestión ----------
    function pintarGestion() {
      const g = st.g;
      if (!g) return '<div class="vacio">Cargando…</div>';
      let h = '<div class="seg">' + [['nuevo', '📢 Nuevo comunicado'], ['subir', '📤 Subir documento'], ['enviados', '📬 Enviados'], ['docs', '🗂️ Documentos']]
        .map(([k, t]) => '<button data-sub="' + k + '" class="' + (st.sub === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>';
      const users = (pref, todos) => '<div class="pa-users">' + (todos ? '<label><input type="checkbox" id="' + pref + 'Todos" checked> <b>Todos</b></label>' : '') +
        g.usuarios.map(u => '<label class="' + (u.email ? '' : 'sinmail') + '" title="' + esc(u.email || 'sin correo') + '"><input type="checkbox" class="' + pref + 'U" value="' + u.id + '"' + (todos ? ' checked disabled' : '') + '> ' + esc(u.nombre) + (u.email ? '' : ' ✉️✗') + '</label>').join('') + '</div>';
      if (st.sub === 'nuevo') {
        h += '<div class="pa-form"><label>Título</label><input type="text" id="gcTit" maxlength="150" placeholder="Ej.: Cierre del taller el 8 de diciembre">' +
          '<label>Texto <small style="font-weight:400;color:var(--mut)">(**negrita** y listas con «- »)</small></label><textarea id="gcTxt" placeholder="Hola a todos:…"></textarea>' +
          '<label>📎 Fotos, vídeos o documentos <small style="font-weight:400;color:var(--mut)">(opcional)</small></label>' +
          '<div class="pa-adjb"><label class="bt sec"><input type="file" id="gcFotos" accept="image/*,video/*" multiple class="fsel">📷 Fotos / vídeos</label>' +
          '<label class="bt sec"><input type="file" id="gcDocs" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,.csv,.zip,application/pdf" multiple class="fsel">📄 Documentos</label></div>' +
          '<div id="gcAdjList">' + listaAdj() + '</div>' +
          '<small style="color:var(--mut)">Hasta 10 archivos. Fotos y documentos hasta 25 MB; vídeos hasta 150 MB. Se ven en la app; por correo van adjuntas las fotos y documentos (si no pesan más de 15 MB en total) y los vídeos se abren en la app.</small>' +
          '<label>Para</label>' + users('gc', true) +
          '<label class="pa-chk"><input type="checkbox" id="gcMail" checked> Enviar también por correo a quien lo tenga puesto</label>' +
          '<label class="pa-chk"><input type="checkbox" id="gcProg"> Programar el envío</label><input type="datetime-local" id="gcCuando" class="hide">' +
          '<button class="bt pri" id="gcEnviar" style="padding:13px">Enviar comunicado</button>' +
          '<small style="color:var(--mut)">Llega a la app con aviso al móvil y, si se marca, al correo de cada uno, indicando que se envía desde la App. ✉️✗ = sin correo en su ficha.</small></div>';
      } else if (st.sub === 'subir') {
        h += '<div class="pa-form"><label>Archivo (PDF, o foto JPG/PNG del papel)</label><input type="file" id="gdArch" accept="application/pdf,image/jpeg,image/png">' +
          '<label>Título</label><input type="text" id="gdTit" maxlength="150" placeholder="Ej.: Nómina octubre 2026">' +
          '<label>Tipo de documento</label><select id="gdCat">' + Object.entries(g.categorias).filter(([k]) => k !== 'firmado').map(([k, c]) => '<option value="' + k + '">' + c.i + ' ' + esc(c.t) + '</option>').join('') + '</select>' +
          '<label>¿Hay que firmarlo?</label><select id="gdFirma">' + Object.entries(g.firmas).map(([k, f]) => '<option value="' + k + '">' + esc(f.t) + '</option>').join('') + '</select>' +
          '<label>Para</label>' + users('gd', false) +
          '<small style="color:var(--mut)">Si eliges a varios, cada uno recibe su copia (y firma la suya). Para nóminas, sube la de cada uno por separado.</small>' +
          '<label>Mensaje (opcional)</label><textarea id="gdMsg" style="min-height:70px"></textarea>' +
          '<label class="pa-chk"><input type="checkbox" id="gdMail" checked> Avisar también por correo (el documento no va adjunto, se abre en la app)</label>' +
          '<button class="bt pri" id="gdEnviar" style="padding:13px">Subir y avisar</button></div>';
      } else if (st.sub === 'enviados') {
        if (!g.comunicados.length) h += '<div class="vacio">Todavía no se ha enviado nada.</div>';
        h += g.comunicados.map(c => {
          const ab = st.abierto === 'g' + c.id;
          return '<div class="pa-com" data-gcom="' + c.id + '"><h4>' + (c.tipo === 'documento' ? '📄 ' : '📢 ') + esc(c.titulo) + '</h4><small>' +
            (c.estado === 'programado' ? '🕗 Programado para ' + fh(c.programado) : fh(c.enviado)) + ' · ' + esc(c.autor) + (c.estado === 'enviado' ? ' · leído ' + c.leidos + '/' + c.total : '') + (c.por_correo ? ' · ✉️' : '') + ((c.adjuntos || []).length ? ' · 📎 ' + c.adjuntos.length : '') + '</small>' +
            (ab ? '<div class="pa-cuerpo">' + (c.estado === 'programado' ? '<p>Saldrá a ' + (c.para_todos ? 'todos los usuarios activos' : c.total + ' personas') + '.</p>' : '') +
              (c.destinos.length ? '<div class="pa-dest">' + c.destinos.map(d => '<div><span>' + esc(d.nombre) + '</span><span>' + (d.leido ? '✅ leído ' + fh(d.leido) : '⏳ sin leer') + ' · ' + (d.correo ? '✉️ ' + esc(d.correo) : d.error ? '✉️✗ ' + esc(d.error) : c.por_correo ? '✉️ …' : '') + '</span></div>').join('') + '</div>' : '') +
              (c.tipo === 'comunicado' ? '<details style="margin-top:8px"><summary>Ver texto' + ((c.adjuntos || []).length ? ' y archivos' : '') + '</summary>' + md(c.cuerpo) + adjHtml(c.adjuntos) + '</details>' : '') +
              '<div class="seg-bot">' + (c.estado === 'programado' ? '<button class="bt pri" data-genviar="' + c.id + '">Enviar ahora</button><button class="bt sec" data-gborrar="' + c.id + '">Borrar</button>' :
                (c.destinos.some(d => d.error && d.error !== 'sin correo') ? '<button class="bt sec" data-genviar="' + c.id + '">Reintentar correos</button>' : '')) + '</div></div>' : '') + '</div>';
        }).join('');
      } else {
        const ds = g.documentos;
        if (!ds.length) h += '<div class="vacio">Todavía no se ha subido ningún documento.</div>';
        const porUser = {};
        for (const x of ds) (porUser[x.quien] = porUser[x.quien] || []).push(x);
        for (const [quien, xs] of Object.entries(porUser)) {
          h += '<div class="pa-cat">👤 ' + esc(quien) + '</div>' + xs.map(x => {
            const firma = x.firma_tipo !== 'no';
            const et = !firma ? '<span class="pa-et no">Sin firma</span>' : x.firmado ? '<span class="pa-et ok">Firmado ' + fh(x.firmado) + '</span>' : '<span class="pa-et pend">Por firmar' + (x.visto ? ' · abierto' : '') + '</span>';
            return '<div class="pa-fila"><div class="pa-info"><b>' + esc(x.titulo) + '</b><small>' + esc((g.categorias[x.categoria] || {}).t || '') + ' · ' + fecha(x.creado) + et + (x.enOneDrive ? ' · ☁️' : '') + '</small></div>' +
              (firma && !x.firmado ? '<button class="bt sec" data-grec="' + x.id + '" title="Recordar">🔔</button>' : '') +
              '<a class="bt sec" href="' + url(x.id) + '" target="_blank" rel="noopener" title="Abrir">👁</a>' +
              '<button class="bt sec" data-gdel="' + x.id + '" title="Quitar">🗑</button></div>';
          }).join('');
        }
        h += '<div class="pa-cat">✍️ Acuerdo de uso de la app</div>' + g.usuarios.map(u => '<div class="pa-fila"><div class="pa-info"><b>' + esc(u.nombre) + '</b><small>' + (u.acuerdo ? '<span class="pa-et ok">Firmado ' + fecha(u.acuerdo) + '</span>' : '<span class="pa-et pend">Aún no ha entrado</span>') + '</small></div></div>').join('');
        h += '<div class="ay-pie">☁️ = ya copiado a OneDrive (01_TALLERES REYMAN/PERSONAL TRABAJADORES/nombre). La copia se hace cada hora.</div>';
      }
      return h;
    }

    async function enviarComunicado() {
      const titulo = el.querySelector('#gcTit').value.trim(), cuerpo = el.querySelector('#gcTxt').value.trim();
      if (!titulo || !cuerpo) return toast('Escribe el título y el texto');
      const todos = el.querySelector('#gcTodos').checked;
      const destinos = todos ? 'todos' : [...el.querySelectorAll('.gcU:checked')].map(i => Number(i.value));
      if (!todos && !destinos.length) return toast('Elige a quién se envía');
      const prog = el.querySelector('#gcProg').checked ? el.querySelector('#gcCuando').value : '';
      if (el.querySelector('#gcProg').checked && !prog) return toast('Pon la fecha y hora del envío');
      if (st.adj.some(a => !a.id && !a.error)) return toast('Espera a que terminen de subir los archivos');
      const adjuntos = st.adj.filter(a => a.id).map(a => a.id);
      if (!confirm(prog ? '¿Programar el comunicado?' : '¿Enviar el comunicado a ' + (todos ? 'todos' : destinos.length + ' personas') + '?')) return;
      const b = el.querySelector('#gcEnviar'); b.disabled = true; b.textContent = 'Enviando…';
      const r = await api('POST', '/api/personal/comunicados', { titulo, cuerpo, destinos, correo: el.querySelector('#gcMail').checked, programado: prog ? new Date(prog).toISOString() : null, adjuntos });
      b.disabled = false; b.textContent = 'Enviar comunicado';
      if (!r.ok) return toast(r.error || 'No se pudo enviar');
      st.adj = [];
      toast(r.programado ? 'Programado' : 'Enviado a ' + r.destinatarios + (r.enviados ? ' · ' + r.enviados + ' correos' : '') + (r.fallos ? ' · ' + r.fallos + ' correos fallaron' : ''));
      st.sub = 'enviados'; await cargarGestion(); pintar();
    }
    async function subirDocumento() {
      const f = el.querySelector('#gdArch').files[0];
      if (!f) return toast('Elige el archivo');
      if (f.size > 12 * 1024 * 1024) return toast('Máximo 12 MB');
      const titulo = el.querySelector('#gdTit').value.trim() || f.name.replace(/\.[^.]+$/, '');
      const usuarios = [...el.querySelectorAll('.gdU:checked')].map(i => Number(i.value));
      if (!usuarios.length) return toast('Elige a quién va');
      const firma = el.querySelector('#gdFirma').value;
      if (!confirm('¿Subir «' + titulo + '» a ' + usuarios.length + (usuarios.length === 1 ? ' persona' : ' personas') + (firma !== 'no' ? ' para firmar' : '') + '?')) return;
      const b = el.querySelector('#gdEnviar'); b.disabled = true; b.textContent = 'Subiendo…';
      const base64 = await new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = ko; fr.readAsDataURL(f); });
      const r = await api('POST', '/api/personal/docs', { titulo, categoria: el.querySelector('#gdCat').value, firma, usuarios, mensaje: el.querySelector('#gdMsg').value, correo: el.querySelector('#gdMail').checked, nombre: f.name, tipo: f.type || (f.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : ''), base64 });
      b.disabled = false; b.textContent = 'Subir y avisar';
      if (!r.ok) return toast(r.error || 'No se pudo subir');
      toast('Subido' + (r.enviados ? ' · ' + r.enviados + ' avisados por correo' : ''));
      st.sub = 'docs'; await cargarGestion(); pintar();
    }

    const onClick = async e => {
      const t = e.target;
      const tab = t.closest('[data-tab]');
      if (tab) { st.tab = tab.dataset.tab; st.abierto = null; if (st.tab === 'gest' && !st.g) { pintar(); await cargarGestion(); } if (st.tab === 'seg') { pintar(); await cargarSeguridad(); } if (st.tab === 'wid') { st.widNuevo = null; pintar(); await cargarWidgets(); } pintar(); return; }
      if (t.id === 'wgScript') {
        const r = await fetch('/widget/Reyman-Widget.js', { cache: 'no-cache' }).then(x => x.ok ? x.text() : '').catch(() => '');
        if (!r) return toast('No se pudo cargar el script');
        return toast((await copiar(r)) ? 'Script copiado. Pégalo en Scriptable (+)' : 'No se pudo copiar: usa «Descargar»');
      }
      if (t.id === 'wgCrear') {
        const nombre = prompt('Nombre del dispositivo (para reconocerlo después):', /ipad/i.test(navigator.userAgent) ? 'iPad' : 'iPhone');
        if (nombre === null) return;
        const r = await api('POST', '/api/widget/codigos', { nombre }); if (!r.ok) return toast(r.error || 'Error');
        st.widNuevo = r.codigo; await cargarWidgets(); pintar();
        if (await copiar(r.codigo)) toast('Código creado y copiado');
        return;
      }
      if (t.id === 'wgCopiarCod') return toast((await copiar(st.widNuevo || '')) ? 'Código copiado' : 'Mantén pulsado el código para copiarlo');
      const wa = t.closest('[data-wganular]');
      if (wa) {
        if (!confirm('El widget de ese dispositivo dejará de actualizarse. ¿Anular el código?')) return;
        const r = await api('DELETE', '/api/widget/codigos/' + wa.dataset.wganular); toast(r.ok ? 'Código anulado' : r.error || 'Error');
        await cargarWidgets(); pintar(); return;
      }
      if (t.id === 'sgRec') {
        if (!confirm('Se crearán 8 códigos nuevos y los anteriores dejarán de valer. ¿Seguir?')) return;
        const r = await api('POST', '/api/2fa/recuperacion'); if (!r.ok) return toast(r.error || 'Error');
        const { mostrarRecuperacion } = await import('/mfa.js');
        return mostrarRecuperacion(el, r.recuperacion, { esc, toast }, async () => { await cargarSeguridad(); pintar(); });
      }
      if (t.id === 'sgCambiar') {
        if (!confirm('Vas a configurar de nuevo la verificación (nuevo móvil o nuevo método). Los códigos de recuperación actuales dejarán de valer. ¿Seguir?')) return;
        const r = await api('POST', '/api/2fa/cambiar'); if (!r.ok) return toast(r.error || 'Error');
        window.dispatchEvent(new Event('rey:mfa')); return;
      }
      if (t.id === 'sgOlvidar') { const r = await api('DELETE', '/api/2fa/dispositivos'); toast(r.ok ? 'Quitados: la próxima vez se pedirá el código' : r.error || 'Error'); await cargarSeguridad(); pintar(); return; }
      const sub = t.closest('[data-sub]'); if (sub) { st.sub = sub.dataset.sub; st.abierto = null; pintar(); return; }
      const fi = t.closest('[data-firmar]'); if (fi) { hojaFirma(Number(fi.dataset.firmar)); return; }
      if (t.closest('[data-irdoc]')) { st.tab = 'doc'; pintar(); return; }
      const aq = t.closest('[data-adjq]');
      if (aq) { const it = st.adj[Number(aq.dataset.adjq)]; if (!it) return; st.adj.splice(st.adj.indexOf(it), 1); repintarAdj(); if (it.id) api('DELETE', '/api/personal/adjuntos/' + it.id); return; }
      if (t.closest('a,button,input,label,select,textarea,details,video')) {
        if (t.id === 'gcEnviar') return enviarComunicado();
        if (t.id === 'gdEnviar') return subirDocumento();
        if (t.id === 'gcTodos') { el.querySelectorAll('.gcU').forEach(i => { i.disabled = t.checked; i.checked = t.checked; }); return; }
        if (t.id === 'gcProg') { el.querySelector('#gcCuando').classList.toggle('hide', !t.checked); return; }
        const ge = t.closest('[data-genviar]');
        if (ge) { if (!confirm('¿Enviarlo ahora?')) return; ge.disabled = true; const r = await api('POST', '/api/personal/comunicados/' + ge.dataset.genviar + '/enviar'); toast(r.ok ? 'Enviado · ' + r.enviados + ' correos' + (r.fallos ? ' · ' + r.fallos + ' fallaron' : '') : r.error || 'Error'); await cargarGestion(); pintar(); return; }
        const gb = t.closest('[data-gborrar]');
        if (gb) { if (!confirm('¿Borrar este comunicado programado?')) return; const r = await api('DELETE', '/api/personal/comunicados/' + gb.dataset.gborrar); toast(r.ok ? 'Borrado' : r.error || 'Error'); await cargarGestion(); pintar(); return; }
        const gr = t.closest('[data-grec]');
        if (gr) { gr.disabled = true; const r = await api('POST', '/api/personal/docs/' + gr.dataset.grec + '/recordar'); toast(r.ok ? 'Recordatorio enviado' + (r.correo ? ' (también por correo)' : '') : r.error || 'Error'); return; }
        const gd = t.closest('[data-gdel]');
        if (gd) { if (!confirm('¿Quitar este documento de su área personal? (La copia de OneDrive se conserva)')) return; const r = await api('DELETE', '/api/personal/docs/' + gd.dataset.gdel); toast(r.ok ? 'Quitado' : r.error || 'Error'); await cargarGestion(); pintar(); return; }
        return;
      }
      const com = t.closest('[data-com]');
      if (com) {
        const id = Number(com.dataset.com), c = st.d.comunicados.find(x => x.id === id);
        st.abierto = st.abierto === id ? null : id;
        if (c && !c.leido) { c.leido = new Date().toISOString(); api('POST', '/api/personal/comunicados/' + id + '/leido'); insignia(); }
        pintar(); return;
      }
      const gc = t.closest('[data-gcom]');
      if (gc) { const k = 'g' + gc.dataset.gcom; st.abierto = st.abierto === k ? null : k; pintar(); }
    };
    el.addEventListener('click', onClick);
    const onChange = e => { if (e.target.id === 'gcFotos' || e.target.id === 'gcDocs') { [...e.target.files].forEach(subirAdj); e.target.value = ''; } };
    el.addEventListener('change', onChange);
    // al volver de abrir un documento en otra pestaña, se refresca (queda marcado como abierto)
    const onVis = () => { if (!document.hidden && st.tab !== 'gest' && st.tab !== 'wid' && !document.querySelector('.pa-hoja')) cargar(); };
    document.addEventListener('visibilitychange', onVis);
    if ((location.hash || '').includes('doc')) st.tab = 'doc';
    if ((location.hash || '').includes('widget')) { st.tab = 'wid'; cargarWidgets().then(() => { if (st.d) pintar(); }); }
    await cargar().catch(() => toast('No se pudo cargar Mi área'));
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', onVis); document.querySelectorAll('.pa-hoja').forEach(x => x.remove()); } };
  }
};
