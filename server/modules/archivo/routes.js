// Archivo de documentos al cliente (migración 076): búsqueda, PDF, historial de cada documento, comprobación de huellas,
// copia a OneDrive por n8n y tareas de conservación. Permisos: archivo.ver (oficina), archivo.bloqueados (administración).
import fs from 'node:fs';
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { registrarDocumentos } from './documentos.js';
import { TIPOS, servir, registrar as apuntar, verificarCadena, comprobarArchivo, rutaAbsoluta, tareaDiaria } from './emitir.js';

export const modulo = { id: 'archivo', titulo: 'Archivo', corto: 'Archivo', icono: 'archive', orden: 86, menu: true, permisos: ['archivo.ver'] };
export const CARPETA_OD = '01_TALLERES REYMAN/ARCHIVO DOCUMENTOS APP';
const limpio = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim();

const fila = d => ({
  id: d.id, tipo: d.tipo, tipoTxt: TIPOS[d.tipo] || d.tipo, numero: d.numero, version: d.version, sustituyeA: d.sustituye_a, ot: d.ot_num, otRef: d.ot_ref,
  matricula: d.matricula, cliente: d.cliente_nombre, creado: d.creado_en, quien: d.quien || '', sha256: d.sha256, bytes: d.bytes, pdfa: d.pdfa, firmado: d.firmado,
  conservarHasta: d.conservar_hasta, onedrive: d.onedrive_en ? { en: d.onedrive_en, ruta: d.onedrive_ruta } : null, bloqueado: d.bloqueado_en, borrado: d.borrado_en,
  vigente: d.vigente !== false
});

export async function revisarTodos() {
  for (const t of await all('SELECT * FROM tenants')) await tareaDiaria(t).catch(() => {});
}

