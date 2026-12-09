-- «Info para el cliente (IA WhatsApp)»: texto que oficina deja en cada OT para que el asistente de WhatsApp
-- se lo cuente al cliente cuando pregunte cómo va su coche (una sola nota vigente por OT; el historial queda en auditoria)
CREATE TABLE IF NOT EXISTS ot_info_cliente (
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ot_id       text NOT NULL,
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  texto       text NOT NULL DEFAULT '',
  situacion   text NOT NULL DEFAULT '',   -- situación de GemiCar cuando se escribió
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ot_id)
);

-- Lo escribe oficina (administración lo tiene con '*')
UPDATE roles SET permisos = permisos || ARRAY['taller.info_cliente']
  WHERE clave = 'oficina' AND NOT ('taller.info_cliente' = ANY(permisos));
