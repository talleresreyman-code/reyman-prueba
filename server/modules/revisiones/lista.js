// Lista de puntos de la inspección visual de vehículos (para compraventas y flotas: Trend Cars).
// Cada punto: id (no se cambia nunca: las inspecciones guardadas lo usan), t (texto), b (entra en la básica),
// s (seguridad: en rojo hay que repararlo antes de vender), m (medida): km | num | mm4 (dibujo de las 4 ruedas) | pct (% que queda) | v (voltios) | txt.
// La inspección completa usa todos; la básica (en el taller, más rápida) solo los marcados con b.
// Si se añaden puntos, subir VERSION; los antiguos se quedan como estaban.
export const VERSION = 1;

export const SECCIONES = [
  { id: 'doc', t: 'Documentación y diagnosis', ic: '📋', items: [
    { id: 'doc_km', t: 'Kilometraje del cuadro', b: 1, m: 'km' },
    { id: 'doc_llaves', t: 'Llaves (cuántas hay y si funcionan los mandos)', b: 1, m: 'num' },
    { id: 'doc_obd', t: 'Diagnosis: averías memorizadas en las centralitas', b: 1, m: 'txt' },
    { id: 'doc_testigos', t: 'Testigos del cuadro al arrancar', b: 1, s: 1 },
    { id: 'doc_servicio', t: 'Indicador de mantenimiento (próxima revisión)', b: 1, m: 'txt' },
    { id: 'doc_libro', t: 'Libro de mantenimiento o historial de revisiones' },
    { id: 'doc_campanas', t: 'Campañas pendientes del fabricante' }
  ] },
  { id: 'ext', t: 'Carrocería y cristales', ic: '🚘', items: [
    { id: 'ext_golpes', t: 'Golpes, abolladuras y arañazos', b: 1 },
    { id: 'ext_pintura', t: 'Repintados y diferencias de tono (medidor de pintura)', m: 'txt' },
    { id: 'ext_ajustes', t: 'Ajuste de puertas, capó y portón' },
    { id: 'ext_corrosion', t: 'Óxido en pasos de rueda, bajos de puertas y portón' },
    { id: 'ext_cristales', t: 'Parabrisas y cristales (impactos y grietas)', b: 1, s: 1 },
    { id: 'ext_retrovisores', t: 'Retrovisores y escobillas', b: 1 },
    { id: 'ext_gomas', t: 'Gomas, molduras y cierres' }
  ] },
  { id: 'luz', t: 'Alumbrado y señalización', ic: '💡', items: [
    { id: 'luz_cruce', t: 'Luces de cruce y carretera', b: 1, s: 1 },
    { id: 'luz_posicion', t: 'Posición, matrícula y antinieblas', b: 1 },
    { id: 'luz_intermitentes', t: 'Intermitentes y luces de emergencia', b: 1, s: 1 },
    { id: 'luz_freno', t: 'Luces de freno y marcha atrás', b: 1, s: 1 },
    { id: 'luz_opticas', t: 'Faros y pilotos (opacos, rotos o con humedad)', b: 1 }
  ] },
  { id: 'neu', t: 'Neumáticos y ruedas', ic: '🛞', items: [
    { id: 'neu_dibujo', t: 'Profundidad del dibujo (mm)', b: 1, s: 1, m: 'mm4' },
    { id: 'neu_desgaste', t: 'Desgaste irregular (alineación o suspensión)', b: 1 },
    { id: 'neu_dot', t: 'Antigüedad (DOT), grietas y misma marca por eje', m: 'txt' },
    { id: 'neu_llantas', t: 'Llantas (golpes y rozaduras)', b: 1 },
    { id: 'neu_repuesto', t: 'Rueda de repuesto o kit, gato y llave de rueda' },
    { id: 'neu_tpms', t: 'Presiones y sensores de presión (TPMS)' }
  ] },
  { id: 'fre', t: 'Frenos', ic: '🛑', items: [
    { id: 'fre_delantero', t: 'Discos y pastillas delanteros (% que queda)', b: 1, s: 1, m: 'pct' },
    { id: 'fre_trasero', t: 'Discos y pastillas o tambores traseros (% que queda)', b: 1, s: 1, m: 'pct' },
    { id: 'fre_liquido', t: 'Líquido de frenos (nivel y humedad)', b: 1, s: 1, m: 'txt' },
    { id: 'fre_mano', t: 'Freno de mano o freno eléctrico', b: 1, s: 1 },
    { id: 'fre_latiguillos', t: 'Latiguillos y tuberías', s: 1 }
  ] },
  { id: 'mot', t: 'Motor', ic: '⚙️', items: [
    { id: 'mot_aceite', t: 'Nivel y estado del aceite', b: 1 },
    { id: 'mot_refrigerante', t: 'Refrigerante (nivel y estado)', b: 1 },
    { id: 'mot_fugas', t: 'Fugas de aceite o refrigerante', b: 1 },
    { id: 'mot_bateria', t: 'Batería (test de carga)', b: 1, m: 'v' },
    { id: 'mot_arranque', t: 'Arranque en frío y ralentí', b: 1 },
    { id: 'mot_correa', t: 'Correa de accesorios y tensor' },
    { id: 'mot_distribucion', t: 'Distribución (cuándo se cambió o toca cambiarla)', m: 'txt' },
    { id: 'mot_ruidos', t: 'Ruidos de motor (taqués, cadena, turbo)' },
    { id: 'mot_humos', t: 'Humos de escape' },
    { id: 'mot_soportes', t: 'Soportes de motor y caja' },
    { id: 'mot_filtros', t: 'Filtro de aire y de habitáculo' }
  ] },
  { id: 'tra', t: 'Transmisión', ic: '🔩', items: [
    { id: 'tra_embrague', t: 'Embrague (punto, patina, ruidos)' },
    { id: 'tra_cambio', t: 'Caja de cambios (rascados, ruidos, cambio automático)' },
    { id: 'tra_fuelles', t: 'Transmisiones y fuelles', s: 1 },
    { id: 'tra_fugas', t: 'Fugas de caja o diferencial' }
  ] },
  { id: 'sus', t: 'Dirección y suspensión', ic: '🔧', items: [
    { id: 'sus_amortiguadores', t: 'Amortiguadores (fugas y eficacia)', s: 1 },
    { id: 'sus_rotulas', t: 'Rótulas, bieletas y terminales', s: 1 },
    { id: 'sus_silentblocks', t: 'Silentblocks y brazos' },
    { id: 'sus_direccion', t: 'Holgura y ruidos de dirección', s: 1 },
    { id: 'sus_rodamientos', t: 'Rodamientos de rueda' }
  ] },
  { id: 'baj', t: 'Bajos y escape', ic: '🔦', items: [
    { id: 'baj_escape', t: 'Escape (fugas, soportes, catalizador y FAP)' },
    { id: 'baj_golpes', t: 'Golpes en bajos, cárter y protecciones' },
    { id: 'baj_corrosion', t: 'Óxido en bajos y subchasis' }
  ] },
  { id: 'int', t: 'Interior y equipamiento', ic: '💺', items: [
    { id: 'int_tapiceria', t: 'Tapicería, guarnecidos y techo', b: 1 },
    { id: 'int_desgaste', t: 'Desgaste de volante, pomo y pedales acorde a los km' },
    { id: 'int_clima', t: 'Climatización (enfría y calienta)', b: 1 },
    { id: 'int_elevalunas', t: 'Elevalunas, cierre centralizado y retrovisores eléctricos', b: 1 },
    { id: 'int_seguridad', t: 'Cinturones y airbag', b: 1, s: 1 },
    { id: 'int_bocina', t: 'Bocina, limpia y lavaparabrisas', b: 1, s: 1 },
    { id: 'int_multimedia', t: 'Radio, pantalla, navegador y bluetooth' },
    { id: 'int_ayudas', t: 'Cámara, sensores de aparcamiento y asistentes' },
    { id: 'int_humedad', t: 'Olores, humedad o agua en habitáculo y maletero' }
  ] },
  { id: 'pru', t: 'Prueba en carretera', ic: '🛣️', items: [
    { id: 'pru_motor', t: 'Respuesta del motor y aceleración' },
    { id: 'pru_cambio', t: 'Cambio de marchas en marcha' },
    { id: 'pru_frenada', t: 'Frenada recta y sin vibraciones', s: 1 },
    { id: 'pru_direccion', t: 'Dirección centrada y sin tirones', s: 1 },
    { id: 'pru_ruidos', t: 'Ruidos y vibraciones en marcha' },
    { id: 'pru_temperatura', t: 'Temperatura y testigos después de la prueba' }
  ] }
];

