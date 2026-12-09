// Supervisión de la carga del taller con IA (solo oficina / dirección: permiso plan.ver).
//  - Dos revisiones automáticas los días laborables (7:40 y 13:30): la IA lee la carga y deja recomendaciones con «Aplicar» / «No».
//  - «Pregúntale a la IA» para un imprevisto.
//  - Aprende de vosotros: se guardan las decisiones (cambios de mecánico, tiempos apuntados, reparto, recomendaciones aceptadas
//    o rechazadas con su motivo) y lo que de verdad tarda cada mecánico. Cada lunes la IA lo resume en «Lo aprendido», que usa
//    cada día. Lo aprendido se ve y se corrige: lo que escribe o corrige una persona la IA no lo toca.
//  - Tope de gasto propio (10 $/mes por defecto), aparte del tope general del Vigilante. Coste anotado en vigilante_gasto (tareas carga_*).
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { diaLocal, esHorarioLaboral } from '../../horario.js';
import { notificar } from '../../push.js';
import { llamarIA, gastoMesDe, MODELOS } from '../vigilante/routes.js';
import { dataset } from '../taller/routes.js';
import { calcularCarga } from './carga.js';

const IA_BASE = { activo: true, modelo: 'sonnet', limiteMes: 10 };
export function configIA(tenant) { return Object.assign({}, IA_BASE, (((tenant.config || {}).plan || {}).ia) || {}); }
const ZONA = 'Europe/Madrid';
const ahoraLocal = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { dia: diaLocal(new Date()), min: (Number(p.hour) % 24) * 60 + Number(p.minute), semana: { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[p.weekday] };
};
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const h1 = m => Math.round((m || 0) / 6) / 10;

// ---------- Decisiones del equipo (de aquí aprende la IA) ----------
export async function evento(tenantId, userId, tipo, datos) {
  await q('INSERT INTO plan_ia_eventos(tenant_id, user_id, tipo, datos) VALUES ($1,$2,$3,$4)', [tenantId, userId || null, tipo, JSON.stringify(datos || {})]).catch(() => {});
}

