// Registros del taller (17/11/2026, migración 062): garantías, coches de cortesía, residuos y cargas de aire acondicionado.
// Cada sección se enciende o apaga por taller (Ajustes → Registros del taller, config.registros): un taller nuevo solo ve lo que usa.
// Sin IA ni coste. Nada se borra: los préstamos, retiradas y cargas se anulan con motivo.
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { empresa, archivoDataUrl } from '../../empresa.js';
import { htmlAPdf } from '../taller/mantenimiento.js';
import { revisarAplazados } from '../taller/aceptacion.js';

export const modulo = { id: 'registros', titulo: 'Registros', corto: 'Registros', icono: 'clip', orden: 24.5, menu: true, permisos: ['registros.ver', 'registros.gases'] };

export const CLAUSULAS_CORTESIA = [
  'El vehículo se presta de forma gratuita mientras el vehículo del cliente está en reparación en {EMPRESA}, y debe devolverse cuando se le avise de que su vehículo está listo.',
  'Solo puede conducirlo la persona que firma, con permiso de conducir en vigor. No se puede ceder a otras personas, ni usar para fines comerciales, competiciones o transporte de mercancías.',
  'Se entrega con el combustible y los kilómetros indicados y se devuelve con el mismo nivel de combustible. Si falta, se cobrará el combustible que falte.',
  'Las multas y sanciones durante el préstamo son responsabilidad de quien firma, que autoriza a {EMPRESA} a identificarle como conductor ante la autoridad.',
  'En caso de accidente o avería, avise de inmediato al taller y rellene el parte amistoso. Los daños no cubiertos por el seguro y la franquicia corren a cargo de quien firma si es culpable o si hay mal uso.',
  'Está prohibido fumar dentro del vehículo y llevar animales sin protección. La limpieza extraordinaria se cobrará aparte.',
  'Los datos se tratan solo para gestionar el préstamo y, en su caso, las sanciones o el seguro (RGPD). Puede ejercer sus derechos en el correo o la dirección del taller.'
];
export const REGISTROS_BASE = { garantias: true, cortesia: true, residuos: true, gases: true, libroTaller: true, garantiaMeses: 3, garantiaKm: 2000, cortesiaAvisoDocs: 15, gestor: '', equipoAC: '', clausulasCortesia: CLAUSULAS_CORTESIA };
export const configRegistros = tenant => Object.assign({}, REGISTROS_BASE, ((tenant && tenant.config) || {}).registros || {});
export const GASES = ['R1234yf', 'R134a', 'R744 (CO2)', 'Otro'];

// Estimación de residuos a partir de las piezas cambiadas en las OT (orientativa: el dato bueno es el listado del gestor)
export const RESIDUOS = [
  { k: 'aceite', ler: '13 02 05*', t: 'Aceite usado de motor y caja', u: 'L', re: /\bACEITE\b/, no: /FILTRO|BOMBA|RETEN|SENSOR|CARTER|TAPON|JUNTA|ENFRIADOR|RADIADOR/ },
  { k: 'filtro_aceite', ler: '16 01 07*', t: 'Filtros de aceite', u: 'ud', re: /FILTRO.{0,15}ACEITE|ACEITE.{0,10}FILTRO/ },
  { k: 'filtro_gasoil', ler: '16 01 07*', t: 'Filtros de combustible', u: 'ud', re: /FILTRO.{0,15}(GASOIL|GASOLINA|COMBUSTIBLE|CARBURANTE)/ },
  { k: 'otros_filtros', ler: '15 02 03', t: 'Filtros de aire y habitáculo', u: 'ud', re: /FILTRO.{0,15}(AIRE|HABITACULO|POLEN|ANTIPOLEN|CABINA)/ },
  { k: 'baterias', ler: '16 06 01*', t: 'Baterías de plomo', u: 'ud', re: /\bBATERIA\b/, no: /CABLE|BORNE|CARGADOR|SENSOR|LLAVE|MANDO|PILA/ },
  { k: 'anticongelante', ler: '16 01 14*', t: 'Anticongelante / refrigerante', u: 'L', re: /ANTICONGELANTE|REFRIGERANTE|LIQUIDO.{0,12}(REFRIGERA|RADIADOR)/, no: /BOMBA|DEPOSITO|SENSOR|MANGUITO|RADIADOR$/ },
  { k: 'frenos_liquido', ler: '16 01 13*', t: 'Líquido de frenos', u: 'L', re: /LIQUIDO.{0,10}FRENO|\bDOT ?[345]/ },
  { k: 'pastillas', ler: '16 01 12', t: 'Pastillas y zapatas de freno', u: 'juego', re: /PASTILLA|ZAPATA/ },
  { k: 'metal', ler: '16 01 17', t: 'Discos, tambores y piezas metálicas', u: 'ud', re: /\bDISCO.{0,10}FRENO|\bTAMBOR\b|DISCOS? (DEL|TRAS)/ },
  { k: 'neumaticos', ler: '16 01 03', t: 'Neumáticos (SIGNUS)', u: 'ud', re: /NEUMATICO|CUBIERTA \d|\b\d{3}\/\d{2} ?R ?\d{2}/ }
];
export function clasificarResiduo(desc) {
  const d = String(desc || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return RESIDUOS.find(r => r.re.test(d) && !(r.no && r.no.test(d))) || null;
}

const e = c => Math.round(Number(c || 0)) / 100;
const cent = v => Math.round((Number(String(v == null ? '' : v).replace(',', '.')) || 0) * 100);
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaTxt = d => d ? (d instanceof Date ? d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }) : String(d).slice(0, 10)) : '';
const txt = (v, n = 200) => String(v == null ? '' : v).trim().slice(0, n);
const int = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(',', '.'))); return Number.isFinite(n) ? n : null; };
const otTxt = o => (o.serie && o.serie !== 'A' ? o.serie + '-' : '') + o.numero;
const malo = (reply, error, code = 400) => reply.code(code).send({ ok: false, error });

