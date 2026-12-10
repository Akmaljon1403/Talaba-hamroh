import { getPool } from '../../db/pool.js';
import {
  claimNextBroadcastRecipient,
  markBroadcastRecipientSent,
  markBroadcastRecipientRetry,
  markBroadcastRecipientFailed
} from '../../db/queries/broadcastJobs.js';
import { escapeHtml } from '../utils/formatters.js';

const WORKER_LOCK_ID = 724681239403n;
const IDLE_DELAY_MS = 1500;
const SEND_INTERVAL_MS = 50;
const MAX_ATTEMPTS = 5;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getTelegramErrorCode(error) {
  return Number(error?.error_code || error?.error?.error_code || 0);
}

function getRetryAfter(error) {
  const seconds = Number(
    error?.parameters?.retry_after ??
    error?.error?.parameters?.retry_after ??
    error?.payload?.parameters?.retry_after
  );
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function getErrorMessage(error) {
  return String(error?.description || error?.message || 'Telegram delivery failed').slice(0, 500);
}

function isRetryable(error) {
  const code = getTelegramErrorCode(error);
  return code === 429 || code >= 500 || code === 0;
}

export function startBroadcastWorker(api) {
  let stopped = false;
  let loopPromise = null;
  let lockClient = null;

  async function run() {
    try {
      while (!stopped) {
        try {
          lockClient = await getPool().connect();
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
        await sleep(5000);
      }

      if (stopped) return;
      console.info('[BROADCAST WORKER] Durable broadcast worker started.');
      while (!stopped) {
        let recipient;
        try {
          recipient = await claimNextBroadcastRecipient();
        } catch (error) {
          console.error('[BROADCAST WORKER] Queue claim failed:', error.message);
          await sleep(3000);
          continue;
        }

        if (!recipient) {
          await sleep(IDLE_DELAY_MS);
          continue;
        }

        try {
          const message = `📢 <b>INSTITUT RASMIY E'LONI:</b>\\n\\n${escapeHtml(recipient.message_text)}`;
          await api.sendMessage(recipient.user_id, message, { parse_mode: 'HTML' });
          await markBroadcastRecipientSent(recipient.id);
        } catch (error) {
          const message = getErrorMessage(error);
          if (isRetryable(error) && Number(recipient.attempts) < MAX_ATTEMPTS) {
            const retryAfter = getRetryAfter(error);
            const backoff = retryAfter || Math.min(900, 15 * (2 ** (Number(recipient.attempts) - 1)));
            await markBroadcastRecipientRetry(recipient.id, {
              delaySeconds: backoff,
              error: message
            });
            console.warn(`[BROADCAST WORKER] Temporary delivery failure recipient=${recipient.id} retry_in_s=${backoff}`);
          } else {
            await markBroadcastRecipientFailed(recipient.id, message);
            console.warn(`[BROADCAST WORKER] Permanent delivery failure recipient=${recipient.id} code=${getTelegramErrorCode(error) || 'unknown'}`);
          }
        }

        await sleep(SEND_INTERVAL_MS);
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

  loopPromise = run();

  return async function stopBroadcastWorker() {
    stopped = true;
    if (loopPromise) await loopPromise;
  };
}
