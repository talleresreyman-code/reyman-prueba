// OT y citas creadas en la propia app (20/11/2026), de momento marcadas PRUEBA. Nunca van a GemiCar.
// Viven en la tabla propia `ots` (origen 'app', serie 'APP') y se presentan al resto de la app como si fueran filas de
// GemiCar (ots_abiertas / ots_trabajos), con un idOT alto que no choca con los de GemiCar: 900000000 + id.
// Así Taller, Citas, Plan, Avisos, recepción, fichajes, entrega y documentos funcionan igual con ellas.
import { dataset } from './routes.js';
import { all, one, q, siFalla } from '../../db.js';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { normMarca, normMatricula, mayus } from './importador.js';

export const BASE_ID = 900000000;
export const esApp = ref => /^\d+$/.test(String(ref || '')) && Number(ref) >= BASE_ID;
const idDe = ref => Number(ref) - BASE_ID;
const local = d => d ? new Date(d).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16) : '';
const txt = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

// Filas con el formato de ots_abiertas.csv (las que usa toda la app)
export async function filasApp(t) {
  // 01/12/2026 (situaciones nuevas): mecánico, tipo, marcas, cita (sustitución, reconfirmada, quién confirma), coche dentro
  // (recepción firmada y sin hoja de entrega) y cliente a fin de mes
  const r = await all(`SELECT o.*, c.nombre AS c_nombre, c.codigo AS c_codigo, c.movil AS c_movil, c.telefono AS c_tel, c.factura_fin_mes AS c_fin_mes, v.matricula AS v_mat, v.modelo AS v_modelo, v.bastidor AS v_bastidor, m.nombre AS v_marca,
      u.nombre AS mec_nombre, ci.sustitucion AS ci_sust, ci.confirmacion AS ci_conf, ci.confirma AS ci_confirma,
      EXISTS (SELECT 1 FROM ot_recepciones rc WHERE rc.tenant_id=o.tenant_id AND rc.ot_ref=(${BASE_ID} + o.id)::text AND rc.anulada_en IS NULL)
        AND NOT EXISTS (SELECT 1 FROM ot_comprobaciones e WHERE e.tenant_id=o.tenant_id AND e.ot_ref=(${BASE_ID} + o.id)::text AND e.tipo='entrega' AND e.anulada_en IS NULL) AS dentro
    FROM ots o LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
    LEFT JOIN users u ON u.id=o.mecanico_id LEFT JOIN citas ci ON ci.tenant_id=o.tenant_id AND ci.ot_ref=(${BASE_ID} + o.id)::text
    WHERE o.tenant_id=$1 AND o.origen='app' AND o.estado='abierta' ORDER BY o.id`, [t]).catch(siFalla('ots-app:27', []));
  return r.map(o => ({
    idOT: String(BASE_ID + o.id), NumOT: numOT(o), Serie: o.serie || 'APP', NumOrden: String(o.numero), idSituacion: String(o.situacion || ''), Estado: '0',
    Matricula: o.v_mat || '', Marca: o.v_marca || '', Modelo: o.v_modelo || '', Bastidor: o.v_bastidor || '', NombreCliente: o.c_nombre || '', CodigoCliente: o.c_codigo || '',
    Movil: o.c_movil || '', Telefono: o.c_tel || '', FechaEntrada: local(o.entrada), FechaPrevistaEntrega: local(o.prevista), FechaReparacion: local(o.reparacion), Averia: o.averia || '', Km: o.km || '',
    Prueba: o.prueba ? '1' : '', App: '1',
    Mecanico: o.mecanico_id ? String(o.mecanico_id) : '', MecanicoNombre: o.mec_nombre || '', TipoOT: o.tipo || 'normal', Marcas: o.marcas || {},
    Dentro: o.dentro ? '1' : '0', Sustitucion: o.ci_sust ? '1' : '0', Reconfirmada: o.ci_conf === 'confirmada' ? '1' : '0', ConfirmaCita: o.ci_confirma || '',
    FinDeMes: o.c_fin_mes ? '1' : '0', Revisar: (o.marcas || {}).revisar ? '1' : '0', InformeFlota: (o.marcas || {}).informe_flota ? '1' : '0', Garantia: (o.marcas || {}).garantia ? '1' : '0'
  }));
}
// Trabajos con el formato de ots_trabajos.csv (para fichar en ellos)
export async function trabajosApp(t) {
  // de las OT de la app y, de las OT de GemiCar, los añadidos en la app (a mano o desde el presupuesto de la app)
  const r = await all(`SELECT w.id, w.ot_id, w.descripcion, w.minutos, o.origen AS ot_origen, o.origen_id AS ot_ref FROM ot_trabajos w JOIN ots o ON o.id=w.ot_id
    WHERE w.tenant_id=$1 AND o.estado='abierta' AND w.estado <> 'anulado'
      AND (o.origen='app' OR (o.origen='gemicar' AND w.origen IN ('app','presupuesto'))) ORDER BY w.ot_id, w.orden, w.id`, [t]).catch(siFalla('ots-app:43', []));
  return r.map(w => ({ idOT: w.ot_origen === 'app' ? String(BASE_ID + w.ot_id) : String(w.ot_ref), idLinea: String(BASE_ID + w.id), Trabajo: w.descripcion, Minutos: String(w.minutos || 0) }));
}

// Número visible de una OT de la app: serie A como GemiCar («1-A-261461»); las de prueba, «APP-2690004»
export const numOT = o => (o.serie && o.serie !== 'APP' ? '1-' + o.serie + '-' : 'APP-') + o.numero;
const refDe = o => o.origen === 'app' ? String(BASE_ID + o.id) : String(o.origen_id);
export async function otParaTrabajos(t, ref) {
  if (esApp(ref)) return otApp(t, ref);
  return one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [t, String(ref)]);
}
async function otApp(t, ref) {
  if (!esApp(ref)) return null;
  return one("SELECT * FROM ots WHERE id=$1 AND tenant_id=$2 AND origen='app'", [idDe(ref), t]);
}

