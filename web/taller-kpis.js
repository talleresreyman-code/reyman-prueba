// Indicadores de arriba de Taller (30/11/2026): catálogo, los de serie de cada vista (ADM y MEC) y la hoja para elegirlos.
// Cada usuario guarda los suyos en sus preferencias (kpisAdm / kpisMec); «Volver a los de serie» los borra.
// Los dibuja taller-vistas.js (kpis) y el clic lo atiende taller.js (data-kpi → irKpi).
import { hojaOrden } from './orden.js';

export const KPIS = [
  { id: 'plazas', t: 'Plazas ocupadas', ic: '🅿️', todo: true },
  { id: 'entregas', t: 'Entregas hoy (y las pasadas)', ic: '📅', todo: true },
  { id: 'pendiente', t: 'Trabajo pendiente en el taller', ic: '⏱️', todo: true },
  { id: 'fichando', t: 'Mecánicos fichando ahora', ic: '👷', todo: true },
  { id: 'parados', t: 'Coches parados', ic: '⏸️', todo: true, parados: true },
  { id: 'recambio', t: 'Esperan recambio', ic: '🔩', todo: true },
  { id: 'sinmec', t: 'Sin mecánico', ic: '❔', todo: true },
  { id: 'terminados', t: 'Terminados sin entregar', ic: '✅', todo: true },
  { id: 'entranhoy', t: 'Entran hoy (citas del día)', ic: '🚗' },
  { id: 'porconf', t: 'Citas por confirmar', ic: '⏳', todo: true },
  { id: 'fuera', t: 'OT fuera del taller', ic: '📋', todo: true },
  { id: 'miscoches', t: 'Mis coches', ic: '🔧', mios: true },
  { id: 'mishoras', t: 'Mis horas fichadas hoy', ic: '🕘', ficha: true },
  { id: 'llamadas', t: 'Llamadas sin atender', ic: '📞', modulo: 'llamadas' },
  { id: 'avisos', t: 'Avisos pendientes', ic: '🔔', modulo: 'avisos' }
];
export const DE_SERIE = { adm: ['plazas', 'entregas', 'pendiente', 'fichando', 'parados'], mec: ['miscoches', 'mishoras', 'entranhoy', 'recambio', 'terminados'] };

// Los que puede ver este usuario ahora (según permisos y módulos)
export function kpisDisponibles({ d, tieneMios, ficha, modulos }) {
  return KPIS.filter(k => (!k.todo || d.permisos.verTodo) && (!k.parados || d.permisos.verParados) && (!k.mios || tieneMios) && (!k.ficha || ficha) && (!k.modulo || modulos.includes(k.modulo)));
}
const clave = vista => vista === 'mec' ? 'kpisMec' : 'kpisAdm';
export function kpisElegidos(yo, vista, disp) {
  const p = (yo && yo.prefs) || {}, ids = disp.map(k => k.id);
  const lista = Array.isArray(p[clave(vista)]) ? p[clave(vista)] : DE_SERIE[vista] || DE_SERIE.adm;
  return lista.filter(k => ids.includes(k));
}

// Hoja ⚙: quitar, poner y ordenar (▲▼). Guarda en las preferencias del usuario.
export function configurarKpis(ctx, { vista, disp, alGuardar }) {
  const { api, toast, esc } = ctx;
  hojaOrden({ api, toast, esc }, {
    titulo: '⚙ Indicadores · vista ' + (vista === 'mec' ? 'MEC' : 'ADM'),
    nota: 'Salen arriba en este orden. Tocando uno vas a su pantalla. «Volver al de mi rol» deja los de serie.',
    items: disp.map(k => ({ id: k.id, t: k.t, ic: k.ic })), abajo: kpisElegidos(ctx.yo, vista, disp), conOcultar: false, max: 8, restoTxt: 'Para añadir',
    alGuardar: async A => {
      const r = await api('PUT', '/api/yo/preferencias', { [clave(vista)]: A === null ? null : A }).catch(() => null);
      if (!r || !r.ok) { toast('No se pudo guardar'); return false; }
      ctx.yo.prefs = r.prefs; if (alGuardar) alGuardar(); return true;
    }
  });
}
export async function kpisDeSerie(ctx) {
  const r = await ctx.api('PUT', '/api/yo/preferencias', { kpisDeSerie: true }).catch(() => null);
  if (r && r.ok) ctx.yo.prefs = r.prefs;
  return !!(r && r.ok);
}
