// Copia en la carpeta del cliente de OneDrive (24/11/2026). Desde que se trabaja solo con la app, conviven los dos sistemas:
// cada PRE, ALB, OR u hoja de entrega que emite la app se guarda también en 01_TALLERES REYMAN/<año>/CLIENTES/<cód>_<NOMBRE>,
// donde los buscan el informe con IA, el asistente de WhatsApp, Mi taller y el envío de documentos. Lo sube n8n
// («App Reyman · enviar documentos al cliente», acción «guardar»), que trae el PDF de la app. Nunca hace fallar la emisión.
// No se copian los re-dibujos de documentos de GemiCar (presupuesto_gc, factura_gc): GemiCar ya deja los suyos.
// 01/12/2026: también facturas (reales), ampliaciones y aceptaciones. El nombre no lleva la versión: cada versión nueva
// sustituye al archivo anterior en la carpeta (OneDrive guarda el historial de versiones), sin duplicados.
import { one } from '../../db.js';

const COPIAR = ['pre', 'alb', 'or', 'entrega', 'fact', 'ampl', 'acep'];
const NOMBRE = { pre: 'PRE', alb: 'ALB', or: 'OR', entrega: 'ENTREGA', fact: 'FACT', ampl: 'AMPL', acep: 'ACEPTACION' };

