// Verificación en dos pasos (administración y oficina): pantalla para configurarla la primera vez
// (app de autenticación o correo, y códigos de recuperación) y para verificar el acceso en un dispositivo nuevo.
export function mostrarMfa(el, modo, { api, esc, toast, salir }) {
  return new Promise(resolve => {
    let est = null, metodo = null, cfg = null;
    const movil = /iphone|ipad|android/i.test(navigator.userAgent);
    const campo = (id, ph) => '<input id="' + id + '" class="mfa-cod" inputmode="numeric" autocomplete="one-time-code" maxlength="9" placeholder="' + (ph || '000000') + '">';
    const recordar = '<label class="pa-chk mfa-rec"><input type="checkbox" id="mfRec" checked> No volver a pedirlo en este dispositivo durante 30 días</label>';
    const pie = '<div class="mfa-pie"><button class="bt sec" id="mfSalir">Salir</button></div>';

    async function cargar() {
      const r = await api('GET', '/api/2fa');
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'Error') + '</div>'; return; }
      est = r;
      if (!r.pendiente) return resolve();
      r.configurado ? pintarVerificar() : pintarElegir();
    }

    // ---------- Verificar ----------
    function pintarVerificar(conRec) {
      el.innerHTML = '<div class="mfa"><div class="mfa-ic">🔐</div><h2>Verificación en dos pasos</h2>' +
        (est.bloqueado ? '<div class="ay-ojo">⛔ Demasiados intentos. Espera 15 minutos.</div>' : '') +
        (conRec ? '<p>Escribe uno de tus <b>códigos de recuperación</b> (8 caracteres, p. ej. A1B2-C3D4). Cada código solo sirve una vez.</p>' + campo('mfCod', 'XXXX-XXXX')
          : est.metodo === 'correo' ? '<p>Te enviamos un código de 6 números a <b>' + esc(est.email) + '</b>.</p>' + campo('mfCod') + '<button class="bt sec" id="mfMail">Enviar el código</button>'
            : '<p>Abre tu app de autenticación y escribe el código de 6 números de <b>App Talleres Reyman</b>.</p>' + campo('mfCod')) +
        recordar + '<button class="bt pri mfa-ok" id="mfOk">Verificar</button>' +
        '<div class="mfa-alt">' +
        (est.metodo !== 'correo' && est.tieneEmail && !conRec ? '<button class="lnk" id="mfMail">📧 Enviarme el código al correo (' + esc(est.email) + ')</button>' : '') +
        (!conRec ? '<button class="lnk" id="mfUsarRec">🗝️ Usar un código de recuperación</button>' : '<button class="lnk" id="mfVolver">← Volver</button>') +
        '</div><small class="mfa-nota">¿Has perdido el móvil y los códigos? Pide a administración que reinicie tu verificación.</small>' + pie + '</div>';
      enfocar();
      if (est.metodo === 'correo' && !conRec && !pintarVerificar.enviado) { pintarVerificar.enviado = true; enviarMail(); }
    }
    async function enviarMail() {
      const r = await api('POST', '/api/2fa/correo');
      toast(r.ok ? 'Código enviado a ' + r.email : r.error || 'No se pudo enviar');
    }
    async function verificar() {
      const codigo = (el.querySelector('#mfCod').value || '').trim();
      if (!codigo) return toast('Escribe el código');
      const b = el.querySelector('#mfOk'); b.disabled = true;
      const r = await api('POST', '/api/2fa/verificar', { codigo, recordar: el.querySelector('#mfRec').checked });
      b.disabled = false;
      if (!r.ok) { el.querySelector('#mfCod').value = ''; enfocar(); return toast(r.error || 'Código incorrecto'); }
      if (r.quedan !== undefined) toast(r.quedan <= 2 ? 'Te quedan ' + r.quedan + ' códigos de recuperación. Genera otros en Ajustes → Mi seguridad.' : 'Código de recuperación usado');
      resolve();
    }

    // ---------- Configurar ----------
    function pintarElegir() {
      el.innerHTML = '<div class="mfa"><div class="mfa-ic">🔐</div><h2>Activa la verificación en dos pasos</h2>' +
        '<p>Como tienes acceso a datos del personal (nóminas, contratos, usuarios…), además del PIN la app te pedirá un código de 6 números cuando entres desde un dispositivo nuevo. Así, aunque alguien vea tu PIN, no puede entrar.</p>' +
        '<button class="mfa-op" data-met="totp"><b>📱 App de autenticación</b><span>Recomendado. Google Authenticator o Microsoft Authenticator (gratis). Funciona sin cobertura.</span></button>' +
        '<button class="mfa-op" data-met="correo"' + (est.tieneEmail ? '' : ' disabled') + '><b>📧 Código por correo</b><span>' + (est.tieneEmail ? 'Te llega a ' + esc(est.email) + ' cada vez que entres en un dispositivo nuevo.' : 'No tienes correo en tu ficha.') + '</span></button>' +
        pie + '</div>';
    }
    async function elegir(m) {
      metodo = m;
      if (m === 'totp') {
        const r = await api('POST', '/api/2fa/configurar/app');
        if (!r.ok) return toast(r.error || 'Error');
        cfg = r;
        el.innerHTML = '<div class="mfa"><h2>📱 App de autenticación</h2>' +
          '<ol class="mfa-pasos"><li>Instala <b>Google Authenticator</b> o <b>Microsoft Authenticator</b> en tu móvil (App Store o Google Play).</li>' +
          (movil ? '<li>Pulsa este botón para añadir la cuenta en la app:<br><a class="bt pri" href="' + esc(r.uri) + '">➕ Añadir a mi app de autenticación</a><br><small>Si no se abre, en la app elige «Introducir clave de configuración» y copia esta clave:</small><div class="mfa-clave">' + esc(r.secreto) + '</div><small>O escanea el código QR desde otro móvil:</small><div class="mfa-qr">' + r.qr + '</div></li>'
            : '<li>En la app, pulsa «+» y escanea este código:<div class="mfa-qr">' + r.qr + '</div><small>¿No puedes escanearlo? Elige «Introducir clave de configuración» y escribe:</small><div class="mfa-clave">' + esc(r.secreto) + '</div></li>') +
          '<li>Escribe el código de 6 números que aparece en la app para <b>App Talleres Reyman</b>:</li></ol>' + campo('mfCod') + recordar +
          '<button class="bt pri mfa-ok" id="mfConf">Activar</button><div class="mfa-alt"><button class="lnk" id="mfOtro">← Elegir otra forma</button></div>' + pie + '</div>';
      } else {
        const r = await api('POST', '/api/2fa/configurar/correo');
        if (!r.ok) return toast(r.error || 'No se pudo enviar');
        el.innerHTML = '<div class="mfa"><h2>📧 Código por correo</h2><p>Te hemos enviado un código de 6 números a <b>' + esc(r.email) + '</b>. Escríbelo aquí para activar esta forma de verificación.</p>' +
          campo('mfCod') + recordar + '<button class="bt pri mfa-ok" id="mfConf">Activar</button><div class="mfa-alt"><button class="lnk" id="mfReenv">Reenviar el código</button><button class="lnk" id="mfOtro">← Elegir otra forma</button></div>' + pie + '</div>';
      }
      enfocar();
    }
    async function confirmar() {
      const codigo = (el.querySelector('#mfCod').value || '').trim();
      if (!/^\d{6}$/.test(codigo.replace(/\s/g, ''))) return toast('El código tiene 6 números');
      const b = el.querySelector('#mfConf'); b.disabled = true;
      const r = await api('POST', '/api/2fa/configurar/confirmar', { metodo, codigo, recordar: el.querySelector('#mfRec').checked });
      b.disabled = false;
      if (!r.ok) { el.querySelector('#mfCod').value = ''; enfocar(); return toast(r.error || 'Código incorrecto'); }
      mostrarRecuperacion(el, r.recuperacion, { esc, toast }, resolve);
    }

    function enfocar() { const i = el.querySelector('#mfCod'); if (i) setTimeout(() => i.focus(), 50); }
    const onClick = e => {
      const t = e.target.closest('button,a'); if (!t) return;
      if (t.id === 'mfSalir') return salir();
      if (t.id === 'mfOk') return verificar();
      if (t.id === 'mfConf') return confirmar();
      if (t.id === 'mfMail' || t.id === 'mfReenv') return t.id === 'mfReenv' ? elegir('correo') : enviarMail();
      if (t.id === 'mfUsarRec') return pintarVerificar(true);
      if (t.id === 'mfVolver') return pintarVerificar(false);
      if (t.id === 'mfOtro') return pintarElegir();
      if (t.dataset.met) return elegir(t.dataset.met);
    };
    const onKey = e => { if (e.key === 'Enter' && e.target.id === 'mfCod') { const b = el.querySelector('#mfOk,#mfConf'); if (b) b.click(); } };
    el.addEventListener('click', onClick); el.addEventListener('keydown', onKey);
    const fin = resolve; resolve = () => { el.removeEventListener('click', onClick); el.removeEventListener('keydown', onKey); fin(); };
    cargar();
  });
}

