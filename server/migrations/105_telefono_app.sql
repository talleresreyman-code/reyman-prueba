-- 28/11/2026 · El teléfono dentro de la app (ventanita al sonar, panel ampliado, nota al colgar, pasar y colgar desde la app).
-- 1) Registro de las llamadas atendidas y hechas desde los fijos (las perdidas siguen en `llamadas`). Tabla nueva.
CREATE TABLE IF NOT EXISTS llamadas_fijo (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  telefono_id    int REFERENCES telefonos_fijos(id) ON DELETE SET NULL,   -- en qué fijo
  user_id        int REFERENCES users(id) ON DELETE SET NULL,             -- de quién es ese fijo
  sentido        text NOT NULL CHECK (sentido IN ('entrante','saliente')),
  numero         text NOT NULL DEFAULT '',                                -- 9 cifras, extranjero con 00, interno tal cual
  nombre         text NOT NULL DEFAULT '',                                -- el que enseña el teléfono (agenda)
  cliente_id     int REFERENCES clientes(id) ON DELETE SET NULL,
  cliente        text NOT NULL DEFAULT '',
  call_id        text NOT NULL DEFAULT '',                                -- $call_id del Yealink
  inicio         timestamptz NOT NULL DEFAULT now(),
  contestada_en  timestamptz,
  fin            timestamptz,
  duracion_s     int,
  resultado      text NOT NULL DEFAULT 'en_curso',                        -- en_curso | hablada | no_contesta
  motivo         text NOT NULL DEFAULT '',                                -- lo que quería (botones rápidos)
  nota           text NOT NULL DEFAULT '',
  nota_por       text NOT NULL DEFAULT '',
  ot_ref         text NOT NULL DEFAULT '',                                -- OT donde se guardó la nota
  ot_num         text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS llamadas_fijo_cli ON llamadas_fijo(tenant_id, cliente_id, inicio DESC);
CREATE INDEX IF NOT EXISTS llamadas_fijo_num ON llamadas_fijo(tenant_id, numero, inicio DESC);
CREATE INDEX IF NOT EXISTS llamadas_fijo_dia ON llamadas_fijo(tenant_id, inicio DESC);

-- 2) Órdenes al teléfono que no son marcar (contestar, colgar, pasar la llamada, no molestar): la misma cola de OFICINA2.
--    Solo las recoge telefono_app.ps1 v5 o posterior (las versiones anteriores solo saben marcar).
ALTER TABLE llamadas_salientes ADD COLUMN IF NOT EXISTS orden text NOT NULL DEFAULT '';
ALTER TABLE llamadas_salientes ALTER COLUMN numero SET DEFAULT '';
