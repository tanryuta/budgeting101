/** Input shapes shared by the routes. */
import { z } from 'zod';

export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const day = z.iso.date();
export const category = z.string().trim().min(1).max(40);
export const cents = z.number().int().min(-1e11).max(1e11).refine((n) => n !== 0, 'Amount cannot be zero');
export const transaction = z.object({
  date: day,
  kind: z.enum(['income', 'expense']),
  cents,
  description: z.string().trim().min(1).max(200),
  category,
});
