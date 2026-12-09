// Pantalla "Ajustes": usuarios y roles (rutas en core), historial de cambios y copia de seguridad para n8n
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requiere, requiereApiKey, auditar } from '../../auth.js';
import { config } from '../../config.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { all, one, q } from '../../db.js';
import { registrarAjustes } from './ajustes.js';
import { registrarApagado } from './apagado-gemicar.js';
import { registrarCamposFichas } from './campos-fichas.js';
import { anularDeUsuario } from '../tiempos/routes.js';
import { borrarDeUsuario } from '../medios/routes.js';

export const modulo = { id: 'admin', titulo: 'Ajustes', icono: 'settings', orden: 90, menu: true, permisos: ['admin.usuarios', 'admin.historial', 'admin.actualizar', 'admin.vigilante', 'admin.taller', 'jornada.config', 'indicadores.config'] };

// ---------- Versión ----------
// server/version.txt lo escribe deploy/actualizar.sh antes de construir la imagen
const leerClaves = txt => {
  const o = { cambios: [] };
  for (const l of String(txt || '').split(/\r?\n/)) {
    const i = l.indexOf('='); if (i < 1) continue;
    const k = l.slice(0, i), v = l.slice(i + 1).trim();
    if (k === 'cambio') { const [commit, fecha, ...m] = v.split('|'); o.cambios.push({ commit, fecha, mensaje: m.join('|') }); } else o[k] = v;
  }
  return o;
};
const leer = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return null; } };
const VERSION = (() => {
  const v = leerClaves(leer(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'version.txt')));
  return { commit: v.commit || 'desarrollo', fecha: v.fecha || null, mensaje: v.mensaje || '', instalada: v.instalada || null, arranque: new Date().toISOString() };
})();
export const version = () => VERSION;
const archivoAct = n => path.join(config.actualizadorDir, n);
// Copias de seguridad que hay en el servidor (las lista el vigilante en copias.txt cada minuto)
// copia=<nombre>|<carpeta>|<bytes>|<fecha>|<versión>|<mensaje de esa versión>
const leerCopias = () => String(leer(archivoAct('copias.txt')) || '').split(/\r?\n/).filter(l => l.startsWith('copia=')).map(l => {
  const [nombre, carpeta, bytes, fecha, version, ...m] = l.slice(6).split('|');
  return { nombre, tipo: carpeta === 'antes-de-restaurar' ? 'restaurar' : 'actualizar', bytes: Number(bytes) || 0, fecha: fecha || null, version: version || '', mensaje: m.join('|') };
}).filter(c => /^reyman-[\w.-]+\.dump$/.test(c.nombre));
const ocupado = () => {
  const res = leerClaves(leer(archivoAct('resultado.txt')));
  return fs.existsSync(archivoAct('pedido')) || fs.existsSync(archivoAct('restaurar')) || (res.estado === 'actualizando' && Date.now() - new Date(res.inicio).getTime() < 15 * 60000);
};

