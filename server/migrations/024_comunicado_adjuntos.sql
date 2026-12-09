-- Fotos, vídeos y documentos adjuntos a los comunicados a la plantilla
CREATE TABLE IF NOT EXISTS comunicado_adjuntos (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  comunicado_id bigint REFERENCES comunicados(id) ON DELETE CASCADE,  -- null mientras se está escribiendo el comunicado
  tipo          text NOT NULL CHECK (tipo IN ('foto','video','doc')),
  nombre        text NOT NULL DEFAULT '',
  mime          text NOT NULL DEFAULT 'application/octet-stream',
  bytes         bigint NOT NULL DEFAULT 0,
  archivo       text NOT NULL DEFAULT '',        -- ruta relativa en MEDIOS_DIR
  subido_por    int REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comunicado_adjuntos_com ON comunicado_adjuntos(comunicado_id);
