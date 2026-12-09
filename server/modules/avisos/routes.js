import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { notificar } from '../../push.js';
import { llamarN8n } from '../../n8n.js';
import { accionVigilante } from '../vigilante/routes.js';
import { dataset } from '../taller/routes.js';
import { tiene } from '../../permisos.js';

export const modulo = { id: 'avisos', titulo: 'Avisos', icono: 'bell', orden: 10, menu: true, permisos: ['avisos.ver'] };

const CATS = ['clientes', 'citas', 'presupuestos', 'recambios', 'correo', 'sistema', 'informes', 'vigilante'];
const PRS = ['urgente', 'normal', 'info'];
export const esConfirmacionWhatsApp = t => /CONFIRMACI[OÓ]N/i.test(String(t || '')) && /whats\s?app|aviso/i.test(String(t || ''));
const txt = (v, n) => String(v == null ? '' : v).slice(0, n);

// A dónde lleva tocar el aviso: su OT, la pantalla donde se resuelve o el enlace externo (reseña…)
const PANTALLA = [
  [/^(?:fac|facprep):/, '#/facturacion', '🧾 Abrir Facturación'],
  [/^(?:albot|pedprov|albprov):/, '#/compras', '📦 Abrir Compras'],
  [/^(?:fich):/, '#/tiempos', '⏱️ Abrir Fichajes'],
  [/^(?:punt|jor):/, '#/jornada', '🕘 Abrir Jornada'],
  [/^(?:aus):/, '#/plan', '🗓️ Abrir Plan'],
  [/^(?:rev|rev48):/, '#/revisiones', '🔍 Abrir Revisiones'],
  [/^(?:gar|cort|cortdoc):/, '#/registros', '🗂️ Abrir Registros'],
  [/^(?:arch):/, '#/archivo', '🗄️ Abrir Archivo'],
  [/^(?:aplr):/, '#/datos', '📑 Ver trabajos aplazados'],
  [/^(?:cita|citas):/, '#/citas', '📅 Abrir Citas']
];
function destino(r, v) {
  const ref = String(r.ref || '');
  if (v.ot) return { t: '🚗 Abrir la OT ' + String(v.ot.num || '').replace(/^1-A-/, ''), h: '#/taller/ot/' + encodeURIComponent(v.ot.id) };
  for (const [re, h, t] of PANTALLA) if (re.test(ref)) return { t, h };
  const url = (r.acciones || []).find(x => x.url);
  if (url) return { t: url.t, url: url.url };
  if (r.categoria === 'citas') return { t: '📅 Abrir Citas', h: '#/citas' };
  return null;
}

function vista(r) {
  return { id: r.id, cat: r.categoria, pr: r.prioridad, titulo: r.titulo, detalle: r.detalle, mat: r.matricula, tel: r.telefono,
    origen: r.origen, creado: r.created_at, por: r.resuelto_por, resuelto: r.resuelto_en, otMano: /^(albot|pedprov):/.test(String(r.ref || '')),
    gestiona: r.gestiona_nombre ? { id: r.gestiona_id, nombre: r.gestiona_nombre, desde: r.gestiona_desde } : null,
    vence: r.vence ? (r.vence instanceof Date ? r.vence.toISOString() : String(r.vence)).slice(0, 10) : '', notas: Array.isArray(r.notas) ? r.notas : [], op: (r.acciones || []).filter(x => r.estado !== 'hecho' || x.url || x.copiar) };
}