export function registrar(app) {
  registrarAjustes(app);
  registrarApagado(app);
  registrarCamposFichas(app);
  // Usuario de prueba: deja limpio todo lo que ha hecho (solo para usuarios marcados como prueba)
  app.post('/api/admin/usuarios/:id/limpiar-prueba', { preHandler: requiere('admin.usuarios') }, async (req, reply) => {
    const u = await one('SELECT * FROM users WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenant.id]);
    if (!u) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (!(u.config || {}).prueba) return reply.code(400).send({ ok: false, error: 'Solo se puede limpiar un usuario marcado como 🧪 de prueba' });
    const t = req.tenant.id;
    const fichajes = await anularDeUsuario(t, u.id, req.user.id, 'Usuario de prueba: limpieza de pruebas');
    const avisosFich = await q(`UPDATE avisos SET estado='hecho', resuelto_por=$1, resuelto_en=now(), updated_at=now()
      WHERE tenant_id=$2 AND estado<>'hecho' AND ref IN (SELECT 'fich:' || id FROM fichajes WHERE tenant_id=$2 AND user_id=$3)`, [req.user.nombre, t, u.id]);
    const notas = await q('DELETE FROM ot_notas WHERE tenant_id=$1 AND user_id=$2', [t, u.id]);
    const medios = await borrarDeUsuario(t, u.id, req.user.id);
    await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    await q('DELETE FROM push_subs WHERE user_id=$1', [u.id]);
    // el registro de jornada es legal y de solo añadir: no se borra, solo se informa
    const jor = await one('SELECT count(*)::int AS n FROM jornada_marcajes WHERE tenant_id=$1 AND user_id=$2', [t, u.id]).catch(() => ({ n: 0 }));
    const r = { fichajes, notas: notas.rowCount, fotos: medios.n, onedrive: medios.onedrive, avisos: avisosFich.rowCount, jornada: jor ? jor.n : 0 };
    await auditar(t, req.user.id, 'limpiar_prueba', Object.assign({ nombre: u.nombre }, r, { onedrive: r.onedrive.length }));
    return Object.assign({ ok: true }, r);
  });
  // Versión que está sirviendo el servidor (la usa cada móvil para saber si tiene que recargar)
  app.get('/api/version', async req => ({ ok: true, version: VERSION.commit, fecha: VERSION.fecha, forzar: ((req.tenant.config || {}).app || {}).forzarRecarga || null }));

  // Ajustes → Versión: instalada, última disponible en GitHub y estado del actualizador
  app.get('/api/admin/version', { preHandler: requiere('admin.actualizar') }, async req => {
    const dispTxt = leer(archivoAct('disponible.txt'));
    const disp = dispTxt ? leerClaves(dispTxt) : null;
    const res = leerClaves(leer(archivoAct('resultado.txt')));
    const log = (leer(archivoAct('ultima.log')) || '').split('\n').slice(-25).join('\n');
    let visto = null; try { visto = fs.statSync(archivoAct('disponible.txt')).mtime; } catch (e) {}
    const actualizadorActivo = !!visto && Date.now() - visto.getTime() < 12 * 60000;
    const pedido = fs.existsSync(archivoAct('pedido')) || fs.existsSync(archivoAct('restaurar'));
    const pedidoRestaurar = fs.existsSync(archivoAct('restaurar'));
    // restaurar afecta a la base de datos entera (todos los talleres): solo desde el taller principal
    const puedeRestaurar = req.tenant.slug === config.defaultTenant;
    return {
      ok: true, instalada: VERSION,
      disponible: disp && !disp.error ? { commit: disp.commit, fecha: disp.fecha, mensaje: disp.mensaje, comprobado: disp.cuando, cambios: disp.cambios, pruebas: disp.pruebas || null } : null,
      errorComprobar: disp && disp.error ? disp.error : null,
      alDia: !!(disp && disp.commit && disp.commit === VERSION.commit),
      actualizador: { activo: actualizadorActivo, visto },
      pedido, pedidoRestaurar, ultima: res.estado ? { accion: res.accion || 'actualizar', estado: res.estado, inicio: res.inicio, fin: res.fin, quien: res.quien, de: res.de, a: res.a, copia: res.copia || null, log } : null,
      puedeRestaurar, copias: puedeRestaurar ? leerCopias() : [],
      // prueba mensual de restauración de la copia (deploy/probar-copia-mensual.sh)
      pruebaCopia: (pc => pc.estado ? { cuando: pc.cuando, estado: pc.estado, detalle: pc.detalle || '' } : null)(leerClaves(leer(archivoAct('prueba_copia.txt')))),
      forzar: ((req.tenant.config || {}).app || {}).forzarRecarga || null
    };
  });

  // Pedir al servidor que se actualice (lo hace el vigilante en el próximo minuto)
  app.post('/api/admin/actualizar', { preHandler: requiere('admin.actualizar') }, async (req, reply) => {
    if (!fs.existsSync(config.actualizadorDir)) return reply.code(409).send({ ok: false, error: 'El actualizador del servidor no está instalado todavía. Ejecuta una vez actualizar.sh en el servidor.' });
    if (ocupado()) return reply.code(409).send({ ok: false, error: 'Ya se está actualizando' });
    try { fs.writeFileSync(archivoAct('pedido'), req.user.nombre + '\n'); } catch (e) { return reply.code(500).send({ ok: false, error: 'No se pudo avisar al servidor' }); }
    await auditar(req.tenant.id, req.user.id, 'app_actualizar', { de: VERSION.commit });
    return { ok: true };
  });
  // Volver a una copia anterior: base de datos y versión de la app de ese momento (lo hace deploy/restaurar.sh desde el vigilante)
  app.post('/api/admin/restaurar', { preHandler: requiere('admin.actualizar') }, async (req, reply) => {
    if (req.tenant.slug !== config.defaultTenant) return reply.code(403).send({ ok: false, error: 'Solo se puede restaurar desde el taller principal: la copia incluye todos los talleres' });
    if (!fs.existsSync(config.actualizadorDir)) return reply.code(409).send({ ok: false, error: 'El actualizador del servidor no está instalado todavía. Ejecuta una vez actualizar.sh en el servidor.' });
    const nombre = String((req.body || {}).copia || '');
    const copia = leerCopias().find(c => c.nombre === nombre);
    if (!copia) return reply.code(404).send({ ok: false, error: 'Esa copia ya no está en el servidor' });
    if (ocupado()) return reply.code(409).send({ ok: false, error: 'El servidor ya está actualizando o restaurando' });
    // facturación real (VERI*FACTU): con facturas reales posteriores a la copia no se vuelve atrás (D2)
    const nFac = await one("SELECT count(*)::int AS n FROM fac_facturas WHERE entorno='prod' AND emitida_en > $1", [copia.fecha || new Date(0)]).catch(e => /does not exist|no existe/.test(e.message) ? { n: 0 } : { n: -1 });
    if (nFac && nFac.n < 0) return reply.code(409).send({ ok: false, error: 'No se ha podido comprobar si hay facturas reales posteriores a esa copia: no se vuelve atrás' });
    if (nFac && nFac.n > 0) return reply.code(409).send({ ok: false, error: 'Hay ' + nFac.n + ' facturas reales posteriores a esa copia: no se puede volver atrás (se perderían facturas ya enviadas a Hacienda)' });
    try { fs.writeFileSync(archivoAct('restaurar'), 'copia=' + copia.nombre + '\nquien=' + String(req.user.nombre).replace(/[\r\n]/g, ' ') + '\n'); } catch (e) { return reply.code(500).send({ ok: false, error: 'No se pudo avisar al servidor' }); }
    // queda en el historial de la copia de antes de restaurar (la base de datos restaurada no lo tendrá)
    await auditar(req.tenant.id, req.user.id, 'app_restaurar', { copia: copia.nombre, version: copia.version, de: VERSION.commit });
    return { ok: true };
  });
  app.post('/api/admin/comprobar', { preHandler: requiere('admin.actualizar') }, async (req, reply) => {
    try { fs.writeFileSync(archivoAct('comprobar'), '1'); } catch (e) { return reply.code(409).send({ ok: false, error: 'El actualizador del servidor no está instalado todavía' }); }
    return { ok: true };
  });

  // Que todos los móviles y ordenadores recarguen la app (la próxima vez que miren, en menos de 1 minuto)
  app.post('/api/admin/forzar-recarga', { preHandler: requiere('admin.actualizar') }, async req => {
    const marca = new Date().toISOString();
    await q(`UPDATE tenants SET config = jsonb_set(config, '{app}', coalesce(config->'app', '{}'::jsonb) || jsonb_build_object('forzarRecarga', $1::text)) WHERE id=$2`, [marca, req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'app_forzar_recarga', { version: VERSION.commit });
    return { ok: true, forzar: marca };
  });

  // Historial: quién ha hecho qué y cuándo (últimos 300 registros, filtrable por persona)
  app.get('/api/admin/historial', { preHandler: requiere('admin.historial') }, async req => {
    const uid = Number((req.query || {}).usuario) || null;
    const filas = await all(`SELECT a.id, a.accion, a.detalle, a.created_at, u.nombre
      FROM auditoria a LEFT JOIN users u ON u.id=a.user_id
      WHERE a.tenant_id=$1 AND ($2::int IS NULL OR a.user_id=$2)
      ORDER BY a.created_at DESC LIMIT 300`, [req.tenant.id, uid]);
    return { ok: true, historial: filas.map(f => ({ id: f.id, accion: f.accion, detalle: f.detalle, cuando: f.created_at, quien: f.nombre || 'Sistema' })) };
  });

  // Copia completa de la base de datos (formato pg_dump custom) para que n8n la guarde fuera del VPS.
  // Solo con la clave de API del taller principal: la copia incluye todos los talleres.
  app.get('/api/ingest/copia', { preHandler: requiereApiKey }, async (req, reply) => {
    if (req.tenant.slug !== config.defaultTenant) return reply.code(403).send({ ok: false, error: 'Solo el taller principal puede pedir la copia' });
    const datos = await new Promise(resolve => {
      const p = spawn('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', config.databaseUrl]);
      const trozos = []; let error = '';
      p.stdout.on('data', c => trozos.push(c));
      p.stderr.on('data', c => { error += c; });
      p.on('error', e => resolve({ error: e.message }));
      p.on('close', code => resolve(code === 0 ? { buf: Buffer.concat(trozos) } : { error: error.slice(0, 300) || 'pg_dump terminó con código ' + code }));
    });
    if (datos.error) { req.log.error({ err: datos.error }, 'copia'); return reply.code(500).send({ ok: false, error: 'No se pudo hacer la copia' }); }
    const fecha = new Date().toISOString().slice(0, 10);
    return reply.header('content-type', 'application/octet-stream')
      .header('content-disposition', `attachment; filename="reyman-${fecha}.dump"`)
      .send(datos.buf);
  });
}
