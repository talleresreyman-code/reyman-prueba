// Banco · conexión automática (25/11/2026). Lee movimientos y saldo de la cuenta del taller por PSD2 a través de
// Enable Banking (gratis para las cuentas propias enlazadas en su portal). Solo lectura: nunca mueve dinero.
//  - Administración guarda una vez el «Application ID» y la clave privada (.pem) de su aplicación de Enable Banking.
//  - «Conectar» abre la página del banco para autorizar; el banco vuelve a /api/banco/conexion/vuelta.
//  - Cada 6 horas (4 al día, el máximo que permite PSD2 sin el usuario delante) trae lo nuevo y lo concilia.
//  - Lo que ya entró por el Excel del extracto no se duplica (mismo importe, misma fecha ±1 día y mismo saldo si lo hay).
//  - El permiso del banco caduca (90-180 días): aviso 10 días antes para volver a autorizar.
import crypto from 'node:crypto';
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { config } from '../../config.js';
import { cifrar, descifrar, hayClaveMaestra } from '../facturacion/base.js';
import { clasificar, conciliar } from './conciliar.js';

const PROV = 'enablebanking';
const SEIS_HORAS = 6 * 3600 * 1000;
const base = () => (process.env.EB_URL || config.ebUrl || 'https://api.enablebanking.com').replace(/\/$/, '');
const b64url = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const cent = v => Math.round(Number(String(v ?? '').replace(',', '.')) * 100);
const vuelta = () => (process.env.URL_PUBLICA || config.urlPublica || '').replace(/\/$/, '') + '/api/banco/conexion/vuelta';

function jwt(appId, pem) {
  const iat = Math.floor(Date.now() / 1000);
  const h = b64url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }));
  const p = b64url(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + 3600 }));
  return h + '.' + p + '.' + b64url(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), pem));
}

async function llamar(cx, metodo, ruta, cuerpo, psu = null) {
  const pem = descifrar(cx.clave);
  if (!cx.app_id || !pem) throw new Error('Falta guardar el Application ID y la clave de Enable Banking');
  const headers = { authorization: 'Bearer ' + jwt(cx.app_id, pem), 'content-type': 'application/json' };
  if (psu) { headers['psu-ip-address'] = psu.ip; headers['psu-user-agent'] = psu.ua; }   // con el usuario delante: no cuenta para el límite de 4 al día
  const r = await fetch(base() + ruta, { method: metodo, headers, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(30000) });
  const txt = await r.text(); let j = {}; try { j = txt ? JSON.parse(txt) : {}; } catch { j = { message: txt.slice(0, 200) }; }
  if (!r.ok) throw Object.assign(new Error('Banco (' + r.status + '): ' + (j.message || j.detail || j.error || 'error')), { status: r.status });
  return j;
}

const conexion = t => one('SELECT * FROM banco_conexiones WHERE tenant_id=$1 AND proveedor=$2', [t, PROV]);
const isoDia = d => new Date(d).toISOString().slice(0, 10);
const sumarDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// Movimiento ya guardado por la otra vía (extracto ↔ conexión): mismo importe, fecha ±1 día y mismo saldo si los dos lo traen
export async function gemelo(c, t, cuentaId, m, deOrigen, reclamados) {
  const r = await c.query(`SELECT id FROM banco_movimientos WHERE tenant_id=$1 AND cuenta_id=$2 AND origen=$3 AND importe_cent=$4
      AND fecha BETWEEN $5::date - 1 AND $5::date + 1 AND ($6::bigint IS NULL OR saldo_cent IS NULL OR saldo_cent=$6) AND NOT (id = ANY($7::bigint[]))
      ${deOrigen === 'extracto' ? "AND ref_banco=''" : ''}
    ORDER BY abs(fecha - $5::date), id LIMIT 1`, [t, cuentaId, deOrigen, m.importe_cent, m.fecha, m.saldo_cent ?? null, reclamados]);
  if (r.rows[0]) reclamados.push(r.rows[0].id);
  return r.rows[0] ? r.rows[0].id : null;
}

