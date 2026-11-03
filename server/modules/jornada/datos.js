// Acceso a datos del registro de jornada (compartido con el fichaje por trabajo)
import { all, one } from '../../db.js';
import { tiene } from '../../permisos.js';
import { horaLocal, diaLocal } from '../../horario.js';
import { efectivos, resumenDia, porDia } from './calculo.js';

export const configJornada = tenant => Object.assign({ activo: false, geo: { activo: false, lat: null, lng: null, radio: 150 } }, ((tenant && tenant.config) || {}).jornada || {});

// ¿Se aplica el registro de jornada a este usuario? (módulo activado y permiso de fichar)
export const jornadaActiva = (tenant, user) => !!configJornada(tenant).activo && !!user && tiene(user.permisos || [], 'jornada.fichar');

export async function festivos(tenantId) {
  const f = await one("SELECT filas FROM datasets WHERE tenant_id=$1 AND clave='festivos'", [tenantId]);
  return new Set(((f && f.filas) || []).map(r => String(r.fecha || r).slice(0, 10)));
}

// Marcajes y correcciones de varias personas entre dos días locales (con margen para correcciones que mueven horas)
export async function cargar(tenantId, userIds, desdeDia, hastaDia) {
  const d0 = new Date(horaLocal(desdeDia, 0).getTime() - 2 * 864e5), d1 = new Date(horaLocal(hastaDia, 0).getTime() + 3 * 864e5);
  const ms = await all(`SELECT * FROM jornada_marcajes WHERE tenant_id=$1 AND user_id = ANY($2) AND ts >= $3 AND ts < $4 ORDER BY ts, id`, [tenantId, userIds, d0, d1]);
  const ids = ms.map(m => m.id);
  const cs = await all(`SELECT * FROM jornada_correcciones WHERE tenant_id=$1 AND user_id = ANY($2) AND (marcaje_id = ANY($3::bigint[])
      OR (accion='alta' AND (valor_nuevo->>'ts')::timestamptz >= $4 AND (valor_nuevo->>'ts')::timestamptz < $5)) ORDER BY ts_servidor, id`,
    [tenantId, userIds, ids, d0, d1]);
  const porUsuario = {};
  for (const u of userIds) {
    const lista = efectivos(ms.filter(m => m.user_id === u), cs.filter(c => c.user_id === u));
    porUsuario[u] = { lista, dias: porDia(lista), correcciones: cs.filter(c => c.user_id === u), marcajes: ms.filter(m => m.user_id === u) };
  }
  return porUsuario;
}

// Estado ahora mismo: dentro, pausa o fuera, con lo que lleva hoy
export async function estadoActual(tenantId, userId, ahora = new Date()) {
  const hoy = diaLocal(ahora);
  const d = (await cargar(tenantId, [userId], hoy, hoy))[userId];
  const lista = (d.dias[hoy] || []);
  const r = resumenDia(lista, { cerrado: false, ahora });
  const ultimo = lista.filter(m => !m.anulado).slice(-1)[0] || null;
  return Object.assign(r, { hoy, marcajes: lista, ultimo });
}
