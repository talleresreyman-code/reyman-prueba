// 05/12/2026 · A los 2 años se borra del VPS lo que ya está en OneDrive; lo que nunca se copió se queda (es la única copia).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate, one, q, pool } from '../server/db.js';

after(() => pool.end());

test('purga de fotos: solo lo copiado a OneDrive', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medios-'));
  (await import('../server/config.js')).config.mediosDir = dir;
  await migrate(() => {});
  const { purgar } = await import('../server/modules/medios/routes.js');
  const t = await one("INSERT INTO tenants(slug,nombre) VALUES ('prueba-purga','Purga') ON CONFLICT (slug) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id");
  await q('DELETE FROM ot_medios WHERE tenant_id=$1', [t.id]);
  const foto = async (nombre, copiado) => {
    fs.writeFileSync(path.join(dir, nombre), 'x');
    return one(`INSERT INTO ot_medios(tenant_id, ot_id, tipo, archivo, token, created_at, copiado_en) VALUES ($1,'1','foto',$2,$3, now() - interval '800 days', $4) RETURNING id`,
      [t.id, nombre, nombre + Date.now(), copiado ? new Date() : null]);
  };
  const copiada = await foto('copiada.jpg', true), sinCopiar = await foto('sin-copiar.jpg', false);
  await purgar();
  assert.equal(fs.existsSync(path.join(dir, 'copiada.jpg')), false, 'la copiada se borra del VPS');
  assert.equal(fs.existsSync(path.join(dir, 'sin-copiar.jpg')), true, 'la que no llegó a OneDrive se queda');
  assert.ok((await one('SELECT borrado_en FROM ot_medios WHERE id=$1', [copiada.id])).borrado_en);
  assert.equal((await one('SELECT borrado_en FROM ot_medios WHERE id=$1', [sinCopiar.id])).borrado_en, null);
});
