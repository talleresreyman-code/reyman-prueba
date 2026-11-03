-- Horario con hora de entrada y salida, y turnos que se alternan por semanas (p. ej. una semana a las 7:00 y otra a las 8:00)
-- horario = {"semanas":[{"1":["07:00","16:00"],...,"5":["07:00","15:00"]},{"1":["08:00","16:00"],...}],"inicio":"2026-11-02"}
ALTER TABLE jornada_calendario ADD COLUMN IF NOT EXISTS horario jsonb;
