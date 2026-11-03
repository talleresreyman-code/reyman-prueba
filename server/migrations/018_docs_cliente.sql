-- Enviar al cliente por WhatsApp sus documentos (OR, PRE, ALB, FACT) desde la ficha de la OT: lo puede hacer oficina
UPDATE roles SET permisos = permisos || ARRAY['taller.docs_enviar']
  WHERE clave = 'oficina' AND NOT ('taller.docs_enviar' = ANY(permisos));
