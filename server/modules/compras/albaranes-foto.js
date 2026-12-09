// Albaranes de proveedor escaneados o metidos a mano en la app (24/11/2026, migración 095). Aprobado por José: IA Sonnet (2-3 cént. por
// albarán), la foto se recorta en el móvil como un escaneado (web/escaner.js) y se guarda como PDF. Flujo:
//   escanear (una o varias páginas) o subir el PDF → la IA lee proveedor, nº, fecha, OT/matrícula y líneas → oficina revisa → «Registrar»
//   → alta como albarán de proveedor de la app (recibirAlbaranLector: mismo camino que los leídos del correo; si ya estaba, de GemiCar o
//   del correo, no se duplica y solo le pasa la OT) → OT, stock, «llega el recambio» y material recibido para el presupuesto aceptado.
// El PDF va a OneDrive (COMPRAS/ALBARANES PROVEEDOR/<año>/<proveedor>/…) con el flujo «App Reyman · documentos a OneDrive»
// (rama de la biblioteca, ids «ap<id>») y se borra del VPS. GemiCar no se toca.
// Permisos: compras.ver (ver), compras.gestionar (escanear, registrar, anular).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { config } from '../../config.js';
import { llamarIA } from '../vigilante/routes.js';
import { guardarEscaneado } from '../../escaneo.js';
import { buscarProveedor, normNif, leerArchivo } from './facturas-foto.js';
import { recibirAlbaranLector } from './auto.js';