// Códigos de recuperación: se enseñan una sola vez
export function mostrarRecuperacion(el, codigos, { esc, toast }, listo) {
  const txt = 'Códigos de recuperación · App Talleres Reyman\n' + codigos.join('\n') + '\nCada código sirve una sola vez.';
  el.innerHTML = '<div class="mfa"><div class="mfa-ic">🗝️</div><h2>Guarda tus códigos de recuperación</h2>' +
    '<p>Si pierdes el móvil o no te llega el correo, podrás entrar con uno de estos códigos. <b>Cada uno sirve una sola vez</b> y no se volverán a mostrar.</p>' +
    '<div class="mfa-codigos">' + codigos.map(c => '<code>' + esc(c) + '</code>').join('') + '</div>' +
    '<div class="seg-bot"><button class="bt sec" id="mrCopiar">📋 Copiar</button><button class="bt sec" id="mrBajar">⬇ Descargar</button></div>' +
    '<small class="mfa-nota">Guárdalos fuera del móvil: en papel, en tu gestor de contraseñas o en tu correo.</small>' +
    '<button class="bt pri mfa-ok" id="mrOk">Ya los he guardado</button></div>';
  el.querySelector('#mrCopiar').onclick = () => { try { navigator.clipboard.writeText(txt).then(() => toast('Copiados'), () => toast('No se pudo copiar')); } catch (e) { toast('No se pudo copiar'); } };
  el.querySelector('#mrBajar').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = 'codigos-recuperacion-app-reyman.txt'; a.click(); };
  el.querySelector('#mrOk').onclick = () => { if (confirm('¿Seguro que los has guardado? No se volverán a mostrar.')) listo(); };
}
