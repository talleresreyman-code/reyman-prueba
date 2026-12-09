// Pasar a GemiCar el cliente, el vehículo y el albarán de la OT (20/11/2026, encargo «albaranes desde la app»).
// GemiCar queda solo como facturador con Verifactu: la app tiene el trabajo hecho y lo manda como ALBARÁN; en GemiCar se
// factura con su botón. La app NUNCA crea facturas ni escribe en GemiCar: deja la petición en gemicar_albaranes y OFICINA2
// (albaran_app.ps1) la recoge cada 2 minutos, crea cliente (por NIF), coche (por matrícula), artículos que falten y el albarán
// calculado igual que GemiCar, y devuelve el resultado. Si el total de la app no coincide con el de OFICINA2, no escribe nada.
// Permiso gemicar.albaran (oficina y administración). Una petición «hecho» no se reenvía ni se cambia: se corrige en GemiCar.
import { one, q, all } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { dataset } from './routes.js';
import { reglaNif, normMatricula } from './importador.js';
import { kmEntrada, kmSalida } from './calidad.js';
import { otGemicar } from './albaran-ot.js';
import { cfgCliente, condicionesDeCliente } from './condiciones.js';
import { asciiUp } from '../materiales/gt.js';
import { configPresupuesto } from '../materiales/presupuestos.js';
import { calcular, aEscala, textoDec, DEC } from './albaran-calculo.js';
import { codigoMODe } from '../catalogo/routes.js';

export const RESULTADOS = ['hecho', 'bloqueada', 'total_distinto', 'nif_duplicado', 'matricula_duplicada', 'articulo_mo_no_existe', 'sin_lineas', 'error'];
const VIVAS = ['pendiente', 'bloqueada'];
const MIN_AVISO_BLOQUEO = 15;
const MAX_LINEAS = 100;
const TEXTO = {
  pendiente: '⏳ Pendiente de GemiCar', bloqueada: '🔒 Esperando: GemiCar está facturando o la ficha del cliente está abierta',
  total_distinto: '⚠️ No se creó: el total no cuadra con el de GemiCar', nif_duplicado: '⚠️ No se creó: hay varios clientes con ese NIF en GemiCar',
  matricula_duplicada: '⚠️ No se creó: hay varios coches con esa matrícula en GemiCar', articulo_mo_no_existe: '⚠️ No se creó: el código de mano de obra no existe en GemiCar',
  sin_lineas: '⚠️ No se creó: el albarán no tenía líneas', error: '⚠️ No se creó: error en OFICINA2', anulada: '✖ Anulada'
};
export const numeroAlbaran = r => r && r.numAlbaran != null && r.numAlbaran !== '' ? (r.serie ? r.serie + '-' : '') + r.numAlbaran : '';
export const textoEstado = (e, res) => e === 'hecho' ? '✔ Albarán ' + (numeroAlbaran(res) || 'creado') + ' en GemiCar' : TEXTO[e] || e;

const limpio = s => String(s == null ? '' : s).trim();
const corta = (s, n) => asciiUp(s).slice(0, n);
const r2txt = n => (Math.round(Number(n) * 100) / 100).toString();
const fila = r => ({
  id: r.id, estado: r.estado, texto: textoEstado(r.estado, r.resultado), creado: r.creado_en, resultado: r.resultado_en, intentos: r.intentos,
  total: r.total_esperado == null ? null : Number(r.total_esperado), albaran: numeroAlbaran(r.resultado) || null, detalle: (r.resultado || {}).detalle || '', bd: (r.resultado || {}).bd || '',
  quien: r.quien_nombre || '', fuente: r.fuente
});

// ---------- Datos de la OT ----------
async function datosOT(tenant, ref) {
  const t = tenant.id;
  ref = String(ref || '');
  const ab = (((await dataset(t, 'ots_abiertas')) || {}).filas || []).find(o => String(o.idOT) === ref) || null;
  const o = await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, ref]);
  if (!ab && !o) return null;
  // coche: el de la OT o por matrícula; siguiendo fusiones
  let v = o && o.vehiculo_id ? await one('SELECT * FROM vehiculos WHERE id=$1 AND tenant_id=$2', [o.vehiculo_id, t]) : null;
  if (!v && ab && ab.Matricula) { const m = normMatricula(ab.Matricula).matricula; if (m) v = await one('SELECT * FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND fusionado_en IS NULL AND baja_en IS NULL', [t, m]); }
  while (v && v.fusionado_en) v = await one('SELECT * FROM vehiculos WHERE id=$1 AND tenant_id=$2', [v.fusionado_en, t]);
  // cliente: el de la OT o el titular actual (la relación más reciente)
  let cid = o && o.cliente_id;
  if (!cid && v) cid = ((await one(`SELECT vc.cliente_id FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id WHERE vc.tenant_id=$1 AND vc.vehiculo_id=$2 AND vc.hasta IS NULL
    AND c.tipo <> 'sin_identificar' ORDER BY (vc.papel='titular') DESC, vc.desde DESC NULLS LAST, vc.id DESC LIMIT 1`, [t, v.id])) || {}).cliente_id;
  let c = cid ? await one('SELECT * FROM clientes WHERE id=$1 AND tenant_id=$2', [cid, t]) : null;
  while (c && c.fusionado_en) c = await one('SELECT * FROM clientes WHERE id=$1 AND tenant_id=$2', [c.fusionado_en, t]);
  const marca = v && v.marca_id ? ((await one('SELECT nombre FROM marcas WHERE id=$1', [v.marca_id])) || {}).nombre : '';
  return { ref, ab, o, v, c, marca, num: (ab && ab.NumOT) || (o ? (o.serie !== 'A' ? o.serie + '-' : '') + o.numero : ''), mat: (v && v.matricula) || normMatricula((ab && ab.Matricula) || '').matricula };
}

