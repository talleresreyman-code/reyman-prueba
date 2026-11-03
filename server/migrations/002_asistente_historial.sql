-- Permisos nuevos: módulo Asistente (oficina lo usa entero) y consulta del historial
UPDATE roles SET permisos = array_append(permisos, 'asistente.*')
  WHERE clave = 'oficina' AND NOT ('asistente.*' = ANY(permisos));

-- Desconexión digital: en Talleres Reyman, Alba solo recibe notificaciones en horario laboral
UPDATE users SET config = config || '{"solo_horario": true}'::jsonb
  WHERE usuario = 'alba' AND tenant_id IN (SELECT id FROM tenants WHERE slug = 'reyman');

-- Búsqueda del historial por persona
CREATE INDEX IF NOT EXISTS auditoria_usuario ON auditoria(tenant_id, user_id, created_at DESC);
