// Caja de efectivo del taller (17/11/2026, migración 060; dos cajas desde la 066, 18/11/2026): el cajón del taller (fondo fijo
// para cambio y compras pequeñas) y el efectivo del taller en casa de José (caja.casa), con traspasos entre ellas.
// Entradas (cobros en efectivo de recibos de GemiCar u otras), salidas (pagos en efectivo a proveedores y gastos con ticket),
// ingresos al banco (se unen solos con el «Ingreso en efectivo» del extracto) y arqueos (conteo de billetes y monedas).
// Nada se borra: un apunte mal hecho se anula con motivo (caja.corregir). Lo cobrado o pagado aquí cuenta como hecho en la app
// y sale en Banco → «Para GemiCar» para marcarlo allí (GemiCar es solo lectura).
import { all, one, q, pool } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';

export const modulo = { id: 'caja', titulo: 'Caja', icono: 'cash', orden: 26, menu: true, permisos: ['caja.ver'] };

const e = c => Math.round(Number(c || 0)) / 100;
const cent = v => Math.round((Number(String(v).replace(',', '.')) || 0) * 100);
export const BILLETES = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1]; // céntimos
export const CATEGORIAS_CAJA = ['Cobro de factura', 'Venta sin factura', 'Pago a proveedor', 'Gasolina / gasoil', 'Comida / bebida', 'Material de oficina', 'Limpieza', 'Correos / mensajería',
  'Propina / gratificación', 'Otros gastos', 'Ingreso al banco', 'Retirada del banco', 'Cambio / fondo de caja', 'Otros'];
const SIGNO = { entrada: 1, retirada_banco: 1, salida: -1, ingreso_banco: -1, traspaso: -1 };
const libreCobro = `NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)`;
const librePago = `NOT EXISTS (SELECT 1 FROM banco_enlaces be WHERE be.pago_id=g.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL)`;

// Las dos cajas del taller (se crean si faltan, para los talleres nuevos)
export async function cajasDe(t) {
  let cs = await all('SELECT * FROM cajas WHERE tenant_id=$1 AND activo ORDER BY (tipo=\'casa\'), id', [t]);
  if (cs.length < 2) {
    await q(`INSERT INTO cajas(tenant_id, tipo, nombre, fondo_cent) VALUES ($1,'taller','Cajón del taller',10000), ($1,'casa','Efectivo del taller en casa',0) ON CONFLICT DO NOTHING`, [t]);
    cs = await all('SELECT * FROM cajas WHERE tenant_id=$1 AND activo ORDER BY (tipo=\'casa\'), id', [t]);
  }
  return cs;
}
const visible = (perm, c) => c.tipo === 'casa' ? tiene(perm, 'caja.casa') : tiene(perm, 'caja.ver');

// Lo que debería haber en una caja: su último arqueo + lo apuntado después (los traspasos que llegan suman)
export async function saldoDe(t, cajaId) {
  const a = await one('SELECT fecha, contado_cent FROM caja_arqueos WHERE tenant_id=$1 AND caja_id=$2 ORDER BY fecha DESC, id DESC LIMIT 1', [t, cajaId]);
  const m = await one(`SELECT COALESCE(sum(CASE WHEN caja_destino_id=$2 THEN importe_cent WHEN tipo IN ('entrada','retirada_banco') THEN importe_cent ELSE -importe_cent END),0)::bigint AS s
    FROM caja_movimientos WHERE tenant_id=$1 AND anulado_en IS NULL AND (caja_id=$2 OR caja_destino_id=$2) ${a ? 'AND fecha > $3' : ''}`, a ? [t, cajaId, a.fecha] : [t, cajaId]);
  return { teorico_cent: Number(a ? a.contado_cent : 0) + Number(m.s), arqueo: a ? { fecha: a.fecha, contado: e(a.contado_cent) } : null };
}
// Todo el efectivo del taller (las dos cajas): lo usa Tesorería
export async function saldoCaja(t) {
  let total = 0;
  for (const c of await cajasDe(t)) total += (await saldoDe(t, c.id)).teorico_cent;
  return { teorico_cent: total };
}

