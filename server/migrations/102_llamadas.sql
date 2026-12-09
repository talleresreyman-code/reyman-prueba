-- 26/11/2026 · Registro de llamadas perdidas (QuickTalk → n8n → app). Antes solo quedaba el aviso; ahora queda cada llamada
-- con su cliente (por teléfono), el coche, lo que se hizo (WhatsApp, plantilla o nada) y si se devolvió. Tabla nueva.
CREATE TABLE IF NOT EXISTS llamadas (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  clave         text NOT NULL,                      -- la del correo de QuickTalk (no se apunta dos veces)
  cuando        timestamptz NOT NULL DEFAULT now(),
  fecha_txt     text NOT NULL DEFAULT '',           -- fecha y hora tal como vienen en el correo
  telefono      text NOT NULL DEFAULT '',           -- 9 cifras ('' = oculto)
  nombre        text NOT NULL DEFAULT '',           -- nombre que da QuickTalk
  opcion        text NOT NULL DEFAULT '',           -- opción del menú de QuickTalk
  cliente_id    int REFERENCES clientes(id) ON DELETE SET NULL,
  cliente       text NOT NULL DEFAULT '',
  matricula     text NOT NULL DEFAULT '',
  ot_num        text NOT NULL DEFAULT '',
  accion        text NOT NULL DEFAULT '',           -- LIBRE | PLANTILLA | NADA
  resultado     text NOT NULL DEFAULT '',           -- lo que se hizo, en palabras
  aviso_ref     text NOT NULL DEFAULT '',
  devuelta_en   timestamptz,
  devuelta_por  text NOT NULL DEFAULT '',
  nota          text NOT NULL DEFAULT '',
  UNIQUE (tenant_id, clave)
);
CREATE INDEX IF NOT EXISTS llamadas_tel ON llamadas(tenant_id, telefono, cuando DESC);
CREATE INDEX IF NOT EXISTS llamadas_cliente ON llamadas(tenant_id, cliente_id, cuando DESC);
CREATE INDEX IF NOT EXISTS llamadas_pend ON llamadas(tenant_id, cuando DESC) WHERE devuelta_en IS NULL;
