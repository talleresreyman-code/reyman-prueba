import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { notificar } from '../../push.js';
import { llamarN8n } from '../../n8n.js';
import { accionVigilante } from '../vigilante/routes.js';

export const modulo = { id: 'avisos', titulo: 'Avisos', icono: 'bell', orden: 10, menu: true, permisos: ['avisos.ver'] };

const CATS = ['clientes', 'citas', 'presupuestos', 'recambios', 'correo', 'sistema', 'informes', 'vigilante'];
const PRS = ['urgente', 'normal', 'info'];
const txt = (v, n) => String(v == null ? '' : v).slice(0, n);

function vista(r) {
  return { id: r.id, cat: r.categoria, pr: r.prioridad, titulo: r.titulo, detalle: r.detalle, mat: r.matricula, tel: r.telefono,
    origen: r.origen, creado: r.created_at, por: r.resuelto_por, resuelto: r.resuelto_en, op: r.estado === 'hecho' ? [] : (r.acciones || []) };
}

function normalizarAcciones(a) {
  if (!Array.isArray(a)) return [];
  return a.slice(0, 8).map(x => ({ t: txt(x && x.t, 60), d: txt(x && x.d, 200) })).filter(x => x.t && x.d);
}

export function registrar(app) {
  const ver = { preHandler: requiere('avisos.ver') };

  app.get('/api/avisos', ver, async req => {
    const t = req.tenant.id;
    const pend = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='pendiente'
      ORDER BY CASE prioridad WHEN 'urgente' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at DESC LIMIT 500`, [t]);
    const info = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='info' AND created_at > date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid' ORDER BY created_at DESC LIMIT 200`, [t]);
    const hechos = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='hecho' AND resuelto_en > date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid' ORDER BY resuelto_en DESC LIMIT 200`, [t]);
    return { ok: true, ahora: new Date().toISOString(), pendientes: pend.map(vista), info: info.map(vista), hechos: hechos.map(vista) };
  });

  // Resumen para la insignia del menú
  app.get('/api/avisos/resumen', ver, async req => {
    const r = await one(`SELECT count(*)::int AS pendientes, count(*) FILTER (WHERE prioridad='urgente')::int AS urgentes FROM avisos WHERE tenant_id=$1 AND estado='pendiente'`, [req.tenant.id]);
    return { ok: true, ...r };
  });

  const resolver = { preHandler: requiere('avisos.resolver') };
  app.post('/api/avisos/:id/hecho', resolver, async (req, reply) => {
    const r = await one(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE id=$2 AND tenant_id=$3 RETURNING id, titulo`, [req.user.nombre, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'Aviso no encontrado' });
    await auditar(req.tenant.id, req.user.id, 'aviso_hecho', { id: r.id, titulo: r.titulo });
    return { ok: true };
  });
  app.post('/api/avisos/:id/reabrir', resolver, async (req, reply) => {
    const r = await one(`UPDATE avisos SET estado='pendiente', resuelto_por='', resuelto_en=NULL, updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING id, titulo`, [req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'Aviso no encontrado' });
    await auditar(req.tenant.id, req.user.id, 'aviso_reabierto', { id: r.id, titulo: r.titulo });
    return { ok: true };
  });

  // Botón de acción: se ejecuta en n8n (mismo flujo que el botón de Telegram) y el aviso queda resuelto
  app.post('/api/avisos/:id/accion', { preHandler: requiere('avisos.acciones') }, async (req, reply) => {
    const a = await one('SELECT * FROM avisos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'Aviso no encontrado' });
    if (a.estado === 'hecho') return reply.code(409).send({ ok: false, error: 'Este aviso ya estaba resuelto' });
    const d = String((req.body || {}).d || '');
    const op = (a.acciones || []).find(x => x.d === d);
    if (!op) return reply.code(400).send({ ok: false, error: 'Acción no válida para este aviso' });
    // Los botones del Vigilante IA se resuelven en la propia app
    const r = d.startsWith('vig:') ? await accionVigilante(req.tenant, a, d, req.user.nombre).then(x => ({ ok: x.ok, respuesta: { msg: x.msg } }))
      : await llamarN8n(req.tenant, 'accion_aviso', { aviso_id: a.id, ref: a.ref, data: d, quien: req.user.nombre });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'n8n no ha respondido' });
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE id=$2`, [req.user.nombre, a.id]);
    await auditar(req.tenant.id, req.user.id, 'accion_aviso', { id: a.id, d, titulo: a.titulo, boton: op.t });
    return { ok: true, msg: (r.respuesta && r.respuesta.msg) || ('Hecho: ' + op.t) };
  });

  // ---------- Integración (n8n) ----------
  app.post('/api/ingest/avisos', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body || {};
    const titulo = txt(b.titulo, 300).trim();
    if (!titulo) return reply.code(400).send({ ok: false, error: 'Falta titulo' });
    const cat = CATS.includes(b.categoria) ? b.categoria : 'clientes';
    const pr = PRS.includes(b.prioridad) ? b.prioridad : 'normal';
    const estado = pr === 'info' ? 'info' : 'pendiente';
    const ref = txt(b.ref, 200);
    const acciones = normalizarAcciones(b.acciones);
    const campos = [cat, pr, titulo, txt(b.detalle, 4000), txt(b.matricula, 20).toUpperCase(), txt(b.telefono, 20), txt(b.origen, 80), ref, JSON.stringify(acciones), estado];
    let fila = null, nuevo = true;
    if (ref && estado === 'pendiente') {
      // Si ya hay un aviso pendiente con la misma referencia, se actualiza en vez de duplicarlo
      fila = await one(`UPDATE avisos SET categoria=$1, prioridad=$2, titulo=$3, detalle=$4, matricula=$5, telefono=$6, origen=$7, acciones=CASE WHEN jsonb_array_length($9::jsonb)=0 THEN acciones ELSE $9::jsonb END, updated_at=now()
        WHERE tenant_id=$10 AND ref=$8 AND estado='pendiente' RETURNING id`, [...campos.slice(0, 9), req.tenant.id]);
      if (fila) nuevo = false;
    }
    if (!fila) fila = await one(`INSERT INTO avisos(categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado,tenant_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [...campos, req.tenant.id]);
    if (nuevo && (pr === 'urgente' || b.push === true) && b.push !== false) {
      notificar(req.tenant, { permiso: 'avisos.push' }, { titulo: titulo.slice(0, 80), cuerpo: txt(b.detalle, 140) || 'Nuevo aviso', url: '/#/avisos', tag: 'aviso-' + fila.id }).catch(() => {});
    }
    return { ok: true, id: fila.id, nuevo };
  });

  // Resolver por referencia (cuando se pulsa el botón en Telegram)
  app.post('/api/ingest/avisos/resolver', { preHandler: requiereApiKey }, async (req, reply) => {
    const ref = txt((req.body || {}).ref, 200);
    if (!ref) return reply.code(400).send({ ok: false, error: 'Falta ref' });
    const r = await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE tenant_id=$2 AND ref=$3 AND estado<>'hecho'`,
      [txt(req.body.quien, 60) || 'Telegram', req.tenant.id, ref]);
    return { ok: true, resueltos: r.rowCount };
  });
}

// Limpieza: borra avisos no pendientes con más de 60 días
export async function limpiar() {
  await q(`DELETE FROM avisos WHERE estado<>'pendiente' AND created_at < now() - interval '60 days'`);
}
