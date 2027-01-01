/** docs/api.md must describe every endpoint, and only endpoints that exist. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { connect } from '../src/db.ts';

test('docs/api.md has a section for each endpoint and no others', async () => {
  // Building the app does not touch the database, so any address will do.
  const db = connect('postgresql://localhost/unused');
  const app = buildApp(db);
  await app.ready();
  const inCode = [...app.endpoints].sort();
  await app.close();
  await db.end();

  const doc = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8');
  // "### GET /v1/summary?month=YYYY-MM" documents GET /v1/summary.
  const inDocs = [...doc.matchAll(/^### (GET|POST|PUT|PATCH|DELETE) (\S+?)(\?\S*)?$/gm)].map((m) => `${m[1]} ${m[2]}`).sort();
  assert.deepEqual(inDocs, inCode);
});
