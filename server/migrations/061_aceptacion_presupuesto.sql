-- 17/11/2026 · El cliente acepta el presupuesto desde el enlace que va con el informe por IA (línea a línea o entero).
-- Tabla nueva; no toca nada de lo que ya hay.
CREATE TABLE presupuesto_aceptaciones (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  token          text NOT NULL UNIQUE,
  informe_id     bigint REFERENCES ot_informes(id) ON DELETE SET NULL,
  ot_id          text NOT NULL,              -- idOT de GemiCar
  ot_num         text NOT NULL DEFAULT '',
  matricula      text NOT NULL DEFAULT '',
  vehiculo       text NOT NULL DEFAULT '',
  cliente        text NOT NULL DEFAULT '',
  presupuesto    text NOT NULL DEFAULT '',   -- nº de presupuesto de GemiCar
  lineas         jsonb NOT NULL DEFAULT '[]',-- foto del presupuesto al enviarlo: [{i, t, u, importe, mo}]
  base_cent      bigint NOT NULL DEFAULT 0,
  total_cent     bigint NOT NULL DEFAULT 0,
  estado         text NOT NULL DEFAULT 'pendiente', -- pendiente | aceptado | parcial | rechazado | sustituido
  respuesta      jsonb NOT NULL DEFAULT '{}',-- {i: true|false}
  nombre         text NOT NULL DEFAULT '',   -- quien acepta (lo escribe el cliente)
  comentario     text NOT NULL DEFAULT '',
  respondido_en  timestamptz,
  ip             text NOT NULL DEFAULT '',
  navegador      text NOT NULL DEFAULT '',
  visto_en       timestamptz,
  caduca         date NOT NULL,              -- 12 días hábiles (RD 1457/1986)
  creado_por     int REFERENCES users(id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX presupuesto_aceptaciones_ot ON presupuesto_aceptaciones(tenant_id, ot_id);
