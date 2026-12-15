import test from 'node:test';
import assert from 'node:assert/strict';
import { collectSearchResults, getSafeHttpUrl } from '../src/bot/utils/search.js';

test('collectSearchResults preserves successful categories when one query fails', () => {
  const result = collectSearchResults([
    { status: 'fulfilled', value: [{ id: 1 }] },
    { status: 'rejected', reason: new Error('database unavailable') },
    { status: 'fulfilled', value: [] }
  ]);

  assert.deepEqual(result.results, [[{ id: 1 }], [], []]);
  assert.equal(result.failureCount, 1);
  assert.equal(result.allFailed, false);
});

test('collectSearchResults identifies a complete search outage', () => {
  const result = collectSearchResults([
    { status: 'rejected', reason: new Error('timeout') },
    { status: 'rejected', reason: new Error('connection refused') }
  ]);

  assert.deepEqual(result.results, [[], []]);
  assert.equal(result.failureCount, 2);
  assert.equal(result.allFailed, true);
});

test('collectSearchResults treats malformed result values as failed categories', () => {
  const result = collectSearchResults([
    { status: 'fulfilled', value: null }
  ]);
  assert.equal(result.failureCount, 1);
  assert.equal(result.allFailed, true);
});

test('getSafeHttpUrl permits only valid HTTP(S) URLs without credentials', () => {
  assert.equal(getSafeHttpUrl('https://example.com/book.pdf'), 'https://example.com/book.pdf');
  assert.equal(getSafeHttpUrl('http://example.com/book.pdf'), 'http://example.com/book.pdf');
  assert.equal(getSafeHttpUrl('javascript:alert(1)'), null);
  assert.equal(getSafeHttpUrl('data:text/html,hello'), null);
  assert.equal(getSafeHttpUrl('https://user:pass@example.com/'), null);
  assert.equal(getSafeHttpUrl('not a URL'), null);
  assert.equal(getSafeHttpUrl(null), null);
});


test('safe URL helper rejects excessively long normalized links', () => {
  assert.equal(getSafeHttpUrl('https://example.org/' + 'x'.repeat(1100)), null);
});
