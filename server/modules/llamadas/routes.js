// 📞 Llamadas · el teléfono dentro de la app (28/11/2026, propuesta aprobada por José: lienzo «Teléfono en la App Reyman»).
// - Ventanita al sonar: cada sesión espera cambios en /api/llamadas/vivo (petición larga) y enseña lo de SU fijo.
// - Ficha de quien llama (/api/llamadas/ficha): cliente, coches, OT abiertas, último presupuesto, cobros pendientes e historial.
// - Órdenes al teléfono (contestar, colgar, pasar, no molestar): misma cola que «☎️ Desde el fijo» (llamadas_salientes.orden),
//   las hace telefono_app.ps1 v5 en OFICINA2 con la Action URI del Yealink.
// - Nota al colgar: «¿Qué quería?» queda en la llamada (llamadas_fijo) y, si se elige, como nota de la OT.
// - Pantalla Llamadas: estado de los fijos, números del día, por devolver y llamadas de hoy.
// Todo configurable en Llamadas → ⚙️ (tenants.config.telefonos.app, config.js). Permisos: taller.ver_clientes; configurar, admin.taller.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { BASE_ID } from '../taller/ots-app.js';
import { cfgApp, limpiar, ordenDe, teclaValida } from './config.js';
import { foto, esperarCambio, quienEs, numeroDe, olvidarColgada, fijosDe, estadoFijo } from './vivo.js';

export const modulo = { id: 'llamadas', titulo: 'Llamadas', corto: 'Llamadas', icono: 'phone', orden: 20.6, menu: true, permisos: ['taller.ver_clientes'] };

const refDe = o => o.origen === 'app' || !o.origen_id ? String(BASE_ID + Number(o.id)) : String(o.origen_id);
const numOt = o => (o.serie && o.serie !== 'APP' && o.serie !== 'A' ? o.serie + '-' : '') + o.numero;
const sitNombre = (tenant, cod) => ((((((tenant.config || {}).taller) || {}).situaciones) || {})[String(cod)] || [''])[0] || '';
const verReg = r => ({ id: Number(r.id), tipo: r.sentido, cuando: r.inicio, numero: r.numero, nombre: r.cliente || r.nombre || '', clienteId: r.cliente_id ? Number(r.cliente_id) : null,
  duracion: r.duracion_s == null ? null : Number(r.duracion_s), resultado: r.resultado, motivo: r.motivo || '', nota: r.nota || '', notaPor: r.nota_por || '', ot: r.ot_num || '', de: r.de || '' });

