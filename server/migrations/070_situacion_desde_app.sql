-- Cambiar la situación de la OT en GemiCar desde la App Reyman (19/11/2026).
-- La app no escribe en GemiCar: deja la petición en esta cola y OFICINA2 (situacion_app.ps1) la recoge, la aplica
-- y devuelve el resultado. Una sola petición viva (pendiente o bloqueada) por OT.
CREATE TABLE IF NOT EXISTS gemicar_situaciones (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_ref         text NOT NULL,                 -- idOT de GemiCar
  ot_num         text NOT NULL DEFAULT '',
  matricula      text NOT NULL DEFAULT '',
  desde          text,                          -- situación que veía la app al pedirlo (null = no se sabía)
  hasta          text NOT NULL,
  quien          int REFERENCES users(id) ON DELETE SET NULL,
  origen         text NOT NULL DEFAULT 'ficha' CHECK (origen IN ('recepcion', 'ficha', 'aviso_terminado')),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'hecho', 'ya_estaba', 'bloqueada', 'cambiada', 'cerrada', 'situacion_no_existe', 'no_existe', 'error', 'anulada')),
  intentos       int NOT NULL DEFAULT 0,
  ultimo_intento timestamptz,
  resultado_en   timestamptz,
  situacion_gemicar text,                       -- situación que encontró OFICINA2 en GemiCar
  detalle        text NOT NULL DEFAULT '',
  bd             text NOT NULL DEFAULT '',      -- base de GemiCar donde se aplicó (GemiCar1 real, GemiCar2 prueba)
  avisado_en     timestamptz,                   -- aviso de «la OT está abierta en GemiCar» ya dado
  prueba         boolean NOT NULL DEFAULT false -- petición de prueba (Ajustes) contra la empresa de prueba GemiCar2: no toca la app
);
CREATE UNIQUE INDEX IF NOT EXISTS gemicar_situaciones_viva ON gemicar_situaciones(tenant_id, ot_ref) WHERE estado IN ('pendiente', 'bloqueada');
CREATE INDEX IF NOT EXISTS gemicar_situaciones_ot ON gemicar_situaciones(tenant_id, ot_ref, creado_en DESC);

-- El historial de situaciones apunta quién lo cambió desde la app (vacío = cambio hecho en GemiCar)
ALTER TABLE ot_situaciones_log ADD COLUMN IF NOT EXISTS user_id int REFERENCES users(id) ON DELETE SET NULL;

-- Permiso nuevo para oficina (administración ya lo tiene todo)
UPDATE roles SET permisos = array_append(permisos, 'taller.situacion') WHERE clave = 'oficina' AND NOT ('taller.situacion' = ANY(permisos));
