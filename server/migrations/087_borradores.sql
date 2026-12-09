-- 24/11/2026 · Borradores guardados en el servidor para seguir más adelante (desde cualquier dispositivo).
-- Hoy: el albarán a GemiCar de una OT (tipo 'albaran', ref = id de la OT). Uno por taller, tipo y referencia.
CREATE TABLE borradores (
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tipo         text NOT NULL,
  ref          text NOT NULL,
  datos        jsonb NOT NULL DEFAULT '{}',
  user_id      int REFERENCES users(id) ON DELETE SET NULL,
  actualizado  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, tipo, ref)
);
