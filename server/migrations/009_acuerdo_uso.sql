-- Acuerdo de uso de la app que firma cada trabajador al entrar por primera vez (y de nuevo si cambia el texto)
CREATE TABLE IF NOT EXISTS acuerdos_uso (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id),
  user_id      int NOT NULL REFERENCES users(id),
  version      text NOT NULL,
  texto_hash   text NOT NULL,          -- huella SHA-256 del texto aceptado
  dispositivo  text NOT NULL CHECK (dispositivo IN ('propio','empresa')),
  firma        text NOT NULL,          -- imagen PNG (data URL) de la firma
  ip           text NOT NULL DEFAULT '',
  navegador    text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  enviado_a    text NOT NULL DEFAULT '',
  enviado_en   timestamptz,
  UNIQUE (tenant_id, user_id, version)
);
