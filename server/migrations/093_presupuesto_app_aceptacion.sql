-- 24/11/2026 · Presupuestos de la app aceptados por el cliente desde el enlace (/pa/<token>).
-- · presupuesto_aceptaciones.pres_id: el presupuesto de la app (presupuestos_rapidos) de ese enlace (null = presupuesto de GemiCar).
-- · enviado_en: cuando salió al cliente (los enlaces de GemiCar salen al crearlos, con el informe).
-- · recordado_en / caduca_avisado_en: recordatorio al cliente a las 48 h sin respuesta y aviso a oficina antes de caducar.
-- · presupuestos_rapidos.sin_trabajo: uid de las líneas de mano de obra que NO pasan a Trabajos de la OT
--   (el cliente no las aceptó en el enlace, o se quitaron a mano desde la OT).
-- Solo añade columnas; no cambia ni borra nada de lo que hay.
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS pres_id int REFERENCES presupuestos_rapidos(id) ON DELETE SET NULL;
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS enviado_en timestamptz;
UPDATE presupuesto_aceptaciones SET enviado_en = creado_en WHERE enviado_en IS NULL;
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS recordado_en timestamptz;
ALTER TABLE presupuesto_aceptaciones ADD COLUMN IF NOT EXISTS caduca_avisado_en timestamptz;
CREATE INDEX IF NOT EXISTS presupuesto_aceptaciones_pres ON presupuesto_aceptaciones(pres_id) WHERE pres_id IS NOT NULL;
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS sin_trabajo jsonb NOT NULL DEFAULT '[]';
