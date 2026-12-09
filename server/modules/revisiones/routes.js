// Revisiones de vehículos: inspección visual para clientes flota y compraventas (primero Trend Cars).
// Es una app aparte (/revisiones/, instalable con su propio icono) que comparte con la App Reyman los usuarios, la sesión,
// las OT de GemiCar, los avisos y el disco de fotos. En la App Reyman sale como pestaña «Revisiones» que la abre.
//  - Lista de puntos completa o básica (lista.js), con semáforo (correcto · vigilar · reparar · no aplica), medidas y fotos por punto.
//  - Cronómetro del tiempo real de cada inspección (para saber lo que cuesta de verdad).
//  - Informe PDF (pdf.js) que oficina envía por correo (Gmail del taller vía n8n) o por WhatsApp (enlace), y portal web del cliente (/r/<token>).
//  - Plazo de entrega (48 h por defecto): aviso urgente cuando quedan 12 h y el informe no se ha enviado.
import { empresa } from '../../empresa.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { enviarCorreo } from '../../n8n.js';
import { config } from '../../config.js';
import { dataset } from '../taller/routes.js';
import { guardarFlujo, servirArchivo, miniFoto, asegurarLocal, imagenParaPdf } from '../medios/routes.js';
import { SECCIONES, VERSION, ESTADOS, VEREDICTOS, PRIORIDADES, PUNTOS, listaDe, recuento, veredictoPropuesto, recomendacionesDe, estadoDibujo } from './lista.js';
import { pdfInspeccion } from './pdf.js';

export const modulo = { id: 'revisiones', titulo: 'Revisiones', corto: 'Revis.', icono: 'search', orden: 27, menu: true, permisos: ['revisiones.hacer', 'revisiones.gestionar'] };

const SIT_INFORME = '27';             // 081 TREND CARS / INFORME en GemiCar
const MAX_FOTO = 25 * 1024 * 1024;
const MAX_FOTOS = 80;
const MIME_FOTO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heic' };
const PLAZO = 48, AVISO_ANTES = 12;
// Fotos en OneDrive (dentro de 01_TALLERES REYMAN): DOCUMENTOS BBDD GEMICAR/BBDD VEHICULOS/<CLIENTE>/<matrícula o 6 últimos del bastidor>/
const CARPETA_ONEDRIVE = 'DOCUMENTOS BBDD GEMICAR/BBDD VEHICULOS/';
const txt = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const limpiaMat = s => String(s || '').replace(/[\s-]/g, '').toUpperCase();
const token = () => crypto.randomBytes(24).toString('base64url');
const dir = () => path.resolve(config.mediosDir);
const ruta = rel => path.join(dir(), rel);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const gestiona = req => tiene(req.user.permisos, 'revisiones.gestionar');
const plazoDe = c => Number(((c && c.config) || {}).plazoHoras) || PLAZO;
const identDe = i => i.matricula || (i.bastidor ? 'VIN …' + i.bastidor.slice(-6) : 'sin matrícula');
const vehDe = i => [i.marca, i.modelo].filter(Boolean).join(' ') || 'vehículo';

// ---------- Datos de GemiCar ----------
async function otsAbiertas(tenantId) {
  const d = await dataset(tenantId, 'ots_abiertas');
  return ((d && d.filas) || []).filter(o => o.Estado === '0');
}
// Datos de la ficha del vehículo de GemiCar (ots_vehiculos), por matrícula
async function fichaVehiculo(tenantId, mat) {
  const m = limpiaMat(mat); if (!m) return {};
  const d = await dataset(tenantId, 'ots_vehiculos');
  const f = ((d && d.filas) || []).find(x => limpiaMat(x.Matricula || x.MATRICULA) === m);
  if (!f) return {};
  const campo = re => { for (const [k, v] of Object.entries(f)) { const s = String(v == null ? '' : v).trim(); if (re.test(k) && s && s !== '0' && !/^1900-01-01/.test(s)) return s; } return ''; };
  const km = parseInt(campo(/kilometr|^km$/i).replace(/\D/g, ''), 10);
  return { bastidor: campo(/bastidor|vin$/i).toUpperCase(), combustible: campo(/combustible/i), color: campo(/^color$|desccolor/i),
    anio: (campo(/primeramatric|fechamatric/i).match(/\d{4}/) || [''])[0], motor: campo(/nummotor|^motor$|codigomotor|codmotor/i), km: Number.isFinite(km) && km > 0 ? km : null };
}
const vistaOT = o => ({ id: String(o.idOT), num: o.NumOT || '', mat: o.Matricula || '', marca: o.Marca || '', modelo: o.Modelo || '', entrada: o.FechaEntrada || '', averia: o.Averia || '', sit: String(o.idSituacion), cliente: o.CodigoCliente || '' });

// ---------- Vistas ----------
function vista(i, extra = {}) {
  const rc = recuento(i.tipo, i.items);
  const enMarcha = i.crono_desde ? Math.floor((Date.now() - new Date(i.crono_desde)) / 60000) : 0;
  return Object.assign({
    id: Number(i.id), cliente: i.cliente_id, clienteNombre: i.cliente_nombre || '', tipo: i.tipo, estado: i.estado,
    matricula: i.matricula, bastidor: i.bastidor, marca: i.marca, modelo: i.modelo, motor: i.motor, combustible: i.combustible, anio: i.anio, color: i.color, km: i.km,
    ot: i.ot_id, otNum: i.ot_num, veredicto: i.veredicto, resumen: i.resumen, recomendaciones: i.recomendaciones || [],
    tiempo: i.tiempo_min + enMarcha, cronoDesde: i.crono_desde, inspector: i.inspector_nombre || '', inspectorId: i.inspector_id,
    creada: i.created_at, terminada: i.terminada_en, enviada: i.enviada_en, canal: i.canal, enviadaPor: i.enviador || '',
    recuento: rc, fotos: Number(i.n_fotos || 0),
    plazo: i.estado === 'enviada' ? null : { horas: Number(i.plazo_horas || PLAZO), quedan: Math.round((new Date(i.created_at).getTime() + Number(i.plazo_horas || PLAZO) * 36e5 - Date.now()) / 36e5) }
  }, extra);
}
const SELECT = `SELECT i.*, c.nombre AS cliente_nombre, COALESCE((c.config->>'plazoHoras')::int, ${PLAZO}) AS plazo_horas, u.nombre AS inspector_nombre, e.nombre AS enviador,
  (SELECT count(*) FROM rev_fotos f WHERE f.inspeccion_id=i.id AND f.borrado_en IS NULL) AS n_fotos
  FROM rev_inspecciones i LEFT JOIN rev_clientes c ON c.id=i.cliente_id LEFT JOIN users u ON u.id=i.inspector_id LEFT JOIN users e ON e.id=i.enviada_por`;
