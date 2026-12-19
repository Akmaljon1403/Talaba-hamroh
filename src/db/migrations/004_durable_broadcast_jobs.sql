CREATE TABLE IF NOT EXISTS broadcast_jobs (
  id BIGSERIAL PRIMARY KEY,
  created_by BIGINT NOT NULL,
  message_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'completed_with_errors', 'cancelled')),
  total_recipients INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS broadcast_recipients (
  id BIGSERIAL PRIMARY KEY,
  job_id BIGINT NOT NULL REFERENCES broadcast_jobs(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  last_error TEXT,
  UNIQUE (job_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_queue
  ON broadcast_recipients (next_attempt_at, id)
  WHERE status IN ('pending', 'sending');

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_job_status
  ON broadcast_recipients (job_id, status);
