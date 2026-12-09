-- Archivo legal de los documentos al cliente (20/11/2026). Base: app-reyman/DOCUMENTOS_DIGITALES_CONSERVACION_SEGURIDAD.md.
-- · documentos: cada OR, presupuesto, hoja de entrega o albarán emitido, en PDF (PDF/A si hay Ghostscript) con su huella SHA-256.
--   Lo emitido NO se cambia: una corrección es una versión nueva (sustituye_a). Solo se pueden rellenar la copia en OneDrive,
--   el bloqueo y el borrado al terminar el plazo de conservación (trigger). Nunca se borra la fila.
-- · documentos_registro: todo lo que pasa con cada documento (emitido, firmado, visto, descargado, impreso, enviado, aceptado,
--   copiado, verificado, bloqueado, borrado). Solo añadir y encadenado con SHA-256 por taller, como la jornada.
-- · ot_recepciones.consentimiento_digital: casilla de la OR para recibir presupuesto y factura en formato electrónico.
CREATE TABLE IF NOT EXISTS documentos (
  id               serial PRIMARY KEY,
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tipo             text NOT NULL CHECK (tipo IN ('or', 'pre', 'ampl', 'entrega', 'alb', 'fact')),
  numero           text NOT NULL DEFAULT '',
  version          int NOT NULL DEFAULT 1,
  sustituye_a      int REFERENCES documentos(id) ON DELETE RESTRICT,
  origen           text NOT NULL DEFAULT '',            -- de qué sale: 'recepcion:12', 'presupuesto:45', 'entrega:9', 'albaran:3'
  datos_hash       text NOT NULL DEFAULT '',            -- huella de los datos: el mismo contenido no se emite dos veces
  ot_ref           text NOT NULL DEFAULT '',
  ot_num           text NOT NULL DEFAULT '',
  cliente_id       int REFERENCES clientes(id) ON DELETE SET NULL,
  cliente_nombre   text NOT NULL DEFAULT '',
  matricula        text NOT NULL DEFAULT '',
  archivo          text NOT NULL,                       -- ruta bajo MEDIOS_DIR/documentos
  sha256           text NOT NULL,
  bytes            int NOT NULL,
  pdfa             boolean NOT NULL DEFAULT false,
  firmado          boolean NOT NULL DEFAULT false,
  evidencia        jsonb NOT NULL DEFAULT '{}',         -- firma: fecha y hora, dispositivo, IP, huella del trazo
  creado_por       int REFERENCES users(id) ON DELETE SET NULL,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  conservar_hasta  date NOT NULL,
  onedrive_en      timestamptz,
  onedrive_ruta    text,
  bloqueado_en     timestamptz,
  borrado_en       timestamptz
);
CREATE INDEX IF NOT EXISTS documentos_ot ON documentos(tenant_id, ot_ref, creado_en DESC);
CREATE INDEX IF NOT EXISTS documentos_origen ON documentos(tenant_id, origen, version DESC);
CREATE INDEX IF NOT EXISTS documentos_mat ON documentos(tenant_id, matricula);
CREATE INDEX IF NOT EXISTS documentos_onedrive ON documentos(tenant_id) WHERE onedrive_en IS NULL AND borrado_en IS NULL;

CREATE OR REPLACE FUNCTION documentos_inmutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Un documento emitido no se puede borrar (se bloquea y se borra su archivo al acabar el plazo)';
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.tipo <> OLD.tipo OR NEW.numero <> OLD.numero OR NEW.version <> OLD.version
     OR NEW.sustituye_a IS DISTINCT FROM OLD.sustituye_a OR NEW.origen <> OLD.origen OR NEW.datos_hash <> OLD.datos_hash
     OR NEW.ot_ref <> OLD.ot_ref OR NEW.ot_num <> OLD.ot_num OR NEW.cliente_nombre <> OLD.cliente_nombre OR NEW.matricula <> OLD.matricula
     OR NEW.archivo <> OLD.archivo OR NEW.sha256 <> OLD.sha256 OR NEW.bytes <> OLD.bytes OR NEW.pdfa <> OLD.pdfa
     OR NEW.firmado <> OLD.firmado OR NEW.evidencia <> OLD.evidencia OR NEW.creado_por IS DISTINCT FROM OLD.creado_por
     OR NEW.creado_en <> OLD.creado_en OR NEW.conservar_hasta <> OLD.conservar_hasta
     OR (OLD.bloqueado_en IS NOT NULL AND NEW.bloqueado_en IS DISTINCT FROM OLD.bloqueado_en)
     OR (OLD.borrado_en IS NOT NULL AND NEW.borrado_en IS DISTINCT FROM OLD.borrado_en)
     OR (NEW.bloqueado_en IS NOT NULL AND OLD.bloqueado_en IS NULL AND NEW.conservar_hasta > current_date)
     OR (NEW.borrado_en IS NOT NULL AND OLD.borrado_en IS NULL AND NEW.conservar_hasta > current_date) THEN
    RAISE EXCEPTION 'Un documento emitido no se puede modificar';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS documentos_inmutable ON documentos;
CREATE TRIGGER documentos_inmutable BEFORE UPDATE OR DELETE ON documentos FOR EACH ROW EXECUTE FUNCTION documentos_inmutable();

CREATE TABLE IF NOT EXISTS documentos_registro (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  documento_id  int REFERENCES documentos(id) ON DELETE RESTRICT,
  evento        text NOT NULL,
  canal         text NOT NULL DEFAULT '',
  destinatario  text NOT NULL DEFAULT '',
  user_id       int REFERENCES users(id) ON DELETE SET NULL,
  quien         text NOT NULL DEFAULT '',
  ip            text NOT NULL DEFAULT '',
  dispositivo   text NOT NULL DEFAULT '',
  datos         jsonb NOT NULL DEFAULT '{}',
  ts            timestamptz NOT NULL DEFAULT now(),
  hash_prev     text NOT NULL,
  hash          text NOT NULL
);
CREATE INDEX IF NOT EXISTS documentos_registro_doc ON documentos_registro(tenant_id, documento_id, id);

CREATE OR REPLACE FUNCTION documentos_registro_solo_anadir() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El registro de documentos no se puede modificar ni borrar';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS documentos_registro_inmutable ON documentos_registro;
CREATE TRIGGER documentos_registro_inmutable BEFORE UPDATE OR DELETE ON documentos_registro FOR EACH ROW EXECUTE FUNCTION documentos_registro_solo_anadir();

-- Casilla de la OR: «Acepto recibir presupuesto y factura en formato electrónico en este correo o teléfono»
ALTER TABLE ot_recepciones ADD COLUMN IF NOT EXISTS consentimiento_digital jsonb;

-- Permisos: ver el archivo (oficina) y ver lo bloqueado (solo administración, que lo tiene todo)
UPDATE roles SET permisos = array_append(permisos, 'archivo.ver') WHERE clave = 'oficina' AND NOT ('archivo.ver' = ANY(permisos));