export const ESTADOS = { ok: 'Correcto', aviso: 'Vigilar', mal: 'Reparar', na: 'No aplica' };
export const VEREDICTOS = { apto: 'Apto para la venta', reparar: 'Apto tras reparar', no: 'No recomendable' };
export const PRIORIDADES = { antes: 'Antes de vender', recomendable: 'Recomendable', vigilar: 'Vigilar' };

// Secciones y puntos de un tipo de inspección
export function listaDe(tipo) {
  return SECCIONES.map(s => Object.assign({}, s, { items: s.items.filter(i => tipo !== 'basica' || i.b) })).filter(s => s.items.length);
}
export const PUNTOS = new Map(SECCIONES.flatMap(s => s.items.map(i => [i.id, Object.assign({ sec: s.id }, i)])));

// Neumáticos: estado propuesto según el dibujo más bajo (mínimo legal 1,6 mm; por debajo de 3 mm, vigilar)
export function estadoDibujo(v) {
  const ns = Object.values(v || {}).map(x => parseFloat(String(x).replace(',', '.'))).filter(Number.isFinite);
  if (!ns.length) return null;
  const min = Math.min(...ns);
  return min < 1.6 ? 'mal' : min < 3 ? 'aviso' : 'ok';
}

// Medida legible de un punto
export function medidaTexto(m, v) {
  if (v == null || v === '') return '';
  if (m === 'mm4' && typeof v === 'object') {
    const p = [['dd', 'DD'], ['di', 'DI'], ['td', 'TD'], ['ti', 'TI']].filter(([k]) => v[k] !== '' && v[k] != null).map(([k, t]) => t + ' ' + String(v[k]).replace('.', ',') + ' mm');
    return p.join(' · ');
  }
  if (m === 'pct') return String(v).replace(/%$/, '') + ' %';
  if (m === 'v') return /^\d+([.,]\d+)?$/.test(String(v)) ? String(v).replace('.', ',') + ' V' : String(v);
  if (m === 'km') return Number(v).toLocaleString('de-DE') + ' km';
  return String(v);
}

