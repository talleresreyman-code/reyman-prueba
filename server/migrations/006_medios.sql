-- Fotos y vídeos de las OT. Los archivos están en el disco del VPS (MEDIOS_DIR) y cada noche n8n los copia a OneDrive.
CREATE TABLE IF NOT EXISTS ot_medios (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  ot_id         text NOT NULL,
  num_ot        text NOT NULL DEFAULT '',
  matricula     text NOT NULL DEFAULT '',
  tipo          text NOT NULL CHECK (tipo IN ('foto','video')),
  estado        text NOT NULL DEFAULT 'listo' CHECK (estado IN ('procesando','listo','error')),
  archivo       text NOT NULL DEFAULT '',      -- ruta relativa dentro de MEDIOS_DIR
  miniatura     text NOT NULL DEFAULT '',
  mime          text NOT NULL DEFAULT '',
  bytes         bigint NOT NULL DEFAULT 0,
  duracion      numeric(6,1),
  nota          text NOT NULL DEFAULT '',
  en_presupuesto boolean NOT NULL DEFAULT false,
  token         text NOT NULL UNIQUE,          -- enlace para el cliente (/m/<token>)
  subido_por    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  copiado_en    timestamptz,                   -- copia en OneDrive
  ruta_onedrive text NOT NULL DEFAULT '',
  enviado_en    timestamptz,                   -- última vez que se envió al cliente
  borrado_en    timestamptz,
  borrado_por   int REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS ot_medios_ot ON ot_medios(tenant_id, ot_id) WHERE borrado_en IS NULL;
CREATE INDEX IF NOT EXISTS ot_medios_copia ON ot_medios(tenant_id, id) WHERE copiado_en IS NULL AND borrado_en IS NULL;

UPDATE roles SET permisos = permisos || ARRAY['taller.fotos']
  WHERE clave IN ('mecanico','oficina') AND NOT ('taller.fotos' = ANY(permisos));
UPDATE roles SET permisos = permisos || ARRAY['taller.fotos_borrar','taller.fotos_enviar']
  WHERE clave = 'oficina' AND NOT ('taller.fotos_borrar' = ANY(permisos));
