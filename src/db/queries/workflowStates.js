import { query } from '../pool.js';

const DEFAULT_TTL_HOURS = 24;

function validateUserId(userId) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error('Workflow holati uchun Telegram foydalanuvchi IDsi noto‘g‘ri.');
  }
  return id;
}

export async function setWorkflowState(userId, state, ttlHours = DEFAULT_TTL_HOURS) {
  const id = validateUserId(userId);
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('Workflow holati obyekt ko‘rinishida bo‘lishi kerak.');
  }
  if (!Number.isFinite(ttlHours) || ttlHours <= 0 || ttlHours > 168) {
    throw new Error('Workflow muddati 1 soatdan 7 kungacha bo‘lishi kerak.');
  }

  await query(
    `INSERT INTO user_workflow_states (user_id, state, expires_at, updated_at)
     VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP + ($3 * INTERVAL '1 hour'), CURRENT_TIMESTAMP)
     ON CONFLICT (user_id) DO UPDATE
       SET state = EXCLUDED.state,
           expires_at = EXCLUDED.expires_at,
           updated_at = CURRENT_TIMESTAMP`,
    [id, JSON.stringify(state), ttlHours]
  );
}

export async function getWorkflowState(userId) {
  const id = validateUserId(userId);
  const result = await query(
    `SELECT state
       FROM user_workflow_states
      WHERE user_id = $1 AND expires_at > CURRENT_TIMESTAMP
      LIMIT 1`,
    [id]
  );
  return result.rows[0]?.state || null;
}

export async function deleteWorkflowState(userId) {
  const id = validateUserId(userId);
  await query('DELETE FROM user_workflow_states WHERE user_id = $1', [id]);
}

export async function deleteSupportWorkflowStatesForConversation(userId, conversationId) {
  const id = validateUserId(userId);
  const conversation = String(conversationId);
  if (!/^\d+$/.test(conversation)) {
    throw new Error('Yordam suhbati IDsi noto‘g‘ri.');
  }

  await query(
    `DELETE FROM user_workflow_states
      WHERE (user_id = $1 AND state->>'scope' = 'support' AND state->>'mode' = 'user')
         OR (state->>'scope' = 'support'
             AND state->>'mode' = 'admin_reply'
             AND state->>'conversationId' = $2)`,
    [id, conversation]
  );
}
