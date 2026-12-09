-- 24/11/2026 · Artículo asociado a un material (o a todo un tipo): al usar el material se añade solo otro artículo con la
-- misma cantidad (× factor). Primer caso: SIGAUS, la tasa de recogida del aceite usado (0,06 € por litro) en todos los aceites.
-- El del material manda sobre el de su tipo.
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS asociado_id bigint REFERENCES materiales(id) ON DELETE SET NULL;
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS asociado_factor numeric(10,3) NOT NULL DEFAULT 1;
ALTER TABLE material_tipos ADD COLUMN IF NOT EXISTS asociado_id bigint REFERENCES materiales(id) ON DELETE SET NULL;
ALTER TABLE material_tipos ADD COLUMN IF NOT EXISTS asociado_factor numeric(10,3) NOT NULL DEFAULT 1;

-- SIGAUS en cada taller que ya tiene el tipo «aceite» (si no tiene ya un artículo SIGAUS) y enlazado a ese tipo
INSERT INTO materiales(tenant_id, codigo, descripcion, pvp_cent, iva_pct, creado_por, origen, notas)
SELECT t.tenant_id, 'SIGAUS', 'SIGAUS RECOGIDA ACEITE USADO (POR LITRO)', 6, 21, 'mano', 'app', 'Tasa de gestión del aceite usado: se añade sola con los litros de aceite (Materiales → Tipos → Aceite).'
FROM material_tipos t
WHERE t.clave = 'aceite' AND NOT EXISTS (SELECT 1 FROM materiales m WHERE m.tenant_id = t.tenant_id AND m.codigo = 'SIGAUS');

UPDATE material_tipos t SET asociado_id = m.id, asociado_factor = 1
FROM materiales m WHERE t.clave = 'aceite' AND m.tenant_id = t.tenant_id AND m.codigo = 'SIGAUS' AND t.asociado_id IS NULL;
