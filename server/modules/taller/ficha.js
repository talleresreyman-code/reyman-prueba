// Ficha completa del coche y del cliente para la OT (y la pre-OT): datos del cliente, vehículo, titulares, visitas,
// materiales usados en ese coche y próxima revisión. Lee las tablas propias que rellena el importador de GemiCar.
// Permisos:
//  · ver la ficha: quien ve la OT (taller.ver_todo o taller.mis_coches)
//  · nombre del cliente: taller.ver_clientes
//  · móvil, teléfono, correo, dirección y NIF: taller.docs_enviar (oficina y administración)
//  · importes: economia.ver (como los recambios)
import { all, one } from '../../db.js';
import { requiere } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { proximaRevision } from './mantenimiento.js';
import { normMatricula } from './importador.js';

const MAX_VISITAS = 60, MAX_MATERIALES = 150;

export async function fichaOT(tenantId, { ot, matricula }, permisos) {
  const verCli = tiene(permisos, 'taller.ver_clientes');
  const verContacto = tiene(permisos, 'taller.docs_enviar');
  const precios = tiene(permisos, 'economia.ver');

  // La OT en las tablas propias (por el id de GemiCar) y su coche; si no está, el coche por matrícula
  // las OT creadas en la app llevan idOT = 900000000 + id (ots-app.js)
  const o = !ot ? null : Number(ot) >= 900000000 ? await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [tenantId, Number(ot) - 900000000])
    : await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [tenantId, String(ot)]);
  let v = null;
  if (o && o.vehiculo_id) v = await one('SELECT * FROM vehiculos WHERE id=$1 AND tenant_id=$2', [o.vehiculo_id, tenantId]);
  if (!v && matricula) {
    const m = normMatricula(matricula).matricula;
    if (m) v = await one('SELECT * FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND fusionado_en IS NULL AND baja_en IS NULL', [tenantId, m]);
  }
  while (v && v.fusionado_en) v = await one('SELECT * FROM vehiculos WHERE id=$1', [v.fusionado_en]);
  if (!v) return { ok: true, encontrado: false };

  const marca = v.marca_id ? await one('SELECT nombre FROM marcas WHERE id=$1', [v.marca_id]) : null;
  const ex = v.datos_extra || {};
  const vehiculo = {
    id: v.id, matricula: v.matricula, bastidor: v.bastidor, marca: marca ? marca.nombre : '', modelo: v.modelo, combustible: v.combustible,
    fecha_matriculacion: v.fecha_matriculacion, km_ultimo: v.km_ultimo, km_fecha: v.km_fecha, ultima_itv: v.ultima_itv,
    version: v.version || '', motor_codigo: v.motor_codigo || '', color: ex.color || '', motor: ex.motor || v.motor_codigo || '', llave: ex.llave || '', radio: ex.radio || '', neumaticos: ex.neumaticos || '',
    revisar: ex.revisar || []
  };

  // Titulares (actuales primero) y el cliente de la ficha: el de la OT o el titular actual
  const tit = await all(`SELECT vc.papel, vc.desde, vc.hasta, c.id, c.codigo, c.nombre, c.tipo FROM vehiculo_clientes vc JOIN clientes c ON c.id=vc.cliente_id
    WHERE vc.tenant_id=$1 AND vc.vehiculo_id=$2 ORDER BY (vc.hasta IS NULL) DESC, vc.hasta DESC NULLS FIRST, vc.id DESC`, [tenantId, v.id]);
  let cid = (o && o.cliente_id) || (tit.find(t => !t.hasta && t.tipo !== 'sin_identificar') || tit[0] || {}).id || null;
  let cliente = null;
  if (cid && verCli) {
    let c = await one('SELECT * FROM clientes WHERE id=$1 AND tenant_id=$2', [cid, tenantId]);
    while (c && c.fusionado_en) c = await one('SELECT * FROM clientes WHERE id=$1', [c.fusionado_en]);
    if (c) {
      const est = await one(`SELECT count(*)::int AS visitas, min(entrada) AS primera, max(entrada) AS ultima FROM ots WHERE tenant_id=$1 AND cliente_id=$2`, [tenantId, c.id]);
      const coches = await all(`SELECT DISTINCT v.matricula, m.nombre AS marca, v.modelo FROM vehiculo_clientes vc JOIN vehiculos v ON v.id=vc.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
        WHERE vc.tenant_id=$1 AND vc.cliente_id=$2 AND vc.hasta IS NULL AND v.fusionado_en IS NULL AND v.id <> $3 ORDER BY v.matricula LIMIT 30`, [tenantId, c.id, v.id]);
      cliente = {
        codigo: c.codigo, nombre: c.nombre, tipo: c.tipo, bloqueado: c.bloqueado, motivo_bloqueo: c.motivo_bloqueo,
        factura_agrupada: c.factura_agrupada, alta: c.alta_en, visitas: est.visitas, primera: est.primera, ultima: est.ultima,
        otros_coches: c.tipo === 'sin_identificar' ? [] : coches, observaciones: c.observaciones,
        // tipo de cliente para las ofertas del catálogo (particular, empresa, flota, taller…)
        id: c.id, segmento: c.segmento || '',
        // condiciones especiales (precio hora y descuentos propios)
        condiciones: c.condiciones || {}
      };
      if (verContacto) {
        Object.assign(cliente, { nif: c.nif, nif_tipo: c.nif_tipo, nif_estado: c.nif_estado, movil: c.movil, telefono: c.telefono, email: c.email,
          direccion: [c.direccion, [c.cp, c.poblacion].filter(Boolean).join(' '), c.provincia].filter(Boolean).join(', '), forma_pago: c.forma_pago });
        cliente.contactos = await all("SELECT nombre, cargo, movil, telefono, email FROM cliente_contactos WHERE tenant_id=$1 AND cliente_id=$2 AND baja_en IS NULL", [tenantId, c.id]);
      }
    }
  }

  // Visitas al taller de este coche (todas sus OT), con trabajos y, si se puede, importe
  const visitas = await all(`SELECT o.id, o.origen_id, o.serie, o.numero, o.entrada, o.km, o.averia, o.estado, o.situacion,
      (SELECT string_agg(t.descripcion, ' · ' ORDER BY t.orden DESC, t.id) FROM ot_trabajos t WHERE t.ot_id=o.id AND t.estado <> 'anulado') AS trabajos,
      (SELECT count(*)::int FROM ot_lineas l WHERE l.ot_id=o.id AND l.baja_en IS NULL) AS lineas,
      (SELECT round(sum(l.unidades * l.precio_cent * (1 - l.dto_pct / 100)))::bigint FROM ot_lineas l WHERE l.ot_id=o.id AND l.baja_en IS NULL) AS importe_cent
    FROM ots o WHERE o.tenant_id=$1 AND o.vehiculo_id=$2 ORDER BY o.entrada DESC NULLS LAST, o.numero DESC LIMIT ${MAX_VISITAS}`, [tenantId, v.id]);
  const total = await one('SELECT count(*)::int AS n FROM ots WHERE tenant_id=$1 AND vehiculo_id=$2', [tenantId, v.id]);

  // Materiales usados en el coche: por referencia (o descripción), cuántas veces, la última con fecha, km y OT
  const materiales = await all(`SELECT COALESCE(NULLIF(l.referencia,''), '') AS referencia, max(l.descripcion) AS descripcion,
      count(DISTINCT l.ot_id)::int AS veces, sum(l.unidades) AS unidades,
      (array_agg(o.entrada ORDER BY o.entrada DESC NULLS LAST))[1] AS ultima,
      (array_agg(o.km ORDER BY o.entrada DESC NULLS LAST))[1] AS km,
      (array_agg(o.numero ORDER BY o.entrada DESC NULLS LAST))[1] AS ot,
      (array_agg(l.precio_cent ORDER BY o.entrada DESC NULLS LAST))[1] AS precio_cent
    FROM ot_lineas l JOIN ots o ON o.id=l.ot_id
    WHERE l.tenant_id=$1 AND o.vehiculo_id=$2 AND l.tipo='material' AND l.baja_en IS NULL AND l.unidades > 0
      AND l.descripcion !~* '^(SIGAUS|SIGNUS|NFU|ECOTASA|GFEI|GESTION DE RESIDUOS)'
    GROUP BY COALESCE(NULLIF(l.referencia,''), ''), CASE WHEN l.referencia = '' THEN l.descripcion ELSE '' END
    ORDER BY ultima DESC NULLS LAST LIMIT ${MAX_MATERIALES}`, [tenantId, v.id]);

  // Próxima revisión (del historial de revisiones de la supervisión de mantenimientos)
  let revision = null;
  const hr = await one('SELECT lineas FROM vehiculo_revisiones WHERE tenant_id=$1 AND matricula=$2', [tenantId, v.matricula]);
  if (hr && Array.isArray(hr.lineas) && hr.lineas.length) { try { revision = proximaRevision(hr.lineas); } catch (e) { revision = null; } }

  const sinPrecio = x => { if (!precios) { delete x.importe_cent; delete x.precio_cent; } return x; };
  return {
    ok: true, encontrado: true, precios, contacto: verContacto,
    vehiculo, titulares: verCli ? tit.map(t => ({ nombre: t.nombre, codigo: t.codigo, papel: t.papel, actual: !t.hasta, hasta: t.hasta })) : [],
    cliente, revision,
    visitas: visitas.map(x => sinPrecio({ ...x, numero: (x.serie && x.serie !== 'A' ? x.serie + '-' : '') + x.numero, esta: !!(o && x.id === o.id) })),
    visitas_total: total.n,
    materiales: materiales.map(sinPrecio)
  };
}

export function registrarFicha(app) {
  // Historial del coche por matrícula, sin OT abierta (avisos de revisión, ITV…): el mismo contenido que la ficha
  app.get('/api/vehiculos/historial', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const mat = String((req.query || {}).mat || '').trim();
    if (!mat) return reply.code(400).send({ ok: false, error: 'Falta la matrícula' });
    return fichaOT(req.tenant.id, { ot: null, matricula: mat }, p);
  });
  app.get('/api/taller/:ot/ficha', { preHandler: requiere() }, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.ver_todo') && !tiene(p, 'taller.mis_coches')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    return fichaOT(req.tenant.id, { ot: req.params.ot, matricula: (req.query || {}).mat }, p);
  });
}
