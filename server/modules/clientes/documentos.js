// Documentos de un cliente o de un coche (26/11/2026, José: «desde la pestaña de clientes y coches tengo que poder consultar
// todos los documentos: OT, PRE, ALB, FACT, informes de Autel…»). Junta lo que ya existía por OT:
//  · cada OT del coche o del cliente, con sus documentos (los mismos de «🖨️ Documentos» de la OT: /api/taller/:ref/imprimibles)
//  · la carpeta del cliente en OneDrive (PDF de OR, presupuestos, albaranes y facturas de GemiCar) a través de n8n
//  · los informes de diagnosis de Autel del coche (OneDrive INFORMES AUTEL, por OT y por bastidor) a través de n8n
// Solo lectura. Permiso: taller.ver_clientes (oficina y administración); la carpeta de OneDrive, además taller.docs_enviar.
import { all, one } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { pedirDocs, autelOT, pdfAutel } from '../taller/routes.js';
import { facturasGemicarDe, emitirFacturaGC } from '../archivo/documentos.js';
import { servir } from '../archivo/emitir.js';

const APP_BASE = 900000000;
const normMat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const refDe = o => o.origen === 'app' ? String(APP_BASE + Number(o.id)) : String(o.origen_id || '');
const numTxt = o => (o.serie && o.serie !== 'A' ? o.serie + '-' : '') + o.numero;
const puedeFacturas = p => tiene(p, 'taller.docs_enviar') || tiene(p, 'economia.ver') || tiene(p, 'archivo.ver');
const normDoc = s => String(s || '').toUpperCase().replace(/\.PDF$/, '').replace(/[^A-Z0-9]/g, '');

async function otsDe(t, { vehiculoId = null, clienteId = null }) {
  return all(`SELECT o.id, o.origen, o.origen_id, o.serie, o.numero, o.entrada, o.estado, o.averia, v.matricula, v.bastidor
    FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id
    WHERE o.tenant_id=$1 AND o.estado <> 'anulada' AND ${vehiculoId ? 'o.vehiculo_id=$2' : 'o.cliente_id=$2'}
    ORDER BY o.entrada DESC NULLS LAST, o.id DESC LIMIT 60`, [t, vehiculoId || clienteId]);
}

