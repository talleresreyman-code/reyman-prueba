// Límite de intentos de entrada por conexión (IP), además del bloqueo de 5 fallos por usuario.
// Las IP desde las que alguien ya ha entrado bien (la wifi del taller, el móvil de cada uno) tienen un margen amplio,
// para no bloquear a todo el taller por unos cuantos errores; las desconocidas, uno estricto.
// En memoria: si la app se reinicia se empieza de cero (no hace falta más).
import { q } from './db.js';

export const LIMITES = {
  desconocida: { max: 6, ventana: 60 * 60000, bloqueo: 60 * 60000 },
  conocida: { max: 30, ventana: 15 * 60000, bloqueo: 15 * 60000 },
  diasConocida: 30
};

const fallos = new Map();    // ip -> { n, desde, hasta }
const conocidas = new Map(); // ip -> última entrada buena (ms)
const avisadas = new Map();  // ip -> día del último aviso

function esConocida(ip, ahora) {
  const t = conocidas.get(ip);
  return !!t && ahora - t < LIMITES.diasConocida * 86400000;
}
function limpiar(ahora) {
  if (fallos.size < 2000) return;
  for (const [ip, f] of fallos) if ((f.hasta || 0) < ahora && ahora - f.desde > LIMITES.desconocida.ventana) fallos.delete(ip);
}

// Minutos que le quedan de bloqueo a esa IP (0 = puede intentarlo)
export function minutosBloqueo(ip) {
  const f = fallos.get(ip); const ahora = Date.now();
  return f && f.hasta && f.hasta > ahora ? Math.ceil((f.hasta - ahora) / 60000) : 0;
}

// Apunta un fallo. Devuelve true si con este fallo la IP queda bloqueada.
export async function apuntarFallo(ip, tenantId, usuario) {
  const ahora = Date.now(); limpiar(ahora);
  const conocida = esConocida(ip, ahora);
  const L = conocida ? LIMITES.conocida : LIMITES.desconocida;
  let f = fallos.get(ip);
  if (!f || ahora - f.desde > L.ventana) { f = { n: 0, desde: ahora, hasta: 0, usuarios: new Set() }; fallos.set(ip, f); }
  f.n++; if (usuario) f.usuarios.add(String(usuario).slice(0, 40));
  if (f.n < L.max) return false;
  f.hasta = ahora + L.bloqueo; f.n = 0; f.desde = ahora;
  const dia = new Date().toISOString().slice(0, 10);
  if (avisadas.get(ip) !== dia) {
    avisadas.set(ip, dia);
    const quien = [...f.usuarios].join(', ');
    await q(`INSERT INTO auditoria(tenant_id,user_id,accion,detalle) VALUES ($1,NULL,'ip_bloqueada',$2)`, [tenantId, { ip, conocida, usuarios: quien }]).catch(() => {});
    if (!conocida) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,telefono,origen,ref,acciones,estado) VALUES ($1,'sistema','urgente',$2,$3,'','','Seguridad',$4,'[]','pendiente')`,
      [tenantId, '🔒 Intentos de entrar con PIN equivocado desde fuera',
        'Se han probado varios PIN desde una conexión desconocida (' + ip + ')' + (quien ? ' con los usuarios: ' + quien : '') + '. La app la ha bloqueado ' + Math.round(L.bloqueo / 60000) + ' minutos. Si no ha sido nadie del taller, revisa que cada uno tenga un PIN que no sea fácil (1234, 0000, su año…).',
        'ipblq:' + ip + ':' + dia]).catch(() => {});
  }
  return true;
}

export function entradaBuena(ip) {
  conocidas.set(ip, Date.now());
  fallos.delete(ip);
  if (conocidas.size > 5000) { const lim = Date.now() - LIMITES.diasConocida * 86400000; for (const [k, t] of conocidas) if (t < lim) conocidas.delete(k); }
}

// Solo para las pruebas
export function _reiniciarLimites() { fallos.clear(); conocidas.clear(); avisadas.clear(); }
