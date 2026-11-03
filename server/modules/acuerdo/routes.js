// Acuerdo de uso de la App Reyman: cada trabajador lo lee y lo firma la primera vez que entra
// (y otra vez si cambia el texto). Se genera un PDF firmado y se envía a su correo con copia al del taller.
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { enviarCorreo } from '../../n8n.js';

export const modulo = { id: 'acuerdo', titulo: 'Acuerdo', icono: 'file', orden: 98, menu: false, permisos: [] };

export const VERSION = '2026-11';
const CORREO_TALLER = 'talleresreyman@gmail.com';

// Texto del acuerdo. Si se cambia, sube VERSION: todos tendrán que volver a firmarlo.
export function textoAcuerdo(tenant) {
  const emp = (tenant && tenant.nombre) || 'la empresa';
  return [
    { t: 'Acuerdo de uso de la App ' + emp, h: 1 },
    { t: '1. Uso de la app como herramienta de trabajo', h: 2 },
    { t: 'La App ' + emp + ' es la herramienta que la empresa pone a disposición de la plantilla para desarrollar el puesto de trabajo: consultar los coches y trabajos asignados, fichar el tiempo de cada trabajo, el registro de jornada, las fotos y vídeos de los vehículos y los avisos internos. Me comprometo a usarla durante mi jornada siguiendo las indicaciones de la empresa, a fichar con veracidad y a no compartir mi PIN con nadie.' },
    { t: '2. Confidencialidad', h: 2 },
    { t: 'Los datos de clientes, vehículos, presupuestos y fotos a los que accedo desde la app son confidenciales. Solo los usaré para mi trabajo, no los copiaré, reenviaré ni publicaré fuera de los canales de la empresa, y no haré fotos ni vídeos de clientes ni de sus vehículos con fines distintos al trabajo.' },
    { t: '3. Protección de datos (RGPD y LOPDGDD)', h: 2 },
    { t: 'Responsable: ' + emp + '. Finalidades: gestión del trabajo en el taller, registro de jornada (art. 34.9 del Estatuto de los Trabajadores), control del tiempo por trabajo, comunicaciones internas y documentación de los vehículos. Base jurídica: la relación laboral y el cumplimiento de obligaciones legales; no se usan mis datos para fines distintos. Datos tratados: nombre, usuario, PIN cifrado, fichajes, tiempos, correo electrónico y, si la empresa lo activa avisando antes a la plantilla, únicamente si estoy o no en el taller en el momento de fichar (nunca mi posición). El registro de jornada se conserva 4 años. Los datos se guardan en servidores de la Unión Europea y solo acceden a ellos las personas autorizadas de la empresa, la gestoría laboral y, cuando lo requiera, la Inspección de Trabajo. Puedo ejercer mis derechos de acceso, rectificación, supresión, oposición, limitación y portabilidad dirigiéndome a la empresa, y reclamar ante la Agencia Española de Protección de Datos.' },
    { t: '4. Dispositivo y desconexión digital', h: 2 },
    { t: 'Puedo usar la app desde mi móvil personal o pedir un dispositivo de la empresa. Si uso mi móvil, consiento en utilizarlo para la app de forma voluntaria; la app no accede a mis fotos, contactos ni a ningún otro dato del teléfono, salvo las fotos o vídeos que yo decida subir a una orden de trabajo. Puedo cambiar de opción en cualquier momento comunicándolo a la empresa. Fuera de mi horario no tengo obligación de usar la app ni de responder a sus avisos (derecho a la desconexión digital).' },
    { t: '5. Aceptación', h: 2 },
    { t: 'Declaro que he leído este documento, que me comprometo a cumplirlo y que recibo una copia firmada en mi correo electrónico.' }
  ];
}
const hashTexto = tenant => crypto.createHash('sha256').update(JSON.stringify(textoAcuerdo(tenant))).digest('hex');

// ¿Tiene que firmar? Todos menos administración (permiso '*'), hasta que firmen la versión vigente
export async function pendiente(tenant, user) {
  if (!user || (user.permisos || []).includes('*') || (user.config || {}).prueba) return false;
  const a = await one('SELECT 1 FROM acuerdos_uso WHERE tenant_id=$1 AND user_id=$2 AND version=$3', [tenant.id, user.id, VERSION]);
  return !a;
}

function pdfAcuerdo(tenant, u, a) {
  return new Promise(resolve => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Acuerdo de uso de la App · ' + u.nombre, Author: tenant.nombre } });
    const tr = []; doc.on('data', b => tr.push(b)); doc.on('end', () => resolve(Buffer.concat(tr)));
    for (const p of textoAcuerdo(tenant)) {
      if (p.h === 1) { doc.font('Helvetica-Bold').fontSize(16).fillColor('#1F2732').text(p.t); doc.moveDown(0.6); }
      else if (p.h === 2) { doc.moveDown(0.4); doc.font('Helvetica-Bold').fontSize(11).fillColor('#1F2732').text(p.t); doc.moveDown(0.2); }
      else doc.font('Helvetica').fontSize(10).fillColor('#222').text(p.t, { align: 'justify' });
    }
    doc.moveDown(1);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1F2732').text('Dispositivo elegido: ' + (a.dispositivo === 'propio' ? 'mi móvil personal (doy mi consentimiento para usarlo con la app)' : 'un dispositivo proporcionado por la empresa'));
    doc.moveDown(0.8);
    const f = new Date(a.created_at);
    doc.font('Helvetica').fontSize(10).fillColor('#222').text('Trabajador: ' + u.nombre + ' (usuario ' + u.usuario + ')');
    doc.text('Firmado electrónicamente el ' + f.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }) + ' a las ' + f.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }) + ' desde la App ' + tenant.nombre + '.');
    doc.moveDown(0.5);
    try {
      const png = Buffer.from(String(a.firma).replace(/^data:image\/png;base64,/, ''), 'base64');
      doc.image(png, { fit: [220, 90] });
    } catch (e) { doc.text('[firma]'); }
    doc.moveDown(0.5);
    doc.fontSize(7.5).fillColor('#666').text('Versión del acuerdo ' + a.version + ' · huella del texto ' + a.texto_hash + ' · IP ' + (a.ip || '-') + ' · ' + (a.navegador || '').slice(0, 120));
    doc.end();
  });
}

