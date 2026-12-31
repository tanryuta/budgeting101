/**
 * Fills a scratch database with many transactions and times the queries behind each screen.
 *   createdb budgeting_bench && npm run bench            (1,000,000 rows)
 * It drops and recreates the tables, so never point BENCH_DATABASE_URL at real data.
 */
import { connect, migrate } from '../src/db.ts';

const url = process.env.BENCH_DATABASE_URL ?? 'postgresql://localhost/budgeting_bench';
if (!url.includes('bench')) throw new Error('Refusing to run: the database name must contain "bench"');
const db = connect(url);
const N = Number(process.env.ROWS ?? 1_000_000);
await db.query('DROP TABLE IF EXISTS budgets, monthly_totals, transactions, sessions, users');
await migrate(db);
await db.query("INSERT INTO users (email, password_hash) SELECT 'u' || i || '@bench', 'x' FROM generate_series(1, 10) i");

const client = await db.connect();
await client.query('SET statement_timeout = 0');
let t0 = performance.now();
// Half the rows belong to user 1 (a very heavy account), spread over five years.
await client.query(`
  INSERT INTO transactions (user_id, id, posted_on, kind, amount_cents, description, category)
  SELECT CASE WHEN i % 2 = 0 THEN 1 ELSE 2 + i % 9 END, gen_random_uuid(), date '2022-01-01' + (i % 1826),
         CASE WHEN i % 20 = 0 THEN 'income' ELSE 'expense' END, 100 + (i::bigint * 7919) % 20000,
         (ARRAY['Grocery store','Coffee shop','Transit pass','Rent','Streaming','Pharmacy','Hydro'])[1 + i % 7] || ' #' || (i % 9973),
         (ARRAY['Food','Food','Transport','Rent & fees','Subscriptions','Health','Utilities'])[1 + i % 7]
  FROM generate_series(1, ${Number(N)}) i`);
console.log(`Inserted ${N.toLocaleString()} rows (indexes and totals included) in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
await client.query('ANALYZE');
client.release();

async function time(label: string, sql: string, args: unknown[]) {
  const ms: number[] = [];
  for (let i = 0; i < 15; i++) {
    const s = performance.now();
    await db.query(sql, args);
    ms.push(performance.now() - s);
  }
  ms.sort((a, b) => a - b);
  console.log(`| ${label} | ${ms[7].toFixed(1)} ms |`);
}
const cols = 'SELECT id, posted_on, amount_cents, description, category FROM transactions WHERE user_id = 1';
const order = 'ORDER BY posted_on DESC, id DESC';
const deep = (await db.query(`SELECT posted_on, id FROM transactions WHERE user_id = 1 ${order} OFFSET ${Math.floor(N * 0.4)} LIMIT 1`)).rows[0];

console.log('| Query (one user with half the rows) | Median of 15 |\n|---|---|');
await time('Month summary from monthly_totals', `SELECT kind, category, sum(total_cents) FROM monthly_totals
  WHERE user_id = 1 AND month = '2026-03-01' GROUP BY 1, 2`, []);
await time('Month summary adding up transactions', `SELECT kind, category, sum(amount_cents) FROM transactions
  WHERE user_id = 1 AND posted_on >= '2026-03-01' AND posted_on < '2026-04-01' GROUP BY 1, 2`, []);
await time('5-year trend from monthly_totals', 'SELECT month, kind, sum(total_cents) FROM monthly_totals WHERE user_id = 1 GROUP BY 1, 2', []);
await time('5-year trend adding up transactions', "SELECT date_trunc('month', posted_on), kind, sum(amount_cents) FROM transactions WHERE user_id = 1 GROUP BY 1, 2", []);
await time('First page of 50', `${cols} ${order} LIMIT 50`, []);
await time('Deep page, cursor', `${cols} AND (posted_on, id) < ($1, $2) ${order} LIMIT 50`, [deep.posted_on, deep.id]);
await time('Deep page, OFFSET', `${cols} ${order} LIMIT 50 OFFSET ${Math.floor(N * 0.4)}`, []);
await time('Search, common word', `${cols} AND description ILIKE '%coffee%' ${order} LIMIT 50`, []);
await time('Search, rare text', `${cols} AND description ILIKE '%#4321%' ${order} LIMIT 50`, []);
await db.end();
