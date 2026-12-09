// Puntualidad: ¿fichan la jornada y entran y salen a su hora según su turno?
// - Análisis del periodo por persona (sin IA y sin coste): días con turno, sin fichar, llegadas tarde, salidas antes de hora,
//   salidas muy tarde, pausas largas, olvidos de salida y fichajes corregidos; con patrones por día de la semana y por turno.
// - Lectura de la IA (opcional, a través del Vigilante y con sus topes de gasto): a demanda y, si se quiere, un informe automático.
// - Aviso a oficina cuando alguien no ha fichado X minutos después de su hora de entrada.
// Todo configurable en Jornada → Puntualidad → ⚙️ (tenants.config.jornada.puntualidad).
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { horaLocal, diaLocal } from '../../horario.js';
import { configJornada, festivos } from './datos.js';
import { turnoDelDia } from './calculo.js';

export const BASE_PUNT = {
  toleranciaEntrada: 5,    // min de cortesía; a partir de ahí es llegada tarde
  toleranciaSalida: 5,     // min antes de la hora de salida que se aceptan
  salidaTardia: 30,        // salir más de X min después de su hora (posible hora extra sin avisar)
  pausaMax: 30,            // pausa total del día por encima de esto
  avisoSinFichar: true,    // aviso a oficina si alguien no ha fichado…
  sinFicharMin: 20,        // …X min después de su hora de entrada
  umbralTarde: 3,          // retrasos en el periodo a partir de los que se destaca a la persona
  usuarios: [],            // vacío = todos los que fichan jornada y tienen turno
  ia: { activo: true, modelo: 'haiku', informe: 'semanal', notas: '' } // informe: no | semanal (lunes) | mensual (día 1)
};
export function configPunt(tenant) {
  const c = configJornada(tenant).puntualidad || {};
  return Object.assign({}, BASE_PUNT, c, { usuarios: Array.isArray(c.usuarios) ? c.usuarios.map(Number) : [], ia: Object.assign({}, BASE_PUNT.ia, c.ia || {}) });
}

const DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const minDe = (dia, hhmmTxt) => horaLocal(dia, hhmmTxt).getTime();
const dow = dia => new Date(dia + 'T12:00:00Z').getUTCDay() || 7;
const sumaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const r1 = v => Math.round(v * 10) / 10;

