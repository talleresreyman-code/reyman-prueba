// Clientes y coches (25/11/2026, José: «una pestaña abajo para ver el historial de clientes y vehículos de manera rápida»).
// Buscador único por matrícula, nombre, nº de cliente, NIF, teléfono o bastidor. Del coche se abre su historial (el mismo
// de la OT, /api/vehiculos/historial); del cliente, sus datos y sus coches. Solo lectura: para cambiar datos, la ficha (Datos).
import { all, one } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { registrarDocumentos } from './documentos.js';
import { registrarLlamadas, llamadasDeCliente } from './llamadas.js';
import { registrarTelefono } from './telefono.js';
import { registrarAgendaFijos } from './agenda-fijos.js';
import { registrarEventosFijos } from './eventos-fijos.js';

export const modulo = { id: 'clientes', titulo: 'Clientes y coches', corto: 'Clientes', icono: 'people', orden: 20.5, menu: true, permisos: ['taller.ver_clientes'] };   // con datos del cliente: oficina y administración, no los mecánicos

const normMat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const VEH = `SELECT v.id, v.matricula, v.bastidor, trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,'')) AS vehiculo, v.km_ultimo,
    (SELECT c.nombre FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id WHERE vc.tenant_id=v.tenant_id AND vc.vehiculo_id=v.id AND vc.papel='titular' AND vc.hasta IS NULL ORDER BY vc.id DESC LIMIT 1) AS titular,
    (SELECT max(o.entrada) FROM ots o WHERE o.tenant_id=v.tenant_id AND o.vehiculo_id=v.id) AS ultima,
    (SELECT count(*)::int FROM ots o WHERE o.tenant_id=v.tenant_id AND o.vehiculo_id=v.id AND o.estado <> 'anulada') AS visitas
  FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.baja_en IS NULL AND v.fusionado_en IS NULL`;
// 04/12/2026: lista en columnas (Clientes y coches): más datos del coche y de su titular para elegir columnas
const VEHX = `SELECT v.id, v.matricula, v.bastidor, trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,'')) AS vehiculo, v.km_ultimo,
    coalesce(m.nombre,'') AS marca, coalesce(v.modelo,'') AS modelo, coalesce(v.version,'') AS version, coalesce(v.motor_codigo,'') AS motor, coalesce(v.combustible,'') AS combustible,
    v.fecha_matriculacion, v.ultima_itv, v.proxima_itv, v.alta_en,
    t.nombre AS titular, t.id AS cli_id, t.codigo AS cli_codigo, t.nif AS cli_nif, t.movil AS cli_movil, t.telefono AS cli_telefono, t.email AS cli_email, t.poblacion AS cli_poblacion, t.tipo AS cli_tipo,
    o.ultima, o.primera, o.visitas, ab.num AS ot_abierta
  FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id
  LEFT JOIN LATERAL (SELECT c.* FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id WHERE vc.tenant_id=v.tenant_id AND vc.vehiculo_id=v.id AND vc.papel='titular' AND vc.hasta IS NULL ORDER BY vc.id DESC LIMIT 1) t ON true
  LEFT JOIN LATERAL (SELECT max(o.entrada) AS ultima, min(o.entrada) AS primera, count(*) FILTER (WHERE o.estado <> 'anulada')::int AS visitas FROM ots o WHERE o.tenant_id=v.tenant_id AND o.vehiculo_id=v.id) o ON true
  LEFT JOIN LATERAL (SELECT (CASE WHEN o.serie IS NULL OR o.serie='APP' THEN 'APP-' ELSE '1-' || o.serie || '-' END) || o.numero AS num FROM ots o WHERE o.tenant_id=v.tenant_id AND o.vehiculo_id=v.id AND o.estado='abierta' ORDER BY o.entrada DESC NULLS LAST LIMIT 1) ab ON true
  WHERE v.tenant_id=$1 AND v.baja_en IS NULL AND v.fusionado_en IS NULL`;
const dia10 = d => d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : '';
const verVehX = v => ({ id: Number(v.id), matricula: v.matricula, vehiculo: v.vehiculo || '', titular: v.titular || '', ultima: v.ultima, primera: v.primera, visitas: Number(v.visitas) || 0,
  km: v.km_ultimo ? Number(v.km_ultimo) : null, bastidor: v.bastidor || '', marca: v.marca, modelo: v.modelo, version: v.version, motor: v.motor, combustible: v.combustible,
  matriculacion: dia10(v.fecha_matriculacion), ultimaItv: dia10(v.ultima_itv), proximaItv: dia10(v.proxima_itv), alta: v.alta_en,
  cliId: v.cli_id ? Number(v.cli_id) : null, cliCodigo: v.cli_codigo || '', nif: v.cli_nif || '', movil: v.cli_movil || '', telefono: v.cli_telefono || '', email: v.cli_email || '', poblacion: v.cli_poblacion || '', cliTipo: v.cli_tipo || '',
  otAbierta: v.ot_abierta || '' });
