-- 24/11/2026 · Puesto de firma con la Wacom STU (pad STU-430 en OFICINA 3, con STU SigCaptX instalado).
-- Desde cualquier dispositivo se pide la firma (botón «🖊️ Wacom» junto a los recuadros de firma); el puesto, una pantalla
-- de la app abierta en el PC de la Wacom, la recoge y devuelve la imagen. La Wacom solo se ocupa mientras hay una firma
-- en curso (GemiCar la sigue usando el resto del tiempo).
-- · firma_solicitudes: cola de firmas pedidas. La imagen se guarda en el documento que la pidió (recepción, presupuesto,
--   entrega, coche de cortesía…); aquí solo queda 7 días y después se borra (firma_png = NULL). No se guardan los datos
--   del trazo (presión, tiempos): serían datos biométricos.
-- · firma_puestos: los PC con Wacom y su última señal de vida (para saber si el puesto está abierto).
-- Solo añade tablas y permisos nuevos; no cambia ni borra nada de lo que hay.
CREATE TABLE IF NOT EXISTS firma_solicitudes (
  id            bigserial PRIMARY KEY,
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tipo          text NOT NULL DEFAULT 'otro',        -- presupuesto | recepcion | entrega | cortesia | devolucion | otro
  ref           text NOT NULL DEFAULT '',            -- OT, presupuesto, matrícula…
  titulo        text NOT NULL DEFAULT '',            -- en la pantalla del PC del puesto
  texto         text NOT NULL DEFAULT '',            -- en la pantalla del PC del puesto
  texto_wacom   text NOT NULL DEFAULT '',            -- en la pantalla de la Wacom (corto)
  firmante      text NOT NULL DEFAULT '',
  pedido_por    int REFERENCES users(id) ON DELETE SET NULL,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  estado        text NOT NULL DEFAULT 'pendiente',   -- pendiente | en_curso | firmada | cancelada | anulada | caducada | error
  puesto        text NOT NULL DEFAULT '',
  tomada_por    int REFERENCES users(id) ON DELETE SET NULL,
  tomada_en     timestamptz,
  resultado_en  timestamptz,
  intentos      int NOT NULL DEFAULT 0,
  firma_png     text,
  detalle       text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS firma_solicitudes_cola ON firma_solicitudes(tenant_id, estado, creado_en);

CREATE TABLE IF NOT EXISTS firma_puestos (
  tenant_id     int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  nombre        text NOT NULL,
  ultimo_latido timestamptz NOT NULL DEFAULT now(),
  servicio      boolean NOT NULL DEFAULT false,      -- STU SigCaptX responde
  wacom         boolean NOT NULL DEFAULT false,      -- hay una Wacom conectada
  user_id       int REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (tenant_id, nombre)
);

UPDATE roles SET permisos = array_append(permisos, 'firma.pedir') WHERE clave = 'oficina' AND NOT ('firma.pedir' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'firma.puesto') WHERE clave = 'oficina' AND NOT ('firma.puesto' = ANY(permisos));
