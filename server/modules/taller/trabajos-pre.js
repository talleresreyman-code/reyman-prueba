// Trabajos de la OT desde su presupuesto (24/11/2026): cada línea de mano de obra de un presupuesto de la app (de una OT
// de la app o de GemiCar) ACEPTADO por el cliente aparece en la pestaña Trabajos (ot_trabajos, origen 'presupuesto',
// origen_id 'pre:<id>:<uid>') y se puede fichar. Si se quita la línea, el presupuesto vuelve a pendiente, se anula o se rechaza,
// el trabajo que aún estaba pendiente y sin fichar se anula. Las líneas en sin_trabajo (no aceptadas en el enlace o quitadas a
// mano desde la OT) no pasan.
// Las líneas con uid «w<id>» (trabajo de la app) o «g<idLinea>» (trabajo de GemiCar) ya existían en la OT y se añadieron al presupuesto: no se duplican.
import { one, q } from '../../db.js';

const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };

export async function trabajosDesdePresupuesto(tenantId, presId) {
  const p = await one('SELECT id, ot_id, lineas, estado, respuesta, sin_trabajo FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [presId, tenantId]);
  if (!p || !p.ot_id) return 0;
  const o = await one("SELECT id, origen, estado FROM ots WHERE id=$1 AND tenant_id=$2", [p.ot_id, tenantId]);
  if (!o || !['app', 'gemicar'].includes(o.origen) || o.estado !== 'abierta') return 0;
  // presupuestos de antes de esto: sus líneas de mano de obra reciben su uid una vez
  if ((p.lineas || []).some(l => l.tipo === 'mo' && !l.uid)) {
    p.lineas = p.lineas.map(l => l.tipo === 'mo' && !l.uid ? Object.assign({}, l, { uid: Math.random().toString(36).slice(2, 10) }) : l);
    await q('UPDATE presupuestos_rapidos SET lineas=$3 WHERE id=$1 AND tenant_id=$2', [p.id, tenantId, JSON.stringify(p.lineas)]);
  }
  const vivo = p.estado !== 'anulado' && p.respuesta === 'aceptado';
  const fuera = new Set((Array.isArray(p.sin_trabajo) ? p.sin_trabajo : []).map(String));
  const mo = vivo ? (p.lineas || []).filter(l => l.tipo === 'mo' && l.uid && !/^[wg]\d+$/.test(l.uid) && !fuera.has(String(l.uid))) : [];
  const claves = [];
  for (const l of mo) {
    const oid = 'pre:' + p.id + ':' + l.uid;
    claves.push(oid);
    await q(`INSERT INTO ot_trabajos(tenant_id, ot_id, trabajo_id, codigo, descripcion, minutos, orden, origen, origen_id)
      VALUES ($1,$2,$3,$4,$5,$6,(SELECT coalesce(max(orden),0)+1 FROM ot_trabajos WHERE ot_id=$2),'presupuesto',$7)
      ON CONFLICT (tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL
      DO UPDATE SET descripcion=EXCLUDED.descripcion, minutos=EXCLUDED.minutos, codigo=EXCLUDED.codigo,
        estado = CASE WHEN ot_trabajos.estado='anulado' THEN 'pendiente' ELSE ot_trabajos.estado END`,
      [tenantId, o.id, l.trabajo_id || null, String(l.codigo_mo || '').slice(0, 25), String(l.desc || 'MANO DE OBRA').slice(0, 200), Math.round(num(l.uds) * 60), oid]);
  }
  await q(`UPDATE ot_trabajos SET estado='anulado' WHERE tenant_id=$1 AND ot_id=$2 AND origen='presupuesto' AND origen_id LIKE $3 AND estado='pendiente' AND NOT (origen_id = ANY($4::text[]))
      AND NOT EXISTS (SELECT 1 FROM fichajes f WHERE f.tenant_id=$1 AND f.linea_id = (900000000 + ot_trabajos.id)::text AND NOT f.anulado)`,
    [tenantId, o.id, 'pre:' + p.id + ':%', claves]);
  return claves.length;
}

// Al arrancar: los presupuestos de las OT de la app abiertas (los hechos antes de esto)
export async function trabajosDeTodos() {
  const { all } = await import('../../db.js');
  for (const p of await all(`SELECT p.id, p.tenant_id FROM presupuestos_rapidos p JOIN ots o ON o.id=p.ot_id WHERE o.estado='abierta' AND p.estado <> 'anulado'`).catch(() => []))
    await trabajosDesdePresupuesto(p.tenant_id, p.id).catch(() => {});
}