// ---------- Datos que se le pasan a la IA ----------
const USUARIO_SISTEMA = { id: 0, nombre: 'IA', permisos: ['plan.ver'], config: {} };
async function desvios(tenant) {
  const ots = await dataset(tenant.id, 'ots_abiertas');
  const abiertas = ((ots && ots.filas) || []).filter(o => o.Estado === '0').map(o => String(o.idOT));
  const lineas = await all(`SELECT f.user_id, u.nombre, max(f.linea_txt) AS trabajo, sum(EXTRACT(EPOCH FROM (f.fin - f.inicio)) / 60)::float AS fichado, max(f.objetivo_min)::float AS previsto
    FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND NOT f.anulado AND f.fin IS NOT NULL AND f.linea_id<>'' AND f.objetivo_min > 0 AND f.inicio > now() - interval '60 days'
    AND NOT (f.ot_id = ANY($2)) GROUP BY f.user_id, u.nombre, f.ot_id, f.linea_id`, [tenant.id, abiertas]);
  const por = {};
  for (const l of lineas) { const p = por[l.nombre] = por[l.nombre] || { mecanico: l.nombre, trabajos: 0, previsto_h: 0, fichado_h: 0, peores: [] }; p.trabajos++; p.previsto_h += l.previsto / 60; p.fichado_h += l.fichado / 60; p.peores.push({ trabajo: String(l.trabajo || '').slice(0, 60), previsto_h: h1(l.previsto), real_h: h1(l.fichado) }); }
  return Object.values(por).map(p => ({ mecanico: p.mecanico, trabajos_terminados: p.trabajos, previsto_h: Math.round(p.previsto_h * 10) / 10, real_h: Math.round(p.fichado_h * 10) / 10,
    desvio_pct: p.previsto_h ? Math.round((p.fichado_h / p.previsto_h - 1) * 100) : null,
    mas_desviados: p.peores.filter(x => x.previsto_h > 0).sort((a, b) => (b.real_h / b.previsto_h) - (a.real_h / a.previsto_h)).slice(0, 4) }));
}
async function datosCarga(tenant) {
  const hoy = diaLocal(new Date());
  const a = await calcularCarga(tenant, USUARIO_SISTEMA, hoy), b = await calcularCarga(tenant, USUARIO_SISTEMA, sumaDias(hoy, 7));
  const dias = [];
  for (const g of [a, b]) g.semana.forEach((d, i) => {
    if (d < hoy) return;
    dias.push({ dia: d, taller: { capacidad_h: h1(g.taller[i].cap), trabajo_h: h1(g.taller[i].carga), libre_h: h1(g.taller[i].libre) },
      mecanicos: g.mecanicos.map(m => { const x = m.dias[i]; return x.ausencia ? { nombre: m.nombre, ausencia: x.ausencia } : { nombre: m.nombre, capacidad_h: h1(x.cap), trabajo_h: h1(x.carga), libre_h: h1(x.libre), oficina_h: h1(x.oficina) }; }),
      sin_mecanico_h: h1(g.sinAsignar[i].min), oficina: { capacidad_h: h1(g.oficina[i].cap), trabajo_h: h1(g.oficina[i].carga), por_persona: (g.oficinaFilas || []).map(p => ({ nombre: p.nombre, capacidad_h: h1(p.dias[i].cap), trabajo_h: h1(p.dias[i].carga), tareas: (p.dias[i].tareas || []).length })) } });
  });
  const coches = a.coches.slice(0, 80).map(c => ({ ot_id: c.id, matricula: c.mat, vehiculo: c.vehiculo, situacion: c.sitNombre, fase: c.tipo === 'espera' ? 'parado (no cuenta)' : c.tipo === 'cita' ? 'cita' : 'en taller',
    entrada: c.entrada, entrega_prevista: c.entrega || null, llave: c.llave || null, mecanico: c.respNombre || null, asignado_por: c.por || null,
    pendiente_h: h1(c.pend), sin_tiempos: c.sinTiempo || undefined, empieza: c.inicio || null, termina: c.fin || null, averia: (c.averia || '').slice(0, 100) || undefined }));
  return { oficina_sin_hueco: (a.oficinaSinHueco || []).length, ahora: a.ahora, hoy, reserva_imprevistos_pct: a.config.reserva, equipo: a.equipo, oficina: a.oficinaPersonas.map(p => p.nombre), dias, coches, alertas: a.alertas.map(x => x.txt) };
}
async function contexto(tenant) {
  const notas = await all(`SELECT texto, origen FROM plan_ia_notas WHERE tenant_id=$1 ORDER BY origen DESC, id`, [tenant.id]);
  const recos = await all(`SELECT texto, estado, motivo, to_char(created_at AT TIME ZONE 'Europe/Madrid', 'DD/MM HH24:MI') AS cuando FROM plan_ia_recos WHERE tenant_id=$1 AND estado IN ('aplicada','rechazada') AND created_at > now() - interval '10 days' ORDER BY id DESC LIMIT 15`, [tenant.id]);
  return { lo_aprendido: notas.map(n => (n.origen === 'equipo' ? '[equipo] ' : '') + n.texto), recomendaciones_recientes: recos };
}

const SISTEMA = 'Eres el jefe de taller virtual de un taller mecánico: supervisas la carga de trabajo de los mecánicos y de la oficina y ayudas a repartirla. ' +
  'Escribes en español, de tú, directo y concreto, con matrículas, nombres y horas. Solo con los datos que te dan; no inventes coches, tiempos ni personas. ' +
  'Las notas de «lo_aprendido» que empiezan por [equipo] las ha escrito el equipo: respétalas siempre. Ten en cuenta qué recomendaciones aceptaron o rechazaron y por qué, para no repetir lo que no les sirve. ' +
  'Los coches «parado (no cuenta)» esperan recambio o presupuesto. «termina» es cuándo se acabaría el coche según la carga; si es posterior a «entrega_prevista», llega tarde. ' +
  'Responde SOLO con un objeto JSON válido, sin texto antes ni después.';