export const CARPETA_AP = 'COMPRAS/ALBARANES PROVEEDOR';
const MAX = 12 * 1024 * 1024;
const dir = () => path.resolve(config.mediosDir);
const ruta = rel => path.join(dir(), rel);
const txt = s => String(s == null ? '' : s).replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
const limpio = s => String(s || '').replace(/[\\/:*?"<>|#%\r\n\t]/g, '').replace(/\s+/g, ' ').trim();
const e = c => c == null ? null : Math.round(Number(c)) / 100;
const cent = v => { if (v == null || v === '') return 0; const n = parseFloat(String(v).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const numero = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const dia = v => DIA.test(String(v || '')) ? String(v) : null;
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA') : String(d).slice(0, 10)) : null;
const normNum = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');

// ---------- Lectura con IA ----------
const SISTEMA = 'Lees albaranes de entrega de proveedores de un taller mecánico de España (recambios, neumáticos, aceite…). ' +
  'Devuelves SOLO un objeto JSON válido, sin texto antes ni después y sin ```. Si un dato no se ve, pon null; no inventes nada. ' +
  'Importes en euros como número con punto decimal. Fechas AAAA-MM-DD. El proveedor es quien EMITE el albarán (no el cliente, que es el taller: Talleres Reyman). ' +
  'Esquema: {"es_albaran": true|false, "proveedor": {"nombre": "...", "nif": "..."}, "numero": "número del albarán", "fecha": "AAAA-MM-DD", ' +
  '"pedido": "nº de pedido o null", "ot": "nº de OT, orden, «su referencia» o matrícula que el taller escribió en el pedido, o null", ' +
  '"base": número o null, "iva": número o null, "total": número o null, ' +
  '"lineas": [{"referencia": "...", "descripcion": "...", "unidades": n, "precio": n (precio unitario sin IVA), "dto": n (% de descuento), "importe": n}], ' +
  '"legibilidad": "buena|regular|mala", "notas": "lo que no se lea bien o no cuadre, en una frase"}. ' +
  'Si hay líneas de texto sin pieza (portes, comentarios), ponlas solo si tienen importe. Como mucho 80 líneas.';

let lectorPruebas = null;
export function _fijarLectorAlbaranPruebas(fn) { lectorPruebas = fn; }

async function leerConIA(tenant, docs) {
  if (lectorPruebas) return lectorPruebas(docs);
  const r = await llamarIA(tenant, 'albaran_proveedor', 'sonnet', SISTEMA, 'Lee este albarán de proveedor (' + docs.length + ' página' + (docs.length > 1 ? 's' : '') + ') y devuelve el JSON.', 4000, docs);
  if (!r.ok) return r;
  const t = String(r.texto || ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  try { return { ok: true, datos: JSON.parse(t.slice(a, b + 1)), coste: r.coste }; }
  catch (err) { return { ok: false, error: 'La IA no devolvió los datos en el formato esperado. Vuelve a leerlo o rellénalo a mano.', coste: r.coste }; }
}

const lineaDe = l => ({ referencia: txt(l.referencia).toUpperCase().slice(0, 40), descripcion: txt(l.descripcion).toUpperCase().slice(0, 160),
  unidades: numero(l.unidades), precio: numero(l.precio), dto: numero(l.dto), iva: l.iva == null || l.iva === '' ? 21 : numero(l.iva), importe: l.importe == null || l.importe === '' ? null : numero(l.importe) });

async function leerYGuardar(tenant, id, docs) {
  const t = tenant.id;
  const r = await leerConIA(tenant, docs).catch(err => ({ ok: false, error: err.message }));
  if (!r.ok) { await q('UPDATE albaranes_proveedor_foto SET lectura_error=$3, ia_coste=coalesce(ia_coste,0)+$4, modificado_en=now() WHERE tenant_id=$1 AND id=$2', [t, id, String(r.error || 'No se pudo leer').slice(0, 300), r.coste || 0]); return; }
  const d = r.datos || {};
  if (d.es_albaran === false) { await q('UPDATE albaranes_proveedor_foto SET lectura=$3, lectura_error=$4, ia_coste=coalesce(ia_coste,0)+$5, modificado_en=now() WHERE tenant_id=$1 AND id=$2', [t, id, d, 'No parece un albarán. Revisa el escaneado.', r.coste || 0]); return; }
  const p = d.proveedor || {};
  const nombre = txt(p.nombre).slice(0, 120), nif = normNif(p.nif).slice(0, 20);
  const prov = await buscarProveedor(t, nombre, nif);
  await q(`UPDATE albaranes_proveedor_foto SET lectura=$3, lectura_error='', ia_coste=coalesce(ia_coste,0)+$4, proveedor_id=$5, proveedor_nombre=$6, proveedor_nif=$7, ref_proveedor=$8, fecha=$9,
    ot_ref=$10, pedido=$11, base_cent=$12, iva_cent=$13, total_cent=$14, lineas=$15, modificado_en=now() WHERE tenant_id=$1 AND id=$2`,
    [t, id, d, r.coste || 0, prov.proveedor ? prov.proveedor.id : null, nombre, nif, txt(d.numero).slice(0, 60), dia(d.fecha), txt(d.ot).toUpperCase().slice(0, 40), txt(d.pedido).slice(0, 60),
      cent(d.base), cent(d.iva), cent(d.total), JSON.stringify((Array.isArray(d.lineas) ? d.lineas : []).slice(0, 80).map(lineaDe))]);
}

// ¿Ya está ese albarán? (de GemiCar, leído del correo o escaneado antes)
async function yaEsta(t, f) {
  if (!f.proveedor_id || !f.ref_proveedor) return null;
  const a = await one(`SELECT id, origen, numero FROM albaranes_proveedor WHERE tenant_id=$1 AND proveedor_id=$2 AND baja_en IS NULL
    AND ltrim(regexp_replace(upper(ref_proveedor), '[^A-Z0-9]', '', 'g'), '0') = $3 ORDER BY (origen='gemicar') DESC, id LIMIT 1`, [t, f.proveedor_id, normNum(f.ref_proveedor)]);
  return a ? { id: a.id, donde: a.origen === 'gemicar' ? 'gemicar' : 'app', numero: a.numero } : null;
}

const SEL = `SELECT f.*, p.nombre AS p_nombre, u.nombre AS u_nombre FROM albaranes_proveedor_foto f LEFT JOIN proveedores p ON p.id=f.proveedor_id LEFT JOIN users u ON u.id=f.creado_por`;
function salida(f) {
  return { id: f.id, estado: f.estado, escaneado: !!f.archivo, paginas: f.paginas, proveedorId: f.proveedor_id, proveedor: f.p_nombre || f.proveedor_nombre, proveedorNombre: f.proveedor_nombre, proveedorNif: f.proveedor_nif,
    ref: f.ref_proveedor, fecha: diaTxt(f.fecha), ot: f.ot_ref, pedido: f.pedido, base: e(f.base_cent), iva: e(f.iva_cent), total: e(f.total_cent), lineas: f.lineas || [], observaciones: f.observaciones,
    lecturaError: f.lectura_error, legibilidad: (f.lectura || {}).legibilidad || null, notasIA: (f.lectura || {}).notas || '', enOneDrive: !!f.copiado_en, albaranId: f.albaran_id,
    creadoPor: f.u_nombre || '', creado: f.creado_en, registrado: f.registrado_en, anuladoMotivo: f.anulado_motivo };
}
async function detalle(t, id) {
  const f = await one(SEL + ' WHERE f.tenant_id=$1 AND f.id=$2', [t, id]);
  if (!f) return null;
  const prov = f.proveedor_id ? null : await buscarProveedor(t, f.proveedor_nombre, f.proveedor_nif);
  return { ok: true, albaran: salida(f), candidatos: prov ? prov.candidatos : [], yaEsta: f.estado === 'revisar' ? await yaEsta(t, f) : null };
}

// ---------- OneDrive (rama de la biblioteca del flujo «documentos a OneDrive») ----------
export async function pendientesOneDriveAlb(t) {
  const rs = await all(`SELECT f.*, p.nombre AS p_nombre FROM albaranes_proveedor_foto f LEFT JOIN proveedores p ON p.id=f.proveedor_id
    WHERE f.tenant_id=$1 AND f.estado='registrado' AND f.archivo <> '' AND f.copiado_en IS NULL ORDER BY f.id LIMIT 50`, [t]);
  return rs.map(f => {
    const prov = limpio(f.p_nombre || f.proveedor_nombre || 'SIN PROVEEDOR').slice(0, 60);
    const anio = (diaTxt(f.fecha) || diaTxt(f.creado_en) || '').slice(0, 4);
    return { id: 'ap' + f.id, ruta: CARPETA_AP + '/' + anio + '/' + prov + '/' + (diaTxt(f.fecha) || '') + ' ALB ' + limpio(f.ref_proveedor || 'sin numero').slice(0, 40) + ' (ap' + f.id + ')' + path.extname(f.archivo) };
  });
}
export async function archivoOneDriveAlb(t, id, reply) {
  const f = await one('SELECT * FROM albaranes_proveedor_foto WHERE tenant_id=$1 AND id=$2', [t, id]);
  const buf = f && f.archivo ? await fsp.readFile(ruta(f.archivo)).catch(() => null) : null;
  if (!buf) return reply.code(404).send({ ok: false, error: 'Archivo no disponible' });
  return reply.header('Content-Type', f.mime).send(buf);
}
export async function copiadoOneDriveAlb(t, id, rutaOD, reply) {
  if (!rutaOD.startsWith(CARPETA_AP + '/')) return reply.code(400).send({ ok: false, error: 'Ruta no válida' });
  const f = await one('UPDATE albaranes_proveedor_foto SET copiado_en=now(), ruta_onedrive=$1 WHERE tenant_id=$2 AND id=$3 RETURNING archivo', [rutaOD, t, id]);
  if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
  await fsp.rm(ruta(f.archivo), { force: true }).catch(() => {});   // ya está en OneDrive: no se queda en el VPS
  return { ok: true };
}

export function registrarAlbaranesFoto(app) {
  const ver = { preHandler: requiere('compras.ver') };
  const gest = { preHandler: requiere('compras.gestionar') };

  app.get('/api/compras/albaranes-foto', ver, async req => {
    const rs = await all(SEL + ` WHERE f.tenant_id=$1 AND (f.estado <> 'anulado' OR f.creado_en > now() - interval '30 days') ORDER BY (f.estado='revisar') DESC, f.creado_en DESC LIMIT 100`, [req.tenant.id]);
    return { ok: true, albaranes: rs.map(salida), puede: { gestionar: tiene(req.user.permisos, 'compras.gestionar') } };
  });
  app.get('/api/compras/albaranes-foto/:id(^\\d+$)', ver, async (req, reply) => (await detalle(req.tenant.id, Number(req.params.id))) || reply.code(404).send({ ok: false, error: 'No existe ese albarán' }));
  app.get('/api/compras/albaranes-foto/:id(^\\d+$)/archivo', ver, async (req, reply) => {
    const f = await one('SELECT * FROM albaranes_proveedor_foto WHERE tenant_id=$1 AND id=$2', [req.tenant.id, Number(req.params.id)]);
    if (!f || !f.archivo) return reply.code(404).send({ ok: false, error: 'Este albarán no tiene escaneado' });
    const buf = await leerArchivo(req.tenant, f);
    if (!buf) return reply.code(404).send({ ok: false, error: 'El archivo no está disponible ahora mismo' });
    return reply.header('Content-Type', f.mime).header('Content-Disposition', 'inline; filename="albaran-' + limpio(f.ref_proveedor || f.id).replace(/\s/g, '_') + '.pdf"').send(buf);
  });

  // Escaneado (JSON { paginas: [dataURL JPEG] }), PDF ({ base64, tipo }) o a mano ({ manual: true })
  app.post('/api/compras/albaranes-foto', { preHandler: requiere('compras.gestionar'), bodyLimit: Math.ceil(MAX * 1.4) + 100000 }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    let g = null;
    if (!b.manual) {
      try { g = await guardarEscaneado(t, b, 'albaranes_prov'); } catch (err) { if (err.statusCode) return reply.code(err.statusCode).send({ ok: false, error: err.message }); throw err; }
      if (!g) return reply.code(400).send({ ok: false, error: 'Falta el escaneado del albarán' });
    }
    const f = await one(`INSERT INTO albaranes_proveedor_foto(tenant_id, archivo, bytes, paginas, creado_por) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [t, g ? g.rel : '', g ? g.buf.length : 0, g ? g.paginas : 0, req.user.id]);
    if (g) await leerYGuardar(req.tenant, f.id, g.docs);
    await auditar(t, req.user.id, 'albaran_foto_alta', { id: f.id, escaneado: !!g, paginas: g ? g.paginas : 0 });
    return detalle(t, f.id);
  });
  app.post('/api/compras/albaranes-foto/:id(^\\d+$)/leer', gest, async (req, reply) => {
    const f = await one("SELECT * FROM albaranes_proveedor_foto WHERE tenant_id=$1 AND id=$2 AND estado='revisar'", [req.tenant.id, Number(req.params.id)]);
    if (!f || !f.archivo) return reply.code(404).send({ ok: false, error: 'Ese albarán ya no está por revisar o no tiene escaneado' });
    const buf = await leerArchivo(req.tenant, f);
    if (!buf) return reply.code(404).send({ ok: false, error: 'El archivo no está disponible' });
    await leerYGuardar(req.tenant, f.id, [{ tipo: 'pdf', mime: 'application/pdf', titulo: 'Albarán', datos: buf.toString('base64') }]);
    return detalle(req.tenant.id, f.id);
  });

  // Guardar lo revisado y, con registrar: true, darlo de alta como albarán de proveedor
  app.put('/api/compras/albaranes-foto/:id(^\\d+$)', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {}, id = Number(req.params.id);
    const f0 = await one('SELECT * FROM albaranes_proveedor_foto WHERE tenant_id=$1 AND id=$2', [t, id]);
    if (!f0) return reply.code(404).send({ ok: false, error: 'No existe ese albarán' });
    if (f0.estado !== 'revisar') return reply.code(409).send({ ok: false, error: f0.estado === 'anulado' ? 'Está anulado' : 'Ya está registrado' });
    const provId = /^\d+$/.test(String(b.proveedorId || '')) ? Number(b.proveedorId) : null;
    if (provId && !(await one('SELECT 1 FROM proveedores WHERE tenant_id=$1 AND id=$2', [t, provId]))) return reply.code(400).send({ ok: false, error: 'Proveedor no válido' });
    const lineas = (Array.isArray(b.lineas) ? b.lineas : []).slice(0, 120).map(lineaDe).filter(l => l.referencia || l.descripcion);
    const v = { proveedor_id: provId, proveedor_nombre: txt(b.proveedorNombre).slice(0, 120), proveedor_nif: normNif(b.proveedorNif).slice(0, 20), ref_proveedor: txt(b.ref).slice(0, 60),
      fecha: dia(b.fecha), ot_ref: txt(b.ot).toUpperCase().slice(0, 40), pedido: txt(b.pedido).slice(0, 60), base_cent: cent(b.base), iva_cent: cent(b.iva), total_cent: cent(b.total),
      observaciones: String(b.observaciones || '').slice(0, 1000) };
    await q(`UPDATE albaranes_proveedor_foto SET proveedor_id=$3, proveedor_nombre=$4, proveedor_nif=$5, ref_proveedor=$6, fecha=$7, ot_ref=$8, pedido=$9, base_cent=$10, iva_cent=$11, total_cent=$12,
      lineas=$13, observaciones=$14, modificado_en=now() WHERE tenant_id=$1 AND id=$2`,
      [t, id, v.proveedor_id, v.proveedor_nombre, v.proveedor_nif, v.ref_proveedor, v.fecha, v.ot_ref, v.pedido, v.base_cent, v.iva_cent, v.total_cent, JSON.stringify(lineas), v.observaciones]);
    if (!b.registrar) return detalle(t, id);
    if (!v.proveedor_id) return reply.code(400).send({ ok: false, error: 'Elige el proveedor de las fichas (búscalo por el nombre)' });
    if (!v.ref_proveedor) return reply.code(400).send({ ok: false, error: 'Falta el número del albarán' });
    if (!v.fecha) return reply.code(400).send({ ok: false, error: 'Falta la fecha del albarán' });
    if (!lineas.length) return reply.code(400).send({ ok: false, error: 'Añade al menos una línea' });
    // base: la escrita o la suma de las líneas
    const imp = l => l.importe != null ? l.importe : Math.round(l.unidades * l.precio * (1 - l.dto / 100) * 100) / 100;
    const base = v.base_cent ? v.base_cent / 100 : Math.round(lineas.reduce((s, l) => s + imp(l), 0) * 100) / 100;
    let r;
    try {
      r = await recibirAlbaranLector(t, { numero: v.ref_proveedor, fecha: v.fecha, proveedor: { id: v.proveedor_id }, ot: v.ot_ref, pedido: v.pedido, observaciones: v.observaciones, fuente: 'foto',
        base, iva: v.iva_cent / 100, total: v.total_cent ? v.total_cent / 100 : 0, lineas: lineas.map(l => ({ referencia: l.referencia, descripcion: l.descripcion, unidades: l.unidades, precio: l.precio, dto: l.dto, iva: l.iva, importe: imp(l) })) });
    } catch (err) { if (err.code && Number(err.code) < 500) return reply.code(Number(err.code)).send({ ok: false, error: err.message }); throw err; }
    await q(`UPDATE albaranes_proveedor SET datos_extra = coalesce(datos_extra,'{}'::jsonb) || jsonb_build_object('foto', $2::int) WHERE id=$1`, [r.albaran, id]);
    await q(`UPDATE albaranes_proveedor_foto SET estado='registrado', registrado_por=$3, registrado_en=now(), albaran_id=$4, modificado_en=now() WHERE tenant_id=$1 AND id=$2`, [t, id, req.user.id, r.albaran]);
    await auditar(t, req.user.id, 'albaran_foto_registrado', { id, albaran: r.albaran, nuevo: r.nuevo, proveedor: r.proveedor, ref: v.ref_proveedor, ot: r.ot });
    const d = await detalle(t, id);
    d.msg = r.nuevo ? '✅ Albarán dado de alta' + (r.ot ? ' con la OT ' + r.ot : v.ot_ref ? ' (no encuentro la OT ' + v.ot_ref + ': ponla en Compras)' : '') : '✅ Ya estaba' + (r.enGemicar ? ' en GemiCar' : '') + ': se le ha unido el escaneado' + (r.ot ? ' y la OT ' + r.ot : '');
    return d;
  });
  app.post('/api/compras/albaranes-foto/:id(^\\d+$)/anular', gest, async (req, reply) => {
    const motivo = String((req.body || {}).motivo || '').trim().slice(0, 300);
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Escribe el motivo' });
    const r = await one("UPDATE albaranes_proveedor_foto SET estado='anulado', anulado_en=now(), anulado_motivo=$3, modificado_en=now() WHERE tenant_id=$1 AND id=$2 AND estado='revisar' RETURNING archivo", [req.tenant.id, Number(req.params.id), motivo]);
    if (!r) return reply.code(404).send({ ok: false, error: 'Solo se anula lo que está por revisar' });
    if (r.archivo) await fsp.rm(ruta(r.archivo), { force: true }).catch(() => {});   // anulado: el escaneado no se guarda
    await auditar(req.tenant.id, req.user.id, 'albaran_foto_anulado', { id: Number(req.params.id), motivo });
    return { ok: true };
  });
}
