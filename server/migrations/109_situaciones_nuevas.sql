-- 01/12/2026 · Situaciones nuevas sin GemiCar (docs/DISENO_FLUJO_COCHE.md, punto 5.2; decidido por José).
-- La situación solo dice en qué paso está el coche; lo demás pasa a ser dato de la OT. Solo añade columnas:
-- el paso de las OT abiertas a las 8 situaciones nuevas lo hace administración con un botón (Ajustes → Taller).
ALTER TABLE ots ADD COLUMN IF NOT EXISTS mecanico_id int REFERENCES users(id) ON DELETE SET NULL;  -- un solo mecánico por OT
ALTER TABLE ots ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'normal';                     -- normal | interna (antes 00 y 15)
ALTER TABLE ots ADD COLUMN IF NOT EXISTS cierre text NOT NULL DEFAULT '';                         -- entregado | no_vino | no_aceptado (antes 16 y 141)
ALTER TABLE ots ADD COLUMN IF NOT EXISTS cierre_motivo text NOT NULL DEFAULT '';
-- marcas: { informe_flota: true (antes 081), garantia: true, revisar: '<fecha>' (listo para revisar, antes 041) }
ALTER TABLE ots ADD COLUMN IF NOT EXISTS marcas jsonb NOT NULL DEFAULT '{}'::jsonb;
-- cita pendiente: quién tiene que confirmar (oficina = las del asistente, antes 02; cliente = antes 01)
ALTER TABLE citas ADD COLUMN IF NOT EXISTS confirma text NOT NULL DEFAULT '';
-- flota que factura a fin de mes (antes la situación 11)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS factura_fin_mes boolean NOT NULL DEFAULT false;
