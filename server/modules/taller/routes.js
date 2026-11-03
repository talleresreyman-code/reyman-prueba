import { one, q, all } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { contarPorOT } from '../medios/routes.js';
import { contarPorOT as docsPorOT } from '../biblioteca/routes.js';

export const modulo = { id: 'taller', titulo: 'Taller', icono: 'car', orden: 20, menu: true, permisos: ['taller.ver_todo', 'taller.mis_coches'] };

// CSV de GemiCar separado por ';' con cabecera
export function parseCsv(texto) {
  const ls = String(texto || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!ls.length) return [];
  const cab = ls[0].split(';').map(s => s.trim());
  return ls.slice(1).map(l => { const c = l.split(';'); const o = {}; cab.forEach((k, i) => { o[k] = (c[i] || '').trim(); }); return o; });
}

export async function dataset(tenantId, clave) {
  return one('SELECT filas, recibido_en FROM datasets WHERE tenant_id=$1 AND clave=$2', [tenantId, clave]);
}

const SIT_OCULTAS = ['1', '24']; // 00 FICHAJES y 16 CERRADOS

// Del presupuesto solo se guarda lo necesario para ver los materiales (sin datos ni precios del cliente)
const CAMPOS_PRESUPUESTO = ['idOT', 'NumPresupuesto', 'Fecha', 'idLinea', 'TipoLinea', 'Codigo', 'Descripcion', 'Unidades'];
const NO_ES_MATERIAL = /^-{3,}|SIGAUS|NFU|ECOTASA|GESTION DE RESIDUOS/i;

// Materiales de la OT (líneas de albarán de GemiCar, ots_materiales.csv): se suman las unidades por pieza,
// así las anulaciones (unidades negativas) restan, y desaparece lo que queda a cero
const CAMPOS_MATERIALES = ['idOT', 'idLinea', 'Codigo', 'Descripcion', 'Unidades'];
const NO_ES_MATERIAL_OT = /^-{3,}|SIGAUS|SIGNUS|NFU|ECOTASA|GFEI|GESTION DE RESIDUOS/i;
export function materialesDeOT(filas) {
  const por = {};
  for (const f of filas || []) {
    const cod = String(f.Codigo || '').trim(), desc = String(f.Descripcion || '').trim();
    if (!f.idOT || !desc || /^MO\d/i.test(cod) || /^ITV/i.test(cod) || NO_ES_MATERIAL_OT.test(desc) || NO_ES_MATERIAL_OT.test(cod)) continue;
    const u = Number(String(f.Unidades || '0').replace(',', '.')) || 0;
    const ot = por[f.idOT] = por[f.idOT] || {};
    const k = (cod || desc).toUpperCase();
    if (!ot[k]) ot[k] = { ref: cod, t: desc, u: 0, orden: Number(f.idLinea) || 0 };
    ot[k].u += u;
    if (u > 0) ot[k].t = desc;
  }
  const out = {};
  for (const [id, piezas] of Object.entries(por)) {
    const lineas = Object.values(piezas).filter(m => m.u > 0.0001).sort((a, b) => a.orden - b.orden)
      .map(m => ({ ref: m.ref, t: m.t, u: Math.round(m.u * 100) / 100 }));
    if (lineas.length) out[id] = { origen: 'ot', lineas };
  }
  return out;
}

// (Antiguo) materiales a partir del presupuesto más reciente; ya no se usa en pantalla
export function materialesPorOT(filas) {
  const ultimo = {};
  for (const f of filas || []) {
    const n = Number(f.NumPresupuesto) || 0;
    if (!ultimo[f.idOT] || n > ultimo[f.idOT]) ultimo[f.idOT] = n;
  }
  const out = {};
  for (const f of filas || []) {
    if ((Number(f.NumPresupuesto) || 0) !== ultimo[f.idOT]) continue;
    const cod = String(f.Codigo || '').trim(), desc = String(f.Descripcion || '').trim();
    if (String(f.TipoLinea) !== '0' || !desc || /^MO\d/i.test(cod) || NO_ES_MATERIAL.test(desc)) continue;
    const m = out[f.idOT] = out[f.idOT] || { presupuesto: String(f.NumPresupuesto || ''), lineas: [] };
    m.lineas.push({ ref: cod, t: desc, u: Number(String(f.Unidades || '0').replace(',', '.')) || 0 });
  }
  return out;
}

