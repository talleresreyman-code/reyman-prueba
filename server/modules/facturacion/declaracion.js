// Declaración responsable del sistema informático de facturación (RD 1007/2023, art. 13; Orden HAC/1177/2024, art. 15).
// La app factura con su propio módulo (productor: Talleres Reyman, S.L., desarrollo propio) y manda los registros a la AEAT
// por la API de Verifacti, que es otro componente con su propia declaración (se enseña debajo, la que da su API).
// Cada versión del módulo de facturación necesita su declaración: al cambiar algo de server/modules/facturacion
// que afecte al cumplimiento, se sube FAC_VERSION y se añade su fila en DECLARACIONES (las anteriores se conservan:
// /declaracion-responsable/historico). Es pública (sin sesión), como pide la AEAT, y se ve también dentro de la app.
import { fac, emisorDe } from './base.js';
import { resolverTenant } from '../../tenants.js';

export const FAC_VERSION = '1.0.6';

export const PRODUCTOR = {
  razon: 'TALLERES REYMAN, S.L.', nif: 'B80489222',
  direccion: 'Camino Puente Viejo, 1D (frente a C/ Ávila), 28500 Arganda del Rey (Madrid), España',
  correo: 'talleresreyman@gmail.com', web: 'https://www.talleresreyman.com'
};

// Historial de declaraciones: la última es la vigente. Nunca se borra ni se cambia una ya publicada.
export const DECLARACIONES = [
  { version: '1.0.0', fecha: '2026-11-22', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'Primera versión: facturas completas, simplificadas y rectificativas, anulación y subsanación, envío a la AEAT por la API de Verifacti en modalidad VERI*FACTU.' },
  { version: '1.0.1', fecha: '2026-11-24', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'La referencia de la orden de trabajo que aparece en la factura usa la numeración de la OT de la app (serie A, continuando la de GemiCar). Sin cambios en el cálculo, la numeración de las facturas, los registros ni el envío a la AEAT.' },
  { version: '1.0.2', fecha: '2026-11-30', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'La factura puede prepararse desde uno o varios albaranes de venta hechos en la aplicación (del mismo cliente). Los albaranes facturados quedan bloqueados y vuelven a estar abiertos si la factura se anula. No cambian el cálculo, la numeración, los registros ni el envío.' },
  { version: '1.0.3', fecha: '2026-12-01', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'En producción, mientras un tipo de factura no tenga ninguna factura real en el año, se puede elegir la serie y el siguiente número para seguir la numeración del programa de facturación anterior (serie con formato código/número). La serie propia de ese tipo deja de usarse. El cambio queda en el registro de eventos. No cambian el cálculo, los registros de facturación ni su envío.' },
  { version: '1.0.4', fecha: '2026-12-04', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'La fecha de operación (el día en que se hizo el trabajo) no puede ser posterior al día de expedición: la aplicación no deja guardarla ni emitir la factura con ella. Si el proveedor no admitió el registro de alta por sus datos (error 400 o 422), la factura no existe en Verifacti ni en la AEAT y puede enviarse corregida (fecha de operación, nombre o NIF del cliente) mediante un nuevo registro que se remite como alta; la factura emitida no se modifica y el PDF muestra la fecha de operación corregida. Los registros anteriores sustituidos dejan de contarse como pendientes. No cambian el cálculo ni la numeración.' },
  { version: '1.0.5', fecha: '2026-12-05', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'Una orden de trabajo no se factura dos veces sin aviso: al facturar albaranes se avisa también si la orden ya tiene una factura hecha directamente desde ella. Los albaranes quedan facturados en la misma operación que expide la factura; si otro usuario los ha facturado a la vez, la factura no se expide. No cambian el cálculo, la numeración, los registros ni el envío.' },
  { version: '1.0.6', fecha: '2026-12-05', lugar: 'Arganda del Rey (Madrid) – España',
    cambios: 'Las rectificativas por diferencias de una factura no pueden abonar en total más de lo facturado, y una factura solo admite una rectificativa por sustitución (las rectificativas anuladas no cuentan). Dos rectificativas o dos anulaciones pedidas a la vez sobre la misma factura se tramitan una detrás de otra, de modo que no se duplican. No cambian el cálculo, la numeración, los registros ni el envío.' }
];

