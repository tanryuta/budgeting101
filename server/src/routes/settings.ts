/** Settings, categories and budgets: the small per-user choices that shape every screen. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTransaction } from '../db.ts';
import { HttpError } from '../errors.ts';
import { readSettings, saveSettings } from '../settings.ts';
import { category } from '../shapes.ts';
import type { RouteContext } from './context.ts';

export const money = z.number().min(0).max(1e9);
export const settingsPatch = z.object({
  open: z.number().min(-1e9).max(1e9).optional(),
  fund: money.optional(),
  fixed: z.record(category, z.boolean()).optional(),
});
/** Names that would be confused with the screens' own rows. */
const RESERVED = ['income', 'total', 'all'];
const MAX_CATEGORIES = 40;

export function settingsRoutes(app: FastifyInstance, { db, auth }: RouteContext) {
  app.get('/v1/settings', auth, async (req) => readSettings(db, req.userId));

  app.patch('/v1/settings', auth, async (req, reply) => {
    await saveSettings(db, req.userId, settingsPatch.parse(req.body));
    return reply.code(204).send();
  });

  app.post('/v1/categories', auth, async (req, reply) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(24) }).parse(req.body);
    const { categories } = await readSettings(db, req.userId);
    if ([...RESERVED, ...categories.map((c) => c.toLowerCase())].includes(name.toLowerCase()))
      throw new HttpError(409, 'That category already exists');
    if (categories.length >= MAX_CATEGORIES) throw new HttpError(400, 'That is the most categories you can have');
    // "Other" stays last.
    await saveSettings(db, req.userId, { categories: [...categories.filter((c) => c !== 'Other'), name, 'Other'] });
    return reply.code(204).send();
  });

  /** Removing a category moves its spending to Other and drops its budget, all at once. */
  app.delete('/v1/categories/:name', auth, async (req, reply) => {
    const { name } = z.object({ name: category }).parse(req.params);
    if (name === 'Other' || name === 'Income') throw new HttpError(400, `${name} cannot be removed`);
    await withTransaction(db, async (tx) => {
      const { categories } = await readSettings(tx, req.userId);
      await saveSettings(tx, req.userId, { categories: categories.filter((c) => c !== name) });
      await tx.query(
        "UPDATE transactions SET category = 'Other' WHERE user_id = $1 AND category = $2 AND kind = 'expense'",
        [req.userId, name],
      );
      await tx.query('DELETE FROM budgets WHERE user_id = $1 AND category = $2', [req.userId, name]);
    });
    return reply.code(204).send();
  });

  /** Sets a monthly limit. A limit of 0 removes the budget. */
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
}
