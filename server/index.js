import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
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
import * as gestion from './modules/gestion/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Para añadir un módulo nuevo: crear server/modules/<id>/routes.js (exporta modulo y registrar)
// y web/modules/<id>.js, y añadirlo a esta lista.
export const MODULOS = [core, seguridad, tablet, acuerdo, avisos, gestion, taller, medios, jornada, tiempos, indicadores, economia, personal, biblioteca, asistente, admin, vigilante, ayuda];

export async function crearApp({ logger = { level: config.logLevel } } = {}) {
  const app = Fastify({ logger, trustProxy: true, bodyLimit: 15 * 1024 * 1024 });
  await app.register(fastifyCookie);
  app.addContentTypeParser(['text/plain', 'text/csv'], { parseAs: 'string' }, (req, body, done) => done(null, body));

  // Cada petición se asocia a un taller (por dominio) y, si hay sesión, a un usuario
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    req.tenant = await resolverTenant(req.headers.host);
    if (!req.tenant) return reply.code(503).send({ ok: false, error: 'Taller no configurado' });
    req.user = await cargarUsuario(req);
  });

  const meta = MODULOS.map(m => m.modulo);
  for (const m of MODULOS) m.registrar(app, { modulos: meta });

  await app.register(fastifyStatic, { root: path.join(__dirname, '..', 'web'), prefix: '/', setHeaders: (res, p) => {
    if (/\.(html|js|json|webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-cache');
    if (p.endsWith('sw.js')) res.setHeader('Service-Worker-Allowed', '/');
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
  // Fichajes olvidados: se paran a la hora de cierre (15:55)
  // y aviso al mecánico cuando llega al tiempo previsto del trabajo
  const revisar = async () => {
    await tiempos.cerrarOlvidos().catch(e => app.log.error(e, 'cerrarOlvidos'));
    await tiempos.revisarObjetivos().catch(e => app.log.error(e, 'revisarObjetivos'));
    await jornada.recordarFichar().catch(e => app.log.error(e, 'recordarFichar'));
    await personal.enviarProgramados().catch(e => app.log.error(e, 'comunicados'));
  };
  setInterval(revisar, 60 * 1000); setTimeout(revisar, 20000);
  // Registro de jornada: incidencias de días cerrados (cada 30 min) y, una vez al día a partir de las 3:00, cadena de huellas y purga de +4 años
  let ultimaNoche = '';
  const jornadaTareas = async () => {
    await medios.revisarPendientes().catch(e => app.log.error(e, 'medios.pendientes'));
    await jornada.extrasTareaDiaria().catch(e => app.log.error(e, 'extras'));
    await jornada.revisarIncidencias().catch(e => app.log.error(e, 'jornada.incidencias'));
    await indicadores.tareaMensual().catch(e => app.log.error(e, 'indicadores.informe'));
    const ahora = new Date(), dia = ahora.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }), hora = Number(ahora.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }));
    if (hora >= 3 && ultimaNoche !== dia) {
      ultimaNoche = dia;
      await jornada.verificarTodos().catch(e => app.log.error(e, 'jornada.verificar'));
      await jornada.purgar().catch(e => app.log.error(e, 'jornada.purgar'));
      await medios.purgar().catch(e => app.log.error(e, 'medios.purgar'));
      await medios.limpiarCopiados().catch(e => app.log.error(e, 'medios.limpiar'));
    }
  };
  setInterval(jornadaTareas, 30 * 60 * 1000); setTimeout(jornadaTareas, 60000);
  // Vigilante IA: reglas por sectores cada 5 min (desfasado 2,5 min respecto a las demás tareas)
  const vigilar = () => vigilante.revisarTodos((e, m) => app.log.error(e, m)).catch(e => app.log.error(e, 'vigilante'));
  setTimeout(() => { vigilar(); setInterval(vigilar, 5 * 60 * 1000); }, 150000);
  await app.listen({ port: config.port, host: '0.0.0.0' });
}
