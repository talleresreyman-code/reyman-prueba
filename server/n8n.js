// Llamadas de la app a n8n: un webhook por taller (tenants.config.n8n.url + clave).
// «ruta» cambia el último tramo de la URL para ir a otro webhook del mismo n8n (p. ej. reyman-app-gmail).
export async function llamarN8n(tenant, tipo, datos, { ruta = '' } = {}) {
  const c = (tenant.config || {}).n8n || {};
  if (!c.url) return { ok: false, error: 'La integración con n8n no está configurada' };
  try {
    const r = await fetch(ruta ? c.url.replace(/[^/]+$/, ruta) : c.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify(Object.assign({}, datos, { tipo, taller: tenant.slug })),
      signal: AbortSignal.timeout(20000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) return { ok: false, error: j.error || ('n8n respondió ' + r.status) };
    return { ok: true, respuesta: j };
  } catch (e) {
    return { ok: false, error: 'No se pudo contactar con n8n' };
  }
}

// Enviar un correo (con adjuntos) desde el Gmail del taller (talleresreyman@gmail.com), a través de n8n (webhook reyman-app-correo)
export async function enviarCorreo(tenant, { para, cc = '', asunto, texto, html = '', remitente = '', adjuntos = [] }) {
  const c = (tenant.config || {}).n8n || {};
  if (!c.url) return { ok: false, error: 'La integración con n8n no está configurada' };
  try {
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-correo'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify({ para, cc, asunto, texto, html, remitente, taller: tenant.slug, adjuntos: adjuntos.map(a => ({ nombre: a.nombre, tipo: a.tipo, base64: Buffer.from(a.datos).toString('base64') })) }),
      signal: AbortSignal.timeout(60000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) return { ok: false, error: j.error || ('n8n respondió ' + r.status) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'No se pudo contactar con n8n' };
  }
}
