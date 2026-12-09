-- Informe para el cliente: estado de la reparación al redactarlo (pendiente de aceptar presupuesto / en reparación / terminada)
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS estado_reparacion text NOT NULL DEFAULT '';
