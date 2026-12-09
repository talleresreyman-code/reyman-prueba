-- 16/11/2026 · Hoja de recepción conforme al RD 1457/1986 (talleres) y al art. 80 del TRLGDCU (letra ≥ 2,5 mm):
-- datos del usuario (domicilio y NIF), fecha prevista de entrega, objeto del depósito (presupuesto o reparación)
-- y firma de quien recibe por el taller. Solo AÑADE columnas.
ALTER TABLE ot_recepciones
  ADD COLUMN IF NOT EXISTS cliente_nif       text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS cliente_domicilio text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fecha_prevista    date,
  ADD COLUMN IF NOT EXISTS firma_taller      text;
-- Piezas sustituidas: por ley se entregan al cliente salvo que renuncie expresamente → por defecto, sí
ALTER TABLE ot_recepciones ALTER COLUMN piezas_cliente SET DEFAULT true;