// Línea tal como se manda a OFICINA2: { tipo: 'MO'|'RE', codigo, descripcion, unidades, precio, dto }. Devuelve { l } o { error }.
export function limpiarLinea(x, i, codigoMO = 'MO') {
  const n = 'Línea ' + (i + 1) + ': ';
  const tipo = String((x && x.tipo) || '').toUpperCase() === 'MO' ? 'MO' : 'RE';
  let codigo = asciiUp(x && x.codigo).slice(0, 25);
  if (!codigo && tipo === 'MO') codigo = asciiUp(codigoMO) || 'MO';
  const descripcion = corta(x && x.descripcion, 100);
  if (!codigo) return { error: n + 'falta la referencia del material' };
  if (!descripcion) return { error: n + 'falta la descripción' };
  const u = aEscala(x.unidades, DEC.unidades), p = aEscala(x.precio, DEC.precio), d = aEscala(x.dto == null || x.dto === '' ? 0 : x.dto, DEC.dto);
  if (u == null || u === 0n) return { error: n + 'unidades no válidas (hasta 3 decimales, distinto de 0)' };
  if (p == null || p < 0n) return { error: n + 'precio no válido (hasta 4 decimales)' };
  if (d == null || d < 0n || d > 10000n) return { error: n + 'descuento no válido (0 a 100, hasta 2 decimales)' };
  return { l: { tipo, codigo, descripcion, unidades: Number(textoDec(x.unidades, DEC.unidades)), precio: Number(textoDec(x.precio, DEC.precio)), dto: Number(textoDec(x.dto || 0, DEC.dto)) } };
}

