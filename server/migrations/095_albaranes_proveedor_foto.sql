-- 24/11/2026 · Albaranes de proveedor escaneados en la app (aprobado por José: foto recortada como escaneado → PDF, lectura con IA
-- Sonnet, revisión y alta como albarán de proveedor de la app). También se pueden meter a mano, sin foto.
-- El PDF va a OneDrive (COMPRAS/ALBARANES PROVEEDOR) con el flujo de documentos de n8n (ids «ap<id>») y se borra del VPS.
-- Tabla nueva; no cambia nada de lo que ya hay.
CREATE TABLE albaranes_proveedor_foto (
  id               serial PRIMARY KEY,
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  estado           text NOT NULL DEFAULT 'revisar' CHECK (estado IN ('revisar','registrado','anulado')),
  archivo          text NOT NULL DEFAULT '',          -- '' = metido a mano, sin escanear
  mime             text NOT NULL DEFAULT 'application/pdf',
  bytes            bigint NOT NULL DEFAULT 0,
  paginas          int NOT NULL DEFAULT 0,
  copiado_en       timestamptz,
  ruta_onedrive    text NOT NULL DEFAULT '',
  lectura          jsonb NOT NULL DEFAULT '{}',
  lectura_error    text NOT NULL DEFAULT '',
  ia_coste         numeric(10,5),
  proveedor_id     int REFERENCES proveedores(id) ON DELETE SET NULL,
  proveedor_nombre text NOT NULL DEFAULT '',
  proveedor_nif    text NOT NULL DEFAULT '',
  ref_proveedor    text NOT NULL DEFAULT '',          -- número de albarán del proveedor
  fecha            date,
  ot_ref           text NOT NULL DEFAULT '',          -- OT o matrícula (la escrita en el albarán o la elegida)
  pedido           text NOT NULL DEFAULT '',
  base_cent        bigint NOT NULL DEFAULT 0,
  iva_cent         bigint NOT NULL DEFAULT 0,
  total_cent       bigint NOT NULL DEFAULT 0,
  lineas           jsonb NOT NULL DEFAULT '[]',
  observaciones    text NOT NULL DEFAULT '',
  albaran_id       int REFERENCES albaranes_proveedor(id) ON DELETE SET NULL,   -- el albarán de proveedor que creó (o al que se unió)
  creado_por       int REFERENCES users(id) ON DELETE SET NULL,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  registrado_por   int REFERENCES users(id) ON DELETE SET NULL,
  registrado_en    timestamptz,
  anulado_en       timestamptz,
  anulado_motivo   text NOT NULL DEFAULT '',
  modificado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX albaranes_proveedor_foto_lista ON albaranes_proveedor_foto(tenant_id, creado_en DESC);
