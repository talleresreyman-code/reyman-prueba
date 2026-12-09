-- 25/11/2026 · Banco: propuestas de conciliación de la IA (solo propone; se acepta o descarta a mano). Columna nueva.
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS ia jsonb NOT NULL DEFAULT '{}';
