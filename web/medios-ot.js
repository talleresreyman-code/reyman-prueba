// Fotos y vídeos de una OT: hoja con la galería, subir desde la cámara o la galería, ver, enviar al cliente,
// marcar para el presupuesto y borrar. Las fotos se reducen en el móvil antes de subirlas; los vídeos (máx. 1 min) se comprimen en el servidor.
const MAX_LADO = 2048, CALIDAD = 0.85, MAX_SEG = 61;

function tipoDe(f) {
  if (f.type) return f.type.toLowerCase();
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp' })[ext] || '';
}

// Reduce la foto a 2048 px (JPEG). Si el navegador no la sabe abrir (p. ej. HEIC en Android), se sube tal cual.
async function reducir(f) {
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, MAX_LADO / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', CALIDAD));
    return b && b.size < f.size ? b : f;
  } catch (e) { return f; }
}

function duracionVideo(f) {
  return new Promise(res => {
    const v = document.createElement('video'); v.preload = 'metadata';
    const u = URL.createObjectURL(f);
    const fin = d => { URL.revokeObjectURL(u); res(d); };
    v.onloadedmetadata = () => fin(isFinite(v.duration) ? v.duration : null);
    v.onerror = () => fin(null);
    setTimeout(() => fin(null), 8000);
    v.src = u;
  });
}

function subir(ot, blob, tipo, alProgreso) {
  return new Promise(res => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/medios?ot=' + encodeURIComponent(ot));
    x.setRequestHeader('Content-Type', tipo);
    x.upload.onprogress = e => { if (e.lengthComputable) alProgreso(e.loaded / e.total); };
    x.onload = () => { let j; try { j = JSON.parse(x.responseText); } catch (e) { j = { ok: false, error: 'Respuesta no válida' }; } res(j); };
    x.onerror = () => res({ ok: false, error: 'Sin conexión: no se ha podido subir' });
    x.send(blob);
  });
}

