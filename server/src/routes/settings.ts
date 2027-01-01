/** Settings, categories and budgets: the small per-user choices that shape every screen. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTransaction } from '../db.ts';
import { HttpError } from '../errors.ts';
import { lockSettings, readSettings, saveSettings } from '../settings.ts';
import { DEFAULT_CATEGORIES } from '../logic.ts';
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
const FIXED = ['Other', 'Income'];
// Built-in categories counted as fixed costs unless the user says otherwise. The same list as
// FIXED_DEFAULT in js/finance.js, which the web app and the phone use; a test checks they match.
export const FIXED_BY_DEFAULT = ['Rent & fees', 'Utilities', 'Subscriptions', 'Credit card'];
const newName = z.object({ name: z.string().trim().min(1).max(24) });

/** Throws if `name` is reserved or already used (ignoring case). `except` is a name it may replace. */
function checkFree(categories: string[], name: string, except?: string) {
  const taken = [...RESERVED, ...categories.filter((c) => c !== except).map((c) => c.toLowerCase())];
  if (taken.includes(name.toLowerCase())) throw new HttpError(409, 'That category already exists');
}

export function settingsRoutes(app: FastifyInstance, { db, auth }: RouteContext) {
  app.get('/v1/settings', auth, async (req) => readSettings(db, req.userId));

  app.patch('/v1/settings', auth, async (req, reply) => {
    await saveSettings(db, req.userId, settingsPatch.parse(req.body));
    return reply.code(204).send();
  });

  app.post('/v1/categories', auth, async (req, reply) => {
    const { name } = newName.parse(req.body);
    await withTransaction(db, async (tx) => {
      const { categories, aliases } = await lockSettings(tx, req.userId);
      checkFree(categories, name);
      if (categories.length >= MAX_CATEGORIES) throw new HttpError(400, 'That is the most categories you can have');
      // A built-in name that was renamed away, added back, gets its import rules back.
      const { [name]: _, ...rest } = aliases;
      // "Other" stays last.
      await saveSettings(tx, req.userId, { categories: [...categories.filter((c) => c !== 'Other'), name, 'Other'], aliases: rest });
    });
    return reply.code(204).send();
  });

  /**
   * Renames a category everywhere it is used: the list, its transactions, its budget and its fixed
   * or variable choice, in one transaction. Monthly totals follow through the database triggers.
   */
  app.patch('/v1/categories/:name', auth, async (req, reply) => {
    const { name: from } = z.object({ name: category }).parse(req.params);
    const { name: to } = newName.parse(req.body);
    if (FIXED.includes(from)) throw new HttpError(400, `${from} cannot be renamed`);
    await withTransaction(db, async (tx) => {
      const s = await lockSettings(tx, req.userId);
      if (!s.categories.includes(from)) throw new HttpError(404, 'There is no category with that name');
      checkFree(s.categories, to, from);
      // Aliases only matter for built-in names, because only those have import rules.
      const original = Object.keys(s.aliases).find((k) => s.aliases[k] === from) ?? from;
      const { [original]: _, [to]: __, ...aliases } = s.aliases;
      if (original !== to && DEFAULT_CATEGORIES.includes(original)) aliases[original] = to;
      // Fixed or variable follows the category. A built-in's default is decided by its name, so it is
      // written down under the new name, or renaming rent would turn it into variable spending.
      const { [from]: chosen, ...fixed } = s.fixed;
      fixed[to] = chosen ?? FIXED_BY_DEFAULT.includes(from);
      await saveSettings(tx, req.userId, {
        categories: s.categories.map((c) => (c === from ? to : c)),
        aliases,
        fixed,
      });
      await tx.query("UPDATE transactions SET category = $3 WHERE user_id = $1 AND category = $2 AND kind = 'expense'", [
        req.userId,
        from,
        to,
      ]);
      // A budget left over under the new name (from a category removed long ago) gives way.
      await tx.query('DELETE FROM budgets WHERE user_id = $1 AND category = $2', [req.userId, to]);
      await tx.query('UPDATE budgets SET category = $3 WHERE user_id = $1 AND category = $2', [req.userId, from, to]);
    });
    return reply.code(204).send();
  });

  /** Removing a category moves its spending to Other and drops its budget, all at once. */
  app.delete('/v1/categories/:name', auth, async (req, reply) => {
    const { name } = z.object({ name: category }).parse(req.params);
    if (FIXED.includes(name)) throw new HttpError(400, `${name} cannot be removed`);
    await withTransaction(db, async (tx) => {
      const { categories, aliases } = await lockSettings(tx, req.userId);
      await saveSettings(tx, req.userId, {
        categories: categories.filter((c) => c !== name),
        aliases: Object.fromEntries(Object.entries(aliases).filter(([, to]) => to !== name)),
      });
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
