-- Trabajos (líneas de la OT) marcados como hechos aunque el coche no esté terminado
CREATE TABLE IF NOT EXISTS ot_lineas_hechas (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id      text NOT NULL,
  linea_id   text NOT NULL,
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_id, linea_id)
);
