-- Notificaciones nativas de la app instalada «Reyman» (iPhone/iPad, APNs · 20/11/2026).
-- Dentro de la app no hay Web Push: cada dispositivo guarda aquí su token de Apple y se le envía con la clave APNs.
CREATE TABLE IF NOT EXISTS push_nativo (
  id             serial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id        int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plataforma     text NOT NULL CHECK (plataforma IN ('ios', 'android')),
  token          text NOT NULL UNIQUE,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  ultimo_envio   timestamptz,
  ultimo_error   text
);
CREATE INDEX IF NOT EXISTS push_nativo_user ON push_nativo(user_id);

-- Clave APNs de Apple (.p8) de la app: una para toda la instalación (la app es la misma para todos los talleres).
-- Solo la cambia administración del taller principal desde Ajustes; el archivo no se vuelve a enseñar.
CREATE TABLE IF NOT EXISTS push_apns (
  id             int PRIMARY KEY CHECK (id = 1),
  key_id         text NOT NULL,
  team_id        text NOT NULL,
  bundle         text NOT NULL DEFAULT 'es.talleresreyman.app',
  entorno        text NOT NULL DEFAULT 'production' CHECK (entorno IN ('production', 'development')),
  p8             text NOT NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por int REFERENCES users(id) ON DELETE SET NULL
);
