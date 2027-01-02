import Slider from '@react-native-community/slider';
import { useState, type ReactNode } from 'react';
import { Text, TextInput, View, useWindowDimensions } from 'react-native';
import Svg, { Line, Polygon, Polyline, Rect } from 'react-native-svg';
import { request } from '../data/api';
import { useLoad } from '../data/useLoad';
import { useSettings } from '../data/useSettings';
import { backtest, cashFlow, forecastBand, netHistory, series, tripOutflows, whatIf, type TripData } from '../logic/finance';
import { adviceFacts, ruleAdvice } from '../logic/advisor';
import { toMonths, type Rollup } from '../logic/months';
import { spendingTrends, trendBalance } from '../logic/trends';
import { money, monthName, thisMonth, addMonths } from '../logic/format';
import { clampPct, pctForAmount } from '../logic/whatif';
import { Button, Card, Message, Row, Screen, s, useFieldLook } from '../ui/kit';
import { useTheme } from '../ui/theme';

type Month = { ym: string; income: number; expense: number };
type Summary = { categories: { kind: string; category: string; cents: number }[]; budgets: { category: string; cents: number }[] };
type Tip = { title: string; detail: string; category: string | null };
/** POST /v1/advice: Claude's checked suggestions, or the rules when the server has no key or the reply failed its checks. */
type AiAdvice = { source: 'claude' | 'rules'; reason?: string; summary: string | null; advice: Tip[] };
const WHY_RULES: Record<string, string> = {
  'not-configured': 'The server has no AI key set up, so these come from the built-in rules.',
  unavailable: "The AI adviser couldn't be reached, so these come from the built-in rules.",
};
const GROWTH = { income: 2, expense: 3 }; // yearly %, the web app's defaults
const KEYS = [['inc', 'Income'], ['rent', 'Rent & fees'], ['other', 'Other spending']] as const;
type Key = (typeof KEYS)[number][0];

/** A text box that shows `value` until the user is typing in it. */
function NumberBox({ label, value, onValue, disabled }: { label: string; value: string; onValue: (n: number) => void; disabled?: boolean }) {
  const c = useTheme();
  const look = useFieldLook();
  const [draft, setDraft] = useState<string>();
  return (
    <TextInput accessibilityLabel={label} editable={!disabled} value={draft ?? value} keyboardType="numbers-and-punctuation"
      onFocus={() => setDraft(value)} onBlur={() => setDraft(undefined)}
      onChangeText={(t) => {
        setDraft(t);
        const n = Number(t.replace(/[$,%\s]/g, ''));
        if (t.trim() && Number.isFinite(n)) onValue(n);
      }}
      style={[s.field, look, { flex: 1, minWidth: 0, width: 0, color: disabled ? c.sub : c.text, textAlign: 'right' }]} />
  );
}

