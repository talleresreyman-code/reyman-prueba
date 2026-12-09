// Ajustes → 🧩 Vistas (30/11/2026): indicadores de arriba de Taller para la vista ADM y la MEC de cada uno, «Volver a los de serie»,
// y cómo funcionan los botones ADM · MEC y PC · Tablet · Móvil de la barra.
import { KPIS, DE_SERIE, configurarKpis, kpisDeSerie } from './taller-kpis.js';
import { vistaGuardada, modoActual, modoForzado } from './lib.js';

export function vistaVistas(cont, ctx) {
  const { esc, toast } = ctx;
  const mods = (ctx.modulos || []).map(m => m.id);
  const disp = KPIS.filter(k => !k.modulo || mods.includes(k.modulo));
  const nombre = id => (KPIS.find(k => k.id === id) || { t: id }).t;
  const elegidos = v => { const p = (ctx.yo && ctx.yo.prefs) || {}, l = p[v === 'mec' ? 'kpisMec' : 'kpisAdm']; return Array.isArray(l) ? l : DE_SERIE[v]; };
  const propios = v => Array.isArray(((ctx.yo && ctx.yo.prefs) || {})[v === 'mec' ? 'kpisMec' : 'kpisAdm']);
  const fila = v => '<div class="fila"><div class="n"><b>Vista ' + (v === 'mec' ? 'MEC' : 'ADM') + (propios(v) ? '' : ' <small>(de serie)</small>') + '</b><small>' + esc(elegidos(v).map(nombre).join(' · ') || 'Ninguno') + '</small></div><button class="bt sec" data-vkcfg="' + v + '">⚙ Cambiar</button></div>';
  const pintar = () => {
    const f = modoForzado();
    cont.innerHTML = '<div class="lista"><div class="vbloque"><small>INDICADORES DE TALLER</small><b>Los cuadrados de arriba</b><span>Cada uno elige los suyos para la vista ADM y para la MEC. Tocando un indicador vas a su pantalla. También se cambian con el ⚙ que hay al lado de los indicadores, en Taller.</span></div>' +
      fila('adm') + (ctx.yo && ctx.yo.puedeVista ? fila('mec') : '') + '</div>' +
      '<div class="fbt" style="margin-top:8px"><button class="bt sec" data-vkserie="1">↺ Volver a los de serie</button></div>' +
      '<div class="lista" style="margin-top:12px"><div class="vbloque"><small>BARRA DE ARRIBA</small><b>Vista y tamaño de pantalla</b><span>' +
      (ctx.yo && ctx.yo.puedeVista ? '<b>ADM · MEC</b>: con el mismo usuario ves la app como administración o como un mecánico (sus pantallas, sin importes). Ahora: <b>' + (vistaGuardada() === 'mec' ? 'MEC' : 'ADM') + '</b>.<br>' : '') +
      '<b>PC · Tablet · Móvil</b>: la app se pone sola según la pantalla. Si tocas uno, este aparato se queda en ese modo; tocándolo otra vez vuelve a automático. Ahora: <b>' + ({ pc: 'PC', tablet: 'Tablet', movil: 'Móvil' }[modoActual()]) + (f ? ' (fijado)' : ' (automático)') + '</b>.</span></div></div>';
  };
  pintar();
  cont.onclick = async e => {
    let t;
    if ((t = e.target.closest('[data-vkcfg]'))) return configurarKpis(ctx, { vista: t.dataset.vkcfg, disp, alGuardar: pintar });
    if (e.target.closest('[data-vkserie]')) {
      if (!confirm('¿Volver a los indicadores de serie en las dos vistas?')) return;
      if (await kpisDeSerie(ctx)) { toast('Indicadores de serie'); pintar(); } else toast('No se pudo');
    }
  };
}