// deps: { informe, trabajadores, calendarios, llamarIA }
export function crearPuntualidad({ informe, trabajadores, calendarios, llamarIA }) {
  async function personas(tenant, cfg) {
    const ts = await trabajadores(tenant.id, true);
    const cal = await calendarios(tenant.id, ts.map(u => u.id));
    // solo quien tiene horario con horas (turnos); si se ha elegido una lista, solo esos
    return { lista: ts.filter(u => (cal[u.id] || []).some(c => c.horario) && (!cfg.usuarios.length || cfg.usuarios.includes(u.id))), cal };
  }

  async function analizar(tenant, desde, hasta) {
    const cfg = configPunt(tenant);
    const hoy = diaLocal(new Date());
    if (hasta >= hoy) hasta = sumaDias(hoy, -1); // el día en curso aún no está cerrado
    const { lista, cal } = await personas(tenant, cfg);
    if (!lista.length || hasta < desde) return { desde, hasta, config: cfg, personas: [] };
    const fest = await festivos(tenant.id);
    const inf = await informe(tenant.id, lista.map(u => u.id), desde, hasta);
    const aus = await all('SELECT user_id, desde::text, hasta::text, tipo FROM indicadores_ausencias WHERE tenant_id=$1 AND user_id = ANY($2) AND hasta >= $3 AND desde <= $4', [tenant.id, lista.map(u => u.id), desde, hasta]).catch(() => []);
    const out = [];
    for (const p of inf) {
      const t = { conTurno: 0, fichados: 0, aTiempo: 0, sinFichar: 0, ausencias: 0, tarde: 0, minTarde: 0, antes: 0, minAntes: 0, tardias: 0, minTardias: 0, pausasLargas: 0, sinSalida: 0, corregidos: 0 };
      const porDia = {}, porTurno = {}, detalle = [];
      const diasP = Object.fromEntries(p.dias.map(d => [d.dia, d]));
      for (let dia = desde; dia <= hasta; dia = sumaDias(dia, 1)) {
        const tu = turnoDelDia(cal[p.id], dia, fest);
        if (!tu || tu.libre || !tu.entrada) continue;
        const ausente = aus.find(a => a.user_id === p.id && a.desde <= dia && a.hasta >= dia);
        if (ausente) { t.ausencias++; continue; }
        t.conTurno++;
        const d = diasP[dia];
        const k = DIAS[dow(dia)];
        porDia[k] = porDia[k] || { dias: 0, tarde: 0, min: 0 }; porDia[k].dias++;
        const kt = tu.semanas > 1 ? 'entra ' + tu.entrada : 'turno ' + tu.entrada;
        porTurno[kt] = porTurno[kt] || { dias: 0, tarde: 0, min: 0 }; porTurno[kt].dias++;
        if (!d || !d.entrada) { t.sinFichar++; detalle.push({ dia, tipo: 'sin_fichar', txt: 'No fichó (le tocaba ' + tu.entrada + '–' + tu.salida + ')' }); continue; }
        t.fichados++;
        if (d.estado === 'corregido' || (d.correcciones || []).length) t.corregidos++;
        const ent = new Date(d.entrada).getTime(), ret = Math.round((ent - minDe(dia, tu.entrada)) / 60000);
        let ok = true;
        if (ret > cfg.toleranciaEntrada) {
          ok = false; t.tarde++; t.minTarde += ret; porDia[k].tarde++; porDia[k].min += ret; porTurno[kt].tarde++; porTurno[kt].min += ret;
          detalle.push({ dia, tipo: 'tarde', min: ret, txt: 'Entró a las ' + hm(d.entrada) + ' (' + ret + ' min tarde; su hora, ' + tu.entrada + ')' });
        }
        if ((d.problemas || []).includes('sin_salida') || (d.problemas || []).includes('pausa_abierta') || !d.salida) {
          t.sinSalida++; ok = false; detalle.push({ dia, tipo: 'sin_salida', txt: 'No fichó la salida' });
        } else {
          const sal = new Date(d.salida).getTime(), dif = Math.round((sal - minDe(dia, tu.salida)) / 60000);
          if (dif < -cfg.toleranciaSalida) { ok = false; t.antes++; t.minAntes += -dif; detalle.push({ dia, tipo: 'antes', min: -dif, txt: 'Salió a las ' + hm(d.salida) + ' (' + (-dif) + ' min antes; su hora, ' + tu.salida + ')' }); }
          else if (dif > cfg.salidaTardia) { t.tardias++; t.minTardias += dif; detalle.push({ dia, tipo: 'tardia', min: dif, txt: 'Salió a las ' + hm(d.salida) + ' (' + dif + ' min después de su hora)' }); }
        }
        if ((d.pausas || 0) > cfg.pausaMax) { t.pausasLargas++; ok = false; detalle.push({ dia, tipo: 'pausa', min: d.pausas, txt: 'Pausas de ' + d.pausas + ' min (máximo ' + cfg.pausaMax + ')' }); }
        if (ok) t.aTiempo++;
      }
      const puntualidad = t.fichados ? Math.round(t.aTiempo / t.fichados * 1000) / 10 : null;
      out.push({ id: p.id, nombre: p.nombre, totales: t, puntualidad, cumplimiento: t.conTurno ? Math.round(t.fichados / t.conTurno * 1000) / 10 : null,
        mediaTarde: t.tarde ? Math.round(t.minTarde / t.tarde) : 0, destacado: t.tarde >= cfg.umbralTarde || t.sinFichar > 0 || t.sinSalida >= 2,
        porDia: Object.entries(porDia).map(([d, v]) => ({ dia: d, ...v })), porTurno: Object.entries(porTurno).map(([k, v]) => ({ turno: k, ...v })),
        detalle: detalle.sort((a, b) => b.dia.localeCompare(a.dia)) });
    }
    return { desde, hasta, config: cfg, personas: out };
  }
  const hm = d => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

  // Lectura de la IA: patrones y qué hacer. Datos agregados + días concretos (sin datos personales más allá del nombre)
  async function lecturaIA(tenant, a, anterior) {
    const cfg = a.config;
    const datos = { periodo: a.desde + ' a ' + a.hasta, criterios: { cortesia_entrada_min: cfg.toleranciaEntrada, cortesia_salida_min: cfg.toleranciaSalida, salida_tardia_min: cfg.salidaTardia, pausa_max_min: cfg.pausaMax },
      personas: a.personas.map(p => ({ nombre: p.nombre, ...p.totales, puntualidad_pct: p.puntualidad, media_min_tarde: p.mediaTarde, retrasos_por_dia_semana: p.porDia.filter(x => x.tarde), retrasos_por_turno: p.porTurno,
        dias: p.detalle.slice(0, 25).map(x => x.dia + ': ' + x.txt),
        periodo_anterior: anterior ? (anterior.personas.find(q => q.id === p.id) || {}).totales || null : null })) };
    const sistema = 'Eres el responsable de personal de un taller mecánico pequeño. Analizas el registro de jornada para el gerente. Escribes en español, de tú, claro y respetuoso con los trabajadores, sin dramatizar. ' +
      'Sin saludos. Usa estos apartados con viñetas «•»: «Cómo va cada uno» (una línea por persona con su puntualidad y lo más llamativo), «Patrones» (días de la semana, turno de 7:00 frente a 8:00, olvidos que se repiten, comparación con el periodo anterior), «Qué haría» (2 o 3 acciones concretas y proporcionadas). ' +
      'Máximo 18 líneas. Solo con los datos que te dan; no inventes causas. Si todo está bien, dilo en pocas líneas.' + (cfg.ia.notas ? ' Indicaciones del gerente: ' + String(cfg.ia.notas).slice(0, 500) : '');
    return llamarIA(tenant, 'puntualidad', cfg.ia.modelo, sistema, 'Analiza la puntualidad y el fichaje de jornada.\n\nDATOS:\n' + JSON.stringify(datos), 900);
  }

  async function guardarLectura(tenant, a, texto, coste, autorId, automatico) {
    return one(`INSERT INTO puntualidad_lecturas(tenant_id,desde,hasta,texto,coste,autor_id,automatico) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, created_at`, [tenant.id, a.desde, a.hasta, texto, coste || 0, autorId, !!automatico]);
  }

  function registrar(app, { verTodos }) {
    const config = { preHandler: requiere('jornada.config') };
    const periodo = qs => {
      const hoy = diaLocal(new Date());
      const desde = /^\d{4}-\d\d-\d\d$/.test(qs.desde || '') ? qs.desde : hoy.slice(0, 8) + '01';
      const hasta = /^\d{4}-\d\d-\d\d$/.test(qs.hasta || '') ? qs.hasta : hoy;
      return desde <= hasta ? { desde, hasta } : { desde: hasta, hasta: desde };
    };
    app.get('/api/jornada/puntualidad', verTodos, async req => {
      const { desde, hasta } = periodo(req.query || {});
      const a = await analizar(req.tenant, desde, hasta);
      const lect = await all('SELECT l.id, l.desde::text, l.hasta::text, l.texto, l.created_at, l.automatico, u.nombre AS autor FROM puntualidad_lecturas l LEFT JOIN users u ON u.id=l.autor_id WHERE l.tenant_id=$1 ORDER BY l.created_at DESC LIMIT 5', [req.tenant.id]);
      return { ok: true, ...a, lecturas: lect.map(l => Object.assign(l, { id: Number(l.id) })), puedeConfig: tiene(req.user.permisos, 'jornada.config') };
    });
    app.post('/api/jornada/puntualidad/ia', verTodos, async (req, reply) => {
      const { desde, hasta } = periodo(req.body || {});
      const a = await analizar(req.tenant, desde, hasta);
      if (!a.personas.length) return reply.code(400).send({ ok: false, error: 'No hay nadie con turno en ese periodo' });
      const dias = Math.round((Date.parse(a.hasta) - Date.parse(a.desde)) / 864e5) + 1;
      const ant = await analizar(req.tenant, sumaDias(a.desde, -dias), sumaDias(a.desde, -1)).catch(() => null);
      const r = await lecturaIA(req.tenant, a, ant);
      if (!r.ok) return reply.code(502).send({ ok: false, error: r.error });
      const g = await guardarLectura(req.tenant, a, r.texto, r.coste, req.user.id, false);
      await auditar(req.tenant.id, req.user.id, 'puntualidad_ia', { desde: a.desde, hasta: a.hasta });
      return { ok: true, texto: r.texto, id: Number(g.id), coste: r.coste };
    });
    app.get('/api/jornada/puntualidad/config', config, async req => {
      const ts = await trabajadores(req.tenant.id, true);
      return { ok: true, config: configPunt(req.tenant), trabajadores: ts.map(u => ({ id: u.id, nombre: u.nombre })) };
    });
    app.post('/api/jornada/puntualidad/config', config, async (req, reply) => {
      const b = req.body || {}, act = configPunt(req.tenant);
      const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n))) : def; };
      const nueva = {
        toleranciaEntrada: num(b.toleranciaEntrada, 0, 60, act.toleranciaEntrada), toleranciaSalida: num(b.toleranciaSalida, 0, 60, act.toleranciaSalida),
        salidaTardia: num(b.salidaTardia, 5, 240, act.salidaTardia), pausaMax: num(b.pausaMax, 0, 240, act.pausaMax),
        avisoSinFichar: b.avisoSinFichar == null ? act.avisoSinFichar : !!b.avisoSinFichar, sinFicharMin: num(b.sinFicharMin, 5, 120, act.sinFicharMin),
        umbralTarde: num(b.umbralTarde, 1, 31, act.umbralTarde), usuarios: Array.isArray(b.usuarios) ? b.usuarios.map(Number).filter(Boolean) : act.usuarios,
        ia: { activo: (b.ia || {}).activo == null ? act.ia.activo : !!b.ia.activo, modelo: ['haiku', 'sonnet'].includes((b.ia || {}).modelo) ? b.ia.modelo : act.ia.modelo,
          informe: ['no', 'semanal', 'mensual'].includes((b.ia || {}).informe) ? b.ia.informe : act.ia.informe, notas: (b.ia || {}).notas == null ? act.ia.notas : String(b.ia.notas).slice(0, 500) }
      };
      await q(`UPDATE tenants SET config = jsonb_set(config, '{jornada,puntualidad}', $1::jsonb, true) WHERE id=$2 AND config ? 'jornada'`, [JSON.stringify(nueva), req.tenant.id]);
      await q(`UPDATE tenants SET config = jsonb_set(config, '{jornada}', jsonb_build_object('puntualidad', $1::jsonb)) WHERE id=$2 AND NOT (config ? 'jornada')`, [JSON.stringify(nueva), req.tenant.id]);
      (await import('../../tenants.js')).limpiarCacheTenants();
      await auditar(req.tenant.id, req.user.id, 'puntualidad_config', nueva);
      return { ok: true, config: nueva };
    });
  }

  // Cada minuto: aviso de «no ha fichado» e informe automático de la IA (lunes 8:40 o día 1 a las 8:40)
  const avisados = new Set();
  async function tarea(ahora = new Date()) {
    const tenants = await all("SELECT * FROM tenants WHERE activo AND (config->'jornada'->>'activo')::boolean IS TRUE");
    const hoy = diaLocal(ahora);
    for (const t of tenants) {
      const cfg = configPunt(t);
      if (cfg.avisoSinFichar) {
        const { lista, cal } = await personas(t, cfg);
        const fest = await festivos(t.id);
        for (const u of lista) {
          const tu = turnoDelDia(cal[u.id], hoy, fest);
          if (!tu || tu.libre || !tu.entrada) continue;
          const limite = minDe(hoy, tu.entrada) + cfg.sinFicharMin * 60000;
          if (ahora.getTime() < limite || ahora.getTime() > limite + 90 * 60000) continue;
          const clave = t.id + '|' + u.id + '|' + hoy;
          if (avisados.has(clave)) continue;
          avisados.add(clave);
          const hay = await one('SELECT 1 FROM jornada_marcajes WHERE tenant_id=$1 AND user_id=$2 AND ts >= $3 LIMIT 1', [t.id, u.id, horaLocal(hoy, 0)]);
          if (hay) continue;
          const ausente = await one('SELECT 1 FROM indicadores_ausencias WHERE tenant_id=$1 AND user_id=$2 AND desde <= $3 AND hasta >= $3 AND (hora_desde IS NULL OR hora_desde <= $4::time)', [t.id, u.id, hoy, tu.entrada]).catch(() => null); // por horas: solo si empieza al entrar
          if (ausente) continue;
          const ref = 'punt:sinfichar:' + u.id + ':' + hoy;
          if (await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, ref])) continue;
          const titulo = '🕘 ' + u.nombre + ' no ha fichado la entrada';
          const detalle = 'Hoy entraba a las ' + tu.entrada + ' y a las ' + hm(ahora) + ' no hay ningún fichaje. Si ha venido, que fiche (o corrígelo en Jornada → Corregir); si no viene, apúntalo como ausencia en Indicadores.';
          const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,'Puntualidad',$4,'[]','pendiente') RETURNING id`, [t.id, titulo, detalle, ref]);
          notificar(t, { permiso: 'jornada.ver_todos' }, { titulo, cuerpo: detalle.slice(0, 140), url: '/#/avisos', tag: 'aviso-' + av.id }).catch(() => {});
        }
      }
      // Informe automático de la IA
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(ahora).map(x => [x.type, x.value]));
      const min = (Number(p.hour) % 24) * 60 + Number(p.minute);
      const toca = cfg.ia.activo && ((cfg.ia.informe === 'semanal' && p.weekday === 'Mon') || (cfg.ia.informe === 'mensual' && hoy.slice(8) === '01'));
      if (!toca || min < 8 * 60 + 40 || min > 12 * 60) continue;
      const ref = 'punt:informe:' + hoy;
      if (await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, ref])) continue;
      // se marca antes de llamar a la IA para no repetir si falla
      await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'informes','info',$2,$3,'Puntualidad',$4,'[]','info')`,
        [t.id, '🕘 Puntualidad: preparando el informe…', 'La IA está analizando los fichajes.', ref]);
      const hasta = sumaDias(hoy, -1);
      const desde = cfg.ia.informe === 'semanal' ? sumaDias(hoy, -7) : sumaDias(hoy, -1).slice(0, 8) + '01';
      const a = await analizar(t, desde, hasta);
      if (!a.personas.length) { await q('DELETE FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, ref]); continue; }
      const dias = Math.round((Date.parse(a.hasta) - Date.parse(a.desde)) / 864e5) + 1;
      const ant = await analizar(t, sumaDias(a.desde, -dias), sumaDias(a.desde, -1)).catch(() => null);
      const r = await lecturaIA(t, a, ant);
      const resumen = a.personas.map(x => '• ' + x.nombre + ': ' + (x.puntualidad == null ? 'sin fichajes' : x.puntualidad + ' % a tiempo') + ' · ' + x.totales.tarde + ' tarde · ' + x.totales.sinFichar + ' sin fichar · ' + x.totales.sinSalida + ' sin salida').join('\n');
      const texto = r.ok ? r.texto : resumen + '\n\n(No se pudo pedir la lectura a la IA: ' + r.error + ')';
      if (r.ok) await guardarLectura(t, a, r.texto, r.coste, null, true);
      await q(`UPDATE avisos SET titulo=$1, detalle=$2, updated_at=now() WHERE tenant_id=$3 AND ref=$4`,
        ['🕘 Puntualidad ' + (cfg.ia.informe === 'semanal' ? 'de la semana' : 'del mes') + ' (' + a.desde.split('-').reverse().join('/') + ' – ' + a.hasta.split('-').reverse().join('/') + ')', texto, t.id, ref]);
    }
    if (avisados.size > 5000) avisados.clear();
  }

  return { analizar, registrar, tarea };
}
