-- Recordatorios configurables al trabajador (20/11/2026): fichar la entrada, la salida, volver de la pausa y fichar
-- el coche (o una actividad sin OT). Aquí se apunta lo enviado para no repetirlo (sobrevive a un reinicio).
CREATE TABLE IF NOT EXISTS recordatorios_enviados (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dia        date NOT NULL,
  tipo       text NOT NULL,
  n          int NOT NULL DEFAULT 1,
  ultimo     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, dia, tipo)
);
