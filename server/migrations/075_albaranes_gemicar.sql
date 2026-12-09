-- Pasar a GemiCar el cliente, el vehículo y el albarán desde la App Reyman (20/11/2026).
-- GemiCar queda como facturador con Verifactu: la app NO escribe en GemiCar; deja el albarán en esta cola y OFICINA2
-- (albaran_app.ps1) lo recoge, crea en GemiCar cliente (por NIF), vehículo (por matrícula), artículos que falten y el
-- albarán, calculado igual que GemiCar, y devuelve el resultado. La app nunca crea facturas.
-- El id es un número corto: OFICINA2 lo pone en Albaranes.ReferenciaCliente ('APP <id>'), que es un campo corto.
CREATE TABLE IF NOT EXISTS gemicar_albaranes (
  id             serial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_id          int REFERENCES ots(id) ON DELETE SET NULL,  -- OT de la app (tablas propias), si la hay
  ot_ref         text NOT NULL DEFAULT '',                    -- idOT de GemiCar de la ficha desde la que se pidió
  ot_num         text NOT NULL DEFAULT '',
  matricula      text NOT NULL DEFAULT '',
  cliente_id     int REFERENCES clientes(id) ON DELETE SET NULL,
  vehiculo_id    int REFERENCES vehiculos(id) ON DELETE SET NULL,
  fuente         text NOT NULL DEFAULT '',                    -- de dónde salieron las líneas (presupuesto, ot, compras…)
  payload        jsonb NOT NULL,                              -- exactamente lo que se manda a OFICINA2 (sin el id)
  total_esperado numeric(12,2) NOT NULL,
  quien          int REFERENCES users(id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'hecho', 'bloqueada', 'total_distinto', 'nif_duplicado', 'matricula_duplicada',
                   'articulo_mo_no_existe', 'sin_lineas', 'error', 'anulada')),
  intentos       int NOT NULL DEFAULT 0,
  ultimo_intento timestamptz,
  resultado      jsonb NOT NULL DEFAULT '{}',                 -- idAlbaran, serie, numAlbaran, total, idCliente, codigoCliente, idVehiculo, clienteNuevo, detalle, bd
  resultado_en   timestamptz,
  avisado_en     timestamptz                                  -- aviso de «GemiCar está facturando / ficha abierta» ya dado
);
-- Una sola petición viva (pendiente o bloqueada) por OT
CREATE UNIQUE INDEX IF NOT EXISTS gemicar_albaranes_viva ON gemicar_albaranes(tenant_id, ot_ref) WHERE estado IN ('pendiente', 'bloqueada') AND ot_ref <> '';
CREATE INDEX IF NOT EXISTS gemicar_albaranes_ot ON gemicar_albaranes(tenant_id, ot_ref, creado_en DESC);
CREATE INDEX IF NOT EXISTS gemicar_albaranes_cola ON gemicar_albaranes(tenant_id, estado) WHERE estado IN ('pendiente', 'bloqueada');

-- Al quedar hecho: el albarán en la OT de la app y los id de GemiCar en las fichas del cliente y del coche
ALTER TABLE ots ADD COLUMN IF NOT EXISTS albaranes_gemicar jsonb NOT NULL DEFAULT '[]';
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS gemicar jsonb NOT NULL DEFAULT '{}';

-- Permiso nuevo para oficina (administración ya lo tiene todo)
UPDATE roles SET permisos = array_append(permisos, 'gemicar.albaran') WHERE clave = 'oficina' AND NOT ('gemicar.albaran' = ANY(permisos));
