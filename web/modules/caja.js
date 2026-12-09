// Caja de efectivo del taller: saldo, apuntes del día (entradas, salidas, cobros y pagos en efectivo, ingresos al banco) y arqueo.
const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const hm = iso => { const d = new Date(iso); return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); };
const TIPO = { entrada: ['➕', 'Entrada'], salida: ['➖', 'Salida'], ingreso_banco: ['🏦', 'Ingreso al banco'], retirada_banco: ['🏧', 'Retirada del banco'], traspaso: ['🔁', 'Traspaso'] };
const pieza = c => c >= 500 ? (c / 100) + ' €' : c >= 100 ? (c / 100) + ' €' : c + ' cts';

// Foto del ticket reducida a 1400 px en JPEG
function reducir(file) {
  return new Promise((ok, ko) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', 0.8)); };
    img.onerror = ko; img.src = url;
  });
}

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    let d = null, cajaSel = null;
    try { cajaSel = Number(localStorage.getItem('caja_sel')) || null; } catch (er) { }

    async function cargar() {
      el.classList.add('cargando');
      try {
        d = await api('GET', '/api/caja' + (cajaSel ? '?caja=' + cajaSel : ''));
        if (!d.ok && cajaSel) { cajaSel = null; d = await api('GET', '/api/caja'); }
        if (!d.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(d.error || 'No se pudo cargar') + '</div>'; return; }
        pintar();
      } finally { el.classList.remove('cargando'); }
    }

    function pintar() {
      const a = d.ultimoArqueo;
      const otra = d.cajas.find(k => k.id !== d.caja.id);
      let h = (d.cajas.length > 1 ? '<div class="seg co-tabs">' + d.cajas.map(k => '<button data-caja="' + k.id + '" class="' + (k.id === d.caja.id ? 'on' : '') + '">' + (k.tipo === 'casa' ? '🏠 ' : '🧰 ') + esc(k.nombre) + ' · ' + eur(k.saldo) + '</button>').join('') + '</div>' : '') +
        '<div class="cj-saldo"><div><span>En caja debería haber</span><b>' + eur(d.saldo) + '</b><small>' + (a ? 'Último arqueo ' + hm(a.fecha) + ': ' + eur(a.contado) : 'Todavía no se ha hecho ningún arqueo: haz el primero para empezar con lo que hay.') + '</small>' +
        (d.caja.tipo === 'taller' && d.fondo ? '<small>Fondo fijo: ' + eur(d.fondo) + (d.paraBanco > 0 ? ' · <b>sobran ' + eur(d.paraBanco) + '</b> para llevar ' + (d.puede.casa ? 'a casa o ' : '') + 'al banco' : '') + '</small>' : '') +
        (d.puede.fondo ? '<small><a href="#" data-fondo="1">⚙️ ' + (d.caja.tipo === 'taller' ? 'Cambiar el fondo fijo' : 'Cambiar el nombre') + '</a></small>' : '') + '</div></div>' +
        '<div class="co-kpi"><div><span>Hoy entra</span><b style="color:var(--verde)">' + eur(d.hoy.entradas) + '</b></div><div><span>Hoy sale</span><b style="color:var(--rojo)">' + eur(d.hoy.salidas) + '</b></div><div><span>Al banco hoy</span><b>' + eur(d.hoy.alBanco) + '</b></div></div>';
      if (d.puede.apuntar) h += '<div class="cj-bts"><button class="bt pri" data-nuevo="cobro">💶 Cobrar factura</button><button class="bt sec" data-nuevo="entrada">➕ Otra entrada</button><button class="bt sec" data-nuevo="salida">➖ Gasto / pago</button>' +
        '<button class="bt sec" data-nuevo="ingreso_banco">🏦 Ingreso al banco</button>' + (d.puede.casa && otra ? '<button class="bt sec" data-nuevo="traspaso">' + (d.caja.tipo === 'taller' ? '🏠 Llevar a casa' : '🧰 Devolver al taller') + '</button>' : '') + '<button class="bt sec" data-arqueo="1">🧮 Arqueo</button></div>';
      h += '<div class="asis-cab"><h3>Apuntes del último mes</h3></div><div class="lista">' + (d.movimientos.length ? d.movimientos.map(m =>
        '<div class="fila' + (m.anulado ? ' cj-anulado' : '') + '"><span style="font-size:20px">' + TIPO[m.tipo][0] + '</span><div class="n"><b>' + esc(m.concepto || m.categoria || TIPO[m.tipo][1]) + '</b><small>' + hm(m.fecha) + (m.categoria && m.concepto ? ' · ' + esc(m.categoria) : '') + (m.quien ? ' · ' + esc(m.quien) : '') +
        (m.enBanco ? ' · ✅ visto en el banco' : '') + (m.anulado ? ' · ANULADO: ' + esc(m.anulado.motivo) : '') + '</small></div>' +
        (m.ticket ? '<a class="bt sec" style="padding:4px 8px" href="/api/caja/movimientos/' + m.id + '/ticket" target="_blank" rel="noopener">🧾</a>' : '') +
        '<b style="color:' + (m.importe < 0 ? 'var(--rojo)' : 'var(--verde)') + '">' + eur(m.importe) + '</b>' + (d.puede.corregir && !m.anulado ? '<button class="bt sec" style="padding:4px 8px" data-anular="' + m.id + '" title="Anular">✕</button>' : '') + '</div>').join('') : '<div class="vacio" style="padding:14px">Sin apuntes.</div>') + '</div>';
      if (d.arqueos.length) h += '<div class="asis-cab"><h3>🧮 Arqueos</h3></div><div class="lista">' + d.arqueos.map(x => '<div class="fila"><div class="n"><b>' + hm(x.fecha) + ' · ' + eur(x.contado) + '</b><small>Debería haber ' + eur(x.teorico) + (x.quien ? ' · ' + esc(x.quien) : '') + (x.nota ? ' · ' + esc(x.nota) : '') + '</small></div>' +
        '<b style="color:' + (Math.abs(x.diferencia) < 0.005 ? 'var(--verde)' : 'var(--rojo)') + '">' + (Math.abs(x.diferencia) < 0.005 ? 'Cuadra' : (x.diferencia > 0 ? '+' : '') + eur(x.diferencia)) + '</b></div>').join('') + '</div>';
      el.innerHTML = h;
    }

    function hojaApunte(modo) {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      const tipo = modo === 'cobro' ? 'entrada' : modo, conDoc = modo === 'cobro' || modo === 'salida';
      const otra = d.cajas.find(k => k.id !== d.caja.id);
      let elegido = null, ticket = null;
      const cats = d.categorias.filter(c => modo === 'entrada' ? ['Venta sin factura', 'Cambio / fondo de caja', 'Otros'].includes(c) : modo === 'salida' ? !['Cobro de factura', 'Venta sin factura', 'Ingreso al banco', 'Retirada del banco'].includes(c) : false);
      capa.innerHTML = '<div><h3>' + (modo === 'cobro' ? '💶 Cobrar una factura en efectivo' : modo === 'traspaso' ? '🔁 Pasar dinero a «' + esc(otra.nombre) + '»' : TIPO[tipo][0] + ' ' + TIPO[tipo][1]) + '</h3><small style="color:var(--mut)">' + esc(d.caja.nombre) + '</small>' +
        (conDoc ? '<input type="search" id="cjBus" placeholder="' + (modo === 'cobro' ? 'Cliente, nº de factura o matrícula' : 'Proveedor o nº de factura (si es un pago de una factura)') + '" style="width:100%;margin:8px 0 6px"><div class="lista" id="cjLista" style="max-height:220px;overflow:auto"></div>' : '') +
        '<div class="form" style="padding:10px 0 0">' +
        '<label>Importe (€)<input id="cjImp" inputmode="decimal" placeholder="0,00"' + ((modo === 'ingreso_banco' || modo === 'traspaso') && (d.caja.tipo === 'taller' ? d.paraBanco : d.saldo) > 0 ? ' value="' + String(d.caja.tipo === 'taller' ? d.paraBanco : d.saldo).replace('.', ',') + '"' : '') + '></label>' +
        (modo !== 'cobro' && modo !== 'ingreso_banco' && modo !== 'traspaso' ? '<label>Qué es<select id="cjCat"><option value="">Elige</option>' + cats.map(c => '<option>' + esc(c) + '</option>').join('') + '</select></label>' : '') +
        (modo !== 'cobro' ? '<label>Concepto<input id="cjCon" placeholder="' + (modo === 'ingreso_banco' ? 'Ingreso en Santander' : 'Detalle') + '"></label>' : '') +
        (modo === 'salida' ? '<label class="bt sec" style="text-align:center;cursor:pointer">📷 Foto del ticket<input type="file" id="cjTic" accept="image/*" capture="environment" class="fsel"></label><small id="cjTicOk" style="color:var(--verde)"></small>' : '') +
        '<button class="bt pri" data-guardar="1" style="width:100%">Guardar</button></div>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
      document.body.appendChild(capa);
      const buscar = async () => {
        const v = (capa.querySelector('#cjBus') || {}).value || '';
        const x = await api('GET', '/api/caja/pendientes?tipo=' + (modo === 'cobro' ? 'cobro' : 'pago') + '&q=' + encodeURIComponent(v));
        const box = capa.querySelector('#cjLista'); if (!box || !x.ok) return;
        box.innerHTML = x.lista.length ? x.lista.map(o => '<button class="fila' + (elegido && elegido.id === o.id ? ' cj-sel' : '') + '" data-elegir="' + o.id + '" data-imp="' + o.importe + '"><div class="n"><b>' + esc(o.texto) + '</b><small>' + (o.forma ? esc(o.forma.toLowerCase()) + ' · ' : '') + 'vence ' + esc(String(o.fecha || '').slice(0, 10)) + '</small></div><b>' + eur(o.importe) + '</b></button>').join('')
          : '<div class="vacio" style="padding:10px">' + (modo === 'cobro' ? 'No hay recibos pendientes con eso.' : 'Nada. Si es un gasto sin factura, pon el importe y qué es.') + '</div>';
      };
      let tB = null;
      capa.addEventListener('input', e => { if (e.target.id === 'cjBus') { clearTimeout(tB); tB = setTimeout(buscar, 300); } });
      capa.addEventListener('change', async e => {
        if (e.target.id !== 'cjTic' || !e.target.files[0]) return;
        try { ticket = await reducir(e.target.files[0]); capa.querySelector('#cjTicOk').textContent = '✅ Ticket listo'; } catch (er) { toast('No se pudo leer la foto'); }
      });
      const guardar = async forzar => {
        const v = id => (capa.querySelector(id) || {}).value || '';
        const cuerpo = { tipo, caja: d.caja.id, destino: otra ? otra.id : null, importe: v('#cjImp').replace(',', '.'), categoria: v('#cjCat'), concepto: v('#cjCon'), ticket, forzar };
        if (elegido) cuerpo[modo === 'cobro' ? 'cobro_id' : 'pago_id'] = elegido.id;
        if (modo === 'cobro' && !elegido) return toast('Elige la factura');
        const x = await api('POST', '/api/caja/movimientos', cuerpo);
        if (!x.ok && x.confirmar) { if (confirm(x.error + '\n\n¿Guardar igualmente?')) return guardar(true); return; }
        if (!x.ok) return toast(x.error || 'No se pudo guardar');
        toast('Apuntado'); capa.remove(); cargar();
      };
      capa.addEventListener('click', e => {
        let t;
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        if ((t = e.target.closest('[data-elegir]'))) {
          elegido = { id: Number(t.dataset.elegir) }; capa.querySelector('#cjImp').value = String(t.dataset.imp).replace('.', ',');
          capa.querySelectorAll('[data-elegir]').forEach(b => b.classList.toggle('cj-sel', b === t)); return;
        }
        if (e.target.closest('[data-guardar]')) return guardar(false);
      });
      if (conDoc) buscar();
      setTimeout(() => { const i = capa.querySelector(conDoc ? '#cjBus' : '#cjImp'); if (i) i.focus(); }, 50);
    }

    function hojaArqueo() {
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      capa.innerHTML = '<div><h3>🧮 Arqueo · ' + esc(d.caja.nombre) + '</h3><small style="color:var(--mut)">Cuenta lo que hay y pon cuántos hay de cada uno.</small><div class="cj-arq">' +
        d.billetes.map(c => '<label><span>' + pieza(c) + '</span><input type="number" min="0" inputmode="numeric" data-pz="' + c + '" placeholder="0"></label>').join('') + '</div>' +
        '<div class="cj-tot"><span>Contado</span><b id="cjCont">0,00 €</b><span>Debería haber</span><b>' + eur(d.saldo) + '</b><span>Diferencia</span><b id="cjDif">' + eur(-d.saldo) + '</b></div>' +
        '<div class="form" style="padding:8px 0 0"><label>Nota<input id="cjNota" placeholder="Si no cuadra, por qué"></label><button class="bt pri" data-guardar="1" style="width:100%">Guardar arqueo</button></div>' +
        '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:10px">Cancelar</button></div>';
      document.body.appendChild(capa);
      const total = () => [...capa.querySelectorAll('[data-pz]')].reduce((s, i) => s + (Number(i.value) || 0) * Number(i.dataset.pz), 0) / 100;
      capa.addEventListener('input', () => { const t = total(); capa.querySelector('#cjCont').textContent = eur(t); const dif = Math.round((t - d.saldo) * 100) / 100; const el2 = capa.querySelector('#cjDif'); el2.textContent = (dif > 0 ? '+' : '') + eur(dif); el2.style.color = Math.abs(dif) < 0.005 ? 'var(--verde)' : 'var(--rojo)'; });
      capa.addEventListener('click', async e => {
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        if (!e.target.closest('[data-guardar]')) return;
        const conteo = {}; capa.querySelectorAll('[data-pz]').forEach(i => { if (Number(i.value)) conteo[i.dataset.pz] = Number(i.value); });
        const x = await api('POST', '/api/caja/arqueo', { caja: d.caja.id, conteo, nota: capa.querySelector('#cjNota').value });
        if (!x.ok) return toast(x.error || 'No se pudo guardar');
        toast(Math.abs(x.diferencia) < 0.005 ? 'Cuadra ✅' : 'Diferencia de ' + eur(x.diferencia)); capa.remove(); cargar();
      });
    }

    const onClick = async e => {
      let t;
      if ((t = e.target.closest('[data-caja]'))) { cajaSel = Number(t.dataset.caja); try { localStorage.setItem('caja_sel', String(cajaSel)); } catch (er) { } return cargar(); }
      if (e.target.closest('[data-fondo]')) {
        e.preventDefault();
        const v = d.caja.tipo === 'taller' ? prompt('Fondo fijo del cajón (€): el dinero que se queda siempre para cambio y compras pequeñas', String(d.fondo).replace('.', ',')) : null;
        if (d.caja.tipo === 'taller' && v == null) return;
        const nombre = d.caja.tipo === 'casa' ? prompt('Nombre de esta caja', d.caja.nombre) : '';
        const x = await api('PUT', '/api/caja/cajas/' + d.caja.id, { fondo: d.caja.tipo === 'taller' ? String(v).replace(',', '.') : 0, nombre: nombre || '' });
        if (!x.ok) return toast(x.error || 'No se pudo guardar'); return cargar();
      }
      if ((t = e.target.closest('[data-nuevo]'))) return hojaApunte(t.dataset.nuevo);
      if (e.target.closest('[data-arqueo]')) return hojaArqueo();
      if ((t = e.target.closest('[data-anular]'))) {
        const motivo = prompt('¿Por qué se anula este apunte?'); if (!motivo) return;
        const x = await api('POST', '/api/caja/movimientos/' + t.dataset.anular + '/anular', { motivo });
        if (!x.ok) return toast(x.error || 'No se pudo anular');
        toast('Anulado'); cargar();
      }
    };
    el.addEventListener('click', onClick);
    await cargar();
    return { destroy() { el.removeEventListener('click', onClick); } };
  }
};
