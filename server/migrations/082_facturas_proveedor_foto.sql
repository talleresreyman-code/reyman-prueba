-- 22/11/2026 · Facturas de proveedor por foto (aprobado por José: IA Sonnet, la factura queda solo en la app, no se pasa a GemiCar).
-- Tabla nueva aparte de facturas_proveedor (que es copia de GemiCar), para no mezclarlas en Compras, Banco, Gestoría ni Datos.
-- La foto va a OneDrive (COMPRAS/FACTURAS PROVEEDOR) con el flujo de documentos de n8n y después se borra del VPS.
CREATE TABLE facturas_proveedor_foto (
  id               serial PRIMARY KEY,
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  estado           text NOT NULL DEFAULT 'revisar' CHECK (estado IN ('revisar','registrada','anulada')),
  archivo          text NOT NULL,
  mime             text NOT NULL DEFAULT 'image/jpeg',
  bytes            bigint NOT NULL DEFAULT 0,
  nombre_archivo   text NOT NULL DEFAULT '',
  copiado_en       timestamptz,
  ruta_onedrive    text NOT NULL DEFAULT '',
  lectura          jsonb NOT NULL DEFAULT '{}',      -- lo que leyó la IA, tal cual
  lectura_error    text NOT NULL DEFAULT '',
  ia_coste         numeric(10,5),
  proveedor_id     int REFERENCES proveedores(id) ON DELETE SET NULL,
  proveedor_nombre text NOT NULL DEFAULT '',         -- si no está en las fichas de proveedores
  proveedor_nif    text NOT NULL DEFAULT '',
  ref_proveedor    text NOT NULL DEFAULT '',         -- número de la factura del proveedor
  fecha            date,
  vencimiento      date,
  base_cent        bigint NOT NULL DEFAULT 0,
  iva_cent         bigint NOT NULL DEFAULT 0,
  retencion_cent   bigint NOT NULL DEFAULT 0,
  total_cent       bigint NOT NULL DEFAULT 0,
  lineas           jsonb NOT NULL DEFAULT '[]',
  albaranes        int[] NOT NULL DEFAULT '{}',      -- albaranes del proveedor que cubre (albaranes_proveedor.id)
  observaciones    text NOT NULL DEFAULT '',
  creado_por       int REFERENCES users(id) ON DELETE SET NULL,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  registrada_por   int REFERENCES users(id) ON DELETE SET NULL,
  registrada_en    timestamptz,
  anulada_en       timestamptz,
  anulada_motivo   text NOT NULL DEFAULT '',
  modificado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX facturas_proveedor_foto_lista ON facturas_proveedor_foto(tenant_id, creado_en DESC);
CREATE INDEX facturas_proveedor_foto_prov ON facturas_proveedor_foto(tenant_id, proveedor_id, ref_proveedor);
