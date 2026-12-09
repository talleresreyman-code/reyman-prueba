// Molde común de los documentos al cliente (diseño aprobado por José, 20/11/2026; maqueta «Documentos Talleres Reyman»).
// Un solo diseño para todos los talleres: cada uno pone en Ajustes su logo de cabecera, sus colores, sus datos y sus textos
// legales (config.documentos). Sin recuadros: la «línea» gris del logo cruza la cabecera, el total lleva el corte en
// diagonal de las letras CGA y la matrícula va como una placa. A4, una cara; si no caben las líneas, el PDF sigue en la
// página siguiente (la cabecera de la tabla se repite) y el pie de cada página lleva el documento y «Página X de Y».
import { svgCoche, zonasXY, tipoValido } from '../../../web/carroceria.js';
import path from 'node:path';
import { b64, RAIZ } from '../taller/mantenimiento.js';
import { empresa, archivoDataUrl } from '../../empresa.js';
import { calcular, textoDec } from '../taller/albaran-calculo.js';

export const DOCUMENTOS_BASE = {
  marca: '#0D5C9C', linea: '#A4A9AF', conservarAnios: 6, bloqueoMeses: 12, prefijoPresupuesto: 'PRE A-',
  // Textos legales copiados de los documentos de GemiCar (20/11/2026), con la dirección 1D
  rgpd: 'PROTECCIÓN DATOS: Reglamento Europeo de Protección de Datos 2016/679 y Ley Orgánica 3/2018 de Protección de Datos Personales y Garantía de los Derechos Digitales: Responsable: TALLERES REYMAN S.L., Camino Puente Viejo, 1D, frente C/ Ávila, 28500 de Arganda del Rey (Madrid); Finalidad: Facturación del servicio solicitado; Legitimación: Relación contractual y/o consentimiento; Conservación: Sus datos se conservarán mientras se mantenga la relación o durante los años necesarios para cumplir con las obligaciones legales; Destinatarios: Los datos no se cederán salvo que sea necesario para la realización del servicio o por obligación legal; Derechos: Puede ejercer dº acceso, rectificación, supresión, limitación, portabilidad, oposición y a presentar una reclamación ante la AEPD. Puede consultar información adicional en nuestras instalaciones.',
  garantia: 'Todas las reparaciones o instalaciones están garantizadas por 3 meses o 2.000 Km. (excepto vehículos industriales en el que el plazo será de 15 días). Art. 16 del R.D. 1457/1986, de 10 de enero. La garantía se entiende total, incluyendo mano de obra, piezas sustituidas, servicio de grúa, desplazamiento de operarios e impuestos, y su cumplimiento se realizará sin que quepa postergación. La manipulación por terceros de las piezas garantizadas puede invalidar la garantía.',
  mercantil: 'Inscrita en el Registro Mercantil de Madrid, Tomo 5.178, Folio 93, Sección 8, Hoja M-84809, Inscripción 6ª. C.I.F. B80489222',
  validezPresupuesto: 'Este presupuesto tiene una validez de 12 días hábiles.',
  aceptaPresupuesto: 'El cliente acepta el presupuesto anteriormente descrito.',
  // Condiciones que el cliente ve y acepta antes de aceptar el presupuesto (encargo de José, 24/11/2026)
  condicionesPresupuesto: 'El cliente declara haber sido informado, antes de aceptar este presupuesto, del detalle de los trabajos, de las piezas que se van a montar (con su marca y referencia) y de su precio. ' +
    'El material se factura a precio de venta al público según la tarifa del fabricante o del proveedor. El precio incluye el suministro inmediato de la pieza, su verificación y su montaje, y la garantía de la reparación de 3 meses o 2.000 km (o el plazo superior de la pieza), que cubre piezas, mano de obra y desplazamientos. ' +
    'Cualquier trabajo adicional que surja durante la reparación se comunicará antes de hacerlo, con su importe, y solo se hará con la aceptación expresa del cliente. ' +
    'Las piezas sustituidas quedan a disposición del cliente.',
  // Códigos de tasas e impuestos medioambientales (empiezan por) → grupo del resumen
  tasas: ['SIGAUS | Residuos (aceite usado)', 'NFU | Neumáticos fuera de uso (NFU)', 'IEGF | Impuesto gases fluorados', 'RESID | Residuos del taller']
};
const HEX = /^#[0-9a-f]{6}$/i;
export function configDocumentos(tenant) {
  const c = Object.assign({}, DOCUMENTOS_BASE, Object.fromEntries(Object.entries(((tenant && tenant.config) || {}).documentos || {}).filter(([, v]) => v != null && v !== '')));
  if (!HEX.test(c.marca)) c.marca = DOCUMENTOS_BASE.marca;
  if (!HEX.test(c.linea)) c.linea = DOCUMENTOS_BASE.linea;
  c.preSiguiente = Number((((tenant && tenant.config) || {}).numeracion || {}).preSiguiente) || 0;   // Ajustes → Series y numeración
  return c;
}

