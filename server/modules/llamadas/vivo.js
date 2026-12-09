// El teléfono en directo (28/11/2026). Los Yealink avisan a la app de cada paso de la llamada con su «URL de acción»
// (eventos-fijos.js: entrante, saliente, establecida, terminada, perdida, no molestar). Aquí se guarda, en memoria y por
// taller, cómo está cada fijo ahora mismo (libre, sonando, llamando, hablando) y se apunta en `llamadas_fijo` cada
// llamada hablada o hecha. Las sesiones de la app esperan cambios con una petición larga (/api/llamadas/vivo): en cuanto
// algo cambia, contestan al momento. Cada fijo es de un usuario (telefonos_fijos.user_id): su ventanita solo sale en su sesión.
// Si el servidor se reinicia, el estado vuelve a «libre» (lo que ya está apuntado en la base de datos no se pierde).
import { all, one, q } from '../../db.js';

const LIMITE_SONANDO = 3 * 60 * 1000;          // sonando más de 3 min sin noticias: se da por acabada
const LIMITE_HABLANDO = 3 * 3600 * 1000;       // hablando más de 3 h: igual
const tallerEstado = new Map();                // tenant → { ver, fijos: Map(id → estado), esperas: Set(fn), ultimas: Map(user → colgada) }
export function de(t) {
  if (!tallerEstado.has(t)) tallerEstado.set(t, { ver: 1, fijos: new Map(), esperas: new Set(), ultimas: new Map() });
  return tallerEstado.get(t);
}
function cambio(t) {
  const e = de(t); e.ver++;
  for (const fn of e.esperas) { try { fn(); } catch (x) { /* nada */ } }
  e.esperas.clear();
}
// Espera hasta «ms» a que algo cambie (o contesta al momento si ya cambió desde «ver»)
export function esperarCambio(t, ver, ms) {
  const e = de(t);
  if (Number(ver) !== e.ver || ms <= 0) return Promise.resolve();
  return new Promise(ok => {
    const fn = () => { clearTimeout(tm); ok(); };
    const tm = setTimeout(() => { e.esperas.delete(fn); ok(); }, ms);
    if (tm.unref) tm.unref();
    e.esperas.add(fn);
  });
}

