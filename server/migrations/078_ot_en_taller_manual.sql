-- 078 · Selector «En taller ✓ / ✗» en cada OT (20/11/2026): la marca a mano puede ser «dentro» o «fuera».
-- Sin fila manda la situación de GemiCar; con fila manda en_taller (las filas de la 077 eran todas «fuera»).
ALTER TABLE ot_fuera_taller ADD COLUMN IF NOT EXISTS en_taller boolean NOT NULL DEFAULT false;
