-- Documentos del taller: biblioteca compartida (manuales, esquemas, procedimientos, fichas…) que consulta toda la plantilla
-- y a la que todos pueden añadir. Archivos en MEDIOS_DIR/biblioteca; n8n copia cada hora a OneDrive (DOCUMENTACION TALLER).
CREATE TABLE IF NOT EXISTS biblioteca (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id),
  titulo          text NOT NULL,
  categoria       text NOT NULL DEFAULT 'otros',
  marca           text NOT NULL DEFAULT '',       -- marca/modelo de vehículo al que se refiere (opcional)
  descripcion     text NOT NULL DEFAULT '',
  nombre_archivo  text NOT NULL DEFAULT '',
  archivo         text NOT NULL,
  mime            text NOT NULL DEFAULT 'application/octet-stream',
  bytes           bigint NOT NULL DEFAULT 0,
  subido_por      int REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  vistas          int NOT NULL DEFAULT 0,
  copiado_en      timestamptz,
  ruta_onedrive   text NOT NULL DEFAULT '',
  borrado_en      timestamptz,
  borrado_por     int REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS biblioteca_tenant ON biblioteca(tenant_id, created_at DESC) WHERE borrado_en IS NULL;

-- Oficina puede ordenar la biblioteca (editar y quitar lo de cualquiera); administración ya tiene '*'
UPDATE roles SET permisos = permisos || ARRAY['biblioteca.gestionar']
  WHERE clave = 'oficina' AND NOT ('biblioteca.gestionar' = ANY(permisos));
