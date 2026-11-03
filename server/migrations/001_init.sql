-- App Reyman · esquema inicial
-- Todo cuelga de un taller (tenant): así la misma app puede dar servicio a varios talleres con los datos separados.

CREATE TABLE tenants (
  id          serial PRIMARY KEY,
  slug        text NOT NULL UNIQUE,              -- identificador corto: 'reyman'
  nombre      text NOT NULL,                     -- 'Talleres Reyman'
  config      jsonb NOT NULL DEFAULT '{}',       -- colores, horario, situaciones GemiCar, URL de acciones n8n…
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Qué dominio corresponde a qué taller (app.talleresreyman.es → reyman)
CREATE TABLE tenant_domains (
  domain     text PRIMARY KEY,
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
);

-- Claves para que n8n (u otros sistemas) envíen datos a la app
CREATE TABLE api_keys (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nombre      text NOT NULL,
  key_hash    text NOT NULL UNIQUE,
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_used   timestamptz
);

-- Roles por taller, con lista de permisos ('*' = todo; 'avisos.*' = todo el módulo)
CREATE TABLE roles (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  clave       text NOT NULL,
  nombre      text NOT NULL,
  permisos    text[] NOT NULL DEFAULT '{}',
  UNIQUE (tenant_id, clave)
);

CREATE TABLE users (
  id             serial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  usuario        text NOT NULL,
  nombre         text NOT NULL,
  role_id        int NOT NULL REFERENCES roles(id),
  activo         boolean NOT NULL DEFAULT true,
  pin_hash       text,
  pin_fallos     int NOT NULL DEFAULT 0,
  bloqueo_hasta  timestamptz,
  config         jsonb NOT NULL DEFAULT '{}',   -- situaciones GemiCar del mecánico, solo_horario, preferencias de avisos…
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, usuario)
);

CREATE TABLE sessions (
  id          serial PRIMARY KEY,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  user_agent  text
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE push_subs (
  id          serial PRIMARY KEY,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  keys        jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Módulo Avisos
CREATE TABLE avisos (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  categoria     text NOT NULL DEFAULT 'clientes',
  prioridad     text NOT NULL DEFAULT 'normal' CHECK (prioridad IN ('urgente','normal','info')),
  titulo        text NOT NULL,
  detalle       text NOT NULL DEFAULT '',
  matricula     text NOT NULL DEFAULT '',
  telefono      text NOT NULL DEFAULT '',
  origen        text NOT NULL DEFAULT '',
  ref           text NOT NULL DEFAULT '',          -- enlaza con botones de Telegram/n8n (albot:…, segp:…, avot:…, ia:…)
  acciones      jsonb NOT NULL DEFAULT '[]',       -- botones [{t: texto, d: dato que se envía a n8n}]
  estado        text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','info','hecho')),
  resuelto_por  text NOT NULL DEFAULT '',
  resuelto_en   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX avisos_tenant_estado ON avisos(tenant_id, estado, created_at DESC);
CREATE INDEX avisos_ref ON avisos(tenant_id, ref) WHERE ref <> '';

-- Datos que llegan de fuera (CSV de GemiCar, festivos…) guardados por clave
CREATE TABLE datasets (
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  clave        text NOT NULL,
  filas        jsonb NOT NULL DEFAULT '[]',
  recibido_en  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, clave)
);

-- Registro de acciones (quién hizo qué)
CREATE TABLE auditoria (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  accion      text NOT NULL,
  detalle     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_tenant ON auditoria(tenant_id, created_at DESC);
