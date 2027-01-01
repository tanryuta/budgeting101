/** Listing, saving and deleting single transactions. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { matchCards, unlink } from '../cards.ts';
import { withTransaction } from '../db.ts';
import { HttpError } from '../errors.ts';
import { category, day, month, transaction } from '../shapes.ts';
import type { RouteContext } from './context.ts';

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
  category: category.optional(),
  month: month.optional(),
  q: z.string().trim().min(3, 'Type at least 3 characters').max(60).optional(),
});

// The cursor is the last row of the previous page, so the next page starts right after it.
const cursorOf = (r: { date: string; id: string }) => Buffer.from(`${r.date}|${r.id}`).toString('base64url');
function readCursor(cursor: string) {
  const [date, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const read = z.tuple([day, z.uuid()]).safeParse([date, id]);
  if (!read.success) throw new HttpError(400, 'That page link is not valid');
  return read.data;
}

export function transactionRoutes(app: FastifyInstance, { db, auth }: RouteContext) {
  /** Newest first, one page at a time. The cursor is the last row seen, so page 1,000 costs the same as page 1. */
  app.get('/v1/transactions', auth, async (req) => {
    const f = listQuery.parse(req.query);
    const where = ['user_id = $1'];
    const args: unknown[] = [req.userId];
    const add = (v: unknown) => `$${args.push(v)}`;
    if (f.category) where.push(`category = ${add(f.category)}`);
    if (f.month) {
      const from = add(`${f.month}-01`);
      where.push(`posted_on >= ${from}::date AND posted_on < ${from}::date + interval '1 month'`);
    }
    if (f.q) where.push(`description ILIKE ${add(`%${f.q.replace(/[\\%_]/g, '\\$&')}%`)}`);
    if (f.cursor) {
      const [date, id] = readCursor(f.cursor);
      where.push(`(posted_on, id) < (${add(date)}::date, ${add(id)}::uuid)`);
    }
    const found = await db.query(
      `SELECT id, posted_on AS date, kind, amount_cents AS cents, description, category, transfer
       FROM transactions WHERE ${where.join(' AND ')}
       ORDER BY posted_on DESC, id DESC LIMIT ${add(f.limit + 1)}`,
      args,
    );
    const items = found.rows.slice(0, f.limit);
    return { items, next: found.rows.length > f.limit ? cursorOf(items[items.length - 1]) : null };
  });

  /**
   * Create or replace. Sending the same request twice leaves one transaction.
   * The save and the card matching it can change happen in one database transaction, so a failure
   * part way never leaves a payment counted twice or not at all.
   */
  app.put('/v1/transactions/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    // `transfer` is optional: leaving it out keeps whatever was decided before.
    const t = transaction.extend({ transfer: z.boolean().optional() }).parse(req.body);
    await withTransaction(db, async (tx) => {
      const saved = await tx.query(
        `INSERT INTO transactions AS old
           (user_id, id, posted_on, kind, amount_cents, description, category, transfer, transfer_by_user)
         VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($8::boolean, false), coalesce($8::boolean, false))
         ON CONFLICT (user_id, id) DO UPDATE SET posted_on = excluded.posted_on, kind = excluded.kind,
           amount_cents = excluded.amount_cents, description = excluded.description, category = excluded.category,
           transfer = coalesce($8::boolean, old.transfer),
           transfer_by_user = old.transfer_by_user OR coalesce($8::boolean <> old.transfer, false)
         RETURNING transfer_by_user`,
        [req.userId, id, t.date, t.kind, t.cents, t.description, t.category, t.transfer ?? null],
      );
      // The edit may have changed whether this is a matching card payment, so work it out again.
      await unlink(tx, req.userId, id);
      if (!saved.rows[0].transfer_by_user) await matchCards(tx, req.userId);
    });
    return reply.code(204).send();
  });

  app.delete('/v1/transactions/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await db.query('DELETE FROM transactions WHERE user_id = $1 AND id = $2', [req.userId, id]);
    return reply.code(204).send();
  });
}
