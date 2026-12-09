-- 13/11/2026 · Supervisión de mantenimientos: historial de revisiones de todos los vehículos (últimos 4 años),
-- de OFICINA2 historial_app.ps1 -Mantenimiento (historial_mant.csv, cada noche). Una fila por matrícula; se sustituye entero cada noche.
CREATE TABLE IF NOT EXISTS vehiculo_revisiones (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  matricula   text NOT NULL,
  marca       text NOT NULL DEFAULT '',
  modelo      text NOT NULL DEFAULT '',
  lineas      jsonb NOT NULL DEFAULT '[]',
  actualizado timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, matricula)
);
