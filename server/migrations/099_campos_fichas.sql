-- 099 · Campos de las fichas (25/11/2026, José: «esos campos serán ampliables»). Administración y oficina crean campos propios
-- para clientes, vehículos, proveedores y materiales (tenants.config.campos). Los valores de cada ficha van en `campos`
-- ({ clave: valor }). La app solo los guarda, enseña, busca y exporta; no los usa para nada automático.
ALTER TABLE clientes    ADD COLUMN IF NOT EXISTS campos jsonb NOT NULL DEFAULT '{}';
ALTER TABLE vehiculos   ADD COLUMN IF NOT EXISTS campos jsonb NOT NULL DEFAULT '{}';
ALTER TABLE proveedores ADD COLUMN IF NOT EXISTS campos jsonb NOT NULL DEFAULT '{}';
ALTER TABLE materiales  ADD COLUMN IF NOT EXISTS campos jsonb NOT NULL DEFAULT '{}';
