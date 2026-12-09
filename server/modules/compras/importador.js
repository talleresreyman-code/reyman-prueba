// Importador de compras de GemiCar → tablas propias (proveedores, albaranes y facturas de proveedor con sus líneas, pagos).
// Solo LEE lo que manda OFICINA2 (maestros_app.ps1, solo SELECT). Llega como maestro_<tipo>.csv por n8n, igual que clientes y OT,
// y lo llama importarMaestro (server/modules/taller/importador.js), que abre la transacción y guarda el resumen.
// Sin importar nada de taller/importador.js para no crear una dependencia circular.
import { autoOT, unirLector, adoptarLector, otPorRef, pendientesOT } from './auto.js';
const ORIGEN = 'gemicar';
const limpio = s => String(s == null ? '' : s).trim();
const mayus = s => limpio(s).toUpperCase().replace(/\s+/g, ' ');
const dia = s => { const t = limpio(s); return /^\d{4}-\d{2}-\d{2}/.test(t) && !t.startsWith('1900') ? t.slice(0, 10) : null; };
const num = s => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const cent = s => Math.round(num(s) * 100);
const si = s => ['1', 'true', 'True', 'TRUE', 's', 'S'].includes(limpio(s));
const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';

// NIF del proveedor: mismas comprobaciones básicas que los clientes (sin corregir nada)
function estadoNif(v) {
  const s = limpio(v).toUpperCase().replace(/[\s\-.\/]/g, '');
  if (!s) return { nif: '', estado: 'pendiente' };
  let m;
  if ((m = s.match(/^(\d{8})([A-Z])$/))) return { nif: s, estado: LETRAS[+m[1] % 23] === m[2] ? 'ok' : 'revisar' };
  if ((m = s.match(/^([XYZ])(\d{7})([A-Z])$/))) return { nif: s, estado: LETRAS[+('XYZ'.indexOf(m[1]) + m[2]) % 23] === m[3] ? 'ok' : 'revisar' };
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(s)) return { nif: s, estado: 'ok' };
  if (/^[A-Z]{2}[0-9A-Z]{6,12}$/.test(s)) return { nif: s, estado: 'ok' }; // intracomunitario (ES…, PT…, DE…)
  return { nif: s, estado: 'revisar' };
}

async function porOrigen(c, tabla, t, id) {
  return (await c.query(`SELECT id FROM ${tabla} WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3`, [t, ORIGEN, String(id)])).rows[0] || null;
}
async function guardar(c, tabla, t, id, datos, res) {
  const cols = Object.keys(datos);
  const ex = await porOrigen(c, tabla, t, id);
  if (ex) {
    await c.query(`UPDATE ${tabla} SET ${cols.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1`, [ex.id, ...cols.map(k => datos[k])]);
    res.actualizados++; return ex.id;
  }
  const r = await c.query(`INSERT INTO ${tabla}(tenant_id, origen, origen_id, ${cols.join(', ')}) VALUES ($1,$2,$3,${cols.map((_, i) => '$' + (i + 4)).join(',')}) RETURNING id`, [t, ORIGEN, String(id), ...cols.map(k => datos[k])]);
  res.nuevos++; return r.rows[0].id;
}
// Cachés por lote: id de GemiCar → id de la app
function cache(c, tabla, t) {
  const m = new Map();
  return async id => {
    const k = limpio(id); if (!k) return null;
    if (!m.has(k)) m.set(k, ((await porOrigen(c, tabla, t, k)) || {}).id || null);
    return m.get(k);
  };
}
// OT «1-A-261460» (taller-serie-número) → ots.id
export function partesOT(ref) {
  const m = limpio(ref).toUpperCase().replace(/\s+/g, '').match(/^(?:\d+-)?([A-Z0-9]{1,4})-(\d{3,9})$/) || limpio(ref).toUpperCase().replace(/\s+/g, '').match(/^([A-Z]{1,4})(\d{3,9})$/) || limpio(ref).match(/^(\d{3,9})$/);
  if (!m) return null;
  return m.length === 3 ? { serie: m[1], numero: Number(m[2]) } : { serie: 'A', numero: Number(m[1]) };
}
function cacheOT(c, t) {
  const m = new Map();
  return async ref => {
    const k = String(ref || '').trim().toUpperCase(); if (!k) return null;
    if (!m.has(k)) m.set(k, await otPorRef(c, t, k));
    return m.get(k);
  };
}
const importe = (f) => Math.round(num(f.Unidades) * num(f.Precio) * (1 - num(f.Descuento) / 100) * 100);