// Transacción de la API → movimiento con el mismo formato que el del extracto
export function movDeApi(x) {
  const credito = String(x.credit_debit_indicator || '').toUpperCase() === 'CRDT';
  const amt = (x.transaction_amount || {}).amount;
  const imp = Math.abs(cent(amt)) * (credito ? 1 : -1);
  const bal = x.balance_after_transaction ? (x.balance_after_transaction.amount ?? (x.balance_after_transaction.balance_amount || {}).amount) : null;
  const info = Array.isArray(x.remittance_information) ? x.remittance_information.join(' ') : String(x.remittance_information || '');
  const otro = credito ? (x.debtor || {}).name : (x.creditor || {}).name;
  const concepto = (info || x.note || otro || '').replace(/\s+/g, ' ').trim();
  const fecha = x.booking_date || x.value_date || x.transaction_date;
  const ref = x.entry_reference || x.transaction_id || crypto.createHash('sha1').update([fecha, imp, concepto, bal ?? ''].join('|')).digest('hex').slice(0, 20);
  return { fecha, fecha_valor: x.value_date || null, concepto, importe_cent: imp, saldo_cent: bal == null || bal === '' ? null : cent(bal),
    codigo: String((x.bank_transaction_code || {}).code || ''), documento: '', ref1: '', ref2: '', ref, otro: otro || '' };
}

// Trae lo nuevo de una conexión y lo concilia
export async function sincronizarConexion(t, { psu = null } = {}) {
  const cx = await conexion(t);
  if (!cx || !cx.session_id) return { ok: false, error: 'El banco no está conectado' };
  const res = { leidos: 0, nuevos: 0, repetidos: 0, cuentas: 0 };
  try {
    for (const a of cx.cuentas || []) {
      if (!a.uid || !a.cuenta_id) continue;
      res.cuentas++;
      const ult = await one("SELECT max(fecha)::text AS f FROM banco_movimientos WHERE tenant_id=$1 AND cuenta_id=$2", [t, a.cuenta_id]);
      const desde = ult.f ? sumarDias(ult.f, -7) : new Date().getFullYear() + '-01-01';
      const txs = []; let k = null, vueltas = 0;
      do {
        const j = await llamar(cx, 'GET', '/accounts/' + encodeURIComponent(a.uid) + '/transactions?date_from=' + desde + (k ? '&continuation_key=' + encodeURIComponent(k) : ''), null, psu);
        txs.push(...(j.transactions || [])); k = j.continuation_key || null;
      } while (k && ++vueltas < 50);
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const nuevos = [], reclamados = [];
        for (const x of txs) {
          if (x.status && String(x.status).toUpperCase() !== 'BOOK') continue;   // lo pendiente todavía puede cambiar
          const m = movDeApi(x); if (!m.fecha || !m.importe_cent) continue;
          res.leidos++;
          const ya = await c.query("SELECT 1 FROM banco_movimientos WHERE tenant_id=$1 AND cuenta_id=$2 AND (huella=$3 OR ref_banco=$4) LIMIT 1", [t, a.cuenta_id, 'eb:' + m.ref, m.ref]);
          if (ya.rows[0]) { res.repetidos++; continue; }
          const g = await gemelo(c, t, a.cuenta_id, m, 'extracto', reclamados);
          if (g) { await c.query('UPDATE banco_movimientos SET ref_banco=$2 WHERE id=$1', [g, m.ref]); res.repetidos++; continue; }
          const kk = clasificar(m);
          const ins = await c.query(`INSERT INTO banco_movimientos(tenant_id, cuenta_id, fecha, fecha_valor, concepto, importe_cent, saldo_cent, codigo, documento, ref1, ref2, huella, tipo, contraparte, estado, origen, ref_banco)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'','','',$9,$10,$11,'pendiente','api',$12) ON CONFLICT (tenant_id, cuenta_id, huella) DO NOTHING RETURNING id`,
            [t, a.cuenta_id, m.fecha, m.fecha_valor, m.concepto, m.importe_cent, m.saldo_cent, m.codigo, 'eb:' + m.ref, kk.tipo, kk.contraparte || m.otro, m.ref]);
          if (ins.rows[0]) nuevos.push(ins.rows[0].id); else res.repetidos++;
        }
        res.nuevos += nuevos.length;
        if (nuevos.length) Object.assign(res, await conciliar(c, t, nuevos));
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      // saldo de la cuenta
      try {
        const b = await llamar(cx, 'GET', '/accounts/' + encodeURIComponent(a.uid) + '/balances', null, psu);
        const lista = b.balances || [];
        const pref = ['CLBD', 'ITBD', 'ITAV', 'CLAV', 'XPCD', 'OPBD'];
        const s = pref.map(p => lista.find(x => x.balance_type === p)).find(Boolean) || lista[0];
        if (s && s.balance_amount) await q('UPDATE banco_cuentas SET saldo_api_cent=$2, saldo_api_en=now() WHERE id=$1', [a.cuenta_id, cent(s.balance_amount.amount)]);
      } catch (e) { /* el saldo es un extra: si falla, los movimientos ya están */ }
    }
    await q("UPDATE banco_conexiones SET ultima_sync=now(), ultimo_error='' WHERE id=$1", [cx.id]);
    return { ok: true, ...res };
  } catch (e) {
    const caducada = e.status === 401 || e.status === 403 || /expired|EXPIRED|caduc/i.test(e.message);
    await q('UPDATE banco_conexiones SET ultima_sync=now(), ultimo_error=$2 WHERE id=$1', [cx.id, (caducada ? 'El permiso del banco ha caducado: vuelve a conectar. ' : '') + e.message.slice(0, 300)]);
    return { ok: false, error: e.message, ...res };
  }
}

