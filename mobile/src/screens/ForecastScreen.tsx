import Slider from '@react-native-community/slider';
import { useState, type ReactNode } from 'react';
import { Text, TextInput, View, useWindowDimensions } from 'react-native';
import Svg, { Line, Polygon, Polyline, Rect } from 'react-native-svg';
import { useLoad } from '../data/useLoad';
import { useSettings } from '../data/useSettings';
import { backtest, cashFlow, forecastBand, netHistory, series, tripOutflows, whatIf, type TripData } from '../logic/finance';
import { toMonths, type Rollup } from '../logic/months';
import { money, monthName, thisMonth, addMonths } from '../logic/format';
import { clampPct, pctForAmount } from '../logic/whatif';
import { Button, Card, Message, Row, Screen, s, useFieldLook } from '../ui/kit';
import { useTheme } from '../ui/theme';

type Month = { ym: string; income: number; expense: number };
type Summary = { categories: { kind: string; category: string; cents: number }[] };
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

  const all = [0, ...plan, ...alt, ...(band ?? []).flatMap((b) => [b.lo, b.hi])];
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
        </Svg>
        <Text style={{ color: c.sub, fontSize: 13 }}>Blue: as you are now. Green dashes: what-if.{band ? ' Shading: likely range.' : ''}</Text>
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
