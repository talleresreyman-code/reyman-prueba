import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import { cerrarNavegadorPdf } from './modules/taller/mantenimiento.js';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { migrate } from './db.js';
import { resolverTenant } from './tenants.js';
import { cargarUsuario } from './auth.js';
import * as core from './modules/core/routes.js';
import * as avisos from './modules/avisos/routes.js';
import * as taller from './modules/taller/routes.js';
import * as tiempos from './modules/tiempos/routes.js';
import * as jornada from './modules/jornada/routes.js';
import * as asistente from './modules/asistente/routes.js';
import * as admin from './modules/admin/routes.js';
import * as medios from './modules/medios/routes.js';
import * as acuerdo from './modules/acuerdo/routes.js';
import * as vigilante from './modules/vigilante/routes.js';
import * as indicadores from './modules/indicadores/routes.js';
import * as ayuda from './modules/ayuda/routes.js';
import * as personal from './modules/personal/routes.js';
import * as biblioteca from './modules/biblioteca/routes.js';
import * as seguridad from './modules/seguridad/routes.js';
import * as tablet from './modules/tablet/routes.js';
import * as economia from './modules/economia/routes.js';
import * as plan from './modules/plan/routes.js';
import * as widget from './modules/widget/routes.js';
import * as revisiones from './modules/revisiones/routes.js';
import * as diag from './modules/diag/routes.js';
import * as citas from './modules/citas/routes.js';
import * as compras from './modules/compras/routes.js';
import * as banco from './modules/banco/routes.js';
import * as caja from './modules/caja/routes.js';
import * as registros from './modules/registros/routes.js';
import * as datos from './modules/datos/routes.js';
import * as clientes from './modules/clientes/routes.js';
import * as llamadas from './modules/llamadas/routes.js';
import * as automaticos from './modules/automaticos/routes.js';
import * as catalogo from './modules/catalogo/routes.js';
import * as facturacion from './modules/facturacion/routes.js';
import * as materiales from './modules/materiales/routes.js';
import * as archivo from './modules/archivo/routes.js';
import * as firma from './modules/firma/routes.js';
import * as tareas from './modules/tareas/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Para añadir un módulo nuevo: crear server/modules/<id>/routes.js (exporta modulo y registrar)
// y web/modules/<id>.js, y añadirlo a esta lista.
export const MODULOS = [core, seguridad, tablet, acuerdo, avisos, tareas, citas, taller, clientes, llamadas, compras, catalogo, facturacion, materiales, registros, medios, jornada, tiempos, plan, revisiones, diag, indicadores, economia, caja, banco, personal, biblioteca, archivo, firma, asistente, datos, admin, vigilante, automaticos, ayuda, widget];