async function aviso(t, { ref, categoria = 'presupuestos', prioridad = 'normal', titulo, detalle = '', matricula = '', unaVez = true }) {
  const ya = await one(`SELECT id, estado FROM avisos WHERE tenant_id=$1 AND ref=$2 ORDER BY (estado='pendiente') DESC, id DESC LIMIT 1`, [t, ref]);
  if (ya && ya.estado === 'pendiente') { await q('UPDATE avisos SET titulo=$1, detalle=$2, updated_at=now() WHERE id=$3', [titulo, detalle, ya.id]); return false; }
  if (ya && unaVez) return false;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,$2,$3,$4,$5,$6,'Registros',$7,'[]','pendiente')`,
    [t, categoria, prioridad, titulo, detalle, String(matricula || '').slice(0, 20), ref]);
  return true;
}
const resolver = (t, ref, quien) => q(`UPDATE avisos SET estado='hecho', resuelto_por=$3, resuelto_en=now(), updated_at=now() WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'`, [t, ref, quien]);

// ---------- Garantías ----------
// Una OT abierta (entrada en los últimos 60 días) de un coche que tuvo otra OT con trabajo terminada hace menos de N meses o N km
export async function detectarGarantias(tenant) {
  const cfg = configRegistros(tenant);
  if (!cfg.garantias) return 0;
  const rs = await all(`SELECT o.id, o.serie, o.numero, o.km, o.entrada, o.averia, v.matricula, trim(coalesce(m.nombre,'')||' '||coalesce(v.modelo,'')) AS vehiculo,
      p.id AS p_id, p.serie AS p_serie, p.numero AS p_numero, p.km AS p_km, coalesce(p.salida, p.reparacion, p.entrada) AS p_fin,
      (o.entrada::date - coalesce(p.salida, p.reparacion, p.entrada)::date) AS dias
    FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
    JOIN LATERAL (SELECT p.* FROM ots p WHERE p.tenant_id=o.tenant_id AND p.vehiculo_id=o.vehiculo_id AND p.id<>o.id AND p.estado='cerrada'
        AND coalesce(p.salida, p.reparacion, p.entrada) < o.entrada
        AND EXISTS (SELECT 1 FROM ot_lineas l WHERE l.ot_id=p.id AND l.baja_en IS NULL AND l.tipo='mano_obra' AND l.precio_cent > 0)
        AND (coalesce(p.salida, p.reparacion, p.entrada) >= o.entrada - ($2 || ' months')::interval
          OR (o.km > 0 AND p.km > 0 AND o.km >= p.km AND o.km - p.km <= $3))
        ORDER BY coalesce(p.salida, p.reparacion, p.entrada) DESC LIMIT 1) p ON true
    WHERE o.tenant_id=$1 AND o.estado='abierta' AND o.entrada >= now() - interval '60 days'
      AND NOT EXISTS (SELECT 1 FROM garantias g WHERE g.tenant_id=o.tenant_id AND g.ot_id=o.id)`,
    [tenant.id, String(Number(cfg.garantiaMeses) || 3), Number(cfg.garantiaKm) || 2000]);
  for (const r of rs) {
    const km = r.km > 0 && r.p_km > 0 ? r.km - r.p_km : null;
    const g = await one(`INSERT INTO garantias(tenant_id, ot_id, ot_origen_id, dias, km) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`, [tenant.id, r.id, r.p_id, r.dias, km]);
    if (!g) continue;
    const trab = await all(`SELECT descripcion FROM ot_lineas WHERE ot_id=$1 AND baja_en IS NULL AND tipo='mano_obra' ORDER BY orden, id LIMIT 6`, [r.p_id]);
    await aviso(tenant.id, { ref: 'gar:' + g.id, titulo: '🔁 ¿Garantía? ' + r.matricula + ' vuelve a los ' + r.dias + ' días' + (km != null ? ' / ' + km.toLocaleString('es-ES') + ' km' : ''),
      matricula: r.matricula, detalle: [r.vehiculo, 'OT ' + otTxt(r) + (r.averia ? ': ' + r.averia.slice(0, 200) : ''), '', 'Reparación anterior: OT ' + otTxt({ serie: r.p_serie, numero: r.p_numero }) + ' (' + diaTxt(r.p_fin) + ')',
        ...trab.map(x => '• ' + x.descripcion), '', 'Decide en Registros → Garantías si es garantía o no.'].join('\n') });
  }
  return rs.length;
}

// ---------- Avisos de cortesía ----------
async function revisarCortesia(tenant) {
  const cfg = configRegistros(tenant);
  if (!cfg.cortesia) return;
  const dias = Number(cfg.cortesiaAvisoDocs) || 15;
  const cs = await all(`SELECT * FROM cortesia_coches WHERE tenant_id=$1 AND activo AND (itv_hasta IS NULL OR seguro_hasta IS NULL OR itv_hasta <= current_date + $2::int OR seguro_hasta <= current_date + $2::int)`, [tenant.id, dias]);
  for (const c of cs) {
    const falta = [!c.itv_hasta ? 'sin fecha de ITV' : diaTxt(c.itv_hasta) <= hoy() ? 'ITV CADUCADA (' + diaTxt(c.itv_hasta) + ')' : diaTxt(c.itv_hasta) <= addDias(dias) ? 'ITV vence el ' + diaTxt(c.itv_hasta) : '',
      !c.seguro_hasta ? 'sin fecha de seguro' : diaTxt(c.seguro_hasta) <= hoy() ? 'SEGURO CADUCADO (' + diaTxt(c.seguro_hasta) + ')' : diaTxt(c.seguro_hasta) <= addDias(dias) ? 'seguro vence el ' + diaTxt(c.seguro_hasta) : ''].filter(Boolean);
    if (falta.length) await aviso(tenant.id, { ref: 'cortdoc:' + c.id + ':' + diaTxt(c.itv_hasta) + ':' + diaTxt(c.seguro_hasta), categoria: 'clientes', prioridad: /CADUCAD/.test(falta.join()) ? 'urgente' : 'normal',
      titulo: '🚙 Coche de cortesía ' + c.matricula + ': ' + falta.join(', '), matricula: c.matricula, detalle: 'Mientras esté caducado no se puede prestar. Pon la fecha nueva en Registros → Cortesía.' });
  }
  const ps = await all(`SELECT p.*, c.matricula FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 AND p.estado='fuera' AND p.prevista IS NOT NULL AND p.prevista < current_date`, [tenant.id]);
  for (const p of ps) await aviso(tenant.id, { ref: 'cort:' + p.id, categoria: 'clientes', titulo: '🚙 ' + p.matricula + ' sigue prestado: tenía que volver el ' + diaTxt(p.prevista), matricula: p.matricula,
    detalle: [p.cliente, p.cliente_tel, p.ot_ref ? 'OT ' + p.ot_ref : ''].filter(Boolean).join(' · ') });
}
const addDias = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }); };

