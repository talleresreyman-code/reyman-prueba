-- 079 · OT y citas creadas en la app (20/11/2026): de momento marcadas PRUEBA, serie APP. Nunca van a GemiCar.
ALTER TABLE ots ADD COLUMN IF NOT EXISTS prueba boolean NOT NULL DEFAULT false;
