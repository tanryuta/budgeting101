/** Categories, cash flow, trips, backup and SQL export. */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from './db.ts';
import { DEFAULT_CATEGORIES } from './logic.ts';
import { category, day, month, transaction } from './shapes.ts';

// The web app's CSV quoting helpers, so exports from both apps are read the same way.
const sql = vm.createContext({}) as any;
vm.runInContext(readFileSync(new URL('../../js/sqlexport.js', import.meta.url), 'utf8'), sql);

const money = z.number().min(0).max(1e9);
const text = (max: number) => z.string().trim().max(max);
const amounts = z.object({ p: money.optional(), a: money.optional() });
const trip = z.object({
  name: text(60).min(1),
  dest: text(60).default(''),
  from: text(3).default(''),
  to: text(3).default(''),
  depart: z.union([day, z.literal('')]).default(''),
  ret: z.union([day, z.literal('')]).default(''),
  people: z.number().int().min(1).max(99).default(1),
  saved: money.default(0),
  quote: money.default(0),
  rt: z.boolean().default(true),
  lines: z.record(z.string().max(10), amounts).default({}),
  log: z.array(z.object({ d: day, p: money })).max(500).default([]),
});
const settingsPatch = z.object({
  open: z.number().min(-1e9).max(1e9).optional(),
  fund: money.optional(),
  fixed: z.record(category, z.boolean()).optional(),
});
const backup = z.object({
  app: z.literal('budgeting101-mobile', 'This is not a Budgeting 101 mobile backup'),
  transactions: z
    .array(
      transaction.extend({
        id: z.uuid(),
        transfer: z.boolean().default(false),
        transfer_by_user: z.boolean().default(false),
        import_key: z.string().max(600).nullable().default(null),
      }),
    )
    .max(100_000),
  budgets: z.array(z.object({ category, cents: z.number().int().positive() })).max(200),
  trips: z.array(z.object({ id: z.uuid(), data: trip })).max(200),
  receipts: z
    .array(z.object({ key: z.string().max(600), date: day, cents: z.number().int().positive(), matched_id: z.uuid().nullable() }))
    .max(20_000),
  settings: settingsPatch.extend({ categories: z.array(category).max(50).optional() }),
});

export async function readSettings(db: Db, userId: number) {
  const found = await db.query('SELECT data FROM settings WHERE user_id = $1', [userId]);
  return { categories: DEFAULT_CATEGORIES, fixed: {}, open: 0, fund: 0, ...found.rows[0]?.data };
}
const saveSettings = (db: Db, userId: number, patch: object) =>
  db.query(
    `INSERT INTO settings VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET data = settings.data || excluded.data`,
    [userId, JSON.stringify(patch)],
  );