export default function ForecastScreen({ above }: { above?: ReactNode }) {
  const c = useTheme();
  const width = Math.min(useWindowDimensions().width, 500) - 64;
  const [change, setChange] = useState({ inc: 0, rent: 0, other: 0 });
  const [ai, setAi] = useState<{ busy?: boolean; result?: AiAdvice; error?: string; month?: string }>({});
  const history = useLoad<{ months: Month[] }>('/v1/months?last=24');
  // Forecast from the last full month if there is one, since this month is usually incomplete.
  const months = history.data?.months ?? [];
  const full = months.filter((m) => m.ym < thisMonth());
  const base = full.at(-1) ?? months.at(-1);
  const detail = useLoad<Summary>(`/v1/summary?month=${base?.ym ?? thisMonth()}`);

  const settings = useSettings();
  const rollup = useLoad<Rollup>(`/v1/rollup?month=${thisMonth()}`);
  const trips = useLoad<{ trips: { data: TripData }[] }>('/v1/trips');

  if (!base || !detail.data) {
    return (
      <Screen title="Forecast" above={above} onRefresh={history.reload}>
        <Message text={history.error ?? detail.error} tone="red" />
        <Message text={history.data && !base ? 'Add some transactions to see a forecast' : 'Loading…'} />
      </Screen>
    );
  }

  const items = detail.data.categories.map((r) => ({ kind: r.kind, amt: r.cents / 100, cat: r.category }));
  const income = items.filter((i) => i.kind === 'income');
  const expenses = items.filter((i) => i.kind === 'expense');
  const now = whatIf(income, expenses, (x) => x.cat!, 'Rent & fees', { inc: 0, rent: 0, other: 0 });
  const then = whatIf(income, expenses, (x) => x.cat!, 'Rent & fees', change);
  // Start from the Cash flow closing balance of the repeated month, and take out trips in their departure month.
  const start = cashFlow(toMonths(rollup.data?.rows ?? []), settings.open, (x) => x.cat!).find((r) => r.ym === base.ym)?.close ?? 0;
  const oneOff = tripOutflows((trips.data?.trips ?? []).map((t) => t.data), Array.from({ length: 12 }, (_, i) => addMonths(base.ym, i + 1)));
  const plan = series(now.inc, now.exp, GROWTH.income, GROWTH.expense, 12, start, oneOff);
  const alt = series(then.inc, then.exp, GROWTH.income, GROWTH.expense, 12, start, oneOff);
  const hist = netHistory((full.length ? full : months).map((m) => ({ ym: m.ym, income: [{ amt: m.income / 100 }], expenses: [{ amt: m.expense / 100 }] })));
  const test = backtest(hist, GROWTH.income, GROWTH.expense);
  const band = test.n >= 3 ? forecastBand(plan, test.rmse!) : null;
  // If spending keeps following each category's trend (js/trends.js), with income as above.
  const budget = Object.fromEntries((detail.data.budgets ?? []).map((b) => [b.category, b.cents / 100]));
  const nowByCat = Object.fromEntries(expenses.map((e) => [e.cat, e.amt]));
  const trends = spendingTrends(toMonths(rollup.data?.rows ?? []), (x) => x.cat!, { lastYm: base.ym, budget, now: nowByCat, h: 12 });
  const trendPath = trends.enough && trends.projected ? trendBalance(start, now.inc, GROWTH.income, trends.projected, oneOff) : null;
  const below = trendPath ? trendPath.findIndex((v) => v < 0) : -1;
  const tips: Tip[] = trendPath
    ? ruleAdvice(adviceFacts(trends, {
        ym: base.ym, income: now.inc, spending: now.exp, fund: settings.fund, balanceRepeat: plan[11], balanceTrend: trendPath[11],
        belowZeroTrend: below >= 0 ? addMonths(base.ym, below + 1) : null,
      }))
    : [];
  const shown = ai.month === base.ym ? ai.result : undefined;
  async function askAi() {
    setAi({ busy: true, month: base!.ym });
    try {
      // The AI answer can take a while, so wait up to 90 seconds rather than the usual 10.
      const result = await request<AiAdvice>('POST', '/v1/advice', { month: base!.ym, growth: GROWTH }, 90_000);
      setAi({ result, month: base!.ym });
    } catch (e) {
      setAi({ error: (e as Error).message, month: base!.ym });
    }
  }

  const all = [0, ...plan, ...alt, ...(trendPath ?? []), ...(band ?? []).flatMap((b) => [b.lo, b.hi])];
  const min = Math.min(...all), max = Math.max(...all, min + 1);
  const H = 160;
  const x = (i: number) => (i / 11) * width;
  const y = (v: number) => 6 + (H - 12) * (1 - (v - min) / (max - min));
  const points = (a: number[]) => a.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const recent = months.slice(-6);
  const top = Math.max(1, ...recent.flatMap((m) => [m.income, m.expense]));
  const dollars = (v: number) => money(Math.round(v * 100), false);
  const set = (k: Key, pct: number) => setChange((old) => ({ ...old, [k]: pct }));

  return (
    <Screen title="Forecast" above={above} onRefresh={() => { history.reload(); detail.reload(); rollup.reload(); trips.reload(); }}>
      <Message text={history.offline ? 'Offline: showing what was last loaded' : undefined} tone="orange" />
      <Card title="Next 12 months" padded note={`Starts from ${dollars(start)} and repeats ${monthName(base.ym)}, with income growing ${GROWTH.income}% and spending ${GROWTH.expense}% a year. Planned trips are taken out in the month you leave.`}>
        <Text style={{ color: c.text, fontSize: 28, fontWeight: '700' }}>{dollars(alt[11])}</Text>
        <Text style={{ color: c.sub, fontSize: 13, marginBottom: 8 }}>balance by {monthName(addMonths(base.ym, 12))}</Text>
        <Svg width={width} height={H} accessibilityLabel={`Projected balance ${dollars(plan[11])}, what-if ${dollars(alt[11])}`}>
          {band && <Polygon fill={c.blue} opacity={0.15} points={`${points(band.map((b) => b.hi))} ${band.map((b, i) => `${x(i)},${y(b.lo)}`).reverse().join(' ')}`} />}
          <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke={c.line} />
          <Polyline fill="none" stroke={c.blue} strokeWidth={3} points={points(plan)} />
          <Polyline fill="none" stroke={c.green} strokeWidth={2.5} strokeDasharray="6 5" points={points(alt)} />
          {trendPath && <Polyline fill="none" stroke={c.orange} strokeWidth={2.5} strokeDasharray="2 5" points={points(trendPath)} />}
        </Svg>
        <Text style={{ color: c.sub, fontSize: 13 }}>Blue: as you are now. Green dashes: what-if.{trendPath ? ' Orange dots: if spending trends continue.' : ''}{band ? ' Shading: likely range.' : ''}</Text>
      </Card>

      <Card title="What if" padded note="Nothing here changes your transactions.">
        {KEYS.map(([k, label]) => (
          <View key={k} style={{ marginBottom: 14 }}>
            <Text style={{ color: c.text, fontSize: 17 }}>{label}</Text>
            <Slider minimumValue={-50} maximumValue={50} step={1} value={change[k] || 1e-9 /* the web slider draws an exact 0 at the far left */} minimumTrackTintColor={c.blue}
              onValueChange={(v) => { if (Math.abs(v - Math.max(-50, Math.min(50, change[k]))) >= 1) set(k, v); }} accessibilityLabel={`${label} change`} />
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <NumberBox label={`${label}, percent change`} value={String(Math.round(change[k] * 100) / 100)} onValue={(n) => set(k, clampPct(n))} />
              <Text style={{ color: c.sub }}>%</Text>
              <NumberBox label={`${label}, dollars a month`} value={String(then[k])} disabled={!(now[k] > 0)}
                onValue={(n) => { const p = pctForAmount(n, now[k]); if (p !== null) set(k, p); }} />
              <Text style={{ color: c.sub }}>$/mo</Text>
            </View>
          </View>
        ))}
        <Button title="Reset" kind="plain" onPress={() => setChange({ inc: 0, rent: 0, other: 0 })} />
      </Card>

      {trends.enough && trends.spend && trendPath && (
        <Card title="If spending trends continue"
          note={`Each category's last ${trends.n} months, projected with ${trends.model ? trends.model.name : 'a trend line'}: as much of each trend as has helped predict your own past months. On those months it missed next month's spending by ${trends.spend.backtest.mae ? dollars(trends.spend.backtest.mae.tuned) : 'n/a'} on average, against ${trends.spend.backtest.mae ? dollars(trends.spend.backtest.mae.trend) : 'n/a'} for a plain trend line and ${trends.spend.backtest.mae ? dollars(trends.spend.backtest.mae.same) : 'n/a'} for "same as last month".`}>
          <Row first title="Spending in a year" value={dollars(trends.projected![11].value)} detail={`Now ${dollars(now.exp)}. ${trends.spend.clear ? 'A clear trend.' : 'Within normal month-to-month swings.'}`} />
          <Row title="Balance in a year" value={dollars(trendPath[11])} detail={below >= 0 ? `Goes below $0 in ${monthName(addMonths(base.ym, below + 1))}` : `Instead of ${dollars(plan[11])}`} />
          {trends.cats.filter((t) => t.direction !== 'steady').map((t) => (
            <Row key={t.cat} title={t.cat} value={`${t.slope > 0 ? '+' : ''}${dollars(t.slope)}/mo`} detail={`${t.direction}, about ${dollars(t.last.value)} a month in a year`} />
          ))}
        </Card>
      )}

      {tips.length > 0 && (
        <Card title="Suggestions" note={shown?.source === 'claude'
          ? 'Written by Claude from your monthly totals and checked against them. General budgeting ideas, not financial advice.'
          : 'Your monthly totals by category (no transactions or descriptions) are sent to Claude through your server when you ask. General budgeting ideas, not financial advice.'}>
          {shown?.summary ? <Row first title={shown.summary} /> : null}
          {(shown?.advice ?? tips).map((t, i) => <Row key={t.title} first={i === 0 && !shown?.summary} title={t.title} detail={t.detail} />)}
          <View style={{ padding: 12 }}>
            <Message text={ai.month === base.ym ? ai.error : undefined} tone="red" />
            <Message text={shown?.source === 'rules' ? (shown.reason && WHY_RULES[shown.reason]) ?? 'The AI reply did not pass its checks, so these come from the built-in rules.' : undefined} />
            {shown?.source !== 'claude' && <Button title="Ask the AI adviser" busy={ai.busy} onPress={askAi} />}
          </View>
        </Card>
      )}

      <Card title="Monthly net">
        <Row first title="Now" value={dollars(now.net)} />
        <Row title="What if" value={dollars(then.net)} />
        <Row title="Typical forecast miss" value={test.mae === null ? 'Needs more months' : dollars(test.mae)} />
      </Card>

      <Card title="Last 6 months" padded note="Green is income, orange is spending.">
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end', height: 120 }}>
          {recent.map((m) => (
            <View key={m.ym} style={{ alignItems: 'center' }}>
              <Svg width={28} height={100}>
                <Rect x={2} width={11} rx={3} y={100 - (m.income / top) * 100} height={Math.max(0, (m.income / top) * 100)} fill={c.green} />
                <Rect x={15} width={11} rx={3} y={100 - (Math.max(0, m.expense) / top) * 100} height={Math.max(0, (m.expense / top) * 100)} fill={c.orange} />
              </Svg>
              <Text style={{ color: c.sub, fontSize: 11 }}>{monthName(m.ym, 'short')}</Text>
            </View>
          ))}
        </View>
      </Card>
    </Screen>
  );
}
