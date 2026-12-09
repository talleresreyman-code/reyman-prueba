// Expediente de la OT (24/11/2026, aceptación reforzada · punto 6): todo lo de la OT en un sitio, localizable ante una reclamación.
//  · Documentos del archivo con todas sus versiones y huella (OR, presupuestos, ampliaciones, justificantes, entrega, albarán, factura)
//  · Respuestas del cliente: presupuestos y ampliaciones enviados, aceptados o no, con medio, fecha, IP, versión aceptada y justificante
//  · Fotos y vídeos por momento (recepción, diagnóstico, final)
//  · Piezas montadas: albarán y factura del proveedor de cada una
// GET /api/taller/:ot/expediente (JSON) y /api/taller/:ot/expediente/pdf (índice en PDF con las huellas; no se archiva: cambia con la OT)
import { all, one } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from './routes.js';
import { config } from '../../config.js';

const dia = d => d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const TIPO_DOC = { or: 'Orden de reparación', pre: 'Presupuesto', ampl: 'Ampliación', acep: 'Justificante de aceptación', entrega: 'Hoja de entrega', alb: 'Albarán', fact: 'Factura', just: 'Justificante de factura' };
const ESTADO = { pendiente: 'Pendiente de respuesta', aceptado: 'Aceptado', parcial: 'Aceptado en parte', rechazado: 'No aceptado', sustituido: 'Sustituido por una versión nueva' };
const MEDIO = { enlace: 'Enlace (web)', taller: 'En el taller, con firma', oficina: 'Comunicado a oficina' };

// La OT puede estar en «ots» por su idOT de GemiCar o por serie y número (así la enlazan el aviso del albarán y Compras)
async function idsOT(t, ref, num, ot) {
  const pn = /^\d+-([A-Z]+)-(\d+)$/i.exec(String(num || ''));
  const ids = (await all(`SELECT id FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND $2 <> '' AND origen_id=$2) OR ($3::text IS NOT NULL AND serie=$3 AND numero=$4::int))`,
    [t, String(ref), pn ? pn[1].toUpperCase() : null, pn ? pn[2] : null]).catch(() => [])).map(x => Number(x.id));
  if (Number(ref) >= 900000000 && !ids.includes(Number(ref) - 900000000)) ids.push(Number(ref) - 900000000);
  if (ot && !ids.includes(Number(ot.id))) ids.push(Number(ot.id));
  return ids;
}

// Piezas de proveedor puestas en la OT desde la app (aviso del albarán, Compras, foto del albarán), para la pestaña Recambios
export async function recambiosApp(t, ref, num, otId = null) {
  const corto = String(num || '').replace(/^1-A-/, '');
  const ids = await idsOT(t, ref, num, otId ? { id: otId } : null);
  return all(`SELECT l.referencia, l.descripcion, l.unidades, l.precio, l.dto_pct, a.id AS albaran_id, a.numero, a.ref_proveedor, to_char(a.fecha,'YYYY-MM-DD') AS fecha, p.nombre AS proveedor
    FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id AND a.baja_en IS NULL LEFT JOIN proveedores p ON p.id=a.proveedor_id
    WHERE l.tenant_id=$1 AND (l.ot_id = ANY($2::int[]) OR (l.ot_id IS NULL AND l.ot_ref <> '' AND l.ot_ref = ANY($3::text[]))) AND l.baja_en IS NULL AND NOT l.comentario
    ORDER BY a.fecha DESC, l.id`, [t, ids, [String(ref), num, corto].filter(Boolean)]).catch(e => { console.error('recambios app', e.message); return []; });
}

