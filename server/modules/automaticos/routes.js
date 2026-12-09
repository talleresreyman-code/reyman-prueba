// Gestor de avisos automáticos (fase 1, 23/11/2026, migración 086). Pantalla en Ajustes → Comunicación → Avisos automáticos.
// Reglas por taller (se crean solas con las de partida) y registro de lo que se habría enviado.
// Modos: apagada, simulación, prueba (solo al móvil de prueba) y real. «Real» solo después de una prueba enviada bien.
import { all, one, q } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { MODOS, TIPOS_DISPARADOR, sembrarReglas, revisarTenant, accionesPara, movilDe, llamadaPerdida } from './motor.js';
import { ejecutar, telefonoPrueba, PLANTILLAS } from './envio.js';
import { dataset } from '../taller/routes.js';
import { fasesDe } from '../taller/fases.js';

export const modulo = { id: 'automaticos', titulo: 'Avisos automáticos', icono: 'bell', orden: 96, menu: false, permisos: ['admin.taller'] };
export const MODOS_FASE1 = ['apagada', 'simulacion', 'prueba', 'real'];
export { revisarTodos, limpiarEnvios } from './motor.js';

const vistaRegla = (r, cuenta) => ({
  id: r.id, clave: r.clave, nombre: r.nombre, descripcion: r.descripcion, modo: r.modo, modo_desde: r.modo_desde, sustituye: r.sustituye,
  disparador: r.disparador, tipo: TIPOS_DISPARADOR[(r.disparador || {}).tipo] || '', condiciones: r.condiciones, acciones: r.acciones,
  evaluable: (r.disparador || {}).tipo !== 'pendiente', cuenta: cuenta || {}
});

