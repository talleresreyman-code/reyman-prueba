// Facturas de proveedor por foto (22/11/2026, migración 082). Aprobado por José: IA Sonnet; la factura queda en la app (no va a GemiCar).
// Oficina hace la foto (o sube el PDF) desde el móvil → la IA lee proveedor, NIF, número, fechas, base, IVA, retención, total y líneas →
// se revisa, se eligen los albaranes que cubre (cuadre) y se registra. Se avisa si la misma factura ya está (en la app o en GemiCar).
// El archivo va a OneDrive (01_TALLERES REYMAN/COMPRAS/FACTURAS PROVEEDOR/<año>/<proveedor>/…) con el flujo «App Reyman · documentos
// a OneDrive» (rama de la biblioteca, ids «fp<id>») y se borra del VPS; si hace falta se trae de OneDrive.
// Permisos: compras.ver (ver), compras.gestionar (subir, registrar, anular).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { llamarIA } from '../vigilante/routes.js';
import { guardarEscaneado } from '../../escaneo.js';

export const CARPETA_FP = 'COMPRAS/FACTURAS PROVEEDOR';
// Formas de pago (01/12/2026): el pago se apunta a mano y no es obligatorio para registrar la factura
export const FORMAS_PAGO = ['Transferencia', 'Tarjeta', 'Efectivo', 'Domiciliación (recibo)', 'Confirming', 'Pagaré', 'Compensación', 'Otra'];
const MAX = 12 * 1024 * 1024;
const MIMES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const dir = () => path.resolve(config.mediosDir);
const ruta = rel => path.join(dir(), rel);
const txt = s => String(s == null ? '' : s).replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
const limpio = s => String(s || '').replace(/[\\/:*?"<>|#%\r\n\t]/g, '').replace(/\s+/g, ' ').trim();
const e = c => c == null ? null : Math.round(Number(c)) / 100;
const cent = v => { if (v == null || v === '') return 0; const n = parseFloat(String(v).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const dia = v => DIA.test(String(v || '')) ? String(v) : null;
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
export const normNif = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^ES(?=[A-Z0-9]{9}$)/, '');

// ---------- Lectura con IA ----------
const SISTEMA = 'Lees facturas de proveedores de un taller mecánico de España (recambios, neumáticos, aceite, servicios…). ' +
  'Devuelves SOLO un objeto JSON válido, sin texto antes ni después y sin ```. Si un dato no se ve, pon null; no inventes nada. ' +
  'Importes en euros como número con punto decimal (1234.56). Fechas en formato AAAA-MM-DD. ' +
  'El proveedor es quien EMITE la factura (no el cliente, que es el taller: Talleres Reyman). ' +
  'Esquema: {"es_factura": true|false, "proveedor": {"nombre": "...", "nif": "..."}, "numero": "número de la factura", "fecha": "AAAA-MM-DD", "vencimiento": "AAAA-MM-DD o null", ' +
  '"base": número (base imponible total), "iva": número (cuota de IVA total), "tipos_iva": [{"pct": 21, "base": n, "cuota": n}], "retencion": número o 0, "total": número, ' +
  '"forma_pago": "texto o null", "albaranes": ["números de albarán que aparecen en la factura"], ' +
  '"lineas": [{"albaran": "nº de albarán al que pertenece o null", "referencia": "...", "descripcion": "...", "unidades": n, "precio": n, "dto": n, "importe": n}], ' +
  '"legibilidad": "buena|regular|mala", "notas": "lo que no cuadre o no se lea bien, en una frase"}. ' +
  'Si la factura tiene muchas líneas, pon como mucho 80 (las primeras) y dilo en notas.';

let lectorPruebas = null;
export function _fijarLectorPruebas(fn) { lectorPruebas = fn; }

async function leerConIA(tenant, buf, mime, docs) {
  if (lectorPruebas) return lectorPruebas(buf, mime);
  docs = docs || [{ tipo: mime === 'application/pdf' ? 'pdf' : 'imagen', mime, titulo: 'Factura de proveedor', datos: buf.toString('base64') }];
  const r = await llamarIA(tenant, 'factura_proveedor', 'sonnet', SISTEMA, 'Lee esta factura de proveedor y devuelve el JSON.', 4000, docs);
  if (!r.ok) return r;
  const t = String(r.texto || ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  try { return { ok: true, datos: JSON.parse(t.slice(a, b + 1)), coste: r.coste }; }
  catch (err) { return { ok: false, error: 'La IA no devolvió los datos en el formato esperado. Vuelve a leerla o rellénala a mano.', coste: r.coste }; }
}

// Proveedor de las fichas por NIF o, si no, por el nombre
export async function buscarProveedor(t, nombre, nif) {
  const n = normNif(nif);
  if (n.length >= 8) {
    const p = await one(`SELECT id, nombre, nif FROM proveedores WHERE tenant_id=$1 AND fusionado_en IS NULL AND regexp_replace(upper(nif), '[^A-Z0-9]', '', 'g') IN ($2, 'ES' || $2) ORDER BY baja_en NULLS FIRST LIMIT 1`, [t, n]);
    if (p) return { proveedor: p, por: 'nif', candidatos: [p] };
  }
  const palabras = String(nombre || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\b(S\.?L\.?U?|S\.?A\.?|SOCIEDAD|LIMITADA|ANONIMA|GRUPO)\b/g, ' ').split(/[^A-Z0-9]+/).filter(w => w.length >= 3).slice(0, 3);
  if (!palabras.length) return { proveedor: null, candidatos: [] };
  const cands = await all(`SELECT id, nombre, nif FROM proveedores WHERE tenant_id=$1 AND fusionado_en IS NULL AND (${palabras.map((_, i) => `upper(nombre) LIKE $${i + 2}`).join(' OR ')})
    ORDER BY (SELECT max(fecha) FROM albaranes_proveedor a WHERE a.proveedor_id=proveedores.id) DESC NULLS LAST LIMIT 8`, [t, ...palabras.map(w => '%' + w + '%')]);
  return { proveedor: cands.length === 1 ? cands[0] : null, por: cands.length === 1 ? 'nombre' : '', candidatos: cands };
}

// Datos leídos → campos de la factura
function deLectura(d) {
  d = d || {};
  const p = d.proveedor || {};
  return {
    proveedor_nombre: txt(p.nombre).slice(0, 120), proveedor_nif: normNif(p.nif).slice(0, 20), ref_proveedor: txt(d.numero).slice(0, 60),
    fecha: dia(d.fecha), vencimiento: dia(d.vencimiento), base_cent: cent(d.base), iva_cent: cent(d.iva), retencion_cent: cent(d.retencion), total_cent: cent(d.total),
    lineas: (Array.isArray(d.lineas) ? d.lineas : []).slice(0, 80).map(l => ({ albaran: l.albaran ? txt(l.albaran).slice(0, 40) : '', referencia: txt(l.referencia).slice(0, 40),
      descripcion: txt(l.descripcion).slice(0, 160), unidades: Number(l.unidades) || 0, precio: Number(l.precio) || 0, dto: Number(l.dto) || 0, importe: Number(l.importe) || 0 }))
  };
}

// Albaranes del proveedor que puede cubrir: sin factura (o los ya elegidos) de los últimos 6 meses; marca los que nombra la factura
async function albaranesCandidatos(t, f) {
  if (!f.proveedor_id) return [];
  const leidos = new Set(((f.lectura || {}).albaranes || []).concat((f.lineas || []).map(l => l.albaran)).filter(Boolean).map(x => String(x).toUpperCase().replace(/[^A-Z0-9]/g, '')));
  // 03/12/2026: más datos de cada albarán (OT y matrícula, nº de líneas y las primeras piezas)
  const rs = await all(`SELECT a.id, a.numero, a.ref_proveedor, a.fecha, a.base_cent, a.total_cent, a.factura_id,
      (SELECT count(*)::int FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL) AS n_lineas,
      (SELECT string_agg(DISTINCT coalesce(nullif(o.serie,'APP') || '-', 'APP-') || o.numero || coalesce(' ' || v.matricula, ''), ', ') FROM albaranes_proveedor_lineas l JOIN ots o ON o.id=l.ot_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id WHERE l.albaran_id=a.id AND l.baja_en IS NULL) AS ots,
      (SELECT string_agg(x.d, ' · ') FROM (SELECT coalesce(nullif(l.descripcion,''), l.referencia) AS d FROM albaranes_proveedor_lineas l WHERE l.albaran_id=a.id AND l.baja_en IS NULL ORDER BY l.id LIMIT 3) x) AS piezas
    FROM albaranes_proveedor a
    WHERE a.tenant_id=$1 AND a.proveedor_id=$2 AND a.baja_en IS NULL AND (a.id = ANY($3) OR (a.factura_id IS NULL AND a.fecha >= current_date - 180))
    ORDER BY a.fecha DESC, a.id DESC LIMIT 150`, [t, f.proveedor_id, f.albaranes || []]);
  return rs.map(a => { const ref = String(a.ref_proveedor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return { id: a.id, numero: a.numero, ref: a.ref_proveedor, fecha: diaTxt(a.fecha), base: e(a.base_cent), total: e(a.total_cent), lineas: a.n_lineas || 0, ots: a.ots || '', piezas: a.piezas || '',
      nombrado: !!ref && [...leidos].some(x => x === ref || (x.length >= 5 && (x.endsWith(ref) || ref.endsWith(x)))) }; });
}

// ¿Ya está esa factura? (registrada en la app o llegada de GemiCar)
async function duplicada(t, f) {
  if (!f.ref_proveedor) return null;
  const ref = String(f.ref_proveedor).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const app = await one(`SELECT id FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id <> $2 AND estado='registrada' AND regexp_replace(upper(ref_proveedor), '[^A-Z0-9]', '', 'g')=$3
    AND (proveedor_id=$4 OR ($4::int IS NULL AND proveedor_nif<>'' AND proveedor_nif=$5))`, [t, f.id, ref, f.proveedor_id, f.proveedor_nif]);
  if (app) return { donde: 'app', id: app.id };
  if (f.proveedor_id) {
    const g = await one(`SELECT id, numero FROM facturas_proveedor WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL AND regexp_replace(upper(ref_proveedor), '[^A-Z0-9]', '', 'g')=$3`, [t, f.proveedor_id, ref]);
    if (g) return { donde: 'gemicar', id: g.id, numero: g.numero };
  }
  return null;
}

function salida(f) {
  return { id: f.id, estado: f.estado, proveedorId: f.proveedor_id, proveedor: f.p_nombre || f.proveedor_nombre, proveedorNombre: f.proveedor_nombre, proveedorNif: f.proveedor_nif,
    ref: f.ref_proveedor, fecha: diaTxt(f.fecha), vencimiento: diaTxt(f.vencimiento), base: e(f.base_cent), iva: e(f.iva_cent), retencion: e(f.retencion_cent), total: e(f.total_cent),
    lineas: f.lineas || [], albaranes: f.albaranes || [], observaciones: f.observaciones, mime: f.mime, lecturaError: f.lectura_error,
    legibilidad: (f.lectura || {}).legibilidad || null, notasIA: (f.lectura || {}).notas || '', enOneDrive: !!f.copiado_en,
    creadoPor: f.u_nombre || '', creado: f.creado_en, registrada: f.registrada_en, enGemicar: f.en_gemicar || null, anuladaMotivo: f.anulada_motivo,
    pago: { pagada: !!f.pagada, fecha: diaTxt(f.pagada_en), forma: f.forma_pago || '', nota: f.pago_nota || '', apuntado: f.pago_apuntado_en || null, confirmado: confirmacion(f) }, formaLeida: txt((f.lectura || {}).forma_pago || '') };
}
const SEL = `SELECT f.*, p.nombre AS p_nombre, u.nombre AS u_nombre,
    (SELECT g.numero FROM facturas_proveedor g WHERE g.tenant_id=f.tenant_id AND g.proveedor_id=f.proveedor_id AND g.baja_en IS NULL AND f.ref_proveedor<>''
      AND regexp_replace(upper(g.ref_proveedor), '[^A-Z0-9]', '', 'g')=regexp_replace(upper(f.ref_proveedor), '[^A-Z0-9]', '', 'g') LIMIT 1) AS en_gemicar
    , (SELECT json_build_object('id', g.id, 'pagado', g.pagado, 'pagado_en', g.pagado_en,
        'banco', (SELECT m.fecha FROM banco_enlaces e JOIN banco_movimientos m ON m.id=e.movimiento_id WHERE e.pago_id=g.id LIMIT 1),
        'caja', (SELECT k.fecha FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL LIMIT 1))
      FROM pagos_proveedor g WHERE g.tenant_id=f.tenant_id AND g.origen='app' AND g.origen_id='ff:' || f.id) AS pp
  FROM facturas_proveedor_foto f LEFT JOIN proveedores p ON p.id=f.proveedor_id LEFT JOIN users u ON u.id=f.creado_por`

// Cuadre: base + IVA − retención = total; y base de los albaranes elegidos frente a la base de la factura
function cuadre(f, albs) {
  const sumaTotal = Number(f.base_cent) + Number(f.iva_cent) - Number(f.retencion_cent);
  const elegidos = albs.filter(a => (f.albaranes || []).includes(a.id));
  const baseAlb = Math.round(elegidos.reduce((s, a) => s + (a.base || 0) * 100, 0));
  return { totalCuadra: Math.abs(sumaTotal - Number(f.total_cent)) <= 2, diferenciaTotal: e(Number(f.total_cent) - sumaTotal),
    baseAlbaranes: e(baseAlb), diferenciaAlbaranes: elegidos.length ? e(Number(f.base_cent) - baseAlb) : null };
}

async function detalle(t, id) {
  const f = await one(SEL + ' WHERE f.tenant_id=$1 AND f.id=$2', [t, id]);
  if (!f) return null;
  const albs = await albaranesCandidatos(t, f);
  const prov = f.proveedor_id ? null : await buscarProveedor(t, f.proveedor_nombre, f.proveedor_nif);
  return { ok: true, formasPago: FORMAS_PAGO, factura: salida(f), albaranes: albs, cuadre: cuadre(f, albs), candidatos: prov ? prov.candidatos : [], duplicada: f.estado === 'anulada' ? null : await duplicada(t, f) };
}

// Pago apuntado a mano (opcional). b = { pagada, fecha, forma, nota }. Devuelve los valores o un error.
export function leerPago(b) {
  if (!b || typeof b !== 'object') return null;
  const pagada = b.pagada === true || b.pagada === 'true' || b.pagada === 1;
  const forma = txt(b.forma).slice(0, 40);
  if (forma && !FORMAS_PAGO.includes(forma)) return { error: 'Forma de pago no válida' };
  const fecha = b.fecha ? dia(b.fecha) : null;
  if (b.fecha && !fecha) return { error: 'Fecha de pago no válida' };
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  if (fecha && fecha > hoy) return { error: 'La fecha de pago no puede ser futura' };
  return { pagada, fecha: pagada ? (fecha || hoy) : null, forma: pagada ? forma : '', nota: pagada ? txt(b.nota).slice(0, 300) : '' };
}
async function guardarPago(t, id, p, userId) {
  await q(`UPDATE facturas_proveedor_foto SET pagada=$3, pagada_en=$4, forma_pago=$5, pago_nota=$6, pago_por=$7, pago_apuntado_en=CASE WHEN $3 THEN now() ELSE NULL END, modificado_en=now()
    WHERE tenant_id=$1 AND id=$2`, [t, id, p.pagada, p.fecha, p.forma, p.nota, p.pagada ? userId : null]);
}

// Confirmación del pago (01/12/2026, José): en efectivo se confirma al apuntarlo (sale de la caja); el resto (transferencia,
// tarjeta, recibo…) queda pendiente hasta que se concilia con el movimiento del banco. Compensación no mueve dinero: se confirma ya.
function confirmacion(f) {
  const pp = f.pp || null;
  if (!pp) return null;
  if (pp.banco) return { como: 'banco', fecha: diaTxt(pp.banco) };
  if (pp.caja) return { como: 'caja', fecha: diaTxt(pp.caja) };
  if (pp.pagado) return { como: 'apunte', fecha: diaTxt(pp.pagado_en) };
  return null;
}
const esEfectivo = forma => /efectivo/i.test(String(forma || ''));
// Lleva el pago apuntado en la factura a la gestión de pagos: efectivo → salida de la caja del taller; compensación → pagado.
// Si se quita el pago: se anula la salida de caja que hizo la app (si el banco ya lo tiene conciliado, no se puede quitar).
async function confirmarPago(req, id) {
  const t = req.tenant.id;
  const f = await one('SELECT * FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id=$2', [t, id]);
  if (!f || f.estado !== 'registrada') return { ok: true };
  const { sincronizar } = await import('../banco/cobros-pagos.js');
  await sincronizar(t).catch(() => null);
  const g = await one(`SELECT g.*, (SELECT e.id FROM banco_enlaces e WHERE e.pago_id=g.id LIMIT 1) AS enlace,
      (SELECT k.id FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL LIMIT 1) AS caja_mov
    FROM pagos_proveedor g WHERE g.tenant_id=$1 AND g.origen='app' AND g.origen_id=$2`, [t, 'ff:' + id]);
  if (!g) return { ok: true };
  if (!f.pagada) {
    if (g.enlace) return { ok: false, aviso: 'Este pago ya está conciliado con el banco: quítalo antes en Banco' };
    if (g.caja_mov) {
      await q(`UPDATE caja_movimientos SET anulado_en=now(), anulado_por=$2, anulado_motivo='Quitado el pago en la factura del proveedor' WHERE id=$1`, [g.caja_mov, req.user.id]);
      await auditar(t, req.user.id, 'caja_anular', { id: Number(g.caja_mov), motivo: 'pago quitado en la factura ' + f.ref_proveedor });
    }
    if (g.pagado) await q('UPDATE pagos_proveedor SET pagado=false, pagado_en=NULL WHERE id=$1', [g.id]);
    return { ok: true };
  }
  if (g.enlace || g.caja_mov) return { ok: true };   // ya confirmado
  if (/compensaci/i.test(f.forma_pago)) { await q('UPDATE pagos_proveedor SET pagado=true, pagado_en=$2 WHERE id=$1', [g.id, f.pagada_en]); return { ok: true }; }
  if (!esEfectivo(f.forma_pago)) return { ok: true };   // pendiente del banco
  if (!tiene(req.user.permisos, 'caja.apuntar')) return { ok: true, aviso: 'Pago en efectivo apuntado, pero no puedes apuntar en la caja: que lo saque alguien de oficina en Caja' };
  const { cajasDe } = await import('../caja/routes.js');
  const caja = (await cajasDe(t)).find(c => c.tipo === 'taller');
  if (!caja) return { ok: true, aviso: 'No hay caja del taller' };
  const prov = f.proveedor_nombre || (f.proveedor_id ? ((await one('SELECT nombre FROM proveedores WHERE id=$1', [f.proveedor_id])) || {}).nombre : '') || 'proveedor';
  const k = await one(`INSERT INTO caja_movimientos(tenant_id, tipo, concepto, categoria, importe_cent, pago_id, user_id, caja_id)
    VALUES ($1,'salida',$2,'Pago a proveedor',$3,$4,$5,$6) RETURNING id`,
    [t, ('Pago ' + prov + ' · fra. ' + (f.ref_proveedor || '')).slice(0, 300), Number(g.importe_cent) || Number(f.total_cent), g.id, req.user.id, caja.id]);
  await auditar(t, req.user.id, 'caja_apunte', { id: Number(k.id), caja: caja.nombre, tipo: 'salida', importe: e(g.importe_cent), concepto: 'pago factura proveedor ' + f.ref_proveedor });
  await sincronizar(t).catch(() => null);
  return { ok: true, caja: caja.nombre };
}

// ---------- OneDrive (lo usa la rama de la biblioteca del flujo «documentos a OneDrive») ----------
export async function pendientesOneDrive(t) {
  const rs = await all(`SELECT f.*, p.nombre AS p_nombre FROM facturas_proveedor_foto f LEFT JOIN proveedores p ON p.id=f.proveedor_id
    WHERE f.tenant_id=$1 AND f.estado='registrada' AND f.copiado_en IS NULL ORDER BY f.id LIMIT 50`, [t]);
  return rs.map(f => {
    const prov = limpio(f.p_nombre || f.proveedor_nombre || 'SIN PROVEEDOR').slice(0, 60);
    const anio = (diaTxt(f.fecha) || diaTxt(f.creado_en) || '').slice(0, 4);
    return { id: 'fp' + f.id, ruta: CARPETA_FP + '/' + anio + '/' + prov + '/' + (diaTxt(f.fecha) || '') + ' ' + limpio(f.ref_proveedor || 'sin numero').slice(0, 40) + ' (fp' + f.id + ')' + path.extname(f.archivo) };
  });
}
export async function archivoOneDrive(t, id, reply) {
  const f = await one('SELECT * FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id=$2', [t, id]);
  const buf = f ? await fsp.readFile(ruta(f.archivo)).catch(() => null) : null;
  if (!buf) return reply.code(404).send({ ok: false, error: 'Archivo no disponible' });
  return reply.header('Content-Type', f.mime).send(buf);
}
export async function copiadoOneDrive(t, id, rutaOD, reply) {
  if (!rutaOD.startsWith(CARPETA_FP + '/')) return reply.code(400).send({ ok: false, error: 'Ruta no válida' });
  const f = await one('UPDATE facturas_proveedor_foto SET copiado_en=now(), ruta_onedrive=$1 WHERE tenant_id=$2 AND id=$3 RETURNING archivo', [rutaOD, t, id]);
  if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
  await fsp.rm(ruta(f.archivo), { force: true }).catch(() => {});   // ya está en OneDrive: no se queda en el VPS
  return { ok: true };
}
// El archivo para verlo en la app: del VPS o, si ya se copió, de OneDrive (flujo «traer archivo de OneDrive»)
export async function leerArchivo(tenant, f) {
  const b = await fsp.readFile(ruta(f.archivo)).catch(() => null);
  if (b) return b;
  const c = ((tenant && tenant.config) || {}).n8n || {};
  if (!f.ruta_onedrive || !c.url) return null;
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-medio'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ ruta: f.ruta_onedrive, taller: tenant.slug }), signal: AbortSignal.timeout(120000) });
    if (!r.ok || String(r.headers.get('content-type') || '').includes('json')) return null;
    return Buffer.from(await r.arrayBuffer());
  } catch (err) { return null; }
}

export function registrarFacturasFoto(app) {
  const ver = { preHandler: requiere('compras.ver') };
  const gest = { preHandler: requiere('compras.gestionar') };

  app.get('/api/compras/facturas-foto', ver, async req => {
    const t = req.tenant.id, est = String((req.query || {}).estado || '');
    const rs = await all(SEL + ` WHERE f.tenant_id=$1 ${['revisar', 'registrada', 'anulada'].includes(est) ? 'AND f.estado=$2' : "AND (f.estado <> 'anulada' OR f.creado_en > now() - interval '30 days')"}
      ORDER BY (f.estado='revisar') DESC, f.creado_en DESC LIMIT 200`, ['revisar', 'registrada', 'anulada'].includes(est) ? [t, est] : [t]);
    return { ok: true, facturas: rs.map(salida), puede: { gestionar: tiene(req.user.permisos, 'compras.gestionar') } };
  });
  app.get('/api/compras/facturas-foto/:id(^\\d+$)', ver, async (req, reply) => {
    const d = await detalle(req.tenant.id, Number(req.params.id));
    return d || reply.code(404).send({ ok: false, error: 'No existe esa factura' });
  });
  app.get('/api/compras/facturas-foto/:id(^\\d+$)/archivo', ver, async (req, reply) => {
    const f = await one('SELECT * FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id=$2', [req.tenant.id, Number(req.params.id)]);
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
    const buf = await leerArchivo(req.tenant, f);
    if (!buf) return reply.code(404).send({ ok: false, error: 'El archivo no está disponible ahora mismo' });
    return reply.header('Content-Type', f.mime).header('Content-Disposition', 'inline; filename="factura-' + f.id + '.' + (MIMES[f.mime] || 'bin') + '"').send(buf);
  });

  // Subir la foto o el PDF (JSON { base64, tipo, nombre }) y leerla con la IA
  app.post('/api/compras/facturas-foto', { preHandler: requiere('compras.gestionar'), bodyLimit: Math.ceil(MAX * 1.4) + 100000 }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    // escaneada en el móvil (24/11/2026): páginas recortadas como un escaneado → un PDF; la IA lee las páginas
    if (Array.isArray(b.paginas) && b.paginas.length) {
      let g;
      try { g = await guardarEscaneado(t, b, 'facturas_prov'); } catch (err) { if (err.statusCode) return reply.code(err.statusCode).send({ ok: false, error: err.message }); throw err; }
      if (!g) return reply.code(400).send({ ok: false, error: 'Falta el escaneado de la factura' });
      const f = await one(`INSERT INTO facturas_proveedor_foto(tenant_id, archivo, mime, bytes, nombre_archivo, creado_por) VALUES ($1,$2,'application/pdf',$3,$4,$5) RETURNING id`,
        [t, g.rel, g.buf.length, 'escaneado.pdf', req.user.id]);
      await leerYGuardar(req.tenant, f.id, g.buf, 'application/pdf', g.docs);
      await auditar(t, req.user.id, 'factura_foto_subida', { id: f.id, escaneada: g.paginas });
      return detalle(t, f.id);
    }
    const buf = Buffer.from(String(b.base64 || '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!buf.length) return reply.code(400).send({ ok: false, error: 'Falta la foto' });
    if (buf.length > MAX) return reply.code(413).send({ ok: false, error: 'El archivo es demasiado grande (máximo 12 MB)' });
    const mime = String(b.tipo || '').toLowerCase();
    if (!MIMES[mime]) return reply.code(400).send({ ok: false, error: 'Sube una foto (JPG, PNG) o un PDF' });
    const rel = 'facturas_prov/' + t + '/' + new Date().toISOString().slice(0, 7) + '/' + crypto.randomBytes(8).toString('hex') + '.' + MIMES[mime];
    await fsp.mkdir(path.dirname(ruta(rel)), { recursive: true });
    await fsp.writeFile(ruta(rel), buf);
    const f = await one(`INSERT INTO facturas_proveedor_foto(tenant_id, archivo, mime, bytes, nombre_archivo, creado_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [t, rel, mime, buf.length, limpio(b.nombre).slice(0, 140), req.user.id]);
    await leerYGuardar(req.tenant, f.id, buf, mime);
    await auditar(t, req.user.id, 'factura_foto_subida', { id: f.id });
    return detalle(t, f.id);
  });
  app.post('/api/compras/facturas-foto/:id(^\\d+$)/leer', gest, async (req, reply) => {
    const f = await one("SELECT * FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id=$2 AND estado='revisar'", [req.tenant.id, Number(req.params.id)]);
    if (!f) return reply.code(404).send({ ok: false, error: 'Esa factura ya no está por revisar' });
    const buf = await leerArchivo(req.tenant, f);
    if (!buf) return reply.code(404).send({ ok: false, error: 'El archivo no está disponible' });
    await leerYGuardar(req.tenant, f.id, buf, f.mime);
    return detalle(req.tenant.id, f.id);
  });

  // Guardar lo revisado y, con registrar: true, registrarla
  app.put('/api/compras/facturas-foto/:id(^\\d+$)', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {}, id = Number(req.params.id);
    const f0 = await one('SELECT * FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id=$2', [t, id]);
    if (!f0) return reply.code(404).send({ ok: false, error: 'No existe esa factura' });
    if (f0.estado === 'anulada') return reply.code(409).send({ ok: false, error: 'Está anulada' });
    let provId = /^\d+$/.test(String(b.proveedorId || '')) ? Number(b.proveedorId) : null;
    if (provId && !(await one('SELECT 1 FROM proveedores WHERE tenant_id=$1 AND id=$2', [t, provId]))) return reply.code(400).send({ ok: false, error: 'Proveedor no válido' });
    const albs = (Array.isArray(b.albaranes) ? b.albaranes : []).map(Number).filter(Number.isInteger).slice(0, 200);
    if (albs.length && provId) {
      const ok = await one('SELECT count(*)::int n FROM albaranes_proveedor WHERE tenant_id=$1 AND proveedor_id=$2 AND id = ANY($3)', [t, provId, albs]);
      if (ok.n !== albs.length) return reply.code(400).send({ ok: false, error: 'Algún albarán no es de ese proveedor' });
    }
    const v = {
      proveedor_id: provId, proveedor_nombre: txt(b.proveedorNombre).slice(0, 120), proveedor_nif: normNif(b.proveedorNif).slice(0, 20), ref_proveedor: txt(b.ref).slice(0, 60),
      fecha: dia(b.fecha), vencimiento: dia(b.vencimiento), base_cent: cent(b.base), iva_cent: cent(b.iva), retencion_cent: cent(b.retencion), total_cent: cent(b.total),
      albaranes: provId ? albs : [], observaciones: String(b.observaciones || '').slice(0, 1000)
    };
    const pago = 'pago' in b ? leerPago(b.pago) : null;
    if (pago && pago.error) return reply.code(400).send({ ok: false, error: pago.error });
    if (b.registrar) {
      if (!v.proveedor_id && !v.proveedor_nombre) return reply.code(400).send({ ok: false, error: 'Falta el proveedor' });
      if (!v.ref_proveedor) return reply.code(400).send({ ok: false, error: 'Falta el número de la factura' });
      if (!v.fecha) return reply.code(400).send({ ok: false, error: 'Falta la fecha de la factura' });
      if (!v.total_cent) return reply.code(400).send({ ok: false, error: 'Falta el total' });
      if (Math.abs(v.base_cent + v.iva_cent - v.retencion_cent - v.total_cent) > 2) return reply.code(400).send({ ok: false, error: 'No cuadra: base + IVA − retención no da el total. Revísalo con la foto.' });
      const dup = await duplicada(t, { ...v, id });
      if (dup && !b.forzar) return reply.code(409).send({ ok: false, duplicada: dup, error: dup.donde === 'gemicar' ? 'Esa factura ya está en GemiCar (nº ' + dup.numero + ')' : 'Esa factura ya está registrada en la app' });
    }
    await q(`UPDATE facturas_proveedor_foto SET proveedor_id=$3, proveedor_nombre=$4, proveedor_nif=$5, ref_proveedor=$6, fecha=$7, vencimiento=$8, base_cent=$9, iva_cent=$10, retencion_cent=$11,
      total_cent=$12, albaranes=$13, observaciones=$14, modificado_en=now()${b.registrar ? ", estado='registrada', registrada_por=$15, registrada_en=now()" : ''} WHERE tenant_id=$1 AND id=$2`,
      [t, id, v.proveedor_id, v.proveedor_nombre, v.proveedor_nif, v.ref_proveedor, v.fecha, v.vencimiento, v.base_cent, v.iva_cent, v.retencion_cent, v.total_cent, v.albaranes, v.observaciones, ...(b.registrar ? [req.user.id] : [])]);
    if (pago) await guardarPago(t, id, pago, req.user.id);
    if (b.registrar) await auditar(t, req.user.id, 'factura_foto_registrada', { id, proveedor: v.proveedor_id || v.proveedor_nombre, ref: v.ref_proveedor, total: e(v.total_cent), forzada: !!b.forzar });
    const cf = (pago || b.registrar) ? await confirmarPago(req, id) : { ok: true };
    return Object.assign(await detalle(t, id), cf.aviso ? { aviso: cf.aviso } : {});
  });
  // Apuntar (o quitar) el pago de una factura ya registrada o en revisión
  app.post('/api/compras/facturas-foto/:id(^\\d+$)/pago', gest, async (req, reply) => {
    const t = req.tenant.id, id = Number(req.params.id);
    const f0 = await one('SELECT estado FROM facturas_proveedor_foto WHERE tenant_id=$1 AND id=$2', [t, id]);
    if (!f0) return reply.code(404).send({ ok: false, error: 'No existe esa factura' });
    if (f0.estado === 'anulada') return reply.code(409).send({ ok: false, error: 'Está anulada' });
    const p = leerPago(req.body || {});
    if (!p || p.error) return reply.code(400).send({ ok: false, error: (p && p.error) || 'Faltan los datos del pago' });
    // con el banco ya conciliado no se quita el pago
    if (!p.pagada) {
      const enl = await one(`SELECT 1 FROM pagos_proveedor g JOIN banco_enlaces e ON e.pago_id=g.id WHERE g.tenant_id=$1 AND g.origen='app' AND g.origen_id=$2`, [t, 'ff:' + id]);
      if (enl) return reply.code(409).send({ ok: false, error: 'Este pago ya está conciliado con el banco: quítalo antes en Banco' });
    }
    await guardarPago(t, id, p, req.user.id);
    await auditar(t, req.user.id, 'factura_foto_pago', { id, ...p });
    const cf = await confirmarPago(req, id);
    return Object.assign(await detalle(t, id), cf.aviso ? { aviso: cf.aviso } : {});
  });
  app.post('/api/compras/facturas-foto/:id(^\\d+$)/anular', gest, async (req, reply) => {
    const motivo = String((req.body || {}).motivo || '').trim().slice(0, 300);
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Escribe el motivo' });
    const r = await q("UPDATE facturas_proveedor_foto SET estado='anulada', anulada_en=now(), anulada_motivo=$3, modificado_en=now() WHERE tenant_id=$1 AND id=$2 AND estado <> 'anulada'", [req.tenant.id, Number(req.params.id), motivo]);
    if (!r.rowCount) return reply.code(404).send({ ok: false, error: 'No existe o ya está anulada' });
    await auditar(req.tenant.id, req.user.id, 'factura_foto_anulada', { id: Number(req.params.id), motivo });
    return { ok: true };
  });
}

async function leerYGuardar(tenant, id, buf, mime, docs) {
  const t = tenant.id;
  const r = await leerConIA(tenant, buf, mime, docs).catch(err => ({ ok: false, error: err.message }));
  if (!r.ok) { await q("UPDATE facturas_proveedor_foto SET lectura_error=$3, ia_coste=coalesce(ia_coste,0)+$4, modificado_en=now() WHERE tenant_id=$1 AND id=$2", [t, id, String(r.error || 'No se pudo leer').slice(0, 300), r.coste || 0]); return; }
  const d = r.datos || {};
  if (d.es_factura === false) { await q("UPDATE facturas_proveedor_foto SET lectura=$3, lectura_error=$4, ia_coste=coalesce(ia_coste,0)+$5, modificado_en=now() WHERE tenant_id=$1 AND id=$2", [t, id, d, 'No parece una factura. Revisa la foto.', r.coste || 0]); return; }
  const v = deLectura(d);
  const prov = await buscarProveedor(t, v.proveedor_nombre, v.proveedor_nif);
  await q(`UPDATE facturas_proveedor_foto SET lectura=$3, lectura_error='', ia_coste=coalesce(ia_coste,0)+$4, proveedor_id=$5, proveedor_nombre=$6, proveedor_nif=$7, ref_proveedor=$8, fecha=$9, vencimiento=$10,
    base_cent=$11, iva_cent=$12, retencion_cent=$13, total_cent=$14, lineas=$15, modificado_en=now() WHERE tenant_id=$1 AND id=$2`,
    [t, id, d, r.coste || 0, prov.proveedor ? prov.proveedor.id : null, v.proveedor_nombre, v.proveedor_nif, v.ref_proveedor, v.fecha, v.vencimiento, v.base_cent, v.iva_cent, v.retencion_cent, v.total_cent, JSON.stringify(v.lineas)]);
  // albaranes que nombra la factura: se dejan marcados
  const f = await one('SELECT * FROM facturas_proveedor_foto WHERE id=$1', [id]);
  const albs = (await albaranesCandidatos(t, f)).filter(a => a.nombrado).map(a => a.id);
  if (albs.length) await q('UPDATE facturas_proveedor_foto SET albaranes=$2 WHERE id=$1', [id, albs]);
}
