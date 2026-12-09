-- 30/11/2026 · Albaranes de venta hechos en la app (presupuesto › albarán › factura en una sola pantalla, como GemiCar).
-- Solo una tabla nueva; no toca nada de lo que hay. Varios por OT. Las líneas van en jsonb, igual que en presupuestos_rapidos:
-- [{tipo: material|mo|libre, ref, desc, uds, precio, dto, iva, uid, pre}] (pre = presupuesto del que viene la línea).
-- Nada se borra: se anulan. Facturado (en producción) = queda bloqueado y apunta a su factura.
CREATE TABLE IF NOT EXISTS albaranes_venta (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  numero         int NOT NULL,
  ot_ref         text NOT NULL DEFAULT '',          -- referencia de la OT en la app (idOT de GemiCar o 900000000 + id)
  ot_num         text NOT NULL DEFAULT '',
  matricula      text NOT NULL DEFAULT '',
  vehiculo       text NOT NULL DEFAULT '',
  km             int,
  cliente        jsonb NOT NULL DEFAULT '{}',       -- copia del cliente al hacerlo (nif, nombre, dirección…)
  presupuestos   jsonb NOT NULL DEFAULT '[]',       -- id de los presupuestos de los que sale
  lineas         jsonb NOT NULL DEFAULT '[]',
  dto_general    numeric(5,2) NOT NULL DEFAULT 0,
  base_cent      bigint NOT NULL DEFAULT 0,
  total_cent     bigint NOT NULL DEFAULT 0,
  notas          text NOT NULL DEFAULT '',
  estado         text NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','facturado','anulado')),
  factura_id     bigint,
  factura_numero text NOT NULL DEFAULT '',
  facturado_en   timestamptz,
  creado_por     int REFERENCES users(id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  modificado_en  timestamptz NOT NULL DEFAULT now(),
  anulado_en     timestamptz,
  anulado_motivo text NOT NULL DEFAULT '',
  UNIQUE (tenant_id, numero)
);
CREATE INDEX IF NOT EXISTS albaranes_venta_ot ON albaranes_venta(tenant_id, ot_ref);
CREATE INDEX IF NOT EXISTS albaranes_venta_lista ON albaranes_venta(tenant_id, creado_en DESC);
