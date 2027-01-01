import pg from 'pg';

// Dates stay as 'YYYY-MM-DD' strings (no timezone shifts); bigint cents fit safely in a number.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

export const connect = (url: string) => new pg.Pool({ connectionString: url, max: 10, statement_timeout: 10_000 });
export type Db = pg.Pool;
/** Either the pool or one client inside a transaction. Helpers that take this work in both. */
export type Queryable = pg.Pool | pg.PoolClient;

/**
 * Runs `work` in one database transaction: every change in it is saved, or none is.
 * Pass the client it gives you to every query that must be part of the transaction.
 */
export async function withTransaction<T>(db: Db, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    // If even ROLLBACK fails, the connection is unusable: keep the first error, which says what went
    // wrong, and tell the pool to throw this connection away rather than lend it out again.
    await client.query('ROLLBACK').catch((rollback: Error) => (broken = rollback));
    throw e;
  } finally {
    client.release(broken);
  }
}

export { migrate } from './migrations.ts';
