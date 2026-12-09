-- 18/11/2026 · Dos cajas de efectivo del taller: el cajón del taller (fondo fijo para cambio y compras pequeñas)
-- y el efectivo del taller que José se lleva a casa hasta que lo ingresa o paga con él. Traspasos entre ellas.
-- Sustituye a la app suelta «Caja de Casa».
CREATE TABLE cajas (
  id          serial PRIMARY KEY,
  tenant_id   int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tipo        text NOT NULL CHECK (tipo IN ('taller','casa')),
  nombre      text NOT NULL,
  fondo_cent  bigint NOT NULL DEFAULT 0,
  activo      boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, tipo)
);
INSERT INTO cajas(tenant_id, tipo, nombre, fondo_cent)
  SELECT id, 'taller', 'Cajón del taller', 10000 FROM tenants ON CONFLICT DO NOTHING;
INSERT INTO cajas(tenant_id, tipo, nombre, fondo_cent)
  SELECT id, 'casa', 'Efectivo del taller en casa', 0 FROM tenants ON CONFLICT DO NOTHING;

ALTER TABLE caja_movimientos ADD COLUMN caja_id int REFERENCES cajas(id) ON DELETE RESTRICT;
ALTER TABLE caja_movimientos ADD COLUMN caja_destino_id int REFERENCES cajas(id) ON DELETE RESTRICT;
UPDATE caja_movimientos k SET caja_id = c.id FROM cajas c WHERE c.tenant_id = k.tenant_id AND c.tipo = 'taller' AND k.caja_id IS NULL;
ALTER TABLE caja_movimientos DROP CONSTRAINT IF EXISTS caja_movimientos_tipo_check;
ALTER TABLE caja_movimientos ADD CONSTRAINT caja_movimientos_tipo_check CHECK (tipo IN ('entrada','salida','ingreso_banco','retirada_banco','traspaso'));
ALTER TABLE caja_movimientos ADD CONSTRAINT caja_movimientos_traspaso CHECK (tipo <> 'traspaso' OR (caja_destino_id IS NOT NULL AND caja_destino_id <> caja_id));
CREATE INDEX caja_movimientos_caja ON caja_movimientos(caja_id, fecha);
CREATE INDEX caja_movimientos_destino ON caja_movimientos(caja_destino_id, fecha) WHERE caja_destino_id IS NOT NULL;

ALTER TABLE caja_arqueos ADD COLUMN caja_id int REFERENCES cajas(id) ON DELETE RESTRICT;
UPDATE caja_arqueos a SET caja_id = c.id FROM cajas c WHERE c.tenant_id = a.tenant_id AND c.tipo = 'taller' AND a.caja_id IS NULL;
CREATE INDEX caja_arqueos_caja ON caja_arqueos(caja_id, fecha);
