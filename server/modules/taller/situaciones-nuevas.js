// Situaciones nuevas sin GemiCar (01/12/2026, docs/DISENO_FLUJO_COCHE.md punto 5.2; decidido por José).
// La situación solo dice en qué paso está el coche (8 situaciones); el mecánico, la sustitución, la reconfirmación, el
// «listo para revisar», el informe para la flota, la garantía y la factura a fin de mes son datos (migración 109).
// Administración pasa las OT abiertas con un botón (Ajustes → Taller): vista previa sin cambios y, al confirmar, en una
// transacción. No manda avisos: el historial apunta el cambio como si ya estuviera en esa fase (no salta «entra en fase»).
import { one, all, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { limpiarCacheTenants } from '../../tenants.js';

const BASE_ID = 900000000;
// Las 8 nuevas. Se quedan los id que ya tenían en Reyman (así los avisos, el historial y los colores siguen igual)
export const NUEVAS = [
  { k: '01', id: '2', nombre: '01 PENDIENTE DE CITA', fase: 'Solicitud' },
  { k: '03', id: '4', nombre: '03 CITA CONFIRMADA', fase: 'Cita confirmada' },
  { k: '04', id: '6', nombre: '04 PRESUPUESTO', fase: 'Presupuesto' },
  { k: '14', id: '20', nombre: '14 PRESUPUESTO ENVIADO', fase: 'Esperando al cliente' },
  { k: '05', id: '7', nombre: '05 EN REPARACIÓN', fase: 'Reparación' },
  { k: '07', id: '13', nombre: '07 ESPERA RECAMBIO', fase: 'Esperando pieza' },
  { k: '08', id: '14', nombre: '08 CALIDAD, PRUEBA Y LAVADO', fase: 'Calidad, prueba y lavado' },
  { k: '09', id: '15', nombre: '09 TERMINADO', fase: 'Terminado' }
];
const ID = Object.fromEntries(NUEVAS.map(n => [n.k, n.id]));

export const yaNuevas = tenant => !!(((tenant && tenant.config) || {}).taller || {}).situacionesNuevas;
const codigo = nombre => ((String(nombre || '').trim().match(/^(\d{2,3})(?!\d)/) || [])[1] || '');

// Qué hacer con cada situación vieja: { a: id nueva | null (se cierra), cierre?, confirma?, sustitucion?, reconfirmada?, revisar?, informe?, finDeMes?, mecanico?, interna?, oculta?, posventa? }
function plan(tenant) {
  const S = (((tenant.config || {}).taller || {}).situaciones) || {};
  const p = {};
  for (const [id, v] of Object.entries(S)) {
    const c = codigo((v || [])[0]);
    let x = null;
    if (c === '01') x = { a: ID['01'], confirma: 'cliente' };
    else if (c === '02') x = { a: ID['01'], confirma: 'oficina' };
    else if (c === '03') x = { a: ID['03'], sustitucion: id === '5', reconfirmada: id === '25' };
    else if (c === '04' || c === '06') x = { a: ID['04'] };
    else if (c === '041') x = { a: ID['04'], revisar: true };
    else if (c === '081') x = { a: ID['04'], informe: true };
    else if (c === '14' || c === '061') x = { a: ID['14'] };
    else if (c === '141') x = { a: null, cierre: 'no_aceptado' };
    else if (c === '05') x = { a: ID['05'] };
    else if (/^05[1-9]$/.test(c)) x = { a: ID['05'], mecanico: true };
    else if (c === '07') x = { a: ID['07'] };
    else if (c === '08') x = { a: ID['08'] };
    else if (['09', '10', '12'].includes(c)) x = { a: ID['09'] };
    else if (c === '11') x = { a: ID['09'], finDeMes: true };
    else if (c === '13') x = { a: null, cierre: 'entregado', posventa: true };
    else if (c === '16') x = { a: null, cierre: 'entregado' };
    else if (c === '00') x = { a: ID['05'], interna: true, oculta: true };
    else if (c === '15') x = { a: ID['05'], interna: true };
    if (x) p[id] = Object.assign({ nombre: v[0] }, x);
  }
  return p;
}

// Mecánico de cada situación de mecánico (051 Bryhan…): el usuario activo que la tiene en sus situaciones
async function mecanicosDeSituacion(tenantId) {
  const m = {};
  for (const u of await all("SELECT id, nombre, config FROM users WHERE tenant_id=$1 AND activo AND config ? 'situaciones' ORDER BY id", [tenantId]))
    for (const s of (Array.isArray(u.config.situaciones) ? u.config.situaciones : String(u.config.situaciones || '').split(',')).map(x => String(x).trim()))
      if (s && !m[s]) m[s] = { id: u.id, nombre: u.nombre };
  return m;
}

export async function vistaPrevia(tenant) {
  const t = tenant.id, p = plan(tenant), mec = await mecanicosDeSituacion(t);
  const ots = await all("SELECT id, serie, numero, situacion FROM ots WHERE tenant_id=$1 AND origen='app' AND estado='abierta'", [t]);
  const porSit = {};
  for (const o of ots) { const k = String(o.situacion || ''); (porSit[k] = porSit[k] || []).push(o); }
  const S = (((tenant.config || {}).taller || {}).situaciones) || {};
  const filas = Object.entries(porSit).map(([sit, l]) => {
    const x = p[sit], destino = x ? (x.a ? (NUEVAS.find(n => n.id === x.a) || {}).nombre : 'Se cierra (' + ({ entregado: 'entregada', no_aceptado: 'presupuesto no aceptado' })[x.cierre] + ')') : 'Se queda igual (situación sin equivalencia)';
    const extra = !x ? [] : [x.confirma && 'confirma ' + x.confirma, x.sustitucion && 'con coche de sustitución', x.reconfirmada && 'reconfirmada', x.revisar && 'listo para revisar',
      x.informe && 'informe para la flota', x.finDeMes && 'cliente a fin de mes', x.mecanico && (mec[sit] ? 'mecánico ' + mec[sit].nombre : 'sin mecánico (nadie tiene esa situación)'),
      x.interna && 'OT interna', x.posventa && 'aviso de incidencia de posventa'].filter(Boolean);
    return { situacion: (S[sit] || ['Situación ' + sit])[0], ots: l.length, destino, extra };
  }).sort((a, b) => a.situacion.localeCompare(b.situacion));
  return { ok: true, hecho: yaNuevas(tenant), total: ots.length, filas, nuevas: NUEVAS.map(n => n.nombre) };
}

export async function pasar(tenant, user) {
  if (yaNuevas(tenant)) return { ok: false, code: 409, error: 'El taller ya trabaja con las situaciones nuevas' };
  const t = tenant.id, p = plan(tenant), mec = await mecanicosDeSituacion(t);
  const cfg = tenant.config || {}, tl = cfg.taller || {}, S = tl.situaciones || {};
  const res = { ots: 0, cerradas: 0, mecanicos: 0, posventa: 0 };
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const ots = (await c.query("SELECT o.*, (SELECT max(created_at) FROM ot_situaciones_log l WHERE l.tenant_id=o.tenant_id AND l.ot_id=($2 + o.id)::text) AS desde FROM ots o WHERE o.tenant_id=$1 AND o.origen='app' AND o.estado='abierta' FOR UPDATE", [t, BASE_ID])).rows;
    for (const o of ots) {
      const x = p[String(o.situacion || '')]; if (!x) continue;
      const ref = String(BASE_ID + o.id), num = (o.serie && o.serie !== 'APP' ? '1-' + o.serie + '-' : 'APP-') + o.numero;
      const marcas = Object.assign({}, o.marcas || {});
      if (x.revisar) marcas.revisar = new Date().toISOString();
      if (x.informe) marcas.informe_flota = true;
      if (x.oculta) marcas.oculta = true;
      const m = x.mecanico ? mec[String(o.situacion)] : null;
      if (m) res.mecanicos++;
      if (x.a) {
        await c.query(`UPDATE ots SET situacion=$2, marcas=$3, mecanico_id=COALESCE($4, mecanico_id), tipo=CASE WHEN $5 THEN 'interna' ELSE tipo END, modificado_en=now() WHERE id=$1`,
          [o.id, x.a, JSON.stringify(marcas), m ? m.id : null, !!x.interna]);
        // en el historial, como si ya estuviera en la situación nueva desde antes (mismo momento): no salta ningún aviso
        if (String(x.a) !== String(o.situacion)) await c.query(`INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva, created_at, user_id)
          VALUES ($1,$2,$3,'',$4,$4,COALESCE($5::timestamptz + interval '1 millisecond', now()),$6)`, [t, ref, num, x.a, o.desde, user ? user.id : null]);
      } else {
        await c.query(`UPDATE ots SET estado='cerrada', cierre=$2, salida=COALESCE(salida, now()), modificado_en=now() WHERE id=$1`, [o.id, x.cierre]);
        res.cerradas++;
        if (x.posventa) {
          await c.query(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'taller','normal',$2,$3,'','Taller',$4,'[]','pendiente')`,
            [t, '🛠️ Incidencia de posventa · OT ' + num, 'Estaba en «13 POSTVENTA». Desde las situaciones nuevas la posventa es una incidencia: revísala y, si el coche vuelve, reabre con la marca «garantía».', 'posventa:' + ref]);
          res.posventa++;
        }
      }
      if (x.confirma || x.sustitucion || x.reconfirmada) {
        const sets = [], vals = [t, ref];
        if (x.confirma) { vals.push(x.confirma); sets.push('confirma=$' + vals.length); }
        if (x.sustitucion) sets.push('sustitucion=true');
        if (x.reconfirmada) sets.push("confirmacion='confirmada'");
        await c.query(`UPDATE citas SET ${sets.join(', ')} WHERE tenant_id=$1 AND ot_ref=$2`, vals);
      }
      if (x.finDeMes && o.cliente_id) await c.query('UPDATE clientes SET factura_fin_mes=true WHERE id=$1 AND tenant_id=$2', [o.cliente_id, t]);
      res.ots++;
    }
    // Usuarios: las situaciones de mecánico (051…) pasan a ser «es mecánico»; las demás, a su nueva
    for (const u of (await c.query("SELECT id, config FROM users WHERE tenant_id=$1 AND config ? 'situaciones'", [t])).rows) {
      const viejas = (Array.isArray(u.config.situaciones) ? u.config.situaciones : String(u.config.situaciones || '').split(',')).map(s => String(s).trim()).filter(Boolean);
      let esMec = !!u.config.mecanico;
      const nuevas = [];
      for (const s of viejas) { const x = p[s]; if (x && x.mecanico) { esMec = true; continue; } const a = x ? x.a : (NUEVAS.some(n => n.id === s) ? s : null); if (a && !nuevas.includes(a)) nuevas.push(a); }
      const conf = Object.assign({}, u.config, { situaciones: nuevas, situacionesAntes: viejas });
      if (esMec) { conf.mecanico = true; conf.situaciones = nuevas.filter(s => s !== ID['05']); }   // un mecánico ve en «Mis coches» los suyos, no todos los de 05
      await c.query('UPDATE users SET config=$2 WHERE id=$1', [u.id, JSON.stringify(conf)]);
    }
    // Configuración del taller: las 8, sus grupos, sus fases y lo que se puede poner desde la app
    const sit = {};
    for (const n of NUEVAS) sit[n.id] = [n.nombre, (S[n.id] || [])[1] || '#999999'];
    const grupos = [
      { k: 'rep', t: 'En reparación', s: [ID['05']] },
      { k: 'par', t: 'Parados', s: [ID['04'], ID['14'], ID['07']], parados: true },
      { k: 'pru', t: 'Calidad, prueba y lavado', s: [ID['08']] },
      { k: 'aca', t: 'Terminados', s: [ID['09']] },
      { k: 'hoy', t: 'Entran hoy', s: [ID['01'], ID['03']], hoy: true }
    ];
    const taller = Object.assign({}, tl, { situaciones: sit, grupos, situacionesApp: NUEVAS.map(n => n.id), situacionTerminado: ID['09'],
      situacionesAntes: S, gruposAntes: tl.grupos || null, situacionesNuevas: new Date().toISOString() });
    const fases = Object.assign({}, cfg.fases || {}, { equivalencias: NUEVAS.map(n => n.k + ' | ' + n.fase).concat(['00 | OT interna', '15 | OT interna', '16 | Entregado']) });
    if (!Array.isArray(fases.tiempos)) { const { FASES_BASE } = await import('./fases.js'); fases.tiempos = FASES_BASE.tiempos; }
    await c.query(`UPDATE tenants SET config = jsonb_set(jsonb_set(config, '{taller}', $2::jsonb), '{fases}', $3::jsonb) WHERE id=$1`, [t, JSON.stringify(taller), JSON.stringify(fases)]);
    // informe de la OT que se preparaba al pasar a una situación de GemiCar (p. ej. 16): ahora, al terminar el coche
    if ((cfg.informeOT || {}).auto === 'situacion') await c.query(`UPDATE tenants SET config = jsonb_set(config, '{informeOT,auto}', '"terminado"') WHERE id=$1`, [t]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  limpiarCacheTenants();
  await auditar(t, user ? user.id : null, 'situaciones_nuevas', res);
  return Object.assign({ ok: true }, res);
}

// Mecánicos que se pueden poner en una OT: rol mecánico o marcados como mecánico (los que tenían 051/052/053)
export async function mecanicosTaller(tenantId) {
  return (await all(`SELECT u.id, u.nombre FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo AND NOT coalesce((u.config->>'prueba')::boolean, false)
    AND (r.clave='mecanico' OR coalesce((u.config->>'mecanico')::boolean, false)) ORDER BY u.nombre`, [tenantId])).map(u => ({ id: u.id, nombre: u.nombre }));
}

async function otDe(t, ref) {
  if (!/^\d+$/.test(String(ref)) || Number(ref) < BASE_ID) return null;
  return one("SELECT * FROM ots WHERE id=$1 AND tenant_id=$2 AND origen='app'", [Number(ref) - BASE_ID, t]);
}

export function registrar(app) {
  app.get('/api/taller/situaciones-nuevas', { preHandler: requiere('admin.taller') }, async req => vistaPrevia(req.tenant));
  app.post('/api/taller/situaciones-nuevas', { preHandler: requiere('admin.taller') }, async (req, reply) => {
    if (String((req.body || {}).confirmo || '') !== 'PASAR') return reply.code(400).send({ ok: false, error: 'Escribe PASAR para confirmarlo' });
    const r = await pasar(req.tenant, req.user);
    return r.ok ? r : reply.code(r.code || 400).send(r);
  });
  app.get('/api/taller/mecanicos', { preHandler: requiere() }, async req => ({ ok: true, mecanicos: await mecanicosTaller(req.tenant.id) }));

  // Mecánico de la OT (uno por OT): cambiarlo no cambia la situación. Le llega una notificación si entra en su lista.
  app.put('/api/taller/:ot/mecanico', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.situacion') && !tiene(p, 'taller.recepcion') && !tiene(p, 'plan.ver')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const r = await asignarMecanico(req.tenant, req.user, req.params.ot, (req.body || {}).user_id ? Number(req.body.user_id) : null);
    if (!r.ok) return reply.code(r.code || 400).send({ ok: false, error: r.error });
    return { ok: true };
  });
  // Marcas de la OT: informe para la flota, garantía
  app.put('/api/taller/:ot/marcas', { preHandler: requiere() }, async (req, reply) => {
    if (!tiene(req.user.permisos, 'taller.situacion') && !tiene(req.user.permisos, 'taller.recepcion')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otDe(req.tenant.id, req.params.ot);
    if (!o || o.estado !== 'abierta') return reply.code(404).send({ ok: false, error: 'Esa OT no está abierta' });
    const b = req.body || {}, m = Object.assign({}, o.marcas || {});
    for (const k of ['informe_flota', 'garantia']) if (k in b) { if (b[k]) m[k] = true; else delete m[k]; }
    await q('UPDATE ots SET marcas=$2, modificado_en=now() WHERE id=$1', [o.id, JSON.stringify(m)]);
    await auditar(req.tenant.id, req.user.id, 'ot_marcas', { ot: req.params.ot, marcas: m });
    return { ok: true, marcas: m };
  });
  // Quitar de la OT un albarán hecho en GemiCar (01/12/2026): deja de salir en la OT y en sus documentos. GemiCar no se toca.
  app.post('/api/taller/:ot/albaran-gemicar-quitar', { preHandler: requiere('materiales.gestionar') }, async (req, reply) => {
    const o = await otDe(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'No encuentro la OT en la app' });
    const num = String((req.body || {}).numero || '').trim().slice(0, 30);
    if (!num) return reply.code(400).send({ ok: false, error: 'Falta el número del albarán' });
    const m = Object.assign({}, o.marcas || {});
    m.albaranes_gc_quitados = [...new Set([...(m.albaranes_gc_quitados || []), num])];
    await q('UPDATE ots SET marcas=$2, modificado_en=now() WHERE id=$1', [o.id, JSON.stringify(m)]);
    await auditar(req.tenant.id, req.user.id, 'ot_albaran_gemicar_quitado', { ot: req.params.ot, albaran: num });
    return { ok: true };
  });
  // «Listo para revisar» (antes la situación 041): aviso a quien revisa los presupuestos
  app.post('/api/taller/:ot/listo-revisar', { preHandler: requiere() }, async (req, reply) => {
    if (!tiene(req.user.permisos, 'materiales.gestionar') && !tiene(req.user.permisos, 'taller.situacion')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otDe(req.tenant.id, req.params.ot);
    if (!o || o.estado !== 'abierta') return reply.code(404).send({ ok: false, error: 'Esa OT no está abierta' });
    const quitar = !!(req.body || {}).quitar, m = Object.assign({}, o.marcas || {});
    if (quitar) delete m.revisar; else m.revisar = new Date().toISOString();
    await q('UPDATE ots SET marcas=$2, modificado_en=now() WHERE id=$1', [o.id, JSON.stringify(m)]);
    const num = (o.serie && o.serie !== 'APP' ? '1-' + o.serie + '-' : 'APP-') + o.numero, ref = String(req.params.ot);
    if (!quitar) {
      const v = await one('SELECT matricula FROM vehiculos WHERE id=$1', [o.vehiculo_id]).catch(() => null);
      await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'presupuestos','normal',$2,$3,$4,'Taller',$5,'[]','pendiente')`,
        [req.tenant.id, '📝 Revisar presupuesto · OT ' + num, req.user.nombre + ' lo ha dejado listo para revisar.', (v && v.matricula) || '', 'revisar:' + ref]);
    } else await q(`UPDATE avisos SET estado='hecho', resuelto_por=$3, resuelto_en=now(), updated_at=now() WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'`, [req.tenant.id, 'revisar:' + ref, req.user.nombre]).catch(() => {});
    await auditar(req.tenant.id, req.user.id, quitar ? 'ot_revisado' : 'ot_listo_revisar', { ot: num });
    return { ok: true, marcas: m };
  });
}