export function nombreEnCarpeta(doc) {
  const otDig = (String(doc.ot_num || '').match(/(\d{5,})\s*$/) || [])[1] || '';
  const num = String(doc.numero || doc.id).replace(new RegExp('^' + (NOMBRE[doc.tipo] || '') + '\\s+', 'i'), '');   // «ALB 12» → «12»
  // ampliaciones y aceptaciones: puede haber varias del mismo presupuesto → su número propio detrás
  const extra = /^(ampliacion|aceptacion):(\d+)$/.exec(String(doc.origen || ''));
  return ((NOMBRE[doc.tipo] || String(doc.tipo).toUpperCase()) + ' ' + num + (extra ? '-' + extra[2] : '') + (otDig ? ' OT ' + otDig : ''))
    .replace(/[\\/:*?"<>|#%]/g, '_').slice(0, 120) + '.pdf';
}

export async function copiarACarpeta(tenant, doc) {
  try {
    if (!((tenant.config || {}).n8n || {}).url) return { ok: false, omitido: true };
    if (!doc || !COPIAR.includes(doc.tipo) || /^(presupuesto_gc|factura_gc):/.test(String(doc.origen || ''))) return { ok: false, omitido: true };
    let cod = '', cliente = doc.cliente_nombre || '';
    if (doc.cliente_id) { const c = await one('SELECT codigo, nombre FROM clientes WHERE id=$1 AND tenant_id=$2', [doc.cliente_id, tenant.id]); if (c) { cod = c.codigo; cliente = c.nombre; } }
    // factura de la app: el cliente es el receptor de la factura
    const mf = /^fac:(\d+)$/.exec(String(doc.origen || ''));
    if (!cod && mf) {
      const { fac } = await import('../facturacion/base.js');
      const f = (await fac(tenant.id, c => c.q('SELECT receptor, entorno FROM fac_facturas WHERE id=$1 AND tenant_id=$2', [mf[1], tenant.id])).catch(() => []))[0];
      if (!f || f.entorno !== 'prod') return { ok: false, omitido: true };
      cod = String((f.receptor || {}).codigo || ''); cliente = cliente || (f.receptor || {}).nombre || '';
    }
    if (!cod && doc.ot_ref && /^9\d{8}$/.test(String(doc.ot_ref))) {
      const c = await one('SELECT c.codigo, c.nombre FROM ots o JOIN clientes c ON c.id=o.cliente_id WHERE o.tenant_id=$1 AND o.id=$2', [tenant.id, Number(doc.ot_ref) - 900000000]);
      if (c) { cod = c.codigo; cliente = cliente || c.nombre; }
    }
    if (!cod && doc.ot_ref) {
      const { dataset } = await import('../taller/routes.js');
      const o = (((await dataset(tenant.id, 'ots_abiertas')) || {}).filas || []).find(f => String(f.idOT) === String(doc.ot_ref));
      if (o) { cod = String(o.CodigoCliente || ''); cliente = cliente || o.NombreCliente || ''; }
    }
    cod = String(cod).trim();
    if (!/^\d+$/.test(cod)) return { ok: false, error: 'sin código de cliente numérico' };
    const { pedirDocs } = await import('../taller/routes.js');
    const r = await pedirDocs(tenant, { accion: 'guardar', cod_cliente: cod, cliente, documento_id: doc.id, filename: nombreEnCarpeta(doc) });
    const { registrar } = await import('./emitir.js');
    await registrar(tenant.id, doc.id, r.ok ? 'copiado_carpeta_cliente' : 'copia_carpeta_fallida', { canal: 'onedrive', datos: r.ok ? { carpeta: r.carpeta, nombre: r.nombre } : { error: r.error } }).catch(() => {});
    return r;
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

// Repaso (24/11/2026): las OT de la app de los últimos 60 días. Saca con el diseño de la app los documentos que falten
// (presupuestos con fecha prevista y albaranes ya creados en GemiCar; la OR y la hoja de entrega salen al firmarlas) y
// copia a la carpeta del cliente los que aún no estén. La carpeta se crea al subir el primero. Se puede repetir: lo ya
// copiado no se vuelve a copiar y emitir no saca versión nueva si nada cambió. Devuelve un resumen.
export async function repasarOtsApp(tenant, { dias = 60 } = {}) {
  const { all } = await import('../../db.js');
  const t = tenant.id, res = { ots: 0, emitidos: 0, copiados: 0, errores: [] };
  if (!((tenant.config || {}).n8n || {}).url) return Object.assign(res, { errores: ['n8n no está configurado'] });
  const ots = await all(`SELECT o.id, o.serie, o.numero FROM ots o WHERE o.tenant_id=$1 AND o.origen='app' AND NOT o.prueba
    AND coalesce(o.entrada, o.modificado_en) > now() - ($2 || ' days')::interval`, [t, dias]);
  const { emitirPresupuesto, emitirAlbaran } = await import('./documentos.js');
  for (const o of ots) {
    res.ots++;
    const ref = String(900000000 + o.id);
    for (const p of await all("SELECT id FROM presupuestos_rapidos WHERE tenant_id=$1 AND ot_id=$2 AND estado <> 'anulado'", [t, o.id]))
      try { const d = await emitirPresupuesto(tenant, null, p.id); if (d) res.emitidos++; } catch (e) { if (e.statusCode !== 400) res.errores.push('PRE ' + p.id + ': ' + e.message); }
    for (const g of await all("SELECT id FROM gemicar_albaranes WHERE tenant_id=$1 AND ot_ref=$2 AND estado='hecho'", [t, ref]))
      try { const d = await emitirAlbaran(tenant, null, g.id); if (d) res.emitidos++; } catch (e) { res.errores.push('ALB ' + g.id + ': ' + e.message); }
    const refs = await (await import('../admin/apagado-gemicar.js')).refsOT(t, ref);
    const docs = await all(`SELECT DISTINCT ON (d.origen) d.* FROM documentos d WHERE d.tenant_id=$1 AND d.ot_ref = ANY($2) AND d.tipo = ANY($3) AND d.borrado_en IS NULL
      ORDER BY d.origen, d.version DESC`, [t, refs, COPIAR]);
    for (const d of docs) {
      const ya = await one("SELECT 1 FROM documentos_registro WHERE documento_id=$1 AND evento='copiado_carpeta_cliente' LIMIT 1", [d.id]);
      if (ya) continue;
      const r = await copiarACarpeta(tenant, d);
      if (r.ok) res.copiados++; else if (!r.omitido) res.errores.push(nombreEnCarpeta(d) + ': ' + (r.error || 'error'));
    }
  }
  return res;
}

// Documentos de la app al día (01/12/2026): cada albarán y presupuesto de la app que se crea o se cambia se saca en PDF
// y se copia a la carpeta del cliente sin esperar a que alguien lo abra. emitir() no saca versión nueva si nada cambió,
// así que se puede repetir. Lo llama el servidor cada 3 minutos (lo que lleva 3 min sin cambios y sin PDF al día).
export async function documentosAlDia(tenant, { horas = 2 } = {}) {
  const { all } = await import('../../db.js');
  const t = tenant.id, res = { emitidos: 0, errores: [] };
  if (!((tenant.config || {}).n8n || {}).url) return res;
  const { emitirPresupuesto, emitirAlbaranApp } = await import('./documentos.js');
  // solo lo que lleva 3 min sin tocarse (el editor guarda solo cada segundo: no se saca un PDF por cada cambio)
  // y que no tiene ya su PDF sacado después del último cambio
  const sinPdf = (tabla, origen) => `SELECT x.id FROM ${tabla} x WHERE x.tenant_id=$1 AND x.estado <> 'anulado' AND x.modificado_en > now() - ($2 || ' hours')::interval
    AND x.modificado_en < now() - interval '3 minutes'
    AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d.tenant_id=x.tenant_id AND d.origen='${origen}:' || x.id AND d.creado_en >= x.modificado_en)`;
  for (const a of await all(sinPdf('albaranes_venta', 'albaran_app'), [t, horas]))
    try { const d = await emitirAlbaranApp(tenant, null, a.id); if (d) res.emitidos++; } catch (e) { res.errores.push('ALB ' + a.id + ': ' + e.message); }
  for (const p of await all(sinPdf('presupuestos_rapidos', 'presupuesto'), [t, horas]))
    try { const d = await emitirPresupuesto(tenant, null, p.id); if (d) res.emitidos++; } catch (e) { if (e.statusCode !== 400) res.errores.push('PRE ' + p.id + ': ' + e.message); }
  return res;
}
