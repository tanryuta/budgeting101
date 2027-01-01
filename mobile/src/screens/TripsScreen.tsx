import { useState } from 'react';
import { useLoad } from '../data/useLoad';
import { useSettings } from '../data/useSettings';
import { cashFlow, tripCalc, type TripData } from '../logic/finance';
import { isoDay, longDay, thisMonth } from '../logic/format';
import { toMonths, type Rollup } from '../logic/months';
import { Card, IconButton, Message, Row, Screen } from '../ui/kit';
import TripSheet, { dollars } from './TripSheet';

type Trip = { id: string; data: TripData };

export default function TripsScreen() {
  const [open, setOpen] = useState<Trip | 'new'>();
  const trips = useLoad<{ trips: Trip[] }>('/v1/trips');
  const rollup = useLoad<Rollup>(`/v1/rollup?month=${thisMonth()}`);
  const settings = useSettings();
  // Savings are compared with the last full month, since this month is usually incomplete.
  const rows = cashFlow(toMonths(rollup.data?.rows ?? []), settings.open, (x) => x.cat!);
  const net = (rows.filter((r) => r.ym < thisMonth()).at(-1) ?? rows.at(-1))?.net ?? 0;
  const list = trips.data?.trips ?? [];

  return (
    <Screen title="Trips" onRefresh={() => { trips.reload(); rollup.reload(); }} action={<IconButton icon="add-circle" label="Add trip" onPress={() => setOpen('new')} />}>
      <Message text={trips.error} tone="red" />
      <Message text={trips.offline ? 'Offline: showing what was last loaded' : undefined} tone="orange" />
      {list.length > 0 && (
        <Card>
          {list.map((t, i) => {
            const calc = tripCalc(t.data, isoDay(new Date()), net);
            const fits = calc.fits === null ? '' : calc.monthsLeft! < 0 ? 'past' : calc.fits ? 'fits your budget' : 'over your budget';
            return (
              <Row key={t.id} first={i === 0} title={t.data.name} value={dollars(calc.plan)} onPress={() => setOpen(t)}
                detail={[t.data.depart && longDay(t.data.depart), calc.perMonth ? `${dollars(calc.perMonth)}/month` : '', fits].filter(Boolean).join(' · ') || 'No dates yet'} />
            );
          })}
        </Card>
      )}
      {trips.data && !list.length && <Message text="No trips yet. Add one to budget it and check flight prices." />}
      {open && (
        <TripSheet trip={open === 'new' ? undefined : open.data} id={open === 'new' ? undefined : open.id} net={net}
          onClose={(changed) => { setOpen(undefined); if (changed) trips.reload(); }} />
      )}
    </Screen>
  );
}
