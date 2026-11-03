-- Notas de las OT desde la app (las escribe cualquiera que vea el coche) y aviso de «coche terminado» del mecánico
CREATE TABLE ot_notas (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id       text NOT NULL,
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  tipo        text NOT NULL DEFAULT 'nota' CHECK (tipo IN ('nota','terminado')),
  texto       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ot_notas_ot ON ot_notas(tenant_id, ot_id, created_at DESC);
