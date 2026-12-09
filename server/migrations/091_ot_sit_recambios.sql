-- Situación de recambios de la OT puesta en la app (24/11/2026). Vale para OT de la app y de GemiCar (por su idOT).
-- Si hay fila, manda sobre la de GemiCar (estado '' = sin situación). GemiCar no se toca.
CREATE TABLE IF NOT EXISTS ot_sit_recambios (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref      text NOT NULL,
  estado      text NOT NULL DEFAULT '',
  por         int REFERENCES users(id) ON DELETE SET NULL,
  en          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_ref)
);
