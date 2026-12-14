import { query, getPool } from '../pool.js';
import { insertAdminAuditEvent } from './adminAudit.js';

export async function saveFeedback({ userId, userName, message }) {
  const sql = `
    INSERT INTO feedback (user_id, user_name, message)
    VALUES ($1, $2, $3)
    RETURNING *;
  `;
  const res = await query(sql, [userId, userName || null, message.trim()]);
  return res.rows[0];
}

export async function getRecentFeedback(limit = 20) {
  const sql = `
    SELECT * FROM feedback
    ORDER BY created_at DESC
    LIMIT $1;
  `;
  const res = await query(sql, [limit]);
  return res.rows;
}

export async function markFeedbackReviewed(id, actorId, poolOverride = null) {
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      "UPDATE feedback SET status = 'reviewed' WHERE id = $1 AND status <> 'reviewed' RETURNING id",
      [id]
    );
    if (!res.rowCount) { await client.query('COMMIT'); return null; }
    await insertAdminAuditEvent(client, {
      actorId, action: 'feedback.reviewed', targetType: 'feedback', targetId: res.rows[0].id
    });
    await client.query('COMMIT');
    return res.rows[0];
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[FEEDBACK] Rollback failed:', rollbackError.message); }
    throw error;
  } finally { client.release(); }
}
