// Cambiar la situación de la OT en GemiCar desde la App Reyman (19/11/2026).
// La app NO escribe en GemiCar: apunta la petición en gemicar_situaciones y OFICINA2 (situacion_app.ps1) la recoge
// cada minuto, la aplica con su usuario SQL (solo puede tocar OT.idSituacionesOt y FechaModificacion) y devuelve el resultado.
// En Reyman, asignar el mecánico es poner la OT en la situación de ese mecánico. Solo oficina y administración
// (permiso taller.situacion) y solo las situaciones de Ajustes → «Cambiar la situación desde la app».
import { one, q, all } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { dataset, datasetGemicar, avisarCambiosSituacion } from './routes.js';
import { esApp, cambiarSituacionApp } from './ots-app.js';
import { informesPorSituacion } from './informe.js';
import { faseOT } from './fases.js';

export const RESULTADOS = ['hecho', 'ya_estaba', 'bloqueada', 'cambiada', 'cerrada', 'situacion_no_existe', 'no_existe', 'error'];
const VIVAS = ['pendiente', 'bloqueada'];
const MIN_AVISO_BLOQUEO = 15;
const TEXTO = {
  pendiente: '⏳ Pendiente de aplicar en GemiCar', bloqueada: '🔒 Esperando: la OT está abierta en GemiCar', hecho: '✅ Aplicado en GemiCar', ya_estaba: '✅ Ya estaba en esa situación',
  cambiada: '⚠️ No se aplicó: alguien cambió la situación en GemiCar antes', cerrada: '⚠️ No se aplicó: la OT ya está cerrada en GemiCar',
  situacion_no_existe: '⚠️ No se aplicó: esa situación no existe en GemiCar', no_existe: '⚠️ No se aplicó: la OT no existe en GemiCar', error: '⚠️ No se aplicó: error en OFICINA2', anulada: '✖ Anulada (se pidió otra)'
};
export const textoEstado = e => TEXTO[e] || e;

const cfgTaller = tenant => (tenant.config || {}).taller || {};
const nomSit = (tenant, id) => ((cfgTaller(tenant).situaciones || {})[String(id)] || ['Situación ' + id])[0];
export const situacionesApp = tenant => (Array.isArray(cfgTaller(tenant).situacionesApp) ? cfgTaller(tenant).situacionesApp : []).map(String);
export function situacionTerminado(tenant) {
  const t = String(cfgTaller(tenant).situacionTerminado || '');
  return t && situacionesApp(tenant).includes(t) ? t : '';
}
const lista = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);

// Situaciones que se pueden poner desde la app, con el mecánico de cada una (usuario con esa situación que no es de oficina)
export async function opciones(tenant) {
  const ids = situacionesApp(tenant);
  if (!ids.length) return [];
  const sit = cfgTaller(tenant).situaciones || {};
  const mec = {};
  for (const u of await all("SELECT u.nombre, u.config, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND u.config ? 'situaciones' ORDER BY u.nombre", [tenant.id])) {
    if (tiene(u.permisos, 'taller.ver_clientes') || (u.config || {}).prueba) continue;
    for (const s of lista(u.config.situaciones)) (mec[s] = mec[s] || []).push(u.nombre);
  }
  const term = situacionTerminado(tenant);
  return ids.map(id => ({ id, nombre: (sit[id] || ['Situación ' + id])[0], color: (sit[id] || [])[1] || '#999999', mecanico: (mec[id] || []).join(', ') || null, terminado: id === term }));
}

async function otAbierta(tenantId, idOT) {
  const d = await dataset(tenantId, 'ots_abiertas');
  return ((d && d.filas) || []).find(o => String(o.idOT) === String(idOT) && (o.Estado === '0' || o.Estado === 0)) || null;
}

