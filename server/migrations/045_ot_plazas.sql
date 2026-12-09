-- Plano del taller: en qué plaza (o elevador) está cada coche. Una plaza, un coche.
-- Las plazas se numeran desde 1; las primeras son los elevadores (config.plan.carga.elevadores).
CREATE TABLE IF NOT EXISTS ot_plazas (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id      text NOT NULL,
  plaza      int NOT NULL,
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_id),
  UNIQUE (tenant_id, plaza)
);
