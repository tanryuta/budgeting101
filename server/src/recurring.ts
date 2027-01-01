/**
 * Finds regular payments (subscriptions, rent, phone and utility bills) in a list of transactions.
 *
 * The idea: group charges by merchant, then keep the groups whose charges arrive on a steady
 * schedule. It is a heuristic, so the rules are kept few and explainable:
 *
 * 1. Merchant: the description without numbers, punctuation and banking words, first two words.
 *    "NETFLIX.COM 866-579-7172" and "Netflix.com #4410" are both "netflix".
 * 2. Schedule: the typical (median) gap between charges must be about a week, two weeks, a month or
 *    a year, and most gaps must be close to it. One late or missed charge does not break it.
 * 3. At least three charges (two for yearly ones, which have had fewer chances to repeat).
 *
 * The amount does not have to be the same each time, because a hydro bill is regular but varies.
 * `varies` says whether it does, so the app can say "about $84".
 */

export type Charge = { date: string; cents: number; description: string; category: string };

export type Cadence = 'weekly' | 'every 2 weeks' | 'monthly' | 'yearly';

export type Recurring = {
  name: string;
  category: string;
  cadence: Cadence;
  /** The usual amount (median of the charges). */
  typicalCents: number;
  /** What it costs per month on average, for comparing a yearly fee with a monthly one. */
  monthlyCents: number;
  /** True when charges differ by more than 10% from the usual amount. */
  varies: boolean;
  count: number;
  lastDate: string;
  /** When the next charge should arrive if the schedule holds. */
  nextDate: string;
};

const DAY = 86_400_000;
const AVERAGE_MONTH = 365.25 / 12;

/** Each schedule's usual gap in days, and how far a gap may be from it and still count. */
const SCHEDULES: { cadence: Cadence; days: number; slack: number }[] = [
  { cadence: 'weekly', days: 7, slack: 1 },
  { cadence: 'every 2 weeks', days: 14, slack: 2 },
  { cadence: 'monthly', days: AVERAGE_MONTH, slack: 4 },
  { cadence: 'yearly', days: 365.25, slack: 15 },
];

// Words that describe how a payment was made, not who it went to.
const NOISE = new Set([
  'pos', 'purchase', 'debit', 'visa', 'mastercard', 'amex', 'payment', 'pmt', 'preauthorized', 'pre', 'auth',
  'pad', 'recurring', 'bill', 'online', 'www', 'com', 'ca', 'net', 'inc', 'ltd', 'llc', 'the', 'card', 'interac',
]);

/** The merchant part of a bank description, lower case. Empty when nothing is left. */
export function merchantKey(description: string) {
  const words = description
    .toLowerCase()
    .replace(/[^a-z\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !NOISE.has(w));
  return words.slice(0, 2).join(' ');
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const title = (key: string) => key.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** The same day a number of months later, moved back to the month's last day if it has fewer days. */
function addMonths(day: string, months: number) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return toDay(Date.UTC(y, m - 1 + months, Math.min(d, last)));
}

/**
 * The regular payments in `charges` (expenses only, transfers already left out), biggest monthly
 * cost first. Groups whose last charge is overdue by more than half a gap are left out, because the
 * subscription was probably cancelled. `today` is passed in so results do not depend on the clock.
 */
export function findRecurring(charges: Charge[], today: string): Recurring[] {
  const groups = new Map<string, Charge[]>();
  for (const c of charges) {
    if (c.cents <= 0) continue; // refunds
    const key = merchantKey(c.description);
    if (key) groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  const found: Recurring[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const gaps = list.slice(1).map((c, i) => (toTime(c.date) - toTime(list[i].date)) / DAY);
    if (!gaps.length) continue;
    const gap = median(gaps);
    const schedule = SCHEDULES.find((s) => Math.abs(gap - s.days) <= s.slack);
    if (!schedule || list.length < (schedule.cadence === 'yearly' ? 2 : 3)) continue;
    // Most gaps must fit the schedule. A gap of two periods is one missed or merged charge: allowed.
    const fits = gaps.filter((g) => [1, 2].some((n) => Math.abs(g - n * schedule.days) <= schedule.slack * n));
    if (fits.length < gaps.length * 0.75) continue;

    const last = list.at(-1)!;
    const nextDate =
      schedule.cadence === 'monthly' ? addMonths(last.date, 1)
      : schedule.cadence === 'yearly' ? addMonths(last.date, 12)
      : toDay(toTime(last.date) + schedule.days * DAY);
    const overdue = (toTime(today) - toTime(nextDate)) / DAY;
    if (overdue > schedule.days / 2) continue;

    const typical = Math.round(median(list.map((c) => c.cents)));
    found.push({
      name: title(key),
      category: last.category,
      cadence: schedule.cadence,
      typicalCents: typical,
      monthlyCents: Math.round((typical * AVERAGE_MONTH) / schedule.days),
      varies: list.some((c) => Math.abs(c.cents - typical) > typical * 0.1),
      count: list.length,
      lastDate: last.date,
      nextDate,
    });
  }
  return found.sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name));
}
