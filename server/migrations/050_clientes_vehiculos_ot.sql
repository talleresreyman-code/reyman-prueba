-- 15/11/2026 · Clientes, vehículos y OT propios de la app (paso 1 y 2 para no depender de GemiCar).
-- Diseño aprobado por José: docs/DISENO_CLIENTES_VEHICULOS_OT.md
-- Solo se AÑADEN tablas nuevas: nada de lo que ya existe cambia. Mientras Reyman use GemiCar, las rellenará un importador
-- (solo lectura de GemiCar); el Taller demo y los talleres nuevos las usarán directamente.
-- Reglas comunes:
--  · tenant_id con ON DELETE RESTRICT: borrar un taller nunca se lleva sus clientes, coches ni OT.
--  · Nada se borra: se da de baja (baja_en) o se fusiona (fusionado_en apunta a la ficha que queda).
--  · origen/origen_id: de dónde viene (gemicar + su id) para no duplicar al reimportar.
--  · La seguridad por filas (RLS) se activará cuando la capa de base de datos fije el taller de cada petición.

-- Marcas: lista cerrada con sus variantes (MERCEDES, MERCEDES BENZ → MERCEDES-BENZ)
CREATE TABLE marcas (
  id         serial PRIMARY KEY,
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  nombre     text NOT NULL,
  variantes  text[] NOT NULL DEFAULT '{}',
  activa     boolean NOT NULL DEFAULT true,
  creado     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, nombre)
);