async function avisarCaducidad(cx) {
  if (!cx.valido_hasta) return;
  const dias = Math.floor((new Date(cx.valido_hasta) - Date.now()) / 86400000);
  if (dias > 10) return;
  const ref = 'banco-permiso:' + isoDia(cx.valido_hasta);
  if (await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2', [cx.tenant_id, ref])) return;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'cobros',$2,$3,$4,'','Banco',$5,'[]','pendiente')`,
    [cx.tenant_id, dias <= 3 ? 'urgente' : 'normal', '🏦 Vuelve a autorizar el banco',
      'El permiso para leer los movimientos de ' + (cx.banco || 'el banco') + (dias < 0 ? ' caducó el ' : ' caduca el ') + isoDia(cx.valido_hasta).split('-').reverse().join('/') +
      '. Entra en Banco → 🔗 Conexión y pulsa «Volver a conectar» (es un minuto desde la app del banco).', ref]);
}

// Lo llama el servidor cada 30 min: cada conexión se actualiza como mucho cada 6 horas
export async function sincronizarTodas(log = () => {}) {
  const lista = await all("SELECT * FROM banco_conexiones WHERE session_id<>''");
  for (const cx of lista) {
    try {
      await avisarCaducidad(cx);
      if (cx.valido_hasta && new Date(cx.valido_hasta) < new Date()) continue;
      if (cx.ultima_sync && Date.now() - new Date(cx.ultima_sync) < SEIS_HORAS - 60000) continue;
      const r = await sincronizarConexion(cx.tenant_id);
      if (!r.ok) log(new Error(r.error), 'conexión con el banco');
    } catch (e) { log(e, 'conexión con el banco'); }
  }
}

const estadoTxt = cx => ({
  ok: true, maestra: hayClaveMaestra(), configurada: !!(cx && cx.app_id && cx.clave), app_id: cx ? cx.app_id : '',
  conectada: !!(cx && cx.session_id), banco: cx ? cx.banco : '', valido_hasta: cx && cx.valido_hasta ? isoDia(cx.valido_hasta) : null,
  caducada: !!(cx && cx.valido_hasta && new Date(cx.valido_hasta) < new Date()),
  cuentas: cx ? (cx.cuentas || []).map(a => ({ iban: a.iban, nombre: a.nombre || '' })) : [],
  ultima_sync: cx && cx.ultima_sync ? cx.ultima_sync : null, ultimo_error: cx ? cx.ultimo_error : '', vuelta: vuelta()
});

