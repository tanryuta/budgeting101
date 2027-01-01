import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { request } from '../data/api';
import { useLoad } from '../data/useLoad';
import { useSettings } from '../data/useSettings';
import { isFixed } from '../logic/finance';
import { budgetPace, monthProgress } from '../logic/pace';
import { addMonths, money, monthName, thisMonth, toCents } from '../logic/format';
import { Button, Card, CategoryIcon, Field, IconButton, Message, Row, Screen, Sheet } from '../ui/kit';
import { useTheme } from '../ui/theme';
import RegularPayments from './RegularPayments';
import TransactionSheet from './TransactionSheet';

type Summary = {
  categories: { kind: string; category: string; cents: number; previous: number }[];
  budgets: { category: string; cents: number }[];
};

function Ring({ fraction, color, track }: { fraction: number; color: string; track: string }) {
  const R = 80, round = 2 * Math.PI * R;
  return (
    <Svg width={190} height={190} viewBox="0 0 190 190">
      <Circle cx={95} cy={95} r={R} stroke={track} strokeWidth={18} fill="none" />
      {fraction > 0 && (
        <Circle cx={95} cy={95} r={R} stroke={color} strokeWidth={18} fill="none" strokeLinecap="round"
          strokeDasharray={`${Math.min(1, fraction) * round} ${round}`} transform="rotate(-90 95 95)" />
      )}
    </Svg>
  );
}

export default function SummaryScreen() {
  const c = useTheme();
  const [month, setMonth] = useState(thisMonth());
  const [adding, setAdding] = useState(false);
  const [budgetFor, setBudgetFor] = useState<string>();
  const [limit, setLimit] = useState('');
  const [error, setError] = useState('');
  const view = useLoad<Summary>(`/v1/summary?month=${month}`);
  const { fixed } = useSettings();
  const progress = monthProgress(month, new Date());

  const rows = view.data?.categories ?? [];
  const budgets = new Map((view.data?.budgets ?? []).map((b) => [b.category, b.cents]));
  const spending = rows.filter((r) => r.kind === 'expense' && (r.cents !== 0 || budgets.has(r.category)));
  // A budget with no spending this month or last still needs its row, so it can be changed.
  for (const category of budgets.keys())
    if (!spending.some((r) => r.category === category)) spending.push({ kind: 'expense', category, cents: 0, previous: 0 });
  const income = rows.filter((r) => r.kind === 'income').reduce((a, r) => a + r.cents, 0);
  const spent = spending.reduce((a, r) => a + r.cents, 0);
  const left = income - spent;

  async function saveBudget() {
    const cents = limit.trim() ? toCents(limit) : 0;
    if (cents === null || cents < 0) return setError('Enter an amount, or leave it empty to remove the budget');
    try {
      await request('PUT', `/v1/budgets/${encodeURIComponent(budgetFor!)}`, { cents });
      setBudgetFor(undefined);
      view.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Screen title="Summary" onRefresh={view.reload} action={<IconButton icon="add-circle" label="Add transaction" onPress={() => setAdding(true)} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 }}>
        <IconButton icon="chevron-back" label="Previous month" onPress={() => setMonth(addMonths(month, -1))} />
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.text }}>{monthName(month)}</Text>
        <IconButton icon="chevron-forward" label="Next month" onPress={() => setMonth(addMonths(month, 1))} />
      </View>
      <Message text={view.error} tone="red" />
      <Message text={view.offline ? 'Offline: showing what was last loaded' : undefined} tone="orange" />
      <Card padded>
        <View style={{ alignItems: 'center', justifyContent: 'center' }}>
          <Ring fraction={income > 0 ? spent / income : spent > 0 ? 1 : 0} color={left < 0 ? c.red : c.green} track={c.fill} />
          <View style={{ position: 'absolute', alignItems: 'center' }}>
            <Text style={{ color: c.sub, fontSize: 13 }}>{left < 0 ? 'Over by' : 'Left over'}</Text>
            <Text style={{ color: c.text, fontSize: 28, fontWeight: '700' }}>{money(Math.abs(left), false)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 12 }}>
          {[['Income', income], ['Spent', spent]].map(([label, value]) => (
            <View key={label} style={{ alignItems: 'center' }}>
              <Text style={{ color: c.sub, fontSize: 13 }}>{label}</Text>
              <Text style={{ color: c.text, fontSize: 20, fontWeight: '600' }}>{money(value as number)}</Text>
            </View>
          ))}
        </View>
      </Card>
      {spending.length > 0 && (
        <Card title="Spending by category" note="Tap a category to set a monthly budget.">
          {spending.map((r, i) => {
            const budget = budgets.get(r.category);
            const pace = budget && progress ? budgetPace({ spentCents: r.cents, budgetCents: budget, fixed: isFixed(r.category, fixed), ...progress }) : null;
            const diff = r.previous > 0 ? Math.round(((r.cents - r.previous) / r.previous) * 100) : null;
            return (
              <Row key={r.category} first={i === 0} icon={<CategoryIcon name={r.category} />} title={r.category}
                detail={[budget && `of ${money(budget, false)} budget`, diff ? `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)}% vs last month` : null].filter(Boolean).join(' · ') || undefined}
                value={money(r.cents)}
                onPress={() => { setBudgetFor(r.category); setLimit(budget ? String(budget / 100) : ''); setError(''); }}>
                {budget ? (
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: c.fill, marginTop: 6 }}>
                    <View style={{ height: 4, borderRadius: 2, width: `${Math.min(100, Math.max(0, (r.cents / budget) * 100))}%`, backgroundColor: r.cents > budget ? c.red : c.blue }} />
                  </View>
                ) : null}
                {pace && (
                  <Text style={{ fontSize: 13, marginTop: 4, color: pace.over ? c.orange : c.sub }}>
                    {pace.over ? `On pace for ${money(pace.projectedCents, false)}, over budget` : `On pace for ${money(pace.projectedCents, false)}`}
                  </Text>
                )}
              </Row>
            );
          })}
        </Card>
      )}
      <RegularPayments />
      {view.data && !rows.length && <Message text="Nothing this month yet. Add a transaction, or import a bank statement from Settings." />}
      {adding && <TransactionSheet onClose={(changed) => { setAdding(false); if (changed) view.reload(); }} />}
      {budgetFor && (
        <Sheet title={`${budgetFor} budget`} onClose={() => setBudgetFor(undefined)}>
          <View style={{ paddingHorizontal: 16, gap: 14 }}>
            <Field label="Monthly limit (empty removes it)" value={limit} onChangeText={setLimit} keyboardType="decimal-pad" autoFocus />
            <Button title="Save" onPress={saveBudget} />
            <Message text={error} tone="red" />
          </View>
        </Sheet>
      )}
    </Screen>
  );
}
