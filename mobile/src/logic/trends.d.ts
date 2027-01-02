import type { Item, MonthInput } from './finance';

export type TrendPoint = { k: number; value: number; lo: number; hi: number };
export type CategoryTrend = {
  cat: string; avg: number; now: number; slope: number; slopeUsed: number; model: string; slopePct: number | null; t: number; clear: boolean;
  direction: 'rising' | 'falling' | 'steady'; last: TrendPoint; extra: number;
  budget: number | null; overMonths: number | null; crossesIn: number | null;
};
type Backtest = {
  h: number; n: number;
  mae: { tuned: number; same: number; mean: number; trend: number } | null;
  best: 'tuned' | 'same' | 'mean' | 'trend' | null;
};
/** How much of each trend the projection keeps, chosen on the user's own months (js/trends.js, pickCandidate). */
export type TrendModel = {
  cand: 'last' | 'flat' | number; name: string; perCategory: boolean; shrink: number; scored: number;
  candidates: { name: string; mae: number | null }[];
};
export type SpendingTrends = {
  yms: string[]; n: number; enough: boolean; h: number; cats: CategoryTrend[]; projected: TrendPoint[] | null;
  model?: TrendModel;
  spend: { avg: number; now: number; slope: number; clear: boolean; backtest: Backtest; backtest3: Backtest } | null;
  income: { avg: number; slope: number; clear: boolean } | null;
};
export function spendingTrends(
  months: MonthInput[], catOf: (x: Item) => string,
  o: { lastYm?: string; budget?: Record<string, number>; now?: Record<string, number>; h?: number; win?: number },
): SpendingTrends;
export function trendBalance(start: number, income: number, gi: number, projected: TrendPoint[], trips?: number[]): number[];
