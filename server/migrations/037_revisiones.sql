-- Revisiones de vehículos (inspección visual para clientes flota, empezando por Trend Cars).
-- App aparte (/revisiones/) que comparte usuarios, sesión y OT con la App Reyman.

-- Clientes a los que se hacen inspecciones (flotas / compraventas). Cada uno con su enlace web (portal) y sus datos de envío.
CREATE TABLE IF NOT EXISTS rev_clientes (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nombre      text NOT NULL,
  codigo      text NOT NULL DEFAULT '',          -- código de cliente en GemiCar (Trend Cars = 5877)
  emails      text NOT NULL DEFAULT '',          -- separados por comas
  movil       text NOT NULL DEFAULT '',          -- WhatsApp (con o sin 34)
  token       text NOT NULL UNIQUE,              -- enlace del portal: /r/<token>
  config      jsonb NOT NULL DEFAULT '{}'::jsonb, -- { tipoPorDefecto, precioHora, plazoHoras }
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rev_clientes_tenant ON rev_clientes(tenant_id);

CREATE TABLE IF NOT EXISTS rev_inspecciones (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cliente_id    int REFERENCES rev_clientes(id) ON DELETE SET NULL,
  tipo          text NOT NULL DEFAULT 'completa' CHECK (tipo IN ('completa','basica')),
  estado        text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','terminada','enviada')),
  version_lista int NOT NULL DEFAULT 1,
  matricula     text NOT NULL DEFAULT '',
  bastidor      text NOT NULL DEFAULT '',
  marca         text NOT NULL DEFAULT '',
  modelo        text NOT NULL DEFAULT '',
  motor         text NOT NULL DEFAULT '',
  combustible   text NOT NULL DEFAULT '',
  anio          text NOT NULL DEFAULT '',
  color         text NOT NULL DEFAULT '',
  km            int,
  ot_id         text,                            -- OT de GemiCar enlazada (si la hay)
  ot_num        text NOT NULL DEFAULT '',
  items         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- { idPunto: { e: ok|aviso|mal|na, n: nota, v: medida } }
  veredicto     text NOT NULL DEFAULT '' CHECK (veredicto IN ('','apto','reparar','no')),
  resumen       text NOT NULL DEFAULT '',
  recomendaciones jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ t, p: antes|recomendable|vigilar, h, imp }]
  tiempo_min    int NOT NULL DEFAULT 0,          -- tiempo real dedicado (cronómetro)
  crono_desde   timestamptz,                     -- cronómetro en marcha desde
  token         text NOT NULL UNIQUE,            -- enlace público del informe: /ri/<token>
  inspector_id  int REFERENCES users(id) ON DELETE SET NULL,
  creado_por    int REFERENCES users(id) ON DELETE SET NULL,
  terminada_en  timestamptz,
  enviada_en    timestamptz,
  enviada_por   int REFERENCES users(id) ON DELETE SET NULL,
  canal         text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  borrado_en    timestamptz
);
CREATE INDEX IF NOT EXISTS rev_inspecciones_lista ON rev_inspecciones(tenant_id, estado, created_at DESC) WHERE borrado_en IS NULL;
CREATE INDEX IF NOT EXISTS rev_inspecciones_cliente ON rev_inspecciones(cliente_id) WHERE borrado_en IS NULL;

-- Fotos de la inspección (de un punto concreto o generales). Mismo disco que las fotos de las OT (MEDIOS_DIR/revisiones).
CREATE TABLE IF NOT EXISTS rev_fotos (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  inspeccion_id  bigint NOT NULL REFERENCES rev_inspecciones(id) ON DELETE CASCADE,
  item           text NOT NULL DEFAULT '',       -- punto de la lista ('' = foto general)
  archivo        text NOT NULL DEFAULT '',
  miniatura      text NOT NULL DEFAULT '',
  mime           text NOT NULL DEFAULT '',
  bytes          bigint NOT NULL DEFAULT 0,
  nota           text NOT NULL DEFAULT '',
  en_informe     boolean NOT NULL DEFAULT true,
  subido_por     int REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  copiado_en     timestamptz,
  ruta_onedrive  text NOT NULL DEFAULT '',
  borrado_en     timestamptz
);
CREATE INDEX IF NOT EXISTS rev_fotos_ins ON rev_fotos(inspeccion_id) WHERE borrado_en IS NULL;

-- Permisos: los mecánicos hacen inspecciones; oficina además las envía y gestiona clientes (administración ya lo tiene con '*')
UPDATE roles SET permisos = permisos || ARRAY['revisiones.hacer'] WHERE clave = 'mecanico' AND NOT ('revisiones.hacer' = ANY(permisos));
UPDATE roles SET permisos = permisos || ARRAY['revisiones.*'] WHERE clave = 'oficina' AND NOT ('revisiones.*' = ANY(permisos));

-- Talleres Reyman: Trend Cars (cliente 5877) como primer cliente de inspecciones
INSERT INTO rev_clientes(tenant_id, nombre, codigo, token, config)
SELECT t.id, 'Trend Cars', '5877', md5(random()::text || clock_timestamp()::text) || md5(random()::text), '{"tipoPorDefecto":"completa","plazoHoras":48}'::jsonb
FROM tenants t WHERE t.slug = 'reyman' AND NOT EXISTS (SELECT 1 FROM rev_clientes c WHERE c.tenant_id = t.id AND c.codigo = '5877');