// $remote del Yealink → número: 9 cifras, internacional con 00, o la extensión interna (3 a 6 cifras). '' si oculto.
export function numeroDe(remote) {
  let s = String(remote || '');
  try { s = decodeURIComponent(s); } catch (e) { /* tal cual */ }
  s = s.trim().replace(/^sips?:/i, '').split('@')[0];
  let d = s.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = '00' + d.slice(1);
  d = d.replace(/\D/g, '');
  if (d.startsWith('0034') && d.length === 13) d = d.slice(4); else if (d.startsWith('34') && d.length === 11) d = d.slice(2);
  if (/^[6789]\d{8}$/.test(d) || /^00\d{8,15}$/.test(d) || /^\d{3,6}$/.test(d)) return d;
  return '';
}
const esInterno = n => /^\d{3,6}$/.test(n);
const limpiarNombre = s => { let x = String(s || ''); try { x = decodeURIComponent(x); } catch (e) { /* tal cual */ } return x.replace(/^\$\w+$/, '').replace(/[<>"]/g, '').trim().slice(0, 60); };

// ¿Quién es? Cliente (móvil, teléfono o un contacto suyo), proveedor o interno de la centralita
export async function quienEs(tenant, numero) {
  const t = tenant.id;
  if (!numero) return { tipo: 'oculto', nombre: 'Número oculto' };
  if (esInterno(numero)) {
    const ints = (((tenant.config || {}).telefonos || {}).internos) || [];
    const i = ints.find(x => String(x.numero || '').replace(/\D/g, '') === numero);
    return { tipo: 'interno', nombre: i ? i.nombre : 'Interno ' + numero };
  }
  const n9 = numero.slice(-9);
  const c = await one(`SELECT c.id, c.nombre, c.codigo FROM clientes c WHERE c.tenant_id=$1 AND c.fusionado_en IS NULL AND c.baja_en IS NULL
      AND (right(regexp_replace(coalesce(c.movil,''),'\\D','','g'),9)=$2 OR right(regexp_replace(coalesce(c.telefono,''),'\\D','','g'),9)=$2)
    ORDER BY (SELECT max(o.entrada) FROM ots o WHERE o.tenant_id=c.tenant_id AND o.cliente_id=c.id) DESC NULLS LAST, c.id DESC LIMIT 1`, [t, n9]).catch(() => null)
    || await one(`SELECT c.id, c.nombre, c.codigo, k.nombre AS contacto FROM cliente_contactos k JOIN clientes c ON c.id=k.cliente_id
      WHERE k.tenant_id=$1 AND k.baja_en IS NULL AND c.fusionado_en IS NULL
        AND (right(regexp_replace(coalesce(k.movil,''),'\\D','','g'),9)=$2 OR right(regexp_replace(coalesce(k.telefono,''),'\\D','','g'),9)=$2)
      ORDER BY k.id DESC LIMIT 1`, [t, n9]).catch(() => null);
  if (c) return { tipo: 'cliente', clienteId: Number(c.id), nombre: c.nombre, codigo: c.codigo || '', contacto: c.contacto || '' };
  const p = await one(`SELECT id, nombre FROM proveedores WHERE tenant_id=$1 AND baja_en IS NULL AND fusionado_en IS NULL
      AND (right(regexp_replace(coalesce(telefono,''),'\\D','','g'),9)=$2 OR right(regexp_replace(coalesce(movil,''),'\\D','','g'),9)=$2) LIMIT 1`, [t, n9]).catch(() => null);
  if (p) return { tipo: 'proveedor', nombre: p.nombre };
  return { tipo: 'desconocido', nombre: '' };
}

// Los fijos del taller por IP (lo que manda el teléfono en $ip), con un poco de caché
const cacheFijos = new Map();
export async function fijosDe(t, fresco = false) {
  const c = cacheFijos.get(t);
  if (!fresco && c && Date.now() - c.en < 30000) return c.v;
  const v = await all(`SELECT f.id, f.nombre, f.ip, f.user_id, u.nombre AS de FROM telefonos_fijos f LEFT JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.activo ORDER BY f.id`, [t]).catch(() => []);
  cacheFijos.set(t, { en: Date.now(), v });
  return v;
}
export const olvidarFijos = t => cacheFijos.delete(t);

// Cómo está un fijo ahora (con los límites de tiempo aplicados)
export function estadoFijo(t, id) {
  const e = de(t).fijos.get(Number(id));
  if (!e) return { estado: 'libre', dnd: false };
  const edad = Date.now() - (e.desde || 0);
  if ((e.estado === 'sonando' || e.estado === 'llamando') && edad > LIMITE_SONANDO) return { estado: 'libre', dnd: !!e.dnd };
  if (e.estado === 'hablando' && edad > LIMITE_HABLANDO) return { estado: 'libre', dnd: !!e.dnd };
  return e;
}
function poner(t, id, cambios) {
  const e = de(t), antes = e.fijos.get(id) || { estado: 'libre', dnd: false };
  e.fijos.set(id, { ...antes, ...cambios });
}

// Un evento del teléfono. tipo: entrante | saliente | establecida | contestada | terminada | perdida | dnd_si | dnd_no
export async function evento(tenant, fijo, tipo, { remote = '', nombre = '', callId = '' } = {}) {
  const t = tenant.id, id = Number(fijo.id), ahora = Date.now();
  const numero = numeroDe(remote), nom = limpiarNombre(nombre), cid = String(callId || '').replace(/^\$\w+$/, '').slice(0, 80);
  const ant = estadoFijo(t, id);
  if (tipo === 'dnd_si' || tipo === 'dnd_no') { poner(t, id, { dnd: tipo === 'dnd_si' }); return cambio(t); }

  if (tipo === 'entrante' || tipo === 'saliente') {
    const quien = await quienEs(tenant, numero);
    const nuevo = { estado: tipo === 'entrante' ? 'sonando' : 'llamando', numero, nombre: nom, quien, desde: ahora, sonandoDesde: ahora, callId: cid, regId: null, contestada: null };
    if (tipo === 'saliente') {
      const r = await one(`INSERT INTO llamadas_fijo(tenant_id, telefono_id, user_id, sentido, numero, nombre, cliente_id, cliente, call_id)
        VALUES ($1,$2,$3,'saliente',$4,$5,$6,$7,$8) RETURNING id`, [t, id, fijo.user_id || null, numero, nom, quien.clienteId || null, quien.tipo === 'cliente' ? quien.nombre : (quien.nombre || ''), cid]).catch(() => null);
      nuevo.regId = r ? Number(r.id) : null;
    }
    poner(t, id, nuevo);
    return cambio(t);
  }

  if (tipo === 'establecida' || tipo === 'contestada') {
    if (ant.estado === 'hablando') return;                                    // ya estaba (llegan las dos)
    const mismo = ant.estado !== 'libre' && (!numero || !ant.numero || ant.numero === numero);
    const base = mismo ? ant : { numero, nombre: nom, quien: await quienEs(tenant, numero), desde: ahora, callId: cid, sentido: 'entrante' };
    let regId = mismo ? ant.regId : null;
    if (regId) await q('UPDATE llamadas_fijo SET contestada_en=now() WHERE tenant_id=$1 AND id=$2', [t, regId]).catch(() => {});
    else {
      const qn = base.quien || {};
      const r = await one(`INSERT INTO llamadas_fijo(tenant_id, telefono_id, user_id, sentido, numero, nombre, cliente_id, cliente, call_id, inicio, contestada_en)
        VALUES ($1,$2,$3,'entrante',$4,$5,$6,$7,$8,to_timestamp($9/1000.0),now()) RETURNING id`,
        [t, id, fijo.user_id || null, base.numero || numero, base.nombre || nom, qn.clienteId || null, qn.tipo === 'cliente' ? qn.nombre : (qn.nombre || ''), base.callId || cid, base.desde || ahora]).catch(() => null);
      regId = r ? Number(r.id) : null;
    }
    poner(t, id, { ...base, estado: 'hablando', regId, contestada: ahora, sonandoDesde: base.sonandoDesde || base.desde || ahora, desde: ahora });
    return cambio(t);
  }

  if (tipo === 'terminada' || tipo === 'perdida') {
    if (ant.estado === 'libre') return;
    let colgada = null;
    if (ant.regId) {
      const r = await one(`UPDATE llamadas_fijo SET fin=now(), duracion_s=CASE WHEN contestada_en IS NULL THEN NULL ELSE GREATEST(0, extract(epoch FROM now()-contestada_en))::int END,
          resultado=CASE WHEN contestada_en IS NULL THEN 'no_contesta' ELSE 'hablada' END WHERE tenant_id=$1 AND id=$2 AND fin IS NULL RETURNING *`, [t, ant.regId]).catch(() => null);
      if (r && r.resultado === 'hablada') colgada = { id: Number(r.id), numero: r.numero, nombre: r.nombre, quien: ant.quien || null, duracion: r.duracion_s || 0, sentido: r.sentido, en: ahora };
    }
    poner(t, id, { estado: 'libre', numero: '', nombre: '', quien: null, desde: ahora, sonandoDesde: null, callId: '', regId: null, contestada: null });
    if (colgada && fijo.user_id) de(t).ultimas.set(Number(fijo.user_id), colgada);
    return cambio(t);
  }
}

// Lo que ve un usuario: su fijo (con quién llama), los demás fijos (solo libre / ocupado) y su última llamada colgada
export async function foto(tenant, userId, { verOtros = true } = {}) {
  const t = tenant.id, fs = await fijosDe(t), e = de(t);
  const mio = fs.find(f => Number(f.user_id) === Number(userId));
  const ver = e.ver;
  const salida = { ver, mio: null, otros: [], colgada: e.ultimas.get(Number(userId)) || null };
  if (mio) {
    const s = estadoFijo(t, mio.id);
    salida.mio = { id: Number(mio.id), nombre: mio.nombre || 'Mi teléfono', estado: s.estado, dnd: !!s.dnd, numero: s.numero || '', nombreTel: s.nombre || '', quien: s.quien || null,
      desde: s.desde || null, sonandoDesde: s.sonandoDesde || null, regId: s.regId || null };
  }
  if (verOtros) salida.otros = fs.filter(f => !mio || f.id !== mio.id).map(f => { const s = estadoFijo(t, f.id); return { id: Number(f.id), nombre: f.nombre || '', de: f.de || '', estado: s.estado, dnd: !!s.dnd, desde: s.estado === 'libre' ? null : s.desde }; });
  return salida;
}
export function olvidarColgada(t, userId, id) {
  const e = de(t), c = e.ultimas.get(Number(userId));
  if (c && (!id || Number(c.id) === Number(id))) { e.ultimas.delete(Number(userId)); cambio(t); }
}
// para las pruebas
export function _reiniciar() { tallerEstado.clear(); cacheFijos.clear(); }
