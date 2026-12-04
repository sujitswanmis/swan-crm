-- Additive table for Lead Update History Check-In / Check-Out Work Session Tracking
-- Strictly standalone: zero changes to existing leads, lead_notes, call_logs, or field_tasks tables.

CREATE TABLE IF NOT EXISTS public.lead_work_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT 'TNT00001',
  lead_id TEXT NOT NULL,
  lead_ref_id TEXT,
  lead_name TEXT,
  lead_company TEXT,
  user_id TEXT,
  user_name TEXT NOT NULL,
  user_role TEXT,
  session_date_ist DATE NOT NULL,
  check_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_out_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total_seconds INTEGER NOT NULL DEFAULT 0,
  active_seconds INTEGER NOT NULL DEFAULT 0,
  idle_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  checkout_reason TEXT,
  actions_summary JSONB NOT NULL DEFAULT '{"status_changed":false,"remark_added":false,"field_updated":false,"followup_updated":false,"field_visit_assigned":false,"profile_edited":false,"action_count":0}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_work_sessions_lead_id
  ON public.lead_work_sessions (lead_id, check_in_at DESC);

CREATE INDEX IF NOT EXISTS idx_lead_work_sessions_user_date
  ON public.lead_work_sessions (tenant_id, session_date_ist DESC, user_name);

CREATE INDEX IF NOT EXISTS idx_lead_work_sessions_active_user
  ON public.lead_work_sessions (user_name, status)
  WHERE status = 'active';
