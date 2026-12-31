import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { connect, migrate } from '../src/db.ts';

const db = connect(process.env.TEST_DATABASE_URL ?? 'postgresql://localhost/budgeting_test');
const app = buildApp(db, { authLimit: 1000 });

before(async () => {
  await db.query('DROP TABLE IF EXISTS budgets, monthly_totals, transactions, sessions, users');
  await migrate(db);
});
after(async () => {
  await app.close();
  await db.end();
});

async function user() {
  const email = `${randomUUID()}@example.com`;
  const r = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email, password: 'long-password-1' } });
  const token = r.json().token;
  const call = (method: any, url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
  return { email, call };
}
const tx = (over: object = {}) => ({ date: '2026-03-05', kind: 'expense', cents: 1250, description: 'Lunch', category: 'Food', ...over });

/** The rollup must always equal a fresh GROUP BY over the transactions. */
async function rollupMatches() {
  const diff = await db.query(`
    WITH truth AS (SELECT user_id, date_trunc('month', posted_on)::date AS month, kind, category,
                          sum(amount_cents)::bigint AS total_cents, count(*) AS tx_count
                   FROM transactions GROUP BY 1,2,3,4)
    (SELECT * FROM truth EXCEPT SELECT * FROM monthly_totals)
    UNION ALL (SELECT * FROM monthly_totals EXCEPT SELECT * FROM truth)`);
  assert.equal(diff.rowCount, 0);
}

test('requests without a session are refused', async () => {
  assert.equal((await app.inject({ url: '/v1/transactions' })).statusCode, 401);
});

test('wrong password and unknown email look the same', async () => {
  const { email } = await user();
  const bad = async (e: string) => (await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: e, password: 'not-the-password' } }));
  const [a, b] = [await bad(email), await bad('nobody@example.com')];
  assert.deepEqual([a.statusCode, a.body], [b.statusCode, b.body]);
});

test('saving twice keeps one row, and totals follow edits and deletes', async () => {
  const { call } = await user();
  const id = randomUUID();
  await call('PUT', `/v1/transactions/${id}`, tx());
  await call('PUT', `/v1/transactions/${id}`, tx());
  await rollupMatches();
  await call('PUT', `/v1/transactions/${id}`, tx({ date: '2026-04-01', category: 'Health', cents: 999 }));
  await rollupMatches();
  const april = (await call('GET', '/v1/summary?month=2026-04')).json();
  assert.deepEqual(april.categories, [{ kind: 'expense', category: 'Health', cents: 999, previous: 0 }]);
  await call('DELETE', `/v1/transactions/${id}`);
  await rollupMatches();
  assert.deepEqual((await call('GET', '/v1/months')).json().months, []);
});

test("one user cannot see or change another's data", async () => {
  const [a, b] = [await user(), await user()];
  const id = randomUUID();
  await a.call('PUT', `/v1/transactions/${id}`, tx({ description: 'private' }));
  assert.equal((await b.call('GET', '/v1/transactions')).json().items.length, 0);
  await b.call('DELETE', `/v1/transactions/${id}`);
  await b.call('PUT', `/v1/transactions/${id}`, tx({ description: 'overwrite' }));
  assert.equal((await a.call('GET', '/v1/transactions')).json().items[0].description, 'private');
});

test('pages cover every row exactly once, even with many on one day', async () => {
  const { call } = await user();
  for (let i = 0; i < 23; i++) await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date: i < 15 ? '2026-03-05' : '2026-03-06' }));
  const seen: string[] = [];
  let cursor = '';
  do {
    const page = (await call('GET', `/v1/transactions?limit=5${cursor && `&cursor=${cursor}`}`)).json();
    seen.push(...page.items.map((t: any) => t.id));
    cursor = page.next ?? '';
  } while (cursor);
  assert.equal(seen.length, 23);
  assert.equal(new Set(seen).size, 23);
});

test('search treats % and _ as ordinary characters', async () => {
  const { call } = await user();
  await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ description: '100% juice' }));
  await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ description: '100 apples' }));
  const found = (await call('GET', `/v1/transactions?q=${encodeURIComponent('00%')}`)).json().items;
  assert.deepEqual(found.map((t: any) => t.description), ['100% juice']);
});

test('CSV import: preview saves nothing, import matches the answer key, re-import adds nothing', async () => {
  const { call } = await user();
  const csv = readFileSync(new URL('../../testdata/A_northshore_chequing.csv', import.meta.url), 'utf8');
  const truth = JSON.parse(readFileSync(new URL('../../testdata/truth.json', import.meta.url), 'utf8'))['A_northshore_chequing.csv'];
  const preview = (await call('POST', '/v1/import', { csv, preview: true })).json();
  assert.equal((await call('GET', '/v1/months')).json().months.length, 0);
  const first = (await call('POST', '/v1/import', { csv })).json();
  assert.equal(first.added, preview.found);
  assert.equal((await call('POST', '/v1/import', { csv })).json().added, 0);
  await rollupMatches();
  const months = (await call('GET', '/v1/months')).json().months;
  for (const m of months) assert.equal(m.expense, Math.round(truth.net_spending_by_month[m.ym] * 100), m.ym);
});

test('deleting an account removes everything it owned', async () => {
  const { call } = await user();
  await call('PUT', `/v1/transactions/${randomUUID()}`, tx());
  await call('PUT', '/v1/budgets/Food', { cents: 5000 });
  const count = async () => (await db.query('SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM monthly_totals) m')).rows[0];
  const earlier = await count();
  assert.equal((await call('DELETE', '/v1/me')).statusCode, 204);
  assert.equal((await count()).u, earlier.u - 1);
  assert.equal((await count()).m, earlier.m - 1);
  await rollupMatches();
});

test('password attempts are rate limited', async () => {
  const limited = buildApp(db, { authLimit: 3 });
  const codes = [];
  for (let i = 0; i < 5; i++)
    codes.push((await limited.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'a@b.co', password: 'wrong-password' } })).statusCode);
  assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  await limited.close();
});