export const SISTEMA = {
  nombre: 'App Reyman · Facturación',
  codigo: 'AR',
  componentes: [
    'Aplicación web (PWA) que se usa desde el navegador de ordenadores, tabletas y móviles; no se instala nada en el equipo del usuario.',
    'Servidor propio (Node.js y base de datos PostgreSQL) en un servidor privado virtual en la Unión Europea: guarda las facturas, sus registros y el registro de eventos, que no se pueden modificar ni borrar (lo impide la propia base de datos) y van encadenados con huella SHA-256.',
    'Componente de remisión a la AEAT: API de Verifacti (VERI*FACTU). La app le envía cada registro de alta, anulación o subsanación en el momento de expedir la factura; Verifacti genera el registro, lo remite a la AEAT y devuelve el estado, la huella y el código QR, que la app imprime en la factura con la leyenda «VERI*FACTU». Si el servicio no responde, la app no expide la factura: entrega un justificante provisional y reenvía el registro con la marca de incidencia cuando vuelve el servicio.',
    'Funciones principales: borradores desde las órdenes de trabajo, numeración correlativa sin huecos por serie y año, facturas completas (F1), simplificadas (F2) y rectificativas (R1–R5, por diferencias o por sustitución), anulación y subsanación de registros, PDF con QR tributario, conservación del XML de cada registro, cobros y libro de facturas emitidas.'
  ],
  soloVerifactu: true,
  variosObligados: true
};

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fechaLarga = f => { const d = new Date(f + 'T12:00:00Z'); return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }); };

