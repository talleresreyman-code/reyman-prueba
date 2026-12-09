-- Exigir o no el control de calidad en cada OT (20/11/2026). Sin fila: lo que diga Ajustes (por defecto, exigido).
CREATE TABLE IF NOT EXISTS ot_calidad_exigir (
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_ref         text NOT NULL,              -- idOT de GemiCar
  exigir         boolean NOT NULL,
  user_id        int REFERENCES users(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_ref)
);
