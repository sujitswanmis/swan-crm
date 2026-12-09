-- Migration 70: Parallel Outgoing AI Campaign Concurrency & Auto-Dial Support
-- Additive and idempotent: safe to run independently without affecting existing rows.

ALTER TABLE IF EXISTS ai_campaigns
  ADD COLUMN IF NOT EXISTS max_concurrent_calls integer NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS ai_campaigns
  ADD COLUMN IF NOT EXISTS auto_dial boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN ai_campaigns.max_concurrent_calls IS
  'Maximum simultaneous outbound AI calls allowed per running campaign (clamped 1..10 in API).';
