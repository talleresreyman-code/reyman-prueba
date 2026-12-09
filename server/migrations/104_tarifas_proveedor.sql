-- 27/11/2026 · Tarifas de fabricantes de recambio (fase 1): CSV de Docnet (Grupo Miguel) por fabricante, con vista previa,
-- historial de precios y reglas para el PVP al cliente. Solo tablas nuevas; no cambia nada de lo que ya existe.
-- · tarifa_proveedores: de dónde vienen las tarifas y cómo se leen sus archivos (perfil de importación).
-- · tarifas: cada carga (uno o varios archivos de un mismo fabricante). borrador → activa → sustituida.
-- · tarifa_lineas: una fila por referencia y proveedor (se actualiza en cada carga; lo que desaparece se da de baja, no se borra).
-- · tarifa_cambios: cada cambio de neto o PVP de una referencia.
-- · reglas_precio: cómo se calcula el PVP al cliente (la regla más concreta manda).
-- Precios en euros con 4 decimales, como las líneas de compra (057_compras).
CREATE TABLE tarifa_proveedores (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  clave         text NOT NULL,
  nombre        text NOT NULL,
  proveedor_id  int REFERENCES proveedores(id) ON DELETE SET NULL,
  perfil        jsonb NOT NULL DEFAULT '{}',
  cero_es_neto  boolean NOT NULL DEFAULT true,     -- una línea sin descuento trae el precio neto (no PVP de cliente)
  activo        boolean NOT NULL DEFAULT true,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, clave)
);

CREATE TABLE tarifas (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tprov_id      int NOT NULL REFERENCES tarifa_proveedores(id) ON DELETE RESTRICT,
  fabricante    text NOT NULL,                     -- prefijo de 5 letras (YUASA, KUMHO…)
  fecha         date NOT NULL,                     -- fecha de la tarifa
  archivos      text[] NOT NULL DEFAULT '{}',
  lineas        int NOT NULL DEFAULT 0,
  estado        text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','activa','sustituida','descartada')),
  resumen       jsonb NOT NULL DEFAULT '{}',       -- nuevas, suben, bajan, bajas, errores…
  datos         jsonb,                             -- líneas leídas mientras es borrador (se vacía al aplicar)
  cargada_por   int REFERENCES users(id) ON DELETE SET NULL,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  aplicada_en   timestamptz
);
CREATE INDEX tarifas_fab ON tarifas(tenant_id, tprov_id, fabricante, estado);

CREATE TABLE tarifa_lineas (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tprov_id        int NOT NULL REFERENCES tarifa_proveedores(id) ON DELETE RESTRICT,
  tarifa_id       bigint REFERENCES tarifas(id) ON DELETE SET NULL,   -- última carga que la trajo
  fabricante      text NOT NULL,
  referencia      text NOT NULL,                   -- tal cual, con prefijo (YUASAYBX3019)
  ref_fabricante  text NOT NULL DEFAULT '',        -- sin prefijo (YBX3019)
  ref_busqueda    text NOT NULL DEFAULT '',        -- sin espacios, guiones ni puntos
  descripcion     text NOT NULL DEFAULT '',
  familia         text NOT NULL DEFAULT '',
  familia_nombre  text NOT NULL DEFAULT '',
  pvp             numeric(12,4) NOT NULL DEFAULT 0,
  dto1            numeric(6,2) NOT NULL DEFAULT 0,
  dto2            numeric(6,2) NOT NULL DEFAULT 0,
  dto3            numeric(6,2) NOT NULL DEFAULT 0,
  dto_total       numeric(6,2) NOT NULL DEFAULT 0,
  neto            numeric(12,4) NOT NULL DEFAULT 0,
  es_neto         boolean NOT NULL DEFAULT false,  -- sin descuento: el PVP de la tarifa no vale para el cliente
  datos           jsonb NOT NULL DEFAULT '{}',     -- neumático {medida, ancho, perfil, llanta, carga, vel, modelo}; batería {v, ah}
  activa          boolean NOT NULL DEFAULT true,
  alta            date NOT NULL DEFAULT CURRENT_DATE,
  baja            date,
  actualizado_en  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tprov_id, referencia)
);
CREATE INDEX tarifa_lineas_fab ON tarifa_lineas(tenant_id, fabricante, activa);
CREATE INDEX tarifa_lineas_busq ON tarifa_lineas(tenant_id, ref_busqueda);
CREATE INDEX tarifa_lineas_ref ON tarifa_lineas(tenant_id, ref_fabricante);
CREATE INDEX tarifa_lineas_medida ON tarifa_lineas(tenant_id, (datos->>'medida')) WHERE datos ? 'medida';

CREATE TABLE tarifa_cambios (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  linea_id     bigint NOT NULL REFERENCES tarifa_lineas(id) ON DELETE CASCADE,
  tarifa_id    bigint REFERENCES tarifas(id) ON DELETE SET NULL,
  fecha        date NOT NULL,
  neto_antes   numeric(12,4),
  neto_ahora   numeric(12,4),
  pvp_antes    numeric(12,4),
  pvp_ahora    numeric(12,4),
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tarifa_cambios_linea ON tarifa_cambios(tenant_id, linea_id, fecha);

CREATE TABLE reglas_precio (
  id           serial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tprov_id     int REFERENCES tarifa_proveedores(id) ON DELETE CASCADE,   -- vacío = cualquier proveedor
  fabricante   text NOT NULL DEFAULT '',                                  -- vacío = cualquier fabricante
  familia      text NOT NULL DEFAULT '',                                  -- vacío = cualquier familia
  solo_netos   boolean NOT NULL DEFAULT false,                            -- solo para las líneas a neto (sin descuento)
  tipo         text NOT NULL CHECK (tipo IN ('pvp_tarifa','margen_sobre_neto','neto_mas_fijo','pvp_desde_dto')),
  valor        numeric(10,4) NOT NULL DEFAULT 0,                          -- % de margen, € fijos o % de descuento
  redondeo     text NOT NULL DEFAULT '' CHECK (redondeo IN ('','090','euro')),
  nota         text NOT NULL DEFAULT '',
  activa       boolean NOT NULL DEFAULT true,
  creado_en    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reglas_precio_t ON reglas_precio(tenant_id, activa);
