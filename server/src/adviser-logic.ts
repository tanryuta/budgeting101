/**
 * The web app's forecast, trend and adviser code (js/finance.js, js/trends.js, js/advisor.js), run
 * unchanged on the server, so the API's advice uses exactly the numbers the app shows.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file: string) => readFileSync(new URL(`../../js/${file}`, import.meta.url), 'utf8');
function between(text: string, start: string, end: string) {
  const a = text.indexOf(start);
  const b = text.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`The web app's code no longer has the ${start} markers`);
  return text.slice(a, b);
}

const ctx = vm.createContext({});
vm.runInContext(
  [
    between(read('finance.js'), '/* finance-logic:start', '/* finance-logic:end'),
    between(read('trends.js'), '/* trend-logic:start', '/* trend-logic:end'),
    between(read('advisor.js'), '/* advisor-logic:start', '/* advisor-logic:end'),
  ].join('\n'),
  ctx,
);

export type Item = { amt: number; cat: string };
export type Month = { ym: string; id: string; name: string; income: Item[]; expenses: Item[] };
export type Trip = { depart: string; lines: Record<string, { p?: number; a?: number }> };
export type Facts = { categories: { category: string }[] } & Record<string, unknown>;
export type RuleAdvice = { rule: string; title: string; detail: string; category: string | null; saving: number | null };
export type Checked = {
  ok: boolean;
  summary: string;
  advice: { title: string; detail: string; category: string | null; monthly: number | null }[];
  dropped: { title: string; unknown: (number | string)[] }[];
};
type Trends = { enough: boolean; h: number; projected: { value: number }[] } & Record<string, unknown>;

// Results made inside the sandbox are copied out, so they behave like ordinary objects here.
const out = <T>(v: unknown): T => JSON.parse(JSON.stringify(v));
const fn = (name: string) => ctx[name] as (...args: unknown[]) => unknown;

export const logic = {
  cashFlow: (months: Month[], open: number, fixed: Record<string, boolean>) =>
    out<{ ym: string; close: number }[]>(fn('cashFlow')(months, open, (x: Item) => x.cat, fixed)),
  series: (inc: number, exp: number, gi: number, ge: number, n: number, start: number, trips: number[]) =>
    out<number[]>(fn('series')(inc, exp, gi, ge, n, start, trips)),
  tripOutflows: (trips: Trip[], yms: string[]) => out<number[]>(fn('tripOutflows')(trips, yms)),
  spendingTrends: (months: Month[], o: { lastYm: string; budget: Record<string, number>; now: Record<string, number>; h: number }) =>
    out<Trends>(fn('spendingTrends')(months, (x: Item) => x.cat, o)),
  trendBalance: (start: number, income: number, gi: number, projected: Trends['projected'], trips: number[]) =>
    out<number[]>(fn('trendBalance')(start, income, gi, projected, trips)),
  adviceFacts: (t: Trends, c: object) => out<Facts>(fn('adviceFacts')(t, c)),
  ruleAdvice: (f: Facts) => out<RuleAdvice[]>(fn('ruleAdvice')(f)),
  adviceRequest: (f: Facts) => out<{ system: string; user: string }>(fn('adviceRequest')(f)),
  checkAdvice: (reply: unknown, f: Facts) => out<Checked>(fn('checkAdvice')(reply, f)),
  schema: out<Record<string, unknown>>(ctx.ADVICE_SCHEMA),
};
