-- 24/11/2026 · Histórico de WhatsApp por OT: qué se mandó, cuándo, a quién y si llegó (enviado, entregado, leído, fallido).
-- Lo apunta la app en cada envío (avisos automáticos, documentos, informe, llamada perdida). Los estados de entrega llegan
-- de Meta a n8n y n8n los pasa a la app (POST /api/ingest/whatsapp/estados) por el identificador del mensaje (wamid).
CREATE TABLE whatsapp_envios (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  ot_ref      text NOT NULL DEFAULT '',
  ot_num      text NOT NULL DEFAULT '',
  matricula   text NOT NULL DEFAULT '',
  telefono    text NOT NULL DEFAULT '',
  que         text NOT NULL DEFAULT '',          -- «Coche en reparación (con la OR)», «PRE 12», «Informe de la reparación»…
  origen      text NOT NULL DEFAULT '',          -- automatico | documento | informe | llamada | prueba
  wamid       text NOT NULL DEFAULT '',
  estado      text NOT NULL DEFAULT 'enviado' CHECK (estado IN ('enviado','entregado','leido','fallido','error')),
  estado_en   timestamptz,
  error       text NOT NULL DEFAULT '',
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX whatsapp_envios_ot ON whatsapp_envios(tenant_id, ot_ref, creado_en DESC);
CREATE INDEX whatsapp_envios_mat ON whatsapp_envios(tenant_id, matricula, creado_en DESC);
CREATE INDEX whatsapp_envios_wamid ON whatsapp_envios(wamid) WHERE wamid <> '';

-- Lo ya enviado por el gestor de avisos
INSERT INTO whatsapp_envios(tenant_id, ot_ref, ot_num, matricula, telefono, que, origen, wamid, estado, creado_en)
SELECT e.tenant_id, e.ot_ref, e.ot_num, e.matricula, COALESCE(e.detalle->>'destino', e.telefono), COALESCE(r.nombre, '') || CASE WHEN e.plantilla <> '' THEN ' · ' || e.plantilla ELSE '' END,
  CASE WHEN e.detalle ? 'probar' THEN 'prueba' ELSE 'automatico' END, COALESCE(e.detalle->>'wamid', ''), 'enviado', e.creado_en
FROM avisos_envios e LEFT JOIN avisos_reglas r ON r.id = e.regla_id
WHERE e.estado = 'enviado' AND e.canal = 'whatsapp';
