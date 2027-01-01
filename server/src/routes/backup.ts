/** The whole account as JSON (backup and restore), and the CSV export for the budgeting101-sql project. */
import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { z } from 'zod';
import { withTransaction } from '../db.ts';
import { HttpError } from '../errors.ts';
import { readSettings } from '../settings.ts';
import { category, day, transaction } from '../shapes.ts';
import type { RouteContext } from './context.ts';
import { settingsPatch } from './settings.ts';
import { trip } from './trips.ts';

// The web app's CSV quoting helpers, so exports from both apps are read the same way.
const sql = vm.createContext({}) as any;
vm.runInContext(readFileSync(new URL('../../../js/sqlexport.js', import.meta.url), 'utf8'), sql);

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
  settings: settingsPatch.extend({
    categories: z.array(category).max(50).optional(),
    aliases: z.record(category, category).optional(),
  }),
});

/** Tables holding one user's data, in an order that is safe to empty (rows that point at others go first). */
const USER_TABLES = ['card_receipts', 'transactions', 'budgets', 'trips', 'settings'] as const;

export function backupRoutes(app: FastifyInstance, { db, auth }: RouteContext) {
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
    try {
      await withTransaction(db, async (tx) => {
        for (const table of USER_TABLES) await tx.query(`DELETE FROM ${table} WHERE user_id = $1`, [req.userId]);
        const load = (q: string, rows: unknown) => tx.query(q, [req.userId, JSON.stringify(rows)]);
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
        await tx.query('INSERT INTO settings VALUES ($1, $2)', [req.userId, JSON.stringify(b.settings)]);
      });
    } catch (e) {
      // Class 23 is PostgreSQL's "integrity constraint violation": a repeated id, or a link to a
      // missing row. That means the file was edited or damaged.
      if (String((e as { code?: string }).code).startsWith('23'))
        throw new HttpError(422, 'That backup is damaged, so nothing was changed');
      throw e;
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
