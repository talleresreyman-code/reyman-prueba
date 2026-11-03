-- Fichaje por trabajo: cada tramo de tiempo de un mecánico en un coche (y, si quiere, en una línea de trabajo)
CREATE TABLE fichajes (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ot_id       text NOT NULL,              -- idOT de GemiCar
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  vehiculo    text NOT NULL DEFAULT '',
  linea_id    text NOT NULL DEFAULT '',   -- idLinea de GemiCar ('' = el coche en general)
  linea_txt   text NOT NULL DEFAULT '',
  inicio      timestamptz NOT NULL,
  fin         timestamptz,                -- NULL = en marcha
  cierre      text NOT NULL DEFAULT '',   -- parada | cambio | auto | manual
  origen      text NOT NULL DEFAULT 'app',-- app | correccion
  anulado     boolean NOT NULL DEFAULT false,
  nota        text NOT NULL DEFAULT '',
  creado_por  int REFERENCES users(id) ON DELETE SET NULL,
  editado_por int REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (fin IS NULL OR fin >= inicio)
);
-- Solo un trabajo en marcha por persona
CREATE UNIQUE INDEX fichajes_uno_activo ON fichajes(tenant_id, user_id) WHERE fin IS NULL AND NOT anulado;
CREATE INDEX fichajes_dia ON fichajes(tenant_id, inicio);
CREATE INDEX fichajes_ot ON fichajes(tenant_id, ot_id);

-- Permisos: los mecánicos fichan; oficina ve y corrige
UPDATE roles SET permisos = array_append(permisos, 'tiempos.fichar')
  WHERE clave = 'mecanico' AND NOT ('tiempos.fichar' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'tiempos.*')
  WHERE clave = 'oficina' AND NOT ('tiempos.*' = ANY(permisos));
