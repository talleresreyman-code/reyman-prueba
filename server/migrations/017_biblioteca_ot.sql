-- Documentos del taller asociados a una OT concreta (el operario los ve desde la ficha del coche)
ALTER TABLE biblioteca ADD COLUMN IF NOT EXISTS ot_id text;
ALTER TABLE biblioteca ADD COLUMN IF NOT EXISTS ot_num text NOT NULL DEFAULT '';
ALTER TABLE biblioteca ADD COLUMN IF NOT EXISTS matricula text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS biblioteca_ot ON biblioteca(tenant_id, ot_id) WHERE borrado_en IS NULL AND ot_id IS NOT NULL;
