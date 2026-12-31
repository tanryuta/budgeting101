export type Item = { amt: number; cat?: string };
export type MonthInput = { ym: string; income: Item[]; expenses: Item[] };
export function series(inc: number, exp: number, gi: number, ge: number, n: number, balance: number, extra?: number[]): number[];
export function netHistory(months: MonthInput[], lastYm?: string): { ym: string; inc: number; exp: number; net: number }[];
export function backtest(hist: ReturnType<typeof netHistory>, gi: number, ge: number): { n: number; mae: number | null; rmse: number | null };
export function forecastBand(base: number[], rmse: number): { lo: number; hi: number }[];
export function whatIf(
  income: Item[], expenses: Item[], catOf: (x: Item) => string, rentCategory: string,
  change: { inc: number; rent: number; other: number },
): { inc: number; rent: number; other: number; exp: number; net: number; rate: number | null };
