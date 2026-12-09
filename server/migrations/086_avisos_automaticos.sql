-- 23/11/2026 · Gestor de avisos automáticos (fase 1, docs/DISENO_GESTOR_AVISOS.md).
-- Reglas configurables (disparador + condiciones + acción) y registro de lo que se envía o se habría enviado.
-- Solo tablas nuevas; nada de lo que hay cambia. En la fase 1 todo funciona en simulación: no se envía nada.

CREATE TABLE IF NOT EXISTS avisos_reglas (
  id            serial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  clave         text NOT NULL,                       -- cita_confirmada, en_reparacion…
  nombre        text NOT NULL,
  descripcion   text NOT NULL DEFAULT '',
  modo          text NOT NULL DEFAULT 'simulacion' CHECK (modo IN ('apagada', 'simulacion', 'prueba', 'real')),
  modo_desde    timestamptz NOT NULL DEFAULT now(),  -- solo cuenta lo que pasa desde que se puso en este modo
  disparador    jsonb NOT NULL DEFAULT '{}',
  condiciones   jsonb NOT NULL DEFAULT '{}',
  acciones      jsonb NOT NULL DEFAULT '[]',
  sustituye     text NOT NULL DEFAULT '',            -- flujo de n8n que hace hoy lo mismo
  orden         int NOT NULL DEFAULT 0,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  modificado_en timestamptz NOT NULL DEFAULT now(),
  modificado_por int REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, clave)
);

CREATE TABLE IF NOT EXISTS avisos_envios (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  regla_id    int REFERENCES avisos_reglas(id) ON DELETE SET NULL,
  clave       text NOT NULL,                         -- regla|OT|… : nunca se repite
  ot_ref      text NOT NULL DEFAULT '',
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  cliente     text NOT NULL DEFAULT '',
  telefono    text NOT NULL DEFAULT '',
  canal       text NOT NULL DEFAULT '',              -- whatsapp | interno | correo
  plantilla   text NOT NULL DEFAULT '',
  variables   jsonb NOT NULL DEFAULT '{}',
  texto       text NOT NULL DEFAULT '',
  modo        text NOT NULL DEFAULT 'simulacion',
  estado      text NOT NULL DEFAULT 'simulado',      -- simulado | omitido | pendiente | enviado | error
  motivo      text NOT NULL DEFAULT '',              -- por qué se omitió (sin_movil, baja, excluido, fuera_horario…)
  detalle     jsonb NOT NULL DEFAULT '{}',
  creado_en   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, clave)
);
CREATE INDEX IF NOT EXISTS avisos_envios_fecha ON avisos_envios(tenant_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS avisos_envios_ot ON avisos_envios(tenant_id, ot_ref);

-- Teléfonos que han pedido no recibir avisos
CREATE TABLE IF NOT EXISTS avisos_bajas (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  telefono    text NOT NULL,
  motivo      text NOT NULL DEFAULT '',
  creado_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, telefono)
);
