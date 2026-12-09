// Archivo de documentos al cliente: cada OR, presupuesto, hoja de entrega y albarán que se emite queda guardado aquí
// tal cual se entregó (PDF/A con su huella SHA-256), con el registro de quién lo vio, imprimió o envió.
// Nada se puede cambiar ni borrar: si cambian los datos, sale una versión nueva y la anterior se conserva.
import { botonesDoc } from '../imprimir.js';

const fecha = s => s ? new Date(s).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const dia = s => s ? new Date(s).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }) : '';
const TIPOS = { '': 'Todos', or: 'Órdenes de reparación', pre: 'Presupuestos', entrega: 'Hojas de entrega', alb: 'Albaranes' };
const EVENTOS = { emitido: '🆕 Emitido', nueva_version: '🆕 Versión nueva', firmado: '✍️ Firmado por el cliente',visto: '👁 Visto', descargado: '⬇️ Descargado', impreso: '🖨️ Impreso', enviado: '📤 Enviado', entregado_papel: '📄 Entregado en papel', copiado: '☁️ Copia en OneDrive', verificado: '🔎 Comprobado', bloqueado: '🔒 Bloqueado', borrado: '🗑️ Archivo borrado (fin de plazo)' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { q: '', tipo: '', d: null, abierto: null, det: null };

    async function cargar() {
      const r = await api('GET', '/api/archivo?' + new URLSearchParams({ q: st.q, tipo: st.tipo }));
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
      st.d = r; pintar();
    }

    function detalle() {
      const x = st.det; if (!x) return '<div class="vacio">Cargando…</div>';
      const d = x.documento;
      return '<div class="ar-det">' +
        '<div class="ar-acc">' + botonesDoc('/api/archivo/' + d.id + '/pdf', '👁 Ver') +
        '<button class="bt sec" data-env="' + d.id + '">📤 Anotar envío</button><button class="bt sec" data-papel="' + d.id + '">📄 Entregado en papel</button><button class="bt sec" data-verif="' + d.id + '">🔎 Comprobar</button></div>' +
        '<small>Huella SHA-256: <code>' + esc(d.sha256) + '</code><br>' + (d.pdfa ? 'PDF/A (formato de archivo a largo plazo)' : 'PDF') + ' · ' + Math.round(d.bytes / 1024) + ' KB' +
        (d.firmado ? ' · firmado por el cliente' : '') + ' · se conserva hasta el ' + dia(d.conservarHasta) +
        (d.onedrive ? '<br>☁️ Copia en OneDrive: ' + esc(d.onedrive.ruta) : '<br>☁️ Pendiente de copiar en OneDrive') + '</small>' +
        (x.versiones.length > 1 ? '<div class="pa-cat">Versiones</div>' + x.versiones.map(v => '<div class="ar-ev">v' + v.version + ' · ' + fecha(v.creado_en) + (v.id === d.id ? ' · <b>esta</b>' : '') + '</div>').join('') : '') +
        '<div class="pa-cat">Registro</div>' + x.registro.map(r => '<div class="ar-ev">' + fecha(r.ts) + ' · ' + (EVENTOS[r.evento] || esc(r.evento)) +
          (r.canal ? ' · ' + esc(r.canal) : '') + (r.destinatario ? ' · ' + esc(r.destinatario) : '') + (r.quien ? ' · ' + esc(r.quien) : '') + '</div>').join('') + '</div>';
    }

    function pintar() {
      const d = st.d;
      const foco = document.activeElement && document.activeElement.id === 'arBuscar', pos = foco ? document.activeElement.selectionStart : 0;
      let h = '<div class="t-buscar"><span>🔍</span><input type="search" id="arBuscar" placeholder="Buscar: número, OT, matrícula, cliente…" value="' + esc(st.q) + '" autocomplete="off"></div>' +
        '<div class="chips">' + Object.entries(TIPOS).map(([k, t]) => '<button class="chip' + (st.tipo === k ? ' on' : '') + '" data-tipo="' + k + '">' + t + '</button>').join('') + '</div>' +
        '<small style="display:block;color:var(--mut);margin:6px 0">' + d.resumen.n + ' documentos' + (d.resumen.sin_copia ? ' · ' + d.resumen.sin_copia + ' sin copia en OneDrive todavía' : '') +
        (d.ultimaVerificacion ? ' · última comprobación ' + fecha(d.ultimaVerificacion.en) + (d.ultimaVerificacion.ok === false ? ' ⚠️ con fallos' : ' ✅') : '') + '</small>';
      if (!d.documentos.length) h += '<div class="vacio"><b>🗄️</b>' + (st.q || st.tipo ? 'No hay documentos con este filtro.' : 'Todavía no hay documentos.<br>Se guardan solos al firmar una OR o al sacar un presupuesto, una hoja de entrega o un albarán.') + '</div>';
      for (const x of d.documentos) {
        h += '<div class="ar-fila' + (st.abierto === x.id ? ' on' : '') + '"><div class="ar-cab" data-abrir="' + x.id + '"><b>' + esc(x.tipoTxt) + ' ' + esc(x.numero) + (x.version > 1 ? ' · v' + x.version : '') + '</b>' +
          (!x.vigente ? ' <span class="et">sustituida</span>' : '') + (x.bloqueado ? ' <span class="et">🔒 bloqueado</span>' : '') +
          '<br><small>' + fecha(x.creado) + (x.matricula ? ' · ' + esc(x.matricula) : '') + (x.cliente ? ' · ' + esc(x.cliente) : '') + (x.ot ? ' · OT ' + esc(x.ot) : '') + (x.onedrive ? ' · ☁️' : '') + '</small></div>' +
          (st.abierto === x.id ? detalle() : '') + '</div>';
      }
      if (d.puede.verificar) h += '<div style="margin-top:12px"><button class="bt sec" data-todo="1">🔎 Comprobar todo el archivo</button></div>';
      h += '<div class="ay-pie">Los documentos no se pueden cambiar ni borrar. Si se corrige algo, sale una versión nueva y la anterior se queda guardada. Se conservan ' + 'el plazo legal y después se bloquean y se eliminan solos.</div>';
      el.innerHTML = h;
      if (foco) { const i = el.querySelector('#arBuscar'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} }
    }

    async function abrir(id) {
      if (st.abierto === id) { st.abierto = null; return pintar(); }
      st.abierto = id; st.det = null; pintar();
      const r = await api('GET', '/api/archivo/' + id);
      if (!r.ok) { toast(r.error || 'No se pudo abrir'); st.abierto = null; return pintar(); }
      st.det = r; pintar();
    }

    const onClick = async e => {
      const t = e.target.closest('[data-tipo],[data-abrir],[data-env],[data-papel],[data-verif],[data-todo]'); if (!t) return;
      if (t.dataset.tipo !== undefined) { st.tipo = t.dataset.tipo; st.abierto = null; return cargar(); }
      if (t.dataset.abrir) return abrir(Number(t.dataset.abrir));
      if (t.dataset.env) {
        const dest = prompt('¿A quién y por dónde se envió? (por ejemplo: correo cliente@… o WhatsApp 6xx…)'); if (!dest) return;
        const r = await api('POST', '/api/archivo/' + t.dataset.env + '/evento', { evento: 'enviado', canal: /@/.test(dest) ? 'correo' : 'whatsapp', destinatario: dest });
        toast(r.ok ? 'Envío anotado' : r.error || 'Error'); st.abierto = null; return abrir(Number(t.dataset.env));
      }
      if (t.dataset.papel) {
        const r = await api('POST', '/api/archivo/' + t.dataset.papel + '/evento', { evento: 'entregado_papel', canal: 'papel' });
        toast(r.ok ? 'Anotado: entregado en papel' : r.error || 'Error'); st.abierto = null; return abrir(Number(t.dataset.papel));
      }
      if (t.dataset.verif) {
        const r = await api('POST', '/api/archivo/' + t.dataset.verif + '/verificar');
        toast(!r.ok ? r.error || 'Error' : r.integro ? '✅ Documento íntegro: no ha cambiado nada' : '⚠️ ' + (r.motivo || 'El archivo no coincide'));
        st.abierto = null; return abrir(Number(t.dataset.verif));
      }
      if (t.dataset.todo) {
        toast('Comprobando el archivo…');
        const r = await api('POST', '/api/archivo/verificar-todo');
        toast(!r.ok ? r.error || 'Error' : r.integro ? '✅ Todo correcto: ' + r.documentos + ' documentos y ' + r.registros + ' anotaciones' : '⚠️ Hay ' + (r.archivos.length + r.fallosCadena.length) + ' fallos. Avisa a administración.');
        return cargar();
      }
    };
    let tm;
    const onInput = e => { if (e.target.id === 'arBuscar') { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value; st.abierto = null; cargar(); }, 350); } };
    el.addEventListener('click', onClick); el.addEventListener('input', onInput);
    await cargar().catch(() => toast('No se pudo cargar el archivo'));
    return { destroy() { el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); } };
  }
};
