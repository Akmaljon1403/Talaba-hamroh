import { getPool, query } from '../pool.js';
import { insertAdminAuditEvent } from './adminAudit.js';

const MAX_ATTEMPTS = 5;

function positiveId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`${label} noto‘g‘ri.`);
  return id;
}

export async function enqueueSupportMessage({
  conversationId,
  senderRole,
  senderId,
  messageText,
  deliveries,
  actorId = null
}, poolOverride = null) {
  const conversation = positiveId(conversationId, 'Yordam suhbati IDsi');
  const sender = positiveId(senderId, 'Xabar yuboruvchi IDsi');
  const body = String(messageText || '').trim();
  if (!['user', 'admin'].includes(senderRole)) throw new Error('Xabar yuboruvchi turi noto‘g‘ri.');
  if (!body || body.length > 3500) throw new Error('Yordam xabari 1–3500 belgidan iborat bo‘lishi kerak.');
  if (!Array.isArray(deliveries) || deliveries.length === 0) {
    throw new Error('Yordam xabari uchun kamida bitta qabul qiluvchi kerak.');
  }

  const pool = poolOverride || getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const messageResult = await client.query(
      `INSERT INTO support_messages (conversation_id, sender_role, sender_id, message_text)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [conversation, senderRole, sender, body]
    );
    const supportMessageId = messageResult.rows[0].id;
    await client.query(
      'UPDATE support_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [conversation]
    );

    for (const delivery of deliveries) {
      const recipientId = positiveId(delivery.recipientId, 'Xabar qabul qiluvchi IDsi');
      const fallbackIds = Array.isArray(delivery.fallbackRecipientIds)
        ? delivery.fallbackRecipientIds.map((id) => positiveId(id, 'Zaxira qabul qiluvchi IDsi'))
        : [];
      const parseMode = delivery.parseMode || null;
      if (parseMode && !['HTML', 'Markdown', 'MarkdownV2'].includes(parseMode)) {
        throw new Error('Telegram parse_mode qiymati noto‘g‘ri.');
      }

      await client.query(
        `INSERT INTO support_outbox
           (conversation_id, support_message_id, recipient_id, message_text, parse_mode, reply_markup, fallback_recipient_ids)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
         ON CONFLICT (support_message_id, recipient_id) DO NOTHING`,
        [
          conversation,
          supportMessageId,
          recipientId,
          String(delivery.messageText || body),
          parseMode,
          delivery.replyMarkup ? JSON.stringify(delivery.replyMarkup) : null,
          JSON.stringify(fallbackIds)
        ]
      );
    }

    if (senderRole === 'admin' && actorId) {
      await insertAdminAuditEvent(client, {
        actorId, action: 'support.reply_sent', targetType: 'support_conversation', targetId: conversation
      });
    }
    await client.query('COMMIT');
    return { supportMessageId, queuedDeliveries: deliveries.length };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[SUPPORT OUTBOX] Rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function queueFallbackDeliveries(client, row) {
  const fallbackIds = Array.isArray(row.fallback_recipient_ids) ? row.fallback_recipient_ids : [];
  let queued = 0;
  for (const recipientId of fallbackIds) {
    const inserted = await client.query(
      `INSERT INTO support_outbox
         (conversation_id, support_message_id, recipient_id, message_text, parse_mode, reply_markup)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (support_message_id, recipient_id) DO NOTHING`,
      [row.conversation_id, row.support_message_id, recipientId, row.message_text, row.parse_mode, row.reply_markup ? JSON.stringify(row.reply_markup) : null]
    );
    queued += inserted.rowCount;
  }
  return queued;
}

async function recoverExpiredSupportDeliveries() {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const expired = await client.query(
      `SELECT id, conversation_id, support_message_id, message_text, parse_mode, reply_markup, fallback_recipient_ids
         FROM support_outbox
        WHERE status = 'sending'
          AND locked_at < CURRENT_TIMESTAMP - INTERVAL '2 minutes'
          AND attempts >= $1
        FOR UPDATE SKIP LOCKED`,
      [MAX_ATTEMPTS]
    );

    let recovered = 0;
    for (const row of expired.rows) {
      await client.query(
        `UPDATE support_outbox
            SET status = 'failed',
                locked_at = NULL,
                last_error = COALESCE(last_error, 'Worker lease expired after maximum attempts')
          WHERE id = $1`,
        [row.id]
      );
      recovered += await queueFallbackDeliveries(client, row);
    }

    await client.query('COMMIT');
    return recovered;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[SUPPORT OUTBOX] Recovery rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function claimNextSupportDelivery() {
  await recoverExpiredSupportDeliveries();

  const result = await query(
    `WITH candidate AS (
       SELECT id
         FROM support_outbox
        WHERE attempts < $1
          AND (
            (status = 'pending' AND next_attempt_at <= CURRENT_TIMESTAMP)
            OR
            (status = 'sending' AND locked_at < CURRENT_TIMESTAMP - INTERVAL '2 minutes')
          )
        ORDER BY id
        FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
     UPDATE support_outbox o
        SET status = 'sending',
            attempts = o.attempts + 1,
            locked_at = CURRENT_TIMESTAMP
       FROM candidate c
      WHERE o.id = c.id
     RETURNING o.id, o.recipient_id, o.message_text, o.parse_mode, o.reply_markup, o.attempts`,
    [MAX_ATTEMPTS]
  );
  return result.rows[0] || null;
}

export async function markSupportDeliverySent(deliveryId) {
  await query(
    `UPDATE support_outbox
        SET status = 'sent', sent_at = CURRENT_TIMESTAMP, locked_at = NULL, last_error = NULL
      WHERE id = $1 AND status = 'sending'`,
    [deliveryId]
  );
}

export async function markSupportDeliveryRetry(deliveryId, { delaySeconds, error }) {
  await query(
    `UPDATE support_outbox
        SET status = 'pending',
            next_attempt_at = CURRENT_TIMESTAMP + ($2 * INTERVAL '1 second'),
            locked_at = NULL,
            last_error = LEFT($3, 500)
      WHERE id = $1 AND status = 'sending' AND attempts < $4`,
    [deliveryId, Math.max(1, Math.min(3600, Number(delaySeconds) || 30)), String(error || 'Telegram delivery failed'), MAX_ATTEMPTS]
  );
}

export async function markSupportDeliveryFailed(deliveryId, error, poolOverride = null) {
  const pool = poolOverride || getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT conversation_id, support_message_id, message_text, parse_mode, reply_markup, fallback_recipient_ids
         FROM support_outbox
        WHERE id = $1 AND status = 'sending'
        FOR UPDATE`,
      [deliveryId]
    );
    if (!result.rowCount) {
      await client.query('COMMIT');
      return { failed: false, fallbackQueued: 0 };
    }

    const row = result.rows[0];
    await client.query(
      `UPDATE support_outbox
          SET status = 'failed', locked_at = NULL, last_error = LEFT($2, 500)
        WHERE id = $1`,
      [deliveryId, String(error || 'Telegram delivery failed')]
    );

    const fallbackQueued = await queueFallbackDeliveries(client, row);

    await client.query('COMMIT');
    return { failed: true, fallbackQueued };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[SUPPORT OUTBOX] Failure rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function closeSupportConversationAndQueueNotification(conversationId, messageText, actorIdOrPool = null, poolOverride = null) {
  // Preserve the earlier test/integration signature where the pool was argument three.
  const actorId = actorIdOrPool && typeof actorIdOrPool.connect === 'function' ? null : actorIdOrPool;
  const pool = actorIdOrPool && typeof actorIdOrPool.connect === 'function' ? actorIdOrPool : (poolOverride || getPool());
  const conversation = positiveId(conversationId, 'Yordam suhbati IDsi');
  const body = String(messageText || '').trim();
  if (!body || body.length > 3500) throw new Error('Yopilish bildirishnomasi 1–3500 belgidan iborat bo‘lishi kerak.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const closed = await client.query(
      `UPDATE support_conversations
          SET status = 'closed', closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND status = 'open'
        RETURNING user_id`,
      [conversation]
    );
    if (!closed.rowCount) {
      await client.query('COMMIT');
      return null;
    }

    const userId = closed.rows[0].user_id;
    await client.query(
      `DELETE FROM user_workflow_states
        WHERE (user_id = $1 AND scope = 'support' AND state->>'mode' = 'user')
           OR (scope = 'support'
               AND state->>'mode' = 'admin_reply'
               AND state->>'conversationId' = $2)`,
      [userId, String(conversation)]
    );
    await client.query(
      `INSERT INTO support_outbox (conversation_id, recipient_id, message_text)
       VALUES ($1, $2, $3)`,
      [conversation, userId, body]
    );

    if (actorId) {
      await insertAdminAuditEvent(client, {
        actorId, action: 'support.conversation_closed', targetType: 'support_conversation', targetId: conversation
      });
    }
    await client.query('COMMIT');
    return { userId };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[SUPPORT OUTBOX] Close transaction rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}
