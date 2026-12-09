// Llamadas perdidas desde los teléfonos fijos Yealink (28/11/2026). Sustituye al correo de QuickTalk.
// Cada teléfono avisa con su «URL de acción» (Funciones → URL de acción) de cada llamada perdida y de cada llamada contestada:
//   GET /api/telefonos/evento?clave=<la de la agenda>&tipo=perdida|contestada&num=$remote
// Misma seguridad que la agenda (agenda-fijos.js): clave propia + solo la IP pública del taller. Cada evento va a la auditoría.
// Como la cola de Orange hace sonar a la vez los dos fijos (Alba y José), una llamada que coge uno puede salir como «perdida»
// en el otro, y una que no coge nadie sale perdida en los dos. Por eso la perdida espera unos segundos: si en ese rato (o
// justo antes) algún fijo ha contestado a ese número, no es perdida; si no, se avisa UNA sola vez.
// La llamada perdida sigue el mismo camino que la de QuickTalk: n8n («QuickTalk · Llamadas perdidas → WhatsApp», webhook
// reyman-app-llamada-fijo) mira si hay conversación de WhatsApp en 24 h, pausa de IA o contacto especial y llama a
// /api/ingest/automaticos/llamada; la app decide, manda el WhatsApp si toca, apunta la llamada y deja el aviso.
// Si n8n no contesta, la app la procesa directamente (sin esos datos de WhatsApp).
import { one } from '../../db.js';
import { auditar } from '../../auth.js';
import { comprobarAcceso } from './agenda-fijos.js';
import { llamadaPerdida } from '../automaticos/motor.js';
import { evento as eventoVivo, fijosDe } from '../llamadas/vivo.js';

const ESPERA = () => Number(process.env.FIJOS_ESPERA_MS) || 30000;       // cuánto se espera antes de dar la llamada por perdida
const VENTANA = 120000;                                                 // contestada hasta 2 min antes también cuenta
const estado = new Map();                                               // tenant → { contestadas: Map(tel → ms), pendientes: Map(tel → {...}) }
const de = t => { if (!estado.has(t)) estado.set(t, { contestadas: new Map(), pendientes: new Map() }); return estado.get(t); };

// $remote de Yealink: «sip:600111222@ipcentrex…», «600111222», «+34600111222»… → 9 cifras (o '' si es interno u oculto)
export function telDe(remote) {
  let s = decodeURIComponent(String(remote || '')).trim().replace(/^sips?:/i, '').split('@')[0];
  let d = s.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = '00' + d.slice(1);
  d = d.replace(/\D/g, '');
  if (d.startsWith('0034') && d.length === 13) d = d.slice(4); else if (d.startsWith('34') && d.length === 11) d = d.slice(2);
  return /^[6789]\d{8}$/.test(d) ? d : '';
}
const fechaTxt = ms => new Date(ms).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');

async function avisar(tenant, tel, p) {
  const c = (tenant.config || {}).n8n || {};
  const nombre = ((await one(`SELECT nombre FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND (right(regexp_replace(coalesce(movil,''),'\\D','','g'),9)=$2 OR right(regexp_replace(coalesce(telefono,''),'\\D','','g'),9)=$2)
    ORDER BY id DESC LIMIT 1`, [tenant.id, tel]).catch(() => null)) || {}).nombre || '';
  const b = { clave: 'fijo-' + tel + '-' + Math.floor(p.primera / 60000), telefono: tel, nombre, fecha: fechaTxt(p.primera), opcion: 'Fijo', fijos: [...p.fijos] };
  let via = 'n8n';
  try {
    if (!c.url) throw new Error('sin n8n');
    const r = await fetch(c.url.replace(/[^/]+$/, 'reyman-app-llamada-fijo'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': c.clave || '' },
      body: JSON.stringify(b), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('n8n ' + r.status);
  } catch (e) {
    // sin n8n: la app la procesa sin saber si hay conversación de WhatsApp abierta
    via = 'app';
    await llamadaPerdida(tenant, { gmail_id: b.clave, telefono: tel, nombre, fecha: b.fecha, opcion: 'Fijo' }).catch(() => {});
  }
  await auditar(tenant.id, null, 'fijo_llamada_perdida', { tel, fijos: b.fijos, via });
}

// 28/11/2026 · El teléfono en la app (llamadas/vivo.js): además de perdida y contestada, el teléfono avisa al empezar a sonar,
// al llamar, al hablar, al colgar y al poner o quitar «no molestar». Cada uno se reconoce por su IP de la red del taller
// (&ip=$ip en la URL de acción): así su ventanita sale solo en la sesión de su dueño.
const TIPOS = ['perdida', 'contestada', 'entrante', 'saliente', 'establecida', 'terminada', 'dnd_si', 'dnd_no'];
const ipLocal = s => { const x = String(s || '').trim(); return /^\d{1,3}(\.\d{1,3}){3}$/.test(x) ? x : ''; };

export function registrarEventosFijos(app) {
  app.get('/api/telefonos/evento', async (req, reply) => {
    const t = req.tenant, qs = req.query || {};
    const no = await comprobarAcceso(req, 'evento');
    if (no) return reply.code(403).type('text/plain; charset=utf-8').send('No autorizado');
    const tipo = String(qs.tipo || ''), tel = telDe(qs.num), ipf = ipLocal(qs.ip), fijo = String(qs.ext || ipf || req.ip || '').slice(0, 40), ahora = Date.now();
    if (!TIPOS.includes(tipo)) return reply.code(400).type('text/plain; charset=utf-8').send('Tipo no valido');
    if (ipf) {
      const f = (await fijosDe(t.id)).find(x => x.ip === ipf);
      if (f) await eventoVivo(t, f, tipo, { remote: qs.num, nombre: qs.nom, callId: qs.cid }).catch(e => req.log.error(e, 'telefono en vivo'));
    }
    if (tipo !== 'perdida' && tipo !== 'contestada') return reply.type('text/plain; charset=utf-8').send('ok');
    if (!tel) return reply.type('text/plain; charset=utf-8').send('ok');          // interno u oculto: nada que avisar
    const e = de(t.id);
    for (const [k, v] of e.contestadas) if (ahora - v > VENTANA * 2) e.contestadas.delete(k);
    if (tipo === 'contestada') {
      e.contestadas.set(tel, ahora);
      const p = e.pendientes.get(tel);
      if (p) { clearTimeout(p.timer); e.pendientes.delete(tel); }
      return reply.type('text/plain; charset=utf-8').send('ok');
    }
    // perdida
    const c = e.contestadas.get(tel);
    if (c && ahora - c < VENTANA) return reply.type('text/plain; charset=utf-8').send('ok');   // la cogió el otro fijo
    const p = e.pendientes.get(tel);
    if (p) { p.fijos.add(fijo); return reply.type('text/plain; charset=utf-8').send('ok'); }      // ya se está esperando
    const nuevo = { primera: ahora, fijos: new Set([fijo]), timer: null };
    nuevo.timer = setTimeout(() => {
      e.pendientes.delete(tel);
      const c2 = e.contestadas.get(tel);
      if (c2 && c2 >= nuevo.primera - VENTANA) return;
      avisar(t, tel, nuevo).catch(() => {});
    }, ESPERA());
    if (nuevo.timer.unref) nuevo.timer.unref();
    e.pendientes.set(tel, nuevo);
    return reply.type('text/plain; charset=utf-8').send('ok');
  });
}