export function registrar(app) {
  const pre = { preHandler: requiere('admin.taller') };

  app.get('/api/automaticos', pre, async req => {
    const t = req.tenant.id;
    await sembrarReglas(t);
    const reglas = await all('SELECT * FROM avisos_reglas WHERE tenant_id=$1 ORDER BY orden, id', [t]);
    const cuentas = {};
    for (const c of await all(`SELECT regla_id, estado, count(*)::int AS n FROM avisos_envios WHERE tenant_id=$1 AND creado_en > now() - interval '7 days'
        GROUP BY regla_id, estado`, [t])) (cuentas[c.regla_id] = cuentas[c.regla_id] || {})[c.estado] = c.n;
    const fases = [...new Set(Object.values(fasesDe(req.tenant).mapa))];
    // OT abiertas del móvil de prueba (para «📱 Probar»)
    const tp = telefonoPrueba(req.tenant);
    const ds = await dataset(t, 'ots_abiertas');
    const otsPrueba = ((ds && ds.filas) || []).filter(o => String(o.Estado) === '0' && movilDe(o) === tp)
      .map(o => ({ id: String(o.idOT), num: o.NumOT, mat: o.Matricula, sit: ((((req.tenant.config || {}).taller || {}).situaciones || {})[String(o.idSituacion)] || [''])[0] }));
    return { ok: true, fase: 2, modos: MODOS, modosPermitidos: MODOS_FASE1, fases, telefonoPrueba: tp, otsPrueba, reglas: reglas.map(r => vistaRegla(r, cuentas[r.id])) };
  });

  app.put('/api/automaticos/reglas/:id', pre, async (req, reply) => {
    const b = req.body || {};
    const r = await one('SELECT * FROM avisos_reglas WHERE id=$1 AND tenant_id=$2', [Number(req.params.id) || 0, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe esa regla' });
    if (!MODOS.includes(b.modo)) return reply.code(400).send({ ok: false, error: 'Modo no válido' });
    if (b.modo === 'real' && r.modo !== 'real') {
      const ok = await one("SELECT 1 FROM avisos_envios WHERE tenant_id=$1 AND regla_id=$2 AND estado='enviado' LIMIT 1", [req.tenant.id, r.id]);
      if (!ok && (r.acciones || []).some(a => a.tipo === 'whatsapp')) return reply.code(400).send({ ok: false, error: 'Antes de ponerla en real, tiene que haber llegado bien al menos un mensaje de prueba de esta regla (modo prueba o «📱 Probar»).' });
    }
    if (b.modo !== 'apagada' && (r.disparador || {}).tipo === 'pendiente') return reply.code(400).send({ ok: false, error: 'Esta regla todavía la hace n8n: aún no se puede simular aquí.' });
    if (b.modo !== r.modo) await q('UPDATE avisos_reglas SET modo=$1, modo_desde=now(), modificado_en=now(), modificado_por=$2 WHERE id=$3', [b.modo, req.user.id, r.id]);
    await auditar(req.tenant.id, req.user.id, 'automaticos_modo', { regla: r.clave, de: r.modo, a: b.modo });
    return { ok: true };
  });

  // Lo que el gestor ha apuntado (simulado, omitido…), lo más reciente primero
  app.get('/api/automaticos/envios', pre, async req => {
    const p = [req.tenant.id], w = ['e.tenant_id=$1'];
    if (req.query.regla) { p.push(Number(req.query.regla) || 0); w.push('e.regla_id=$' + p.length); }
    if (req.query.ot) { p.push(String(req.query.ot)); w.push('e.ot_ref=$' + p.length); }
    const dias = Math.min(120, Math.max(1, Number(req.query.dias) || 14));
    p.push(dias); w.push("e.creado_en > now() - ($" + p.length + " || ' days')::interval");
    const filas = await all(`SELECT e.id, e.regla_id, r.nombre AS regla, e.ot_ref, e.ot_num, e.matricula, e.cliente, e.telefono, e.canal, e.plantilla, e.variables,
        e.modo, e.estado, e.motivo, e.detalle, e.creado_en FROM avisos_envios e LEFT JOIN avisos_reglas r ON r.id=e.regla_id
      WHERE ${w.join(' AND ')} ORDER BY e.creado_en DESC LIMIT 300`, p);
    return { ok: true, envios: filas };
  });

  // 📱 Probar: manda ya el mensaje de la regla al móvil de prueba con los datos de una OT (sin esperar al disparador)
  app.post('/api/automaticos/reglas/:id/probar', pre, async (req, reply) => {
    const r = await one('SELECT * FROM avisos_reglas WHERE id=$1 AND tenant_id=$2', [Number(req.params.id) || 0, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe esa regla' });
    const ds = await dataset(req.tenant.id, 'ots_abiertas');
    const o = ((ds && ds.filas) || []).find(x => String(x.idOT) === String((req.body || {}).ot || ''));
    if (!o) return reply.code(404).send({ ok: false, error: 'Elige una OT abierta' });
    const tp = telefonoPrueba(req.tenant);
    const x = { clave: r.clave + '|prueba|' + o.idOT + '|' + Date.now(), ot_ref: String(o.idOT), ot_num: String(o.NumOT || ''), matricula: String(o.Matricula || ''),
      cliente: [o.NombreCliente, o.CodigoCliente ? '(cód. ' + o.CodigoCliente + ')' : ''].filter(Boolean).join(' '), telefono: movilDe(o), acciones: accionesPara(r, o), regla_nombre: r.nombre };
    const wa = x.acciones.find(a => a.tipo === 'whatsapp');
    const e = await one(`INSERT INTO avisos_envios(tenant_id, regla_id, clave, ot_ref, ot_num, matricula, cliente, telefono, canal, plantilla, variables, modo, estado, detalle)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'prueba','pendiente',$12) RETURNING id`, [req.tenant.id, r.id, x.clave, x.ot_ref, x.ot_num, x.matricula, x.cliente, x.telefono,
      wa ? 'whatsapp' : 'interno', wa ? wa.plantilla : '', JSON.stringify(wa ? wa.variables : {}), JSON.stringify({ acciones: x.acciones, probar: true, quien: req.user.nombre })]);
    const res = await ejecutar(req.tenant, e.id, x, tp);
    await auditar(req.tenant.id, req.user.id, 'automaticos_probar', { regla: r.clave, ot: x.ot_num, estado: res.estado });
    return res.estado === 'enviado' ? { ok: true, msg: 'Enviado a tu móvil' + (res.wamid ? '' : ' (aviso interno)') } : reply.code(400).send({ ok: false, error: res.error || 'No se pudo enviar' });
  });

  // Visto bueno de un envío que lo pide (revisión, encuesta): se manda ya; o se descarta
  app.post('/api/automaticos/envios/:id/:accion', pre, async (req, reply) => {
    const acc = req.params.accion;
    if (!['aprobar', 'descartar'].includes(acc)) return reply.code(404).send({ ok: false, error: 'Acción no válida' });
    const e = await one("SELECT e.*, r.nombre AS regla_nombre FROM avisos_envios e LEFT JOIN avisos_reglas r ON r.id=e.regla_id WHERE e.id=$1 AND e.tenant_id=$2", [Number(req.params.id) || 0, req.tenant.id]);
    if (!e) return reply.code(404).send({ ok: false, error: 'No existe ese envío' });
    if (e.estado !== 'aprobar') return reply.code(409).send({ ok: false, error: 'Ese envío ya no espera tu visto bueno' });
    await auditar(req.tenant.id, req.user.id, 'automaticos_' + acc, { id: e.id, regla: e.regla_nombre, matricula: e.matricula });
    if (acc === 'descartar') { await q("UPDATE avisos_envios SET estado='omitido', motivo='descartado' WHERE id=$1", [e.id]); return { ok: true, msg: 'Descartado' }; }
    const { normTel } = await import('../taller/telefonos.js');
    const elegido = (req.body || {}).telefono ? normTel(req.body.telefono) : '';
    if ((req.body || {}).telefono && !elegido) return reply.code(400).send({ ok: false, error: 'Ese teléfono no es válido' });
    await q("UPDATE avisos_envios SET estado='pendiente' WHERE id=$1", [e.id]);
    const x = { ...e, telefono: e.modo === 'prueba' ? e.telefono : (elegido || e.telefono), acciones: (e.detalle || {}).acciones || [], regla_nombre: e.regla_nombre || '' };
    const destino = e.modo === 'prueba' ? telefonoPrueba(req.tenant) : (elegido || e.telefono);
    const res = await ejecutar(req.tenant, e.id, x, destino);
    return res.estado === 'enviado' ? { ok: true, msg: 'Enviado' } : reply.code(400).send({ ok: false, error: res.error || 'No se pudo enviar' });
  });

  // ---------- Envío a mano de un aviso desde la OT (24/11/2026), por si no salió solo ----------
  // Vale cualquier aviso de WhatsApp de las reglas que tenga que ver con la OT (no ITV, revisión del libro ni llamada perdida).
  // Sale aunque la regla esté en simulación o prueba: lo decide quien lo pulsa. Queda en avisos_envios (manual) y en el histórico de WhatsApp.
  const NO_MANUAL = ['itv', 'revision', 'llamada_perdida', 'reenvio_or', 'recordatorio_presupuesto_app'];
  const preDocs = { preHandler: requiere('taller.docs_enviar') };
  async function filaOT(tenant, ref) {
    const ds = await dataset(tenant.id, 'ots_abiertas');
    const o = ((ds && ds.filas) || []).find(x => String(x.idOT) === String(ref));
    if (o) return o;
    // OT ya cerrada: datos de la ficha de la app
    const c = await one(`SELECT o.id, o.origen, o.serie, o.numero, o.entrada, o.situacion, c.nombre, c.movil, c.codigo, v.matricula, v.modelo, m.nombre AS marca FROM ots o
        LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
        WHERE o.tenant_id=$1 AND ((o.origen='gemicar' AND o.origen_id=$2) OR (o.origen='app' AND $2 ~ '^9[0-9]{8}$' AND o.id = substr($2,2)::int)) LIMIT 1`, [tenant.id, String(ref)]).catch(() => null);
    if (!c) return null;
    return { idOT: String(ref), NumOT: (c.origen === 'app' && c.serie === 'APP' ? 'APP-' : '1-' + (c.serie || 'A') + '-') + c.numero, Matricula: c.matricula || '', Marca: c.marca || '', Modelo: c.modelo || '',
      NombreCliente: c.nombre || '', CodigoCliente: c.codigo || '', Movil: String(c.movil || '').replace(/^\+34/, ''), FechaEntrada: '', idSituacion: c.situacion || '', Estado: '1' };
  }
  const documentoListo = async (tenantId, ref, tipo) => { const refs = await (await import('../admin/apagado-gemicar.js')).refsOT(tenantId, ref);
    return !!(await one('SELECT 1 FROM documentos WHERE tenant_id=$1 AND ot_ref = ANY($2) AND tipo=$3 AND borrado_en IS NULL AND archivo <> \'\' LIMIT 1', [tenantId, refs, tipo]).catch(() => null)); };

  app.get('/api/automaticos/ot/:ref/manual', preDocs, async (req, reply) => {
    const t = req.tenant;
    await sembrarReglas(t.id).catch(() => {});
    const o = await filaOT(t, req.params.ref);
    if (!o) return reply.code(404).send({ ok: false, error: 'No encuentro la OT' });
    const tel = movilDe(o);
    const baja = tel ? !!(await one('SELECT 1 FROM avisos_bajas WHERE tenant_id=$1 AND telefono=$2', [t.id, tel])) : false;
    const reglas = await all('SELECT * FROM avisos_reglas WHERE tenant_id=$1 ORDER BY orden, id', [t.id]);
    const avisos = [];
    for (const r of reglas) {
      if (NO_MANUAL.includes(r.clave)) continue;
      const wa = accionesPara(r, o).find(a => a.tipo === 'whatsapp');
      if (!wa || !PLANTILLAS[wa.plantilla]) continue;
      let plantilla = wa.plantilla, nota = '';
      const doc = PLANTILLAS[plantilla].documento;
      if (doc && !(await documentoListo(t.id, o.idOT, doc))) {
        if (wa.plantillaSinAdjunto && PLANTILLAS[wa.plantillaSinAdjunto]) { plantilla = wa.plantillaSinAdjunto; nota = 'Sin ' + doc.toUpperCase() + ' de la app: sale sin adjunto'; }
        else nota = '⚠️ Falta el ' + doc.toUpperCase() + ' de la app: no se puede enviar';
      }
      const sp = PLANTILLAS[plantilla];
      const falta = sp.cuerpo.find(k => !String(wa.variables[k] || '').trim());
      const ult = await one(`SELECT estado, motivo, modo, creado_en, (detalle->>'manual') AS manual FROM avisos_envios WHERE tenant_id=$1 AND regla_id=$2 AND ot_ref=$3 ORDER BY creado_en DESC LIMIT 1`, [t.id, r.id, String(o.idOT)]);
      avisos.push({ regla: r.id, clave: r.clave, nombre: r.nombre, modo: r.modo, plantilla, texto: sp.texto(wa.variables), nota,
        bloqueado: (doc && nota.startsWith('⚠️')) || !!falta, falta: falta ? 'Falta el dato «' + falta + '»' + (falta === 'hora_txt' ? ' (la cita no tiene hora)' : '') : '', ultimo: ult || null });
    }
    const { telefonosDe } = await import('../taller/telefonos.js');
    const telefonos = await telefonosDe(t.id, o).catch(() => []);
    const emails = await (await import('../taller/telefonos.js')).emailsDe(t.id, o).catch(() => []);
    return { ok: true, ot: o.NumOT, matricula: o.Matricula, cliente: o.NombreCliente, telefono: tel, telefonos, emails, baja, telPrueba: telefonoPrueba(t), avisos };
  });

  app.post('/api/automaticos/ot/:ref/manual', preDocs, async (req, reply) => {
    const t = req.tenant, b = req.body || {};
    const r = await one('SELECT * FROM avisos_reglas WHERE id=$1 AND tenant_id=$2', [Number(b.regla) || 0, t.id]);
    if (!r || NO_MANUAL.includes(r.clave)) return reply.code(404).send({ ok: false, error: 'Ese aviso no se puede mandar desde la OT' });
    const o = await filaOT(t, req.params.ref);
    if (!o) return reply.code(404).send({ ok: false, error: 'No encuentro la OT' });
    // 04/12/2026: por correo (el texto del aviso; con el PDF si el aviso lleva documento)
    if (b.canal === 'correo' && !b.prueba) {
      const { emailValido } = await import('../taller/telefonos.js');
      const para = String(b.email || '').split(/[,;\s]+/).filter(Boolean);
      if (!para.length || !para.every(emailValido)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
      const wa = accionesPara(r, o).find(a => a.tipo === 'whatsapp');
      if (!wa || !PLANTILLAS[wa.plantilla]) return reply.code(400).send({ ok: false, error: 'Ese aviso no tiene texto para mandar' });
      let plantilla = wa.plantilla;
      const docTipo = PLANTILLAS[plantilla].documento;
      const refs = docTipo ? await (await import('../admin/apagado-gemicar.js')).refsOT(t.id, o.idOT) : [];
      const doc = docTipo ? await one("SELECT * FROM documentos WHERE tenant_id=$1 AND ot_ref = ANY($2) AND tipo=$3 AND borrado_en IS NULL AND archivo <> '' ORDER BY id DESC LIMIT 1", [t.id, refs, docTipo]).catch(() => null) : null;
      if (docTipo && !doc) { if (wa.plantillaSinAdjunto && PLANTILLAS[wa.plantillaSinAdjunto]) plantilla = wa.plantillaSinAdjunto; else return reply.code(400).send({ ok: false, error: 'Falta el ' + docTipo.toUpperCase() + ' de la app: no se puede enviar' }); }
      const sp = PLANTILLAS[plantilla];
      const falta = sp.cuerpo.find(k => !String(wa.variables[k] || '').trim());
      if (falta) return reply.code(400).send({ ok: false, error: 'Falta el dato «' + falta + '»' });
      const { empresa } = await import('../../empresa.js');
      const emp = empresa(t).nombre || t.nombre || '';
      const texto = String(sp.texto(wa.variables)).replace(/\*/g, '').trim() + '\n\n' + emp, asunto = r.nombre + (o.Matricula ? ' · ' + o.Matricula : '') + ' · ' + emp;
      let env;
      if (doc) env = await (await import('../archivo/documentos.js')).enviarDocumentoCorreo(t, doc, { para: para.join(','), asunto, texto, user: req.user, req });
      else { const x = await (await import('../../n8n.js')).enviarCorreo(t, { para: para.join(','), asunto, texto, remitente: emp }); env = x.ok ? { ok: true, para: para.join(', ') } : { ok: false, error: x.error || 'No se pudo enviar el correo' }; }
      await q(`INSERT INTO avisos_envios(tenant_id, regla_id, clave, ot_ref, ot_num, matricula, cliente, telefono, canal, plantilla, variables, texto, modo, estado, motivo, detalle)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'correo',$9,$10,$11,'real',$12,$13,$14)`, [t.id, r.id, r.clave + '|manual|' + o.idOT + '|' + Date.now(), String(o.idOT), String(o.NumOT || ''), String(o.Matricula || ''),
        [o.NombreCliente, o.CodigoCliente ? '(cód. ' + o.CodigoCliente + ')' : ''].filter(Boolean).join(' '), para.join(', '), plantilla, JSON.stringify(wa.variables), texto, env.ok ? 'enviado' : 'error', env.ok ? '' : String(env.error || '').slice(0, 300), JSON.stringify({ manual: true, quien: req.user.nombre, correo: para.join(', ') })]);
      await auditar(t.id, req.user.id, 'automaticos_manual', { regla: r.clave, ot: o.NumOT, canal: 'correo', estado: env.ok ? 'enviado' : 'error' });
      return env.ok ? { ok: true, msg: 'Aviso enviado por correo a ' + para.join(', ') } : reply.code(502).send({ ok: false, error: env.error });
    }
    // teléfono elegido al enviar (como en los documentos); si no, el móvil del cliente
    const { normTel, recordarTel } = await import('../taller/telefonos.js');
    const tel = b.telefono ? normTel(b.telefono) : movilDe(o), prueba = !!b.prueba;
    if (b.telefono && !tel) return reply.code(400).send({ ok: false, error: 'Ese teléfono no es válido' });
    if (!prueba && !tel) return reply.code(400).send({ ok: false, error: 'La OT no tiene un móvil del cliente' });
    if (!prueba && b.telefono) await recordarTel(t.id, o, tel, req.user.id);
    if (!prueba && await one('SELECT 1 FROM avisos_bajas WHERE tenant_id=$1 AND telefono=$2', [t.id, tel])) return reply.code(400).send({ ok: false, error: 'Ese cliente pidió no recibir avisos' });
    const acciones = accionesPara(r, o).filter(a => a.tipo === 'whatsapp');
    const wa = acciones[0];
    if (!wa) return reply.code(400).send({ ok: false, error: 'Ese aviso no manda WhatsApp' });
    const x = { clave: r.clave + '|manual|' + o.idOT + '|' + Date.now(), ot_ref: String(o.idOT), ot_num: String(o.NumOT || ''), matricula: String(o.Matricula || ''),
      cliente: [o.NombreCliente, o.CodigoCliente ? '(cód. ' + o.CodigoCliente + ')' : ''].filter(Boolean).join(' '), telefono: tel, acciones, regla_nombre: r.nombre + ' (a mano)' };
    const e = await one(`INSERT INTO avisos_envios(tenant_id, regla_id, clave, ot_ref, ot_num, matricula, cliente, telefono, canal, plantilla, variables, modo, estado, detalle)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'whatsapp',$9,$10,$11,'pendiente',$12) RETURNING id`, [t.id, r.id, x.clave, x.ot_ref, x.ot_num, x.matricula, x.cliente, tel,
      wa.plantilla, JSON.stringify(wa.variables), prueba ? 'prueba' : 'real', JSON.stringify({ acciones, manual: true, quien: req.user.nombre })]);
    const res = await ejecutar(t, e.id, x, prueba ? telefonoPrueba(t) : tel);
    await auditar(t.id, req.user.id, 'automaticos_manual', { regla: r.clave, ot: x.ot_num, prueba, estado: res.estado });
    return res.estado === 'enviado' ? { ok: true, msg: prueba ? 'Enviado a tu móvil de prueba' : 'Aviso enviado al cliente' } : reply.code(400).send({ ok: false, error: res.error || 'No se pudo enviar' });
  });

  // n8n («QuickTalk · Llamadas perdidas») pregunta qué hacer con una llamada perdida (x-api-key)
  app.post('/api/ingest/automaticos/llamada', { preHandler: requiereApiKey }, async req => llamadaPerdida(req.tenant, req.body || {}));

  // Pasar el motor ahora (sin esperar a la vuelta de cada 5 minutos)
  app.post('/api/automaticos/revisar', pre, async req => {
    const n = await revisarTenant(req.tenant);
    return { ok: true, nuevos: n };
  });
}
