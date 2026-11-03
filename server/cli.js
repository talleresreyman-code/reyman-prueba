// Herramienta de línea de comandos de la App Reyman
//   node server/cli.js migrate
//   node server/cli.js crear-taller <slug> "<Nombre>" [dominio]
//   node server/cli.js crear-usuario <slug> <usuario> "<Nombre>" <rol> [situaciones separadas por coma]
//   node server/cli.js crear-clave <slug> "<nombre de la clave>"
//   node server/cli.js config-n8n <slug> <url webhook> <clave>
//   node server/cli.js vapid
//   node server/cli.js reiniciar-2fa <slug> <usuario>   (si alguien de administración pierde el móvil y los códigos)
import crypto from 'node:crypto';
import webpush from 'web-push';
import { migrate, one, q, pool } from './db.js';
import { sha256 } from './auth.js';
import { ROLES_BASE } from './permisos.js';
import { CONFIG_BASE } from './taller-base.js';

const [, , cmd, ...a] = process.argv;
const salir = (msg, code = 0) => { if (msg) console.log(msg); pool.end().finally(() => process.exit(code)); };
const taller = async slug => { const t = await one('SELECT * FROM tenants WHERE slug=$1', [slug]); if (!t) salir('No existe el taller ' + slug, 1); return t; };

try {
  if (cmd === 'migrate') { await migrate(); salir('Base de datos al día'); }
  else if (cmd === 'crear-taller') {
    const [slug, nombre, dominio] = a;
    if (!slug || !nombre) salir('Uso: crear-taller <slug> "<Nombre>" [dominio]', 1);
    await migrate(() => {});
    const t = await one('INSERT INTO tenants(slug, nombre, config) VALUES ($1,$2,$3) RETURNING *', [slug, nombre, CONFIG_BASE]);
    for (const r of ROLES_BASE) await q('INSERT INTO roles(tenant_id, clave, nombre, permisos) VALUES ($1,$2,$3,$4)', [t.id, r.clave, r.nombre, r.permisos]);
    if (dominio) await q('INSERT INTO tenant_domains(domain, tenant_id) VALUES ($1,$2)', [dominio.toLowerCase(), t.id]);
    salir(`Taller "${nombre}" creado (id ${t.id}) con roles: ${ROLES_BASE.map(r => r.clave).join(', ')}`);
  }
  else if (cmd === 'crear-usuario') {
    const [slug, usuario, nombre, rol, sits] = a;
    const t = await taller(slug);
    const r = await one('SELECT id FROM roles WHERE tenant_id=$1 AND clave=$2', [t.id, rol]);
    if (!r) salir('Rol no válido: ' + rol, 1);
    const cfg = sits ? { situaciones: sits.split(',').map(s => s.trim()).filter(Boolean) } : {};
    await q('INSERT INTO users(tenant_id, usuario, nombre, role_id, config) VALUES ($1,$2,$3,$4,$5)', [t.id, usuario, nombre, r.id, cfg]);
    salir(`Usuario ${usuario} (${rol}) creado. Elegirá su PIN la primera vez que entre.`);
  }
  else if (cmd === 'crear-clave') {
    const [slug, nombre] = a;
    const t = await taller(slug);
    const k = 'rey_' + crypto.randomBytes(24).toString('base64url');
    await q('INSERT INTO api_keys(tenant_id, nombre, key_hash) VALUES ($1,$2,$3)', [t.id, nombre || 'n8n', sha256(k)]);
    salir('Clave creada (guárdala, no se vuelve a mostrar):\n' + k);
  }
  else if (cmd === 'config-n8n') {
    const [slug, url, clave] = a;
    const t = await taller(slug);
    await q("UPDATE tenants SET config = jsonb_set(config, '{n8n}', $1::jsonb) WHERE id=$2", [JSON.stringify({ url, clave }), t.id]);
    salir('Integración con n8n guardada');
  }
  else if (cmd === 'vapid') {
    const k = webpush.generateVAPIDKeys();
    salir(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}`);
  }
  else if (cmd === 'reiniciar-2fa') {
    const [slug, usuario] = a;
    const t = await taller(slug);
    const u = await one('SELECT id FROM users WHERE tenant_id=$1 AND usuario=$2', [t.id, usuario]);
    if (!u) salir('No existe el usuario ' + usuario, 1);
    await q(`UPDATE users SET mfa_metodo=NULL, mfa_secreto=NULL, mfa_secreto_nuevo=NULL, mfa_activo_en=NULL, mfa_ultimo_paso=0, mfa_recuperacion='{}', mfa_fallos=0, mfa_bloqueo=NULL WHERE id=$1`, [u.id]);
    await q('DELETE FROM dispositivos_confianza WHERE user_id=$1', [u.id]);
    await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    await q('INSERT INTO auditoria(tenant_id,user_id,accion,detalle) VALUES ($1,NULL,$2,$3)', [t.id, 'mfa_reiniciado', { id: u.id, usuario, desde: 'servidor' }]);
    salir('Verificación en dos pasos reiniciada para ' + usuario + '. La configurará de nuevo al entrar.');
  }
  else salir('Comandos: migrate | crear-taller | crear-usuario | crear-clave | config-n8n | vapid | reiniciar-2fa', 1);
} catch (e) { salir('Error: ' + e.message, 1); }
