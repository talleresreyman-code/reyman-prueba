-- 077 · Coche fuera del taller aunque su situación de GemiCar diga «en el taller» (20/11/2026)
-- (p. ej. el cliente se lo ha llevado mientras espera un recambio). Una fila por OT; quitar la marca la borra.
CREATE TABLE IF NOT EXISTS ot_fuera_taller (
  tenant_id   int  NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref      text NOT NULL,          -- idOT de GemiCar
  motivo      text NOT NULL DEFAULT '',
  user_id     int  REFERENCES users(id) ON DELETE SET NULL,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_ref)
);
