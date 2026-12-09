-- 22/11/2026 · Catálogo de trabajos (fase 1): familias de mano de obra, trabajos con tiempo y precio, materiales de cada trabajo
-- y ofertas por tipo de cliente. Solo tablas y columnas nuevas; nada de lo que hay cambia.

-- Familias de mano de obra (las que en GemiCar eran MO001, MO002…). Las crea la app la primera vez con las de GemiCar.
CREATE TABLE IF NOT EXISTS trabajo_familias (
  id               serial PRIMARY KEY,
  tenant_id        int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  clave            text NOT NULL,
  nombre           text NOT NULL,
  icono            text NOT NULL DEFAULT '🔧',
  codigo_mo        text NOT NULL DEFAULT '',          -- código de mano de obra al pasar el albarán a GemiCar
  codigos_gemicar  text[] NOT NULL DEFAULT '{}',      -- códigos MO de GemiCar que entran en esta familia (MO003, MO2…)
  palabras         text[] NOT NULL DEFAULT '{}',      -- para clasificar por la descripción (líneas antiguas «MO00»)
  precio_hora_cent bigint,                            -- vacío = el precio general de Ajustes
  dto_pct          numeric(5,2),                      -- vacío = el descuento general
  orden            int NOT NULL DEFAULT 0,
  activo           boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, clave)
);

ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS familia_id int REFERENCES trabajo_familias(id) ON DELETE SET NULL;
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS precio_tipo text NOT NULL DEFAULT 'hora';
ALTER TABLE trabajos_catalogo DROP CONSTRAINT IF EXISTS trabajos_catalogo_precio_tipo_check;
ALTER TABLE trabajos_catalogo ADD CONSTRAINT trabajos_catalogo_precio_tipo_check CHECK (precio_tipo IN ('hora','cerrado'));
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS dto_pct numeric(5,2);
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS especialidad text NOT NULL DEFAULT '';
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS mecanico_id int REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS notas text NOT NULL DEFAULT '';
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS modificado_en timestamptz;
ALTER TABLE trabajos_catalogo ADD COLUMN IF NOT EXISTS modificado_por int REFERENCES users(id) ON DELETE SET NULL;

-- Materiales que lleva cada trabajo (kit): del catálogo de materiales o escritos a mano
CREATE TABLE IF NOT EXISTS trabajo_materiales (
  id           serial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  trabajo_id   int NOT NULL REFERENCES trabajos_catalogo(id) ON DELETE CASCADE,
  material_id  bigint REFERENCES materiales(id) ON DELETE SET NULL,
  referencia   text NOT NULL DEFAULT '',
  descripcion  text NOT NULL DEFAULT '',
  unidades     numeric(10,3) NOT NULL DEFAULT 1,
  orden        int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS trabajo_materiales_trabajo ON trabajo_materiales(tenant_id, trabajo_id);

-- Tipo de cliente para las ofertas (particular, empresa, flota, taller…: la lista se configura en la app)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS segmento text NOT NULL DEFAULT '';

-- Ofertas y descuentos: de un trabajo o de una familia entera, para unos tipos de cliente (vacío = todos), con fechas
CREATE TABLE IF NOT EXISTS trabajo_ofertas (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  nombre        text NOT NULL DEFAULT '',
  trabajo_id    int REFERENCES trabajos_catalogo(id) ON DELETE CASCADE,
  familia_id    int REFERENCES trabajo_familias(id) ON DELETE CASCADE,
  segmentos     text[] NOT NULL DEFAULT '{}',
  precio_cent   bigint,          -- precio cerrado de la oferta (sin IVA)
  dto_pct       numeric(5,2),    -- o descuento sobre la mano de obra
  desde         date,
  hasta         date,
  activo        boolean NOT NULL DEFAULT true,
  creado_por    int REFERENCES users(id) ON DELETE SET NULL,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  CHECK (trabajo_id IS NOT NULL OR familia_id IS NOT NULL),
  CHECK (precio_cent IS NOT NULL OR dto_pct IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS trabajo_ofertas_tenant ON trabajo_ofertas(tenant_id, activo);

-- Permisos: ver y gestionar el catálogo (oficina y administración)
UPDATE roles SET permisos = array_append(permisos, 'catalogo.ver') WHERE clave = 'oficina' AND NOT ('catalogo.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'catalogo.gestionar') WHERE clave = 'oficina' AND NOT ('catalogo.gestionar' = ANY(permisos));
