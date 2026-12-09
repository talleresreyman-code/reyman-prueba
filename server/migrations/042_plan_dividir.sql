-- Trabajos «desmontar / montar» (p. ej. FAP a limpiar): el tiempo de la OT se parte en dos y el montaje espera unas horas o días
ALTER TABLE plan_ot ADD COLUMN IF NOT EXISTS dividir boolean NOT NULL DEFAULT false;
ALTER TABLE plan_ot ADD COLUMN IF NOT EXISTS espera_h int NOT NULL DEFAULT 24;
