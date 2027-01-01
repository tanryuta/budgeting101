/**
 * Whether this month's spending in a category is heading over its budget.
 *
 * Variable spending (food, transport) is projected in a straight line: $120 by day 10 of a 30-day
 * month is on pace for $360. Fixed costs (rent, phone) are paid once, so projecting them would be
 * wrong: $1,500 rent on day 1 is not on pace for $45,000. Those get no projection. Which categories are
 * fixed is the same choice the Cash flow screen uses (isFixed in finance.js).
 */

export type Pace = { projectedCents: number; over: boolean };

/** Fewer days than this is too little to project from. */
export const MIN_DAYS = 5;

export function budgetPace(p: { spentCents: number; budgetCents: number; day: number; daysInMonth: number; fixed: boolean }): Pace | null {
  if (p.fixed || p.budgetCents <= 0 || p.day < MIN_DAYS || p.day >= p.daysInMonth) return null;
  // Already over: the budget line says so, and a projection adds nothing.
  if (p.spentCents > p.budgetCents) return null;
  const projectedCents = Math.round((p.spentCents / p.day) * p.daysInMonth);
  return { projectedCents, over: projectedCents > p.budgetCents };
}

/** Day of the month and the month's length, for 'YYYY-MM' today, or null for any other month. */
export function monthProgress(month: string, today: Date): { day: number; daysInMonth: number } | null {
  const [y, m] = month.split('-').map(Number);
  if (today.getFullYear() !== y || today.getMonth() + 1 !== m) return null;
  return { day: today.getDate(), daysInMonth: new Date(y, m, 0).getDate() };
}
