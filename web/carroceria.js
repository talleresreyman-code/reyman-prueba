// Dibujo del coche visto desde arriba (delante a la derecha) para el estado a la entrada de la recepción y la orden de reparación
// (24/11/2026, José: «algo más actual»). Un dibujo por tipo de carrocería: turismo, SUV, monovolumen y furgoneta; el tipo sale solo
// del modelo y se puede cambiar en la recepción. Lo usan la app (web/recepcion-ot.js) y la OR en PDF (server/modules/archivo/molde.js).
// Sin dependencias: vale en el navegador y en Node.
export const TIPOS = { turismo: 'Turismo', suv: 'SUV / todoterreno', monovolumen: 'Monovolumen', furgoneta: 'Furgoneta' };

// Medidas de cada tipo en el lienzo de 210 × 108 (centro y = 54). x0 detrás, x1 delante; w media anchura; techo [r0, r1];
// luna trasera [lt0, r0], parabrisas [r1, p1]; rr / rf radio de las esquinas de detrás y de delante; ej ejes (rueda trasera y delantera)
const G = {
  turismo:     { x0: 14, x1: 196, w: 37, lt0: 44, r0: 62, r1: 134, p1: 154, rr: 14, rf: 20, ej: [46, 160] },
  suv:         { x0: 12, x1: 196, w: 40, lt0: 34, r0: 46, r1: 140, p1: 157, rr: 10, rf: 16, ej: [44, 162] },
  monovolumen: { x0: 14, x1: 196, w: 39, lt0: 26, r0: 36, r1: 140, p1: 170, rr: 11, rf: 22, ej: [44, 164] },
  furgoneta:   { x0: 8, x1: 200, w: 40, lt0: 8, r0: 8, r1: 166, p1: 182, rr: 5, rf: 14, ej: [40, 172] }
};
const CY = 54;
const n = v => Math.round(v * 10) / 10;

