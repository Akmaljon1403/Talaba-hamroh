import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTelegramErrorCode,
  getTelegramRetryAfter,
  isRetryableTelegramError,
  getBroadcastRetryDelay
} from '../src/bot/utils/telegramErrors.js';

test('Telegram errors are classified by API error code', () => {
  assert.equal(getTelegramErrorCode({ error_code: 429 }), 429);
  assert.equal(getTelegramErrorCode({ error: { error_code: 503 } }), 503);
  assert.equal(getTelegramErrorCode(new Error('network timeout')), 0);
});

test('rate-limit retry_after is read and safely bounded', () => {
  assert.equal(getTelegramRetryAfter({ parameters: { retry_after: 17 } }), 17);
  assert.equal(getTelegramRetryAfter({ error: { parameters: { retry_after: 5000 } } }), 3600);
  assert.equal(getTelegramRetryAfter({ parameters: { retry_after: -1 } }), null);
});

test('only rate limits, server failures, and network failures are retried', () => {
  assert.equal(isRetryableTelegramError({ error_code: 429 }), true);
  assert.equal(isRetryableTelegramError({ error_code: 503 }), true);
  assert.equal(isRetryableTelegramError(new Error('socket hang up')), true);
  assert.equal(isRetryableTelegramError({ error_code: 403 }), false);
  assert.equal(isRetryableTelegramError({ error_code: 400 }), false);
});

test('broadcast retries use Telegram retry_after or bounded exponential backoff', () => {
  assert.equal(getBroadcastRetryDelay({ parameters: { retry_after: 12 } }, 1), 12);
  assert.equal(getBroadcastRetryDelay({}, 1), 15);
  assert.equal(getBroadcastRetryDelay({}, 2), 30);
  assert.equal(getBroadcastRetryDelay({}, 3), 60);
  assert.equal(getBroadcastRetryDelay({}, 10), 900);
});
