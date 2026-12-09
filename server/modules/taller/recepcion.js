// Recepción del coche (fase 4 del flujo, docs/DISENO_FLUJO_COCHE.md): km, combustible, llave, estado, objetos,
// trabajos pedidos, presupuesto previo o renuncia, contacto preferido, coche de sustitución y firma del cliente.
// La hoja de recepción (resguardo de depósito) sale en PDF. Una recepción no se borra: si se repite, la anterior queda anulada.
import { tipoCarroceria, tipoValido, zonaCercana, TIPOS } from '../../../web/carroceria.js';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { contexto, cabecera, franja, dibujoDanos, firma, pagina, piePagina, MARGENES, esc, eur, dia, fechaHora } from '../archivo/molde.js';
import fs from 'node:fs';
import { emitir, servir, sha256, ipDe, dispositivoDe, vigente as docVigente, rutaAbsoluta } from '../archivo/emitir.js';
import { dataset } from './routes.js';
import { archivo } from '../../empresa.js';

export const ZONAS = ['Delantera', 'Trasera', 'Lateral izquierdo', 'Lateral derecho', 'Techo', 'Capó', 'Llantas / neumáticos', 'Cristales / lunas', 'Retrovisores', 'Faros / pilotos', 'Interior / tapicería', 'Bajos'];
// Ajustes → Recepción del coche (tenants.config.recepcion, rama compartida con las condiciones de la OR).
// zonas: botones del estado del coche · fotosMin: fotos que tiene que haber antes de firmar (0 = no se exigen)
// presupuestoDefecto y contactoDefecto: lo que sale marcado al abrir una recepción nueva. El consentimiento para
// documentos digitales no tiene valor por defecto: lo tiene que marcar el cliente (RGPD, consentimiento expreso).
export const RECEPCION_BASE = { zonas: ZONAS, fotosMin: 0, presupuestoDefecto: 'previo', contactoDefecto: 'whatsapp', situacionTras: '05', danosModo: 'zonas' };
export function cfgRecepcion(tenant) {
  const c = (tenant && tenant.config && tenant.config.recepcion) || {};
  const zonas = Array.isArray(c.zonas) && c.zonas.length ? c.zonas.map(String) : RECEPCION_BASE.zonas;
  return {
    zonas, fotosMin: Number(c.fotosMin) > 0 ? Math.min(30, Math.round(Number(c.fotosMin))) : 0,
    presupuestoDefecto: ['previo', 'renuncia', 'hasta_importe'].includes(c.presupuestoDefecto) ? c.presupuestoDefecto : 'previo',
    contactoDefecto: ['whatsapp', 'llamada', 'correo'].includes(c.contactoDefecto) ? c.contactoDefecto : 'whatsapp',
    // daños: 'zonas' (botones de una lista, como siempre) o 'dibujo' (tocando el dibujo del coche, punto exacto)
    danosModo: c.danosModo === 'dibujo' ? 'dibujo' : 'zonas',
    // código de la situación a la que pasa la OT al firmar la recepción ('' = no cambiar)
    situacionTras: c.situacionTras == null ? RECEPCION_BASE.situacionTras : String(c.situacionTras).trim().toUpperCase()
  };
}
// Al firmar la primera recepción, la OT que aún estaba en solicitud o cita pasa sola a «en reparación» (decisión de José,
// 23/11/2026). Las OT de la app cambian al momento; las de GemiCar van a la cola de OFICINA2 si quien firma puede cambiar
// la situación. Después se da una vuelta al gestor de avisos para que el aviso de reparación (con la OR) salga ya.
const FASES_ANTES = ['', 'solicitud', 'cita confirmada'];
export async function pasarTrasRecepcion(tenant, user, ref, actual) {
  const cod = cfgRecepcion(tenant).situacionTras;
  if (!cod) return null;
  const { codigoSituacion, faseDeSituacion } = await import('./fases.js');
  const sit = ((tenant.config || {}).taller || {}).situaciones || {};
  const hasta = Object.keys(sit).find(id => codigoSituacion(tenant, id) === cod);
  if (!hasta) return { ok: false, error: 'No existe la situación ' + cod + ' (Ajustes → Recepción del coche)' };
  if (actual != null && String(actual) === hasta) return null;
  if (!FASES_ANTES.includes(faseDeSituacion(tenant, actual).toLowerCase())) return null;
  const { esApp, cambiarSituacionApp } = await import('./ots-app.js');
  let r;
  if (esApp(ref)) r = await cambiarSituacionApp(tenant, user, ref, hasta);
  else if (tiene(user.permisos, 'taller.situacion')) r = await (await import('./situacion.js')).pedirCambio(tenant, user, ref, hasta, 'recepcion');
  else return null;
  if (r && r.ok) import('../automaticos/motor.js').then(m => m.revisarTenant(tenant)).catch(() => {});
  return { ok: !!(r && r.ok), nombre: sit[hasta][0], aplicado: !!(r && r.aplicado), error: r && !r.ok ? r.error : undefined };
}