export function registrar(app) {
  const ver = { preHandler: requiere('caja.ver') };
  const apuntar = { preHandler: requiere('caja.apuntar') };

  async function cajaDe(req, id) {
    const cs = await cajasDe(req.tenant.id);
    const c = id ? cs.find(x => x.id === Number(id)) : cs.find(x => x.tipo === 'taller');
    return c && visible(req.user.permisos, c) ? { c, cs } : { c: null, cs };
  }

  app.get('/api/caja', ver, async (req, reply) => {
    const t = req.tenant.id, x = req.query || {}, p = req.user.permisos;
    const { c, cs } = await cajaDe(req, x.caja);
    if (!c) return reply.code(403).send({ ok: false, error: 'No puedes ver esa caja' });
    const dias = Math.min(366, Math.max(1, Number(x.dias) || 31));
    const s = await saldoDe(t, c.id);
    const movs = await all(`SELECT k.id, k.fecha, k.tipo, k.concepto, k.categoria, k.importe_cent, k.cobro_id, k.pago_id, k.banco_mov_id, (k.ticket IS NOT NULL) AS ticket, k.caja_id, k.caja_destino_id,
        k.anulado_en, k.anulado_motivo, u.nombre AS quien, ua.nombre AS anulado_por
      FROM caja_movimientos k LEFT JOIN users u ON u.id=k.user_id LEFT JOIN users ua ON ua.id=k.anulado_por
      WHERE k.tenant_id=$1 AND (k.caja_id=$3 OR k.caja_destino_id=$3) AND k.fecha >= now() - ($2 || ' days')::interval ORDER BY k.fecha DESC, k.id DESC LIMIT 500`, [t, String(dias), c.id]);
    const arqueos = await all(`SELECT a.id, a.fecha, a.contado_cent, a.teorico_cent, a.diferencia_cent, a.nota, u.nombre AS quien FROM caja_arqueos a LEFT JOIN users u ON u.id=a.user_id
      WHERE a.tenant_id=$1 AND a.caja_id=$2 ORDER BY a.fecha DESC LIMIT 20`, [t, c.id]);
    const hoy = await one(`SELECT COALESCE(sum(importe_cent) FILTER (WHERE tipo='entrada' AND caja_id=$2),0)::bigint AS entradas, COALESCE(sum(importe_cent) FILTER (WHERE tipo='salida' AND caja_id=$2),0)::bigint AS salidas,
      COALESCE(sum(importe_cent) FILTER (WHERE tipo='ingreso_banco' AND caja_id=$2),0)::bigint AS al_banco FROM caja_movimientos
      WHERE tenant_id=$1 AND anulado_en IS NULL AND (fecha AT TIME ZONE 'Europe/Madrid')::date = (now() AT TIME ZONE 'Europe/Madrid')::date`, [t, c.id]);
    const nombre = new Map(cs.map(k => [k.id, k.nombre]));
    const vis = cs.filter(k => visible(p, k));
    const saldos = {}; for (const k of vis) saldos[k.id] = e((await saldoDe(t, k.id)).teorico_cent);
    const fondo = e(c.fondo_cent), casa = cs.find(k => k.tipo === 'casa');
    return { ok: true, caja: { id: c.id, tipo: c.tipo, nombre: c.nombre }, cajas: vis.map(k => ({ id: k.id, tipo: k.tipo, nombre: k.nombre, saldo: saldos[k.id] })),
      saldo: e(s.teorico_cent), fondo, paraBanco: Math.max(0, Math.round((e(s.teorico_cent) - fondo) * 100) / 100), ultimoArqueo: s.arqueo, hoy: { entradas: e(hoy.entradas), salidas: e(hoy.salidas), alBanco: e(hoy.al_banco) },
      movimientos: movs.map(m => {
        const llega = m.tipo === 'traspaso' && m.caja_destino_id === c.id;
        return { id: Number(m.id), fecha: m.fecha, tipo: m.tipo, concepto: m.concepto || (m.tipo === 'traspaso' ? (llega ? 'Traspaso desde ' + nombre.get(m.caja_id) : 'Traspaso a ' + nombre.get(m.caja_destino_id)) : ''), categoria: m.categoria,
          importe: e(m.importe_cent) * (llega ? 1 : SIGNO[m.tipo]), cobro: !!m.cobro_id, pago: !!m.pago_id, llega,
          enBanco: !!m.banco_mov_id, ticket: m.ticket, quien: m.quien || '', anulado: m.anulado_en ? { motivo: m.anulado_motivo, por: m.anulado_por || '' } : null };
      }),
      arqueos: arqueos.map(a => ({ id: Number(a.id), fecha: a.fecha, contado: e(a.contado_cent), teorico: e(a.teorico_cent), diferencia: e(a.diferencia_cent), nota: a.nota, quien: a.quien || '' })),
      categorias: CATEGORIAS_CAJA, billetes: BILLETES,
      puede: { apuntar: tiene(p, 'caja.apuntar') && (c.tipo !== 'casa' || tiene(p, 'caja.casa')), corregir: tiene(p, 'caja.corregir'), casa: tiene(p, 'caja.casa') && !!casa, fondo: tiene(p, 'caja.casa') || tiene(p, 'admin.taller') } };
  });

  // Fondo fijo y nombre de una caja
  app.put('/api/caja/cajas/:id', ver, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'caja.casa') && !tiene(p, 'admin.taller')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const b = req.body || {}, fondo = cent(b.fondo);
    if (fondo < 0 || fondo > 1000000) return reply.code(400).send({ ok: false, error: 'Fondo no válido' });
    const r = await one(`UPDATE cajas SET fondo_cent=$3, nombre=COALESCE(NULLIF($4,''), nombre) WHERE tenant_id=$1 AND id=$2 RETURNING id`, [req.tenant.id, Number(req.params.id), fondo, String(b.nombre || '').trim().slice(0, 60)]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    await auditar(req.tenant.id, req.user.id, 'caja_fondo', { caja: r.id, fondo: e(fondo) });
    return { ok: true };
  });

  // Recibos de clientes pendientes (para cobrarlos en efectivo) y pagos a proveedores pendientes (para pagarlos en efectivo)
  app.get('/api/caja/pendientes', apuntar, async req => {
    const t = req.tenant.id, x = req.query || {}, qs = String(x.q || '').trim().toUpperCase();
    if (x.tipo === 'pago') {
      const rs = await all(`SELECT g.id, pv.nombre, f.ref_proveedor, g.vencimiento, g.importe_cent FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
        WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND NOT g.pagado AND ${librePago} AND ($2 = '' OR pv.nombre LIKE '%'||$2||'%' OR f.ref_proveedor LIKE '%'||$2||'%')
        ORDER BY g.vencimiento DESC NULLS LAST LIMIT 40`, [t, qs]);
      return { ok: true, lista: rs.map(r => ({ id: r.id, texto: (r.nombre || '') + (r.ref_proveedor ? ' · fra. ' + r.ref_proveedor : ''), fecha: r.vencimiento, importe: e(r.importe_cent) })) };
    }
    const rs = await all(`SELECT r.id, r.cliente, r.serie, r.factura, r.vencimiento, r.importe_cent, r.forma_pago, v.matricula FROM cobros_cliente r
      LEFT JOIN ots o ON o.tenant_id=r.tenant_id AND o.origen='gemicar' AND o.origen_id=r.ot_ref LEFT JOIN vehiculos v ON v.id=o.vehiculo_id
      WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND NOT r.pagado AND ${libreCobro} AND ($2 = '' OR r.cliente LIKE '%'||$2||'%' OR r.factura LIKE '%'||$2||'%' OR replace(v.matricula,' ','') LIKE '%'||replace($2,' ','')||'%')
      ORDER BY (r.forma_pago LIKE '%EFECT%' OR r.forma_pago LIKE '%CONTADO%') DESC, r.vencimiento DESC NULLS LAST LIMIT 40`, [t, qs]);
    return { ok: true, lista: rs.map(r => ({ id: r.id, texto: (r.cliente || '') + (r.factura ? ' · fra. ' + (r.serie ? r.serie + '/' : '') + r.factura : '') + (r.matricula ? ' · ' + r.matricula : ''), forma: r.forma_pago, fecha: r.vencimiento, importe: e(r.importe_cent) })) };
  });

  app.post('/api/caja/movimientos', { preHandler: requiere('caja.apuntar'), bodyLimit: 3 * 1024 * 1024 }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const tipo = String(b.tipo || '');
    if (!SIGNO[tipo]) return reply.code(400).send({ ok: false, error: 'Tipo no válido' });
    const { c: caja, cs } = await cajaDe(req, b.caja);
    if (!caja) return reply.code(403).send({ ok: false, error: 'No puedes apuntar en esa caja' });
    let destino = null;
    if (tipo === 'traspaso') {
      if (!tiene(req.user.permisos, 'caja.casa')) return reply.code(403).send({ ok: false, error: 'Solo dirección traspasa dinero entre cajas' });
      destino = cs.find(k => k.id === Number(b.destino) && k.id !== caja.id) || cs.find(k => k.id !== caja.id);
      if (!destino) return reply.code(400).send({ ok: false, error: 'No hay otra caja' });
    }
    let importe = cent(b.importe), concepto = String(b.concepto || '').trim().slice(0, 300), categoria = String(b.categoria || '').slice(0, 60);
    let cobro = null, pago = null;
    if (b.cobro_id) {
      if (tipo !== 'entrada') return reply.code(400).send({ ok: false, error: 'Un cobro es una entrada' });
      cobro = await one(`SELECT r.* FROM cobros_cliente r WHERE r.tenant_id=$1 AND r.id=$2 AND r.baja_en IS NULL AND NOT r.pagado AND ${libreCobro}`, [t, Number(b.cobro_id)]);
      if (!cobro) return reply.code(400).send({ ok: false, error: 'Ese recibo ya está cobrado' });
      if (!importe) importe = Number(cobro.importe_cent);
      // 05/12/2026: se puede cobrar una parte (el recibo se parte al guardar); más de lo que queda, no
      if (importe > Number(cobro.importe_cent)) return reply.code(400).send({ ok: false, error: 'Del recibo quedan ' + e(cobro.importe_cent).toFixed(2).replace('.', ',') + ' €: no se puede cobrar más' });
      concepto = concepto || ('Cobro ' + cobro.cliente + (cobro.factura ? ' · fra. ' + cobro.factura : ''));
      categoria = 'Cobro de factura';
    }
    if (b.pago_id) {
      if (tipo !== 'salida') return reply.code(400).send({ ok: false, error: 'Un pago es una salida' });
      pago = await one(`SELECT g.*, pv.nombre FROM pagos_proveedor g LEFT JOIN proveedores pv ON pv.id=g.proveedor_id WHERE g.tenant_id=$1 AND g.id=$2 AND g.baja_en IS NULL AND NOT g.pagado AND ${librePago}`, [t, Number(b.pago_id)]);
      if (!pago) return reply.code(400).send({ ok: false, error: 'Ese pago ya está hecho' });
      if (!importe) importe = Number(pago.importe_cent);
      concepto = concepto || ('Pago ' + (pago.nombre || 'proveedor'));
      categoria = 'Pago a proveedor';
    }
    if (tipo === 'ingreso_banco') categoria = 'Ingreso al banco';
    if (tipo === 'retirada_banco') categoria = 'Retirada del banco';
    if (tipo === 'traspaso') categoria = 'Traspaso entre cajas';
    if (!(importe > 0)) return reply.code(400).send({ ok: false, error: 'Pon el importe' });
    if (importe > 5000000) return reply.code(400).send({ ok: false, error: 'Importe demasiado alto' });
    if (!concepto && !categoria) return reply.code(400).send({ ok: false, error: 'Pon qué es' });
    if (tipo === 'salida' || tipo === 'ingreso_banco' || tipo === 'traspaso') {
      const s = await saldoDe(t, caja.id);
      if (importe > s.teorico_cent && !b.forzar) return reply.code(409).send({ ok: false, error: 'En caja debería haber ' + e(s.teorico_cent).toFixed(2).replace('.', ',') + ' €. Haz un arqueo o confirma.', confirmar: true });
    }
    let ticket = null, ticketTipo = '';
    if (b.ticket) {
      const m = String(b.ticket).match(/^data:(image\/(?:jpeg|png));base64,(.+)$/);
      if (!m) return reply.code(400).send({ ok: false, error: 'El ticket tiene que ser una foto' });
      ticket = Buffer.from(m[2], 'base64'); ticketTipo = m[1];
      if (ticket.length > 1.5 * 1024 * 1024) return reply.code(400).send({ ok: false, error: 'La foto es muy grande' });
    }
    // con recibo, en una sola transacción: el recibo sigue libre (si no, otro lo cobró a la vez) y, si se cobra una parte, se parte en dos:
    // este queda por lo cobrado (ya cobrado en la caja) y uno nuevo pendiente por lo que falta (origen_id «…:r<apunte>»)
    const c = await pool.connect();
    let r;
    try {
      await c.query('BEGIN');
      if (cobro && !(await c.query(`SELECT 1 FROM cobros_cliente r WHERE r.id=$1 AND r.importe_cent=$2 AND NOT r.pagado AND ${libreCobro} FOR UPDATE`, [cobro.id, cobro.importe_cent])).rowCount)
        throw Object.assign(new Error('Ese recibo ya está cobrado'), { code: 400 });
      r = (await c.query(`INSERT INTO caja_movimientos(tenant_id, tipo, concepto, categoria, importe_cent, cobro_id, pago_id, ticket, ticket_tipo, user_id, caja_id, caja_destino_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [t, tipo, concepto, categoria, importe, cobro ? cobro.id : null, pago ? pago.id : null, ticket, ticketTipo, req.user.id, caja.id, destino ? destino.id : null])).rows[0];
      if (cobro && importe < Number(cobro.importe_cent)) {
        await c.query('UPDATE cobros_cliente SET importe_cent=$2 WHERE id=$1', [cobro.id, importe]);
        await c.query(`INSERT INTO cobros_cliente(tenant_id, origen, origen_id, numero, serie, factura, ot_ref, cliente_codigo, cliente, emision, vencimiento, importe_cent, forma_pago)
          SELECT tenant_id, origen, origen_id || ':r' || $2, numero, serie, factura, ot_ref, cliente_codigo, cliente, emision, vencimiento, $3, forma_pago FROM cobros_cliente WHERE id=$1`,
          [cobro.id, r.id, Number(cobro.importe_cent) - importe]);
      }
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      if (err.code === 400) return reply.code(400).send({ ok: false, error: err.message });
      throw err;
    } finally { c.release(); }
    await auditar(t, req.user.id, 'caja_apunte', { id: Number(r.id), caja: caja.nombre, tipo, importe: e(importe), concepto });
    return { ok: true, id: Number(r.id) };
  });

  app.get('/api/caja/movimientos/:id/ticket', ver, async (req, reply) => {
    const r = await one(`SELECT k.ticket, k.ticket_tipo, c.tipo FROM caja_movimientos k LEFT JOIN cajas c ON c.id=k.caja_id WHERE k.tenant_id=$1 AND k.id=$2 AND k.ticket IS NOT NULL`, [req.tenant.id, Number(req.params.id) || 0]);
    if (r && r.tipo === 'casa' && !tiene(req.user.permisos, 'caja.casa')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    if (!r) return reply.code(404).send({ ok: false, error: 'Sin ticket' });
    reply.header('Cache-Control', 'private, max-age=86400').type(r.ticket_tipo || 'image/jpeg');
    return r.ticket;
  });

  app.post('/api/caja/movimientos/:id/anular', { preHandler: requiere('caja.corregir') }, async (req, reply) => {
    const t = req.tenant.id, motivo = String((req.body || {}).motivo || '').trim();
    if (motivo.length < 3) return reply.code(400).send({ ok: false, error: 'Pon el motivo' });
    const k = await one('SELECT banco_mov_id FROM caja_movimientos WHERE tenant_id=$1 AND id=$2 AND anulado_en IS NULL', [t, Number(req.params.id) || 0]);
    if (!k) return reply.code(404).send({ ok: false, error: 'No existe o ya está anulado' });
    await q('UPDATE caja_movimientos SET anulado_en=now(), anulado_por=$3, anulado_motivo=$4, banco_mov_id=NULL WHERE tenant_id=$1 AND id=$2', [t, Number(req.params.id), req.user.id, motivo.slice(0, 300)]);
    // si estaba unido a un ingreso del banco, ese movimiento vuelve a quedar por revisar
    if (k.banco_mov_id) await q("UPDATE banco_movimientos SET estado='pendiente', automatico=false WHERE id=$1 AND tenant_id=$2", [k.banco_mov_id, t]);
    await auditar(t, req.user.id, 'caja_anular', { id: Number(req.params.id), motivo });
    return { ok: true };
  });

  // Arqueo: {conteo: {céntimos de la pieza: unidades}} o {contado}
  app.post('/api/caja/arqueo', apuntar, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const conteo = {};
    let contado = 0;
    if (b.conteo && typeof b.conteo === 'object') {
      for (const v of BILLETES) { const n = Math.max(0, Math.floor(Number(b.conteo[v]) || 0)); if (n) { conteo[v] = n; contado += n * v; } }
    } else contado = cent(b.contado);
    if (contado < 0 || contado > 100000000) return reply.code(400).send({ ok: false, error: 'Conteo no válido' });
    const { c: caja } = await cajaDe(req, b.caja);
    if (!caja || (caja.tipo === 'casa' && !tiene(req.user.permisos, 'caja.casa'))) return reply.code(403).send({ ok: false, error: 'No puedes contar esa caja' });
    const s = await saldoDe(t, caja.id);
    const r = await one(`INSERT INTO caja_arqueos(tenant_id, conteo, contado_cent, teorico_cent, diferencia_cent, nota, user_id, caja_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [t, JSON.stringify(conteo), contado, s.teorico_cent, contado - s.teorico_cent, String(b.nota || '').slice(0, 500), req.user.id, caja.id]);
    await auditar(t, req.user.id, 'caja_arqueo', { caja: caja.nombre, contado: e(contado), teorico: e(s.teorico_cent) });
    return { ok: true, id: Number(r.id), contado: e(contado), teorico: e(s.teorico_cent), diferencia: e(contado - s.teorico_cent) };
  });
}
