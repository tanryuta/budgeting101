import { useState, type ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { request } from '../data/api';
import { useLoad } from '../data/useLoad';
import { useSettings } from '../data/useSettings';
import { cashFlow, flowNodes, isFixed, runway } from '../logic/finance';
import { money, monthName, thisMonth, toCents } from '../logic/format';
import { toMonths, type Rollup } from '../logic/months';
import { Button, Card, CategoryIcon, Field, IconButton, Message, Row, Screen, Sheet } from '../ui/kit';
import { useTheme } from '../ui/theme';
import FlowDiagram from './FlowDiagram';

const dollars = (v: number) => money(Math.round(v * 100));
const percent = (v: number | null) => (v === null || !Number.isFinite(v) ? 'n/a' : `${Math.round(v * 100)}%`);

export default function CashFlowScreen({ above }: { above?: ReactNode }) {
  const c = useTheme();
  const width = Math.min(useWindowDimensions().width, 500) - 56;
  const [picked, setPicked] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [openText, setOpenText] = useState('');
  const [fundText, setFundText] = useState('');
  const [error, setError] = useState('');
  const settings = useSettings();
  const view = useLoad<Rollup>(`/v1/rollup?month=${picked ?? thisMonth()}`);
  const months = toMonths(view.data?.rows ?? []);
  const rows = cashFlow(months, settings.open, (x) => x.cat!, settings.fixed);
  const wanted = picked ?? thisMonth();
  const at = Math.max(0, rows.findIndex((r) => r.ym === wanted) >= 0 ? rows.findIndex((r) => r.ym === wanted) : rows.length - 1);
  const row = rows[at];
  // Income by source comes with the month asked for; if that month was empty, ask again for the shown one.
  if (!picked && row && row.ym !== wanted) setPicked(row.ym);

  if (!row) {
    return (
      <Screen title="Cash Flow" above={above} onRefresh={view.reload}>
        <Message text={view.error} tone="red" />
        <Message text={view.data ? 'Add some transactions to see cash flow' : 'Loading…'} />
      </Screen>
    );
  }

  const sources = view.data!.sources.map((x) => ({ name: x.name, amt: x.cents / 100 }));
  const named = sources.length > 4
    ? [...sources.slice(0, 3), { name: 'Other income', amt: sources.slice(3).reduce((a, x) => a + x.amt, 0) }]
    : sources;
  const flow = flowNodes(named.length ? named : [{ name: 'Income', amt: row.inflow }], row.byCat);
  const last = runway(settings.fund, row);
  const group = (fixed: boolean) =>
    Object.entries(row.byCat).filter(([cat]) => isFixed(cat, settings.fixed) === fixed).sort((a, b) => b[1] - a[1]);

  async function toggle(cat: string) {
    try {
      await request('PATCH', '/v1/settings', { fixed: { ...settings.fixed, [cat]: !isFixed(cat, settings.fixed) } });
      await settings.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function saveBalances() {
    const open = openText.trim() ? toCents(openText) : 0;
    const fund = fundText.trim() ? toCents(fundText) : 0;
    if (open === null || fund === null || fund < 0) return setError('Enter amounts such as 2500 or 2500.00');
    try {
      await request('PATCH', '/v1/settings', { open: open / 100, fund: fund / 100 });
      await settings.reload();
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const lines = (fixed: boolean) =>
    group(fixed).map(([cat, v]) => (
      <Row key={cat} icon={<CategoryIcon name={cat} />} title={cat} value={dollars(-v)} onPress={() => toggle(cat)} />
    ));

  return (
    <Screen title="Cash Flow" above={above} onRefresh={() => { view.reload(); settings.reload(); }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 }}>
        <IconButton icon="chevron-back" label="Previous month" onPress={() => setPicked(rows[Math.max(0, at - 1)].ym)} />
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.text }}>{monthName(row.ym)}</Text>
        <IconButton icon="chevron-forward" label="Next month" onPress={() => setPicked(rows[Math.min(rows.length - 1, at + 1)].ym)} />
      </View>
      <Message text={editing ? undefined : error} tone="red" />
      <Message text={view.offline ? 'Offline: showing what was last loaded' : undefined} tone="orange" />

      <Card title="Statement" note="Tap a category to move it between fixed and variable.">
        <Row first title="Opening balance" value={dollars(row.open)} />
        <Row title="Money in" value={dollars(row.inflow)} />
        <Row title="Fixed costs" value={dollars(-row.fixed)} />
        {lines(true)}
        <Row title="Variable spending" value={dollars(-row.variable)} />
        {lines(false)}
        <Row title={row.net < 0 ? 'Net cash flow (shortfall)' : 'Net cash flow'} value={dollars(row.net)} color={row.net < 0 ? c.red : c.green} />
        <Row title="Closing balance" value={dollars(row.close)} />
      </Card>

      <Card title="Where the money goes" padded>
        <FlowDiagram {...flow} width={width} />
      </Card>

      <Card title="Health">
        <Row first title="Savings rate" value={percent(row.rate)} />
        <Row title="Fixed costs, share of income" value={percent(row.fixedShare)} />
        <Row title="Emergency fund lasts" value={!settings.fund || last.all === null ? 'n/a' : `${last.all.toFixed(1)} months`} />
        <Row title="On fixed costs only" value={!settings.fund || last.fixed === null ? 'n/a' : `${last.fixed.toFixed(1)} months`} />
        <Row title="Set opening balance and fund" color={c.blue}
          onPress={() => { setOpenText(String(settings.open || '')); setFundText(String(settings.fund || '')); setError(''); setEditing(true); }} />
      </Card>

      <Card title="Running balance">
        {rows.slice(-12).reverse().map((r, i) => (
          <Row key={r.ym} first={i === 0} title={monthName(r.ym)} detail={`Net ${dollars(r.net)} · saved ${percent(r.rate)}`}
            value={dollars(r.close)} onPress={() => setPicked(r.ym)} />
        ))}
      </Card>

      {editing && (
        <Sheet title="Starting Figures" onClose={() => setEditing(false)}>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            <Text style={{ color: c.sub }}>Balance at the start of {monthName(rows[0].ym)}</Text>
            <Field label="Opening balance" value={openText} onChangeText={setOpenText} keyboardType="numbers-and-punctuation" />
            <Text style={{ color: c.sub }}>Emergency fund saved</Text>
            <Field label="Emergency fund" value={fundText} onChangeText={setFundText} keyboardType="decimal-pad" />
            <Button title="Save" onPress={saveBalances} />
            <Message text={error} tone="red" />
          </View>
        </Sheet>
      )}
    </Screen>
  );
}