// Tipo de carrocería por el modelo (si no se sabe, turismo)
const PAL = {
  furgoneta: /\b(TRANSIT|TOURNEO|SPRINTER|VITO|CITAN|KANGOO|BERLINGO|PARTNER|RIFTER|CADDY|TRANSPORTER|CRAFTER|MULTIVAN|CARAVELLE|TRAFIC|MASTER|DUCATO|DOBLO|SCUDO|TALENTO|JUMPY|JUMPER|EXPERT|BOXER|VIVARO|MOVANO|COMBO|PROACE|HIACE|NV200|NV300|NV400|PRIMASTAR|INTERSTAR|DAILY|EXPRESS|DOKKER|STARIA|H-?1|FIORINO|NEMO|BIPPER|CONNECT|COURIER|TOWNSTAR|CITAN|ESPACE VAN)\b/,
  monovolumen: /\b(TOURAN|SHARAN|ALHAMBRA|ZAFIRA|MERIVA|PICASSO|SPACETOURER|SCENIC|ESPACE|GALAXY|S-?MAX|C-?MAX|B-?MAX|GRAND C4|C8|807|VERSO|PRIUS\+|ODYSSEY|CARENS|MPV|5008 ?I\b|SERIE 2 (ACTIVE|GRAN) TOURER|2 (ACTIVE|GRAN) TOURER|CLASE ?B|B ?\d{3}|CLASE ?V|CLASE ?R|ORLANDO|LODGY|SPACE STAR|NOTE|TOURER)\b/,
  suv: /\b(QASHQAI|JUKE|X-?TRAIL|ARIYA|TIGUAN|T-?ROC|T-?CROSS|TOUAREG|TAIGO|ID\.?[45]|ATECA|ARONA|TARRACO|FORMENTOR|KUGA|PUMA|ECOSPORT|EDGE|EXPLORER|BRONCO|CAPTUR|KADJAR|AUSTRAL|ARKANA|KOLEOS|DUSTER|JOGGER|BIGSTER|2008|3008|5008|4008|C3 AIRCROSS|C5 AIRCROSS|C4 CACTUS|C5 X|DS ?[37] CROSSBACK|DS ?7|CROSSLAND|GRANDLAND|MOKKA|ANTARA|FRONTERA|TUCSON|KONA|SANTA FE|IX35|IX20|BAYON|SPORTAGE|SORENTO|NIRO|STONIC|XCEED|EV6|RAV-?4|C-?HR|YARIS CROSS|COROLLA CROSS|LAND CRUISER|HILUX|CR-?V|HR-?V|ZR-?V|CX-?\d+|MX-?30|FORESTER|OUTBACK|XV|CROSSTREK|VITARA|S-?CROSS|JIMNY|IGNIS|ASX|OUTLANDER|ECLIPSE CROSS|PAJERO|L200|NAVARA|RANGER|AMAROK|X[1-7]\b|IX\d?\b|Q[2-8]\b|E-?TRON|GL[ABCEKS]\b|GLA|GLB|GLC|GLE|GLS|ML\b|EQ[ABC]\b|XC ?\d0|EX30|EX90|COMPASS|RENEGADE|CHEROKEE|WRANGLER|AVENGER|KAMIQ|KAROQ|KODIAQ|ENYAQ|DEFENDER|DISCOVERY|EVOQUE|VELAR|RANGE ROVER|MACAN|CAYENNE|STELVIO|TONALE|500X|600|TIVOLI|KORANDO|REXTON|TORRES|MG ?(ZS|HS|EHS)|ZS\b|HS\b|SEAL U|ATTO|JAECOO|OMODA|TIGGO|BYD)\b/
};
export function tipoCarroceria(marca, modelo) {
  const t = (' ' + String(marca || '') + ' ' + String(modelo || '') + ' ').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/\b(FURGON|FURGONETA|VAN|COMBI|KOMBI|CHASIS|CAJA ABIERTA)\b/.test(t) || PAL.furgoneta.test(t)) return 'furgoneta';
  if (PAL.monovolumen.test(t)) return 'monovolumen';
  if (/\b(SUV|4X4|TODO ?TERRENO|CROSSOVER)\b/.test(t) || PAL.suv.test(t)) return 'suv';
  return 'turismo';
}
export const tipoValido = t => Object.prototype.hasOwnProperty.call(G, t) ? t : 'turismo';

// Punto de cada zona de la lista (para numerar los daños elegidos por zonas)
export function zonasXY(tipo) {
  const g = G[tipoValido(tipo)], w = g.w, techo = (g.r0 + g.r1) / 2;
  return {
    'Delantera': [g.x1 - 4, CY], 'Trasera': [g.x0 + 4, CY], 'Lateral izquierdo': [techo, CY - w + 3], 'Lateral derecho': [techo, CY + w - 3],
    'Techo': [techo + 10, CY], 'Capó': [(g.p1 + g.x1) / 2, CY], 'Llantas / neumáticos': [g.ej[1], CY + w + 1], 'Cristales / lunas': [(g.r1 + g.p1) / 2, CY - 14],
    'Retrovisores': [g.r1 + 4, CY - w - 4], 'Faros / pilotos': [g.x1 - 9, CY - w + 9], 'Interior / tapicería': [techo - 16, CY + 10], 'Bajos': [techo - 16, CY + w - 11]
  };
}
// Zona más cercana a un punto tocado en el dibujo (de las zonas que tenga el taller; si no está en el dibujo, se queda fuera)
export function zonaCercana(tipo, x, y, zonas) {
  const xy = zonasXY(tipo); let mejor = null, dmin = Infinity;
  for (const z of zonas || Object.keys(xy)) { const p = xy[z]; if (!p) continue; const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < dmin) { dmin = d; mejor = z; } }
  return mejor || '';
}

