// Módulo Asistente WhatsApp: interruptor de IA total y contactos especiales (proveedores, profesionales, lavado)
const TIPOS = { proveedor: ['📦', 'Proveedor'], profesional: ['🤝', 'Profesional'], lavado: ['🧽', 'Lavado'] };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const puedeCambiar = ctx.puede('asistente.cambiar');
    const st = { d: null, buscar: '', alta: false, ocupado: false };

    const fechaHora = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

    async function cargar() {
      const r = await api('GET', '/api/asistente');
      if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo leer el asistente') + '<br><br><button class="bt sec" data-recargar="1">Reintentar</button></div>'; return; }
      st.d = r; pintar();
    }

    function tarjetaModo() {
      const m = st.d.modo || {};
      const on = m.activo === true;
      const ultimo = m.por && m.por !== 'inicial' ? 'Último cambio: ' + esc(m.por) + (m.desde ? ' · ' + fechaHora(m.desde) : '') : '';
      return '<div class="lista asis-modo ' + (on ? 'on' : 'off') + '"><div class="asis-top">' +
        '<div class="asis-ic">' + (on ? '🤖' : '⏸') + '</div><div class="n"><b>IA total ' + (on ? 'ACTIVADA' : 'DESACTIVADA') + '</b>' +
        '<small>' + (on ? 'El asistente atiende todas las conversaciones (modo habitual).' : 'En horario, los clientes conocidos los atendéis vosotros. La IA atiende a clientes nuevos y fuera de horario. Se reactiva sola al cierre del taller.') + '</small>' +
        (ultimo ? '<small class="asis-ult">' + ultimo + '</small>' : '') + '</div></div>' +
        (puedeCambiar ? '<button class="bt ' + (on ? 'sec' : 'pri') + ' asis-bt" data-modo="' + (on ? 'off' : 'on') + '">' + (on ? '⏹ Desactivar IA total' : '▶️ Activar IA total') + '</button>' : '') +
        '</div>';
    }

    function formAlta() {
      return '<div class="lista" style="margin-top:10px"><div class="form" id="fAlta">' +
        '<label>Teléfono<input name="telefono" inputmode="tel" placeholder="665 625 298" autocomplete="off"></label>' +
        '<label>Nombre<input name="nombre" placeholder="Blinker" autocomplete="off"></label>' +
        '<label>Tipo<select name="tipo">' + Object.entries(TIPOS).map(([k, v]) => '<option value="' + k + '">' + v[0] + ' ' + v[1] + '</option>').join('') + '</select></label>' +
        '<small style="color:var(--mut)">El asistente le contestará con un «recibido» y os avisará, en vez de atenderle como a un cliente.</small>' +
        '<div style="display:flex;gap:8px"><button class="bt pri" data-guardar="1">Dar de alta</button><button class="bt sec" data-cancelar="1">Cancelar</button></div>' +
        '</div></div>';
    }

    function pintar() {
      const cs = (st.d.contactos || []).slice().sort((a, b) => String(a.tipo).localeCompare(String(b.tipo)) || String(a.nombre).localeCompare(String(b.nombre)));
      const f = st.buscar.trim().toLowerCase();
      const lista = f ? cs.filter(c => (c.nombre + ' ' + c.telefono + ' ' + c.tipo).toLowerCase().includes(f)) : cs;
      let h = tarjetaModo();
      h += '<div class="asis-cab"><h3>Contactos especiales · ' + cs.length + '</h3>' + (puedeCambiar && !st.alta ? '<button class="bt pri" data-nueva="1">+ Alta</button>' : '') + '</div>';
      if (st.alta) h += formAlta();
      if (cs.length > 6) h += '<input class="asis-buscar" id="asBuscar" placeholder="Buscar por nombre o teléfono" value="' + esc(st.buscar) + '">';
      h += '<div class="lista">' + (lista.length ? lista.map(c => {
        const t = TIPOS[c.tipo] || ['•', c.tipo || ''];
        return '<div class="fila"><span style="font-size:20px">' + t[0] + '</span><div class="n"><b>' + esc(c.nombre) + '</b><small>' + esc(c.telefono) + ' · ' + esc(t[1]) +
          (c.alta_por ? ' · alta: ' + esc(c.alta_por) : '') + '</small></div>' +
          '<a class="bt sec" href="tel:' + esc(c.telefono) + '">📞</a>' +
          (puedeCambiar ? '<button class="bt sec" data-quitar="' + esc(c.telefono) + '" data-nombre="' + esc(c.nombre) + '">Quitar</button>' : '') + '</div>';
      }).join('') : '<div class="vacio" style="padding:20px">' + (f ? 'Nadie coincide con la búsqueda.' : 'No hay contactos especiales.') + '</div>') + '</div>';
      el.innerHTML = h;
      const b = el.querySelector('#asBuscar');
      if (b) b.addEventListener('input', () => { st.buscar = b.value; const pos = b.selectionStart; pintar(); const nb = el.querySelector('#asBuscar'); nb.focus(); nb.setSelectionRange(pos, pos); });
    }

    async function ocupado(fn) {
      if (st.ocupado) return; st.ocupado = true; el.classList.add('cargando');
      try { await fn(); } finally { st.ocupado = false; el.classList.remove('cargando'); }
    }

    const onClick = e => {
      let t;
      if ((t = e.target.closest('[data-recargar]'))) return cargar();
      if ((t = e.target.closest('[data-modo]'))) {
        const activar = t.dataset.modo === 'on';
        if (!confirm(activar ? '¿Activar la IA total? El asistente atenderá todas las conversaciones.' : '¿Desactivar la IA total? En horario, los clientes conocidos los atendéis vosotros. Se reactiva sola al cierre.')) return;
        return ocupado(async () => {
          const r = await api('POST', '/api/asistente/modo', { activo: activar });
          toast(r.ok ? (activar ? 'IA total activada' : 'IA total desactivada') : (r.error || 'No se pudo cambiar'));
          if (r.ok) await cargar();
        });
      }
      if ((t = e.target.closest('[data-nueva]'))) { st.alta = true; pintar(); const i = el.querySelector('[name=telefono]'); if (i) i.focus(); return; }
      if ((t = e.target.closest('[data-cancelar]'))) { st.alta = false; return pintar(); }
      if ((t = e.target.closest('[data-guardar]'))) {
        const f = el.querySelector('#fAlta');
        const body = { telefono: f.querySelector('[name=telefono]').value, nombre: f.querySelector('[name=nombre]').value, tipo: f.querySelector('[name=tipo]').value };
        if (body.telefono.replace(/\D/g, '').length < 9) return toast('El teléfono tiene que tener 9 cifras');
        if (!body.nombre.trim()) return toast('Falta el nombre');
        return ocupado(async () => {
          const r = await api('POST', '/api/asistente/contactos', body);
          toast(r.ok ? 'Contacto dado de alta' : (r.error || 'No se pudo guardar'));
          if (r.ok) { st.alta = false; await cargar(); }
        });
      }
      if ((t = e.target.closest('[data-quitar]'))) {
        if (!confirm('¿Quitar a ' + t.dataset.nombre + ' de contactos especiales? El asistente le atenderá como a un cliente normal.')) return;
        const tel = t.dataset.quitar;
        return ocupado(async () => {
          const r = await api('DELETE', '/api/asistente/contactos/' + encodeURIComponent(tel));
          toast(r.ok ? 'Contacto quitado' : (r.error || 'No se pudo quitar'));
          if (r.ok) await cargar();
        });
      }
    };
    el.addEventListener('click', onClick);
    el.innerHTML = '<div class="vacio">Cargando…</div>';
    await cargar();
    return { destroy() { el.removeEventListener('click', onClick); } };
  }
};
