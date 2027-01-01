/** Read-only totals for the Summary and Plan screens. They read `monthly_totals`, not every transaction. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { findRecurring } from '../recurring.ts';
import { day, month } from '../shapes.ts';
import type { RouteContext } from './context.ts';

export function reportRoutes(app: FastifyInstance, { db, auth }: RouteContext) {
  /** One month's totals by category, the month before, and budgets. */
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

  /** Every month's totals by category, plus one month's income by source. */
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

  /**
   * Subscriptions and bills that repeat on a schedule, from the last 13 months of spending.
   * `today` is the phone's date, so "overdue" means the same thing wherever the server runs.
   */
  app.get('/v1/recurring', auth, async (req) => {
    const { today } = z.object({ today: day.default(() => new Date().toISOString().slice(0, 10)) }).parse(req.query);
    const found = await db.query(
      `SELECT posted_on AS date, amount_cents AS cents, description, category FROM transactions
       WHERE user_id = $1 AND kind = 'expense' AND NOT transfer
         AND posted_on > $2::date - interval '13 months' AND posted_on <= $2::date`,
      [req.userId, today],
    );
    const items = findRecurring(found.rows, today);
    return { items, monthlyCents: items.reduce((sum, r) => sum + r.monthlyCents, 0) };
  });
}
