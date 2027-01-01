import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { connect, migrate, withTransaction } from '../src/db.ts';
import { pendingMigrations } from '../src/migrations.ts';
import { FIXED_BY_DEFAULT } from '../src/routes/settings.ts';

const db = connect(process.env.TEST_DATABASE_URL ?? 'postgresql://localhost/budgeting_test');
const app = buildApp(db, { authLimit: 1000 });

before(async () => {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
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
                   FROM transactions WHERE NOT transfer GROUP BY 1,2,3,4)
    (SELECT * FROM truth EXCEPT SELECT * FROM monthly_totals)
    UNION ALL (SELECT * FROM monthly_totals EXCEPT SELECT * FROM truth)`);
  assert.equal(diff.rowCount, 0);
}

test('health checks answer without a session', async () => {
  assert.deepEqual((await app.inject({ url: '/health' })).json(), { ok: true });
  assert.deepEqual((await app.inject({ url: '/ready' })).json(), { ok: true, database: 'up' });
});

test('migrations run once: starting again changes nothing', async () => {
  assert.deepEqual(await migrate(db), []);
  assert.deepEqual(await pendingMigrations(db), []);
  const names = (await db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name);
  assert.ok(names.includes('0001_initial.sql'));
});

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
  assert.equal((await call('DELETE', '/v1/me')).statusCode, 400, 'no password');
  assert.equal((await call('DELETE', '/v1/me', { password: 'wrong-password' })).statusCode, 403);
  assert.equal((await count()).u, earlier.u);
  assert.equal((await call('DELETE', '/v1/me', { password: 'long-password-1' })).statusCode, 204);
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

const CHEQUING = `Date,Description,Amount
2026-03-01,SAFEWAY STORE,-50.00
2026-03-10,VISA PAYMENT THANK YOU,-120.00
2026-03-11,VISA DEBIT PURCHASE DROPBOX,-75.00
2026-03-12,MASTERCARD PAYMENT,-300.00
`;
const CARD = `Date,Description,Amount
2026-03-03,STARBUCKS,45.00
2026-03-04,CINEPLEX,75.00
2026-03-11,PAYMENT RECEIVED - THANK YOU,-120.00
2026-03-11,PAYMENT RECEIVED - THANK YOU,-75.00
`;
const spentIn = async (call: any, ym: string) =>
  (await call('GET', `/v1/months`)).json().months.find((m: any) => m.ym === ym)?.expense;

for (const [order, files] of [['bank first', [CHEQUING, CARD]], ['card first', [CARD, CHEQUING]]] as const)
  test(`a card payment is not counted twice (${order})`, async () => {
    const { call } = await user();
    for (const csv of files) assert.equal((await call('POST', '/v1/import', { csv })).statusCode, 200);
    // Purchases 50 + 75 + 45 + 75 = 245, plus the 300 payment with no matching card statement.
    assert.equal(await spentIn(call, '2026-03'), 54500);
    await rollupMatches();
    const list = (await call('GET', '/v1/transactions')).json().items;
    assert.deepEqual(list.filter((t: any) => t.transfer).map((t: any) => t.description), ['VISA PAYMENT THANK YOU']);
    for (const csv of files) assert.equal((await call('POST', '/v1/import', { csv })).json().added, 0);
    assert.equal(await spentIn(call, '2026-03'), 54500);
  });

test("the user's choice about a transfer is not undone by matching", async () => {
  const { call } = await user();
  await call('POST', '/v1/import', { csv: CHEQUING });
  await call('POST', '/v1/import', { csv: CARD });
  const t = (await call('GET', '/v1/transactions')).json().items.find((x: any) => x.transfer);
  const { id, ...body } = t;
  await call('PUT', `/v1/transactions/${id}`, { ...body, transfer: false });
  await call('POST', '/v1/import', { csv: CARD });
  assert.equal(await spentIn(call, '2026-03'), 66500);
  await rollupMatches();
});

test('custom categories are used by imports, and removing one moves its rows to Other', async () => {
  const { call } = await user();
  assert.equal((await call('POST', '/v1/categories', { name: 'Dropbox' })).statusCode, 204);
  assert.equal((await call('POST', '/v1/categories', { name: 'dropbox' })).statusCode, 409);
  await call('POST', '/v1/import', { csv: CHEQUING });
  const find = async () => (await call('GET', '/v1/transactions?q=DROPBOX')).json().items[0].category;
  assert.equal(await find(), 'Dropbox');
  await call('DELETE', '/v1/categories/Dropbox');
  assert.equal(await find(), 'Other');
  assert.equal((await call('DELETE', '/v1/categories/Other')).statusCode, 400);
  await rollupMatches();
});

test('a backup restores everything, and a damaged one changes nothing', async () => {
  const a = await user();
  await a.call('POST', '/v1/import', { csv: CHEQUING });
  await a.call('POST', '/v1/import', { csv: CARD });
  await a.call('PUT', '/v1/budgets/Food', { cents: 20000 });
  await a.call('PATCH', '/v1/settings', { open: 1000, fixed: { Food: true } });
  await a.call('PUT', `/v1/trips/${randomUUID()}`, { name: 'Tokyo', depart: '2026-09-01', lines: { flights: { p: 900 } } });
  const copy = (await a.call('GET', '/v1/backup')).json();
  const b = await user();
  assert.equal((await b.call('POST', '/v1/restore', copy)).statusCode, 200);
  assert.deepEqual((await b.call('GET', '/v1/backup')).json(), copy);
  await rollupMatches();
  const damaged = { ...copy, transactions: [...copy.transactions, copy.transactions[0]] };
  assert.equal((await b.call('POST', '/v1/restore', damaged)).statusCode, 422);
  assert.deepEqual((await b.call('GET', '/v1/backup')).json(), copy);
});

test('SQL export has the web columns, a running balance and no transfers', async () => {
  const { call } = await user();
  await call('PATCH', '/v1/settings', { open: 1000 });
  await call('POST', '/v1/import', { csv: CHEQUING });
  await call('POST', '/v1/import', { csv: CARD });
  const lines = (await call('GET', '/v1/export.csv')).body.trim().split('\n');
  assert.equal(lines[0], 'Date,Description,Amount,Balance,Category');
  assert.equal(lines[1], '2026-03-01,SAFEWAY STORE,-50.00,950.00,Food');
  assert.equal(lines.length, 1 + 5);
  assert.ok(lines.at(-1)!.endsWith(',455.00,Credit card'));
});

test('imports are rate limited per session, with a message the app can show', async () => {
  const limited = buildApp(db, { authLimit: 1000, importLimit: 2 });
  const email = `${randomUUID()}@example.com`;
  const token = (await limited.inject({ method: 'POST', url: '/v1/auth/register', payload: { email, password: 'long-password-1' } })).json().token;
  const send = () =>
    limited.inject({ method: 'POST', url: '/v1/import', payload: { csv: CHEQUING, preview: true }, headers: { authorization: `Bearer ${token}` } });
  assert.deepEqual([(await send()).statusCode, (await send()).statusCode], [200, 200]);
  const third = await send();
  assert.equal(third.statusCode, 429);
  assert.match(third.json().error, /^Too many imports in a row\. Try again in \d+ seconds\.$/);
  await limited.close();
});

test('a damaged page link is refused with a clear message', async () => {
  const { call } = await user();
  const r = await call('GET', '/v1/transactions?cursor=bm90LWEtY3Vyc29y');
  assert.deepEqual([r.statusCode, r.json().error], [400, 'That page link is not valid']);
});

test('regular payments are found from saved transactions, and only the owner sees them', async () => {
  const [a, b] = [await user(), await user()];
  for (const date of ['2026-01-15', '2026-02-15', '2026-03-15'])
    await a.call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date, cents: 1699, description: 'NETFLIX.COM', category: 'Subscriptions' }));
  await a.call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date: '2026-03-02' }));
  const mine = (await a.call('GET', '/v1/recurring?today=2026-03-20')).json();
  assert.deepEqual(mine.items.map((r: any) => [r.name, r.cadence, r.nextDate]), [['Netflix', 'monthly', '2026-04-15']]);
  assert.equal(mine.monthlyCents, 1699);
  assert.deepEqual((await b.call('GET', '/v1/recurring?today=2026-03-20')).json().items, []);
  assert.equal((await a.call('GET', '/v1/recurring?today=March')).statusCode, 400);
});

test('changing the password needs the current one, and signs out other devices only', async () => {
  const { email, call } = await user();
  const login = async (password: string) =>
    app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password } });
  const other = (await login('long-password-1')).json().token;
  const otherCall = (url: string) => app.inject({ url, headers: { authorization: `Bearer ${other}` } });

  const wrong = await call('PUT', '/v1/me/password', { current: 'not-my-password', next: 'brand-new-password' });
  assert.deepEqual([wrong.statusCode, wrong.json().error], [403, 'Your password is not right']);
  assert.equal((await call('PUT', '/v1/me/password', { current: 'long-password-1', next: 'short' })).statusCode, 400);

  assert.equal((await call('PUT', '/v1/me/password', { current: 'long-password-1', next: 'brand-new-password' })).statusCode, 204);
  assert.equal((await call('GET', '/v1/settings')).statusCode, 200, 'this device stays signed in');
  assert.equal((await otherCall('/v1/settings')).statusCode, 401, 'the other device is signed out');
  assert.equal((await login('long-password-1')).statusCode, 401);
  assert.equal((await login('brand-new-password')).statusCode, 200);
});

test('signing out other devices keeps this one', async () => {
  const { email, call } = await user();
  for (let i = 0; i < 2; i++)
    await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: 'long-password-1' } });
  assert.deepEqual((await call('POST', '/v1/auth/logout-others')).json(), { signedOut: 2 });
  assert.equal((await call('GET', '/v1/settings')).statusCode, 200);
});

test('sessions renew while used, but not past a year from sign-in', async () => {
  const { email, call } = await user();
  const { sessions } = (await call('GET', '/v1/sessions')).json();
  assert.deepEqual(sessions.map((s: any) => s.current), [true]);
  const mine = `user_id = (SELECT id FROM users WHERE email = '${email}')`;
  const daysLeft = async () =>
    Number((await db.query(`SELECT extract(epoch FROM expires_at - now()) / 86400 AS d FROM sessions WHERE ${mine}`)).rows[0].d);

  // Last used two hours ago, one day left: the next request renews it to 30 days.
  await db.query(`UPDATE sessions SET last_seen_at = now() - interval '2 hours', expires_at = now() + interval '1 day' WHERE ${mine}`);
  await call('GET', '/v1/settings');
  assert.ok((await daysLeft()) > 29.9);

  // Signed in 360 days ago: renewing stops at the one-year mark, 5 days from now.
  await db.query(`UPDATE sessions SET created_at = now() - interval '360 days', last_seen_at = now() - interval '2 hours' WHERE ${mine}`);
  await call('GET', '/v1/settings');
  assert.ok(Math.abs((await daysLeft()) - 5) < 0.01);
});

test('every response carries a request id, and a failure names it', async () => {
  const mine = await app.inject({ url: '/health', headers: { 'x-request-id': 'phone-1234-abcd' } });
  assert.equal(mine.headers['x-request-id'], 'phone-1234-abcd');
  const junk = await app.inject({ url: '/health', headers: { 'x-request-id': 'not an id!' } });
  assert.match(String(junk.headers['x-request-id']), /^[0-9a-f-]{36}$/);

  // A server that cannot reach its database: not ready, and errors are generic but traceable.
  const broken = connect('postgresql://postgres:test@localhost:1/nowhere');
  const down = buildApp(broken);
  assert.equal((await down.inject({ url: '/ready' })).statusCode, 503);
  const failed = await down.inject({ url: '/v1/settings', headers: { authorization: 'Bearer x' } });
  assert.equal(failed.statusCode, 500);
  assert.deepEqual(failed.json(), { error: 'Something went wrong', requestId: failed.headers['x-request-id'] });
  await down.close();
  await broken.end();
});

test('renaming a category moves its transactions, budget and fixed choice, and imports follow', async () => {
  const { call } = await user();
  await call('PUT', `/v1/transactions/${randomUUID()}`, tx());
  await call('PUT', '/v1/budgets/Food', { cents: 40000 });
  await call('PATCH', '/v1/settings', { fixed: { Food: false } });

  assert.equal((await call('PATCH', '/v1/categories/Food', { name: 'Groceries' })).statusCode, 204);
  const settings = (await call('GET', '/v1/settings')).json();
  assert.ok(settings.categories.includes('Groceries') && !settings.categories.includes('Food'));
  assert.deepEqual([settings.fixed, settings.aliases], [{ Groceries: false }, { Food: 'Groceries' }]);

  // Rent stays a fixed cost after a rename, though it was only fixed by default.
  await call('PATCH', '/v1/categories/Rent%20%26%20fees', { name: 'Rent' });
  assert.equal((await call('GET', '/v1/settings')).json().fixed.Rent, true);
  const march = (await call('GET', '/v1/summary?month=2026-03')).json();
  assert.deepEqual(march.categories.map((c: any) => c.category), ['Groceries']);
  assert.deepEqual(march.budgets, [{ category: 'Groceries', cents: 40000 }]);
  await rollupMatches();

  // The built-in grocery rules still apply to the renamed category.
  await call('POST', '/v1/import', { csv: CHEQUING });
  assert.equal((await call('GET', '/v1/transactions?q=SAFEWAY')).json().items[0].category, 'Groceries');

  // Renaming back removes the alias; bad renames are refused.
  await call('PATCH', '/v1/categories/Groceries', { name: 'Food' });
  assert.deepEqual((await call('GET', '/v1/settings')).json().aliases, { 'Rent & fees': 'Rent' });
  assert.equal((await call('PATCH', '/v1/categories/Food', { name: 'transport' })).statusCode, 409);
  assert.equal((await call('PATCH', '/v1/categories/Other', { name: 'Misc' })).statusCode, 400);
  assert.equal((await call('PATCH', '/v1/categories/Nope', { name: 'Misc' })).statusCode, 404);
  await rollupMatches();
});

test('two categories added at the same moment are both kept', async () => {
  const { call } = await user();
  const names = ['Pets', 'Gifts', 'Kids', 'Books', 'Garden'];
  await Promise.all(names.map((name) => call('POST', '/v1/categories', { name })));
  const { categories } = (await call('GET', '/v1/settings')).json();
  for (const name of names) assert.ok(categories.includes(name), name);
  assert.equal(categories.at(-1), 'Other');
});

test("renaming a category you made to a built-in name gives that name its import rules", async () => {
  const { call } = await user();
  await call('DELETE', '/v1/categories/Food');
  await call('POST', '/v1/categories', { name: 'Pets' });
  await call('PATCH', '/v1/categories/Pets', { name: 'Food' });
  assert.deepEqual((await call('GET', '/v1/settings')).json().aliases, {});
  await call('POST', '/v1/import', { csv: CHEQUING });
  assert.equal((await call('GET', '/v1/transactions?q=SAFEWAY')).json().items[0].category, 'Food');
});

test('the default fixed categories match the web app', () => {
  const finance = readFileSync(new URL('../../js/finance.js', import.meta.url), 'utf8');
  const list = /var FIXED_DEFAULT = (\[[^\]]*\]);/.exec(finance)![1];
  assert.deepEqual(JSON.parse(list.replace(/'/g, '"')), FIXED_BY_DEFAULT);
});

test('a change that fails part way saves nothing', async () => {
  const { email } = await user();
  const id = (await db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  await assert.rejects(
    withTransaction(db, async (tx) => {
      await tx.query("INSERT INTO budgets VALUES ($1, 'Food', 100)", [id]);
      throw new Error('stop here');
    }),
    /stop here/,
  );
  assert.equal((await db.query('SELECT count(*)::int AS n FROM budgets WHERE user_id = $1', [id])).rows[0].n, 0);
});

/** Four months of rising restaurant spending, for the advice tests. */
async function risingMonths(call: (method: any, url: string, payload?: object) => Promise<any>) {
  const eatingOut = [15000, 19000, 23000, 27500];
  for (const [i, cents] of eatingOut.entries()) {
    const date = `2026-0${i + 1}-05`;
    await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date, kind: 'income', cents: 300000, description: 'PAYROLL ACME', category: 'Income' }));
    await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date, cents: 150000, description: 'RENT MAPLE APTS', category: 'Rent & fees' }));
    await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date, cents, description: 'SECRET BISTRO #42', category: 'Food' }));
  }
}

test('advice without the AI adviser comes from the rules, from monthly totals only', async () => {
  const { call } = await user();
  await risingMonths(call);
  await call('PUT', '/v1/budgets/Food', { cents: 20000 });
  const r = await call('POST', '/v1/advice', { month: '2026-04', ai: false });
  assert.equal(r.statusCode, 200);
  const out = r.json();
  assert.equal(out.source, 'rules');
  assert.equal(out.reason, 'not-asked');
  const food = out.facts.categories.find((c: any) => c.category === 'Food');
  assert.equal(food.this_month, 275);
  assert.equal(food.budget, 200);
  assert.ok(out.advice.some((a: any) => a.category === 'Food'));
  // Descriptions never reach the figures that could be sent to the AI adviser.
  assert.ok(!/SECRET|BISTRO|ACME|MAPLE/.test(JSON.stringify(out)));
  // With no key configured, asking for AI advice gives the rules and says why.
  assert.equal((await call('POST', '/v1/advice', { month: '2026-04' })).json().reason, 'not-configured');
});

test('advice needs 3 months and a month that has transactions', async () => {
  const { call } = await user();
  await call('PUT', `/v1/transactions/${randomUUID()}`, tx({ date: '2026-01-05' }));
  assert.equal((await call('POST', '/v1/advice', { month: '2026-01', ai: false })).statusCode, 422);
  assert.equal((await call('POST', '/v1/advice', { month: '2025-01', ai: false })).statusCode, 422);
  assert.equal((await call('POST', '/v1/advice', { month: 'soon' })).statusCode, 400);
});

test('the AI adviser is sent the figures and its checked reply is returned', async () => {
  let sent: any;
  const adviser = {
    model: 'test-model',
    ask: async (params: any) => {
      sent = params;
      const facts = JSON.parse(params.messages[0].content.split('\n\n').slice(1).join('\n\n'));
      const food = facts.categories.find((c: any) => c.category === 'Food');
      return {
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              summary: 'Food is the one to watch.',
              recommendations: [
                { title: 'Hold food steady', detail: `Food rose about $${food.trend_per_month} a month.`, category: 'Food', monthly_amount: food.trend_per_month },
                { title: 'Made up', detail: 'Save $31,337 by switching banks.', category: null, monthly_amount: null },
              ],
            }),
          },
        ],
      } as any;
    },
  };
  const withAi = buildApp(db, { authLimit: 1000, adviser });
  const email = `${randomUUID()}@example.com`;
  const token = (await withAi.inject({ method: 'POST', url: '/v1/auth/register', payload: { email, password: 'long-password-1' } })).json().token;
  const call = (method: any, url: string, payload?: object) => withAi.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
  await risingMonths(call);
  const out = (await call('POST', '/v1/advice', { month: '2026-04' })).json();
  await withAi.close();
  assert.equal(out.source, 'claude');
  assert.equal(out.model, 'test-model');
  assert.deepEqual(out.advice.map((a: any) => a.title), ['Hold food steady']);
  assert.equal(out.dropped, 1);
  assert.equal(sent.model, 'test-model');
  assert.equal(sent.fallbacks, 'default');
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.ok(!/SECRET|BISTRO|ACME|MAPLE/.test(JSON.stringify(sent)));
});