const FORMATO = 'Formato: {"resumen":"2-3 frases con lo más importante","recomendaciones":[{"texto":"qué hacer y por qué, en una o dos frases","accion":null}]}. ' +
  'Máximo 6 recomendaciones, ordenadas por importancia; si todo va bien, pocas o ninguna. Si una recomendación es cambiar el mecánico de un coche, pon en "accion" {"tipo":"mecanico","ot":"<ot_id>","user_id":<id del mecánico de «equipo»>} para que se aplique con un botón; si no, null.';

function leerJSON(texto) {
  const t = String(texto || ''); const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { return null; }
}
async function guardarTanda(tenant, tanda, r, pregunta = '') {
  const dia = diaLocal(new Date()), j = leerJSON(r.texto) || { resumen: r.texto, recomendaciones: [] };
  const eq = (await calcularCarga(tenant, USUARIO_SISTEMA, dia)).equipo.map(m => m.id);
  const recos = (Array.isArray(j.recomendaciones) ? j.recomendaciones : []).slice(0, 8).filter(x => x && x.texto);
  if (tanda !== 'pregunta') await q(`UPDATE plan_ia_recos SET estado='caducada' WHERE tenant_id=$1 AND estado='pendiente' AND tanda <> 'pregunta'`, [tenant.id]);
  const resumen = String(j.resumen || j.respuesta || '').slice(0, 3000);
  const cab = await one(`INSERT INTO plan_ia_recos(tenant_id, tanda, dia, resumen, texto, estado, pregunta) VALUES ($1,$2,$3,$4,'','info',$5) RETURNING id`, [tenant.id, tanda, dia, resumen, String(pregunta).slice(0, 1000)]);
  for (const x of recos) {
    const ac = x.accion && x.accion.tipo === 'mecanico' && x.accion.ot && eq.includes(Number(x.accion.user_id)) ? { tipo: 'mecanico', ot: String(x.accion.ot), user_id: Number(x.accion.user_id) } : null;
    await q(`INSERT INTO plan_ia_recos(tenant_id, tanda, dia, texto, accion) VALUES ($1,$2,$3,$4,$5)`, [tenant.id, tanda, dia, String(x.texto).slice(0, 1000), ac ? JSON.stringify(ac) : null]);
  }
  return { ok: true, id: Number(cab.id), recomendaciones: recos.length, coste: r.coste };
}

