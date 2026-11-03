-- Vigilante IA: revisa la app por sectores (sistema, OT, fichajes) con reglas fijas y usa la IA solo para redactar
-- el resumen del día y el informe semanal. Configuración en tenants.config.vigilante.

-- Cada problema detectado, una sola vez mientras siga abierto (clave = regla:entidad)
CREATE TABLE vigilante_hallazgos (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  clave       text NOT NULL,
  regla       text NOT NULL,
  sector      text NOT NULL,
  titulo      text NOT NULL DEFAULT '',
  primera     timestamptz NOT NULL DEFAULT now(),
  ultima      timestamptz NOT NULL DEFAULT now(),
  cerrado_en  timestamptz,                -- NULL = sigue pasando
  aviso_id    int,
  util        boolean,                    -- respuesta a los botones Útil / No me interesa
  PRIMARY KEY (tenant_id, clave)
);
CREATE INDEX vigilante_hallazgos_abiertos ON vigilante_hallazgos(tenant_id) WHERE cerrado_en IS NULL;

-- Lo que el usuario ha pedido no volver a avisar: una entidad concreta (tipo 'clave') o un tipo de aviso entero ('regla')
CREATE TABLE vigilante_silencios (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  clave       text NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('clave','regla')),
  titulo      text NOT NULL DEFAULT '',
  quien       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, clave)
);

-- Desde cuándo está cada OT en su situación actual (GemiCar no lo exporta)
CREATE TABLE vigilante_ot (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id       text NOT NULL,
  situacion   text NOT NULL,
  desde       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_id)
);

-- Cada llamada a la IA con su coste (para los topes diario y mensual)
CREATE TABLE vigilante_gasto (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cuando      timestamptz NOT NULL DEFAULT now(),
  tarea       text NOT NULL,
  modelo      text NOT NULL,
  tokens_in   int NOT NULL DEFAULT 0,
  tokens_out  int NOT NULL DEFAULT 0,
  coste       numeric(10,5) NOT NULL DEFAULT 0,   -- USD
  ok          boolean NOT NULL DEFAULT true
);
CREATE INDEX vigilante_gasto_mes ON vigilante_gasto(tenant_id, cuando);

-- Tareas que se hacen una vez al día o a la semana (último día hecho)
CREATE TABLE vigilante_tareas (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tarea       text NOT NULL,
  ultima      text NOT NULL,
  PRIMARY KEY (tenant_id, tarea)
);