const verVeh = v => ({ id: Number(v.id), matricula: v.matricula, vehiculo: v.vehiculo || '', titular: v.titular || '', ultima: v.ultima, visitas: Number(v.visitas) || 0, km: v.km_ultimo ? Number(v.km_ultimo) : null, bastidor: v.bastidor || '' });
const verCli = c => ({ id: Number(c.id), codigo: c.codigo || '', nombre: c.nombre || '', nif: c.nif || '', movil: c.movil || '', telefono: c.telefono || '', email: c.email || '', coches: Number(c.coches) || 0, ultima: c.ultima || null });
const CLI = `SELECT c.*, (SELECT count(DISTINCT vc.vehiculo_id)::int FROM vehiculo_clientes vc WHERE vc.tenant_id=c.tenant_id AND vc.cliente_id=c.id AND vc.hasta IS NULL) AS coches,
    (SELECT max(o.entrada) FROM ots o WHERE o.tenant_id=c.tenant_id AND o.cliente_id=c.id) AS ultima
  FROM clientes c WHERE c.tenant_id=$1 AND c.fusionado_en IS NULL AND c.baja_en IS NULL`;

export async function buscar(t, q, n) {
  q = String(q || '').trim();
  const lim = [25, 50, 100, 200].includes(Number(n)) ? Number(n) : 25;
  if (q.length < 2) {
    // sin búsqueda: los últimos coches que han pasado por el taller (25, 50, 100 o 200)
    const vs = await all(VEHX + ` AND o.ultima IS NOT NULL ORDER BY o.ultima DESC NULLS LAST LIMIT ${lim}`, [t]);
    return { recientes: true, vehiculos: vs.map(verVehX), clientes: [] };
  }
  const mat = normMat(q), dig = q.replace(/\D/g, ''), like = '%' + q.replace(/[%_]/g, '') + '%';
  const vs = mat.length >= 2 ? await all(VEHX + ` AND (v.matricula LIKE $2 OR upper(coalesce(v.bastidor,'')) LIKE $2 OR upper(v.campos::text) LIKE $2) ORDER BY (v.matricula = $3) DESC, o.ultima DESC NULLS LAST LIMIT ${Math.max(20, lim)}`, [t, '%' + mat + '%', mat]) : [];
  const cs = await all(CLI + ` AND (c.nombre ILIKE $2 OR c.nombre_comercial ILIKE $2 OR c.nif ILIKE $2 OR c.campos::text ILIKE $2 OR c.codigo = $3 OR ($4 <> '' AND (c.movil LIKE '%'||$4 OR c.telefono LIKE '%'||$4)))
    ORDER BY ultima DESC NULLS LAST, c.nombre LIMIT 20`, [t, like, q.toUpperCase(), dig.length >= 6 ? dig.slice(-9) : '']);
  // coches de los clientes encontrados por nombre (si no se buscó por matrícula)
  return { recientes: false, vehiculos: vs.map(verVehX), clientes: cs.map(verCli) };
}

export async function cliente(t, id) {
  const c = await one(CLI + ' AND c.id=$2', [t, id]);
  if (!c) return null;
  const vs = await all(VEH + ` AND v.id IN (SELECT vc.vehiculo_id FROM vehiculo_clientes vc WHERE vc.tenant_id=$1 AND vc.cliente_id=$2) ORDER BY ultima DESC NULLS LAST`, [t, id]);
  const antes = new Set((await all(`SELECT vehiculo_id FROM vehiculo_clientes WHERE tenant_id=$1 AND cliente_id=$2 AND hasta IS NOT NULL
    AND vehiculo_id NOT IN (SELECT vehiculo_id FROM vehiculo_clientes WHERE tenant_id=$1 AND cliente_id=$2 AND hasta IS NULL)`, [t, id])).map(x => Number(x.vehiculo_id)));
  const ots = await all(`SELECT o.serie, o.numero, o.entrada, o.estado, v.matricula, o.averia FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id
    WHERE o.tenant_id=$1 AND o.cliente_id=$2 AND o.estado <> 'anulada' ORDER BY o.entrada DESC NULLS LAST LIMIT 30`, [t, id]);
  const tels = [c.movil, c.telefono].map(x => String(x || '').replace(/\D/g, '').slice(-9)).filter(x => x.length === 9);
  const llamadas = await llamadasDeCliente(t, id, tels).catch(() => []);
  return { ...verCli(c), llamadas, direccion: [c.direccion, c.cp, c.poblacion].filter(Boolean).join(', '), observaciones: c.observaciones || '',
    vehiculos: vs.map(v => ({ ...verVeh(v), anterior: antes.has(Number(v.id)) })),
    ots: ots.map(o => ({ ot: (o.serie !== 'A' ? o.serie + '-' : '') + o.numero, entrada: o.entrada, estado: o.estado, matricula: o.matricula || '', averia: o.averia || '' })) };
}

export function registrar(app) {
  registrarDocumentos(app);
  registrarLlamadas(app);
  registrarTelefono(app);
  registrarAgendaFijos(app);
  registrarEventosFijos(app);
  const pre = { preHandler: requiere() };
  const ok = req => tiene(req.user.permisos, 'taller.ver_clientes');
  app.get('/api/clientes/buscar', pre, async (req, reply) => {
    if (!ok(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    return { ok: true, editar: tiene(req.user.permisos, 'taller.recepcion') || tiene(req.user.permisos, 'citas.gestionar'), ...(await buscar(req.tenant.id, (req.query || {}).q, (req.query || {}).n)) };
  });
  app.get('/api/clientes/:id(^\\d+$)', pre, async (req, reply) => {
    if (!ok(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const c = await cliente(req.tenant.id, Number(req.params.id));
    return c ? { ok: true, cliente: c } : reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
  });
}
