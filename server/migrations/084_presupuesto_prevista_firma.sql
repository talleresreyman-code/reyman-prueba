-- Presupuesto de la app (22/11/2026, checklist legal 3.4 y 3.6):
-- · fecha prevista de entrega, obligatoria para emitir el PDF (presupuestos sin OT no tienen otro sitio donde guardarla)
-- · firma del cliente al aceptarlo en la app (trazo en PNG, quién firma y evidencia: fecha, IP, dispositivo y huella)
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS fecha_prevista date;
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta_firma text NOT NULL DEFAULT '';
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta_firmante text NOT NULL DEFAULT '';
ALTER TABLE presupuestos_rapidos ADD COLUMN IF NOT EXISTS respuesta_evidencia jsonb NOT NULL DEFAULT '{}';
