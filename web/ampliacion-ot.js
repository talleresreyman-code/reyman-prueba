// Ficha de la OT → 🔎 Avería oculta: lo que aparece durante la reparación se comunica al cliente (máx. 48 h) con su importe
// y un enlace para dar su conformidad línea a línea. Debajo, los trabajos aplazados de este coche (lo que no aceptó otras veces).
const eur = n => Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const PRIO = [['u', 'Urgente'], ['r', 'Recomendable'], ['e', 'Puede esperar']];
import { elegirEnvio } from './elegir-envio.js';

export async function hojaAmpliacion({ api, toast, esc }, o) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja io-hoja';
  document.body.appendChild(capa);
  const base = '/api/taller/' + encodeURIComponent(o.id);
  let apl = [], hecho = null, medios = [], elegidos = new Set();
  const fila = () => '<div class="am-l"><input class="amT" placeholder="TRABAJO O PIEZA"><input class="amI" inputmode="decimal" placeholder="€ sin IVA"><label><input type="checkbox" class="amM"> M.O.</label><select class="amP">' + PRIO.map(([k, t]) => '<option value="' + k + '">' + t + '</option>').join('') + '</select></div>';
  async function cargar() {
    const [r, m] = await Promise.all([api('GET', base + '/aplazados').catch(() => null), api('GET', '/api/medios?ot=' + encodeURIComponent(o.id)).catch(() => null)]);
    apl = r && r.ok ? r.aplazados : []; medios = m && m.ok ? m.medios.filter(x => x.estado === 'listo') : [];
    // por defecto, las del diagnóstico de hoy no se marcan solas: se eligen (son opcionales)
    pintar();
  }
  function pintar() {
    const cab = '<h3>🔎 Avería oculta · OT ' + esc(o.num || '') + '</h3><small style="color:var(--mut)">' + esc(o.mat || '') + ' · ' + esc([o.marca, o.modelo].filter(Boolean).join(' ')) + '</small>';
    const aplH = apl.length ? '<div class="asis-cab"><h3>🕗 Trabajos aplazados de este coche</h3></div><div class="lista">' + apl.map(x => '<div class="fila"><div class="n"><b>' + esc(x.texto) + '</b><small>' + esc({ u: 'Urgente', r: 'Recomendable', e: 'Puede esperar' }[x.prio]) + ' · ' + eur(x.importe) + ' sin IVA · OT ' + esc(x.ot) + '</small></div>' +
      '<button class="bt sec mini" data-apl="' + x.id + ':hecho">Hecho</button><button class="bt sec mini" data-apl="' + x.id + ':descartado">✖</button></div>').join('') + '</div>' : '';
    if (hecho) {
      capa.innerHTML = '<div>' + cab + (hecho.enviado
          ? '<div class="fnota" style="margin-top:10px;background:var(--verdeBg);color:var(--verde)">✅ Enviada al cliente por ' + (hecho.canal === 'correo' ? 'correo' : 'WhatsApp') + ' (PDF y enlace). Cuando conteste, te llega un aviso y el justificante sale solo.</div>'
          : '<div class="fnota err" style="margin-top:10px">⚠️ No se ha podido enviar sola' + (hecho.envioError ? ': ' + esc(hecho.envioError) : '') + '. Mándasela tú ahora (tiene que saberlo en menos de 48 h).</div>' +
            (hecho.whatsapp ? '<a class="bt pri" style="display:block;text-align:center;margin-top:8px" href="' + esc(hecho.whatsapp) + '" target="_blank" rel="noopener">💬 Abrir WhatsApp con el mensaje</a>' : '')) +
        (hecho.pdf ? '<a class="bt sec" style="display:block;text-align:center;margin-top:8px" href="' + esc(hecho.pdf) + '" target="_blank" rel="noopener">📄 Ver el PDF de la ampliación</a>' : '') +
        '<button class="bt sec" data-amcopiar="1" style="width:100%;margin-top:8px">📋 Copiar el mensaje</button><textarea readonly rows="7" style="width:100%;margin-top:8px">' + esc(hecho.texto) + '</textarea>' +
        aplH + '<button class="bt sec" data-amc="1" style="width:100%;margin-top:10px">Cerrar</button></div>';
      return;
    }
    capa.innerHTML = '<div class="rcp">' + cab +
      '<label class="rcp-l">Qué habéis encontrado (lo lee el cliente)<textarea id="amMot" rows="3" placeholder="Ej.: al desmontar las pastillas, los discos están por debajo del mínimo y tienen grietas."></textarea></label>' +
      '<b style="display:block;margin-top:8px">Trabajos y piezas</b><div id="amLs">' + fila() + '</div><button class="bt sec mini" data-ammas="1">➕ Otra línea</button>' +
      '<div class="fnota" style="margin-top:8px">Importes sin IVA (el total se le enseña con IVA). El cliente da su conformidad en el enlace; no se repara sin ella.</div>' +
      (medios.length ? '<b style="display:block;margin-top:10px">📷 Fotos y vídeos para el cliente <small style="font-weight:400;color:var(--mut)">(opcional: toca para elegir)</small></b><div class="am-med">' +
        medios.slice(0, 24).map(m => '<button type="button" class="' + (elegidos.has(m.id) ? 'on' : '') + '" data-ammed="' + m.id + '">' + (m.mini || m.tipo !== 'video' ? '<img src="' + esc(m.mini || m.url) + '" alt="" loading="lazy">' : '<span>▶</span>') + (m.tipo === 'video' ? '<i>▶</i>' : '') + '</button>').join('') + '</div>' : '') +
      '<button class="bt pri" data-amok="1" style="width:100%;margin-top:10px">📤 Enviar al cliente por WhatsApp</button>' +
      '<button class="bt sec" data-amok="1" data-amsolo="1" style="width:100%;margin-top:6px">Solo preparar (la mando yo)</button>' + aplH +
      '<button class="bt sec" data-amc="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
  }
  capa.addEventListener('click', async e => {
    let t;
    if (e.target.closest('[data-amc]')) return capa.remove();
    if (e.target.closest('[data-ammas]')) { capa.querySelector('#amLs').insertAdjacentHTML('beforeend', fila()); return; }
    if (e.target.closest('[data-amcopiar]')) { try { await navigator.clipboard.writeText(hecho.texto); toast('Mensaje copiado'); } catch (er) { toast('Selecciona el texto y cópialo'); } return; }
    if ((t = e.target.closest('[data-apl]'))) { const [id, est] = t.dataset.apl.split(':'); const r = await api('POST', '/api/taller/aplazados/' + id, { estado: est }); if (!r.ok) return toast(r.error || 'Error'); return cargar(); }
    if ((t = e.target.closest('[data-ammed]'))) { const id = Number(t.dataset.ammed); elegidos.has(id) ? elegidos.delete(id) : elegidos.add(id); t.classList.toggle('on'); return; }
    if ((t = e.target.closest('[data-amok]'))) {
      const lineas = [...capa.querySelectorAll('.am-l')].map(x => ({ t: x.querySelector('.amT').value, importe: x.querySelector('.amI').value, mo: x.querySelector('.amM').checked, prio: x.querySelector('.amP').value })).filter(l => l.t.trim());
      const solo = !!t.dataset.amsolo;
      let dest = {};
      if (!solo) {
        const tl = await api('GET', '/api/taller/' + encodeURIComponent(o.id) + '/documentos/telefonos').catch(() => null);
        const d = await elegirEnvio({ esc, titulo: 'Ampliación a ' + ((tl && tl.cliente) || 'el cliente'), telefonos: (tl && tl.telefonos) || [], emails: (tl && tl.emails) || [] });
        if (!d) return;
        dest = d.canal === 'correo' ? { canal: 'correo', email: d.email } : { telefono: d.telefono };
      }
      t.disabled = true;
      const r = await api('POST', base + '/ampliacion', Object.assign({ motivo: capa.querySelector('#amMot').value, lineas, medios: [...elegidos], enviar: !solo }, dest));
      t.disabled = false;
      if (!r.ok) return toast(r.error || 'No se pudo preparar');
      hecho = r; pintar();
    }
  });
  pintar(); cargar();
}
