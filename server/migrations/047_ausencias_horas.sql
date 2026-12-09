-- Ausencias por horas (cita médica, imprevisto…): si se ponen, solo se descuenta ese tramo de cada día; sin horas = día entero
ALTER TABLE indicadores_ausencias ADD COLUMN IF NOT EXISTS hora_desde time;
ALTER TABLE indicadores_ausencias ADD COLUMN IF NOT EXISTS hora_hasta time;