// Datos de la declaración de Verifacti que devolvió su API (Ajustes de Facturación → Probar conexión), si los hay
async function declaracionVerifacti(tenant) {
  if (!tenant) return null;
  try {
    return await fac(tenant.id, async c => {
      const e = await emisorDe(c, tenant);
      const p = await c.one("SELECT opciones FROM fac_proveedor WHERE tenant_id=$1 AND emisor_id=$2 AND activo AND opciones ? 'declaracion' ORDER BY (entorno='prod') DESC LIMIT 1", [tenant.id, e.id]);
      return p ? p.opciones.declaracion : null;
    });
  } catch (e) { return null; }
}
function htmlVerifacti(d) {
  if (!d) return '<p>Verifacti publica su propia declaración responsable como productor de ese componente; la app la muestra aquí en cuanto la obtiene de su API.</p>';
  if (typeof d === 'string') return '<pre>' + esc(d.slice(0, 6000)) + '</pre>';
  if (d.texto) return '<pre>' + esc(String(d.texto).slice(0, 6000)) + '</pre>';
  const filas = [];
  const recorre = (o, pre, prof) => { if (prof > 3 || !o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object') recorre(v, pre + k + ' · ', prof + 1); else if (v !== '' && v != null) filas.push([pre + k, String(v)]); } };
  recorre(d, '', 0);
  return filas.length ? '<table>' + filas.slice(0, 60).map(([k, v]) => '<tr><th>' + esc(k.replace(/_/g, ' ')) + '</th><td>' + esc(v.slice(0, 600)) + '</td></tr>').join('') + '</table>' : '<pre>' + esc(JSON.stringify(d).slice(0, 4000)) + '</pre>';
}

export function htmlDeclaracion(dec, verifacti, { vigente = true } = {}) {
  const P = PRODUCTOR, S = SISTEMA;
  const ap = (n, t, v) => '<div class="ap"><b>' + n + ')</b> ' + t + ':<div class="v">' + v + '</div></div>';
  return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Declaración responsable · ' + esc(S.nombre) + ' ' + esc(dec.version) + '</title>' +
    '<style>body{font:15px/1.5 system-ui,Arial,sans-serif;color:#1F2732;max-width:820px;margin:0 auto;padding:20px}h1{font-size:20px;color:#0D5C9C}h2{font-size:16px;margin-top:22px;color:#0D5C9C}.ap{margin:10px 0}.v{margin:3px 0 0 18px}ul{margin:4px 0}table{border-collapse:collapse;font-size:13px}th,td{border:1px solid #dfe1e3;padding:4px 8px;text-align:left;vertical-align:top}pre{white-space:pre-wrap;font-size:12.5px;background:#f2f3f5;padding:10px;border-radius:8px}.av{background:#fff4e0;padding:8px 12px;border-radius:8px}</style></head><body>' +
    (vigente ? '' : '<p class="av">Esta declaración corresponde a una versión anterior. <a href="/declaracion-responsable">Ver la vigente</a>.</p>') +
    '<h1>DECLARACIÓN RESPONSABLE DEL SISTEMA INFORMÁTICO DE FACTURACIÓN</h1>' +
    ap('1.a', 'Nombre del sistema informático a que se refiere esta declaración responsable', esc(S.nombre)) +
    ap('1.b', 'Código identificador del sistema informático a que se refiere el apartado a) de esta declaración responsable', esc(S.codigo)) +
    ap('1.c', 'Identificador completo de la versión concreta del sistema informático a que se refiere esta declaración responsable', esc(dec.version)) +
    ap('1.d', 'Componentes, hardware y software, de que consta el sistema informático a que se refiere esta declaración responsable, junto con una breve descripción de lo que hace dicho sistema informático y de sus principales funcionalidades', '<ul>' + S.componentes.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul>') +
    ap('1.e', 'Indicación de si el sistema informático a que se refiere esta declaración responsable se ha producido de tal manera que, a los efectos de cumplir con el Reglamento, solo pueda funcionar exclusivamente como «VERI*FACTU»', S.soloVerifactu ? 'S (sí): solo funciona como «VERI*FACTU».' : 'N (no).') +
    ap('1.f', 'Indicación de si el sistema informático a que se refiere esta declaración responsable permite ser usado por varios obligados tributarios o por un mismo usuario para dar soporte a la facturación de varios obligados tributarios', S.variosObligados ? 'S (sí): admite varios talleres, cada uno con sus datos, series y registros separados.' : 'N (no).') +
    ap('1.g', 'Tipos de firma utilizados para firmar los registros de facturación y de evento en el caso de que el sistema informático a que se refiere esta declaración responsable no sea utilizado como «VERI*FACTU»', 'No procede: el sistema funciona exclusivamente como «VERI*FACTU».') +
    ap('1.h', 'Razón social de la entidad productora del sistema informático a que se refiere esta declaración responsable', esc(P.razon)) +
    ap('1.i', 'Número de identificación fiscal (NIF) español de la entidad productora del sistema informático a que se refiere esta declaración responsable', esc(P.nif)) +
    ap('1.j', 'Dirección postal completa de contacto de la entidad productora del sistema informático a que se refiere esta declaración responsable', esc(P.direccion)) +
    ap('1.k', 'Declaración', 'La entidad productora del sistema informático a que se refiere esta declaración responsable hace constar que dicho sistema informático, en la versión indicada en ella, cumple con lo dispuesto en el artículo 29.2.j) de la Ley 58/2003, de 17 de diciembre, General Tributaria, en el Reglamento que establece los requisitos que deben adoptar los sistemas y programas informáticos o electrónicos que soporten los procesos de facturación de empresarios y profesionales, y la estandarización de formatos de los registros de facturación, aprobado por el Real Decreto 1007/2023, de 5 de diciembre, en la Orden HAC/1177/2024, de 17 de octubre, y en la sede electrónica de la Agencia Estatal de Administración Tributaria para todo aquello que complete las especificaciones de dicha orden.') +
    ap('1.l', 'Fecha y lugar en que la entidad productora de este sistema informático suscribe esta declaración responsable', esc(fechaLarga(dec.fecha)) + ' · ' + esc(dec.lugar)) +
    '<h2>ANEXO</h2>' +
    ap('2.a', 'Otras formas de contacto con la entidad productora del sistema informático a que se refiere esta declaración responsable', 'Correo electrónico: ' + esc(P.correo)) +
    ap('2.b', 'Direcciones de internet de la entidad productora del sistema informático a que se refiere esta declaración responsable', esc(P.web) + '<br>Declaraciones de versiones anteriores: <a href="/declaracion-responsable/historico">/declaracion-responsable/historico</a>') +
    ap('2.c', 'Especificaciones', 'El sistema informático a que se refiere esta declaración responsable cumple las diferentes especificaciones técnicas y funcionales contenidas en la Orden HAC/1177/2024, de 17 de octubre, y en la sede electrónica de la Agencia Estatal de Administración Tributaria para todo aquello que complete las especificaciones de dicha orden.') +
    '<h2>Componente de remisión a la AEAT (Verifacti)</h2>' +
    '<p>Para remitir los registros a la AEAT, este sistema usa la API de Verifacti, componente de otro productor con su propia declaración responsable:</p>' + htmlVerifacti(verifacti) +
    '<p style="color:#5d6672;font-size:13px;margin-top:20px">Cambios de esta versión: ' + esc(dec.cambios || '') + '</p></body></html>';
}

export function registrarDeclaracion(app) {
  const pagina = async (req, reply, dec, vigente) => {
    const tenant = await resolverTenant(req.headers.host).catch(() => null);
    return reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-cache').send(htmlDeclaracion(dec, await declaracionVerifacti(tenant), { vigente }));
  };
  app.get('/declaracion-responsable', async (req, reply) => pagina(req, reply, DECLARACIONES[DECLARACIONES.length - 1], true));
  app.get('/declaracion-responsable/historico', async (req, reply) => reply.type('text/html; charset=utf-8').send(
    '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Declaraciones responsables · historial</title><style>body{font:15px/1.5 system-ui,Arial,sans-serif;max-width:820px;margin:0 auto;padding:20px}</style></head><body>' +
    '<h1 style="font-size:20px">Declaraciones responsables de ' + esc(SISTEMA.nombre) + '</h1><ul>' +
    DECLARACIONES.slice().reverse().map((d, i) => '<li><a href="/declaracion-responsable/' + esc(d.version) + '">Versión ' + esc(d.version) + '</a> · suscrita el ' + esc(fechaLarga(d.fecha)) + (i === 0 ? ' · <b>vigente</b>' : '') + '</li>').join('') + '</ul></body></html>'));
  app.get('/declaracion-responsable/:version', async (req, reply) => {
    const d = DECLARACIONES.find(x => x.version === req.params.version);
    if (!d) return reply.code(404).type('text/html; charset=utf-8').send('No existe esa versión. <a href="/declaracion-responsable/historico">Ver todas</a>');
    return pagina(req, reply, d, d === DECLARACIONES[DECLARACIONES.length - 1]);
  });
}