// ---------- Tareas ----------
export async function analizar(tenant, tanda) {
  const cfg = configIA(tenant);
  const datos = Object.assign(await datosCarga(tenant), await contexto(tenant), { desvio_real_por_mecanico_60_dias: await desvios(tenant) });
  const momento = tanda === 'tarde' ? 'Es mediodía: replanifica la tarde y los próximos días.' : tanda === 'manana' ? 'Es primera hora: prepara el día y mira los próximos días.' : 'Revisión pedida a mano.';
  const r = await llamarIA(tenant, 'carga_' + tanda, cfg.modelo, SISTEMA, momento + ' Revisa la carga y dime qué conviene hacer: entregas que no llegan, mecánicos pasados o con hueco, coches sin mecánico o sin tiempos, y huecos para dar citas. ' + FORMATO + '\n\nDATOS:\n' + JSON.stringify(datos), 1500, null, { prefijo: 'carga', limiteMes: cfg.limiteMes });
  if (!r.ok) return r;
  const g = await guardarTanda(tenant, tanda, r);
  if (tanda !== 'manual' && g.recomendaciones) notificar(tenant, { permiso: 'plan.ver' }, { titulo: '🤖 Carga del taller', cuerpo: g.recomendaciones + ' recomendaci' + (g.recomendaciones > 1 ? 'ones' : 'ón') + ' de la IA para ' + (tanda === 'tarde' ? 'la tarde' : 'hoy'), url: '/#/plan', tag: 'plan-ia' }).catch(() => {});
  return g;
}
export async function preguntar(tenant, pregunta) {
  const cfg = configIA(tenant);
  const datos = Object.assign(await datosCarga(tenant), await contexto(tenant));
  const r = await llamarIA(tenant, 'carga_pregunta', cfg.modelo, SISTEMA, 'Pregunta de la oficina: «' + String(pregunta).slice(0, 1000) + '». Contesta con los datos de la carga. ' +
    'Formato: {"respuesta":"la respuesta, concreta (quién, qué día, a qué hora)","recomendaciones":[{"texto":"...","accion":null}]} (las recomendaciones solo si hacen falta; misma regla de "accion" que siempre: {"tipo":"mecanico","ot":"<ot_id>","user_id":<id>}).\n\nDATOS:\n' + JSON.stringify(datos), 1200, null, { prefijo: 'carga', limiteMes: cfg.limiteMes });
  if (!r.ok) return r;
  return guardarTanda(tenant, 'pregunta', r, pregunta);
}
export async function aprender(tenant) {
  const cfg = configIA(tenant);
  const ev = await all(`SELECT e.tipo, e.datos, u.nombre AS quien, to_char(e.created_at AT TIME ZONE 'Europe/Madrid', 'Dy DD/MM HH24:MI') AS cuando FROM plan_ia_eventos e LEFT JOIN users u ON u.id=e.user_id
    WHERE e.tenant_id=$1 AND e.created_at > now() - interval '7 days' ORDER BY e.id DESC LIMIT 200`, [tenant.id]);
  const recos = await all(`SELECT texto, estado, motivo FROM plan_ia_recos WHERE tenant_id=$1 AND estado IN ('aplicada','rechazada','caducada') AND texto<>'' AND created_at > now() - interval '7 days' ORDER BY id DESC LIMIT 60`, [tenant.id]);
  const notas = await all(`SELECT texto, origen FROM plan_ia_notas WHERE tenant_id=$1 ORDER BY id`, [tenant.id]);
  const datos = { decisiones_del_equipo: ev, recomendaciones_de_la_ia: recos, desvio_real_por_mecanico_60_dias: await desvios(tenant),
    notas_del_equipo: notas.filter(n => n.origen === 'equipo').map(n => n.texto), lo_aprendido_hasta_ahora: notas.filter(n => n.origen === 'ia').map(n => n.texto) };
  const r = await llamarIA(tenant, 'carga_aprender', cfg.modelo,
    'Eres el jefe de taller virtual de un taller mecánico y llevas una libreta de lo que has aprendido sobre cómo trabaja este equipo para repartir mejor la carga. Escribes en español, de tú. Responde SOLO con JSON válido.',
    'Con las decisiones de la última semana, las recomendaciones que aceptaron o rechazaron (y por qué) y lo que de verdad tarda cada mecánico, reescribe tu libreta: ' +
    'frases cortas y concretas que te sirvan para recomendar mejor (preferencias de reparto, quién hace qué tipo de trabajo, desvíos de tiempo, qué recomendaciones no les sirven, patrones de días). ' +
    'Conserva lo que siga siendo válido de «lo_aprendido_hasta_ahora», quita lo que los datos contradigan y no repitas las «notas_del_equipo» (esas ya las tienes). Solo lo que se apoye en los datos. Máximo 15 frases. ' +
    'Formato: {"notas":["...","..."]}\n\nDATOS:\n' + JSON.stringify(datos), 1200, null, { prefijo: 'carga', limiteMes: cfg.limiteMes });
  if (!r.ok) return r;
  const j = leerJSON(r.texto);
  if (!j || !Array.isArray(j.notas)) return { ok: false, error: 'La IA no ha devuelto la libreta en el formato esperado' };
  await q(`DELETE FROM plan_ia_notas WHERE tenant_id=$1 AND origen='ia'`, [tenant.id]);
  for (const n of j.notas.slice(0, 15)) if (String(n || '').trim()) await q(`INSERT INTO plan_ia_notas(tenant_id, texto, origen) VALUES ($1,$2,'ia')`, [tenant.id, String(n).trim().slice(0, 400)]);
  return { ok: true, notas: j.notas.length, coste: r.coste };
}

