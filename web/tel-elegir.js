// Elegir a qué teléfono enviar un WhatsApp al cliente: el de GemiCar, otro de la ficha, uno usado antes o uno nuevo.
// Devuelve el teléfono elegido (texto) o null si se cancela.
export function elegirTelefono({ esc, titulo, telefonos = [], boton = '📤 Enviar' }) {
  return new Promise(resolve => {
    const capa = document.createElement('div');
    capa.className = 'tel-capa';
    const fmt = t => '+' + t.replace(/^(34)(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4');
    const primero = telefonos.length ? 0 : -1;
    capa.innerHTML = '<div class="hoja-fondo" data-telx="1"></div><div class="hoja tel-hoja"><div class="hoja-tit"><b>¿A qué teléfono?</b></div>' +
      (titulo ? '<div class="hoja-sub">' + esc(titulo) + '</div>' : '') +
      telefonos.map((t, i) => '<label class="tel-op"><input type="radio" name="telop" value="' + i + '"' + (i === primero ? ' checked' : '') + '><span><b>' + esc(fmt(t.tel)) + '</b><small>' + esc(t.etiqueta) + (t.movil ? '' : ' · ⚠️ parece un fijo') + '</small></span></label>').join('') +
      '<label class="tel-op"><input type="radio" name="telop" value="nuevo"' + (primero < 0 ? ' checked' : '') + '><span><b>Otro número</b><input type="tel" inputmode="tel" id="telNuevo" placeholder="600 123 456 o +351…" autocomplete="off"></span></label>' +
      '<small class="tel-nota">Si escribes uno nuevo se recuerda para este coche.</small>' +
      '<div class="tel-bts"><button class="bt sec" data-telx="1">Cancelar</button><button class="bt pri" data-telok="1">' + boton + '</button></div></div>';
    document.body.appendChild(capa);
    const fin = v => { capa.remove(); resolve(v); };
    const nuevo = capa.querySelector('#telNuevo');
    nuevo.addEventListener('focus', () => { capa.querySelector('input[value="nuevo"]').checked = true; });
    if (primero < 0) setTimeout(() => nuevo.focus(), 50);
    capa.addEventListener('click', e => {
      if (e.target.closest('[data-telx]')) return fin(null);
      if (!e.target.closest('[data-telok]')) return;
      const sel = capa.querySelector('input[name="telop"]:checked');
      if (!sel) return;
      if (sel.value === 'nuevo') {
        const v = nuevo.value.trim(), d = v.replace(/\D/g, '');
        if (!(/^\s*(\+|00)/.test(v) ? d.length >= 8 : /^[6789]\d{8}$/.test(d) || /^34[6789]\d{8}$/.test(d))) { nuevo.classList.add('mal'); nuevo.focus(); return; }
        return fin(v);
      }
      fin(telefonos[Number(sel.value)].tel);
    });
  });
}