// ---------- Tipos ----------
async function proveedores(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idProveedor);
    if (!id) { res.saltados++; continue; }
    const n = estadoNif(f.CIF);
    if (n.estado === 'revisar') res.revisar++;
    const dias = [f.DiaPago1, f.DiaPago2, f.DiaPago3].map(x => parseInt(x, 10)).filter(x => x > 0 && x <= 31);
    const tels = [f.TelefonoProveedor, f.Telefono1, f.TelefonoComercial].map(limpio).filter(Boolean);
    const movil = tels.find(x => /^(\+?34)?[67]\d{8}$/.test(x.replace(/\s/g, ''))) || '';
    await guardar(c, 'proveedores', t, id, {
      codigo: limpio(f.CodigoProveedor), nombre: mayus(f.NombreProveedor) || 'SIN NOMBRE', nif: n.nif, nif_estado: n.estado, tipo: limpio(f.TipoProveedor),
      direccion: limpio(f.DireccionProveedor), cp: limpio(f.CodigoPostalProveedor), poblacion: limpio(f.PoblacionProveedor), provincia: limpio(f.ProvinciaProveedor), pais: limpio(f.Pais),
      telefono: tels.find(x => x !== movil) || '', movil, email: limpio(f.eMail).toLowerCase(), contacto: limpio(f.PersonaContacto),
      forma_pago: limpio(f.FormaPago), dias_pago: dias, iban: limpio(f.Iban).replace(/\s/g, '').toUpperCase(), retencion_pct: num(f.PorcentajeRetencion),
      cuenta_contable: limpio(f.CtaContable), bloqueado: si(f.ProveedorBloqueado), observaciones: [limpio(f.Observaciones), limpio(f.Notas), limpio(f.Comentarios)].filter(Boolean).join(' / ').slice(0, 4000),
      modificado_en: new Date().toISOString()
    }, res);
  }
}

async function cabeceras(c, t, filas, res, tabla, campoId, totalCampo) {
  const prov = cache(c, 'proveedores', t);
  for (const f of filas) {
    const id = limpio(f[campoId]);
    if (!id) { res.saltados++; continue; }
    const p = await prov(f.idProveedor);
    if (!p) res.sin_relacion++;
    const base = cent(f.BaseImp1) + cent(f.BaseImp2) + cent(f.BaseImp3);
    const iva = cent(f.TIva1) + cent(f.TIva2) + cent(f.TIva3) + cent(f.TRecEquiv1) + cent(f.TRecEquiv2) + cent(f.TRecEquiv3);
    const ret = cent(f.Retencion1) + cent(f.Retencion2) + cent(f.Retencion3);
    const datos = {
      proveedor_id: p, numero: limpio(f.NumAlbaran || f.NumFactura), ref_proveedor: limpio(f.Referencia || f.NumProveedor), fecha: dia(f.FechaAlbaran || f.FechaFactura),
      base_cent: base, iva_cent: iva, retencion_cent: ret, total_cent: limpio(f.TotalAPagar) !== '' ? cent(f.TotalAPagar) : cent(f[totalCampo]),
      observaciones: limpio(f.Observaciones).slice(0, 4000), modificado_en: new Date().toISOString(), baja_en: null
    };
    if (tabla === 'albaranes_proveedor') {
      datos.estado = limpio(f.Estado) === '1' ? 'facturado' : 'pendiente';
      // si ya se había leído del correo (Repuestos Miguel), ese albarán pasa a ser el de GemiCar
      if (!(await porOrigen(c, tabla, t, id))) await adoptarLector(c, t, p, datos.ref_proveedor, id);
    }
    else { datos.estado = limpio(f.Estado); datos.contabilizada_en = dia(f.FechaContabilizado); }
    await guardar(c, tabla, t, id, datos, res);
  }
}
const albaranesProv = (c, t, filas, res) => cabeceras(c, t, filas, res, 'albaranes_proveedor', 'IdAlbaran', 'TAlbaran');
const facturasProv = (c, t, filas, res) => cabeceras(c, t, filas, res, 'facturas_proveedor', 'IdFactura', 'TFactura');

