// Ajustes → 🔌 GemiCar (25/11/2026): comprobar y apagar GemiCar (solo administración).
const fh = d => d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export async function vistaGemicar(cont, { api, esc, toast }) {
  cont.innerHTML = '<div class="vacio">Comprobando…</div>';
  const r = await api('GET', '/api/admin/gemicar/apagado').catch(() => null);
  if (!r || !r.ok) { cont.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc((r && r.error) || 'No se pudo comprobar') + '</div>'; return; }
  if (r.apagado) {
    cont.innerHTML = '<div class="lista"><div class="vbloque"><small>GEMICAR</small><b>🔌 Apagado el ' + esc(fh(r.en)) + '</b><span>Las OT, presupuestos, albaranes y facturas son solo de la app. ' +
      'Las OT nuevas siguen la serie A. El histórico de GemiCar (OT cerradas y ' + r.facturas + ' facturas de venta) se consulta en Datos y en el historial de cada coche.</span></div><div id="sitNuevas"></div></div>';
    return situacionesNuevas(cont.querySelector('#sitNuevas'), { api, esc, toast });
  }
  const fila = (t, v, ok) => '<div class="fila"><div class="n"><b>' + (ok === true ? '✅ ' : ok === false ? '⚠️ ' : '') + esc(t) + '</b><small>' + v + '</small></div></div>';
  // «Actualizar desde GemiCar» (antes en Taller; 30/11/2026: GemiCar ya solo es de consulta)
  cont.innerHTML = '<div class="lista"><div class="vbloque"><small>DATOS DE GEMICAR</small><b>Actualizar desde GemiCar</b><span>Pide a OFICINA2 lo último de GemiCar: llega al momento lo que ya tiene n8n y los cambios nuevos en 2-5 minutos.</span></div></div>' +
    '<div class="fbt" style="margin:8px 0 14px"><button class="bt pri" data-gcsync="1">🔄 Actualizar desde GemiCar</button></div>' +
    '<div class="lista"><div class="vbloque"><small>APAGADO DE GEMICAR</small><b>Orden del último día</b><span>' +
      '1) En GemiCar, que nadie toque nada más (última factura hecha).<br>2) En OFICINA2: <code>.\\cierre_gemicar.ps1</code> (volcado completo, facturas de venta y copia de seguridad).<br>' +
      '3) Aquí: «🔄 Comprobar otra vez» hasta que todo salga en verde.<br>4) «🔌 Apagar GemiCar». No tiene vuelta atrás.<br>5) En OFICINA2: <code>.\\cierre_gemicar.ps1 -DesactivarTareas</code>.</span></div></div>' +
    '<div class="lista" style="margin-top:8px">' +
    fila('OT abiertas', r.abiertasGemicar + ' en GemiCar · ' + r.abiertasApp + ' ya en la app' + (r.faltan.length ? ' · faltan: ' + esc(r.faltan.slice(0, 10).map(x => x.num + ' ' + (x.mat || '')).join(', ')) : ''), !r.faltan.length) +
    fila('Último volcado de OT', esc(fh(r.ultimaImportacion)), null) +
    fila('Histórico de facturas de venta', r.facturas ? r.facturas + ' facturas · la última del ' + esc(r.ultimaFactura ? String(r.ultimaFactura).slice(0, 10).split('-').reverse().join('/') : '—') : 'todavía no ha llegado', !!r.facturas) +
    fila('Trabajos fichados', r.trabajosFichados.lineas ? r.trabajosFichados.encontradas + ' de ' + r.trabajosFichados.lineas + ' se pasan a su trabajo en la app' : 'ninguno en las OT abiertas', r.trabajosFichados.encontradas === r.trabajosFichados.lineas) +
    fila('Peticiones a GemiCar sin aplicar', r.colas.situaciones + ' situaciones · ' + r.colas.albaranes + ' albaranes (se anulan al apagar)', !(r.colas.situaciones || r.colas.albaranes)) +
    (r.cerrarEnApp.length ? fila('OT cerradas en GemiCar y abiertas aquí', r.cerrarEnApp.length + ' (se cierran al apagar)', null) : '') + '</div>' +
    (r.avisos.length ? '<div class="fnota" style="margin-top:8px">' + r.avisos.map(esc).join('<br>') + '</div>' : '<div class="fnota" style="margin-top:8px;background:var(--verdeBg);color:var(--verde)">✅ Todo listo para apagar GemiCar.</div>') +
    '<div class="fbt" style="margin-top:10px"><button class="bt sec" data-gcre="1">🔄 Comprobar otra vez</button><button class="bt pri" data-gcoff="1"' + (r.listo ? '' : ' disabled') + ' style="background:var(--rojo)">🔌 Apagar GemiCar</button></div>';
  cont.onclick = async e => {
    if (e.target.closest('[data-gcre]')) return vistaGemicar(cont, { api, esc, toast });
    if ((e.target.closest('[data-gcsync]'))) {
      const b = e.target.closest('[data-gcsync]'); b.disabled = true; b.textContent = '⏳ Pedido…';
      const x = await api('POST', '/api/taller/sincronizar', {}).catch(() => ({ ok: false, error: 'Sin conexión' }));
      toast(x.ok ? 'Pedido. Lo último de GemiCar llega ya; los cambios nuevos, en 2-5 minutos (si OFICINA2 está encendido).' : (x.error || 'No se pudo pedir'));
      setTimeout(() => { b.disabled = false; b.textContent = '🔄 Actualizar desde GemiCar'; }, x.ok ? 180000 : 0);
      return;
    }
    if (!e.target.closest('[data-gcoff]')) return;
    const x = prompt('Esto pasa las OT abiertas de GemiCar a la app y deja de leer GemiCar. NO TIENE VUELTA ATRÁS.\n\nEscribe APAGAR para confirmar:');
    if (x !== 'APAGAR') return toast('No se ha apagado nada');
    const a = await api('POST', '/api/admin/gemicar/apagado', { confirmo: 'APAGAR' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!a.ok) return toast(a.error || 'No se pudo apagar', 'err');
    toast('🔌 GemiCar apagado: ' + a.ots + ' OT pasadas a la app');
    vistaGemicar(cont, { api, esc, toast });
  };
}

// Situaciones nuevas sin GemiCar (01/12/2026): de 27 a 8; el mecánico, la sustitución, la reconfirmación… pasan a ser datos de la OT
async function situacionesNuevas(el, { api, esc, toast }) {
  const r = await api('GET', '/api/taller/situaciones-nuevas').catch(() => null);
  if (!r || !r.ok) { el.innerHTML = ''; return; }
  if (r.hecho) { el.innerHTML = '<div class="vbloque"><small>SITUACIONES DE LA OT</small><b>✅ Ya con las situaciones nuevas</b><span>' + r.nuevas.map(esc).join(' · ') + '</span></div>'; return; }
  el.innerHTML = '<div class="vbloque"><small>SITUACIONES DE LA OT</small><b>Pasar a las situaciones nuevas</b><span>De 27 a 8: ' + r.nuevas.map(esc).join(' · ') +
    '. El mecánico se elige en la OT (uno por OT), y la sustitución, la reconfirmación de la cita, «listo para revisar», el informe para la flota y la factura a fin de mes pasan a ser datos. ' +
    'No se manda ningún aviso al cliente al pasar. No tiene vuelta atrás.</span></div>' +
    '<div class="lista">' + r.filas.map(f => '<div class="fila"><div class="n"><b>' + esc(f.situacion) + ' · ' + f.ots + ' OT</b><small>→ ' + esc(f.destino) + (f.extra.length ? ' · ' + f.extra.map(esc).join(' · ') : '') + '</small></div></div>').join('') + '</div>' +
    '<button class="bt pri" data-sitn="1" style="width:100%;margin-top:10px">Pasar las ' + r.total + ' OT abiertas a las situaciones nuevas</button>';
  el.onclick = async e => {
    const b = e.target.closest('[data-sitn]'); if (!b) return;
    const conf = prompt('Escribe PASAR para pasar las OT abiertas a las situaciones nuevas (no tiene vuelta atrás).');
    if (String(conf || '').trim().toUpperCase() !== 'PASAR') return;
    b.disabled = true; b.textContent = 'Pasando…';
    const x = await api('POST', '/api/taller/situaciones-nuevas', { confirmo: 'PASAR' }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!x.ok) { b.disabled = false; b.textContent = 'Reintentar'; return toast(x.error || 'No se pudo'); }
    toast('Hecho: ' + x.ots + ' OT pasadas, ' + x.cerradas + ' cerradas, ' + x.mecanicos + ' con mecánico. Recarga la app.');
    situacionesNuevas(el, { api, esc, toast });
  };
}
