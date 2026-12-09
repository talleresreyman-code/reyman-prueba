import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

// Las fechas (DATE) se leen como texto YYYY-MM-DD, sin cambios de zona horaria
pg.types.setTypeParser(1082, v => v);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

// Apunta en el registro del servidor un fallo, como mucho una vez cada 10 min por sitio
const fallosVistos = new Map();
function apuntarFallo(donde, e) {
  const ahora = Date.now();
  if (ahora - (fallosVistos.get(donde) || 0) > 600000) { fallosVistos.set(donde, ahora); console.error('[consulta fallida] ' + donde + ': ' + (e && e.message || e)); }
}
// Toda consulta que falla queda apuntada (con el principio de la consulta como sitio), aunque quien la llama siga con un valor
// vacío en silencio (.catch(() => [])). Los duplicados (23505) no: muchas altas los esperan y siguen. El error se sigue lanzando igual.
const consulta = (text, params) => pool.query(text, params).catch(e => {
  if (e && e.code !== '23505') apuntarFallo(String(text).replace(/\s+/g, ' ').trim().slice(0, 70), e);
  throw e;
});
export const q = (text, params) => consulta(text, params);
export const one = async (text, params) => (await consulta(text, params)).rows[0] || null;
export const all = async (text, params) => (await consulta(text, params)).rows;

// Para las consultas que, si fallan, siguen con un valor vacío (la pantalla sale sin ese dato): que quede apuntado con un nombre
// claro del sitio. Uso: .catch(siFalla('tablero: recepciones', []))
export const siFalla = (donde, valor) => e => { apuntarFallo(donde, e); return valor; };

// Aplica en orden las migraciones de server/migrations que aún no se han aplicado
export async function migrate(log = console.log) {
  await q('CREATE TABLE IF NOT EXISTS _migraciones (nombre text PRIMARY KEY, aplicada timestamptz NOT NULL DEFAULT now())');
  const hechas = new Set((await all('SELECT nombre FROM _migraciones')).map(r => r.nombre));
  const dir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (hechas.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(sql);
      await c.query('INSERT INTO _migraciones(nombre) VALUES ($1)', [f]);
      await c.query('COMMIT');
      log('Migración aplicada: ' + f);
    } catch (e) {
      await c.query('ROLLBACK');
      throw new Error('Migración ' + f + ' fallida: ' + e.message);
    } finally { c.release(); }
  }
}