// Cada 5 min desde index.js: lunes «aprender» (7:20), y cada día laborable las revisiones de las 7:40 y las 13:30 (una vez cada una)
async function hecha(tenantId, tarea, dia) { const r = await one('SELECT ultima FROM vigilante_tareas WHERE tenant_id=$1 AND tarea=$2', [tenantId, tarea]); return r && r.ultima === dia; }
const marcar = (tenantId, tarea, dia) => q(`INSERT INTO vigilante_tareas(tenant_id,tarea,ultima) VALUES ($1,$2,$3) ON CONFLICT (tenant_id,tarea) DO UPDATE SET ultima=EXCLUDED.ultima`, [tenantId, tarea, dia]);
export async function revisarCargaTodos(log) {
  const a = ahoraLocal();
  if (a.semana > 5) return;
  for (const t of await all('SELECT * FROM tenants WHERE activo')) {
    try {
      const cfg = configIA(t);
      if (!cfg.activo || !((t.config || {}).n8n || {}).url) continue;
      const d10 = new Date(); d10.setUTCHours(10, 0, 0, 0);
      if (!await esHorarioLaboral(t, d10)) continue; // festivo
      const n = await one('SELECT count(*)::int n FROM users WHERE tenant_id=$1 AND activo', [t.id]);
      if (!n.n) continue;
      if (a.semana === 1 && a.min >= 7 * 60 + 20 && a.min < 12 * 60 && !await hecha(t.id, 'carga_aprender', a.dia)) { await marcar(t.id, 'carga_aprender', a.dia); await aprender(t); }
      if (a.min >= 7 * 60 + 40 && a.min < 12 * 60 && !await hecha(t.id, 'carga_manana', a.dia)) { await marcar(t.id, 'carga_manana', a.dia); await analizar(t, 'manana'); }
      if (a.min >= 13 * 60 + 30 && a.min < 15 * 60 + 30 && !await hecha(t.id, 'carga_tarde', a.dia)) { await marcar(t.id, 'carga_tarde', a.dia); await analizar(t, 'tarde'); }
    } catch (e) { log && log(e, 'carga IA ' + t.slug); }
  }
}

