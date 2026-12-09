// Control de calidad y entrega del coche (18/11/2026, migración 064; fases 8 y 13 de DISENO_FLUJO_COCHE.md).
// - Calidad: va dentro de «✅ Terminado». Lista de comprobación + prueba en carretera (km de salida y llegada, salvo trabajos
//   de la lista «sin prueba») + lavado (obligatorio en las revisiones 031/032). La app añade lo que ve sola: fichajes abiertos,
//   trabajos sin fichar y si el cliente quiere las piezas sustituidas (de la recepción). Si hay incidencias se avisa igual,
//   marcado. Exigida en cada OT según su selector (tabla ot_calidad_exigir); sin elegir, config.calidad.obligatoria (por defecto sí).
// - Entrega: hoja firmada por el cliente con los km, la garantía (3 meses o 2.000 km), las piezas sustituidas, el coche de
//   cortesía y la forma de pago. Sale en PDF.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { dataset } from './routes.js';
import { emitir, servir, sha256 } from '../archivo/emitir.js';
import { empresa, archivoDataUrl } from '../../empresa.js';

export const PUNTOS_CALIDAD = [
  'Todos los trabajos aprobados están hechos',
  'Niveles revisados (aceite, refrigerante, frenos, limpiaparabrisas)',
  'Apriete de ruedas comprobado',
  'Sin testigos encendidos en el cuadro (averías borradas y registradas)',
  'Fundas, alfombrillas y herramientas retiradas'
];
export const CALIDAD_BASE = {
  activo: true, obligatoria: true, puntos: PUNTOS_CALIDAD,
  sinPrueba: ['ESCOBILLA', 'LAMPARA', 'BOMBILLA', 'PRE-ITV', 'PREITV', 'ITV', 'LIMPIAPARABRISAS', 'MATRICULA'],
  lavadoSi: ['031', '032', 'INSPECCION', 'MANTENIMIENTO OFICIAL', 'REVISION OFICIAL'],
  garantiaMeses: 3, garantiaKm: 2000
};
// ¿Se exige el control de calidad en esta OT? El selector de la OT manda; si no se ha tocado, lo de Ajustes
// La hoja de entrega firmada se guarda en el archivo legal (PDF/A con huella); con los mismos datos se entrega la emitida
export async function emitirEntrega(tenant, user, ref, req = null) {
  const e = await one(`SELECT * FROM ot_comprobaciones WHERE tenant_id=$1 AND ot_ref=$2 AND tipo='entrega' AND anulada_en IS NULL`, [tenant.id, String(ref)]);
  if (!e) return null;
  const logo = await archivoDataUrl(tenant, 'logo').catch(() => null);
  const { doc } = await emitir(tenant, user, { tipo: 'entrega', numero: String(e.ot_num || e.ot_ref), origen: 'entrega:' + e.id, datos: { e: { ...e, firma: sha256(e.firma || '') }, logo: sha256(logo || '') },
    html: htmlEntrega(e, tenant, logo), margen: { top: '10mm', bottom: '10mm', left: '12mm', right: '12mm' }, ot_ref: e.ot_ref, ot_num: e.ot_num, matricula: e.matricula,
    cliente_nombre: (e.datos || {}).firmante || '', firmado: !!e.firma, evidencia: { firmado_en: e.creado_en, firmante: (e.datos || {}).firmante || '', firma_sha256: sha256(e.firma || '') } }, req);
  return doc;
}

