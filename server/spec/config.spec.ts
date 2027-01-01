import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.ts';

test('settings have working defaults', () => {
  const c = readConfig({});
  assert.equal(c.PORT, 8000);
  assert.deepEqual(c.WEB_ORIGINS, []);
  assert.equal(c.TRUST_PROXY, false);
});

test('lists and proxy settings are read', () => {
  const c = readConfig({ WEB_ORIGINS: 'http://a.test, http://b.test,', TRUST_PROXY: 'true', PORT: '9000' });
  assert.deepEqual(c.WEB_ORIGINS, ['http://a.test', 'http://b.test']);
  assert.equal(c.TRUST_PROXY, true);
  assert.equal(c.PORT, 9000);
  assert.equal(readConfig({ TRUST_PROXY: '10.0.0.0/8' }).TRUST_PROXY, '10.0.0.0/8');
});

test('a bad setting stops start-up and is named', () => {
  assert.throws(() => readConfig({ DATABASE_URL: 'mysql://db/x' }), /DATABASE_URL must be a postgresql:\/\/ address/);
  assert.throws(() => readConfig({ PORT: 'eighty' }), /PORT/);
  assert.throws(() => readConfig({ TRUST_PROXY: '1' }), /TRUST_PROXY must be true, false or proxy addresses/);
});

test('the AI adviser is off without a key, and its model can be chosen', () => {
  assert.equal(readConfig({}).ANTHROPIC_API_KEY, undefined);
  assert.equal(readConfig({ ANTHROPIC_API_KEY: '  ' }).ANTHROPIC_API_KEY, undefined);
  assert.equal(readConfig({}).ADVISER_MODEL, 'claude-opus-5-6');
  assert.equal(readConfig({ ADVISER_MODEL: 'claude-sonnet-5-6' }).ADVISER_MODEL, 'claude-sonnet-5-6');
});