export async function crearApp({ logger = { level: config.logLevel } } = {}) {
  const app = Fastify({ logger, trustProxy: true, bodyLimit: 15 * 1024 * 1024 });
  await app.register(fastifyCookie);
  app.addContentTypeParser(['text/plain', 'text/csv'], { parseAs: 'string' }, (req, body, done) => done(null, body));

  // Cabeceras de seguridad del navegador: no se puede meter la app dentro de otra web, no adivina tipos de archivo,
  // no manda la dirección completa a otras webs y, por HTTPS, el navegador ya no intenta entrar sin cifrar
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Solo en las páginas: en un PDF, «object-src 'none'» deja en blanco el visor de PDF del navegador
    if (/text\/html/.test(String(reply.getHeader('content-type') || ''))) reply.header('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
    if (req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000');
    return payload;
  });

  // Cada petición se asocia a un taller (por dominio) y, si hay sesión, a un usuario
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    req.tenant = await resolverTenant(req.headers.host);
    if (!req.tenant) return reply.code(503).send({ ok: false, error: 'Taller no configurado' });
    req.user = await cargarUsuario(req);
  });

  app.addHook('onClose', async () => { await cerrarNavegadorPdf(); });

  const meta = MODULOS.map(m => m.modulo);
  for (const m of MODULOS) m.registrar(app, { modulos: meta });

  await app.register(fastifyStatic, { root: path.join(__dirname, '..', 'web'), prefix: '/', setHeaders: (reply, p) => {
    if (/\.(html|js|json|webmanifest)$/.test(p)) reply.header('Cache-Control', 'no-cache');
    if (p.endsWith('sw.js')) reply.header('Service-Worker-Allowed', '/');
  } });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ ok: false, error: 'No existe' });
    return reply.sendFile('index.html');
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await migrate();
  const app = await crearApp();
  setInterval(() => avisos.limpiar().catch(() => {}), 6 * 3600 * 1000);
  // Una tarea periódica no arranca otra vuelta si la anterior sigue (05/12/2026: si una vuelta tardaba más que el intervalo,
  // corrían dos a la vez sobre los mismos datos: envíos, cobros, copias…)
  // shortcut: marca en memoria, vale con un solo proceso de la app; con varios, pasar a pg_try_advisory_lock
  const enCurso = new Set();
  const sinSolapar = (nombre, fn) => async () => {
    if (enCurso.has(nombre)) return app.log.warn({ tarea: nombre }, 'la vuelta anterior sigue: esta se salta');
    enCurso.add(nombre);
    try { await fn(); } finally { enCurso.delete(nombre); }
  };
  // Fichajes olvidados: se paran a la hora de cierre (15:55)
  // y aviso al mecánico cuando llega al tiempo previsto del trabajo
  const revisar = sinSolapar('cada minuto', async () => {
    await tiempos.cerrarOlvidos().catch(e => app.log.error(e, 'cerrarOlvidos'));
    await tiempos.revisarObjetivos().catch(e => app.log.error(e, 'revisarObjetivos'));
    await jornada.recordarFichar().catch(e => app.log.error(e, 'recordarFichar'));
    await jornada.puntualidadTarea().catch(e => app.log.error(e, 'puntualidad'));
    await avisos.tareaCorreoAvisos().catch(e => app.log.error(e, 'avisos.correo'));
    await personal.enviarProgramados().catch(e => app.log.error(e, 'comunicados'));
    await facturacion.tareaTodos().catch(e => app.log.error(e, 'facturacion'));
  });
  setInterval(revisar, 60 * 1000); setTimeout(revisar, 20000);
  // Registro de jornada: incidencias de días cerrados (cada 30 min) y, una vez al día a partir de las 3:00, cadena de huellas y purga de +4 años
  let ultimaNoche = '';
  const jornadaTareas = sinSolapar('cada 30 min', async () => {
    await medios.revisarPendientes().catch(e => app.log.error(e, 'medios.pendientes'));
    await jornada.extrasTareaDiaria().catch(e => app.log.error(e, 'extras'));
    await jornada.revisarIncidencias().catch(e => app.log.error(e, 'jornada.incidencias'));
    await revisiones.revisarPlazos().catch(e => app.log.error(e, 'revisiones.plazos'));
    await registros.revisarTodos().catch(e => app.log.error(e, 'registros'));
    await indicadores.tareaMensual().catch(e => app.log.error(e, 'indicadores.informe'));
    const ahora = new Date(), dia = ahora.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }), hora = Number(ahora.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }));
    if (hora >= 3 && ultimaNoche !== dia) {
      ultimaNoche = dia;
      await jornada.verificarTodos().catch(e => app.log.error(e, 'jornada.verificar'));
      await jornada.purgar().catch(e => app.log.error(e, 'jornada.purgar'));
      await medios.purgar().catch(e => app.log.error(e, 'medios.purgar'));
      await medios.limpiarCopiados().catch(e => app.log.error(e, 'medios.limpiar'));
      await revisiones.limpiarCopiados().catch(e => app.log.error(e, 'revisiones.limpiar'));
      await archivo.revisarTodos().catch(e => app.log.error(e, 'archivo.diario'));
      await automaticos.limpiarEnvios().then(n => n && app.log.info({ borrados: n }, 'avisos enviados de hace más de 1 año')).catch(e => app.log.error(e, 'automaticos.limpiar'));
    }
  });
  setInterval(jornadaTareas, 30 * 60 * 1000); setTimeout(jornadaTareas, 60000);
  // Vigilante IA: reglas por sectores cada 5 min (desfasado 2,5 min respecto a las demás tareas)
  const vigilar = sinSolapar('vigilante', () => vigilante.revisarTodos((e, m) => app.log.error(e, m)).catch(e => app.log.error(e, 'vigilante')));
  setTimeout(() => { vigilar(); setInterval(vigilar, 5 * 60 * 1000); }, 150000);
  // Gestor de avisos automáticos (fase 1: solo simulación) cada 5 min, desfasado 3,5 min
  const automaticosVuelta = sinSolapar('automáticos', () => automaticos.revisarTodos((e, m) => app.log.error(e, m)).catch(e => app.log.error(e, 'automaticos')));
  setTimeout(() => { automaticosVuelta(); setInterval(automaticosVuelta, 5 * 60 * 1000); }, 270000);
  // repaso de las OT de la app: documentos con el diseño de la app y copia en la carpeta del cliente (una vez al arrancar)
  // piezas de compras con OT escrita que aún no se había encontrado (OT creada después o escrita de otra forma)
  setInterval(sinSolapar('OT de compras', () => import('./modules/compras/auto.js').then(async m => {
    const { all } = await import('./db.js');
    for (const t of await all('SELECT id, slug FROM tenants')) {
      const r = await m.pendientesOTTaller(t.id).catch(e => ({ error: e.message }));
      if (r.lineas || r.error) app.log.info({ compras_ot: r, taller: t.slug }, 'OT de compras recuperadas');
    }
  }).catch(e => app.log.error(e, 'OT de compras'))), 10 * 60000).unref();
  // avisos de clientes repetidos (mismo coche o móvil): se juntan al arrancar (02/12/2026)
  setTimeout(() => import('./modules/avisos/routes.js').then(async m => {
    const { all } = await import('./db.js');
    const { limpiarAvisosCita } = await import('./modules/taller/ots-app.js');
    for (const t of await all('SELECT * FROM tenants')) { await limpiarAvisosCita(t).catch(e => app.log.error(e, 'avisos de cita')); }
    { const { anularCitasAnuladas } = await import('./modules/citas/routes.js'); for (const t of await all('SELECT id FROM tenants')) await anularCitasAnuladas(t.id).catch(e => app.log.error(e, 'citas anuladas')); }
    for (const t of await all('SELECT id, slug FROM tenants')) { const n = await m.unirRepetidos(t.id).catch(e => { app.log.error(e, 'unir avisos'); return 0; }); if (n) app.log.info({ taller: t.slug, unidos: n }, 'avisos repetidos unidos'); }
  }).catch(() => {}), 20000).unref();
  // documentos de la app (albaranes y presupuestos) al día en la carpeta del cliente, cada 3 minutos (01/12/2026)
  setInterval(sinSolapar('documentos al día', () => import('./modules/archivo/carpeta.js').then(async m => {
    const { all } = await import('./db.js');
    // 02/12/2026: el aviso «Cita del asistente por confirmar» se quita en cuanto la OT está en 03 (por donde se haya confirmado)
    { const { limpiarAvisosCita } = await import('./modules/taller/ots-app.js'); for (const t of await all("SELECT * FROM tenants")) await limpiarAvisosCita(t).catch(() => {}); }
    for (const t of await all("SELECT * FROM tenants")) { const r = await m.documentosAlDia(t).catch(e => ({ errores: [e.message] })); if (r.errores && r.errores.length) app.log.warn({ docs: r, taller: t.slug }, 'documentos al día'); }
  }).catch(e => app.log.error(e, 'documentos al día'))), 3 * 60000).unref();
  setTimeout(() => import('./modules/archivo/carpeta.js').then(async m => {
    const { all } = await import('./db.js');
    for (const t of await all("SELECT * FROM tenants")) { const r = await m.repasarOtsApp(t).catch(e => ({ errores: [e.message] })); if (r.ots) app.log.info({ repaso: r, taller: t.slug }, 'repaso de carpetas de las OT de la app'); }
  }).catch(e => app.log.error(e, 'repaso de carpetas')), 120000);
  // presupuestos aceptados: material sin pedir a las 2 h → urgente; enlaces a punto de caducar → aviso (cada 15 min)
  // conexión automática con el banco: cada 30 min mira si toca leer (cada conexión, como mucho cada 6 horas)
  setInterval(sinSolapar('conexión banco', () => import('./modules/banco/conexion.js').then(m => m.sincronizarTodas((e, x) => app.log.error(e, x))).catch(e => app.log.error(e, 'conexión banco'))), 30 * 60000).unref();
  // cobros y pagos de la app → banco, caja y tesorería (25/11/2026)
  const cobrosPagos = sinSolapar('cobros y pagos', () => import('./modules/banco/cobros-pagos.js').then(m => m.sincronizarTodos((e, x) => app.log.error(e, x))).catch(e => app.log.error(e, 'cobros y pagos')));
  setTimeout(cobrosPagos, 60000).unref();
  setInterval(cobrosPagos, 5 * 60000).unref();
  setInterval(sinSolapar('repaso presupuestos', () => import('./modules/taller/tras-aceptar.js').then(m => m.repasoPresupuestos((e, x) => app.log.error(e, x))).catch(e => app.log.error(e, 'repaso presupuestos'))), 15 * 60000).unref();
  // trabajos de la OT desde los presupuestos de la app (al arrancar): solo los aceptados; los pendientes sin fichar se retiran
  setTimeout(() => import('./modules/taller/trabajos-pre.js').then(m => m.trabajosDeTodos()).catch(e => app.log.error(e, 'trabajos del presupuesto')), 60000);
  // Supervisión de la carga con IA (7:40 y 13:30 los días laborables; los lunes, además, lo aprendido)
  const cargaIA = sinSolapar('carga IA', () => import('./modules/plan/carga_ia.js').then(m => m.revisarCargaTodos((e, x) => app.log.error(e, x))).catch(e => app.log.error(e, 'carga IA')));
  setTimeout(() => { cargaIA(); setInterval(cargaIA, 5 * 60 * 1000); }, 210000);
  await app.listen({ port: config.port, host: '0.0.0.0' });
}
