// Teléfono al que se envía el WhatsApp al cliente: el móvil de GemiCar, otro de la ficha, uno usado antes con ese coche
// o uno nuevo escrito a mano (se recuerda para la próxima vez).
import { all, q } from '../../db.js';

// Normaliza a formato internacional sin «+»: 600123456 → 34600123456; +351…/00351… → 351…
export function normTel(x) {
  let d = String(x || '').trim();
  const intl = /^(\+|00)/.test(d);
  d = d.replace(/\D/g, '');
  if (intl && d.startsWith('00')) d = d.slice(2);
  if (!intl && d.length === 9 && /^[6789]/.test(d)) return '34' + d;
  if (/^34[6789]\d{8}$/.test(d)) return d;
  if (intl && d.length >= 8 && d.length <= 15) return d;
  return '';
}
// 04/12/2026: correos del cliente para elegir a cuál se envía (el de su ficha y los usados antes con ese coche)
export const emailValido = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
export async function emailsDe(tenantId, o) {
  const out = [], vistos = new Set();
  const add = (e, etiqueta) => { const x = String(e || '').trim().toLowerCase(); if (emailValido(x) && !vistos.has(x)) { vistos.add(x); out.push({ email: x, etiqueta }); } };
  add(o.Email || o.email, 'Correo del cliente (GemiCar)');
  const cod = String(o.CodigoCliente || o.codigo || '').trim();
  if (cod) for (const c of await all("SELECT email FROM clientes WHERE tenant_id=$1 AND codigo=$2 AND fusionado_en IS NULL AND email <> ''", [tenantId, cod]).catch(() => [])) add(c.email, 'Correo de la ficha del cliente');
  return out;
}
const esMovil = t => /^34[67]\d{8}$/.test(t) || (!t.startsWith('34') && t.length >= 8);

export async function telefonosDe(tenantId, o) {
  const out = [], vistos = new Set();
  const add = (tel, etiqueta) => { const t = normTel(tel); if (t && !vistos.has(t)) { vistos.add(t); out.push({ tel: t, etiqueta, movil: esMovil(t) }); } };
  add(o.Movil, 'Móvil del cliente (GemiCar)');
  const fijo = normTel(o.Fijo); if (fijo && esMovil(fijo)) add(fijo, 'Otro teléfono de la ficha (GemiCar)');
  const usados = await all(`SELECT telefono, max(created_at) AS cuando FROM ot_telefonos WHERE tenant_id=$1 AND (ot_id=$2 OR ($3 <> '' AND matricula=$3))
    GROUP BY telefono ORDER BY max(created_at) DESC LIMIT 5`, [tenantId, String(o.idOT), String(o.Matricula || '')]);
  for (const u of usados) add(u.telefono, 'Usado antes · ' + new Date(u.cuando).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit' }));
  return out;
}

// El teléfono elegido (o el móvil de GemiCar si no se elige ninguno). Devuelve '' si no es válido.
export function telefonoElegido(body, o) { return body && body.telefono ? normTel(body.telefono) : normTel(o.Movil); }

export async function recordarTel(tenantId, o, tel, userId) {
  if (!tel || tel === normTel(o.Movil)) return;
  await q(`INSERT INTO ot_telefonos(tenant_id, ot_id, matricula, telefono, user_id) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (tenant_id, ot_id, telefono) DO UPDATE SET created_at=now(), user_id=EXCLUDED.user_id`, [tenantId, String(o.idOT), String(o.Matricula || ''), tel, userId]).catch(() => {});
}
