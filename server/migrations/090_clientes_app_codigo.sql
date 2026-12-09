-- 24/11/2026 · Los clientes dados de alta en la app tenían código «APP-1, APP-2…». Las carpetas de OneDrive y los documentos se
-- buscan por el número del código, así que «APP-3» chocaba con el cliente 3 de GemiCar. Pasan a 900001, 900002…: siguen siendo
-- números (como los de GemiCar) y no coinciden con ninguno.
UPDATE clientes c SET codigo = (900000 + substr(c.codigo, 5)::int)::text, modificado_en = now()
WHERE c.codigo ~ '^APP-[0-9]+$'
  AND NOT EXISTS (SELECT 1 FROM clientes x WHERE x.tenant_id = c.tenant_id AND x.codigo = (900000 + substr(c.codigo, 5)::int)::text);
