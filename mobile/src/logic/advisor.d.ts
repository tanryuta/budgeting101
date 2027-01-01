import type { SpendingTrends } from './trends';

export type AdviceFacts = Record<string, unknown> & { categories: { category: string }[] };
export function adviceFacts(
  t: SpendingTrends,
  c: { ym: string; income: number; spending: number; fund: number; balanceRepeat: number; balanceTrend: number; belowZeroTrend: string | null },
): AdviceFacts;
export function ruleAdvice(f: AdviceFacts, max?: number): { rule: string; title: string; detail: string; category: string | null; saving: number | null }[];
