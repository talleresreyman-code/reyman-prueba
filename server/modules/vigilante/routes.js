// Vigilante IA: revisa la app por sectores con reglas fijas (sin coste) y usa la IA solo para redactar
// el resumen del día y el informe semanal, con topes de gasto diario y mensual.
// Se configura en Ajustes → Vigilante IA (tenants.config.vigilante). Lo lanza index.js cada 5 minutos.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../config.js';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { esHorarioLaboral, diaLocal, diasLaborables, festivosDe } from '../../horario.js';
import { limpiarCacheTenants } from '../../tenants.js';

export const modulo = { id: 'vigilante', titulo: 'Vigilante IA', icono: 'shield', orden: 95, menu: false, permisos: ['admin.vigilante'] };

// ---------- Configuración ----------
export const SECTORES = {
  sistema: { t: 'Salud del sistema', d: 'Flujos de n8n que fallan o han dejado de ejecutarse, copia de seguridad que lleva más de 36 horas sin guardarse, datos de GemiCar que no llegan, avisos urgentes sin atender y avisos acumulados.', ia: false },
  ot: { t: 'OT atascadas', d: 'Coches esperando recambio, parados, sin presupuesto, acabados sin avisar o sin recoger, sin mecánico o con la entrega prevista pasada.', ia: false },
  fichajes: { t: 'Fichajes por trabajo', d: 'Mecánicos sin fichar a media mañana y trabajos que se pasan mucho del tiempo previsto.', ia: false },
  resumen: { t: 'Resumen del día (IA)', d: 'Cada mañana, un resumen corto en «Para saber hoy»: coches previstos, retrasos y lo que conviene mirar.', ia: true },
  informe: { t: 'Informe semanal (IA)', d: 'Los lunes: qué ha fallado, qué se repite, qué sobra y tiempos fichados frente a previstos.', ia: true }
};
export const MODELOS = {
  haiku: { id: 'claude-haiku-5-5', t: 'Haiku (económico)', entrada: 0.10, salida: 0.50 },
  sonnet: { id: 'claude-sonnet-5-5', t: 'Sonnet (mejor análisis)', entrada: 2, salida: 10 }
};
const BASE = {
  activo: true,
  sectores: { sistema: { activo: true }, ot: { activo: true }, fichajes: { activo: false }, resumen: { activo: false, modelo: 'haiku' }, informe: { activo: true, modelo: 'sonnet' } },
  limiteMes: 5,        // USD al mes como máximo en IA
  limiteDia: 20,       // llamadas a la IA al día como máximo
  umbrales: { recambioDias: 5, paradoDias: 7, presupuestoDias: 2, avisarDias: 1, entregarDias: 5, exceso: 1.5 }
};

export function configDe(tenant) {
  const c = ((tenant && tenant.config) || {}).vigilante || {};
  const s = {};
  for (const k of Object.keys(SECTORES)) s[k] = Object.assign({}, BASE.sectores[k], (c.sectores || {})[k] || {});
  return { activo: c.activo == null ? BASE.activo : !!c.activo, sectores: s,
    limiteMes: Number(c.limiteMes ?? BASE.limiteMes), limiteDia: Number(c.limiteDia ?? BASE.limiteDia),
    umbrales: Object.assign({}, BASE.umbrales, c.umbrales || {}) };
}
const sectorOn = (cfg, k) => cfg.activo && cfg.sectores[k] && cfg.sectores[k].activo;

function limpiarConfig(b, actual) {
  const out = configDe({ config: { vigilante: actual } });
  if (b.activo != null) out.activo = !!b.activo;
  for (const [k, v] of Object.entries(b.sectores || {})) {
    if (!SECTORES[k] || !v) continue;
    if (v.activo != null) out.sectores[k].activo = !!v.activo;
    if (SECTORES[k].ia && MODELOS[v.modelo]) out.sectores[k].modelo = v.modelo;
  }
  const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  if (b.limiteMes != null) out.limiteMes = num(b.limiteMes, 0, 50, out.limiteMes);
  if (b.limiteDia != null) out.limiteDia = Math.round(num(b.limiteDia, 0, 200, out.limiteDia));
  for (const [k, v] of Object.entries(b.umbrales || {})) if (k in BASE.umbrales) out.umbrales[k] = num(v, k === 'exceso' ? 1.1 : 0.5, k === 'exceso' ? 5 : 60, out.umbrales[k]);
  return out;
}

// ---------- Utilidades ----------
const ZONA = 'Europe/Madrid';
const ahoraLocal = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { dia: diaLocal(new Date()), min: (Number(p.hour) % 24) * 60 + Number(p.minute), semana: { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[p.weekday] };
};
const dias = ms => ms / 864e5;
const n1 = x => Math.round(x * 10) / 10;
function fechaGemi(s) {
  const t = String(s || '').trim(); let m;
  if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return '';
}
const coche = o => [o.Matricula, [o.Marca, o.Modelo].filter(Boolean).join(' '), o.NumOT ? 'OT ' + o.NumOT : ''].filter(Boolean).join(' · ');
const nomSit = (tenant, id) => ((((tenant.config || {}).taller || {}).situaciones || {})[id] || [id])[0];