export function addExtras(app: FastifyInstance, db: Db, auth: { preHandler: (req: FastifyRequest) => Promise<void> }) {
  app.get('/v1/settings', auth, async (req) => readSettings(db, req.userId));

  app.patch('/v1/settings', auth, async (req, reply) => {
    await saveSettings(db, req.userId, settingsPatch.parse(req.body));
    return reply.code(204).send();
  });

  app.post('/v1/categories', auth, async (req, reply) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(24) }).parse(req.body);
    const { categories } = await readSettings(db, req.userId);
    const taken = ['income', 'total', 'all', ...categories.map((c: string) => c.toLowerCase())];
    if (taken.includes(name.toLowerCase())) return reply.code(409).send({ error: 'That category already exists' });
    if (categories.length >= 40) return reply.code(400).send({ error: 'That is the most categories you can have' });
    // "Other" stays last.
    await saveSettings(db, req.userId, { categories: [...categories.filter((c: string) => c !== 'Other'), name, 'Other'] });
    return reply.code(204).send();
  });

  app.delete('/v1/categories/:name', auth, async (req, reply) => {
    const { name } = z.object({ name: category }).parse(req.params);
    if (name === 'Other' || name === 'Income') return reply.code(400).send({ error: `${name} cannot be removed` });
    const { categories } = await readSettings(db, req.userId);
    await saveSettings(db, req.userId, { categories: categories.filter((c: string) => c !== name) });
    await db.query(
      "UPDATE transactions SET category = 'Other' WHERE user_id = $1 AND category = $2 AND kind = 'expense'",
      [req.userId, name],
    );
    await db.query('DELETE FROM budgets WHERE user_id = $1 AND category = $2', [req.userId, name]);
    return reply.code(204).send();
  });

  /** Every month's totals by category (rollup rows only), plus one month's income by source. */
  app.get('/v1/rollup', auth, async (req) => {
    const m = `${z.object({ month }).parse(req.query).month}-01`;
    const [rows, sources] = await Promise.all([
      db.query(
        `SELECT to_char(month, 'YYYY-MM') AS ym, kind, category, total_cents AS cents
         FROM monthly_totals WHERE user_id = $1 ORDER BY month`,
        [req.userId],
      ),
      db.query(
        `SELECT description AS name, sum(amount_cents)::bigint AS cents FROM transactions
         WHERE user_id = $1 AND kind = 'income' AND NOT transfer
           AND posted_on >= $2::date AND posted_on < $2::date + interval '1 month'
         GROUP BY description ORDER BY cents DESC`,
        [req.userId, m],
      ),
    ]);
    return { rows: rows.rows, sources: sources.rows };
  });

  app.get('/v1/trips', auth, async (req) => {
    const found = await db.query("SELECT id, data FROM trips WHERE user_id = $1 ORDER BY data->>'depart', id", [req.userId]);
    return { trips: found.rows };
  });
  app.put('/v1/trips/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await db.query(
      'INSERT INTO trips VALUES ($1, $2, $3) ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data',
      [req.userId, id, JSON.stringify(trip.parse(req.body))],
    );
    return reply.code(204).send();
  });
  app.delete('/v1/trips/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await db.query('DELETE FROM trips WHERE user_id = $1 AND id = $2', [req.userId, id]);
    return reply.code(204).send();
  });

  app.get('/v1/backup', auth, async (req) => {
    const mine = (q: string) => db.query(q, [req.userId]).then((r) => r.rows);
    const [transactions, budgets, trips, receipts, settings] = await Promise.all([
      mine(`SELECT id, posted_on AS date, kind, amount_cents AS cents, description, category, transfer,
                   transfer_by_user, import_key FROM transactions WHERE user_id = $1 ORDER BY posted_on, id`),
      mine('SELECT category, limit_cents AS cents FROM budgets WHERE user_id = $1'),
      mine('SELECT id, data FROM trips WHERE user_id = $1'),
      mine('SELECT key, posted_on AS date, cents, matched_id FROM card_receipts WHERE user_id = $1'),
      readSettings(db, req.userId),
    ]);
    return { app: 'budgeting101-mobile', version: 1, transactions, budgets, trips, receipts, settings };
  });

  /** Replaces everything in the account, all or nothing. */
  app.post('/v1/restore', { ...auth, bodyLimit: 30 * 1024 * 1024 }, async (req) => {
    const b = backup.parse(req.body);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const table of ['card_receipts', 'transactions', 'budgets', 'trips', 'settings'])
        await client.query(`DELETE FROM ${table} WHERE user_id = $1`, [req.userId]);
      const load = (q: string, rows: unknown) => client.query(q, [req.userId, JSON.stringify(rows)]);
      await load(
        `INSERT INTO transactions (user_id, id, posted_on, kind, amount_cents, description, category,
                                   transfer, transfer_by_user, import_key)
         SELECT $1, r.* FROM jsonb_to_recordset($2::jsonb) AS r(id uuid, date date, kind text, cents bigint,
           description text, category text, transfer boolean, transfer_by_user boolean, import_key text)`,
        b.transactions,
      );
      await load(
        `INSERT INTO budgets SELECT $1, r.* FROM jsonb_to_recordset($2::jsonb) AS r(category text, cents bigint)`,
        b.budgets,
      );
      await load(`INSERT INTO trips SELECT $1, r.* FROM jsonb_to_recordset($2::jsonb) AS r(id uuid, data jsonb)`, b.trips);
      await load(
        `INSERT INTO card_receipts SELECT $1, r.* FROM jsonb_to_recordset($2::jsonb)
           AS r(key text, date date, cents bigint, matched_id uuid)`,
        b.receipts,
      );
      await client.query('INSERT INTO settings VALUES ($1, $2)', [req.userId, JSON.stringify(b.settings)]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      // A repeated id or a link to a missing row means the file was edited or damaged.
      if (String((e as { code?: string }).code).startsWith('23'))
        throw Object.assign(new Error('That backup is damaged, so nothing was changed'), { statusCode: 422 });
      throw e;
    } finally {
      client.release();
    }
    return { transactions: b.transactions.length };
  });

  /** The same columns the web app exports for the budgeting101-sql project, one row per transaction. */
  app.get('/v1/export.csv', auth, async (req, reply) => {
    const [found, { open }] = await Promise.all([
      db.query(
        `SELECT posted_on AS date, kind, amount_cents AS cents, description, category FROM transactions
         WHERE user_id = $1 AND NOT transfer ORDER BY posted_on, id`,
        [req.userId],
      ),
      readSettings(db, req.userId),
    ]);
    const rows = found.rows.map((t) => ({
      date: t.date,
      name: sql.cleanName(t.description),
      cents: t.kind === 'income' ? t.cents : -t.cents,
      cat: t.kind === 'income' ? 'Income' : sql.cleanName(t.category),
    }));
    // A name used in two categories gets the category added, as the web export does.
    const used = new Map<string, Set<string>>();
    for (const r of rows) used.set(r.name.toLowerCase(), (used.get(r.name.toLowerCase()) ?? new Set()).add(r.cat));
    let balance = Math.round(open * 100);
    const lines = rows.map((r) => {
      balance += r.cents;
      const name = used.get(r.name.toLowerCase())!.size > 1 ? `${r.name} (${r.cat})` : r.name;
      return [r.date, name, sql.centsText(r.cents), sql.centsText(balance), r.cat].map(sql.csvField).join(',');
    });
    reply.type('text/csv; charset=utf-8');
    return [[...sql.SQL_EXPORT_HEADER].join(','), ...lines].join('\n') + '\n';
  });
}
