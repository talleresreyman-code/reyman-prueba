-- Horas extra: cierre mensual (lo que se pasa a la gestoría). Si después se corrige un fichaje, se ve la diferencia.
CREATE TABLE IF NOT EXISTS jornada_extras_cierres (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  mes           text NOT NULL,                 -- YYYY-MM
  user_id       int NOT NULL REFERENCES users(id),
  hasta         date NOT NULL,                 -- último día contado
  laborables    int NOT NULL,
  ordinaria_min int NOT NULL,
  efectivas_min int NOT NULL,
  extra_min     int NOT NULL,                  -- las que se pagan (nunca negativas)
  precio        numeric(8,2),
  importe       numeric(10,2),
  coste         numeric(10,2),
  cerrado_por   int REFERENCES users(id),
  cerrado_en    timestamptz NOT NULL DEFAULT now(),
  enviado_en    timestamptz,
  enviado_a     text NOT NULL DEFAULT '',
  UNIQUE (tenant_id, mes, user_id)
);
