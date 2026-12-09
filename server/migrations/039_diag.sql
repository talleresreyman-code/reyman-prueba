-- Reyman Diag (diag.talleresreyman.es): permisos de diagnosis OBD para los roles que ya existen.
-- Administración ya los tiene con '*'. Se pueden cambiar después en Ajustes → Roles y permisos.
UPDATE roles SET permisos = permisos || ARRAY['diag.ver','diag.leer','diag.borrar','diag.ia']
  WHERE clave = 'mecanico' AND NOT ('diag.ver' = ANY(permisos));
UPDATE roles SET permisos = permisos || ARRAY['diag.ver','diag.leer','diag.enviar_cliente','diag.ia','diag.historial']
  WHERE clave = 'oficina' AND NOT ('diag.ver' = ANY(permisos));
