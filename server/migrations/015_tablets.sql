-- Modo tablet: tablets compartidas del taller (los mecánicos entran con nombre + PIN y la sesión se cierra sola).
-- Se autorizan desde Ajustes → Tablets con un enlace o un QR; se pueden quitar en cualquier momento.
CREATE TABLE IF NOT EXISTS tablets (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  nombre        text NOT NULL,
  token_hash    text NOT NULL UNIQUE,
  activo        boolean NOT NULL DEFAULT true,
  inactividad   int NOT NULL DEFAULT 90,          -- segundos sin tocar hasta cerrar la sesión
  creado_por    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  ultimo_uso    timestamptz
);
CREATE INDEX IF NOT EXISTS tablets_tenant ON tablets(tenant_id);

-- Sesión abierta desde una tablet del taller (NULL = móvil u ordenador propio)
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS tablet_id int REFERENCES tablets(id) ON DELETE CASCADE;
