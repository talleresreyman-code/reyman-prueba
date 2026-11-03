-- Indicadores de taller: ocupación, eficiencia y productividad por mecánico, semana y mes.
-- Fuentes: fichaje por trabajo (fichajes), horas vendidas de GemiCar (indicadores_vendidas) y presencia (turnos de jornada_calendario − ausencias).

-- Líneas de mano de obra de las OT facturadas o cerradas (las manda OFICINA2: ots_horas_vendidas.csv, por meses)
CREATE TABLE indicadores_vendidas (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id_ot       text NOT NULL,
  id_linea    text NOT NULL,
  num_ot      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  mes         text NOT NULL,                 -- YYYY-MM en que se factura o se cierra la OT
  fecha       date NOT NULL,
  codigo      text NOT NULL DEFAULT '',
  descripcion text NOT NULL DEFAULT '',
  tipo        text NOT NULL DEFAULT '',      -- tipo de artículo de GemiCar (tipo de trabajo)
  tipo_desc   text NOT NULL DEFAULT '',
  horas       numeric(10,2) NOT NULL DEFAULT 0,
  importe     numeric(12,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id_ot, id_linea)
);
CREATE INDEX indicadores_vendidas_fecha ON indicadores_vendidas(tenant_id, fecha);

-- Vacaciones, bajas y permisos (se restan de la presencia)
CREATE TABLE indicadores_ausencias (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  desde       date NOT NULL,
  hasta       date NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('vacaciones','baja','permiso','otro')),
  nota        text NOT NULL DEFAULT '',
  creado_por  int REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (hasta >= desde)
);
CREATE INDEX indicadores_ausencias_user ON indicadores_ausencias(tenant_id, user_id, desde);

-- Datos del mes que mete administración: coste de personal y, para meses anteriores a la app, horas de presencia del taller
CREATE TABLE indicadores_meses (
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  mes            text NOT NULL,
  coste_personal numeric(12,2),
  presencia_h    numeric(10,2),
  nota           text NOT NULL DEFAULT '',
  actualizado_por int REFERENCES users(id) ON DELETE SET NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, mes)
);

-- Oficina (Alba) también ve los indicadores; los mecánicos no
UPDATE roles SET permisos = array_append(permisos, 'indicadores.ver')
  WHERE clave = 'oficina' AND NOT ('indicadores.ver' = ANY(permisos)) AND NOT ('indicadores.*' = ANY(permisos));
