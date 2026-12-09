-- Puntualidad: lecturas de la IA sobre el fichaje de jornada (a demanda o del informe automático)
CREATE TABLE puntualidad_lecturas (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  desde       date NOT NULL,
  hasta       date NOT NULL,
  texto       text NOT NULL,
  coste       numeric(10,5) NOT NULL DEFAULT 0,
  autor_id    int REFERENCES users(id) ON DELETE SET NULL,
  automatico  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX puntualidad_lecturas_t ON puntualidad_lecturas(tenant_id, created_at DESC);