export async function expediente(tenant, ref) {
  const t = tenant.id; ref = String(ref);
  const ot = Number(ref) >= 900000000 ? await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [t, Number(ref) - 900000000])
    : await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, ref]);
  const fila = ((((await dataset(t, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === ref) || {};
  const num = String(fila.NumOT || (ot ? (ot.serie && ot.serie !== 'APP' ? '1-' + ot.serie + '-' : '') + ot.numero : ''));
  const corto = num.replace(/^1-A-/, '');
  const docs = await all(`SELECT d.id, d.tipo, d.numero, d.version, d.sha256, d.creado_en, d.firmado, d.borrado_en,
      (SELECT max(r.ts) FROM documentos_registro r WHERE r.documento_id=d.id AND r.evento='enviado') AS enviado
    FROM documentos d WHERE d.tenant_id=$1 AND (d.ot_ref=$2 OR ($3 <> '' AND (d.ot_num=$3 OR d.ot_num=$4))) ORDER BY d.creado_en, d.id`, [t, ref, num, corto]).catch(() => []);
  const ac = await all(`SELECT a.*, to_char(a.caduca,'YYYY-MM-DD') AS caduca_txt, u.nombre AS quien FROM presupuesto_aceptaciones a LEFT JOIN users u ON u.id=a.creado_por
    WHERE a.tenant_id=$1 AND a.ot_id=$2 ORDER BY a.creado_en, a.id`, [t, ref]).catch(() => []);
  const medios = await all(`SELECT id, tipo, momento, nota, token, miniatura, created_at FROM ot_medios WHERE tenant_id=$1 AND ot_id=$2 AND borrado_en IS NULL AND estado='listo' ORDER BY created_at`, [t, ref]).catch(() => []);
  const otIds = await idsOT(t, ref, num, ot);
  const piezas = await all(`SELECT l.referencia, l.descripcion, l.unidades, l.importe_cent, a.id AS albaran_id, a.ref_proveedor AS albaran, to_char(a.fecha,'YYYY-MM-DD') AS fecha, p.nombre AS proveedor,
      f.id AS factura_id, f.ref_proveedor AS factura, (a.datos_extra->>'foto')::int AS escaneado,
      (SELECT ff.id FROM facturas_proveedor_foto ff WHERE ff.tenant_id=a.tenant_id AND ff.estado='registrada' AND a.id = ANY(ff.albaranes) LIMIT 1) AS factura_foto
    FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id AND a.baja_en IS NULL LEFT JOIN proveedores p ON p.id=a.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=a.factura_id
    WHERE l.tenant_id=$1 AND (l.ot_id = ANY($2::int[]) OR (l.ot_id IS NULL AND l.ot_ref <> '' AND l.ot_ref = ANY($3::text[]))) AND l.baja_en IS NULL AND NOT l.comentario ORDER BY a.fecha, l.id`,
    [t, otIds, [ref, num, corto].filter(Boolean)]).catch(e => { console.error('expediente piezas', e.message); return []; });
  return {
    ok: true, diag: { ref, num, otIds }, ot: { ref, num, matricula: fila.Matricula || '', vehiculo: [fila.Marca, fila.Modelo].filter(Boolean).join(' '), cliente: fila.NombreCliente || '' },
    documentos: docs.map(d => ({ id: Number(d.id), tipo: d.tipo, nombre: TIPO_DOC[d.tipo] || d.tipo, numero: d.numero, version: d.version, sha256: d.sha256, creado: d.creado_en, firmado: d.firmado, enviado: d.enviado, borrado: !!d.borrado_en, url: '/api/archivo/' + d.id + '/pdf' })),
    respuestas: ac.map(a => ({ id: Number(a.id), tipo: a.tipo, presupuesto: a.presupuesto, estado: a.estado, estadoTxt: ESTADO[a.estado] || a.estado, medio: MEDIO[a.medio] || a.medio, creado: a.creado_en, enviado: a.enviado_en, visto: a.visto_en,
      respondido: a.respondido_en, nombre: a.nombre, telefono: a.telefono, ip: a.ip, aceptaCondiciones: a.acepta_condiciones, documentos: a.documentos || [], justificante: a.justificante_id ? '/api/archivo/' + a.justificante_id + '/pdf' : null,
      justificanteEnviado: a.justificante_enviado, caduca: a.caduca_txt, quien: a.quien || '', enlace: config.urlPublica + '/pa/' + a.token })),
    medios: medios.map(m => ({ id: Number(m.id), tipo: m.tipo, momento: m.momento || '', nota: m.nota, cuando: m.created_at, mini: m.miniatura ? '/api/medios/' + m.id + '/mini' : null, enlace: config.urlPublica + '/m/' + m.token })),
    piezas: piezas.map(x => ({ referencia: x.referencia, descripcion: x.descripcion, unidades: Number(x.unidades), importe: Number(x.importe_cent) / 100, proveedor: x.proveedor || '', albaran: x.albaran, albaranId: x.albaran_id, fecha: x.fecha,
      factura: x.factura || '', facturaId: x.factura_id, facturaFoto: x.factura_foto ? '/api/compras/facturas-foto/' + x.factura_foto + '/archivo' : null, escaneado: x.escaneado ? '/api/compras/albaranes-foto/' + x.escaneado + '/archivo' : null }))
  };
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function indicePdf(tenant, e) {
  const { contexto, cabecera, pagina, piePagina, MARGENES } = await import('../archivo/molde.js');
  const { htmlAPdf } = await import('./mantenimiento.js');
  const ctx = await contexto(tenant);
  const tabla = (cab, filas) => `<table style="width:100%;border-collapse:collapse;font-size:9.5px;margin-top:4px"><thead><tr>${cab.map(c => `<th style="text-align:left;border-bottom:1px solid #ccc;padding:3px 4px">${c}</th>`).join('')}</tr></thead><tbody>` +
    (filas.length ? filas.map(f => `<tr>${f.map(c => `<td style="padding:3px 4px;border-bottom:1px solid #eee;vertical-align:top;word-break:break-word">${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cab.length}" style="padding:4px;color:#777">Nada</td></tr>`) + '</tbody></table>';
  const sec = (t, h) => `<section class="bloque" style="margin-top:10px"><div class="et">${t}</div>${h}</section>`;
  const cuerpo = cabecera(ctx, { tipo: 'Expediente de la OT', numero: e.ot.num, kv: [['Fecha', dia(new Date())], ['Matrícula', e.ot.matricula], ['Vehículo', e.ot.vehiculo], ['Cliente', e.ot.cliente]] }) +
    sec('Documentos (archivo, todas las versiones)', tabla(['Documento', 'Nº', 'Versión', 'Fecha', 'Enviado', 'Huella SHA-256'], e.documentos.map(d => [esc(d.nombre) + (d.firmado ? ' · firmado' : ''), esc(d.numero), d.version, esc(dia(d.creado)), esc(dia(d.enviado)), `<span style="font-family:monospace;font-size:8px">${esc(d.sha256)}</span>`]))) +
    sec('Respuestas del cliente (presupuestos y ampliaciones)', tabla(['Qué', 'Estado', 'Medio', 'Respondido', 'Quién / teléfono / IP', 'Versión aceptada'], e.respuestas.map(a => [esc((a.tipo === 'ampliacion' ? 'Ampliación ' : 'Presupuesto ') + a.presupuesto), esc(a.estadoTxt) + (a.aceptaCondiciones ? '<br>☑ condiciones' : ''), esc(a.medio),
      esc(dia(a.respondido)), esc([a.nombre, a.telefono ? '+' + a.telefono : '', a.ip].filter(Boolean).join(' · ')), a.documentos.map(d => esc((d.numero || '') + ' v' + (d.version || 1)) + `<br><span style="font-family:monospace;font-size:8px">${esc(d.sha256 || '')}</span>`).join('<br>')]))) +
    sec('Fotos y vídeos', tabla(['Momento', 'Tipo', 'Fecha', 'Nota', 'Enlace'], e.medios.map(m => [esc({ recepcion: 'Recepción', diagnostico: 'Diagnóstico', final: 'Final' }[m.momento] || '—'), m.tipo === 'video' ? 'Vídeo' : 'Foto', esc(dia(m.cuando)), esc(m.nota || ''), `<span style="font-size:8px">${esc(m.enlace)}</span>`]))) +
    sec('Piezas montadas y su procedencia', tabla(['Referencia', 'Descripción', 'Uds.', 'Proveedor', 'Albarán', 'Factura del proveedor'], e.piezas.map(p => [esc(p.referencia), esc(p.descripcion), p.unidades, esc(p.proveedor), esc(p.albaran + ' · ' + (p.fecha || '')), esc(p.factura || (p.facturaFoto ? 'escaneada en la app' : 'pendiente'))])));
  return htmlAPdf(pagina(ctx, 'Expediente OT ' + e.ot.num, cuerpo), { footer: piePagina(ctx, 'Expediente OT ' + e.ot.num), margen: MARGENES });
}

export function registrarExpediente(app) {
  const puede = p => tiene(p, 'taller.docs_enviar') || tiene(p, 'archivo.ver');
  app.get('/api/taller/:ot/expediente', { preHandler: requiere() }, async (req, reply) => {
    if (!puede(req.user.permisos)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    return expediente(req.tenant, req.params.ot);
  });
  app.get('/api/taller/:ot/expediente/pdf', { preHandler: requiere() }, async (req, reply) => {
    if (!puede(req.user.permisos)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const e = await expediente(req.tenant, req.params.ot);
    const pdf = await indicePdf(req.tenant, e);
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="Expediente OT ' + String(e.ot.num).replace(/[^\w-]/g, '_') + '.pdf"').send(pdf);
  });
}
