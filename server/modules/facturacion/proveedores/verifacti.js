// Adaptador de Verifacti (VERI*FACTU). Interfaz común para cualquier proveedor (B2Brouter u otro):
//   emitirAlta(payload, clave) · subsanar(payload, clave) · anular(payload, clave) · consultarEstado({uuid}) · consultarFactura({serie, numero, fecha_expedicion})
//   descargarXML({serie, numero}) · exportarXML({ejercicio, periodo, token}) · versionDeclaracion() · comprobarConexion()
// Cada llamada devuelve { ok, http, transporte (no hubo respuesta), datos, crudo, tipo, norm } con norm = { uuid, estado, estadoProveedor,
// qr, url, huella, serie, codigoError, mensaje }.
// Documentación (22/11/2026): API REST en https://api.verifacti.com, «Authorization: Bearer <clave>»; la clave decide el entorno
// (vf_test_… / vf_prod_…). Cabecera Idempotency-Key en create (409 = misma clave en curso; 422 = clave reutilizada con otro contenido).
// Fechas DD-MM-AAAA. Estados: Pendiente, Correcto, Aceptado con errores, Incorrecto, Duplicado, Anulado, Factura inexistente, No registrado.

const ESTADOS = {
  'pendiente': 'enviado', 'correcto': 'aceptado', 'aceptado con errores': 'aceptado_errores', 'aceptadoconerrores': 'aceptado_errores',
  'incorrecto': 'rechazado', 'duplicado': 'aceptado', 'anulado': 'aceptado', 'factura inexistente': 'rechazado', 'no registrado': 'rechazado',
  'error servidor aeat': 'enviado'
};
export const estadoDe = txt => ESTADOS[String(txt || '').trim().toLowerCase()] || (txt ? 'enviado' : '');

const primero = (o, rutas) => {
  for (const r of rutas) { let v = o; for (const k of r.split('.')) v = v && typeof v === 'object' ? v[k] : undefined; if (v != null && v !== '') return v; }
  return null;
};
export function normalizar(d) {
  d = d && typeof d === 'object' ? d : {};
  const estadoProveedor = primero(d, ['estado', 'status', 'data.estado', 'data.status', 'registro.estado']);
  const errores = primero(d, ['errores', 'data.errores']);
  return {
    uuid: String(primero(d, ['uuid', 'data.uuid', 'registro.uuid']) || ''),
    estadoProveedor: estadoProveedor ? String(estadoProveedor) : '',
    estado: estadoDe(estadoProveedor),
    qr: String(primero(d, ['qr', 'qr_base64', 'data.qr', 'data.qr_base64']) || ''),
    url: String(primero(d, ['url', 'qr_url', 'url_qr', 'data.url', 'data.qr_url']) || ''),
    huella: String(primero(d, ['huella', 'data.huella', 'registro.huella']) || ''),
    serie: String(primero(d, ['serie', 'data.serie', 'registro.serie']) || ''),
    codigoError: String(primero(d, ['codigo_error', 'data.codigo_error', 'error.codigo']) || ''),
    mensaje: String(primero(d, ['mensaje_error', 'descripcion_error', 'data.mensaje_error', 'error.mensaje', 'message', 'error', 'mensaje']) || (Array.isArray(errores) ? errores.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' · ') : '') || '')
  };
}

