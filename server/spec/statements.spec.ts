import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_CATEGORIES, readStatement } from '../src/logic.ts';
import { statementReader } from '../src/statements.ts';

const sample = readFileSync(new URL('../../testdata/A_northshore_chequing.csv', import.meta.url), 'utf8');

/** About 1.3 MB: big enough that reading it takes a noticeable fraction of a second. */
function bigStatement() {
  const lines = ['Date,Description,Amount'];
  for (let i = 0; i < 30_000; i++)
    lines.push(`2026-0${1 + (i % 9)}-${String(1 + (i % 28)).padStart(2, '0')},STORE NUMBER ${i % 500} PURCHASE,-${(i % 97) + 1}.25`);
  return lines.join('\n');
}

test('a worker reads a statement exactly as the request thread would', async () => {
  const reader = statementReader(1);
  // structuredClone because the direct answer's arrays come from the CSV code's own sandbox, a different
  // JavaScript realm; the worker's answer has been copied once already.
  assert.deepEqual(await reader.read(sample, DEFAULT_CATEGORIES), structuredClone(readStatement(sample, DEFAULT_CATEGORIES)));
  await reader.close();
});

test('more files than workers wait their turn, and all are read', async () => {
  const reader = statementReader(2);
  const answers = await Promise.all(Array.from({ length: 5 }, () => reader.read(sample, DEFAULT_CATEGORIES)));
  assert.equal(new Set(answers.map((a) => a.rows.length)).size, 1);
  await reader.close();
});

test('the server keeps answering while a big file is read', async () => {
  const reader = statementReader(1);
  const csv = bigStatement();
  await reader.read('Date,Description,Amount\n2026-01-01,WARM UP,-1.00', []); // start the worker first
  let last = performance.now();
  let longestPause = 0;
  const tick = setInterval(() => {
    const now = performance.now();
    longestPause = Math.max(longestPause, now - last);
    last = now;
  }, 5);
  const started = performance.now();
  const read = await reader.read(csv, DEFAULT_CATEGORIES);
  const took = performance.now() - started;
  clearInterval(tick);
  await reader.close();
  assert.equal(read.rows.length, 30_000);
  // Read on the request thread, this file would block it for the whole read (about half a second).
  assert.ok(longestPause < Math.max(100, took / 3), `paused ${longestPause.toFixed(0)} ms during a ${took.toFixed(0)} ms read`);
});

test('closing the reader refuses files still waiting', async () => {
  const reader = statementReader(1);
  const refused = assert.rejects(reader.read(bigStatement(), DEFAULT_CATEGORIES), /shutting down/);
  await reader.close();
  await refused;
});

test('a worker that stops answering is replaced, and its file is refused rather than left waiting', async () => {
  const reader = statementReader(1, { stuckMs: 50 });
  await assert.rejects(reader.read(bigStatement(), DEFAULT_CATEGORIES), { statusCode: 422, message: /took too long/ });
  // The stopped worker is not reused: the next file gets a new one and an answer.
  await assert.rejects(reader.read(bigStatement(), DEFAULT_CATEGORIES), { statusCode: 422 });
  await reader.close();
});
