-- Fechas, km y avería de una OT de GemiCar cambiados a mano en la app (24/11/2026). GemiCar no se toca:
-- lo de aquí manda en la app sobre lo que trae GemiCar. datos: { entrada, reparacion, prevista ('AAAA-MM-DD HH:MM'), km, averia }.
CREATE TABLE IF NOT EXISTS ot_datos_app (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref      text NOT NULL,
  datos       jsonb NOT NULL DEFAULT '{}',
  por         int REFERENCES users(id) ON DELETE SET NULL,
  en          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_ref)
);
