/** Spending trends and money advice, worked out from the monthly totals. */
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { askAdviser, type Adviser } from '../adviser.ts';
import { logic, type Month } from '../adviser-logic.ts';
import { HttpError } from '../errors.ts';
import { readSettings } from '../settings.ts';
import { month } from '../shapes.ts';
import type { RouteContext } from './context.ts';

const body = z.object({
  /** The month the forecast repeats; the trends use the months up to and including it. */
  month,
  /** Yearly growth rates in percent, as on the Forecast screen. */
  growth: z.object({ income: z.number().min(-50).max(50), expense: z.number().min(-50).max(50) }).default({ income: 2, expense: 3 }),
  /** false for the rule-based advice only, without calling the AI adviser. */
  ai: z.boolean().default(true),
});

const addMonths = (ym: string, k: number) => {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + m - 1 + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

export function adviceRoutes(app: FastifyInstance, { db, auth }: RouteContext, opts: { adviser?: Adviser | null; adviceLimit?: number }) {
  app.register(async (api) => {
    // Each AI answer costs money and takes a while, so each session gets a few an hour.
    await api.register(rateLimit, {
      max: opts.adviceLimit ?? 20,
      timeWindow: '1 hour',
      keyGenerator: (req) => req.headers.authorization ?? req.ip,
      errorResponseBuilder: (_req, ctx) =>
        new HttpError(429, `You've asked for advice a lot in the last hour. Try again in ${Math.ceil(ctx.ttl / 60_000)} minutes.`),
    });

    api.post('/v1/advice', auth, async (req) => {
      const b = body.parse(req.body);
      const [rows, budgets, trips, settings] = await Promise.all([
        db.query(
          `SELECT to_char(month, 'YYYY-MM') AS ym, kind, category, total_cents AS cents
           FROM monthly_totals WHERE user_id = $1 AND month <= $2::date ORDER BY month`,
          [req.userId, `${b.month}-01`],
        ),
        db.query('SELECT category, limit_cents AS cents FROM budgets WHERE user_id = $1', [req.userId]),
        db.query('SELECT data FROM trips WHERE user_id = $1', [req.userId]),
        readSettings(db, req.userId),
      ]);
      const byYm = new Map<string, Month>();
      for (const r of rows.rows) {
        let m = byYm.get(r.ym);
        if (!m) byYm.set(r.ym, (m = { ym: r.ym, id: r.ym, name: r.ym, income: [], expenses: [] }));
        (r.kind === 'income' ? m.income : m.expenses).push({ amt: Number(r.cents) / 100, cat: r.category });
      }
      const months = [...byYm.values()];
      const picked = byYm.get(b.month);
      if (!picked) throw new HttpError(422, 'There are no transactions in that month');
      const budget = Object.fromEntries(budgets.rows.map((r) => [r.category, Number(r.cents) / 100]));
      const now: Record<string, number> = {};
      for (const x of picked.expenses) now[x.cat] = (now[x.cat] ?? 0) + x.amt;
      const income = picked.income.reduce((s, x) => s + x.amt, 0);
      const spending = picked.expenses.reduce((s, x) => s + x.amt, 0);

      const trends = logic.spendingTrends(months, { lastYm: b.month, budget, now, h: 12 });
      if (!trends.enough) throw new HttpError(422, 'Advice needs at least 3 months of transactions');
      // The same steps as the Forecast screen: start from the month's closing balance, take trips out.
      const yms = Array.from({ length: 12 }, (_, i) => addMonths(b.month, i + 1));
      const out = logic.tripOutflows(trips.rows.map((t) => t.data), yms);
      const start = logic.cashFlow(months, settings.open, settings.fixed).find((r) => r.ym === b.month)?.close ?? 0;
      const repeat = logic.series(income, spending, b.growth.income, b.growth.expense, 12, start, out);
      const trend = logic.trendBalance(start, income, b.growth.income, trends.projected, out);
      const below = trend.findIndex((v) => v < 0);
      const facts = logic.adviceFacts(trends, {
        ym: b.month,
        income,
        spending,
        fund: settings.fund,
        balanceRepeat: repeat[11],
        balanceTrend: trend[11],
        belowZeroTrend: below >= 0 ? yms[below] : null,
      });
      const rules = logic.ruleAdvice(facts).map((r) => ({ title: r.title, detail: r.detail, category: r.category, monthly: null, yearly: r.saving }));
      const fallback = (reason: string) => ({ source: 'rules' as const, reason, summary: null, advice: rules, facts });

      if (!b.ai) return fallback('not-asked');
      if (!opts.adviser) return fallback('not-configured');
      const ai = await askAdviser(opts.adviser, facts, req.log);
      if (!ai.ok) return fallback(ai.reason);
      return {
        source: 'claude' as const,
        model: opts.adviser.model,
        summary: ai.checked.summary,
        advice: ai.checked.advice.map((a) => ({ ...a, yearly: null })),
        dropped: ai.checked.dropped.length,
        facts,
      };
    });
  });
}
