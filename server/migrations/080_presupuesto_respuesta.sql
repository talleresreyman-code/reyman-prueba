-- 21/11/2026 · Respuesta del cliente al presupuesto de la app (aceptado / rechazado), para seguir la OT:
-- presupuesto → albarán → factura desde la propia ficha. Solo columnas nuevas; lo que ya hay queda «pendiente».
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta text NOT NULL DEFAULT 'pendiente';
ALTER TABLE presupuestos_rapidos DROP CONSTRAINT IF EXISTS presupuestos_rapidos_respuesta_check;
ALTER TABLE presupuestos_rapidos ADD CONSTRAINT presupuestos_rapidos_respuesta_check CHECK (respuesta IN ('pendiente','aceptado','rechazado'));
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta_en timestamptz;
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta_por int REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta_nota text NOT NULL DEFAULT '';
