// Seguimiento de la OT desde su ficha (21/11/2026): presupuesto → albarán → factura.
// · Presupuesto: los de la app (presupuestos_rapidos) con la respuesta del cliente, y los de GemiCar (solo lectura).
// · Albarán: el pedido desde la app a GemiCar (gemicar_albaranes) y los que ya tiene la OT en GemiCar (ots_albaranes).
// · Factura: la de GemiCar (economia_facturas, llega una vez al día desde OFICINA2). La app nunca factura.
import { all, one } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from './routes.js';
import { totales } from '../materiales/presupuestos.js';
import { presupuestosGemicar, facturasGemicar } from '../archivo/documentos.js';
import { numeroAlbaran } from './albaran.js';

const num = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

// La OT de la ficha (idOT de GemiCar o 900000000 + id de una OT de la app) en la tabla «ots»
export async function otDeRef(t, ref) {
  ref = String(ref || '');
  const o = Number(ref) >= 900000000
    ? await one("SELECT id, serie, numero, km, marcas FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [t, Number(ref) - 900000000])
    : await one("SELECT id, serie, numero, km, marcas FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, ref]);
  const fila = (((await dataset(t, 'ots_abiertas')) || {}).filas || []).find(f => String(f.idOT) === ref) || null;
  return { ref, o, fila, numCorto: o ? (o.serie !== 'A' ? o.serie + '-' : '') + o.numero : '' };
}

export async function seguimientoOT(tenant, user, ref) {
  const t = tenant.id, p = user.permisos;
  const { o, fila, numCorto } = await otDeRef(t, ref);
  if (!o && !fila) return null;
  const out = { otId: o ? Number(o.id) : null, ot: numCorto || (fila && fila.NumOT) || '', app: Number(ref) >= 900000000, presupuestos: [], presupuestosGemicar: [], albaranes: [], peticion: null, facturas: [] };

  // Presupuestos de la app
  if (tiene(p, 'materiales.ver') && o) {
    const ps = await all(`SELECT id, numero, titulo, estado, respuesta, respuesta_en, respuesta_nota, lineas, creado_en FROM presupuestos_rapidos
      WHERE tenant_id=$1 AND estado <> 'anulado' AND (ot_id=$2 OR ($3 <> '' AND ot_num=$3)) ORDER BY id`, [t, o.id, numCorto]);
    out.presupuestos = ps.map(x => ({ id: Number(x.id), numero: x.numero, titulo: x.titulo, estado: x.estado, respuesta: x.respuesta, respuestaEn: x.respuesta_en, nota: x.respuesta_nota,
      total: totales(x.lineas || []).total, creado: x.creado_en }));
  }
  // Presupuestos de GemiCar (solo lectura)
  // (01/12/2026: también en las OT que pasaron de GemiCar a la app al apagarlo: sus listados ya van con la referencia nueva)
  if (tiene(p, 'taller.docs_enviar')) out.presupuestosGemicar = (await presupuestosGemicar(t, String(ref))).map(x => ({ num: x.num, fecha: x.fecha, total: x.total, aceptado: !!x.aceptado }));

  // Albarán: petición desde la app y albaranes que ya tiene en GemiCar
  if (tiene(p, 'gemicar.albaran') || tiene(p, 'taller.docs_enviar')) {
    const pet = await one('SELECT id, estado, resultado, resultado_en, total_esperado FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 ORDER BY id DESC LIMIT 1', [t, String(ref)]);
    if (pet) out.peticion = { id: Number(pet.id), estado: pet.estado, numero: numeroAlbaran(pet.resultado || {}), en: pet.resultado_en, total: (pet.resultado || {}).total != null ? Number(pet.resultado.total) : pet.total_esperado != null ? Number(pet.total_esperado) : null };
    {
      const fs = ((await dataset(t, 'ots_albaranes')) || {}).filas || [];
      const quitados = new Set(((o && o.marcas) || {}).albaranes_gc_quitados || []);   // quitados de la OT a mano (no se facturan)
      const mios = fs.filter(r => String(r.idOT) === String(ref) && String(r.Anulado || '0') !== '1' && !quitados.has(String(r.NumAlbaran || '').trim()));
      out.albaranes = [...new Map(mios.map(r => [String(r.IdAlbaran || r.NumAlbaran), r])).values()]
        .map(a => ({ numero: String(a.NumAlbaran || ''), fecha: String(a.Fecha || '').slice(0, 10), total: r2(num(a.Total)) }));
    }
  }
  // Factura de GemiCar (economía, solo administración o quien ve importes)
  // (también en las OT de la app: su factura se encuentra por el albarán que la app pasó a GemiCar)
  if (tiene(p, 'economia.ver') || tiene(p, 'taller.docs_enviar')) {
    const fs = (((await dataset(t, 'economia_facturas')) || {}).filas || []).filter(r => r.App !== '1');   // las de la app van aparte
    out.facturas = fs.filter(r => String(r.idOT) === String(ref))
      .map(r => ({ numero: [String(r.Serie || '').trim(), String(r.NumFactura || '').trim()].filter(Boolean).join('-'), fecha: String(r.Fecha || '').slice(0, 10), total: r2(num(r.Total)), anulada: String(r.Estado) === '2' }));
    // las de facturas_app (cada 5 min) llegan antes y se pueden ver e imprimir con el diseño del taller
    const albHecho0 = (out.peticion && out.peticion.estado === 'hecho') || (out.albaranes || []).length;
    const sinFactura = !out.facturas.some(f => !f.anulada);
    for (const x of await facturasGemicar(t, String(ref), { tenant, vivo: albHecho0 && sinFactura ? 10000 : 0 })) {
      const url = '/api/taller/' + encodeURIComponent(String(ref)) + '/factura-gemicar/' + x.id + '/pdf';
      const ya = out.facturas.find(f => f.numero === x.numero);
      if (ya) Object.assign(ya, { id: x.id, url });
      else out.facturas.push({ numero: x.numero, fecha: x.fecha, total: r2(x.total), anulada: false, id: x.id, url });
    }
  }

  // 30/11/2026: albaranes y facturas hechos en la app (presupuesto › albarán › factura como GemiCar)
  out.albaranesApp = []; out.facturasApp = [];
  if (tiene(p, 'materiales.ver') || tiene(p, 'taller.docs_enviar')) {
    const as = await all("SELECT id, numero, estado, total_cent, creado_en, factura_numero FROM albaranes_venta WHERE tenant_id=$1 AND ot_ref=$2 AND estado <> 'anulado' ORDER BY numero", [t, String(ref)]);
    out.albaranesApp = as.map(a => ({ id: Number(a.id), numero: 'ALB ' + a.numero, estado: a.estado, total: Number(a.total_cent) / 100, fecha: a.creado_en, factura: a.factura_numero || '' }));
  }
  if (tiene(p, 'facturacion.ver') || tiene(p, 'taller.docs_enviar')) {
    const { fac } = await import('../facturacion/base.js');
    const fs = await fac(t, c => c.q(`SELECT f.id, f.numero, f.fecha_expedicion, f.total_cent, f.entorno, f.tipo_factura,
        EXISTS (SELECT 1 FROM fac_estado_actual a WHERE a.factura_id=f.id AND a.operacion='anulacion' AND a.estado IN ('aceptado','aceptado_errores')) AS anulada
      FROM fac_facturas f WHERE f.tenant_id=$1 AND (f.origen->>'ot_ref' = $2 OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(f.origen->'ots','[]'::jsonb)) x WHERE x->>'ot_ref' = $2)) ORDER BY f.id`, [t, String(ref)])).catch(() => []);
    out.facturasApp = fs.map(f => ({ id: Number(f.id), numero: f.numero, fecha: f.fecha_expedicion, total: Number(f.total_cent) / 100, pruebas: f.entorno === 'test', tipo: f.tipo_factura, anulada: !!f.anulada, url: '/api/facturacion/facturas/' + f.id + '/pdf' }));
    for (const f of out.facturasApp.filter(x => !x.pruebas)) out.facturas.push({ numero: f.numero, fecha: String(f.fecha instanceof Date ? f.fecha.toISOString() : f.fecha).slice(0, 10), total: f.total, anulada: f.anulada, url: f.url, app: true });
  }

  // Pasos: en qué punto está
  const acept = out.presupuestos.find(x => x.respuesta === 'aceptado') || out.presupuestosGemicar.find(x => x.aceptado);
  const recha = out.presupuestos.length && out.presupuestos.every(x => x.respuesta === 'rechazado');
  const hayPre = out.presupuestos.length || out.presupuestosGemicar.length;
  const albHecho = (out.peticion && out.peticion.estado === 'hecho') || out.albaranes.length || out.albaranesApp.length;
  const fac = out.facturas.find(f => !f.anulada);
  out.pasos = {
    presupuesto: acept ? 'aceptado' : recha ? 'rechazado' : hayPre ? 'pendiente' : 'sin',
    albaran: albHecho ? 'hecho' : out.peticion && ['pendiente', 'bloqueada'].includes(out.peticion.estado) ? 'en_curso' : out.peticion && out.peticion.estado !== 'anulada' ? 'error' : 'sin',
    factura: fac ? 'hecha' : 'sin'
  };
  return out;
}

export function registrarSeguimiento(app) {
  app.get('/api/taller/:ot/seguimiento', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!['materiales.ver', 'gemicar.albaran', 'taller.docs_enviar'].some(k => tiene(p, k))) return reply.code(403).send({ ok: false, error: 'Sin permiso' });
    const s = await seguimientoOT(req.tenant, req.user, req.params.ot);
    return s ? Object.assign({ ok: true }, s) : reply.code(404).send({ ok: false, error: 'No encuentro esa OT' });
  });
}
