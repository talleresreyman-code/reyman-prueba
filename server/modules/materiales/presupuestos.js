import crypto from 'node:crypto';
// Materiales · fase 4 (18/11/2026, migración 069): presupuesto rápido con el catálogo y las tarifas de marcas.
// El presupuesto se sigue haciendo en GemiCar: aquí se prepara en un momento (sin dar de alta artículos) y se pasa a GemiCar
// con el PDF importable (formato GT Estimate, gt.js). Reglas de José: MAYÚSCULAS sin acentos, material a PVP al cliente,
// la diagnosis siempre se cobra (su línea no se quita sin administración), mano de obra a su precio hora con su descuento.
// Permisos: materiales.ver (ver), materiales.gestionar (hacer y cambiar), admin.taller (quitar la diagnosis).
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from '../taller/routes.js';
import { tiposDe, deTarifaACatalogo, enlazar, codigoMaterial } from './importador.js';
import { generarGT, hayPlantilla, asciiUp } from './gt.js';

export const PRESUPUESTO_BASE = { precioHora: 62.80, dtoMO: 10, dtoAceites: 10, dtoConsumibles: 10, diagnosis: 'DIAGNOS', validezDias: 12, codigoMO: 'MO', margenObjetivo: 35, margenMinimo: 20 };
export const configPresupuesto = tenant => Object.assign({}, PRESUPUESTO_BASE,
  Object.fromEntries(Object.entries(((tenant && tenant.config) || {}).presupuestoRapido || {}).filter(([, v]) => v != null && v !== '')));
const e = c => c == null ? null : Math.round(Number(c)) / 100;
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
const esDiag = (l, cfg) => asciiUp(l.desc).includes(asciiUp(cfg.diagnosis || 'DIAGNOS'));
const ot = (a = 'o') => `CASE WHEN ${a}.serie <> 'A' THEN ${a}.serie || '-' ELSE '' END || ${a}.numero`;

// Limpia las líneas que manda la pantalla
export function limpiarLineas(lineas) {
  return (Array.isArray(lineas) ? lineas : []).slice(0, 200).map(l => {
    const tipo = ['material', 'mo', 'libre'].includes(l.tipo) ? l.tipo : 'material';
    return { tipo, ref: tipo === 'mo' ? '' : codigoMaterial(l.ref).slice(0, 40), desc: asciiUp(l.desc).slice(0, 200), uds: r2(num(l.uds) || (tipo === 'mo' ? 0 : 1)),
      precio: r2(num(l.precio)), dto: Math.min(100, Math.max(0, r2(num(l.dto)))), iva: l.iva == null || l.iva === '' ? 21 : num(l.iva),
      material_id: /^\d+$/.test(String(l.material_id || '')) ? Number(l.material_id) : null, tarifa_id: /^\d+$/.test(String(l.tarifa_id || '')) ? Number(l.tarifa_id) : null,
      // trabajo del catálogo y código MO de su familia (para el albarán de GemiCar)
      uid: /^[A-Za-z0-9]{1,20}$/.test(String(l.uid || '')) ? String(l.uid) : Math.random().toString(36).slice(2, 10),   // para su trabajo en la OT
      ...(l.auto ? { auto: true, de: String(l.de || '').slice(0, 20) } : {}),   // línea añadida sola por un artículo asociado (SIGAUS…)
      ...(/^\d+$/.test(String(l.trabajo_id || '')) ? { trabajo_id: Number(l.trabajo_id) } : {}), ...(tipo === 'mo' && l.codigo_mo ? { codigo_mo: asciiUp(l.codigo_mo).replace(/\s/g, '').slice(0, 25) } : {}) };
  }).filter(l => l.desc || l.ref);
}
export function totales(lineas) {
  let base = 0, iva = 0, material = 0, mo = 0, pvp = 0;
  for (const l of lineas) {
    const imp = r2(l.uds * l.precio * (1 - l.dto / 100));
    base += imp; iva += imp * l.iva / 100; pvp += r2(l.uds * l.precio);
    if (l.tipo === 'mo') mo += imp; else material += imp;
  }
  return { material: r2(material), manoObra: r2(mo), base: r2(base), iva: r2(iva), total: r2(base + iva), pvp: r2(pvp) };
}
function salida(p) {
  return { id: Number(p.id), numero: p.numero, otId: p.ot_id ? Number(p.ot_id) : null, otRef: p.ot_ref || '', ot: p.ot_num, matricula: p.matricula, vehiculo: p.vehiculo, vin: p.vin, km: p.km,
    titulo: p.titulo, lineas: p.lineas, notas: p.notas, estado: p.estado, totales: totales(p.lineas || []), creadoPor: p.quien || '', creado: p.creado_en, modificado: p.modificado_en,
    anulado: p.anulado_en ? { en: p.anulado_en, motivo: p.anulado_motivo } : null,
    fechaPrevista: p.fecha_prevista ? (p.fecha_prevista instanceof Date ? p.fecha_prevista.toLocaleDateString('en-CA') : String(p.fecha_prevista).slice(0, 10)) : '',
    respuesta: { estado: p.respuesta || 'pendiente', en: p.respuesta_en || null, quien: p.quien_resp || '', nota: p.respuesta_nota || '', firmada: !!p.respuesta_firma, firmante: p.respuesta_firmante || '',
      noAceptadas: ((p.respuesta_evidencia || {}).no_aceptadas || []).map(String), motivos: (p.respuesta_evidencia || {}).motivos || {} } };
}

