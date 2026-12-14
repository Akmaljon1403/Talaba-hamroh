import { getPool, query } from '../pool.js';
import { insertAdminAuditEvent } from './adminAudit.js';

const MAX_ATTEMPTS = 5;

export async function createBroadcastJob({ createdBy, messageText }) {
  const adminId = Number(createdBy);
  const body = String(messageText || '').trim();
  if (!Number.isSafeInteger(adminId) || adminId <= 0) {
    throw new Error('E’lon muallifi Telegram IDsi noto‘g‘ri.');
  }
  if (!body || body.length > 3500) {
    throw new Error('E’lon matni 1–3500 belgidan iborat bo‘lishi kerak.');
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const jobResult = await client.query(
      `INSERT INTO broadcast_jobs (created_by, message_text, status)
       VALUES ($1, $2, 'queued')
       RETURNING id`,
      [adminId, body]
    );
    const jobId = jobResult.rows[0].id;

    const recipientsResult = await client.query(
      `INSERT INTO broadcast_recipients (job_id, user_id)
       SELECT $1, id FROM users
       ON CONFLICT (job_id, user_id) DO NOTHING`,
      [jobId]
    );

    await client.query(
      `UPDATE broadcast_jobs
          SET total_recipients = $2,
              status = CASE WHEN $2 = 0 THEN 'completed' ELSE 'queued' END,
              completed_at = CASE WHEN $2 = 0 THEN CURRENT_TIMESTAMP ELSE NULL END
        WHERE id = $1`,
      [jobId, recipientsResult.rowCount]
    );

    await client.query(
      `INSERT INTO announcements (title, content, target_audience, created_by)
       VALUES ($1, $2, 'all', $3)`,
      ["Admin e’loni", body, adminId]
    );

    await insertAdminAuditEvent(client, {
      actorId: adminId,
      action: 'broadcast.created',
      targetType: 'broadcast_job',
      targetId: jobId,
      metadata: { recipient_count: recipientsResult.rowCount }
    });

    await client.query('COMMIT');
    return { id: jobId, totalRecipients: recipientsResult.rowCount };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[BROADCAST] Rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}


export async function cancelBroadcastJob(jobId, cancelledBy, poolOverride = null) {
  const id = Number(jobId);
  const adminId = Number(cancelledBy);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('E’lon vazifasi IDsi noto‘g‘ri.');
  if (!Number.isSafeInteger(adminId) || adminId <= 0) throw new Error('Administrator IDsi noto‘g‘ri.');
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE broadcast_jobs SET status = 'cancelled', completed_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND status IN ('queued', 'running') RETURNING id`,
      [id]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return { cancelled: false };
    }
    await client.query(
      `UPDATE broadcast_recipients SET status = 'cancelled', locked_at = NULL
        WHERE job_id = $1 AND status = 'pending'`,
      [id]
    );
    await insertAdminAuditEvent(client, {
      actorId: adminId,
      action: 'broadcast.cancelled',
      targetType: 'broadcast_job',
      targetId: id
    });
    await client.query('COMMIT');
    return { cancelled: true, id, cancelledBy: adminId };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[BROADCAST] Cancellation rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function claimNextBroadcastRecipient() {
  await query(
    `WITH expired AS (
       UPDATE broadcast_recipients
          SET status = 'failed',
              locked_at = NULL,
              last_error = COALESCE(last_error, 'Worker lease expired after maximum attempts')
        WHERE status = 'sending'
          AND locked_at < CURRENT_TIMESTAMP - INTERVAL '2 minutes'
          AND attempts >= $1
        RETURNING job_id
     ),
     expired_counts AS (
       SELECT job_id, COUNT(*)::int AS failed_delta
         FROM expired
        GROUP BY job_id
     )
     UPDATE broadcast_jobs j
        SET failed_count = j.failed_count + expired_counts.failed_delta,
            status = CASE
              WHEN j.status = 'cancelled' THEN 'cancelled'
              WHEN j.sent_count + j.failed_count + expired_counts.failed_delta >= j.total_recipients
                THEN CASE WHEN j.failed_count + expired_counts.failed_delta > 0 THEN 'completed_with_errors' ELSE 'completed' END
              ELSE 'running'
            END,
            completed_at = CASE
              WHEN j.status = 'cancelled' THEN j.completed_at
              WHEN j.sent_count + j.failed_count + expired_counts.failed_delta >= j.total_recipients
                THEN COALESCE(j.completed_at, CURRENT_TIMESTAMP)
              ELSE NULL
            END
       FROM expired_counts
      WHERE j.id = expired_counts.job_id`,
    [MAX_ATTEMPTS]
  );

  const result = await query(
    `WITH candidate AS (
       SELECT r.id
         FROM broadcast_recipients r
         JOIN broadcast_jobs j ON j.id = r.job_id
        WHERE j.status IN ('queued', 'running')
          AND r.attempts < $1
          AND (
            (r.status = 'pending' AND r.next_attempt_at <= CURRENT_TIMESTAMP)
            OR
            (r.status = 'sending' AND r.locked_at < CURRENT_TIMESTAMP - INTERVAL '2 minutes')
          )
        ORDER BY r.id
        FOR UPDATE OF r SKIP LOCKED
        LIMIT 1
     )
     UPDATE broadcast_recipients r
        SET status = 'sending',
            attempts = r.attempts + 1,
            locked_at = CURRENT_TIMESTAMP
       FROM candidate c
      WHERE r.id = c.id
     RETURNING r.id, r.job_id, r.user_id, r.attempts,
               (SELECT message_text FROM broadcast_jobs WHERE id = r.job_id) AS message_text`,
    [MAX_ATTEMPTS]
  );

  if (!result.rows[0]) return null;
  await query(
    `UPDATE broadcast_jobs
        SET status = 'running', started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
      WHERE id = $1 AND status = 'queued'`,
    [result.rows[0].job_id]
  );
  return result.rows[0];
}

export async function markBroadcastRecipientSent(recipientId) {
  await query(
    `WITH updated AS (
       UPDATE broadcast_recipients
          SET status = 'sent', sent_at = CURRENT_TIMESTAMP, locked_at = NULL, last_error = NULL
        WHERE id = $1 AND status = 'sending'
        RETURNING job_id
     )
     UPDATE broadcast_jobs j
        SET sent_count = j.sent_count + 1,
            status = CASE
              WHEN j.status = 'cancelled' THEN 'cancelled'
              WHEN j.sent_count + 1 + j.failed_count >= j.total_recipients
                THEN CASE WHEN j.failed_count > 0 THEN 'completed_with_errors' ELSE 'completed' END
              ELSE 'running'
            END,
            completed_at = CASE
              WHEN j.status = 'cancelled' THEN j.completed_at
              WHEN j.sent_count + 1 + j.failed_count >= j.total_recipients
                THEN COALESCE(j.completed_at, CURRENT_TIMESTAMP)
              ELSE NULL
            END
       WHERE j.id IN (SELECT job_id FROM updated)`,
    [recipientId]
  );
}

export async function markBroadcastRecipientRetry(recipientId, { delaySeconds, error }) {
  await query(
    `WITH updated AS (
       UPDATE broadcast_recipients
          SET status = CASE WHEN (SELECT status FROM broadcast_jobs WHERE id = broadcast_recipients.job_id) = 'cancelled' THEN 'cancelled' WHEN attempts >= $3 THEN 'failed' ELSE 'pending' END,
              next_attempt_at = CURRENT_TIMESTAMP + ($2 * INTERVAL '1 second'),
              locked_at = NULL,
              last_error = LEFT($4, 500)
        WHERE id = $1 AND status = 'sending'
        RETURNING job_id, status
     ),
     failed_delta AS (
       SELECT job_id, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count
         FROM updated
        GROUP BY job_id
     )
     UPDATE broadcast_jobs j
        SET failed_count = j.failed_count + failed_delta.failed_count,
            status = CASE
              WHEN j.status = 'cancelled' THEN 'cancelled'
              WHEN j.sent_count + j.failed_count + failed_delta.failed_count >= j.total_recipients
                THEN CASE WHEN j.failed_count + failed_delta.failed_count > 0 THEN 'completed_with_errors' ELSE 'completed' END
              ELSE 'running'
            END,
            completed_at = CASE
              WHEN j.status = 'cancelled' THEN j.completed_at
              WHEN j.sent_count + j.failed_count + failed_delta.failed_count >= j.total_recipients
                THEN COALESCE(j.completed_at, CURRENT_TIMESTAMP)
              ELSE NULL
            END
       FROM failed_delta
      WHERE j.id = failed_delta.job_id`,
    [recipientId, Math.max(1, Math.min(3600, Number(delaySeconds) || 30)), MAX_ATTEMPTS, String(error || 'Telegram delivery failed')]
  );
}

export async function markBroadcastRecipientFailed(recipientId, error) {
  await query(
    `WITH updated AS (
       UPDATE broadcast_recipients
          SET status = 'failed', locked_at = NULL, last_error = LEFT($2, 500)
        WHERE id = $1 AND status = 'sending'
        RETURNING job_id
     )
     UPDATE broadcast_jobs j
        SET failed_count = j.failed_count + 1,
            status = CASE
              WHEN j.status = 'cancelled' THEN 'cancelled'
              WHEN j.sent_count + j.failed_count + 1 >= j.total_recipients
                THEN 'completed_with_errors'
              ELSE 'running'
            END,
            completed_at = CASE
              WHEN j.status = 'cancelled' THEN j.completed_at
              WHEN j.sent_count + j.failed_count + 1 >= j.total_recipients
                THEN COALESCE(j.completed_at, CURRENT_TIMESTAMP)
              ELSE NULL
            END
       WHERE j.id IN (SELECT job_id FROM updated)`,
    [recipientId, String(error || 'Telegram delivery failed')]
  );
}

export async function getBroadcastJob(jobId) {
  const result = await query(
    `SELECT id, status, total_recipients, sent_count, failed_count,
              (SELECT COUNT(*)::int FROM broadcast_recipients r WHERE r.job_id = broadcast_jobs.id AND r.status = 'cancelled') AS cancelled_count,
              created_at, completed_at
       FROM broadcast_jobs WHERE id = $1`,
    [jobId]
  );
  return result.rows[0] || null;
}

export async function getRecentBroadcastJobs(limit = 5) {
  const safeLimit = Math.max(1, Math.min(20, Number.parseInt(limit, 10) || 5));
  const result = await query(
    `SELECT id, status, total_recipients, sent_count, failed_count,
              (SELECT COUNT(*)::int FROM broadcast_recipients r WHERE r.job_id = broadcast_jobs.id AND r.status = 'cancelled') AS cancelled_count,
              created_at, completed_at
       FROM broadcast_jobs
      ORDER BY created_at DESC
      LIMIT $1`,
    [safeLimit]
  );
  return result.rows;
}
