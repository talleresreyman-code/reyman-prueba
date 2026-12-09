-- Informe para el cliente: reparación propuesta (del presupuesto de GemiCar o la que elige oficina si no hay presupuesto)
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS presupuesto text NOT NULL DEFAULT '';
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS propuesta text NOT NULL DEFAULT '';
