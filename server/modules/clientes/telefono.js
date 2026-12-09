// Llamar desde el teléfono fijo del taller (26/11/2026). Teléfonos Yealink SIP-T43U por IP (el de José y el de Alba).
// La app no llega a la red del taller: deja la llamada en `llamadas_salientes` y el programa telefono_app.ps1 de OFICINA2
// la recoge al momento (espera larga) y le manda al teléfono la orden de marcar (Action URI de Yealink). El teléfono
// marca en manos libres; se descuelga el auricular y listo. Cada usuario llama desde su teléfono.
// Permisos: llamar, taller.ver_clientes; configurar los teléfonos, admin.taller.
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { cifrar, descifrar, hayClaveMaestra } from '../facturacion/base.js';
import { marcarDevuelta } from './llamadas.js';
import { olvidarFijos } from '../llamadas/vivo.js';

const IP_RE = /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}(\.\d{1,3})?$/;
const ipValida = ip => IP_RE.test(ip) && ip.split('.').length === 4 && ip.split('.').every(n => Number(n) <= 255);
// número a marcar: solo cifras; los españoles, en 9 cifras (sin +34)
export function numeroMarcable(n) {
  let d = String(n || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = '00' + d.slice(1);
  d = d.replace(/\D/g, '');
  if (d.startsWith('0034') && d.length === 13) d = d.slice(4); else if (d.startsWith('34') && d.length === 11) d = d.slice(2);
  return /^\d{3,15}$/.test(d) ? d : '';
}
const verFijo = f => ({ id: f.id, nombre: f.nombre, ip: f.ip, usuario: f.usuario, conClave: !!f.clave, userId: f.user_id, de: f.de || '', activo: f.activo, ultimoOk: f.ultimo_ok, ultimoError: f.ultimo_error });
const miFijo = (t, uid) => one('SELECT * FROM telefonos_fijos WHERE tenant_id=$1 AND user_id=$2 AND activo ORDER BY id LIMIT 1', [t, uid]);

export function registrarTelefono(app) {
  const pre = { preHandler: requiere() };
  const admin = { preHandler: requiere('admin.taller') };

  // ---- configuración (administración) ----
  app.get('/api/telefono/fijos', admin, async req => {
    const t = req.tenant.id;
    const fs = await all('SELECT f.*, u.nombre AS de FROM telefonos_fijos f LEFT JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 ORDER BY f.id', [t]);
    const us = await all('SELECT id, nombre FROM users WHERE tenant_id=$1 AND activo ORDER BY nombre', [t]);
    const puente = await one("SELECT max(enviado_en) AS en FROM llamadas_salientes WHERE tenant_id=$1", [t]);
    return { ok: true, fijos: fs.map(verFijo), usuarios: us, maestra: hayClaveMaestra(), ultimaLlamada: puente.en };
  });
  app.post('/api/telefono/fijos', admin, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const ip = String(b.ip || '').trim(), nombre = String(b.nombre || '').trim().slice(0, 60), usuario = String(b.usuario || 'admin').trim().slice(0, 60);
    if (!ipValida(ip)) return reply.code(400).send({ ok: false, error: 'La IP tiene que ser de la red del taller (192.168.x.x)' });
    let clave = null;
    if (b.clave) { if (!hayClaveMaestra()) return reply.code(400).send({ ok: false, error: 'Falta la clave maestra del servidor para guardar la contraseña cifrada' }); clave = cifrar(String(b.clave)); }
    const uid = b.user_id ? (await one('SELECT id FROM users WHERE tenant_id=$1 AND id=$2', [t, Number(b.user_id)]) || {}).id || null : null;
    let f;
    if (b.id) f = await one(`UPDATE telefonos_fijos SET nombre=$3, ip=$4, usuario=$5, clave=coalesce($6, clave), user_id=$7, activo=$8 WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [t, Number(b.id), nombre, ip, usuario, clave, uid, b.activo !== false]);
    else f = await one(`INSERT INTO telefonos_fijos(tenant_id, nombre, ip, usuario, clave, user_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [t, nombre, ip, usuario, clave, uid]);
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe ese teléfono' });
    olvidarFijos(t);
    await auditar(t, req.user.id, 'telefono_fijo', { id: f.id, ip, user_id: uid, clave: !!b.clave });
    return { ok: true, fijo: verFijo(f) };
  });

  // ---- llamar ----
  app.get('/api/telefono/mio', pre, async req => {
    const f = await miFijo(req.tenant.id, req.user.id);
    return { ok: true, fijo: f ? { nombre: f.nombre || 'Mi teléfono' } : null };
  });
  app.post('/api/telefono/llamar', pre, async (req, reply) => {
    if (!tiene(req.user.permisos, 'taller.ver_clientes')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, b = req.body || {};
    const f = await miFijo(t, req.user.id);
    if (!f) return reply.code(400).send({ ok: false, error: 'No tienes un teléfono fijo asignado (Ajustes → 📞 Teléfonos fijos)' });
    const numero = numeroMarcable(b.numero);
    if (!numero) return reply.code(400).send({ ok: false, error: 'Ese número no es válido' });
    const cli = b.cliente_id ? await one('SELECT id, nombre FROM clientes WHERE tenant_id=$1 AND id=$2', [t, Number(b.cliente_id)]) : null;
    const ll = b.llamada_id ? await one('SELECT id FROM llamadas WHERE tenant_id=$1 AND id=$2', [t, Number(b.llamada_id)]) : null;
    // la última que quedó colgada en este teléfono ya no vale
    await q("UPDATE llamadas_salientes SET estado='caducada' WHERE tenant_id=$1 AND telefono_id=$2 AND estado='pendiente'", [t, f.id]);
    const s = await one(`INSERT INTO llamadas_salientes(tenant_id, telefono_id, user_id, numero, cliente_id, cliente, llamada_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [t, f.id, req.user.id, numero, cli ? cli.id : null, cli ? cli.nombre : String(b.cliente || '').slice(0, 120), ll ? ll.id : null]);
    if (ll) await marcarDevuelta(t, Number(ll.id), req.user, 'Llamada desde el fijo').catch(() => {});
    await auditar(t, req.user.id, 'llamar_fijo', { id: s.id, numero, telefono: f.id });
    return { ok: true, id: Number(s.id), telefono: f.nombre || 'tu teléfono' };
  });
  app.get('/api/telefono/llamar/:id(^\\d+$)', pre, async (req, reply) => {
    const s = await one('SELECT estado, error FROM llamadas_salientes WHERE tenant_id=$1 AND id=$2 AND user_id=$3', [req.tenant.id, Number(req.params.id), req.user.id]);
    return s ? { ok: true, estado: s.estado, error: s.error } : reply.code(404).send({ ok: false, error: 'No existe' });
  });

  // ---- puente de OFICINA2 (x-api-key) ----
  // Espera hasta «espera» segundos a que haya una llamada; las de más de 2 minutos ya no se marcan
  // 28/11/2026: además de marcar, órdenes de teclas (contestar, colgar, pasar…, columna «orden»). Solo se las lleva el programa
  // que dice saber hacerlas (?v=5 o más); las versiones anteriores solo reciben llamadas que marcar. Una orden caduca a los 20 s.
  app.get('/api/ingest/telefono/pendientes', { preHandler: requiereApiKey }, async req => {
    const t = req.tenant.id, qs = req.query || {}, hasta = Date.now() + Math.min(Math.max(Number(qs.espera) || 0, 0), 50) * 1000, conOrdenes = (Number(qs.v) || 0) >= 5;
    await q(`UPDATE llamadas_salientes SET estado='caducada' WHERE tenant_id=$1 AND estado IN ('pendiente','enviando') AND (creado_en < now() - interval '2 minutes' OR (orden<>'' AND creado_en < now() - interval '20 seconds'))`, [t]);
    for (;;) {
      const ls = await all(`UPDATE llamadas_salientes s SET estado='enviando', enviado_en=now() FROM telefonos_fijos f
        WHERE s.tenant_id=$1 AND s.estado='pendiente' AND f.id=s.telefono_id AND f.activo AND (s.orden='' OR $2) RETURNING s.id, s.numero, s.orden, f.ip, f.usuario, f.clave`, [t, conOrdenes]);
      if (ls.length || Date.now() >= hasta) return { ok: true, llamadas: ls.map(x => ({ id: Number(x.id), numero: x.numero, orden: x.orden || '', ip: x.ip, usuario: x.usuario, clave: descifrar(x.clave) || '' })) };
      await new Promise(r => setTimeout(r, 1000));
    }
  });
  app.post('/api/ingest/telefono/:id(^\\d+$)/resultado', { preHandler: requiereApiKey }, async req => {
    const t = req.tenant.id, b = req.body || {}, ok = b.ok === true;
    const s = await one(`UPDATE llamadas_salientes SET estado=$3, error=$4 WHERE tenant_id=$1 AND id=$2 RETURNING telefono_id`, [t, Number(req.params.id), ok ? 'hecha' : 'error', ok ? '' : String(b.error || 'error').slice(0, 300)]);
    if (s) await q(`UPDATE telefonos_fijos SET ${ok ? 'ultimo_ok=now(), ultimo_error=\'\'' : 'ultimo_error=$3'} WHERE tenant_id=$1 AND id=$2`, ok ? [t, s.telefono_id] : [t, s.telefono_id, String(b.error || 'error').slice(0, 300)]);
    return { ok: true };
  });
}