// Líneas propuestas, de donde haya: presupuesto rápido de la OT, líneas hechas en la app o compras + trabajos de la OT
async function fuentes(tenant, d, cond = null, preId = null) {
  const t = tenant.id, cfg = cfgCliente(configPresupuesto(tenant), cond), out = [];
  const dtoMat = cond && cond.dtoMaterial != null ? r2txt(cond.dtoMaterial) : '0';
  const codMO = asciiUp(cfg.codigoMO) || 'MO';
  if (d.o || d.num) {
    // el aceptado por el cliente; si no hay, el más reciente (los rechazados no)
    // el presupuesto elegido («🧾 Pasar a albarán» desde el presupuesto) o el aceptado por el cliente; si no hay, el más reciente (los rechazados no)
    const p = preId ? await one(`SELECT id, numero, lineas, respuesta, respuesta_evidencia FROM presupuestos_rapidos WHERE tenant_id=$1 AND id=$2 AND estado <> 'anulado'`, [t, preId])
      : await one(`SELECT id, numero, lineas, respuesta, respuesta_evidencia FROM presupuestos_rapidos WHERE tenant_id=$1 AND estado <> 'anulado' AND respuesta <> 'rechazado' AND (ot_id=$2 OR ($3 <> '' AND ot_num=$3))
      ORDER BY (respuesta='aceptado') DESC, creado_en DESC LIMIT 1`,
      [t, d.o ? d.o.id : 0, d.num || '']);
    // código MO: el de la familia del trabajo; si no, la familia que se reconozca por la descripción; si no, el general
    if (p) for (const l of p.lineas || []) if (l.tipo === 'mo' && !l.codigo_mo) l._cod = await codigoMODe(t, l.desc);
    const codDe = d => ((p && (p.lineas || []).find(l => l.desc === d && l._cod)) || {})._cod || codMO;
    // aceptado en parte desde el enlace: lo que el cliente no aceptó no va al albarán
    const noAcepta = new Set(((p && p.respuesta === 'aceptado' && (p.respuesta_evidencia || {}).no_aceptadas) || []).map(String));
    if (p && (p.lineas || []).length) out.push({ clave: 'presupuesto', nombre: 'Presupuesto nº ' + p.numero + (p.respuesta === 'aceptado' ? (noAcepta.size ? ' (aceptado en parte)' : ' (aceptado)') : ''), lineas: p.lineas.filter(l => Number(l.uds) && (l.desc || l.ref) && !noAcepta.has(String(l.uid || ''))).map(l => ({
      tipo: l.tipo === 'mo' ? 'MO' : 'RE', codigo: l.tipo === 'mo' ? (asciiUp(l.codigo_mo) || codDe(l.desc)) : asciiUp(l.ref), descripcion: corta(l.desc, 100), unidades: r2txt(l.uds), precio: r2txt(l.precio), dto: r2txt(l.dto || 0)
    })) });
  }
  if (d.o) {
    const ls = await all(`SELECT tipo, referencia, descripcion, unidades::text AS uds, precio_cent, dto_pct::text AS dto FROM ot_lineas
      WHERE tenant_id=$1 AND ot_id=$2 AND baja_en IS NULL AND origen <> 'gemicar' ORDER BY orden, id`, [t, d.o.id]);
    if (ls.length) out.push({ clave: 'ot', nombre: 'Líneas de la OT en la app', lineas: ls.map(l => ({
      tipo: l.tipo === 'mano_obra' ? 'MO' : 'RE', codigo: asciiUp(l.referencia) || (l.tipo === 'mano_obra' ? codMO : ''), descripcion: corta(l.descripcion, 100),
      unidades: textoDec(l.uds, 3) || '1', precio: (Number(l.precio_cent) / 100).toFixed(2), dto: textoDec(l.dto, 2) || '0'
    })) });
    // compras con esa OT (a PVP, sin descuento) + trabajos de la OT a su precio hora con su descuento
    const comp = await all(`SELECT l.referencia, l.descripcion, l.unidades::text AS uds, m.pvp_cent FROM albaranes_proveedor_lineas l JOIN albaranes_proveedor a ON a.id=l.albaran_id
      LEFT JOIN materiales m ON m.tenant_id=l.tenant_id AND m.codigo=upper(l.referencia)
      WHERE l.tenant_id=$1 AND l.ot_id=$2 AND l.baja_en IS NULL AND a.baja_en IS NULL AND NOT l.comentario AND l.unidades <> 0 ORDER BY a.fecha, l.id`, [t, d.o.id]);
    const trab = await all(`SELECT w.descripcion, w.minutos, f.codigo_mo FROM ot_trabajos w LEFT JOIN trabajos_catalogo x ON x.id=w.trabajo_id LEFT JOIN trabajo_familias f ON f.id=x.familia_id
      WHERE w.tenant_id=$1 AND w.ot_id=$2 AND w.estado <> 'anulado' AND w.minutos > 0 ORDER BY w.orden DESC, w.id`, [t, d.o.id]);
    for (const x of trab) if (!x.codigo_mo) x.codigo_mo = await codigoMODe(t, x.descripcion);
    if (comp.length || trab.length) out.push({ clave: 'compras', nombre: 'Piezas compradas para la OT y sus trabajos', lineas: [
      ...trab.map(x => ({ tipo: 'MO', codigo: asciiUp(x.codigo_mo) || codMO, descripcion: corta(x.descripcion, 100), unidades: r2txt(x.minutos / 60), precio: r2txt(cfg.precioHora), dto: r2txt(cfg.dtoMO || 0) })),
      ...comp.map(x => ({ tipo: 'RE', codigo: asciiUp(x.referencia), descripcion: corta(x.descripcion, 100), unidades: textoDec(x.uds, 3) || '1', precio: x.pvp_cent ? (Number(x.pvp_cent) / 100).toFixed(2) : '0', dto: dtoMat, sinPvp: !x.pvp_cent }))
    ] });
  }
  return out;
}

function clienteDe(d) {
  const c = d.c;
  if (!c) return { nif: '', nombre: corta(d.ab && d.ab.NombreCliente, 100), direccion: '', poblacion: '', cp: '', provincia: '', telefono: '', telefono2: '', email: '' };
  return { nif: c.nif || '', nombre: corta(c.nombre, 100), direccion: corta(c.direccion, 100), poblacion: corta(c.poblacion, 60), cp: limpio(c.cp).slice(0, 10), provincia: corta(c.provincia, 60),
    telefono: limpio(c.movil || c.telefono).replace(/^\+34/, ''), telefono2: c.movil && c.telefono ? limpio(c.telefono).replace(/^\+34/, '') : '', email: limpio(c.email).slice(0, 100) };
}
function vehiculoDe(d) {
  const v = d.v, ex = (v && v.datos_extra) || {};
  if (!v) return { matricula: d.mat, bastidor: '', marca: corta(d.ab && d.ab.Marca, 40), modelo: corta(d.ab && d.ab.Modelo, 60), color: '', motor: '', fechaMatriculacion: '', puertas: '', plazas: '' };
  return { matricula: v.matricula, bastidor: asciiUp(v.bastidor).slice(0, 30), marca: corta(d.marca || (d.ab && d.ab.Marca), 40), modelo: corta(v.modelo || (d.ab && d.ab.Modelo), 60), color: corta(ex.color, 30),
    motor: corta(v.motor_codigo || ex.motor, 30), fechaMatriculacion: v.fecha_matriculacion ? new Date(v.fecha_matriculacion).toISOString().slice(0, 10) : '',
    puertas: ex.puertas || '', plazas: ex.plazas || '' };
}

