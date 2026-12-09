// Histórico de WhatsApp (24/11/2026): cada mensaje que sale de la app queda apuntado con su OT, y n8n nos pasa los estados
// de Meta (sent → delivered → read, o failed) por el wamid. Se ve en la ficha de la OT → «💬 WhatsApp enviados».
import { one, all, q } from '../../db.js';
import { requiere, requiereApiKey } from '../../auth.js';
import { tiene } from '../../permisos.js';

const ORDEN = { enviado: 1, entregado: 2, leido: 3 };
const DE_META = { sent: 'enviado', delivered: 'entregado', read: 'leido', failed: 'fallido' };

// Apunta un envío. Nunca hace fallar al que envía.
export async function apuntarWhatsApp(tenantId, x) {
  try {
    const tel = String(x.telefono || '').replace(/\D/g, '');
    await q(`INSERT INTO whatsapp_envios(tenant_id, ot_ref, ot_num, matricula, telefono, que, origen, wamid, estado, error, user_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [tenantId, String(x.ot_ref || ''), String(x.ot_num || ''), String(x.matricula || '').toUpperCase().replace(/[\s-]/g, ''), tel, String(x.que || '').slice(0, 300),
        String(x.origen || ''), String(x.wamid || ''), x.error ? 'error' : 'enviado', String(x.error || '').slice(0, 300), x.user_id || null]);
  } catch (e) { /* el histórico no debe romper el envío */ }
}

// Estado de Meta para un wamid: solo avanza (un «entregado» que llega tarde no pisa un «leído»), salvo el fallo
export async function estadoWhatsApp(wamid, status, cuando, error) {
  const nuevo = DE_META[String(status || '').toLowerCase()];
  if (!wamid || !nuevo) return 0;
  const en = cuando ? new Date(Number(cuando) > 1e12 ? Number(cuando) : Number(cuando) * 1000) : new Date();
  const filas = await all('SELECT id, estado FROM whatsapp_envios WHERE wamid=$1', [String(wamid)]);
  let n = 0;
  for (const f of filas) {
    if (nuevo !== 'fallido' && (ORDEN[f.estado] || 0) >= ORDEN[nuevo]) continue;
    await q('UPDATE whatsapp_envios SET estado=$2, estado_en=$3, error=$4 WHERE id=$1', [f.id, nuevo, isNaN(en) ? new Date() : en, nuevo === 'fallido' ? String(error || 'Meta no lo pudo entregar').slice(0, 300) : '']);
    n++;
  }
  return n;
}

export function registrarWhatsApp(app) {
  // n8n → app: estados de los mensajes (los manda Meta al webhook de WhatsApp)
  app.post('/api/ingest/whatsapp/estados', { preHandler: requiereApiKey }, async req => {
    const b = req.body || {};
    const lista = Array.isArray(b.estados) ? b.estados : Array.isArray(b) ? b : [b];
    let n = 0;
    for (const s of lista.slice(0, 200)) n += await estadoWhatsApp(s.wamid || s.id, s.status || s.estado, s.timestamp, s.error || (s.errors && s.errors[0] && (s.errors[0].title || s.errors[0].message)));
    return { ok: true, actualizados: n };
  });
  // Ficha de la OT: lo enviado a esa OT y a su coche (recordatorios de ITV o revisión sin OT)
  app.get('/api/taller/:ot/whatsapp', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.docs_enviar')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const mat = String((req.query || {}).mat || '').toUpperCase().replace(/[\s-]/g, '');
    const filas = await all(`SELECT w.id, w.ot_ref, w.ot_num, w.matricula, w.telefono, w.que, w.origen, w.wamid <> '' AS seguimiento, w.estado, w.estado_en, w.error, w.creado_en, u.nombre AS quien
      FROM whatsapp_envios w LEFT JOIN users u ON u.id=w.user_id
      WHERE w.tenant_id=$1 AND (w.ot_ref=$2 OR ($3 <> '' AND w.ot_ref='' AND w.matricula=$3)) ORDER BY w.creado_en DESC LIMIT 200`, [req.tenant.id, String(req.params.ot), mat]);
    return { ok: true, envios: filas };
  });
}
