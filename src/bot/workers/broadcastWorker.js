import { getPool } from '../../db/pool.js';
import {
  claimNextBroadcastRecipient,
  markBroadcastRecipientSent,
  markBroadcastRecipientRetry,
  markBroadcastRecipientFailed
} from '../../db/queries/broadcastJobs.js';
import {
  getTelegramErrorCode,
  getTelegramErrorMessage,
  isRetryableTelegramError,
  getBroadcastRetryDelay
} from '../utils/telegramErrors.js';

const WORKER_LOCK_ID = 724681239403n;
const IDLE_DELAY_MS = 1500;
const SEND_INTERVAL_MS = 50;
const MAX_ATTEMPTS = 5;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function startBroadcastWorker(api, dependencies = {}) {
  const getPoolFn = dependencies.getPool || getPool;
  const claimRecipient = dependencies.claimNextBroadcastRecipient || claimNextBroadcastRecipient;
  const markSent = dependencies.markBroadcastRecipientSent || markBroadcastRecipientSent;
  const markRetry = dependencies.markBroadcastRecipientRetry || markBroadcastRecipientRetry;
  const markFailed = dependencies.markBroadcastRecipientFailed || markBroadcastRecipientFailed;
  const sleepFn = dependencies.sleep || sleep;
  let stopped = false;
  let loopPromise = null;
  let lockClient = null;

  async function run() {
    try {
      while (!stopped) {
        try {
          lockClient = await getPoolFn().connect();
          const lockResult = await lockClient.query(
            'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
            [WORKER_LOCK_ID.toString()]
          );
          if (lockResult.rows[0]?.acquired) break;

          console.info('[BROADCAST WORKER] Another instance owns the worker lock; retrying shortly.');
          lockClient.release();
          lockClient = null;
        } catch (error) {
          if (lockClient) {
            lockClient.release();
            lockClient = null;
          }
          console.error('[BROADCAST WORKER] Could not acquire worker lock:', error.message);
        }
        await sleepFn(5000);
      }

      if (stopped) return;
      console.info('[BROADCAST WORKER] Durable broadcast worker started.');
      while (!stopped) {
        try {
          await lockClient.query('SELECT 1');
        } catch (error) {
          console.error('[BROADCAST WORKER] Leadership connection lost; stopping this worker:', error.message);
          break;
        }

        let recipient;
        try {
          recipient = await claimRecipient();
        } catch (error) {
          console.error('[BROADCAST WORKER] Queue claim failed:', error.message);
          await sleepFn(3000);
          continue;
        }

        if (!recipient) {
          await sleepFn(IDLE_DELAY_MS);
          continue;
        }

        try {
          const message = `📢 INSTITUT RASMIY E'LONI:\n\n${recipient.message_text}`;
          await api.sendMessage(recipient.user_id, message);
          await markSent(recipient.id);
        } catch (error) {
          const message = getTelegramErrorMessage(error);
          if (isRetryableTelegramError(error) && Number(recipient.attempts) < MAX_ATTEMPTS) {
            const backoff = getBroadcastRetryDelay(error, recipient.attempts);
            await markRetry(recipient.id, {
              delaySeconds: backoff,
              error: message
            });
            console.warn(`[BROADCAST WORKER] Temporary delivery failure recipient=${recipient.id} retry_in_s=${backoff}`);
          } else {
            await markFailed(recipient.id, message);
            console.warn(`[BROADCAST WORKER] Permanent delivery failure recipient=${recipient.id} code=${getTelegramErrorCode(error) || 'unknown'}`);
          }
        }

        await sleepFn(SEND_INTERVAL_MS);
      }
    } catch (error) {
      console.error('[BROADCAST WORKER] Worker stopped unexpectedly:', error.message);
    } finally {
      if (lockClient) {
        try {
          await lockClient.query('SELECT pg_advisory_unlock($1::bigint)', [WORKER_LOCK_ID.toString()]);
        } catch (error) {
          console.error('[BROADCAST WORKER] Failed to release worker lock:', error.message);
        }
        lockClient.release();
        lockClient = null;
      }
      console.info('[BROADCAST WORKER] Worker stopped.');
    }
  }

  async function supervise() {
    while (!stopped) {
      await run();
      if (!stopped) {
        console.warn('[BROADCAST WORKER] Worker loop exited; retrying leadership and queue processing.');
        await sleepFn(5000);
      }
    }
  }

  loopPromise = supervise();

  return async function stopBroadcastWorker() {
    stopped = true;
    if (loopPromise) await loopPromise;
  };
}
