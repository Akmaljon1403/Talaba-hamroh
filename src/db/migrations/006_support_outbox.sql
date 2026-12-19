CREATE TABLE IF NOT EXISTS support_outbox (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  support_message_id BIGINT REFERENCES support_messages(id) ON DELETE CASCADE,
  recipient_id BIGINT NOT NULL,
  message_text TEXT NOT NULL,
  parse_mode TEXT CHECK (parse_mode IS NULL OR parse_mode IN ('HTML', 'Markdown', 'MarkdownV2')),
  reply_markup JSONB,
  fallback_recipient_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (support_message_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_support_outbox_queue
  ON support_outbox (next_attempt_at, id)
  WHERE status IN ('pending', 'sending');

CREATE INDEX IF NOT EXISTS idx_support_outbox_conversation
  ON support_outbox (conversation_id, created_at DESC);
