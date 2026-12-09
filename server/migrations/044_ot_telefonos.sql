-- Teléfonos a los que se ha enviado algo por WhatsApp desde una OT (además del móvil de GemiCar), para volver a elegirlos
CREATE TABLE IF NOT EXISTS ot_telefonos (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id      text NOT NULL,
  matricula  text NOT NULL DEFAULT '',
  telefono   text NOT NULL,
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_id, telefono)
);
CREATE INDEX IF NOT EXISTS ot_telefonos_mat ON ot_telefonos(tenant_id, matricula);
