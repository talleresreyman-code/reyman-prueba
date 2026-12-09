-- 098 · Histórico de GemiCar (25/11/2026): GemiCar se apaga. Sus facturas de venta (cabecera y líneas) se guardan en la app,
-- solo para consultar (no son facturas de la app ni entran en su registro Verifactu). Llegan en el volcado final (cierre_gemicar.ps1).
-- `datos` guarda la fila completa tal como venía de GemiCar, por si hace falta algún campo más adelante.
CREATE TABLE IF NOT EXISTS gemicar_facturas (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen_id     text NOT NULL,                    -- IdFactura de GemiCar
  serie         text NOT NULL DEFAULT '',
  numero        text NOT NULL DEFAULT '',
  fecha         date,
  cliente_id    int REFERENCES clientes(id) ON DELETE SET NULL,
  cliente_nombre text NOT NULL DEFAULT '',
  nif           text NOT NULL DEFAULT '',
  ot_ref        text NOT NULL DEFAULT '',          -- idOT de GemiCar
  ot_id         int REFERENCES ots(id) ON DELETE SET NULL,
  base_cent     bigint NOT NULL DEFAULT 0,
  iva_cent      bigint NOT NULL DEFAULT 0,
  total_cent    bigint NOT NULL DEFAULT 0,
  datos         jsonb NOT NULL DEFAULT '{}',
  importado_en  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, origen_id)
);
CREATE INDEX IF NOT EXISTS gemicar_facturas_fecha ON gemicar_facturas(tenant_id, fecha DESC);
CREATE INDEX IF NOT EXISTS gemicar_facturas_cliente ON gemicar_facturas(tenant_id, cliente_id);
CREATE INDEX IF NOT EXISTS gemicar_facturas_ot ON gemicar_facturas(tenant_id, ot_id);

CREATE TABLE IF NOT EXISTS gemicar_factura_lineas (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  factura_id    bigint NOT NULL REFERENCES gemicar_facturas(id) ON DELETE CASCADE,
  origen_id     text NOT NULL,                    -- idLinea de GemiCar
  referencia    text NOT NULL DEFAULT '',
  descripcion   text NOT NULL DEFAULT '',
  unidades      numeric(12,3) NOT NULL DEFAULT 0,
  precio        numeric(12,4) NOT NULL DEFAULT 0,
  dto_pct       numeric(6,2) NOT NULL DEFAULT 0,
  iva_pct       numeric(5,2) NOT NULL DEFAULT 21,
  datos         jsonb NOT NULL DEFAULT '{}',
  UNIQUE (tenant_id, origen_id)
);
CREATE INDEX IF NOT EXISTS gemicar_factura_lineas_f ON gemicar_factura_lineas(factura_id);
