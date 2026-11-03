-- Registro de jornada (art. 34.9 ET). Separado del fichaje por trabajo.
-- Marcajes, correcciones, conformidades y accesos son de solo añadir (trigger) y van encadenados con SHA-256.
-- Solo se borran registros con más de 4 años, y solo desde la purga mensual (variable de sesión jornada.purga).

CREATE FUNCTION jornada_solo_anadir() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('jornada.purga', true) = 'si' AND OLD.ts_servidor < now() - interval '4 years' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'El registro de jornada no se puede modificar ni borrar';
END $$ LANGUAGE plpgsql;

CREATE TABLE jornada_marcajes (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  user_id       int NOT NULL REFERENCES users(id),
  tipo          text NOT NULL CHECK (tipo IN ('entrada','inicio_pausa','fin_pausa','salida')),
  ts            timestamptz NOT NULL,              -- hora que cuenta
  ts_servidor   timestamptz NOT NULL DEFAULT now(),-- hora en que llegó al servidor
  ts_dispositivo timestamptz,                      -- hora del móvil (solo si se fichó sin conexión)
  origen        text NOT NULL CHECK (origen IN ('app','terminal','offline')),
  ip            text NOT NULL DEFAULT '',
  dispositivo   text NOT NULL DEFAULT '',
  geo_ok        boolean,                           -- en el taller sí/no (NULL = no se comprobó)
  hash_prev     text NOT NULL,
  hash          text NOT NULL
);
CREATE INDEX jornada_marcajes_dia ON jornada_marcajes(tenant_id, user_id, ts);
CREATE TRIGGER jornada_marcajes_inmutable BEFORE UPDATE OR DELETE ON jornada_marcajes FOR EACH ROW EXECUTE FUNCTION jornada_solo_anadir();

CREATE TABLE jornada_correcciones (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  user_id       int NOT NULL REFERENCES users(id),      -- trabajador afectado
  marcaje_id    bigint REFERENCES jornada_marcajes(id), -- NULL = alta nueva
  accion        text NOT NULL CHECK (accion IN ('alta','cambio','anulacion')),
  valor_anterior jsonb,
  valor_nuevo   jsonb,
  motivo_tipo   text NOT NULL CHECK (motivo_tipo IN ('olvido','error_boton','caida_sistema','otro')),
  motivo        text NOT NULL CHECK (length(motivo) > 0),
  autor_id      int NOT NULL REFERENCES users(id),
  ts_servidor   timestamptz NOT NULL DEFAULT now(),
  hash_prev     text NOT NULL,
  hash          text NOT NULL
);
CREATE INDEX jornada_correcciones_user ON jornada_correcciones(tenant_id, user_id, ts_servidor);
CREATE TRIGGER jornada_correcciones_inmutable BEFORE UPDATE OR DELETE ON jornada_correcciones FOR EACH ROW EXECUTE FUNCTION jornada_solo_anadir();

-- Respuesta del trabajador a cada corrección (conforme / no conforme)
CREATE TABLE jornada_conformidades (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  correccion_id bigint NOT NULL REFERENCES jornada_correcciones(id),
  user_id       int NOT NULL REFERENCES users(id),
  conforme      boolean NOT NULL,
  comentario    text NOT NULL DEFAULT '',
  ts_servidor   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jornada_conformidades_corr ON jornada_conformidades(correccion_id);
CREATE TRIGGER jornada_conformidades_inmutable BEFORE UPDATE OR DELETE ON jornada_conformidades FOR EACH ROW EXECUTE FUNCTION jornada_solo_anadir();

-- Quién consulta o exporta qué (incluida la Inspección)
CREATE TABLE jornada_accesos (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  user_id       int REFERENCES users(id),
  inspector_id  int,
  accion        text NOT NULL,          -- ver | exportar_csv | exportar_pdf | purga | verificar
  periodo       text NOT NULL DEFAULT '',
  trabajadores  text NOT NULL DEFAULT '',
  huella        text NOT NULL DEFAULT '',
  ip            text NOT NULL DEFAULT '',
  ts_servidor   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jornada_accesos_tenant ON jornada_accesos(tenant_id, ts_servidor DESC);
CREATE TRIGGER jornada_accesos_inmutable BEFORE UPDATE OR DELETE ON jornada_accesos FOR EACH ROW EXECUTE FUNCTION jornada_solo_anadir();

-- Incidencias detectadas (olvidos, anomalías). Su estado sí cambia: abierta → resuelta
CREATE TABLE jornada_incidencias (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  user_id       int NOT NULL REFERENCES users(id),
  fecha         date NOT NULL,
  tipo          text NOT NULL,          -- sin_salida | sin_entrada | pausa_abierta | fuera_de_horario | desfase_offline
  detalle       text NOT NULL DEFAULT '',
  estado        text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','resuelta')),
  resuelta_por  int REFERENCES users(id),
  resuelta_en   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, fecha, tipo)
);

-- Peticiones de corrección del propio trabajador
CREATE TABLE jornada_solicitudes (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  user_id       int NOT NULL REFERENCES users(id),
  fecha         date NOT NULL,
  texto         text NOT NULL,
  estado        text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','atendida')),
  atendida_por  int REFERENCES users(id),
  atendida_en   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Horario teórico por persona (minutos por día de la semana, 1 = lunes)
CREATE TABLE jornada_calendario (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  user_id       int NOT NULL REFERENCES users(id),
  minutos       jsonb NOT NULL,         -- {"1":480,"2":480,"3":480,"4":480,"5":420,"6":0,"7":0}
  tipo          text NOT NULL DEFAULT 'completa' CHECK (tipo IN ('completa','parcial')),
  desde         date NOT NULL,
  creado_por    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jornada_calendario_user ON jornada_calendario(tenant_id, user_id, desde DESC);

-- Tablet fija del taller
CREATE TABLE jornada_terminales (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  nombre        text NOT NULL,
  token_hash    text NOT NULL UNIQUE,
  activo        boolean NOT NULL DEFAULT true,
  creado_por    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Accesos de la Inspección de Trabajo (código de un solo uso, caducidad, revocable)
CREATE TABLE inspectores (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id),
  nombre        text NOT NULL,
  codigo_hash   text NOT NULL UNIQUE,
  codigo_usado  timestamptz,
  sesion_hash   text UNIQUE,
  valido_desde  timestamptz NOT NULL DEFAULT now(),
  valido_hasta  timestamptz NOT NULL,
  revocado      timestamptz,
  creado_por    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Permisos: listos en los roles, pero el módulo no se ve hasta activarlo (tenants.config.jornada.activo)
UPDATE roles SET permisos = permisos || ARRAY['jornada.fichar','jornada.ver_propio']
  WHERE clave = 'mecanico' AND NOT ('jornada.fichar' = ANY(permisos));
UPDATE roles SET permisos = permisos || ARRAY['jornada.fichar','jornada.ver_propio','jornada.ver_todos','jornada.corregir']
  WHERE clave = 'oficina' AND NOT ('jornada.ver_todos' = ANY(permisos));