// Situación de una OT de la app: se aplica al momento (no pasa por OFICINA2)
export async function cambiarSituacionApp(tenant, user, ref, hasta) {
  const t = tenant.id, o = await otApp(t, ref);
  if (!o || o.estado !== 'abierta') return { ok: false, code: 404, error: 'Esa OT de la app no está abierta' };
  const sit = ((tenant.config || {}).taller || {}).situaciones || {};
  if (!sit[hasta]) return { ok: false, code: 400, error: 'Esa situación no existe' };
  if (String(o.situacion) === String(hasta)) return { ok: false, code: 409, error: 'La OT ya está en ' + sit[hasta][0] };
  const { registrarSituaciones, avisarCambiosSituacion } = await import('./routes.js');
  const antes = (await filasApp(t)).filter(f => f.idOT === String(ref));
  await q('UPDATE ots SET situacion=$1, modificado_en=now() WHERE id=$2', [String(hasta), o.id]);
  const ahora = antes.map(f => ({ ...f, idSituacion: String(hasta) }));
  await registrarSituaciones(t, antes, ahora).catch(() => {});
  await q('UPDATE ot_situaciones_log SET user_id=$1 WHERE id = (SELECT max(id) FROM ot_situaciones_log WHERE tenant_id=$2 AND ot_id=$3)', [user.id, t, String(ref)]).catch(() => {});
  await avisarCambiosSituacion(tenant, antes, ahora).catch(() => {});
  // 02/12/2026: si la cita queda confirmada (03), el aviso «Cita del asistente por confirmar» ya no hace falta
  if (/^03(?!\d)/.test(String(sit[hasta][0] || '').trim())) await cerrarAvisoCita(t, ref, user.nombre || 'Cita confirmada').catch(() => {});
  await auditar(t, user.id, 'ot_app_situacion', { ot: numOT(o), desde: o.situacion, hasta });
  return { ok: true, aplicado: true, msg: 'Situación cambiada: ' + sit[hasta][0] };
}

const puedeCrear = p => tiene(p, 'citas.gestionar') || tiene(p, 'taller.recepcion');
const hoyMad = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });

// Trabajo de la OT (22/11/2026, fase 2 del catálogo): libre o del catálogo. Si es del catálogo, sus líneas (mano de obra con el
// código MO de la familia y materiales) quedan en ot_lineas para el presupuesto y el albarán. mecanicoId: quién lo hará.
// c: cliente de una transacción (o el pool). Devuelve el id de ot_trabajos.
async function ponerTrabajo(c, tenant, o, w) {
  const t = tenant.id;
  let cat = null;
  if (w.trabajoId) {
    const { trabajoParaLineas, segmentoDeOT } = await import('../catalogo/routes.js');
    const { condicionesDeOtId } = await import('./condiciones.js');
    cat = await trabajoParaLineas(tenant, w.trabajoId, { segmento: w.segmento != null ? w.segmento : await segmentoDeOT(t, refDe(o)), horas: w.m ? w.m / 60 : null,
      cond: await condicionesDeOtId(t, o.id).catch(() => null) });
  }
  const desc = w.t || (cat ? cat.x.descripcion : '');
  const min = w.m || (cat ? cat.x.minutos : 0);
  const mec = Number(w.mecanicoId) || (cat && cat.x.mecanico_id) || null;
  const id = (await c.query(`INSERT INTO ot_trabajos(tenant_id, ot_id, trabajo_id, codigo, descripcion, minutos, mecanico_id, orden, origen)
    VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT coalesce(max(orden),0)+1 FROM ot_trabajos WHERE ot_id=$2),'app') RETURNING id`,
    [t, o.id, cat ? cat.x.id : null, cat ? cat.x.codigo : '', desc, min, mec])).rows[0].id;
  if (cat && o.origen === 'app') {
    let i = (await c.query('SELECT coalesce(max(orden),0) AS n FROM ot_lineas WHERE ot_id=$1', [o.id])).rows[0].n;
    for (const l of cat.lineas) await c.query(`INSERT INTO ot_lineas(tenant_id, ot_id, ot_trabajo_id, tipo, referencia, descripcion, unidades, precio_cent, dto_pct, iva_pct, material_id, orden, origen)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,21,$10,$11,'app')`,
      [t, o.id, id, l.tipo === 'mo' ? 'mano_obra' : l.tipo, l.tipo === 'mo' ? l.codigo_mo || '' : l.ref, l.desc, l.uds, Math.round((Number(l.precio) || 0) * 100), Number(l.dto) || 0, l.material_id || null, ++i]);
  }
  // líneas para el presupuesto (24/11/2026): las del catálogo o una de mano de obra con el precio de la hora; la de mano de
  // obra lleva uid «w<id>» para que el presupuesto no vuelva a crear el trabajo
  let lineasPre;
  if (cat) lineasPre = cat.lineas.map((l, k) => Object.assign({}, l, l.tipo === 'mo' && !cat.lineas.slice(0, k).some(x => x.tipo === 'mo') ? { uid: 'w' + id } : {}));
  else {
    const { configPresupuesto } = await import('../materiales/presupuestos.js');
    const cf = configPresupuesto(tenant);
    lineasPre = [{ tipo: 'mo', ref: '', desc, uds: Math.round(min / 60 * 100) / 100 || 1, precio: cf.precioHora, dto: cf.dtoMO || 0, iva: 21, uid: 'w' + id }];
  }
  return { id, mec, min, desc, lineasPre };
}
// Lo pone en la carga del mecánico elegido: el día de la cita si es futura, si no hoy
async function alPlan(tenant, user, o, w) {
  if (!w.mec) return null;
  const { asignar } = await import('../plan/routes.js');
  const ent = o.entrada ? new Date(o.entrada).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : '';
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(w.dia || '')) && w.dia >= hoyMad() ? w.dia : ent > hoyMad() ? ent : hoyMad();
  return asignar(tenant, user, { dia, user_id: w.mec, ot_id: refDe(o), linea_id: String(BASE_ID + w.id) }).catch(e => ({ error: e.message }));
}

