// 05/12/2026 · Consultas que siguen con un valor vacío si fallan: devuelven ese valor y lo apuntan en el registro (una vez cada 10 min).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { siFalla, pool } from '../server/db.js';

after(() => pool.end());

test('siFalla: valor vacío y aviso en el registro, sin repetirlo', async () => {
  const vistos = [], antes = console.error;
  console.error = m => vistos.push(m);
  try {
    assert.deepEqual(await Promise.reject(new Error('columna rota')).catch(siFalla('prueba: lista', [])), []);
    assert.equal(await Promise.reject(new Error('otra vez')).catch(siFalla('prueba: lista', null)), null);
    await Promise.reject(new Error('x')).catch(siFalla('prueba: otra', {}));
  } finally { console.error = antes; }
  assert.deepEqual(vistos, ['[consulta fallida] prueba: lista: columna rota', '[consulta fallida] prueba: otra: x']);
});

test('toda consulta que falla queda apuntada, aunque se ignore; los duplicados no', async () => {
  const { all, q } = await import('../server/db.js');
  const vistos = [], antes = console.error;
  console.error = m => vistos.push(m);
  try {
    assert.deepEqual(await all('SELECT columna_que_no_existe FROM pg_class').catch(() => []), []);
    await all('SELECT columna_que_no_existe FROM pg_class').catch(() => []);   // otra vez: no se repite
    await q('CREATE TEMP TABLE IF NOT EXISTS dup_prueba (id int PRIMARY KEY)');
    await q('INSERT INTO dup_prueba VALUES (1)').catch(() => {}); await q('INSERT INTO dup_prueba VALUES (1)').catch(() => {});
  } finally { console.error = antes; }
  assert.equal(vistos.length, 1, vistos.join('\n'));
  assert.match(vistos[0], /^\[consulta fallida\] SELECT columna_que_no_existe FROM pg_class: .*columna_que_no_existe/);
});
