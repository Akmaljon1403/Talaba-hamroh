import test from 'node:test';
import assert from 'node:assert/strict';
import { startBroadcastWorker } from '../src/bot/workers/broadcastWorker.js';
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


test('broadcast worker persists a retry when Telegram delivery fails', async () => {
  let released = false;
  const lockClient = {
    async query(sql) {
      if (String(sql).includes('pg_try_advisory_lock')) return { rows: [{ acquired: true }] };
      return { rows: [] };
    },
    release() { released = true; }
  };
  const pool = { async connect() { return lockClient; } };
  let claims = 0;
  let retryDetails;
  let resolveRetry;
  const retryObserved = new Promise((resolve) => { resolveRetry = resolve; });

  const stop = startBroadcastWorker({
    async sendMessage() {
      throw {
        error_code: 429,
        description: 'Too Many Requests',
        parameters: { retry_after: 11 }
      };
    }
  }, {
    getPool: () => pool,
    claimNextBroadcastRecipient: async () => {
      claims++;
      return claims === 1
        ? { id: 91, user_id: 123456789, attempts: 1, message_text: 'Test announcement' }
        : null;
    },
    markBroadcastRecipientRetry: async (id, details) => {
      retryDetails = { id, ...details };
      resolveRetry();
    },
    sleep: async () => new Promise((resolve) => setImmediate(resolve))
  });

  await retryObserved;
  await stop();

  assert.deepEqual(retryDetails, {
    id: 91,
    delaySeconds: 11,
    error: 'Too Many Requests'
  });
  assert.equal(released, true);
});
