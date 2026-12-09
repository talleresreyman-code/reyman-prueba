import crypto from 'node:crypto';
import { apuntarWhatsApp } from '../whatsapp/registro.js';
// Gestor de avisos automáticos · envío (fase 2, 23/11/2026).
// La app decide y n8n entrega: «App Reyman · enviar mensaje (WhatsApp)» (webhook reyman-app-mensaje, cabecera x-reyman-app).
// PLANTILLAS: cómo se rellena cada plantilla de Meta, igual que en los flujos de n8n que mandaban hasta ahora
// (parámetros del cuerpo, documento de cabecera y botones de respuesta rápida).
import fs from 'node:fs';
import { one, q } from '../../db.js';
import { llamarN8n } from '../../n8n.js';
import { rutaAbsoluta } from '../archivo/emitir.js';

export const TELEFONO_PRUEBA = '34605659940';   // móvil de José (el mismo que usaban los modos prueba de n8n)
export const telefonoPrueba = tenant => String(((tenant.config || {}).automaticos || {}).telefonoPrueba || TELEFONO_PRUEBA).replace(/\D/g, '');

// cuerpo: variables en orden · documento: tipo de documento de la app en la cabecera · botones: nº de respuestas rápidas con payload
export const PLANTILLAS = {
  cita_confirmada: { cuerpo: ['fecha_txt', 'hora_txt'], texto: v => `Hola, te escribimos de Talleres Reyman SL para recordarte que tienes una cita programada 📅 con nosotros el día ${v.fecha_txt} a las ${v.hora_txt} h. Por favor, confírmanos si podrás asistir. [botones: Confirmo la cita / Necesito cambiarla]` },
  cita_confirmada_sustitucion: { cuerpo: ['fecha_txt', 'hora_txt'], texto: v => `Hola, te escribimos de Talleres Reyman SL para recordarte que tienes una cita programada 📅 con nosotros el día ${v.fecha_txt} a las ${v.hora_txt} h (con coche de sustitución). [botones: Confirmo la cita / Necesito cambiarla]` },
  cita_reconfirmada: { cuerpo: ['fecha_txt', 'hora_txt'], texto: v => `Hola, te recordamos tu cita en Talleres Reyman el ${v.fecha_txt} a las ${v.hora_txt} h 📅 ¿Nos confirmas tu asistencia? [botones: Allí estaré / Necesito cambiarla]` },
  vehiculo_en_reparacion: { cuerpo: [], texto: () => 'Hola, desde Talleres Reyman te confirmamos que tu vehículo ya está en reparación 🔧. ¿Quieres que te avisemos por este WhatsApp cuando esté terminado? [botones: Sí, avisadme / No, gracias]' },
  vehiculo_en_reparacion_or: { cuerpo: [], documento: 'or', texto: () => '[Adjunto: OR] Hola, desde Talleres Reyman te confirmamos que tu vehículo ya está en reparación 🔧. [botones: Sí, avisadme / No, gracias]' },
  presupuesto_enviado: { cuerpo: ['vehiculo'], documento: 'pre', botones: ['presu_ok', 'presu_dudas'], texto: v => `[Adjunto: PRE] Hola, desde Talleres Reyman te enviamos el presupuesto de tu ${v.vehiculo} 🚗🔧. [botones: Acepto, quiero cita / Tengo dudas]` },
  presupuesto_vehiculo_parado: { cuerpo: ['vehiculo'], documento: 'pre', botones: ['presu_ok', 'presu_dudas'], texto: v => `[Adjunto: PRE] Hola, desde Talleres Reyman te enviamos el presupuesto de la reparación de tu ${v.vehiculo} 🚗🔧. Queda parado en el taller a la espera de tu aprobación. [botones: Acepto la reparación / Tengo dudas]` },
  recordatorio_presupuesto: { cuerpo: ['vehiculo', 'enlace_presupuesto'], botones: ['presu_ok', 'presu_dudas', 'presu_no'], texto: v => `[Recordatorio de presupuesto] Tienes pendiente de respuesta el presupuesto de tu ${v.vehiculo}. ${v.enlace_presupuesto} [botones: Acepto, quiero cita / Tengo dudas / No acepto]` },
  recordatorio_presupuesto_parado: { cuerpo: ['vehiculo', 'enlace_presupuesto'], botones: ['presu_ok', 'presu_dudas'], texto: v => `[Recordatorio de presupuesto] Tu ${v.vehiculo} sigue parado en el taller a la espera de que apruebes el presupuesto. ${v.enlace_presupuesto} [botones: Acepto la reparación / Tengo dudas]` },
  vehiculo_terminado: { cuerpo: [], texto: () => 'Hola, desde Talleres Reyman te informamos que hemos terminado la reparación de tu vehículo y puedes pasar a recogerlo. (dirección, Maps y horario)' },
  vehiculo_terminado_albaran: { cuerpo: [], documento: 'alb', texto: () => '[Adjunto: ALB] Hola, desde Talleres Reyman te informamos que hemos terminado la reparación de tu vehículo y puedes pasar a recogerlo. (dirección, Maps y horario)' },
  recordatorio_itv: { cuerpo: ['nombre', 'vehiculo', 'matricula', 'fecha_txt'], texto: v => `Hola ${v.nombre}, la ITV de tu ${v.vehiculo} (${v.matricula}) vence el ${v.fecha_txt}. En Talleres Reyman podemos encargarnos de pasarla. ¿Te reservamos cita? [botones: Pedir cita / Ahora no / No recibir avisos]` },
  recordatorio_revision: { cuerpo: ['nombre', 'vehiculo', 'matricula'], texto: v => `Hola ${v.nombre}, a tu ${v.vehiculo} (${v.matricula}) le toca la revisión. ¿Te reservamos cita en Talleres Reyman? [botones: Pedir cita / Ahora no]` },
  encuesta_satisfaccion_ot: { cuerpo: ['nombre', 'coche'], encuesta: true, texto: v => `Hola ${v.nombre}, hace unos días reparamos tu ${v.coche} en Talleres Reyman. ¿Nos cuentas qué tal fue? Es menos de 1 minuto. [botón: enlace a la encuesta]` },
  llamada_perdida: { cuerpo: [], idioma: 'es', texto: () => 'Hola, te escribimos de Talleres Reyman porque nos has llamado y no hemos podido atenderte. Cuéntanos por aquí en qué podemos ayudarte y te respondemos lo antes posible. Te atiende un asistente automático; si prefieres hablar con una persona, indícanoslo.' },
  resena_google: { cuerpo: ['matricula'], texto: v => `Hola, gracias por confiar en Talleres Reyman 🙂 Esperamos que todo vaya bien con tu vehículo ${v.matricula}. Si has quedado satisfecho, nos ayudaría mucho tu opinión en Google. [botones: Dejar mi opinión / No, gracias]` }
};