// Todo lo que se sabe de quien llama (según lo que el taller tenga activado en la ventana)
export async function fichaDe(tenant, numero) {
  const t = tenant.id, cfg = cfgApp(tenant), v = cfg.ventana;
  const quien = await quienEs(tenant, numero);
  const out = { numero, quien, coches: [], ots: [], presupuesto: null, cobros: null, historial: [] };
  const n9 = numero && !/^\d{3,6}$/.test(numero) ? numero.slice(-9) : '';
  const cid = quien.clienteId || null;
  if (cid) {
    const c = await one('SELECT codigo, alta_en, observaciones FROM clientes WHERE tenant_id=$1 AND id=$2', [t, cid]).catch(() => null);
    if (c) { out.quien.desde = c.alta_en || null; out.quien.observaciones = c.observaciones || ''; }
    if (v.coches) out.coches = (await all(`SELECT v.matricula, trim(coalesce(m.nombre,'') || ' ' || coalesce(v.modelo,'')) AS vehiculo, v.km_ultimo, v.ultima_itv
        FROM vehiculo_clientes vc JOIN vehiculos v ON v.id=vc.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
        WHERE vc.tenant_id=$1 AND vc.cliente_id=$2 AND vc.hasta IS NULL AND v.baja_en IS NULL AND v.fusionado_en IS NULL ORDER BY vc.desde DESC NULLS LAST, vc.id DESC LIMIT 6`, [t, cid]).catch(() => []))
      .map(x => ({ matricula: x.matricula, vehiculo: x.vehiculo || '', km: x.km_ultimo ? Number(x.km_ultimo) : null, itv: x.ultima_itv || null }));
    if (v.ots) out.ots = (await all(`SELECT o.id, o.origen, o.origen_id, o.serie, o.numero, o.entrada, o.prevista, o.situacion, o.averia, v.matricula
        FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id WHERE o.tenant_id=$1 AND o.cliente_id=$2 AND o.estado='abierta' ORDER BY o.entrada DESC NULLS LAST LIMIT 5`, [t, cid]).catch(() => []))
      .map(o => ({ ref: refDe(o), num: numOt(o), matricula: o.matricula || '', entrada: o.entrada, prevista: o.prevista, situacion: sitNombre(tenant, o.situacion), averia: o.averia || '' }));
    if (v.presupuesto) {
      const p = await one(`SELECT numero, creado_en, ot_num, ot_ref FROM documentos WHERE tenant_id=$1 AND cliente_id=$2 AND tipo='pre' AND borrado_en IS NULL ORDER BY creado_en DESC LIMIT 1`, [t, cid]).catch(() => null);
      if (p) {
        const a = p.ot_ref ? await one(`SELECT estado, total_cent FROM presupuesto_aceptaciones WHERE tenant_id=$1 AND ot_id=$2 ORDER BY id DESC LIMIT 1`, [t, p.ot_ref]).catch(() => null) : null;
        out.presupuesto = { numero: p.numero, fecha: p.creado_en, ot: p.ot_num || '', estado: a ? a.estado : '', total: a ? Number(a.total_cent) / 100 : null };
      }
    }
    if (v.cobros && c && c.codigo) {
      const r = await one(`SELECT count(*)::int AS n, coalesce(sum(importe_cent),0)::bigint AS cent, min(vencimiento) AS venc FROM cobros_cliente k
          WHERE k.tenant_id=$1 AND k.cliente_codigo=$2 AND NOT k.pagado AND k.baja_en IS NULL AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=k.id)`, [t, c.codigo]).catch(() => null);
      if (r && r.n) out.cobros = { n: r.n, total: Number(r.cent) / 100, vencimiento: r.venc };
    }
  }
  if (v.historial && (cid || n9)) {
    const habladas = await all(`SELECT l.*, u.nombre AS de FROM llamadas_fijo l LEFT JOIN users u ON u.id=l.user_id
        WHERE l.tenant_id=$1 AND (($2::int IS NOT NULL AND l.cliente_id=$2) OR ($3 <> '' AND right(l.numero,9)=$3)) AND l.fin IS NOT NULL ORDER BY l.inicio DESC LIMIT 8`, [t, cid, n9]).catch(() => []);
    const perdidas = await all(`SELECT * FROM llamadas WHERE tenant_id=$1 AND (($2::int IS NOT NULL AND cliente_id=$2) OR ($3 <> '' AND telefono=$3)) ORDER BY cuando DESC LIMIT 8`, [t, cid, n9]).catch(() => []);
    out.historial = habladas.map(verReg).concat(perdidas.map(l => ({ id: Number(l.id), tipo: 'perdida', cuando: l.cuando, numero: l.telefono, nombre: l.cliente || l.nombre || '',
      devuelta: l.devuelta_en ? { en: l.devuelta_en, por: l.devuelta_por } : null, nota: l.nota || '' })))
      .sort((a, b) => new Date(b.cuando) - new Date(a.cuando)).slice(0, 8);
  }
  return out;
}