CREATE TABLE clientes (
  id                serial PRIMARY KEY,
  tenant_id         int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  codigo            text NOT NULL,
  tipo              text NOT NULL DEFAULT 'particular' CHECK (tipo IN ('particular','empresa','sin_identificar')),
  nombre            text NOT NULL,
  nombre_comercial  text NOT NULL DEFAULT '',
  nif               text NOT NULL DEFAULT '',
  nif_tipo          text NOT NULL DEFAULT 'sin' CHECK (nif_tipo IN ('dni','nie','cif','pasaporte','otro','sin')),
  nif_estado        text NOT NULL DEFAULT 'pendiente' CHECK (nif_estado IN ('ok','aeat','pendiente','revisar')),
  nif_verificado_en timestamptz,
  direccion         text NOT NULL DEFAULT '',
  cp                text NOT NULL DEFAULT '',
  poblacion         text NOT NULL DEFAULT '',
  provincia         text NOT NULL DEFAULT '',
  pais              text NOT NULL DEFAULT 'ES',
  movil             text NOT NULL DEFAULT '',
  telefono          text NOT NULL DEFAULT '',
  email             text NOT NULL DEFAULT '',
  forma_pago        text NOT NULL DEFAULT '',
  iban              text NOT NULL DEFAULT '',
  factura_agrupada  boolean NOT NULL DEFAULT false,
  bloqueado         boolean NOT NULL DEFAULT false,
  motivo_bloqueo    text NOT NULL DEFAULT '',
  consentimientos   jsonb NOT NULL DEFAULT '{}',
  observaciones     text NOT NULL DEFAULT '',
  origen            text NOT NULL DEFAULT 'app',
  origen_id         text,
  fusionado_en      int REFERENCES clientes(id) ON DELETE RESTRICT,
  alta_en           timestamptz NOT NULL DEFAULT now(),
  modificado_en     timestamptz NOT NULL DEFAULT now(),
  baja_en           timestamptz,
  UNIQUE (tenant_id, codigo)
);
CREATE UNIQUE INDEX clientes_origen ON clientes(tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL;
CREATE INDEX clientes_nif ON clientes(tenant_id, nif) WHERE nif <> '';
CREATE INDEX clientes_movil ON clientes(tenant_id, movil) WHERE movil <> '';
CREATE INDEX clientes_nombre ON clientes(tenant_id, nombre);

CREATE TABLE cliente_contactos (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  cliente_id  int NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
  nombre      text NOT NULL DEFAULT '',
  cargo       text NOT NULL DEFAULT '',
  movil       text NOT NULL DEFAULT '',
  telefono    text NOT NULL DEFAULT '',
  email       text NOT NULL DEFAULT '',
  notas       text NOT NULL DEFAULT '',
  origen      text NOT NULL DEFAULT 'app',
  origen_id   text,
  baja_en     timestamptz
);
CREATE INDEX cliente_contactos_cliente ON cliente_contactos(tenant_id, cliente_id);

CREATE TABLE vehiculos (
  id                  serial PRIMARY KEY,
  tenant_id           int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  matricula           text NOT NULL,           -- normalizada: sin espacios ni guiones, en mayúsculas
  matricula_tipo      text NOT NULL DEFAULT 'actual' CHECK (matricula_tipo IN ('actual','antigua','extranjera','especial')),
  bastidor            text NOT NULL DEFAULT '',
  marca_id            int REFERENCES marcas(id) ON DELETE RESTRICT,
  modelo              text NOT NULL DEFAULT '',
  version             text NOT NULL DEFAULT '',
  motor_codigo        text NOT NULL DEFAULT '',
  combustible         text NOT NULL DEFAULT '',
  fecha_matriculacion date,
  km_ultimo           int,
  km_fecha            date,
  ultima_itv          date,
  proxima_itv         date,
  plan_mantenimiento  jsonb NOT NULL DEFAULT '{}',
  datos_extra         jsonb NOT NULL DEFAULT '{}',   -- código de llave, radio, color, neumáticos…
  origen              text NOT NULL DEFAULT 'app',
  origen_id           text,
  fusionado_en        int REFERENCES vehiculos(id) ON DELETE RESTRICT,
  alta_en             timestamptz NOT NULL DEFAULT now(),
  modificado_en       timestamptz NOT NULL DEFAULT now(),
  baja_en             timestamptz
);
-- Una matrícula solo puede estar en un coche activo de cada taller
CREATE UNIQUE INDEX vehiculos_matricula ON vehiculos(tenant_id, matricula) WHERE baja_en IS NULL AND fusionado_en IS NULL;
CREATE UNIQUE INDEX vehiculos_origen ON vehiculos(tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL;
CREATE INDEX vehiculos_bastidor ON vehiculos(tenant_id, bastidor) WHERE bastidor <> '';

-- Coche ↔ cliente, con papel y fechas (cambios de dueño, empresa y conductor…)
CREATE TABLE vehiculo_clientes (
  id           serial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  vehiculo_id  int NOT NULL REFERENCES vehiculos(id) ON DELETE RESTRICT,
  cliente_id   int NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
  papel        text NOT NULL DEFAULT 'titular' CHECK (papel IN ('titular','conductor','pagador')),
  desde        date,
  hasta        date,
  origen       text NOT NULL DEFAULT 'app',
  origen_id    text
);
CREATE INDEX vehiculo_clientes_vehiculo ON vehiculo_clientes(tenant_id, vehiculo_id);
CREATE INDEX vehiculo_clientes_cliente ON vehiculo_clientes(tenant_id, cliente_id);
CREATE UNIQUE INDEX vehiculo_clientes_activa ON vehiculo_clientes(tenant_id, vehiculo_id, cliente_id, papel) WHERE hasta IS NULL;

-- Catálogo de trabajos (031/032 inspección, 113 discos y pastillas…). Horas en minutos.
CREATE TABLE trabajos_catalogo (
  id               serial PRIMARY KEY,
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  codigo           text NOT NULL,
  descripcion      text NOT NULL,
  minutos          int NOT NULL DEFAULT 0,
  precio_cent      bigint,
  activo           boolean NOT NULL DEFAULT true,
  origen           text NOT NULL DEFAULT 'app',
  origen_id        text,
  UNIQUE (tenant_id, codigo)
);

CREATE TABLE ots (
  id                     serial PRIMARY KEY,
  tenant_id              int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  serie                  text NOT NULL DEFAULT 'A',
  numero                 int NOT NULL,
  cliente_id             int REFERENCES clientes(id) ON DELETE RESTRICT,
  vehiculo_id            int REFERENCES vehiculos(id) ON DELETE RESTRICT,
  km                     int,
  entrada                timestamptz,
  prevista               timestamptz,
  reparacion             timestamptz,
  salida                 timestamptz,
  averia                 text NOT NULL DEFAULT '',
  observaciones          text NOT NULL DEFAULT '',
  observaciones_internas text NOT NULL DEFAULT '',
  situacion              text NOT NULL DEFAULT '',   -- mismos códigos que GemiCar
  prioridad              int NOT NULL DEFAULT 0,
  llave                  text NOT NULL DEFAULT '',
  deposito               text NOT NULL DEFAULT '',
  coche_sustitucion      text NOT NULL DEFAULT '',
  estado                 text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','cerrada','anulada')),
  origen                 text NOT NULL DEFAULT 'app',
  origen_id              text,
  alta_en                timestamptz NOT NULL DEFAULT now(),
  modificado_en          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, serie, numero)
);
CREATE UNIQUE INDEX ots_origen ON ots(tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL;
CREATE INDEX ots_abiertas ON ots(tenant_id, estado, situacion) WHERE estado = 'abierta';
CREATE INDEX ots_vehiculo ON ots(tenant_id, vehiculo_id, entrada DESC);
CREATE INDEX ots_cliente ON ots(tenant_id, cliente_id, entrada DESC);

CREATE TABLE ot_trabajos (
  id             serial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_id          int NOT NULL REFERENCES ots(id) ON DELETE RESTRICT,
  trabajo_id     int REFERENCES trabajos_catalogo(id) ON DELETE RESTRICT,
  codigo         text NOT NULL DEFAULT '',
  descripcion    text NOT NULL DEFAULT '',
  minutos        int NOT NULL DEFAULT 0,
  mecanico_id    int REFERENCES users(id) ON DELETE SET NULL,
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','hecho','anulado')),
  orden          int NOT NULL DEFAULT 0,
  origen         text NOT NULL DEFAULT 'app',
  origen_id      text
);
CREATE INDEX ot_trabajos_ot ON ot_trabajos(tenant_id, ot_id);
CREATE UNIQUE INDEX ot_trabajos_origen ON ot_trabajos(tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL;

-- Material y mano de obra de la OT (base del presupuesto y del albarán). Importes en céntimos.
CREATE TABLE ot_lineas (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_id         int NOT NULL REFERENCES ots(id) ON DELETE RESTRICT,
  ot_trabajo_id int REFERENCES ot_trabajos(id) ON DELETE RESTRICT,
  tipo          text NOT NULL CHECK (tipo IN ('material','mano_obra','libre')),
  referencia    text NOT NULL DEFAULT '',
  descripcion   text NOT NULL DEFAULT '',
  unidades      numeric(12,3) NOT NULL DEFAULT 1,
  precio_cent   bigint NOT NULL DEFAULT 0,
  dto_pct       numeric(5,2) NOT NULL DEFAULT 0,
  iva_pct       numeric(5,2) NOT NULL DEFAULT 21,
  proveedor     text NOT NULL DEFAULT '',
  orden         int NOT NULL DEFAULT 0,
  origen        text NOT NULL DEFAULT 'app',
  origen_id     text,
  alta_en       timestamptz NOT NULL DEFAULT now(),
  baja_en       timestamptz
);
CREATE INDEX ot_lineas_ot ON ot_lineas(tenant_id, ot_id);
CREATE UNIQUE INDEX ot_lineas_origen ON ot_lineas(tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL;
