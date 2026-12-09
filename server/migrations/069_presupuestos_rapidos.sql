-- 18/11/2026 · Materiales (fase 4): presupuesto rápido. Solo una tabla nueva.
-- Borradores de presupuesto hechos en la app con el catálogo y las tarifas de marcas, para pasarlos a GemiCar
-- con el PDF importable (formato GT Estimate). Nada se borra: se anulan.
CREATE TABLE presupuestos_rapidos (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  numero        int NOT NULL,
  ot_id         bigint REFERENCES ots(id) ON DELETE SET NULL,
  ot_num        text NOT NULL DEFAULT '',
  matricula     text NOT NULL DEFAULT '',
  vehiculo      text NOT NULL DEFAULT '',
  vin           text NOT NULL DEFAULT '',
  km            int,
  titulo        text NOT NULL DEFAULT '',
  lineas        jsonb NOT NULL DEFAULT '[]',  -- [{tipo: material|mo|libre, ref, desc, uds, precio, dto, iva, material_id}]
  base_cent     bigint NOT NULL DEFAULT 0,
  total_cent    bigint NOT NULL DEFAULT 0,
  notas         text NOT NULL DEFAULT '',
  estado        text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','pasado','anulado')),
  creado_por    int REFERENCES users(id) ON DELETE SET NULL,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  modificado_en timestamptz NOT NULL DEFAULT now(),
  anulado_en    timestamptz,
  anulado_motivo text NOT NULL DEFAULT '',
  UNIQUE (tenant_id, numero)
);
CREATE INDEX presupuestos_rapidos_lista ON presupuestos_rapidos(tenant_id, creado_en DESC);
