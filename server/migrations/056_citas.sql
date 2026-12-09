-- 17/11/2026 · Planificador de citas. La cita es la OT de GemiCar en 01 / 02 (por confirmar) o 03 (cita confirmada):
-- de GemiCar salen el número, el coche, el cliente, la avería y el día y hora de la cita (FechaEntrada).
-- Aquí se guarda lo que GemiCar no tiene. Tabla nueva; no toca ninguna tabla existente.
CREATE TABLE citas (
  id              serial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref          text NOT NULL,                     -- idOT de GemiCar
  ot_num          text NOT NULL DEFAULT '',
  matricula       text NOT NULL DEFAULT '',
  motivo          text NOT NULL DEFAULT '',          -- motivo de la cita (revisión, diagnosis, ITV…)
  tipo            text NOT NULL DEFAULT 'deja',      -- deja (deja el coche) | espera (espera en el taller)
  horas           numeric(5,2),                      -- horas previstas (si la OT de GemiCar no trae mano de obra)
  sustitucion     boolean NOT NULL DEFAULT false,    -- necesita coche de sustitución
  propuesta_dia   date,                              -- hueco propuesto por la app (oficina lo pasa a GemiCar)
  propuesta_hora  text NOT NULL DEFAULT '',
  confirmacion    text NOT NULL DEFAULT 'sin',       -- sin | confirmada | cambiar (respuesta del cliente al recordatorio)
  estado          text NOT NULL DEFAULT 'activa',    -- activa | no_vino | anulada
  motivo_estado   text NOT NULL DEFAULT '',
  notas           text NOT NULL DEFAULT '',
  creado          timestamptz NOT NULL DEFAULT now(),
  creado_por      int REFERENCES users(id) ON DELETE SET NULL,
  actualizado     timestamptz NOT NULL DEFAULT now(),
  actualizado_por int REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, ot_ref)
);

-- Permisos nuevos para oficina (administración ya lo tiene todo)
UPDATE roles SET permisos = array_append(permisos, 'citas.ver') WHERE clave = 'oficina' AND NOT ('citas.ver' = ANY(permisos));
UPDATE roles SET permisos = array_append(permisos, 'citas.gestionar') WHERE clave = 'oficina' AND NOT ('citas.gestionar' = ANY(permisos));
