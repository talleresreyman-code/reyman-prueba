-- Libro de mantenimiento: historial de GemiCar por vehículo (se conserva aunque la OT se cierre) y libros generados
CREATE TABLE IF NOT EXISTS vehiculo_historial (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  matricula   text NOT NULL,
  marca       text NOT NULL DEFAULT '',
  modelo      text NOT NULL DEFAULT '',
  lineas      jsonb NOT NULL DEFAULT '[]',
  actualizado timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, matricula)
);
CREATE TABLE IF NOT EXISTS libros_mantenimiento (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  matricula   text NOT NULL,
  ot_id       text NOT NULL DEFAULT '',
  datos       jsonb NOT NULL,             -- foto del libro tal como se generó (estado, visitas…)
  creado_por  int REFERENCES users(id) ON DELETE SET NULL,
  enviado     text NOT NULL DEFAULT '',   -- canal y destino si se envió
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS libros_mantenimiento_mat ON libros_mantenimiento(tenant_id, matricula, created_at DESC);
