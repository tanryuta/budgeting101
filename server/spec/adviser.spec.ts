/** The AI adviser's call and the checks on its reply, with a stand-in for the Claude API. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askAdviser, type Adviser } from '../src/adviser.ts';
import { logic, type Month } from '../src/adviser-logic.ts';

const months: Month[] = [150, 190, 230, 275].map((food, i) => ({
  ym: `2026-0${i + 1}`,
  id: `2026-0${i + 1}`,
  name: '',
  income: [{ amt: 3000, cat: 'Income' }],
  expenses: [
    { amt: 1500, cat: 'Rent & fees' },
    { amt: food, cat: 'Food' },
  ],
}));
const trends = logic.spendingTrends(months, { lastYm: '2026-04', budget: {}, now: { 'Rent & fees': 1500, Food: 275 }, h: 12 });
const facts = logic.adviceFacts(trends, {
  ym: '2026-04', income: 3000, spending: 1775, fund: 2000, balanceRepeat: 14700, balanceTrend: 12000, belowZeroTrend: null,
});
const food = (facts.categories as any[]).find((c) => c.category === 'Food');

const replying = (stop_reason: string, body: unknown): Adviser => ({
  model: 'm',
  ask: async () => ({ stop_reason, content: [{ type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body) }] }) as any,
});
const good = {
  summary: 'Food is rising.',
  recommendations: [{ title: 'Watch food', detail: `Food is up about $${food.trend_per_month} a month.`, category: 'Food', monthly_amount: food.trend_per_month }],
};

test('a grounded reply is kept', async () => {
  const r = await askAdviser(replying('end_turn', good), facts);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.checked.advice[0].title, 'Watch food');
});

test('a refusal, a reply that missed the schema, or an unreadable reply falls back', async () => {
  assert.deepEqual(await askAdviser(replying('refusal', good), facts), { ok: false, reason: 'stopped' });
  assert.deepEqual(await askAdviser(replying('schema_enforcement_failed', good), facts), { ok: false, reason: 'stopped' });
  assert.deepEqual(await askAdviser(replying('end_turn', 'not json'), facts), { ok: false, reason: 'unreadable' });
});

test('a reply whose every suggestion uses numbers not in the figures falls back', async () => {
  const made = { summary: 'x', recommendations: [{ title: 'Switch', detail: 'Save $4,321 a month.', category: null, monthly_amount: null }] };
  assert.deepEqual(await askAdviser(replying('end_turn', made), facts), { ok: false, reason: 'failed-checks' });
});

test('an error from the API falls back and is logged without the figures', async () => {
  const logged: object[] = [];
  const failing: Adviser = { model: 'm', ask: async () => { throw new Error('network down'); } };
  assert.deepEqual(await askAdviser(failing, facts, { warn: (o) => logged.push(o) }), { ok: false, reason: 'unavailable' });
  assert.equal(logged.length, 1);
  assert.ok(!JSON.stringify(logged).includes('Food'));
});

test('the request asks for structured output, a fallback model, and sends only the figures', async () => {
  let sent: any;
  await askAdviser({ model: 'claude-opus-5-6', ask: async (p) => ((sent = p), { stop_reason: 'end_turn', content: [] }) as any }, facts);
  assert.equal(sent.model, 'claude-opus-5-6');
  assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(sent.fallbacks, 'default');
  assert.deepEqual(sent.output_config.format, { type: 'json_schema', schema: logic.schema });
  assert.equal(sent.messages.length, 1);
  assert.equal(sent.messages[0].content, logic.adviceRequest(facts).user);
});
