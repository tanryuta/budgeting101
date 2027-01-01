import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z, ZodError } from 'zod';
import { checkPassword, hashPassword, startSession, tokenHash } from './auth.ts';
import { matchCards, unlink, unmatchedPayments } from './cards.ts';
import type { Db } from './db.ts';
import { addExtras, readSettings } from './extras.ts';
import { readStatement } from './logic.ts';
import { category, day, month, transaction } from './shapes.ts';

declare module 'fastify' {
  interface FastifyRequest {
    userId: number;
  }
}

const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200)),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
});
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
  category: category.optional(),
  month: month.optional(),
  q: z.string().trim().min(3, 'Type at least 3 characters').max(60).optional(),
});

const cursorOf = (r: { date: string; id: string }) => Buffer.from(`${r.date}|${r.id}`).toString('base64url');
function readCursor(cursor: string) {
  const [date, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  return z.tuple([day, z.uuid()]).parse([date, id]);
}

export function buildApp(db: Db, opts: { origins?: string[]; authLimit?: number; log?: boolean } = {}) {
  const app = Fastify({ logger: opts.log ?? false, bodyLimit: 2 * 1024 * 1024 });
  app.register(cors, { origin: opts.origins ?? false, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  app.decorateRequest('userId', 0);

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: err.issues[0].message });
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  async function signedIn(req: FastifyRequest) {
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const found = await db.query('SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()', [
      tokenHash(token),
    ]);
    if (!found.rowCount) throw Object.assign(new Error('Please sign in again'), { statusCode: 401 });
    req.userId = found.rows[0].user_id;
  }
  const auth = { preHandler: signedIn };

  app.register(async (api) => {
    // Password endpoints are limited per address to slow down guessing.
    await api.register(rateLimit, { max: opts.authLimit ?? 10, timeWindow: '1 minute' });
    const decoy = await hashPassword(randomUUID());

    api.post('/v1/auth/register', async (req, reply) => {
      const { email, password } = credentials.parse(req.body);
      const made = await db.query(
        'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id',
        [email, await hashPassword(password)],
      );
      if (!made.rowCount) return reply.code(409).send({ error: 'That email already has an account' });
      return reply.code(201).send({ token: await startSession(db, made.rows[0].id) });
    });

    api.post('/v1/auth/login', async (req, reply) => {
      const { email, password } = credentials.parse(req.body);
      const found = await db.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
      // Hash even when the email is unknown, so timing does not reveal which emails exist.
      const ok = await checkPassword(password, found.rows[0]?.password_hash ?? decoy);
      if (!ok || !found.rowCount) return reply.code(401).send({ error: 'Wrong email or password' });
      return { token: await startSession(db, found.rows[0].id) };
    });
  });

  app.post('/v1/auth/logout', auth, async (req, reply) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [
      tokenHash(req.headers.authorization!.replace(/^Bearer /, '')),
    ]);
    return reply.code(204).send();
  });

  app.delete('/v1/me', auth, async (req, reply) => {
    await db.query('DELETE FROM users WHERE id = $1', [req.userId]);
    return reply.code(204).send();
  });

  /** One month's totals by category, the month before, and budgets. Reads rollup rows only. */
  app.get('/v1/summary', auth, async (req) => {
    const m = `${z.object({ month }).parse(req.query).month}-01`;
    const [totals, budgets] = await Promise.all([
      db.query(
        `SELECT kind, category,
                coalesce(sum(total_cents) FILTER (WHERE month = $2), 0) AS cents,
                coalesce(sum(total_cents) FILTER (WHERE month < $2), 0) AS previous
         FROM monthly_totals
         WHERE user_id = $1 AND month IN ($2::date, ($2::date - interval '1 month')::date)
         GROUP BY kind, category ORDER BY cents DESC, category`,
        [req.userId, m],
      ),
      db.query('SELECT category, limit_cents AS cents FROM budgets WHERE user_id = $1', [req.userId]),
    ]);
    return { categories: totals.rows, budgets: budgets.rows };
  });

  /** Income and spending for up to the last 60 months that have data. */
  app.get('/v1/months', auth, async (req) => {
    const { last } = z.object({ last: z.coerce.number().int().min(1).max(60).default(12) }).parse(req.query);
    const found = await db.query(
      `SELECT to_char(month, 'YYYY-MM') AS ym,
              coalesce(sum(total_cents) FILTER (WHERE kind = 'income'), 0) AS income,
              coalesce(sum(total_cents) FILTER (WHERE kind = 'expense'), 0) AS expense
       FROM monthly_totals WHERE user_id = $1 GROUP BY month ORDER BY month DESC LIMIT $2`,
      [req.userId, last],
    );
    return { months: found.rows.reverse() };
  });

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

  /** Create or replace. Sending the same request twice leaves one transaction. */
  app.put('/v1/transactions/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    // `transfer` is optional: leaving it out keeps whatever was decided before.
    const t = transaction.extend({ transfer: z.boolean().optional() }).parse(req.body);
    const saved = await db.query(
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
    await unlink(db, req.userId, id);
    if (!saved.rows[0].transfer_by_user) await matchCards(db, req.userId);
    return reply.code(204).send();
  });

  app.delete('/v1/transactions/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await db.query('DELETE FROM transactions WHERE user_id = $1 AND id = $2', [req.userId, id]);
    return reply.code(204).send();
  });

  app.put('/v1/budgets/:category', auth, async (req, reply) => {
    const p = z.object({ category }).parse(req.params);
    const { cents: limit } = z.object({ cents: z.number().int().min(0).max(1e11) }).parse(req.body);
    if (limit === 0) await db.query('DELETE FROM budgets WHERE user_id = $1 AND category = $2', [req.userId, p.category]);
    else
      await db.query(
        `INSERT INTO budgets VALUES ($1, $2, $3)
         ON CONFLICT (user_id, category) DO UPDATE SET limit_cents = excluded.limit_cents`,
        [req.userId, p.category, limit],
      );
    return reply.code(204).send();
  });

  /** Bank statement import. With preview=true nothing is saved, so the user can review categories first. */
  app.post('/v1/import', auth, async (req, reply) => {
    const body = z
      .object({
        csv: z.string().min(1).max(1_500_000),
        preview: z.boolean().default(false),
        categories: z.record(z.string(), category).default({}),
      })
      .parse(req.body);
    const read = readStatement(body.csv, (await readSettings(db, req.userId)).categories);
    if (!read.rows.length && !read.receipts.length) return reply.code(422).send({ error: 'No transactions found in that file' });
    const rows = read.rows.map((r) => ({
      ...r,
      category: r.kind === 'expense' && Object.hasOwn(body.categories, r.merchant) ? body.categories[r.merchant] : r.category,
    }));
    const stats = { found: rows.length, skipped: read.skipped, duplicates: read.duplicates, transfers: read.transfers };
    if (body.preview) {
      const merchants = new Map<string, { merchant: string; category: string; kind: string; count: number; cents: number }>();
      for (const r of rows) {
        const m = merchants.get(r.merchant) ?? { merchant: r.merchant, category: r.category, kind: r.kind, count: 0, cents: 0 };
        m.count++;
        m.cents += r.cents;
        merchants.set(r.merchant, m);
      }
      return { ...stats, merchants: [...merchants.values()].sort((a, b) => b.cents - a.cents) };
    }
    // One statement for the whole file, however many rows it has.
    const saved = await db.query(
      `INSERT INTO transactions (user_id, id, posted_on, kind, amount_cents, description, category, import_key)
       SELECT $1, r.id, r.date, r.kind, r.cents, r.description, r.category, r.key
       FROM jsonb_to_recordset($2::jsonb)
         AS r(id uuid, date date, kind text, cents bigint, description text, category text, key text)
       ON CONFLICT (user_id, import_key) DO NOTHING`,
      [req.userId, JSON.stringify(rows.map((r) => ({ ...r, id: randomUUID() })))],
    );
    await db.query(
      `INSERT INTO card_receipts (user_id, key, posted_on, cents)
       SELECT $1, r.key, r.date, r.cents FROM jsonb_to_recordset($2::jsonb) AS r(key text, date date, cents bigint)
       WHERE r.cents > 0
       ON CONFLICT (user_id, key) DO NOTHING`,
      [req.userId, JSON.stringify(read.receipts)],
    );
    // Either statement can be imported first.
    const matched = await matchCards(db, req.userId);
    const unmatched = await unmatchedPayments(db, req.userId);
    return { ...stats, matched, unmatched, added: saved.rowCount, latestMonth: rows.map((r) => r.date.slice(0, 7)).sort().at(-1) };
  });

  addExtras(app, db, auth);
  return app;
}
