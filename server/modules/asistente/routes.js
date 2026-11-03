// Módulo Asistente WhatsApp: interruptor de "IA total" y contactos especiales.
// Los datos viven en n8n (tablas del asistente); la app los lee y los cambia a través del webhook de n8n.
import { requiere, auditar } from '../../auth.js';
import { llamarN8n } from '../../n8n.js';

export const modulo = { id: 'asistente', titulo: 'Asistente', icono: 'chat', orden: 30, menu: true, permisos: ['asistente.ver'] };

const TIPOS = ['proveedor', 'profesional', 'lavado'];
const tel9 = v => String(v || '').replace(/\D/g, '').slice(-9);

export function registrar(app) {
  const ver = { preHandler: requiere('asistente.ver') };
  const cambiar = { preHandler: requiere('asistente.cambiar') };

  const responder = (reply, r, extra = {}) => {
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'n8n no ha respondido' });
    return Object.assign({ ok: true }, r.respuesta || {}, extra);
  };

  // Estado actual: modo IA total + lista de contactos especiales
  app.get('/api/asistente', ver, async (req, reply) => {
    const r = await llamarN8n(req.tenant, 'asistente_estado', { quien: req.user.nombre });
    return responder(reply, r);
  });

  app.post('/api/asistente/modo', cambiar, async (req, reply) => {
    const activo = (req.body || {}).activo === true;
    const r = await llamarN8n(req.tenant, 'asistente_modo', { activo, quien: req.user.nombre });
    if (r.ok) await auditar(req.tenant.id, req.user.id, 'ia_total', { activo });
    return responder(reply, r);
  });

  app.post('/api/asistente/contactos', cambiar, async (req, reply) => {
    const b = req.body || {};
    const telefono = tel9(b.telefono);
    const nombre = String(b.nombre || '').trim().slice(0, 80);
    const tipo = TIPOS.includes(b.tipo) ? b.tipo : 'proveedor';
    if (telefono.length !== 9) return reply.code(400).send({ ok: false, error: 'El teléfono tiene que tener 9 cifras' });
    if (!nombre) return reply.code(400).send({ ok: false, error: 'Falta el nombre' });
    const r = await llamarN8n(req.tenant, 'asistente_alta', { telefono, nombre, clase: tipo, quien: req.user.nombre });
    if (r.ok) await auditar(req.tenant.id, req.user.id, 'contacto_alta', { telefono, nombre, tipo });
    return responder(reply, r);
  });

  app.delete('/api/asistente/contactos/:tel', cambiar, async (req, reply) => {
    const telefono = tel9(req.params.tel);
    if (telefono.length !== 9) return reply.code(400).send({ ok: false, error: 'Teléfono no válido' });
    const r = await llamarN8n(req.tenant, 'asistente_baja', { telefono, quien: req.user.nombre });
    if (r.ok) await auditar(req.tenant.id, req.user.id, 'contacto_baja', { telefono });
    return responder(reply, r);
  });
}
