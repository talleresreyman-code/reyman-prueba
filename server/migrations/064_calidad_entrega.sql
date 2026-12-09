-- Control de calidad y entrega del coche (18/11/2026, fases 8 y 13 de DISENO_FLUJO_COCHE.md).
-- Calidad: lista de comprobación al pulsar «Terminado» (prueba en carretera, lavado, piezas guardadas…).
-- Entrega: hoja de entrega firmada con la garantía (3 meses o 2.000 km), piezas sustituidas y coche de cortesía.
-- Nada se borra: una comprobación repetida deja la anterior anulada.
CREATE TABLE ot_comprobaciones (
  id             serial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref         text NOT NULL,                 -- idOT de GemiCar
  ot_num         text NOT NULL DEFAULT '',
  matricula      text NOT NULL DEFAULT '',
  tipo           text NOT NULL CHECK (tipo IN ('calidad','entrega')),
  resultado      text NOT NULL DEFAULT 'ok' CHECK (resultado IN ('ok','incidencias')),
  km             int,
  datos          jsonb NOT NULL DEFAULT '{}',
  firma          text NOT NULL DEFAULT '',      -- PNG en data URL (entrega)
  creado_por     int REFERENCES users(id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  anulada_en     timestamptz,
  anulada_motivo text NOT NULL DEFAULT ''
);
CREATE INDEX ot_comprobaciones_ot ON ot_comprobaciones(tenant_id, ot_ref, tipo, creado_en DESC);
CREATE UNIQUE INDEX ot_comprobaciones_vigente ON ot_comprobaciones(tenant_id, ot_ref, tipo) WHERE anulada_en IS NULL;
