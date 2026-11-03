-- Verificación en dos pasos para quien gestiona datos sensibles (administración y oficina):
-- PIN + código de 6 cifras de una app de autenticación (o por correo). Dispositivos de confianza 30 días.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS mfa_ok boolean NOT NULL DEFAULT false;

ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_metodo text CHECK (mfa_metodo IN ('totp','correo'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secreto text;            -- base32 (app de autenticación)
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secreto_nuevo text;      -- mientras se configura
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_activo_en timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_ultimo_paso bigint NOT NULL DEFAULT 0;  -- evita reutilizar un código
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_recuperacion text[] NOT NULL DEFAULT '{}';  -- huellas de los códigos de recuperación
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_fallos int NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_bloqueo timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_codigo text;             -- huella del código enviado por correo
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_codigo_expira timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_codigo_enviado timestamptz;

CREATE TABLE IF NOT EXISTS dispositivos_confianza (
  id          bigserial PRIMARY KEY,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  user_agent  text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expira      timestamptz NOT NULL,
  ultimo_uso  timestamptz
);
CREATE INDEX IF NOT EXISTS dispositivos_confianza_user ON dispositivos_confianza(user_id);
