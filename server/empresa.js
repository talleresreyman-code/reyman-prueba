// Datos de la empresa de cada taller para los documentos (PDF, correos, avisos): razón social, CIF, dirección,
// teléfono… (tenants.config.empresa) y sus imágenes (logo, sello y firma del taller).
// Las imágenes se cambian en Ajustes → Empresa y documentos y se guardan en tenant_archivos; si un taller no tiene,
// se usa la de server/assets/talleres/<slug>/<clave>.png|.jpg. Así ningún taller sale con el logo o los datos de otro.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { one, q } from './db.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const IMAGENES = { logo: 'Logo', cabecera: 'Logo con datos de contacto (cabecera de los documentos)', sello: 'Sello y firma del taller' };
const cache = new Map(); // `${tenantId}:${clave}` → { buf, tipo } | null

export async function archivo(tenant, clave) {
  if (!tenant || !IMAGENES[clave]) return null;
  const k = tenant.id + ':' + clave;
  if (cache.has(k)) return cache.get(k);
  let a = null;
  const r = await one('SELECT tipo, datos FROM tenant_archivos WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]).catch(() => null);
  if (r) a = { buf: r.datos, tipo: r.tipo, propio: true };
  else {
    const slug = String(tenant.slug || '').replace(/[^a-z0-9_-]/gi, '');
    for (const [ext, tipo] of [['png', 'image/png'], ['jpg', 'image/jpeg']]) {
      const f = path.join(RAIZ, 'server/assets/talleres', slug, clave + '.' + ext);
      if (slug && fs.existsSync(f)) { a = { buf: fs.readFileSync(f), tipo, propio: false }; break; }
    }
  }
  cache.set(k, a);
  return a;
}
export const dataUrl = a => a ? 'data:' + a.tipo + ';base64,' + a.buf.toString('base64') : '';
export async function archivoDataUrl(tenant, clave) { return dataUrl(await archivo(tenant, clave)); }

const MAX = 1.5 * 1024 * 1024;
export async function guardarArchivo(tenant, clave, url, userId) {
  if (!IMAGENES[clave]) throw new Error('Imagen no válida');
  const m = String(url || '').match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('La imagen tiene que ser PNG o JPG');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX) throw new Error('La imagen pesa demasiado (máximo 1,5 MB)');
  await q(`INSERT INTO tenant_archivos(tenant_id,clave,tipo,datos,actualizado_por) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (tenant_id,clave) DO UPDATE SET tipo=EXCLUDED.tipo, datos=EXCLUDED.datos, actualizado=now(), actualizado_por=EXCLUDED.actualizado_por`, [tenant.id, clave, m[1], buf, userId || null]);
  cache.delete(tenant.id + ':' + clave);
}
export async function borrarArchivo(tenant, clave) {
  await q('DELETE FROM tenant_archivos WHERE tenant_id=$1 AND clave=$2', [tenant.id, clave]);
  cache.delete(tenant.id + ':' + clave);
}

// Datos de la empresa con valores por defecto
export function empresa(tenant) {
  const c = (tenant && tenant.config) || {};
  const e = Object.assign({}, c.empresa || {});
  e.nombre = e.nombre || (tenant && tenant.nombre) || 'El taller';      // nombre comercial
  e.razon = e.razon || e.nombre.toUpperCase();                         // razón social
  e.dirCompleta = [e.direccion, [e.cp, e.poblacion].filter(Boolean).join(' ') + (e.provincia ? ' (' + e.provincia + ')' : '')].filter(s => s && s.trim()).join(', ');
  e.dirCorta = [String(e.direccion || '').replace(/\s*\(.*\)\s*$/, ''), [e.cp, e.poblacion].filter(Boolean).join(' ') + (e.provincia ? ' (' + e.provincia + ')' : '')].filter(s => s && s.trim()).join(' · ');
  e.pie = [e.nombre, e.dirCorta, e.telefono].filter(Boolean).join(' · ');   // pie de página de los PDF
  e.firmaTexto = e.nombre + (e.telefono ? ' · ' + e.telefono : '');         // firma de correos y mensajes
  return e;
}
