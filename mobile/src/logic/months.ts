import type { FlowMonth } from './finance';
import { monthName } from './format';

export type Rollup = {
  rows: { ym: string; kind: string; category: string; cents: number }[];
  sources: { name: string; cents: number }[];
};

/** The server's monthly totals in the shape the web app's finance functions take (dollars). */
export function toMonths(rows: Rollup['rows']): FlowMonth[] {
  const months = new Map<string, FlowMonth>();
  for (const r of rows) {
    let m = months.get(r.ym);
    if (!m) months.set(r.ym, (m = { id: r.ym, ym: r.ym, name: monthName(r.ym), income: [], expenses: [] }));
    (r.kind === 'income' ? m.income : m.expenses).push({ amt: r.cents / 100, cat: r.category });
  }
  return [...months.values()].sort((a, b) => a.ym.localeCompare(b.ym));
}