export function registrarDocumentos(app) {
  const pre = { preHandler: requiere() };
  const puede = req => tiene(req.user.permisos, 'taller.ver_clientes');

  // Índice: OT (con su referencia para pedir sus documentos), y la carpeta del cliente en OneDrive
  app.get('/api/clientes/documentos', pre, async (req, reply) => {
    if (!puede(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, qs = req.query || {};
    let veh = null, cli = null, codigos = [];
    if (qs.mat) {
      veh = await one('SELECT id, matricula, bastidor FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND fusionado_en IS NULL ORDER BY baja_en NULLS FIRST LIMIT 1', [t, normMat(qs.mat)]);
      if (!veh) return reply.code(404).send({ ok: false, error: 'Ese coche no está en la app' });
      codigos = (await all(`SELECT DISTINCT c.codigo FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id WHERE vc.tenant_id=$1 AND vc.vehiculo_id=$2 AND c.codigo <> ''
        UNION SELECT DISTINCT c.codigo FROM ots o JOIN clientes c ON c.id=o.cliente_id WHERE o.tenant_id=$1 AND o.vehiculo_id=$2 AND c.codigo <> ''`, [t, veh.id])).map(x => x.codigo);
    } else if (qs.cliente) {
      cli = await one('SELECT id, codigo, nombre FROM clientes WHERE tenant_id=$1 AND id=$2', [t, Number(qs.cliente) || 0]);
      if (!cli) return reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
      if (cli.codigo) codigos = [cli.codigo];
    } else return reply.code(400).send({ ok: false, error: 'Falta el coche o el cliente' });
    const ots = await otsDe(t, { vehiculoId: veh && veh.id, clienteId: cli && cli.id });
    const nums = new Set(ots.map(o => String(o.numero)));
    // carpeta del cliente en OneDrive (documentos de GemiCar): solo quien puede enviar documentos
    let onedrive = null;
    if (tiene(req.user.permisos, 'taller.docs_enviar') && codigos.length) {
      onedrive = { archivos: [], errores: [] };
      for (const cod of codigos.slice(0, 4)) {
        const c = String(cod).replace(/\D/g, ''); if (!c) continue;
        const r = await pedirDocs(req.tenant, { accion: 'listar', cod_cliente: c });
        if (!r.ok) { onedrive.errores.push(r.error); continue; }
        for (const a of r.archivos || []) {
          const n = normDoc(a.nombre), m = [...nums].find(x => x.length >= 4 && n.endsWith(x));
          onedrive.archivos.push({ id: a.id, nombre: a.nombre, tipo: a.tipo || 'OTRO', fecha: a.fecha || null, bytes: a.bytes || 0, cod: c, ot: m || '', deEste: !veh || !!m });
        }
      }
      onedrive.archivos.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
    }
    // facturas de GemiCar con el diseño del taller (27/11/2026): las de los últimos días y el histórico del cierre
    const facturas = puedeFacturas(req.user.permisos)
      ? (await facturasGemicarDe(t, veh ? { matricula: veh.matricula } : { clienteId: cli.id, codigos }, { conLineas: false })).slice(0, 200)
        .map(x => ({ id: x.id, numero: x.numero, fecha: x.fecha, total: x.total, ot: x.cab.NumOrden ? String(x.cab.NumOrden) : '', matricula: x.cab.Matricula || '', cliente: veh ? String(x.cab.Cliente || '').trim() : '' }))
      : null;
    return { ok: true, matricula: veh ? veh.matricula : '', cliente: cli ? cli.nombre : '', facturas,
      ots: ots.map(o => ({ ref: refDe(o), ot: numTxt(o), entrada: o.entrada, estado: o.estado, matricula: o.matricula || '', averia: o.averia || '' })).filter(o => o.ref),
      onedrive, autel: !!veh && (tiene(req.user.permisos, 'taller.ver_todo') || tiene(req.user.permisos, 'taller.mis_coches')) };
  });

  // Factura de GemiCar con el diseño del taller, desde la ficha del cliente o del coche (?cliente=<id> o ?mat=<matrícula>)
  app.get('/api/clientes/factura-gemicar/:id/pdf', pre, async (req, reply) => {
    if (!puede(req) || !puedeFacturas(req.user.permisos)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, qs = req.query || {}, id = String(req.params.id);
    if (!/^\d{1,12}$/.test(id)) return reply.code(404).send({ ok: false, error: 'No existe' });
    let filtro = null, clienteId = null;
    if (qs.mat) filtro = { matricula: normMat(qs.mat) };
    else {
      const cli = await one('SELECT id, codigo FROM clientes WHERE tenant_id=$1 AND id=$2', [t, Number(qs.cliente) || 0]);
      if (!cli) return reply.code(404).send({ ok: false, error: 'No existe ese cliente' });
      filtro = { clienteId: cli.id, codigos: cli.codigo ? [cli.codigo] : [] }; clienteId = cli.id;
    }
    const x = (await facturasGemicarDe(t, filtro)).find(f => f.id === id);
    if (!x) return reply.code(404).send({ ok: false, error: 'No encuentro esa factura de GemiCar' });
    const doc = await emitirFacturaGC(req.tenant, req.user, x, { clienteId }, req);
    return servir(reply, req, doc, { accion: qs.descargar ? 'descargado' : qs.imprimir ? 'impreso' : 'visto' });
  });

  // Ver un PDF de la carpeta del cliente (el código tiene que ser de un cliente de este taller)
  app.get('/api/clientes/onedrive/:cod/:file/ver', pre, async (req, reply) => {
    if (!puede(req) || !tiene(req.user.permisos, 'taller.docs_enviar')) return reply.code(403).type('text/plain; charset=utf-8').send('No tienes permiso');
    const cod = String(req.params.cod).replace(/\D/g, '');
    if (!cod || !(await one("SELECT 1 FROM clientes WHERE tenant_id=$1 AND regexp_replace(codigo,'\\D','','g')=$2", [req.tenant.id, cod]))) return reply.code(404).type('text/plain; charset=utf-8').send('No existe ese cliente');
    const r = await pedirDocs(req.tenant, { accion: 'ver', cod_cliente: cod, file_id: String(req.params.file).slice(0, 200) }, true);
    if (!r.ok || !r.datos) return reply.code(502).type('text/plain; charset=utf-8').send(r.error || 'No se pudo traer el documento');
    const nombre = String((req.query || {}).n || 'documento.pdf').replace(/[^\w .\-]/g, '_');
    return reply.type(r.tipo || 'application/pdf').header('Content-Disposition', 'inline; filename="' + nombre + '"').header('Cache-Control', 'no-store').send(r.datos);
  });

  // Informes de Autel del coche: los de cada una de sus últimas OT y los guardados por bastidor (sin OT)
  app.get('/api/clientes/autel', pre, async (req, reply) => {
    const p = req.user.permisos;
    if (!puede(req) || (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches'))) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id;
    const veh = await one('SELECT id, matricula FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND fusionado_en IS NULL LIMIT 1', [t, normMat((req.query || {}).mat)]);
    if (!veh) return reply.code(404).send({ ok: false, error: 'Ese coche no está en la app' });
    const ots = (await otsDe(t, { vehiculoId: veh.id })).slice(0, 12);
    const vistos = new Set(), archivos = [], errores = [];
    for (let i = 0; i < ots.length; i += 3) {
      const rs = await Promise.all(ots.slice(i, i + 3).map(o => autelOT(req.tenant, { NumOT: String(o.numero), Matricula: veh.matricula }).then(r => ({ o, r }))));
      for (const { o, r } of rs) {
        if (!r.ok) { errores.push(r.error); continue; }
        for (const a of r.archivos || []) {
          if (vistos.has(a.id)) continue; vistos.add(a.id);
          archivos.push({ id: a.id, nombre: a.nombre, fecha: a.fecha, tipo: a.tipo, origen: a.origen, num: String(o.numero), ot: /sin ot|bastidor/i.test(String(a.origen || '')) ? '' : numTxt(o) });
        }
      }
    }
    archivos.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
    return { ok: true, archivos, error: !archivos.length && errores.length ? errores[0] : '' };
  });
  app.get('/api/clientes/autel/:num/:file/ver', pre, async (req, reply) => {
    const p = req.user.permisos;
    if (!puede(req) || (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches'))) return reply.code(403).type('text/plain; charset=utf-8').send('No tienes permiso');
    const num = String(req.params.num).replace(/\D/g, ''), mat = normMat((req.query || {}).mat);
    if (!num || !(await one('SELECT 1 FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id WHERE o.tenant_id=$1 AND o.numero=$2 AND v.matricula=$3', [req.tenant.id, Number(num), mat])))
      return reply.code(404).type('text/plain; charset=utf-8').send('No existe esa OT');
    const pdf = await pdfAutel(req.tenant, { NumOT: num, Matricula: mat }, String(req.params.file).slice(0, 200));
    if (!pdf) return reply.code(502).type('text/plain; charset=utf-8').send('No se pudo traer el informe de Autel');
    const nombre = String((req.query || {}).n || 'Autel.pdf').replace(/[^\w .\-]/g, '_');
    return reply.type('application/pdf').header('Content-Disposition', 'inline; filename="' + nombre + '"').header('Cache-Control', 'no-store').send(pdf);
  });
}
