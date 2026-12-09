-- Historial de situaciones de las OT (GemiCar no lo guarda): cada cambio que llega en ots_abiertas
CREATE TABLE IF NOT EXISTS ot_situaciones_log (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id       text NOT NULL,
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  sit_antes   text,                -- null = la OT aparece por primera vez
  sit_nueva   text,                -- null = la OT ya no está abierta en GemiCar
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ot_situaciones_log_ot ON ot_situaciones_log(tenant_id, ot_id, created_at);