// Crear una cita (situación 01/02/03) o una OT directa. user puede ser null (cita del asistente de WhatsApp, 01/12/2026).
// Devuelve { ok, id, numero } o { ok:false, code, error }.
export async function crearOtApp(tenant, user, b) {
  const req = { tenant, user: user || { id: null, permisos: [] } };
  b = b || {};
  const reply = { code: code => ({ send: r => Object.assign({ code }, r) }) };
  {
    const t = req.tenant.id;
    const sit = ((req.tenant.config || {}).taller || {}).situaciones || {};
    const situacion = String(b.situacion || '');
    if (!sit[situacion]) return reply.code(400).send({ ok: false, error: 'Elige la situación' });
    const mat = normMatricula(b.matricula || '').matricula;
    if (!mat || mat.length < 4) return reply.code(400).send({ ok: false, error: 'Falta la matrícula' });
    const entrada = b.entrada ? new Date(b.entrada) : null;
    if (entrada && isNaN(entrada)) return reply.code(400).send({ ok: false, error: 'Fecha de entrada no válida' });
    const trabajos = (Array.isArray(b.trabajos) ? b.trabajos : []).map(x => ({ t: mayus(txt(x.t, 200)), m: Math.round(Math.max(0, Number(String(x.h || 0).replace(',', '.')) || 0) * 60),
      trabajoId: /^\d+$/.test(String(x.trabajoId || '')) ? Number(x.trabajoId) : null, mecanicoId: /^\d+$/.test(String(x.mecanicoId || '')) ? Number(x.mecanicoId) : null })).filter(x => x.t || x.trabajoId).slice(0, 30);
    if (trabajos.some(x => x.trabajoId) && !tiene(req.user.permisos, 'catalogo.ver')) return reply.code(403).send({ ok: false, error: 'No puedes usar el catálogo de trabajos' });
    const puestos = [];
    const r = await (async () => {
      const { pool } = await import('../../db.js');
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        // coche: el que ya existe con esa matrícula o uno nuevo
        let v = (await c.query('SELECT * FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL AND fusionado_en IS NULL', [t, mat])).rows[0];
        if (!v) {
          let marcaId = null;
          const mn = normMarca(b.marca || '');
          if (mn) marcaId = ((await c.query('SELECT id FROM marcas WHERE tenant_id=$1 AND (nombre=$2 OR $2 = ANY(variantes))', [t, mn])).rows[0]
            || (await c.query('INSERT INTO marcas(tenant_id, nombre) VALUES ($1,$2) ON CONFLICT (tenant_id, nombre) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id', [t, mn])).rows[0]).id;
          v = (await c.query(`INSERT INTO vehiculos(tenant_id, matricula, marca_id, modelo, origen) VALUES ($1,$2,$3,$4,'app') RETURNING *`, [t, mat, marcaId, mayus(txt(b.modelo, 80))])).rows[0];
        }
        // cliente: el elegido, o uno nuevo con nombre y móvil
        let cid = Number((b.cliente || {}).id) || null;
        if (cid && !(await c.query('SELECT 1 FROM clientes WHERE id=$1 AND tenant_id=$2', [cid, t])).rows[0]) cid = null;
        if (!cid) {
          const nombre = mayus(txt((b.cliente || {}).nombre, 120));
          if (!nombre) throw Object.assign(new Error('Falta el cliente: elige uno o escribe su nombre'), { code400: true });
          const movil = String((b.cliente || {}).movil || '').replace(/\D/g, '').slice(-9);
          // código de cliente de la app: 900001, 900002… (números, como los de GemiCar, y sin chocar con ellos: carpeta de OneDrive «900001_NOMBRE»)
          const { codigoClienteApp } = await import('./fichas.js');
          cid = (await c.query(`INSERT INTO clientes(tenant_id, codigo, nombre, movil, origen) VALUES ($1,$2,$3,$4,'app') RETURNING id`, [t, await codigoClienteApp(c, t), nombre, movil ? '+34' + movil : ''])).rows[0].id;
        }
        if (!(await c.query('SELECT 1 FROM vehiculo_clientes WHERE tenant_id=$1 AND vehiculo_id=$2 AND cliente_id=$3 AND hasta IS NULL', [t, v.id, cid])).rows[0])
          await c.query(`INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde, origen) VALUES ($1,$2,$3,'titular',current_date,'app')`, [t, v.id, cid]);
        // número (24/11/2026, Ajustes → Series y numeración): las OT reales siguen la serie A de GemiCar (el mayor entre el
        // «siguiente número» de Ajustes y el último de la serie A que hay en la app o en las OT abiertas de GemiCar, + 1).
        // Las de prueba siguen en la serie APP (año + 9 + correlativo: 2690001…), que nunca coincide con GemiCar.
        await c.query('SELECT pg_advisory_xact_lock(4202, $1)', [t]);
        const real = !!((req.tenant.config || {}).taller || {}).otsReales;
        let serie = 'APP', numero;
        if (real) {
          serie = 'A';
          const sig = Number(((req.tenant.config || {}).numeracion || {}).otSiguiente) || 0;
          const ultA = Number((await c.query("SELECT max(numero) AS n FROM ots WHERE tenant_id=$1 AND serie='A'", [t])).rows[0].n) || 0;
          const ds = await dataset(t, 'ots_abiertas').catch(() => null);
          const ultG = Math.max(0, ...(((ds && ds.filas) || []).filter(f => Number(f.idOT) < BASE_ID).map(f => Number((String(f.NumOT || '').match(/(\d{5,})\s*$/) || [])[1]) || 0)));
          numero = Math.max(sig, ultA + 1, ultG + 1);
        } else {
          const yy = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).slice(2, 4));
          const desde = yy * 100000 + 90000;
          const ult = (await c.query("SELECT max(numero) AS n FROM ots WHERE tenant_id=$1 AND serie='APP' AND numero BETWEEN $2 AND $3", [t, desde, desde + 9999])).rows[0].n;
          numero = ult ? ult + 1 : desde + 1;
        }
        const km = Number(String(b.km || '').replace(/\D/g, '')) || null;
        const o = (await c.query(`INSERT INTO ots(tenant_id, serie, numero, cliente_id, vehiculo_id, km, entrada, averia, situacion, estado, origen, prueba)
          VALUES ($1,$10,$2,$3,$4,$5,$6,$7,$8,'abierta','app',$9) RETURNING *`, [t, numero, cid, v.id, km, entrada, txt(b.averia, 2000), situacion, !((req.tenant.config || {}).taller || {}).otsReales, serie])).rows[0];
        const sc = (await c.query('SELECT segmento, tipo FROM clientes WHERE id=$1', [cid])).rows[0] || {};
        const segmento = sc.segmento || (sc.tipo === 'empresa' ? 'empresa' : 'particular');
        for (const w of trabajos) puestos.push(await ponerTrabajo(c, req.tenant, o, Object.assign(w, { segmento })));
        // datos de la cita (motivo, horas, sustitución…)
        const ref = String(BASE_ID + o.id);
        if (b.motivo || b.horas || b.sustitucion || b.tipo) await c.query(`INSERT INTO citas(tenant_id, ot_ref, ot_num, matricula, motivo, tipo, horas, sustitucion, creado_por, actualizado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
          [t, ref, numOT({ serie, numero }), mat, txt(b.motivo, 120), b.tipo === 'espera' ? 'espera' : 'deja', Number(String(b.horas || '').replace(',', '.')) || null, !!b.sustitucion, req.user.id]);
        await c.query('COMMIT');
        return { ok: true, id: ref, numero: numOT({ serie, numero }), o };
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); if (e.code400) return { ok: false, error: e.message }; throw e; } finally { c.release(); }
    })();
    if (!r.ok) return Object.assign({ code: 400 }, r);
    await q(`INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva, user_id) VALUES ($1,$2,$3,$4,NULL,$5,$6)`, [t, r.id, r.numero, mat, situacion, req.user.id]).catch(() => {});
    await auditar(t, req.user.id, 'ot_app_crear', { ot: r.numero, mat, situacion, cita: !!b.entrada });
    // aviso de cita al momento (si la regla «Cita confirmada» está en real y es horario de envío): no se espera a la vuelta del motor
    if (b.entrada) setTimeout(() => import('../automaticos/motor.js').then(m => m.revisarTenant(req.tenant)).catch(() => {}), 1500);
    for (const w of puestos) await alPlan(req.tenant, req.user, r.o, w);
    delete r.o;
    return r;
  }
}


const COLS_OTS = ['idOT', 'NumOT', 'Serie', 'NumOrden', 'idSituacion', 'Estado', 'Matricula', 'Marca', 'Modelo', 'Bastidor', 'NombreCliente', 'CodigoCliente', 'Movil', 'Telefono',
  'FechaEntrada', 'FechaPrevistaEntrega', 'FechaReparacion', 'Averia', 'Km'];
// clientes.csv y vehiculos_clientes.csv como los de OFICINA2 (01/12/2026, sin GemiCar): las bases de n8n (contactos y vehículos
// para reconocer al cliente por su teléfono, buscar el coche, avisos…) salen ahora de las fichas de la app
const COLS_CLI = ['CODIGOCLIENTE', 'NOMBRECLIENTE', 'FECHAALTA', 'POBLACIONCLIENTE', 'CPOSTALCLIENTE', 'PROVINCIACLIENTE', 'MOVIL', 'TELEFONO', 'TELEFONO2', 'EMAILCLIENTE', 'NIF', 'BLOQUEADO'];
const COLS_VEH = ['Matricula', 'Marca', 'Modelo', 'Bastidor', 'CodigoCliente', 'NombreCliente', 'Movil', 'Fijo', 'SinMatricular', 'UltimaVisita', 'NumVisitas', 'KmUltimaVisita', 'KmAnuales',
  'UltimaAveria', 'EnTaller', 'ProximaCita', 'ClienteBloqueado', 'Baja', 'ProximaITV'];
async function clientesCsv(t) {
  const rs = await all(`SELECT codigo, nombre, alta_en, poblacion, cp, provincia, movil, telefono, email, nif, bloqueado FROM clientes
    WHERE tenant_id=$1 AND fusionado_en IS NULL AND baja_en IS NULL ORDER BY id`, [t]).catch(siFalla('ots-app:226', []));
  const tel = v => String(v || '').replace(/^\+34/, '');
  return rs.map(c => ({ CODIGOCLIENTE: c.codigo || '', NOMBRECLIENTE: c.nombre || '', FECHAALTA: c.alta_en ? new Date(c.alta_en).toISOString().slice(0, 19).replace('T', ' ') : '',
    POBLACIONCLIENTE: c.poblacion || '', CPOSTALCLIENTE: c.cp || '', PROVINCIACLIENTE: c.provincia || '', MOVIL: tel(c.movil), TELEFONO: tel(c.telefono), TELEFONO2: '', EMAILCLIENTE: c.email || '',
    NIF: c.nif || '', BLOQUEADO: c.bloqueado ? 'SI' : 'NO' }));
}
async function vehiculosCsv(tenant) {
  const t = tenant.id;
  const S = ((tenant.config || {}).taller || {}).situaciones || {};
  const cita = Object.keys(S).filter(k => /^0[123](?!\d)/.test(String((S[k] || [''])[0]).trim()));
  const rs = await all(`SELECT v.id, v.matricula, m.nombre AS marca, v.modelo, v.bastidor, v.km_ultimo, v.fecha_matriculacion, v.proxima_itv, v.baja_en,
      c.codigo, c.nombre, c.movil, c.telefono, c.bloqueado, x.n, x.ultima, x.km, x.averia, x.en_taller, x.cita
    FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id
    LEFT JOIN LATERAL (SELECT cl.* FROM vehiculo_clientes vc JOIN clientes cl ON cl.id=vc.cliente_id WHERE vc.tenant_id=v.tenant_id AND vc.vehiculo_id=v.id AND vc.hasta IS NULL
      ORDER BY (vc.papel='titular') DESC, vc.desde DESC NULLS LAST, vc.id DESC LIMIT 1) c ON true
    LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE o.estado <> 'abierta' OR NOT (o.situacion = ANY($2)))::int AS n, max(o.entrada) FILTER (WHERE NOT (o.situacion = ANY($2))) AS ultima,
        max(o.km) AS km, (array_agg(o.averia ORDER BY o.entrada DESC NULLS LAST))[1] AS averia,
        bool_or(o.estado='abierta' AND NOT (o.situacion = ANY($2))) AS en_taller, min(o.entrada) FILTER (WHERE o.estado='abierta' AND o.situacion = ANY($2) AND o.entrada >= now() - interval '1 day') AS cita
      FROM ots o WHERE o.tenant_id=v.tenant_id AND o.vehiculo_id=v.id AND NOT o.prueba AND o.estado <> 'anulada') x ON true
    WHERE v.tenant_id=$1 AND v.fusionado_en IS NULL ORDER BY v.id`, [t, cita]).catch(siFalla('ots-app:245', []));
  const tel = v => String(v || '').replace(/^\+34/, '');
  const d = x => x ? new Date(x).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16) : '';
  return rs.map(v => {
    const km = Number(v.km_ultimo || v.km) || 0;
    const anos = v.fecha_matriculacion ? (Date.now() - new Date(v.fecha_matriculacion).getTime()) / (365.25 * 864e5) : 0;
    return { Matricula: v.matricula || '', Marca: v.marca || '', Modelo: v.modelo || '', Bastidor: v.bastidor || '', CodigoCliente: v.codigo || '', NombreCliente: v.nombre || '',
      Movil: tel(v.movil), Fijo: tel(v.telefono), SinMatricular: 'NO', UltimaVisita: d(v.ultima), NumVisitas: v.n || 0, KmUltimaVisita: km || '', KmAnuales: km && anos >= 1 ? Math.round(km / anos) : '',
      UltimaAveria: String(v.averia || '').replace(/\s+/g, ' ').slice(0, 300), EnTaller: v.en_taller ? 'SI' : 'NO', ProximaCita: d(v.cita), ClienteBloqueado: v.bloqueado ? 'SI' : 'NO',
      Baja: v.baja_en ? 'SI' : 'NO', ProximaITV: v.proxima_itv ? new Date(v.proxima_itv).toISOString().slice(0, 10) : '' };
  });
}
// presupuestos_ot.csv como el de OFICINA2: los presupuestos de la app de los últimos 6 meses (una fila por línea) y, detrás,
// los de GemiCar que había (con la OT nueva si la OT pasó a la app). Lo usan el asistente y el área de clientes.
const COLS_PRE = ['idOT', 'NumPresupuesto', 'Fecha', 'CodCliente', 'NombreCliente', 'Matricula', 'Marca', 'Modelo', 'idLinea', 'TipoLinea', 'ImprimirLinea', 'Codigo', 'Descripcion',
  'Unidades', 'Precio', 'Descuento', 'Importe', 'BaseImp1', 'BaseImp2', 'BaseImp3', 'TFactura', 'Aceptado', 'Observaciones', 'App'];
async function presupuestosCsv(t) {
  const ps = await all(`SELECT p.id, p.numero, p.creado_en, p.lineas, p.base_cent, p.total_cent, p.respuesta, p.notas, p.ot_id, p.matricula, c.codigo, c.nombre, m.nombre AS marca, v.modelo
    FROM presupuestos_rapidos p LEFT JOIN ots o ON o.id=p.ot_id LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
    WHERE p.tenant_id=$1 AND p.estado <> 'anulado' AND p.creado_en > now() - interval '183 days' ORDER BY p.id`, [t]).catch(siFalla('ots-app:264', []));
  const n2 = x => String(Math.round(Number(x || 0) * 100) / 100);
  const out = [];
  for (const p of ps) {
    const f = new Date(p.creado_en).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).split('-').reverse().join('-');
    const base = { idOT: p.ot_id ? String(BASE_ID + Number(p.ot_id)) : '', NumPresupuesto: String(p.numero || p.id), Fecha: f, CodCliente: p.codigo || '', NombreCliente: p.nombre || '',
      Matricula: p.matricula || '', Marca: p.marca || '', Modelo: p.modelo || '', BaseImp1: n2(Number(p.base_cent) / 100), BaseImp2: '0', BaseImp3: '0', TFactura: n2(Number(p.total_cent) / 100),
      Aceptado: p.respuesta === 'aceptado' ? '1' : '0', Observaciones: String(p.notas || '').replace(/\s+/g, ' ').slice(0, 300), App: '1' };
    const ls = (Array.isArray(p.lineas) ? p.lineas : []).filter(l => l && (l.desc || l.ref));
    const mat = ls.filter(l => l.tipo !== 'mo'), mo = ls.filter(l => l.tipo === 'mo');
    let i = 0;
    for (const [tit, grupo] of [['-----REPUESTOS-----', mat], ['-----MANO DE OBRA-----', mo]]) {
      if (!grupo.length) continue;
      out.push(Object.assign({}, base, { idLinea: String(p.id * 1000 + i++), TipoLinea: '1', ImprimirLinea: '1', Codigo: '', Descripcion: tit, Unidades: '0', Precio: '0', Descuento: '0', Importe: '0' }));
      for (const l of grupo) out.push(Object.assign({}, base, { idLinea: String(p.id * 1000 + i++), TipoLinea: '0', ImprimirLinea: '1', Codigo: l.ref || '', Descripcion: l.desc || '',
        Unidades: n2(l.uds), Precio: n2(l.precio), Descuento: n2(l.dto), Importe: n2(Number(l.uds || 0) * Number(l.precio || 0) * (1 - Number(l.dto || 0) / 100)) }));
    }
  }
  const { dataset } = await import('./routes.js');
  const gem = (((await dataset(t, 'presupuestos_ot')) || {}).filas || []);
  return out.concat(gem);
}
// CSV con «;» como los de OFICINA2 (comillas solo si hace falta)
export function csvPuntoYComa(filas, base = []) {
  const cols = [...base];
  for (const f of filas) for (const k of Object.keys(f)) if (!cols.includes(k)) cols.push(k);
  const v = x => { const t = x == null ? '' : String(x); return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return [cols.join(';')].concat(filas.map(f => cols.map(k => v(f[k])).join(';'))).join('\r\n') + '\r\n';
}

export function registrarOtsApp(app) {
  const pre = { preHandler: requiere() };
  const sinPermiso = reply => reply.code(403).send({ ok: false, error: 'Solo oficina y administración crean citas y OT' });

  // Buscar el coche por matrícula en las fichas propias (con su titular actual)
  app.get('/api/ots-app/buscar', pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const t = req.tenant.id, mat = normMatricula(req.query.mat || '').matricula;
    const cli = String(req.query.cliente || '').trim();
    const out = { ok: true, vehiculo: null, cliente: null, clientes: [] };
    if (mat) {
      const v = await one(`SELECT v.*, m.nombre AS marca FROM vehiculos v LEFT JOIN marcas m ON m.id=v.marca_id WHERE v.tenant_id=$1 AND v.matricula=$2 AND v.baja_en IS NULL AND v.fusionado_en IS NULL`, [t, mat]);
      if (v) {
        out.vehiculo = { id: v.id, matricula: v.matricula, marca: v.marca || '', modelo: v.modelo || '', km: v.km_ultimo || null };
        const c = await one(`SELECT c.id, c.nombre, c.movil, c.codigo FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id WHERE vc.tenant_id=$1 AND vc.vehiculo_id=$2 AND vc.hasta IS NULL
          ORDER BY (vc.papel='titular') DESC, vc.desde DESC NULLS LAST, vc.id DESC LIMIT 1`, [t, v.id]);
        if (c) out.cliente = c;
      }
    }
    if (cli.length >= 3) out.clientes = await all(`SELECT id, nombre, movil, codigo FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND baja_en IS NULL
      AND (nombre ILIKE $2 OR movil LIKE $3 OR nif ILIKE $2) ORDER BY nombre LIMIT 8`, [t, '%' + cli.replace(/[%_]/g, '') + '%', '%' + cli.replace(/\D/g, '').slice(-9) + '%']);
    return out;
  });

  // Crear una cita (situación 01/02/03) o una OT directa
  app.post('/api/ots-app', pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const r = await crearOtApp(req.tenant, req.user, req.body);
    if (!r.ok) return reply.code(r.code || 400).send({ ok: false, error: r.error });
    return r;
  });

  // Cambiar datos de una OT de la app (entrada/cita, reparación, entrega prevista, avería, km)
  app.patch('/api/ots-app/:ref', pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const o = await otApp(req.tenant.id, req.params.ref);
    if (!o || o.estado !== 'abierta') return reply.code(404).send({ ok: false, error: 'Esa OT de la app no está abierta' });
    const b = req.body || {}, set = [], par = [];
    const fecha = v => { if (v === '' || v === null) return null; const d = new Date(v); return isNaN(d) ? undefined : d; };
    for (const [k, col] of [['entrada', 'entrada'], ['prevista', 'prevista'], ['reparacion', 'reparacion']]) if (k in b) { const d = fecha(b[k]); if (d === undefined) return reply.code(400).send({ ok: false, error: 'Fecha no válida' }); par.push(d); set.push(col + '=$' + par.length); }
    if ('averia' in b) { par.push(txt(b.averia, 2000)); set.push('averia=$' + par.length); }
    if ('km' in b) { par.push(Number(String(b.km || '').replace(/\D/g, '')) || null); set.push('km=$' + par.length); }
    if (!set.length) return { ok: true };
    par.push(o.id);
    await q(`UPDATE ots SET ${set.join(', ')}, modificado_en=now() WHERE id=$${par.length}`, par);
    await auditar(req.tenant.id, req.user.id, 'ot_app_cambiar', { ot: numOT(o), campos: Object.keys(b) });
    // 03/12/2026: si cambia la fecha de la cita, los avisos se calculan ya con la nueva y no sale ninguno pendiente con la vieja
    if ('entrada' in b) {
      try { (await import('./routes.js')).olvidarDataset(req.tenant.id, 'ots_abiertas'); } catch {}
      await q(`UPDATE avisos_envios SET estado='omitido', motivo='la cita cambió de fecha' WHERE tenant_id=$1 AND ot_ref=$2 AND estado IN ('pendiente','aprobacion') AND (clave LIKE '%cita%')`, [req.tenant.id, String(900000000 + o.id)]).catch(() => {});
    }
    return { ok: true };
  });

  // Cambiar el coche o el cliente de una cita/OT de la app (30/11/2026, José: «si se apuntó mal»). Las de GemiCar se cambian en GemiCar.
  app.patch('/api/ots-app/:ref/cliente-coche', pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const t = req.tenant.id, o = await otApp(t, req.params.ref);
    if (!o || o.estado !== 'abierta') return reply.code(404).send({ ok: false, error: 'Esa OT de la app no está abierta (las de GemiCar se cambian en GemiCar)' });
    const b = req.body || {}, cambios = {};
    let vid = o.vehiculo_id, cid = o.cliente_id;
    if (b.matricula) {
      const mat = normMatricula(b.matricula).matricula;
      if (!mat || mat.length < 4) return reply.code(400).send({ ok: false, error: 'Matrícula no válida' });
      let v = await one('SELECT id FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL AND fusionado_en IS NULL', [t, mat]);
      if (!v) {
        const mn = normMarca(b.marca || '');
        const marca = mn ? await one('INSERT INTO marcas(tenant_id, nombre) VALUES ($1,$2) ON CONFLICT (tenant_id, nombre) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id', [t, mn]) : null;
        v = await one(`INSERT INTO vehiculos(tenant_id, matricula, marca_id, modelo, origen) VALUES ($1,$2,$3,$4,'app') RETURNING id`, [t, mat, marca ? marca.id : null, mayus(txt(b.modelo, 80))]);
      }
      if (v.id !== o.vehiculo_id) { vid = v.id; cambios.matricula = mat; }
    }
    if (b.cliente && (b.cliente.id || b.cliente.nombre)) {
      let nid = Number(b.cliente.id) || null;
      if (nid && !(await one('SELECT 1 FROM clientes WHERE id=$1 AND tenant_id=$2', [nid, t]))) return reply.code(404).send({ ok: false, error: 'Ese cliente no existe' });
      if (!nid) {
        const nombre = mayus(txt(b.cliente.nombre, 120));
        const movil = String(b.cliente.movil || '').replace(/\D/g, '').slice(-9);
        const { pool } = await import('../../db.js');
        const { codigoClienteApp } = await import('./fichas.js');
        const c = await pool.connect();
        try { nid = (await c.query(`INSERT INTO clientes(tenant_id, codigo, nombre, movil, origen) VALUES ($1,$2,$3,$4,'app') RETURNING id`, [t, await codigoClienteApp(c, t), nombre, movil ? '+34' + movil : ''])).rows[0].id; }
        finally { c.release(); }
      }
      if (nid !== o.cliente_id) { cid = nid; cambios.cliente = nid; }
    }
    if (!Object.keys(cambios).length) return { ok: true };
    if (!(await one('SELECT 1 FROM vehiculo_clientes WHERE tenant_id=$1 AND vehiculo_id=$2 AND cliente_id=$3 AND hasta IS NULL', [t, vid, cid])))
      await q(`INSERT INTO vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel, desde, origen) VALUES ($1,$2,$3,'titular',current_date,'app')`, [t, vid, cid]);
    await q('UPDATE ots SET vehiculo_id=$2, cliente_id=$3, modificado_en=now() WHERE id=$1', [o.id, vid, cid]);
    // 09/12/2026 (garantía que no acepta la reparación): con albaranes:true, sus albaranes abiertos pasan al cliente nuevo.
    // Los facturados no (eso es una rectificativa) y los presupuestos se quedan como estaban
    let albaranes = 0;
    if (b.albaranes && cambios.cliente) {
      const c = await one('SELECT * FROM clientes WHERE tenant_id=$1 AND id=$2', [t, cid]);
      const cliente = { nif: c.nif || '', nombre: c.nombre || '', direccion: c.direccion || '', poblacion: c.poblacion || '', cp: c.cp || '', provincia: c.provincia || '', telefono: c.movil || c.telefono || '', email: c.email || '', codigo: c.codigo || '' };
      albaranes = (await q("UPDATE albaranes_venta SET cliente=$3, modificado_en=now() WHERE tenant_id=$1 AND ot_ref=$2 AND estado='abierto'", [t, String(BASE_ID + Number(o.id)), cliente])).rowCount;
    }
    await auditar(t, req.user.id, 'ot_app_cliente_coche', { ot: numOT(o), ...cambios, albaranes });
    return { ok: true, albaranes };
  });

  // n8n («Carpetas clientes» y «Carpetas vehículos»): las OT y citas abiertas creadas en la app, con las mismas columnas que
  // ots_abiertas.csv de GemiCar, para crear la carpeta del cliente y la del coche igual que con GemiCar
  app.get('/api/ingest/ots-app', { preHandler: requiereApiKey }, async req => ({ ok: true, ots: (await filasApp(req.tenant.id)).filter(f => f.Prueba !== '1') }));
  // n8n (01/12/2026, GemiCar apagado): ots_abiertas.csv con el mismo formato que mandaba OFICINA2 (columnas de GemiCar, «;»),
  // sacado de la app, para los flujos que leían el CSV (carpetas, pedidos y albaranes → OT, informes Autel, estado de la OT…)
  // También ots_vehiculos.csv (ficha de los coches de las OT abiertas: matrícula, bastidor…)
  app.get('/api/ingest/listados/:archivo', { preHandler: requiereApiKey }, async (req, reply) => {
    const archivo = String(req.params.archivo || '');
    if (!['ots_abiertas.csv', 'ots_vehiculos.csv', 'clientes.csv', 'vehiculos_clientes.csv', 'presupuestos_ot.csv', 'proxima_itv.csv'].includes(archivo)) return reply.code(404).send({ ok: false, error: 'No existe ese listado' });
    if (archivo === 'proxima_itv.csv') {
      // próxima ITV de cada coche (la que tiene la ficha del coche en la app)
      const rs = await all(`SELECT matricula, proxima_itv, ultima_itv, fecha_matriculacion FROM vehiculos WHERE tenant_id=$1 AND fusionado_en IS NULL AND baja_en IS NULL AND proxima_itv IS NOT NULL ORDER BY proxima_itv`, [req.tenant.id]).catch(siFalla('ots-app:399', []));
      const iso = d => d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : '';
      reply.header('Cache-Control', 'no-store').type('text/csv; charset=utf-8');
      return csvPuntoYComa(rs.map(v => ({ Matricula: v.matricula, ProximaITV_ISO: iso(v.proxima_itv), ProximaITV: iso(v.proxima_itv).split('-').reverse().join('/'), UltimaITV: iso(v.ultima_itv),
        FechaMatriculacion: iso(v.fecha_matriculacion), Criterio: 'app', OrigenMatriculacion: v.fecha_matriculacion ? 'real' : '' })), ['Matricula', 'ProximaITV_ISO', 'ProximaITV', 'UltimaITV', 'FechaMatriculacion', 'Criterio', 'OrigenMatriculacion']);
    }
    if (archivo === 'presupuestos_ot.csv') {
      reply.header('Cache-Control', 'no-store').type('text/csv; charset=utf-8');
      return csvPuntoYComa(await presupuestosCsv(req.tenant.id), COLS_PRE);
    }
    if (archivo === 'clientes.csv' || archivo === 'vehiculos_clientes.csv') {
      reply.header('Cache-Control', 'no-store').type('text/csv; charset=utf-8');
      return archivo === 'clientes.csv' ? csvPuntoYComa(await clientesCsv(req.tenant.id), COLS_CLI) : csvPuntoYComa(await vehiculosCsv(req.tenant), COLS_VEH);
    }
    const { dataset } = await import('./routes.js');
    let filas = (((await dataset(req.tenant.id, archivo.replace('.csv', ''))) || {}).filas || []);
    if (archivo === 'ots_abiertas.csv') filas = filas.filter(f => f.Prueba !== '1' && String(f.Estado || '0') === '0');
    reply.header('Cache-Control', 'no-store').type('text/csv; charset=utf-8');
    return csvPuntoYComa(filas, archivo === 'ots_abiertas.csv' ? COLS_OTS : ['Matricula', 'Bastidor', 'Marca', 'Modelo']);
  });

  // Trabajos de una OT de la app o de GemiCar (24/11/2026), para fichar en ellos
  app.post('/api/ots-app/:ref/trabajos', pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const o = await otParaTrabajos(req.tenant.id, req.params.ref);
    if (!o) return reply.code(404).send({ ok: false, error: esApp(req.params.ref) ? 'Esa OT de la app no existe' : 'Esta OT de GemiCar todavía no está en la app (se carga cada noche): añade el trabajo al presupuesto o vuelve a intentarlo mañana' });
    if (o.estado !== 'abierta') return reply.code(404).send({ ok: false, error: 'Esa OT no está abierta' });
    const b = req.body || {};
    const t0 = mayus(txt(b.t, 200)), trabajoId = /^\d+$/.test(String(b.trabajoId || '')) ? Number(b.trabajoId) : null;
    if (!t0 && !trabajoId) return reply.code(400).send({ ok: false, error: 'Escribe el trabajo' });
    if (trabajoId && !tiene(req.user.permisos, 'catalogo.ver')) return reply.code(403).send({ ok: false, error: 'No puedes usar el catálogo de trabajos' });
    if (trabajoId && !(await one('SELECT 1 FROM trabajos_catalogo WHERE tenant_id=$1 AND id=$2', [req.tenant.id, trabajoId]))) return reply.code(404).send({ ok: false, error: 'Ese trabajo no está en el catálogo' });
    const m = Math.round(Math.max(0, Number(String(b.h || 0).replace(',', '.')) || 0) * 60);
    const { pool } = await import('../../db.js');
    const w = await ponerTrabajo(pool, req.tenant, o, { t: t0, m, trabajoId, mecanicoId: b.mecanicoId });
    const plan = await alPlan(req.tenant, req.user, o, Object.assign(w, { dia: b.dia }));
    await auditar(req.tenant.id, req.user.id, 'ot_app_trabajo', { ot: numOT(o), trabajo: w.desc, catalogo: trabajoId, mecanico: w.mec });
    return { ok: true, id: String(BASE_ID + w.id), lineasPre: w.lineasPre, plan: plan && plan.ok ? { nombre: plan.nombre, min: plan.min } : null, planError: plan && plan.error ? plan.error : null };
  });
  app.delete('/api/ots-app/:ref/trabajos/:linea', pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const o = await otParaTrabajos(req.tenant.id, req.params.ref);
    if (!o) return reply.code(404).send({ ok: false, error: 'No existe' });
    const wid = Number(req.params.linea) - BASE_ID;
    const w = wid > 0 ? await one('SELECT id, origen, origen_id, descripcion, estado FROM ot_trabajos WHERE id=$1 AND ot_id=$2 AND tenant_id=$3', [wid, o.id, req.tenant.id]) : null;
    if (!w || w.estado === 'anulado') return reply.code(404).send({ ok: false, error: 'Ese trabajo no se puede quitar desde la app (los de GemiCar se quitan en GemiCar)' });
    if (await one('SELECT 1 FROM fichajes WHERE tenant_id=$1 AND linea_id=$2 AND NOT anulado LIMIT 1', [req.tenant.id, String(req.params.linea)]))
      return reply.code(409).send({ ok: false, error: 'Ya tiene tiempo fichado: no se puede quitar. Márcalo como hecho, o anula antes sus fichajes en Fichajes.' });
    await q("UPDATE ot_trabajos SET estado='anulado' WHERE id=$1 AND ot_id=$2 AND tenant_id=$3", [wid, o.id, req.tenant.id]);
    // si venía del presupuesto, esa línea ya no vuelve a crear el trabajo (sigue en el presupuesto)
    const m = /^pre:(\d+):([A-Za-z0-9]+)$/.exec(String(w.origen_id || ''));
    if (w.origen === 'presupuesto' && m) await q(`UPDATE presupuestos_rapidos SET sin_trabajo = (SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(sin_trabajo || to_jsonb($3::text)) x) WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, Number(m[1]), m[2]]);
    await auditar(req.tenant.id, req.user.id, 'ot_trabajo_quitar', { ot: numOT(o), trabajo: w.descripcion, origen: w.origen });
    // sus líneas (mano de obra y materiales del catálogo) y lo que tuviera en el reparto desde hoy
    await q('UPDATE ot_lineas SET baja_en=now() WHERE ot_trabajo_id=$1 AND ot_id=$2 AND tenant_id=$3 AND baja_en IS NULL', [Number(req.params.linea) - BASE_ID, o.id, req.tenant.id]);
    await q('DELETE FROM plan_asignaciones WHERE tenant_id=$1 AND ot_id=$2 AND linea_id=$3 AND dia >= $4', [req.tenant.id, String(req.params.ref), String(req.params.linea), hoyMad()]).catch(() => {});
    return { ok: true };
  });

  // Cerrar (entregada) o anular una OT de la app
  for (const accion of ['cerrar', 'anular']) app.post('/api/ots-app/:ref/' + accion, pre, async (req, reply) => {
    if (!puedeCrear(req.user.permisos)) return sinPermiso(reply);
    const o = await otApp(req.tenant.id, req.params.ref);
    if (!o || o.estado !== 'abierta') return reply.code(404).send({ ok: false, error: 'Esa OT de la app no está abierta' });
    const anular = accion === 'anular';
    // situaciones nuevas (01/12/2026): al cerrar se dice cómo (entregado, no vino, presupuesto no aceptado) y, si hace falta, por qué
    const cierre = anular ? '' : (['entregado', 'no_vino', 'no_aceptado'].includes((req.body || {}).cierre) ? req.body.cierre : 'entregado');
    await q(`UPDATE ots SET estado=$1, salida=CASE WHEN $1='cerrada' THEN now() ELSE salida END, observaciones_internas=trim(observaciones_internas || ' ' || $2), cierre=$4, cierre_motivo=$5, modificado_en=now() WHERE id=$3`,
      [anular ? 'anulada' : 'cerrada', anular ? '[Anulada: ' + txt((req.body || {}).motivo, 200) + ']' : '', o.id, cierre, anular ? '' : txt((req.body || {}).motivo, 300)]);
    await q(`INSERT INTO ot_situaciones_log(tenant_id, ot_id, ot_num, matricula, sit_antes, sit_nueva, user_id) VALUES ($1,$2,$3,'',$4,NULL,$5)`, [req.tenant.id, String(req.params.ref), numOT(o), o.situacion, req.user.id]).catch(() => {});
    await auditar(req.tenant.id, req.user.id, anular ? 'ot_app_anular' : 'ot_app_cerrar', { ot: numOT(o), cierre });
    return { ok: true, msg: anular ? 'OT anulada' : ({ entregado: 'OT cerrada: entregado', no_vino: 'OT cerrada: no vino', no_aceptado: 'OT cerrada: presupuesto no aceptado' })[cierre] };
  });
}

