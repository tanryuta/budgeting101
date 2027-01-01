/** Per-user settings: categories, fixed or variable choices, and cash-flow starting figures. */
import type { Queryable } from './db.ts';
import { DEFAULT_CATEGORIES } from './logic.ts';

export type Settings = {
  categories: string[];
  /** Categories counted as fixed costs (rent) rather than variable ones (food), by name. */
  fixed: Record<string, boolean>;
  /** Cash flow's opening balance and the emergency fund target, in dollars. */
  open: number;
  fund: number;
  /**
   * Built-in categories the user renamed, original name to current name, such as
   * { "Food": "Groceries" }. Imports use it so the built-in merchant rules keep working.
   */
  aliases: Record<string, string>;
};

export async function readSettings(db: Queryable, userId: number): Promise<Settings> {
  const found = await db.query('SELECT data FROM settings WHERE user_id = $1', [userId]);
  return { categories: DEFAULT_CATEGORIES, fixed: {}, open: 0, fund: 0, aliases: {}, ...found.rows[0]?.data };
}

/**
 * Reads the settings and locks them until the transaction `tx` ends, so two changes to the category
 * list made at the same moment cannot overwrite each other.
 */
export async function lockSettings(tx: Queryable, userId: number) {
  await tx.query("INSERT INTO settings VALUES ($1, '{}') ON CONFLICT (user_id) DO NOTHING", [userId]);
  await tx.query('SELECT 1 FROM settings WHERE user_id = $1 FOR UPDATE', [userId]);
  return readSettings(tx, userId);
}

/** Merges `patch` into the saved settings. Keys left out keep their saved values. */
export const saveSettings = (db: Queryable, userId: number, patch: Partial<Settings>) =>
  db.query(
    `INSERT INTO settings VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET data = settings.data || excluded.data`,
    [userId, JSON.stringify(patch)]
  );

/**
 * The category list the import rules understand (renamed built-ins under their original names),
 * and a function that turns a rule's answer back into the user's current name.
 */
export function importCategories({ categories, aliases }: Settings) {
  const original = new Map(Object.entries(aliases).map(([from, to]) => [to, from]));
  return {
    names: categories.map((c) => original.get(c) ?? c),
    current: (name: string) => aliases[name] ?? name,
  };
}
