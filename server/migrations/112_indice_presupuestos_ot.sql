-- 05/12/2026 · Índice para buscar los presupuestos de una OT (repaso de carpetas, albarán, informe) sin recorrer toda la tabla.
-- Solo añade el índice: no cambia ni borra datos.
CREATE INDEX IF NOT EXISTS presupuestos_rapidos_ot ON presupuestos_rapidos(tenant_id, ot_id);
