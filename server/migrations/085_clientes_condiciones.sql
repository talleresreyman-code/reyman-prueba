-- Condiciones especiales de un cliente (22/11/2026): precio de la hora de mano de obra y descuentos propios.
-- { precioHora: 55, dtoMO: 10, dtoMaterial: 15 } (cada uno opcional; si falta, se usa el general de Ajustes)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS condiciones jsonb NOT NULL DEFAULT '{}';
