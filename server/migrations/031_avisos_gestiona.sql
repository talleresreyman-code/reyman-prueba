-- Avisos: quién se está encargando de cada aviso pendiente
ALTER TABLE avisos ADD COLUMN IF NOT EXISTS gestiona_id int REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE avisos ADD COLUMN IF NOT EXISTS gestiona_nombre text NOT NULL DEFAULT '';
ALTER TABLE avisos ADD COLUMN IF NOT EXISTS gestiona_desde timestamptz;
