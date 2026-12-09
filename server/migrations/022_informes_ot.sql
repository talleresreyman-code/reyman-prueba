-- Informe de la reparación para el cliente (redactado por la IA y revisado por oficina)
CREATE TABLE ot_informes (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id        text NOT NULL,
  ot_num       text NOT NULL DEFAULT '',
  matricula    text NOT NULL DEFAULT '',
  vehiculo     text NOT NULL DEFAULT '',
  texto        text NOT NULL,
  con_importes boolean NOT NULL DEFAULT false,
  estilo       text NOT NULL DEFAULT 'normal',
  modelo       text NOT NULL DEFAULT '',
  coste        numeric(10,5) NOT NULL DEFAULT 0,
  editado      boolean NOT NULL DEFAULT false,
  automatico   boolean NOT NULL DEFAULT false,
  estado       text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','enviado')),
  canal        text NOT NULL DEFAULT '',
  creado_por   int REFERENCES users(id) ON DELETE SET NULL,
  enviado_por  int REFERENCES users(id) ON DELETE SET NULL,
  enviado_en   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ot_informes_ot ON ot_informes(tenant_id, ot_id, created_at DESC);
