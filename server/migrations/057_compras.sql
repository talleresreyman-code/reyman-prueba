-- 17/11/2026 · Compras (fase 1): proveedores, albaranes y facturas de proveedor con sus líneas, y vencimientos/pagos.
-- De momento se llenan desde GemiCar (solo lectura, maestros_app.ps1 → n8n → importador). Tablas nuevas; no toca ninguna existente.
-- Importes: totales en céntimos; precio unitario en euros con 4 decimales (los proveedores dan precios como 0,0500).
CREATE TABLE proveedores (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  codigo          text NOT NULL DEFAULT '',
  nombre          text NOT NULL,
  nif             text NOT NULL DEFAULT '',
  nif_estado      text NOT NULL DEFAULT 'pendiente',
  tipo            text NOT NULL DEFAULT '',
  direccion       text NOT NULL DEFAULT '',
  cp              text NOT NULL DEFAULT '',
  poblacion       text NOT NULL DEFAULT '',
  provincia       text NOT NULL DEFAULT '',
  pais            text NOT NULL DEFAULT '',
  telefono        text NOT NULL DEFAULT '',
  movil           text NOT NULL DEFAULT '',
  email           text NOT NULL DEFAULT '',
  contacto        text NOT NULL DEFAULT '',
  forma_pago      text NOT NULL DEFAULT '',
  dias_pago       int[] NOT NULL DEFAULT '{}',
  iban            text NOT NULL DEFAULT '',
  retencion_pct   numeric(5,2) NOT NULL DEFAULT 0,
  cuenta_contable text NOT NULL DEFAULT '',
  bloqueado       boolean NOT NULL DEFAULT false,
  observaciones   text NOT NULL DEFAULT '',
  canal           text NOT NULL DEFAULT '',          -- cómo se pide: Docnet B2B, portal, teléfono…
  llegada         text NOT NULL DEFAULT '',          -- cómo llegan sus albaranes: lector (automático), correo, papel…
  datos_extra     jsonb NOT NULL DEFAULT '{}',
  alta_en         timestamptz NOT NULL DEFAULT now(),
  modificado_en   timestamptz NOT NULL DEFAULT now(),
  baja_en         timestamptz,
  fusionado_en    int REFERENCES proveedores(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX proveedores_origen ON proveedores(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX proveedores_nombre ON proveedores(tenant_id, nombre);

CREATE TABLE facturas_proveedor (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  proveedor_id    int REFERENCES proveedores(id) ON DELETE RESTRICT,
  numero          text NOT NULL DEFAULT '',          -- número interno (GemiCar)
  ref_proveedor   text NOT NULL DEFAULT '',          -- número de factura del proveedor
  fecha           date,
  estado          text NOT NULL DEFAULT '',
  base_cent       bigint NOT NULL DEFAULT 0,
  iva_cent        bigint NOT NULL DEFAULT 0,
  retencion_cent  bigint NOT NULL DEFAULT 0,
  total_cent      bigint NOT NULL DEFAULT 0,
  contabilizada_en date,
  observaciones   text NOT NULL DEFAULT '',
  modificado_en   timestamptz NOT NULL DEFAULT now(),
  baja_en         timestamptz
);
CREATE UNIQUE INDEX facturas_proveedor_origen ON facturas_proveedor(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX facturas_proveedor_fecha ON facturas_proveedor(tenant_id, fecha);
CREATE INDEX facturas_proveedor_prov ON facturas_proveedor(tenant_id, proveedor_id, fecha);

CREATE TABLE albaranes_proveedor (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  proveedor_id    int REFERENCES proveedores(id) ON DELETE RESTRICT,
  numero          text NOT NULL DEFAULT '',          -- número interno (GemiCar)
  ref_proveedor   text NOT NULL DEFAULT '',          -- número de albarán del proveedor
  fecha           date,
  estado          text NOT NULL DEFAULT 'pendiente', -- pendiente | facturado
  base_cent       bigint NOT NULL DEFAULT 0,
  iva_cent        bigint NOT NULL DEFAULT 0,
  retencion_cent  bigint NOT NULL DEFAULT 0,
  total_cent      bigint NOT NULL DEFAULT 0,
  factura_id      int REFERENCES facturas_proveedor(id) ON DELETE SET NULL,
  observaciones   text NOT NULL DEFAULT '',
  modificado_en   timestamptz NOT NULL DEFAULT now(),
  baja_en         timestamptz
);
CREATE UNIQUE INDEX albaranes_proveedor_origen ON albaranes_proveedor(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX albaranes_proveedor_fecha ON albaranes_proveedor(tenant_id, fecha);
CREATE INDEX albaranes_proveedor_prov ON albaranes_proveedor(tenant_id, proveedor_id, fecha);

CREATE TABLE albaranes_proveedor_lineas (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  albaran_id      int NOT NULL REFERENCES albaranes_proveedor(id) ON DELETE CASCADE,
  referencia      text NOT NULL DEFAULT '',
  descripcion     text NOT NULL DEFAULT '',
  unidades        numeric(12,3) NOT NULL DEFAULT 0,
  precio          numeric(14,4) NOT NULL DEFAULT 0,
  dto_pct         numeric(6,2) NOT NULL DEFAULT 0,
  iva_pct         numeric(5,2) NOT NULL DEFAULT 21,
  importe_cent    bigint NOT NULL DEFAULT 0,         -- unidades × precio × (1 − dto), sin IVA
  comentario      boolean NOT NULL DEFAULT false,    -- línea de texto (sin importe)
  ot_ref          text NOT NULL DEFAULT '',          -- la OT tal como viene (1-A-261460)
  ot_id           int REFERENCES ots(id) ON DELETE SET NULL,
  ot_puesta_por   int REFERENCES users(id) ON DELETE SET NULL, -- si la OT se puso en la app
  ot_puesta_en    timestamptz,
  baja_en         timestamptz
);
CREATE UNIQUE INDEX albaranes_proveedor_lineas_origen ON albaranes_proveedor_lineas(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX albaranes_proveedor_lineas_alb ON albaranes_proveedor_lineas(albaran_id);
CREATE INDEX albaranes_proveedor_lineas_ot ON albaranes_proveedor_lineas(tenant_id, ot_id);
CREATE INDEX albaranes_proveedor_lineas_ref ON albaranes_proveedor_lineas(tenant_id, referencia);

CREATE TABLE facturas_proveedor_lineas (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  factura_id      int NOT NULL REFERENCES facturas_proveedor(id) ON DELETE CASCADE,
  albaran_id      int REFERENCES albaranes_proveedor(id) ON DELETE SET NULL,
  referencia      text NOT NULL DEFAULT '',
  descripcion     text NOT NULL DEFAULT '',
  unidades        numeric(12,3) NOT NULL DEFAULT 0,
  precio          numeric(14,4) NOT NULL DEFAULT 0,
  dto_pct         numeric(6,2) NOT NULL DEFAULT 0,
  iva_pct         numeric(5,2) NOT NULL DEFAULT 21,
  importe_cent    bigint NOT NULL DEFAULT 0,
  ot_ref          text NOT NULL DEFAULT '',
  ot_id           int REFERENCES ots(id) ON DELETE SET NULL,
  baja_en         timestamptz
);
CREATE UNIQUE INDEX facturas_proveedor_lineas_origen ON facturas_proveedor_lineas(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX facturas_proveedor_lineas_fac ON facturas_proveedor_lineas(factura_id);
CREATE INDEX facturas_proveedor_lineas_alb ON facturas_proveedor_lineas(albaran_id);

-- Vencimientos de las facturas de proveedor y si están pagados (GemiCar: Pagos)
CREATE TABLE pagos_proveedor (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  proveedor_id    int REFERENCES proveedores(id) ON DELETE RESTRICT,
  factura_id      int REFERENCES facturas_proveedor(id) ON DELETE SET NULL,
  numero          text NOT NULL DEFAULT '',
  emision         date,
  vencimiento     date,
  importe_cent    bigint NOT NULL DEFAULT 0,
  pagado          boolean NOT NULL DEFAULT false,
  pagado_en       date,
  observaciones   text NOT NULL DEFAULT '',
  baja_en         timestamptz
);
CREATE UNIQUE INDEX pagos_proveedor_origen ON pagos_proveedor(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX pagos_proveedor_venc ON pagos_proveedor(tenant_id, pagado, vencimiento);

-- Permisos nuevos: oficina ve y gestiona compras (poner la OT a un albarán…); el coste y el margen por OT
-- (compras.costes) solo administración, que ya lo tiene todo
UPDATE roles SET permisos = array_append(permisos, 'compras.ver') WHERE clave = 'oficina' AND NOT ('compras.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'compras.gestionar') WHERE clave = 'oficina' AND NOT ('compras.gestionar' = ANY(permisos));
