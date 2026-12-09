// Agenda de la App Reyman en los teléfonos fijos Yealink (27/11/2026, encargo app-reyman/ENCARGO_AGENDA_TELEFONOS_FIJOS.md).
// Los Yealink T43U de Alba y José descargan cada hora una «agenda remota» en XML (formato de Yealink) y, al llamar un
// cliente o un proveedor, enseñan su nombre y su matrícula en vez del número. Los contactos salen solo de la app.
// Seguridad (datos personales): clave larga propia + solo la IP pública del taller (las dos en la configuración del taller,
// tenants.config.telefonos); solo nombre, matrícula y teléfonos; cada descarga queda en la auditoría (fecha, IP, contactos).
// Configuración: 👥 Clientes → 📞 Llamadas → «⚙️ Teléfonos fijos» (admin.taller). Sin tablas nuevas.
import crypto from 'node:crypto';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { limpiarCacheTenants } from '../../tenants.js';

const MAX = 32;                       // la pantalla del T43U corta lo que pase de unos 32 caracteres
const INTERNOS_BASE = [{ nombre: 'ALBA', numero: '4006' }, { nombre: 'JOSE OFICINA', numero: '4001' }];
const cfgDe = tenant => ((tenant.config || {}).telefonos) || {};
const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
// MAYÚSCULAS, sin tildes ni caracteres raros
export const limpiarNombre = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[^A-Z0-9Ñ .,&()\-\/]/g, ' ').replace(/\s+/g, ' ').trim();
const normIp = ip => String(ip || '').trim().replace(/^::ffff:/, '');

// Los números de un campo de teléfono (puede traer varios: «600111222 / 916543210»). Españoles en 9 cifras; extranjeros con +.
export function numerosDe(...campos) {
  const out = [];
  for (const c of campos) {
    for (const trozo of String(c || '').split(/[\/,;|]| y | o /i)) {
      let d = trozo.replace(/[^\d+]/g, '');
      if (!d) continue;
      if (d.startsWith('+')) d = '00' + d.slice(1);
      d = d.replace(/\D/g, '');
      if (d.startsWith('0034') && d.length === 13) d = d.slice(4); else if (d.startsWith('34') && d.length === 11) d = d.slice(2);
      if (/^[6789]\d{8}$/.test(d)) out.push(d);
      else if (/^00\d{8,15}$/.test(d)) out.push('+' + d.slice(2));
    }
  }
  return [...new Set(out)];
}
// Forma de cada número español en la agenda: 'nacional' 600111222 (por defecto), 'internacional' +34600111222 o 'ambos'.
// 27/11/2026: con las dos formas la agenda pasaba de 5.000 números y el T43U no enseñaba ninguno (límite de Yealink).
const LIMITE = 4800;                  // números en total (Yealink: «remote contact all data size surpass max [5000]»)
const formas = (n, f = 'nacional') => n.startsWith('+') ? [n] : f === 'ambos' ? [n, '+34' + n] : f === 'internacional' ? ['+34' + n] : [n];

// Nombre + matrícula (+N) (*) en ≤ 32: se recorta el nombre, nunca la matrícula
export function etiqueta(nombre, { mat = '', otros = 0, varios = false } = {}) {
  const cola = [mat, otros > 0 ? '+' + otros : ''].filter(Boolean).join(' ') + (varios ? '*' : '');
  const n = limpiarNombre(nombre) || 'CLIENTE';
  const hueco = cola ? MAX - cola.length - 1 : MAX;
  return (hueco > 0 ? n.slice(0, hueco).trim() + (cola ? ' ' : '') : '') + cola;
}
const excluido = n => /^\s*(sin identificar|cliente sin identificar|desconocido|varios|cliente varios|contado)\s*$/i.test(String(n || ''));

