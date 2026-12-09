// Puesto de firma con la Wacom STU (24/11/2026, migración 094). Desde el 01/12/2026 (migración 108) también un móvil, iPad o tablet
// puede ser puesto de firma (tipo «pantalla»: se firma con el dedo) y quien pide la firma elige a qué puesto la manda (destino).
// · Cualquier dispositivo con «firma.pedir» pide la firma (botón «🖊️ Wacom» junto a los recuadros de firma: recepción,
//   aceptación del presupuesto, entrega, coche de cortesía). La petición entra en la cola firma_solicitudes.
// · El puesto (pantalla «Puesto de firma», permiso «firma.puesto») está abierto en Chrome en el PC de la Wacom (OFICINA 3).
//   Cada pocos segundos da señal de vida y toma la siguiente petición; maneja la Wacom con STU SigCaptX (servicio local
//   del PC, wss://localhost:9000) y devuelve la imagen de la firma. Solo se conecta a la Wacom mientras hay una firma en curso.
// · Quien la pidió consulta la petición hasta que está firmada y pone la imagen en su recuadro; el documento se guarda como siempre.
// Sin IA ni coste. La imagen solo se queda aquí 7 días; no se guardan los datos del trazo (serían datos biométricos).
import { all, one, q } from '../../db.js';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { requiere, auditar, sha256 } from '../../auth.js';
import { tiene } from '../../permisos.js';

export const modulo = { id: 'firma', titulo: 'Puesto de firma', corto: 'Firma', icono: 'firma', orden: 87, menu: true, permisos: ['firma.puesto'] };

export const TIPOS = ['presupuesto', 'recepcion', 'entrega', 'cortesia', 'devolucion', 'otro'];
export const PLAZOS = { pendienteMin: 10, enCursoMin: 8, vivoSeg: 45, guardarDias: 7, intentosOcupada: 3 };
const MAX_PNG = 600 * 1024;

const corta = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const nombrePuesto = s => corta(s, 40) || 'Puesto de firma';

// Caducar lo que se ha quedado colgado y borrar las imágenes viejas (se llama al consultar; es barato)
export async function mantener(tid) {
  await q(`UPDATE firma_solicitudes SET estado='caducada', resultado_en=now(), detalle='Nadie la firmó en ${PLAZOS.pendienteMin} min (¿está abierto el puesto de firma?)'
    WHERE tenant_id=$1 AND estado='pendiente' AND creado_en < now() - interval '${PLAZOS.pendienteMin} minutes'`, [tid]);
  await q(`UPDATE firma_solicitudes SET estado='caducada', resultado_en=now(), detalle='El puesto no devolvió la firma'
    WHERE tenant_id=$1 AND estado='en_curso' AND tomada_en < now() - interval '${PLAZOS.enCursoMin} minutes'`, [tid]);
  await q(`UPDATE firma_solicitudes SET firma_png=NULL
    WHERE tenant_id=$1 AND firma_png IS NOT NULL AND creado_en < now() - interval '${PLAZOS.guardarDias} days'`, [tid]);
}

async function puestos(tid) {
  const ps = await all(`SELECT nombre, tipo, ultimo_latido, servicio, wacom, ultimo_latido > now() - interval '${PLAZOS.vivoSeg} seconds' AS vivo
    FROM firma_puestos WHERE tenant_id=$1 AND ultimo_latido > now() - interval '30 days' ORDER BY ultimo_latido DESC`, [tid]);
  // tipo «pantalla» (01/12/2026): móvil, iPad o tablet donde se firma con el dedo; está listo con solo estar abierto
  return ps.map(p => ({ nombre: p.nombre, tipo: p.tipo || 'wacom', vivo: p.vivo, servicio: p.servicio, wacom: p.wacom, ultimo: p.ultimo_latido,
    listo: p.vivo && (p.tipo === 'pantalla' || (p.servicio && p.wacom)) }));
}

const salida = (s, conFirma) => ({
  id: Number(s.id), tipo: s.tipo, ref: s.ref, titulo: s.titulo, texto: s.texto, textoWacom: s.texto_wacom, firmante: s.firmante,
  estado: s.estado, puesto: s.puesto, creado: s.creado_en, tomada: s.tomada_en, resultado: s.resultado_en, detalle: s.detalle,
  firma: conFirma && s.estado === 'firmada' ? s.firma_png : null, destino: s.destino || ''
});

