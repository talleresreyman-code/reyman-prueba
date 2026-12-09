-- Códigos de widget (Scriptable en iPhone/iPad): acceso de SOLO LECTURA a /api/widget.
-- Uno por dispositivo (máx. 5 por usuario). Se guarda solo la huella SHA-256.
CREATE TABLE IF NOT EXISTS widget_tokens (
  id          SERIAL PRIMARY KEY,
  tenant_id   INTEGER NOT NULL REFERENCES tenants(id),
  user_id     INTEGER NOT NULL REFERENCES users(id),
  token_hash  TEXT NOT NULL UNIQUE,
  nombre      TEXT NOT NULL DEFAULT 'iPhone',
  creado      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ultimo_uso  TIMESTAMPTZ,
  ultimo_ip   TEXT,
  usos        INTEGER NOT NULL DEFAULT 0,
  revocado    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS widget_tokens_usuario ON widget_tokens(tenant_id, user_id) WHERE revocado IS NULL;
