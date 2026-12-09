-- Registros del taller (17/11/2026): garantías, coches de cortesía, residuos y cargas de aire acondicionado.
-- Todo cuelga de tenant_id. Nada se borra: se anula con motivo.

-- Garantías: OT que vuelve antes de 3 meses o 2.000 km de otra OT del mismo coche
CREATE TABLE garantias (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_id         int NOT NULL REFERENCES ots(id) ON DELETE RESTRICT,        -- la OT que vuelve
  ot_origen_id  int NOT NULL REFERENCES ots(id) ON DELETE RESTRICT,        -- la reparación anterior
  dias          int,
  km            int,
  estado        text NOT NULL DEFAULT 'detectada' CHECK (estado IN ('detectada','garantia','no_garantia')),
  motivo        text NOT NULL DEFAULT '',
  coste_cent    bigint NOT NULL DEFAULT 0,
  nota          text NOT NULL DEFAULT '',
  decidido_por  int REFERENCES users(id) ON DELETE SET NULL,
  decidido_en   timestamptz,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, ot_id)
);
CREATE INDEX garantias_estado ON garantias(tenant_id, estado, creado_en DESC);

-- Coches de cortesía
CREATE TABLE cortesia_coches (
  id           serial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  nombre       text NOT NULL DEFAULT '',
  matricula    text NOT NULL,
  vehiculo     text NOT NULL DEFAULT '',
  itv_hasta    date,
  seguro_hasta date,
  km           int NOT NULL DEFAULT 0,
  combustible  int NOT NULL DEFAULT 8 CHECK (combustible BETWEEN 0 AND 8),   -- octavos
  nota         text NOT NULL DEFAULT '',
  activo       boolean NOT NULL DEFAULT true,
  creado_en    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, matricula)
);

CREATE TABLE cortesia_prestamos (
  id               serial PRIMARY KEY,
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  coche_id         int NOT NULL REFERENCES cortesia_coches(id) ON DELETE RESTRICT,
  ot_ref           text NOT NULL DEFAULT '',      -- OT del cliente (número)
  matricula_cliente text NOT NULL DEFAULT '',
  cliente          text NOT NULL DEFAULT '',
  cliente_nif      text NOT NULL DEFAULT '',
  cliente_tel      text NOT NULL DEFAULT '',
  conductor        text NOT NULL DEFAULT '',
  carnet           text NOT NULL DEFAULT '',
  salida_en        timestamptz NOT NULL DEFAULT now(),
  km_salida        int NOT NULL,
  comb_salida      int NOT NULL CHECK (comb_salida BETWEEN 0 AND 8),
  danos_salida     text NOT NULL DEFAULT '',
  firma_salida     text NOT NULL,                 -- PNG en data URL
  prevista         date,
  devuelto_en      timestamptz,
  km_vuelta        int,
  comb_vuelta      int CHECK (comb_vuelta BETWEEN 0 AND 8),
  danos_vuelta     text NOT NULL DEFAULT '',
  firma_vuelta     text NOT NULL DEFAULT '',
  estado           text NOT NULL DEFAULT 'fuera' CHECK (estado IN ('fuera','devuelto','anulado')),
  anulado_motivo   text NOT NULL DEFAULT '',
  creado_por       int REFERENCES users(id) ON DELETE SET NULL,
  cerrado_por      int REFERENCES users(id) ON DELETE SET NULL,
  creado_en        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cortesia_un_prestamo ON cortesia_prestamos(coche_id) WHERE estado = 'fuera';
CREATE INDEX cortesia_prestamos_t ON cortesia_prestamos(tenant_id, salida_en DESC);

CREATE TABLE cortesia_fotos (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  prestamo_id int NOT NULL REFERENCES cortesia_prestamos(id) ON DELETE RESTRICT,
  momento     text NOT NULL CHECK (momento IN ('salida','vuelta')),
  mime        text NOT NULL,
  datos       bytea NOT NULL,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cortesia_fotos_p ON cortesia_fotos(prestamo_id);

-- Residuos: retiradas del gestor autorizado (con su listado) y estimación desde las OT
CREATE TABLE residuos_retiradas (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  fecha       date NOT NULL,
  gestor      text NOT NULL DEFAULT '',
  documento   text NOT NULL DEFAULT '',     -- nº de documento de identificación / albarán
  lineas      jsonb NOT NULL DEFAULT '[]',  -- [{ler, residuo, cantidad, unidad}]
  archivo     bytea,
  archivo_nombre text NOT NULL DEFAULT '',
  archivo_mime   text NOT NULL DEFAULT '',
  nota        text NOT NULL DEFAULT '',
  creado_por  int REFERENCES users(id) ON DELETE SET NULL,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  anulado_en  timestamptz,
  anulado_motivo text NOT NULL DEFAULT ''
);
CREATE INDEX residuos_retiradas_t ON residuos_retiradas(tenant_id, fecha DESC);

-- Gases fluorados: cada carga o recuperación de aire acondicionado
CREATE TABLE gases_cargas (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  fecha         timestamptz NOT NULL DEFAULT now(),
  ot_ref        text NOT NULL DEFAULT '',
  matricula     text NOT NULL DEFAULT '',
  vehiculo      text NOT NULL DEFAULT '',
  gas           text NOT NULL,                -- R134a, R1234yf, R744…
  recuperado_g  int NOT NULL DEFAULT 0,
  cargado_g     int NOT NULL DEFAULT 0,
  fuga          boolean NOT NULL DEFAULT false,
  equipo        text NOT NULL DEFAULT '',
  tecnico_id    int REFERENCES users(id) ON DELETE SET NULL,
  tecnico       text NOT NULL DEFAULT '',
  certificado   text NOT NULL DEFAULT '',
  nota          text NOT NULL DEFAULT '',
  creado_por    int REFERENCES users(id) ON DELETE SET NULL,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  anulado_en    timestamptz,
  anulado_motivo text NOT NULL DEFAULT ''
);
CREATE INDEX gases_cargas_t ON gases_cargas(tenant_id, fecha DESC);

-- Permisos: oficina ve y gestiona todo; el mecánico apunta cargas de aire acondicionado
UPDATE roles SET permisos = array_append(permisos, 'registros.ver') WHERE clave = 'oficina' AND NOT ('registros.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'registros.gestionar') WHERE clave = 'oficina' AND NOT ('registros.gestionar' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'registros.gases') WHERE clave IN ('oficina','mecanico') AND NOT ('registros.gases' = ANY(permisos));
