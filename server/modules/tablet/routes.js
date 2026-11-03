// Modo tablet: tablet compartida del taller.
// - Se autoriza desde Ajustes → Tablets: enlace /tablet#<token> (o QR) que se abre una vez en la tablet.
// - En la tablet solo entran quienes no necesitan verificación en dos pasos (mecánicos).
// - La sesión de la tablet es corta, solo hay una abierta a la vez y la app la cierra sola tras unos segundos sin tocar.
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { all, one, q } from '../../db.js';
import { requiere, auditar, sha256 } from '../../auth.js';
import { config } from '../../config.js';

export const modulo = { id: 'tablet', titulo: 'Tablet', icono: 'settings', orden: 99, menu: false, permisos: [] };

export const HORAS_SESION_TABLET = 12;
export const INACTIVIDAD = [60, 90, 120, 180, 300];

// Tablet autorizada de la petición (cabecera x-tablet), o null
export async function tabletDe(req) {
  const t = String(req.headers['x-tablet'] || '');
  if (!t || !req.tenant) return null;
  return one('SELECT * FROM tablets WHERE token_hash=$1 AND tenant_id=$2 AND activo', [sha256(t), req.tenant.id]);
}
// ¿La cabecera trae una tablet que ya no vale (quitada o de otro taller)?
export const tabletInvalida = (req, tablet) => !!req.headers['x-tablet'] && !tablet;
export const tabletPublica = t => t ? { id: t.id, nombre: t.nombre, inactividad: t.inactividad } : null;

export function registrar(app) {
  const adm = { preHandler: requiere('admin.usuarios') };

  app.get('/api/admin/tablets', adm, async req => {
    const ts = await all('SELECT id, nombre, activo, inactividad, created_at, ultimo_uso FROM tablets WHERE tenant_id=$1 ORDER BY activo DESC, id', [req.tenant.id]);
    return { ok: true, tablets: ts, opciones: INACTIVIDAD };
  });

  app.post('/api/admin/tablets', adm, async req => {
    const nombre = String((req.body || {}).nombre || 'Tablet del taller').trim().slice(0, 60) || 'Tablet del taller';
    const token = 'tab_' + crypto.randomBytes(24).toString('base64url');
    const t = await one('INSERT INTO tablets(tenant_id,nombre,token_hash,creado_por) VALUES ($1,$2,$3,$4) RETURNING id', [req.tenant.id, nombre, sha256(token), req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'tablet_alta', { id: t.id, nombre });
    // dirección del propio taller (por si hay varios talleres con dominio propio)
    const base = req.headers.host ? 'https://' + req.headers.host : config.urlPublica;
    const enlace = base + '/tablet#' + token;
    const qr = await QRCode.toString(enlace, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { ok: true, id: t.id, enlace, qr };
  });

  app.patch('/api/admin/tablets/:id', adm, async (req, reply) => {
    const b = req.body || {};
    const t = await one('SELECT * FROM tablets WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!t) return reply.code(404).send({ ok: false, error: 'No existe' });
    const ina = b.inactividad === undefined ? t.inactividad : Number(b.inactividad);
    if (!INACTIVIDAD.includes(ina)) return reply.code(400).send({ ok: false, error: 'Tiempo no válido' });
    const nombre = b.nombre === undefined ? t.nombre : (String(b.nombre).trim().slice(0, 60) || t.nombre);
    await q('UPDATE tablets SET inactividad=$1, nombre=$2 WHERE id=$3', [ina, nombre, t.id]);
    await auditar(req.tenant.id, req.user.id, 'tablet_editar', { id: t.id, nombre, inactividad: ina });
    return { ok: true };
  });

  app.post('/api/admin/tablets/:id/baja', adm, async (req, reply) => {
    const t = await one('UPDATE tablets SET activo=false WHERE id=$1 AND tenant_id=$2 RETURNING nombre', [req.params.id, req.tenant.id]);
    if (!t) return reply.code(404).send({ ok: false, error: 'No existe' });
    await q('DELETE FROM sessions WHERE tablet_id=$1', [req.params.id]);
    await auditar(req.tenant.id, req.user.id, 'tablet_baja', { id: Number(req.params.id), nombre: t.nombre });
    return { ok: true };
  });
}
