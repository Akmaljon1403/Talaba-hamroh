-- Durable conversational input state.
-- A single active workflow is stored per Telegram user and expires automatically.
CREATE TABLE IF NOT EXISTS user_workflow_states (
  user_id BIGINT PRIMARY KEY,
  state JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_workflow_states_expiry
  ON user_workflow_states (expires_at);
