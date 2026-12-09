// Piezas comunes de los Documentos del taller: la fila de un documento y la hoja para añadir o cambiar
// (se usan en la pestaña Documentos y desde la ficha de una OT en Taller).
export const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
export const fecha = s => new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
export const icono = m => /pdf/.test(m) ? '📄' : /image/.test(m) ? '🖼️' : /video/.test(m) ? '🎬' : /sheet|excel/.test(m) ? '📊' : /word/.test(m) ? '📝' : '📎';
export const urlDoc = (id, descargar) => '/api/biblioteca/' + id + '/archivo' + (descargar ? '?descargar=1' : '');
const nuevo = s => Date.now() - Date.parse(s) < 7 * 864e5;

export function filaDoc(x, esc, { conOT = true } = {}) {
  return '<div class="pa-fila"><span class="bi-ic">' + icono(x.mime) + '</span><div class="pa-info"><b>' + esc(x.titulo) + (nuevo(x.creado) ? ' <span class="pa-et pend">Nuevo</span>' : '') + '</b>' +
    '<small>' + (conOT && x.ot ? '🧾 OT ' + esc(x.ot.num) + (x.ot.mat ? ' · ' + esc(x.ot.mat) : '') + ' · ' : '') + (x.marca ? '🚗 ' + esc(x.marca) + ' · ' : '') + esc(x.autor || '—') + ' · ' + fecha(x.creado) + ' · ' + kb(x.bytes) + '</small>' +
    (x.descripcion ? '<small class="bi-desc">' + esc(x.descripcion) + '</small>' : '') + '</div><div class="bi-bts">' +
    '<a class="bt pri" href="' + urlDoc(x.id) + '" target="_blank" rel="noopener">👁 Abrir</a>' +
    '<a class="bt sec" href="' + urlDoc(x.id, 1) + '" title="Descargar">⬇</a>' +
    (x.puedeQuitar ? '<button class="bt sec" data-bieditar="' + x.id + '" title="Cambiar">✏️</button><button class="bt sec" data-biquitar="' + x.id + '" title="Quitar">🗑</button>' : '') + '</div></div>';
}

// Hoja para añadir (doc = null) o cambiar un documento. otFija: la OT desde la que se abre (ya elegida).
// Devuelve una promesa que se resuelve a true si se ha guardado.
export function hojaDocumento({ api, toast, esc }, { doc = null, categorias, ots = [], otFija = null }) {
  return new Promise(resolve => {
    const capa = document.createElement('div'); capa.className = 'pa-hoja';
    const otSel = doc ? (doc.ot ? doc.ot.id : '') : (otFija ? otFija.id : '');
    // si la OT del documento ya no está abierta, se mantiene en la lista
    const lista = ots.slice();
    if (doc && doc.ot && !lista.some(o => o.id === doc.ot.id)) lista.unshift({ id: doc.ot.id, num: doc.ot.num, mat: doc.ot.mat, veh: '(cerrada)' });
    capa.innerHTML = '<div><h3>' + (doc ? '✏️ Cambiar documento' : '➕ Añadir documento') + '</h3><div class="pa-form" style="border:0;padding:0">' +
      (doc ? '' : '<label>Archivo</label><div class="madds bi-madds"><label class="bt pri madd"><input type="file" id="biArch" accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.txt,video/mp4" class="fsel">📎 Elegir archivo</label>' +
        '<label class="bt sec madd"><input type="file" id="biFoto" accept="image/*" capture="environment" class="fsel">📷 Foto de un papel</label></div><small id="biElegido" style="color:var(--mut)">PDF, foto, Word, Excel, texto o vídeo MP4 · máximo 25 MB</small>') +
      '<label>Título</label><input type="text" id="biTit" maxlength="150" value="' + esc(doc ? doc.titulo : '') + '" placeholder="Ej.: Esquema cierre centralizado Golf VII">' +
      '<label>Tipo</label><select id="biCat">' + Object.entries(categorias).map(([k, c]) => '<option value="' + k + '"' + ((doc ? doc.categoria : (otFija ? 'esquemas' : 'manuales')) === k ? ' selected' : '') + '>' + c.i + ' ' + esc(c.t) + '</option>').join('') + '</select>' +
      '<label>Asociar a una OT (opcional)</label>' +
      (otFija && !doc ? '<div class="bi-otfija">🧾 OT ' + esc(otFija.num) + ' · ' + esc(otFija.mat || '') + ' ' + esc(otFija.veh || '') + '</div>'
        : '<select id="biOt"><option value="">— Ninguna (documento general) —</option>' + lista.map(o => '<option value="' + esc(o.id) + '"' + (o.id === otSel ? ' selected' : '') + '>OT ' + esc(o.num) + ' · ' + esc(o.mat) + ' ' + esc(o.veh) + '</option>').join('') + '</select>') +
      '<label>Marca / modelo (opcional)</label><input type="text" id="biMarca" maxlength="80" value="' + esc(doc ? doc.marca : (otFija ? otFija.veh || '' : '')) + '" placeholder="Ej.: Volkswagen Golf VII 2.0 TDI">' +
      '<label>Nota (opcional)</label><textarea id="biDesc" style="min-height:70px" maxlength="1000" placeholder="Para qué sirve, página importante…">' + esc(doc ? doc.descripcion : '') + '</textarea>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt sec" id="biCerrar">Cancelar</button><button class="bt pri" id="biOk">' + (doc ? 'Guardar' : 'Subir') + '</button></div></div></div>';
    document.body.appendChild(capa);
    let archivo = null;
    const elegir = e => { const f = e.target.files[0]; if (!f) return; if (f.size > 25 * 1024 * 1024) { toast('Máximo 25 MB'); return; } archivo = f; capa.querySelector('#biElegido').textContent = '✔ ' + f.name + ' · ' + kb(f.size); const t = capa.querySelector('#biTit'); if (!t.value) t.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 150); };
    capa.querySelectorAll('#biArch,#biFoto').forEach(i => i.addEventListener('change', elegir));
    const cerrar = ok => { capa.remove(); resolve(!!ok); };
    capa.querySelector('#biCerrar').onclick = () => cerrar(false);
    capa.addEventListener('click', e => { if (e.target === capa) cerrar(false); });
    capa.querySelector('#biOk').onclick = async () => {
      const selOt = capa.querySelector('#biOt');
      const datos = { titulo: capa.querySelector('#biTit').value.trim(), categoria: capa.querySelector('#biCat').value, marca: capa.querySelector('#biMarca').value.trim(), descripcion: capa.querySelector('#biDesc').value.trim(),
        ot_id: selOt ? selOt.value : (otFija ? otFija.id : '') };
      const b = capa.querySelector('#biOk'); b.disabled = true; b.textContent = doc ? 'Guardando…' : 'Subiendo…';
      let r;
      if (doc) r = await api('PATCH', '/api/biblioteca/' + doc.id, datos);
      else {
        if (!archivo) { b.disabled = false; b.textContent = 'Subir'; return toast('Elige el archivo'); }
        const base64 = await new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = ko; fr.readAsDataURL(archivo); });
        r = await api('POST', '/api/biblioteca', Object.assign(datos, { nombre: archivo.name || 'foto.jpg', tipo: archivo.type, base64 })).catch(() => ({ ok: false, error: 'Sin conexión' }));
      }
      if (!r.ok) { b.disabled = false; b.textContent = doc ? 'Guardar' : 'Subir'; return toast(r.error || 'No se pudo'); }
      toast(doc ? 'Guardado' : (datos.ot_id ? 'Subido y asociado a la OT' : 'Subido. Ya lo puede ver todo el taller'));
      cerrar(true);
    };
  });
}