// Pedir el cambio (ficha, recepción o aviso de terminado). Devuelve { ok, error?, id? }
export async function pedirCambio(tenant, user, idOT, hasta, origen) {
  if (!tiene(user.permisos, 'taller.situacion')) return { ok: false, code: 403, error: 'Solo oficina y administración cambian la situación' };
  hasta = String(hasta || '').trim();
  // OT creada en la app: se cambia al momento, sin pasar por GemiCar
  if (esApp(idOT)) return cambiarSituacionApp(tenant, user, idOT, hasta);
  if (await (await import('./routes.js')).gemicarApagado(tenant.id)) return { ok: false, code: 409, error: 'GemiCar está apagado: esta OT ya no está abierta' };
  if (!situacionesApp(tenant).includes(hasta)) return { ok: false, code: 400, error: 'Esa situación no se puede poner desde la app (Ajustes → Cambiar la situación desde la app)' };
  const o = await otAbierta(tenant.id, idOT);
  if (!o) return { ok: false, code: 404, error: 'Ese coche ya no está abierto en GemiCar' };
  const desde = o.idSituacion == null || o.idSituacion === '' ? null : String(o.idSituacion);
  const viva = await one(`SELECT id, hasta FROM gemicar_situaciones WHERE tenant_id=$1 AND ot_ref=$2 AND estado = ANY($3)`, [tenant.id, String(o.idOT), VIVAS]);
  if (desde === hasta && !viva) return { ok: false, code: 409, error: 'La OT ya está en ' + nomSit(tenant, hasta) };
  if (viva && viva.hasta === hasta) return { ok: true, id: Number(viva.id), ya: true };
  if (viva) {
    await q(`UPDATE gemicar_situaciones SET estado='anulada', resultado_en=now(), detalle='Se pidió otra situación' WHERE id=$1`, [viva.id]);
    await auditar(tenant.id, user.id, 'ot_situacion_resultado', { id: Number(viva.id), ot: o.NumOT, resultado: 'anulada' });
    // si se vuelve a la que ya tiene, basta con anular la anterior
    if (desde === hasta) return { ok: true, anulada: true };
  }
  const r = await one(`INSERT INTO gemicar_situaciones(tenant_id, ot_ref, ot_num, matricula, desde, hasta, quien, origen) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [tenant.id, String(o.idOT), String(o.NumOT || ''), String(o.Matricula || '').toUpperCase(), desde, hasta, user.id, origen]);
  await auditar(tenant.id, user.id, 'ot_situacion_pedir', { id: Number(r.id), ot: o.NumOT, mat: o.Matricula, desde, hasta, nombre: nomSit(tenant, hasta), origen });
  return { ok: true, id: Number(r.id) };
}

// Estado de las peticiones de cada OT, para la lista del taller: la viva o la última terminada en los últimos 2 días
export async function estadoPorOT(tenantId) {
  const out = {};
  for (const r of await all(`SELECT DISTINCT ON (ot_ref) ot_ref, id, hasta, estado, creado_en, resultado_en, detalle FROM gemicar_situaciones
    WHERE tenant_id=$1 AND (estado = ANY($2) OR (estado <> 'anulada' AND creado_en > now() - interval '2 days')) ORDER BY ot_ref, creado_en DESC`, [tenantId, VIVAS]))
    out[r.ot_ref] = { id: Number(r.id), hasta: r.hasta, estado: r.estado, texto: textoEstado(r.estado), creado: r.creado_en, resultado: r.resultado_en, detalle: r.detalle };
  return out;
}

async function avisar(tenant, p, titulo, detalle) {
  const ref = 'sit:' + p.id;
  const av = await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado) VALUES ($1,'sistema','normal',$2,$3,$4,'','Taller',$5,'[]','pendiente') RETURNING id`,
    [tenant.id, titulo, detalle, p.matricula || '', ref]).catch(() => null);
  if (p.quien) notificar(tenant, { userIds: [p.quien] }, { titulo, cuerpo: detalle.slice(0, 140), url: '/#/taller/ot/' + encodeURIComponent(p.ot_ref), tag: 'sit-' + p.id }).catch(() => {});
  return av;
}

