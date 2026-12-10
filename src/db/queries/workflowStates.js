import { query } from '../pool.js';

const DEFAULT_TTL_HOURS = 24;
const VALID_SCOPES = new Set(['support', 'admin', 'admin_edit', 'feedback', 'general']);

function validateUserId(userId) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error('Workflow holati uchun Telegram foydalanuvchi IDsi noto‘g‘ri.');
  }
  return id;
}

function validateScope(scope) {
  if (scope == null) return null;
  if (typeof scope !== 'string' || !VALID_SCOPES.has(scope)) {
    throw new Error('Workflow scope qiymati noto‘g‘ri.');
  }
  return scope;
}

export async function setWorkflowState(userId, state, ttlHours = DEFAULT_TTL_HOURS) {
  const id = validateUserId(userId);
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('Workflow holati obyekt ko‘rinishida bo‘lishi kerak.');
  }
  const scope = validateScope(state.scope);
  if (!scope) throw new Error('Workflow scope ko‘rsatilishi shart.');
  if (!Number.isFinite(ttlHours) || ttlHours <= 0 || ttlHours > 168) {
    throw new Error('Workflow muddati 1 soatdan 7 kungacha bo‘lishi kerak.');
  }

  await query(
    `INSERT INTO user_workflow_states (user_id, scope, state, expires_at, updated_at)
     VALUES ($1, $2, $3::jsonb, CURRENT_TIMESTAMP + ($4 * INTERVAL '1 hour'), CURRENT_TIMESTAMP)
     ON CONFLICT (user_id, scope) DO UPDATE
       SET state = EXCLUDED.state,
           expires_at = EXCLUDED.expires_at,
           updated_at = CURRENT_TIMESTAMP`,
    [id, scope, JSON.stringify(state), ttlHours]
  );
}

export async function getWorkflowState(userId, scope = null) {
  const id = validateUserId(userId);
  const safeScope = validateScope(scope);
  const result = safeScope
    ? await query(
      `SELECT state
         FROM user_workflow_states
        WHERE user_id = $1 AND scope = $2 AND expires_at > CURRENT_TIMESTAMP
        LIMIT 1`,
      [id, safeScope]
    )
    : await query(
      `SELECT state
         FROM user_workflow_states
        WHERE user_id = $1 AND expires_at > CURRENT_TIMESTAMP
        ORDER BY updated_at DESC
        LIMIT 1`,
      [id]
    );
  return result.rows[0]?.state || null;
}

export async function deleteWorkflowState(userId, scope = null) {
  const id = validateUserId(userId);
  const safeScope = validateScope(scope);
  if (safeScope) {
    await query('DELETE FROM user_workflow_states WHERE user_id = $1 AND scope = $2', [id, safeScope]);
  } else {
    await query('DELETE FROM user_workflow_states WHERE user_id = $1', [id]);
  }
}

export async function deleteSupportWorkflowStatesForConversation(userId, conversationId) {
  const id = validateUserId(userId);
  const conversation = String(conversationId);
  if (!/^\d+$/.test(conversation)) {
    throw new Error('Yordam suhbati IDsi noto‘g‘ri.');
  }

  await query(
    `DELETE FROM user_workflow_states
      WHERE (user_id = $1 AND scope = 'support' AND state->>'mode' = 'user')
         OR (scope = 'support'
             AND state->>'mode' = 'admin_reply'
             AND state->>'conversationId' = $2)`,
    [id, conversation]
  );
}

export async function getActiveWorkflowStates(userId) {
  const id = validateUserId(userId);
  const result = await query(
    `SELECT scope, state
       FROM user_workflow_states
      WHERE user_id = $1 AND expires_at > CURRENT_TIMESTAMP`,
    [id]
  );
  return Object.fromEntries(result.rows.map((row) => [row.scope, row.state]));
}