// Quitar un documento (con confirmación). Devuelve true si se ha quitado.
export async function quitarDocumento({ api, toast }, x) {
  if (!confirm('¿Quitar «' + (x ? x.titulo : '') + '» de los documentos del taller?')) return false;
  const r = await api('DELETE', '/api/biblioteca/' + x.id);
  toast(r.ok ? 'Quitado' : r.error || 'No se pudo');
  return !!r.ok;
}

// Hoja con los documentos de una OT (desde la ficha del coche en Taller). o: { id, num, mat, marca, modelo }
export async function abrirDocsOT(ctx, o, alCambiar) {
  const { api, toast, esc } = ctx;
  const capa = document.createElement('div'); capa.className = 'pa-hoja';
  document.body.appendChild(capa);
  const otFija = { id: String(o.id), num: String(o.num || '').replace(/^1-A-/, ''), mat: o.mat || '', veh: [o.marca, o.modelo].filter(Boolean).join(' ') };
  let d = null, cambiado = false;
  const cerrar = () => { capa.remove(); if (cambiado && alCambiar) alCambiar(); };
  async function cargar() {
    capa.innerHTML = '<div><div class="vacio">Cargando…</div></div>';
    d = await api('GET', '/api/biblioteca?ot=' + encodeURIComponent(otFija.id)).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!d.ok) { capa.innerHTML = '<div><div class="vacio"><b>⚠️</b>' + esc(d.error || 'No se pudo cargar') + '</div><button class="bt sec" data-bicerrar="1" style="width:100%">Cerrar</button></div>'; return; }
    capa.innerHTML = '<div><h3>📚 Documentos de la OT ' + esc(otFija.num) + '</h3><small style="color:var(--mut)">' + esc(otFija.mat + ' ' + otFija.veh) + '</small>' +
      '<div style="margin:12px 0">' + (d.documentos.length ? d.documentos.map(x => filaDoc(x, esc, { conOT: false })).join('') : '<div class="vacio" style="padding:16px"><b>📂</b>Esta OT no tiene documentos.</div>') + '</div>' +
      '<button class="bt pri" data-bianadir="1" style="width:100%;padding:13px">➕ Añadir documento a esta OT</button>' +
      '<button class="bt sec" data-bicerrar="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
  }
  capa.addEventListener('click', async e => {
    if (e.target === capa) return cerrar();
    const t = e.target.closest('[data-bicerrar],[data-bianadir],[data-bieditar],[data-biquitar]'); if (!t) return;
    if (t.dataset.bicerrar) return cerrar();
    if (t.dataset.bianadir) { if (await hojaDocumento(ctx, { categorias: d.categorias, ots: d.ots, otFija })) { cambiado = true; cargar(); } return; }
    const x = d.documentos.find(y => y.id === Number(t.dataset.bieditar || t.dataset.biquitar));
    if (t.dataset.bieditar) { if (await hojaDocumento(ctx, { doc: x, categorias: d.categorias, ots: d.ots })) { cambiado = true; cargar(); } return; }
    if (t.dataset.biquitar && await quitarDocumento(ctx, x)) { cambiado = true; cargar(); }
  });
  cargar();
}
