import { query, getPool } from '../pool.js';
import { insertAdminAuditEvent } from './adminAudit.js';

export async function logUnansweredQuestion(userId, queryText) {
  const sql = `
    INSERT INTO unanswered_questions (user_id, query_text)
    VALUES ($1, $2)
    RETURNING *;
  `;
  const res = await query(sql, [userId, queryText.trim()]);
  return res.rows[0];
}

export async function getUnansweredQuestions(limit = 30) {
  const sql = `
    SELECT uq.*, u.first_name, u.username
    FROM unanswered_questions uq
    LEFT JOIN users u ON u.id = uq.user_id
    WHERE uq.status = 'pending'
    ORDER BY uq.created_at DESC
    LIMIT $1;
  `;
  const res = await query(sql, [limit]);
  return res.rows;
}

export async function resolveUnansweredQuestion(id, actorId, poolOverride = null) {
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      "UPDATE unanswered_questions SET status = 'resolved' WHERE id = $1 AND status = 'pending' RETURNING id",
      [id]
    );
    if (!res.rowCount) { await client.query('COMMIT'); return null; }
    await insertAdminAuditEvent(client, {
      actorId, action: 'unanswered.resolved', targetType: 'unanswered_question', targetId: res.rows[0].id
    });
    await client.query('COMMIT');
    return res.rows[0];
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[UNANSWERED] Rollback failed:', rollbackError.message); }
    throw error;
  } finally { client.release(); }
}
