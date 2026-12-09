-- 25/11/2026 · Banco: conexión automática con el banco (Enable Banking, PSD2, solo lectura de movimientos y saldo).
-- Tablas y columnas nuevas; no se borra ni cambia nada de lo que ya hay.
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'extracto';   -- extracto | api
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS ref_banco text NOT NULL DEFAULT '';        -- referencia del banco (la de la conexión)
ALTER TABLE banco_cuentas ADD COLUMN IF NOT EXISTS saldo_api_cent bigint;
ALTER TABLE banco_cuentas ADD COLUMN IF NOT EXISTS saldo_api_en timestamptz;

CREATE TABLE IF NOT EXISTS banco_conexiones (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  proveedor     text NOT NULL DEFAULT 'enablebanking',
  app_id        text NOT NULL DEFAULT '',
  clave         bytea,                                  -- clave privada de la aplicación, cifrada con la clave maestra
  banco         text NOT NULL DEFAULT '',
  session_id    text NOT NULL DEFAULT '',
  valido_hasta  timestamptz,                            -- hasta cuándo vale el permiso del banco (luego hay que volver a autorizar)
  cuentas       jsonb NOT NULL DEFAULT '[]',            -- [{uid, iban, cuenta_id}]
  estado_auth   text NOT NULL DEFAULT '',               -- código de un solo uso mientras se autoriza en el banco
  auth_caduca   timestamptz,
  ultima_sync   timestamptz,
  ultimo_error  text NOT NULL DEFAULT '',
  alta_en       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, proveedor)
);
