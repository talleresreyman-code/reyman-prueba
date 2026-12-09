-- Fotos de la OT que van al final del PDF del informe para el cliente
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS fotos bigint[] NOT NULL DEFAULT '{}';