// Datos del vehículo (ots_vehiculos.csv de OFICINA2: la ficha del vehículo de GemiCar de los coches con OT abierta).
// Las columnas se reconocen por su nombre; los códigos (llave, radio, arranque), la póliza y la aseguradora solo los ve oficina.
const CAMPOS_VEHICULO = [
  [/^matricula$/i, 'Matrícula'], [/matr.*hist/i, 'Matrícula histórica'], [/bastidor|vin$/i, 'Bastidor / VIN'],
  [/^marca$|descmarca|nombremarca/i, 'Marca'], [/^modelo$|descmodelo|nombremodelo/i, 'Modelo'], [/version|variante/i, 'Versión'],
  [/^color$|desccolor/i, 'Color'], [/codigocolor|codcolor/i, 'Código de color'],
  [/puertas/i, 'Puertas'], [/plazas/i, 'Plazas'], [/neumatico|medidaneu/i, 'Medida de neumático'],
  [/combustible/i, 'Combustible'], [/cambio/i, 'Tipo de cambio'],
  [/primeramatric|fechamatric|^fechaventa$/i, 'Primera matriculación'], [/itv/i, 'Fecha ITV'], [/^kmanual$/i, 'Km anuales'],
  [/nummotor|^motor$|codigomotor|codmotor/i, 'Nº de motor'], [/potencia|kw$|cv$/i, 'Potencia'], [/cilindrada/i, 'Cilindrada'],
  [/kilometr|^km/i, 'Kilómetros'], [/garantia/i, 'Fin de garantía'], [/licencia/i, 'Nº de licencia'], [/clavetaller/i, 'Clave taller'],
  [/recambio|^pr$|numpr/i, 'Nº de recambio / P.R.'], [/observ/i, 'Observaciones'],
  [/poliza/i, 'Nº de póliza', true], [/aseguradora|compa.ia/i, 'Aseguradora', true], [/franquicia/i, 'Franquicia', true],
  [/vencimientoseguro/i, 'Vencimiento del seguro', true],
  [/arranque/i, 'Código de arranque', true], [/radio/i, 'Código de radio', true], [/llave/i, 'Código de llave', true],
  [/nombreconductor/i, 'Conductor', true], [/telefonoconductor/i, 'Teléfono del conductor', true], [/emailconductor/i, 'Email del conductor', true], [/dniconductor/i, 'DNI del conductor', true]
];
const VALORES_VEHICULO = { Automatico: 'Automático' };
const IGNORAR_VEHICULO = /^id|^cod(igo)?cliente|cliente|alta$|fechaalta|modific|usuario|baja|timestamp|rowguid|^foto|imagen/i;
function fichaVehiculo(f, verTodo) {
  const campos = [], otros = [];
  for (const [k, v0] of Object.entries(f || {})) {
    const v = String(v0 == null ? '' : v0).trim();
    if (!v || v === '0' || /^0+([.,]0+)?$/.test(v) || /^1900-01-01/.test(v)) continue;
    const def = CAMPOS_VEHICULO.find(([re]) => re.test(k));
    if (def) { if (!def[2] || verTodo) campos.push({ o: CAMPOS_VEHICULO.indexOf(def), t: def[1], v: /^\d{4}-\d\d-\d\d/.test(v) ? v.slice(0, 10).split('-').reverse().join('/') : (VALORES_VEHICULO[v] || v) }); }
    else if (verTodo && !IGNORAR_VEHICULO.test(k)) otros.push({ t: k, v });
  }
  // sin repetir etiquetas (p. ej. dos columnas que encajan con «Marca»)
  const vistos = new Set();
  return { campos: campos.sort((a, b) => a.o - b.o).filter(c => !vistos.has(c.t) && vistos.add(c.t)).map(({ t, v }) => ({ t, v })), otros };
}

