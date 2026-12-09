// Registros del taller: garantías, coches de cortesía, residuos, cargas de aire acondicionado y Libro Taller (DGT).
// Cada pestaña sale solo si está encendida en Ajustes → Registros del taller y el usuario tiene permiso.
import { botonWacom } from '../firma-wacom.js';
import { leer, guardar } from '../lib.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dia = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
const hm = iso => iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const kg = g => (Number(g || 0) / 1000).toLocaleString('es-ES', { maximumFractionDigits: 3 }) + ' kg';
const COMB = n => '▮'.repeat(n) + '▯'.repeat(8 - n) + ' ' + n + '/8';
const PEST = [['garantias', '🔁 Garantías'], ['cortesia', '🚙 Cortesía'], ['gases', '❄️ Aire acond.'], ['residuos', '♻️ Residuos'], ['libro', '📕 Libro Taller']];

function reducir(file, max = 1400) {
  return new Promise((ok, ko) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', 0.8)); };
    img.onerror = ko; img.src = url;
  });
}
const leerArchivo = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(f); });

// Recuadro de firma con el dedo
function padFirma(cv) {
  const st = { firmado: false };
  const dpr = window.devicePixelRatio || 1; cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  let dib = false; const pos = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  cv.addEventListener('pointerdown', e => { dib = true; cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); e.preventDefault(); });
  cv.addEventListener('pointermove', e => { if (!dib) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); st.firmado = true; e.preventDefault(); });
  const fin = () => { dib = false; }; cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
  st.borrar = () => { g.clearRect(0, 0, cv.width, cv.height); st.firmado = false; };
  st.png = () => cv.toDataURL('image/png');
  return st;
}

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    let otParaPrestar = null;
    let info = null, pest = leer('reg_pest') || 'garantias', estG = 'detectada', anoG = new Date().getFullYear(), libroR = { desde: hoyISO().slice(0, 8) + '01', hasta: hoyISO(), q: '' };
    if (ctx.subruta && PEST.some(p => p[0] === ctx.subruta)) pest = ctx.subruta;
    // 30/11/2026: acceso directo desde la ficha de la OT («🚙 Prestar coche de cortesía»): llega la OT para rellenar el préstamo
    let otPendiente = null;
    try { otPendiente = JSON.parse(sessionStorage.getItem('rey_cort_ot') || 'null'); sessionStorage.removeItem('rey_cort_ot'); } catch (e) { }
    if (otPendiente) pest = 'cortesia';

    const hoja = html => { const c = document.createElement('div'); c.className = 'pa-hoja'; c.innerHTML = '<div>' + html + '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cerrar</button></div>'; document.body.appendChild(c);
      c.addEventListener('click', e => { if (e.target === c || e.target.closest('[data-cerrar]')) c.remove(); }); return c; };
    const v = (c, id) => { const x = c.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };

    async function cargar() {
      info = await api('GET', '/api/registros');
      if (!info.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(info.error || 'No se pudo cargar') + '</div>'; return; }
      const vis = PEST.filter(p => info.secciones[p[0]]);
      if (!vis.length) { el.innerHTML = '<div class="vacio"><b>🗂️</b>No hay ningún registro encendido. Se activan en Ajustes → Registros del taller.</div>'; return; }
      if (!vis.some(p => p[0] === pest)) pest = vis[0][0];
      el.innerHTML = '<div class="seg co-tabs">' + vis.map(([k, t]) => '<button data-pest="' + k + '" class="' + (pest === k ? 'on' : '') + '">' + t + (k === 'garantias' && info.n.garantias ? ' · ' + info.n.garantias : '') + '</button>').join('') + '</div><div id="rgC"><div class="vacio">Cargando…</div></div>';
      pintar();
    }
    const cuerpo = () => el.querySelector('#rgC');
    async function pintar() {
      const c = cuerpo(); if (!c) return;
      c.innerHTML = '<div class="vacio">Cargando…</div>';
      try { await ({ garantias, cortesia, gases, residuos, libro })[pest](c); } catch (e) { c.innerHTML = '<div class="vacio">⚠️ ' + esc(e.message || 'Error') + '</div>'; }
    }

    // ---------- Garantías ----------
    async function garantias(c) {
      const d = await api('GET', '/api/registros/garantias?estado=' + estG);
      if (!d.ok) throw new Error(d.error);
      c.innerHTML = '<div class="co-kpi"><div><span>Por decidir</span><b>' + d.resumen.detectadas + '</b></div><div><span>Garantías este año</span><b>' + d.resumen.garantiasAno + '</b></div><div><span>Coste este año</span><b>' + eur(d.resumen.costeAno) + '</b></div></div>' +
        '<div class="seg" style="margin:8px 0">' + [['detectada', 'Por decidir'], ['garantia', 'Garantías'], ['no_garantia', 'No eran'], ['todas', 'Todas']].map(([k, t]) => '<button data-estg="' + k + '" class="' + (estG === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div>' +
        '<small style="color:var(--mut);display:block;margin-bottom:8px">La app avisa cuando un coche vuelve antes del plazo de garantía (por defecto 3 meses o 2.000 km) de una OT con mano de obra. Tú decides si es garantía.</small>' +
        '<div class="lista">' + (d.garantias.length ? d.garantias.map(g => '<div class="fila" style="align-items:flex-start"><span style="font-size:20px">' + ({ detectada: '🔁', garantia: '🛡️', no_garantia: '➖' }[g.estado]) + '</span><div class="n"><b>' + esc(g.matricula) + ' · ' + esc(g.vehiculo) + '</b>' +
          '<small>OT ' + esc(g.ot) + ' (' + dia(g.entrada) + ')' + (g.cliente ? ' · ' + esc(g.cliente) : '') + ' · vuelve a los ' + g.dias + ' días' + (g.km != null ? ' / ' + Number(g.km).toLocaleString('es-ES') + ' km' : '') + '</small>' +
          (g.averia ? '<small>Ahora: ' + esc(g.averia) + '</small>' : '') + '<small>Antes (OT ' + esc(g.anterior.ot) + ', ' + dia(g.anterior.fecha) + '): ' + esc(g.anterior.trabajos.join(' · ') || '—') + '</small>' +
          (g.estado !== 'detectada' ? '<small><b>' + (g.estado === 'garantia' ? 'Garantía' : 'No es garantía') + '</b>' + (g.motivo ? ': ' + esc(g.motivo) : '') + (g.coste ? ' · coste ' + eur(g.coste) : '') + (g.quien ? ' · ' + esc(g.quien) : '') + '</small>' : '') + '</div>' +
          (info.puede.gestionar ? '<button class="bt sec" data-gar="' + g.id + '">' + (g.estado === 'detectada' ? 'Decidir' : 'Cambiar') + '</button>' : '') + '</div>').join('') : '<div class="vacio">Nada por aquí.</div>') + '</div>';
      c._g = d.garantias;
    }
    function hojaGarantia(g) {
      const h = hoja('<h3>🔁 ' + esc(g.matricula) + ' · OT ' + esc(g.ot) + '</h3><div class="form"><label>¿Es garantía?<select id="gE"><option value="garantia"' + (g.estado === 'garantia' ? ' selected' : '') + '>Sí, es garantía</option><option value="no_garantia"' + (g.estado === 'no_garantia' ? ' selected' : '') + '>No, es otra avería</option><option value="detectada">Aún no lo sé</option></select></label>' +
        '<label>Qué falló / por qué<input id="gM" value="' + esc(g.motivo) + '" placeholder="Ej.: pastillas mal montadas, pieza defectuosa (reclamar al proveedor)"></label><label>Coste para el taller (€)<input id="gC" inputmode="decimal" value="' + (g.coste || '') + '"></label>' +
        '<label>Nota<input id="gN" value="' + esc(g.nota) + '"></label><button class="bt pri" data-ok="1" style="width:100%">Guardar</button></div>');
      h.addEventListener('click', async e => {
        if (!e.target.closest('[data-ok]')) return;
        const r = await api('POST', '/api/registros/garantias/' + g.id, { estado: v(h, 'gE'), motivo: v(h, 'gM'), coste: v(h, 'gC'), nota: v(h, 'gN') });
        if (!r.ok) return toast(r.error, 'error'); h.remove(); toast('Guardado'); cargar();
      });
    }

    // ---------- Cortesía ----------
    async function cortesia(c) {
      const d = await api('GET', '/api/registros/cortesia');
      if (!d.ok) throw new Error(d.error);
      c._d = d;
      c.innerHTML = (info.puede.gestionar ? '<div class="cj-bts"><button class="bt sec" data-coche="0">➕ Añadir coche</button></div>' : '') +
        '<div class="lista">' + (d.coches.length ? d.coches.map(k => '<div class="fila" style="align-items:flex-start"><span style="font-size:22px">🚙</span><div class="n"><b>' + esc(k.matricula) + (k.nombre ? ' · ' + esc(k.nombre) : '') + '</b><small>' + esc(k.vehiculo) + ' · ' + Number(k.km).toLocaleString('es-ES') + ' km · ' + COMB(k.combustible) + '</small>' +
          '<small>ITV hasta ' + (dia(k.itv) || '—') + ' · seguro hasta ' + (dia(k.seguro) || '—') + '</small>' +
          (k.prestamo ? '<small style="color:var(--azul)"><b>Prestado</b> a ' + esc(k.prestamo.cliente) + ' desde ' + hm(k.prestamo.salida) + (k.prestamo.prevista ? ' · vuelve ' + dia(k.prestamo.prevista) : '') + '</small>' : k.bloqueo ? '<small style="color:var(--rojo)"><b>⛔ ' + esc(k.bloqueo) + '</b>: no se puede prestar</small>' : '<small style="color:var(--verde)"><b>Libre</b></small>') + '</div>' +
          (info.puede.gestionar ? '<div style="display:flex;flex-direction:column;gap:4px">' + (k.prestamo ? '<button class="bt pri" data-devolver="' + k.prestamo.id + '">Devolver</button>' : !k.bloqueo ? '<button class="bt pri" data-prestar="' + k.id + '">Prestar</button>' : '') + '<button class="bt sec" data-coche="' + k.id + '">Editar</button></div>' : '') + '</div>').join('')
          : '<div class="vacio">Añade tus coches de cortesía con su ITV y su seguro.</div>') + '</div>' +
        '<div class="asis-cab"><h3>Préstamos</h3></div><div class="lista">' + (d.prestamos.length ? d.prestamos.map(p => '<div class="fila' + (p.estado === 'anulado' ? ' cj-anulado' : '') + '"><span>' + ({ fuera: '🟦', devuelto: '✅', anulado: '✖️' }[p.estado]) + '</span><div class="n"><b>' + esc(p.matricula) + ' → ' + esc(p.cliente) + '</b><small>' + hm(p.salida_en) + (p.devuelto_en ? ' → ' + hm(p.devuelto_en) + ' · ' + ((p.km_vuelta || 0) - p.km_salida).toLocaleString('es-ES') + ' km' + (p.comb_vuelta < p.comb_salida ? ' · ⛽ faltan ' + (p.comb_salida - p.comb_vuelta) + '/8' : '') : '') +
          (p.ot_ref ? ' · OT ' + esc(p.ot_ref) : '') + (p.anulado_motivo ? ' · ANULADO: ' + esc(p.anulado_motivo) : '') + '</small></div><a class="bt sec" style="padding:4px 8px" href="/api/registros/cortesia/prestamos/' + p.id + '/pdf" target="_blank" rel="noopener">📄</a><button class="bt sec" style="padding:4px 8px" data-imprimir="/api/registros/cortesia/prestamos/' + p.id + '/pdf" title="Imprimir">🖨️</button>' +
          (info.puede.gestionar && p.estado !== 'anulado' ? '<button class="bt sec" style="padding:4px 8px" data-anularp="' + p.id + '">✖️</button>' : '') + '</div>').join('') : '<div class="vacio">Todavía no hay préstamos.</div>') + '</div>';
      if (otPendiente && info.puede.gestionar) {
        const o = otPendiente; otPendiente = null; otParaPrestar = o;
        const ya = d.prestamos.find(p => p.estado === 'fuera' && p.ot_ref && String(p.ot_ref) === String(o.ot));
        const libres = d.coches.filter(k => !k.prestamo && !k.bloqueo);
        if (ya) { otParaPrestar = null; toast('La OT ' + o.ot + ' ya tiene prestado el ' + ya.matricula + ': para devolverlo, pulsa Devolver en ese coche'); }
        else if (o.coche && libres.find(k => k.matricula.replace(/[\s-]/g, '') === String(o.coche).replace(/[\s-]/g, '').toUpperCase())) hojaPrestar(libres.find(k => k.matricula.replace(/[\s-]/g, '') === String(o.coche).replace(/[\s-]/g, '').toUpperCase()));
        else if (o.coche && d.coches.find(k => k.matricula.replace(/[\s-]/g, '') === String(o.coche).replace(/[\s-]/g, '').toUpperCase())) { otParaPrestar = null; const k = d.coches.find(k => k.matricula.replace(/[\s-]/g, '') === String(o.coche).replace(/[\s-]/g, '').toUpperCase()); toast('El ' + k.matricula + (k.prestamo ? ' está prestado a otra OT: devuélvelo primero' : ': ' + (k.bloqueo || 'no se puede prestar')), 'error'); }
        else if (o.coche) { otParaPrestar = null; toast('El ' + o.coche + ' no está en tus coches de cortesía: dalo de alta aquí (con su ITV y seguro) y pulsa Prestar', 'error'); }
        else if (libres.length === 1) hojaPrestar(libres[0]);
        else if (!libres.length) { otParaPrestar = null; toast('No hay ningún coche de cortesía libre para prestar', 'error'); }
        else { toast('Elige el coche que le prestas a la OT ' + o.ot + ' y pulsa Prestar'); c.insertAdjacentHTML('afterbegin', '<div class="vacio" style="padding:8px;color:var(--azul)">🚙 Préstamo para la <b>OT ' + esc(o.ot) + (o.mat ? ' · ' + esc(o.mat) : '') + '</b>: pulsa «Prestar» en el coche que se lleva.</div>'); }
      }
    }
    function hojaCoche(k) {
      k = k || { combustible: 8, km: 0, activo: true };
      const h = hoja('<h3>🚙 ' + (k.id ? 'Editar coche' : 'Nuevo coche de cortesía') + '</h3><div class="form"><label>Matrícula<input id="kM" value="' + esc(k.matricula || '') + '"></label><label>Nombre corto (opcional)<input id="kN" value="' + esc(k.nombre || '') + '" placeholder="Ej.: el Clio blanco"></label>' +
        '<label>Marca y modelo<input id="kV" value="' + esc(k.vehiculo || '') + '"></label><label>ITV válida hasta<input type="date" id="kI" value="' + (k.itv || '') + '"></label><label>Seguro válido hasta<input type="date" id="kS" value="' + (k.seguro || '') + '"></label>' +
        '<label>Km<input id="kK" inputmode="numeric" value="' + (k.km || 0) + '"></label><label>Combustible (octavos)<input type="number" min="0" max="8" id="kC" value="' + k.combustible + '"></label><label>Nota<input id="kT" value="' + esc(k.nota || '') + '"></label>' +
        '<label class="fila" style="gap:8px"><input type="checkbox" id="kA"' + (k.activo !== false ? ' checked' : '') + '> En uso (desmarca para darlo de baja)</label><button class="bt pri" data-ok="1" style="width:100%">Guardar</button></div>');
      h.addEventListener('click', async e => {
        if (!e.target.closest('[data-ok]')) return;
        const r = await api('POST', '/api/registros/cortesia/coches', { id: k.id, matricula: v(h, 'kM'), nombre: v(h, 'kN'), vehiculo: v(h, 'kV'), itv_hasta: v(h, 'kI'), seguro_hasta: v(h, 'kS'), km: v(h, 'kK'), combustible: v(h, 'kC'), nota: v(h, 'kT'), activo: v(h, 'kA') });
        if (!r.ok) return toast(r.error, 'error'); h.remove(); toast('Guardado'); pintar();
      });
    }
    function hojaPrestar(k) {
      let fotos = [], pad = null;
      const h = hoja('<h3>🚙 Prestar ' + esc(k.matricula) + '</h3><input type="search" id="pB" placeholder="Busca la OT del cliente (número o matrícula)" style="width:100%;margin:6px 0"><div class="lista" id="pL" style="max-height:170px;overflow:auto"></div>' +
        '<div class="form"><label>OT<input id="pO"></label><label>Matrícula del coche del cliente<input id="pMc"></label><label>Cliente<input id="pC"></label><label>NIF<input id="pNif"></label><label>Teléfono<input id="pT" inputmode="tel"></label>' +
        '<label>Conductor (si no es el cliente)<input id="pD"></label><label>Nº del permiso de conducir<input id="pCa"></label>' +
        '<label>Km de salida<input id="pK" inputmode="numeric" value="' + k.km + '"></label><label>Combustible (octavos)<input type="number" min="0" max="8" id="pF" value="' + k.combustible + '"></label>' +
        '<label>Daños o golpes que ya tiene<input id="pDa" placeholder="Ej.: rayón puerta trasera derecha"></label><label>Vuelve previsto<input type="date" id="pP"></label>' +
        '<label class="bt sec" style="text-align:center;cursor:pointer">📷 Fotos del coche (hasta 8)<input type="file" id="pFo" accept="image/*" capture="environment" multiple class="fsel"></label><small id="pFoOk"></small>' +
        '<label class="rcp-l rcp-fila">Firma del conductor (acepta las condiciones) <button type="button" class="bt sec rcp-borrar" data-borrarf="1">Borrar</button></label><canvas id="pFi" class="rcp-firma"></canvas>' +
        '<button class="bt pri" data-ok="1" style="width:100%">Prestar y guardar contrato</button></div>');
      pad = padFirma(h.querySelector('#pFi'));
      botonWacom(h.querySelector('#pFi'), { tipo: 'cortesia', ref: k.matricula, titulo: 'Préstamo del coche de cortesía ' + k.matricula,
        texto: 'Contrato de préstamo del coche de cortesía ' + k.matricula + '. Las condiciones salen en el contrato.', textoWacom: 'Recibo el coche de cortesía ' + k.matricula + ' y acepto las condiciones del préstamo',
        nombre: () => v(h, 'pD') || v(h, 'pC'), alFirmar: () => { pad.firmado = true; } });
      const buscar = async () => {
        const x = await api('GET', '/api/registros/ots?q=' + encodeURIComponent(v(h, 'pB'))); if (!x.ok) return;
        h.querySelector('#pL').innerHTML = x.ots.map(o => '<button class="fila" data-ot=\'' + esc(JSON.stringify(o)) + '\'><div class="n"><b>OT ' + esc(o.ot) + ' · ' + esc(o.mat) + '</b><small>' + esc(o.vehiculo) + (o.cliente ? ' · ' + esc(o.cliente) : '') + '</small></div></button>').join('') || '<div class="vacio" style="padding:8px">Nada.</div>';
      };
      const ponerOT = o => { h.querySelector('#pO').value = o.ot || ''; h.querySelector('#pMc').value = o.mat || ''; if (o.cliente) h.querySelector('#pC').value = o.cliente; if (o.nif) h.querySelector('#pNif').value = o.nif; if (o.tel) h.querySelector('#pT').value = o.tel; if (o.km && Number(o.km) >= Number(k.km || 0)) h.querySelector('#pK').value = o.km; };
      // Viene de la ficha de la OT: se rellena sola (y se completan NIF y teléfono con la búsqueda)
      if (otParaPrestar) {
        const o = otParaPrestar; otParaPrestar = null; ponerOT(o);
        api('GET', '/api/registros/ots?q=' + encodeURIComponent(String(o.ot).replace(/^.*-/, ''))).then(x => { const m = x.ok && x.ots.find(y => String(y.ot) === String(o.ot)); if (m) ponerOT(Object.assign({}, o, m, { cliente: m.cliente || o.cliente })); }).catch(() => { });
      }
      let tB; h.addEventListener('input', e => { if (e.target.id === 'pB') { clearTimeout(tB); tB = setTimeout(buscar, 300); } });
      h.addEventListener('change', async e => {
        if (e.target.id !== 'pFo') return;
        for (const f of [...e.target.files].slice(0, 8 - fotos.length)) try { fotos.push(await reducir(f, 1200)); } catch (er) { }
        h.querySelector('#pFoOk').textContent = '✅ ' + fotos.length + ' foto(s)';
      });
      h.addEventListener('click', async e => {
        let t;
        if ((t = e.target.closest('[data-ot]'))) { ponerOT(JSON.parse(t.dataset.ot)); return; }
        if (e.target.closest('[data-borrarf]')) return pad.borrar();
        if (!e.target.closest('[data-ok]')) return;
        if (!pad.firmado) return toast('Falta la firma del conductor', 'error');
        const corrige = !!h.querySelector('#pKc') && h.querySelector('#pKc').checked;
        if (corrige && !v(h, 'pKm')) return toast('Escribe por qué se corrigen los km', 'error');
        const b = e.target.closest('[data-ok]'); b.disabled = true;
        const r = await api('POST', '/api/registros/cortesia/prestamos', { coche_id: k.id, ot: v(h, 'pO'), matricula_cliente: v(h, 'pMc'), cliente: v(h, 'pC'), cliente_nif: v(h, 'pNif'), cliente_tel: v(h, 'pT'), conductor: v(h, 'pD'), carnet: v(h, 'pCa'),
          km_salida: v(h, 'pK'), comb_salida: v(h, 'pF'), danos_salida: v(h, 'pDa'), prevista: v(h, 'pP'), firma_salida: pad.png(), fotos, corregir_km: corrige, motivo_km: corrige ? v(h, 'pKm') : '' });
        b.disabled = false;
        // Los km que pones son menos que los apuntados: se ofrece corregirlos (con motivo) en vez de bloquear
        if (!r.ok && r.kmMenor != null) {
          if (!h.querySelector('#pKbox')) h.querySelector('#pK').closest('label').insertAdjacentHTML('afterend', '<div id="pKbox" class="vacio" style="text-align:left;padding:8px;border:1px solid var(--rojo);border-radius:8px">' +
            '⚠️ El coche tiene apuntados <b>' + Number(r.kmMenor).toLocaleString('es-ES') + ' km</b> y pones menos. Si los apuntados están mal, corrígelos:' +
            '<label class="fila" style="gap:8px;margin-top:6px"><input type="checkbox" id="pKc" checked> Corregir los km del coche a los que he puesto</label>' +
            '<label>Motivo<input id="pKm" placeholder="Ej.: error al apuntar la devolución anterior"></label></div>');
          h.querySelector('#pKbox').scrollIntoView({ block: 'center' });
          return toast('Revisa los km: si los apuntados están mal, marca «Corregir» y pon el motivo', 'error');
        }
        if (!r.ok) return toast(r.error, 'error');
        h.remove(); toast('Prestado'); window.open('/api/registros/cortesia/prestamos/' + r.id + '/pdf', '_blank'); pintar();
      });
    }
    function hojaDevolver(id) {
      let fotos = [], pad = null;
      const h = hoja('<h3>🚙 Devolución</h3><div class="form"><label>Km a la vuelta<input id="dK" inputmode="numeric"></label><label>Combustible (octavos)<input type="number" min="0" max="8" id="dF" value="8"></label>' +
        '<label>Daños nuevos<input id="dD" placeholder="Vacío si vuelve igual"></label><label class="bt sec" style="text-align:center;cursor:pointer">📷 Fotos (opcional)<input type="file" id="dFo" accept="image/*" capture="environment" multiple class="fsel"></label><small id="dFoOk"></small>' +
        '<label class="rcp-l rcp-fila">Firma (opcional) <button type="button" class="bt sec rcp-borrar" data-borrarf="1">Borrar</button></label><canvas id="dFi" class="rcp-firma corta"></canvas><button class="bt pri" data-ok="1" style="width:100%">Guardar devolución</button></div>');
      pad = padFirma(h.querySelector('#dFi'));
      botonWacom(h.querySelector('#dFi'), { tipo: 'devolucion', ref: String(id), titulo: 'Devolución del coche de cortesía', textoWacom: 'Devuelvo el coche de cortesía',
        alFirmar: () => { pad.firmado = true; } });
      h.addEventListener('change', async e => { if (e.target.id !== 'dFo') return; for (const f of [...e.target.files].slice(0, 8 - fotos.length)) try { fotos.push(await reducir(f, 1200)); } catch (er) { } h.querySelector('#dFoOk').textContent = '✅ ' + fotos.length + ' foto(s)'; });
      h.addEventListener('click', async e => {
        if (e.target.closest('[data-borrarf]')) return pad.borrar();
        if (!e.target.closest('[data-ok]')) return;
        const r = await api('POST', '/api/registros/cortesia/prestamos/' + id + '/devolver', { km_vuelta: v(h, 'dK'), comb_vuelta: v(h, 'dF'), danos_vuelta: v(h, 'dD'), firma_vuelta: pad.firmado ? pad.png() : '', fotos });
        if (!r.ok) return toast(r.error, 'error');
        h.remove(); toast('Devuelto · ' + r.km + ' km' + (r.menosCombustible ? ' · ⛽ faltan ' + r.menosCombustible + '/8' : '')); pintar();
      });
    }

    // ---------- Gases ----------
    async function gases(c) {
      const d = await api('GET', '/api/registros/gases?ano=' + anoG);
      if (!d.ok) throw new Error(d.error);
      c._d = d;
      c.innerHTML = '<div class="cj-bts"><button class="bt pri" data-gasnuevo="1">➕ Apuntar carga</button><select id="gAno">' + [0, 1, 2, 3].map(i => new Date().getFullYear() - i).map(a => '<option' + (a === anoG ? ' selected' : '') + '>' + a + '</option>').join('') + '</select>' +
        '<a class="bt sec" href="/api/registros/gases/csv?ano=' + anoG + '">⬇️ Excel del año</a></div>' +
        '<div class="co-kpi">' + (d.resumen.length ? d.resumen.map(r => '<div><span>' + esc(r.gas) + ' · ' + r.cargas + ' cargas</span><b>' + kg(r.cargado_g) + '</b><small>recuperado ' + kg(r.recuperado_g) + (r.fugas ? ' · ' + r.fugas + ' con fuga' : '') + '</small></div>').join('') : '<div><span>' + anoG + '</span><b>Sin cargas</b></div>') + '</div>' +
        '<div class="lista">' + d.cargas.map(g => '<div class="fila' + (g.anulado ? ' cj-anulado' : '') + '"><span>❄️</span><div class="n"><b>' + esc(g.matricula) + ' · ' + esc(g.gas) + ' · ' + g.cargado + ' g</b><small>' + hm(g.fecha) + (g.ot ? ' · OT ' + esc(g.ot) : '') + ' · recuperado ' + g.recuperado + ' g' + (g.fuga ? ' · ⚠️ fuga' : '') + ' · ' + esc(g.tecnico) + (g.anulado ? ' · ANULADO: ' + esc(g.anulado) : '') + '</small></div>' +
          (d.puedeAnular && !g.anulado ? '<button class="bt sec" style="padding:4px 8px" data-anularg="' + g.id + '">✖️</button>' : '') + '</div>').join('') + '</div>';
    }
    function hojaGas(d) {
      const h = hoja('<h3>❄️ Carga de aire acondicionado</h3><input type="search" id="aB" placeholder="Busca la OT (número o matrícula)" style="width:100%;margin:6px 0"><div class="lista" id="aL" style="max-height:170px;overflow:auto"></div>' +
        '<div class="form"><label>OT<input id="aO"></label><label>Matrícula<input id="aM"></label><label>Vehículo<input id="aV"></label>' +
        '<label>Gas<select id="aG">' + d.gases.map(g => '<option>' + esc(g) + '</option>').join('') + '</select></label><label>Gramos recuperados<input id="aR" inputmode="numeric" placeholder="Lo que sacó la máquina"></label>' +
        '<label>Gramos cargados<input id="aC" inputmode="numeric"></label><label class="fila" style="gap:8px"><input type="checkbox" id="aF"> Tenía fuga</label>' +
        '<label>Técnico<select id="aT">' + d.tecnicos.map(t => '<option value="' + t.id + '"' + (ctx.yo && t.id === ctx.yo.id ? ' selected' : '') + '>' + esc(t.nombre) + '</option>').join('') + '</select></label>' +
        '<label>Nº de certificado del técnico (gases fluorados)<input id="aCe"></label><label>Máquina<input id="aE" value="' + esc(d.equipo || '') + '"></label><label>Nota<input id="aN"></label>' +
        '<button class="bt pri" data-ok="1" style="width:100%">Guardar</button></div>');
      const buscar = async () => { const x = await api('GET', '/api/registros/ots?q=' + encodeURIComponent(v(h, 'aB'))); if (!x.ok) return;
        h.querySelector('#aL').innerHTML = x.ots.map(o => '<button class="fila" data-ot=\'' + esc(JSON.stringify(o)) + '\'><div class="n"><b>OT ' + esc(o.ot) + ' · ' + esc(o.mat) + '</b><small>' + esc(o.vehiculo) + '</small></div></button>').join('') || '<div class="vacio" style="padding:8px">Nada.</div>'; };
      let tB; h.addEventListener('input', e => { if (e.target.id === 'aB') { clearTimeout(tB); tB = setTimeout(buscar, 300); } });
      h.addEventListener('click', async e => {
        let t;
        if ((t = e.target.closest('[data-ot]'))) { const o = JSON.parse(t.dataset.ot); h.querySelector('#aO').value = o.ot; h.querySelector('#aM').value = o.mat; h.querySelector('#aV').value = o.vehiculo; return; }
        if (!e.target.closest('[data-ok]')) return;
        const r = await api('POST', '/api/registros/gases', { ot: v(h, 'aO'), matricula: v(h, 'aM'), vehiculo: v(h, 'aV'), gas: v(h, 'aG'), recuperado: v(h, 'aR'), cargado: v(h, 'aC'), fuga: v(h, 'aF'), tecnico_id: v(h, 'aT'), certificado: v(h, 'aCe'), equipo: v(h, 'aE'), nota: v(h, 'aN') });
        if (!r.ok) return toast(r.error, 'error'); h.remove(); toast('Carga apuntada'); pintar();
      });
    }

    // ---------- Residuos ----------
    async function residuos(c) {
      const d = await api('GET', '/api/registros/residuos');
      if (!d.ok) throw new Error(d.error);
      c._d = d;
      c.innerHTML = (info.puede.gestionar ? '<div class="cj-bts"><button class="bt pri" data-retirada="1">➕ Apuntar retirada del gestor</button></div>' : '') +
        '<div class="asis-cab"><h3>Desde la última retirada (' + dia(d.desde) + ')</h3></div><small style="color:var(--mut);display:block;margin-bottom:6px">Estimación orientativa con las piezas cambiadas en las OT. El dato que vale es el listado del gestor.</small>' +
        '<div class="lista">' + (d.estimacion.length ? d.estimacion.map(x => '<div class="fila"><span>♻️</span><div class="n"><b>' + esc(x.t) + '</b><small>LER ' + esc(x.ler) + ' · ' + x.lineas + ' líneas de OT</small></div><b>' + x.cantidad.toLocaleString('es-ES') + ' ' + esc(x.u) + '</b></div>').join('') : '<div class="vacio">Sin piezas que generen residuos en este periodo.</div>') + '</div>' +
        '<div class="asis-cab"><h3>Retiradas del gestor</h3></div><div class="lista">' + (d.retiradas.length ? d.retiradas.map(r => '<div class="fila' + (r.anulado ? ' cj-anulado' : '') + '" style="align-items:flex-start"><span>🚛</span><div class="n"><b>' + dia(r.fecha) + ' · ' + esc(r.gestor || 'Gestor') + (r.documento ? ' · doc. ' + esc(r.documento) : '') + '</b>' +
          (r.lineas || []).map(l => '<small>' + esc(l.ler) + ' ' + esc(l.residuo) + ': ' + Number(l.cantidad).toLocaleString('es-ES') + ' ' + esc(l.unidad) + '</small>').join('') + (r.anulado ? '<small>ANULADA: ' + esc(r.anulado) + '</small>' : '') + '</div>' +
          (r.archivo ? '<a class="bt sec" style="padding:4px 8px" href="/api/registros/residuos/' + r.id + '/archivo" target="_blank" rel="noopener">📄</a>' : '') + (info.puede.gestionar && !r.anulado ? '<button class="bt sec" style="padding:4px 8px" data-anularr="' + r.id + '">✖️</button>' : '') + '</div>').join('') : '<div class="vacio">Apunta aquí cada retirada (cada 6 meses) y sube el listado del gestor.</div>') + '</div>';
    }
    function hojaRetirada(d) {
      let archivo = null, nombre = '';
      const filas = d.estimacion.length ? d.estimacion : d.catalogo.slice(0, 5).map(x => ({ ...x, cantidad: '' }));
      const fila = x => '<div class="fila rg-res" style="gap:4px"><input class="rL" value="' + esc(x.ler || '') + '" placeholder="LER" style="width:84px"><input class="rN" value="' + esc(x.t || x.residuo || '') + '" placeholder="Residuo" style="flex:1"><input class="rC" inputmode="decimal" value="' + (x.cantidad || '') + '" placeholder="Cant." style="width:70px"><input class="rU" value="' + esc(x.u === 'L' ? 'L' : x.u === 'ud' ? 'ud' : x.unidad || 'kg') + '" style="width:44px"></div>';
      const h = hoja('<h3>🚛 Retirada del gestor</h3><div class="form"><label>Fecha<input type="date" id="rF" value="' + hoyISO() + '"></label><label>Gestor<input id="rG" value="' + esc(d.gestor || '') + '"></label><label>Nº de documento / albarán<input id="rD"></label>' +
        '<label class="bt sec" style="text-align:center;cursor:pointer">📎 Listado del gestor (PDF o foto)<input type="file" id="rA" accept="application/pdf,image/*" class="fsel"></label><small id="rAOk"></small>' +
        '<b style="margin-top:6px">Residuos retirados</b><small style="color:var(--mut)">Rellena con lo que pone el listado (kg o litros). Si solo subes el listado, deja las cantidades vacías.</small><div id="rFilas">' + filas.map(fila).join('') + '</div>' +
        '<button class="bt sec" data-masr="1">➕ Otra línea</button><label>Nota<input id="rNo"></label><button class="bt pri" data-ok="1" style="width:100%">Guardar</button></div>');
      h.addEventListener('change', async e => { if (e.target.id !== 'rA' || !e.target.files[0]) return; const f = e.target.files[0];
        if (f.size > 10 * 1024 * 1024) return toast('Pesa más de 10 MB', 'error');
        archivo = f.type.startsWith('image/') ? await reducir(f, 2000) : await leerArchivo(f); nombre = f.name; h.querySelector('#rAOk').textContent = '✅ ' + f.name; });
      h.addEventListener('click', async e => {
        if (e.target.closest('[data-masr]')) { h.querySelector('#rFilas').insertAdjacentHTML('beforeend', fila({})); return; }
        if (!e.target.closest('[data-ok]')) return;
        const lineas = [...h.querySelectorAll('.rg-res')].map(x => ({ ler: x.querySelector('.rL').value, residuo: x.querySelector('.rN').value, cantidad: x.querySelector('.rC').value, unidad: x.querySelector('.rU').value })).filter(l => Number(String(l.cantidad).replace(',', '.')) > 0);
        const r = await api('POST', '/api/registros/residuos', { fecha: v(h, 'rF'), gestor: v(h, 'rG'), documento: v(h, 'rD'), lineas, archivo, archivoNombre: nombre, nota: v(h, 'rNo') });
        if (!r.ok) return toast(r.error, 'error'); h.remove(); toast('Retirada guardada'); pintar();
      });
    }

    // ---------- Libro Taller ----------
    async function libro(c) {
      const qs = 'desde=' + libroR.desde + '&hasta=' + libroR.hasta;
      const d = await api('GET', '/api/registros/libro?' + qs + '&q=' + encodeURIComponent(libroR.q));
      if (!d.ok) throw new Error(d.error);
      c.innerHTML = '<small style="color:var(--mut);display:block;margin-bottom:8px">Intervenciones de las OT cerradas para el <b>Libro Taller electrónico de la DGT</b> (voluntario y gratis). Para enviarlas solas hace falta el alta del taller en la sede de la DGT (trámite «Incorporación de datos de vehículos de entidades externas», con certificado digital). Mientras, se pueden descargar.</small>' +
        '<div class="cj-bts"><input type="date" id="lD" value="' + libroR.desde + '"><input type="date" id="lH" value="' + libroR.hasta + '"><input type="search" id="lQ" placeholder="Matrícula, bastidor u OT" value="' + esc(libroR.q) + '"><a class="bt sec" href="/api/registros/libro/csv?' + qs + '">⬇️ Excel</a></div>' +
        '<div class="co-kpi"><div><span>Intervenciones</span><b>' + d.total + '</b></div><div><span>Sin km</span><b style="color:' + (d.sinKm ? 'var(--rojo)' : 'inherit') + '">' + d.sinKm + '</b></div><div><span>Sin bastidor</span><b style="color:' + (d.sinBastidor ? 'var(--rojo)' : 'inherit') + '">' + d.sinBastidor + '</b></div></div>' +
        '<div class="lista">' + (d.intervenciones.length ? d.intervenciones.map(x => '<div class="fila" style="align-items:flex-start"><span>📕</span><div class="n"><b>' + esc(x.matricula) + ' · ' + esc(x.vehiculo) + '</b><small>' + dia(x.fecha) + ' · OT ' + esc(x.ot) + ' · ' + (x.km ? Number(x.km).toLocaleString('es-ES') + ' km' : '<span style="color:var(--rojo)">sin km</span>') + (x.bastidor ? ' · ' + esc(x.bastidor) : '') + '</small><small>' + esc(x.trabajos.join(' · ')) + '</small></div></div>').join('') : '<div class="vacio">No hay OT cerradas en estas fechas.</div>') + '</div>';
      if (libroR.foco) { const i = c.querySelector('#lQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); libroR.foco = false; }
    }

    el.addEventListener('click', async e => {
      const c = cuerpo(); let t;
      if ((t = e.target.closest('[data-pest]'))) { pest = t.dataset.pest; guardar('reg_pest', pest); return cargar(); }
      if ((t = e.target.closest('[data-estg]'))) { estG = t.dataset.estg; return pintar(); }
      if ((t = e.target.closest('[data-gar]'))) return hojaGarantia(c._g.find(g => g.id === Number(t.dataset.gar)));
      if ((t = e.target.closest('[data-coche]'))) return hojaCoche(c._d.coches.find(k => k.id === Number(t.dataset.coche)));
      if ((t = e.target.closest('[data-prestar]'))) return hojaPrestar(c._d.coches.find(k => k.id === Number(t.dataset.prestar)));
      if ((t = e.target.closest('[data-devolver]'))) return hojaDevolver(Number(t.dataset.devolver));
      if (e.target.closest('[data-gasnuevo]')) return hojaGas(c._d);
      if (e.target.closest('[data-retirada]')) return hojaRetirada(c._d);
      const anular = [['data-anularp', 'cortesia/prestamos/', '/anular'], ['data-anularg', 'gases/', '/anular'], ['data-anularr', 'residuos/', '/anular']].find(([a]) => e.target.closest('[' + a + ']'));
      if (anular) {
        const id = e.target.closest('[' + anular[0] + ']').getAttribute(anular[0]);
        const motivo = prompt('Motivo para anularlo (queda registrado):'); if (!motivo) return;
        const r = await api('POST', '/api/registros/' + anular[1] + id + anular[2], { motivo });
        if (!r.ok) return toast(r.error, 'error'); toast('Anulado'); return pintar();
      }
    });
    el.addEventListener('change', e => {
      if (e.target.id === 'gAno') { anoG = Number(e.target.value); return pintar(); }
      if (e.target.id === 'lD' || e.target.id === 'lH') { libroR.desde = el.querySelector('#lD').value; libroR.hasta = el.querySelector('#lH').value; return pintar(); }
    });
    let tQ; el.addEventListener('input', e => { if (e.target.id === 'lQ') { clearTimeout(tQ); tQ = setTimeout(() => { libroR.q = e.target.value; libroR.foco = true; pintar(); }, 400); } });

    await cargar();
    return { destroy() { } };
  }
};
