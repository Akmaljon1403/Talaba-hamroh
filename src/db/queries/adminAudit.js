import { query } from '../pool.js';

const ALLOWED_ACTIONS = new Set([
  'broadcast.created',
  'broadcast.cancelled',
  'admin.role_granted',
  'admin.role_revoked',
  'content.record_updated',
  'content.book_added',
  'content.teacher_added',
  'feedback.reviewed',
  'unanswered.resolved',
  'support.reply_sent',
  'support.conversation_closed'
]);

const ALLOWED_METADATA_KEYS = new Set([
  'recipient_count',
  'status',
  'role',
  'entity',
  'field',
  'title'
]);

export async function insertAdminAuditEvent(client, {
  actorId,
  action,
  targetType = null,
  targetId = null,
  metadata = {}
}) {
  const actor = Number(actorId);
  if (!Number.isSafeInteger(actor) || actor <= 0) {
    throw new Error('Audit actor Telegram IDsi noto‘g‘ri.');
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error('Audit amal turi ruxsat etilmagan.');
  }
  if (targetType !== null && (typeof targetType !== 'string' || !/^[a-z_]{1,40}$/.test(targetType))) {
    throw new Error('Audit target turi noto‘g‘ri.');
  }
  if (targetId !== null && !/^[a-zA-Z0-9_-]{1,80}$/.test(String(targetId))) {
    throw new Error('Audit target IDsi noto‘g‘ri.');
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error('Audit metadata obyekt bo‘lishi kerak.');
  }

  const safeMetadata = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!ALLOWED_METADATA_KEYS.has(key)) throw new Error('Audit metadata maydoni ruxsat etilmagan.');
    if (typeof value === 'string') {
      if (value.length > 80) throw new Error('Audit metadata qiymati juda uzun.');
    } else if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error('Audit metadata qiymati noto‘g‘ri.');
    }
    safeMetadata[key] = value;
  }

  await client.query(
    `INSERT INTO admin_audit_logs
       (actor_telegram_id, action, target_type, target_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actor, action, targetType, targetId === null ? null : String(targetId), JSON.stringify(safeMetadata)]
  );
}


export async function getRecentAdminAuditEvents(limit = 20) {
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 50)) : 20;
  const result = await query(
    `SELECT id, actor_telegram_id, action, target_type, target_id, metadata, created_at
       FROM admin_audit_logs
      ORDER BY created_at DESC, id DESC
      LIMIT $1`,
    [safeLimit]
  );
  return result.rows;
}

/**
 * Executes an administrator mutation and its audit event atomically.
 * The callback must use the supplied PostgreSQL client for every DB write.
 */
export async function runAuditedAdminMutation({
  actorId,
  action,
  targetType,
  targetId = null,
  metadata = {},
  mutate
}, poolOverride = null) {
  if (typeof mutate !== 'function') throw new Error('Audit mutation callbacki talab qilinadi.');
  const { getPool } = await import('../pool.js');
  const pool = poolOverride || getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await mutate(client);
    if (result) {
      await insertAdminAuditEvent(client, { actorId, action, targetType, targetId: targetId ?? result.id ?? null, metadata });
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('[ADMIN AUDIT] Rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}