const vistaFoto = f => ({ id: Number(f.id), item: f.item, nota: f.nota, informe: f.en_informe, quien: f.quien || '', cuando: f.created_at, subidoPor: f.subido_por,
  url: '/api/revisiones/fotos/' + f.id + '/archivo', mini: '/api/revisiones/fotos/' + f.id + '/mini' });
const vistaCliente = (c, completo) => completo
  ? { id: c.id, nombre: c.nombre, codigo: c.codigo, emails: c.emails, movil: c.movil, activo: c.activo, config: c.config || {}, enlace: config.urlPublica + '/r/' + c.token }
  : { id: c.id, nombre: c.nombre, codigo: c.codigo, activo: c.activo, tipoPorDefecto: (c.config || {}).tipoPorDefecto || 'completa' };

async function cargar(req, reply) {
  const i = await one(SELECT + ' WHERE i.id=$1 AND i.tenant_id=$2 AND i.borrado_en IS NULL', [req.params.id, req.tenant.id]).catch(() => null);
  if (!i) { reply.code(404).send({ ok: false, error: 'Esa inspección no existe' }); return null; }
  return i;
}
// Un mecánico solo cambia una inspección mientras no está enviada; oficina siempre
function editable(req, reply, i) {
  if (i.estado === 'enviada' && !gestiona(req)) { reply.code(403).send({ ok: false, error: 'Ya está enviada al cliente. Pide a oficina que la reabra.' }); return false; }
  return true;
}
async function fotosDe(id) {
  return all('SELECT f.*, u.nombre AS quien FROM rev_fotos f LEFT JOIN users u ON u.id=f.subido_por WHERE f.inspeccion_id=$1 AND f.borrado_en IS NULL ORDER BY f.id', [id]);
}
async function notaOT(tenantId, i, userId, texto) {
  if (!i.ot_id) return;
  await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [tenantId, i.ot_id, i.ot_num || '', i.matricula || '', userId, texto]).catch(() => {});
}
// unaVez: si alguien ya marcó «Hecho» un aviso con esta ref, no se vuelve a crear (el de plazo, que se revisa cada 30 min)
async function aviso(tenantId, { ref, prioridad = 'normal', titulo, detalle = '', matricula = '', unaVez = false }) {
  const ya = await one(`SELECT id, estado FROM avisos WHERE tenant_id=$1 AND ref=$2 ORDER BY (estado='pendiente') DESC, id DESC LIMIT 1`, [tenantId, ref]);
  if (ya && ya.estado === 'pendiente') { await q('UPDATE avisos SET titulo=$1, detalle=$2, prioridad=$3, updated_at=now() WHERE id=$4', [titulo, detalle, prioridad, ya.id]); return false; }
  if (ya && unaVez && ya.estado === 'hecho') return false;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'informes',$2,$3,$4,$5,'Revisiones',$6,'[]','pendiente')`,
    [tenantId, prioridad, titulo, detalle, String(matricula || '').slice(0, 20), ref]);
  return true;
}
const resolverAvisos = (tenantId, id, quien) => q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE tenant_id=$2 AND ref = ANY($3) AND estado='pendiente'`,
  [quien, tenantId, ['rev:' + id, 'rev48:' + id]]);

// PDF con las fotos marcadas para el informe (máx. 24, ordenadas como la lista de puntos)
async function generarPdf(tenant, i) {
  const cliente = i.cliente_id ? await one('SELECT * FROM rev_clientes WHERE id=$1', [i.cliente_id]) : null;
  const orden = new Map(listaDe(i.tipo).flatMap(s => s.items).map((x, k) => [x.id, k]));
  const fs = (await fotosDe(i.id)).filter(f => f.en_informe).sort((a, b) => (orden.has(a.item) ? orden.get(a.item) : 999) - (orden.has(b.item) ? orden.get(b.item) : 999) || a.id - b.id).slice(0, 24);
  const fotos = [];
  for (const f of fs) {
    const r = await imagenParaPdf(tenant, Object.assign({}, f, { id: 'rev:' + f.id, tipo: 'foto' })).catch(() => null);
    const p = PUNTOS.get(f.item);
    fotos.push({ ruta: r, nota: f.nota, punto: p ? p.t : '', e: p ? ((i.items || {})[f.item] || {}).e : '' });
  }
  return pdfInspeccion(tenant, i, { cliente, inspector: i.inspector_nombre, fotos });
}
// El PDF que se envía se guarda en el disco: el enlace del cliente (/ri/) lo sirve tal cual,
// sin volver a traer las fotos de OneDrive cada vez que alguien lo abre
const rutaPdf = i => ruta(path.join('revisiones', 'pdf', String(i.tenant_id), i.id + '.pdf'));
async function guardarPdf(i, pdf) { const f = rutaPdf(i); await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, pdf); }
const nombrePdf = i => ('INSPECCION ' + (i.matricula || i.bastidor || i.id) + ' ' + new Date(i.terminada_en || i.created_at).toISOString().slice(0, 10)).replace(/[^\w .-]/g, '') + '.pdf';

// ---------- Plazo de entrega: aviso cuando quedan 12 h y el informe no ha salido ----------
// OT cerrada: la de la inspección ya no está abierta; sin OT asociada, la matrícula no tiene ninguna abierta y se cerró una después de crear la inspección
async function otCerrada(i, abiertas) {
  if (!abiertas.length) return false; // sin datos de GemiCar no se decide nada
  if (i.ot_id) return !abiertas.some(o => String(o.idOT) === String(i.ot_id));
  const m = limpiaMat(i.matricula);
  if (!m || abiertas.some(o => limpiaMat(o.Matricula) === m)) return false;
  const c = await one(`SELECT 1 FROM ot_situaciones_log WHERE tenant_id=$1 AND sit_nueva IS NULL AND upper(replace(replace(matricula,' ',''),'-',''))=$2 AND created_at > $3 LIMIT 1`, [i.tenant_id, m, i.created_at]);
  return !!c;
}
export async function revisarPlazos() {
  const rows = await all(`SELECT i.*, COALESCE((c.config->>'plazoHoras')::int, ${PLAZO}) AS plazo_horas, c.nombre AS cliente_nombre FROM rev_inspecciones i LEFT JOIN rev_clientes c ON c.id=i.cliente_id
    WHERE i.borrado_en IS NULL AND i.estado <> 'enviada' AND i.created_at < now() - make_interval(hours => GREATEST(COALESCE((c.config->>'plazoHoras')::int, ${PLAZO}) - ${AVISO_ANTES}, 1))`);
  let n = 0;
  const abiertasDe = new Map();
  for (const i of rows) {
    // Si la OT ya se ha cerrado en GemiCar no se avisa más y el aviso pendiente se da por hecho
    if (!abiertasDe.has(i.tenant_id)) abiertasDe.set(i.tenant_id, await otsAbiertas(i.tenant_id));
    if (await otCerrada(i, abiertasDe.get(i.tenant_id))) {
      await q(`UPDATE avisos SET estado='hecho', resuelto_por='Revisiones (OT cerrada)', resuelto_en=now(), updated_at=now() WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'`, [i.tenant_id, 'rev48:' + i.id]);
      continue;
    }
    const quedan = Math.round((new Date(i.created_at).getTime() + i.plazo_horas * 36e5 - Date.now()) / 36e5);
    const titulo = '⏰ Informe de inspección ' + identDe(i) + (quedan > 0 ? ': quedan ' + quedan + ' h' : ': fuera de plazo (' + (-quedan) + ' h)');
    const detalle = vehDe(i) + ' · ' + (i.cliente_nombre || 'sin cliente') + ' · ' + (i.estado === 'borrador' ? 'la inspección está sin terminar' : 'terminada, falta enviarla') + '. Plazo comprometido: ' + i.plazo_horas + ' h.';
    if (await aviso(i.tenant_id, { ref: 'rev48:' + i.id, prioridad: 'urgente', titulo, detalle, matricula: i.matricula, unaVez: true })) {
      n++;
      const t = await one('SELECT * FROM tenants WHERE id=$1', [i.tenant_id]);
      if (t) await notificar(t, { permiso: 'revisiones.gestionar' }, { titulo: titulo.replace(/^⏰ /, ''), cuerpo: detalle, url: '/revisiones/#/i/' + i.id, tag: 'rev48-' + i.id }).catch(() => {});
    }
  }
  return n;
}

