-- Supervisión de la carga con IA: recomendaciones, decisiones del equipo (para aprender) y «lo aprendido»
CREATE TABLE IF NOT EXISTS plan_ia_recos (
  id           bigserial PRIMARY KEY,
  tenant_id    int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tanda        text NOT NULL,                 -- 'manana' | 'tarde' | 'manual' | 'pregunta'
  dia          date NOT NULL,
  resumen      text NOT NULL DEFAULT '',      -- texto general de la tanda (en la primera recomendación de la tanda) o respuesta a la pregunta
  texto        text NOT NULL DEFAULT '',
  accion       jsonb,                         -- { tipo: 'mecanico', ot, user_id } si se puede aplicar con un botón
  estado       text NOT NULL DEFAULT 'pendiente', -- pendiente | aplicada | rechazada | caducada | info
  motivo       text NOT NULL DEFAULT '',
  pregunta     text NOT NULL DEFAULT '',
  resuelto_por int REFERENCES users(id) ON DELETE SET NULL,
  resuelto_en  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_ia_recos_t ON plan_ia_recos(tenant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS plan_ia_eventos (
  id         bigserial PRIMARY KEY,
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  tipo       text NOT NULL,
  datos      jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_ia_eventos_t ON plan_ia_eventos(tenant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS plan_ia_notas (
  id         bigserial PRIMARY KEY,
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  texto      text NOT NULL,
  origen     text NOT NULL DEFAULT 'ia',     -- 'ia' (lo aprende la IA cada semana) | 'equipo' (lo escribe o corrige una persona: la IA no lo toca)
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_ia_notas_t ON plan_ia_notas(tenant_id);
