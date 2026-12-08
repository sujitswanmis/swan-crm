-- Additive performance indexes for Analytics queries (checklist_submissions & whatsapp_message_logs)
-- Safe to re-run (idempotent)

CREATE INDEX IF NOT EXISTS idx_checklist_submissions_tenant_period
  ON public.checklist_submissions (tenant_id, period_key text_pattern_ops);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'whatsapp_message_logs' AND column_name = 'sent_at'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_whatsapp_message_logs_sent_at
      ON public.whatsapp_message_logs (sent_at);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'whatsapp_message_logs' AND column_name = 'created_at'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_whatsapp_message_logs_created_at
      ON public.whatsapp_message_logs (created_at);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'whatsapp_message_logs' AND column_name = 'lead_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_whatsapp_message_logs_lead_id
      ON public.whatsapp_message_logs (lead_id);
  END IF;
END $$;
