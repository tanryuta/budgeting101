/**
 * Versioned schema changes. Each file in ./migrations is run once, in name order, and recorded in
 * `schema_migrations`, so a table that already holds data is changed exactly once and in a known way.
 *
 * To change the schema, add a new file such as `0004_add_notes.sql`. Never edit one that has been
 * released: databases that already ran it would not run it again.
 */
import { readdir, readFile } from 'node:fs/promises';
import type { Db, Queryable } from './db.ts';

const folder = new URL('./migrations/', import.meta.url);
// Any number works, as long as every copy of the server uses the same one.
const LOCK = 7_310_101;

export async function pendingMigrations(db: Queryable) {
  const files = (await readdir(folder)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, run_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  return files.filter((f) => !done.has(f));
}

/** Brings the database up to date. Safe to call from several servers starting at once. */
export async function migrate(db: Db) {
  const client = await db.connect();
  try {
    // Only one server migrates at a time; the others wait, then find nothing left to do.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK]);
    const ran: string[] = [];
    for (const name of await pendingMigrations(client)) {
      const sql = await readFile(new URL(name, folder), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Migration ${name} failed, so it was not applied: ${(e as Error).message}`, { cause: e });
      }
      ran.push(name);
    }
    return ran;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {});
    client.release();
  }
}
