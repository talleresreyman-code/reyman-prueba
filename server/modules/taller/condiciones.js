// Condiciones especiales de un cliente (22/11/2026): precio de la hora de mano de obra, descuento de mano de obra y
// descuento de material. Se guardan en clientes.condiciones ({ precioHora, dtoMO, dtoMaterial }); lo que falte usa lo general.
// Se aplican al presupuesto rápido, a las líneas del catálogo, al albarán a GemiCar y al borrador de factura.
import { one } from '../../db.js';

const num = (v, min, max) => {
  if (v == null || String(v).trim() === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : undefined;
};
// Comprueba lo que llega de la pantalla. Devuelve { cond } o { error }
export function normCondiciones(b = {}) {
  const precioHora = num(b.precioHora, 1, 500), dtoMO = num(b.dtoMO, 0, 100), dtoMaterial = num(b.dtoMaterial, 0, 100);
  if (precioHora === undefined) return { error: 'Precio de la hora no válido (de 1 a 500 €)' };
  if (dtoMO === undefined || dtoMaterial === undefined) return { error: 'Descuento no válido (de 0 a 100 %)' };
  const cond = {};
  if (precioHora != null) cond.precioHora = precioHora;
  if (dtoMO != null) cond.dtoMO = dtoMO;
  if (dtoMaterial != null) cond.dtoMaterial = dtoMaterial;
  return { cond };
}
export const hayCondiciones = c => !!c && (c.precioHora != null || c.dtoMO != null || c.dtoMaterial != null);
export function textoCondiciones(c) {
  if (!hayCondiciones(c)) return '';
  const f = n => Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 });
  return [c.precioHora != null ? f(c.precioHora) + ' €/h' : '', c.dtoMO != null ? f(c.dtoMO) + ' % mano de obra' : '', c.dtoMaterial != null ? f(c.dtoMaterial) + ' % material' : ''].filter(Boolean).join(' · ');
}
// Config de presupuesto con las condiciones del cliente encima (precioHora y dtoMO); dtoMaterial va aparte
export function cfgCliente(cfg, c) {
  const x = Object.assign({}, cfg);
  if (c && c.precioHora != null) x.precioHora = Number(c.precioHora);
  if (c && c.dtoMO != null) x.dtoMO = Number(c.dtoMO);
  return x;
}
async function clienteVivo(t, id) {
  let c = id ? await one('SELECT id, nombre, condiciones, fusionado_en FROM clientes WHERE tenant_id=$1 AND id=$2', [t, id]) : null;
  for (let i = 0; c && c.fusionado_en && i < 5; i++) c = await one('SELECT id, nombre, condiciones, fusionado_en FROM clientes WHERE tenant_id=$1 AND id=$2', [t, c.fusionado_en]);
  return c;
}
const salida = c => c && hayCondiciones(c.condiciones) ? { clienteId: c.id, cliente: c.nombre, ...c.condiciones, texto: textoCondiciones(c.condiciones) } : null;
// Condiciones del cliente de una OT de la app (ots.id)
export async function condicionesDeOtId(t, otId) {
  if (!/^\d+$/.test(String(otId || ''))) return null;
  const o = await one('SELECT cliente_id FROM ots WHERE tenant_id=$1 AND id=$2', [t, Number(otId)]);
  return salida(o && await clienteVivo(t, o.cliente_id));
}
// Condiciones del cliente de una OT por su referencia (idOT de GemiCar o 900000000 + id de la app)
export async function condicionesDeOT(t, ref) {
  if (!ref) return null;
  const { otDeRef } = await import('./seguimiento.js');
  const { o, fila } = await otDeRef(t, String(ref));
  if (o) { const r = await condicionesDeOtId(t, o.id); if (r) return r; }
  if (fila && fila.CodigoCliente) {
    const c = await one('SELECT id FROM clientes WHERE tenant_id=$1 AND codigo=$2 LIMIT 1', [t, String(fila.CodigoCliente)]);
    if (c) return salida(await clienteVivo(t, c.id));
  }
  return null;
}
export async function condicionesDeCliente(t, id) { return salida(await clienteVivo(t, id)); }
