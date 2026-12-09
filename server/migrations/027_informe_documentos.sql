-- Informe para el cliente: documentos de la OT (📚 Documentos) que la IA analiza y que se adjuntan al PDF
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS docs_analizar bigint[] NOT NULL DEFAULT '{}';
ALTER TABLE ot_informes ADD COLUMN IF NOT EXISTS docs_adjuntar bigint[] NOT NULL DEFAULT '{}';
