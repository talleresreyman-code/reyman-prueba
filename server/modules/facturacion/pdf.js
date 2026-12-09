// Facturación · PDF de la factura (con el QR tributario y la leyenda VERI*FACTU) y JUSTIFICANTE PROVISIONAL si el proveedor no respondió.
// Producción: se guarda en el archivo de documentos (inalterable, a OneDrive cada noche) con origen fac:<id> / facjust:<id>.
// Pruebas: se genera al abrirlo, con la marca «PRUEBAS – SIN VALIDEZ FISCAL», y no se archiva.
import { fac } from './base.js';
import { contexto, pagina, piePagina, MARGENES, cabecera, franja, lineasYTotales, legal, esc, eur, dia } from '../archivo/molde.js';
import { htmlAPdf } from '../taller/mantenimiento.js';
import { emitir, vigente } from '../archivo/emitir.js';

const TITULO = { F1: 'Factura', F2: 'Factura simplificada', R1: 'Factura rectificativa', R2: 'Factura rectificativa', R3: 'Factura rectificativa', R4: 'Factura rectificativa', R5: 'Factura rectificativa' };

export async function datosFactura(t, facturaId) {
  return fac(t, async c => {
    const f = await c.one('SELECT * FROM fac_facturas WHERE tenant_id=$1 AND id=$2', [t, facturaId]);
    if (!f) return null;
    const lineas = await c.q('SELECT * FROM fac_factura_lineas WHERE factura_id=$1 ORDER BY orden', [f.id]);
    const est = await c.q('SELECT * FROM fac_estado_actual WHERE factura_id=$1 ORDER BY registro_id', [f.id]);
    // QR: el último que haya devuelto el proveedor en cualquier evento de alta o subsanación
    const qr = await c.one(`SELECT e.qr_imagen, e.qr_url, e.huella_aeat, e.serie_proveedor FROM fac_registro_eventos e JOIN fac_registros r ON r.id=e.registro_id
      WHERE r.factura_id=$1 AND r.operacion IN ('alta','subsanacion') AND (e.qr_imagen <> '' OR e.qr_url <> '') ORDER BY e.id DESC LIMIT 1`, [f.id]);
    // fecha de operación corregida (FAC 1.0.4): la del último registro admitido que la corrige
    const corr = await c.one(`SELECT r.correccion FROM fac_registros r JOIN fac_estado_actual e ON e.registro_id=r.id WHERE r.factura_id=$1 AND r.operacion='subsanacion'
      AND r.correccion ? 'fecha_operacion' AND e.estado IN ('aceptado','aceptado_errores') ORDER BY r.id DESC LIMIT 1`, [f.id]);
    if (corr) f.fecha_operacion = corr.correccion.fecha_operacion;
    const anul = est.filter(x => x.operacion === 'anulacion').pop();
    const alta = est.filter(x => x.operacion !== 'anulacion').pop();
    return { f, lineas, est, qr, anulada: !!(anul && ['aceptado', 'aceptado_errores'].includes(anul.estado)), alta };
  });
}

