-- Economía del taller (solo dirección): coste de personal por persona. Los datos de ventas, facturas, cobros, pagos,
-- compras y presupuestos llegan de GemiCar como datasets (economia_*.csv, desde OFICINA2 por n8n).
CREATE TABLE economia_personal (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nombre      text NOT NULL,
  tipo        text NOT NULL DEFAULT 'mecanico' CHECK (tipo IN ('mecanico','oficina','otro')),
  coste_mes   numeric(12,2) NOT NULL DEFAULT 0,   -- coste total empresa al mes (nómina + SS empresa, o cuota de autónomo)
  user_id     int REFERENCES users(id) ON DELETE SET NULL,  -- para cruzar con sus fichajes
  desde       text NOT NULL DEFAULT '2000-01',    -- YYYY-MM desde el que cuenta
  hasta       text,                               -- YYYY-MM hasta el que cuenta (NULL = sigue)
  nota        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX economia_personal_t ON economia_personal(tenant_id);
