export const money = (cents: number, showCents = true) =>
  (cents < 0 ? '−$' : '$') +
  (Math.abs(cents) / 100).toLocaleString('en-CA', {
    minimumFractionDigits: showCents ? 2 : 0,
    maximumFractionDigits: showCents ? 2 : 0,
  });

/** "1,234.5" to 123450. Returns null for anything that is not a plain amount. */
export function toCents(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '');
  if (!/^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const thisMonth = () => isoDay(new Date()).slice(0, 7);
export function addMonths(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number);
  return isoDay(new Date(y, m - 1 + n, 1)).slice(0, 7);
}
export function addDays(day: string, n: number) {
  const [y, m, d] = day.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + n));
}
export const monthName = (ym: string, month: 'long' | 'short' = 'long') => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-CA', month === 'long' ? { month, year: 'numeric' } : { month });
};
export const dayName = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
};
/** 'YYYY-MM-DD' as a local date, for the calendar picker. */
export const dayDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const longDay = (day: string) =>
  dayDate(day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
