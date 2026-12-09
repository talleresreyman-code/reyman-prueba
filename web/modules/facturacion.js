// Facturación con VERI*FACTU (Verifacti). De momento en PRUEBAS: GemiCar sigue facturando hasta «Pasar a producción».
// Pestañas: Facturas · Borradores · Ajustes (administración) · Preparación (administración).
import { leer, guardar } from '../lib.js';
import { elegirTrabajo } from '../selector-trabajo.js';
import { filaPlegable, resumenLinea, botonesAnadir, engancharPlegables } from '../lineas-plegables.js';

const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '';
const fh = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const ESTADO = { pendiente: ['🟡', 'Pendiente de enviar'], enviado: ['⏳', 'Enviada, esperando a Hacienda'], aceptado: ['✅', 'Aceptada'], aceptado_errores: ['🟠', 'Aceptada con errores'], rechazado: ['❌', 'Rechazada'], error_envio: ['⚠️', 'No se pudo enviar'] };
const TIPO = { F1: 'Factura', F2: 'Simplificada', R1: 'Rectificativa', R2: 'Rectificativa', R3: 'Rectificativa', R4: 'Rectificativa', R5: 'Rectificativa (simpl.)' };
const etq = f => f.anulada ? '<span class="etq">✖️ Anulada</span>' : '<span class="etq' + (['rechazado', 'error_envio', 'aceptado_errores'].includes(f.estado) ? ' aviso' : f.estado === 'aceptado' ? ' ok' : '') + '">' + ESTADO[f.estado][0] + ' ' + ESTADO[f.estado][1] + '</span>';

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { pest: leer('fac_pest') || 'fac', info: null, filtro: '', q: '' };
    let timer = null;
    // alCerrar (02/12/2026): se llama al cerrar la ventana con «Cerrar» o tocando fuera (p. ej. para ofrecer cerrar la OT)
    const hoja = (html, alCerrar) => { const c = document.createElement('div'); c.className = 'pa-hoja'; c.innerHTML = '<div>' + html + '<button class="bt sec" data-hcerrar="1" style="width:100%;margin-top:10px">Cerrar</button></div>'; document.body.appendChild(c);
      c.addEventListener('click', e => { if (e.target === c || e.target.closest('[data-hcerrar]')) { c.remove(); if (alCerrar) alCerrar(); } }); return c; };
    // Enviar la factura al cliente: por correo (el de su ficha) o por WhatsApp (04/12/2026)
    async function mandar(f, dest) {
      toast('Enviando la factura…');
      const x = dest.canal === 'correo' ? await api('POST', '/api/facturacion/facturas/' + f.id + '/correo', { para: dest.email }).catch(() => ({ ok: false, error: 'Sin conexión' }))
        : await api('POST', '/api/facturacion/facturas/' + f.id + '/whatsapp', { telefono: dest.telefono }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      toast(x.ok ? (dest.canal === 'correo' ? '✉️ Factura enviada a ' + x.para : '💬 ' + (x.msg || 'Factura enviada por WhatsApp')) : (x.error || 'No se pudo enviar'), x.ok ? '' : 'err');
      return x.ok ? (dest.canal === 'correo' ? x.para : 'WhatsApp ' + dest.telefono) : '';
    }
    async function elegirYMandar(f, co) {
      const { elegirEnvio } = await import('../elegir-envio.js');
      const dest = await elegirEnvio({ esc, titulo: 'Factura ' + f.numero + ' a ' + (f.cliente || 'el cliente') + (co.transferencia ? ' · paga por transferencia: por correo van los datos bancarios' : ''),
        telefonos: co.telefonos || [], emails: co.email ? [{ email: co.email, etiqueta: 'Correo de la ficha del cliente' }] : [], canal: co.email ? 'correo' : 'whatsapp' });
      return dest ? mandar(f, dest) : '';
    }
    async function ofrecerCorreo(f, co) {
      if (!co.email && !(co.telefonos || []).length) { if (!confirm('El cliente no tiene correo ni móvil en su ficha. ¿Quieres enviarle la factura igualmente (escribiendo a dónde)?')) return; }
      else if (!confirm('¿Enviar la factura ' + f.numero + ' al cliente?')) return;
      await elegirYMandar(f, co);
    }
    // Al cerrar la factura: si su OT de la app sigue abierta, se pregunta si se cierra (entregado)
    async function ofrecerCerrarOT(ots) {
      for (const o of ots || []) {
        if (!confirm('¿Cerrar también la OT ' + o.num + ' (entregado)?')) continue;
        const x = await api('POST', '/api/ots-app/' + encodeURIComponent(o.ref) + '/cerrar', { cierre: 'entregado' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
        toast(x.ok ? 'OT ' + o.num + ' cerrada' : (x.error || 'No se pudo cerrar la OT'), x.ok ? '' : 'err');
      }
    }
    const v = (c, id) => { const x = c.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };
    const pest = () => [['fac', '🧾 Facturas'], ['bor', '📝 Borradores']].concat(st.info && st.info.puede.config ? [['aj', '⚙️ Ajustes'], ['prep', '✅ Preparación']] : []);

    async function cargar() {
      const r = await api('GET', '/api/facturacion').catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!r.ok) { el.innerHTML = '<div class="vacio">' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
      st.info = r;
      const sub = ctx.subruta || '';
      if (sub === 'ajustes' || sub === 'preparacion') { st.pest = sub === 'ajustes' ? 'aj' : 'prep'; history.replaceState(null, '', '#/facturacion'); }
      if (/^borrador\/\d+/.test(sub)) { st.pest = 'bor'; st.abrirBorrador = sub.split('/')[1]; history.replaceState(null, '', '#/facturacion'); }
      if (!pest().some(([k]) => k === st.pest)) st.pest = 'fac';
      pintar();
    }
    function pintar() {
      const i = st.info, prueba = i.entorno === 'test';
      el.innerHTML = (prueba ? '<div class="fac-pruebas">PRUEBAS – SIN VALIDEZ FISCAL<small>La app factura en el entorno de pruebas de Verifacti. GemiCar sigue siendo el programa de facturación.</small></div>' : '<div class="fac-real">🧾 Facturación real · VERI*FACTU</div>') +
        (!i.conClave ? '<div class="fnota err">Falta la API key de ' + (prueba ? 'pruebas' : 'producción') + ' de Verifacti' + (i.puede.config ? ': ponla en ⚙️ Ajustes.' : '. Avisa a administración.') + '</div>' : '') +
        (!i.claveMaestra && i.puede.config ? '<div class="fnota err">Falta la clave maestra en el servidor (FAC_CLAVE_MAESTRA): sin ella no se pueden guardar las claves.</div>' : '') +
        '<div class="seg co-tabs">' + pest().map(([k, t]) => '<button data-fpest="' + k + '" class="' + (st.pest === k ? 'on' : '') + '">' + t + (k === 'bor' && i.contadores.borradores ? ' · ' + i.contadores.borradores : '') + '</button>').join('') + '</div><div id="fC"><div class="vacio">Cargando…</div></div>' +
        '<div style="text-align:center;margin:14px 0 4px"><a href="/declaracion-responsable" target="_blank" rel="noopener" style="font-size:12.5px;color:var(--mut)">📜 Declaración responsable del sistema de facturación · versión ' + esc(i.facVersion || '') + '</a></div>';
      const c = el.querySelector('#fC');
      ({ fac: vFacturas, bor: vBorradores, aj: vAjustes, prep: vPreparacion }[st.pest])(c);
    }

    // ---------- Facturas ----------
    async function vFacturas(c) {
      const p = new URLSearchParams({ q: st.q, estado: st.filtro });
      const r = await api('GET', '/api/facturacion/facturas?' + p);
      if (!r.ok) { c.innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
      const n = st.info.contadores;
      c.innerHTML = '<input type="search" id="fQ" placeholder="🔍 Número, cliente, NIF, OT o matrícula" value="' + esc(st.q) + '" style="width:100%;margin:6px 0">' +
        '<div class="chips" style="margin-bottom:8px">' + [['', 'Todas'], ['curso', '⏳ En curso' + (n.en_curso ? ' · ' + n.en_curso : '')], ['errores', '⚠️ Con errores' + (n.errores ? ' · ' + n.errores : '')], ['cobrar', '💶 Por cobrar']].map(([k, t]) =>
          '<button class="chip' + (st.filtro === k ? ' on' : '') + '" data-ffil="' + k + '">' + t + '</button>').join('') + '</div>' +
        '<div class="lista">' + (r.facturas.length ? r.facturas.map(f => '<button class="fila" data-fab="' + f.id + '"><div class="n"><b>' + esc(f.numero) + ' · ' + esc(f.cliente || 'Sin nombre') + '</b><small>' +
          esc([dm(f.fecha), TIPO[f.tipo], f.ot ? 'OT ' + f.ot : '', f.matricula].filter(Boolean).join(' · ')) + '</small>' + etq(f) + '</div><div style="text-align:right"><b>' + eur(f.total) + '</b>' +
          (!f.anulada && f.total > 0 ? '<br><small>' + (f.cobrado >= f.total - 0.004 ? '✅ cobrada' : f.cobrado ? 'cobrado ' + eur(f.cobrado) : 'sin cobrar') + '</small>' : '') + '</div></button>').join('')
          : '<div class="vacio" style="padding:14px">' + (st.q || st.filtro ? 'Nada con ese filtro.' : 'Todavía no hay facturas. Empieza en 📝 Borradores o desde la ficha de una OT.') + '</div>') + '</div>' +
        (() => { const h = new Date(), a = h.getFullYear(), tq = Math.ceil((h.getMonth() + 1) / 3), ops = [];
          for (let i = 0; i < 6; i++) { const tt = tq - i, aa = a + Math.floor((tt - 1) / 4), qq = ((tt - 1) % 4 + 4) % 4 + 1; ops.push([aa + '-' + qq, qq + 'º trimestre ' + aa]); }
          return '<div class="otf-tit">📥 Libro de facturas emitidas (para la gestoría y el 303)</div><div style="display:flex;gap:6px"><select id="fLibT" style="flex:1">' + ops.map(([k, t2]) => '<option value="' + k + '">' + t2 + '</option>').join('') + '</select><button class="bt sec" data-flibro="1">📥 Descargar (Excel)</button></div>'; })();
      c.querySelector('[data-flibro]').addEventListener('click', () => { window.open('/api/facturacion/libro.csv?t=' + encodeURIComponent(c.querySelector('#fLibT').value), '_blank'); });
      const qi = c.querySelector('#fQ');
      qi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => { st.q = qi.value.trim(); await vFacturas(c); const x = c.querySelector('#fQ'); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 350); });
    }

    async function abrirFactura(id) {
      const r = await api('GET', '/api/facturacion/facturas/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const f = r.factura, P = r.puede, pdf = '/api/facturacion/facturas/' + f.id + '/pdf';
      const err = ['rechazado', 'aceptado_errores', 'error_envio'].includes(f.estado);
      let h = '<h3>' + esc(TIPO[f.tipo]) + ' ' + esc(f.numero) + '</h3><small style="color:var(--mut)">' + dm(f.fecha) + (f.ot ? ' · OT ' + esc(f.ot) : '') + (f.matricula ? ' · ' + esc(f.matricula) : '') + '</small><div style="margin:6px 0">' + etq(f) + '</div>' +
        (f.mensaje && err ? '<div class="fnota err">' + esc(f.mensaje) + (f.codigo ? ' (código ' + esc(f.codigo) + ')' : '') + (f.reintentarEn ? '<br>Se reintentará solo a las ' + fh(f.reintentarEn).slice(-5) + '.' : '') + '</div>' : '') +
        (f.incidencia && f.estado === 'error_envio' ? '<div class="fnota">Verifacti no responde: dale al cliente el <b>justificante provisional</b> (no es factura). La factura se enviará con incidencia cuando vuelva el servicio.</div>' : '') +
        '<div class="co-kpi"><div><span>Cliente</span><b>' + esc(f.cliente || '—') + '</b><small>' + esc(f.nif || 'sin NIF') + '</small></div><div><span>Base</span><b>' + eur(f.base) + '</b></div><div><span>IVA</span><b>' + eur(f.cuota) + '</b></div><div><span>Total</span><b>' + eur(f.total) + '</b></div></div>' +
        (f.rectifica ? '<div class="fnota">Rectifica ' + esc((f.rectifica.facturas || []).map(x => x.numero).join(', ')) + ' · ' + (f.rectifica.modo === 'S' ? 'por sustitución' : 'por diferencias') + (f.rectifica.motivo ? ' · ' + esc(f.rectifica.motivo) : '') + '</div>' : '') +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0"><a class="bt sec" style="flex:1;text-align:center" href="' + pdf + '" target="_blank" rel="noopener">📄 Ver PDF</a><button class="bt pri" style="flex:1" data-imprimir="' + pdf + '">🖨️ Imprimir</button>' +
        (f.incidencia && f.estado === 'error_envio' ? '<a class="bt sec" style="flex:1 1 100%;text-align:center" href="' + pdf + '?justificante=1" target="_blank" rel="noopener">🧾 Justificante provisional</a>' : '') + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        (!f.anulada && ['aceptado', 'aceptado_errores'].includes(f.estado) ? '<button class="bt sec" data-fcorreo="1" style="flex:1 1 100%">📤 Enviar al cliente (correo o WhatsApp)' + (r.correo && r.correo.enviadoA ? ' · ya enviada a ' + esc(r.correo.enviadoA) : '') + '</button>' : '') +
        (P.emitir && f.estado === 'error_envio' && f.registroId ? '<button class="bt pri" data-freint="' + f.registroId + '" style="flex:1">🔁 Reintentar el envío</button>' : '') +
        (P.rectificar && !f.anulada && (['rechazado', 'aceptado_errores', 'aceptado'].includes(f.estado) || f.noAdmitida) ? '<button class="bt sec" data-fsubs="' + f.id + '" style="flex:1">🩹 ' + (f.noAdmitida ? 'Corregir y enviar' : 'Subsanar') + '</button>' : '') +
        (P.rectificar && !f.anulada && !/^R/.test(f.tipo) && ['aceptado', 'aceptado_errores'].includes(f.estado) ? '<button class="bt sec" data-frect="' + f.id + '" style="flex:1">↩️ Rectificar</button>' : '') +
        (P.rectificar && !f.anulada && ['aceptado', 'aceptado_errores', 'rechazado'].includes(f.estado) ? '<button class="bt sec" data-fanul="' + f.id + '" style="flex:1">✖️ Anular</button>' : '') + '</div>';
      h += '<div class="otf-tit">Líneas</div><div class="lista">' + r.lineas.map(l => '<div class="fila"><div class="n"><b>' + esc([l.referencia, l.descripcion].filter(Boolean).join(' · ')) + '</b><small>' + l.cantidad.toLocaleString('es-ES') + ' × ' + esc(String(l.precio).replace('.', ',')) + (l.dto ? ' −' + l.dto + ' %' : '') + ' · IVA ' + l.iva + ' %</small></div><b>' + eur(l.importe) + '</b></div>').join('') + '</div>';
      if (r.rectificativas.length) h += '<div class="otf-tit">Rectificada por</div><div class="lista">' + r.rectificativas.map(x => '<button class="fila" data-fab2="' + x.id + '"><div class="n"><b>' + esc(x.numero) + '</b><small>' + (x.modo === 'S' ? 'sustitución' : 'diferencias') + '</small></div><b>' + eur(x.total) + '</b></button>').join('') + '</div>';
      // cobros
      const cob = r.cobros.filter(k => !k.anulaA), cobrado = r.cobros.reduce((s, k) => s + k.importe, 0);
      h += '<div class="otf-tit">💶 Cobros <small>· cobrado ' + eur(cobrado) + ' de ' + eur(f.total) + '</small></div><div class="lista">' + (cob.length ? cob.map(k => '<div class="fila"' + (k.anulado ? ' style="opacity:.5"' : '') + '><div class="n"><b>' + dm(k.fecha) + ' · ' + esc(k.forma || '—') + '</b><small>' + esc(k.referencia || '') + (k.anulado ? ' · anulado' : '') + '</small></div><b>' + eur(k.importe) + '</b>' +
        (P.cobros && !k.anulado ? '<button class="bt sec mini" data-fcanul="' + k.id + '">✕</button>' : '') + '</div>').join('') : '<div class="vacio" style="padding:10px">Sin cobros apuntados.</div>') + '</div>' +
        (P.cobros && !f.anulada && f.total - cobrado > 0.004 ? '<div class="no-fila" style="margin-top:6px"><input id="kImp" inputmode="decimal" value="' + String(Math.round((f.total - cobrado) * 100) / 100).replace('.', ',') + '" style="flex:1"><select id="kFor" style="flex:1"><option>Tarjeta</option><option>Efectivo</option><option>Transferencia</option><option>Bizum</option><option>Domiciliación</option></select><button class="bt pri" data-fcobro="1">Apuntar cobro</button></div>' : '');
      // envíos a Hacienda
      h += '<details style="margin-top:10px"><summary>Envíos a Hacienda (' + r.envios.length + ')' + (r.xml ? ' · XML guardado' : '') + '</summary>' + r.envios.map(x => '<div class="otf-tit">' + ({ alta: 'Alta', anulacion: 'Anulación', subsanacion: 'Subsanación' })[x.operacion] + '</div><div class="lista">' +
        x.eventos.map(ev => '<div class="fila"><div class="n"><b>' + (ESTADO[ev.estado] || ['', ev.estado])[0] + ' ' + (ESTADO[ev.estado] || ['', ev.estado])[1] + '</b><small>' + fh(ev.en) + ' · ' + esc({ envio: 'envío', webhook: 'aviso de Verifacti', consulta: 'consulta', app: 'app' }[ev.via] || ev.via) +
          (ev.incidencia ? ' · incidencia' : '') + (ev.mensaje ? ' · ' + esc(ev.mensaje) : '') + (ev.huella ? ' · huella ' + esc(ev.huella.slice(0, 12)) + '…' : '') + '</small></div></div>').join('') + '</div>').join('') + '<small style="color:var(--mut)">Huella del contenido: ' + esc(f.huella.slice(0, 16)) + '…</small></details>';
      // 04/12/2026: al cerrar, se ofrece mandar la factura por correo (si está aceptada y no se ha mandado) y después cerrar la OT
      const aceptada = !f.anulada && ['aceptado', 'aceptado_errores'].includes(f.estado);
      const cp = hoja(h, async () => {
        if (aceptada && !(r.correo || {}).enviadoA) await ofrecerCorreo(f, r.correo || {});
        if (r.otsAbiertas && r.otsAbiertas.length) await ofrecerCerrarOT(r.otsAbiertas);
      });
      cp.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b) return;
        const hecho = async (r2, msg) => { if (!r2.ok) return toast(r2.error || 'No se pudo', 'err'); toast(msg); cp.remove(); await refrescar(); abrirFactura(id); };
        if (b.dataset.fcorreo) {
          b.disabled = true; const a = await elegirYMandar(f, r.correo || {}); b.disabled = false;
          if (a) { r.correo = Object.assign({}, r.correo, { enviadoA: a }); b.textContent = '📤 Enviar al cliente (ya enviada a ' + a + ')'; }
          return;
        }
        if (b.dataset.fab2) { cp.remove(); return abrirFactura(b.dataset.fab2); }
        if (b.dataset.freint) { b.disabled = true; const x = await api('POST', '/api/facturacion/registros/' + b.dataset.freint + '/reintentar'); return hecho(x, x.ok ? 'Enviada: ' + (ESTADO[x.estado] || [, x.estado])[1] : ''); }
        if (b.dataset.fsubs) {
          const nombre = prompt('Subsanar: nombre o razón social correctos del cliente (vacío = el mismo)', f.cliente || ''); if (nombre === null) return;
          const nif = prompt('NIF correcto (vacío = el mismo)', f.nif || ''); if (nif === null) return;
          const cuerpo = { nombre, nif: nif && nif !== f.nif ? nif : '' };
          if (f.noAdmitida || f.fechaOperacion) {
            const fo = prompt('Fecha de operación, el día del trabajo, en formato dd/mm/aaaa (vacío = la de la factura, ' + dm(f.fecha) + '). Nunca posterior a la factura.', f.noAdmitida ? '' : (f.fechaOperacion ? dm(f.fechaOperacion) : '')); if (fo === null) return;
            const m = fo.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
            if (fo.trim() && !m) return toast('Fecha no válida: usa dd/mm/aaaa', 'err');
            cuerpo.fecha_operacion = m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : '';
          }
          return hecho(await api('POST', '/api/facturacion/facturas/' + id + '/subsanar', cuerpo), f.noAdmitida ? 'Factura corregida y enviada' : 'Subsanación enviada');
        }
        if (b.dataset.frect) {
          const modo = confirm('¿Rectificar POR SUSTITUCIÓN (una factura nueva que sustituye entera a esta)?\n\nAceptar = sustitución · Cancelar = por diferencias (abono)') ? 'S' : 'I';
          const motivo = prompt('Motivo de la rectificación'); if (!motivo) return;
          const x = await api('POST', '/api/facturacion/facturas/' + id + '/rectificar', { modo, motivo });
          if (!x.ok) return toast(x.error || 'No se pudo', 'err');
          cp.remove(); st.pest = 'bor'; st.abrirBorrador = x.borrador; await refrescar(); return;
        }
        if (b.dataset.fanul) { const m = prompt('Motivo de la anulación'); if (!m) return; if (!confirm('¿Anular la factura ' + f.numero + '? Se comunica a Hacienda y no se puede deshacer.')) return; return hecho(await api('POST', '/api/facturacion/facturas/' + id + '/anular', { motivo: m }), 'Anulación enviada'); }
        if (b.dataset.fcobro) return hecho(await api('POST', '/api/facturacion/facturas/' + id + '/cobros', { importe: v(cp, 'kImp'), forma: v(cp, 'kFor') }), 'Cobro apuntado');
        if (b.dataset.fcanul) { if (!confirm('¿Anular este cobro?')) return; return hecho(await api('POST', '/api/facturacion/facturas/' + id + '/cobros/' + b.dataset.fcanul + '/anular'), 'Cobro anulado'); }
      });
    }

    // ---------- Borradores ----------
    async function vBorradores(c) {
      if (st.abrirBorrador) { const id = st.abrirBorrador; st.abrirBorrador = null; return editarBorrador(c, id); }
      const r = await api('GET', '/api/facturacion/borradores');
      if (!r.ok) { c.innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
      const P = st.info.puede;
      c.innerHTML = (P.borradores ? '<div class="form" style="margin:6px 0"><label>Nueva factura desde una OT (número o matrícula)<input id="bOt" type="search" placeholder="Busca la OT"></label><div class="lista" id="bOtL" style="max-height:220px;overflow:auto"></div>' +
        '<small style="color:var(--mut)">Puedes marcar varias OT del mismo cliente (flotas) y hacer una sola factura.</small><div id="bSel"></div></div>' +
        '<button class="bt sec" data-bnueva="1" style="width:100%;margin-bottom:8px">✏️ Factura en blanco</button><div id="bAlb"></div>' : '') +
        '<div class="lista">' + (r.borradores.length ? r.borradores.map(b => '<button class="fila" data-bab="' + b.id + '"><div class="n"><b>' + esc(TIPO[b.tipo]) + ' · ' + esc((b.receptor || {}).nombre || 'Sin cliente') + '</b><small>' +
          esc([(b.origen || {}).ot_num ? 'OT ' + b.origen.ot_num : '', (b.origen || {}).matricula, fh(b.modificado)].filter(Boolean).join(' · ')) + (b.error ? ' · ⚠️ ' + esc(b.error) : '') + '</small></div><b>' + (b.totales ? eur(b.totales.total) : '—') + '</b></button>').join('')
          : '<div class="vacio" style="padding:14px">No hay borradores.</div>') + '</div>';
      const sel = new Map();
      const pintarSel = () => { c.querySelector('#bSel').innerHTML = sel.size ? '<div class="chips" style="margin:6px 0">' + [...sel.values()].map(o => '<span class="chip on">OT ' + esc(o.ot) + ' · ' + esc(o.matricula) + '</span>').join('') + '</div><button class="bt pri" data-bdeot="1" style="width:100%">🧾 Preparar la factura (' + sel.size + ' OT)</button>' : ''; };
      const bi = c.querySelector('#bOt');
      if (bi) bi.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
        const l = c.querySelector('#bOtL'); if (bi.value.trim().length < 2) { l.innerHTML = ''; return; }
        const x = await api('GET', '/api/facturacion/ots?q=' + encodeURIComponent(bi.value.trim()));
        l._ots = x.ots || [];
        l.innerHTML = l._ots.map((o, i) => '<button class="fila" data-bot="' + i + '"><div class="n"><b>' + (o.abierta ? '🟢 ' : '') + 'OT ' + esc(o.ot) + ' · ' + esc(o.matricula) + '</b><small>' + esc([o.vehiculo, o.cliente].filter(Boolean).join(' · ')) + '</small></div><b>' + (sel.has(o.ref) ? '✓' : '＋') + '</b></button>').join('') || '<div class="vacio" style="padding:8px">Ninguna OT.</div>';
      }, 300); });
      // 30/11/2026: albaranes de la app sin facturar, por cliente: se marcan uno o varios (flotas y particulares) y se hace una factura
      const selA = new Set();
      let albAb = [];
      const pintarAlb = () => {
        const el = c.querySelector('#bAlb'); if (!el) return;
        if (!albAb.length) { el.innerHTML = ''; return; }
        const grupos = new Map(); for (const a of albAb) { const k = ((a.cliente || {}).nif || '') + '|' + ((a.cliente || {}).nombre || 'Sin cliente'); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(a); }
        el.innerHTML = '<div class="otf-tit">🧾 Albaranes sin facturar (' + albAb.length + ')</div><div class="lista">' + [...grupos.entries()].map(([k, as]) => '<div class="fila" style="background:var(--bg)"><div class="n"><b>' + esc(k.split('|')[1]) + '</b><small>' + esc(k.split('|')[0] || 'sin NIF') + '</small></div></div>' +
          as.map(a => '<label class="fila" style="cursor:pointer"><input type="checkbox" data-balb="' + a.id + '"' + (selA.has(a.id) ? ' checked' : '') + ' style="width:22px;height:22px;flex:none"><div class="n"><b>' + esc(a.numeroTxt) + ' · OT ' + esc(a.ot || '') + ' · ' + esc(a.matricula || '') + '</b><small>' + new Date(a.creado).toLocaleDateString('es-ES') + ' · ' + a.lineas.length + ' líneas</small></div><b>' + eur(a.totales.total) + '</b></label>').join('')).join('') + '</div>' +
          (selA.size > 1 && P.unirAlb ? '<button class="bt sec" data-bunir="1" style="width:100%;margin:8px 0 0">🔗 Unir en 1 albarán</button>' : '') +
          (selA.size ? '<button class="bt pri" data-bdealb="1" style="width:100%;margin:8px 0">🧾 Preparar la factura (' + selA.size + (selA.size > 1 ? ' albaranes' : ' albarán') + ')</button>' : '<small style="color:var(--mut);display:block;margin:4px 0 10px">Marca los del mismo cliente que van en la misma factura.</small>');
      };
      if (P.borradores) api('GET', '/api/albaranes?abiertos=1').then(x => { if (x && x.ok) { albAb = x.albaranes; pintarAlb(); } }).catch(() => {});
      c.onchange = e => { const t = e.target.closest('[data-balb]'); if (!t) return; const id = Number(t.dataset.balb); if (t.checked) selA.add(id); else selA.delete(id); pintarAlb(); };
      c.onclick = async e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.bunir) {
          if (!confirm('¿Unir los ' + selA.size + ' albaranes marcados en uno nuevo? Los unidos quedan anulados («Unido en ALB …»).')) return;
          b.disabled = true; const x = await api('POST', '/api/albaranes/unir', { albaranes: [...selA] }).catch(() => ({ ok: false, error: 'Sin conexión' }));
          if (!x.ok) { b.disabled = false; return toast(x.error || 'No se pudieron unir', 'err'); }
          toast('Unidos en ALB ' + x.numero); selA.clear(); selA.add(x.id);
          const y = await api('GET', '/api/albaranes?abiertos=1').catch(() => null); if (y && y.ok) albAb = y.albaranes; return pintarAlb();
        }
        if (b.dataset.bdealb) { b.disabled = true; const x = await api('POST', '/api/facturacion/borradores', { albaranes: [...selA] }); if (!x.ok) { b.disabled = false; return toast(x.error || 'No se pudo', 'err'); } await refrescar(true); return editarBorrador(c, x.id); }
        if (b.dataset.bot) { const o = c.querySelector('#bOtL')._ots[+b.dataset.bot]; if (sel.has(o.ref)) sel.delete(o.ref); else sel.set(o.ref, o); b.querySelector('b:last-child').textContent = sel.has(o.ref) ? '✓' : '＋'; return pintarSel(); }
        if (b.dataset.bdeot) { b.disabled = true; const x = await api('POST', '/api/facturacion/borradores', { otRefs: [...sel.keys()] }); if (!x.ok) { b.disabled = false; return toast(x.error || 'No se pudo', 'err'); } await refrescar(true); return editarBorrador(c, x.id); }
        if (b.dataset.bnueva) { const x = await api('POST', '/api/facturacion/borradores', { lineas: [], tipo: 'F2' }); if (!x.ok) return toast(x.error || 'No se pudo', 'err'); await refrescar(true); return editarBorrador(c, x.id); }
        if (b.dataset.bab) return editarBorrador(c, b.dataset.bab);
      };
    }
    async function editarBorrador(c, id) {
      const r = await api('GET', '/api/facturacion/borradores/' + id);
      if (!r.ok) { toast(r.error || 'No se pudo abrir'); return vBorradores(c); }
      const b = r.borrador, P = st.info.puede, rec = b.receptor || {}, rect = /^R/.test(b.tipo), K = r.condiciones || null;
      const ls = (b.lineas || []).map(l => Object.assign({}, l));
      if (!st.plB || st.plB.id !== id) st.plB = { id, abierta: -1 };
      const PL = st.plB, nn = x => Number(String(x ?? 0).replace(',', '.')) || 0;
      const resL = l => resumenLinea({ tipo: { mano_obra: 'mo', material: 'mat', libre: 'libre', suplido: 'sup' }[l.tipo] || 'mat', ref: l.referencia, desc: l.descripcion, cant: l.cantidad ?? 1, precio: l.precio, dto: l.dto_pct,
        importe: Math.round(nn(l.cantidad ?? 1) * nn(l.precio) * (1 - nn(l.dto_pct) / 100) * 100) / 100, aviso: Number(l.iva_pct ?? 21) !== 21 ? 'IVA ' + l.iva_pct + ' %' : '' }, esc);
      const fila = (l, i) => filaPlegable(i, PL.abierta === i, resL(l), '<div class="fac-lin" data-li="' + i + '"><div class="no-fila"><select data-lc="tipo"><option value="mano_obra"' + (l.tipo === 'mano_obra' ? ' selected' : '') + '>M. obra</option><option value="material"' + (l.tipo === 'material' ? ' selected' : '') + '>Material</option><option value="libre"' + (l.tipo === 'libre' ? ' selected' : '') + '>Libre</option><option value="suplido"' + (l.tipo === 'suplido' ? ' selected' : '') + '>Suplido</option></select>' +
        '<input data-lc="referencia" placeholder="Ref." value="' + esc(l.referencia || '') + '" style="flex:1"><button class="bt sec mini" data-lq="' + i + '">🗑️</button></div><input data-lc="descripcion" placeholder="Descripción" value="' + esc(l.descripcion || '') + '" style="width:100%">' +
        '<div class="no-fila"><label>Cant.<input data-lc="cantidad" inputmode="decimal" value="' + esc(String(l.cantidad ?? 1).replace('.', ',')) + '"></label><label>Precio<input data-lc="precio" inputmode="decimal" value="' + esc(String(l.precio ?? 0).replace('.', ',')) + '"></label>' +
        '<label>Dto %<input data-lc="dto_pct" inputmode="decimal" value="' + esc(String(l.dto_pct ?? 0).replace('.', ',')) + '"></label><label>IVA %<select data-lc="iva_pct">' + [21, 10, 4, 0].map(x => '<option' + (Number(l.iva_pct ?? 21) === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label></div></div>');
      c.innerHTML = '<div style="display:flex;gap:6px;align-items:center;margin:6px 0"><button class="bt sec" data-bvolver="1">‹ Volver</button><b style="flex:1">Borrador · ' + esc(TIPO[b.tipo]) + (b.origen && b.origen.ot_num ? ' · OT ' + esc(b.origen.ot_num) : '') + '</b></div>' +
        (rect ? '<div class="fnota">Rectificativa ' + (b.rectifica.modo === 'S' ? 'por sustitución: las líneas son la factura buena completa' : 'por diferencias: las líneas son lo que cambia (en negativo lo que se abona)') + '. Motivo: ' + esc(b.rectifica.motivo || '') + '</div>' : '') +
        '<details class="lin-cab"' + (b.tipo === 'F1' && !rec.nombre ? ' open' : '') + '><summary>👤 ' + esc(rec.nombre || 'Sin cliente') + (rec.id ? ' · ' + esc(rec.id) : '') + '<small>' + esc(TIPO[b.tipo]) + (rec.id && !rec.id_valido ? ' · ⚠️ NIF no válido' : '') + ' · pulsa para ver o cambiar los datos</small></summary>' +
        '<div class="form">' + (rect ? '' : '<label>Tipo<select id="bTipo"><option value="F1"' + (b.tipo === 'F1' ? ' selected' : '') + '>Factura completa (con NIF del cliente)</option><option value="F2"' + (b.tipo === 'F2' ? ' selected' : '') + '>Simplificada (sin NIF, hasta ' + st.info.limiteSimplificada + ' €)</option></select></label>') +
        '<div class="no-fila"><label style="flex:1">NIF / CIF<input id="rNif" value="' + esc(rec.id || '') + '"></label><label style="flex:2">Nombre o razón social<input id="rNom" value="' + esc(rec.nombre || '') + '"></label></div>' +
        (rec.id && !rec.id_valido ? '<small style="color:var(--rojo)">⚠️ El NIF no es válido: revísalo o haz una simplificada.</small>' : '') +
        '<div class="no-fila"><label style="flex:2">Dirección<input id="rDir" value="' + esc(rec.direccion || '') + '"></label><label style="flex:1">C.P.<input id="rCp" value="' + esc(rec.cp || '') + '"></label></div>' +
        '<div class="no-fila"><label style="flex:1">Población<input id="rMun" value="' + esc(rec.municipio || '') + '"></label><label style="flex:1">Provincia<input id="rPro" value="' + esc(rec.provincia || '') + '"></label><label style="flex:1">Correo<input id="rEm" value="' + esc(rec.email || '') + '"></label></div></div></details>' +
        (K ? '<div class="ga-cond">🤝 Condiciones de <b>' + esc(K.cliente) + '</b>: ' + esc(K.texto) + '</div>' : '') +
        '<small class="ga-ayuda" style="margin:2px 0">Líneas · pulsa una para cambiarla</small>' +
        botonesAnadir([{ attr: 'data-badd="material"', texto: '🔩 Material', clase: 'lin-mat' }, { attr: 'data-badd="mano_obra"', texto: '🔧 Mano de obra', clase: 'lin-mo' }]
          .concat(ctx.puede('catalogo.ver') ? [{ attr: 'data-bcat="1"', texto: '🧰 Del catálogo', clase: 'sec' }] : [], [{ attr: 'data-badd="libre"', texto: '✏️ Línea libre', clase: 'sec' }])) +
        '<div id="bLs">' + (ls.length ? ls.map(fila).join('') : '<div class="vacio" style="padding:12px">Sin líneas: añádelas con los botones de arriba.</div>') + '</div>' +
        '<div class="form"><div class="no-fila"><label style="flex:1">Dto. general %<input id="bDto" inputmode="decimal" value="' + esc(String(b.descuento || 0).replace('.', ',')) + '"></label><label style="flex:1">Forma de pago<input id="bFp" value="' + esc(b.formaPago || '') + '"></label><label style="flex:1">Fecha de la operación<input type="date" id="bFo" value="' + esc(b.fechaOperacion || '') + '"></label></div>' +
        '<label>Observaciones<textarea id="bObs" rows="2">' + esc(b.observaciones || '') + '</textarea></label></div>' +
        '<div class="co-kpi" id="bTot">' + totHtml(b) + '</div>' +
        (b.error ? '<div class="fnota err">' + esc(b.error) + '</div>' : '') +
        '<button class="bt sec" data-bguardar="1" style="width:100%;margin-top:6px">💾 Guardar</button>' +
        (P.emitir ? '<button class="bt pri" data-bemitir="1" style="width:100%;margin-top:6px">🧾 Emitir la factura' + (st.info.entorno === 'test' ? ' (pruebas)' : '') + '</button>' : '') +
        '<button class="bt sec" data-bdesc="1" style="width:100%;margin-top:6px">🗑️ Descartar el borrador</button>';
      function leer() {
        c.querySelectorAll('[data-li]').forEach(d => { const l = ls[+d.dataset.li]; d.querySelectorAll('[data-lc]').forEach(x => { l[x.dataset.lc] = x.dataset.lc === 'iva_pct' ? Number(x.value) : ['cantidad', 'precio', 'dto_pct'].includes(x.dataset.lc) ? x.value.replace(',', '.') : x.value; }); });
        return { receptor: { nif: v(c, 'rNif'), nombre: v(c, 'rNom'), direccion: v(c, 'rDir'), cp: v(c, 'rCp'), poblacion: v(c, 'rMun'), provincia: v(c, 'rPro'), email: v(c, 'rEm'), codigo: rec.codigo || '' },
          lineas: ls, tipo: v(c, 'bTipo') || undefined, descuento: v(c, 'bDto').replace(',', '.'), formaPago: v(c, 'bFp'), fechaOperacion: v(c, 'bFo'), observaciones: v(c, 'bObs') };
      }
      engancharPlegables(c, PL);
      c.oninput = c.onchange = e => { const d = e.target.closest('[data-li]'); if (!d) return; const i = +d.dataset.li, l = ls[i];
        d.querySelectorAll('[data-lc]').forEach(x => { l[x.dataset.lc] = x.dataset.lc === 'iva_pct' ? Number(x.value) : x.value.replace(/^(\d+),(\d+)$/, '$1.$2'); });
        const b2 = c.querySelector('[data-linab="' + i + '"]'); if (b2) b2.innerHTML = resL(l); };
      async function guardarB() { const x = await api('PUT', '/api/facturacion/borradores/' + id, leer()); if (!x.ok) { toast(x.error || 'No se pudo guardar', 'err'); return null; } return x.borrador; }
      c.onclick = async e => {
        const t = e.target.closest('button'); if (!t) return;
        if (t.dataset.bvolver) { await guardarB(); return vBorradores(c); }
        if (t.dataset.badd) { leer(); const mo = t.dataset.badd === 'mano_obra'; const ph = K && K.precioHora != null ? K.precioHora : st.info.precioHora, dK = K ? (mo ? K.dtoMO : t.dataset.badd === 'material' ? K.dtoMaterial : null) : null;
          ls.push({ tipo: t.dataset.badd, referencia: '', descripcion: mo ? 'MANO DE OBRA' : '', cantidad: '1', precio: mo && ph ? String(ph) : '0', dto_pct: dK != null ? String(dK) : '0', iva_pct: 21 }); PL.abierta = ls.length - 1; await guardarB(); return editarBorrador(c, id); }
        if (t.dataset.lq) { leer(); ls.splice(+t.dataset.lq, 1); PL.abierta = -1; await guardarB(); return editarBorrador(c, id); }
        if (t.dataset.bcat) {
          leer(); const x = await elegirTrabajo(ctx, { ot: (b.origen || {}).ot_ref || '', titulo: '🧰 Añadir a la factura' }); if (!x) return;
          PL.abierta = -1;
          for (const l of x.lineas) ls.push({ tipo: l.tipo === 'mo' ? 'mano_obra' : 'material', referencia: l.tipo === 'mo' ? '' : l.ref, descripcion: l.desc, cantidad: String(l.uds), precio: String(l.precio), dto_pct: String(l.dto || 0), iva_pct: 21 });
          await guardarB(); return editarBorrador(c, id);
        }
        if (t.dataset.bguardar) { const x = await guardarB(); if (x) { toast('Guardado'); return editarBorrador(c, id); } return; }
        if (t.dataset.bdesc) { if (!confirm('¿Descartar este borrador?')) return; await api('DELETE', '/api/facturacion/borradores/' + id); await refrescar(true); return vBorradores(c); }
        if (t.dataset.bemitir) {
          const x = await guardarB(); if (!x) return;
          if (!x.totales) return toast(x.error || 'Revisa las líneas', 'err');
          if (!confirm('¿Emitir la factura por ' + eur(x.totales.total) + '?\n\nSe le da número y se envía a Hacienda' + (st.info.entorno === 'test' ? ' (PRUEBAS)' : '') + '. Después ya no se puede cambiar: solo rectificar o anular.')) return;
          t.disabled = true; t.textContent = 'Emitiendo…';
          let y = await api('POST', '/api/facturacion/borradores/' + id + '/emitir');
          if (!y.ok && y.confirmar === 'duplicada' && confirm(y.error)) y = await api('POST', '/api/facturacion/borradores/' + id + '/emitir', { confirmarDuplicada: true });
          else if (!y.ok && y.confirmar) { t.disabled = false; t.textContent = '🧾 Emitir la factura'; return; }
          if (!y.ok) { t.disabled = false; t.textContent = '🧾 Emitir la factura'; return toast(y.error || 'No se pudo emitir', 'err'); }
          toast('Factura ' + y.numero + ' · ' + (ESTADO[(y.envio || {}).estado] || ['', 'enviada'])[1]);
          st.pest = 'fac'; guardar('fac_pest', 'fac'); await refrescar(); return abrirFactura(y.facturaId);
        }
      };
    }
    const totHtml = b => b.totales ? '<div><span>Base</span><b>' + eur(b.totales.base) + '</b></div><div><span>IVA</span><b>' + eur(b.totales.cuota) + '</b></div><div><span>Total</span><b>' + eur(b.totales.total) + '</b></div>' : '';

    // ---------- Ajustes ----------
    async function vAjustes(c) {
      const r = await api('GET', '/api/facturacion/config');
      if (!r.ok) { c.innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
      const pv = k => { const p = r.proveedor[k], prod = k === 'prod';
        return '<div class="otf-tit">' + (prod ? '🔴 Producción' : '🧪 Pruebas') + '</div><div class="form"><label>API key de Verifacti (' + (prod ? 'vf_prod_…' : 'vf_test_…') + ')' + (p.conClave ? ' <small>· guardada, termina en …' + esc(p.pista) + '</small>' : '') +
          '<input type="password" id="k_' + k + '" placeholder="' + (p.conClave ? 'Déjalo vacío para no cambiarla' : 'Pega aquí la clave') + '" autocomplete="off"></label>' +
          '<label>Secreto del webhook' + (p.conSecreto ? ' <small>· guardado</small>' : '') + '<input type="password" id="w_' + k + '" placeholder="' + (p.conSecreto ? 'Déjalo vacío para no cambiarlo' : 'El mismo que pongas en Verifacti') + '" autocomplete="off"></label>' +
          (prod ? '' : '<label class="aj-si"><input type="checkbox" id="sc_test"' + (p.simularCaida ? ' checked' : '') + '> Simular que Verifacti no responde (prueba de caída)</label>') +
          (p.ultimaPrueba ? '<small style="color:' + (p.ultimaPrueba.ok ? 'var(--verde)' : 'var(--rojo)') + '">' + (p.ultimaPrueba.ok ? '✅' : '❌') + ' Última prueba ' + fh(p.ultimaPrueba.en) + ': ' + esc(p.ultimaPrueba.mensaje || '') + '</small>' : '') +
          '<div style="display:flex;gap:6px"><button class="bt pri" data-akey="' + k + '" style="flex:1">💾 Guardar</button><button class="bt sec" data-aprobar="' + k + '" style="flex:1">🔌 Probar conexión</button></div></div>'; };
      const e = r.emisor;
      c.innerHTML = (r.claveMaestra ? '' : '<div class="fnota err">Falta la clave maestra del servidor (FAC_CLAVE_MAESTRA en el .env del VPS). Sin ella no se guardan las claves.</div>') +
        '<div class="fnota">Las claves se guardan cifradas y no vuelven a salir en pantalla. La de producción solo se usa después de «Pasar a producción».</div>' + pv('test') + pv('prod') +
        '<div class="otf-tit">Webhook (la respuesta de Hacienda en la app)</div><div class="form"><label>Dirección para Verifacti<input value="' + esc(r.webhook) + '" readonly onclick="this.select()"></label><small style="color:var(--mut)">Ponla en Verifacti → Webhooks con el mismo secreto. Si no llega, la app consulta el estado cada pocos minutos.</small>' + (r.ultimoWebhook ? '<small>Último aviso recibido: ' + fh(r.ultimoWebhook.cuando) + ' · ' + (r.ultimoWebhook.firmado ? 'firma correcta' : 'sin firma válida, confirmado con Verifacti') + ' · ' + r.ultimoWebhook.procesados + ' factura(s)</small>' : '<small>Todavía no ha llegado ningún aviso desde que arrancó el servidor.</small>') + '</div>' +
        '<div class="otf-tit">Emisor</div><div class="form"><div class="no-fila"><label style="flex:1">NIF<input id="eNif" value="' + esc(e.nif) + '"></label><label style="flex:2">Razón social<input id="eRaz" value="' + esc(e.razon) + '"></label></div>' +
        '<div class="no-fila"><label style="flex:2">Dirección<input id="eDir" value="' + esc(e.direccion) + '"></label><label style="flex:1">C.P.<input id="eCp" value="' + esc(e.cp) + '"></label></div>' +
        '<div class="no-fila"><label style="flex:1">Municipio<input id="eMun" value="' + esc(e.municipio) + '"></label><label style="flex:1">Provincia<input id="ePro" value="' + esc(e.provincia) + '"></label></div>' +
        '<div class="no-fila"><label style="flex:1">Teléfono<input id="eTel" value="' + esc(e.telefono) + '"></label><label style="flex:1">Correo<input id="eEm" value="' + esc(e.email) + '"></label><label style="flex:1">Web<input id="eWeb" value="' + esc(e.web) + '"></label></div>' +
        '<label>Registro mercantil (pie legal)<input id="eReg" value="' + esc(e.registro) + '"></label><button class="bt pri" data-aemisor="1">💾 Guardar emisor</button></div>' +
        '<div class="otf-tit">Series</div><div class="lista">' + r.series.map(s => '<div class="fila"' + (s.activa ? '' : ' style="opacity:.55"') + '><div class="n"><b>' + esc(s.codigo) + ' · ' + esc(s.tipo) + '</b><small>' + (s.entorno === 'test' ? 'pruebas' : 'producción') + ' · ' + s.ejercicio + (s.activa ? ' · en uso' : ' · preparada') + '</small></div><b>próx. ' + s.siguiente + '</b></div>').join('') + '</div>' +
        '<small style="color:var(--mut)">F ordinaria, R rectificativa, T simplificada, una por año (a confirmar con la gestoría).</small>' +
        (r.entorno === 'prod' ? '<details style="margin-top:6px"><summary><b>Seguir la numeración del programa anterior</b></summary><div class="form"><small style="color:var(--mut)">Solo mientras ese tipo no tenga ninguna factura real este año. La serie de la app de ese tipo deja de usarse.</small>' +
          '<div class="no-fila"><label style="flex:2">Tipo<select id="scTipo"><option value="ordinaria">Ordinaria (con NIF)</option><option value="rectificativa">Rectificativa</option><option value="simplificada">Simplificada</option></select></label>' +
          '<label style="flex:1">Serie<input id="scCod" placeholder="26"></label><label style="flex:1">Siguiente número<input id="scSig" inputmode="numeric" placeholder="261095"></label></div>' +
          '<button class="bt sec" data-aserie="1">🔢 Usar esta serie</button></div></details>' : '') +
        '<div class="otf-tit">Ajustes</div><div class="form"><label>Límite de la simplificada (€ con IVA)<input id="aLim" inputmode="decimal" value="' + esc(String(r.ajustes.limiteSimplificada).replace('.', ',')) + '"></label>' +
        '<div class="otf-tit" style="margin:4px 0">Quién puede pasar a producción</div>' + r.usuarios.map(u => '<label class="aj-si"><input type="checkbox" data-aprod="' + u.id + '"' + (r.ajustes.produccion.includes(u.id) ? ' checked' : '') + '> ' + esc(u.nombre) + '</label>').join('') +
        '<label>Declaración responsable de la App Reyman (texto que se verá en la app)<textarea id="aDecl" rows="6">' + esc(r.ajustes.declaracion) + '</textarea></label>' +
        '<div class="otf-tit" style="margin:4px 0">✉️ Correo de la factura al cliente</div>' +
        '<small style="color:var(--mut)">Puedes usar: {cliente} {numero} {importe} {fecha} {matricula} {ot} {empresa} {titular} {iban} {banco}. Con texto delante, solo sale si hay dato: «{ de tu vehículo matricula}».</small>' +
        '<label>Asunto<input id="aCoAs" value="' + esc(r.ajustes.correo.asunto) + '"></label>' +
        '<label>Texto del correo<textarea id="aCoTx" rows="7">' + esc(r.ajustes.correo.texto) + '</textarea></label>' +
        '<div class="otf-tit" style="margin:4px 0">🏦 Pago por transferencia</div>' +
        '<small style="color:var(--mut)">Se añade al correo cuando la forma de pago de la factura o la del cliente en su ficha es transferencia, y hay IBAN.</small>' +
        '<label>IBAN<input id="aCoIban" value="' + esc(r.ajustes.correo.iban) + '" placeholder="ES00 0000 0000 0000 0000 0000"></label>' +
        '<label>Titular de la cuenta<input id="aCoTit" value="' + esc(r.ajustes.correo.titular) + '" placeholder="(vacío = la razón social)"></label>' +
        '<label>Banco<input id="aCoBan" value="' + esc(r.ajustes.correo.banco) + '"></label>' +
        '<label>Texto de la transferencia<textarea id="aCoTr" rows="4">' + esc(r.ajustes.correo.transferencia) + '</textarea></label>' +
        (r.proveedor.test.declaracion ? '<small style="color:var(--mut)">Verifacti: ' + esc(JSON.stringify(r.proveedor.test.declaracion).slice(0, 200)) + '</small>' : '') +
        '<button class="bt pri" data-aaj="1">💾 Guardar ajustes</button></div>';
      c.onclick = async ev => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.akey) { const k = b.dataset.akey;
          const x = await api('PUT', '/api/facturacion/config/proveedor', Object.assign({ entorno: k, apiKey: v(c, 'k_' + k), webhookSecreto: v(c, 'w_' + k) }, k === 'test' ? { simularCaida: v(c, 'sc_test') } : {}));
          if (!x.ok) return toast(x.error || 'No se pudo', 'err'); toast('Guardado'); await refrescar(true); return vAjustes(c); }
        if (b.dataset.aprobar) { b.disabled = true; b.textContent = 'Probando…'; const x = await api('POST', '/api/facturacion/config/probar', { entorno: b.dataset.aprobar }); toast(x.ok ? '✅ Conexión correcta' : '❌ ' + (x.error || 'Sin conexión'), x.ok ? undefined : 'err'); return vAjustes(c); }
        if (b.dataset.aemisor) { const x = await api('PUT', '/api/facturacion/config/emisor', { nif: v(c, 'eNif'), razon: v(c, 'eRaz'), direccion: v(c, 'eDir'), cp: v(c, 'eCp'), municipio: v(c, 'eMun'), provincia: v(c, 'ePro'), telefono: v(c, 'eTel'), email: v(c, 'eEm'), web: v(c, 'eWeb'), registro: v(c, 'eReg') });
          return toast(x.ok ? 'Emisor guardado' : x.error || 'No se pudo', x.ok ? undefined : 'err'); }
        if (b.dataset.aserie) { const tipo = v(c, 'scTipo'), codigo = v(c, 'scCod').trim().toUpperCase(), sig = v(c, 'scSig').replace(/\D/g, '');
          if (!codigo || !sig) return toast('Pon la serie y el siguiente número', 'err');
          if (!confirm('Las facturas ' + tipo + 's reales de este año saldrán como ' + codigo + '/' + sig + ', ' + codigo + '/' + (Number(sig) + 1) + '… ¿Seguro?')) return;
          const x = await api('POST', '/api/facturacion/config/serie-continuar', { tipo, codigo, siguiente: Number(sig) });
          if (!x.ok) return toast(x.error || 'No se pudo', 'err'); toast('Siguiente factura: ' + codigo + '/' + x.siguiente); await refrescar(true); return vAjustes(c); }
        if (b.dataset.aaj) { const x = await api('PUT', '/api/facturacion/config/ajustes', { limiteSimplificada: v(c, 'aLim'), declaracion: c.querySelector('#aDecl').value, correo: { asunto: v(c, 'aCoAs'), texto: c.querySelector('#aCoTx').value, iban: v(c, 'aCoIban'), titular: v(c, 'aCoTit'), banco: v(c, 'aCoBan'), transferencia: c.querySelector('#aCoTr').value }, produccion: [...c.querySelectorAll('[data-aprod]:checked')].map(i => Number(i.dataset.aprod)) });
          return toast(x.ok ? 'Ajustes guardados' : x.error || 'No se pudo', x.ok ? undefined : 'err'); }
      };
    }

    // ---------- Estado de preparación ----------
    async function vPreparacion(c) {
      const r = await api('GET', '/api/facturacion/preparacion');
      if (!r.ok) { c.innerHTML = '<div class="vacio">' + esc(r.error) + '</div>'; return; }
      const fila = (x, pre) => '<div class="fila"><span style="font-size:20px">' + (x.ok ? '✅' : '⬜') + '</span><div class="n"><b>' + esc(x.texto) + '</b><small>' + (x.manual ? 'a mano' + (x.quien ? ' · ' + esc(x.quien) + ' ' + fh(x.en) : '') : x.lanzable ? 'con botón' + (x.en ? ' · ' + fh(x.en) : '') : 'se comprueba solo') + (x.detalle && x.detalle.nota ? ' · ' + esc(x.detalle.nota) : '') + '</small></div>' +
        (x.manual && r.entorno === 'test' ? '<button class="bt sec mini" data-pmarca="' + pre + x.clave + '" data-pok="' + (x.ok ? 0 : 1) + '">' + (x.ok ? '↩︎' : '✔ Hecho') + '</button>' : '') +
        (x.lanzable && r.entorno === 'test' ? '<button class="bt sec mini" data-planz="' + x.clave + '">▶ Probar</button>' : '') + '</div>';
      c.innerHTML = (r.entorno === 'prod' ? '<div class="fnota" style="background:var(--verdeBg);color:var(--verde)">✅ Facturación real activada el ' + fh(r.activadoEn) + '.</div>' : '') +
        '<div class="otf-tit">Batería de pruebas (entorno de pruebas)</div><div class="lista">' + r.pruebas.map(x => fila(x, '')).join('') + '</div>' +
        '<small style="color:var(--mut)">Se comprueban con las facturas de prueba: haz una F1 de una OT, una de varias OT, una simplificada, rectifica (diferencias y sustitución), anula, subsana el nombre o el NIF de una, y activa «Simular que Verifacti no responde» en Ajustes para la caída. XML: ' + r.xml.xml + ' de ' + r.xml.aceptados + ' · registro legal ' + (r.log.ok ? 'íntegro (' + r.log.eventos + ' eventos)' : '⚠️ ROTO') + '.</small>' +
        '<div class="otf-tit">Para pasar a producción</div><div class="lista">' + r.comprobaciones.map(x => fila(x, 'prod:')).join('') + '</div>' +
        (r.entorno === 'test' ? '<button class="bt sec" data-pvaciar="1" style="width:100%;margin-top:10px">🗑️ Vaciar pruebas</button>' +
          (r.puedeActivar ? '<div class="fac-prod"><b>🚀 Pasar a producción</b><p>Desde ese momento la app factura en real y GemiCar deja de facturar. No hay vuelta atrás.</p><div class="form"><label>Escribe: ACTIVAR FACTURACION REAL<input id="pFrase" autocomplete="off"></label><label>Código de tu app de verificación<input id="pCod" inputmode="numeric" autocomplete="one-time-code"></label></div>' +
            '<button class="bt pri" data-pprod="1" style="width:100%"' + (r.listo ? '' : ' disabled') + '>' + (r.listo ? '🚀 Activar la facturación real' : 'Falta completar la lista') + '</button></div>' : '<small style="display:block;color:var(--mut);margin-top:8px">Solo las personas autorizadas en Ajustes pueden pasar a producción.</small>') : '');
      c.onclick = async ev => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.pmarca) { const ok = b.dataset.pok === '1'; const nota = ok ? prompt('Nota (opcional)', '') : ''; if (nota === null) return; const x = await api('POST', '/api/facturacion/preparacion/marcar', { clave: b.dataset.pmarca, ok, nota }); if (!x.ok) return toast(x.error || 'No se pudo', 'err'); return vPreparacion(c); }
        if (b.dataset.planz) { b.disabled = true; b.textContent = 'Probando…'; const x = await api('POST', '/api/facturacion/preparacion/lanzar', { clave: b.dataset.planz }); toast(x.ok ? (x.ok === true ? '✅ ' : '') + (x.detalle || 'Hecho') : '❌ ' + (x.error || x.detalle || 'Falló'), x.ok ? undefined : 'err'); return vPreparacion(c); }
        if (b.dataset.pvaciar) { if (!confirm('¿Borrar TODAS las facturas de PRUEBAS? (las reales no se tocan)')) return; const x = await api('POST', '/api/facturacion/vaciar-pruebas'); toast(x.ok ? 'Pruebas vaciadas' : x.error || 'No se pudo', x.ok ? undefined : 'err'); await refrescar(true); return vPreparacion(c); }
        if (b.dataset.pprod) {
          if (!confirm('ÚLTIMA CONFIRMACIÓN: ¿activar la facturación real? Desde ahora las facturas van a Hacienda de verdad y GemiCar no debe facturar.')) return;
          const x = await api('POST', '/api/facturacion/produccion', { frase: v(c, 'pFrase'), codigo: v(c, 'pCod') });
          if (!x.ok) return toast(x.error || 'No se pudo', 'err');
          toast('🧾 Facturación real activada'); await refrescar(); return;
        }
      };
    }

    async function refrescar(sinPintar) { const r = await api('GET', '/api/facturacion').catch(() => null); if (r && r.ok) st.info = r; if (!sinPintar) pintar(); }
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.fpest) { st.pest = b.dataset.fpest; guardar('fac_pest', st.pest); return pintar(); }
      if (b.dataset.ffil !== undefined) { st.filtro = b.dataset.ffil; return vFacturas(el.querySelector('#fC')); }
      if (b.dataset.fab) return abrirFactura(b.dataset.fab);
    });
    el.innerHTML = '<div class="vacio">Cargando…</div>';
    await cargar();
    return { destroy() { clearTimeout(timer); } };
  }
};
