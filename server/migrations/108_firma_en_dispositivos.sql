-- 01/12/2026 · Firma en cualquier dispositivo (José: «tengo que poder mandar la firma de cualquier documento a cualquier
-- dispositivo: móvil, iPad, tablet…»). Además de los PC con Wacom, un móvil, iPad o tablet puede ser puesto de firma
-- (se firma con el dedo en su pantalla), y quien pide la firma elige a qué puesto va. Solo añade columnas.
ALTER TABLE firma_puestos ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'wacom';        -- wacom | pantalla
ALTER TABLE firma_solicitudes ADD COLUMN IF NOT EXISTS destino text NOT NULL DEFAULT '';      -- nombre del puesto elegido ('' = el primero libre)