// ---------- Rutas (solo oficina / dirección) ----------
export function registrarIA(app) {
  const ges = { preHandler: requiere('plan.ver') };
  app.get('/api/plan/ia', ges, async req => {
    const t = req.tenant.id, cfg = configIA(req.tenant);
    const recos = await all(`SELECT r.id, r.tanda, r.dia::text, r.resumen, r.texto, r.accion, r.estado, r.motivo, r.pregunta, r.created_at, u.nombre AS resuelto_por FROM plan_ia_recos r LEFT JOIN users u ON u.id=r.resuelto_por
      WHERE r.tenant_id=$1 AND (r.estado='pendiente' OR r.created_at > now() - interval '2 days') ORDER BY r.id DESC LIMIT 60`, [t]);
    const notas = await all(`SELECT n.id, n.texto, n.origen, n.updated_at, u.nombre FROM plan_ia_notas n LEFT JOIN users u ON u.id=n.user_id WHERE n.tenant_id=$1 ORDER BY n.origen DESC, n.id`, [t]);
    return { ok: true, config: cfg, modelos: Object.fromEntries(Object.entries(MODELOS).map(([k, m]) => [k, m.t])), gastoMes: Math.round(await gastoMesDe(t, 'carga') * 100) / 100, n8n: !!((req.tenant.config || {}).n8n || {}).url, recos, notas };
  });
  app.post('/api/plan/ia/analizar', ges, async (req, reply) => { const r = await analizar(req.tenant, 'manual'); if (!r.ok) return reply.code(400).send(r); return r; });
  app.post('/api/plan/ia/preguntar', ges, async (req, reply) => {
    const p = String((req.body || {}).pregunta || '').trim(); if (p.length < 3) return reply.code(400).send({ ok: false, error: 'Escribe la pregunta' });
    const r = await preguntar(req.tenant, p); if (!r.ok) return reply.code(400).send(r);
    await evento(req.tenant.id, req.user.id, 'pregunta_ia', { pregunta: p.slice(0, 300) });
    return r;
  });
  app.post('/api/plan/ia/aprender', ges, async (req, reply) => { const r = await aprender(req.tenant); if (!r.ok) return reply.code(400).send(r); return r; });
  app.post('/api/plan/ia/reco/:id', ges, async (req, reply) => {
    const b = req.body || {}, r = await one('SELECT * FROM plan_ia_recos WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!r || !r.texto) return reply.code(404).send({ ok: false, error: 'No encontrada' });
    if (r.estado !== 'pendiente' && r.estado !== 'caducada') return reply.code(400).send({ ok: false, error: 'Ya está resuelta' });
    const aplicar = b.accion === 'aplicar', motivo = String(b.motivo || '').trim().slice(0, 500);
    if (aplicar && r.accion && r.accion.tipo === 'mecanico') {
      const ots = await dataset(req.tenant.id, 'ots_abiertas');
      if (!((ots && ots.filas) || []).some(o => String(o.idOT) === r.accion.ot && o.Estado === '0')) return reply.code(400).send({ ok: false, error: 'Esa OT ya no está abierta en GemiCar' });
      await q(`INSERT INTO plan_ot(tenant_id, ot_id, user_id, sin_asignar, updated_by, updated_at) VALUES ($1,$2,$3,false,$4,now())
        ON CONFLICT (tenant_id, ot_id) DO UPDATE SET user_id=EXCLUDED.user_id, sin_asignar=false, updated_by=EXCLUDED.updated_by, updated_at=now()`, [req.tenant.id, r.accion.ot, r.accion.user_id, req.user.id]);
    }
    await q(`UPDATE plan_ia_recos SET estado=$1, motivo=$2, resuelto_por=$3, resuelto_en=now() WHERE id=$4`, [aplicar ? 'aplicada' : 'rechazada', motivo, req.user.id, r.id]);
    await evento(req.tenant.id, req.user.id, aplicar ? 'reco_aplicada' : 'reco_rechazada', { texto: r.texto, motivo, accion: r.accion });
    return { ok: true };
  });
  app.post('/api/plan/ia/notas', ges, async (req, reply) => {
    const tx = String((req.body || {}).texto || '').trim().slice(0, 400); if (!tx) return reply.code(400).send({ ok: false, error: 'Escribe la nota' });
    await q(`INSERT INTO plan_ia_notas(tenant_id, texto, origen, user_id) VALUES ($1,$2,'equipo',$3)`, [req.tenant.id, tx, req.user.id]);
    await evento(req.tenant.id, req.user.id, 'nota_nueva', { texto: tx });
    return { ok: true };
  });
  app.put('/api/plan/ia/notas/:id', ges, async (req, reply) => {
    const tx = String((req.body || {}).texto || '').trim().slice(0, 400); if (!tx) return reply.code(400).send({ ok: false, error: 'Escribe la nota' });
    const n = await one(`UPDATE plan_ia_notas SET texto=$1, origen='equipo', user_id=$2, updated_at=now() WHERE id=$3 AND tenant_id=$4 RETURNING id`, [tx, req.user.id, req.params.id, req.tenant.id]);
    if (!n) return reply.code(404).send({ ok: false, error: 'No encontrada' });
    await evento(req.tenant.id, req.user.id, 'nota_corregida', { texto: tx });
    return { ok: true };
  });
  app.delete('/api/plan/ia/notas/:id', ges, async (req, reply) => {
    const n = await one('DELETE FROM plan_ia_notas WHERE id=$1 AND tenant_id=$2 RETURNING texto, origen', [req.params.id, req.tenant.id]);
    if (!n) return reply.code(404).send({ ok: false, error: 'No encontrada' });
    await evento(req.tenant.id, req.user.id, 'nota_borrada', { texto: n.texto, motivo: 'el equipo la ha quitado: no es correcta o no sirve' });
    return { ok: true };
  });
  app.put('/api/plan/ia/config', ges, async req => {
    const b = req.body || {}, c = configIA(req.tenant);
    const nueva = { activo: b.activo != null ? !!b.activo : c.activo, modelo: MODELOS[b.modelo] ? b.modelo : c.modelo,
      limiteMes: b.limiteMes != null && Number.isFinite(Number(b.limiteMes)) ? Math.min(50, Math.max(0, Number(b.limiteMes))) : c.limiteMes };
    await q(`UPDATE tenants SET config = jsonb_set(config, '{plan}', coalesce(config->'plan', '{}'::jsonb) || jsonb_build_object('ia', $1::jsonb)) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'plan_ia_config', nueva);
    return { ok: true, config: nueva };
  });
}
