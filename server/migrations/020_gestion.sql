-- Gestión del taller (App de prueba): clientes, vehículos, OT, presupuestos, albaranes y facturas.
-- Se cargan desde GemiCar (solo lectura, script importar_gemicar_prueba.ps1) y la app puede crear OT y presupuestos propios.
-- gemicar_id = identificador del registro en GemiCar (NULL en lo creado desde la app). origen = 'gemicar' | 'app'.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE g_clientes (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id    int,
  codigo        int,
  nombre        text NOT NULL DEFAULT '',
  nif           text NOT NULL DEFAULT '',
  direccion     text NOT NULL DEFAULT '',
  poblacion     text NOT NULL DEFAULT '',
  cp            text NOT NULL DEFAULT '',
  provincia     text NOT NULL DEFAULT '',
  telefono      text NOT NULL DEFAULT '',
  movil         text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  forma_pago    text NOT NULL DEFAULT '',
  tipo_iva      int NOT NULL DEFAULT 0,          -- 2 = recargo de equivalencia (como en GemiCar)
  bloqueado     boolean NOT NULL DEFAULT false,
  observaciones text NOT NULL DEFAULT '',
  origen        text NOT NULL DEFAULT 'gemicar' CHECK (origen IN ('gemicar','app')),
  alta          timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_clientes_nombre ON g_clientes USING gin (nombre gin_trgm_ops);
CREATE INDEX g_clientes_nif ON g_clientes(tenant_id, nif);
CREATE INDEX g_clientes_tel ON g_clientes(tenant_id, movil);

CREATE TABLE g_vehiculos (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id    int,
  matricula     text NOT NULL DEFAULT '',
  bastidor      text NOT NULL DEFAULT '',
  marca         text NOT NULL DEFAULT '',
  modelo        text NOT NULL DEFAULT '',
  color         text NOT NULL DEFAULT '',
  combustible   text NOT NULL DEFAULT '',
  fecha_itv     date,
  observaciones text NOT NULL DEFAULT '',
  origen        text NOT NULL DEFAULT 'gemicar' CHECK (origen IN ('gemicar','app')),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_vehiculos_mat ON g_vehiculos(tenant_id, matricula);
CREATE INDEX g_vehiculos_bastidor ON g_vehiculos(tenant_id, bastidor);

-- Quién es (o fue) el propietario de cada vehículo
CREATE TABLE g_vehiculo_clientes (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id   int,
  vehiculo_id  bigint NOT NULL REFERENCES g_vehiculos(id) ON DELETE CASCADE,
  cliente_id   bigint NOT NULL REFERENCES g_clientes(id) ON DELETE CASCADE,
  baja         boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_vc_veh ON g_vehiculo_clientes(vehiculo_id);
CREATE INDEX g_vc_cli ON g_vehiculo_clientes(cliente_id);

CREATE TABLE g_ot (
  id                  bigserial PRIMARY KEY,
  tenant_id           int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id          int,
  serie               text NOT NULL DEFAULT '',
  numero              int,
  cliente_id          bigint REFERENCES g_clientes(id) ON DELETE SET NULL,
  vehiculo_id         bigint REFERENCES g_vehiculos(id) ON DELETE SET NULL,
  fecha_entrada       timestamptz,
  fecha_prevista      timestamptz,
  fecha_reparacion    timestamptz,
  km                  int,
  deposito            int,
  averias             text NOT NULL DEFAULT '',
  observaciones       text NOT NULL DEFAULT '',
  abierta             boolean NOT NULL DEFAULT true,
  situacion           text NOT NULL DEFAULT '',     -- clave de tenants.config.taller.situaciones (idSituacionesOt de GemiCar)
  situacion_recambio  text NOT NULL DEFAULT '',
  aseguradora         text NOT NULL DEFAULT '',
  movil               text NOT NULL DEFAULT '',
  origen              text NOT NULL DEFAULT 'gemicar' CHECK (origen IN ('gemicar','app')),
  editado_app         boolean NOT NULL DEFAULT false,  -- situación o datos cambiados en la app: la siguiente carga de GemiCar no los pisa
  creado_por          int REFERENCES users(id) ON DELETE SET NULL,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_ot_veh ON g_ot(vehiculo_id, fecha_entrada DESC);
CREATE INDEX g_ot_cli ON g_ot(cliente_id, fecha_entrada DESC);
CREATE INDEX g_ot_abiertas ON g_ot(tenant_id, situacion) WHERE abierta;
CREATE INDEX g_ot_num ON g_ot(tenant_id, numero);

-- Trabajos de la OT (mano de obra prevista por línea)
CREATE TABLE g_ot_trabajos (
  id                  bigserial PRIMARY KEY,
  tenant_id           int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id          int,
  ot_id               bigint NOT NULL REFERENCES g_ot(id) ON DELETE CASCADE,
  descripcion         text NOT NULL DEFAULT '',
  minutos_previstos   int,
  minutos_facturados  int,
  operario            text NOT NULL DEFAULT '',
  estado              int,
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_ot_trabajos_ot ON g_ot_trabajos(ot_id);

-- Presupuestos (P), albaranes (A) y facturas (F) en una sola tabla, con los datos del cliente copiados como en GemiCar
CREATE TABLE g_documentos (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tipo            char(1) NOT NULL CHECK (tipo IN ('P','A','F')),
  gemicar_id      int,
  serie           text NOT NULL DEFAULT '',
  numero          int,
  fecha           date,
  cliente_id      bigint REFERENCES g_clientes(id) ON DELETE SET NULL,
  ot_id           bigint REFERENCES g_ot(id) ON DELETE SET NULL,
  presupuesto_id  bigint REFERENCES g_documentos(id) ON DELETE SET NULL,   -- albarán que viene de un presupuesto
  estado          int,          -- GemiCar: presupuesto 0 pendiente · 1 servido · 2 parcial; albarán 0 pendiente · 1 facturado
  aceptado        boolean NOT NULL DEFAULT false,
  nombre_cliente  text NOT NULL DEFAULT '',
  nif             text NOT NULL DEFAULT '',
  direccion       text NOT NULL DEFAULT '',
  matricula       text NOT NULL DEFAULT '',
  vehiculo        text NOT NULL DEFAULT '',
  km              int,
  dto_especial    numeric(7,3) NOT NULL DEFAULT 0,
  recargo_eq      boolean NOT NULL DEFAULT false,
  base            numeric(12,2) NOT NULL DEFAULT 0,
  cuota_iva       numeric(12,2) NOT NULL DEFAULT 0,
  cuota_recargo   numeric(12,2) NOT NULL DEFAULT 0,
  total           numeric(12,2) NOT NULL DEFAULT 0,
  desglose        jsonb NOT NULL DEFAULT '[]',       -- [{iva, base, cuota, recargo, cuotaRecargo, total}] por tipo de IVA
  forma_pago      text NOT NULL DEFAULT '',
  observaciones   text NOT NULL DEFAULT '',
  rectificativa   boolean NOT NULL DEFAULT false,
  origen          text NOT NULL DEFAULT 'gemicar' CHECK (origen IN ('gemicar','app')),
  creado_por      int REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo, gemicar_id)
);
CREATE INDEX g_doc_ot ON g_documentos(ot_id);
CREATE INDEX g_doc_cli ON g_documentos(cliente_id, fecha DESC);
CREATE INDEX g_doc_num ON g_documentos(tenant_id, tipo, numero);
CREATE INDEX g_doc_fecha ON g_documentos(tenant_id, tipo, fecha DESC);

CREATE TABLE g_documento_lineas (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tipo            char(1) NOT NULL CHECK (tipo IN ('P','A','F')),
  gemicar_id      int,
  documento_id    bigint NOT NULL REFERENCES g_documentos(id) ON DELETE CASCADE,
  orden           int NOT NULL DEFAULT 0,
  tipo_articulo   text NOT NULL DEFAULT '',
  codigo          text NOT NULL DEFAULT '',
  descripcion     text NOT NULL DEFAULT '',
  unidades        numeric(12,3) NOT NULL DEFAULT 0,
  precio          numeric(12,4) NOT NULL DEFAULT 0,
  dto             numeric(7,3) NOT NULL DEFAULT 0,
  iva             numeric(5,2) NOT NULL DEFAULT 21,
  articulo_id     bigint,
  albaran_gemicar int,          -- línea de factura: albarán de GemiCar del que viene
  UNIQUE (tenant_id, tipo, gemicar_id)
);
CREATE INDEX g_lineas_doc ON g_documento_lineas(documento_id, orden);

CREATE TABLE g_articulos (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id     int,
  codigo         text NOT NULL DEFAULT '',
  descripcion    text NOT NULL DEFAULT '',
  tipo_articulo  text NOT NULL DEFAULT '',
  familia        text NOT NULL DEFAULT '',
  pvp            numeric(12,4) NOT NULL DEFAULT 0,
  pme            numeric(12,4) NOT NULL DEFAULT 0,
  iva            numeric(5,2) NOT NULL DEFAULT 21,
  stock          numeric(12,3) NOT NULL DEFAULT 0,
  control_stock  boolean NOT NULL DEFAULT true,
  ultima_venta   date,
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_art_codigo ON g_articulos(tenant_id, codigo);
CREATE INDEX g_art_desc ON g_articulos USING gin (descripcion gin_trgm_ops);

CREATE TABLE g_citas (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gemicar_id   int,
  fecha        timestamptz,
  cliente_id   bigint REFERENCES g_clientes(id) ON DELETE SET NULL,
  vehiculo_id  bigint REFERENCES g_vehiculos(id) ON DELETE SET NULL,
  ot_id        bigint REFERENCES g_ot(id) ON DELETE SET NULL,
  nombre       text NOT NULL DEFAULT '',
  telefono     text NOT NULL DEFAULT '',
  matricula    text NOT NULL DEFAULT '',
  averia       text NOT NULL DEFAULT '',
  confirmada   boolean NOT NULL DEFAULT false,
  origen       text NOT NULL DEFAULT 'gemicar' CHECK (origen IN ('gemicar','app')),
  UNIQUE (tenant_id, gemicar_id)
);
CREATE INDEX g_citas_fecha ON g_citas(tenant_id, fecha);

-- Catálogos pequeños de GemiCar: tipos de artículo, formas de pago, IVA, situación de recambio, operarios
CREATE TABLE g_catalogos (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tipo       text NOT NULL,
  clave      text NOT NULL,
  datos      jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, tipo, clave)
);

-- Numeración de lo creado desde la app (serie APP), separada de la de GemiCar
CREATE TABLE g_contadores (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  clave      text NOT NULL,
  valor      int NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, clave)
);

-- Registro de cada carga desde GemiCar
CREATE TABLE g_importaciones (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tabla        text NOT NULL,
  filas        int NOT NULL DEFAULT 0,
  ms           int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX g_imp_tenant ON g_importaciones(tenant_id, created_at DESC);

-- Permisos: oficina consulta y crea; los mecánicos no ven datos de clientes aquí
UPDATE roles SET permisos = array_append(permisos, 'gestion.ver') WHERE clave = 'oficina' AND NOT ('gestion.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'gestion.editar') WHERE clave = 'oficina' AND NOT ('gestion.editar' = ANY(permisos));