// ---------- Reglas (sin IA, sin coste) ----------
async function reglasSistema(tenant) {
  const h = [];
  // 01/12/2026: con GemiCar apagado ya no se esperan sus listados (no avisa de que no llegan)
  if (!((tenant.config || {}).gemicar || {}).apagado && await esHorarioLaboral(tenant)) {
    for (const [clave, max, nombre] of [['ots_abiertas', 20, 'las OT abiertas'], ['ots_trabajos', 30, 'los trabajos de las OT']]) {
      const d = await one('SELECT recibido_en FROM datasets WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]);
      if (!d) continue;
      const m = Math.round((Date.now() - new Date(d.recibido_en).getTime()) / 60000);
      if (m > max) h.push({ clave: 's.datos:' + clave, regla: 's.datos', titulo: 'No llegan datos de GemiCar', detalle: `Hace ${m} min que no llega ${nombre} desde OFICINA2. La app y los avisos de coches pueden estar desfasados. Revisa que OFICINA2 esté encendido y con conexión.` });
    }
  }
  // Estado de los flujos de n8n (lo envía «Vigilante · estado de n8n» cada 30 min como dataset n8n_estado)
  const ne = await one("SELECT filas, recibido_en FROM datasets WHERE tenant_id=$1 AND clave='n8n_estado'", [tenant.id]);
  if (ne) {
    const horas = (Date.now() - new Date(ne.recibido_en).getTime()) / 36e5;
    if (horas > 2) h.push({ clave: 's.n8n_mudo', regla: 's.n8n_mudo', titulo: 'n8n no informa', detalle: `Hace ${Math.round(horas)} h que el servidor de automatizaciones (n8n) no manda su estado. Puede estar caído o con el flujo «Vigilante · estado de n8n» apagado.` });
    else for (const f of ne.filas || []) {
      const cuando = f.ultima ? new Date(f.ultima).toLocaleString('es-ES', { timeZone: ZONA, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      if (f.tipo === 'error') h.push({ clave: 's.flujo_error:' + f.id, regla: 's.flujo_error', titulo: 'Flujo con errores · ' + f.nombre, detalle: `«${f.nombre}» ha fallado ${f.n} veces en las últimas 24 h${cuando ? ' (último fallo ' + cuando + ')' : ''}.${f.mensaje ? '\nÚltimo error: ' + String(f.mensaje).slice(0, 300) : ''}` });
      if (f.tipo === 'parado') h.push({ clave: 's.flujo_parado:' + f.id, regla: 's.flujo_parado', titulo: 'Flujo programado sin ejecutarse · ' + f.nombre, detalle: `«${f.nombre}» está activo y programado, pero ${cuando ? 'no se ejecuta desde el ' + cuando : 'no tiene ninguna ejecución'}. Si ya no hace falta, conviene apagarlo.` });
    }
  }
  // Copia de seguridad fuera del servidor: n8n («App Reyman · copia diaria a OneDrive») manda el dataset copia_ok cada vez que
  // guarda una. Más de 36 h sin ninguna = aviso (también si el flujo ni siquiera llega a ejecutarse). Empieza a vigilar con la primera.
  const co = await one("SELECT recibido_en FROM datasets WHERE tenant_id=$1 AND clave='copia_ok'", [tenant.id]);
  if (co) {
    const horas = (Date.now() - new Date(co.recibido_en).getTime()) / 36e5;
    if (horas > 36) h.push({ clave: 's.copia', regla: 's.copia', titulo: 'Sin copia de seguridad fuera del servidor', detalle: `Hace ${Math.round(horas)} h que no se guarda ninguna copia de la app en OneDrive (la última, el ${new Date(co.recibido_en).toLocaleString('es-ES', { timeZone: ZONA, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}). Si el servidor se estropeara, se perdería lo de estos días. Avisa para revisarlo cuanto antes.` });
  }
  // Prueba mensual de restauración de la copia (deploy/probar-copia-mensual.sh): si falla, aviso. Solo en el taller principal (la copia es de todo el servidor).
  if (tenant.slug === config.defaultTenant) {
    let pc = ''; try { pc = fs.readFileSync(path.join(config.actualizadorDir, 'prueba_copia.txt'), 'utf8'); } catch (e) {}
    if (/^estado=error$/m.test(pc)) h.push({ clave: 's.copia_prueba', regla: 's.copia_prueba', titulo: 'La copia de seguridad no se puede restaurar', detalle: 'La prueba mensual ha intentado restaurar la última copia en una base aparte y ha fallado. Hasta que se arregle, no hay garantía de poder recuperar los datos. Avisa para revisarlo cuanto antes (detalle en Ajustes → Versión).' });
  }
  const u = await one(`SELECT count(*)::int n FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND prioridad='urgente' AND categoria<>'vigilante' AND created_at < now() - interval '2 hours'`, [tenant.id]);
  if (u.n) h.push({ clave: 's.urgentes', regla: 's.urgentes', titulo: `${u.n} aviso${u.n > 1 ? 's' : ''} urgente${u.n > 1 ? 's' : ''} sin atender`, detalle: `Hay ${u.n} aviso${u.n > 1 ? 's' : ''} urgente${u.n > 1 ? 's' : ''} pendiente${u.n > 1 ? 's' : ''} desde hace más de 2 horas.` });
  const a = await one(`SELECT count(*)::int n FROM avisos WHERE tenant_id=$1 AND estado='pendiente' AND categoria<>'vigilante' AND created_at < now() - interval '3 days'`, [tenant.id]);
  if (a.n >= 10) h.push({ clave: 's.acumulados', regla: 's.acumulados', titulo: `${a.n} avisos con más de 3 días`, detalle: `Se están acumulando avisos sin resolver (${a.n} con más de 3 días). Conviene revisarlos o marcar como hechos los que ya no sirven.` });
  return h;
}

// Guarda desde cuándo está cada OT en su situación y devuelve las OT abiertas con esa fecha
async function seguirOT(tenant) {
  // OT abiertas de la app (con GemiCar apagado) o de GemiCar + app (01/12/2026: antes solo la copia de GemiCar)
  const d = await (await import('../taller/routes.js')).dataset(tenant.id, 'ots_abiertas');
  const ots = ((d && d.filas) || []).filter(o => o.Estado === '0' && o.idOT);
  const prev = new Map((await all('SELECT ot_id, situacion, desde FROM vigilante_ot WHERE tenant_id=$1', [tenant.id])).map(r => [r.ot_id, r]));
  const out = [];
  for (const o of ots) {
    const p = prev.get(o.idOT);
    let desde = p ? p.desde : new Date();
    if (!p || p.situacion !== String(o.idSituacion)) {
      desde = new Date();
      await q(`INSERT INTO vigilante_ot(tenant_id, ot_id, situacion, desde) VALUES ($1,$2,$3,now()) ON CONFLICT (tenant_id, ot_id) DO UPDATE SET situacion=EXCLUDED.situacion, desde=now()`, [tenant.id, o.idOT, String(o.idSituacion)]);
    }
    prev.delete(o.idOT);
    out.push(Object.assign({}, o, { _desde: new Date(desde) }));
  }
  if (prev.size && ots.length) await q('DELETE FROM vigilante_ot WHERE tenant_id=$1 AND ot_id = ANY($2)', [tenant.id, [...prev.keys()]]);
  return out;
}

async function reglasOT(tenant, cfg, ots) {
  const u = cfg.umbrales, h = [], hoy = ahoraLocal().dia;
  const REGLAS = [
    { regla: 'ot.recambio', sits: ['13'], dias: u.recambioDias, t: 'Esperando recambio', d: x => `Lleva ${x} días laborables en 07 ESPERA RECAMBIO. ¿Ha llegado la pieza o hay que reclamarla?` },
    { regla: 'ot.parado', sits: ['12', '26'], dias: u.paradoDias, t: 'Coche parado', d: (x, o, t) => `Lleva ${x} días laborables en ${nomSit(t, o.idSituacion)}. Llamar al cliente o cerrar el caso.` },
    { regla: 'ot.presupuesto', sits: ['6', '22'], dias: u.presupuestoDias, t: 'Presupuesto sin hacer', d: (x, o, t) => `Lleva ${x} días laborables en ${nomSit(t, o.idSituacion)}.` },
    { regla: 'ot.avisar', sits: ['15'], dias: u.avisarDias, t: 'Acabado sin avisar', d: x => `Lleva ${x} días laborables en 09 ACABADO / AVISAR. ¿Se ha avisado al cliente?` },
    { regla: 'ot.entregar', sits: ['16'], dias: u.entregarDias, t: 'Acabado sin recoger', d: x => `Lleva ${x} días laborables acabado y sin recoger.` },
    { regla: 'ot.sinmecanico', sits: ['7'], dias: 1, t: 'En reparación sin mecánico', d: x => `Lleva ${x} días laborables en 05 EN REPARACIÓN sin pasar a ningún mecánico (051/052/053).` }
  ];
  const fest = await festivosDe(tenant);
  // 03/12/2026: con las situaciones nuevas, «sin mecánico» es sin mecánico asignado en la OT, y el aviso trae un botón por mecánico
  const nuevas = !!((tenant.config || {}).taller || {}).situacionesNuevas;
  const mecs = nuevas ? await (await import('../taller/situaciones-nuevas.js')).mecanicosTaller(tenant.id).catch(() => []) : [];
  for (const o of ots) {
    // Solo cuentan los días laborables: sábados, domingos y festivos no suman como días de espera
    const x = n1(await diasLaborables(tenant, o._desde, new Date(), fest));
    for (const r of REGLAS) if (r.sits.includes(String(o.idSituacion)) && x >= r.dias) {
      if (r.regla === 'ot.sinmecanico' && nuevas && (o.Mecanico || Number(o.idOT) < 900000000)) continue;
      const hz = { clave: r.regla + ':' + o.idOT, regla: r.regla, titulo: r.t + ' · ' + (o.Matricula || 'OT ' + o.NumOT), detalle: coche(o) + '\n' + (r.regla === 'ot.sinmecanico' && nuevas ? `Lleva ${x} días laborables en 05 EN REPARACIÓN sin mecánico asignado. Elige quién lo lleva:` : r.d(x, o, tenant)), matricula: o.Matricula || '' };
      if (r.regla === 'ot.sinmecanico' && nuevas && mecs.length) hz.botones = mecs.map(m => ({ t: '🔧 ' + m.nombre, d: 'vig:mec:' + m.id }));
      h.push(hz);
    }
    const prev = fechaGemi(o.FechaPrevistaEntrega);
    if (prev && prev < hoy && ['6', '7', '8', '9', '10', '11', '12', '13', '14', '22', '26'].includes(String(o.idSituacion)))
      h.push({ clave: 'ot.retraso:' + o.idOT, regla: 'ot.retraso', titulo: 'Entrega prevista pasada · ' + (o.Matricula || 'OT ' + o.NumOT), detalle: coche(o) + `\nLa entrega estaba prevista el ${prev.split('-').reverse().join('/')} y sigue en ${nomSit(tenant, o.idSituacion)}. Conviene avisar al cliente.`, matricula: o.Matricula || '' });
  }
  return h;
}

async function reglasFichajes(tenant, cfg) {
  const h = [], ahora = ahoraLocal();
  if (await esHorarioLaboral(tenant) && ahora.min >= 10 * 60) {
    const sin = await all(`SELECT u.nombre FROM users u WHERE u.tenant_id=$1 AND u.activo AND jsonb_array_length(coalesce(u.config->'situaciones','[]'::jsonb))>0
      AND NOT EXISTS (SELECT 1 FROM fichajes f WHERE f.tenant_id=u.tenant_id AND f.user_id=u.id AND NOT f.anulado AND (f.inicio AT TIME ZONE 'Europe/Madrid')::date = $2::date)
      ORDER BY u.nombre`, [tenant.id, ahora.dia]);
    if (sin.length) h.push({ clave: 'f.sinfichar:' + ahora.dia, regla: 'f.sinfichar', titulo: 'Sin fichar ningún trabajo hoy', detalle: 'A las 10:00 todavía no han fichado ningún trabajo: ' + sin.map(s => s.nombre).join(', ') + '.' });
  }
  const trs = await (await import('../taller/routes.js')).dataset(tenant.id, 'ots_trabajos');
  const previsto = new Map(((trs && trs.filas) || []).map(t => [t.idOT + '|' + t.idLinea, { m: Number(t.Minutos) || 0, t: t.Trabajo }]));
  const hechos = await all(`SELECT ot_id, linea_id, max(matricula) mat, max(ot_num) num, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 60)::int AS min
    FROM fichajes WHERE tenant_id=$1 AND NOT anulado AND linea_id<>'' AND inicio > now() - interval '30 days' GROUP BY ot_id, linea_id`, [tenant.id]);
  for (const f of hechos) {
    const p = previsto.get(f.ot_id + '|' + f.linea_id);
    if (!p || p.m < 30 || f.min < p.m * cfg.umbrales.exceso) continue;
    h.push({ clave: 'f.exceso:' + f.ot_id + '|' + f.linea_id, regla: 'f.exceso', titulo: 'Trabajo muy por encima de lo previsto · ' + (f.mat || 'OT ' + f.num),
      detalle: `${p.t || 'Trabajo'} (OT ${f.num || f.ot_id}): previstos ${p.m} min, fichados ${f.min} min (${Math.round(f.min / p.m * 100)} %).`, matricula: f.mat || '' });
  }
  return h;
}

// ---------- Hallazgos → avisos ----------
const BOTONES = [{ t: '👍 Útil', d: 'vig:util' }, { t: '🔕 Esto no', d: 'vig:clave' }, { t: '⛔ Este tipo no', d: 'vig:regla' }];
const SECTOR_DE = r => r.startsWith('s.') ? 'sistema' : r.startsWith('ot.') ? 'ot' : 'fichajes';

async function procesar(tenant, encontrados, sectoresRevisados) {
  const sil = new Set((await all('SELECT clave FROM vigilante_silencios WHERE tenant_id=$1', [tenant.id])).map(r => r.clave));
  const vistos = new Set();
  let nuevos = 0;
  for (const x of encontrados) {
    if (vistos.has(x.clave) || sil.has(x.clave) || sil.has(x.regla)) continue;
    vistos.add(x.clave);
    const prev = await one('SELECT * FROM vigilante_hallazgos WHERE tenant_id=$1 AND clave=$2', [tenant.id, x.clave]);
    if (prev && !prev.cerrado_en) {
      await q('UPDATE vigilante_hallazgos SET ultima=now(), titulo=$3 WHERE tenant_id=$1 AND clave=$2', [tenant.id, x.clave, x.titulo]);
      if (prev.aviso_id) await q(`UPDATE avisos SET titulo=$2, detalle=$3, updated_at=now() WHERE id=$1 AND estado='pendiente'`, [prev.aviso_id, '🛡️ ' + x.titulo, x.detalle]);
      continue;
    }
    // Un mismo problema que vuelve en menos de 24 h no se repite
    if (prev && prev.cerrado_en && Date.now() - new Date(prev.cerrado_en).getTime() < 864e5) {
      await q('UPDATE vigilante_hallazgos SET cerrado_en=NULL, ultima=now() WHERE tenant_id=$1 AND clave=$2', [tenant.id, x.clave]);
      continue;
    }
    if (nuevos >= 15) break; // nunca una avalancha de avisos de golpe
    const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado)
      VALUES ($1,'vigilante','normal',$2,$3,$4,'Vigilante IA',$5,$6,'pendiente') RETURNING id`,
      [tenant.id, '🛡️ ' + x.titulo, x.detalle, String(x.matricula || '').toUpperCase().slice(0, 20), 'vig:' + x.clave, JSON.stringify((x.botones || []).concat(BOTONES))]);
    await q(`INSERT INTO vigilante_hallazgos(tenant_id,clave,regla,sector,titulo,aviso_id) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (tenant_id, clave) DO UPDATE SET regla=EXCLUDED.regla, titulo=EXCLUDED.titulo, aviso_id=EXCLUDED.aviso_id, primera=now(), ultima=now(), cerrado_en=NULL, util=NULL`,
      [tenant.id, x.clave, x.regla, SECTOR_DE(x.regla), x.titulo, av.id]);
    nuevos++;
  }
  // Lo que ya no pasa se cierra y su aviso pendiente se marca como hecho
  const abiertos = await all('SELECT clave, sector, aviso_id FROM vigilante_hallazgos WHERE tenant_id=$1 AND cerrado_en IS NULL', [tenant.id]);
  for (const a of abiertos) {
    if (vistos.has(a.clave) || !sectoresRevisados.includes(a.sector)) continue;
    await q('UPDATE vigilante_hallazgos SET cerrado_en=now() WHERE tenant_id=$1 AND clave=$2', [tenant.id, a.clave]);
    if (a.aviso_id) await q(`UPDATE avisos SET estado='hecho', resuelto_por='Vigilante (ya no pasa)', resuelto_en=now(), updated_at=now() WHERE id=$1 AND estado='pendiente'`, [a.aviso_id]);
  }
  return nuevos;
}

// Botones de los avisos del vigilante (los llama el módulo Avisos, no van a n8n)
export async function accionVigilante(tenant, aviso, d, quien) {
  const clave = String(aviso.ref || '').replace(/^vig:/, '');
  const h = await one('SELECT * FROM vigilante_hallazgos WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]);
  if (!h) return { ok: true, msg: 'Hecho' };
  // 03/12/2026: «🔧 Nombre» en «En reparación sin mecánico»: se le asigna la OT y el aviso queda hecho
  if (d.startsWith('vig:mec:')) {
    const ot = clave.split(':')[1] || '';
    const r = await (await import('../taller/situaciones-nuevas.js')).asignarMecanico(tenant, null, ot, Number(d.slice(8)));
    if (!r.ok) return { ok: false, msg: r.error };
    await q('UPDATE vigilante_hallazgos SET util=true, cerrado_en=now() WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]);
    return { ok: true, msg: 'OT asignada a ' + r.nombre };
  }
  if (d === 'vig:util') { await q('UPDATE vigilante_hallazgos SET util=true WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]); return { ok: true, msg: 'Anotado como útil' }; }
  const tipo = d === 'vig:regla' ? 'regla' : 'clave';
  const k = tipo === 'regla' ? h.regla : clave;
  const titulo = tipo === 'regla' ? (TITULO_REGLA[h.regla] || h.regla) : h.titulo;
  await q(`INSERT INTO vigilante_silencios(tenant_id,clave,tipo,titulo,quien) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, clave) DO NOTHING`, [tenant.id, k, tipo, titulo, quien || '']);
  await q('UPDATE vigilante_hallazgos SET util=false WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]);
  if (tipo === 'regla') {
    // también se cierran los otros avisos pendientes de ese tipo
    const otros = await all(`SELECT aviso_id FROM vigilante_hallazgos WHERE tenant_id=$1 AND regla=$2 AND cerrado_en IS NULL AND aviso_id IS NOT NULL`, [tenant.id, h.regla]);
    await q(`UPDATE avisos SET estado='hecho', resuelto_por=$2, resuelto_en=now(), updated_at=now() WHERE id = ANY($1) AND estado='pendiente'`, [otros.map(o => o.aviso_id), quien || 'Vigilante']);
  }
  return { ok: true, msg: tipo === 'regla' ? 'No volverá a avisar de: ' + titulo : 'No volverá a avisar de esto' };
}
const TITULO_REGLA = {
  's.datos': 'Datos de GemiCar que no llegan', 's.urgentes': 'Avisos urgentes sin atender', 's.acumulados': 'Avisos acumulados', 's.flujo_error': 'Flujos de n8n con errores', 's.flujo_parado': 'Flujos programados que no se ejecutan', 's.n8n_mudo': 'n8n sin informar',
  'ot.recambio': 'Coches esperando recambio', 'ot.parado': 'Coches parados', 'ot.presupuesto': 'Presupuestos sin hacer', 'ot.avisar': 'Acabados sin avisar',
  'ot.entregar': 'Acabados sin recoger', 'ot.sinmecanico': 'En reparación sin mecánico', 'ot.retraso': 'Entrega prevista pasada',
  'f.sinfichar': 'Mecánicos sin fichar a media mañana', 'f.exceso': 'Trabajos por encima del tiempo previsto'
};

// ---------- IA (a través de n8n, con topes) ----------
async function gastoActual(tenantId) {
  return one(`SELECT coalesce(sum(coste) FILTER (WHERE cuando >= date_trunc('month', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid'),0)::float AS mes,
    count(*) FILTER (WHERE cuando >= date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid')::int AS hoy
    FROM vigilante_gasto WHERE tenant_id=$1 AND cuando > now() - interval '32 days' AND tarea NOT LIKE 'carga%'`, [tenantId]);
}
// Gasto del mes de las tareas que tienen tope propio (p. ej. «carga%»: supervisión de la carga del taller)
export async function gastoMesDe(tenantId, prefijo) {
  return (await one(`SELECT coalesce(sum(coste),0)::float AS mes FROM vigilante_gasto WHERE tenant_id=$1 AND tarea LIKE $2
    AND cuando >= date_trunc('month', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid'`, [tenantId, prefijo + '%'])).mes;
}

// documentos (opcional): [{ tipo: 'pdf'|'imagen', mime, titulo, datos (base64) }] para que la IA los lea
// tope (opcional): { prefijo, limiteMes } = presupuesto propio de esas tareas, aparte del tope general del Vigilante
export async function llamarIA(tenant, tarea, modeloK, sistema, prompt, maxTokens, documentos, tope) {
  const cfg = configDe(tenant), m = MODELOS[modeloK] || MODELOS.haiku;
  if (tope) {
    if (await gastoMesDe(tenant.id, tope.prefijo) >= tope.limiteMes) return { ok: false, error: `Tope de gasto del mes alcanzado (${tope.limiteMes} $)` };
  } else {
  const g = await gastoActual(tenant.id);
  if (g.mes >= cfg.limiteMes || g.hoy >= cfg.limiteDia) {
    await avisoLimite(tenant, g.mes >= cfg.limiteMes ? `Se ha llegado al tope de gasto del mes (${cfg.limiteMes} $).` : `Se ha llegado al tope de ${cfg.limiteDia} llamadas a la IA hoy.`);
    return { ok: false, error: 'Tope de gasto alcanzado' };
  }
  }
  const n8n = (tenant.config || {}).n8n || {};
  if (!n8n.url) return { ok: false, error: 'La integración con n8n no está configurada' };
  let j = {};
  try {
    const r = await fetch(n8n.url.replace(/[^/]+$/, 'reyman-app-ia'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reyman-app': n8n.clave || '' },
      // Sonnet piensa antes de responder y ese pensamiento gasta tokens de salida: se le deja margen para que llegue a escribir la respuesta
      body: JSON.stringify({ taller: tenant.slug, tarea, modelo: m.id, sistema, prompt, max_tokens: modeloK === 'sonnet' ? Math.min(12000, maxTokens + 6000) : maxTokens, ...(documentos && documentos.length ? { documentos } : {}) }), signal: AbortSignal.timeout(130000)
    });
    j = await r.json().catch(() => ({}));
    if (!r.ok) j.ok = false;
  } catch (e) { j = { ok: false, error: 'No se pudo contactar con n8n' }; }
  const tin = Number((j.usage || {}).input_tokens) || 0, tout = Number((j.usage || {}).output_tokens) || 0;
  const coste = (tin * m.entrada + tout * m.salida) / 1e6;
  await q('INSERT INTO vigilante_gasto(tenant_id,tarea,modelo,tokens_in,tokens_out,coste,ok) VALUES ($1,$2,$3,$4,$5,$6,$7)', [tenant.id, tarea, modeloK, tin, tout, coste, !!(j.ok !== false && j.texto)]);
  if (j.ok === false || !j.texto) return { ok: false, error: j.error || 'La IA no ha devuelto texto (se quedó sin espacio para responder; vuelve a intentarlo)' };
  return { ok: true, texto: String(j.texto).slice(0, 20000), coste };
}

async function avisoLimite(tenant, motivo) {
  const ref = 'vig:limite:' + ahoraLocal().dia;
  const ya = await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2', [tenant.id, ref]);
  if (ya) return;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,estado) VALUES ($1,'vigilante','normal',$2,$3,'Vigilante IA',$4,'pendiente')`,
    [tenant.id, '🛡️ Vigilante: tope de IA alcanzado', motivo + ' Las tareas con IA se paran hasta mañana o hasta el mes que viene; las reglas siguen vigilando. Puedes subir el tope en Ajustes → Vigilante IA.', ref]);
}

async function datosResumen(tenant, ots) {
  const hoy = ahoraLocal().dia, sits = ((tenant.config || {}).taller || {}).grupos || [];
  const grupos = sits.map(g => ({ g: g.t, n: ots.filter(o => g.s.includes(String(o.idSituacion))).length }));
  const entranHoy = ots.filter(o => ['2', '3', '4', '5', '25'].includes(String(o.idSituacion)) && fechaGemi(o.FechaEntrada) === hoy).map(o => coche(o) + (o.Averia ? ' — ' + String(o.Averia).slice(0, 80) : ''));
  const abiertos = await all(`SELECT titulo FROM vigilante_hallazgos WHERE tenant_id=$1 AND cerrado_en IS NULL ORDER BY primera LIMIT 25`, [tenant.id]);
  const av = await one(`SELECT count(*)::int n, count(*) FILTER (WHERE prioridad='urgente')::int u FROM avisos WHERE tenant_id=$1 AND estado='pendiente'`, [tenant.id]);
  return { fecha: hoy, coches_por_grupo: grupos, entran_hoy: entranHoy.slice(0, 25), problemas_abiertos: abiertos.map(a => a.titulo), avisos_pendientes: av };
}

async function resumenDia(tenant, cfg, ots) {
  const datos = await datosResumen(tenant, ots);
  const r = await llamarIA(tenant, 'resumen', cfg.sectores.resumen.modelo,
    'Eres el asistente interno de un taller mecánico. Escribes en español, de tú, directo y sin rodeos. Sin saludos ni despedidas. Máximo 8 líneas cortas con viñetas «•». Solo con los datos que te dan; no inventes nada.',
    'Resume el arranque del día del taller para el encargado: qué coches entran hoy, cuántos hay en cada fase, los problemas abiertos más importantes y una sola recomendación de por dónde empezar.\n\nDATOS:\n' + JSON.stringify(datos), 450);
  if (!r.ok) return r;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,estado) VALUES ($1,'vigilante','info',$2,$3,'Vigilante IA',$4,'info')`,
    [tenant.id, '🛡️ Resumen del día', r.texto, 'vig:resumen:' + datos.fecha]);
  return r;
}

async function informeSemana(tenant, cfg) {
  const hall = await all(`SELECT regla, count(*)::int n, count(*) FILTER (WHERE util)::int utiles, count(*) FILTER (WHERE util=false)::int no_utiles, count(*) FILTER (WHERE cerrado_en IS NULL)::int abiertos
    FROM vigilante_hallazgos WHERE tenant_id=$1 AND ultima > now() - interval '7 days' GROUP BY regla ORDER BY n DESC`, [tenant.id]);
  const origenes = await all(`SELECT origen, count(*)::int n, count(*) FILTER (WHERE estado='pendiente')::int sin_resolver FROM avisos WHERE tenant_id=$1 AND created_at > now() - interval '7 days' AND categoria<>'vigilante' GROUP BY origen ORDER BY n DESC LIMIT 20`, [tenant.id]);
  const tiempos = await all(`SELECT u.nombre, round(sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 3600)::numeric, 1)::float horas, count(DISTINCT f.ot_id)::int coches, count(*) FILTER (WHERE f.cierre='auto')::int cierres_auto
    FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND NOT f.anulado AND f.inicio > now() - interval '7 days' GROUP BY u.nombre ORDER BY u.nombre`, [tenant.id]);
  const gasto = await gastoActual(tenant.id);
  const datos = { semana_hasta: ahoraLocal().dia, problemas_detectados_por_tipo: hall.map(h => Object.assign({ tipo: TITULO_REGLA[h.regla] || h.regla }, h)), avisos_por_origen: origenes, fichajes_por_mecanico: tiempos, gasto_ia_mes_usd: n1(gasto.mes * 100) / 100 };
  const r = await llamarIA(tenant, 'informe', cfg.sectores.informe.modelo,
    'Eres el analista interno de un taller mecánico. Escribes en español, de tú, claro y concreto. Sin saludos. Usa 3 apartados cortos con viñetas: «Qué ha fallado o se repite», «Qué sobra o se puede quitar», «Qué haría esta semana». Máximo 15 líneas. Solo con los datos que te dan.',
    'Informe semanal del funcionamiento de la app y del taller.\n\nDATOS:\n' + JSON.stringify(datos), 900);
  if (!r.ok) return r;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,estado) VALUES ($1,'vigilante','normal',$2,$3,'Vigilante IA',$4,'pendiente')`,
    [tenant.id, '🛡️ Informe semanal', r.texto, 'vig:informe:' + datos.semana_hasta]);
  return r;
}

async function hechaHoy(tenantId, tarea, dia) {
  const r = await one('SELECT ultima FROM vigilante_tareas WHERE tenant_id=$1 AND tarea=$2', [tenantId, tarea]);
  return r && r.ultima === dia;
}
const marcar = (tenantId, tarea, dia) => q(`INSERT INTO vigilante_tareas(tenant_id,tarea,ultima) VALUES ($1,$2,$3) ON CONFLICT (tenant_id,tarea) DO UPDATE SET ultima=EXCLUDED.ultima`, [tenantId, tarea, dia]);

// ---------- Revisión (cada 5 min desde index.js) ----------
export async function revisarTenant(tenant, { forzar = false } = {}) {
  const cfg = configDe(tenant);
  if (!cfg.activo && !forzar) return { nuevos: 0 };
  const encontrados = [], revisados = [];
  const ots = await seguirOT(tenant); // siempre, para que los días en cada situación se cuenten bien
  if (sectorOn(cfg, 'sistema')) { encontrados.push(...await reglasSistema(tenant)); revisados.push('sistema'); }
  if (sectorOn(cfg, 'ot') && ots.length) { encontrados.push(...await reglasOT(tenant, cfg, ots)); revisados.push('ot'); }
  if (sectorOn(cfg, 'fichajes')) { encontrados.push(...await reglasFichajes(tenant, cfg)); revisados.push('fichajes'); }
  const nuevos = await procesar(tenant, encontrados, revisados);
  // Tareas con IA: el resumen L-V a partir de las 7:50 y el informe los lunes a partir de las 8:20 (una vez)
  const a = ahoraLocal();
  if (sectorOn(cfg, 'resumen') && a.semana <= 5 && a.min >= 7 * 60 + 50 && a.min < 12 * 60 && await esHorarioLaboralDia(tenant) && !await hechaHoy(tenant.id, 'resumen', a.dia)) {
    await marcar(tenant.id, 'resumen', a.dia); await resumenDia(tenant, cfg, ots);
  }
  if (sectorOn(cfg, 'informe') && a.semana === 1 && a.min >= 8 * 60 + 20 && !await hechaHoy(tenant.id, 'informe', a.dia)) {
    await marcar(tenant.id, 'informe', a.dia); await informeSemana(tenant, cfg);
  }
  await marcar(tenant.id, 'revision', new Date().toISOString());
  return { nuevos, encontrados: encontrados.length };
}
// Día laborable (no festivo), aunque aún no sea la hora de abrir
async function esHorarioLaboralDia(tenant) {
  const d = new Date(); d.setUTCHours(10, 0, 0, 0);
  return esHorarioLaboral(tenant, d);
}

export async function revisarTodos(log) {
  for (const t of await all('SELECT * FROM tenants WHERE activo')) {
    try { await revisarTenant(t); } catch (e) { log && log(e, 'vigilante ' + t.slug); }
  }
}

// ---------- Pantalla Ajustes → Vigilante IA ----------
export function registrar(app) {
  const pre = { preHandler: requiere('admin.vigilante') };

  app.get('/api/vigilante', pre, async req => {
    const t = req.tenant;
    const g = await gastoActual(t.id);
    const porTarea = await all(`SELECT tarea, modelo, count(*)::int llamadas, sum(coste)::float coste FROM vigilante_gasto WHERE tenant_id=$1 AND cuando >= date_trunc('month', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid' GROUP BY tarea, modelo ORDER BY tarea`, [t.id]);
    const silencios = await all('SELECT clave, tipo, titulo, quien, created_at FROM vigilante_silencios WHERE tenant_id=$1 ORDER BY created_at DESC', [t.id]);
    const abiertos = await all(`SELECT clave, regla, sector, titulo, primera, util FROM vigilante_hallazgos WHERE tenant_id=$1 AND cerrado_en IS NULL ORDER BY primera DESC LIMIT 50`, [t.id]);
    const porSector = await all(`SELECT sector, count(*)::int n FROM vigilante_hallazgos WHERE tenant_id=$1 AND cerrado_en IS NULL GROUP BY sector`, [t.id]);
    const rev = await one(`SELECT ultima FROM vigilante_tareas WHERE tenant_id=$1 AND tarea='revision'`, [t.id]);
    return { ok: true, config: configDe(t), sectores: SECTORES, modelos: Object.fromEntries(Object.entries(MODELOS).map(([k, m]) => [k, { t: m.t, entrada: m.entrada, salida: m.salida }])),
      gasto: { mes: g.mes, hoy: g.hoy, porTarea }, silencios, abiertos, porSector: Object.fromEntries(porSector.map(p => [p.sector, p.n])), ultimaRevision: rev ? rev.ultima : null, reglas: TITULO_REGLA };
  });

  app.put('/api/vigilante', pre, async req => {
    const actual = ((req.tenant.config || {}).vigilante) || {};
    const nueva = limpiarConfig(req.body || {}, actual);
    await q(`UPDATE tenants SET config = jsonb_set(config, '{vigilante}', $1::jsonb) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'vigilante_config', { activo: nueva.activo, sectores: Object.fromEntries(Object.entries(nueva.sectores).map(([k, v]) => [k, v.activo ? (v.modelo || 'on') : 'off'])), limiteMes: nueva.limiteMes, limiteDia: nueva.limiteDia });
    // si se apaga un sector, sus avisos abiertos dejan de estar pendientes
    const apagados = Object.entries(nueva.sectores).filter(([k, v]) => !SECTORES[k].ia && (!v.activo || !nueva.activo)).map(([k]) => k);
    if (apagados.length) {
      const h = await all('SELECT clave, aviso_id FROM vigilante_hallazgos WHERE tenant_id=$1 AND cerrado_en IS NULL AND sector = ANY($2)', [req.tenant.id, apagados]);
      await q('UPDATE vigilante_hallazgos SET cerrado_en=now() WHERE tenant_id=$1 AND cerrado_en IS NULL AND sector = ANY($2)', [req.tenant.id, apagados]);
      await q(`UPDATE avisos SET estado='hecho', resuelto_por='Vigilante (sector apagado)', resuelto_en=now(), updated_at=now() WHERE id = ANY($1) AND estado='pendiente'`, [h.map(x => x.aviso_id).filter(Boolean)]);
    }
    return { ok: true, config: nueva };
  });

  app.delete('/api/vigilante/silencios/:clave', pre, async req => {
    await q('DELETE FROM vigilante_silencios WHERE tenant_id=$1 AND clave=$2', [req.tenant.id, req.params.clave]);
    await auditar(req.tenant.id, req.user.id, 'vigilante_reactivar', { clave: req.params.clave });
    return { ok: true };
  });

  app.post('/api/vigilante/revisar', pre, async req => {
    const r = await revisarTenant(req.tenant, { forzar: true });
    return { ok: true, ...r };
  });

  // Probar ahora una tarea con IA (cuenta para los topes)
  app.post('/api/vigilante/probar/:tarea', pre, async (req, reply) => {
    const cfg = configDe(req.tenant), tarea = req.params.tarea;
    let r;
    if (tarea === 'resumen') r = await resumenDia(req.tenant, cfg, await seguirOT(req.tenant));
    else if (tarea === 'informe') r = await informeSemana(req.tenant, cfg);
    else return reply.code(400).send({ ok: false, error: 'Tarea no válida' });
    await auditar(req.tenant.id, req.user.id, 'vigilante_probar', { tarea });
    if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
    return { ok: true, coste: r.coste };
  });
}
