-- 22/11/2026 · Facturación con VeriFactu a través de Verifacti (diseño docs/facturacion/FASE1_MODELO_DATOS.md y encargo
-- ENCARGO_VERIFACTI_APP.md). De momento SOLO en pruebas: GemiCar sigue facturando hasta que José pulse «Pasar a producción».
-- Solo tablas nuevas (prefijo fac_). Las facturas, sus líneas, los envíos, sus eventos, los cobros y el registro legal son de
-- SOLO AÑADIR (trigger); lo único que se puede borrar son los datos de PRUEBAS con «Vaciar pruebas» (app.fac_vaciar = 'si').
-- Todas con tenant_id ON DELETE RESTRICT (borrar un taller no se lleva sus facturas) y seguridad por filas (RLS) forzada:
-- la app fija el taller de cada operación (set_config('app.tenant_id', …, true)) y la base de datos no deja ver otro taller.

-- ---------- Configuración ----------
CREATE TABLE fac_emisores (
  id                serial PRIMARY KEY,
  tenant_id         int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  nif               text NOT NULL,
  razon_social      text NOT NULL,
  nombre_comercial  text NOT NULL DEFAULT '',
  direccion         text NOT NULL DEFAULT '',
  cp                text NOT NULL DEFAULT '',
  municipio         text NOT NULL DEFAULT '',
  provincia         text NOT NULL DEFAULT '',
  pais              text NOT NULL DEFAULT 'ES',
  telefono          text NOT NULL DEFAULT '',
  email             text NOT NULL DEFAULT '',
  web               text NOT NULL DEFAULT '',
  registro_mercantil text NOT NULL DEFAULT '',
  iva_defecto       numeric(5,2) NOT NULL DEFAULT 21,
  textos            jsonb NOT NULL DEFAULT '{}',
  cuentas           jsonb NOT NULL DEFAULT '[]',
  activo            boolean NOT NULL DEFAULT true,
  creado            timestamptz NOT NULL DEFAULT now(),
  modificado        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fac_emisores_nif ON fac_emisores(tenant_id, nif);

CREATE TABLE fac_proveedor (
  id                       serial PRIMARY KEY,
  tenant_id                int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  emisor_id                int NOT NULL REFERENCES fac_emisores(id) ON DELETE RESTRICT,
  entorno                  text NOT NULL CHECK (entorno IN ('test','prod')),
  proveedor                text NOT NULL DEFAULT 'verifacti' CHECK (proveedor IN ('verifacti','b2brouter')),
  clave_cifrada            bytea,
  clave_pista              text NOT NULL DEFAULT '',
  webhook_secreto_cifrado  bytea,
  opciones                 jsonb NOT NULL DEFAULT '{}',   -- url base, última «Probar conexión»…
  activo                   boolean NOT NULL DEFAULT true,
  modificado               timestamptz NOT NULL DEFAULT now(),
  modificado_por           int REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX fac_proveedor_activo ON fac_proveedor(tenant_id, emisor_id, entorno) WHERE activo;

CREATE TABLE fac_entorno (
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  emisor_id     int NOT NULL REFERENCES fac_emisores(id) ON DELETE RESTRICT,
  entorno       text NOT NULL DEFAULT 'test' CHECK (entorno IN ('test','prod')),
  activado_por  int REFERENCES users(id) ON DELETE SET NULL,
  activado_en   timestamptz,
  PRIMARY KEY (tenant_id, emisor_id)
);
-- De producción no se vuelve a pruebas
CREATE FUNCTION fac_entorno_sin_vuelta() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.entorno = 'prod' THEN RAISE EXCEPTION 'La facturación real no se puede quitar'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.entorno = 'prod' AND NEW.entorno <> 'prod' THEN RAISE EXCEPTION 'De producción no se vuelve a pruebas'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER fac_entorno_sin_vuelta BEFORE UPDATE OR DELETE ON fac_entorno FOR EACH ROW EXECUTE FUNCTION fac_entorno_sin_vuelta();

CREATE TABLE fac_series (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  emisor_id   int NOT NULL REFERENCES fac_emisores(id) ON DELETE RESTRICT,
  entorno     text NOT NULL CHECK (entorno IN ('test','prod')),
  codigo      text NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('ordinaria','rectificativa','simplificada')),
  formato     text NOT NULL DEFAULT '{codigo}-{num:0000}',
  siguiente   int NOT NULL DEFAULT 1,
  ejercicio   int NOT NULL,
  activa      boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, emisor_id, entorno, codigo, ejercicio)
);
-- El contador solo sube (salvo al vaciar las pruebas)
CREATE FUNCTION fac_series_contador() RETURNS trigger AS $$
BEGIN
  IF NEW.siguiente < OLD.siguiente AND NOT (OLD.entorno = 'test' AND current_setting('app.fac_vaciar', true) = 'si') THEN
    RAISE EXCEPTION 'El contador de una serie no puede bajar';
  END IF;
  IF NEW.entorno <> OLD.entorno OR NEW.codigo <> OLD.codigo OR NEW.ejercicio <> OLD.ejercicio THEN RAISE EXCEPTION 'Una serie no cambia de entorno, código ni año'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER fac_series_contador BEFORE UPDATE ON fac_series FOR EACH ROW EXECUTE FUNCTION fac_series_contador();