export const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const eur = v => v == null || v === '' ? '' : Number(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = (v, dec = 3) => { const t = textoDec(v, dec); return t == null ? String(v) : Number(t).toLocaleString('es-ES', { maximumFractionDigits: dec }); };
export const dia = d => { if (!d) return ''; const s = d instanceof Date ? d.toISOString() : String(d); const m = s.match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
export const fechaHora = d => d ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).replace(',', ' ·') : '';
export const placa = m => String(m || '').replace(/^(\d{4})([A-Z]{3})$/, '$1 $2');

let FUENTES = null;
function fuentes() {
  if (FUENTES) return FUENTES;
  const p = (w, n) => { const d = b64(path.join(RAIZ, 'server/assets/fonts/Poppins-' + n + '.ttf')); return d ? `@font-face{font-family:Poppins;font-weight:${w};src:url(data:font/ttf;base64,${d}) format('truetype')}` : ''; };
  const s = w => { const d = b64(path.join(RAIZ, 'server/assets/fonts/saira-latin-' + w + '-normal.woff2')); return d ? `@font-face{font-family:Saira;font-weight:${w};src:url(data:font/woff2;base64,${d}) format('woff2')}` : ''; };
  const r = w => { const d = b64(path.join(RAIZ, 'server/assets/fonts/roboto-condensed-latin-' + w + '-normal.woff2')); return d ? `@font-face{font-family:'Roboto Condensed';font-weight:${w};src:url(data:font/woff2;base64,${d}) format('woff2')}` : ''; };
  FUENTES = p(400, 'Regular') + p(500, 'Medium') + p(600, 'Bold') + s(500) + s(600) + s(700) + r(400) + r(700);
  return FUENTES;
}

// Todo lo del taller que necesita un documento
export async function contexto(tenant) {
  const cfg = configDocumentos(tenant);
  const logo = (await archivoDataUrl(tenant, 'cabecera').catch(() => '')) || (await archivoDataUrl(tenant, 'logo').catch(() => ''));
  const sello = await archivoDataUrl(tenant, 'sello').catch(() => '');
  return { cfg, emp: empresa(tenant), logo, sello };
}

const CSS = (ctx) => `${fuentes()}
*{box-sizing:border-box}
html,body{margin:0;background:#fff}
body{--marca:${ctx.cfg.marca};--gris:${ctx.cfg.linea};--tinta:#1C2430;--suave:#555E6B;--linea:#DCE0E5;--velo:#EEF3F8;--eu:#123F9A;
  font-family:Poppins,Arial,sans-serif;font-size:11.5px;line-height:1.38;color:var(--tinta);font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}
p{margin:0}
.sa{font-family:Saira,Poppins,sans-serif}
.cab2{display:grid;grid-template-columns:minmax(0,1fr) 236px;gap:24px;align-items:stretch}
.logo2{width:270px;height:auto;display:block;margin:-4px 0 0 -6px}
.logotxt{font-family:Saira,sans-serif;font-weight:700;font-size:24px;color:var(--marca);letter-spacing:.04em}
.emisor{font-size:9.5px;line-height:1.4;color:var(--suave);margin-top:4px}
.emisor .nw{white-space:nowrap}
.hoja{display:flex;flex-direction:column;min-height:272mm}
.hoja>*{flex:none}
.al-pie{margin-top:auto!important;padding-top:12px}
.emisor b{color:var(--tinta);font-weight:600;font-size:10.5px}
.docz{border-left:1.5px solid var(--marca);padding:2px 0 2px 16px;display:flex;flex-direction:column;justify-content:center;gap:5px}
.tipo{font-family:Saira,sans-serif;font-weight:700;font-size:20px;line-height:1;letter-spacing:.08em;text-transform:uppercase;color:var(--marca)}
.num{font-family:Saira,sans-serif;font-weight:600;font-size:16px;letter-spacing:.03em}
.kv{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;font-size:11px}
.kv span{color:var(--suave);font-size:9.5px;text-transform:uppercase;letter-spacing:.08em;align-self:center}
.kv b{font-weight:600;text-align:right}
.linea-r{display:block;width:100%;height:16px;color:var(--gris);margin:4px 0 2px}
.et{display:flex;align-items:center;gap:8px;font-family:Saira,sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--marca);margin:0 0 4px}
.et::after{content:"";flex:1;height:1px;background:var(--linea)}
.cv{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:24px;margin-top:8px;padding:7px 0;border-top:1.5px solid var(--tinta);border-bottom:1px solid var(--linea)}
.nombre{font-family:Saira,sans-serif;font-weight:700;font-size:14px;letter-spacing:.02em;text-transform:uppercase;line-height:1.15}
.lin{font-size:11px;margin-top:2px}.lin span{color:var(--suave)}
.datos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px 12px;margin-top:5px}
.dato small{display:block;font-size:9px;line-height:1.25;color:var(--suave);text-transform:uppercase;letter-spacing:.08em}
.dato b{font-weight:500}
.placa{display:inline-flex;align-items:stretch;height:26px;border:1.5px solid var(--tinta);border-radius:4px;overflow:hidden;background:#fff;flex:none}
.placa i{width:14px;background:var(--eu);color:#fff;font-style:normal;font-size:8px;font-weight:600;display:flex;align-items:flex-end;justify-content:center;padding-bottom:2px}
.placa span{display:flex;align-items:center;padding:0 8px;font-family:Saira,sans-serif;font-weight:700;font-size:17px;letter-spacing:.09em}
.coche{display:flex;align-items:center;gap:10px}
.modelo{font-family:Saira,sans-serif;font-weight:700;font-size:13px;text-transform:uppercase;letter-spacing:.03em;line-height:1.15}
.modelo span{display:block;font-family:Poppins,sans-serif;font-weight:400;font-size:11px;text-transform:none;letter-spacing:0;color:var(--suave)}
table.l{width:100%;border-collapse:collapse;margin-top:8px;font-size:11px}
table.l thead{display:table-header-group}
table.l tr{page-break-inside:avoid;break-inside:avoid}
table.l th{font-size:9.5px;font-weight:500;color:var(--suave);text-transform:uppercase;letter-spacing:.08em;text-align:left;padding:3px 5px;border-bottom:1.5px solid var(--tinta)}
table.l td{padding:3px 5px;border-bottom:1px solid var(--linea);vertical-align:top;line-height:1.3}
table.l .n{text-align:right;white-space:nowrap}
table.l .ref{font-family:Saira,sans-serif;font-weight:500;letter-spacing:.02em;white-space:nowrap}
table.l td.imp{font-weight:600}
table.l th:first-child,table.l td:first-child{padding-left:0}
table.l th:last-child,table.l td:last-child{padding-right:0}
table.l tr.g td{padding-top:7px;border-bottom:1px solid var(--gris);font-family:Saira,sans-serif;font-weight:700;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--marca)}
table.l tr.g td.n{color:var(--tinta);letter-spacing:.02em}
.cero{color:var(--suave)}
.bloque{break-inside:avoid;page-break-inside:avoid}
.tot{display:flex;justify-content:space-between;align-items:flex-start;gap:22px;margin-top:10px}
table.res{border-collapse:collapse;font-size:10.5px;width:100%}
table.res th{font-size:9px;font-weight:500;color:var(--suave);text-transform:uppercase;letter-spacing:.08em;text-align:left;padding:2px 6px 2px 0;border-bottom:1px solid var(--tinta)}
table.res td{padding:2px 6px 2px 0;border-bottom:1px solid var(--linea)}
table.res .n{text-align:right;white-space:nowrap;padding-right:0}
.cifras{width:250px;flex:none}
.cifras>div{display:flex;justify-content:space-between;padding:1.5px 0;font-size:11.5px}
.cifras b{font-weight:600}
.total{margin-top:5px;background:var(--marca);color:#fff;padding:7px 14px 8px;display:flex;justify-content:space-between;align-items:baseline;clip-path:polygon(0 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%)}
.total span{font-size:10px;text-transform:uppercase;letter-spacing:.1em}
.total b{font-family:Saira,sans-serif;font-weight:700;font-size:22px;letter-spacing:.02em;line-height:1;color:#fff}
.pago{margin-top:6px;border:1px solid var(--linea);padding:5px 8px;font-size:10.5px;display:flex;flex-direction:column;gap:1px}
.pago>div{display:flex;justify-content:space-between;gap:8px}
.sello{align-self:flex-start;font-family:Saira,sans-serif;font-weight:700;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--marca);border:1.5px solid var(--marca);border-radius:3px;padding:0 6px;margin-bottom:2px}
.notas{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:10.5px;margin-top:8px}
.firmas{display:grid;gap:22px;align-items:end}
.firma .hueco{height:48px;border-bottom:1.5px solid var(--tinta);position:relative;display:flex;align-items:flex-end}
.firma .hueco img{max-height:44px;max-width:100%;object-fit:contain;display:block;margin-bottom:2px}
.firma .hueco em{position:absolute;left:0;bottom:4px;font-style:normal;font-size:9.5px;color:#6E7580}
.firma p{font-size:10.5px;margin-top:3px}
.firma p b{font-weight:600}
.op{display:inline-flex;align-items:flex-start;gap:6px;font-size:11px}
.op .c{flex:none;width:12px;height:12px;border:1.5px solid var(--tinta);border-radius:3px;margin-top:1px;position:relative}
.op .c.si{background:var(--marca);border-color:var(--marca)}
.op .c.si::after{content:"";position:absolute;left:2.5px;top:0;width:3.5px;height:7px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}
.aviso{background:var(--velo);padding:6px 12px;display:flex;align-items:center;gap:10px;font-weight:600;font-size:11px;clip-path:polygon(0 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%)}
.leg{font-size:9px;line-height:1.32;color:var(--suave);text-align:justify}
.leg b{color:var(--tinta);font-weight:600}
.legal10{font-family:'Roboto Condensed',Arial,sans-serif;font-size:10pt;line-height:1.35;color:var(--tinta)}
.comb{display:flex;gap:2px;margin-top:3px}.comb span{width:11px;height:7px;background:var(--linea);border-radius:1px}.comb span.si{background:var(--marca)}
`;

export const LINEA_REYMAN = '<svg class="linea-r" viewBox="0 0 698 22" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" d="M0 20.5 C 170 9 420 2.5 698 0 L 698 2 C 420 5 170 12.5 1.5 22 Z"/></svg>';

export function pagina(ctx, titulo, cuerpo) {
  // .hoja ocupa al menos el alto útil de un A4: los textos legales (.al-pie) quedan abajo del todo y el hueco en medio
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${CSS(ctx)}</style></head><body><div class="hoja">${cuerpo}</div></body></html>`;
}

// Pie de cada página del PDF (plantilla de Chromium): texto legal del registro mercantil + documento + página
export function piePagina(ctx, docTxt) {
  const e = s => String(s || '').replace(/[&<>"]/g, '');
  return '<div style="font-family:Arial,sans-serif;font-size:7pt;color:#555E6B;width:100%;margin:0 11mm;display:flex;justify-content:space-between;gap:6mm;border-top:1px solid #DCE0E5;padding-top:1.5mm">' +
    '<span>' + e(ctx.cfg.mercantil) + '</span><span style="white-space:nowrap;color:#1C2430">' + e(docTxt) + ' · Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>';
}
export const MARGENES = { top: '9mm', bottom: '14mm', left: '11mm', right: '11mm' };

// Cabecera: logo con contacto + datos fiscales del taller | datos del documento
export function cabecera(ctx, { tipo, numero, kv = [] }) {
  const e = ctx.emp;
  const logo = ctx.logo ? `<img class="logo2" src="${ctx.logo}" alt="">` : `<div class="logotxt">${esc(e.nombre)}</div>`;
  // Datos del taller debajo del logo, cada dato sin partir (el teléfono nunca se corta)
  const nw = t => `<span class="nw">${esc(t)}</span>`;
  const fila = xs => xs.filter(Boolean).map(nw).join(' · ');
  const emisor = `<p class="emisor"><b>${esc(e.razon)}</b>${e.cif ? ' · C.I.F. ' + esc(e.cif) : ''}<br>${esc(e.dirCompleta)}<br>` +
    fila([e.telefono ? 'Telf. ' + e.telefono : '', e.email, e.web]) + (e.registros ? '<br>' + fila(String(e.registros).split(/\s*·\s*/)) : '') + '</p>';
  return `<header class="cab2"><div>${logo}${emisor}</div><div class="docz"><div class="tipo">${esc(tipo)}</div><div class="num">${esc(numero)}</div>` +
    `<div class="kv">${kv.filter(x => x && x[1] != null && x[1] !== '').map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join('')}</div></div></header>${LINEA_REYMAN}`;
}

// Franja de cliente (nombre, domicilio, NIF, teléfono) y vehículo (placa, modelo, km, bastidor…)
export function franja(c = {}, v = {}) {
  const extra = (v.extra || []).filter(x => x && x[1]);
  return `<section class="cv"><div><div class="nombre">${esc(c.nombre || '—')}</div>${c.domicilio ? `<p class="lin">${esc(c.domicilio)}</p>` : ''}` +
    `<p class="lin"><span>C.I.F./N.I.F.</span> <b>${esc(c.nif || '—')}</b> · <span>Teléfono</span> <b>${esc(c.telefono || '—')}</b>${c.codigo ? ` · <span>Cliente</span> ${esc(c.codigo)}` : ''}</p></div>` +
    `<div><div class="coche"><div class="placa"><i>E</i><span>${esc(placa(v.matricula) || '—')}</span></div><div class="modelo">${esc(v.marca || '')}<span>${esc(v.modelo || '')}</span></div></div>` +
    `<div class="datos">${v.km ? `<div class="dato"><small>Km</small><b>${Number(v.km).toLocaleString('de-DE')}</b></div>` : ''}${v.bastidor ? `<div class="dato" style="grid-column:span 2"><small>Bastidor</small><b>${esc(v.bastidor)}</b></div>` : ''}` +
    extra.map(([k, x]) => `<div class="dato"><small>${esc(k)}</small><b>${esc(x)}</b></div>`).join('') + '</div></div></section>';
}

// Grupo de una línea: mano de obra, una tasa (por el código) o recambios
function grupoDe(l, tasas) {
  if (l.tipo === 'MO') return { k: 'mo', t: 'Mano de obra' };
  const cod = String(l.codigo || '').toUpperCase().trim();
  for (const s of tasas) {
    const [c, g] = String(s).split('|').map(x => x.trim());
    if (c && cod.startsWith(c.toUpperCase())) return { k: 'tasa:' + (g || c), t: g || c };
  }
  return { k: 'rec', t: 'Recambios' };
}

// Tabla de líneas con filas de grupo y su cálculo (igual que GemiCar). lineas: [{tipo 'MO'|'RE', codigo, descripcion, unidades, precio, dto}]
export function lineasYTotales(ctx, lineas, dtoGeneral = 0, { precioTit = 'Precio' } = {}) {
  const calc = calcular(lineas, dtoGeneral);
  const grupos = new Map();
  lineas.forEach((l, i) => {
    const g = grupoDe(l, ctx.cfg.tasas || []);
    if (!grupos.has(g.k)) grupos.set(g.k, { t: g.t, mo: g.k === 'mo', filas: [], baseCent: 0, horas: 0 });
    const G = grupos.get(g.k);
    G.filas.push({ l, c: calc.lineas[i] });
    G.baseCent += calc.lineas[i].baseCent;
    if (g.k === 'mo') G.horas += Number(l.unidades) || 0;
  });
  const orden = [...grupos.entries()].sort((a, b) => (a[0] === 'rec' ? 0 : a[0] === 'mo' ? 1 : 2) - (b[0] === 'rec' ? 0 : b[0] === 'mo' ? 1 : 2));
  const filas = orden.map(([, G]) => `<tr class="g"><td colspan="5">${esc(G.t)}${G.mo ? ' · ' + num(Math.round(G.horas * 100) / 100, 2) + ' h' : ''}</td><td class="n">${eur(G.baseCent / 100)}</td></tr>` +
    G.filas.map(({ l, c }) => `<tr><td class="ref">${esc(l.codigo || '')}</td><td>${esc(l.descripcion || '')}</td><td class="n">${num(l.unidades)}${G.mo ? ' h' : ''}</td><td class="n">${eur(l.precio)}</td>` +
      `<td class="n${Number(l.dto) ? '' : ' cero'}">${Number(l.dto) ? num(l.dto, 2) : '—'}</td><td class="n imp">${eur(c.base)}</td></tr>`).join('')).join('');
  const tabla = `<table class="l"><thead><tr><th style="width:96px">Código</th><th>Descripción</th><th class="n" style="width:54px">Uds.</th><th class="n" style="width:58px">${esc(precioTit)}</th><th class="n" style="width:40px">Dto.</th><th class="n" style="width:66px">Importe</th></tr></thead><tbody>${filas}</tbody></table>`;
  const resumen = `<table class="res"><thead><tr><th>Resumen</th><th class="n">Base</th><th class="n">IVA</th></tr></thead><tbody>` +
    orden.map(([, G]) => `<tr><td>${esc(G.t)}</td><td class="n">${eur(G.baseCent / 100)}</td><td class="n">${calc.ivaPct} %</td></tr>`).join('') +
    (Number(calc.tdto) ? `<tr><td>Descuento general</td><td class="n">−${eur(calc.tdto)}</td><td></td></tr>` : '') + '</tbody></table>';
  return { calc, tabla, resumen };
}

export function cifras(calc, tituloTotal, pagoHtml = '') {
  return `<div class="cifras"><div><span>Base imponible</span><b>${eur(calc.base)} €</b></div><div><span>IVA ${calc.ivaPct} %</span><b>${eur(calc.iva)} €</b></div>` +
    `<div class="total"><span>${esc(tituloTotal)}</span><b>${eur(calc.total)} €</b></div>${pagoHtml}</div>`;
}

export const firma = (titulo, img = '', placeholder = '') => `<div class="firma"><div class="hueco">${img ? `<img src="${esc(img)}" alt="">` : ''}${!img && placeholder ? `<em>${esc(placeholder)}</em>` : ''}</div><p>${titulo}</p></div>`;
export const legal = (texto) => texto ? `<p class="leg">${esc(texto).replace(/^([A-ZÁÉÍÓÚÑ ]{4,}:)/, '<b>$1</b>')}</p>` : '';

// Dibujo del coche visto desde arriba (delante a la derecha) con los daños numerados (web/carroceria.js, el mismo que en la app):
// por zona (danos: ['Capó', …]) o en el punto exacto (opts.puntos: [{ x, y, zona }]); opts.tipo: turismo | suv | monovolumen | furgoneta
export function dibujoDanos(ctx, danos = [], opts = {}) {
  const tipo = tipoValido(opts.tipo || 'turismo');
  const xy = zonasXY(tipo);
  const marcas = (opts.puntos && opts.puntos.length) ? opts.puntos.map((p, i) => ({ x: Number(p.x), y: Number(p.y), n: i + 1 }))
    : danos.map((z, i) => { const p = xy[z] || [105, 54]; return { x: p[0], y: p[1], n: i + 1 }; });
  return svgCoche(tipo, marcas, ctx.cfg.marca, { ancho: 200 });
}
