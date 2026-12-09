// Cálculo del albarán idéntico al de GemiCar (comprobado en la empresa de prueba, 20/11/2026).
// Decimales exactos (BigInt, nunca float) y redondeo a 2 decimales «mitad hacia arriba» (lejos del cero) en cada paso:
//  1. bruto línea = r(uds × precio); dto línea = r(bruto × dto / 100); base línea = bruto − dto.
//  2. TBruto = Σ bases; TDto = r(TBruto × dtoGeneral / 100); Base = TBruto − TDto; IVA = r(Base × 21 / 100); Total = Base + IVA.
// Unidades con 3 decimales como mucho, precio con 4 y descuentos con 2. Solo IVA general (21 %) por ahora.
// La pantalla lleva una copia de este cálculo (web/albaran-gemicar.js); OFICINA2 lo repite y, si no cuadra, no escribe.
export const DEC = { unidades: 3, precio: 4, dto: 2 };
export const IVA_GENERAL = 21;

// Texto o número decimal → entero a esa escala, exacto. null si no es un número o lleva más decimales de la cuenta.
export function aEscala(v, dec) {
  if (v == null || v === '') return null;
  let s = String(v).trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  const [ent, frac0 = ''] = s.split('.');
  const frac = frac0.replace(/0+$/, '');
  if (frac.length > dec) return null;
  const n = BigInt(ent + frac.padEnd(dec, '0'));
  return neg ? -n : n;
}
// División redondeando a la unidad, mitad lejos del cero (MidpointRounding.AwayFromZero de .NET)
export function divR(a, b) {
  const neg = (a < 0n) !== (b < 0n);
  const x = a < 0n ? -a : a, y = b < 0n ? -b : b;
  let q = x / y;
  if ((x % y) * 2n >= y) q += 1n;
  return neg ? -q : q;
}
// Céntimos (BigInt) → «123.45»
export function euros(c) {
  const neg = c < 0n, x = neg ? -c : c;
  return (neg ? '-' : '') + (x / 100n).toString() + '.' + (x % 100n).toString().padStart(2, '0');
}
// Valor exacto → texto sin ceros de más («1.700» → «1.7»)
export function textoDec(v, dec) {
  const n = aEscala(v, dec);
  if (n == null) return null;
  const neg = n < 0n, x = neg ? -n : n, d = 10n ** BigInt(dec);
  const f = (x % d).toString().padStart(dec, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + (x / d).toString() + (f ? '.' + f : '');
}

// lineas: [{ unidades, precio, dto }]. Devuelve importes en texto con 2 decimales («86.44») y en céntimos.
export function calcular(lineas, dtoGeneral = 0, ivaPct = IVA_GENERAL) {
  const iva = BigInt(ivaPct);
  let tbruto = 0n;
  const out = [];
  for (const l of lineas) {
    const u = aEscala(l.unidades, DEC.unidades), p = aEscala(l.precio, DEC.precio), d = aEscala(l.dto || 0, DEC.dto);
    if (u == null || p == null || d == null) throw new Error('Número no válido en la línea ' + (out.length + 1));
    const bruto = divR(u * p, 10n ** 5n);            // escala 3 + 4 = 7 → céntimos
    const dto = divR(bruto * d, 10n ** 4n);          // céntimos × (dto con 2 decimales) / 100
    const base = bruto - dto;
    const ivaL = divR(base * iva, 100n);
    out.push({ bruto: euros(bruto), dto: euros(dto), base: euros(base), iva: euros(ivaL), total: euros(base + ivaL), baseCent: Number(base) });
    tbruto += base;
  }
  const dg = aEscala(dtoGeneral || 0, DEC.dto);
  if (dg == null) throw new Error('Descuento general no válido');
  const tdto = divR(tbruto * dg, 10n ** 4n);
  const bi = tbruto - tdto;
  const tiva = divR(bi * iva, 100n);
  const total = bi + tiva;
  return { lineas: out, tbruto: euros(tbruto), tdto: euros(tdto), base: euros(bi), iva: euros(tiva), total: euros(total), totalCent: Number(total), ivaPct: Number(ivaPct) };
}