// Comprueba lo que manda la pantalla y monta el payload para OFICINA2
function montar(b, d, codigoMO) {
  const cl = b.cliente || {}, ve = b.vehiculo || {};
  const nr = reglaNif(cl.nif);
  if (!nr.nif) return { error: 'Falta el NIF/DNI/CIF del cliente: en GemiCar manda el NIF' };
  if (nr.estado !== 'ok' && !(nr.tipo === 'otro' && nr.nif.length >= 5)) return { error: 'El NIF ' + nr.nif + ' no es válido (revisa números y letra)' };
  const nombre = corta(cl.nombre, 100);
  if (!nombre) return { error: 'Falta el nombre del cliente' };
  const matricula = normMatricula(ve.matricula || d.mat).matricula;
  if (!matricula) return { error: 'Falta la matrícula' };
  if (d.mat && matricula !== d.mat) return { error: 'La matrícula no es la de la OT (' + d.mat + ')' };
  const lineas = [];
  const crudas = Array.isArray(b.lineas) ? b.lineas : [];
  if (!crudas.length) return { error: 'El albarán no tiene líneas' };
  if (crudas.length > MAX_LINEAS) return { error: 'Como mucho ' + MAX_LINEAS + ' líneas' };
  for (let i = 0; i < crudas.length; i++) { const x = limpiarLinea(crudas[i], i, codigoMO); if (x.error) return { error: x.error }; lineas.push(x.l); }
  const dg = aEscala(b.dtoGeneral == null || b.dtoGeneral === '' ? 0 : b.dtoGeneral, DEC.dto);
  if (dg == null || dg < 0n || dg > 10000n) return { error: 'Descuento general no válido (0 a 100)' };
  const km = b.km == null || b.km === '' ? 0 : Number(String(b.km).replace(/[.\s]/g, ''));
  if (!Number.isInteger(km) || km < 0 || km > 3000000) return { error: 'Km no válidos' };
  const dtoGeneral = Number(textoDec(b.dtoGeneral || 0, DEC.dto));
  const calc = calcular(lineas, dtoGeneral);
  const fm = limpio(ve.fechaMatriculacion);
  const ent = (x, max) => { const n = parseInt(x, 10); return Number.isInteger(n) && n > 0 && n <= max ? n : ''; };
  const payload = {
    cliente: { nif: nr.nif, nombre, direccion: corta(cl.direccion, 100), poblacion: corta(cl.poblacion, 60), cp: limpio(cl.cp).replace(/\D/g, '').slice(0, 10), provincia: corta(cl.provincia, 60),
      telefono: limpio(cl.telefono).replace(/[^\d+]/g, '').slice(0, 20), telefono2: limpio(cl.telefono2).replace(/[^\d+]/g, '').slice(0, 20), email: limpio(cl.email).slice(0, 100) },
    vehiculo: { matricula, bastidor: asciiUp(ve.bastidor).replace(/\s/g, '').slice(0, 30), marca: corta(ve.marca, 40), modelo: corta(ve.modelo, 60), color: corta(ve.color, 30), motor: corta(ve.motor, 30),
      fechaMatriculacion: /^\d{4}-\d{2}-\d{2}$/.test(fm) ? fm : '', puertas: ent(ve.puertas, 9), plazas: ent(ve.plazas, 99) },
    km, dtoGeneral, observaciones: corta(b.observaciones, 250), lineas, totalEsperado: calc.total
  };
  // OT de GemiCar («1-A-261519»): OFICINA2 la busca y, si es del mismo coche, la pone en Albaranes.idOT
  // d.ref es el idOT de GemiCar (46649); el número de la OT («1-A-261519») viene en d.num
  const ot = otGemicar(d.num) || (d.o && d.o.serie && d.o.numero ? otGemicar('1-' + d.o.serie + '-' + d.o.numero) : null);
  if (ot) payload.ot = ot;
  return { payload, calc };
}