export function registrar(app) {
  registrarDocumentos(app);
  const ver = { preHandler: requiere('archivo.ver') };
  const verBloq = p => tiene(p, 'archivo.bloqueados');

  app.get('/api/archivo', ver, async req => {
    const t = req.tenant.id, qs = req.query || {}, par = [t];
    let w = '';
    const txt = String(qs.q || '').trim();
    if (txt) { par.push('%' + txt.replace(/[%_]/g, '') + '%'); const i = par.length; w += ` AND (d.numero ILIKE $${i} OR d.ot_num ILIKE $${i} OR d.matricula ILIKE replace(upper($${i}),' ','') OR d.cliente_nombre ILIKE $${i} OR d.sha256 ILIKE $${i})`; }
    if (TIPOS[qs.tipo]) { par.push(qs.tipo); w += ` AND d.tipo=$${par.length}`; }
    if (qs.ot) { par.push(String(qs.ot)); w += ` AND d.ot_ref=$${par.length}`; }
    if (!verBloq(req.user.permisos)) w += ' AND d.bloqueado_en IS NULL';
    const ds = await all(`SELECT d.*, u.nombre AS quien, NOT EXISTS (SELECT 1 FROM documentos s WHERE s.sustituye_a=d.id) AS vigente
      FROM documentos d LEFT JOIN users u ON u.id=d.creado_por WHERE d.tenant_id=$1${w} ORDER BY d.creado_en DESC LIMIT 200`, par);
    const tot = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE onedrive_en IS NULL AND borrado_en IS NULL)::int AS sin_copia,
      count(*) FILTER (WHERE bloqueado_en IS NOT NULL AND borrado_en IS NULL)::int AS bloqueados FROM documentos WHERE tenant_id=$1`, [t]);
    const ult = await one(`SELECT ts, datos FROM documentos_registro WHERE tenant_id=$1 AND documento_id IS NULL AND evento='verificacion' ORDER BY id DESC LIMIT 1`, [t]);
    return { ok: true, documentos: ds.map(fila), resumen: tot, ultimaVerificacion: ult ? { en: ult.ts, ...ult.datos } : null, puede: { bloqueados: verBloq(req.user.permisos), verificar: tiene(req.user.permisos, 'admin.taller') } };
  });

  app.get('/api/archivo/:id', ver, async (req, reply) => {
    const d = await one('SELECT d.*, u.nombre AS quien FROM documentos d LEFT JOIN users u ON u.id=d.creado_por WHERE d.id=$1 AND d.tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!d || (d.bloqueado_en && !verBloq(req.user.permisos))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const reg = await all('SELECT id, evento, canal, destinatario, quien, ip, ts, datos, hash FROM documentos_registro WHERE tenant_id=$1 AND documento_id=$2 ORDER BY id', [req.tenant.id, d.id]);
    const versiones = await all('SELECT id, version, creado_en, sha256 FROM documentos WHERE tenant_id=$1 AND origen=$2 AND origen <> \'\' ORDER BY version', [req.tenant.id, d.origen]);
    return { ok: true, documento: { ...fila(d), evidencia: d.evidencia, origen: d.origen }, registro: reg.map(r => ({ ...r, hash: r.hash.slice(0, 12) })), versiones };
  });

  app.get('/api/archivo/:id/pdf', ver, async (req, reply) => {
    const d = await one('SELECT * FROM documentos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!d || (d.bloqueado_en && !verBloq(req.user.permisos))) return reply.code(404).send({ ok: false, error: 'No existe' });
    const qy = req.query || {};
    return servir(reply, req, d, { accion: qy.imprimir ? 'impreso' : qy.descargar ? 'descargado' : qy.accion || 'visto' });
  });

  // Anotar un envío hecho fuera de la app (correo o WhatsApp desde el móvil) o una impresión
  app.post('/api/archivo/:id/evento', ver, async (req, reply) => {
    const b = req.body || {};
    const ev = ['impreso', 'enviado', 'entregado_papel'].includes(b.evento) ? b.evento : null;
    if (!ev) return reply.code(400).send({ ok: false, error: 'Evento no válido' });
    const d = await one('SELECT id FROM documentos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    await apuntar(req.tenant.id, d.id, ev, { canal: String(b.canal || '').slice(0, 40), destinatario: String(b.destinatario || '').slice(0, 200), user: req.user, req });
    return { ok: true };
  });

  app.post('/api/archivo/:id/verificar', ver, async (req, reply) => {
    const d = await one('SELECT * FROM documentos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!d) return reply.code(404).send({ ok: false, error: 'No existe' });
    const r = comprobarArchivo(d);
    await apuntar(req.tenant.id, d.id, 'verificado', { user: req.user, req, datos: { ok: r.ok, motivo: r.motivo || '' } });
    return { ok: true, integro: r.ok, motivo: r.motivo || '', sha256: d.sha256 };
  });

  // Comprobación completa (administración): cadena del registro y huella de cada archivo
  app.post('/api/archivo/verificar-todo', { preHandler: requiere('admin.taller') }, async req => {
    const cadena = await verificarCadena(req.tenant.id);
    const malos = [];
    let n = 0;
    for (const d of await all('SELECT * FROM documentos WHERE tenant_id=$1 AND borrado_en IS NULL', [req.tenant.id])) {
      n++; const r = comprobarArchivo(d); if (!r.ok) malos.push({ id: d.id, doc: d.tipo.toUpperCase() + ' ' + d.numero + ' v' + d.version, motivo: r.motivo });
    }
    await auditar(req.tenant.id, req.user.id, 'archivo_verificar', { ok: cadena.ok && !malos.length, documentos: n, fallos: malos.length + cadena.fallos.length });
    return { ok: true, integro: cadena.ok && !malos.length, registros: cadena.registros, fallosCadena: cadena.fallos.slice(0, 50), documentos: n, archivos: malos.slice(0, 50) };
  });

  // ---------- n8n: copia en OneDrive («App Reyman · archivo de documentos a OneDrive») ----------
  app.get('/api/ingest/archivo/pendientes', { preHandler: requiereApiKey }, async req => {
    const ds = await all(`SELECT * FROM documentos WHERE tenant_id=$1 AND onedrive_en IS NULL AND borrado_en IS NULL ORDER BY id LIMIT 200`, [req.tenant.id]);
    return { ok: true, documentos: ds.map(d => {
      const f = new Date(d.creado_en).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
      return { id: d.id, sha256: d.sha256, ruta: CARPETA_OD + '/' + f.slice(0, 4) + '/' + f.slice(5, 7) + '/' + limpio(`${f} ${d.tipo.toUpperCase()} ${d.numero}${d.version > 1 ? ' v' + d.version : ''} ${d.matricula}`) + ' (' + d.id + ').pdf' };
    }) };
  });
  app.get('/api/ingest/archivo/:id/archivo', { preHandler: requiereApiKey }, async (req, reply) => {
    const d = await one('SELECT * FROM documentos WHERE id=$1 AND tenant_id=$2 AND borrado_en IS NULL', [req.params.id, req.tenant.id]);
    if (!d || !fs.existsSync(rutaAbsoluta(d.archivo))) return reply.code(404).send({ ok: false, error: 'No existe' });
    return reply.header('Content-Type', 'application/pdf').send(fs.readFileSync(rutaAbsoluta(d.archivo)));
  });
  app.post('/api/ingest/archivo/:id/copiado', { preHandler: requiereApiKey }, async (req, reply) => {
    const ruta = String((req.body || {}).ruta || '').slice(0, 400);
    if (!ruta.startsWith(CARPETA_OD + '/')) return reply.code(400).send({ ok: false, error: 'Ruta no válida' });
    const d = await one('UPDATE documentos SET onedrive_en=now(), onedrive_ruta=$1 WHERE id=$2 AND tenant_id=$3 AND onedrive_en IS NULL RETURNING id', [ruta, req.params.id, req.tenant.id]);
    if (!d) return { ok: true, ya: true };
    await apuntar(req.tenant.id, d.id, 'copiado', { canal: 'onedrive', destinatario: ruta, quien: 'n8n' });
    return { ok: true };
  });
}
