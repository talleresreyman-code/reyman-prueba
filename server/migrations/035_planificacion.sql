-- Planificación del taller: reparto del trabajo de las OT entre los mecánicos por día
CREATE TABLE IF NOT EXISTS plan_asignaciones (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  dia         date NOT NULL,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ot_id       text NOT NULL,
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  linea_id    text,                         -- línea de trabajo de GemiCar (null = la OT entera)
  texto       text NOT NULL DEFAULT '',
  minutos     int NOT NULL DEFAULT 0,       -- tiempo planificado
  orden       int NOT NULL DEFAULT 0,
  nota        text NOT NULL DEFAULT '',
  creado_por  int REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_asignaciones_dia ON plan_asignaciones(tenant_id, dia, user_id);
CREATE INDEX IF NOT EXISTS plan_asignaciones_ot ON plan_asignaciones(tenant_id, ot_id);

-- Oficina planifica; los mecánicos ven su día (administración lo tiene con '*')
UPDATE roles SET permisos = permisos || ARRAY['plan.ver'] WHERE clave = 'oficina' AND NOT ('plan.ver' = ANY(permisos));
UPDATE roles SET permisos = permisos || ARRAY['plan.propio'] WHERE clave = 'mecanico' AND NOT ('plan.propio' = ANY(permisos));
