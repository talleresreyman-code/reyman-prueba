// Después de aceptar un presupuesto de la app (24/11/2026, José: «que mande el estado del presupuesto, no la situación»).
// Lo llama la respuesta del cliente en el enlace (/pa/<token>) y también oficina al marcarlo como aceptado en la app.
//  · Material: lo aceptado que no está pedido ni recibido para la OT ni hay en stock → aviso «🔩 Pedir material» (sube a urgente a las 2 h).
//  · Hueco: si el coche está en el taller, propone los primeros huecos de la carga de los mecánicos donde cabe la mano de obra
//    aceptada; oficina lo confirma con un toque (no se asigna solo).
//  · Situación: si la OT sigue en una situación de presupuesto, propone pasarla a «esperando pieza» o a «reparación» (un toque).
// Devuelve { resumen, acciones } para el aviso del presupuesto aceptado. Sin IA ni coste.
import { all, one, q } from '../../db.js';
import { dataset } from './routes.js';
import { notificar } from '../../push.js';

const nrm = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const ddmm = d => { const x = new Date(d + 'T12:00:00Z'); return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][x.getUTCDay()] + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7); };
const horas = m => (Math.round(m / 6) / 10).toLocaleString('es-ES') + ' h';

// Material aceptado que falta: ni pedido ni recibido para la OT (GemiCar o albaranes de la app) ni con stock suficiente
export async function materialQueFalta(t, p, ot, ref) {
  const fuera = new Set((Array.isArray(p.sin_trabajo) ? p.sin_trabajo : []).map(String));
  const mats = (p.lineas || []).filter(l => l.tipo === 'material' && !l.auto && !fuera.has(String(l.uid || '')));
  if (!mats.length) return [];
  const ya = new Set();
  for (const f of (((await dataset(t, 'recambios_ot')) || {}).filas || []).filter(f => String(f.idOT) === String(ref))) { ya.add(nrm(f.Codigo)); ya.add(nrm(f.RefProveedor)); }
  for (const r of await all('SELECT referencia FROM albaranes_proveedor_lineas WHERE tenant_id=$1 AND ot_id=$2 AND baja_en IS NULL', [t, ot.id]).catch(() => [])) ya.add(nrm(r.referencia));
  ya.delete('');
  const ids = mats.map(l => Number(l.material_id)).filter(Boolean);
  const stock = ids.length ? await (await import('../materiales/stock.js')).stockDe(t, ids).catch(() => new Map()) : new Map();
  return mats.filter(l => {
    if (nrm(l.ref) && ya.has(nrm(l.ref))) return false;
    const s = l.material_id ? stock.get(Number(l.material_id)) : null;
    return !(s && s.stock != null && s.stock >= num(l.uds || 1));
  }).map(l => ({ ref: l.ref || '', desc: l.desc || '', uds: num(l.uds || 1), stock: l.material_id && stock.get(Number(l.material_id)) ? stock.get(Number(l.material_id)).stock : null }));
}

// Primeros huecos de la carga (esta semana y la siguiente) donde caben «min» minutos; primero el mecánico de la OT
export async function huecosPara(tenant, ref, min) {
  const { calcularCarga } = await import('../plan/carga.js');
  if (!calcularCarga) return [];
  const yo = { id: 0, permisos: [] };
  const c1 = await calcularCarga(tenant, yo, null).catch(() => null);
  if (!c1 || !c1.ok) return [];
  const sig = new Date(c1.hoy + 'T12:00:00Z'); sig.setUTCDate(sig.getUTCDate() + 7);
  const c2 = await calcularCarga(tenant, yo, sig.toISOString().slice(0, 10)).catch(() => null);
  const pref = await one('SELECT user_id FROM plan_ot WHERE tenant_id=$1 AND ot_id=$2', [tenant.id, String(ref)]).catch(() => null);
  const co = (c1.coches || []).find(x => String(x.id) === String(ref));
  const resp = (pref && pref.user_id) || (co && co.resp) || null;
  const celdas = [];
  for (const c of [c1, c2].filter(x => x && x.ok)) for (const m of c.mecanicos || []) for (const d of m.dias || [])
    if (!d.pasado && d.libre != null && !d.ausencia) celdas.push({ user_id: m.id, nombre: m.nombre, dia: d.dia, libre: d.libre });
  const vistos = new Set(), u = celdas.filter(x => { const k = x.user_id + '|' + x.dia; if (vistos.has(k)) return false; vistos.add(k); return true; })
    .sort((a, b) => a.dia.localeCompare(b.dia) || ((b.user_id === resp) - (a.user_id === resp)) || (b.libre - a.libre));
  const caben = u.filter(x => x.libre >= Math.min(min, 480));
  const out = [];
  const suyo = resp ? caben.find(x => x.user_id === resp) : null;
  if (suyo) out.push(suyo);
  const primero = caben.find(x => x !== suyo);
  if (primero) out.push(primero);
  if (!out.length) { const mas = u.filter(x => x.libre > 0).sort((a, b) => b.libre - a.libre)[0]; if (mas) out.push(mas); }
  return out.sort((a, b) => a.dia.localeCompare(b.dia)).slice(0, 2);
}