// Último documento de la app de ese tipo para la OT (OR de la recepción, PRE, ALB…)
async function documentoDe(tenant, otRef, tipo) {
  const tenantId = tenant.id;
  // 01/12/2026: primero lo que hay en la app (albarán previo, presupuesto, OR), sacado al momento con su última versión
  const app = await (await import('../archivo/documentos.js')).documentoParaEnviar(tenant, otRef, tipo).catch(() => null);
  const refs = await (await import('../admin/apagado-gemicar.js')).refsOT(tenantId, otRef);
  const d = app || await one(`SELECT * FROM documentos WHERE tenant_id=$1 AND ot_ref = ANY($2) AND tipo=$3 AND borrado_en IS NULL ORDER BY creado_en DESC, version DESC LIMIT 1`,
    [tenantId, refs, tipo]).catch(() => null);
  if (!d || !d.archivo) return null;
  try {
    const buf = fs.readFileSync(rutaAbsoluta(d.archivo));
    const num = String(d.numero || d.ot_num || '').replace(/[\\/:*?"<>|]/g, '_');
    return { base64: buf.toString('base64'), nombre: (tipo.toUpperCase() + ' ' + num).trim().slice(0, 80) + '.pdf' };
  } catch (e) { return null; }
}

// Prepara el mensaje de WhatsApp de una acción (con su documento si lo lleva; si falta y hay plantilla sin adjunto, usa esa)
export async function prepararWhatsApp(tenant, accion, x) {
  let plantilla = accion.plantilla;
  let spec = PLANTILLAS[plantilla];
  if (!spec) return { error: 'Plantilla sin definir en la app: ' + plantilla };
  let documento = null;
  if (spec.documento) {
    documento = await documentoDe(tenant, x.ot_ref, spec.documento);
    if (!documento) {
      if (accion.plantillaSinAdjunto && PLANTILLAS[accion.plantillaSinAdjunto]) { plantilla = accion.plantillaSinAdjunto; spec = PLANTILLAS[plantilla]; }
      else return { error: 'Falta el documento ' + spec.documento.toUpperCase() + ' de la OT en la app' };
    }
  }
  const v = accion.variables || {};
  const falta = spec.cuerpo.find(k => !String(v[k] || '').trim());
  if (falta) return { error: 'Falta el dato «' + falta + '» para la plantilla ' + plantilla };
  // Encuesta: la app crea el código del enlace (talleresreyman.com/encuesta/?t=…) y n8n guarda la fila en «Encuestas · Satisfacción»
  let encuesta = null, botonUrl = '';
  if (spec.encuesta) {
    const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    botonUrl = Array.from(crypto.randomBytes(32), n => ABC[n % ABC.length]).join('');
    encuesta = { token: botonUrl, cod_cliente: (String(x.cliente || '').match(/cód\. (\d+)/) || [])[1] || '', nombre: String(x.cliente || '').replace(/\s*\(cód\. \d+\)\s*$/, ''),
      telefono: x.telefono || '', id_ot: String(x.ot_ref || ''), num_ot: String(x.ot_num || ''), matricula: String(x.matricula || ''), vehiculo: String(v.coche || ''),
      fecha_entrega: new Date().toISOString(), preguntar_conocio: true };
  }
  return {
    plantilla, parametros: spec.cuerpo.map(k => String(v[k])), documento, idioma: spec.idioma || 'es_ES', botonUrl, encuesta,
    botones: (spec.botones || []).map(b => b + '|auto|' + x.clave),
    registro: spec.texto(v)
  };
}

// Aviso interno en el Centro de avisos de la app
export async function avisoInterno(tenant, accion, x) {
  const ref = 'auto:' + x.clave;
  const detalle = [x.ot_num ? 'OT ' + x.ot_num : '', x.matricula, x.cliente, x.telefono ? '📞 ' + x.telefono.replace(/^34/, '') : '', x.detalle_txt || ''].filter(Boolean).join(' · ');
  const ya = await one("SELECT id FROM avisos WHERE tenant_id=$1 AND ref=$2", [tenant.id, ref]);
  if (ya) return { ok: true, id: ya.id };
  const r = await one(`INSERT INTO avisos(categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado,tenant_id)
    VALUES ($1,'normal',$2,$3,$4,$5,'Avisos automáticos',$6,'[]','pendiente',$7) RETURNING id`,
    [accion.categoria || 'clientes', String(accion.titulo || 'Aviso').slice(0, 300), detalle, String(x.matricula || '').toUpperCase().slice(0, 20), String(x.telefono || '').slice(0, 20), ref, tenant.id]);
  return { ok: true, id: r.id };
}

// Ejecuta las acciones de una decisión ya apuntada (estado «pendiente») y deja el resultado en avisos_envios
export async function ejecutar(tenant, envioId, x, destino) {
  const resultado = { acciones: [] };
  let estado = 'enviado', error = '', wamid = '', plantillaUsada = '';
  for (const a of x.acciones || []) {
    if (a.tipo === 'interno') {
      const r = await avisoInterno(tenant, a, x).catch(e => ({ ok: false, error: String(e.message || e) }));
      resultado.acciones.push({ tipo: 'interno', ok: r.ok, id: r.id, error: r.error });
      continue;
    }
    if (a.tipo !== 'whatsapp') continue;
    const m = await prepararWhatsApp(tenant, a, x);
    if (m.error) { estado = 'error'; error = m.error; resultado.acciones.push({ tipo: 'whatsapp', ok: false, error: m.error }); continue; }
    plantillaUsada = m.plantilla;
    const r = await llamarN8n(tenant, 'whatsapp', { telefono: destino, plantilla: m.plantilla, parametros: m.parametros, botones: m.botones, documento: m.documento,
      idioma: m.idioma, botonUrl: m.botonUrl, encuesta: m.encuesta ? { ...m.encuesta, prueba: destino !== x.telefono } : null,
      cliente: x.cliente, registro: m.registro, origen: 'Avisos automáticos · ' + x.regla_nombre, prueba: destino !== x.telefono }, { ruta: 'reyman-app-mensaje' });
    const okEnv = !!(r.ok && r.respuesta && r.respuesta.wamid);
    await apuntarWhatsApp(tenant.id, { ot_ref: x.ot_ref, ot_num: x.ot_num, matricula: x.matricula, telefono: destino, que: (x.regla_nombre || 'Aviso') + ' · ' + m.plantilla + (m.documento ? ' + ' + m.documento.nombre : ''),
      origen: destino !== x.telefono ? 'prueba' : 'automatico', wamid: okEnv ? r.respuesta.wamid : '', error: okEnv ? '' : ((r.respuesta && r.respuesta.error) || r.error || 'Sin respuesta de n8n') });
    if (okEnv) { wamid = r.respuesta.wamid; resultado.acciones.push({ tipo: 'whatsapp', ok: true, wamid, plantilla: m.plantilla, documento: m.documento ? m.documento.nombre : '', encuesta: m.botonUrl || undefined }); }
    else { estado = 'error'; error = (r.respuesta && r.respuesta.error) || r.error || 'Sin respuesta de n8n'; resultado.acciones.push({ tipo: 'whatsapp', ok: false, error }); }
  }
  await q(`UPDATE avisos_envios SET estado=$1, motivo=$2, detalle = detalle || $3::jsonb, plantilla = CASE WHEN $4 <> '' THEN $4 ELSE plantilla END WHERE id=$5`,
    [estado, error.slice(0, 300), JSON.stringify({ resultado, wamid, destino, enviado_en: new Date().toISOString() }), plantillaUsada, envioId]);
  return { estado, error, wamid };
}
