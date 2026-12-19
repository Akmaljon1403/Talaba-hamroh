import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAdminIds, validateEnv, isAdmin, config } from '../src/config/env.js';

test('parseAdminIds accepts a comma-separated list of unique positive integer IDs', () => {
  assert.deepEqual(parseAdminIds('123, 456').ids, [123, 456]);
  assert.deepEqual(parseAdminIds('  ').ids, []);
  assert.deepEqual(parseAdminIds('123,456').errors, []);
});

test('parseAdminIds rejects malformed, unsafe, non-positive, and duplicate IDs', () => {
  const result = parseAdminIds('123,abc,0,-4,9007199254740992,123');
  assert.deepEqual(result.ids, [123]);
  assert.equal(result.errors.length, 5);
});

test('validateEnv always returns a stable validation result', () => {
  const result = validateEnv();
  assert.equal(typeof result.isValid, 'boolean');
  assert.ok(Array.isArray(result.errors));
});

test('isAdmin only accepts configured positive safe integer IDs', () => {
  config.adminIds.push(999888777);
  assert.equal(isAdmin(999888777), true);
  assert.equal(isAdmin('999888777'), true);
  assert.equal(isAdmin(null), false);
  assert.equal(isAdmin(undefined), false);
  assert.equal(isAdmin(0), false);
  assert.equal(isAdmin(-1), false);
  assert.equal(isAdmin('not-an-id'), false);
  assert.equal(isAdmin(111222333), false);
});