// Estado de la última petición de cada OT (para la lista del taller)
export async function estadoAlbaranPorOT(tenantId) {
  const out = {};
  for (const r of await all(`SELECT DISTINCT ON (ot_ref) ot_ref, id, estado, resultado, creado_en, resultado_en, total_esperado FROM gemicar_albaranes
    WHERE tenant_id=$1 AND ot_ref <> '' AND estado <> 'anulada' ORDER BY ot_ref, creado_en DESC`, [tenantId]))
    out[r.ot_ref] = { id: r.id, estado: r.estado, texto: textoEstado(r.estado, r.resultado), albaran: numeroAlbaran(r.resultado) || null, creado: r.creado_en, resultado: r.resultado_en };
  return out;
}

async function avisar(tenant, p, titulo, detalle) {
  await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,$4,'','Taller',$5,'[]','pendiente') RETURNING id`,
    [tenant.id, titulo, detalle, p.matricula || '', 'galb:' + p.id]).catch(() => null);
  if (p.quien) notificar(tenant, { userIds: [p.quien] }, { titulo, cuerpo: detalle.slice(0, 140), url: '/#/taller/ot/' + encodeURIComponent(p.ot_ref), tag: 'galb-' + p.id }).catch(() => {});
}

// Hecho: el número de albarán en la OT de la app y los id de GemiCar en las fichas (solo si el NIF es el de la ficha)
async function guardarHecho(tenant, p, r) {
  const t = tenant.id;
  const alb = { id: r.idAlbaran ?? null, serie: r.serie || '', num: r.numAlbaran ?? null, total: r.total ?? null, peticion: p.id, en: new Date().toISOString() };
  if (p.ot_id) await q(`UPDATE ots SET albaranes_gemicar = albaranes_gemicar || $3::jsonb, modificado_en=now() WHERE id=$1 AND tenant_id=$2 AND NOT (albaranes_gemicar @> $4::jsonb)`,
    [p.ot_id, t, JSON.stringify([alb]), JSON.stringify([{ peticion: p.id }])]);
  const nifEnviado = reglaNif((p.payload.cliente || {}).nif).nif;
  if (p.cliente_id && r.idCliente != null) {
    const c = await one('SELECT nif FROM clientes WHERE id=$1 AND tenant_id=$2', [p.cliente_id, t]);
    if (c && (!c.nif || reglaNif(c.nif).nif === nifEnviado))
      await q(`UPDATE clientes SET gemicar = gemicar || $3::jsonb WHERE id=$1 AND tenant_id=$2`, [p.cliente_id, t, JSON.stringify({ idCliente: r.idCliente, codigo: r.codigoCliente ?? null, bd: r.bd || '' })]);
  }
  if (p.vehiculo_id && r.idVehiculo != null)
    await q(`UPDATE vehiculos SET datos_extra = datos_extra || jsonb_build_object('gemicar', $3::jsonb) WHERE id=$1 AND tenant_id=$2`, [p.vehiculo_id, t, JSON.stringify({ idVehiculo: r.idVehiculo, bd: r.bd || '' })]);
}

export function registrarAlbaranGemicar(app) {
  // Propuesta para la pantalla: cliente, coche, km, líneas posibles y peticiones anteriores de esta OT
  app.get('/api/taller/:ot/albaran', { preHandler: requiere('gemicar.albaran') }, async (req, reply) => {
    const d = await datosOT(req.tenant, req.params.ot);
    if (!d) return reply.code(404).send({ ok: false, error: 'No encuentro esa OT' });
    const t = req.tenant.id;
    const ent = d.ab ? await kmEntrada(t, d.ab).catch(() => null) : (d.o && d.o.km) || null;
    const sal = d.ab ? await kmSalida(t, d.ab, ent).catch(() => null) : null;
    const hist = await all(`SELECT g.*, u.nombre AS quien_nombre FROM gemicar_albaranes g LEFT JOIN users u ON u.id=g.quien WHERE g.tenant_id=$1 AND g.ot_ref=$2 ORDER BY g.creado_en DESC LIMIT 10`, [t, d.ref]);
    // líneas de albarán que ya tiene esta OT en GemiCar (las trae el importador): pasar otro albarán lo facturaría dos veces
    const yaGem = d.o ? Number((await one(`SELECT count(*)::int AS n FROM ot_lineas WHERE tenant_id=$1 AND ot_id=$2 AND origen='gemicar' AND origen_id LIKE 'alb:%' AND baja_en IS NULL`, [t, d.o.id])).n) : 0;
    const cond = d.c ? await condicionesDeCliente(t, d.c.id).catch(() => null) : null;
    const cfg = cfgCliente(configPresupuesto(req.tenant), cond);
    return {
      ok: true, ot: { ref: d.ref, num: d.num, matricula: d.mat }, cliente: clienteDe(d), clienteApp: !!d.c, vehiculo: vehiculoDe(d),
      km: (sal && sal.km) || ent || '', kmFuente: sal ? sal.fuente : ent ? 'entrada' : '', fuentes: await fuentes(req.tenant, d, cond, /^\d+$/.test(String((req.query || {}).pre || '')) ? Number(req.query.pre) : null), codigoMO: asciiUp(cfg.codigoMO) || 'MO', precioHora: Number(cfg.precioHora) || 0,
      dtoMO: Number(cfg.dtoMO) || 0, dtoMaterial: cond && cond.dtoMaterial != null ? Number(cond.dtoMaterial) : 0, condiciones: cond,
      yaEnGemicar: yaGem, viva: (hist.find(h => VIVAS.includes(h.estado)) && fila(hist.find(h => VIVAS.includes(h.estado)))) || null,
      hecho: hist.some(h => h.estado === 'hecho'), historial: hist.map(fila),
      borrador: await one(`SELECT b.datos, b.actualizado, u.nombre AS quien FROM borradores b LEFT JOIN users u ON u.id=b.user_id WHERE b.tenant_id=$1 AND b.tipo='albaran' AND b.ref=$2`, [t, String(req.params.ot)]).catch(() => null)
    };
  });

  // Borrador del albarán (24/11/2026): se guarda solo mientras se prepara, para seguir más adelante o en otro dispositivo
  app.put('/api/taller/:ot/albaran/borrador', { preHandler: requiere('gemicar.albaran') }, async (req, reply) => {
    const b = req.body || {};
    if (!Array.isArray(b.lineas) || b.lineas.length > 200) return reply.code(400).send({ ok: false, error: 'Borrador no válido' });
    const datos = { lineas: b.lineas, fuente: String(b.fuente || 'mano').slice(0, 40), campos: b.campos && typeof b.campos === 'object' ? b.campos : {} };
    if (JSON.stringify(datos).length > 200000) return reply.code(400).send({ ok: false, error: 'Borrador demasiado grande' });
    const r = await one(`INSERT INTO borradores(tenant_id, tipo, ref, datos, user_id, actualizado) VALUES ($1,'albaran',$2,$3,$4,now())
      ON CONFLICT (tenant_id, tipo, ref) DO UPDATE SET datos=EXCLUDED.datos, user_id=EXCLUDED.user_id, actualizado=now() RETURNING actualizado`,
      [req.tenant.id, String(req.params.ot), JSON.stringify(datos), req.user.id]);
    return { ok: true, actualizado: r.actualizado };
  });
  app.delete('/api/taller/:ot/albaran/borrador', { preHandler: requiere('gemicar.albaran') }, async req => {
    await q("DELETE FROM borradores WHERE tenant_id=$1 AND tipo='albaran' AND ref=$2", [req.tenant.id, String(req.params.ot)]);
    return { ok: true };
  });

  app.post('/api/taller/:ot/albaran', { preHandler: requiere('gemicar.albaran') }, async (req, reply) => {
    if (await (await import('./routes.js')).gemicarApagado(req.tenant.id)) return reply.code(409).send({ ok: false, error: 'GemiCar está apagado: el albarán y la factura se hacen en la app (Facturación)' });
    const b = req.body || {};
    // OT de la app (23/11/2026): las reales pasan el albarán a GemiCar sin OT enlazada (no existe allí) y se facturan con su botón; las de prueba, no
    if (Number(req.params.ot) >= 900000000) {
      const oa = await one('SELECT prueba FROM ots WHERE id=$1 AND tenant_id=$2', [Number(req.params.ot) - 900000000, req.tenant.id]);
      if (!oa || oa.prueba) return reply.code(400).send({ ok: false, error: 'Es una OT de prueba de la app: no se pasa a GemiCar' });
    }
    const d = await datosOT(req.tenant, req.params.ot);
    if (!d) return reply.code(404).send({ ok: false, error: 'No encuentro esa OT' });
    const t = req.tenant.id;
    const m = montar(b, d, configPresupuesto(req.tenant).codigoMO);
    if (m.error) return reply.code(400).send({ ok: false, error: m.error });
    if (b.totalVisto != null && String(b.totalVisto) !== m.calc.total) return reply.code(409).send({ ok: false, error: 'El total ha cambiado (' + m.calc.total + ' €). Revisa las líneas y vuelve a enviar', total: m.calc.total });
    if (await one(`SELECT id FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 AND estado = ANY($3)`, [t, d.ref, VIVAS]))
      return reply.code(409).send({ ok: false, error: 'Ya hay un albarán de esta OT esperando a GemiCar. Anúlalo antes de mandar otro' });
    if (!b.otro && await one(`SELECT id FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 AND estado='hecho'`, [t, d.ref]))
      return reply.code(409).send({ ok: false, confirmar: 'otro', error: 'Esta OT ya tiene un albarán creado desde la app en GemiCar. ¿Seguro que quieres crear otro?' });
    const yaGem = d.o ? Number((await one(`SELECT count(*)::int AS n FROM ot_lineas WHERE tenant_id=$1 AND ot_id=$2 AND origen='gemicar' AND origen_id LIKE 'alb:%' AND baja_en IS NULL`, [t, d.o.id])).n) : 0;
    if (yaGem && !b.confirmarGemicar)
      return reply.code(409).send({ ok: false, confirmar: 'gemicar', error: 'Esta OT ya tiene ' + yaGem + ' líneas de albarán hechas en GemiCar. Si pasas otro, se facturaría dos veces. ¿Seguro?' });
    if (!b.confirmarFactura) {
      const { yaFacturadas } = await import('../facturacion/emision.js');
      const fa = (await yaFacturadas(req.tenant, [d.ref], 'prod').catch(() => [])).filter(x => x.startsWith('la factura'));
      if (fa.length) return reply.code(409).send({ ok: false, confirmar: 'factura', error: 'Esta OT ya está facturada en la app (' + fa.join(', ') + '). Si la pasas a GemiCar, se facturaría dos veces. ¿Seguro?' });
    }
    const fuente = ['presupuesto', 'ot', 'compras', 'mano'].includes(b.fuente) ? b.fuente : 'mano';
    let r;
    try {
      r = await one(`INSERT INTO gemicar_albaranes(tenant_id, ot_id, ot_ref, ot_num, matricula, cliente_id, vehiculo_id, fuente, payload, total_esperado, quien)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [t, d.o ? d.o.id : null, d.ref, d.num || '', m.payload.vehiculo.matricula, d.c ? d.c.id : null, d.v ? d.v.id : null, fuente, JSON.stringify(m.payload), m.calc.total, req.user.id]);
    } catch (e) {
      if (String(e.code) === '23505') return reply.code(409).send({ ok: false, error: 'Ya hay un albarán de esta OT esperando a GemiCar' });
      throw e;
    }
    await auditar(t, req.user.id, 'gemicar_albaran_pedir', { id: r.id, ot: d.num, mat: m.payload.vehiculo.matricula, nif: m.payload.cliente.nif, lineas: m.payload.lineas.length, total: m.calc.total, fuente, otro: !!b.otro, yaEnGemicar: yaGem });
    await q("DELETE FROM borradores WHERE tenant_id=$1 AND tipo='albaran' AND ref=$2", [t, String(req.params.ot)]).catch(() => {});
    return { ok: true, id: r.id, total: m.calc.total, msg: 'Enviado. OFICINA2 lo crea en GemiCar en un par de minutos' };
  });

  // Calcular (la pantalla enseña el mismo total que se enviará)
  app.post('/api/taller/albaran/calcular', { preHandler: requiere('gemicar.albaran') }, async (req, reply) => {
    const b = req.body || {}, cod = configPresupuesto(req.tenant).codigoMO, ls = [];
    const crudas = Array.isArray(b.lineas) ? b.lineas.slice(0, MAX_LINEAS) : [];
    for (let i = 0; i < crudas.length; i++) { const x = limpiarLinea(crudas[i], i, cod); if (x.error) return reply.code(400).send({ ok: false, error: x.error }); ls.push(x.l); }
    try { return { ok: true, ...calcular(ls, b.dtoGeneral || 0) }; } catch (e) { return reply.code(400).send({ ok: false, error: e.message }); }
  });

  // Anular una petición que aún no se ha creado en GemiCar
  app.post('/api/gemicar/albaranes/:id/anular', { preHandler: requiere('gemicar.albaran') }, async (req, reply) => {
    if (!/^\d{1,9}$/.test(String(req.params.id))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const r = await one(`UPDATE gemicar_albaranes SET estado='anulada', resultado_en=now(), resultado = resultado || jsonb_build_object('detalle', 'Anulada por ' || $3::text)
      WHERE id=$1 AND tenant_id=$2 AND estado = ANY($4) RETURNING id, ot_num, matricula`, [req.params.id, req.tenant.id, req.user.nombre, VIVAS]);
    if (!r) return reply.code(409).send({ ok: false, error: 'Ya no está pendiente' });
    await auditar(req.tenant.id, req.user.id, 'gemicar_albaran_resultado', { id: r.id, ot: r.ot_num, mat: r.matricula, resultado: 'anulada' });
    return { ok: true };
  });

  // ---------- OFICINA2 (albaran_app.ps1), con su propia clave x-api-key (oficina2-albaranes) ----------
  app.get('/api/ingest/gemicar/albaranes/pendientes', { preHandler: requiereApiKey }, async req => {
    const filas = await all(`SELECT id, payload FROM gemicar_albaranes WHERE tenant_id=$1 AND estado = ANY($2) ORDER BY creado_en LIMIT 20`, [req.tenant.id, VIVAS]);
    return { ok: true, pendientes: filas.map(r => ({ id: r.id, ...r.payload })) };
  });

  app.post('/api/ingest/gemicar/albaranes/:id/resultado', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body || {};
    const res = String(b.resultado || b.estado || '').trim();
    if (!RESULTADOS.includes(res)) return reply.code(400).send({ ok: false, error: 'Resultado no válido' });
    if (!/^\d{1,9}$/.test(String(req.params.id))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const p = await one('SELECT * FROM gemicar_albaranes WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!p) return reply.code(404).send({ ok: false, error: 'No existe' });
    const txt = (v, n) => v == null ? null : String(v).slice(0, n);
    const intOr = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    const r = {
      idAlbaran: intOr(b.idAlbaran), serie: txt(b.serie, 10) || '', numAlbaran: b.numAlbaran == null || b.numAlbaran === '' ? null : txt(b.numAlbaran, 20), total: intOr(b.total),
      idCliente: intOr(b.idCliente), codigoCliente: txt(b.codigoCliente, 20), idVehiculo: intOr(b.idVehiculo), clienteNuevo: !!b.clienteNuevo,
      detalle: String(b.detalle || '').slice(0, 1000), bd: String(b.bd || '').slice(0, 40),
      idOT: intOr(b.idOT), otNota: txt(b.otNota, 200) || ''
    };
    // una petición hecha no se cambia nunca (el albarán ya está en GemiCar)
    if (p.estado === 'hecho') return { ok: true, ignorada: true };
    const viva = VIVAS.includes(p.estado);
    // anulada: solo cuenta si OFICINA2 la creó de verdad (la había recogido antes de anularse)
    if (!viva && res !== 'hecho') return { ok: true, ignorada: true };
    const quien = p.quien;
    const mat = p.matricula || 'OT ' + p.ot_num;
    if (res === 'bloqueada') {
      const x = await one(`UPDATE gemicar_albaranes SET estado='bloqueada', intentos=intentos+1, ultimo_intento=now(), resultado=$2 WHERE id=$1 RETURNING *`, [p.id, JSON.stringify(r)]);
      if (!x.avisado_en && Date.now() - new Date(x.creado_en).getTime() >= MIN_AVISO_BLOQUEO * 60e3) {
        await q('UPDATE gemicar_albaranes SET avisado_en=now() WHERE id=$1', [p.id]);
        await avisar(req.tenant, x, '🔒 Albarán esperando a GemiCar · ' + mat,
          'El albarán de la OT ' + p.ot_num + ' (' + p.matricula + ') lleva ' + MIN_AVISO_BLOQUEO + ' minutos sin poder crearse: ' + (r.detalle || 'GemiCar está ocupado') + '.\nSe crea solo en cuanto termine la facturación o se cierre la ficha del cliente en GemiCar.');
      }
      return { ok: true, estado: 'bloqueada' };
    }
    if (!viva) r.detalle = 'Creado aunque estaba anulada. ' + r.detalle;
    await q(`UPDATE gemicar_albaranes SET estado=$2, intentos=intentos+1, ultimo_intento=now(), resultado_en=now(), resultado=$3 WHERE id=$1`, [p.id, res, JSON.stringify(r)]);
    await auditar(req.tenant.id, quien, 'gemicar_albaran_resultado', { id: p.id, ot: p.ot_num, mat: p.matricula, resultado: res, albaran: numeroAlbaran(r) || null, total: r.total, esperado: Number(p.total_esperado), clienteNuevo: r.clienteNuevo, bd: r.bd, detalle: r.detalle.slice(0, 200) });
    if (res === 'hecho') {
      await guardarHecho(req.tenant, p, r);
      import('../archivo/documentos.js').then(m => m.emitirAlbaran(req.tenant, null, p.id)).catch(() => {});   // PDF del albarán y copia en la carpeta del cliente
      if (quien) notificar(req.tenant, { userIds: [quien] }, { titulo: '✔ Albarán ' + (numeroAlbaran(r) || '') + ' en GemiCar · ' + mat, cuerpo: 'Ya se puede facturar en GemiCar. Total ' + (r.total != null ? r.total : p.total_esperado) + ' €' + (r.otNota ? '. ' + r.otNota : ''), url: '/#/taller/ot/' + encodeURIComponent(p.ot_ref), tag: 'galb-' + p.id }).catch(() => {});
    } else {
      await avisar(req.tenant, p, '⚠️ Albarán no creado en GemiCar · ' + mat,
        'OT ' + p.ot_num + ' (' + p.matricula + '): ' + textoEstado(res).replace(/^⚠️ /, '') + '.' + (r.detalle ? '\n' + r.detalle : '') + '\nCorrígelo y vuelve a pasarlo desde la ficha de la OT.');
    }
    return { ok: true, estado: res };
  });
}

// Para la facturación de la app: datos de la OT, líneas propuestas, cliente y coche
export { datosOT, fuentes, clienteDe, vehiculoDe };
