// Registro de llamadas perdidas (26/11/2026). Cada llamada que llega de QuickTalk (automaticos/motor.js → llamadaPerdida)
// queda en `llamadas` con su cliente, el coche y lo que se hizo. Se ve en 👥 Clientes → «📞 Llamadas» y en la ficha del
// cliente; «La he devuelto» (aquí o en el aviso) la marca y resuelve su aviso. Permiso: taller.ver_clientes.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';

const fila = l => ({ id: Number(l.id), cuando: l.cuando, fecha: l.fecha_txt, telefono: l.telefono, nombre: l.nombre, opcion: l.opcion, clienteId: l.cliente_id, cliente: l.cliente,
  matricula: l.matricula, ot: l.ot_num, accion: l.accion, resultado: l.resultado, devuelta: l.devuelta_en ? { en: l.devuelta_en, por: l.devuelta_por } : null, nota: l.nota, veces: Number(l.veces) || 1 });

export async function marcarDevuelta(t, id, user, nota = '') {
  const l = await one(`UPDATE llamadas SET devuelta_en=coalesce(devuelta_en, now()), devuelta_por=CASE WHEN devuelta_en IS NULL THEN $3 ELSE devuelta_por END, nota=CASE WHEN $4 <> '' THEN $4 ELSE nota END
    WHERE tenant_id=$1 AND id=$2 RETURNING *`, [t, id, (user && user.nombre) || '', String(nota || '').slice(0, 300)]);
  if (!l) return null;
  // las otras llamadas sin devolver del mismo teléfono quedan atendidas con esta
  if (l.telefono) await q(`UPDATE llamadas SET devuelta_en=now(), devuelta_por=$3 WHERE tenant_id=$1 AND telefono=$2 AND devuelta_en IS NULL AND cuando <= $4`, [t, l.telefono, (user && user.nombre) || '', l.devuelta_en]);
  const refs = (await all('SELECT aviso_ref FROM llamadas WHERE tenant_id=$1 AND (id=$2 OR (telefono<>\'\' AND telefono=$3)) AND aviso_ref<>\'\'', [t, id, l.telefono])).map(x => x.aviso_ref);
  if (refs.length) await q(`UPDATE avisos SET estado='hecho', resuelto_por=$3, resuelto_en=now(), updated_at=now() WHERE tenant_id=$1 AND ref = ANY($2) AND estado<>'hecho'`, [t, refs, (user && user.nombre) || '']);
  return fila(l);
}

export const llamadasDeCliente = async (t, clienteId, telefonos = []) => (await all(`SELECT * FROM llamadas WHERE tenant_id=$1 AND (cliente_id=$2 OR (telefono <> '' AND telefono = ANY($3)))
  ORDER BY cuando DESC LIMIT 30`, [t, clienteId, telefonos])).map(fila);

export function registrarLlamadas(app) {
  const pre = { preHandler: requiere() };
  const puede = req => tiene(req.user.permisos, 'taller.ver_clientes');
  // lista: sin devolver (agrupadas por teléfono) o todas las de los últimos 30 días
  app.get('/api/clientes/llamadas', pre, async (req, reply) => {
    if (!puede(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, todas = (req.query || {}).todas === '1';
    const ls = todas
      ? await all(`SELECT *, 1 AS veces FROM llamadas WHERE tenant_id=$1 AND cuando > now() - interval '30 days' ORDER BY cuando DESC LIMIT 300`, [t])
      : await all(`SELECT DISTINCT ON (coalesce(nullif(telefono,''), id::text)) *, count(*) OVER (PARTITION BY coalesce(nullif(telefono,''), id::text)) AS veces
          FROM llamadas WHERE tenant_id=$1 AND devuelta_en IS NULL AND cuando > now() - interval '30 days' ORDER BY coalesce(nullif(telefono,''), id::text), cuando DESC`, [t]);
    if (!todas) ls.sort((a, b) => new Date(b.cuando) - new Date(a.cuando));
    const pend = await one(`SELECT count(DISTINCT coalesce(nullif(telefono,''), id::text))::int AS n FROM llamadas WHERE tenant_id=$1 AND devuelta_en IS NULL AND cuando > now() - interval '30 days'`, [t]);
    return { ok: true, llamadas: ls.map(fila), pendientes: pend.n };
  });
  app.post('/api/clientes/llamadas/:id(^\\d+$)/devuelta', pre, async (req, reply) => {
    if (!puede(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const x = await marcarDevuelta(req.tenant.id, Number(req.params.id), req.user, (req.body || {}).nota);
    if (!x) return reply.code(404).send({ ok: false, error: 'No existe esa llamada' });
    await auditar(req.tenant.id, req.user.id, 'llamada_devuelta', { id: x.id, telefono: x.telefono });
    return { ok: true, llamada: x };
  });
}
