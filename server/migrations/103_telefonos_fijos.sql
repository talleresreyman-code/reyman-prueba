-- 26/11/2026 · Llamar desde el teléfono fijo del taller (Yealink SIP-T43U por IP). La app deja la llamada en cola y el
-- programa telefono_app.ps1 de OFICINA2 (dentro de la red del taller) le pasa al teléfono la orden de marcar. Tablas nuevas.
CREATE TABLE IF NOT EXISTS telefonos_fijos (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  nombre      text NOT NULL DEFAULT '',
  ip          text NOT NULL,
  usuario     text NOT NULL DEFAULT 'admin',          -- usuario de la página web del teléfono
  clave       bytea,                                  -- su contraseña, cifrada con la clave maestra
  user_id     int REFERENCES users(id) ON DELETE SET NULL,   -- de quién es el teléfono
  activo      boolean NOT NULL DEFAULT true,
  ultimo_ok   timestamptz,
  ultimo_error text NOT NULL DEFAULT '',
  alta_en     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS llamadas_salientes (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  telefono_id  int NOT NULL REFERENCES telefonos_fijos(id) ON DELETE RESTRICT,
  user_id      int REFERENCES users(id) ON DELETE SET NULL,
  numero       text NOT NULL,
  cliente_id   int REFERENCES clientes(id) ON DELETE SET NULL,
  cliente      text NOT NULL DEFAULT '',
  llamada_id   bigint REFERENCES llamadas(id) ON DELETE SET NULL,   -- si devuelve una llamada perdida
  estado       text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','enviando','hecha','error','caducada')),
  error        text NOT NULL DEFAULT '',
  creado_en    timestamptz NOT NULL DEFAULT now(),
  enviado_en   timestamptz
);
CREATE INDEX IF NOT EXISTS llamadas_salientes_pend ON llamadas_salientes(tenant_id, id) WHERE estado IN ('pendiente','enviando');
CREATE INDEX IF NOT EXISTS llamadas_salientes_cli ON llamadas_salientes(tenant_id, cliente_id, creado_en DESC);
