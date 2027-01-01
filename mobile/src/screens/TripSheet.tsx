import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { request } from '../data/api';
import airports from '../logic/airports.json';
import fares from '../logic/fares.json';
import { TRIP_LINES, fareRef, fareVerdict, fitFareModel, priceLog, tripCalc, type TripData } from '../logic/finance';
import { isoDay, longDay, money } from '../logic/format';
import { confirm } from '../ui/confirm';
import DateField from '../ui/DateField';
import { Button, Card, Field, Message, Row, Segmented, Sheet } from '../ui/kit';
import { useTheme } from '../ui/theme';

const model = fitFareModel(fares);
export const dollars = (v: number) => money(Math.round(v * 100), false);
const number = (text: string) => Math.max(0, Number(text.replace(/[$,\s]/g, '')) || 0);

export default function TripSheet({ trip, id, net, onClose }: { trip?: TripData; id?: string; net: number; onClose: (changed: boolean) => void }) {
  const c = useTheme();
  const [t, setT] = useState<TripData>(trip ?? { name: '', dest: '', from: '', to: '', depart: '', ret: '', people: 1, saved: 0, quote: 0, rt: true, lines: {}, log: [] });
  // What is typed is kept as text, so "12." or an emptied box does not jump while typing.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<TripData>) => setT((old) => ({ ...old, ...patch }));
  const shown = (key: string, value: number) => typed[key] ?? (value ? String(value) : '');
  const type = (key: string, text: string, apply: (n: number) => void) => {
    setTyped((old) => ({ ...old, [key]: text }));
    apply(number(text));
  };

  const calc = tripCalc(t, isoDay(new Date()), net);
  const ref = fareRef(fares, airports, t.from, t.to, t.depart, model);
  const verdict = ref.kind === 'none' || ref.intl ? null : fareVerdict(t.quote, t.rt, ref, calc.daysOut, false);
  const log = priceLog(t.log);

  async function save() {
    if (!t.name.trim()) return setError('Give the trip a name');
    if (t.depart && t.ret && t.ret < t.depart) return setError('The return date is before the departure date');
    setBusy(true);
    try {
      await request('PUT', `/v1/trips/${id ?? Crypto.randomUUID()}`, { ...t, people: Math.max(1, Math.round(t.people)) });
      onClose(true);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const remove = () =>
    confirm('Delete trip?', t.name, 'Delete', async () => {
      try {
        await request('DELETE', `/v1/trips/${id}`);
        onClose(true);
      } catch (e) {
        setError((e as Error).message);
      }
    });

  const fit = calc.perMonth === null ? 'Add a departure date to see how much to set aside each month.'
    : calc.monthsLeft! < 0 ? 'This trip has already started or finished.'
    : calc.toSave <= 0 ? 'You have saved the full planned cost.'
    : net <= 0 ? 'Nothing is left over this month to save from.'
    : calc.fits ? `Saving ${dollars(calc.perMonth)} a month uses ${Math.round(calc.share! * 100)}% of your ${dollars(net)} net cash flow.`
    : `You would need ${dollars(calc.perMonth)} a month, more than your ${dollars(net)} net cash flow.`;

  return (
    <Sheet title={trip ? 'Edit Trip' : 'New Trip'} onClose={() => onClose(false)}>
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <Field label="Trip name" value={t.name} onChangeText={(name) => set({ name })} maxLength={60} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field label="From (YVR)" value={t.from} onChangeText={(v) => set({ from: v.toUpperCase() })} maxLength={3} autoCapitalize="characters" style={{ flex: 1, minWidth: 0, width: 0 }} />
          <Field label="To (LAX)" value={t.to} onChangeText={(v) => set({ to: v.toUpperCase() })} maxLength={3} autoCapitalize="characters" style={{ flex: 1, minWidth: 0, width: 0 }} />
        </View>
        <View style={{ backgroundColor: c.card, borderRadius: 10, overflow: 'hidden' }}>
          {/* Moving the departure past the return moves the return with it. */}
          <DateField first label="Leave" value={t.depart} onChange={(depart) => set({ depart, ret: t.ret && depart && t.ret < depart ? depart : t.ret })} />
          <DateField label="Return" value={t.ret} min={t.depart || undefined} onChange={(ret) => set({ ret })} />
        </View>
        <Field label="Travellers" value={typed.people ?? String(t.people)} keyboardType="number-pad"
          onChangeText={(v) => type('people', v, (people) => set({ people: Math.min(99, Math.max(1, people)) }))} />
        <Field label="Saved for it so far ($)" value={shown('saved', t.saved)} keyboardType="decimal-pad" onChangeText={(v) => type('saved', v, (saved) => set({ saved }))} />
      </View>

      <Card title="Budget: planned and actual" padded>
        {TRIP_LINES.map(([key, label]) => {
          const line = t.lines[key] ?? {};
          return (
            <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Text style={{ color: c.text, fontSize: 15, width: 104 }}>{label}</Text>
              {(['p', 'a'] as const).map((k) => (
                <Field key={k} label={k === 'p' ? 'Plan' : 'Actual'} accessibilityLabel={`${label}, ${k === 'p' ? 'planned' : 'actual'}`}
                  value={shown(key + k, line[k] ?? 0)} keyboardType="decimal-pad" style={{ flex: 1, minWidth: 0, width: 0, backgroundColor: c.fill, textAlign: 'right' }}
                  onChangeText={(v) => type(key + k, v, (n) => set({ lines: { ...t.lines, [key]: { ...line, [k]: n } } }))} />
              ))}
            </View>
          );
        })}
      </Card>
      <Card>
        <Row first title="Planned total" value={dollars(calc.plan)} />
        <Row title="Spent" value={dollars(calc.actual)} />
        <Row title="Still to save" value={dollars(calc.toSave)} />
        <Row title="Save each month" value={calc.perMonth === null ? 'n/a' : dollars(calc.perMonth)} />
      </Card>
      <Message text={fit} tone={calc.fits === false ? 'orange' : 'sub'} />

      <Card title="Flight price check" padded note={(fares as { sample?: boolean }).sample ? 'Sample fares: the route averages are made up so you can try the check.' : undefined}>
        <View style={{ gap: 10 }}>
          <Segmented value={t.rt ? 'round' : 'one'} onChange={(v) => set({ rt: v === 'round' })} options={[{ id: 'round', label: 'Round trip' }, { id: 'one', label: 'One way' }]} />
          <Field label="Quoted price per person ($)" value={shown('quote', t.quote)} keyboardType="decimal-pad"
            onChangeText={(v) => type('quote', v, (quote) => set({ quote }))} style={{ backgroundColor: c.fill }} />
          {ref.kind === 'none' ? (
            <Text style={{ color: c.sub }}>Enter two airport codes, such as YVR and LAX, to compare fares.</Text>
          ) : ref.intl ? (
            <Text style={{ color: c.sub }}>There is no open fare data for international routes. Save each price you see, and compare against your own log.</Text>
          ) : (
            <Text style={{ color: c.sub }}>Typical fare per person: {dollars(ref.avg * (t.rt ? 2 : 1))}{ref.kind === 'estimate' ? ' (estimated from distance)' : ''}</Text>
          )}
          {verdict && (
            <View>
              <Text style={{ color: verdict.level === 'high' ? c.orange : c.green, fontWeight: '600', fontSize: 17 }}>
                {{ good: 'Below typical', fair: 'About typical', high: 'Above typical' }[verdict.level]} ({Math.round(verdict.ratio * 100)}%)
              </Text>
              <Text style={{ color: c.text }}>{verdict.text} Confidence: {verdict.confidence}.</Text>
            </View>
          )}
          <Button title="Log Today's Price" kind="plain" onPress={() => t.quote > 0 && set({ log: [...t.log, { d: isoDay(new Date()), p: t.quote }] })} />
          {log && <Text style={{ color: c.sub }}>{log.n} price(s) logged. Lowest {dollars(log.lowest.p)} on {longDay(log.lowest.d)}.</Text>}
        </View>
      </Card>

      <View style={{ padding: 16, gap: 10 }}>
        <Button title="Save Trip" onPress={save} busy={busy} />
        {trip && <Button title="Delete Trip" kind="destructive" onPress={remove} />}
        <Message text={error} tone="red" />
      </View>
    </Sheet>
  );
}