export async function revisarTodos() {
  for (const t of await all('SELECT * FROM tenants')) {
    await detectarGarantias(t).catch(() => {});
    await revisarCortesia(t).catch(() => {});
    await revisarAplazados(t).catch(() => {});
  }
}

// ---------- Contrato del préstamo ----------
export function htmlContrato(p, tenant, logo) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '';
  const comb = n => n == null ? '' : n + '/8';
  const emp = empresa(tenant), cfg = configRegistros(tenant);
  const cl = (cfg.clausulasCortesia && cfg.clausulasCortesia.length ? cfg.clausulasCortesia : CLAUSULAS_CORTESIA).map(c => String(c).replace(/\{EMPRESA\}/g, emp.razon || emp.nombre));
  const fila = (a, b) => `<tr><th>${a}</th><td>${b || '&nbsp;'}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Helvetica,Arial,sans-serif;font-size:10pt;color:#1f2732;line-height:1.35;margin:0}
.cab{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #005898;padding-bottom:6px;margin-bottom:8px}.cab img{max-height:48px;max-width:170px}
h1{font-size:14pt;color:#005898;margin:0}.emp{font-size:8.5pt;text-align:right;color:#555}
.dos{display:flex;gap:12px}.dos>div{flex:1}table{width:100%;border-collapse:collapse;margin-bottom:6px}th,td{border:1px solid #d5dbe4;padding:3px 6px;text-align:left;vertical-align:top}th{background:#eef3fa;width:38%;font-weight:600}
h2{font-size:10.5pt;color:#005898;margin:8px 0 4px}ol{margin:0;padding-left:16px}li{margin-bottom:2px}
.firmas{display:flex;gap:12px;margin-top:8px}.firmas>div{flex:1;border:1px solid #d5dbe4;padding:4px;min-height:90px}.firmas img{max-height:80px;max-width:100%}
</style></head><body>
<div class="cab">${logo ? `<img src="${logo}">` : `<b>${esc(emp.nombre)}</b>`}<div><h1>Préstamo de vehículo de cortesía</h1><div class="emp">${esc(emp.razon)} · ${esc(emp.cif)}<br>${esc(emp.dirCompleta || '')} · ${esc(emp.telefono || '')}</div></div></div>
<div class="dos"><div><h2>Vehículo prestado</h2><table>${fila('Matrícula', esc(p.coche_matricula))}${fila('Vehículo', esc(p.coche_vehiculo))}${fila('Salida', f(p.salida_en))}${fila('Km / combustible salida', esc((p.km_salida || 0).toLocaleString('es-ES')) + ' km · ' + comb(p.comb_salida))}${fila('Daños a la salida', esc(p.danos_salida || 'Sin daños anotados'))}${fila('Devolución prevista', esc(diaTxt(p.prevista)))}</table></div>
<div><h2>Cliente y conductor</h2><table>${fila('Cliente', esc(p.cliente))}${fila('NIF', esc(p.cliente_nif))}${fila('Teléfono', esc(p.cliente_tel))}${fila('Conductor', esc(p.conductor || p.cliente))}${fila('Permiso de conducir', esc(p.carnet))}${fila('Su vehículo en el taller', esc([p.matricula_cliente, p.ot_ref ? 'OT ' + p.ot_ref : ''].filter(Boolean).join(' · ')))}</table></div></div>
${p.devuelto_en ? `<h2>Devolución</h2><table>${fila('Devuelto', f(p.devuelto_en))}${fila('Km / combustible', esc((p.km_vuelta || 0).toLocaleString('es-ES')) + ' km (' + ((p.km_vuelta || 0) - (p.km_salida || 0)).toLocaleString('es-ES') + ' km recorridos) · ' + comb(p.comb_vuelta))}${fila('Daños a la vuelta', esc(p.danos_vuelta || 'Sin daños nuevos'))}</table>` : ''}
<h2>Condiciones</h2><ol>${cl.map(c => `<li>${esc(c)}</li>`).join('')}</ol>
<div class="firmas"><div><small>Firma del conductor a la salida (acepta las condiciones)</small><br>${p.firma_salida ? `<img src="${p.firma_salida}">` : ''}</div>
${p.devuelto_en ? `<div><small>Firma a la devolución</small><br>${p.firma_vuelta ? `<img src="${p.firma_vuelta}">` : ''}</div>` : ''}</div>
</body></html>`;
}

const FIRMA = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
async function guardarFotos(t, prestamoId, momento, fotos) {
  for (const f of (Array.isArray(fotos) ? fotos : []).slice(0, 8)) {
    const m = String(f || '').match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) continue;
    const b = Buffer.from(m[2], 'base64');
    if (b.length > 1.5 * 1024 * 1024) continue;
    await q('INSERT INTO cortesia_fotos(tenant_id, prestamo_id, momento, mime, datos) VALUES ($1,$2,$3,$4,$5)', [t, prestamoId, momento, m[1], b]);
  }
}

