-- 18/11/2026 · Avería oculta (ampliación del presupuesto en 48 h con conformidad del cliente), prioridad por línea
-- (urgente, recomendable, puede esperar) y trabajos aplazados: lo que el cliente no acepta se guarda para recordárselo.
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'presupuesto' CHECK (tipo IN ('presupuesto','ampliacion'));
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS motivo text NOT NULL DEFAULT '';

CREATE TABLE trabajos_aplazados (
  id             bigserial PRIMARY KEY,
  tenant_id      int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  aceptacion_id  bigint REFERENCES presupuesto_aceptaciones(id) ON DELETE SET NULL,
  linea          int NOT NULL DEFAULT 0,
  ot_id          text NOT NULL DEFAULT '',
  ot_num         text NOT NULL DEFAULT '',
  matricula      text NOT NULL DEFAULT '',
  vehiculo       text NOT NULL DEFAULT '',
  cliente        text NOT NULL DEFAULT '',
  texto          text NOT NULL,
  importe_cent   bigint NOT NULL DEFAULT 0,
  prio           text NOT NULL DEFAULT 'r' CHECK (prio IN ('u','r','e')),   -- urgente, recomendable, puede esperar
  recordar_en    date,
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','hecho','descartado')),
  avisado_ot     text NOT NULL DEFAULT '',   -- OT abierta en la que ya se avisó (vuelve el coche)
  recordado_en   timestamptz,
  cerrado_por    int REFERENCES users(id) ON DELETE SET NULL,
  cerrado_en     timestamptz,
  creado_en      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trabajos_aplazados_mat ON trabajos_aplazados(tenant_id, matricula, estado);
