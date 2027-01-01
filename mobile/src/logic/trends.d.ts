import type { Item, MonthInput } from './finance';

export type TrendPoint = { k: number; value: number; lo: number; hi: number };
export type CategoryTrend = {
  cat: string; avg: number; now: number; slope: number; slopePct: number | null; t: number; clear: boolean;
  direction: 'rising' | 'falling' | 'steady'; last: TrendPoint; extra: number;
  budget: number | null; overMonths: number | null; crossesIn: number | null;
};
type Backtest = { h: number; n: number; mae: { same: number; mean: number; trend: number } | null; best: 'same' | 'mean' | 'trend' | null };
export type SpendingTrends = {
  yms: string[]; n: number; enough: boolean; h: number; cats: CategoryTrend[]; projected: TrendPoint[] | null;
  spend: { avg: number; now: number; slope: number; clear: boolean; backtest: Backtest; backtest3: Backtest } | null;
  income: { avg: number; slope: number; clear: boolean } | null;
};
export function spendingTrends(
  months: MonthInput[], catOf: (x: Item) => string,
  o: { lastYm?: string; budget?: Record<string, number>; now?: Record<string, number>; h?: number; win?: number },
): SpendingTrends;
export function trendBalance(start: number, income: number, gi: number, projected: TrendPoint[], trips?: number[]): number[];
