-- Las confirmaciones de aviso por WhatsApp pendientes no son urgentes
UPDATE avisos SET prioridad='normal' WHERE prioridad='urgente' AND estado='pendiente'
  AND titulo ~* 'CONFIRMACI[OÓ]N' AND titulo ~* '(whats ?app|aviso)';