async function enviarCopia(tenant, u, a) {
  const pdf = await pdfAcuerdo(tenant, u, a);
  const email = ((u.config || {}).email || '').trim();
  const para = email || CORREO_TALLER;
  const r = await enviarCorreo(tenant, {
    para, cc: email ? CORREO_TALLER : '',
    asunto: 'Acuerdo de uso de la App ' + tenant.nombre + ' · ' + u.nombre,
    texto: 'Hola, ' + u.nombre + ':\n\nTe enviamos la copia firmada del acuerdo de uso de la App ' + tenant.nombre + ' que has aceptado hoy.\n\nUn saludo,\n' + tenant.nombre + (email ? '' : '\n\n(Este trabajador no tiene correo en la app: la copia va solo al taller.)'),
    adjuntos: [{ nombre: 'acuerdo-uso-app-' + u.usuario + '.pdf', tipo: 'application/pdf', datos: pdf }]
  });
  if (r.ok) await q('UPDATE acuerdos_uso SET enviado_a=$1, enviado_en=now() WHERE id=$2', [para + (email ? ', ' + CORREO_TALLER : ''), a.id]);
  return r;
}

export function registrar(app) {
  const ipDe = req => String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60);

  app.get('/api/acuerdo', { preHandler: requiere() }, async req => ({
    ok: true, version: VERSION, texto: textoAcuerdo(req.tenant), pendiente: await pendiente(req.tenant, req.user),
    email: (req.user.config || {}).email || ''
  }));

  app.post('/api/acuerdo/aceptar', { preHandler: requiere() }, async (req, reply) => {
    const b = req.body || {};
    if (!b.acepto || !b.datos) return reply.code(400).send({ ok: false, error: 'Marca las dos casillas para poder aceptar' });
    if (!['propio', 'empresa'].includes(b.dispositivo)) return reply.code(400).send({ ok: false, error: 'Elige desde qué dispositivo vas a usar la app' });
    const firma = String(b.firma || '');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(firma) || firma.length < 800 || firma.length > 400000) return reply.code(400).send({ ok: false, error: 'Firma con el dedo en el recuadro' });
    const a = await one(`INSERT INTO acuerdos_uso(tenant_id,user_id,version,texto_hash,dispositivo,firma,ip,navegador) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (tenant_id,user_id,version) DO NOTHING RETURNING *`, [req.tenant.id, req.user.id, VERSION, hashTexto(req.tenant), b.dispositivo, firma, ipDe(req), String(req.headers['user-agent'] || '').slice(0, 200)]);
    if (!a) return { ok: true, yaFirmado: true };
    await auditar(req.tenant.id, req.user.id, 'acuerdo_firmado', { version: VERSION, dispositivo: b.dispositivo });
    // el correo no detiene la entrada: si falla, administración puede reenviarlo
    const r = await enviarCopia(req.tenant, req.user, a).catch(() => ({ ok: false }));
    return { ok: true, enviado: !!r.ok, email: (req.user.config || {}).email || '' };
  });

  app.get('/api/acuerdo/pdf', { preHandler: requiere() }, async (req, reply) => {
    const a = await one('SELECT * FROM acuerdos_uso WHERE tenant_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1', [req.tenant.id, req.user.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'Todavía no has firmado el acuerdo' });
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'attachment; filename="acuerdo-uso-app.pdf"').send(await pdfAcuerdo(req.tenant, req.user, a));
  });

  // Administración: estado de cada usuario, PDF y reenviar
  const adm = { preHandler: requiere('admin.usuarios') };
  app.get('/api/admin/acuerdos', adm, async req => {
    const fs = await all(`SELECT DISTINCT ON (user_id) id, user_id, version, dispositivo, created_at, enviado_a, enviado_en FROM acuerdos_uso WHERE tenant_id=$1 ORDER BY user_id, id DESC`, [req.tenant.id]);
    return { ok: true, version: VERSION, acuerdos: fs.map(a => ({ id: Number(a.id), user_id: a.user_id, version: a.version, vigente: a.version === VERSION, dispositivo: a.dispositivo, cuando: a.created_at, enviado_a: a.enviado_a, enviado_en: a.enviado_en })) };
  });
  app.get('/api/admin/acuerdos/:id/pdf', adm, async (req, reply) => {
    const a = await one('SELECT * FROM acuerdos_uso WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe' });
    const u = await one('SELECT * FROM users WHERE id=$1', [a.user_id]);
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'attachment; filename="acuerdo-uso-app-' + u.usuario + '.pdf"').send(await pdfAcuerdo(req.tenant, u, a));
  });
  app.post('/api/admin/acuerdos/:id/reenviar', adm, async (req, reply) => {
    const a = await one('SELECT * FROM acuerdos_uso WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe' });
    const u = await one('SELECT * FROM users WHERE id=$1', [a.user_id]);
    const r = await enviarCopia(req.tenant, u, a);
    if (!r.ok) return reply.code(502).send(r);
    await auditar(req.tenant.id, req.user.id, 'acuerdo_reenviado', { quien: u.nombre });
    return { ok: true };
  });
}
