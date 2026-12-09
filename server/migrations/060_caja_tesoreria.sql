-- 17/11/2026 · Caja de efectivo del taller, remesas de transferencias a proveedores (SEPA) y unión con el banco.
-- Tablas nuevas y dos columnas nuevas en banco_enlaces; no cambia datos que ya existan.
CREATE TABLE caja_movimientos (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  fecha           timestamptz NOT NULL DEFAULT now(),
  tipo            text NOT NULL CHECK (tipo IN ('entrada','salida','ingreso_banco','retirada_banco')),
  concepto        text NOT NULL DEFAULT '',
  categoria       text NOT NULL DEFAULT '',
  importe_cent    bigint NOT NULL CHECK (importe_cent > 0),   -- siempre positivo; el tipo dice si entra o sale
  cobro_id        int REFERENCES cobros_cliente(id) ON DELETE SET NULL,     -- cobro en efectivo de un recibo
  pago_id         int REFERENCES pagos_proveedor(id) ON DELETE SET NULL,    -- pago en efectivo a un proveedor
  banco_mov_id    bigint REFERENCES banco_movimientos(id) ON DELETE SET NULL, -- ingreso/retirada que se ve en el banco
  ticket          bytea,
  ticket_tipo     text NOT NULL DEFAULT '',
  user_id         int REFERENCES users(id) ON DELETE SET NULL,
  anulado_en      timestamptz,
  anulado_por     int REFERENCES users(id) ON DELETE SET NULL,
  anulado_motivo  text NOT NULL DEFAULT ''
);
CREATE INDEX caja_movimientos_fecha ON caja_movimientos(tenant_id, fecha);
CREATE UNIQUE INDEX caja_movimientos_cobro ON caja_movimientos(cobro_id) WHERE cobro_id IS NOT NULL AND anulado_en IS NULL;
CREATE UNIQUE INDEX caja_movimientos_pago ON caja_movimientos(pago_id) WHERE pago_id IS NOT NULL AND anulado_en IS NULL;

-- Arqueo: lo contado (billetes y monedas) frente a lo que debería haber
CREATE TABLE caja_arqueos (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  fecha           timestamptz NOT NULL DEFAULT now(),
  conteo          jsonb NOT NULL DEFAULT '{}',
  contado_cent    bigint NOT NULL,
  teorico_cent    bigint NOT NULL,
  diferencia_cent bigint NOT NULL,
  nota            text NOT NULL DEFAULT '',
  user_id         int REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX caja_arqueos_fecha ON caja_arqueos(tenant_id, fecha);

-- Remesas de transferencias a proveedores (archivo SEPA para Santander)
CREATE TABLE remesas (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  cuenta_id       int NOT NULL REFERENCES banco_cuentas(id) ON DELETE RESTRICT,
  referencia      text NOT NULL,
  fecha_ejecucion date NOT NULL,
  total_cent      bigint NOT NULL DEFAULT 0,
  n               int NOT NULL DEFAULT 0,
  estado          text NOT NULL DEFAULT 'generada',   -- generada | conciliada | anulada
  banco_mov_id    bigint REFERENCES banco_movimientos(id) ON DELETE SET NULL,
  creada_por      int REFERENCES users(id) ON DELETE SET NULL,
  creada_en       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, referencia)
);
CREATE TABLE remesa_lineas (
  id              serial PRIMARY KEY,
  remesa_id       int NOT NULL REFERENCES remesas(id) ON DELETE CASCADE,
  pago_id         int REFERENCES pagos_proveedor(id) ON DELETE SET NULL,
  proveedor_id    int REFERENCES proveedores(id) ON DELETE SET NULL,
  beneficiario    text NOT NULL,
  iban            text NOT NULL,
  importe_cent    bigint NOT NULL,
  concepto        text NOT NULL DEFAULT ''
);
CREATE INDEX remesa_lineas_remesa ON remesa_lineas(remesa_id);

-- Permisos: oficina lleva la caja (apuntar y arquear); anular y la tesorería, administración
UPDATE roles SET permisos = array_append(permisos, 'caja.ver') WHERE clave = 'oficina' AND NOT ('caja.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'caja.apuntar') WHERE clave = 'oficina' AND NOT ('caja.apuntar' = ANY(permisos));