// Botones del aviso:
//  · {t, d}            acción (n8n o la propia app); resuelve el aviso
//  · {t, d, sigue}     acción que NO cierra el aviso (p. ej. una por remitente); queda marcada ✔ con quién y cuándo
//  · {t, url}          abre un enlace (solo https), p. ej. «Responder en Google»
//  · {t, copiar}       copia un texto al portapapeles, p. ej. la respuesta propuesta
export function normalizarAcciones(a) {
  if (!Array.isArray(a)) return [];
  return a.slice(0, 16).map(x => {
    const t = txt(x && x.t, 60).trim();
    if (!t) return null;
    if (x.url) { const u = txt(x.url, 1500).trim(); return /^https:\/\/[^\s"'<>]+$/i.test(u) ? { t, url: u } : null; }
    if (x.copiar) { const c = txt(x.copiar, 4000); return c.trim() ? { t, copiar: c } : null; }
    const d = txt(x.d, 200);
    return d ? (x.sigue ? { t, d, sigue: true } : { t, d }) : null;
  }).filter(Boolean);
}

import { registrarCorreo } from './correo.js';
export { tareaCorreoAvisos } from './correo.js';

// La OT de cada aviso (por la referencia «term:/inf:<idOT>», por el nº de OT escrito o por la matrícula de una OT abierta) y
// a dónde lleva tocarlo. Lo usan Avisos y Tareas pendientes (04/12/2026).
export async function enriquecedor(req) {
  const t = req.tenant.id;
    // la OT de cada aviso (por la referencia «term:/inf:<idOT>» o por la matrícula de una OT abierta): coche, OT y situación de GemiCar
    const ots = ((await dataset(t, 'ots_abiertas')) || {}).filas || [];
    const abiertas = ots.filter(o => o.Estado === '0' || o.Estado === 0);
    const norm = m => String(m || '').replace(/[\s-]/g, '').toUpperCase();
    const porId = new Map(abiertas.map(o => [String(o.idOT), o])), porMat = new Map(abiertas.map(o => [norm(o.Matricula), o]));
    const SIT = ((req.tenant.config || {}).taller || {}).situaciones || {}, cli = tiene(req.user.permisos, 'taller.ver_clientes');
    const porNum = new Map(abiertas.map(o => [(String(o.NumOT || '').match(/(\d{5,})\s*$/) || [])[1], o]).filter(([k]) => k));
    const conOT = r => {
      const v = vista(r), ref = String(r.ref || '');
      // la OT del aviso: por la referencia (term/inf/pres/apl llevan el idOT), por el nº de OT escrito en el aviso o por la matrícula
      const m = ref.match(/^(?:term|inf|pres):(\d+)/) || ref.match(/^apl:[^:]*:(\d+)$/);
      const n = (String(r.titulo || '') + ' ' + String(r.detalle || '')).match(/\b1-A-(\d{5,})\b|\bOT\s*(?:n[ºo.]*\s*)?(\d{6})\b/i);
      const o = (m && porId.get(m[1])) || (n && porNum.get(n[1] || n[2])) || (r.matricula && porMat.get(norm(r.matricula)));
      if (o) { const s = SIT[String(o.idSituacion)] || []; v.ot = { id: String(o.idOT), num: o.NumOT || '', mat: o.Matricula || '', veh: [o.Marca, o.Modelo].filter(Boolean).join(' '), sit: s[0] || '', color: s[1] || '', cliente: cli ? o.NombreCliente || '' : '' }; if (!v.mat) v.mat = o.Matricula || ''; }
      v.ir = destino(r, v);
      return v;
    };
  return conOT;
}

export function registrar(app) {
  registrarCorreo(app);
  const ver = { preHandler: requiere('avisos.ver') };

  app.get('/api/avisos', ver, async req => {
    const t = req.tenant.id;
    // 04/12/2026: los que alguien ha cogido («Me encargo») ya no son avisos: están en «Tareas pendientes»
    const pend = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND gestiona_id IS NULL
      ORDER BY CASE prioridad WHEN 'urgente' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, created_at DESC LIMIT 500`, [t]);
    const info = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='info' AND created_at > date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid' ORDER BY created_at DESC LIMIT 200`, [t]);
    const hechos = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='hecho' AND resuelto_en > date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid' ORDER BY resuelto_en DESC LIMIT 200`, [t]);
    const conOT = await enriquecedor(req);
    return { ok: true, ahora: new Date().toISOString(), pendientes: pend.map(conOT), info: info.map(conOT), hechos: hechos.map(conOT) };
  });

  // Resumen para la insignia del menú
  app.get('/api/avisos/resumen', ver, async req => {
    const r = await one(`SELECT count(*)::int AS pendientes, count(*) FILTER (WHERE prioridad='urgente')::int AS urgentes FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND gestiona_id IS NULL`, [req.tenant.id]);
    return { ok: true, ...r };
  });

  const resolver = { preHandler: requiere('avisos.resolver') };
  app.post('/api/avisos/:id/hecho', resolver, async (req, reply) => {
    const r = await one(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE id=$2 AND tenant_id=$3 RETURNING id, titulo`, [req.user.nombre, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'Aviso no encontrado' });
    await auditar(req.tenant.id, req.user.id, 'aviso_hecho', { id: r.id, titulo: r.titulo });
    return { ok: true };
  });
  // «Me encargo»: quién está gestionando el aviso (lo ven todos). Soltar = dejarlo libre.
  app.post('/api/avisos/:id/gestiono', resolver, async (req, reply) => {
    const soltar = !!(req.body || {}).soltar;
    const r = soltar
      ? await one(`UPDATE avisos SET gestiona_id=NULL, gestiona_nombre='', gestiona_desde=NULL, updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING id, titulo`, [req.params.id, req.tenant.id])
      : await one(`UPDATE avisos SET gestiona_id=$1, gestiona_nombre=$2, gestiona_desde=now(), vence=COALESCE(vence, (now() AT TIME ZONE 'Europe/Madrid')::date), updated_at=now() WHERE id=$3 AND tenant_id=$4 AND estado<>'hecho' RETURNING id, titulo`, [req.user.id, req.user.nombre, req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'Aviso no encontrado' });
    await auditar(req.tenant.id, req.user.id, soltar ? 'aviso_soltado' : 'aviso_gestiono', { id: r.id, titulo: r.titulo });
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
    const op = (a.acciones || []).find(x => x.d && x.d === d);
    if (!op) return reply.code(400).send({ ok: false, error: 'Acción no válida para este aviso' });
    if (op.hecho) return reply.code(409).send({ ok: false, error: 'Ya estaba hecho' });
    // «Pasar a terminado en GemiCar» (aviso de coche terminado): se pide el cambio a la cola de OFICINA2
    if (d.startsWith('sit:')) {
      const { pedirCambio, situacionTerminado } = await import('../taller/situacion.js');
      const term = situacionTerminado(req.tenant);
      if (!term) return reply.code(400).send({ ok: false, error: 'Falta elegir la situación de terminado en Ajustes' });
      const x = await pedirCambio(req.tenant, req.user, d.slice(4), term, 'aviso_terminado');
      if (!x.ok) return reply.code(x.code || 400).send({ ok: false, error: x.error });
      await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE id=$2`, [req.user.nombre, a.id]);
      await auditar(req.tenant.id, req.user.id, 'accion_aviso', { id: a.id, d, titulo: a.titulo, boton: op.t });
      return { ok: true, msg: 'Pedido: se pasará a terminado en GemiCar en un minuto' };
    }
    // Presupuesto aceptado (24/11/2026): confirmar el hueco propuesto o pasar la OT de situación. El aviso sigue abierto.
    if (d.startsWith('hueco:') || d.startsWith('sitp:')) {
      let x;
      if (d.startsWith('hueco:')) {
        const [ref, uid, dia] = d.slice(6).split('|');
        const { asignar } = await import('../plan/routes.js');
        x = await asignar(req.tenant, req.user, { dia, user_id: Number(uid), ot_id: ref });
        if (x.ok) x.msg = 'Planificado para ' + x.nombre + ' el ' + dia.split('-').reverse().join('/') + ' (' + Math.round(x.min / 6) / 10 + ' h)';
      } else {
        const [ref, sit] = d.slice(5).split('|');
        const { pedirCambio } = await import('../taller/situacion.js');
        x = await pedirCambio(req.tenant, req.user, ref, sit, 'presupuesto_aceptado');
        if (x.ok && !x.msg) x.msg = Number(ref) >= 900000000 ? 'Situación cambiada' : 'Pedido: se cambia en GemiCar en un minuto';
      }
      if (!x || !x.ok) return reply.code((x && x.code) || 400).send({ ok: false, error: (x && x.error) || 'No se pudo' });
      // los dos huecos propuestos son alternativos: al confirmar uno, los dos quedan hechos
      const acc = (a.acciones || []).map(y => y.d === d || (d.startsWith('hueco:') && String(y.d || '').startsWith('hueco:')) ? { ...y, hecho: { por: req.user.nombre, en: new Date().toISOString() } } : y);
      const quedan = acc.some(y => y.d && !y.hecho);
      await q(`UPDATE avisos SET acciones=$1, updated_at=now()${quedan ? '' : ", estado='hecho', resuelto_por=$3, resuelto_en=now()"} WHERE id=$2`, quedan ? [JSON.stringify(acc), a.id] : [JSON.stringify(acc), a.id, req.user.nombre]);
      await auditar(req.tenant.id, req.user.id, 'accion_aviso', { id: a.id, d, titulo: a.titulo, boton: op.t });
      return { ok: true, sigue: quedan, msg: x.msg };
    }
    // Llamada perdida (26/11/2026): «La he devuelto» se apunta en el registro de llamadas y el aviso queda resuelto
    if (d.startsWith('llam:')) {
      const { marcarDevuelta } = await import('../clientes/llamadas.js');
      const x = await marcarDevuelta(req.tenant.id, Number(d.slice(5)), req.user, '');
      if (!x) return reply.code(404).send({ ok: false, error: 'No encuentro esa llamada' });
      await auditar(req.tenant.id, req.user.id, 'accion_aviso', { id: a.id, d, titulo: a.titulo, boton: op.t });
      return { ok: true, msg: 'Apuntado: llamada devuelta' };
    }
    // Los botones del Vigilante IA se resuelven en la propia app
    const r = d.startsWith('vig:') ? await accionVigilante(req.tenant, a, d, req.user.nombre).then(x => ({ ok: x.ok, error: x.ok ? '' : x.msg, respuesta: { msg: x.msg } }))
      : await llamarN8n(req.tenant, 'accion_aviso', { aviso_id: a.id, ref: a.ref, data: d, quien: req.user.nombre }, { ruta: d.startsWith('gcar|') ? 'reyman-app-gmail' : '' });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'n8n no ha respondido' });
    if (r.respuesta && r.respuesta.ok === false) return reply.code(502).send({ ok: false, error: r.respuesta.msg || r.respuesta.error || 'No se pudo hacer' });
    if (op.sigue) {
      // el aviso sigue abierto: solo se marca este botón como hecho
      const acc = (a.acciones || []).map(x => x.d === d ? { ...x, hecho: { por: req.user.nombre, en: new Date().toISOString() } } : x);
      await q('UPDATE avisos SET acciones=$1, updated_at=now() WHERE id=$2', [JSON.stringify(acc), a.id]);
      await auditar(req.tenant.id, req.user.id, 'accion_aviso', { id: a.id, d, titulo: a.titulo, boton: op.t, sigue: true });
      return { ok: true, sigue: true, msg: (r.respuesta && r.respuesta.msg) || ('Hecho: ' + op.t) };
    }
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE id=$2`, [req.user.nombre, a.id]);
    await auditar(req.tenant.id, req.user.id, 'accion_aviso', { id: a.id, d, titulo: a.titulo, boton: op.t });
    return { ok: true, msg: (r.respuesta && r.respuesta.msg) || ('Hecho: ' + op.t) };
  });

  // Poner a mano la OT (o almacén) de un albarán o pedido que no se pudo enlazar (24/11/2026), escribiendo el nº de OT o la matrícula
  app.get('/api/avisos/ots', { preHandler: requiere('avisos.acciones') }, async req => {
    const q0 = String(req.query.q || '').toUpperCase().replace(/[\s-]/g, '');
    const ds = await dataset(req.tenant.id, 'ots_abiertas');
    const filas = ((ds && ds.filas) || []).filter(o => String(o.Estado) === '0');
    const l = (q0.length >= 3 ? filas.filter(o => String(o.NumOT || '').replace(/-/g, '').endsWith(q0) || String(o.NumOT || '').replace(/-/g, '').includes(q0) || String(o.Matricula || '').toUpperCase().replace(/[\s-]/g, '').includes(q0)) : filas)
      .sort((a, b) => String(b.FechaEntrada || '').localeCompare(String(a.FechaEntrada || ''))).slice(0, 15);
    return { ok: true, ots: l.map(o => ({ num: String(o.NumOT || ''), mat: o.Matricula || '', veh: [o.Marca, o.Modelo].filter(Boolean).join(' '), cli: tiene(req.user.permisos, 'taller.ver_clientes') ? o.NombreCliente || '' : '', entrada: o.FechaEntrada || '' })) };
  });
  app.post('/api/avisos/:id/ot', { preHandler: requiere('avisos.acciones') }, async (req, reply) => {
    const a = await one('SELECT * FROM avisos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!a) return reply.code(404).send({ ok: false, error: 'Aviso no encontrado' });
    const ref = String(a.ref || ''), m = ref.match(/^(albot|pedprov):(.+)$/);
    if (!m) return reply.code(400).send({ ok: false, error: 'Este aviso no es de un albarán o pedido' });
    const b = req.body || {}, stock = !!b.stock;
    let num = '', serie = 'A';
    if (!stock) {
      const { pool } = await import('../../db.js');
      const { otPorRef } = await import('../compras/auto.js');
      const c = await pool.connect();
      let o = null;
      try { const id = await otPorRef(c, req.tenant.id, String(b.ot || '')); o = id ? (await c.query('SELECT serie, numero FROM ots WHERE id=$1', [id])).rows[0] : null; } finally { c.release(); }
      if (!o) return reply.code(400).send({ ok: false, error: 'No encuentro la OT ' + String(b.ot || '') });
      num = String(o.numero); serie = o.serie || 'A';
    }
    const [, tipo, clave] = m;
    let enApp = null;
    // albarán de RM: la OT se pone ya en Compras de la app
    if (tipo === 'albot') {
      const { otAlbaranLector } = await import('../compras/auto.js');
      enApp = await otAlbaranLector(req.tenant.id, { proveedor: { gemicar: '324', nombre: 'REPUESTOS MIGUEL' }, numero: clave, ot: stock ? '' : '1-' + serie + '-' + num, stock }).catch(e => ({ ok: false, error: e.message }));
    }
    // n8n apunta la asignación en su tabla (deja de recordarlo) y manda la confirmación a Avisos
    const r = await llamarN8n(req.tenant, 'accion_aviso', { aviso_id: a.id, ref, data: tipo + ':' + clave + ':' + (stock ? 'S' : 'ot:' + num), quien: req.user.nombre });
    const okN8n = r.ok && !(r.respuesta && r.respuesta.ok === false);
    if (!okN8n && !(enApp && enApp.ok)) return reply.code(502).send({ ok: false, error: (r.respuesta && (r.respuesta.msg || r.respuesta.error)) || r.error || (enApp && enApp.error) || 'No se pudo hacer' });
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now() WHERE id=$2`, [req.user.nombre, a.id]);
    await auditar(req.tenant.id, req.user.id, 'aviso_ot_mano', { id: a.id, ref, ot: stock ? 'almacén' : num, app: enApp && enApp.ok, n8n: okN8n });
    return { ok: true, msg: (stock ? 'Guardado como almacén' : 'Puesto en la OT ' + num) + (enApp && !enApp.ok && tipo === 'albot' ? ' (el albarán aún no está en Compras de la app: se pondrá al llegar)' : '') };
  });

  // ---------- Integración (n8n) ----------
  app.post('/api/ingest/avisos', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body || {};
    const titulo = txt(b.titulo, 300).trim();
    if (!titulo) return reply.code(400).send({ ok: false, error: 'Falta titulo' });
    const cat = CATS.includes(b.categoria) ? b.categoria : 'clientes';
    let pr = PRS.includes(b.prioridad) ? b.prioridad : 'normal';
    // Las confirmaciones del cliente a un aviso por WhatsApp (p. ej. «sí, avisadme cuando esté terminado») nunca son urgentes
    if (pr === 'urgente' && esConfirmacionWhatsApp(titulo)) pr = 'normal';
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
    // 02/12/2026: varios mensajes del mismo cliente sobre lo mismo (avería, grúa…) van al mismo aviso, no uno por mensaje
    if (!fila && estado === 'pendiente' && cat === 'clientes' && (campos[4] || campos[5])) {
      const u = await unirAviso(req.tenant.id, { titulo, detalle: campos[3], matricula: campos[4], telefono: campos[5], prioridad: pr, acciones });
      if (u) { fila = u; nuevo = false; }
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

// ---------- Avisos de clientes repetidos (02/12/2026) ----------
// Mismo cliente (matrícula o móvil) con un aviso de clientes pendiente de los últimos 3 días: se añade a ese aviso.
// El título junta los motivos («AVERÍA · GRÚA · ACTUALIZACIÓN»), el texto se añade con la hora y se queda la prioridad más alta.
const tel9 = x => String(x || '').replace(/\D/g, '').slice(-9);
const PRIO = { info: 0, normal: 1, pronto: 2, urgente: 3 };
function juntarTitulos(a, b) {
  const partes = t => String(t || '').replace(/^[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]+/, '').split(/\s*·\s*/).map(x => x.replace(/^[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]+/, '').trim()).filter(Boolean);
  const icono = (String(a).match(/^[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]+/) || [''])[0];
  const todas = [...new Set([...partes(a), ...partes(b)].map(x => x.toUpperCase()))];
  return (icono + todas.join(' · ')).slice(0, 300);
}
async function candidatoUnir(tenantId, { matricula, telefono, excepto = 0 }) {
  const t9 = tel9(telefono);
  return one(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND categoria='clientes' AND id <> $4 AND created_at > now() - interval '3 days'
      AND coalesce(ref,'') NOT LIKE 'auto:%' AND ((length($2) >= 4 AND upper(matricula)=$2) OR (length($3) = 9 AND right(regexp_replace(telefono, '\\D', '', 'g'), 9) = $3))
    ORDER BY created_at LIMIT 1`, [tenantId, String(matricula || '').toUpperCase(), t9, excepto]);
}
async function anadirA(a, n) {
  const hora = new Date().toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
  const veces = (Number((a.detalle || '').match(/\(mensajes: (\d+)\)\s*$/)?.[1]) || 1) + 1;
  const det = (String(a.detalle || '').replace(/\n*\(mensajes: \d+\)\s*$/, '') + (n.detalle ? '\n\n— ' + hora + ' · ' + String(n.titulo || '').replace(/^[^A-Za-zÁÉÍÓÚÑ0-9]+/, '') + ': ' + n.detalle : '') + '\n(mensajes: ' + veces + ')').slice(-4000);
  const pr = (PRIO[n.prioridad] || 0) > (PRIO[a.prioridad] || 0) ? n.prioridad : a.prioridad;
  const acc = Array.isArray(a.acciones) && a.acciones.length ? a.acciones : (n.acciones || []);
  return one(`UPDATE avisos SET titulo=$2, detalle=$3, prioridad=$4, matricula=coalesce(nullif(matricula,''), $5), telefono=coalesce(nullif(telefono,''), $6), acciones=$7::jsonb, updated_at=now()
    WHERE id=$1 RETURNING id`, [a.id, juntarTitulos(a.titulo, n.titulo), det, pr, n.matricula || '', n.telefono || '', JSON.stringify(acc)]);
}
export async function unirAviso(tenantId, n) {
  const a = await candidatoUnir(tenantId, n);
  return a ? anadirA(a, n) : null;
}
// Los que ya estaban repetidos: se juntan en el más antiguo y los demás quedan hechos («unido al aviso N»)
export async function unirRepetidos(tenantId) {
  const ps = await all(`SELECT * FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND categoria='clientes' AND coalesce(ref,'') NOT LIKE 'auto:%'
    AND (length(coalesce(matricula,'')) >= 4 OR length(regexp_replace(coalesce(telefono,''), '\\D', '', 'g')) >= 9) ORDER BY created_at`, [tenantId]);
  let n = 0;
  const hechos = new Set();
  for (const a of ps) {
    if (hechos.has(a.id)) continue;
    for (const b of ps) {
      if (b.id === a.id || hechos.has(b.id) || new Date(b.created_at) - new Date(a.created_at) > 3 * 864e5 || new Date(b.created_at) < new Date(a.created_at)) continue;
      const mismo = (a.matricula && b.matricula && a.matricula.toUpperCase() === b.matricula.toUpperCase()) || (tel9(a.telefono).length === 9 && tel9(a.telefono) === tel9(b.telefono));
      if (!mismo) continue;
      const r = await anadirA(a, { titulo: b.titulo, detalle: b.detalle, prioridad: b.prioridad, matricula: b.matricula, telefono: b.telefono, acciones: b.acciones });
      Object.assign(a, await one('SELECT * FROM avisos WHERE id=$1', [r.id]));
      await q(`UPDATE avisos SET estado='hecho', resuelto_por=$2, resuelto_en=now(), updated_at=now() WHERE id=$1`, [b.id, 'Unido al aviso ' + a.id]);
      hechos.add(b.id); n++;
    }
  }
  return n;
}
