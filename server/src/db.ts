import { readFile } from 'node:fs/promises';
import pg from 'pg';

// Dates stay as 'YYYY-MM-DD' strings (no timezone shifts); bigint cents fit safely in a number.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

export const connect = (url: string) => new pg.Pool({ connectionString: url, max: 10, statement_timeout: 10_000 });
export type Db = pg.Pool;

export async function migrate(db: Db) {
  await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
}