export async function htmlFactura(tenant, D, { justificante = false } = {}) {
  const { f, lineas, qr, anulada } = D;
  const ctx = await contexto(tenant);
  const prueba = f.entorno === 'test';
  const r = f.receptor || {}, o = f.origen || {};
  const tipo = justificante ? 'Justificante provisional' : TITULO[f.tipo_factura] || 'Factura';
  const ls = lineas.map(l => ({ tipo: l.tipo === 'mano_obra' ? 'MO' : 'RE', codigo: l.referencia, descripcion: l.descripcion, unidades: String(l.cantidad), precio: l.precio_txt, dto: String(l.dto_pct) }));
  const { tabla } = lineasYTotales(ctx, ls, f.descuento_global_pct || 0);
  const desglose = (f.desglose || []).map(d => `<tr><td>${d.exencion ? 'Exenta (' + esc(d.exencion) + ')' : 'IVA ' + d.iva_pct + ' %'}</td><td class="n">${eur(d.base_cent / 100)}</td><td class="n">${eur(d.cuota_cent / 100)}</td></tr>`).join('');
  const rect = f.rectifica ? `<p style="font-size:11px;margin-top:6px"><b>Rectifica</b> la factura ${esc((f.rectifica.facturas || []).map(x => x.numero + ' de ' + dia(x.fecha_expedicion)).join(', '))} · ${f.rectifica.modo === 'S' ? 'por sustitución' : 'por diferencias'}${f.rectifica.motivo ? ' · ' + esc(f.rectifica.motivo) : ''}</p>` : '';
  const qrHtml = justificante
    ? `<div class="aviso" style="background:#FFF4D6"><div><b>JUSTIFICANTE PROVISIONAL · NO ES UNA FACTURA</b><br>El sistema de registro de facturas (VERI*FACTU) no estaba disponible. La factura ${esc(f.numero)} se le entregará en cuanto quede registrada.</div></div>`
    : `<div style="display:flex;gap:12px;align-items:center;margin-top:10px" class="bloque">${qr && qr.qr_imagen ? `<img src="${esc(/^data:/.test(qr.qr_imagen) ? qr.qr_imagen : 'data:image/png;base64,' + qr.qr_imagen)}" style="width:34mm;height:34mm" alt="QR">` : ''}` +
      `<div style="font-size:10px"><b>QR tributario:</b> factura verificable en la sede electrónica de la AEAT<br><b>VERI*FACTU</b>${qr && qr.qr_url ? '<br><span style="word-break:break-all;color:#555E6B">' + esc(qr.qr_url) + '</span>' : ''}</div></div>`;
  const marca = prueba ? `<div style="position:fixed;top:40%;left:-5%;width:110%;text-align:center;transform:rotate(-24deg);font:700 44px Saira,Arial;color:rgba(200,30,30,.16);letter-spacing:.08em;pointer-events:none;z-index:9">PRUEBAS – SIN VALIDEZ FISCAL</div>` : '';
  const sello = anulada ? `<div style="position:fixed;top:30%;left:20%;border:5px solid rgba(200,30,30,.55);color:rgba(200,30,30,.55);font:700 54px Saira,Arial;padding:4px 24px;transform:rotate(-14deg);z-index:9">ANULADA</div>` : '';
  const cuerpo = marca + sello + cabecera(ctx, { tipo, numero: f.numero, kv: [['Fecha', dia(f.fecha_expedicion)], ['Operación', f.fecha_operacion ? dia(f.fecha_operacion) : ''], ['OT', o.ot_num || ''], ['Cliente nº', r.codigo || '']] }) +
    (prueba ? '<div class="aviso" style="margin-top:6px;background:#FDE3E3;color:#9B1C1C">PRUEBAS – SIN VALIDEZ FISCAL</div>' : '') +
    franja({ nombre: r.nombre || 'Cliente', domicilio: [r.direccion, [r.cp, r.municipio].filter(Boolean).join(' '), r.provincia].filter(Boolean).join(' · '), nif: r.id || '', telefono: r.telefono, codigo: r.codigo },
      { matricula: o.matricula, marca: o.vehiculo || '' }) + tabla + rect +
    `<section class="tot bloque"><div style="flex:1"><table class="res"><thead><tr><th>Impuesto</th><th class="n">Base</th><th class="n">Cuota</th></tr></thead><tbody>${desglose}</tbody></table>` +
    (f.observaciones ? `<p style="font-size:10.5px;margin-top:6px"><b>Observaciones:</b> ${esc(f.observaciones)}</p>` : '') + `</div>` +
    `<div class="cifras"><div><span>Base imponible</span><b>${eur(f.base_cent / 100)} €</b></div><div><span>IVA</span><b>${eur(f.cuota_cent / 100)} €</b></div><div class="total"><span>Total ${justificante ? 'provisional' : 'factura'}</span><b>${eur(f.total_cent / 100)} €</b></div></div></section>` +
    qrHtml +
    `<section class="bloque al-pie" style="display:flex;flex-direction:column;gap:4px">${legal(ctx.cfg.garantia)}${legal(ctx.cfg.rgpd)}</section>`;
  return { html: pagina(ctx, tipo + ' ' + f.numero, cuerpo), footer: piePagina(ctx, tipo + ' ' + f.numero), ctx };
}

// En producción deja el PDF archivado (factura con QR, o justificante si aún no hay registro); en pruebas no hace nada
export async function asegurarPdf(tenant, facturaId) {
  const D = await datosFactura(tenant.id, facturaId);
  if (!D || D.f.entorno !== 'prod') return null;
  const conQr = !!(D.qr && (D.qr.qr_imagen || D.qr.qr_url));
  const just = !conQr;
  if (just && !(D.alta && D.alta.estado === 'error_envio' && D.alta.incidencia)) return null;   // sin caída no hay justificante
  const { html, footer } = await htmlFactura(tenant, D, { justificante: just });
  const { doc } = await emitir(tenant, null, { tipo: just ? 'just' : 'fact', numero: D.f.numero, origen: (just ? 'facjust:' : 'fac:') + D.f.id,
    datos: { huella: D.f.huella_contenido, qr: D.qr ? D.qr.qr_url : '', anulada: D.anulada, just }, html, footer, margen: MARGENES,
    ot_ref: (D.f.origen || {}).ot_ref || '', ot_num: (D.f.origen || {}).ot_num || '', cliente_nombre: (D.f.receptor || {}).nombre || '', matricula: (D.f.origen || {}).matricula || '' });
  return doc;
}

// PDF para verlo o imprimirlo: producción → el archivado; pruebas → se genera ahora
export async function pdfFactura(tenant, facturaId, { justificante = false } = {}) {
  const D = await datosFactura(tenant.id, facturaId);
  if (!D) return null;
  if (D.f.entorno === 'prod') {
    await asegurarPdf(tenant, facturaId);
    const doc = await vigente(tenant.id, (justificante ? 'facjust:' : 'fac:') + facturaId) || (!justificante ? await vigente(tenant.id, 'facjust:' + facturaId) : null);
    return doc ? { doc } : null;
  }
  const conQr = !!(D.qr && (D.qr.qr_imagen || D.qr.qr_url));
  const { html, footer } = await htmlFactura(tenant, D, { justificante: justificante || !conQr });
  return { buf: await htmlAPdf(html, { margen: MARGENES, footer }), numero: D.f.numero };
}