-- ---------- Borradores (se pueden cambiar) ----------
CREATE TABLE fac_borradores (
  id                    bigserial PRIMARY KEY,
  tenant_id             int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  emisor_id             int NOT NULL REFERENCES fac_emisores(id) ON DELETE RESTRICT,
  entorno               text NOT NULL CHECK (entorno IN ('test','prod')),
  tipo_factura          text NOT NULL DEFAULT 'F1' CHECK (tipo_factura IN ('F1','F2','R1','R2','R3','R4','R5')),
  receptor              jsonb NOT NULL DEFAULT '{}',
  origen                jsonb NOT NULL DEFAULT '{}',     -- { ot_ref, ot_num, matricula, albaranes: [...] }
  fecha_operacion       date,
  rectifica             jsonb,                            -- { factura_id, modo: 'S'|'I', motivo }
  descuento_global_pct  numeric(5,2) NOT NULL DEFAULT 0,
  lineas                jsonb NOT NULL DEFAULT '[]',      -- [{tipo, referencia, descripcion, cantidad, precio, dto_pct, iva_pct}]
  observaciones         text NOT NULL DEFAULT '',
  forma_pago            text NOT NULL DEFAULT '',
  vencimientos          jsonb NOT NULL DEFAULT '[]',
  creado_por            int REFERENCES users(id) ON DELETE SET NULL,
  creado                timestamptz NOT NULL DEFAULT now(),
  modificado            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fac_borradores_lista ON fac_borradores(tenant_id, entorno, modificado DESC);

-- ---------- Facturas emitidas (solo añadir) ----------
CREATE TABLE fac_facturas (
  id                bigserial PRIMARY KEY,
  tenant_id         int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  emisor_id         int NOT NULL REFERENCES fac_emisores(id) ON DELETE RESTRICT,
  serie_id          int NOT NULL REFERENCES fac_series(id) ON DELETE RESTRICT,
  entorno           text NOT NULL CHECK (entorno IN ('test','prod')),
  serie             text NOT NULL,
  numero            text NOT NULL,
  num_secuencia     int NOT NULL,
  fecha_expedicion  date NOT NULL,
  fecha_operacion   date,
  tipo_factura      text NOT NULL CHECK (tipo_factura IN ('F1','F2','R1','R2','R3','R4','R5')),
  emisor            jsonb NOT NULL,
  receptor          jsonb NOT NULL DEFAULT '{}',
  rectifica         jsonb,
  base_cent         bigint NOT NULL,
  cuota_cent        bigint NOT NULL,
  total_cent        bigint NOT NULL,
  descuento_global_pct numeric(5,2) NOT NULL DEFAULT 0,
  desglose          jsonb NOT NULL,                    -- [{iva_pct, base_cent, cuota_cent, calificacion, exencion}] (lo que va a Hacienda)
  origen            jsonb NOT NULL DEFAULT '{}',
  forma_pago        text NOT NULL DEFAULT '',
  vencimientos      jsonb NOT NULL DEFAULT '[]',
  observaciones     text NOT NULL DEFAULT '',
  huella_contenido  text NOT NULL,
  emitida_por       int REFERENCES users(id) ON DELETE SET NULL,
  emitida_en        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, emisor_id, entorno, serie_id, num_secuencia),
  CHECK (total_cent = base_cent + cuota_cent)
);
CREATE INDEX fac_facturas_lista ON fac_facturas(tenant_id, entorno, fecha_expedicion DESC, id DESC);

CREATE TABLE fac_factura_lineas (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  entorno       text NOT NULL CHECK (entorno IN ('test','prod')),
  factura_id    bigint NOT NULL REFERENCES fac_facturas(id) ON DELETE RESTRICT,
  orden         int NOT NULL,
  tipo          text NOT NULL CHECK (tipo IN ('material','mano_obra','libre','suplido')),
  referencia    text NOT NULL DEFAULT '',
  descripcion   text NOT NULL DEFAULT '',
  cantidad      numeric(12,3) NOT NULL,
  precio_cent   bigint NOT NULL,          -- con 2 decimales (precio con 4 decimales en precio_txt)
  precio_txt    text NOT NULL,
  dto_pct       numeric(5,2) NOT NULL DEFAULT 0,
  iva_pct       numeric(5,2) NOT NULL DEFAULT 21,
  exencion      text NOT NULL DEFAULT '',
  importe_cent  bigint NOT NULL
);
CREATE INDEX fac_factura_lineas_fac ON fac_factura_lineas(factura_id);