export async function despuesDeAceptar(tenantId, presId, { online = false } = {}) {
  const tenant = await one('SELECT * FROM tenants WHERE id=$1', [tenantId]);
  const p = await one('SELECT * FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [presId, tenantId]);
  if (!tenant || !p || !p.ot_id || p.respuesta !== 'aceptado') return null;
  const ot = await one('SELECT * FROM ots WHERE id=$1 AND tenant_id=$2', [p.ot_id, tenantId]);
  if (!ot || ot.estado !== 'abierta') return null;
  const ref = ot.origen === 'app' ? String(900000000 + ot.id) : String(ot.origen_id || '');
  const fila = ((((await dataset(tenantId, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === ref) || {};
  const mat = fila.Matricula || p.matricula || '', numOT = fila.NumOT || p.ot_num || '';
  const fuera = new Set((Array.isArray(p.sin_trabajo) ? p.sin_trabajo : []).map(String));
  const minMO = Math.round((p.lineas || []).filter(l => l.tipo === 'mo' && !fuera.has(String(l.uid || ''))).reduce((s, l) => s + num(l.uds), 0) * 60);
  const resumen = [], acciones = [];

  // 1 · material que falta pedir
  const faltan = await materialQueFalta(tenantId, p, ot, ref).catch(() => []);
  if (faltan.length) {
    const titulo = '🔩 Pedir material · ' + (mat || 'OT ' + numOT) + ' · PRE ' + p.numero;
    const detalle = 'Presupuesto ' + p.numero + ' aceptado' + (numOT ? ' · OT ' + numOT : '') + '. Falta pedir:\n' +
      faltan.map(f => '• ' + (f.ref ? f.ref + ' · ' : '') + f.desc + ' × ' + String(f.uds).replace('.', ',') + (f.stock != null ? ' (stock ' + String(f.stock).replace('.', ',') + ')' : '')).join('\n') +
      '\n\nCuando esté pedido, márcalo como hecho. Si en 2 h sigue sin hacer, sube a urgente.';
    const ref2 = 'pedmat:' + p.id;
    const ya = await one(`SELECT id FROM avisos WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'`, [tenantId, ref2]);
    if (ya) await q('UPDATE avisos SET titulo=$2, detalle=$3, updated_at=now() WHERE id=$1', [ya.id, titulo, detalle]);
    else await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'recambios','normal',$2,$3,$4,'Presupuesto aceptado',$5,'[]','pendiente')`,
      [tenantId, titulo, detalle, mat, ref2]);
    resumen.push('🔩 Falta pedir ' + faltan.length + ' material' + (faltan.length > 1 ? 'es' : '') + ' (aviso aparte en Recambios).');
  } else if ((p.lineas || []).some(l => l.tipo === 'material' && !l.auto)) resumen.push('🔩 El material ya está pedido, recibido o en stock.');

  // 2 · hueco en la carga (solo con el coche en el taller; si no, se le da cita)
  const { reglasSit } = await import('../plan/carga.js');
  const RG = reglasSit(tenant), rg = RG[String(fila.idSituacion || ot.situacion || '')] || {};
  if (minMO > 0) {
    const hs = await huecosPara(tenant, ref, minMO).catch(() => []);
    if (rg.taller) {
      if (hs.length) {
        resumen.push('🗓️ Mano de obra ' + horas(minMO) + '. Hueco propuesto: ' + hs.map(h => h.nombre.split(' ')[0] + ' el ' + ddmm(h.dia) + ' (libre ' + horas(h.libre) + ')').join(' · o · ') + '. Confírmalo con el botón.');
        for (const h of hs) acciones.push({ t: '🗓️ ' + h.nombre.split(' ')[0] + ' · ' + ddmm(h.dia), d: 'hueco:' + ref + '|' + h.user_id + '|' + h.dia, sigue: true });
      } else resumen.push('🗓️ Mano de obra ' + horas(minMO) + ': no encuentro hueco en las 2 próximas semanas. Míralo en Plan.');
    } else resumen.push('🗓️ El coche no está en el taller: dale cita.' + (hs.length ? ' Primer hueco de ' + horas(minMO) + ': ' + hs.map(h => h.nombre.split(' ')[0] + ' el ' + ddmm(h.dia)).join(' o ') + '.' : ''));
  }

  // 3 · situación: de «presupuesto» a «esperando pieza» o «reparación» (propuesto)
  if (rg.ofi === 'presupuesto' && fila.idSituacion) {
    const { faseDeSituacion } = await import('./fases.js');
    const { situacionesApp } = await import('./situacion.js');
    const SIT = ((tenant.config || {}).taller || {}).situaciones || {};
    const permitidas = ot.origen === 'app' ? Object.keys(SIT) : situacionesApp(tenant);
    const buscar = fase => permitidas.find(k => String(faseDeSituacion(tenant, k)).toLowerCase() === fase && (RG[k] || {}).taller === !!rg.taller);
    const destino = faltan.length ? buscar('esperando pieza') : buscar('reparación');
    if (destino) acciones.push({ t: '🔀 Pasar a «' + String((SIT[destino] || [destino])[0]).slice(0, 40) + '»', d: 'sitp:' + ref + '|' + destino, sigue: true });
  }

  // aceptado en la app por oficina: aviso con los siguientes pasos (el del enlace lo pone aceptacion.js con este resumen)
  if (!online && (resumen.length || acciones.length)) {
    const refA = 'pres:' + ref + ':' + p.numero;
    const titulo = '✅ Presupuesto aceptado · ' + (mat || 'OT ' + numOT) + ' · siguientes pasos';
    const detalle = 'PRE ' + p.numero + (numOT ? ' · OT ' + numOT : '') + '\n\n' + resumen.join('\n');
    const ya = await one(`SELECT id FROM avisos WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'`, [tenantId, refA]);
    if (ya) await q('UPDATE avisos SET titulo=$2, detalle=$3, acciones=$4, updated_at=now() WHERE id=$1', [ya.id, titulo, detalle, JSON.stringify(acciones)]);
    else await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'presupuestos','normal',$2,$3,$4,'Presupuesto aceptado',$5,$6,'pendiente')`,
      [tenantId, titulo, detalle, mat, refA, JSON.stringify(acciones)]);
  }
  return { resumen: resumen.join('\n'), acciones, faltan: faltan.length, minMO };
}

// Cada 15 min: material sin pedir a las 2 h → urgente con notificación; presupuestos con enlace a punto de caducar → aviso a oficina
export async function repasoPresupuestos(log = () => {}) {
  // respuestas del enlace que se quedaron sin procesar (aviso, nota, trabajos…)
  await (await import('./aceptacion.js')).recuperarRespuestas(log).catch(e => log(e, 'recuperar respuestas'));
  for (const a of await all(`UPDATE avisos SET prioridad='urgente', updated_at=now() WHERE ref LIKE 'pedmat:%' AND estado='pendiente' AND prioridad='normal'
      AND created_at < now() - interval '2 hours' RETURNING id, tenant_id, titulo, detalle`).catch(() => [])) {
    const t = await one('SELECT * FROM tenants WHERE id=$1', [a.tenant_id]);
    if (t) await notificar(t, { permiso: 'avisos.push' }, { titulo: '⏰ ' + a.titulo, cuerpo: 'Lleva 2 h sin pedirse', url: '/#/avisos', tag: 'aviso-' + a.id }).catch(e => log(e, 'pedir material'));
  }
  const cad = await all(`UPDATE presupuesto_aceptaciones SET caduca_avisado_en=now() WHERE pres_id IS NOT NULL AND estado='pendiente' AND enviado_en IS NOT NULL
      AND caduca_avisado_en IS NULL AND caduca BETWEEN current_date AND current_date + 2 RETURNING id, tenant_id, ot_id, ot_num, matricula, presupuesto, to_char(caduca,'DD/MM') AS caduca`).catch(() => []);
  for (const a of cad) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'presupuestos','normal',$2,$3,$4,'Presupuesto online',$5,'[]','pendiente')`,
    [a.tenant_id, '⌛ Presupuesto a punto de caducar · ' + (a.matricula || 'OT ' + a.ot_num), 'El presupuesto ' + a.presupuesto + (a.ot_num ? ' (OT ' + a.ot_num + ')' : '') + ' caduca el ' + a.caduca + ' y el cliente no ha respondido. Llámale o mándale uno nuevo.', a.matricula || '', 'pres:' + a.ot_id + ':' + a.presupuesto]).catch(e => log(e, 'caducidad'));
}