const pagina = (titulo, txt) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + titulo +
  '</title><style>body{font-family:system-ui,sans-serif;max-width:480px;margin:60px auto;padding:0 20px;text-align:center;color:#222}a{display:inline-block;margin-top:20px;padding:12px 20px;background:#c00;color:#fff;border-radius:8px;text-decoration:none}</style></head><body><h2>' +
  titulo + '</h2><p>' + txt + '</p><a href="/">Volver a la app</a></body></html>';
const escH = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function registrarConexion(app) {
  const ver = { preHandler: requiere('banco.ver') };
  const conc = { preHandler: requiere('banco.conciliar') };
  const psuDe = req => ({ ip: req.ip, ua: String(req.headers['user-agent'] || '').slice(0, 300) });

  app.get('/api/banco/conexion', ver, async req => estadoTxt(await conexion(req.tenant.id)));

  // Guardar el Application ID y la clave privada (.pem) que da Enable Banking al crear la aplicación
  app.post('/api/banco/conexion/clave', conc, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const appId = String(b.app_id || '').trim();
    let pem = String(b.pem || '').replace(/^data:[^,]*,/, '');
    if (pem && !pem.includes('-----BEGIN')) pem = Buffer.from(pem, 'base64').toString('utf8');
    if (!/^[0-9a-f-]{20,}$/i.test(appId)) return reply.code(400).send({ ok: false, error: 'El Application ID no es válido (es un código largo con guiones)' });
    try { crypto.createPrivateKey(pem); } catch { return reply.code(400).send({ ok: false, error: 'El archivo no es una clave privada válida (.pem)' }); }
    if (!hayClaveMaestra()) return reply.code(400).send({ ok: false, error: 'Falta la clave maestra del servidor para guardar la clave cifrada' });
    await q(`INSERT INTO banco_conexiones(tenant_id, proveedor, app_id, clave) VALUES ($1,$2,$3,$4)
      ON CONFLICT (tenant_id, proveedor) DO UPDATE SET app_id=EXCLUDED.app_id, clave=EXCLUDED.clave, ultimo_error=''`, [t, PROV, appId, cifrar(pem.trim())]);
    await auditar(t, req.user.id, 'banco_conexion_clave', { app_id: appId });
    return estadoTxt(await conexion(t));
  });

  // Bancos de España disponibles para empresas
  app.get('/api/banco/conexion/bancos', conc, async (req, reply) => {
    const cx = await conexion(req.tenant.id);
    if (!cx || !cx.clave) return reply.code(400).send({ ok: false, error: 'Primero guarda el Application ID y la clave' });
    try {
      const j = await llamar(cx, 'GET', '/aspsps?country=ES&psu_type=business');
      return { ok: true, bancos: (j.aspsps || []).map(a => a.name).filter(Boolean).sort((x, y) => x.localeCompare(y, 'es')) };
    } catch (e) { return reply.code(502).send({ ok: false, error: e.message }); }
  });

  // Empezar la autorización: devuelve la dirección del banco donde se da el permiso
  app.post('/api/banco/conexion/conectar', conc, async (req, reply) => {
    const t = req.tenant.id, banco = String((req.body || {}).banco || '').trim();
    const cx = await conexion(t);
    if (!cx || !cx.clave) return reply.code(400).send({ ok: false, error: 'Primero guarda el Application ID y la clave' });
    if (!banco) return reply.code(400).send({ ok: false, error: 'Elige el banco' });
    try {
      const lista = (await llamar(cx, 'GET', '/aspsps?country=ES&psu_type=business')).aspsps || [];
      const a = lista.find(x => x.name === banco);
      if (!a) return reply.code(400).send({ ok: false, error: 'No encuentro ese banco' });
      const seg = Math.min(Number(a.maximum_consent_validity) || 90 * 86400, 180 * 86400);
      const state = crypto.randomBytes(24).toString('hex');
      const j = await llamar(cx, 'POST', '/auth', { access: { valid_until: new Date(Date.now() + seg * 1000).toISOString() }, aspsp: { name: a.name, country: 'ES' },
        state, redirect_url: vuelta(), psu_type: 'business' }, psuDe(req));
      await q("UPDATE banco_conexiones SET banco=$2, estado_auth=$3, auth_caduca=now() + interval '30 minutes' WHERE id=$1", [cx.id, a.name, state]);
      await auditar(t, req.user.id, 'banco_conexion_conectar', { banco: a.name });
      return { ok: true, url: j.url };
    } catch (e) { return reply.code(502).send({ ok: false, error: e.message }); }
  });

  // El banco vuelve aquí después de autorizar (sin sesión de la app: se reconoce por el código de un solo uso)
  app.get('/api/banco/conexion/vuelta', async (req, reply) => {
    const { code, state, error, error_description } = req.query || {};
    reply.type('text/html; charset=utf-8');
    const cx = state ? await one("SELECT * FROM banco_conexiones WHERE estado_auth=$1 AND auth_caduca > now() AND tenant_id=$2", [String(state), req.tenant.id]) : null;
    if (!cx) return pagina('⚠️ No se pudo conectar', 'El enlace ha caducado o ya se usó. Vuelve a la app y pulsa otra vez «Conectar».');
    await q("UPDATE banco_conexiones SET estado_auth='', auth_caduca=NULL WHERE id=$1", [cx.id]);
    if (error || !code) return pagina('⚠️ No se pudo conectar', 'El banco no dio el permiso' + (error_description ? ': ' + escH(error_description) : '') + '.');
    try {
      const s = await llamar(cx, 'POST', '/sessions', { code: String(code) });
      const cuentas = [];
      for (const a of s.accounts || []) {
        const iban = String((a.account_id || {}).iban || '').replace(/\s/g, '').toUpperCase();
        if (!iban) continue;
        await q("INSERT INTO banco_cuentas(tenant_id, iban, nombre, tipo) VALUES ($1,$2,$3,'cuenta') ON CONFLICT (tenant_id, iban) DO NOTHING", [cx.tenant_id, iban, cx.banco || 'Banco']);
        const cta = await one('SELECT id FROM banco_cuentas WHERE tenant_id=$1 AND iban=$2', [cx.tenant_id, iban]);
        cuentas.push({ uid: a.uid, iban, nombre: a.name || a.product || '', cuenta_id: cta.id });
      }
      if (!cuentas.length) return pagina('⚠️ Sin cuentas', 'El banco no ha compartido ninguna cuenta. Comprueba en el portal de Enable Banking que la cuenta está enlazada a la aplicación.');
      const hasta = (s.access || {}).valid_until || null;
      await q("UPDATE banco_conexiones SET session_id=$2, cuentas=$3, valido_hasta=$4, ultima_sync=NULL, ultimo_error='' WHERE id=$1", [cx.id, s.session_id, JSON.stringify(cuentas), hasta]);
      await auditar(cx.tenant_id, null, 'banco_conexion_ok', { banco: cx.banco, cuentas: cuentas.length });
      sincronizarConexion(cx.tenant_id, { psu: psuDe(req) }).catch(() => {});
      return pagina('✅ Banco conectado', 'La app ya puede leer los movimientos de ' + cuentas.length + (cuentas.length === 1 ? ' cuenta' : ' cuentas') + '. Los primeros tardan un par de minutos en aparecer en Banco.');
    } catch (e) { return pagina('⚠️ No se pudo conectar', escH(e.message)); }
  });

  // Traer ahora lo nuevo (con el usuario delante)
  app.post('/api/banco/conexion/actualizar', conc, async req => {
    const r = await sincronizarConexion(req.tenant.id, { psu: psuDe(req) });
    return r;
  });

  // Quitar el permiso del banco (los movimientos que ya entraron se quedan)
  app.post('/api/banco/conexion/desconectar', conc, async req => {
    const t = req.tenant.id, cx = await conexion(t);
    if (cx && cx.session_id) await llamar(cx, 'DELETE', '/sessions/' + encodeURIComponent(cx.session_id)).catch(() => {});
    if (cx) await q("UPDATE banco_conexiones SET session_id='', cuentas='[]', valido_hasta=NULL, ultimo_error='' WHERE id=$1", [cx.id]);
    await auditar(t, req.user.id, 'banco_conexion_desconectar', {});
    return estadoTxt(await conexion(t));
  });
}
