-- 16/11/2026 · Recepción del coche (paso 1 del flujo, docs/DISENO_FLUJO_COCHE.md, fase 4):
-- km, combustible, llave, estado del coche, objetos, presupuesto previo o renuncia, contacto preferido, coche de sustitución
-- y firma del cliente en la tablet. De aquí sale la hoja de recepción / resguardo de depósito en PDF.
-- Solo se AÑADE una tabla y un permiso. Una recepción no se borra: si se repite, la anterior queda anulada con el motivo.
CREATE TABLE ot_recepciones (
  id                serial PRIMARY KEY,
  tenant_id         int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref            text NOT NULL,                 -- id de la OT en GemiCar (idOT), como el resto de la ficha
  ot_num            text NOT NULL DEFAULT '',
  ot_id             int REFERENCES ots(id) ON DELETE RESTRICT,
  matricula         text NOT NULL DEFAULT '',
  km                int,
  combustible       int CHECK (combustible BETWEEN 0 AND 8),   -- octavos de depósito (0 = reserva, 8 = lleno)
  llave             text NOT NULL DEFAULT '',
  danos             jsonb NOT NULL DEFAULT '[]',   -- zonas con golpes o arañazos ya existentes
  danos_nota        text NOT NULL DEFAULT '',
  objetos           text NOT NULL DEFAULT '',
  trabajos          text NOT NULL DEFAULT '',      -- lo que pide el cliente
  presupuesto       text NOT NULL DEFAULT 'previo' CHECK (presupuesto IN ('previo','renuncia','hasta_importe')),
  importe_max_cent  bigint,
  piezas_cliente    boolean NOT NULL DEFAULT false, -- quiere llevarse las piezas sustituidas
  contacto          text NOT NULL DEFAULT 'whatsapp' CHECK (contacto IN ('whatsapp','llamada','correo')),
  contacto_dato     text NOT NULL DEFAULT '',
  sustitucion       jsonb,                         -- {matricula, km, combustible} si se le deja coche de sustitución
  firmante          text NOT NULL DEFAULT '',
  firma             text,                          -- PNG de la firma (data URL)
  firmado_en        timestamptz,
  fotos             int NOT NULL DEFAULT 0,        -- fotos de la OT en el momento de la recepción
  creado_por        int REFERENCES users(id) ON DELETE SET NULL,
  creado            timestamptz NOT NULL DEFAULT now(),
  anulada_en        timestamptz,
  anulada_por       int REFERENCES users(id) ON DELETE SET NULL,
  motivo_anulacion  text NOT NULL DEFAULT ''
);
CREATE INDEX ot_recepciones_ot ON ot_recepciones(tenant_id, ot_ref, creado DESC);
CREATE UNIQUE INDEX ot_recepciones_vigente ON ot_recepciones(tenant_id, ot_ref) WHERE anulada_en IS NULL;

-- Permiso nuevo para oficina (administración ya lo tiene todo)
UPDATE roles SET permisos = array_append(permisos, 'taller.recepcion') WHERE clave = 'oficina' AND NOT ('taller.recepcion' = ANY(permisos));