// El dibujo. marcas: [{ x, y, n }] (número en el círculo) · color: el de la marca del taller · opts.id / opts.clase / opts.ancho
export function svgCoche(tipo, marcas = [], color = '#1C6DD0', opts = {}) {
  tipo = tipoValido(tipo);
  const g = G[tipo], { x0, x1, w, lt0, r0, r1, p1, rr, rf } = g, t = tipo === 'furgoneta' ? 0.5 : 1.5;   // t: el morro un poco más estrecho
  const tinta = '#26313F', cristal = '#DCE7F2', carro = '#FFFFFF', suave = '#8D98A5';
  const yA = CY - w, yB = CY + w;
  // carrocería: esquinas redondeadas y el morro algo más estrecho
  const cuerpo = `M${x0 + rr} ${yA} L${x1 - rf} ${yA + t} Q${x1 - 2} ${yA + t + 1} ${x1} ${yA + t + rf * 0.9} L${x1} ${yB - t - rf * 0.9} Q${x1 - 2} ${yB - t - 1} ${x1 - rf} ${yB - t} L${x0 + rr} ${yB} Q${x0} ${yB} ${x0} ${yB - rr} L${x0} ${yA + rr} Q${x0} ${yA} ${x0 + rr} ${yA} Z`;
  // ruedas (asoman por los lados)
  const rueda = (cx, y) => `<rect x="${cx - 13}" y="${y - 3.2}" width="26" height="6.4" rx="3" fill="${tinta}"/>`;
  const ruedas = g.ej.map(cx => rueda(cx, yA + 0.6) + rueda(cx, yB - 0.6)).join('');
  // parabrisas y luna trasera (vidrio curvo), ventanillas laterales y techo
  const wi = w - 6, wo = w - 11;
  const parabrisas = `<path d="M${r1} ${CY - wi} L${p1} ${CY - wo} Q${p1 + 5} ${CY} ${p1} ${CY + wo} L${r1} ${CY + wi} Q${r1 + 3} ${CY} ${r1} ${CY - wi} Z" fill="${cristal}" stroke="${tinta}" stroke-width="1.1" stroke-linejoin="round"/>`;
  const luna = r0 > lt0 + 3 ? `<path d="M${r0} ${CY - wi} L${lt0} ${CY - wo + 1} Q${lt0 - 3} ${CY} ${lt0} ${CY + wo - 1} L${r0} ${CY + wi} Q${r0 - 2} ${CY} ${r0} ${CY - wi} Z" fill="${cristal}" stroke="${tinta}" stroke-width="1.1" stroke-linejoin="round"/>` : '';
  const lateral = y0 => `<path d="M${r0 + 2} ${y0} L${r1 - 2} ${y0}" stroke="${cristal}" stroke-width="3.2" stroke-linecap="round"/>`;
  const vent = tipo === 'furgoneta' ? `<path d="M${r1 - 26} ${yA + 3.2} L${r1 - 2} ${yA + 3.2} M${r1 - 26} ${yB - 3.2} L${r1 - 2} ${yB - 3.2}" stroke="${cristal}" stroke-width="3.2" stroke-linecap="round"/>` : lateral(yA + 3.4) + lateral(yB - 3.4);
  const techo = tipo === 'furgoneta'
    ? `<rect x="${x0 + 4}" y="${yA + 6}" width="${r1 - x0 - 8}" height="${2 * w - 12}" rx="4" fill="none" stroke="${suave}" stroke-width="0.8"/>` +
      Array.from({ length: 6 }, (_, i) => { const x = x0 + 22 + i * ((r1 - x0 - 40) / 5); return `<path d="M${n(x)} ${yA + 9} L${n(x)} ${yB - 9}" stroke="${suave}" stroke-width="0.7"/>`; }).join('') +
      `<path d="M${x0} ${CY} L${x0 + 5} ${CY}" stroke="${tinta}" stroke-width="1"/>`
    : `<rect x="${r0 + 2}" y="${CY - wi + 1}" width="${r1 - r0 - 4}" height="${2 * wi - 2}" rx="${tipo === 'suv' ? 5 : 9}" fill="#F5F8FB" stroke="${suave}" stroke-width="0.8"/>` +
      (tipo === 'suv' ? `<path d="M${r0 + 10} ${CY - wi + 6} L${r1 - 10} ${CY - wi + 6} M${r0 + 10} ${CY + wi - 6} L${r1 - 10} ${CY + wi - 6}" stroke="${suave}" stroke-width="1.4" stroke-linecap="round"/>` : '');
  // capó con sus pliegues, retrovisores, faros y pilotos, líneas de las puertas
  const capo = `<path d="M${p1 + 4} ${CY - wo + 3} Q${(p1 + x1) / 2} ${CY - wo + 1} ${x1 - 6} ${CY - wo + 5} M${p1 + 4} ${CY + wo - 3} Q${(p1 + x1) / 2} ${CY + wo - 1} ${x1 - 6} ${CY + wo - 5}" fill="none" stroke="${suave}" stroke-width="0.8"/>`;
  const espejo = arriba => `<path d="M${r1 + 1} ${arriba ? yA + 1 : yB - 1} L${r1 + 3} ${arriba ? yA - 5 : yB + 5} Q${r1 + 8} ${arriba ? yA - 7 : yB + 7} ${r1 + 12} ${arriba ? yA - 4 : yB + 4} L${r1 + 9} ${arriba ? yA + 1 : yB - 1} Z" fill="${carro}" stroke="${tinta}" stroke-width="1" stroke-linejoin="round"/>`;
  const fy = rf * 0.7 + t + 2;   // los faros, dentro de la esquina delantera
  const faro = arriba => `<path d="M${x1 - 4} ${arriba ? yA + fy : yB - fy} Q${x1 - 8} ${arriba ? yA + fy - 5 : yB - fy + 5} ${x1 - 16} ${arriba ? yA + t + 3 : yB - t - 3}" fill="none" stroke="#E7A93C" stroke-width="2.6" stroke-linecap="round"/>`;
  const piloto = y => `<path d="M${x0 + 1.5} ${y} l0 ${y < CY ? 9 : -9}" stroke="#D9534F" stroke-width="2.6" stroke-linecap="round"/>`;
  const puertas = tipo === 'furgoneta' ? `<path d="M${r1 - 30} ${yA} l0 5 M${r1 - 30} ${yB} l0 -5" stroke="${tinta}" stroke-width="0.9"/>`
    : [r0 + (r1 - r0) * 0.45].map(x => `<path d="M${n(x)} ${yA} l0 5 M${n(x)} ${yB} l0 -5" stroke="${tinta}" stroke-width="0.9"/>`).join('');
  const nums = marcas.map((m, i) => `<g><circle cx="${n(m.x)}" cy="${n(m.y)}" r="7" fill="${color}" stroke="#fff" stroke-width="1.4"/><text x="${n(m.x)}" y="${n(m.y + 3.1)}" font-size="8.5" font-family="Saira, Arial, sans-serif" font-weight="700" fill="#fff" text-anchor="middle">${m.n != null ? m.n : i + 1}</text></g>`).join('');
  return `<svg${opts.id ? ` id="${opts.id}"` : ''}${opts.clase ? ` class="${opts.clase}"` : ''} viewBox="0 0 210 108"${opts.ancho ? ` width="${opts.ancho}" height="${n(opts.ancho * 108 / 210)}"` : ''} role="img" aria-label="Esquema del vehículo (${TIPOS[tipo]}) con los daños marcados" style="flex:none">` +
    `<text x="3" y="54" font-size="6.5" font-family="Saira, Arial, sans-serif" font-weight="600" letter-spacing=".08em" fill="${suave}" text-anchor="middle" transform="rotate(-90 3 54)" dy="2">TRASERA</text>` +
    `<text x="207" y="54" font-size="6.5" font-family="Saira, Arial, sans-serif" font-weight="600" letter-spacing=".08em" fill="${suave}" text-anchor="middle" transform="rotate(90 207 54)" dy="2">DELANTERA</text>` +
    ruedas + espejo(true) + espejo(false) + `<path d="${cuerpo}" fill="${carro}" stroke="${tinta}" stroke-width="1.6" stroke-linejoin="round"/>` +
    capo + vent + techo + luna + parabrisas + puertas + faro(true) + faro(false) + piloto(yA + 5) + piloto(yB - 5) + nums + '</svg>';
}