export function registrar(app) {
  const ver = { preHandler: requiere('registros.ver') };
  const gest = { preHandler: requiere('registros.gestionar') };
  const gases = { preHandler: requiere('registros.gases') };
  const alguno = ps => ({ preHandler: async (req, reply) => {
    if (!req.user) return reply.code(401).send({ ok: false, error: 'Sesión caducada', salir: true });
    if (req.user.mfaPendiente) return reply.code(403).send({ ok: false, error: 'Falta la verificación en dos pasos', mfa: true });
    if (!ps.some(x => tiene(req.user.permisos, x))) return reply.code(403).send({ ok: false, error: 'No tienes permiso para esto' });
  } });

  app.get('/api/registros', alguno(['registros.ver', 'registros.gases']), async req => {
    const t = req.tenant.id, cfg = configRegistros(req.tenant), p = req.user.permisos;
    const v = tiene(p, 'registros.ver');
    const secciones = { garantias: cfg.garantias && v, cortesia: cfg.cortesia && v, residuos: cfg.residuos && v, gases: cfg.gases && (v || tiene(p, 'registros.gases')), libro: cfg.libroTaller && v };
    const n = v ? await one(`SELECT (SELECT count(*) FROM garantias WHERE tenant_id=$1 AND estado='detectada')::int AS garantias,
      (SELECT count(*) FROM cortesia_prestamos WHERE tenant_id=$1 AND estado='fuera')::int AS prestados,
      (SELECT count(*) FROM cortesia_coches WHERE tenant_id=$1 AND activo)::int AS coches`, [t]) : {};
    return { ok: true, secciones, n, gases: GASES, puede: { gestionar: tiene(p, 'registros.gestionar'), gases: tiene(p, 'registros.gases') } };
  });

  // OT para elegir (abiertas o de los últimos 60 días)
  app.get('/api/registros/ots', alguno(['registros.gestionar', 'registros.gases']), async req => {
    const qs = String((req.query || {}).q || '').trim().toUpperCase().replace(/[\s-]/g, '');
    const rs = await all(`SELECT o.serie, o.numero, o.estado, v.matricula, trim(coalesce(m.nombre,'')||' '||coalesce(v.modelo,'')) AS vehiculo, c.nombre AS cliente, c.nif, c.movil
      FROM ots o LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id LEFT JOIN clientes c ON c.id=o.cliente_id
      WHERE o.tenant_id=$1 AND (o.estado='abierta' OR o.entrada >= now() - interval '60 days') AND ($2 = '' OR o.numero::text LIKE '%'||$2||'%' OR v.matricula LIKE '%'||$2||'%')
      ORDER BY (o.estado='abierta') DESC, o.entrada DESC NULLS LAST LIMIT 30`, [req.tenant.id, qs]).catch(() => []);
    const cli = tiene(req.user.permisos, 'registros.gestionar');
    return { ok: true, ots: rs.map(o => ({ ot: otTxt(o), mat: o.matricula || '', vehiculo: o.vehiculo || '', abierta: o.estado === 'abierta', ...(cli ? { cliente: o.cliente || '', nif: o.nif || '', tel: o.movil || '' } : {}) })) };
  });

  // ---------- Garantías ----------
  app.get('/api/registros/garantias', ver, async req => {
    const t = req.tenant.id, est = String((req.query || {}).estado || 'detectada');
    const rs = await all(`SELECT g.*, o.serie, o.numero, o.entrada, o.averia, o.km AS o_km, p.serie AS p_serie, p.numero AS p_numero, coalesce(p.salida,p.reparacion,p.entrada) AS p_fin, p.km AS p_km,
        v.matricula, trim(coalesce(m.nombre,'')||' '||coalesce(v.modelo,'')) AS vehiculo, c.nombre AS cliente, u.nombre AS quien
      FROM garantias g JOIN ots o ON o.id=g.ot_id JOIN ots p ON p.id=g.ot_origen_id LEFT JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
      LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN users u ON u.id=g.decidido_por
      WHERE g.tenant_id=$1 AND ($2='todas' OR g.estado=$2) ORDER BY g.creado_en DESC LIMIT 200`, [t, est]);
    const ids = rs.map(r => r.ot_origen_id);
    const tr = ids.length ? await all(`SELECT ot_id, descripcion FROM ot_lineas WHERE ot_id = ANY($1) AND baja_en IS NULL AND tipo='mano_obra' ORDER BY orden, id`, [ids]) : [];
    const resumen = await one(`SELECT count(*) FILTER (WHERE estado='detectada')::int AS detectadas, count(*) FILTER (WHERE estado='garantia' AND decidido_en >= date_trunc('year', now()))::int AS garantias_ano,
      COALESCE(sum(coste_cent) FILTER (WHERE estado='garantia' AND decidido_en >= date_trunc('year', now())),0)::bigint AS coste_ano FROM garantias WHERE tenant_id=$1`, [t]);
    return { ok: true, resumen: { detectadas: resumen.detectadas, garantiasAno: resumen.garantias_ano, costeAno: e(resumen.coste_ano) },
      garantias: rs.map(r => ({ id: r.id, estado: r.estado, ot: otTxt(r), entrada: diaTxt(r.entrada), averia: r.averia, matricula: r.matricula, vehiculo: r.vehiculo, cliente: r.cliente || '',
        anterior: { ot: otTxt({ serie: r.p_serie, numero: r.p_numero }), fecha: diaTxt(r.p_fin), trabajos: tr.filter(x => x.ot_id === r.ot_origen_id).slice(0, 8).map(x => x.descripcion) },
        dias: r.dias, km: r.km, motivo: r.motivo, coste: e(r.coste_cent), nota: r.nota, quien: r.quien || '', decidido: r.decidido_en })) };
  });

  app.post('/api/registros/garantias/:id', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    if (!['garantia', 'no_garantia', 'detectada'].includes(b.estado)) return malo(reply, 'Estado no válido');
    if (b.estado === 'garantia' && !txt(b.motivo)) return malo(reply, 'Escribe qué falló (el motivo de la garantía)');
    const g = await one(`UPDATE garantias SET estado=$3, motivo=$4, coste_cent=$5, nota=$6, decidido_por=$7, decidido_en=CASE WHEN $3='detectada' THEN NULL ELSE now() END
      WHERE tenant_id=$1 AND id=$2 RETURNING id`, [t, Number(req.params.id), b.estado, txt(b.motivo, 500), Math.max(0, cent(b.coste)), txt(b.nota, 1000), req.user.id]);
    if (!g) return malo(reply, 'No existe', 404);
    if (b.estado !== 'detectada') await resolver(t, 'gar:' + g.id, req.user.nombre);
    await auditar(t, req.user.id, 'garantia', { id: g.id, estado: b.estado });
    return { ok: true };
  });

  app.post('/api/registros/garantias/revisar', gest, async req => ({ ok: true, nuevas: await detectarGarantias(req.tenant) }));

  // ---------- Coches de cortesía ----------
  app.get('/api/registros/cortesia', ver, async req => {
    const t = req.tenant.id, h = hoy();
    const cs = await all(`SELECT c.*, p.id AS p_id, p.cliente, p.salida_en, p.prevista, p.matricula_cliente FROM cortesia_coches c
      LEFT JOIN cortesia_prestamos p ON p.coche_id=c.id AND p.estado='fuera' WHERE c.tenant_id=$1 ORDER BY c.activo DESC, c.nombre, c.matricula`, [t]);
    const ps = await all(`SELECT p.id, p.estado, p.cliente, p.conductor, p.ot_ref, p.matricula_cliente, p.salida_en, p.devuelto_en, p.prevista, p.km_salida, p.km_vuelta, p.comb_salida, p.comb_vuelta,
        p.danos_salida, p.danos_vuelta, p.anulado_motivo, c.matricula, c.nombre, (SELECT count(*) FROM cortesia_fotos f WHERE f.prestamo_id=p.id)::int AS fotos
      FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 ORDER BY p.salida_en DESC LIMIT 60`, [t]);
    return { ok: true, coches: cs.map(c => {
      const itv = diaTxt(c.itv_hasta), seg = diaTxt(c.seguro_hasta);
      const bloqueo = !c.activo ? 'De baja' : !itv ? 'Falta la fecha de ITV' : itv < h ? 'ITV caducada' : !seg ? 'Falta la fecha del seguro' : seg < h ? 'Seguro caducado' : '';
      return { id: c.id, nombre: c.nombre, matricula: c.matricula, vehiculo: c.vehiculo, itv, seguro: seg, km: c.km, combustible: c.combustible, nota: c.nota, activo: c.activo, bloqueo,
        prestamo: c.p_id ? { id: c.p_id, cliente: c.cliente, salida: c.salida_en, prevista: diaTxt(c.prevista), matCliente: c.matricula_cliente } : null };
    }), prestamos: ps.map(p => ({ ...p, prevista: diaTxt(p.prevista) })) };
  });

  app.post('/api/registros/cortesia/coches', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const mat = txt(b.matricula, 20).toUpperCase().replace(/[\s-]/g, '');
    if (!mat) return malo(reply, 'Falta la matrícula');
    const v = [txt(b.nombre, 60), mat, txt(b.vehiculo, 80), DIA.test(b.itv_hasta) ? b.itv_hasta : null, DIA.test(b.seguro_hasta) ? b.seguro_hasta : null,
      Math.max(0, int(b.km) || 0), Math.min(8, Math.max(0, int(b.combustible) ?? 8)), txt(b.nota, 500), b.activo !== false];
    try {
      const antes = Number(b.id) ? await one('SELECT km FROM cortesia_coches WHERE tenant_id=$1 AND id=$2', [t, Number(b.id)]) : null;
      const r = Number(b.id)
        ? await one(`UPDATE cortesia_coches SET nombre=$3, matricula=$4, vehiculo=$5, itv_hasta=$6, seguro_hasta=$7, km=$8, combustible=$9, nota=$10, activo=$11 WHERE tenant_id=$1 AND id=$2 RETURNING id`, [t, Number(b.id), ...v])
        : await one(`INSERT INTO cortesia_coches(tenant_id, nombre, matricula, vehiculo, itv_hasta, seguro_hasta, km, combustible, nota, activo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [t, ...v]);
      if (!r) return malo(reply, 'No existe', 404);
      await auditar(t, req.user.id, 'cortesia_coche', { id: r.id, matricula: mat, ...(antes && Number(antes.km) !== v[5] ? { kmAntes: Number(antes.km), kmDespues: v[5] } : {}) });
      return { ok: true, id: r.id };
    } catch (err) { return malo(reply, /unique/i.test(err.message) ? 'Ya hay un coche con esa matrícula' : 'No se ha podido guardar'); }
  });

  app.post('/api/registros/cortesia/prestamos', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const c = await one('SELECT * FROM cortesia_coches WHERE tenant_id=$1 AND id=$2', [t, Number(b.coche_id)]);
    if (!c) return malo(reply, 'Elige el coche', 404);
    const h = hoy(), itv = diaTxt(c.itv_hasta), seg = diaTxt(c.seguro_hasta);
    if (!c.activo) return malo(reply, 'Este coche está de baja', 409);
    if (!itv || itv < h) return malo(reply, 'No se puede prestar: ' + (itv ? 'la ITV caducó el ' + itv : 'falta la fecha de la ITV'), 409);
    if (!seg || seg < h) return malo(reply, 'No se puede prestar: ' + (seg ? 'el seguro caducó el ' + seg : 'falta la fecha del seguro'), 409);
    if (!txt(b.cliente)) return malo(reply, 'Falta el nombre del cliente');
    if (!txt(b.carnet)) return malo(reply, 'Falta el número del permiso de conducir');
    const km = int(b.km_salida), comb = int(b.comb_salida);
    if (km == null || km < 0) return malo(reply, 'Faltan los km de salida');
    // 30/11/2026: si los km apuntados del coche están mal (una errata al devolverlo o al darlo de alta) no bloquean:
    // se corrigen con un motivo y queda en la auditoría
    const corrigeKm = km < c.km;
    if (corrigeKm && !(b.corregir_km === true && txt(b.motivo_km))) return reply.code(409).send({ ok: false, kmMenor: c.km,
      error: 'Los km de salida (' + km.toLocaleString('es-ES') + ') son menos que los últimos apuntados (' + Number(c.km).toLocaleString('es-ES') + '). Si los apuntados están mal, corrígelos.' });
    if (comb == null || comb < 0 || comb > 8) return malo(reply, 'Falta el combustible de salida');
    if (!FIRMA.test(String(b.firma_salida || '')) || String(b.firma_salida).length > 400000) return malo(reply, 'Falta la firma del conductor');
    let p;
    try {
      p = await one(`INSERT INTO cortesia_prestamos(tenant_id, coche_id, ot_ref, matricula_cliente, cliente, cliente_nif, cliente_tel, conductor, carnet, km_salida, comb_salida, danos_salida, firma_salida, prevista, creado_por)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [t, c.id, txt(b.ot, 30), txt(b.matricula_cliente, 20).toUpperCase(), txt(b.cliente, 120), txt(b.cliente_nif, 20).toUpperCase(), txt(b.cliente_tel, 30), txt(b.conductor, 120), txt(b.carnet, 30).toUpperCase(),
          km, comb, txt(b.danos_salida, 1000), b.firma_salida, DIA.test(b.prevista) ? b.prevista : null, req.user.id]);
    } catch (err) { return malo(reply, /cortesia_un_prestamo/.test(err.message) ? 'Este coche ya está prestado' : 'No se ha podido guardar', 409); }
    await q('UPDATE cortesia_coches SET km=$2, combustible=$3 WHERE id=$1', [c.id, km, comb]);
    await guardarFotos(t, p.id, 'salida', b.fotos);
    if (corrigeKm) await auditar(t, req.user.id, 'cortesia_km_corregido', { coche: c.matricula, antes: c.km, despues: km, motivo: txt(b.motivo_km, 200), prestamo: p.id });
    await auditar(t, req.user.id, 'cortesia_prestamo', { id: p.id, coche: c.matricula, ot: txt(b.ot, 30) });
    return { ok: true, id: p.id };
  });

  app.post('/api/registros/cortesia/prestamos/:id/devolver', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const p = await one(`SELECT * FROM cortesia_prestamos WHERE tenant_id=$1 AND id=$2`, [t, Number(req.params.id)]);
    if (!p || p.estado !== 'fuera') return malo(reply, 'Este préstamo no está abierto', 404);
    const km = int(b.km_vuelta), comb = int(b.comb_vuelta);
    if (km == null || km < p.km_salida) return malo(reply, 'Los km de vuelta tienen que ser al menos ' + p.km_salida);
    if (comb == null || comb < 0 || comb > 8) return malo(reply, 'Falta el combustible a la vuelta');
    const firma = FIRMA.test(String(b.firma_vuelta || '')) && String(b.firma_vuelta).length <= 400000 ? b.firma_vuelta : '';
    await q(`UPDATE cortesia_prestamos SET estado='devuelto', devuelto_en=now(), km_vuelta=$2, comb_vuelta=$3, danos_vuelta=$4, firma_vuelta=$5, cerrado_por=$6 WHERE id=$1`,
      [p.id, km, comb, txt(b.danos_vuelta, 1000), firma, req.user.id]);
    await q('UPDATE cortesia_coches SET km=$2, combustible=$3 WHERE id=$1', [p.coche_id, km, comb]);
    await guardarFotos(t, p.id, 'vuelta', b.fotos);
    await resolver(t, 'cort:' + p.id, req.user.nombre);
    await auditar(t, req.user.id, 'cortesia_devolucion', { id: p.id, km: km - p.km_salida, combustible: comb - p.comb_salida });
    return { ok: true, km: km - p.km_salida, menosCombustible: Math.max(0, p.comb_salida - comb) };
  });

  app.post('/api/registros/cortesia/prestamos/:id/anular', gest, async (req, reply) => {
    const t = req.tenant.id, motivo = txt((req.body || {}).motivo, 300);
    if (!motivo) return malo(reply, 'Escribe el motivo');
    const p = await one(`UPDATE cortesia_prestamos SET estado='anulado', anulado_motivo=$3, cerrado_por=$4 WHERE tenant_id=$1 AND id=$2 AND estado<>'anulado' RETURNING id`, [t, Number(req.params.id), motivo, req.user.id]);
    if (!p) return malo(reply, 'No existe', 404);
    await resolver(t, 'cort:' + p.id, req.user.nombre);
    await auditar(t, req.user.id, 'cortesia_anular', { id: p.id, motivo });
    return { ok: true };
  });

  app.get('/api/registros/cortesia/prestamos/:id', ver, async (req, reply) => {
    const p = await one(`SELECT p.id, p.estado, p.cliente, p.cliente_nif, p.cliente_tel, p.conductor, p.carnet, p.ot_ref, p.matricula_cliente, p.salida_en, p.devuelto_en, p.prevista, p.km_salida, p.km_vuelta,
        p.comb_salida, p.comb_vuelta, p.danos_salida, p.danos_vuelta, p.anulado_motivo, c.matricula, c.vehiculo FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 AND p.id=$2`, [req.tenant.id, Number(req.params.id)]);
    if (!p) return malo(reply, 'No existe', 404);
    const fotos = await all('SELECT id, momento FROM cortesia_fotos WHERE prestamo_id=$1 ORDER BY id', [p.id]);
    return { ok: true, prestamo: { ...p, prevista: diaTxt(p.prevista), fotos } };
  });

  app.get('/api/registros/cortesia/fotos/:id', ver, async (req, reply) => {
    const f = await one('SELECT mime, datos FROM cortesia_fotos WHERE tenant_id=$1 AND id=$2', [req.tenant.id, Number(req.params.id)]);
    if (!f) return malo(reply, 'No existe', 404);
    return reply.type(f.mime).header('Cache-Control', 'private, max-age=86400').send(f.datos);
  });

  app.get('/api/registros/cortesia/prestamos/:id/pdf', ver, async (req, reply) => {
    const p = await one(`SELECT p.*, c.matricula AS coche_matricula, c.vehiculo AS coche_vehiculo FROM cortesia_prestamos p JOIN cortesia_coches c ON c.id=p.coche_id WHERE p.tenant_id=$1 AND p.id=$2`, [req.tenant.id, Number(req.params.id)]);
    if (!p) return malo(reply, 'No existe', 404);
    const pdf = await htmlAPdf(htmlContrato(p, req.tenant, await archivoDataUrl(req.tenant, 'logo').catch(() => null)), { margen: { top: '9mm', bottom: '9mm', left: '10mm', right: '10mm' }, sinPie: true });
    return reply.type('application/pdf').header('Content-Disposition', `inline; filename="cortesia-${p.coche_matricula}-${p.id}.pdf"`).send(pdf);
  });

  // ---------- Residuos ----------
  app.get('/api/registros/residuos', ver, async req => {
    const t = req.tenant.id;
    const rs = await all(`SELECT r.id, r.fecha, r.gestor, r.documento, r.lineas, r.archivo_nombre, (r.archivo IS NOT NULL) AS archivo, r.nota, r.anulado_en, r.anulado_motivo, u.nombre AS quien
      FROM residuos_retiradas r LEFT JOIN users u ON u.id=r.creado_por WHERE r.tenant_id=$1 ORDER BY r.fecha DESC, r.id DESC LIMIT 60`, [t]);
    const ult = rs.find(r => !r.anulado_en);
    const desde = ult ? diaTxt(ult.fecha) : new Date(Date.now() - 183 * 86400000).toISOString().slice(0, 10);
    const ls = await all(`SELECT l.descripcion, l.referencia, l.unidades FROM ot_lineas l JOIN ots o ON o.id=l.ot_id
      WHERE l.tenant_id=$1 AND l.baja_en IS NULL AND l.tipo='material' AND coalesce(o.salida, o.reparacion, o.entrada) >= $2::date`, [t, desde]);
    const est = new Map(RESIDUOS.map(r => [r.k, { ler: r.ler, t: r.t, u: r.u, cantidad: 0, lineas: 0 }]));
    for (const l of ls) { const r = clasificarResiduo(l.descripcion); if (!r) continue; const x = est.get(r.k); x.cantidad += Number(l.unidades) || 0; x.lineas++; }
    return { ok: true, gestor: configRegistros(req.tenant).gestor, desde, estimacion: [...est.values()].filter(x => x.lineas).map(x => ({ ...x, cantidad: Math.round(x.cantidad * 10) / 10 })),
      catalogo: RESIDUOS.map(r => ({ ler: r.ler, t: r.t, u: r.u })),
      retiradas: rs.map(r => ({ id: r.id, fecha: diaTxt(r.fecha), gestor: r.gestor, documento: r.documento, lineas: r.lineas, archivo: r.archivo, archivoNombre: r.archivo_nombre, nota: r.nota, quien: r.quien || '',
        anulado: r.anulado_en ? r.anulado_motivo : null })) };
  });

  app.post('/api/registros/residuos', gest, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    if (!DIA.test(String(b.fecha || ''))) return malo(reply, 'Falta la fecha de la retirada');
    const lineas = (Array.isArray(b.lineas) ? b.lineas : []).slice(0, 40).map(l => ({ ler: txt(l.ler, 12), residuo: txt(l.residuo, 120), cantidad: Number(String(l.cantidad || '').replace(',', '.')) || 0, unidad: txt(l.unidad, 10) || 'kg' }))
      .filter(l => l.residuo || l.ler);
    let arch = null, nombre = '', mime = '';
    if (b.archivo) {
      const m = String(b.archivo).match(/^data:(application\/pdf|image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return malo(reply, 'El listado tiene que ser PDF, JPG o PNG');
      arch = Buffer.from(m[2], 'base64'); mime = m[1]; nombre = txt(b.archivoNombre, 120) || 'listado';
      if (arch.length > 10 * 1024 * 1024) return malo(reply, 'El listado pesa más de 10 MB');
    }
    if (!lineas.length && !arch) return malo(reply, 'Pon al menos un residuo o sube el listado del gestor');
    const r = await one(`INSERT INTO residuos_retiradas(tenant_id, fecha, gestor, documento, lineas, archivo, archivo_nombre, archivo_mime, nota, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [t, b.fecha, txt(b.gestor, 120) || configRegistros(req.tenant).gestor, txt(b.documento, 60), JSON.stringify(lineas), arch, nombre, mime, txt(b.nota, 1000), req.user.id]);
    await auditar(t, req.user.id, 'residuos_retirada', { id: r.id, fecha: b.fecha });
    return { ok: true, id: r.id };
  });

  app.get('/api/registros/residuos/:id/archivo', ver, async (req, reply) => {
    const r = await one('SELECT archivo, archivo_mime, archivo_nombre FROM residuos_retiradas WHERE tenant_id=$1 AND id=$2', [req.tenant.id, Number(req.params.id)]);
    if (!r || !r.archivo) return malo(reply, 'No existe', 404);
    return reply.type(r.archivo_mime).header('Content-Disposition', `inline; filename="${encodeURIComponent(r.archivo_nombre)}"`).send(r.archivo);
  });

  app.post('/api/registros/residuos/:id/anular', gest, async (req, reply) => {
    const motivo = txt((req.body || {}).motivo, 300);
    if (!motivo) return malo(reply, 'Escribe el motivo');
    const r = await one(`UPDATE residuos_retiradas SET anulado_en=now(), anulado_motivo=$3 WHERE tenant_id=$1 AND id=$2 AND anulado_en IS NULL RETURNING id`, [req.tenant.id, Number(req.params.id), motivo]);
    if (!r) return malo(reply, 'No existe', 404);
    await auditar(req.tenant.id, req.user.id, 'residuos_anular', { id: r.id, motivo });
    return { ok: true };
  });

  // ---------- Gases de aire acondicionado ----------
  app.get('/api/registros/gases', gases, async req => {
    const t = req.tenant.id, ano = Number((req.query || {}).ano) || Number(hoy().slice(0, 4));
    const rs = await all(`SELECT g.*, u.nombre AS quien FROM gases_cargas g LEFT JOIN users u ON u.id=g.creado_por
      WHERE g.tenant_id=$1 AND extract(year FROM g.fecha AT TIME ZONE 'Europe/Madrid')=$2 ORDER BY g.fecha DESC, g.id DESC LIMIT 500`, [t, ano]);
    const res = {};
    for (const g of rs.filter(x => !x.anulado_en)) {
      const r = res[g.gas] || (res[g.gas] = { gas: g.gas, cargas: 0, cargado_g: 0, recuperado_g: 0, fugas: 0 });
      r.cargas++; r.cargado_g += g.cargado_g; r.recuperado_g += g.recuperado_g; if (g.fuga) r.fugas++;
    }
    const tecnicos = await all(`SELECT id, nombre FROM users WHERE tenant_id=$1 AND activo ORDER BY nombre`, [t]).catch(() => []);
    const cfg = configRegistros(req.tenant);
    return { ok: true, ano, equipo: cfg.equipoAC, gases: GASES, tecnicos, resumen: Object.values(res), cargas: rs.map(g => ({ id: g.id, fecha: g.fecha, ot: g.ot_ref, matricula: g.matricula, vehiculo: g.vehiculo, gas: g.gas,
      recuperado: g.recuperado_g, cargado: g.cargado_g, fuga: g.fuga, equipo: g.equipo, tecnico: g.tecnico, certificado: g.certificado, nota: g.nota, quien: g.quien || '', anulado: g.anulado_en ? g.anulado_motivo : null })),
      puedeAnular: tiene(req.user.permisos, 'registros.gestionar') };
  });

  app.post('/api/registros/gases', gases, async (req, reply) => {
    const t = req.tenant.id, b = req.body || {};
    const gas = txt(b.gas, 30);
    if (!gas) return malo(reply, 'Elige el gas');
    const mat = txt(b.matricula, 20).toUpperCase().replace(/[\s-]/g, '');
    if (!mat) return malo(reply, 'Falta la matrícula');
    const carg = Math.round(Number(String(b.cargado ?? '').replace(',', '.')) || 0), recu = Math.round(Number(String(b.recuperado ?? '').replace(',', '.')) || 0);
    if (carg < 0 || recu < 0 || carg > 5000 || recu > 5000) return malo(reply, 'Los gramos no son correctos (máx. 5.000 g)');
    if (!carg && !recu) return malo(reply, 'Pon los gramos cargados o recuperados');
    let tec = req.user;
    if (Number(b.tecnico_id) && Number(b.tecnico_id) !== req.user.id) tec = (await one('SELECT id, nombre FROM users WHERE tenant_id=$1 AND id=$2', [t, Number(b.tecnico_id)])) || req.user;
    const r = await one(`INSERT INTO gases_cargas(tenant_id, fecha, ot_ref, matricula, vehiculo, gas, recuperado_g, cargado_g, fuga, equipo, tecnico_id, tecnico, certificado, nota, creado_por)
      VALUES ($1, COALESCE($2::timestamptz, now()), $3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [t, DIA.test(String(b.fecha || '')) ? b.fecha + 'T12:00:00' : null, txt(b.ot, 30), mat, txt(b.vehiculo, 80), gas, recu, carg, !!b.fuga, txt(b.equipo, 80) || configRegistros(req.tenant).equipoAC,
        tec.id, tec.nombre, txt(b.certificado, 60), txt(b.nota, 500), req.user.id]);
    await auditar(t, req.user.id, 'gases_carga', { id: r.id, gas, cargado: carg, matricula: mat });
    return { ok: true, id: r.id };
  });

  app.post('/api/registros/gases/:id/anular', gest, async (req, reply) => {
    const motivo = txt((req.body || {}).motivo, 300);
    if (!motivo) return malo(reply, 'Escribe el motivo');
    const r = await one(`UPDATE gases_cargas SET anulado_en=now(), anulado_motivo=$3 WHERE tenant_id=$1 AND id=$2 AND anulado_en IS NULL RETURNING id`, [req.tenant.id, Number(req.params.id), motivo]);
    if (!r) return malo(reply, 'No existe', 404);
    await auditar(req.tenant.id, req.user.id, 'gases_anular', { id: r.id, motivo });
    return { ok: true };
  });

  // Libro de registro de gases del año (CSV para Excel)
  app.get('/api/registros/gases/csv', gases, async (req, reply) => {
    const ano = Number((req.query || {}).ano) || Number(hoy().slice(0, 4));
    const rs = await all(`SELECT * FROM gases_cargas WHERE tenant_id=$1 AND anulado_en IS NULL AND extract(year FROM fecha AT TIME ZONE 'Europe/Madrid')=$2 ORDER BY fecha`, [req.tenant.id, ano]);
    const c = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = ['Fecha;OT;Matrícula;Vehículo;Gas;Recuperado (g);Cargado (g);Fuga;Equipo;Técnico;Certificado;Nota']
      .concat(rs.map(g => [diaTxt(g.fecha), g.ot_ref, g.matricula, g.vehiculo, g.gas, g.recuperado_g, g.cargado_g, g.fuga ? 'Sí' : 'No', g.equipo, g.tecnico, g.certificado, g.nota].map(c).join(';'))).join('\r\n');
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="gases-aire-acondicionado-${ano}.csv"`).send('﻿' + csv);
  });

  // ---------- Libro Taller (DGT) ----------
  // Intervenciones de las OT cerradas: lo que pide el Libro Taller electrónico de la DGT (voluntario y gratis; el envío
  // automático por su servicio web necesita el alta IDEX del taller en la sede de la DGT). Mientras tanto, listado y Excel.
  async function libro(t, desde, hasta) {
    const rs = await all(`SELECT o.id, o.serie, o.numero, coalesce(o.salida, o.reparacion, o.entrada) AS fecha, o.km, v.matricula, v.bastidor, trim(coalesce(m.nombre,'')||' '||coalesce(v.modelo,'')) AS vehiculo
      FROM ots o JOIN vehiculos v ON v.id=o.vehiculo_id LEFT JOIN marcas m ON m.id=v.marca_id
      WHERE o.tenant_id=$1 AND o.estado='cerrada' AND coalesce(o.salida, o.reparacion, o.entrada) >= $2::date AND coalesce(o.salida, o.reparacion, o.entrada) < $3::date + 1
        AND EXISTS (SELECT 1 FROM ot_lineas l WHERE l.ot_id=o.id AND l.baja_en IS NULL AND l.tipo='mano_obra')
      ORDER BY 4 DESC LIMIT 3000`, [t, desde, hasta]);
    const ids = rs.map(r => r.id);
    const ls = ids.length ? await all(`SELECT ot_id, tipo, descripcion FROM ot_lineas WHERE ot_id = ANY($1) AND baja_en IS NULL AND tipo IN ('mano_obra','material') ORDER BY orden, id`, [ids]) : [];
    const por = new Map();
    for (const l of ls) { const x = por.get(l.ot_id) || por.set(l.ot_id, { mo: [], pz: [] }).get(l.ot_id); (l.tipo === 'mano_obra' ? x.mo : x.pz).push(l.descripcion); }
    return rs.map(r => { const x = por.get(r.id) || { mo: [], pz: [] }; return { ot: otTxt(r), fecha: diaTxt(r.fecha), matricula: r.matricula, bastidor: r.bastidor, vehiculo: r.vehiculo, km: r.km || null,
      trabajos: [...new Set(x.mo.map(s => String(s).trim()).filter(Boolean))], piezas: [...new Set(x.pz.map(s => String(s).trim()).filter(s => s && !/SIGAUS|SIGNUS|NFU|ECOTASA|RESIDUO/i.test(s)))] }; });
  }
  const rango = x => { const h = hoy(); const d = DIA.test(String(x.desde || '')) ? x.desde : h.slice(0, 8) + '01'; return [d, DIA.test(String(x.hasta || '')) ? x.hasta : h]; };
  app.get('/api/registros/libro', ver, async req => {
    const [d, h] = rango(req.query || {}), qs = String((req.query || {}).q || '').trim().toUpperCase().replace(/[\s-]/g, '');
    let l = await libro(req.tenant.id, d, h);
    if (qs) l = l.filter(x => (x.matricula || '').includes(qs) || (x.bastidor || '').includes(qs) || x.ot.includes(qs));
    return { ok: true, desde: d, hasta: h, total: l.length, sinKm: l.filter(x => !x.km).length, sinBastidor: l.filter(x => !x.bastidor).length, intervenciones: l.slice(0, 500) };
  });
  app.get('/api/registros/libro/csv', ver, async (req, reply) => {
    const [d, h] = rango(req.query || {});
    const c = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = ['Fecha;OT;Matrícula;Bastidor;Vehículo;Km;Trabajos;Piezas'].concat((await libro(req.tenant.id, d, h))
      .map(x => [x.fecha, x.ot, x.matricula, x.bastidor, x.vehiculo, x.km || '', x.trabajos.join(' | '), x.piezas.join(' | ')].map(c).join(';'))).join('\r\n');
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="libro-taller-${d}_${h}.csv"`).send('﻿' + csv);
  });
}
