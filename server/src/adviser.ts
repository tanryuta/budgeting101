/**
 * The AI adviser: sends one person's monthly figures (adviceFacts in js/advisor.js) to Claude and
 * checks the reply before anyone sees it. Any problem, from a missing key to a reply that quotes a
 * number that isn't in the figures, gives the rule-based advice instead, so the app always has
 * something true to show. What is sent and why: docs/trends-and-advice.md.
 */
import Anthropic from '@anthropic-ai/sdk';
import { logic, type Checked, type Facts } from './adviser-logic.ts';

/** One call to the Messages API. A stand-in is passed in tests, so they never reach the network. */
export type Ask = (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage>;
export type Adviser = { ask: Ask; model: string };

export function claudeAdviser(apiKey: string, model: string): Adviser {
  // A person is waiting on the phone, so give up after a minute and retry once at most.
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  return { model, ask: (params) => client.beta.messages.create(params) };
}

export type AiResult = { ok: true; checked: Checked } | { ok: false; reason: 'stopped' | 'unreadable' | 'failed-checks' | 'unavailable' };

export async function askAdviser(adviser: Adviser, facts: Facts, log?: { warn: (o: object, m: string) => void }): Promise<AiResult> {
  const { system, user } = logic.adviceRequest(facts);
  let reply: Anthropic.Beta.BetaMessage;
  try {
    reply = await adviser.ask({
      model: adviser.model,
      max_tokens: 8000,
      system,
      messages: [{ role: 'user', content: user }],
      // The reply must match the schema in js/advisor.js. Medium effort is plenty for a short
      // list grounded in numbers it is given.
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: logic.schema } },
      // If the model declines, the API tries its recommended fallback model instead.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
  } catch (err) {
    log?.warn({ err: err instanceof Anthropic.APIError ? { status: err.status, message: err.message } : String(err) }, 'AI adviser unavailable');
    return { ok: false, reason: 'unavailable' };
  }
  // Anything but a finished reply (a refusal, a cut-off, a reply that never matched the schema)
  // is discarded.
  if (reply.stop_reason !== 'end_turn') return { ok: false, reason: 'stopped' };
  const text = reply.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').at(-1)?.text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text ?? '');
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  const checked = logic.checkAdvice(parsed, facts);
  if (checked.dropped.length) log?.warn({ dropped: checked.dropped.length }, 'AI adviser used numbers not in the figures');
  return checked.ok ? { ok: true, checked } : { ok: false, reason: 'failed-checks' };
}