export function registrar(app) {
  const pedir = { preHandler: requiere('firma.pedir') };
  const puesto = { preHandler: requiere('firma.puesto') };
  // consultar una petición: quien pide o el puesto
  const alguno = { preHandler: [requiere(null), async (req, reply) => {
    if (!tiene(req.user.permisos, 'firma.pedir') && !tiene(req.user.permisos, 'firma.puesto')) return reply.code(403).send({ ok: false, error: 'No tienes permiso para esto' });
  }] };

  // 03/12/2026: firma por enlace (sin sesión). El enlace solo vale para esa firma, mientras no esté firmada, anulada o caducada.
  const porToken = async (req) => {
    const tk = String(req.params.token || '');
    if (!/^fx[A-Za-z0-9_-]{20,40}$/.test(tk)) return null;
    await mantener(req.tenant.id);
    return one(`SELECT * FROM firma_solicitudes WHERE tenant_id=$1 AND destino=$2`, [req.tenant.id, 'enlace:' + sha256(tk)]);
  };
  app.get('/api/firma/enlace/:token', async (req, reply) => {
    const s = await porToken(req);
    if (!s) return reply.code(404).send({ ok: false, error: 'Este enlace de firma no existe' });
    if (!['pendiente', 'en_curso'].includes(s.estado)) return reply.code(410).send({ ok: false, error: s.estado === 'firmada' ? 'Esta firma ya está hecha. Gracias.' : 'Este enlace ya no vale. Pide otro en el taller.' });
    if (s.estado === 'pendiente') await q(`UPDATE firma_solicitudes SET estado='en_curso', puesto='Móvil (enlace)', tomada_en=now(), intentos=intentos+1 WHERE id=$1 AND estado='pendiente'`, [s.id]);
    return { ok: true, taller: req.tenant.nombre || '', titulo: s.titulo, texto: s.texto, firmante: s.firmante };
  });
  app.post('/api/firma/enlace/:token', async (req, reply) => {
    const s = await porToken(req), b = req.body || {};
    if (!s) return reply.code(404).send({ ok: false, error: 'Este enlace de firma no existe' });
    if (!['pendiente', 'en_curso'].includes(s.estado)) return reply.code(410).send({ ok: false, error: 'Este enlace ya no vale. Pide otro en el taller.' });
    if (b.resultado === 'cancelada') {
      await q(`UPDATE firma_solicitudes SET estado='cancelada', resultado_en=now(), detalle='El cliente pulsó Cancelar en el móvil' WHERE id=$1`, [s.id]);
    } else {
      const png = String(b.firma || '');
      if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png) || png.length < 200) return reply.code(400).send({ ok: false, error: 'Falta la firma' });
      if (png.length > MAX_PNG) return reply.code(400).send({ ok: false, error: 'La firma es demasiado grande' });
      await q(`UPDATE firma_solicitudes SET estado='firmada', firma_png=$2, firmante=COALESCE(NULLIF($3,''), firmante), resultado_en=now(), detalle='', puesto='Móvil (enlace)' WHERE id=$1`, [s.id, png, corta(b.firmante, 80)]);
    }
    await auditar(req.tenant.id, null, 'firma_resultado', { id: Number(s.id), resultado: b.resultado === 'cancelada' ? 'cancelada' : 'firmada', puesto: 'enlace', ip: req.ip });
    return { ok: true };
  });

  // ¿Hay puesto de firma? (para enseñar o no el botón «🖊️ Wacom»)
  app.get('/api/firma/estado', pedir, async req => {
    await mantener(req.tenant.id);
    return { ok: true, puestos: await puestos(req.tenant.id) };
  });

  // Pedir una firma
  app.post('/api/firma/solicitudes', pedir, async (req, reply) => {
    const b = req.body || {};
    const tipo = TIPOS.includes(b.tipo) ? b.tipo : 'otro';
    const titulo = corta(b.titulo, 120) || 'Firma del cliente';
    const textoWacom = corta(b.textoWacom || titulo.replace(/^[^\p{L}\p{N}]+/u, ''), 110);
    // si quien pide vuelve a pedir, la anterior que nadie ha cogido se anula (solo hay una suya en cola)
    await q(`UPDATE firma_solicitudes SET estado='anulada', resultado_en=now(), detalle='Sustituida por otra petición'
      WHERE tenant_id=$1 AND pedido_por=$2 AND estado='pendiente'`, [req.tenant.id, req.user.id]);
    // 03/12/2026: «por enlace» (QR o WhatsApp) a cualquier móvil, sin dar nada de alta: la clave va en destino como «enlace:<huella>»
    const token = b.enlace ? 'fx' + crypto.randomBytes(18).toString('base64url') : '';
    const destino = token ? 'enlace:' + sha256(token) : b.destino ? nombrePuesto(b.destino) : '';
    const s = await one(`INSERT INTO firma_solicitudes(tenant_id,tipo,ref,titulo,texto,texto_wacom,firmante,pedido_por,destino)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.tenant.id, tipo, corta(b.ref, 60), titulo, String(b.texto == null ? '' : b.texto).trim().slice(0, 600), textoWacom, corta(b.firmante, 80), req.user.id, destino]);
    await auditar(req.tenant.id, req.user.id, 'firma_pedir', { id: Number(s.id), tipo, ref: s.ref, enlace: !!token });
    if (token) {
      const base = req.headers.host ? 'https://' + req.headers.host : '';
      const enlace = base + '/firmar.html#' + token;
      const qr = await QRCode.toString(enlace, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      return { ok: true, id: Number(s.id), enlace, qr, puestos: [], destino: '', listo: true, minutos: PLAZOS.pendienteMin, taller: req.tenant.nombre || '' };
    }
    const ps = await puestos(req.tenant.id);
    return { ok: true, id: Number(s.id), puestos: ps, destino, listo: ps.some(p => p.listo && (!destino || p.nombre === destino)) };
  });

  // 04/12/2026: mandar el enlace de firma por correo (desde el Gmail del taller)
  app.post('/api/firma/solicitudes/:id/correo', pedir, async (req, reply) => {
    const b = req.body || {}, email = String(b.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply.code(400).send({ ok: false, error: 'Pon un correo válido' });
    const tk = String(b.enlace || '').split('#')[1] || '';
    const s = await one('SELECT * FROM firma_solicitudes WHERE id=$1 AND tenant_id=$2', [Number(req.params.id) || 0, req.tenant.id]);
    if (!s || !tk || s.destino !== 'enlace:' + sha256(tk)) return reply.code(404).send({ ok: false, error: 'No existe ese enlace de firma' });
    if (!['pendiente', 'en_curso'].includes(s.estado)) return reply.code(410).send({ ok: false, error: 'Ese enlace ya no vale: pide otro' });
    const { enviarCorreo } = await import('../../n8n.js');
    const { empresa } = await import('../../empresa.js');
    const emp = empresa(req.tenant).nombre || req.tenant.nombre || '';
    const que = String(s.titulo || 'el documento').replace(/^[^\p{L}\p{N}]+/u, '');
    const r = await enviarCorreo(req.tenant, { para: email, asunto: 'Firma: ' + que + ' · ' + emp, remitente: emp,
      texto: 'Hola:\n\nPara firmar «' + que + '», abre este enlace en el móvil y firma con el dedo:\n' + b.enlace + '\n\nEl enlace vale ' + PLAZOS.pendienteMin + ' minutos.\n\n' + emp });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error || 'No se pudo enviar el correo' });
    await auditar(req.tenant.id, req.user.id, 'firma_enlace_correo', { id: Number(s.id), email });
    return { ok: true, msg: 'Enlace enviado a ' + email };
  });

  app.get('/api/firma/solicitudes/:id', alguno, async (req, reply) => {
    await mantener(req.tenant.id);
    const s = await one('SELECT * FROM firma_solicitudes WHERE id=$1 AND tenant_id=$2', [Number(req.params.id) || 0, req.tenant.id]);
    if (!s) return reply.code(404).send({ ok: false, error: 'No existe' });
    return { ok: true, solicitud: salida(s, true) };
  });

  app.post('/api/firma/solicitudes/:id/anular', pedir, async (req, reply) => {
    const s = await one(`UPDATE firma_solicitudes SET estado='anulada', resultado_en=now(), detalle='Anulada por quien la pidió'
      WHERE id=$1 AND tenant_id=$2 AND estado IN ('pendiente','en_curso') RETURNING *`, [Number(req.params.id) || 0, req.tenant.id]);
    if (!s) return reply.code(409).send({ ok: false, error: 'Ya no se puede anular' });
    await auditar(req.tenant.id, req.user.id, 'firma_resultado', { id: Number(s.id), resultado: 'anulada' });
    return { ok: true };
  });

  // El puesto: señal de vida y, si está libre, coge la siguiente petición
  app.post('/api/firma/puesto/latido', puesto, async req => {
    const b = req.body || {}, tid = req.tenant.id, nombre = nombrePuesto(b.puesto);
    const tipo = b.tipo === 'pantalla' ? 'pantalla' : 'wacom';
    await q(`INSERT INTO firma_puestos(tenant_id,nombre,ultimo_latido,servicio,wacom,user_id,tipo) VALUES ($1,$2,now(),$3,$4,$5,$6)
      ON CONFLICT (tenant_id,nombre) DO UPDATE SET ultimo_latido=now(), servicio=EXCLUDED.servicio, wacom=EXCLUDED.wacom, user_id=EXCLUDED.user_id, tipo=EXCLUDED.tipo`,
      [tid, nombre, !!b.servicio, !!b.wacom, req.user.id, tipo]);
    await mantener(tid);
    let sol = null;
    // coge la más antigua que sea para este puesto o para cualquiera
    if (b.tomar && (tipo === 'pantalla' || (b.servicio && b.wacom))) {
      sol = await one(`UPDATE firma_solicitudes SET estado='en_curso', puesto=$2, tomada_por=$3, tomada_en=now(), intentos=intentos+1
        WHERE id = (SELECT id FROM firma_solicitudes WHERE tenant_id=$1 AND estado='pendiente' AND (destino='' OR destino=$2) ORDER BY creado_en LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *`, [tid, nombre, req.user.id]);
    }
    const n = await one(`SELECT count(*)::int AS n FROM firma_solicitudes WHERE tenant_id=$1 AND estado='pendiente' AND (destino='' OR destino=$2)`, [tid, nombre]);
    const ultimas = await all(`SELECT s.*, u.nombre AS quien FROM firma_solicitudes s LEFT JOIN users u ON u.id=s.pedido_por
      WHERE s.tenant_id=$1 AND s.creado_en > now() - interval '1 day' ORDER BY s.id DESC LIMIT 10`, [tid]);
    return { ok: true, solicitud: sol ? salida(sol, false) : null, pendientes: n.n, ultimas: ultimas.map(s => Object.assign(salida(s, false), { quien: s.quien || '' })) };
  });

  // El puesto devuelve el resultado: firmada (con la imagen), cancelada (el cliente pulsó Cancelar),
  // ocupada (la Wacom la usa otro programa: vuelve a la cola hasta 3 veces) o error
  app.post('/api/firma/puesto/:id/resultado', puesto, async (req, reply) => {
    const b = req.body || {}, tid = req.tenant.id, id = Number(req.params.id) || 0;
    const s = await one('SELECT * FROM firma_solicitudes WHERE id=$1 AND tenant_id=$2', [id, tid]);
    if (!s) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (s.estado !== 'en_curso') return reply.code(409).send({ ok: false, error: s.estado === 'anulada' ? 'La han anulado' : 'Ya no está en curso', estado: s.estado });
    const res = String(b.resultado || '');
    const detalle = corta(b.detalle, 300);
    if (res === 'firmada') {
      const png = String(b.firma || '');
      if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png) || png.length < 200) return reply.code(400).send({ ok: false, error: 'Falta la imagen de la firma' });
      if (png.length > MAX_PNG) return reply.code(400).send({ ok: false, error: 'La imagen de la firma es demasiado grande' });
      await q(`UPDATE firma_solicitudes SET estado='firmada', firma_png=$2, firmante=COALESCE(NULLIF($3,''), firmante), resultado_en=now(), detalle='' WHERE id=$1`, [id, png, corta(b.firmante, 80)]);
    } else if (res === 'ocupada' && s.intentos < PLAZOS.intentosOcupada) {
      await q(`UPDATE firma_solicitudes SET estado='pendiente', puesto='', tomada_por=NULL, tomada_en=NULL, detalle=$2 WHERE id=$1`, [id, detalle || 'La Wacom estaba ocupada; se vuelve a intentar']);
    } else if (res === 'cancelada' || res === 'ocupada' || res === 'error') {
      const est = res === 'cancelada' ? 'cancelada' : 'error';
      const txt = res === 'cancelada' ? (detalle || 'El cliente pulsó Cancelar en la Wacom')
        : res === 'ocupada' ? 'La Wacom está ocupada (¿está GemiCar pidiendo una firma?). ' + detalle : detalle || 'Error en el puesto de firma';
      await q(`UPDATE firma_solicitudes SET estado=$2, resultado_en=now(), detalle=$3 WHERE id=$1`, [id, est, txt.slice(0, 300)]);
    } else return reply.code(400).send({ ok: false, error: 'Resultado no válido' });
    const fin = await one('SELECT estado FROM firma_solicitudes WHERE id=$1', [id]);
    await auditar(tid, req.user.id, 'firma_resultado', { id, resultado: fin.estado, puesto: s.puesto });
    return { ok: true, estado: fin.estado };
  });
}
