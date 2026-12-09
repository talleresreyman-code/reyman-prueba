-- Carga del taller (pestaña Plan → Carga): mecánico responsable de cada OT y tiempo apuntado en la app
-- cuando la OT de GemiCar no trae tiempos de mano de obra
CREATE TABLE IF NOT EXISTS plan_ot (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id       text NOT NULL,
  user_id     int REFERENCES users(id) ON DELETE SET NULL,  -- null = según la llave / situación (automático)
  sin_asignar boolean NOT NULL DEFAULT false,                -- true = se dejó sin mecánico a propósito
  minutos     int,                                           -- tiempo apuntado en la app (si GemiCar no lo trae)
  updated_by  int REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_id)
);
