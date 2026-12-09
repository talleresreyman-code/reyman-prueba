-- 24/11/2026 · Recepción: tipo de carrocería del dibujo (turismo, suv, monovolumen, furgoneta) y daños marcados tocando el dibujo
-- (punto exacto, opción de Ajustes → Recepción del coche). Solo añade columnas; las recepciones de antes siguen igual.
ALTER TABLE ot_recepciones ADD COLUMN IF NOT EXISTS carroceria text NOT NULL DEFAULT '';
ALTER TABLE ot_recepciones ADD COLUMN IF NOT EXISTS danos_puntos jsonb NOT NULL DEFAULT '[]';   -- [{ x, y, zona, nota }] en el lienzo de 210 × 108
