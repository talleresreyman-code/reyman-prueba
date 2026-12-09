-- 01/12/2026 · Pago de las facturas de proveedor registradas en la app (José: «que se pueda registrar de forma manual el pago de la
-- factura y de qué forma se hace el pago, sin que sea obligatorio para registrar la factura»). Solo datos nuevos: no cambia nada existente.
ALTER TABLE facturas_proveedor_foto ADD COLUMN IF NOT EXISTS pagada boolean NOT NULL DEFAULT false;
ALTER TABLE facturas_proveedor_foto ADD COLUMN IF NOT EXISTS pagada_en date;
ALTER TABLE facturas_proveedor_foto ADD COLUMN IF NOT EXISTS forma_pago text NOT NULL DEFAULT '';
ALTER TABLE facturas_proveedor_foto ADD COLUMN IF NOT EXISTS pago_nota text NOT NULL DEFAULT '';
ALTER TABLE facturas_proveedor_foto ADD COLUMN IF NOT EXISTS pago_por int REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE facturas_proveedor_foto ADD COLUMN IF NOT EXISTS pago_apuntado_en timestamptz;
