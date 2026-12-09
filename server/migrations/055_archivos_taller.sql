-- 16/11/2026 · Imágenes de cada taller que se cambian desde Ajustes → Empresa y documentos (logo, sello y firma del taller…).
-- Tabla nueva; no toca ninguna tabla existente. Si un taller no tiene imagen aquí, se usa la de server/assets/talleres/<slug>/.
CREATE TABLE tenant_archivos (
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  clave            text NOT NULL,                    -- 'logo', 'sello'…
  tipo             text NOT NULL,                    -- 'image/png' o 'image/jpeg'
  datos            bytea NOT NULL,
  actualizado      timestamptz NOT NULL DEFAULT now(),
  actualizado_por  int REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (tenant_id, clave)
);
