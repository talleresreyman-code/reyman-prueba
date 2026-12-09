// Configuración del teléfono en la app (28/11/2026). Vive en tenants.config.telefonos.app (sin tablas).
// Todo tiene valor por defecto: sin tocar nada funciona como en la propuesta que aprobó José.
export const TECLAS_OK = /^(OK|ENTER|X|CANCEL|SPEAKER|HEADSET|MUTE|F_TRANSFER|F_HOLD|F_CONFERENCE|F[1-4]|DNDOn|DNDOff|RD|L\d{1,2}|D\d{1,2}|[0-9]|STAR|POUND|\{numero\})$/;

export const BASE = {
  activo: true,                     // ventanita al sonar el teléfono
  ventana: { coches: true, ots: true, presupuesto: true, cobros: true, historial: true },
  posicion: 'abajo-derecha',        // abajo-derecha | abajo-izquierda | arriba-derecha | arriba-izquierda (cada usuario puede cambiar la suya)
  sonido: false,                    // pitido en la app al sonar (el teléfono ya suena)
  ampliarSola: false,               // abrir directamente la ventana grande
  notaAlColgar: true,               // al colgar, «¿Qué quería?»
  notaMinSeg: 10,                   // solo si la llamada duró al menos esto
  motivos: ['Estado del coche', 'Cita', 'Presupuesto', 'Recambio', 'Factura', 'Otro'],
  verOtrosFijos: true,              // en la cabecera: si el fijo de los demás está libre o hablando
  botones: { contestar: true, colgar: true, pasar: true, noMolestar: true },
  destinos: [{ nombre: 'José (fijo)', numero: '4001' }, { nombre: 'José (móvil)', numero: '4002' }, { nombre: 'Alba (fijo)', numero: '4006' }],
  // Teclas del Yealink (Action URI) para cada orden. {numero} = las cifras del destino, una a una.
  teclas: { contestar: 'OK', colgar: 'X', pasar: 'F_TRANSFER;{numero};F_TRANSFER', noMolestarSi: 'DNDOn', noMolestarNo: 'DNDOff' }
};

const bool = (v, d) => typeof v === 'boolean' ? v : d;
const num = (v, d, min, max) => Number.isFinite(Number(v)) ? Math.min(Math.max(Math.round(Number(v)), min), max) : d;
const POS = ['abajo-derecha', 'abajo-izquierda', 'arriba-derecha', 'arriba-izquierda'];

// La configuración efectiva: lo guardado encima de BASE, siempre con la forma completa
export function cfgApp(tenant) {
  const g = ((((tenant && tenant.config) || {}).telefonos) || {}).app || {};
  return limpiar(g);
}

// Valida y completa (sirve para leer y para guardar)
export function limpiar(g = {}) {
  const v = g.ventana || {}, b = g.botones || {}, k = g.teclas || {};
  const teclas = {};
  for (const [c, d] of Object.entries(BASE.teclas)) teclas[c] = teclaValida(k[c]) ? String(k[c]).trim() : d;
  return {
    activo: bool(g.activo, BASE.activo),
    ventana: Object.fromEntries(Object.entries(BASE.ventana).map(([c, d]) => [c, bool(v[c], d)])),
    posicion: POS.includes(g.posicion) ? g.posicion : BASE.posicion,
    sonido: bool(g.sonido, BASE.sonido),
    ampliarSola: bool(g.ampliarSola, BASE.ampliarSola),
    notaAlColgar: bool(g.notaAlColgar, BASE.notaAlColgar),
    notaMinSeg: num(g.notaMinSeg, BASE.notaMinSeg, 0, 600),
    motivos: Array.isArray(g.motivos) ? [...new Set(g.motivos.map(m => String(m || '').trim().slice(0, 30)).filter(Boolean))].slice(0, 12) : BASE.motivos.slice(),
    verOtrosFijos: bool(g.verOtrosFijos, BASE.verOtrosFijos),
    botones: Object.fromEntries(Object.entries(BASE.botones).map(([c, d]) => [c, bool(b[c], d)])),
    destinos: Array.isArray(g.destinos)
      ? g.destinos.map(x => ({ nombre: String((x && x.nombre) || '').trim().slice(0, 30), numero: String((x && x.numero) || '').replace(/[^\d*#+]/g, '').slice(0, 16) })).filter(x => x.nombre && x.numero).slice(0, 10)
      : BASE.destinos.map(x => ({ ...x })),
    teclas
  };
}

// Una secuencia de teclas: «F_TRANSFER;{numero};F_TRANSFER». Solo teclas conocidas de Yealink.
export function teclaValida(s) {
  if (typeof s !== 'string' || !s.trim() || s.length > 120) return false;
  return s.trim().split(';').every(p => TECLAS_OK.test(p.trim()));
}

// La orden final para el teléfono: {numero} → sus cifras una a una (* → STAR, # → POUND)
export function ordenDe(secuencia, numero = '') {
  const cifras = String(numero || '').replace(/^\+/, '00').split('').filter(c => /[\d*#]/.test(c)).map(c => c === '*' ? 'STAR' : c === '#' ? 'POUND' : c);
  const partes = String(secuencia).split(';').map(p => p.trim()).flatMap(p => p === '{numero}' ? cifras : [p]).filter(Boolean);
  return partes.join(';');
}
