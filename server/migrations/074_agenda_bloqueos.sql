-- Bloqueos de la agenda de citas (20/11/2026): días cerrados o con menos plazas, para dejar horas libres cuando hay
-- trabajo acumulado. Los respetan el asistente de WhatsApp y el formulario de la web (n8n los lee de la app) y los
-- huecos que propone la pantalla Citas. Sin fila = día normal.
CREATE TABLE IF NOT EXISTS agenda_bloqueos (
  tenant_id  int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  dia        date NOT NULL,
  plazas     int NOT NULL CHECK (plazas >= 0),   -- 0 = día cerrado para nuevas citas
  motivo     text NOT NULL DEFAULT '',
  user_id    int REFERENCES users(id) ON DELETE SET NULL,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, dia)
);