const COMB = ['Reserva', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'Lleno'];

// Condiciones de la hoja: las de la OR de GemiCar tal cual (20/11/2026), salvo la 5, que sigue la regla de José (la diagnosis
// se cobra siempre). {EMPRESA} se cambia por la razón social.
// Se pueden cambiar por taller en tenants.config.recepcion.clausulas (lista de textos).
export const CLAUSULAS = [
  // Texto revisado (22/11/2026; pendiente de visto bueno de Antonio Quesada): el taller responde como depositario
  'El taller custodia el vehículo mientras está en sus instalaciones y responde de los daños o pérdidas que sufra por causa imputable al taller. Los objetos de valor deben retirarse del vehículo; el taller no responde de los objetos no declarados en esta orden de reparación.',
  'Las piezas, salvo las atendidas en garantía, y/o cuando se sustituye por una remanufacturada, estarán a disposición del cliente hasta el momento de la retirada del vehículo. Posteriormente serán inutilizadas.',
  'El cliente o su mandatario autoriza a los empleados de {EMPRESA} a conducir el vehículo arriba consignado por la vía pública para efectuar las pruebas que se estimen necesarias.',
  'El presupuesto solicitado tendrá validez máxima de 12 días hábiles.',
  'La diagnosis y los trabajos necesarios para elaborar el presupuesto se cobran siempre: si se hace la reparación, se suman a ella o quedan incluidos según conste en el presupuesto; si no se hace, se entrega su factura.',
  'Una vez avisado el cliente de la terminación de los trabajos solicitados tendrá un plazo de 3 días hábiles para retirar el vehículo, a partir del cual se cobrarán gastos de estancia y custodia.',
  'Si el cliente desiste, en cualquier momento, del encargo realizado, tendrá que abonar al taller el importe por los trabajos efectuados hasta la retirada del vehículo.',
  'Todas las reparaciones están garantizadas de acuerdo a la legislación de talleres vigente, es decir, por 3 meses o 2.000 Kms., lo que antes ocurra. La garantía se entiende total, incluyendo mano de obra, piezas sustituidas, servicio de grúa, desplazamiento de operarios e impuestos, y su cumplimiento se realizará sin que quepa postergación.',
  'El cliente manifiesta que el vehículo depositado tiene contratada y en vigor una póliza de seguro obligatorio.'
];
const limpio = (s, n = 500) => String(s == null ? '' : s).trim().slice(0, n);
const entero = v => { const n = parseInt(String(v).replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : null; };

async function otGemicar(tenantId, ref) {
  const d = await dataset(tenantId, 'ots_abiertas');
  return ((d && d.filas) || []).find(o => String(o.idOT) === String(ref)) || null;
}

async function vigente(tenantId, ref) {
  return one(`SELECT r.*, u.nombre AS quien FROM ot_recepciones r LEFT JOIN users u ON u.id=r.creado_por
    WHERE r.tenant_id=$1 AND r.ot_ref=$2 AND r.anulada_en IS NULL`, [tenantId, String(ref)]);
}

// Datos completos del coche para la hoja (tabla vehiculos que llena el importador; si no está, lo de la OT de GemiCar)
export async function datosVehiculo(tenantId, ref, matricula) {
  const ot = await one("SELECT vehiculo_id FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND id = CASE WHEN $2 ~ '^9[0-9]{8}$' THEN substr($2,2)::int END))", [tenantId, String(ref)]);
  let v = ot && ot.vehiculo_id ? await one('SELECT * FROM vehiculos WHERE id=$1 AND tenant_id=$2', [ot.vehiculo_id, tenantId]) : null;
  if (!v && matricula) v = await one('SELECT * FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL ORDER BY fusionado_en NULLS FIRST LIMIT 1', [tenantId, String(matricula).replace(/[\s-]/g, '').toUpperCase()]);
  while (v && v.fusionado_en) v = await one('SELECT * FROM vehiculos WHERE id=$1', [v.fusionado_en]);
  const o = await otGemicar(tenantId, ref);
  const ex = (v && v.datos_extra) || {};
  const marca = v && v.marca_id ? ((await one('SELECT nombre FROM marcas WHERE id=$1', [v.marca_id])) || {}).nombre : '';
  return {
    marca: marca || (o && o.Marca) || '', modelo: (v && v.modelo) || (o && o.Modelo) || '', bastidor: (v && v.bastidor) || '',
    motor: ex.motor || '', combustible: (v && v.combustible) || '', color: ex.color || '',
    fecha_matriculacion: v && v.fecha_matriculacion ? v.fecha_matriculacion : null
  };
}

// Lo que se rellena solo al abrir la recepción: km y llave de la OT, móvil del cliente, trabajos pedidos
async function propuesta(tenantId, ref, verContacto) {
  const o = await otGemicar(tenantId, ref);
  const ot = await one("SELECT * FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND id = CASE WHEN $2 ~ '^9[0-9]{8}$' THEN substr($2,2)::int END))", [tenantId, String(ref)]);
  let movil = '', email = '', nombre = '', nif = '', domicilio = '';
  if (ot && ot.cliente_id) {
    const c = await one('SELECT nombre, movil, email, nif, direccion, cp, poblacion, provincia FROM clientes WHERE id=$1', [ot.cliente_id]);
    if (c) {
      nombre = c.nombre;
      if (verContacto) { movil = c.movil; email = c.email; nif = c.nif; domicilio = [c.direccion, [c.cp, c.poblacion].filter(Boolean).join(' '), c.provincia].filter(Boolean).join(', '); }
    }
  }
  const prev = String((o && o.FechaPrevistaEntrega) || (ot && ot.prevista ? new Date(ot.prevista).toISOString() : '') || '').slice(0, 10);
  return {
    ot_num: o ? String(o.NumOT || '') : (ot ? String(ot.numero) : ''), matricula: o ? String(o.Matricula || '') : '',
    km: (ot && ot.km) || entero(o && (o.Km || o.KM)) || null, llave: (ot && ot.llave) || (o && o.NumLlave) || '',
    trabajos: (o && o.Averia) || (ot && ot.averia) || '', contacto_dato: movil || email, firmante: nombre,
    cliente_nif: nif, cliente_domicilio: domicilio, fecha_prevista: /^\d{4}-\d{2}-\d{2}$/.test(prev) && !prev.startsWith('1900') ? prev : ''
  };
}

// Hoja de recepción = orden de reparación y resguardo de depósito, con el diseño común de los documentos (archivo/molde.js).
// Condiciones y protección de datos a 10 pt en Roboto Condensed: el art. 80.1.b del TRLGDCU no admite letra de menos de
// 2,5 mm (altura de mayúscula 0,711 em → 2,5 mm a 10 pt) ni interlineado de menos de 1,15 mm (line-height 1,35).
// ctx: contexto(tenant) de molde.js (logo, sello, colores y textos legales).
export function htmlHoja(r, tenant, ctx) {
  const emp = ctx.emp, cfg = (tenant && tenant.config) || {};
  const clausulas = ((cfg.recepcion || {}).clausulas || CLAUSULAS).map(c => /^No aceptamos responsabilidad alguna/.test(String(c)) ? CLAUSULAS[0] : c).map(c => String(c).replace(/\{EMPRESA\}/g, emp.razon));
  const V = r.vehiculo || {}, C = r.cliente || {};
  const danos = Array.isArray(r.danos) ? r.danos : [];
  const puntos = Array.isArray(r.danos_puntos) ? r.danos_puntos : [];
  const tipoC = tipoValido(r.carroceria || tipoCarroceria(V.marca, V.modelo));
  const listaDanos = puntos.length ? puntos.map(p => [p.zona || 'Punto marcado', p.nota || '']) : danos.map(z => [z, '']);
  const ck = (on, t) => `<span class="op"><span class="c${on ? ' si' : ''}"></span><span>${t}</span></span>`;
  const s = r.sustitucion;
  const cons = r.consentimiento_digital;
  const comb = r.combustible != null ? [1, 2, 3, 4, 5, 6, 7, 8].map(i => `<span class="${r.combustible >= i ? 'si' : ''}"></span>`).join('') : '';
  const cuerpo =
    cabecera(ctx, { tipo: 'Orden de reparación', numero: 'Nº ' + (r.ot_num || r.ot_ref), kv: [['Fecha entrada', fechaHora(r.creado)], ['Entrega prevista', dia(r.fecha_prevista) || 'A confirmar'], ['Recepcionista', r.quien || ''], ['Cliente nº', C.codigo || '']] }) +
    `<div style="display:flex;align-items:center;gap:18px;margin-top:6px"><span class="sa" style="font-weight:700;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--marca)">Resguardo depósito de vehículo para</span>` +
    ck(r.presupuesto !== 'previo', '<b>Proceder a su reparación</b>') + ck(r.presupuesto === 'previo', 'Elaborar presupuesto') + '</div>' +
    franja({ nombre: r.firmante, domicilio: r.cliente_domicilio, nif: r.cliente_nif, telefono: r.contacto_dato, codigo: '' },
      { matricula: r.matricula, marca: V.marca, modelo: V.modelo, km: r.km, bastidor: V.bastidor,
        extra: [['Matriculación', dia(V.fecha_matriculacion)], ['Color', V.color], ['Nº motor', V.motor], ['Combustible', V.combustible], ['Llave', r.llave]] }) +
    `<section style="display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:22px;margin-top:8px">
<div><div class="et">Averías · trabajos solicitados</div><p style="font-size:11px;white-space:pre-line">${esc(r.trabajos || '—')}</p>
<div class="et" style="margin-top:6px">Observaciones</div><p style="font-size:11px">${[r.objetos ? 'Objetos en el vehículo: ' + esc(r.objetos) : '', s && s.matricula ? `Coche de sustitución ${esc(s.matricula)} · km ${s.km != null ? Number(s.km).toLocaleString('de-DE') : '—'}: se devuelve igual; multas y daños mientras lo tenga, a cargo del cliente.` : 'Sin coche de sustitución.', r.fotos ? r.fotos + ' fotos guardadas en la OT.' : ''].filter(Boolean).join(' ')}</p>
<div style="margin-top:6px;font-size:11px"><span class="sa" style="font-size:9px;color:var(--suave);letter-spacing:.08em;text-transform:uppercase">Nivel carburante</span><div class="comb">${comb}</div></div></div>
<div><div class="et">Estado a la entrada · daños</div><div style="display:flex;gap:10px;align-items:center">${dibujoDanos(ctx, danos, { tipo: tipoC, puntos })}
<div style="font-size:10.5px;line-height:1.4;display:flex;flex-direction:column;gap:2px">${listaDanos.length ? listaDanos.map(([z, nota], i) => `<p><b class="sa" style="color:var(--marca)">${i + 1}</b> ${esc(z)}${nota ? ' · ' + esc(nota) : ''}</p>`).join('') : '<p>Sin daños a la vista.</p>'}${r.danos_nota ? `<p>${esc(r.danos_nota)}</p>` : ''}</div></div></div></section>` +
    `<section style="margin-top:8px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;font-size:11px">
${ck(r.presupuesto === 'previo', 'Solicito presupuesto previo por escrito')}${ck(r.presupuesto === 'hasta_importe', 'Autorizo reparar sin presupuesto hasta ' + (r.importe_max_cent ? eur(r.importe_max_cent / 100) + ' €' : '______ €') + ' (IVA incl.)')}${ck(r.piezas_cliente === false, 'Renuncio a que se me entreguen las piezas sustituidas')}
${ck(!!(cons && cons.si), 'Acepto recibir presupuesto y factura en formato electrónico' + (cons && cons.si && cons.dato ? ' en ' + esc(cons.dato) : ' en este correo o teléfono'))}</section>` +
    `<section class="bloque" style="margin-top:8px"><div class="et">Condiciones</div><ol class="legal10" style="margin:0;padding-left:15px;columns:2;column-gap:18px">${clausulas.map(c => `<li style="margin:0 0 2px;break-inside:avoid">${esc(c)}</li>`).join('')}</ol></section>` +
    `<div class="aviso bloque" style="margin-top:8px;text-transform:uppercase;letter-spacing:.04em">Imprescindible presentar este resguardo para la retirada del vehículo</div>` +
    `<section class="firmas bloque" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:8px">` +
    firma('<b>Firma recepcionista y sello</b> · ' + esc(fechaHora(r.creado)), ctx.sello || r.firma_taller || '') +
    firma('<b>Firma del cliente</b>' + (r.firmante ? ' · ' + esc(r.firmante) : '') + ' · ' + esc(fechaHora(r.firmado_en)), r.presupuesto === 'renuncia' ? '' : r.firma || '') +
    firma('<b>El cliente renuncia a la confección del presupuesto (*)</b>', r.presupuesto === 'renuncia' ? r.firma || '' : '', r.presupuesto === 'renuncia' ? '' : '') + '</section>' +
    `<p style="font-size:9.5px;color:var(--suave);margin-top:3px">(*) En las CCAA en que sea obligatorio, expresar de puño y letra: «RENUNCIO AL PRESUPUESTO».${r.presupuesto === 'renuncia' ? ' El cliente lo ha escrito a mano junto a su firma.' : ''}</p>` +
    `<section class="bloque al-pie"><p class="legal10" style="font-size:7.5pt;line-height:1.3;text-align:justify">${esc(ctx.cfg.rgpd)} Hojas de reclamaciones a disposición del cliente.</p></section>`;
  return pagina(ctx, 'Orden de reparación ' + (r.ot_num || ''), cuerpo);
}

// Emite la OR en el archivo (PDF/A con huella) y la devuelve; con los mismos datos devuelve la que ya hay
export async function emitirOR(tenant, user, ref, req = null, { enFirma = false } = {}) {
  const r = await vigente(tenant.id, ref);
  if (!r) return null;
  // una OR firmada no se vuelve a generar: se entrega la emitida (una recepción nueva es otro documento)
  const ya = await docVigente(tenant.id, 'recepcion:' + r.id);
  if (ya && !ya.borrado_en && fs.existsSync(rutaAbsoluta(ya.archivo))) return ya;
  r.vehiculo = await datosVehiculo(tenant.id, ref, r.matricula);
  const ot = await one("SELECT o.cliente_id, c.codigo FROM ots o LEFT JOIN clientes c ON c.id=o.cliente_id WHERE o.tenant_id=$1 AND o.origen='gemicar' AND o.origen_id=$2", [tenant.id, String(ref)]);
  r.cliente = { codigo: ot ? ot.codigo : '' };
  const ctx = await contexto(tenant);
  const numero = String(r.ot_num || r.ot_ref);
  const firmaHash = r.firma ? sha256(r.firma) : '';
  const datos = { ...r, firma: firmaHash, firma_taller: r.firma_taller ? sha256(r.firma_taller) : '', vehiculo: r.vehiculo, cliente: r.cliente, cfg: ctx.cfg, sello: ctx.sello ? sha256(ctx.sello) : '', logo: ctx.logo ? sha256(ctx.logo) : '' };
  const { doc } = await emitir(tenant, user, {
    tipo: 'or', numero, origen: 'recepcion:' + r.id, datos, html: htmlHoja(r, tenant, ctx), footer: piePagina(ctx, 'OR ' + numero), margen: MARGENES,
    ot_ref: ref, ot_num: r.ot_num, cliente_id: ot ? ot.cliente_id : null, cliente_nombre: r.firmante, matricula: r.matricula, firmado: !!r.firma,
    evidencia: { firmado_en: r.firmado_en, firmante: r.firmante, firma_sha256: firmaHash, recibe: r.quien || '', ip: enFirma && req ? ipDe(req) : '', dispositivo: enFirma && req ? dispositivoDe(req) : '', emitido_al_firmar: enFirma, renuncia_presupuesto: r.presupuesto === 'renuncia', consentimiento_digital: r.consentimiento_digital || null }
  }, req);
  return doc;
}

export function registrarRecepcion(app) {
  const pre = { preHandler: requiere() };
  const ver = p => tiene(p, 'taller.ver_todo') || tiene(p, 'taller.mis_coches');

  app.get('/api/taller/:ot/recepcion', pre, async (req, reply) => {
    const p = req.user.permisos;
    if (!ver(p)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const r = await vigente(req.tenant.id, req.params.ot);
    const puede = tiene(p, 'taller.recepcion');
    if (r) { delete r.firma; delete r.firma_taller; if (!tiene(p, 'taller.docs_enviar')) { r.contacto_dato = ''; r.cliente_nif = ''; r.cliente_domicilio = ''; } }
    const cr = cfgRecepcion(req.tenant);
    const veh = await datosVehiculo(req.tenant.id, req.params.ot, r && r.matricula).catch(() => ({}));
    return { ok: true, puede, sello: !!(await archivo(req.tenant, 'sello')), zonas: cr.zonas, fotosMin: cr.fotosMin, danosModo: cr.danosModo, tipos: TIPOS,
      carroceria: (r && r.carroceria) || tipoCarroceria(veh.marca, veh.modelo), defectos: { presupuesto: cr.presupuestoDefecto, contacto: cr.contactoDefecto }, recepcion: r || null, propuesta: puede ? await propuesta(req.tenant.id, req.params.ot, tiene(p, 'taller.docs_enviar')) : null };
  });

  app.post('/api/taller/:ot/recepcion', pre, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.recepcion')) return reply.code(403).send({ ok: false, error: 'No tienes permiso para hacer la recepción' });
    const b = req.body || {}, t = req.tenant.id, ref = String(req.params.ot);
    const km = entero(b.km);
    if (km == null || km < 0 || km > 3000000) return reply.code(400).send({ ok: false, error: 'Pon los km del coche' });
    const comb = b.combustible === '' || b.combustible == null ? null : Number(b.combustible);
    if (comb != null && !(Number.isInteger(comb) && comb >= 0 && comb <= 8)) return reply.code(400).send({ ok: false, error: 'Combustible no válido' });
    const presupuesto = ['previo', 'renuncia', 'hasta_importe'].includes(b.presupuesto) ? b.presupuesto : 'previo';
    const importe = presupuesto === 'hasta_importe' ? Math.round(Number(String(b.importe_max || '').replace(',', '.')) * 100) : null;
    if (presupuesto === 'hasta_importe' && !(importe > 0)) return reply.code(400).send({ ok: false, error: 'Pon el importe máximo autorizado' });
    const firma = typeof b.firma === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.firma) && b.firma.length < 400000 ? b.firma : null;
    if (!firma) return reply.code(400).send({ ok: false, error: 'Falta la firma del cliente' });
    const firmaTaller = typeof b.firma_taller === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.firma_taller) && b.firma_taller.length < 400000 ? b.firma_taller : null;
    if (!firmaTaller && !(await archivo(req.tenant, 'sello'))) return reply.code(400).send({ ok: false, error: 'Falta la firma de quien recibe el coche por el taller' });
    const fPrev = /^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha_prevista || '')) ? b.fecha_prevista : null;
    if (!fPrev) return reply.code(400).send({ ok: false, error: 'Pon la fecha prevista de entrega (es obligatoria en la orden de reparación)' });
    const cr = cfgRecepcion(req.tenant);
    const carroceria = TIPOS[b.carroceria] ? b.carroceria : '';
    // puntos tocados en el dibujo: dentro del lienzo, con su zona (la más cercana si no viene) y una nota corta
    const puntos = (Array.isArray(b.danos_puntos) ? b.danos_puntos : []).slice(0, 30).map(x => ({ x: Math.round(Number(x.x) * 10) / 10, y: Math.round(Number(x.y) * 10) / 10, zona: String(x.zona || ''), nota: limpio(x.nota, 120) }))
      .filter(x => x.x >= 0 && x.x <= 210 && x.y >= 0 && x.y <= 108).map(x => ({ ...x, zona: cr.zonas.includes(x.zona) || ZONAS.includes(x.zona) ? x.zona : zonaCercana(carroceria || 'turismo', x.x, x.y, cr.zonas) }));
    const danos = puntos.length ? [...new Set(puntos.map(x => x.zona).filter(Boolean))] : Array.isArray(b.danos) ? b.danos.filter(z => cr.zonas.includes(z) || ZONAS.includes(z)) : [];
    const contacto = ['whatsapp', 'llamada', 'correo'].includes(b.contacto) ? b.contacto : 'whatsapp';
    // Consentimiento para recibir presupuesto y factura en formato electrónico (casilla de la OR)
    const consDato = limpio(b.consentimiento_dato || b.contacto_dato, 120);
    const consentimiento = b.consentimiento_digital ? { si: true, canal: contacto === 'correo' || /@/.test(consDato) ? 'correo' : 'whatsapp', dato: consDato, fecha: new Date().toISOString(), quien: req.user.nombre } : { si: false, fecha: new Date().toISOString() };
    if (consentimiento.si && !consDato) return reply.code(400).send({ ok: false, error: 'Para los documentos digitales falta el correo o el móvil del cliente' });
    let sust = null;
    if (b.sustitucion && limpio(b.sustitucion.matricula)) {
      const sc = b.sustitucion.combustible === '' || b.sustitucion.combustible == null ? null : Number(b.sustitucion.combustible);
      sust = { matricula: limpio(b.sustitucion.matricula, 20).toUpperCase().replace(/[\s-]/g, ''), km: entero(b.sustitucion.km), combustible: Number.isInteger(sc) && sc >= 0 && sc <= 8 ? sc : null };
    }
    const o = await otGemicar(t, ref);
    const ot = await one("SELECT id, numero, origen, situacion FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR (origen='app' AND id = CASE WHEN $2 ~ '^9[0-9]{8}$' THEN substr($2,2)::int END))", [t, ref]);
    if (!o && !ot) return reply.code(404).send({ ok: false, error: 'No encuentro esa OT' });
    const fotos = (await one('SELECT count(*)::int AS n FROM ot_medios WHERE tenant_id=$1 AND ot_id=$2 AND borrado_en IS NULL', [t, ref]).catch(() => ({ n: 0 }))).n;
    if (fotos < cr.fotosMin) return reply.code(400).send({ ok: false, error: 'Faltan fotos del estado del coche: hay ' + fotos + ' y se piden al menos ' + cr.fotosMin + '. Hazlas con «📷 Hacer fotos» y vuelve a guardar.' });
    const anterior = await vigente(t, ref);
    if (anterior) await q("UPDATE ot_recepciones SET anulada_en=now(), anulada_por=$2, motivo_anulacion=$3 WHERE id=$1", [anterior.id, req.user.id, limpio(b.motivo, 300) || 'Recepción repetida']);
    const r = await one(`INSERT INTO ot_recepciones(tenant_id, ot_ref, ot_num, ot_id, matricula, km, combustible, llave, danos, danos_nota, objetos, trabajos, presupuesto, importe_max_cent,
        piezas_cliente, contacto, contacto_dato, sustitucion, firmante, firma, firmado_en, fotos, creado_por, cliente_nif, cliente_domicilio, fecha_prevista, firma_taller, consentimiento_digital, carroceria, danos_puntos)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,now(),$21,$22,$23,$24,$25,$26,$27,$28,$29) RETURNING id, creado`,
      [t, ref, o ? String(o.NumOT || '') : String(ot.numero), ot ? ot.id : null, (o ? String(o.Matricula || '') : '').toUpperCase().replace(/[\s-]/g, ''), km, comb, limpio(b.llave, 40),
        JSON.stringify(danos), limpio(b.danos_nota), limpio(b.objetos), limpio(b.trabajos, 2000), presupuesto, importe, b.piezas_cliente !== false, contacto, limpio(b.contacto_dato, 120),
        sust ? JSON.stringify(sust) : null, limpio(b.firmante, 120), firma, fotos, req.user.id, limpio(b.cliente_nif, 20).toUpperCase(), limpio(b.cliente_domicilio, 300), fPrev, firmaTaller, JSON.stringify(consentimiento), carroceria, JSON.stringify(puntos)]);
    // 03/12/2026: la fecha y hora de entrada puesta en la recepción pasa a la OT de la app (no futura, como mucho 30 días atrás)
    const ent = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(String(b.entrada || '')) ? String(b.entrada) : '';
    if (ot && ent) await q(`UPDATE ots SET entrada=($3::timestamp AT TIME ZONE 'Europe/Madrid'), modificado_en=now() WHERE id=$1 AND tenant_id=$2
      AND ($3::timestamp AT TIME ZONE 'Europe/Madrid') BETWEEN now() - interval '30 days' AND now() + interval '10 minutes'`, [ot.id, t, ent]).catch(() => {});
    await auditar(t, req.user.id, 'ot_recepcion', { ot: ref, km, repetida: !!anterior, consentimiento_digital: consentimiento.si });
    // el consentimiento queda también en la ficha del cliente (para presupuestos y facturas que lleguen después)
    if (ot) await q(`UPDATE clientes SET consentimientos = consentimientos || jsonb_build_object('documentos_digitales', $3::jsonb), modificado_en=now()
      WHERE id=(SELECT cliente_id FROM ots WHERE id=$1 AND tenant_id=$2) AND tenant_id=$2`, [ot.id, t, JSON.stringify({ ...consentimiento, ot: ref })]).catch(() => {});
    // la OR firmada se emite ya en el archivo (PDF/A con huella y evidencia de la firma)
    let documento = null;
    try { documento = await emitirOR(req.tenant, req.user, ref, req, { enFirma: true }); } catch (e) { req.log.error(e, 'emitir OR'); }
    let situacion = null;
    if (!anterior) {
      const actual = ot && ot.origen === 'app' ? ot.situacion : (o ? o.idSituacion : null);
      try { situacion = await pasarTrasRecepcion(req.tenant, req.user, ref, actual); } catch (e) { req.log.error(e, 'situación tras la recepción'); }
    }
    return { ok: true, id: r.id, creado: r.creado, documento: documento ? documento.id : null, situacion };
  });

  app.get('/api/taller/:ot/recepcion/pdf', pre, async (req, reply) => {
    const p = req.user.permisos;
    if (!tiene(p, 'taller.recepcion') && !tiene(p, 'taller.docs_enviar')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    if (!(await vigente(req.tenant.id, req.params.ot))) return reply.code(404).send({ ok: false, error: 'Esta OT no tiene recepción' });
    const doc = await emitirOR(req.tenant, req.user, req.params.ot, req);
    const q0 = req.query || {};
    return servir(reply, req, doc, { accion: q0.descargar ? 'descargado' : q0.imprimir ? 'impreso' : 'visto' });
  });
}

// Para el historial de la OT
export async function eventosRecepcion(tenantId, ref) {
  return all(`SELECT r.creado, r.km, r.anulada_en, r.motivo_anulacion, u.nombre FROM ot_recepciones r LEFT JOIN users u ON u.id=r.creado_por
    WHERE r.tenant_id=$1 AND r.ot_ref=$2`, [tenantId, String(ref)]);
}
