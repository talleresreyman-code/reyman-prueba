// 04/12/2026 (José): «al darle a enviar, que se pueda elegir por mail o WhatsApp». Hoja común para elegir el canal y el destino.
// elegirEnvio({ esc, titulo, telefonos: [{tel, etiqueta, movil}], emails: [{email, etiqueta}], canal: 'whatsapp'|'correo', canales })
//   → Promise<{ canal: 'whatsapp', telefono } | { canal: 'correo', email } | null>
const fmtTel = t => '+' + String(t).replace(/^(34)(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4');
const telOk = v => { const d = v.replace(/\D/g, ''); return /^\s*(\+|00)/.test(v) ? d.length >= 8 : /^[6789]\d{8}$/.test(d) || /^34[6789]\d{8}$/.test(d); };
const mailOk = v => v.split(/[,;\s]+/).filter(Boolean).length > 0 && v.split(/[,;\s]+/).filter(Boolean).every(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

export function elegirEnvio({ esc, titulo = '', telefonos = [], emails = [], canal = '', canales = ['whatsapp', 'correo'] }) {
  return new Promise(resolve => {
    let c = canales.includes(canal) ? canal : (telefonos.length || !emails.length ? 'whatsapp' : 'correo');
    if (!canales.includes(c)) c = canales[0];
    const capa = document.createElement('div'); capa.className = 'tel-capa';
    document.body.appendChild(capa);
    const fin = v => { capa.remove(); resolve(v); };
    function pintar() {
      const wa = c === 'whatsapp';
      const ops = wa ? telefonos.map((t, i) => '<label class="tel-op"><input type="radio" name="envop" value="' + i + '"' + (i === 0 ? ' checked' : '') + '><span><b>' + esc(fmtTel(t.tel)) + '</b><small>' + esc(t.etiqueta || '') + (t.movil === false ? ' · ⚠️ parece un fijo' : '') + '</small></span></label>').join('')
        : emails.map((e, i) => '<label class="tel-op"><input type="radio" name="envop" value="' + i + '"' + (i === 0 ? ' checked' : '') + '><span><b>' + esc(e.email) + '</b><small>' + esc(e.etiqueta || '') + '</small></span></label>').join('');
      const hay = wa ? telefonos.length : emails.length;
      capa.innerHTML = '<div class="hoja-fondo" data-envx="1"></div><div class="hoja tel-hoja"><div class="hoja-tit"><b>¿Cómo lo enviamos?</b></div>' +
        (titulo ? '<div class="hoja-sub">' + esc(titulo) + '</div>' : '') +
        (canales.length > 1 ? '<div class="chips" style="margin:6px 0 8px">' + canales.map(k => '<button class="chip' + (k === c ? ' on' : '') + '" data-envc="' + k + '">' + (k === 'whatsapp' ? '💬 WhatsApp' : '✉️ Correo') + '</button>').join('') + '</div>' : '') +
        ops +
        '<label class="tel-op"><input type="radio" name="envop" value="nuevo"' + (hay ? '' : ' checked') + '><span><b>' + (wa ? 'Otro número' : 'Otro correo') + '</b>' +
        (wa ? '<input type="tel" inputmode="tel" id="envNuevo" placeholder="600 123 456 o +351…" autocomplete="off">' : '<input type="email" inputmode="email" id="envNuevo" placeholder="cliente@correo.es (varios, con comas)" autocomplete="off">') + '</span></label>' +
        (wa ? '<small class="tel-nota">Si escribes uno nuevo se recuerda para este coche.</small>' : '<small class="tel-nota">Sale desde el correo del taller con el PDF adjunto.</small>') +
        '<div class="tel-bts"><button class="bt sec" data-envx="1">Cancelar</button><button class="bt pri" data-envok="1">' + (wa ? '💬 Enviar por WhatsApp' : '✉️ Enviar por correo') + '</button></div></div>';
      const nuevo = capa.querySelector('#envNuevo');
      nuevo.addEventListener('focus', () => { capa.querySelector('input[value="nuevo"]').checked = true; });
      if (!hay) setTimeout(() => nuevo.focus(), 50);
    }
    capa.addEventListener('click', e => {
      if (e.target.closest('[data-envx]')) return fin(null);
      const ch = e.target.closest('[data-envc]'); if (ch) { c = ch.dataset.envc; return pintar(); }
      if (!e.target.closest('[data-envok]')) return;
      const sel = capa.querySelector('input[name="envop"]:checked'); if (!sel) return;
      const nuevo = capa.querySelector('#envNuevo');
      if (sel.value === 'nuevo') {
        const v = nuevo.value.trim();
        if (!(c === 'whatsapp' ? telOk(v) : mailOk(v))) { nuevo.classList.add('mal'); nuevo.focus(); return; }
        return fin(c === 'whatsapp' ? { canal: c, telefono: v } : { canal: c, email: v.split(/[,;\s]+/).filter(Boolean).join(', ') });
      }
      const i = Number(sel.value);
      fin(c === 'whatsapp' ? { canal: c, telefono: telefonos[i].tel } : { canal: c, email: emails[i].email });
    });
    pintar();
  });
}
