// Repaso antes de enviar un presupuesto de la app al cliente (24/11/2026): todo lo que falta o conviene mirar, de una vez.
// repasoAntesDeEnviar({ api, esc, toast }, presId, { alCorregir }) → Promise<boolean> (true: seguir con el envío)
const ICO = { bloquea: '⛔', aviso: '⚠️', info: 'ℹ️' };

export async function repasoAntesDeEnviar({ api, esc, toast }, presId, { alCorregir } = {}) {
  const r = await api('GET', '/api/materiales/presupuestos/' + presId + '/repaso').catch(() => null);
  if (!r || !r.ok) { if (toast) toast((r && r.error) || 'No se pudo hacer el repaso; se envía igualmente'); return true; }
  if (r.limpio) { if (r.items.length && toast) toast('✅ Repaso correcto. ' + r.items.map(x => x.texto).join(' ')); return true; }
  return new Promise(ok => {
    const capa = document.createElement('div'); capa.className = 'pa-hoja';
    const orden = { bloquea: 0, aviso: 1, info: 2 };
    const items = [...r.items].sort((a, b) => orden[a.nivel] - orden[b.nivel]);
    capa.innerHTML = '<div><h3>🔎 Repaso antes de enviar</h3>' +
      '<p style="color:var(--mut);margin:4px 0 10px">' + (r.bloquea ? 'Hay que arreglar lo marcado con ⛔ para poder enviarlo.' : 'Se puede enviar, pero mira esto antes:') + '</p>' +
      '<div class="lista">' + items.map((x, i) => '<div class="fila rep-' + x.nivel + '"><span style="font-size:18px">' + ICO[x.nivel] + '</span><div class="n"><b style="font-weight:600">' + esc(x.texto) + '</b></div>' +
        (x.nivel !== 'info' && (x.campo || x.linea != null || x.lineas) && alCorregir ? '<button class="bt sec mini" data-repir="' + i + '">Ir</button>' : '') + '</div>').join('') + '</div>' +
      (r.bloquea ? '' : '<button class="bt pri" data-repsi="1" style="width:100%;margin-top:10px">📤 Enviar igualmente</button>') +
      '<button class="bt sec" data-repno="1" style="width:100%;margin-top:8px">✏️ Corregir</button></div>';
    document.body.appendChild(capa);
    const fin = (v, it) => { capa.remove(); if (it && alCorregir) alCorregir(it); ok(v); };
    capa.addEventListener('click', e => {
      if (e.target === capa || e.target.closest('[data-repno]')) return fin(false, items.find(x => x.nivel !== 'info' && (x.campo || x.linea != null || x.lineas)));
      if (e.target.closest('[data-repsi]')) return fin(true);
      const b = e.target.closest('[data-repir]'); if (b) return fin(false, items[Number(b.dataset.repir)]);
    });
  });
}