// Aplicado en GemiCar: la app lo ve al momento (sin esperar a la siguiente lista de OT abiertas), queda en el historial con
// quién lo pidió y se avisan los mecánicos y los informes igual que si se cambiara en GemiCar
async function aplicarEnApp(tenant, p, nueva) {
  const d = await datasetGemicar(tenant.id, 'ots_abiertas');
  if (!d) return;
  const antes = d.filas || [];
  let cambia = false;
  const ahora = antes.map(o => { if (String(o.idOT) !== p.ot_ref || String(o.idSituacion) === String(nueva)) return o; cambia = true; return { ...o, idSituacion: String(nueva) }; });
  if (!cambia) return;
  await q(`UPDATE datasets SET filas=$3 WHERE tenant_id=$1 AND clave=$2`, [tenant.id, 'ots_abiertas', JSON.stringify(ahora)]);
  (await import('./routes.js')).olvidarDataset(tenant.id, 'ots_abiertas');
  const o = ahora.find(x => String(x.idOT) === p.ot_ref);
  const prev = antes.find(x => String(x.idOT) === p.ot_ref);
  await q('INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva, user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [tenant.id, p.ot_ref, o.NumOT || '', o.Matricula || '', prev.idSituacion == null ? null : String(prev.idSituacion), String(nueva), p.quien]);
  await avisarCambiosSituacion(tenant, antes, ahora).catch(() => {});
  informesPorSituacion(tenant, antes, ahora).catch(() => {});
}

export function registrarSituacion(app) {
  // Ficha de la OT: situación actual, lo que se puede poner y la petición en curso
  app.get('/api/taller/:ot/situacion', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const ult = await all(`SELECT g.id, g.desde, g.hasta, g.estado, g.origen, g.creado_en, g.resultado_en, g.intentos, g.detalle, g.bd, u.nombre AS quien
      FROM gemicar_situaciones g LEFT JOIN users u ON u.id=g.quien WHERE g.tenant_id=$1 AND g.ot_ref=$2 ORDER BY g.creado_en DESC LIMIT 5`, [req.tenant.id, String(o.idOT)]);
    const fila = r => ({ id: Number(r.id), desde: r.desde, hasta: r.hasta, nombre: nomSit(req.tenant, r.hasta), estado: r.estado, texto: textoEstado(r.estado), origen: r.origen, creado: r.creado_en, resultado: r.resultado_en, intentos: r.intentos, detalle: r.detalle, bd: r.bd, quien: r.quien || '' });
    // OT de la app: todas las situaciones, aplicadas al momento
    const app0 = esApp(o.idOT);
    const todas = () => Object.entries(cfgTaller(req.tenant).situaciones || {}).map(([id, v]) => ({ id: String(id), nombre: v[0], color: v[1] || '#999999', mecanico: null, terminado: false }))
      .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }));
    return {
      ok: true, app: app0, puede: tiene(p, 'taller.situacion') && (app0 || situacionesApp(req.tenant).length > 0),
      actual: { id: String(o.idSituacion || ''), nombre: nomSit(req.tenant, o.idSituacion) },
      fase: await faseOT(req.tenant, o.idOT, o.idSituacion).catch(() => null),
      opciones: tiene(p, 'taller.situacion') ? (app0 ? todas() : await opciones(req.tenant)) : [],
      pendiente: (ult.find(r => VIVAS.includes(r.estado)) && fila(ult.find(r => VIVAS.includes(r.estado)))) || null,
      historial: ult.map(fila),
      // situaciones nuevas (01/12/2026): el mecánico es un dato de la OT, no una situación
      ...(app0 && (((req.tenant.config || {}).taller || {}).situacionesNuevas) ? { nuevas: true, mecId: o.Mecanico ? Number(o.Mecanico) : null, mecanicos: await (await import('./situaciones-nuevas.js')).mecanicosTaller(req.tenant.id) } : {})
    };
  });

  app.post('/api/taller/:ot/situacion', { preHandler: requiere('taller.situacion') }, async (req, reply) => {
    const b = req.body || {};
    const origen = ['recepcion', 'ficha'].includes(b.origen) ? b.origen : 'ficha';
    const r = await pedirCambio(req.tenant, req.user, req.params.ot, b.hasta, origen);
    if (!r.ok) return reply.code(r.code || 400).send({ ok: false, error: r.error });
    return { ok: true, id: r.id || null, anulada: !!r.anulada, msg: r.anulada ? 'Petición anulada: la OT ya estaba en esa situación' : 'Pedido. Se aplicará en GemiCar en un minuto' };
  });

  // Anular una petición que aún no se ha aplicado
  app.post('/api/taller/situacion/:id/anular', { preHandler: requiere('taller.situacion') }, async (req, reply) => {
    const r = await one(`UPDATE gemicar_situaciones SET estado='anulada', resultado_en=now(), detalle='Anulada por ' || $3 WHERE id=$1 AND tenant_id=$2 AND estado = ANY($4) RETURNING id, ot_num`,
      [req.params.id, req.tenant.id, req.user.nombre, VIVAS]);
    if (!r) return reply.code(409).send({ ok: false, error: 'Ya no está pendiente' });
    await auditar(req.tenant.id, req.user.id, 'ot_situacion_resultado', { id: Number(r.id), ot: r.ot_num, resultado: 'anulada' });
    return { ok: true };
  });

  // Prueba (administración, Ajustes): petición para una OT de la empresa de prueba GemiCar2, que no está en la app.
  // Sirve para probar todo el camino app → OFICINA2 → GemiCar2 antes de activar en GemiCar1. Su resultado no toca la app.
  app.post('/api/taller/situacion/prueba', { preHandler: requiere('admin.taller') }, async (req, reply) => {
    const b = req.body || {};
    const ot = String(b.idOT || '').trim(), hasta = String(b.hasta || '').trim(), desde = String(b.desde || '').trim();
    if (!/^\d{1,9}$/.test(ot) || !/^\d{1,4}$/.test(hasta) || (desde && !/^\d{1,4}$/.test(desde))) return reply.code(400).send({ ok: false, error: 'Pon el idOT y las situaciones en números' });
    await q(`UPDATE gemicar_situaciones SET estado='anulada', resultado_en=now(), detalle='Se pidió otra prueba' WHERE tenant_id=$1 AND ot_ref=$2 AND estado = ANY($3)`, [req.tenant.id, ot, VIVAS]);
    const r = await one(`INSERT INTO gemicar_situaciones(tenant_id, ot_ref, ot_num, desde, hasta, quien, origen, prueba) VALUES ($1,$2,$3,$4,$5,$6,'ficha',true) RETURNING id`,
      [req.tenant.id, ot, 'PRUEBA ' + ot, desde || null, hasta, req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'ot_situacion_pedir', { id: Number(r.id), ot: 'PRUEBA ' + ot, desde: desde || null, hasta, prueba: true });
    return { ok: true, id: Number(r.id) };
  });
  app.get('/api/taller/situacion/pruebas', { preHandler: requiere('admin.taller') }, async req => {
    const filas = await all(`SELECT id, ot_ref, desde, hasta, estado, creado_en, resultado_en, intentos, situacion_gemicar, bd, detalle FROM gemicar_situaciones
      WHERE tenant_id=$1 AND prueba ORDER BY creado_en DESC LIMIT 5`, [req.tenant.id]);
    return { ok: true, pruebas: filas.map(r => ({ ...r, id: Number(r.id), texto: textoEstado(r.estado) })) };
  });

  // ---------- OFICINA2 (situacion_app.ps1), con su propia clave x-api-key ----------
  app.get('/api/ingest/gemicar/situaciones/pendientes', { preHandler: requiereApiKey }, async req => {
    const filas = await all(`SELECT id, ot_ref, desde, hasta FROM gemicar_situaciones WHERE tenant_id=$1 AND estado = ANY($2) ORDER BY creado_en`, [req.tenant.id, VIVAS]);
    return { ok: true, pendientes: filas.map(r => ({ id: Number(r.id), idOT: r.ot_ref, desde: r.desde, hasta: r.hasta })) };
  });

  app.post('/api/ingest/gemicar/situaciones/:id/resultado', { preHandler: requiereApiKey }, async (req, reply) => {
    const b = req.body || {};
    const res = String(b.resultado || '').trim();
    if (!RESULTADOS.includes(res)) return reply.code(400).send({ ok: false, error: 'Resultado no válido' });
    const p = await one('SELECT * FROM gemicar_situaciones WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!p) return reply.code(404).send({ ok: false, error: 'No existe' });
    const actual = b.situacion_actual == null || b.situacion_actual === '' ? null : String(b.situacion_actual).trim().slice(0, 10);
    const detalle = String(b.detalle || '').slice(0, 1000), bd = String(b.bd || '').slice(0, 40);
    const viva = VIVAS.includes(p.estado);
    // ya resuelta o anulada: solo cuenta si OFICINA2 la aplicó de verdad (la había recogido antes de anularse)
    if (!viva && res !== 'hecho') return { ok: true, ignorada: true };
    if (res === 'bloqueada') {
      const r = await one(`UPDATE gemicar_situaciones SET estado='bloqueada', intentos=intentos+1, ultimo_intento=now(), situacion_gemicar=$2, detalle=$3, bd=$4 WHERE id=$1 RETURNING *`, [p.id, actual, detalle, bd]);
      if (!r.prueba && !r.avisado_en && Date.now() - new Date(r.creado_en).getTime() >= MIN_AVISO_BLOQUEO * 60e3) {
        await q('UPDATE gemicar_situaciones SET avisado_en=now() WHERE id=$1', [p.id]);
        await avisar(req.tenant, r, '🔒 OT abierta en GemiCar · ' + (r.matricula || 'OT ' + r.ot_num),
          'La OT ' + r.ot_num + (r.matricula ? ' (' + r.matricula + ')' : '') + ' está abierta en una pantalla de GemiCar y no se puede pasar a ' + nomSit(req.tenant, r.hasta) + '.\nCiérrala en GemiCar para que se aplique.');
      }
      return { ok: true, estado: 'bloqueada' };
    }
    await q(`UPDATE gemicar_situaciones SET estado=$2, intentos=intentos+1, ultimo_intento=now(), resultado_en=now(), situacion_gemicar=$3, detalle=$4, bd=$5 WHERE id=$1`,
      [p.id, res, actual, (!viva ? 'Aplicada aunque estaba anulada. ' : '') + detalle, bd]);
    await auditar(req.tenant.id, p.quien, 'ot_situacion_resultado', { id: Number(p.id), ot: p.ot_num, mat: p.matricula, hasta: p.hasta, resultado: res, situacion_gemicar: actual, bd, detalle: detalle.slice(0, 200) });
    if (p.prueba) return { ok: true, estado: res }; // prueba con GemiCar2: no toca la app ni avisa
    if (res === 'hecho' || res === 'ya_estaba') {
      await aplicarEnApp(req.tenant, p, p.hasta);
      // otra petición viva de la misma OT (llegó mientras se aplicaba esta): parte ya de la situación nueva
      await q(`UPDATE gemicar_situaciones SET desde=$3 WHERE tenant_id=$1 AND ot_ref=$2 AND estado = ANY($4) AND id <> $5`, [req.tenant.id, p.ot_ref, p.hasta, VIVAS, p.id]);
    } else {
      await avisar(req.tenant, p, '⚠️ No se cambió la situación · ' + (p.matricula || 'OT ' + p.ot_num),
        'OT ' + p.ot_num + (p.matricula ? ' (' + p.matricula + ')' : '') + ': no se pudo pasar a ' + nomSit(req.tenant, p.hasta) + '.\n' + textoEstado(res).replace(/^⚠️ /, '') +
        (actual ? '\nEn GemiCar está en ' + nomSit(req.tenant, actual) + '.' : '') + (detalle ? '\n' + detalle : ''));
    }
    return { ok: true, estado: res };
  });
}
