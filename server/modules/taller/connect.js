// Reyman Connect (app del cliente): móviles vinculados de un cliente y cierre a distancia.
// Los móviles viven en n8n (tabla «Área clientes · Dispositivos»); la app solo los consulta y los desactiva
// a través del webhook «reyman-app-connect-moviles» (cabecera x-reyman-app). Nunca se ven ni se guardan las claves.
import { requiere, auditar } from '../../auth.js';
import { llamarN8n } from '../../n8n.js';

const RUTA = 'reyman-app-connect-moviles';
const codigoValido = c => /^\d{1,10}$/.test(String(c || ''));

export function registrarConnect(app) {
  app.get('/api/taller/connect/:cod', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    if (!codigoValido(req.params.cod)) return reply.code(400).send({ ok: false, error: 'Código de cliente no válido' });
    const r = await llamarN8n(req.tenant, 'connect_moviles', { accion: 'listar', cod_cliente: String(req.params.cod) }, { ruta: RUTA });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    return { ok: true, moviles: (r.respuesta.moviles || []).map(m => ({ id: m.id, dispositivo: m.dispositivo, creado: m.creado, ultimo_uso: m.ultimo_uso, activo: !!m.activo, caducado: !!m.caducado, revocado_por: m.revocado_por || '' })) };
  });

  app.post('/api/taller/connect/:cod/cerrar', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    if (!codigoValido(req.params.cod)) return reply.code(400).send({ ok: false, error: 'Código de cliente no válido' });
    if ((req.user.config || {}).prueba) return reply.code(403).send({ ok: false, error: 'Usuario de prueba: no se cierra el acceso de ningún cliente' });
    const id = (req.body || {}).id;
    const todos = id === 'todos';
    if (!todos && !Number.isInteger(Number(id))) return reply.code(400).send({ ok: false, error: 'Falta el móvil' });
    const r = await llamarN8n(req.tenant, 'connect_moviles', { accion: todos ? 'revocar_todos' : 'revocar', id: todos ? undefined : Number(id), cod_cliente: String(req.params.cod), quien: req.user.nombre }, { ruta: RUTA });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    await auditar(req.tenant.id, req.user.id, 'connect_cerrar', { cod: String(req.params.cod), movil: todos ? 'todos' : Number(id) });
    return { ok: true, moviles: r.respuesta.moviles || [] };
  });
}
