import { getPool } from '../../db/pool.js';
import {
  claimNextSupportDelivery,
  markSupportDeliverySent,
  markSupportDeliveryRetry,
  markSupportDeliveryFailed
} from '../../db/queries/supportOutbox.js';
import {
  getTelegramErrorCode,
  isRetryableTelegramError,
  getBroadcastRetryDelay
} from '../utils/telegramErrors.js';

const WORKER_LOCK_ID = 724681239404n;
const IDLE_DELAY_MS = 1500;
const SEND_INTERVAL_MS = 200;
const MAX_ATTEMPTS = 5;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function startSupportOutboxWorker(api) {
  let stopped = false;
  let loopPromise = null;
  let lockClient = null;

  async function run() {
    try {
      while (!stopped) {
        try {
          lockClient = await getPool().connect();
          const result = await lockClient.query(
            'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
            [WORKER_LOCK_ID.toString()]
          );
          if (result.rows[0]?.acquired) break;

          console.info('[SUPPORT OUTBOX] Another instance owns the worker lock; retrying shortly.');
          lockClient.release();
          lockClient = null;
        } catch (error) {
          if (lockClient) {
            lockClient.release();
            lockClient = null;
          }
          console.error('[SUPPORT OUTBOX] Could not acquire worker lock:', error.message);
        }
        await sleep(5000);
      }

      if (stopped) return;
      console.info('[SUPPORT OUTBOX] Durable support delivery worker started.');

      while (!stopped) {
        try {
          await lockClient.query('SELECT 1');
        } catch (error) {
          console.error('[SUPPORT OUTBOX] Leadership connection lost; stopping this worker:', error.message);
          break;
        }

        let delivery;
        try {
          delivery = await claimNextSupportDelivery();
        } catch (error) {
          console.error('[SUPPORT OUTBOX] Queue claim failed:', error.message);
          await sleep(3000);
          continue;
        }

        if (!delivery) {
          await sleep(IDLE_DELAY_MS);
          continue;
        }

        try {
          const options = {};
          if (delivery.parse_mode) options.parse_mode = delivery.parse_mode;
          if (delivery.reply_markup) options.reply_markup = delivery.reply_markup;
          await api.sendMessage(delivery.recipient_id, delivery.message_text, options);
          await markSupportDeliverySent(delivery.id);
        } catch (error) {
          const message = String(error?.description || error?.message || 'Telegram delivery failed').slice(0, 500);
          if (isRetryableTelegramError(error) && Number(delivery.attempts) < MAX_ATTEMPTS) {
            const delaySeconds = getBroadcastRetryDelay(error, delivery.attempts);
            await markSupportDeliveryRetry(delivery.id, { delaySeconds, error: message });
            console.warn(`[SUPPORT OUTBOX] Temporary delivery failure id=${delivery.id} retry_in_s=${delaySeconds}`);
          } else {
            const result = await markSupportDeliveryFailed(delivery.id, message);
            console.warn(`[SUPPORT OUTBOX] Permanent delivery failure id=${delivery.id} code=${getTelegramErrorCode(error) || 'unknown'} fallback_queued=${result.fallbackQueued}`);
          }
        }

        await sleep(SEND_INTERVAL_MS);
      }
    } catch (error) {
      console.error('[SUPPORT OUTBOX] Worker stopped unexpectedly:', error.message);
    } finally {
      if (lockClient) {
        try {
          await lockClient.query('SELECT pg_advisory_unlock($1::bigint)', [WORKER_LOCK_ID.toString()]);
        } catch (error) {
          console.error('[SUPPORT OUTBOX] Failed to release worker lock:', error.message);
        }
        lockClient.release();
        lockClient = null;
      }
      console.info('[SUPPORT OUTBOX] Worker stopped.');
    }
  }

  async function supervise() {
    while (!stopped) {
      await run();
      if (!stopped) {
        console.warn('[SUPPORT OUTBOX] Worker loop exited; retrying leadership and queue processing.');
        await sleep(5000);
      }
    }
  }

  loopPromise = supervise();

  return async function stopSupportOutboxWorker() {
    stopped = true;
    if (loopPromise) await loopPromise;
  };
}
