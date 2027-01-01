/** Bank and card statement import (CSV). */
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { matchCards, unmatchedPayments } from '../cards.ts';
import { withTransaction } from '../db.ts';
import { HttpError } from '../errors.ts';
import { importCategories, readSettings } from '../settings.ts';
import { statementReader } from '../statements.ts';
import { category } from '../shapes.ts';
import type { RouteContext } from './context.ts';

const body = z.object({
  csv: z.string().min(1).max(1_500_000),
  /** With preview, nothing is saved, so the user can review categories first. */
  preview: z.boolean().default(false),
  /** Category choices from the review, by merchant. They replace the automatic ones. */
  categories: z.record(z.string(), category).default({}),
});

export function importRoutes(app: FastifyInstance, { db, auth }: RouteContext, opts: { importLimit?: number }) {
  // Files are read on worker threads, so a big import does not hold up everyone else's requests.
  const reader = statementReader();
  app.addHook('onClose', () => reader.close());

  app.register(async (api) => {
    // Reading a CSV can take a worker up to 5 seconds, so each session gets a limited number a minute.
    await api.register(rateLimit, {
      max: opts.importLimit ?? 20,
      timeWindow: '1 minute',
      keyGenerator: (req) => req.headers.authorization ?? req.ip,
      errorResponseBuilder: (_req, ctx) =>
        new HttpError(429, `Too many imports in a row. Try again in ${Math.ceil(ctx.ttl / 1000)} seconds.`),
    });

    api.post('/v1/import', auth, async (req) => {
      const b = body.parse(req.body);
      const cats = importCategories(await readSettings(db, req.userId));
      const read = await reader.read(b.csv, cats.names);
      if (!read.rows.length && !read.receipts.length) throw new HttpError(422, 'No transactions found in that file');
      const rows = read.rows.map((r) => ({
        ...r,
        category:
          r.kind === 'expense' && Object.hasOwn(b.categories, r.merchant) ? b.categories[r.merchant] : cats.current(r.category),
      }));
      const stats = { found: rows.length, skipped: read.skipped, duplicates: read.duplicates, transfers: read.transfers };
      if (b.preview) return { ...stats, merchants: byMerchant(rows) };

      // The rows, the card receipts and the matching between them are saved together or not at all.
      const saved = await withTransaction(db, async (tx) => {
        // One statement for the whole file, however many rows it has. A row seen before is skipped.
        const added = await tx.query(
          `INSERT INTO transactions (user_id, id, posted_on, kind, amount_cents, description, category, import_key)
           SELECT $1, r.id, r.date, r.kind, r.cents, r.description, r.category, r.key
           FROM jsonb_to_recordset($2::jsonb)
             AS r(id uuid, date date, kind text, cents bigint, description text, category text, key text)
           ON CONFLICT (user_id, import_key) DO NOTHING`,
          [req.userId, JSON.stringify(rows.map((r) => ({ ...r, id: randomUUID() })))],
        );
        await tx.query(
          `INSERT INTO card_receipts (user_id, key, posted_on, cents)
           SELECT $1, r.key, r.date, r.cents FROM jsonb_to_recordset($2::jsonb) AS r(key text, date date, cents bigint)
           WHERE r.cents > 0
           ON CONFLICT (user_id, key) DO NOTHING`,
          [req.userId, JSON.stringify(read.receipts)],
        );
        // Either statement can be imported first.
        return { added: added.rowCount, matched: await matchCards(tx, req.userId), unmatched: await unmatchedPayments(tx, req.userId) };
      });
      return { ...stats, ...saved, latestMonth: rows.map((r) => r.date.slice(0, 7)).sort().at(-1) };
    });
  });
}

/** One line per merchant for the review screen, biggest first. */
function byMerchant(rows: { merchant: string; category: string; kind: string; cents: number }[]) {
  const merchants = new Map<string, { merchant: string; category: string; kind: string; count: number; cents: number }>();
  for (const r of rows) {
    const m = merchants.get(r.merchant) ?? { merchant: r.merchant, category: r.category, kind: r.kind, count: 0, cents: 0 };
    m.count++;
    m.cents += r.cents;
    merchants.set(r.merchant, m);
  }
  return [...merchants.values()].sort((a, b) => b.cents - a.cents);
}
