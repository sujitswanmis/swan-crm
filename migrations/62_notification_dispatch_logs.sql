-- Additive table for scheduled/cron & deduplicated push notification dispatch tracking
CREATE TABLE IF NOT EXISTS notification_dispatch_logs (
  id BIGSERIAL PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL DEFAULT 'system',
  user_id UUID,
  title TEXT,
  platforms TEXT[] DEFAULT ARRAY[]::TEXT[],
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_dispatch_logs_dispatched_at
  ON notification_dispatch_logs (dispatched_at DESC);
