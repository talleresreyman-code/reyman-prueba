// Artículos asociados (24/11/2026): un material, o todo su tipo, puede llevar otro artículo que se añade solo con la misma
// cantidad × factor (p. ej. SIGAUS, 0,06 € por litro de aceite). Trabaja con líneas en el formato del presupuesto de la app
// ({ tipo, ref, desc, uds, precio, dto, iva, material_id, uid }). Las líneas añadidas llevan auto: true y de: <uid del material>;
// cada vez se rehacen (si cambia la cantidad, cambia la tasa; si se quita el material, se quita la tasa). Precio: siempre el PVP
// del artículo; el descuento se respeta si alguien lo cambió.
import { all } from '../../db.js';
const r2 = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

export async function asociadosDe(tenantId, ids) {
  ids = [...new Set(ids.map(Number).filter(Boolean))];
  if (!ids.length) return new Map();
  const rs = await all(`SELECT m.id, COALESCE(m.asociado_id, t.asociado_id) AS asoc,
      CASE WHEN m.asociado_id IS NOT NULL THEN m.asociado_factor ELSE t.asociado_factor END AS factor,
      a.codigo, a.descripcion, a.pvp_cent, a.iva_pct
    FROM materiales m LEFT JOIN material_tipos t ON t.id=m.tipo_id
    JOIN materiales a ON a.id = COALESCE(m.asociado_id, t.asociado_id) AND a.activo
    WHERE m.tenant_id=$1 AND m.id = ANY($2) AND COALESCE(m.asociado_id, t.asociado_id) <> m.id`, [tenantId, ids]).catch(() => []);
  return new Map(rs.map(r => [Number(r.id), { id: Number(r.asoc), factor: Number(r.factor) || 1, codigo: r.codigo, desc: r.descripcion, precio: Number(r.pvp_cent) / 100, iva: Number(r.iva_pct) }]));
}

// Una sola línea por artículo asociado (suma de todos los materiales que lo llevan), a su PVP. Si el artículo ya está
// puesto a mano en el presupuesto, no se añade otra vez.
export async function conAsociados(tenantId, lineas) {
  const base = (lineas || []).filter(l => !l.auto);
  const previas = (lineas || []).filter(l => l.auto);
  const mapa = await asociadosDe(tenantId, base.filter(l => l.tipo === 'material' && l.material_id).map(l => l.material_id));
  const norm = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const yaEsta = a => base.some(l => l.tipo === 'material' && ((l.material_id && Number(l.material_id) === a.id) || (a.codigo && norm(l.ref) === norm(a.codigo))));
  const suma = new Map();
  const out = [];
  for (const l of base) {
    out.push(l);
    const a = l.tipo === 'material' && l.material_id ? mapa.get(Number(l.material_id)) : null;
    if (!a || yaEsta(a)) continue;
    const x = suma.get(a.id) || { a, uds: 0 };
    x.uds += (Number(l.uds) || 0) * a.factor; x.pos = out.length;
    suma.set(a.id, x);
  }
  // detrás del último material que la lleva (de atrás adelante para no mover las posiciones)
  for (const x of [...suma.values()].sort((p, q) => q.pos - p.pos)) {
    const p = previas.find(y => Number(y.material_id) === x.a.id);
    out.splice(x.pos, 0, { tipo: 'material', ref: x.a.codigo, desc: x.a.desc, uds: r2(x.uds), precio: x.a.precio || (p ? Number(p.precio) || 0 : 0), dto: p ? p.dto : 0,
      iva: x.a.iva, material_id: x.a.id, auto: true, de: 'asoc:' + x.a.id, ...(p && p.uid ? { uid: p.uid } : {}) });
  }
  return out;
}