// Recuento de una inspección
export function recuento(tipo, items) {
  const r = { total: 0, hechos: 0, ok: 0, aviso: 0, mal: 0, na: 0, seguridad: 0 };
  for (const s of listaDe(tipo)) for (const i of s.items) {
    r.total++;
    const e = ((items || {})[i.id] || {}).e;
    if (!e) continue;
    r.hechos++; r[e]++;
    if (e === 'mal' && i.s) r.seguridad++;
  }
  return r;
}

// Veredicto propuesto: rojo en seguridad o 4+ rojos → reparar antes de vender; sin rojos → apto
export function veredictoPropuesto(tipo, items) {
  const r = recuento(tipo, items);
  if (r.mal >= 8) return 'no';
  if (r.mal > 0) return 'reparar';
  return 'apto';
}

// Reparaciones recomendadas a partir de los puntos en rojo y ámbar
export function recomendacionesDe(tipo, items) {
  const out = [];
  for (const s of listaDe(tipo)) for (const i of s.items) {
    const x = (items || {})[i.id] || {};
    if (x.e !== 'mal' && x.e !== 'aviso') continue;
    const med = ['mm4', 'pct', 'v', 'txt'].includes(i.m) ? medidaTexto(i.m, x.v) : '';
    out.push({ t: (i.t.replace(/\s*\(.*\)$/, '') + ([x.n, med].filter(Boolean).length ? ': ' + [x.n, med].filter(Boolean).join(' · ') : '')).slice(0, 300), p: x.e === 'mal' ? (i.s ? 'antes' : 'recomendable') : 'vigilar', h: '', imp: '', item: i.id });
  }
  const orden = { antes: 0, recomendable: 1, vigilar: 2 };
  return out.sort((a, b) => orden[a.p] - orden[b.p]);
}