// Cada noche: se borran del VPS los originales que ya están en OneDrive y se trajeron para verlos (queda la miniatura)
export async function limpiarCopiados() {
  const fs2 = await all("SELECT archivo FROM rev_fotos WHERE copiado_en IS NOT NULL AND archivo<>'' AND borrado_en IS NULL");
  let n = 0;
  for (const f of fs2) if (await fsp.rm(ruta(f.archivo)).then(() => true, () => false)) n++;
  return n;
}

export function registrar(app) {
  // las fotos llegan como binario directo: el analizador de image/* ya lo registra el módulo medios
  const hacer = { preHandler: requiere('revisiones.hacer') };
  const gest = { preHandler: requiere('revisiones.gestionar') };
  // con cualquiera de los dos permisos
  const alguno = { preHandler: async (req, reply) => {
    if (!req.user) return reply.code(401).send({ ok: false, error: 'Sesión caducada', salir: true });
    if (req.user.mfaPendiente) return reply.code(403).send({ ok: false, error: 'Falta la verificación en dos pasos', mfa: true });
    if (!tiene(req.user.permisos, 'revisiones.hacer') && !gestiona(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso para esto' });
  } };

  app.get('/revisiones', (req, reply) => reply.redirect('/revisiones/'));

  // Lista de puntos (la app filtra la básica con b)
  app.get('/api/revisiones/lista', alguno, async () => ({ ok: true, version: VERSION, secciones: SECCIONES, estados: ESTADOS, veredictos: VEREDICTOS, prioridades: PRIORIDADES }));

  app.get('/api/revisiones', alguno, async req => {
    const qy = req.query || {};
    const w = ['i.tenant_id=$1', 'i.borrado_en IS NULL'], p = [req.tenant.id];
    const est = String(qy.estado || 'curso');
    if (est === 'curso') w.push("i.estado='borrador'");
    else if (est === 'terminada') w.push("i.estado='terminada'");
    else if (est === 'enviada') w.push("i.estado='enviada'");
    else if (est === 'pendientes') w.push("i.estado<>'enviada'");
    if (qy.cliente) { p.push(Number(qy.cliente)); w.push('i.cliente_id=$' + p.length); }
    const b = limpiaMat(qy.q);
    if (b) { p.push('%' + b + '%'); w.push(`(replace(upper(i.matricula),' ','') LIKE $${p.length} OR upper(i.bastidor) LIKE $${p.length} OR upper(i.marca || i.modelo) LIKE $${p.length} OR upper(i.modelo) LIKE $${p.length} OR i.ot_num LIKE $${p.length})`); }
    const lim = Math.min(300, Number(qy.limite) || 100);
    const rows = await all(SELECT + ' WHERE ' + w.join(' AND ') + ` ORDER BY (i.estado='enviada'), i.created_at DESC LIMIT ${lim}`, p);
    const cuenta = await one(`SELECT count(*) FILTER (WHERE estado='borrador')::int AS curso, count(*) FILTER (WHERE estado='terminada')::int AS terminada FROM rev_inspecciones WHERE tenant_id=$1 AND borrado_en IS NULL`, [req.tenant.id]);
    return { ok: true, inspecciones: rows.map(r => vista(r)), cuenta, gestiona: gestiona(req) };
  });

  // OT abiertas que se pueden inspeccionar: situación 081 TREND CARS / INFORME y las del cliente elegido
  app.get('/api/revisiones/ots', alguno, async req => {
    const c = (req.query || {}).cliente ? await one('SELECT * FROM rev_clientes WHERE id=$1 AND tenant_id=$2', [Number(req.query.cliente), req.tenant.id]) : null;
    const usadas = new Set((await all(`SELECT ot_id FROM rev_inspecciones WHERE tenant_id=$1 AND ot_id IS NOT NULL AND borrado_en IS NULL`, [req.tenant.id])).map(r => r.ot_id));
    const ots = (await otsAbiertas(req.tenant.id)).filter(o => !usadas.has(String(o.idOT)) && (String(o.idSituacion) === SIT_INFORME || (c && c.codigo && String(o.CodigoCliente) === c.codigo)));
    return { ok: true, ots: ots.map(vistaOT).sort((a, b) => (b.sit === SIT_INFORME) - (a.sit === SIT_INFORME) || String(b.entrada).localeCompare(String(a.entrada))) };
  });
  // Buscar por matrícula: OT abierta y datos de la ficha de GemiCar para rellenar
  app.get('/api/revisiones/buscar', alguno, async req => {
    const m = limpiaMat((req.query || {}).mat);
    if (m.length < 4) return { ok: true, ot: null, vehiculo: {} };
    const o = (await otsAbiertas(req.tenant.id)).find(x => limpiaMat(x.Matricula) === m);
    const prev = await one(`SELECT id, created_at, estado FROM rev_inspecciones WHERE tenant_id=$1 AND borrado_en IS NULL AND replace(upper(matricula),' ','')=$2 ORDER BY id DESC LIMIT 1`, [req.tenant.id, m]);
    return { ok: true, ot: o ? vistaOT(o) : null, vehiculo: await fichaVehiculo(req.tenant.id, m), anterior: prev ? { id: Number(prev.id), fecha: prev.created_at, estado: prev.estado } : null };
  });

  app.post('/api/revisiones', hacer, async (req, reply) => {
    const b = req.body || {};
    let o = null;
    if (b.ot) { o = (await otsAbiertas(req.tenant.id)).find(x => String(x.idOT) === String(b.ot)); if (!o) return reply.code(404).send({ ok: false, error: 'Esa OT no está abierta en GemiCar' }); }
    const matricula = limpiaMat(b.matricula || (o && o.Matricula)).slice(0, 15), bastidor = limpiaMat(b.bastidor).slice(0, 20);
    if (!matricula && !bastidor) return reply.code(400).send({ ok: false, error: 'Pon la matrícula o el bastidor' });
    if (bastidor && bastidor.length !== 17) return reply.code(400).send({ ok: false, error: 'El bastidor tiene que tener 17 caracteres' });
    let cli = b.cliente ? await one('SELECT * FROM rev_clientes WHERE id=$1 AND tenant_id=$2', [Number(b.cliente), req.tenant.id]) : null;
    if (!cli && o && o.CodigoCliente) cli = await one('SELECT * FROM rev_clientes WHERE tenant_id=$1 AND codigo=$2 AND activo', [req.tenant.id, String(o.CodigoCliente)]);
    const tipo = b.tipo === 'basica' ? 'basica' : b.tipo === 'completa' ? 'completa' : (((cli && cli.config) || {}).tipoPorDefecto === 'basica' ? 'basica' : 'completa');
    const fv = await fichaVehiculo(req.tenant.id, matricula);
    const km = parseInt(String(b.km || '').replace(/\D/g, ''), 10);
    const items = {};
    if (Number.isFinite(km) && km > 0) items.doc_km = { v: km };
    const i = await one(`INSERT INTO rev_inspecciones(tenant_id,cliente_id,tipo,version_lista,matricula,bastidor,marca,modelo,motor,combustible,anio,color,km,ot_id,ot_num,items,token,inspector_id,creado_por,crono_desde)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18,now()) RETURNING id`,
      [req.tenant.id, cli ? cli.id : null, tipo, VERSION, matricula, bastidor || fv.bastidor || '', txt(b.marca || (o && o.Marca), 40), txt(b.modelo || (o && o.Modelo), 80),
        txt(b.motor || fv.motor, 40), txt(b.combustible || fv.combustible, 30), txt(b.anio || fv.anio, 4), txt(b.color || fv.color, 30),
        Number.isFinite(km) && km > 0 ? km : fv.km, o ? String(o.idOT) : null, o ? (o.NumOT || '') : '', items, token(), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'revision_creada', { id: Number(i.id), matricula, bastidor, tipo, ot: o ? o.NumOT : '' });
    const r = await one(SELECT + ' WHERE i.id=$1', [i.id]);
    return { ok: true, inspeccion: vista(r) };
  });

  app.get('/api/revisiones/:id', alguno, async (req, reply) => {
    const i = await cargar(req, reply); if (!i) return;
    const cli = i.cliente_id ? await one('SELECT * FROM rev_clientes WHERE id=$1', [i.cliente_id]) : null;
    return { ok: true, inspeccion: vista(i, { items: i.items || {}, version: i.version_lista }), fotos: (await fotosDe(i.id)).map(vistaFoto),
      cliente: cli ? vistaCliente(cli, gestiona(req)) : null, enlace: i.estado === 'enviada' ? config.urlPublica + '/ri/' + i.token : null,
      puede: { editar: i.estado !== 'enviada' || gestiona(req), gestionar: gestiona(req) },
      propuesto: { veredicto: veredictoPropuesto(i.tipo, i.items), recomendaciones: recomendacionesDe(i.tipo, i.items) } };
  });

  // Guardar cambios (se manda solo lo que cambia). items: { idPunto: { e, n, v } | null }
  app.patch('/api/revisiones/:id', alguno, async (req, reply) => {
    const i = await cargar(req, reply); if (!i || !editable(req, reply, i)) return;
    if (!tiene(req.user.permisos, 'revisiones.hacer') && !gestiona(req)) return reply.code(403).send({ ok: false });
    const b = req.body || {}, set = [], p = [];
    const pon = (col, v) => { p.push(v); set.push(col + '=$' + p.length); };
    for (const [k, n] of [['matricula', 15], ['bastidor', 20]]) if (b[k] !== undefined) pon(k, limpiaMat(b[k]).slice(0, n));
    for (const [k, n] of [['marca', 40], ['modelo', 80], ['motor', 40], ['combustible', 30], ['anio', 4], ['color', 30], ['resumen', 3000]]) if (b[k] !== undefined) pon(k, txt(b[k], n));
    if (b.bastidor && limpiaMat(b.bastidor).length !== 17) return reply.code(400).send({ ok: false, error: 'El bastidor tiene que tener 17 caracteres' });
    if (b.km !== undefined) { const km = parseInt(String(b.km).replace(/\D/g, ''), 10); pon('km', Number.isFinite(km) && km > 0 ? km : null); }
    if (b.tipo !== undefined && ['completa', 'basica'].includes(b.tipo)) pon('tipo', b.tipo);
    if (b.cliente !== undefined) {
      const c = b.cliente ? await one('SELECT id FROM rev_clientes WHERE id=$1 AND tenant_id=$2', [Number(b.cliente), req.tenant.id]) : null;
      pon('cliente_id', c ? c.id : null);
    }
    if (b.veredicto !== undefined) { if (!['', 'apto', 'reparar', 'no'].includes(b.veredicto)) return reply.code(400).send({ ok: false, error: 'Veredicto no válido' }); pon('veredicto', b.veredicto); }
    if (b.recomendaciones !== undefined) {
      const recs = (Array.isArray(b.recomendaciones) ? b.recomendaciones : []).slice(0, 40).map(r => ({ t: txt(r && r.t, 300), p: PRIORIDADES[r && r.p] ? r.p : 'recomendable',
        h: txt(r && r.h, 8).replace(',', '.'), imp: txt(r && r.imp, 10).replace(',', '.'), item: PUNTOS.has(r && r.item) ? r.item : undefined })).filter(r => r.t);
      pon('recomendaciones', JSON.stringify(recs));
    }
    if (b.ot !== undefined) {
      if (!b.ot) { pon('ot_id', null); pon('ot_num', ''); }
      else {
        const o = (await otsAbiertas(req.tenant.id)).find(x => String(x.idOT) === String(b.ot));
        if (!o) return reply.code(404).send({ ok: false, error: 'Esa OT no está abierta en GemiCar' });
        pon('ot_id', String(o.idOT)); pon('ot_num', o.NumOT || '');
      }
    }
    if (b.items && typeof b.items === 'object') {
      const items = Object.assign({}, i.items || {});
      for (const [id, x] of Object.entries(b.items)) {
        const pt = PUNTOS.get(id); if (!pt) continue;
        if (x === null) { delete items[id]; continue; }
        const nuevo = Object.assign({}, items[id] || {});
        if (x.e !== undefined) { if (x.e && !ESTADOS[x.e]) return reply.code(400).send({ ok: false, error: 'Estado no válido' }); if (x.e) nuevo.e = x.e; else delete nuevo.e; }
        if (x.n !== undefined) { const n = txt(x.n, 500); if (n) nuevo.n = n; else delete nuevo.n; }
        if (x.v !== undefined) {
          let v = x.v;
          if (pt.m === 'mm4') { v = {}; for (const k of ['dd', 'di', 'td', 'ti']) { const z = txt((x.v || {})[k], 5).replace(',', '.'); if (z) v[k] = z; } if (!Object.keys(v).length) v = ''; }
          else if (pt.m === 'km' || pt.m === 'num') { const z = parseInt(String(v).replace(/\D/g, ''), 10); v = Number.isFinite(z) ? z : ''; }
          else v = txt(v, 200);
          if (v === '' || v == null) delete nuevo.v; else nuevo.v = v;
          // neumáticos: si no se ha elegido el estado, se propone según el dibujo
          if (pt.m === 'mm4' && x.e === undefined && !nuevo.e && v) { const e = estadoDibujo(v); if (e) nuevo.e = e; }
        }
        if (Object.keys(nuevo).length) items[id] = nuevo; else delete items[id];
      }
      pon('items', JSON.stringify(items));
      // el km del cuadro pasa a los datos del vehículo
      if (b.items.doc_km && items.doc_km && items.doc_km.v) pon('km', Number(items.doc_km.v));
    }
    if (b.crono === 'iniciar' && !i.crono_desde) set.push('crono_desde=now()');
    if (b.crono === 'parar' && i.crono_desde) set.push('tiempo_min = tiempo_min + floor(extract(epoch FROM now()-crono_desde)/60)::int', 'crono_desde=NULL');
    if (b.tiempo !== undefined && gestiona(req)) { const t = parseInt(b.tiempo, 10); if (Number.isFinite(t) && t >= 0 && t < 6000) { pon('tiempo_min', t); if (i.crono_desde) set.push('crono_desde=now()'); } }
    if (!set.length) return { ok: true };
    p.push(i.id);
    await q('UPDATE rev_inspecciones SET ' + set.join(', ') + ', updated_at=now() WHERE id=$' + p.length, p);
    const r = await one(SELECT + ' WHERE i.id=$1', [i.id]);
    return { ok: true, inspeccion: vista(r, { items: r.items }) };
  });

  app.post('/api/revisiones/:id/terminar', alguno, async (req, reply) => {
    const i = await cargar(req, reply); if (!i || !editable(req, reply, i)) return;
    if (i.estado === 'enviada') return reply.code(409).send({ ok: false, error: 'Ya está enviada' });
    const rc = recuento(i.tipo, i.items);
    if (rc.hechos < Math.ceil(rc.total * 0.6)) return reply.code(400).send({ ok: false, error: 'Faltan muchos puntos por revisar (' + rc.hechos + ' de ' + rc.total + ')' });
    const ver = i.veredicto || veredictoPropuesto(i.tipo, i.items);
    const recs = (i.recomendaciones || []).length ? i.recomendaciones : recomendacionesDe(i.tipo, i.items);
    await q(`UPDATE rev_inspecciones SET estado='terminada', terminada_en=now(), veredicto=$1, recomendaciones=$2,
      tiempo_min = tiempo_min + CASE WHEN crono_desde IS NULL THEN 0 ELSE floor(extract(epoch FROM now()-crono_desde)/60)::int END, crono_desde=NULL, updated_at=now() WHERE id=$3`,
      [ver, JSON.stringify(recs), i.id]);
    const r = await one(SELECT + ' WHERE i.id=$1', [i.id]);
    const titulo = '🔍 Informe de inspección listo para enviar · ' + identDe(r);
    const detalle = vehDe(r) + ' · ' + (r.cliente_nombre || 'sin cliente') + ' · ' + VEREDICTOS[ver] + ' (' + rc.mal + ' en rojo, ' + rc.aviso + ' en ámbar) · ' + r.inspector_nombre + ', ' + r.tiempo_min + ' min';
    await aviso(req.tenant.id, { ref: 'rev:' + i.id, titulo, detalle, matricula: r.matricula });
    await notificar(req.tenant, { permiso: 'revisiones.gestionar' }, { titulo: titulo.replace(/^🔍 /, ''), cuerpo: detalle, url: '/revisiones/#/i/' + i.id, tag: 'rev-' + i.id }).catch(() => {});
    await notaOT(req.tenant.id, r, req.user.id, '🔍 Inspección ' + (r.tipo === 'basica' ? 'básica' : 'completa') + ' terminada: ' + VEREDICTOS[ver] + ' (' + rc.mal + ' a reparar, ' + rc.aviso + ' a vigilar). El informe está en la app de Revisiones.');
    await auditar(req.tenant.id, req.user.id, 'revision_terminada', { id: Number(i.id), matricula: r.matricula, veredicto: ver, minutos: r.tiempo_min });
    return { ok: true, inspeccion: vista(r, { items: r.items }) };
  });

  app.post('/api/revisiones/:id/reabrir', alguno, async (req, reply) => {
    const i = await cargar(req, reply); if (!i) return;
    if (i.estado === 'enviada' && !gestiona(req)) return reply.code(403).send({ ok: false, error: 'Solo oficina puede reabrir una inspección enviada' });
    await q(`UPDATE rev_inspecciones SET estado='borrador', updated_at=now() WHERE id=$1`, [i.id]);
    await fsp.rm(rutaPdf(i), { force: true }).catch(() => {});
    await auditar(req.tenant.id, req.user.id, 'revision_reabierta', { id: Number(i.id), matricula: i.matricula, estabaEnviada: i.estado === 'enviada' });
    return { ok: true };
  });

  app.delete('/api/revisiones/:id', gest, async (req, reply) => {
    const i = await cargar(req, reply); if (!i) return;
    await q('UPDATE rev_inspecciones SET borrado_en=now() WHERE id=$1', [i.id]);
    await resolverAvisos(req.tenant.id, i.id, req.user.nombre + ' (borrada)');
    await auditar(req.tenant.id, req.user.id, 'revision_borrada', { id: Number(i.id), matricula: i.matricula, bastidor: i.bastidor });
    return { ok: true };
  });

  // ---------- Fotos ----------
  app.post('/api/revisiones/:id/fotos', { preHandler: requiere('revisiones.hacer'), bodyLimit: MAX_FOTO }, async (req, reply) => {
    const i = await cargar(req, reply); if (!i || !editable(req, reply, i)) return;
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!MIME_FOTO[ct]) return reply.code(415).send({ ok: false, error: 'Solo fotos (JPG, PNG, HEIC)' });
    const n = await one('SELECT count(*)::int AS n FROM rev_fotos WHERE inspeccion_id=$1 AND borrado_en IS NULL', [i.id]);
    if (n.n >= MAX_FOTOS) return reply.code(400).send({ ok: false, error: 'Máximo ' + MAX_FOTOS + ' fotos por inspección' });
    const qy = req.query || {};
    const item = PUNTOS.has(qy.item) ? qy.item : '';
    const f = await one(`INSERT INTO rev_fotos(tenant_id,inspeccion_id,item,mime,nota,subido_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [req.tenant.id, i.id, item, ct, txt(qy.nota, 300), req.user.id]);
    const baseRel = path.join('revisiones', String(req.tenant.id), new Date().toISOString().slice(0, 7), String(i.id), String(f.id));
    try {
      const rel = baseRel + '.' + MIME_FOTO[ct];
      const bytes = await guardarFlujo(req.body, ruta(rel), MAX_FOTO);
      const mini = await miniFoto(rel, baseRel);
      await q('UPDATE rev_fotos SET archivo=$1, miniatura=$2, bytes=$3 WHERE id=$4', [rel, mini, bytes, f.id]);
    } catch (e) {
      await q('DELETE FROM rev_fotos WHERE id=$1', [f.id]);
      if (e.message === 'demasiado_grande') return reply.code(413).send({ ok: false, error: 'La foto es demasiado grande' });
      throw e;
    }
    const nueva = await one('SELECT f.*, u.nombre AS quien FROM rev_fotos f LEFT JOIN users u ON u.id=f.subido_por WHERE f.id=$1', [f.id]);
    return { ok: true, foto: vistaFoto(nueva) };
  });
  const cargarFoto = async (req, reply) => {
    const f = await one('SELECT f.*, i.estado FROM rev_fotos f JOIN rev_inspecciones i ON i.id=f.inspeccion_id WHERE f.id=$1 AND f.tenant_id=$2 AND f.borrado_en IS NULL', [req.params.fid, req.tenant.id]).catch(() => null);
    if (!f) { reply.code(404).send({ ok: false, error: 'No existe' }); return null; }
    return f;
  };
  app.get('/api/revisiones/fotos/:fid/archivo', alguno, async (req, reply) => {
    const f = await cargarFoto(req, reply); if (!f) return;
    if (!(await asegurarLocal(req.tenant, Object.assign({}, f, { id: 'rev:' + f.id })))) return reply.code(503).send({ ok: false, error: 'No se ha podido traer de OneDrive. Prueba en un momento.' });
    return servirArchivo(reply, f.archivo, f.mime, req);
  });
  app.get('/api/revisiones/fotos/:fid/mini', alguno, async (req, reply) => {
    const f = await cargarFoto(req, reply); if (!f) return;
    if (f.miniatura && await fsp.stat(ruta(f.miniatura)).then(() => true, () => false)) return servirArchivo(reply, f.miniatura, 'image/jpeg', req);
    return servirArchivo(reply, f.archivo, f.mime, req);
  });
  app.patch('/api/revisiones/fotos/:fid', alguno, async (req, reply) => {
    const f = await cargarFoto(req, reply); if (!f) return;
    if (f.estado === 'enviada' && !gestiona(req)) return reply.code(403).send({ ok: false, error: 'La inspección ya está enviada' });
    const b = req.body || {};
    if (b.nota !== undefined) await q('UPDATE rev_fotos SET nota=$1 WHERE id=$2', [txt(b.nota, 300), f.id]);
    if (b.informe !== undefined) await q('UPDATE rev_fotos SET en_informe=$1 WHERE id=$2', [!!b.informe, f.id]);
    if (b.item !== undefined) await q('UPDATE rev_fotos SET item=$1 WHERE id=$2', [PUNTOS.has(b.item) ? b.item : '', f.id]);
    return { ok: true };
  });
  app.delete('/api/revisiones/fotos/:fid', alguno, async (req, reply) => {
    const f = await cargarFoto(req, reply); if (!f) return;
    if (!gestiona(req) && (f.estado === 'enviada' || f.subido_por !== req.user.id)) return reply.code(403).send({ ok: false, error: 'Solo puedes borrar tus fotos mientras la inspección no está enviada' });
    await q('UPDATE rev_fotos SET borrado_en=now() WHERE id=$1', [f.id]);
    for (const x of [f.archivo, f.miniatura]) if (x) await fsp.rm(ruta(x), { force: true }).catch(() => {});
    return { ok: true };
  });

  // ---------- Informe ----------
  app.get('/api/revisiones/:id/pdf', alguno, async (req, reply) => {
    const i = await cargar(req, reply); if (!i) return;
    const pdf = await generarPdf(req.tenant, i);
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="' + nombrePdf(i) + '"').header('Cache-Control', 'no-store').send(pdf);
  });

  // Enviar al cliente: correo con el PDF (Gmail del taller) o WhatsApp (devuelve el enlace para abrirlo en el móvil). Queda como enviada.
  app.post('/api/revisiones/:id/enviar', gest, async (req, reply) => {
    const i = await cargar(req, reply); if (!i) return;
    if (i.estado === 'borrador') return reply.code(409).send({ ok: false, error: 'Primero hay que terminar la inspección' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const b = req.body || {}, canal = String(b.canal || '');
    const cli = i.cliente_id ? await one('SELECT * FROM rev_clientes WHERE id=$1', [i.cliente_id]) : null;
    const enlace = config.urlPublica + '/ri/' + i.token;
    const asunto = 'Informe de inspección · ' + vehDe(i) + ' · ' + identDe(i);
    const texto = 'Hola,\n\nos enviamos el informe de inspección del ' + vehDe(i) + ' (' + identDe(i) + ')' + (i.km ? ', ' + Number(i.km).toLocaleString('de-DE') + ' km' : '') + '.\n\n' +
      'Resultado: ' + (VEREDICTOS[i.veredicto] || '—') + '.\n' + (i.resumen ? i.resumen.trim() + '\n' : '') +
      '\nTenéis el detalle punto por punto, las reparaciones recomendadas y las fotos en el informe' + (canal === 'correo' ? ' adjunto' : ': ' + enlace) + '.\n' +
      (cli ? 'Todos vuestros informes: ' + config.urlPublica + '/r/' + cli.token + '\n' : '') +
      '\nCualquier duda, nos decís.\n' + empresa(req.tenant).firmaTexto;
    let res = { ok: true };
    if (canal === 'correo') {
      const para = String(b.para || (cli && cli.emails) || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
      if (!para.length || para.some(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
      const pdf = await generarPdf(req.tenant, i);
      res.pdf = pdf;
      const r = await enviarCorreo(req.tenant, { para: para.join(','), asunto, texto, remitente: empresa(req.tenant).nombre, adjuntos: [{ nombre: nombrePdf(i), tipo: 'application/pdf', datos: pdf }] });
      if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'No se pudo enviar el correo' });
      res.msg = 'Enviado por correo a ' + para.join(', ');
    } else if (canal === 'whatsapp') {
      let tel = String(b.movil || (cli && cli.movil) || '').replace(/\D/g, '');
      if (tel.length === 9) tel = '34' + tel;
      res.whatsapp = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(texto);
      res.msg = 'Abriendo WhatsApp…';
    } else if (canal === 'enlace') {
      res.msg = 'Enlace preparado';
    } else return reply.code(400).send({ ok: false, error: 'Elige cómo enviarlo' });
    res.enlace = enlace;
    await guardarPdf(i, res.pdf || await generarPdf(req.tenant, i)).catch(e => req.log.error(e, 'revisiones.pdf'));
    delete res.pdf;
    await q(`UPDATE rev_inspecciones SET estado='enviada', canal=$1, enviada_por=$2, enviada_en=now(), updated_at=now() WHERE id=$3`, [canal, req.user.id, i.id]);
    await resolverAvisos(req.tenant.id, i.id, req.user.nombre);
    await notaOT(req.tenant.id, i, req.user.id, '📤 Informe de inspección enviado al cliente (' + ({ correo: 'correo', whatsapp: 'WhatsApp', enlace: 'enlace web' }[canal]) + ')');
    await auditar(req.tenant.id, req.user.id, 'revision_enviada', { id: Number(i.id), matricula: i.matricula, canal });
    return res;
  });

  // ---------- Clientes ----------
  app.get('/api/revisiones/clientes', alguno, async req => {
    const cs = await all('SELECT * FROM rev_clientes WHERE tenant_id=$1 ORDER BY activo DESC, nombre', [req.tenant.id]);
    return { ok: true, clientes: cs.map(c => vistaCliente(c, gestiona(req))) };
  });
  const datosCliente = b => {
    const cfg = {};
    if (b.tipoPorDefecto) cfg.tipoPorDefecto = b.tipoPorDefecto === 'basica' ? 'basica' : 'completa';
    const pl = parseInt(b.plazoHoras, 10); if (Number.isFinite(pl) && pl >= 12 && pl <= 240) cfg.plazoHoras = pl;
    return { nombre: txt(b.nombre, 80), codigo: txt(b.codigo, 12).replace(/\D/g, ''), emails: txt(b.emails, 300), movil: txt(b.movil, 20).replace(/[^\d+]/g, ''), cfg };
  };
  app.post('/api/revisiones/clientes', gest, async (req, reply) => {
    const d = datosCliente(req.body || {});
    if (!d.nombre) return reply.code(400).send({ ok: false, error: 'Pon el nombre del cliente' });
    const c = await one('INSERT INTO rev_clientes(tenant_id,nombre,codigo,emails,movil,token,config) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [req.tenant.id, d.nombre, d.codigo, d.emails, d.movil, token(), d.cfg]);
    await auditar(req.tenant.id, req.user.id, 'revision_cliente_alta', { nombre: d.nombre });
    return { ok: true, cliente: vistaCliente(c, true) };
  });
  app.patch('/api/revisiones/clientes/:cid', gest, async (req, reply) => {
    const c = await one('SELECT * FROM rev_clientes WHERE id=$1 AND tenant_id=$2', [req.params.cid, req.tenant.id]);
    if (!c) return reply.code(404).send({ ok: false, error: 'No existe' });
    const b = req.body || {}, d = datosCliente(Object.assign({ nombre: c.nombre }, b));
    const cfg = Object.assign({}, c.config || {}, d.cfg);
    const act = b.activo === undefined ? c.activo : !!b.activo;
    const nuevoToken = b.nuevoEnlace ? token() : c.token;
    const r = await one('UPDATE rev_clientes SET nombre=$1, codigo=$2, emails=$3, movil=$4, config=$5, activo=$6, token=$7 WHERE id=$8 RETURNING *',
      [d.nombre || c.nombre, b.codigo === undefined ? c.codigo : d.codigo, b.emails === undefined ? c.emails : d.emails, b.movil === undefined ? c.movil : d.movil, cfg, act, nuevoToken, c.id]);
    await auditar(req.tenant.id, req.user.id, 'revision_cliente_cambio', { id: c.id, nombre: r.nombre, nuevoEnlace: !!b.nuevoEnlace });
    return { ok: true, cliente: vistaCliente(r, true) };
  });

  // ---------- Para el cliente (público, enlaces largos imposibles de adivinar) ----------
  app.get('/ri/:token', async (req, reply) => {
    const i = await one(`SELECT i.*, u.nombre AS inspector_nombre FROM rev_inspecciones i LEFT JOIN users u ON u.id=i.inspector_id WHERE i.token=$1 AND i.borrado_en IS NULL AND i.estado='enviada'`, [String(req.params.token)]);
    if (!i) return reply.code(404).type('text/html').send(paginaNo());
    const t = await one('SELECT * FROM tenants WHERE id=$1', [i.tenant_id]);
    const pdf = await fsp.readFile(rutaPdf(i)).catch(() => null) || await generarPdf(t, i);
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="' + nombrePdf(i) + '"').header('X-Robots-Tag', 'noindex').header('Cache-Control', 'no-store').send(pdf);
  });
  app.get('/r/:token', async (req, reply) => {
    const c = await one('SELECT c.*, t.nombre AS taller, t.config AS taller_config FROM rev_clientes c JOIN tenants t ON t.id=c.tenant_id WHERE c.token=$1 AND c.activo', [String(req.params.token)]);
    if (!c) return reply.code(404).type('text/html').send(paginaNo());
    const ins = await all(`SELECT * FROM rev_inspecciones WHERE cliente_id=$1 AND borrado_en IS NULL AND estado='enviada' ORDER BY enviada_en DESC LIMIT 500`, [c.id]);
    const pend = await one(`SELECT count(*)::int AS n FROM rev_inspecciones WHERE cliente_id=$1 AND borrado_en IS NULL AND estado<>'enviada'`, [c.id]);
    reply.type('text/html').header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex');
    return paginaPortal(c, ins, pend.n);
  });

  // ---------- Para n8n: copia de las fotos a OneDrive (igual que las de las OT) ----------
  app.get('/api/ingest/revisiones/fotos/pendientes', { preHandler: requiereApiKey }, async req => {
    const lim = Math.min(500, Number((req.query || {}).limite) || 100);
    const fs2 = await all(`SELECT f.*, i.matricula, i.bastidor, i.created_at AS fecha_ins, c.nombre AS cliente FROM rev_fotos f JOIN rev_inspecciones i ON i.id=f.inspeccion_id LEFT JOIN rev_clientes c ON c.id=i.cliente_id
      WHERE f.tenant_id=$1 AND f.copiado_en IS NULL AND f.borrado_en IS NULL AND f.archivo<>''
        AND (i.estado='enviada' OR i.created_at < now() - interval '3 days') ORDER BY f.id LIMIT $2`, [req.tenant.id, lim]);
    const limpio = s => String(s || '').replace(/[\\/:*?"<>|#%]/g, '').trim();
    return { ok: true, fotos: fs2.map(f => ({ id: Number(f.id), bytes: Number(f.bytes), mime: f.mime,
      // carpeta del vehículo en la BBDD de vehículos del cliente: matrícula, o los 6 últimos del bastidor si no tiene
      ruta: CARPETA_ONEDRIVE + (limpio(f.cliente).toUpperCase() || 'SIN CLIENTE') + '/' + limpio(f.matricula || String(f.bastidor || '').slice(-6) || 'SIN MATRICULA') + '/' +
        new Date(f.fecha_ins).toISOString().slice(0, 10) + '_' + (f.item || 'general') + '_' + f.id + path.extname(f.archivo) })) };
  });
  app.get('/api/ingest/revisiones/fotos/:fid/archivo', { preHandler: requiereApiKey }, async (req, reply) => {
    const f = await one('SELECT * FROM rev_fotos WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.fid, req.tenant.id]);
    if (!f || !(await asegurarLocal(req.tenant, Object.assign({}, f, { id: 'rev:' + f.id })))) return reply.code(404).send({ ok: false, error: 'No disponible' });
    return servirArchivo(reply, f.archivo, f.mime, req);
  });
  app.post('/api/ingest/revisiones/fotos/:fid/copiado', { preHandler: requiereApiKey }, async (req, reply) => {
    const rutaOD = txt((req.body || {}).ruta, 400);
    if (!rutaOD) return reply.code(400).send({ ok: false, error: 'Falta la ruta de OneDrive' });
    const f = await one('UPDATE rev_fotos SET copiado_en=now(), ruta_onedrive=$1 WHERE id=$2 AND tenant_id=$3 RETURNING *', [rutaOD, req.params.fid, req.tenant.id]);
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (f.archivo) await fsp.rm(ruta(f.archivo), { force: true }).catch(() => {});
    return { ok: true };
  });
}

// ---------- Páginas públicas ----------
const CSS = `body{margin:0;background:#F2F3F5;color:#1F2732;font:15px/1.45 Poppins,system-ui,sans-serif}header{background:#1F2732;color:#fff;border-bottom:3px solid #005898;padding:18px 16px}
header b{display:block;font-size:18px}header small{opacity:.75}main{max-width:820px;margin:0 auto;padding:14px 16px 40px}
.c{background:#fff;border:1px solid #dfe1e3;border-radius:12px;padding:12px 14px;margin:0 0 10px;display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit}
.c:active{background:#e3eef7}.m{font-weight:800;letter-spacing:.04em;border:2px solid #1F2732;border-radius:6px;padding:1px 7px;font-size:13px;white-space:nowrap}
.t{flex:1;min-width:0}.t b{display:block}.t small{color:#5d6672}
.v{font-size:12px;font-weight:700;border-radius:99px;padding:3px 10px;white-space:nowrap}.apto{background:#e6f4ee;color:#12805c}.reparar{background:#fff4e0;color:#b26a00}.no{background:#fdecec;color:#c62828}
input{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid #dfe1e3;border-radius:10px;margin:0 0 12px}.n{color:#5d6672;font-size:13px;margin:0 0 12px}
@media (prefers-color-scheme:dark){body{background:#141a21;color:#F2F3F5}.c{background:#1F2732;border-color:#323c4a}.m{border-color:#F2F3F5}.t small,.n{color:#b4bac2}input{background:#1F2732;color:#F2F3F5;border-color:#323c4a}}`;
const cabecera = t => '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(t) + '</title>' +
  '<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;800&display=swap" rel="stylesheet"><link rel="icon" href="/img/icono-192.png"><style>' + CSS + '</style></head><body>';
const paginaNo = () => cabecera('Enlace no disponible') + '<main><p>Este enlace ya no está disponible. Si lo necesitas, ponte en contacto con el taller.</p></main></body></html>';
function paginaPortal(c, ins, pendientes) {
  const fila = i => {
    const veh = [i.marca, i.modelo].filter(Boolean).join(' ') || 'Vehículo';
    const id = i.matricula || (i.bastidor ? '…' + i.bastidor.slice(-8) : '—');
    const f = new Date(i.enviada_en).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' });
    return '<a class="c" href="/ri/' + esc(i.token) + '" target="_blank" rel="noopener" data-b="' + esc((veh + ' ' + i.matricula + ' ' + i.bastidor).toUpperCase()) + '"><span class="m">' + esc(id) + '</span>' +
      '<span class="t"><b>' + esc(veh) + '</b><small>' + f + (i.km ? ' · ' + Number(i.km).toLocaleString('de-DE') + ' km' : '') + ' · ' + (i.tipo === 'basica' ? 'básica' : 'completa') + '</small></span>' +
      (i.veredicto ? '<span class="v ' + i.veredicto + '">' + esc(VEREDICTOS[i.veredicto]) + '</span>' : '') + '</a>';
  };
  return cabecera(c.nombre + ' · Informes de inspección') + '<header><b>' + esc(c.nombre) + '</b><small>Informes de inspección · ' + esc(c.taller) + '</small></header><main>' +
    (pendientes ? '<p class="n">🕒 ' + pendientes + (pendientes === 1 ? ' inspección en curso' : ' inspecciones en curso') + '. Aparecerán aquí al enviarse.</p>' : '') +
    (ins.length > 6 ? '<input id="b" placeholder="Buscar por matrícula, bastidor o modelo" autocomplete="off">' : '') +
    (ins.length ? ins.map(fila).join('') : '<p class="n">Todavía no hay informes.</p>') +
    '<p class="n" style="margin-top:20px">' + esc(empresa({ nombre: c.taller, config: c.taller_config }).firmaTexto) + '</p></main>' +
    '<script>var b=document.getElementById("b");if(b)b.oninput=function(){var v=b.value.toUpperCase().replace(/[\\s-]/g,"");document.querySelectorAll(".c").forEach(function(a){a.style.display=a.dataset.b.replace(/[\\s-]/g,"").indexOf(v)>=0?"":"none"})}</script></body></html>';
}
