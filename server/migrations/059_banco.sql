-- 17/11/2026 · Banco: conciliación bancaria (extractos de Santander) con los pagos a proveedores y los cobros de clientes.
-- Tablas nuevas; a pagos_proveedor no se le cambia nada. Solo administración (permisos banco.*).
CREATE TABLE banco_cuentas (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  iban        text NOT NULL,
  nombre      text NOT NULL DEFAULT '',
  alta_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, iban)
);

CREATE TABLE banco_movimientos (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  cuenta_id      int NOT NULL REFERENCES banco_cuentas(id) ON DELETE RESTRICT,
  fecha          date NOT NULL,
  fecha_valor    date,
  concepto       text NOT NULL DEFAULT '',
  importe_cent   bigint NOT NULL,
  saldo_cent     bigint,
  codigo         text NOT NULL DEFAULT '',          -- código de operación del banco (071 transferencia recibida, 174 recibo…)
  documento      text NOT NULL DEFAULT '',
  ref1           text NOT NULL DEFAULT '',
  ref2           text NOT NULL DEFAULT '',
  huella         text NOT NULL,                     -- fecha|importe|saldo|concepto: el mismo extracto subido dos veces no duplica
  tipo           text NOT NULL DEFAULT 'otro',      -- recibo, transferencia_emitida, transferencia_recibida, tarjeta, datafono, efectivo, impuesto…
  contraparte    text NOT NULL DEFAULT '',
  estado         text NOT NULL DEFAULT 'pendiente', -- pendiente | sugerido | conciliado | categorizado | ignorado
  categoria      text NOT NULL DEFAULT '',
  proveedor_id   int REFERENCES proveedores(id) ON DELETE SET NULL,
  sugerencia     jsonb NOT NULL DEFAULT '{}',
  automatico     boolean NOT NULL DEFAULT false,
  nota           text NOT NULL DEFAULT '',
  hecho_por      int REFERENCES users(id) ON DELETE SET NULL,
  hecho_en       timestamptz,
  alta_en        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, cuenta_id, huella)
);
CREATE INDEX banco_movimientos_fecha ON banco_movimientos(tenant_id, fecha);
CREATE INDEX banco_movimientos_estado ON banco_movimientos(tenant_id, estado);

-- Recibos de clientes de GemiCar (cobros): todos los de 2025 en adelante y los pendientes de antes
CREATE TABLE cobros_cliente (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  origen          text NOT NULL DEFAULT 'app',
  origen_id       text NOT NULL DEFAULT '',
  numero          text NOT NULL DEFAULT '',
  serie           text NOT NULL DEFAULT '',
  factura         text NOT NULL DEFAULT '',
  ot_ref          text NOT NULL DEFAULT '',          -- idOT de GemiCar
  cliente_codigo  text NOT NULL DEFAULT '',
  cliente         text NOT NULL DEFAULT '',
  emision         date,
  vencimiento     date,
  importe_cent    bigint NOT NULL DEFAULT 0,
  forma_pago      text NOT NULL DEFAULT '',
  pagado          boolean NOT NULL DEFAULT false,    -- según GemiCar
  remesado        boolean NOT NULL DEFAULT false,
  baja_en         timestamptz
);
CREATE UNIQUE INDEX cobros_cliente_origen ON cobros_cliente(tenant_id, origen, origen_id) WHERE origen_id <> '';
CREATE INDEX cobros_cliente_venc ON cobros_cliente(tenant_id, pagado, vencimiento);

-- Qué paga o cobra cada movimiento (uno o varios recibos por movimiento; cada recibo, en un solo movimiento)
CREATE TABLE banco_enlaces (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  movimiento_id  bigint NOT NULL REFERENCES banco_movimientos(id) ON DELETE CASCADE,
  pago_id        int REFERENCES pagos_proveedor(id) ON DELETE CASCADE,
  cobro_id       int REFERENCES cobros_cliente(id) ON DELETE CASCADE,
  importe_cent   bigint NOT NULL DEFAULT 0,
  alta_en        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX banco_enlaces_pago ON banco_enlaces(pago_id) WHERE pago_id IS NOT NULL;
CREATE UNIQUE INDEX banco_enlaces_cobro ON banco_enlaces(cobro_id) WHERE cobro_id IS NOT NULL;
CREATE INDEX banco_enlaces_mov ON banco_enlaces(movimiento_id);

-- Lo aprendido: «este nombre del banco es este proveedor» o «esto es siempre esta categoría»
CREATE TABLE banco_alias (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  texto         text NOT NULL,                 -- contraparte normalizada
  proveedor_id  int REFERENCES proveedores(id) ON DELETE CASCADE,
  categoria     text NOT NULL DEFAULT '',
  alta_en       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, texto)
);