export function registrar(app) {
  app.get('/api/taller', { preHandler: requiere() }, async (req, reply) => {
    const u = req.user, p = u.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const ots = await dataset(req.tenant.id, 'ots_abiertas');
    const trs = await dataset(req.tenant.id, 'ots_trabajos');
    // Siempre los materiales de la OT, nunca los del presupuesto
    const mot = await dataset(req.tenant.id, 'ots_materiales');
    const mats = materialesDeOT(mot && mot.filas);
    const trab = {}, fich = {};
    // Minutos ya fichados en la app en cada línea (todos los mecánicos)
    const hechos = {};
    for (const r of await all(`SELECT ot_id, linea_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::int AS min FROM fichajes
      WHERE tenant_id=$1 AND NOT anulado AND linea_id<>'' GROUP BY ot_id, linea_id`, [req.tenant.id])) hechos[r.ot_id + '|' + r.linea_id] = r.min;
    for (const t of (trs && trs.filas) || []) {
      (trab[t.idOT] = trab[t.idOT] || []).push({ id: t.idLinea, t: t.Trabajo, m: Number(t.Minutos) || 0, hecho: hechos[t.idOT + '|' + t.idLinea] || 0 });
      if (t.FichajeAbiertoDe) fich[t.idOT] = { de: t.FichajeAbiertoDe, desde: t.FichajeDesde };
    }
    // Notas de cada OT (las últimas 10)
    const notas = {};
    for (const n of await all(`SELECT n.id, n.ot_id, n.tipo, n.texto, n.created_at, u.nombre FROM ot_notas n LEFT JOIN users u ON u.id=n.user_id
      WHERE n.tenant_id=$1 AND n.created_at > now() - interval '120 days' ORDER BY n.created_at DESC`, [req.tenant.id])) {
      const l = notas[n.ot_id] = notas[n.ot_id] || []; if (l.length < 10) l.push({ id: Number(n.id), tipo: n.tipo, texto: n.texto, quien: n.nombre || '', cuando: n.created_at });
    }
    const verClientes = tiene(p, 'taller.ver_clientes');
    const nFotos = tiene(p, 'taller.fotos') ? await contarPorOT(req.tenant.id) : {};
    const nDocs = await docsPorOT(req.tenant.id);
    const vehs = await dataset(req.tenant.id, 'ots_vehiculos');
    const porMat = new Map(((vehs && vehs.filas) || []).map(f => [String(f.Matricula || f.MATRICULA || '').replace(/[\s-]/g, '').toUpperCase(), f]));
    const lista = ((ots && ots.filas) || [])
      .filter(o => o.Estado === '0' && !SIT_OCULTAS.includes(o.idSituacion))
      .map(o => ({ id: o.idOT, num: o.NumOT, sit: o.idSituacion, mat: o.Matricula, marca: o.Marca, modelo: o.Modelo,
        entrada: o.FechaEntrada, entrega: o.FechaPrevistaEntrega, averia: o.Averia, cliente: verClientes ? o.NombreCliente : '',
        trabajos: trab[o.idOT] || [], materiales: mats[o.idOT] || null, fichaje: fich[o.idOT] || null, fotos: nFotos[o.idOT] || 0, docs: nDocs[String(o.idOT)] || 0, vehiculo: porMat.has(String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase()) ? fichaVehiculo(porMat.get(String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase()), verClientes) : null, notas: notas[o.idOT] || [] }));
    const sits = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);
    let mecanicos = [];
    if (tiene(p, 'taller.ver_todo') && tiene(p, 'taller.ver_clientes')) {
      mecanicos = (await all("SELECT nombre, config FROM users WHERE tenant_id=$1 AND activo AND config ? 'situaciones' ORDER BY nombre", [req.tenant.id]))
        .map(m => ({ nombre: m.nombre, situaciones: sits(m.config.situaciones) })).filter(m => m.situaciones.length);
    }
    return {
      ok: true,
      actualizado: ots ? ots.recibido_en : null,
      permisos: { verTodo: tiene(p, 'taller.ver_todo'), verParados: tiene(p, 'taller.ver_parados') },
      yo: { situaciones: sits((u.config || {}).situaciones) },
      mecanicos,
      ots: lista
    };
  });

  // Notas de la OT y aviso de «coche terminado» (el mecánico avisa a oficina, con nota opcional)
  async function otAbierta(tenantId, otId) {
    const ots = await dataset(tenantId, 'ots_abiertas');
    return ((ots && ots.filas) || []).find(o => String(o.idOT) === String(otId) && o.Estado === '0') || null;
  }
  app.post('/api/taller/:ot/nota', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const texto = String((req.body || {}).texto || '').trim().slice(0, 1000);
    if (!texto) return reply.code(400).send({ ok: false, error: 'Escribe la nota' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const n = await one(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6) RETURNING id`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, ((req.user.config || {}).prueba ? '🧪 PRUEBA · ' : '') + texto]);
    await auditar(req.tenant.id, req.user.id, 'ot_nota', { ot: o.NumOT, mat: o.Matricula, texto: texto.slice(0, 120) });
    return { ok: true, id: Number(n.id) };
  });
  app.post('/api/taller/:ot/terminado', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'tiempos.fichar') && !tiene(p, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const nota = String((req.body || {}).nota || '').trim().slice(0, 1000);
    // si estaba fichando en este coche, se para
    const parado = await one(`UPDATE fichajes SET fin=now(), cierre='parada', updated_at=now() WHERE tenant_id=$1 AND user_id=$2 AND ot_id=$3 AND fin IS NULL AND NOT anulado RETURNING id`, [req.tenant.id, req.user.id, String(o.idOT)]);
    // usuario de prueba: se para su fichaje, pero ni queda «terminado» en la ficha ni se avisa a oficina
    if ((req.user.config || {}).prueba) { await auditar(req.tenant.id, req.user.id, 'ot_terminado', { ot: o.NumOT, mat: o.Matricula, nota: nota.slice(0, 120), prueba: true }); return { ok: true, parado: !!parado, prueba: true }; }
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'terminado',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, nota]);
    const veh = [o.Marca, o.Modelo].filter(Boolean).join(' ');
    const titulo = '✅ Coche terminado · ' + (o.Matricula || 'OT ' + o.NumOT);
    const detalle = req.user.nombre + ' ha terminado ' + [o.Matricula, veh, 'OT ' + o.NumOT].filter(Boolean).join(' · ') + '.' + (nota ? '\nNota: ' + nota : '') + '\nPásalo a la situación que toque en GemiCar.';
    const ref = 'term:' + o.idOT;
    const ya = await one(`UPDATE avisos SET titulo=$1, detalle=$2, updated_at=now() WHERE tenant_id=$3 AND ref=$4 AND estado='pendiente' RETURNING id`, [titulo, detalle, req.tenant.id, ref]);
    if (!ya) {
      const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado) VALUES ($1,'presupuestos','normal',$2,$3,$4,'','Taller',$5,'[]','pendiente') RETURNING id`, [req.tenant.id, titulo, detalle, (o.Matricula || '').toUpperCase(), ref]);
      notificar(req.tenant, { permiso: 'avisos.push' }, { titulo, cuerpo: detalle.slice(0, 140), url: '/#/avisos', tag: 'aviso-' + av.id }).catch(() => {});
    }
    await auditar(req.tenant.id, req.user.id, 'ot_terminado', { ot: o.NumOT, mat: o.Matricula, nota: nota.slice(0, 120) });
    return { ok: true, parado: !!parado };
  });

  // ---------- Documentos del cliente (OR, PRE, ALB, FACT de su carpeta de OneDrive) → WhatsApp, vía n8n ----------
  // Dentro de las 24 h desde el último mensaje del cliente se envía el PDF; si no, con la plantilla documento_cliente.
  const urlDocs = tenant => { const c = (tenant.config || {}).n8n || {}; return c.url ? { url: c.url.replace(/[^/]+$/, 'reyman-app-docs-cliente'), clave: c.clave || '' } : null; };
  async function pedirDocs(tenant, datos, binario = false) {
    const c = urlDocs(tenant);
    if (!c) return { ok: false, error: 'La integración con n8n no está configurada' };
    try {
      const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave }, body: JSON.stringify(Object.assign({ taller: tenant.slug }, datos)), signal: AbortSignal.timeout(binario ? 90000 : 45000) });
      const ct = r.headers.get('content-type') || '';
      if (binario && r.ok && !/json/.test(ct)) return { ok: true, datos: Buffer.from(await r.arrayBuffer()), tipo: ct || 'application/pdf' };
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) return { ok: false, error: j.error || ('n8n respondió ' + r.status) };
      return Object.assign({ ok: true }, j);
    } catch (e) { return { ok: false, error: 'No se pudo contactar con n8n' }; }
  }
  const movilOT = o => { const m = String(o.Movil || '').replace(/\D/g, ''); return !m ? '' : (m.length === 9 ? '34' + m : m); };
  const normDoc = s => String(s || '').toUpperCase().replace(/\.PDF$/, '').replace(/[^A-Z0-9]/g, '');
  async function otParaDocs(req, reply) {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) { reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' }); return null; }
    if (!String(o.CodigoCliente || '').replace(/\D/g, '')) { reply.code(400).send({ ok: false, error: 'La OT no tiene código de cliente' }); return null; }
    return o;
  }
  app.get('/api/taller/:ot/docs-cliente', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const o = await otParaDocs(req, reply); if (!o) return;
    const r = await pedirDocs(req.tenant, { accion: 'listar', cod_cliente: String(o.CodigoCliente).replace(/\D/g, '') });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    const num = (String(o.NumOT || '').match(/(\d{5,})\s*$/) || [])[1] || '';
    const pre = normDoc(o.DocPresupuesto);
    const archivos = (r.archivos || []).map(a => Object.assign({}, a, { deEstaOT: !!((num && normDoc(a.nombre).endsWith(num)) || (pre && normDoc(a.nombre) === pre)) }));
    return { ok: true, archivos, carpetas: r.carpetas || [], movil: movilOT(o), cliente: o.NombreCliente || '', num: o.NumOT || '' };
  });
  app.get('/api/taller/:ot/docs-cliente/:file/ver', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const o = await otParaDocs(req, reply); if (!o) return;
    const r = await pedirDocs(req.tenant, { accion: 'ver', cod_cliente: String(o.CodigoCliente).replace(/\D/g, ''), file_id: String(req.params.file) }, true);
    if (!r.ok || !r.datos) return reply.code(502).type('text/plain; charset=utf-8').send(r.error || 'No se pudo traer el documento');
    const nombre = String(req.query.n || 'documento.pdf').replace(/[^\w .\-]/g, '_');
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="' + nombre + '"').header('Cache-Control', 'no-store').send(r.datos);
  });
  app.post('/api/taller/:ot/docs-cliente/enviar', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const o = await otParaDocs(req, reply); if (!o) return;
    const fileId = String((req.body || {}).file_id || '').slice(0, 100);
    if (!fileId) return reply.code(400).send({ ok: false, error: 'Elige el documento' });
    const tel = movilOT(o);
    if (!tel) return reply.code(400).send({ ok: false, error: 'La OT no tiene móvil del cliente en GemiCar' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se envía nada a clientes' });
    const r = await pedirDocs(req.tenant, { accion: 'enviar', cod_cliente: String(o.CodigoCliente).replace(/\D/g, ''), file_id: fileId, telefono: tel, num_ot: o.NumOT || '', cliente: (o.NombreCliente || '') + ' (cód. ' + o.CodigoCliente + ')', quien: req.user.nombre });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    const nombre = String((req.body || {}).nombre || '').slice(0, 120);
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, '📤 Enviado al cliente por WhatsApp: ' + (nombre || 'documento') + (r.plantilla ? ' (con plantilla)' : '')]);
    await auditar(req.tenant.id, req.user.id, 'doc_cliente_enviado', { ot: o.NumOT, mat: o.Matricula, doc: nombre, plantilla: !!r.plantilla });
    return { ok: true, msg: r.msg || 'Enviado', plantilla: !!r.plantilla };
  });

  // Ingesta de datos desde n8n: CSV (texto) o { filas: [...] } o { contenido: 'csv' }
  app.post('/api/ingest/datasets/:clave', { preHandler: requiereApiKey }, async (req, reply) => {
    const clave = String(req.params.clave).replace(/\.csv$/i, '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
    if (!clave) return reply.code(400).send({ ok: false, error: 'Clave no válida' });
    const b = req.body;
    let filas;
    if (typeof b === 'string') filas = parseCsv(b);
    else if (b && Array.isArray(b.filas)) filas = b.filas;
    else if (b && typeof b.contenido === 'string') filas = parseCsv(b.contenido);
    else return reply.code(400).send({ ok: false, error: 'Envía texto CSV, {contenido} o {filas}' });
    // Horas vendidas de GemiCar (mano de obra de OT facturadas o cerradas): van a los indicadores de taller
    if (clave === 'ots_horas_vendidas') {
      const { guardarVendidas } = await import('../indicadores/routes.js');
      return { ok: true, ...await guardarVendidas(req.tenant.id, filas) };
    }
    if (clave === 'ots_materiales') {
      // Si llega sin fila de títulos, se leen las columnas en su orden fijo
      const txt = typeof b === 'string' ? b : (b && b.contenido) || '';
      if (txt && !/^\uFEFF?\s*idOT\s*;/i.test(txt)) {
        filas = String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => { const c = l.split(';'); return Object.fromEntries(CAMPOS_MATERIALES.map((k, i) => [k, (c[i] || '').trim()])); });
      }
      filas = filas.map(f => Object.fromEntries(CAMPOS_MATERIALES.map(k => [k, f[k] || ''])));
    }
    if (clave === 'presupuestos_ot') filas = filas.map(f => Object.fromEntries(CAMPOS_PRESUPUESTO.map(k => [k, f[k] || ''])));
    const antes = clave === 'ots_abiertas' ? await dataset(req.tenant.id, clave) : null;
    await q(`INSERT INTO datasets(tenant_id, clave, filas, recibido_en) VALUES ($1,$2,$3,now())
      ON CONFLICT (tenant_id, clave) DO UPDATE SET filas=EXCLUDED.filas, recibido_en=now()`, [req.tenant.id, clave, JSON.stringify(filas)]);
    let avisados = 0;
    if (clave === 'ots_abiertas' && antes) avisados = await avisarCambiosSituacion(req.tenant, antes.filas || [], filas);
    return { ok: true, filas: filas.length, avisados };
  });
}

// Cuando una OT entra en la situación de un mecánico, le llega una notificación
export async function avisarCambiosSituacion(tenant, antes, ahora) {
  const prev = new Map(antes.map(o => [o.idOT, o.idSituacion]));
  const usuarios = await all("SELECT id, config FROM users WHERE tenant_id=$1 AND activo AND config ? 'situaciones'", [tenant.id]);
  let n = 0;
  for (const o of ahora) {
    if (o.Estado !== '0' || prev.get(o.idOT) === o.idSituacion) continue;
    const para = usuarios.filter(u => (u.config.situaciones || []).map(String).includes(String(o.idSituacion))).map(u => u.id);
    if (!para.length) continue;
    n += await notificar(tenant, { userIds: para }, {
      titulo: 'Nuevo coche para ti',
      cuerpo: [o.Matricula, o.Marca, o.Modelo].filter(Boolean).join(' · ') + (o.Averia ? '\n' + o.Averia.slice(0, 100) : ''),
      url: '/#/taller', tag: 'ot-' + o.idOT
    });
  }
  return n;
}