// Quita el aviso «📅 Cita del asistente por confirmar» de una OT (la cita ya está confirmada por oficina o por el cliente)
export async function cerrarAvisoCita(tenantId, ref, por) {
  return q(`UPDATE avisos SET estado='hecho', resuelto_por=$3, resuelto_en=now(), updated_at=now() WHERE tenant_id=$1 AND ref=$2 AND estado <> 'hecho'`,
    [tenantId, 'auto:cita-asistente:' + String(ref), String(por || 'Cita confirmada').slice(0, 80)]);
}
// Al arrancar: los que siguen pendientes con la cita ya confirmada (03) o la OT cerrada
export async function limpiarAvisosCita(tenant) {
  const sit = ((tenant.config || {}).taller || {}).situaciones || {};
  const conf = Object.keys(sit).filter(k => /^03(?!\d)/.test(String((sit[k] || [''])[0]).trim()));
  const r = await q(`UPDATE avisos a SET estado='hecho', resuelto_por='Cita ya confirmada', resuelto_en=now(), updated_at=now()
    FROM ots o WHERE a.tenant_id=$1 AND a.estado <> 'hecho' AND a.ref LIKE 'auto:cita-asistente:%' AND o.tenant_id=a.tenant_id AND o.origen='app'
      AND o.id = (substring(a.ref from 'auto:cita-asistente:(\\d+)')::bigint - 900000000)::int AND (o.estado <> 'abierta' OR o.situacion = ANY($2))`, [tenant.id, conf]);
  return r.rowCount || 0;
}
