-- Situaciones de GemiCar (04/11/2026): recupera los colores que llegaron en gris y añade la nueva
-- 27 «081 TREND CARS / INFORME» como grupo propio en Taller.
UPDATE tenants t SET config = jsonb_set(t.config, '{taller,situaciones}', (
  SELECT jsonb_object_agg(e.k, CASE WHEN e.v->>1 = '#999999' AND b.c ? e.k THEN jsonb_build_array(e.v->>0, b.c->>e.k) ELSE e.v END)
  FROM jsonb_each(t.config->'taller'->'situaciones') e(k, v), (SELECT '{"1": "#C0C0C0", "2": "#2CD334", "3": "#8080C0", "4": "#008080", "5": "#004080", "6": "#D26F33", "7": "#008000", "8": "#00C462", "9": "#5F9D40", "10": "#36A939", "11": "#85C24E", "12": "#8A8A8A", "13": "#808080", "14": "#FF80C0", "15": "#B000B0", "16": "#800080", "17": "#5E005E", "18": "#800040", "19": "#FF0080", "20": "#C16100", "21": "#804000", "22": "#E08A2E", "23": "#00AEAE", "24": "#000000", "25": "#346969", "26": "#8C8C8C", "27": "#0E7490"}'::jsonb AS c) b))
WHERE jsonb_typeof(t.config->'taller'->'situaciones') = 'object' AND t.config->'taller'->'situaciones' <> '{}'::jsonb;

UPDATE tenants t SET config = jsonb_set(t.config, '{taller,grupos}',
  (t.config->'taller'->'grupos') || '[{"k":"trend","t":"Trend Cars / informe","s":["27"]}]'::jsonb)
WHERE jsonb_typeof(t.config->'taller'->'grupos') = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.config->'taller'->'grupos') g WHERE g->>'k' = 'rep')
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(t.config->'taller'->'grupos') g WHERE g->'s' ? '27');
