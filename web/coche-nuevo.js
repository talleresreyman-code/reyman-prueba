// 09/12/2026 (José): al cambiar la matrícula de un documento (ALB, PRE), si ese coche no está en las fichas,
// ofrecer darlo de alta con su titular: el cliente del documento (ya puesto) u otro (buscar o crear, en la misma hoja).
// ofrecerAltaCoche(ctx, matricula, cliente, alDarDeAlta(vehiculo))
import { hojaVehiculo } from './fichas-edit.js';

export async function ofrecerAltaCoche(ctx, matricula, cliente, alDarDeAlta) {
  const { api } = ctx;
  const mat = String(matricula || '').toUpperCase().replace(/[\s-]/g, '');
  if (mat.length < 4) return;
  const r = await api('GET', '/api/fichas/vehiculos?mat=' + encodeURIComponent(mat)).catch(() => null);
  if (!r || !r.ok || r.vehiculo) return;
  if (!confirm('La matrícula ' + mat + ' no está en las fichas de coches.\n\n¿Dar de alta el coche y asociarlo a un cliente?')) return;
  // titular propuesto: el cliente del documento, si se encuentra en las fichas por su NIF o su nº de cliente
  const cl = cliente || {};
  let titular = null;
  for (const q of [cl.nif, cl.codigo].map(x => String(x || '').trim()).filter(x => x.length >= 3)) {
    const c = await api('GET', '/api/fichas/clientes?q=' + encodeURIComponent(q)).catch(() => null);
    titular = (c && c.ok && c.clientes.find(x => (cl.nif && x.nif === cl.nif) || (cl.codigo && String(x.codigo) === String(cl.codigo)))) || null;
    if (titular) break;
  }
  hojaVehiculo(ctx, { inicial: { matricula: mat, titular }, alGuardar: alDarDeAlta });
}
