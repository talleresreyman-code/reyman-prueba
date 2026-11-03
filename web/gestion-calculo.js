// Cálculo de totales de presupuestos, albaranes y facturas, igual que GemiCar (procedimiento SP_RECALCULA_FACTURA):
//  1. cada línea: unidades × precio × (1 − dto. línea %)
//  2. se agrupa por tipo de IVA
//  3. a cada grupo se le resta el descuento especial de cabecera (%) → base imponible
//  4. IVA = base × tipo; recargo de equivalencia solo si el cliente lo tiene (tipo_iva = 2 en GemiCar)
//  5. se redondea a 2 decimales por grupo y el total es la suma de los grupos
// Lo usan el servidor (lo que se guarda) y la pantalla (lo que se ve mientras se edita), así nunca discrepan.

// Recargo de equivalencia por tipo de IVA: tipos oficiales. Si se ha cargado la tabla Iva de GemiCar (catálogo 'iva'),
// el servidor usa los recargos de esa tabla en su lugar, para dar el mismo resultado que GemiCar.
export const RECARGO = { 21: 5.2, 10: 1.4, 5: 0.62, 4: 0.5, 2: 0.26, 0: 0 };

const n = v => { const x = Number(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) ? x : 0; };
// Redondeo a céntimos sin el error de coma flotante (15,225 → 15,23)
const r2 = v => Math.round(Number((v * 100).toFixed(8))) / 100;

export function importeLinea(l) {
  return n(l.unidades) * n(l.precio) * (100 - n(l.dto)) / 100;
}

export function calcularTotales(lineas, { dtoEspecial = 0, recargoEq = false, recargos = RECARGO } = {}) {
  const grupos = new Map();
  for (const l of lineas || []) {
    const iva = n(l.iva);
    grupos.set(iva, (grupos.get(iva) || 0) + importeLinea(l));
  }
  const desglose = [...grupos.entries()].sort((a, b) => b[0] - a[0]).map(([iva, bruto]) => {
    const dto = bruto * n(dtoEspecial) / 100;
    const base = bruto - dto;
    const rec = recargoEq ? n(recargos[iva]) : 0;
    const cuota = base * iva / 100, cuotaRecargo = base * rec / 100;
    return { iva, bruto: r2(bruto), dto: r2(dto), base: r2(base), cuota: r2(cuota), recargo: rec, cuotaRecargo: r2(cuotaRecargo), total: r2(r2(base) + r2(cuota) + r2(cuotaRecargo)) };
  });
  const suma = k => r2(desglose.reduce((s, g) => s + g[k], 0));
  return { desglose, bruto: suma('bruto'), dto: suma('dto'), base: suma('base'), cuotaIva: suma('cuota'), cuotaRecargo: suma('cuotaRecargo'), total: suma('total') };
}

export const euros = v => n(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
