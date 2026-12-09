-- 12/11/2026 · Regla del equipo para la supervisión IA de la carga: a José solo se le proponen diagnósticos;
-- el resto de trabajos, a Alex y Bryhan. Se guarda como nota «equipo» (se ve y se corrige en «Lo aprendido»; la IA no la toca).
INSERT INTO plan_ia_notas (tenant_id, texto, origen)
SELECT t.id, 'A José solo se le proponen trabajos de diagnóstico (diagnosis, averías por localizar). El resto de trabajos (mecánica, mantenimiento, montajes) se proponen a Alex y Bryhan, nunca a José.', 'equipo'
FROM tenants t
WHERE EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = t.id AND u.nombre ILIKE 'jos%')
  AND NOT EXISTS (SELECT 1 FROM plan_ia_notas n WHERE n.tenant_id = t.id AND n.origen = 'equipo' AND n.texto LIKE 'A José solo se le proponen%');
