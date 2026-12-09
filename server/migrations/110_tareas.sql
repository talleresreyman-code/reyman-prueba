-- 04/12/2026 · Tareas pendientes: un aviso que alguien ha cogido con «Me encargo» (avisos.gestiona_id) sale de Avisos y pasa a
-- «Tareas pendientes». Solo se añaden dos columnas: la fecha límite y las notas de seguimiento.
ALTER TABLE avisos ADD COLUMN IF NOT EXISTS vence date;
ALTER TABLE avisos ADD COLUMN IF NOT EXISTS notas jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS avisos_tareas_idx ON avisos(tenant_id, gestiona_id) WHERE estado = 'pendiente' AND gestiona_id IS NOT NULL;
