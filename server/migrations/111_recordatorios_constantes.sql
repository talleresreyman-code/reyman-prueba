-- 04/12/2026 · Recordatorios de fichar constantes (José): los talleres que ya tenían guardados sus recordatorios pasan a
-- repetir el de la entrada y el de trabajo cada 5 minutos, sin límite de veces al día. Solo cambia esos tres valores.
UPDATE tenants SET config = jsonb_set(config, '{recordatorios}', (config->'recordatorios') || '{"entradaRepetir": 5, "trabajoRepetir": 5, "trabajoMax": 0}'::jsonb)
WHERE jsonb_typeof(config->'recordatorios') = 'object' AND NOT (config->'recordatorios') ? 'entradaRepetir';