export function crearMedios({ api, esc, toast, repintar }) {
  const st = { ot: null, info: null, lista: [], puedeEnviar: false, subiendo: [], ver: null, cargando: false };

  async function cargar() {
    if (!st.ot) return;
    const r = await api('GET', '/api/medios?ot=' + encodeURIComponent(st.ot));
    if (r.ok) { st.lista = r.medios; st.puedeEnviar = r.puedeEnviar; }
    st.cargando = false; repintar();
    // si hay vídeos preparándose, se vuelve a mirar en unos segundos
    if (st.lista.some(m => m.estado === 'procesando')) setTimeout(() => { if (st.ot) cargar(); }, 6000);
  }

  async function anadir(files) {
    const ot = st.ot;
    for (const f of files) {
      let tipo = tipoDe(f);
      const item = { nombre: f.name, pct: 0 };
      if (tipo.startsWith('video/')) {
        const d = await duracionVideo(f);
        if (d && d > MAX_SEG) { toast('«' + f.name + '» dura ' + Math.round(d) + ' s. El máximo es 1 minuto.'); continue; }
      } else if (!tipo.startsWith('image/')) { toast('«' + f.name + '» no es una foto ni un vídeo'); continue; }
      st.subiendo.push(item); repintar();
      let blob = f;
      if (tipo.startsWith('image/')) { blob = await reducir(f); if (blob !== f) tipo = 'image/jpeg'; }
      const r = await subir(ot, blob, tipo, p => { item.pct = Math.round(p * 100); const b = document.querySelector('[data-subida="' + st.subiendo.indexOf(item) + '"]'); if (b) b.style.width = item.pct + '%'; });
      st.subiendo.splice(st.subiendo.indexOf(item), 1);
      if (!r.ok) toast(r.error || 'No se pudo subir');
      else { toast(r.medio.tipo === 'video' ? '🎬 Vídeo subido. Se está preparando…' : '📷 Foto guardada'); try { navigator.vibrate && navigator.vibrate(50); } catch (e) {} }
      if (st.ot === ot) await cargar();
    }
  }

  const peso = b => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB';
  const cuando = d => new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  function miniatura(m, i) {
    const img = m.mini ? '<img src="' + m.mini + '" loading="lazy" alt="">' : '<span class="mtipo">' + (m.tipo === 'video' ? '🎬' : '📷') + '</span>';
    return '<button class="mfoto' + (m.estado !== 'listo' ? ' prep' : '') + '" data-mver="' + i + '">' + img +
      (m.tipo === 'video' ? '<i class="mplay">' + (m.estado === 'procesando' ? '⏳' : m.estado === 'error' ? '⚠️' : '▶') + '</i>' : '') +
      (m.presupuesto ? '<i class="mpre">📎</i>' : '') + (m.enviado ? '<i class="menv">✓</i>' : '') + '</button>';
  }

  function visor() {
    const m = st.lista[st.ver]; if (!m) return '';
    const cont = m.estado === 'procesando' ? '<div class="mvacio">⏳ El vídeo se está preparando. Tarda un poco…</div>'
      : m.estado === 'error' ? '<div class="mvacio">⚠️ No se pudo preparar este vídeo. Bórralo y súbelo otra vez.</div>'
      : m.tipo === 'video' ? '<video src="' + m.url + '" controls playsinline autoplay></video>' : '<img src="' + m.url + '" alt="">';
    return '<div class="mvisor"><div class="mv-top"><button class="bt sec" data-mcerrar="1">✕ Cerrar</button><span>' + (st.ver + 1) + ' de ' + st.lista.length + '</span>' +
      '<span class="mv-nav"><button class="bt sec" data-mpaso="-1"' + (st.ver ? '' : ' disabled') + '>‹</button><button class="bt sec" data-mpaso="1"' + (st.ver < st.lista.length - 1 ? '' : ' disabled') + '>›</button></span></div>' +
      '<div class="mv-cont">' + cont + '</div>' +
      '<div class="mv-info">' + esc(m.quien || '') + ' · ' + cuando(m.cuando) + ' · ' + peso(m.bytes) + (m.duracion ? ' · ' + Math.round(m.duracion) + ' s' : '') + (m.enviado ? ' · enviado al cliente ' + cuando(m.enviado) : '') +
      (m.nota ? '<div class="mv-nota">' + esc(m.nota) + '</div>' : '') + '</div>' +
      '<div class="mv-acc">' +
      '<button class="bt ' + (m.presupuesto ? 'ok' : 'sec') + '" data-mpre="1">📎 ' + (m.presupuesto ? 'En el presupuesto' : 'Para el presupuesto') + '</button>' +
      (st.puedeEnviar && m.estado === 'listo' ? '<button class="bt pri" data-menviar="1">💬 Enviar al cliente</button>' : '') +
      (m.estado === 'listo' ? '<button class="bt sec" data-mcompartir="1">↗ Compartir</button>' : '') +
      '<button class="bt sec" data-mnota="1">✏️ Nota</button>' +
      (m.borrable ? '<button class="bt sec mborrar" data-mborrar="1">🗑 Borrar</button>' : '') + '</div></div>';
  }

  function html() {
    if (!st.ot) return '';
    if (st.ver != null) return visor();
    const o = st.info || {};
    let h = '<div class="hoja-fondo" data-mcerrar="1"></div><div class="hoja"><div class="hoja-tit"><span class="plate">' + esc(o.mat || '—') + '</span><b>📷 Fotos y vídeos</b></div>' +
      // Botones separados: con «capture» el móvil y la tablet abren directamente la cámara
      // (en Android, un selector con «multiple» no ofrece la cámara)
      '<div class="madds"><label class="bt pri madd"><input type="file" accept="image/*" capture="environment" data-msubir="1" hidden>📷 Hacer foto</label>' +
      '<label class="bt pri madd"><input type="file" accept="video/*" capture="environment" data-msubir="1" hidden>🎥 Grabar vídeo</label>' +
      '<label class="bt sec madd"><input type="file" accept="image/*,video/*" multiple data-msubir="1" hidden>🖼️ Galería</label></div>' +
      '<div class="mayuda">Hasta 1 minuto por vídeo. Las fotos se reducen solas para que suban rápido.</div>';
    h += st.subiendo.map((s, i) => '<div class="msub"><span>⬆ ' + esc(s.nombre) + '</span><div class="tbarra"><i data-subida="' + i + '" style="width:' + s.pct + '%"></i></div></div>').join('');
    if (st.cargando && !st.lista.length) h += '<div class="vacio" style="padding:20px">Cargando…</div>';
    else if (!st.lista.length && !st.subiendo.length) h += '<div class="vacio" style="padding:20px"><b>📷</b>Todavía no hay fotos de este coche.</div>';
    else h += '<div class="mgrid">' + st.lista.map(miniatura).join('') + '</div>';
    return h + '<button class="bt sec" data-mcerrar="1" style="width:100%;margin-top:12px">Cerrar</button></div>';
  }

  async function enviar(m) {
    const r = await api('POST', '/api/medios/' + m.id + '/enviar');
    if (!r.ok) return toast(r.error || 'No se pudo');
    m.enviado = new Date().toISOString();
    const txt = 'Hola, le enviamos ' + (m.tipo === 'video' ? 'un vídeo' : 'una foto') + ' de su vehículo ' + (r.matricula || '') + ': ' + r.enlace + '\nTalleres Reyman';
    const tel = String(r.movil || '').replace(/\D/g, '');
    if (tel.length === 9) window.open('https://wa.me/34' + tel + '?text=' + encodeURIComponent(txt), '_blank');
    else if (navigator.share) navigator.share({ text: txt }).catch(() => {});
    else { try { await navigator.clipboard.writeText(txt); toast('El cliente no tiene móvil en GemiCar. Enlace copiado.'); } catch (e) { toast(r.enlace); } }
    repintar();
  }

  async function compartir(m) {
    try {
      const b = await fetch(m.url, { credentials: 'same-origin' }).then(x => x.blob());
      const f = new File([b], (st.info && st.info.mat || 'foto') + '_' + m.id + (m.tipo === 'video' ? '.mp4' : '.jpg'), { type: b.type });
      if (navigator.canShare && navigator.canShare({ files: [f] })) return await navigator.share({ files: [f] });
    } catch (e) { if (e && e.name === 'AbortError') return; }
    if (navigator.share) return navigator.share({ url: m.enlace }).catch(() => {});
    try { await navigator.clipboard.writeText(m.enlace); toast('Enlace copiado'); } catch (e) { toast(m.enlace); }
  }

  return {
    get abierto() { return !!st.ot; },
    abrir(ot, info) { st.ot = ot; st.info = info; st.lista = []; st.ver = null; st.cargando = true; repintar(); cargar(); },
    html,
    async cambio(e) {
      const t = e.target.closest('[data-msubir]'); if (!t) return false;
      const files = [...t.files]; t.value = '';
      if (files.length) await anadir(files);
      return true;
    },
    async click(e) {
      let t;
      if ((t = e.target.closest('[data-mcerrar]'))) { if (st.ver != null) st.ver = null; else { st.ot = null; } repintar(); return true; }
      if ((t = e.target.closest('[data-mver]'))) { st.ver = Number(t.dataset.mver); repintar(); return true; }
      if ((t = e.target.closest('[data-mpaso]'))) { st.ver = Math.max(0, Math.min(st.lista.length - 1, st.ver + Number(t.dataset.mpaso))); repintar(); return true; }
      const m = st.ver != null ? st.lista[st.ver] : null;
      if (!m) return !!e.target.closest('.hoja, .mvisor');
      if ((t = e.target.closest('[data-mpre]'))) { const r = await api('PATCH', '/api/medios/' + m.id, { presupuesto: !m.presupuesto }); if (r.ok) { m.presupuesto = !m.presupuesto; toast(m.presupuesto ? '📎 Irá con el presupuesto' : 'Quitada del presupuesto'); } else toast(r.error); repintar(); return true; }
      if ((t = e.target.closest('[data-menviar]'))) { await enviar(m); return true; }
      if ((t = e.target.closest('[data-mcompartir]'))) { await compartir(m); return true; }
      if ((t = e.target.closest('[data-mnota]'))) { const n = prompt('Nota para esta ' + (m.tipo === 'video' ? 'grabación' : 'foto') + ' (p. ej. «golpe en la aleta delantera»)', m.nota || ''); if (n == null) return true; const r = await api('PATCH', '/api/medios/' + m.id, { nota: n }); if (r.ok) m.nota = n.slice(0, 300); else toast(r.error); repintar(); return true; }
      if ((t = e.target.closest('[data-mborrar]'))) {
        if (!confirm('¿Borrar ' + (m.tipo === 'video' ? 'este vídeo' : 'esta foto') + '?')) return true;
        const r = await api('DELETE', '/api/medios/' + m.id);
        if (!r.ok) toast(r.error || 'No se pudo borrar'); else { st.lista.splice(st.ver, 1); st.ver = st.lista.length ? Math.min(st.ver, st.lista.length - 1) : null; toast('Borrada'); }
        repintar(); return true;
      }
      return !!e.target.closest('.hoja, .mvisor');
    }
  };
}