export function crearVerifacti({ apiKey, url, timeoutMs = 25000, fetchImpl = fetch }) {
  const base = String(url || 'https://api.verifacti.com').replace(/\/$/, '');
  async function llamar(method, ruta, body, { idem, query, binario } = {}) {
    const qs = query ? '?' + new URLSearchParams(query).toString() : '';
    const headers = { Authorization: 'Bearer ' + apiKey, Accept: binario ? '*/*' : 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idem) headers['Idempotency-Key'] = String(idem);
    let r;
    try {
      r = await fetchImpl(base + ruta + qs, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      return { ok: false, http: 0, transporte: true, datos: null, crudo: '', tipo: '', norm: normalizar({}), error: 'Verifacti no responde (' + (e.name === 'TimeoutError' ? 'tiempo agotado' : e.message) + ')' };
    }
    const tipo = String(r.headers.get('content-type') || '');
    const bytes = binario ? Buffer.from(await r.arrayBuffer().catch(() => new ArrayBuffer(0))) : null;
    const crudo = binario ? (bytes[0] === 0x50 && bytes[1] === 0x4b ? '' : bytes.toString('utf8')) : await r.text().catch(() => '');
    let datos = null;
    if (/json/.test(tipo) || /^\s*[{[]/.test(crudo)) { try { datos = JSON.parse(crudo); } catch (e) { datos = null; } }
    const norm = normalizar(datos);
    const ok = r.status >= 200 && r.status < 300;
    return { ok, http: r.status, transporte: r.status >= 500, datos, crudo, bytes, tipo, norm, repetida: String(r.headers.get('idempotent-replayed') || '').toLowerCase() === 'true',
      error: ok ? '' : (norm.mensaje || (r.status === 401 ? 'API key ausente o no válida' : 'Verifacti respondió ' + r.status)) };
  }
  return {
    proveedor: 'verifacti',
    emitirAlta: (payload, clave) => llamar('POST', '/verifactu/create', payload, { idem: clave }),
    subsanar: (payload, clave) => llamar('PUT', '/verifactu/modify', payload, { idem: clave }),
    anular: (payload, clave) => llamar('POST', '/verifactu/cancel', payload, { idem: clave }),
    consultarEstado: ({ uuid }) => llamar('GET', '/verifactu/status', undefined, { query: { uuid } }),
    consultarFactura: datos => llamar('POST', '/verifactu/status', datos),
    descargarXML: ({ serie, numero }) => llamar('POST', '/verifactu/downloadXML', { serie, numero }, { binario: true }),
    exportarXML: ({ ejercicio, periodo, token }) => llamar('POST', '/verifactu/export', Object.assign({ ejercicio: String(ejercicio), periodo: String(periodo).padStart(2, '0') }, token ? { token } : {})),
    listar: datos => llamar('POST', '/verifactu/list', datos),
    versionDeclaracion: () => llamar('GET', '/verifactu/declaracion'),
    comprobarConexion: () => llamar('GET', '/verifactu/health')
  };
}

// ---------- JSON que se manda (a partir de la factura emitida) ----------
const fechaApi = d => { const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10); return s.slice(8, 10) + '-' + s.slice(5, 7) + '-' + s.slice(0, 4); };
const diaTxt = d => d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
const imp = cent => (Number(cent) / 100).toFixed(2);
const pctTxt = p => String(Number(p)).replace(/\.0+$/, '');
// f: fila de fac_facturas (+ serieProveedor si Verifacti la devolvió con prefijo); variante: { incidencia, correccion, rechazoPrevio }
export function payloadAlta(f, { incidencia = false, correccion = {} } = {}) {
  const { fecha_operacion: foCorr, ...corrRec } = correccion || {};
  const rec = Object.assign({}, f.receptor || {}, corrRec);
  const fo = foCorr !== undefined ? foCorr : f.fecha_operacion;   // corrección de la fecha de operación (FAC 1.0.4)
  const p = {
    serie: f.serie, numero: String(f.num_secuencia).padStart(4, '0'), fecha_expedicion: fechaApi(f.fecha_expedicion),
    tipo_factura: f.tipo_factura,
    descripcion: String((f.origen && f.origen.descripcion) || 'Reparación y mantenimiento de vehículos').slice(0, 500),
    lineas: (f.desglose || []).map(d => Object.assign({ base_imponible: imp(d.base_cent) },
      d.exencion ? { operacion_exenta: d.exencion } : { tipo_impositivo: pctTxt(d.iva_pct), cuota_repercutida: imp(d.cuota_cent) })),
    importe_total: imp(f.total_cent)
  };
  if (fo && diaTxt(fo) !== diaTxt(f.fecha_expedicion)) p.fecha_operacion = fechaApi(fo);
  if (rec.id && rec.tipo !== 'sin_id') { p.nif = String(rec.id).toUpperCase(); p.nombre = String(rec.nombre || '').slice(0, 120); }
  if (/^R/.test(f.tipo_factura) && f.rectifica) {
    const r = f.rectifica;
    p.tipo_rectificativa = r.modo === 'S' ? 'S' : 'I';
    p.facturas_rectificadas = (r.facturas || []).map(x => ({ serie: x.serie, numero: String(x.num_secuencia).padStart(4, '0'), fecha_expedicion: fechaApi(x.fecha_expedicion) }));
    if (r.modo === 'S') p.importe_rectificativa = { base_rectificada: imp(r.base_cent || 0), cuota_rectificada: imp(r.cuota_cent || 0) };
  }
  if (incidencia) p.incidencia = 'S';
  return p;
}
export function payloadAnulacion(f, { incidencia = false, rechazoPrevio = false, serieProveedor = '' } = {}) {
  const p = { serie: serieProveedor || f.serie, numero: String(f.num_secuencia).padStart(4, '0'), fecha_expedicion: fechaApi(f.fecha_expedicion) };
  if (rechazoPrevio) p.rechazo_previo = 'S';
  if (incidencia) p.incidencia = 'S';
  return p;
}
export const fechaVerifacti = fechaApi;
