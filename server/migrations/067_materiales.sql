-- 18/11/2026 · Materiales (fase 1): catálogo de trabajo, tipos generales y tarifas de marcas.
-- Solo tablas y columnas nuevas; no cambia datos que ya existen.
-- · material_tipos: tipos generales (recambio, neumático, aceite y líquidos, consumible, herramienta, servicio externo, gasto general),
--   editables, con los tipos de artículo de GemiCar que entran en cada uno y si controlan stock por defecto.
-- · materiales: catálogo de trabajo (lo que se compra o vende). De GemiCar, creado solo al llegar un albarán, pasado desde
--   tarifas o dado de alta a mano.
-- · materiales_tarifa: el resto de artículos de GemiCar (tarifas de marcas cargadas en 2023), para buscar y presupuestar.
CREATE TABLE material_tipos (
  id             serial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  clave          text NOT NULL,
  nombre         text NOT NULL,
  icono          text NOT NULL DEFAULT '📦',
  controla_stock boolean NOT NULL DEFAULT false,
  codigos        text[] NOT NULL DEFAULT '{}',   -- tipos de artículo de GemiCar (RE, NE, HE…)
  palabras       text[] NOT NULL DEFAULT '{}',   -- palabras de la descripción que lo identifican (ACEITE, ADBLUE…)
  orden          int NOT NULL DEFAULT 0,
  activo         boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, clave)
);

CREATE TABLE materiales (
  id                bigserial PRIMARY KEY,
  tenant_id         int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  codigo            text NOT NULL,
  descripcion       text NOT NULL DEFAULT '',
  tipo_id           int REFERENCES material_tipos(id) ON DELETE SET NULL,
  tipo_manual       boolean NOT NULL DEFAULT false,  -- el tipo lo eligió alguien: GemiCar no lo cambia
  tipo_gemicar      text NOT NULL DEFAULT '',
  familia           text NOT NULL DEFAULT '',
  marca             text NOT NULL DEFAULT '',
  ref_proveedor     text NOT NULL DEFAULT '',
  codigo_barras     text NOT NULL DEFAULT '',
  pvp_cent          bigint NOT NULL DEFAULT 0,
  precio_medio_cent bigint NOT NULL DEFAULT 0,       -- precio medio de compra (GemiCar)
  dto_pct           numeric(6,2) NOT NULL DEFAULT 0,
  iva_pct           numeric(5,2) NOT NULL DEFAULT 21,
  controla_stock    boolean NOT NULL DEFAULT false,
  stock_gemicar     numeric(12,2),                   -- stock que dice GemiCar (almacén del taller), de referencia
  stock_deposito    numeric(12,2),                   -- en depósito del proveedor (no es nuestro)
  stock_min         numeric(12,2),
  ubicacion         text NOT NULL DEFAULT '',
  ult_compra        date,
  ult_compra_cent   bigint,                          -- último precio neto de compra (albaranes)
  ult_proveedor_id  int REFERENCES proveedores(id) ON DELETE SET NULL,
  ult_venta         date,
  activo            boolean NOT NULL DEFAULT true,
  notas             text NOT NULL DEFAULT '',
  creado_por        text NOT NULL DEFAULT 'gemicar' CHECK (creado_por IN ('gemicar','albaran','tarifa','mano')),
  origen            text NOT NULL DEFAULT 'app',
  origen_id         text,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  modificado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, codigo)
);
CREATE UNIQUE INDEX materiales_origen ON materiales(tenant_id, origen, origen_id) WHERE origen_id IS NOT NULL;
CREATE INDEX materiales_tipo ON materiales(tenant_id, tipo_id);
CREATE INDEX materiales_desc ON materiales(tenant_id, lower(descripcion));

CREATE TABLE materiales_tarifa (
  id                bigserial PRIMARY KEY,
  tenant_id         int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen            text NOT NULL DEFAULT 'gemicar',
  origen_id         text NOT NULL,
  codigo            text NOT NULL,
  descripcion       text NOT NULL DEFAULT '',
  marca             text NOT NULL DEFAULT '',
  familia           text NOT NULL DEFAULT '',
  tipo_gemicar      text NOT NULL DEFAULT '',
  ref_proveedor     text NOT NULL DEFAULT '',
  pvp_cent          bigint NOT NULL DEFAULT 0,
  precio_medio_cent bigint NOT NULL DEFAULT 0,
  dto_pct           numeric(6,2) NOT NULL DEFAULT 0,
  iva_pct           numeric(5,2) NOT NULL DEFAULT 21,
  modificado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, origen, origen_id)
);
CREATE INDEX materiales_tarifa_codigo ON materiales_tarifa(tenant_id, codigo);
CREATE INDEX materiales_tarifa_marca ON materiales_tarifa(tenant_id, marca);

-- Líneas de compra y de venta: tipo de artículo de GemiCar, material y tipo general
ALTER TABLE albaranes_proveedor_lineas ADD COLUMN tipo_articulo text NOT NULL DEFAULT '';
ALTER TABLE albaranes_proveedor_lineas ADD COLUMN material_id bigint REFERENCES materiales(id) ON DELETE SET NULL;
ALTER TABLE albaranes_proveedor_lineas ADD COLUMN material_tipo_id int REFERENCES material_tipos(id) ON DELETE SET NULL;
CREATE INDEX albaranes_proveedor_lineas_material ON albaranes_proveedor_lineas(material_id) WHERE material_id IS NOT NULL;
ALTER TABLE ot_lineas ADD COLUMN tipo_articulo text NOT NULL DEFAULT '';
ALTER TABLE ot_lineas ADD COLUMN material_id bigint REFERENCES materiales(id) ON DELETE SET NULL;
CREATE INDEX ot_lineas_material ON ot_lineas(material_id) WHERE material_id IS NOT NULL;

-- Permisos de oficina
UPDATE roles SET permisos = array_append(permisos, 'materiales.ver') WHERE clave = 'oficina' AND NOT ('materiales.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'materiales.gestionar') WHERE clave = 'oficina' AND NOT ('materiales.gestionar' = ANY(permisos));
