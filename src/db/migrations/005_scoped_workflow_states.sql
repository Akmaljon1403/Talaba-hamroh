-- Allow independent durable workflows for the same Telegram account.
ALTER TABLE user_workflow_states
  ADD COLUMN IF NOT EXISTS scope TEXT;

UPDATE user_workflow_states
   SET scope = COALESCE(state->>'scope', 'general')
 WHERE scope IS NULL;

ALTER TABLE user_workflow_states
  ALTER COLUMN scope SET NOT NULL;

ALTER TABLE user_workflow_states
  DROP CONSTRAINT IF EXISTS user_workflow_states_pkey;

ALTER TABLE user_workflow_states
  ADD CONSTRAINT user_workflow_states_pkey PRIMARY KEY (user_id, scope);

CREATE INDEX IF NOT EXISTS idx_user_workflow_states_scope_expiry
  ON user_workflow_states (scope, expires_at);