export async function calidadExigida(tenant, ref) {
  const cfg = configCalidad(tenant);
  if (!cfg.activo) return false;
  const r = await one('SELECT exigir FROM ot_calidad_exigir WHERE tenant_id=$1 AND ot_ref=$2', [tenant.id, String(ref)]).catch(() => null);
  return r ? r.exigir : !!cfg.obligatoria;
}
export async function exigenciasPorOT(tenantId) {
  const m = {}; for (const r of await all('SELECT ot_ref, exigir FROM ot_calidad_exigir WHERE tenant_id=$1', [tenantId]).catch(() => [])) m[r.ot_ref] = r.exigir; return m;
}
export const configCalidad = tenant => Object.assign({}, CALIDAD_BASE, ((tenant && tenant.config) || {}).calidad || {});
const PAGOS = ['Efectivo', 'Tarjeta', 'Transferencia', 'Bizum', 'Financiación', 'Flota (factura a fin de mes)', 'Pendiente de pago'];
const limpio = (s, n = 500) => String(s == null ? '' : s).trim().slice(0, n);
const entero = v => { const n = parseInt(String(v == null ? '' : v).replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : null; };
const norm = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const FIRMA = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

async function otAbierta(t, ref) {
  const d = await dataset(t, 'ots_abiertas');
  return ((d && d.filas) || []).find(o => String(o.idOT) === String(ref)) || null;
}
async function vigente(t, ref, tipo) {
  return one(`SELECT c.*, u.nombre AS quien FROM ot_comprobaciones c LEFT JOIN users u ON u.id=c.creado_por WHERE c.tenant_id=$1 AND c.ot_ref=$2 AND c.tipo=$3 AND c.anulada_en IS NULL`, [t, String(ref), tipo]);
}

// Lo que la app sabe sola de la OT
// Km de entrada de la OT: los de la recepción firmada; si no, los de la OT (tablas propias o GemiCar)
export async function kmEntrada(t, o) {
  const rec = await one('SELECT km FROM ot_recepciones WHERE tenant_id=$1 AND ot_ref=$2 AND anulada_en IS NULL', [t, String(o.idOT)]).catch(() => null);
  if (rec && rec.km) return Number(rec.km);
  const det = (((await dataset(t, 'ots_detalle')) || {}).filas || []).find(x => String(x.idOT) === String(o.idOT));
  if (det && Number(det.Km) > 1) return Number(det.Km);
  const ot = await one("SELECT km FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND id = CASE WHEN $2 ~ '^9[0-9]{8}$' THEN substr($2,2)::int END))", [t, String(o.idOT)]).catch(() => null);
  return (ot && ot.km > 1 ? Number(ot.km) : null) || (entero(o.Km) > 1 ? entero(o.Km) : null);
}
// Km de salida (20/11/2026): el kilometraje más alto que la app encuentra en la OT por encima del de entrada:
// prueba en carretera del control de calidad, hoja de entrega y notas de la OT («123.456 km»). Como mucho 1.000 km más.
export const kmDeTexto = txt => {
  const out = []; const re = /(\d{1,3}(?:[.\s]\d{3})+|\d{4,7})\s*km\b/gi; let m;
  if (/garant/i.test(txt || '')) return out; // «garantía hasta … km» no es el kilometraje del coche
  while ((m = re.exec(String(txt || '')))) out.push(Number(m[1].replace(/[.\s]/g, '')));
  return out;
};
export function elegirKmSalida(entrada, fuentes) {
  let mejor = null;
  for (const [km, fuente] of fuentes) {
    const n = Number(km);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (entrada && (n <= entrada || n - entrada > 1000)) continue;
    if (!mejor || n > mejor.km) mejor = { km: n, fuente };
  }
  return mejor;
}
export async function kmSalida(t, o, entrada) {
  const id = String(o.idOT), f = [];
  for (const c of await all('SELECT tipo, km, datos FROM ot_comprobaciones WHERE tenant_id=$1 AND ot_ref=$2 AND anulada_en IS NULL', [t, id]).catch(() => [])) {
    if (c.tipo === 'calidad' && c.km) f.push([c.km, 'prueba en carretera']);
    if (c.tipo === 'entrega' && c.km) f.push([c.km, 'hoja de entrega']);
  }
  for (const n of await all("SELECT texto FROM ot_notas WHERE tenant_id=$1 AND ot_id=$2 AND tipo <> 'envio'", [t, id]).catch(() => []))
    for (const k of kmDeTexto(n.texto)) f.push([k, 'nota de la OT']);
  return elegirKmSalida(entrada, f);
}

export async function datosCalidad(tenant, o) {
  const t = tenant.id, id = String(o.idOT), cfg = configCalidad(tenant);
  const trs = (((await dataset(t, 'ots_trabajos')) || {}).filas || []).filter(x => String(x.idOT) === id);
  const fich = await all(`SELECT f.linea_id, sum(EXTRACT(EPOCH FROM (coalesce(f.fin, now()) - f.inicio)) / 60)::int AS min FROM fichajes f WHERE f.tenant_id=$1 AND f.ot_id=$2 AND NOT f.anulado GROUP BY f.linea_id`, [t, id]);
  const hechas = new Set((await all('SELECT linea_id FROM ot_lineas_hechas WHERE tenant_id=$1 AND ot_id=$2', [t, id])).map(r => String(r.linea_id)));
  const minDe = new Map(fich.map(r => [String(r.linea_id), r.min]));
  const trabajos = trs.map(x => ({ id: String(x.idLinea), t: x.Trabajo || '', previsto: Number(x.Minutos) || 0, fichado: minDe.get(String(x.idLinea)) || 0, hecho: hechas.has(String(x.idLinea)) }));
  const abiertos = await all(`SELECT u.nombre, f.inicio, f.user_id FROM fichajes f JOIN users u ON u.id=f.user_id WHERE f.tenant_id=$1 AND f.ot_id=$2 AND f.fin IS NULL AND NOT f.anulado`, [t, id]);
  const rec = await one('SELECT piezas_cliente, km FROM ot_recepciones WHERE tenant_id=$1 AND ot_ref=$2 AND anulada_en IS NULL', [t, id]).catch(() => null);
  const textos = trabajos.map(x => norm(x.t)).concat(norm(o.Averia));
  const lavado = (cfg.lavadoSi || []).find(k => textos.some(x => x.includes(norm(k))));
  const sinPrueba = trabajos.length > 0 && trabajos.every(x => (cfg.sinPrueba || []).some(k => norm(x.t).includes(norm(k))));
  return { trabajos, sinFichar: trabajos.filter(x => x.previsto > 0 && !x.fichado && !x.hecho).map(x => x.t),
    fichajesAbiertos: abiertos.map(a => ({ nombre: a.nombre, desde: a.inicio, user_id: a.user_id })),
    piezasCliente: rec ? rec.piezas_cliente !== false : null, kmRecepcion: rec ? rec.km : null, kmEntrada: await kmEntrada(t, o),
    lavadoObligatorio: lavado ? 'Lleva ' + lavado.toLowerCase() : '', pruebaNecesaria: !sinPrueba };
}

// Comprueba la lista que manda el mecánico. Devuelve { error } o { resultado, datos, km, resumen }
export async function validarCalidad(tenant, o, c, userId) {
  const cfg = configCalidad(tenant), auto = await datosCalidad(tenant, o);
  const puntos = (cfg.puntos && cfg.puntos.length ? cfg.puntos : PUNTOS_CALIDAD).concat(auto.piezasCliente ? ['Piezas sustituidas guardadas para el cliente'] : []);
  const marcados = Array.isArray(c.puntos) ? c.puntos.map(String) : [];
  const faltan = puntos.filter(p => !marcados.includes(p));
  const nota = limpio(c.nota, 600);
  if (faltan.length && !nota) return { error: 'Marca todos los puntos o explica en la nota lo que falta: ' + faltan.join(' · ') };
  let prueba = null;
  if (c.sinPrueba) {
    if (auto.pruebaNecesaria && !limpio(c.sinPruebaMotivo)) return { error: 'Escribe por qué no se ha hecho la prueba en carretera' };
    prueba = { hecha: false, motivo: limpio(c.sinPruebaMotivo, 200) };
  } else {
    const s = entero(c.kmSalida), l = entero(c.kmLlegada);
    if (s == null || l == null) return { error: 'Pon los km de salida de la prueba en carretera (o marca «sin prueba»)' };
    if (l < s) return { error: 'Los km de salida no pueden ser menos que los de entrada' };
    if (l - s > 300) return { error: 'La prueba tiene más de 300 km: revisa los km' };
    prueba = { hecha: true, kmSalida: s, kmLlegada: l, km: l - s };
  }
  if (auto.lavadoObligatorio && !c.lavado && !nota) return { error: 'Este coche lleva lavado (' + auto.lavadoObligatorio.replace(/^Lleva /, '') + '): márcalo o explica en la nota por qué no' };
  const otrosAbiertos = auto.fichajesAbiertos.filter(f => f.user_id !== userId);
  const incid = [].concat(faltan.length ? ['Sin marcar: ' + faltan.join(', ')] : [], otrosAbiertos.length ? ['Fichaje abierto de ' + otrosAbiertos.map(f => f.nombre).join(', ')] : [],
    auto.sinFichar.length ? ['Trabajos sin fichar: ' + auto.sinFichar.slice(0, 5).join(', ')] : [], auto.lavadoObligatorio && !c.lavado ? ['Sin lavar'] : []);
  const resultado = incid.length ? 'incidencias' : 'ok';
  const resumen = (resultado === 'ok' ? '✔️ Control de calidad correcto' : '⚠️ Control de calidad con incidencias: ' + incid.join(' · ')) +
    (prueba.hecha ? ' · prueba ' + prueba.km + ' km' : ' · sin prueba' + (prueba.motivo ? ' (' + prueba.motivo + ')' : '')) + (c.lavado ? ' · lavado' : '');
  return { resultado, km: prueba.hecha ? prueba.kmLlegada : null, resumen,
    datos: { puntos: marcados.filter(p => puntos.includes(p)), faltan, prueba, lavado: !!c.lavado, nota, incidencias: incid, sinFichar: auto.sinFichar, fichajesAbiertos: otrosAbiertos.map(f => f.nombre) } };
}

export async function guardarComprobacion(t, o, tipo, { resultado = 'ok', km = null, datos = {}, firma = '' }, userId) {
  await q(`UPDATE ot_comprobaciones SET anulada_en=now(), anulada_motivo='Repetida' WHERE tenant_id=$1 AND ot_ref=$2 AND tipo=$3 AND anulada_en IS NULL`, [t, String(o.idOT), tipo]);
  return one(`INSERT INTO ot_comprobaciones(tenant_id, ot_ref, ot_num, matricula, tipo, resultado, km, datos, firma, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [t, String(o.idOT), String(o.NumOT || ''), String(o.Matricula || ''), tipo, resultado, km, JSON.stringify(datos), firma, userId]);
}

const sumarMeses = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };
const diaES = d => { const m = String(d || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };

// Préstamo de cortesía abierto ligado a esta OT (por número)
async function cortesiaAbierta(t, o) {
  const num = String(o.NumOT || ''), corto = num.replace(/^.*-/, '');
  return one(`SELECT p.id, c.matricula FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 AND p.estado='fuera'
    AND (p.ot_ref=$2 OR p.ot_ref=$3 OR (p.matricula_cliente<>'' AND p.matricula_cliente=$4)) LIMIT 1`, [t, num, corto, String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase()]).catch(() => null);
}

export function htmlEntrega(e, tenant, logo) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const emp = empresa(tenant), d = e.datos || {};
  const fila = (a, b) => `<tr><th>${a}</th><td>${b || '&nbsp;'}</td></tr>`;
  const fecha = new Date(e.creado_en).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Helvetica,Arial,sans-serif;font-size:10pt;color:#1f2732;line-height:1.35;margin:0}
.cab{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #005898;padding-bottom:6px;margin-bottom:8px}.cab img{max-height:48px;max-width:170px}
h1{font-size:14pt;color:#005898;margin:0}.emp{font-size:8.5pt;text-align:right;color:#555}h2{font-size:10.5pt;color:#005898;margin:10px 0 4px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #d5dbe4;padding:3px 6px;text-align:left;vertical-align:top}th{background:#eef3fa;width:34%;font-weight:600}
ul{margin:0;padding-left:16px}.gar{border:2px solid #1f8a4c;border-radius:6px;padding:6px 8px;margin-top:8px}.firma{border:1px solid #d5dbe4;min-height:90px;padding:4px;margin-top:8px}.firma img{max-height:85px}
</style></head><body>
<div class="cab">${logo ? `<img src="${logo}">` : `<b>${esc(emp.nombre)}</b>`}<div><h1>Hoja de entrega del vehículo</h1><div class="emp">${esc(emp.razon)} · ${esc(emp.cif)}<br>${esc(emp.dirCompleta || '')} · ${esc(emp.telefono || '')}</div></div></div>
<table>${fila('OT', esc(e.ot_num))}${fila('Vehículo', esc([e.matricula, d.vehiculo].filter(Boolean).join(' · ')))}${fila('Cliente', esc(d.firmante || d.cliente))}${fila('Fecha de entrega', fecha)}${fila('Km a la entrega', e.km != null ? Number(e.km).toLocaleString('es-ES') + ' km' : '')}</table>
<h2>Trabajos realizados</h2>${(d.trabajos || []).length ? '<ul>' + d.trabajos.map(t => `<li>${esc(t)}</li>`).join('') + '</ul>' : '<p>Según albarán.</p>'}
<table style="margin-top:8px">${fila('Piezas sustituidas', esc({ entregadas: 'Entregadas al cliente', renuncia: 'El cliente renuncia a ellas', no_hay: 'No hay piezas sustituidas', garantia: 'Se quedan para la garantía del proveedor' }[d.piezas] || ''))}
${fila('Explicación del trabajo', d.explicado ? 'Sí, se ha explicado al cliente' : '')}${fila('Forma de pago', esc(d.pago))}${d.cortesia ? fila('Coche de cortesía', esc(d.cortesia)) : ''}${d.nota ? fila('Observaciones', esc(d.nota)) : ''}</table>
<div class="gar"><b>Garantía de la reparación:</b> ${d.garantia ? `hasta el <b>${diaES(d.garantia.hasta)}</b>${d.garantia.km ? ` o los <b>${Number(d.garantia.km).toLocaleString('es-ES')} km</b>` : ''}, lo que antes ocurra` : '3 meses o 2.000 km'}. Cubre mano de obra y piezas de los trabajos realizados (normativa de talleres). Si nota algo, avísenos antes de llevarlo a otro taller.</div>
<div class="firma"><small>Recibí el vehículo conforme${d.firmante ? ' · ' + esc(d.firmante) : ''}</small><br>${e.firma ? `<img src="${e.firma}">` : ''}</div>
</body></html>`;
}

export function registrarCalidad(app) {
  const pre = { preHandler: requiere() };

  app.get('/api/taller/:ot/calidad', pre, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'tiempos.fichar') && !tiene(p, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const cfg = configCalidad(req.tenant), auto = await datosCalidad(req.tenant, o);
    const v = await vigente(req.tenant.id, o.idOT, 'calidad');
    return { ok: true, activo: !!cfg.activo, obligatoria: await calidadExigida(req.tenant, o.idOT), puntos: (cfg.puntos && cfg.puntos.length ? cfg.puntos : PUNTOS_CALIDAD).concat(auto.piezasCliente ? ['Piezas sustituidas guardadas para el cliente'] : []),
      auto, ultima: v ? { resultado: v.resultado, quien: v.quien || '', cuando: v.creado_en, datos: v.datos } : null };
  });

  // Selector de la OT: exigir o no el control de calidad al avisar de terminado (oficina y administración)
  app.post('/api/taller/:ot/calidad/exigir', { preHandler: requiere('taller.recepcion') }, async (req, reply) => {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const exigir = !!(req.body || {}).exigir;
    await q(`INSERT INTO ot_calidad_exigir(tenant_id, ot_ref, exigir, user_id) VALUES ($1,$2,$3,$4)
      ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET exigir=EXCLUDED.exigir, user_id=EXCLUDED.user_id, actualizado_en=now()`, [req.tenant.id, String(o.idOT), exigir, req.user.id]);
    await auditar(req.tenant.id, req.user.id, 'ot_calidad_exigir', { ot: o.NumOT, mat: o.Matricula, exigir });
    return { ok: true, exigir };
  });

  // Selector «En taller ✓ / ✗» de cada OT: manda sobre la situación de GemiCar. Si coincide con lo que dice la situación, se quita la marca.
  async function marcarEnTaller(req, reply, dentro, motivo) {
    const o = await otAbierta(req.tenant.id, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const { reglasSit } = await import('../plan/carga.js');
    const porSit = !!(reglasSit(req.tenant)[String(o.idSituacion)] || {}).taller;
    if (dentro === porSit) await q('DELETE FROM ot_fuera_taller WHERE tenant_id=$1 AND ot_ref=$2', [req.tenant.id, String(o.idOT)]);
    else await q(`INSERT INTO ot_fuera_taller(tenant_id, ot_ref, motivo, user_id, en_taller) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (tenant_id, ot_ref) DO UPDATE SET motivo=EXCLUDED.motivo, user_id=EXCLUDED.user_id, en_taller=EXCLUDED.en_taller, creado_en=now()`, [req.tenant.id, String(o.idOT), motivo, req.user.id, dentro]);
    if (!dentro) await q('DELETE FROM ot_plazas WHERE tenant_id=$1 AND ot_id=$2', [req.tenant.id, String(o.idOT)]).catch(() => {});
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [req.tenant.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id,
      dentro ? '🚗 En el taller' : '🏠 Fuera del taller' + (motivo ? ': ' + motivo : '')]);
    await auditar(req.tenant.id, req.user.id, 'ot_fuera_taller', { ot: o.NumOT, mat: o.Matricula, dentro, motivo });
    return { ok: true, enTaller: dentro, manual: dentro !== porSit };
  }
  app.post('/api/taller/:ot/en-taller', { preHandler: requiere('taller.recepcion') }, async (req, reply) =>
    marcarEnTaller(req, reply, !!(req.body || {}).dentro, String((req.body || {}).motivo || '').trim().slice(0, 200)));
  // compatibilidad: {fuera}
  app.post('/api/taller/:ot/fuera', { preHandler: requiere('taller.recepcion') }, async (req, reply) =>
    marcarEnTaller(req, reply, !(req.body || {}).fuera, String((req.body || {}).motivo || '').trim().slice(0, 200)));

  app.get('/api/taller/:ot/entrega', pre, async (req, reply) => {
    if (!tiene(req.user.permisos, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const t = req.tenant.id, o = await otAbierta(t, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const cfg = configCalidad(req.tenant), v = await vigente(t, o.idOT, 'entrega'), cal = await vigente(t, o.idOT, 'calidad');
    const auto = await datosCalidad(req.tenant, o);
    const ot = await one("SELECT km, cliente_id FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND id = CASE WHEN $2 ~ '^9[0-9]{8}$' THEN substr($2,2)::int END))", [t, String(o.idOT)]).catch(() => null);
    const cli = ot && ot.cliente_id && tiene(req.user.permisos, 'taller.ver_clientes') ? await one('SELECT nombre FROM clientes WHERE id=$1', [ot.cliente_id]) : null;
    const sal = await kmSalida(t, o, auto.kmEntrada);
    const km = (sal && sal.km) || (cal && cal.km) || auto.kmEntrada || null;
    const cort = await cortesiaAbierta(t, o);
    return { ok: true, puede: tiene(req.user.permisos, 'taller.recepcion'), pagos: PAGOS,
      propuesta: { km, kmFuente: sal ? sal.fuente : (auto.kmEntrada && km === auto.kmEntrada ? 'km de entrada' : ''), kmEntrada: auto.kmEntrada, piezas: auto.piezasCliente === false ? 'renuncia' : '', trabajos: auto.trabajos.map(x => x.t).filter(Boolean), firmante: cli ? cli.nombre : (o.NombreCliente || ''),
        garantia: { hasta: sumarMeses(new Date(), Number(cfg.garantiaMeses) || 3), km: km ? km + (Number(cfg.garantiaKm) || 2000) : null } },
      calidad: cal ? { resultado: cal.resultado, quien: cal.quien || '', cuando: cal.creado_en, incidencias: (cal.datos || {}).incidencias || [] } : null,
      cortesia: cort ? { id: cort.id, matricula: cort.matricula } : null,
      entrega: v ? { quien: v.quien || '', cuando: v.creado_en, km: v.km, datos: v.datos } : null };
  });

  app.post('/api/taller/:ot/entrega', { preHandler: requiere('taller.recepcion') }, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {}, o = await otAbierta(t, req.params.ot);
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const cfg = configCalidad(req.tenant);
    const km = entero(b.km);
    if (km == null) return reply.code(400).send({ ok: false, error: 'Faltan los km a la entrega' });
    if (!['entregadas', 'renuncia', 'no_hay', 'garantia'].includes(b.piezas)) return reply.code(400).send({ ok: false, error: 'Indica qué pasa con las piezas sustituidas' });
    if (!FIRMA.test(String(b.firma || '')) || String(b.firma).length > 400000) return reply.code(400).send({ ok: false, error: 'Falta la firma del cliente' });
    const cort = await cortesiaAbierta(t, o);
    if (cort && !b.forzar) return reply.code(409).send({ ok: false, cortesia: true, error: 'El cliente tiene el coche de cortesía ' + cort.matricula + ' sin devolver: regístralo en Registros → Cortesía' });
    const trabajos = (Array.isArray(b.trabajos) ? b.trabajos : []).map(x => limpio(x, 200)).filter(Boolean).slice(0, 40);
    const datos = { trabajos, piezas: b.piezas, explicado: !!b.explicado, pago: limpio(b.pago, 60), nota: limpio(b.nota, 600), firmante: limpio(b.firmante, 120), vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '),
      cortesia: cort ? 'Sin devolver: ' + cort.matricula : '', garantia: { hasta: sumarMeses(new Date(), Number(cfg.garantiaMeses) || 3), km: km + (Number(cfg.garantiaKm) || 2000) } };
    const r = await guardarComprobacion(t, o, 'entrega', { km, datos, firma: b.firma }, req.user.id);
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`,
      [t, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, '🤝 Entregado al cliente · ' + km.toLocaleString('es-ES') + ' km · garantía hasta el ' + diaES(datos.garantia.hasta) + ' o ' + datos.garantia.km.toLocaleString('es-ES') + ' km']).catch(() => {});
    await auditar(t, req.user.id, 'ot_entrega', { ot: o.NumOT, mat: o.Matricula, km });
    return { ok: true, id: r.id };
  });

  app.get('/api/taller/:ot/entrega/pdf', pre, async (req, reply) => {
    if (!tiene(req.user.permisos, 'taller.ver_todo')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const doc = await emitirEntrega(req.tenant, req.user, req.params.ot, req);
    if (!doc) return reply.code(404).send({ ok: false, error: 'No hay hoja de entrega' });
    const q0 = req.query || {};
    return servir(reply, req, doc, { accion: q0.descargar ? 'descargado' : q0.imprimir ? 'impreso' : 'visto' });
  });
}
