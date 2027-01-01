/** Per-user settings: categories, fixed or variable choices, and cash-flow starting figures. */
import type { Queryable } from './db.ts';
import { DEFAULT_CATEGORIES } from './logic.ts';

export type Settings = { categories: string[]; fixed: Record<string, boolean>; open: number; fund: number };

export async function readSettings(db: Queryable, userId: number): Promise<Settings> {
  const found = await db.query('SELECT data FROM settings WHERE user_id = $1', [userId]);
  return { categories: DEFAULT_CATEGORIES, fixed: {}, open: 0, fund: 0, ...found.rows[0]?.data };
}

/** Merges `patch` into the saved settings. Keys left out keep their saved values. */
export const saveSettings = (db: Queryable, userId: number, patch: Partial<Settings>) =>
  db.query(
    `INSERT INTO settings VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET data = settings.data || excluded.data`,
    [userId, JSON.stringify(patch)]
  );