// Poner (o quitar) el mecánico de una OT abierta. También lo usa el aviso del Vigilante «En reparación sin mecánico» (03/12/2026)
export async function asignarMecanico(tenant, user, otRef, uid) {
  const o = await otDe(tenant.id, otRef);
  if (!o || o.estado !== 'abierta') return { ok: false, code: 404, error: 'Esa OT no está abierta' };
  const mecs = await mecanicosTaller(tenant.id);
  if (uid && !mecs.some(m => m.id === uid)) return { ok: false, code: 400, error: 'Ese usuario no es mecánico' };
  await q('UPDATE ots SET mecanico_id=$2, modificado_en=now() WHERE id=$1', [o.id, uid]);
  try { (await import('./routes.js')).olvidarDataset(tenant.id, 'ots_abiertas'); } catch {}
  if (uid && uid !== o.mecanico_id && uid !== (user && user.id)) {
    const { notificar } = await import('../../push.js');
    await notificar(tenant, { userIds: [uid] }, { titulo: 'Nuevo coche para ti', cuerpo: 'OT ' + ((o.serie && o.serie !== 'APP' ? '1-' + o.serie + '-' : 'APP-') + o.numero), url: '/#/taller', tag: 'ot-' + otRef }).catch(() => 0);
  }
  await auditar(tenant.id, user ? user.id : null, 'ot_mecanico', { ot: String(otRef), mecanico: uid });
  return { ok: true, nombre: uid ? (mecs.find(m => m.id === uid) || {}).nombre || '' : '' };
}
