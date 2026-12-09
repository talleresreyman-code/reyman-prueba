-- 24/11/2026 · Aceptación reforzada del presupuesto (encargo de José): cada aceptación queda atada a la versión exacta del PDF
-- (id, versión y huella SHA-256 del documento del archivo), con las condiciones aceptadas, el medio, el teléfono y el justificante.
-- Fotos y vídeos de la OT por momento (recepción, diagnóstico, final) para enseñárselos al cliente. Solo añade columnas.
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS documentos jsonb NOT NULL DEFAULT '[]';     -- [{ id, numero, version, sha256 }] lo que se aceptó
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS condiciones text NOT NULL DEFAULT '';       -- texto de las condiciones que vio el cliente
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS acepta_condiciones boolean NOT NULL DEFAULT false;
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS medio text NOT NULL DEFAULT 'enlace';       -- enlace | taller (firma en pantalla) | oficina (por teléfono…, sin firma)
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS telefono text NOT NULL DEFAULT '';          -- al que se mandó el enlace / el justificante
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS firma_sha256 text NOT NULL DEFAULT '';
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS medios jsonb NOT NULL DEFAULT '[]';         -- fotos y vídeos de la OT que se enseñan con el enlace (ids)
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS justificante_id bigint;
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS justificante_enviado text NOT NULL DEFAULT '';  -- '' | enviado | sin_movil | error: …
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS ampliacion_pres_id int REFERENCES presupuestos_rapidos(id) ON DELETE SET NULL;  -- presupuesto de la app creado al aceptar una ampliación
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS ampliacion_doc_id bigint;   -- PDF de la ampliación
ALTER TABLE documentos DROP CONSTRAINT IF EXISTS documentos_tipo_check;
ALTER TABLE documentos ADD CONSTRAINT documentos_tipo_check CHECK (tipo IN ('or', 'pre', 'ampl', 'entrega', 'alb', 'fact', 'just', 'acep'));
ALTER TABLE ot_medios ADD COLUMN IF NOT EXISTS momento text NOT NULL DEFAULT '';   -- '' | recepcion | diagnostico | final