export function registrarPresupuestos(app) {
  const ver = { preHandler: requiere('materiales.ver') };
  const gest = { preHandler: requiere('materiales.gestionar') };

  app.get('/api/materiales/presupuestos', ver, async req => {
    const t = req.tenant.id, qs = req.query || {}, cfg = configPresupuesto(req.tenant);
    const par = [t]; let w = '';
    const txt = String(qs.q || '').trim();
    if (txt) { par.push('%' + txt.replace(/[%_]/g, '') + '%'); w = ` AND (p.matricula ILIKE $2 OR p.ot_num ILIKE $2 OR p.titulo ILIKE $2 OR p.numero::text ILIKE $2 OR p.vehiculo ILIKE $2)`; }
    if (qs.anulados !== '1') w += " AND p.estado <> 'anulado'";
    if (/^\d+$/.test(String(qs.otId || ''))) { par.push(Number(qs.otId)); w += ' AND p.ot_id=$' + par.length; }
    const r = await all(`SELECT p.*, u.nombre AS quien, ur.nombre AS quien_resp FROM presupuestos_rapidos p LEFT JOIN users u ON u.id=p.creado_por LEFT JOIN users ur ON ur.id=p.respuesta_por WHERE p.tenant_id=$1${w} ORDER BY p.creado_en DESC LIMIT 100`, par);
    const tipos = await tiposDe(pool, t);
    const { configDocumentos } = await import('../archivo/molde.js');
    return { ok: true, config: { precioHora: cfg.precioHora, dtoMO: cfg.dtoMO, dtoAceites: cfg.dtoAceites, dtoConsumibles: cfg.dtoConsumibles, diagnosis: cfg.diagnosis }, condiciones: configDocumentos(req.tenant).condicionesPresupuesto || '',
      gt: hayPlantilla(), gemicarApagado: await (await import('../taller/routes.js')).gemicarApagado(req.tenant.id), puede: { gestionar: tiene(req.user.permisos, 'materiales.gestionar'), quitarDiagnosis: tiene(req.user.permisos, 'admin.taller') },
      tipos: tipos.map(x => ({ id: x.id, clave: x.clave })), presupuestos: r.map(salida) };
  });

  // Condiciones especiales del cliente de la OT (precio hora y descuentos propios) para el editor
  app.get('/api/materiales/presupuestos/condiciones', ver, async req => {
    const qs = req.query || {}, t = req.tenant.id;
    const { condicionesDeOT, condicionesDeOtId } = await import('../taller/condiciones.js');
    const cond = qs.otId ? await condicionesDeOtId(t, String(qs.otId)).catch(() => null) : qs.ot ? await condicionesDeOT(t, String(qs.ot)).catch(() => null) : null;
    return { ok: true, condiciones: cond };
  });

  // OT para elegir (abiertas o de los últimos 60 días)
  app.get('/api/materiales/presupuestos/ots', ver, async req => {
    const t = req.tenant.id, txt = String((req.query || {}).q || '').trim().toUpperCase().replace(/[\s-]/g, '');
    if (txt.length < 2) return { ok: true, ots: [] };
    const verCli = tiene(req.user.permisos, 'taller.ver_clientes');
    const r = await all(`SELECT o.id, ${ot()} AS ot, o.estado, o.km, o.entrada, v.matricula, v.bastidor, trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,'')) AS vehiculo, c.nombre AS cliente
      FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id LEFT JOIN clientes c ON c.id=o.cliente_id
      WHERE o.tenant_id=$1 AND (o.estado='abierta' OR o.entrada >= now() - interval '60 days') AND (o.numero::text LIKE $2 OR replace(coalesce(v.matricula,''),'-','') LIKE $2)
      ORDER BY (o.estado='abierta') DESC, o.entrada DESC NULLS LAST LIMIT 15`, [t, '%' + txt + '%']);
    return { ok: true, ots: r.map(x => ({ id: Number(x.id), ot: x.ot, abierta: x.estado === 'abierta', km: x.km, matricula: x.matricula || '', vin: x.bastidor || '', vehiculo: x.vehiculo || '', cliente: verCli ? x.cliente || '' : '' })) };
  });

  app.get('/api/materiales/presupuestos/:id(^\\d+$)', ver, async (req, reply) => {
    const p = await one(`SELECT p.*, u.nombre AS quien, ur.nombre AS quien_resp,
        (SELECT CASE WHEN o.origen='app' THEN (900000000 + o.id)::text ELSE o.origen_id END FROM ots o WHERE o.id=p.ot_id) AS ot_ref
      FROM presupuestos_rapidos p LEFT JOIN users u ON u.id=p.creado_por LEFT JOIN users ur ON ur.id=p.respuesta_por WHERE p.tenant_id=$1 AND p.id=$2`, [req.tenant.id, req.params.id]);
    if (!p) return reply.code(404).send({ ok: false, error: 'No existe ese presupuesto' });
    // entrega prevista de la OT: el PDF la usa si el presupuesto no tiene la suya
    let fpOT = '';
    if (p.ot_id) {
      const ot = await one('SELECT prevista, origen_id FROM ots WHERE id=$1 AND tenant_id=$2', [p.ot_id, req.tenant.id]).catch(() => null);
      if (ot && ot.prevista) fpOT = new Date(ot.prevista).toISOString().slice(0, 10);
      else if (ot) { const ab = (((await dataset(req.tenant.id, 'ots_abiertas')) || {}).filas || []).find(o => String(o.idOT) === String(ot.origen_id)); const f = String((ab && ab.FechaPrevistaEntrega) || '').slice(0, 10); if (/^\d{4}-\d\d-\d\d$/.test(f) && !f.startsWith('1900')) fpOT = f; }
    }
    return { ok: true, presupuesto: { ...salida(p), fechaPrevistaOT: fpOT } };
  });

  async function guardar(req, reply, id) {
    const t = req.tenant.id, b = req.body || {}, cfg = configPresupuesto(req.tenant);
    let lineas = limpiarLineas(b.lineas);
    if (!lineas.length) return reply.code(400).send({ ok: false, error: 'Añade alguna línea' });
    lineas = await (await import('./asociados.js')).conAsociados(t, lineas);   // tasas como SIGAUS con la misma cantidad
    let prev = null;
    if (id) {
      prev = await one('SELECT * FROM presupuestos_rapidos WHERE tenant_id=$1 AND id=$2', [t, id]);
      if (!prev) return reply.code(404).send({ ok: false, error: 'No existe ese presupuesto' });
      if (prev.estado === 'anulado') return reply.code(409).send({ ok: false, error: 'Está anulado' });
      // la diagnosis siempre se cobra: quitarla solo con administración
      if ((prev.lineas || []).some(l => esDiag(l, cfg)) && !lineas.some(l => esDiag(l, cfg)) && !tiene(req.user.permisos, 'admin.taller'))
        return reply.code(409).send({ ok: false, error: 'La diagnosis siempre se cobra: solo administración puede quitar esa línea' });
    }
    // Cambiar lo que se presupuesta (líneas, cantidades o precios) es una versión nueva: el enlace enviado deja de valer y, si ya estaba
    // aceptado, vuelve a pendiente y el cliente tiene que aceptarlo otra vez (la aceptación anterior queda guardada con su versión)
    const huellaL = ls => JSON.stringify((ls || []).filter(l => !l.auto).map(l => [l.tipo, String(l.ref || ''), String(l.desc || ''), Number(l.uds) || 0, Number(l.precio) || 0, Number(l.dto) || 0]));
    const cambiaLineas = !!prev && huellaL(prev.lineas) !== huellaL(lineas);
    // 25/11/2026 (José): aceptado = bloqueado. Solo administración puede cambiarlo (versión nueva, el cliente lo vuelve a aceptar)
    if (cambiaLineas && prev.respuesta === 'aceptado' && !tiene(req.user.permisos, 'admin.taller'))
      return reply.code(409).send({ ok: false, error: 'Este presupuesto está ACEPTADO por el cliente y no se puede cambiar. Si hace falta algo más, haz una ampliación («Comunicar al cliente») o un presupuesto nuevo.' });
    if (cambiaLineas && prev.respuesta === 'aceptado' && !b.confirmarCambio)
      return reply.code(409).send({ ok: false, confirmar: true, error: 'Este presupuesto ya está aceptado por el cliente. Si cambias las líneas es una versión nueva: queda pendiente y el cliente tiene que volver a aceptarlo (la aceptación anterior queda guardada). ¿Seguir?' });
    // OT elegida: matrícula, vehículo, bastidor y km de la ficha
    let o = null;
    if (/^\d+$/.test(String(b.otId || ''))) {
      o = await one(`SELECT o.id, ${ot()} AS ot, o.km, v.matricula, v.bastidor, trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,'')) AS vehiculo
        FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id WHERE o.tenant_id=$1 AND o.id=$2`, [t, b.otId]);
      if (!o) return reply.code(400).send({ ok: false, error: 'No encuentro esa OT' });
    }
    // las piezas de tarifa pasan al catálogo
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const deTarifa = lineas.filter(l => l.tarifa_id && !l.material_id).map(l => l.tarifa_id);
      if (deTarifa.length) {
        const cods = (await c.query('SELECT id, codigo FROM materiales_tarifa WHERE tenant_id=$1 AND id = ANY($2)', [t, deTarifa])).rows;
        await deTarifaACatalogo(c, t, { ids: deTarifa });
        const mats = (await c.query('SELECT id, codigo FROM materiales WHERE tenant_id=$1 AND codigo = ANY($2)', [t, cods.map(x => x.codigo)])).rows;
        const porCod = new Map(mats.map(m => [m.codigo, Number(m.id)])), porTar = new Map(cods.map(x => [Number(x.id), x.codigo]));
        lineas = lineas.map(l => l.tarifa_id && !l.material_id ? { ...l, material_id: porCod.get(porTar.get(l.tarifa_id)) || null } : l);
        await enlazar(c, t);
      }
      lineas = lineas.map(({ tarifa_id, ...l }) => l);
      const tot = totales(lineas);
      const datos = [o ? o.id : null, o ? o.ot : String(b.ot || '').slice(0, 20), asciiUp(o ? o.matricula || b.matricula : b.matricula).replace(/[\s-]/g, '').slice(0, 15),
        asciiUp(o && o.vehiculo ? o.vehiculo : b.vehiculo).slice(0, 80), asciiUp(o && o.bastidor ? o.bastidor : b.vin).slice(0, 17),
        o && o.km > 1 ? o.km : (parseInt(b.km, 10) || null), String(b.titulo || '').trim().slice(0, 120), JSON.stringify(lineas), Math.round(tot.base * 100), Math.round(tot.total * 100), String(b.notas || '').slice(0, 2000)];
      let r;
      // Dos personas con el mismo presupuesto abierto: si ha cambiado desde que lo abriste, no se pisa (05/12/2026)
      if (id && b.modificado && !isNaN(Date.parse(b.modificado))) {
        const v = (await c.query("SELECT date_trunc('milliseconds', modificado_en) = $3::timestamptz AS igual FROM presupuestos_rapidos WHERE tenant_id=$1 AND id=$2 FOR UPDATE", [t, id, new Date(b.modificado).toISOString()])).rows[0];
        if (v && !v.igual) {
          await c.query('ROLLBACK');
          return reply.code(409).send({ ok: false, cambiado: true, error: 'Otra persona ha cambiado este presupuesto mientras lo tenías abierto. Tus cambios de ahora NO se han guardado: vuelve a abrirlo para ver lo último y repítelos.' });
        }
      }
      if (id) r = (await c.query(`UPDATE presupuestos_rapidos SET ot_id=$3, ot_num=$4, matricula=$5, vehiculo=$6, vin=$7, km=$8, titulo=$9, lineas=$10, base_cent=$11, total_cent=$12, notas=$13, modificado_en=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING id`, [t, id, ...datos])).rows[0];
      else {
        await c.query('SELECT pg_advisory_xact_lock($1)', [880000 + t]);
        // Ajustes → Series y numeración: el siguiente PRE puede seguir al último de GemiCar
        const preSig = Number(((req.tenant.config || {}).numeracion || {}).preSiguiente) || 0;
        const n0 = (await c.query('SELECT COALESCE(max(numero),0)+1 AS n FROM presupuestos_rapidos WHERE tenant_id=$1', [t])).rows[0].n;
        const n = Math.max(Number(n0) || 1, preSig);
        r = (await c.query(`INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, ot_num, matricula, vehiculo, vin, km, titulo, lineas, base_cent, total_cent, notas, creado_por)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, [t, n, ...datos, req.user.id])).rows[0];
      }
      if (b.fechaPrevista !== undefined) await c.query('UPDATE presupuestos_rapidos SET fecha_prevista=$3 WHERE tenant_id=$1 AND id=$2', [t, r.id, /^\d{4}-\d\d-\d\d$/.test(String(b.fechaPrevista || '')) ? b.fechaPrevista : null]);
      if (cambiaLineas) {
        await c.query(`UPDATE presupuesto_aceptaciones SET estado='sustituido' WHERE tenant_id=$1 AND pres_id=$2 AND estado='pendiente'`, [t, r.id]);
        if (prev.respuesta === 'aceptado') await c.query(`UPDATE presupuestos_rapidos SET respuesta='pendiente', respuesta_en=NULL, respuesta_por=NULL, respuesta_firma='', respuesta_firmante='', respuesta_evidencia='{}',
            respuesta_nota=$3 WHERE tenant_id=$1 AND id=$2`, [t, r.id, 'Versión nueva: se cambió después de aceptarlo (' + new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }) + '); hay que volver a aceptarlo']);
      }
      await c.query('COMMIT');
      await auditar(t, req.user.id, id ? 'presupuesto_rapido_cambiar' : 'presupuesto_rapido_alta', { id: Number(r.id), lineas: lineas.length, base: tot.base });
      // sus líneas de mano de obra, como trabajos de la OT (si es de la app) para poder fichar
      await (await import('../taller/trabajos-pre.js')).trabajosDesdePresupuesto(t, Number(r.id)).catch(e => req.log.error(e, 'trabajos del presupuesto'));
      // copia en PDF (archivo de la app y carpeta del cliente): si falta la fecha prevista, aún no se puede sacar
      import('../archivo/documentos.js').then(m => m.emitirPresupuesto(req.tenant, req.user, Number(r.id))).catch(() => {});
      return { ok: true, id: Number(r.id) };
    } catch (err) { await c.query('ROLLBACK').catch(() => {}); throw err; } finally { c.release(); }
  }
  app.post('/api/materiales/presupuestos', gest, (req, reply) => guardar(req, reply, null));
  app.put('/api/materiales/presupuestos/:id(^\\d+$)', gest, (req, reply) => guardar(req, reply, +req.params.id));

  app.post('/api/materiales/presupuestos/:id(^\\d+$)/estado', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    if (!['pasado', 'borrador', 'anulado'].includes(b.estado)) return reply.code(400).send({ ok: false, error: 'Estado no válido' });
    if (b.estado === 'anulado' && !String(b.motivo || '').trim()) return reply.code(400).send({ ok: false, error: 'Pon el motivo' });
    const r = await one(`UPDATE presupuestos_rapidos SET estado=$3, anulado_en=CASE WHEN $3='anulado' THEN now() ELSE NULL END, anulado_motivo=CASE WHEN $3='anulado' THEN $4 ELSE '' END, modificado_en=now()
      WHERE tenant_id=$1 AND id=$2 RETURNING id`, [t, req.params.id, b.estado, String(b.motivo || '').slice(0, 300)]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe ese presupuesto' });
    await auditar(t, req.user.id, 'presupuesto_rapido_estado', { id: +req.params.id, estado: b.estado });
    await (await import('../taller/trabajos-pre.js')).trabajosDesdePresupuesto(t, Number(req.params.id)).catch(() => {});
    return { ok: true };
  });

  // Respuesta del cliente: aceptado / rechazado / pendiente (oficina lo apunta; el albarán usa el aceptado)
  app.post('/api/materiales/presupuestos/:id(^\\d+$)/respuesta', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    if (!['pendiente', 'aceptado', 'rechazado'].includes(b.respuesta)) return reply.code(400).send({ ok: false, error: 'Respuesta no válida' });
    const nota = String(b.nota || '').trim().slice(0, 500);
    // firma del cliente en la pantalla al aceptar (opcional: también se puede apuntar una aceptación por teléfono con su nota)
    const firma = b.respuesta === 'aceptado' && typeof b.firma === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.firma) && b.firma.length < 400000 ? b.firma : '';
    const firmante = firma ? String(b.firmante || '').trim().slice(0, 120) : '';
    if (firma && !firmante) return reply.code(400).send({ ok: false, error: 'Pon el nombre de quien firma' });
    if (firma && b.acepto !== true) return reply.code(400).send({ ok: false, error: 'Falta marcar «He leído y acepto el presupuesto y sus condiciones»' });
    const evid = firma ? { firmado_en: new Date().toISOString(), firmante, firma_sha256: crypto.createHash('sha256').update(firma).digest('hex'), ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60), dispositivo: String(req.headers['user-agent'] || '').slice(0, 200), recibe: req.user.id } : {};
    // 30/11/2026: aceptado en parte desde la app: las líneas que el cliente no acepta (uid) y por qué. No pasan al albarán ni a Trabajos.
    const pAnt = await one('SELECT lineas, sin_trabajo FROM presupuestos_rapidos WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    const uids = new Set(((pAnt && pAnt.lineas) || []).map(l => String(l.uid || '')).filter(Boolean));
    const noAcep = b.respuesta === 'aceptado' && Array.isArray(b.noAceptadas) ? [...new Set(b.noAceptadas.map(String).filter(u => uids.has(u)))] : [];
    if (noAcep.length && noAcep.length >= uids.size) return reply.code(400).send({ ok: false, error: 'Si no acepta ninguna línea, marca «No lo acepta»' });
    if (noAcep.length) { evid.no_aceptadas = noAcep; evid.motivos = Object.fromEntries(noAcep.map(u => [u, String(((b.motivos || {})[u]) || '').trim().slice(0, 200)])); }
    const sinT = noAcep.length ? [...new Set([...((pAnt && Array.isArray(pAnt.sin_trabajo)) ? pAnt.sin_trabajo.map(String) : []), ...noAcep])] : null;
    const r = await one(`UPDATE presupuestos_rapidos SET respuesta=$3, respuesta_en=CASE WHEN $3='pendiente' THEN NULL ELSE now() END, respuesta_por=CASE WHEN $3='pendiente' THEN NULL ELSE $4::int END,
      respuesta_nota=$5, respuesta_firma=$6, respuesta_firmante=$7, respuesta_evidencia=$8, sin_trabajo=COALESCE($9::jsonb, sin_trabajo), modificado_en=now() WHERE tenant_id=$1 AND id=$2 AND estado <> 'anulado' RETURNING id, numero, ot_id`, [t, req.params.id, b.respuesta, req.user.id, nota, firma, firmante, evid, sinT ? JSON.stringify(sinT) : null]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe ese presupuesto o está anulado' });
    await auditar(t, req.user.id, 'presupuesto_rapido_respuesta', { id: +req.params.id, respuesta: b.respuesta, nota, firmado: !!firma, firma_sha256: evid.firma_sha256 || '', ...(noAcep.length ? { no_aceptadas: noAcep } : {}) });
    // respondido en la app: el enlace que tuviera el cliente deja de valer
    if (b.respuesta !== 'pendiente') await q(`UPDATE presupuesto_aceptaciones SET estado='sustituido' WHERE tenant_id=$1 AND pres_id=$2 AND estado='pendiente'`, [t, Number(req.params.id)]).catch(() => {});
    await (await import('../taller/trabajos-pre.js')).trabajosDesdePresupuesto(t, Number(req.params.id)).catch(() => {});
    // aceptado: material que falta pedir, hueco propuesto y paso de situación (aviso con los siguientes pasos)
    if (b.respuesta === 'aceptado') {
      await (await import('../taller/aceptacion.js')).registrarAceptacionTaller(req.tenant, req.user, Number(req.params.id), { firma, firmante: firmante || String(b.firmante || ''), nota, acepto: b.acepto === true,
        ip: evid.ip || String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(), navegador: String(req.headers['user-agent'] || '') }).catch(e => req.log.error(e, 'registro de la aceptación'));
      await (await import('../taller/tras-aceptar.js')).despuesDeAceptar(t, Number(req.params.id)).catch(e => req.log.error(e, 'tras aceptar'));
    }
    return { ok: true };
  });

  // PDF importable en GemiCar: ?modo=completo | piezas
  app.get('/api/materiales/presupuestos/:id(^\\d+$)/gt.pdf', ver, async (req, reply) => {
    const t = req.tenant.id;
    if (!hayPlantilla()) return reply.code(503).send({ ok: false, error: 'Falta la plantilla GT en el servidor (server/assets/gt/plantilla_gt.pdf)' });
    const p = await one('SELECT * FROM presupuestos_rapidos WHERE tenant_id=$1 AND id=$2', [t, req.params.id]);
    if (!p) return reply.code(404).send({ ok: false, error: 'No existe ese presupuesto' });
    const soloPiezas = (req.query || {}).modo === 'piezas';
    const ahora = new Date(), fecha = ahora.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).replace(',', '');
    const lineas = p.lineas || [];
    // A PVP, sin descuentos (GemiCar no importa bien los descuentos del PDF)
    const piezas = lineas.filter(l => l.tipo !== 'mo').map(l => ({ ref: l.ref || '', desc: l.desc, uds: l.uds || 1, precio: l.precio }));
    const mo = soloPiezas ? [] : lineas.filter(l => l.tipo === 'mo' && l.uds > 0).map(l => ({ desc: l.desc, horas: l.uds, precio: l.precio, tipo: 'T1' }));
    const d = { num: String(ahora.getFullYear()) + String(p.numero).padStart(9, '0'), fecha_alta: fecha, fecha_calc: fecha, modelo: p.vehiculo || '', matricula: p.matricula || '',
      vin: p.vin || '', cum: '', km: p.km ? Number(p.km).toLocaleString('es-ES') : '', cambio: '', motor: '', num_serie: '', fecha_tarifa: fecha.slice(0, 10), piezas, mano_obra: mo };
    let pdf;
    try { pdf = await generarGT(d); } catch (err) { req.log.error(err); return reply.code(500).send({ ok: false, error: 'No se pudo generar el PDF: ' + err.message }); }
    await auditar(t, req.user.id, 'presupuesto_rapido_gt', { id: Number(p.id), modo: soloPiezas ? 'piezas' : 'completo' });
    const nombre = 'GT_' + (p.ot_num || 'PRE' + p.numero).replace(/[^\w-]/g, '') + (soloPiezas ? '_PIEZAS' : '') + '.pdf';
    return reply.type('application/pdf').header('Content-Disposition', `attachment; filename="${nombre}"`).send(pdf);
  });
}
