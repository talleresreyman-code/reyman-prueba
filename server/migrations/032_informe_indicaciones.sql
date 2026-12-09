-- Informe para el cliente: indicaciones que oficina escribe a la IA antes de redactar
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS indicaciones text NOT NULL DEFAULT '';