export function registrar(app) {
  const pre = { preHandler: requiere() };
  const admin = { preHandler: requiere('admin.taller') };
  const veCli = req => tiene(req.user.permisos, 'taller.ver_clientes');

  // ---- en directo: espera hasta «espera» s a que cambie algo y contesta con lo que ve este usuario ----
  app.get('/api/llamadas/vivo', pre, async req => {
    const t = req.tenant, qs = req.query || {};
    if (req.user.tablet) return { ok: true, ver: 0, mio: null, otros: [] };
    await esperarCambio(t.id, Number(qs.ver) || 0, Math.min(Math.max(Number(qs.espera) || 0, 0), 30) * 1000);
    const cfg = cfgApp(t);
    const f = await foto(t, req.user.id, { verOtros: cfg.verOtrosFijos && veCli(req) });   // los mecánicos no ven los fijos de oficina
    return { ok: true, ...f, cfg: { activo: cfg.activo, posicion: cfg.posicion, sonido: cfg.sonido, ampliarSola: cfg.ampliarSola, notaAlColgar: cfg.notaAlColgar, notaMinSeg: cfg.notaMinSeg,
      motivos: cfg.motivos, botones: cfg.botones, destinos: cfg.destinos, ventana: cfg.ventana }, veCliente: veCli(req) };
  });

  // ---- ficha de quien llama ----
  app.get('/api/llamadas/ficha', pre, async (req, reply) => {
    if (!veCli(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const numero = numeroDe((req.query || {}).numero);
    return { ok: true, ...(await fichaDe(req.tenant, numero)) };
  });

  // ---- órdenes a MI teléfono: contestar, colgar, pasar a otro, no molestar ----
  app.post('/api/llamadas/orden', pre, async (req, reply) => {
    const t = req.tenant, b = req.body || {}, cfg = cfgApp(t);
    const f = await one('SELECT * FROM telefonos_fijos WHERE tenant_id=$1 AND user_id=$2 AND activo ORDER BY id LIMIT 1', [t.id, req.user.id]);
    if (!f) return reply.code(400).send({ ok: false, error: 'No tienes un teléfono fijo asignado' });
    const accion = String(b.accion || '');
    const boton = { contestar: 'contestar', colgar: 'colgar', pasar: 'pasar', noMolestarSi: 'noMolestar', noMolestarNo: 'noMolestar' }[accion];
    if (!boton) return reply.code(400).send({ ok: false, error: 'Orden no válida' });
    if (!cfg.botones[boton]) return reply.code(400).send({ ok: false, error: 'Ese botón está desactivado en la configuración' });
    let numero = '';
    if (accion === 'pasar') {
      numero = String(b.numero || '').replace(/[^\d*#+]/g, '').slice(0, 16);
      if (!numero) return reply.code(400).send({ ok: false, error: 'Falta a quién pasarla' });
    }
    const orden = ordenDe(cfg.teclas[accion], numero);
    // una orden anterior que no se ha hecho ya no vale
    await q("UPDATE llamadas_salientes SET estado='caducada' WHERE tenant_id=$1 AND telefono_id=$2 AND estado='pendiente' AND orden<>''", [t.id, f.id]);
    const s = await one(`INSERT INTO llamadas_salientes(tenant_id, telefono_id, user_id, numero, orden) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [t.id, f.id, req.user.id, numero, orden]);
    await auditar(t.id, req.user.id, 'telefono_orden', { id: Number(s.id), accion, numero, telefono: f.id });
    return { ok: true, id: Number(s.id) };
  });

  // ---- nota al colgar ----
  app.post('/api/llamadas/registro/:id(^\\d+$)/nota', pre, async (req, reply) => {
    const t = req.tenant, b = req.body || {}, id = Number(req.params.id);
    const r = await one('SELECT * FROM llamadas_fijo WHERE tenant_id=$1 AND id=$2', [t.id, id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe esa llamada' });
    if (Number(r.user_id) !== Number(req.user.id) && !veCli(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const motivo = String(b.motivo || '').trim().slice(0, 30), nota = String(b.nota || '').trim().slice(0, 500);
    if (!motivo && !nota) return reply.code(400).send({ ok: false, error: 'Escribe la nota o elige qué quería', campo: 'nota' });
    let ot = null;
    if (b.ot_ref) {
      const ref = String(b.ot_ref), oid = Number(ref) >= BASE_ID ? Number(ref) - BASE_ID : null;
      ot = await one(`SELECT o.id, o.origen, o.origen_id, o.serie, o.numero, v.matricula FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id
        WHERE o.tenant_id=$1 AND (o.id=$2 OR o.origen_id=$3) LIMIT 1`, [t.id, oid, ref]).catch(() => null);
      if (!ot) return reply.code(400).send({ ok: false, error: 'No existe esa OT' });
    }
    const otRef = ot ? refDe(ot) : '', otNum = ot ? numOt(ot) : '';
    await q(`UPDATE llamadas_fijo SET motivo=$3, nota=$4, nota_por=$5, ot_ref=$6, ot_num=$7 WHERE tenant_id=$1 AND id=$2`, [t.id, id, motivo, nota, req.user.nombre || '', otRef, otNum]);
    if (ot) {
      const quien = r.cliente || r.nombre || r.numero || 'número oculto';
      const txt = '📞 Llamada ' + (r.sentido === 'saliente' ? 'a ' : 'de ') + quien + (r.duracion_s ? ' (' + Math.ceil(r.duracion_s / 60) + ' min)' : '') + ': ' + [motivo, nota].filter(Boolean).join(' · ');
      await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [t.id, otRef, otNum, ot.matricula || '', req.user.id, txt.slice(0, 1000)]);
    }
    olvidarColgada(t.id, req.user.id, id);
    await auditar(t.id, req.user.id, 'llamada_nota', { id, ot: otNum || undefined });
    return { ok: true };
  });
  app.post('/api/llamadas/colgada/olvidar', pre, async req => { olvidarColgada(req.tenant.id, req.user.id, (req.body || {}).id); return { ok: true }; });

  // ---- pantalla Llamadas ----
  app.get('/api/llamadas/resumen', pre, async (req, reply) => {
    if (!veCli(req)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, dia = String((req.query || {}).dia || '').match(/^\d{4}-\d{2}-\d{2}$/) ? req.query.dia : null;
    const desde = `(coalesce($2::date, (now() AT TIME ZONE 'Europe/Madrid')::date)::timestamp AT TIME ZONE 'Europe/Madrid')`;
    const hoy = await all(`SELECT l.*, u.nombre AS de FROM llamadas_fijo l LEFT JOIN users u ON u.id=l.user_id WHERE l.tenant_id=$1 AND l.inicio >= ${desde} AND l.inicio < ${desde} + interval '1 day' ORDER BY l.inicio DESC LIMIT 300`, [t, dia]);
    const perd = await all(`SELECT * FROM llamadas WHERE tenant_id=$1 AND cuando >= ${desde} AND cuando < ${desde} + interval '1 day' ORDER BY cuando DESC LIMIT 300`, [t, dia]);
    // devueltas: cuánto se tardó de media (solo las de ese día ya devueltas)
    const dev = perd.filter(l => l.devuelta_en).map(l => (new Date(l.devuelta_en) - new Date(l.cuando)) / 60000).filter(m => m >= 0);
    const franjas = {};
    for (const l of perd) { const h = Number(new Date(l.cuando).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false })); franjas[h] = (franjas[h] || 0) + 1; }
    const peor = Object.entries(franjas).sort((a, b) => b[1] - a[1])[0];
    const pend = await all(`SELECT DISTINCT ON (coalesce(nullif(telefono,''), id::text)) *, count(*) OVER (PARTITION BY coalesce(nullif(telefono,''), id::text)) AS veces
        FROM llamadas WHERE tenant_id=$1 AND devuelta_en IS NULL AND cuando > now() - interval '30 days' ORDER BY coalesce(nullif(telefono,''), id::text), cuando DESC`, [t]);
    pend.sort((a, b) => new Date(b.cuando) - new Date(a.cuando));
    const fs = await fijosDe(t);
    return {
      ok: true,
      fijos: fs.map(f => { const s = estadoFijo(t, f.id); return { id: Number(f.id), nombre: f.nombre || '', de: f.de || '', estado: s.estado, dnd: !!s.dnd, desde: s.estado === 'libre' ? null : s.desde, quien: s.estado === 'libre' ? '' : ((s.quien && s.quien.nombre) || s.nombre || s.numero || '') }; }),
      numeros: { habladas: hoy.filter(l => l.resultado === 'hablada').length, salientes: hoy.filter(l => l.sentido === 'saliente').length, perdidas: perd.length,
        devueltasMin: dev.length ? Math.round(dev.reduce((a, b) => a + b, 0) / dev.length) : null, peorFranja: peor ? Number(peor[0]) : null, minutos: Math.round(hoy.reduce((a, l) => a + (l.duracion_s || 0), 0) / 60) },
      porDevolver: pend.map(l => ({ id: Number(l.id), cuando: l.cuando, telefono: l.telefono, nombre: l.cliente || l.nombre || '', clienteId: l.cliente_id ? Number(l.cliente_id) : null, matricula: l.matricula || '', veces: Number(l.veces) || 1, opcion: l.opcion || '' })),
      hoy: hoy.map(verReg).concat(perd.map(l => ({ id: Number(l.id), tipo: 'perdida', cuando: l.cuando, numero: l.telefono, nombre: l.cliente || l.nombre || '', clienteId: l.cliente_id ? Number(l.cliente_id) : null,
        devuelta: l.devuelta_en ? { en: l.devuelta_en, por: l.devuelta_por } : null }))).sort((a, b) => new Date(b.cuando) - new Date(a.cuando))
    };
  });

  // ---- configuración (administración) ----
  app.get('/api/llamadas/config', admin, async req => {
    const t = req.tenant, tel = ((t.config || {}).telefonos) || {};
    const host = String(req.headers.host || '').replace(/[^\w.:-]/g, '');
    const base = tel.agendaClave ? 'https://' + host + '/api/telefonos/evento?clave=' + tel.agendaClave + '&ip=$ip&num=$remote&nom=$display_remote&cid=$call_id&tipo=' : '';
    const urls = base ? [['Llamada entrante', 'entrante'], ['Llamada saliente', 'saliente'], ['Llamada establecida', 'establecida'], ['Llamada terminada', 'terminada'],
      ['Llamada perdida', 'perdida'], ['Responder a una nueva llamada entrante', 'contestada'], ['DND activado', 'dnd_si'], ['DND desactivado', 'dnd_no']].map(([evento, tipo]) => ({ evento, url: base + tipo })) : [];
    const fs = await fijosDe(t.id, true);
    return { ok: true, cfg: cfgApp(t), urls, fijos: fs.map(f => ({ id: Number(f.id), nombre: f.nombre, ip: f.ip, de: f.de || '' })),
      puente: await one(`SELECT max(enviado_en) AS en FROM llamadas_salientes WHERE tenant_id=$1 AND orden<>''`, [t.id]).then(x => x.en).catch(() => null) };
  });
  app.post('/api/llamadas/config', admin, async (req, reply) => {
    const b = (req.body || {}).cfg || {}, k = b.teclas || {};
    for (const [c, s] of Object.entries(k)) if (s && !teclaValida(s)) return reply.code(400).send({ ok: false, error: 'Las teclas de «' + c + '» no son válidas (separadas por ;)', campo: 'tecla_' + c });
    const cfg = limpiar(b);
    await q(`UPDATE tenants SET config = jsonb_set(coalesce(config,'{}'::jsonb), '{telefonos}', coalesce(config->'telefonos','{}'::jsonb) || jsonb_build_object('app', $2::jsonb)) WHERE id=$1`, [req.tenant.id, JSON.stringify(cfg)]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'telefono_app_config', { activo: cfg.activo, notaAlColgar: cfg.notaAlColgar, destinos: cfg.destinos.length });
    return { ok: true, cfg };
  });
}