export async function contactosAgenda(tenant) {
  const t = tenant.id, cfg = cfgDe(tenant);
  // clientes con algún teléfono, su coche más reciente (por OT) y cuántos coches tiene
  const cls = await all(`SELECT c.id, c.nombre, c.movil, c.telefono,
      (SELECT max(o.entrada) FROM ots o WHERE o.tenant_id=c.tenant_id AND o.cliente_id=c.id AND o.estado <> 'anulada') AS ult_ot,
      (SELECT v.matricula FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id WHERE o.tenant_id=c.tenant_id AND o.cliente_id=c.id AND o.estado <> 'anulada'
        ORDER BY o.entrada DESC NULLS LAST, o.id DESC LIMIT 1) AS mat_ot,
      (SELECT array_agg(DISTINCT x.vid) FROM (
         SELECT vc.vehiculo_id AS vid FROM vehiculo_clientes vc JOIN vehiculos v ON v.id=vc.vehiculo_id WHERE vc.tenant_id=c.tenant_id AND vc.cliente_id=c.id AND vc.hasta IS NULL AND v.baja_en IS NULL AND v.fusionado_en IS NULL
         UNION SELECT o.vehiculo_id FROM ots o WHERE o.tenant_id=c.tenant_id AND o.cliente_id=c.id AND o.vehiculo_id IS NOT NULL AND o.estado <> 'anulada') x) AS vids,
      (SELECT v.matricula FROM vehiculo_clientes vc JOIN vehiculos v ON v.id=vc.vehiculo_id WHERE vc.tenant_id=c.tenant_id AND vc.cliente_id=c.id AND vc.hasta IS NULL AND v.baja_en IS NULL
        ORDER BY vc.desde DESC NULLS LAST, vc.id DESC LIMIT 1) AS mat_vc
    FROM clientes c WHERE c.tenant_id=$1 AND c.baja_en IS NULL AND c.fusionado_en IS NULL
      AND (coalesce(c.movil,'') <> '' OR coalesce(c.telefono,'') <> '')`, [t]);
  // mismo número en varios clientes: se queda el de la OT más reciente, con «*»
  const dueno = new Map(), cuenta = new Map();
  const rec = c => (c.ult_ot ? new Date(c.ult_ot).getTime() : 0) * 1e3 + Number(c.id) / 1e6;
  const lista = cls.filter(c => !excluido(c.nombre)).map(c => ({ ...c, nums: numerosDe(c.movil, c.telefono) })).filter(c => c.nums.length);
  for (const c of lista) for (const n of c.nums) {
    cuenta.set(n, (cuenta.get(n) || 0) + 1);
    const d = dueno.get(n); if (!d || rec(c) > rec(d)) dueno.set(n, c);
  }
  const contactos = [];
  for (const c of lista) {
    const mios = c.nums.filter(n => dueno.get(n) === c);
    if (!mios.length) continue;
    const mat = String(c.mat_ot || c.mat_vc || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const vids = (c.vids || []).filter(Boolean).length;
    contactos.push({ tipo: 'cliente', nombre: etiqueta(c.nombre, { mat, otros: mat ? Math.max(vids - 1, 0) : 0, varios: mios.some(n => cuenta.get(n) > 1) }), numeros: mios, rec: rec(c) });
  }
  // proveedores
  const prs = await all(`SELECT nombre, telefono, movil FROM proveedores WHERE tenant_id=$1 AND baja_en IS NULL AND fusionado_en IS NULL
    AND (coalesce(telefono,'') <> '' OR coalesce(movil,'') <> '')`, [t]);
  const usados = new Set(contactos.flatMap(x => x.numeros));
  for (const p of prs) {
    const nums = numerosDe(p.telefono, p.movil).filter(n => !usados.has(n));
    if (nums.length) { contactos.push({ tipo: 'proveedor', nombre: etiqueta('PROV ' + p.nombre), numeros: nums }); nums.forEach(n => usados.add(n)); }
  }
  // internos (extensiones y móviles de la centralita), tal cual
  for (const i of (Array.isArray(cfg.internos) ? cfg.internos : INTERNOS_BASE)) {
    const num = String(i.numero || '').replace(/[^\d+]/g, '');
    if (num) contactos.push({ tipo: 'interno', nombre: etiqueta(i.nombre), numeros: [num], tal: true });
  }
  // tope de números: primero los internos, luego los proveedores y los clientes de visita más reciente; el resto fuera
  const fmt = ['nacional', 'internacional', 'ambos'].includes(cfg.agendaFormato) ? cfg.agendaFormato : 'nacional';
  const orden = { interno: 0, proveedor: 1, cliente: 2 };
  const prio = contactos.slice().sort((a, b) => orden[a.tipo] - orden[b.tipo] || (b.rec || 0) - (a.rec || 0));
  let usadosN = 0; const dentro = [];
  for (const c of prio) {
    const n = c.tal ? c.numeros.length : c.numeros.flatMap(x => formas(x, fmt)).length;
    if (usadosN + n > LIMITE) continue;
    usadosN += n; dentro.push(c);
  }
  dentro.sort((a, b) => (a.tipo === 'interno' ? 0 : 1) - (b.tipo === 'interno' ? 0 : 1) || a.nombre.localeCompare(b.nombre, 'es'));
  dentro.fuera = contactos.length - dentro.length; dentro.formato = fmt; dentro.numeros = usadosN;
  return dentro;
}

// XML de Yealink: hasta 3 <Telephone> por entrada; si hay más, otra entrada con el mismo nombre
export function agendaXml(contactos) {
  let s = '<?xml version="1.0" encoding="UTF-8"?>\n<YealinkIPPhoneDirectory>\n';
  for (const c of contactos) {
    const tels = c.tal ? c.numeros : c.numeros.flatMap(x => formas(x, contactos.formato));
    for (let i = 0; i < tels.length; i += 3)
      s += '  <DirectoryEntry>\n    <Name>' + xml(c.nombre) + '</Name>\n' + tels.slice(i, i + 3).map(n => '    <Telephone>' + xml(n) + '</Telephone>\n').join('') + '  </DirectoryEntry>\n';
  }
  return s + '</YealinkIPPhoneDirectory>\n';
}

const iguales = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const nuevaClave = () => crypto.randomBytes(24).toString('base64url');
async function guardarCfg(tenantId, cambios) {
  await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{telefonos}', coalesce(config->'telefonos','{}'::jsonb) || $2::jsonb) WHERE id=$1`, [tenantId, JSON.stringify(cambios)]);
}

// Lo que llega de los teléfonos (agenda y eventos de llamada, eventos-fijos.js): clave + IP del taller.
// Devuelve null si vale; si no, el motivo (y lo apunta en la auditoría)
export async function comprobarAcceso(req, que = 'agenda') {
  const t = req.tenant, cfg = cfgDe(t), ip = normIp(req.ip);
  const ips = (Array.isArray(cfg.agendaIps) ? cfg.agendaIps : []).map(normIp).filter(Boolean);
  const clave = String((req.query || {}).clave || '');
  let motivo = null;
  if (!cfg.agendaClave || !clave || !iguales(clave, cfg.agendaClave)) motivo = 'clave';
  else if (!ips.length || !ips.includes(ip)) motivo = 'ip';
  if (motivo) await auditar(t.id, null, 'agenda_fijos_denegada', { ip, motivo: que === 'agenda' ? motivo : que + ': ' + motivo });
  return motivo;
}

export function registrarAgendaFijos(app) {
  // ---- la descarga del teléfono (sin sesión: clave + IP del taller) ----
  app.get('/api/telefonos/agenda.xml', async (req, reply) => {
    const t = req.tenant, ip = normIp(req.ip);
    if (await comprobarAcceso(req)) return reply.code(403).type('text/plain; charset=utf-8').send('No autorizado');
    const contactos = await contactosAgenda(t);
    await auditar(t.id, null, 'agenda_fijos', { ip, contactos: contactos.length });
    return reply.type('text/xml; charset=UTF-8').header('Cache-Control', 'no-store').send(agendaXml(contactos));
  });

  // ---- configuración (administración) ----
  const admin = { preHandler: requiere('admin.taller') };
  const vista = async req => {
    const t = req.tenant, cfg = cfgDe(t);
    const desc = await all(`SELECT accion, detalle, created_at FROM auditoria WHERE tenant_id=$1 AND accion IN ('agenda_fijos','agenda_fijos_denegada') ORDER BY id DESC LIMIT 10`, [t.id]).catch(() => []);
    const host = String(req.headers.host || '').replace(/[^\w.:-]/g, '');
    const base = cfg.agendaClave ? 'https://' + host + '/api/telefonos/' : '';
    return { ok: true, url: base ? base + 'agenda.xml?clave=' + cfg.agendaClave : '',
      urlPerdida: base ? base + 'evento?clave=' + cfg.agendaClave + '&tipo=perdida&num=$remote' : '',
      urlContestada: base ? base + 'evento?clave=' + cfg.agendaClave + '&tipo=contestada&num=$remote' : '',
      ips: cfg.agendaIps || [], tuIp: normIp(req.ip), internos: Array.isArray(cfg.internos) ? cfg.internos : INTERNOS_BASE,
      ...(await contactosAgenda(t).then(c => ({ contactos: c.length, fuera: c.fuera, numeros: c.numeros, formato: c.formato }))),
      descargas: desc.map(d => ({ ok: d.accion === 'agenda_fijos', ip: (d.detalle || {}).ip || '', contactos: (d.detalle || {}).contactos || 0, motivo: (d.detalle || {}).motivo || '', en: d.created_at })) };
  };
  app.get('/api/telefono/agenda', admin, async req => {
    if (!cfgDe(req.tenant).agendaClave) { await guardarCfg(req.tenant.id, { agendaClave: nuevaClave() }); limpiarCacheTenants(); req.tenant = await one('SELECT * FROM tenants WHERE id=$1', [req.tenant.id]); }
    return vista(req);
  });
  app.post('/api/telefono/agenda', admin, async (req, reply) => {
    const b = req.body || {}, cambios = {};
    if (b.regenerar || !cfgDe(req.tenant).agendaClave) cambios.agendaClave = nuevaClave();
    if (Array.isArray(b.ips)) {
      const ips = [...new Set(b.ips.map(normIp).filter(Boolean))];
      if (ips.some(x => !/^[\d.]{7,15}$|^[0-9a-f:]{3,39}$/i.test(x))) return reply.code(400).send({ ok: false, error: 'Alguna IP no es válida' });
      cambios.agendaIps = ips.slice(0, 5);
    }
    if (['nacional', 'internacional', 'ambos'].includes(b.formato)) cambios.agendaFormato = b.formato;
    if (Array.isArray(b.internos)) cambios.internos = b.internos.map(i => ({ nombre: limpiarNombre(i.nombre).slice(0, MAX), numero: String(i.numero || '').replace(/[^\d+]/g, '').slice(0, 16) })).filter(i => i.nombre && i.numero).slice(0, 20);
    await guardarCfg(req.tenant.id, cambios); limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'agenda_fijos_config', { regenerada: !!cambios.agendaClave, ips: cambios.agendaIps, internos: cambios.internos ? cambios.internos.length : undefined });
    req.tenant = await one('SELECT * FROM tenants WHERE id=$1', [req.tenant.id]);
    return vista(req);
  });
}