// Líneas: el lote trae TODAS las líneas de los documentos que contiene; las que ya no vienen se dan de baja
async function lineas(c, t, filas, res, tabla, padreTabla, padreCampo, padreCol) {
  const padre = cache(c, padreTabla, t), ot = cacheOT(c, t);
  const alb = padreTabla === 'facturas_proveedor' ? cache(c, 'albaranes_proveedor', t) : null;
  const vistas = new Map();
  for (const f of filas) {
    const id = limpio(f.idLinea), p = await padre(f[padreCampo]);
    if (!id || !p) { res.saltados++; continue; }
    const comentario = limpio(f.TipoLinea) === '1';
    const otRef = limpio(f.OT), otId = otRef ? await ot(otRef) : null;
    if (otRef && !otId) res.sin_relacion++;
    const datos = {
      [padreCol]: p, referencia: limpio(f.CodigoArticulo).toUpperCase(), descripcion: mayus(f.Descripcion), unidades: num(f.Unidades), precio: num(f.Precio),
      dto_pct: num(f.Descuento), iva_pct: limpio(f.PorcentajeIva) !== '' ? num(f.PorcentajeIva) : 21, importe_cent: comentario ? 0 : importe(f),
      ot_ref: otRef, ot_id: otId, baja_en: null
    };
    if (tabla === 'albaranes_proveedor_lineas') {
      datos.comentario = comentario;
      datos.tipo_articulo = limpio(f.TipoArticulo).toUpperCase();
      datos.material_tipo_id = null; // se vuelve a clasificar después del lote (materiales/importador.js)
      // con OT en GemiCar manda la de GemiCar
      if (otRef) Object.assign(datos, { ot_auto: '', stock: false, ot_puesta_por: null, ot_puesta_en: null, ot_sugeridas: [] });
    }
    if (alb) datos.albaran_id = await alb(f.IdAlbaran);
    // si la OT se puso en la app (a mano, sola o desde el aviso) o es de almacén y GemiCar sigue sin OT, se respeta la de la app
    if (tabla === 'albaranes_proveedor_lineas' && !otRef) {
      const ex = (await c.query('SELECT ot_id, ot_puesta_por, ot_auto, stock FROM albaranes_proveedor_lineas WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3', [t, ORIGEN, id])).rows[0];
      if (ex && (ex.ot_puesta_por || ex.ot_auto || ex.stock)) { delete datos.ot_id; delete datos.ot_ref; }
    }
    await guardar(c, tabla, t, id, datos, res);
    if (!vistas.has(p)) vistas.set(p, []);
    vistas.get(p).push(id);
  }
  for (const [p, ids] of vistas) {
    const b = await c.query(`UPDATE ${tabla} SET baja_en=now() WHERE tenant_id=$1 AND ${padreCol}=$2 AND origen=$3 AND baja_en IS NULL AND NOT (origen_id = ANY($4))`, [t, p, ORIGEN, ids]);
    res.bajas += b.rowCount;
  }
  // albaranes que antes llegaron leídos del correo: pasan la OT a las líneas de GemiCar
  if (tabla === 'albaranes_proveedor_lineas' && vistas.size) res.unidos = await unirLector(c, t, [...vistas.keys()]);
}
const albaranesProvLineas = (c, t, filas, res) => lineas(c, t, filas, res, 'albaranes_proveedor_lineas', 'albaranes_proveedor', 'IdAlbaran', 'albaran_id');
const facturasProvLineas = (c, t, filas, res) => lineas(c, t, filas, res, 'facturas_proveedor_lineas', 'facturas_proveedor', 'idFactura', 'factura_id');

async function pagosProv(c, t, filas, res) {
  const prov = cache(c, 'proveedores', t), fac = cache(c, 'facturas_proveedor', t);
  for (const f of filas) {
    const id = limpio(f.idPago);
    if (!id) { res.saltados++; continue; }
    await guardar(c, 'pagos_proveedor', t, id, {
      proveedor_id: await prov(f.idProveedor), factura_id: await fac(f.idFactura), numero: limpio(f.NumPago), emision: dia(f.FechaEmision), vencimiento: dia(f.FechaVencimiento),
      importe_cent: cent(f.Importe), pagado: si(f.Cobrado), pagado_en: dia(f.FechaPago), observaciones: limpio(f.Observaciones).slice(0, 1000), baja_en: null
    }, res);
  }
}

// Recibos de clientes (cobros) de GemiCar: para la conciliación bancaria (módulo Banco)
async function cobros(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idRecibo);
    if (!id) { res.saltados++; continue; }
    await guardar(c, 'cobros_cliente', t, id, {
      numero: limpio(f.NumRecibo), serie: limpio(f.Serie), factura: limpio(f.NumFactura), ot_ref: limpio(f.idOT), cliente_codigo: limpio(f.CodigoCliente),
      cliente: mayus(f.Cliente), emision: dia(f.FechaEmision), vencimiento: dia(f.FechaVencimiento), importe_cent: cent(f.Importe),
      forma_pago: mayus(f.FormaPago), pagado: si(f.Pagado), remesado: si(f.Remesado), baja_en: null
    }, res);
  }
}

export const TIPOS_COMPRAS = {
  proveedores, albaranes_prov: albaranesProv, albaranes_prov_lineas: albaranesProvLineas,
  facturas_prov: facturasProv, facturas_prov_lineas: facturasProvLineas, pagos_prov: pagosProv, cobros
};

// Después de cada lote: qué factura agrupa cada albarán (por sus líneas)
export async function despuesCompras(c, t, tipo, res) {
  // piezas sin OT: buscar la OT (matrícula del albarán o la pieza vendida/presupuestada en una OT)
  if (tipo === 'albaranes_prov_lineas' || tipo === 'ot_lineas') {
    const p = await pendientesOT(c, t);
    if (res && p.lineas) res.ot_recuperadas = p.lineas;
    const a = await autoOT(c, t);
    if (res && a.asignadas) res.ot_automaticas = a.asignadas;
    return;
  }
  if (tipo !== 'facturas_prov_lineas') return;
  await c.query(`UPDATE albaranes_proveedor a SET factura_id=x.factura_id FROM (
      SELECT DISTINCT ON (albaran_id) albaran_id, factura_id FROM facturas_proveedor_lineas WHERE tenant_id=$1 AND albaran_id IS NOT NULL AND baja_en IS NULL ORDER BY albaran_id, id
    ) x WHERE a.id=x.albaran_id AND a.tenant_id=$1 AND a.factura_id IS DISTINCT FROM x.factura_id`, [t]);
}
