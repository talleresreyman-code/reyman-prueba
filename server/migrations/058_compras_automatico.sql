-- 17/11/2026 · Compras: albaranes automáticos. Solo añade columnas (no cambia ni borra datos).
-- ot_auto: cómo se puso la OT sin que nadie la escribiera ('' = no automática):
--   referencia (la pieza está vendida o presupuestada en esa OT), matricula (el albarán trae la matrícula),
--   lector (venía en el albarán leído del correo), aviso (elegida en el aviso del albarán).
ALTER TABLE albaranes_proveedor_lineas ADD COLUMN ot_auto text NOT NULL DEFAULT '';
-- pieza para el almacén (no va a ninguna OT): no sale como «sin OT»
ALTER TABLE albaranes_proveedor_lineas ADD COLUMN stock boolean NOT NULL DEFAULT false;
-- OT posibles cuando hay más de una candidata (las elige oficina)
ALTER TABLE albaranes_proveedor_lineas ADD COLUMN ot_sugeridas int[] NOT NULL DEFAULT '{}';
-- datos del albarán leído del correo (pedido, matrícula, pedido por…) y cuándo se unió con el de GemiCar
ALTER TABLE albaranes_proveedor ADD COLUMN datos_extra jsonb NOT NULL DEFAULT '{}';
ALTER TABLE albaranes_proveedor ADD COLUMN leido_en timestamptz;
ALTER TABLE albaranes_proveedor ADD COLUMN unido_en timestamptz;
CREATE INDEX albaranes_proveedor_ref ON albaranes_proveedor(tenant_id, proveedor_id, ref_proveedor);
