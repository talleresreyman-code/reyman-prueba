-- Informe para el cliente: PDF de la carpeta del cliente en OneDrive (OR, PRE, ALB, FACT) que la IA analiza o se adjuntan
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS carpeta_analizar text[] NOT NULL DEFAULT '{}';
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS carpeta_adjuntar text[] NOT NULL DEFAULT '{}';
