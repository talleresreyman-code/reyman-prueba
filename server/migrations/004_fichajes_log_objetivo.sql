-- Tiempo objetivo de la línea (minutos de GemiCar) y aviso al llegar a él
ALTER TABLE fichajes ADD COLUMN objetivo_min int NOT NULL DEFAULT 0;
ALTER TABLE fichajes ADD COLUMN aviso_objetivo_en timestamptz;

-- Registro de todo lo que pasa con los fichajes. Solo se añade: no se puede cambiar ni borrar.
CREATE TABLE fichajes_log (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id),
  fichaje_id  bigint REFERENCES fichajes(id),
  actor_id    int REFERENCES users(id),        -- quien lo hace (NULL = sistema)
  accion      text NOT NULL,                   -- empezar | cambio | parar | auto | objetivo | manual | corregir | anular
  datos       jsonb NOT NULL DEFAULT '{}',     -- foto del fichaje y detalles (antes/después, motivo)
  ip          text NOT NULL DEFAULT '',
  dispositivo text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fichajes_log_tenant ON fichajes_log(tenant_id, created_at DESC);
CREATE INDEX fichajes_log_fichaje ON fichajes_log(fichaje_id);

CREATE FUNCTION fichajes_no_tocar() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El registro de fichajes no se puede modificar ni borrar';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER fichajes_log_inmutable BEFORE UPDATE OR DELETE ON fichajes_log FOR EACH ROW EXECUTE FUNCTION fichajes_no_tocar();
-- Los fichajes se corrigen o se anulan, nunca se borran
CREATE TRIGGER fichajes_sin_borrar BEFORE DELETE ON fichajes FOR EACH ROW EXECUTE FUNCTION fichajes_no_tocar();