-- ---------- Envíos a Hacienda por el proveedor (solo añadir) ----------
CREATE TABLE fac_registros (
  id                  bigserial PRIMARY KEY,
  tenant_id           int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  entorno             text NOT NULL CHECK (entorno IN ('test','prod')),
  factura_id          bigint NOT NULL REFERENCES fac_facturas(id) ON DELETE RESTRICT,
  operacion           text NOT NULL CHECK (operacion IN ('alta','anulacion','subsanacion')),
  proveedor           text NOT NULL DEFAULT 'verifacti',
  clave_idempotencia  uuid NOT NULL,
  correccion          jsonb NOT NULL DEFAULT '{}',   -- subsanación: datos corregidos del receptor
  creado_por          int REFERENCES users(id) ON DELETE SET NULL,
  creado              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clave_idempotencia)
);
CREATE INDEX fac_registros_fac ON fac_registros(factura_id);

CREATE TABLE fac_registro_eventos (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  entorno        text NOT NULL CHECK (entorno IN ('test','prod')),
  registro_id    bigint NOT NULL REFERENCES fac_registros(id) ON DELETE RESTRICT,
  estado         text NOT NULL CHECK (estado IN ('pendiente','enviado','aceptado','aceptado_errores','rechazado','error_envio')),
  respuesta      jsonb NOT NULL DEFAULT '{}',
  enviado        jsonb,                          -- el JSON exacto que se mandó (sin la clave)
  uuid_proveedor text NOT NULL DEFAULT '',
  serie_proveedor text NOT NULL DEFAULT '',     -- en pruebas Verifacti añade un prefijo a la serie
  huella_aeat    text NOT NULL DEFAULT '',
  qr_url         text NOT NULL DEFAULT '',
  qr_imagen      text NOT NULL DEFAULT '',      -- PNG en base64 que devuelve el proveedor
  codigo_error   text NOT NULL DEFAULT '',
  mensaje        text NOT NULL DEFAULT '',
  intento        int NOT NULL DEFAULT 0,
  incidencia     boolean NOT NULL DEFAULT false,
  reintentar_en  timestamptz,
  via            text NOT NULL DEFAULT 'envio' CHECK (via IN ('envio','webhook','consulta','app')),
  creado         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fac_registro_eventos_reg ON fac_registro_eventos(registro_id, id DESC);

-- Estado actual = último evento de cada registro
CREATE VIEW fac_estado_actual WITH (security_invoker = true) AS
  SELECT DISTINCT ON (e.registro_id) e.*, r.factura_id, r.operacion
  FROM fac_registro_eventos e JOIN fac_registros r ON r.id = e.registro_id
  ORDER BY e.registro_id, e.id DESC;

-- XML de cada factura guardados por la app (copia propia: Verifacti borra a los 30 días de dar de baja un NIF)
CREATE TABLE fac_xml (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  entorno       text NOT NULL CHECK (entorno IN ('test','prod')),
  factura_id    bigint NOT NULL REFERENCES fac_facturas(id) ON DELETE RESTRICT,
  registro_id   bigint REFERENCES fac_registros(id) ON DELETE RESTRICT,
  archivo       text NOT NULL,
  sha256        text NOT NULL,
  bytes         int NOT NULL DEFAULT 0,
  copiado_en    timestamptz,
  ruta_onedrive text NOT NULL DEFAULT '',
  creado        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (registro_id)
);

-- ---------- Cobros (solo añadir: un cobro mal metido se anula con otro) ----------
CREATE TABLE fac_cobros (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  entorno       text NOT NULL CHECK (entorno IN ('test','prod')),
  factura_id    bigint NOT NULL REFERENCES fac_facturas(id) ON DELETE RESTRICT,
  fecha         date NOT NULL,
  importe_cent  bigint NOT NULL,
  forma         text NOT NULL DEFAULT '',
  referencia    text NOT NULL DEFAULT '',
  anula_a       bigint REFERENCES fac_cobros(id) ON DELETE RESTRICT,
  creado_por    int REFERENCES users(id) ON DELETE SET NULL,
  creado        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fac_cobros_fac ON fac_cobros(factura_id);

-- ---------- Registro legal encadenado (solo añadir) ----------
CREATE TABLE fac_log (
  id          bigserial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  entorno     text NOT NULL CHECK (entorno IN ('test','prod')),
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  accion      text NOT NULL,
  factura_id  bigint,
  detalle     jsonb NOT NULL DEFAULT '{}',
  ip          text NOT NULL DEFAULT '',
  huella      text NOT NULL,            -- SHA-256(huella anterior del mismo taller y entorno + esta fila)
  creado      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fac_log_tenant ON fac_log(tenant_id, entorno, id);

-- ---------- Estado de preparación (batería de pruebas) ----------
CREATE TABLE fac_pruebas (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  prueba      text NOT NULL,
  ok          boolean NOT NULL,
  detalle     jsonb NOT NULL DEFAULT '{}',
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  en          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, prueba)
);

-- ---------- Solo añadir (salvo «Vaciar pruebas») ----------
CREATE FUNCTION fac_solo_anadir() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.entorno = 'test' AND current_setting('app.fac_vaciar', true) = 'si' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Los datos de facturación emitidos no se pueden cambiar ni borrar (%).', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER fac_facturas_solo_anadir BEFORE UPDATE OR DELETE ON fac_facturas FOR EACH ROW EXECUTE FUNCTION fac_solo_anadir();
CREATE TRIGGER fac_factura_lineas_solo_anadir BEFORE UPDATE OR DELETE ON fac_factura_lineas FOR EACH ROW EXECUTE FUNCTION fac_solo_anadir();
CREATE TRIGGER fac_registros_solo_anadir BEFORE UPDATE OR DELETE ON fac_registros FOR EACH ROW EXECUTE FUNCTION fac_solo_anadir();
CREATE TRIGGER fac_registro_eventos_solo_anadir BEFORE UPDATE OR DELETE ON fac_registro_eventos FOR EACH ROW EXECUTE FUNCTION fac_solo_anadir();
CREATE TRIGGER fac_cobros_solo_anadir BEFORE UPDATE OR DELETE ON fac_cobros FOR EACH ROW EXECUTE FUNCTION fac_solo_anadir();
CREATE TRIGGER fac_log_solo_anadir BEFORE UPDATE OR DELETE ON fac_log FOR EACH ROW EXECUTE FUNCTION fac_solo_anadir();
-- fac_xml: solo se apunta que se copió a OneDrive
CREATE FUNCTION fac_xml_solo_copia() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.entorno = 'test' AND current_setting('app.fac_vaciar', true) = 'si' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND NEW.archivo = OLD.archivo AND NEW.sha256 = OLD.sha256 AND NEW.factura_id = OLD.factura_id AND NEW.registro_id IS NOT DISTINCT FROM OLD.registro_id THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Los XML guardados no se pueden cambiar ni borrar';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER fac_xml_solo_copia BEFORE UPDATE OR DELETE ON fac_xml FOR EACH ROW EXECUTE FUNCTION fac_xml_solo_copia();

-- ---------- Seguridad por filas: cada taller solo ve lo suyo, aunque el código se equivoque ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fac_emisores','fac_proveedor','fac_entorno','fac_series','fac_borradores','fac_facturas','fac_factura_lineas',
    'fac_registros','fac_registro_eventos','fac_xml','fac_cobros','fac_log','fac_pruebas'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::int) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::int)', t || '_taller', t);
  END LOOP;
