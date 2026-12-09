import { one } from './db.js';
import { config } from './config.js';

const cache = new Map();
// Resuelve el taller por el dominio de la petición; si no está dado de alta, usa el taller por defecto
export async function resolverTenant(host) {
  const dom = String(host || '').split(':')[0].toLowerCase();
  const hit = cache.get(dom);
  if (hit && hit.t > Date.now() - 60000) return hit.v;
  let t = await one('SELECT t.* FROM tenant_domains d JOIN tenants t ON t.id=d.tenant_id WHERE d.domain=$1 AND t.activo', [dom]);
  if (!t) t = await one('SELECT * FROM tenants WHERE slug=$1 AND activo', [config.defaultTenant]);
  cache.set(dom, { t: Date.now(), v: t });
  return t;
}
export const limpiarCacheTenants = () => cache.clear();

// Datos del taller que puede ver el navegador (nunca secretos)
export function tenantPublico(t) {
  const c = t.config || {};
  return { slug: t.slug, nombre: t.nombre, marca: c.marca || {}, avisos: { categorias: c.categorias_avisos || null }, taller: { situaciones: (c.taller || {}).situaciones || {}, grupos: (c.taller || {}).grupos || [], otsReales: !!(c.taller || {}).otsReales } };
}
