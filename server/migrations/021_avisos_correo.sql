-- Avisos por correo: los avisos que ya existían no se envían; los nuevos quedan pendientes de revisar
ALTER TABLE avisos ADD COLUMN IF NOT EXISTS correo_revisado boolean NOT NULL DEFAULT true;
ALTER TABLE avisos ALTER COLUMN correo_revisado SET DEFAULT false;
CREATE INDEX IF NOT EXISTS avisos_correo_pend ON avisos(id) WHERE NOT correo_revisado;
CREATE TABLE avisos_correo (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tipo        text NOT NULL CHECK (tipo IN ('inmediato','resumen')),
  dia         text,
  n           int NOT NULL DEFAULT 0,
  ok          boolean NOT NULL DEFAULT true,
  error       text NOT NULL DEFAULT '',
  enviado_en  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX avisos_correo_u ON avisos_correo(tenant_id, user_id, tipo, enviado_en DESC);