END $$;

-- El usuario de la base de datos de la app es superusuario y se salta la RLS: las operaciones de facturación se hacen con
-- SET LOCAL ROLE fac_app (sin BYPASSRLS), que solo tiene permiso sobre las tablas fac_.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fac_app') THEN CREATE ROLE fac_app NOLOGIN NOBYPASSRLS; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO fac_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fac_emisores, fac_proveedor, fac_entorno, fac_series, fac_borradores, fac_facturas, fac_factura_lineas,
  fac_registros, fac_registro_eventos, fac_xml, fac_cobros, fac_log, fac_pruebas TO fac_app;
GRANT SELECT ON fac_estado_actual TO fac_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fac_app;

-- Justificante provisional (si Verifacti no responde no se puede expedir la factura): tipo nuevo en el archivo de documentos
ALTER TABLE documentos DROP CONSTRAINT IF EXISTS documentos_tipo_check;
ALTER TABLE documentos ADD CONSTRAINT documentos_tipo_check CHECK (tipo IN ('or', 'pre', 'ampl', 'entrega', 'alb', 'fact', 'just'));

-- Permisos (oficina: ver, borradores, emitir y cobros; rectificar, anular y configurar, solo administración, que ya tiene '*')
UPDATE roles SET permisos = permisos || ARRAY['facturacion.ver','facturacion.borradores','facturacion.emitir','facturacion.cobros']
  WHERE clave = 'oficina' AND NOT ('facturacion.ver' = ANY(permisos));
