-- 16/11/2026 · Datos de la empresa para los documentos (hoja de recepción y siguientes), copiados de la OR actual de GemiCar
-- con la dirección corregida (1D) y el móvil del taller. Solo datos de configuración del taller Reyman: no toca ninguna tabla.
UPDATE tenants SET config = jsonb_set(COALESCE(config, '{}'::jsonb), '{empresa}', jsonb_build_object(
  'razon', 'TALLERES REYMAN S.L.',
  'cif', 'B80489222',
  'direccion', 'Camino del Puente Viejo, 1D (frente C/ Ávila)',
  'cp', '28500', 'poblacion', 'Arganda del Rey', 'provincia', 'Madrid',
  'telefono', '665 942 470',
  'email', 'talleresreyman@gmail.com',
  'registros', 'Reg. Especial M 10229 · Reg. Taller 28/71447'
), true)
WHERE slug = 'reyman' AND NOT (COALESCE(config, '{}'::jsonb) ? 'empresa');
