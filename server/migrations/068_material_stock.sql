-- 18/11/2026 · Materiales (fase 3): stock calculado. Solo una tabla y una columna nuevas.
-- Stock de un material que controla stock = último recuento + compras (albaranes de proveedor) − ventas (líneas de OT)
-- ± ajustes posteriores. Sin recuento, se enseña el stock que dice GemiCar.
-- Nada se borra: los recuentos y ajustes se anulan con motivo.
CREATE TABLE material_stock_mov (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  material_id    bigint NOT NULL REFERENCES materiales(id) ON DELETE RESTRICT,
  tipo           text NOT NULL CHECK (tipo IN ('inventario','ajuste')),
  cantidad       numeric(12,2) NOT NULL,          -- inventario: lo contado; ajuste: + entra / − sale
  fecha          date NOT NULL DEFAULT current_date, -- recuento: stock al cierre de ese día
  motivo         text NOT NULL DEFAULT '',
  stock_antes    numeric(12,2),                   -- lo que calculaba la app antes del recuento (diferencia)
  user_id        int REFERENCES users(id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  anulado_en     timestamptz,
  anulado_por    int REFERENCES users(id) ON DELETE SET NULL,
  anulado_motivo text NOT NULL DEFAULT ''
);
CREATE INDEX material_stock_mov_mat ON material_stock_mov(material_id, tipo, fecha DESC) WHERE anulado_en IS NULL;
CREATE INDEX material_stock_mov_tenant ON material_stock_mov(tenant_id, creado_en DESC);

-- Mínimo puesto en la app (manda sobre el de GemiCar)
ALTER TABLE materiales ADD COLUMN minimo numeric(12,2);
