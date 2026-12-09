-- Paquete trimestral para la gestoría (17/11/2026): facturas en PDF (de OneDrive), listados de cobros, pagos y extractos.
-- Cada vez que se pide preparar la carpeta en OneDrive queda una fila con lo que n8n copió y lo que faltó.
CREATE TABLE gestoria_paquetes (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  trimestre   text NOT NULL,                 -- 2026-4
  estado      text NOT NULL DEFAULT 'pedido' CHECK (estado IN ('pedido','hecho','error')),
  carpeta     text NOT NULL DEFAULT '',
  resultado   jsonb NOT NULL DEFAULT '{}',   -- {copiados, faltan:[...], error}
  pedido_por  int REFERENCES users(id) ON DELETE SET NULL,
  pedido_en   timestamptz NOT NULL DEFAULT now(),
  hecho_en    timestamptz
);
CREATE INDEX gestoria_paquetes_t ON gestoria_paquetes(tenant_id, trimestre, pedido_en DESC);

-- Cuentas del banco: tipo (cuenta corriente o tarjeta) para separar los extractos de las tarjetas
ALTER TABLE banco_cuentas ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'cuenta' CHECK (tipo IN ('cuenta','tarjeta'));
