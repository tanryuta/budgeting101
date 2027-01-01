import { useLoad } from '../data/useLoad';
import { dayName, isoDay, money } from '../logic/format';
import { Card, CategoryIcon, Row } from '../ui/kit';

type Recurring = {
  name: string;
  category: string;
  cadence: string;
  typicalCents: number;
  monthlyCents: number;
  varies: boolean;
  nextDate: string;
};
const SHOWN = 8;

/**
 * Subscriptions and bills that repeat on a schedule, found by the server from the last 13 months
 * (see server/src/recurring.ts). Hidden until there is at least one.
 */
export default function RegularPayments() {
  // The phone's date, so "next charge" and "cancelled" follow the user's calendar, not the server's.
  const { data } = useLoad<{ items: Recurring[]; monthlyCents: number }>(`/v1/recurring?today=${isoDay(new Date())}`);
  if (!data?.items.length) return null;
  const more = data.items.length - SHOWN;
  return (
    <Card
      title="Regular payments"
      note={`About ${money(data.monthlyCents, false)} a month in total, from charges that repeat on a schedule.${more > 0 ? ` ${more} more not shown.` : ''}`}>
      {data.items.slice(0, SHOWN).map((r, i) => (
        <Row key={r.name} first={i === 0} icon={<CategoryIcon name={r.category} />} title={r.name}
          detail={`${r.cadence[0].toUpperCase()}${r.cadence.slice(1)} · next ${dayName(r.nextDate)}`}
          value={`${r.varies ? 'about ' : ''}${money(r.typicalCents)}`} />
      ))}
    </Card>
  );
}
