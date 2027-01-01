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

export type FlowMonth = MonthInput & { id: string; name: string };
export type CashRow = {
  ym: string; name: string; open: number; inflow: number; outflow: number; fixed: number; variable: number;
  net: number; close: number; byCat: Record<string, number>; rate: number | null; fixedShare: number | null;
};
export function isFixed(cat: string, over?: Record<string, boolean>): boolean;
export function cashFlow(months: FlowMonth[], open: number, catOf: (x: Item) => string, over?: Record<string, boolean>): CashRow[];
export function runway(fund: number, row?: { outflow: number; fixed?: number }): { all: number | null; fixed: number | null };
export type FlowNode = { name: string; v: number; bal?: number };
export function flowNodes(income: { name: string; amt: number }[], byCat: Record<string, number>): { left: FlowNode[]; right: FlowNode[]; total: number };

export type TripData = {
  name: string; dest: string; from: string; to: string; depart: string; ret: string; people: number;
  saved: number; quote: number; rt: boolean; lines: Record<string, { p?: number; a?: number }>; log: { d: string; p: number }[];
};
export const TRIP_LINES: [string, string][];
export function tripCalc(t: TripData, today: string | null, monthlyNet: number): {
  plan: number; actual: number; variance: number; days: number | null; perDay: number | null; perPerson: number | null;
  toSave: number; monthsLeft: number | null; perMonth: number | null; daysOut: number | null; share: number | null; fits: boolean | null;
};
export function tripOutflows(trips: TripData[], yms: string[]): number[];
export function fitFareModel(fares: unknown): unknown;
export function fareRef(fares: unknown, airports: unknown, from: string, to: string, depart: string, model: unknown):
  { kind: 'none' | 'route' | 'estimate'; avg: number; miles: number; lo: number; hi: number; min: number; max: number; n: number; intl?: boolean; missing?: string | null };
export function fareVerdict(quote: number, roundTrip: boolean, ref: unknown, daysOut: number | null, intl: boolean):
  { level: 'good' | 'fair' | 'high'; ratio: number; typical: number; target: number; text: string; confidence: string } | null;
export function priceLog(log: { d: string; p: number }[]): { lowest: { d: string; p: number }; change: number; n: number } | null;
