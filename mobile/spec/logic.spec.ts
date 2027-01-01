import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeOutbox, type Change } from '../src/data/outbox';
import { addMonths, toCents } from '../src/logic/format';
import { budgetPace, monthProgress } from '../src/logic/pace';
import { suggest } from '../src/logic/suggest';
import { pctForAmount } from '../src/logic/whatif';

function memory() {
  let saved: Change[] = [];
  return { load: async () => [...saved], save: async (c: Change[]) => void (saved = [...c]) };
}
const change = (path: string): Change => ({ method: 'PUT', path });

test('outbox keeps order, stops while offline and resumes', async () => {
  let online = false;
  const sent: string[] = [];
  const box = makeOutbox(memory(), async (c) => (online ? (sent.push(c.path), 'sent') : 'offline'));
  await box.add(change('/a'));
  await box.add(change('/b'));
  assert.equal(await box.flush(), 2);
  online = true;
  assert.equal(await box.flush(), 0);
  assert.deepEqual(sent, ['/a', '/b']);
});

test('outbox drops a refused change and does not lose one added during a flush', async () => {
  const sent: string[] = [];
  const box = makeOutbox(memory(), async (c) => {
    await new Promise((r) => setTimeout(r, 5));
    sent.push(c.path);
    return c.path === '/bad' ? 'rejected' : 'sent';
  });
  await box.add(change('/bad'));
  const flushing = box.flush();
  const adding = box.add(change('/late'));
  await Promise.all([flushing, adding]);
  await box.flush();
  assert.deepEqual(sent, ['/bad', '/late']);
});

test('amounts and months', () => {
  assert.equal(toCents('$1,637.45'), 163745);
  assert.equal(toCents('.5'), 50);
  assert.equal(toCents('12.345'), null);
  assert.equal(toCents('abc'), null);
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(pctForAmount(1650, 1500)!.toFixed(2), '10.00');
  assert.equal(pctForAmount(100, 0), null);
  assert.equal((9.77 * (1 + pctForAmount(1637.45, 9.77)! / 100)).toFixed(2), '1637.45');
});

test('a suggested category follows a renamed built-in category', () => {
  const cats = ['Groceries', 'Transport', 'Other'];
  assert.equal(suggest('SAFEWAY #123', cats), 'Other');
  assert.equal(suggest('SAFEWAY #123', cats, { Food: 'Groceries' }), 'Groceries');
  assert.equal(suggest('weekly groceries', cats), 'Groceries');
});

test('budget pace projects variable spending only, and only once there is enough of the month', () => {
  const base = { budgetCents: 40000, daysInMonth: 30, fixed: false };
  assert.deepEqual(budgetPace({ ...base, spentCents: 12000, day: 10 }), { projectedCents: 36000, over: false });
  assert.deepEqual(budgetPace({ ...base, spentCents: 16000, day: 10 }), { projectedCents: 48000, over: true });
  assert.equal(budgetPace({ ...base, spentCents: 16000, day: 3 }), null, 'too early');
  assert.equal(budgetPace({ ...base, spentCents: 16000, day: 10, fixed: true }), null, 'rent is paid once');
  assert.equal(budgetPace({ ...base, spentCents: 45000, day: 10 }), null, 'already over');
  assert.equal(budgetPace({ ...base, spentCents: 1000, day: 30 }), null, 'month is over');
});

test('month progress is only given for the current month', () => {
  assert.deepEqual(monthProgress('2026-02', new Date(2026, 1, 10)), { day: 10, daysInMonth: 28 });
  assert.equal(monthProgress('2026-01', new Date(2026, 1, 10)), null);
});
