-- ============================================================================
-- MIGRATION 69: SHARED AI KNOWLEDGE PERMISSIONS & REAL-TIME VOICE CALL CENTER
-- Additive-Only Schema Upgrade + Strict Default-Deny External Voice Permissions
-- + Tier-1 Service-Role RLS Hardening for All AI Call Center Tables
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Extend existing `company_documents` (Single Source of Truth)
--    Zero changes to existing `embedding` vectors; safe default-deny backfill.
-- ----------------------------------------------------------------------------
ALTER TABLE public.company_documents
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS branch_code text DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS visibility text DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS doc_type text DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS category text DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS product_ids text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS allowed_channels text[] DEFAULT ARRAY['ai_assistant_chat']::text[],
  ADD COLUMN IF NOT EXISTS external_voice_approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS external_voice_approved_by uuid,
  ADD COLUMN IF NOT EXISTS external_voice_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS indexing_status text NOT NULL DEFAULT 'indexed',
  ADD COLUMN IF NOT EXISTS content_hash text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Backfill structured metadata from legacy `[tenant:...][branch:...][public|internal][type]` title prefixes.
-- CRITICAL SECURITY GUARANTEE:
--   * Existing [public] docs receive ONLY ['ai_assistant_chat', 'customer_chatbot'].
--   * Existing [internal] / untagged docs receive ONLY ['ai_assistant_chat'].
--   * ZERO existing docs receive external voice channels or external_voice_approved = true!
UPDATE public.company_documents
SET
  tenant_id = COALESCE(
    NULLIF(tenant_id, ''),
    (regexp_match(title, '^\[tenant:([^\]]+)\]'))[1],
    '00000000-0000-0000-0000-000000000001'
  ),
  branch_code = COALESCE(
    NULLIF(branch_code, ''),
    NULLIF((regexp_match(title, '^\[(?:tenant:[^\]]+\])?\[branch:([^\]]+)\]'))[1], ''),
    CASE
      WHEN lower(title) ~ '(multitech|nsmlr|raian)' THEN 'NSMLR'
      WHEN lower(title) ~ '(nstlp|paharuwal|technologies)' THEN 'NSTLP'
      ELSE 'all'
    END
  ),
  visibility = CASE
    WHEN title ~ '\[public\]' THEN 'public'
    ELSE 'internal'
  END,
  doc_type = COALESCE(
    NULLIF((regexp_match(title, '\[(text|url|pdf)\]'))[1], ''),
    doc_type,
    'text'
  ),
  allowed_channels = CASE
    WHEN title ~ '\[public\]' THEN ARRAY['ai_assistant_chat', 'customer_chatbot']::text[]
    ELSE ARRAY['ai_assistant_chat']::text[]
  END,
  external_voice_approved = false,
  is_active = COALESCE(is_active, true),
  indexing_status = CASE
    WHEN embedding IS NOT NULL THEN 'indexed'
    ELSE COALESCE(indexing_status, 'pending')
  END,
  updated_at = COALESCE(updated_at, created_at, now())
WHERE tenant_id IS NULL
   OR allowed_channels IS NULL
   OR array_length(allowed_channels, 1) IS NULL;

CREATE INDEX IF NOT EXISTS idx_company_documents_tenant_active
  ON public.company_documents (tenant_id, is_active, visibility, external_voice_approved);

-- ----------------------------------------------------------------------------
-- 2. Optional Chunked Knowledge Vectors (for long manuals/PDFs; fallback uses
--    existing `company_documents.embedding` so zero re-embedding is required)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.company_documents(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  chunk_index integer NOT NULL DEFAULT 0,
  chunk_text text NOT NULL,
  token_estimate integer NOT NULL DEFAULT 0,
  embedding vector(1536),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_chunks_doc
  ON public.ai_knowledge_chunks (document_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_ai_knowledge_chunks_tenant
  ON public.ai_knowledge_chunks (tenant_id);

-- ----------------------------------------------------------------------------
-- 3. AI Voice Agents & Explicit Agent Knowledge Links
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  company text,
  branch_code text NOT NULL DEFAULT 'all',
  name text NOT NULL,
  description text,
  direction text NOT NULL DEFAULT 'both', -- 'inbound' | 'outbound' | 'both'
  status text NOT NULL DEFAULT 'active',  -- 'active' | 'paused' | 'archived'
  language text NOT NULL DEFAULT 'Hindi',
  system_prompt text,
  greeting_message text,
  llm_provider text NOT NULL DEFAULT 'openai',
  llm_model text NOT NULL DEFAULT 'gpt-4o-mini',
  stt_provider text NOT NULL DEFAULT 'plivo_speech',
  tts_provider text NOT NULL DEFAULT 'plivo_koyal',
  voice_id text DEFAULT 'koyal-default',
  voice_mode text NOT NULL DEFAULT 'xml_turn', -- 'stream_ws' | 'xml_turn' | 'plivo_agent'
  knowledge_mode text NOT NULL DEFAULT 'none', -- 'all_approved_public' | 'selected_categories' | 'selected_documents' | 'product_specific' | 'agent_specific' | 'none'
  selected_categories text[] NOT NULL DEFAULT '{}'::text[],
  selected_document_ids text[] NOT NULL DEFAULT '{}'::text[],
  selected_product_ids text[] NOT NULL DEFAULT '{}'::text[],
  escalation_mode text NOT NULL DEFAULT 'transfer', -- 'transfer' | 'callback' | 'hangup'
  escalation_number text,
  india_only_enforced boolean NOT NULL DEFAULT false,
  max_call_seconds integer NOT NULL DEFAULT 600,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_agents_tenant_status
  ON public.ai_agents (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_agent_knowledge_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.company_documents(id) ON DELETE CASCADE,
  approved_by uuid,
  approved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(agent_id, document_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_knowledge_links_agent
  ON public.ai_agent_knowledge_links (agent_id);

-- ----------------------------------------------------------------------------
-- 4. Call Source Citation Audit & Voice Usage Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_call_knowledge_audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text,
  call_log_id text,
  agent_id uuid,
  channel text NOT NULL,
  turn_index integer NOT NULL DEFAULT 0,
  user_utterance text,
  detected_intent text,
  rag_triggered boolean NOT NULL DEFAULT false,
  retrieved_document_ids text[] NOT NULL DEFAULT '{}'::text[],
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  response_preview text,
  escalated boolean NOT NULL DEFAULT false,
  latency_ms integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_call_knowledge_audits_call
  ON public.ai_call_knowledge_audits (call_log_id, turn_index);
CREATE INDEX IF NOT EXISTS idx_ai_call_knowledge_audits_tenant
  ON public.ai_call_knowledge_audits (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_voice_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text,
  agent_id uuid,
  campaign_id text,
  call_log_id text,
  llm_provider text,
  llm_model text,
  llm_tokens integer NOT NULL DEFAULT 0,
  stt_provider text,
  stt_seconds integer NOT NULL DEFAULT 0,
  tts_provider text,
  tts_chars integer NOT NULL DEFAULT 0,
  plivo_seconds integer NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(12,6) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_voice_usage_logs_tenant
  ON public.ai_voice_usage_logs (tenant_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Additive Tenant / Agent / Source Audit Columns on Existing `ai_*` Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.ai_campaigns
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS branch_code text DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS agent_id uuid,
  ADD COLUMN IF NOT EXISTS voice_mode text DEFAULT 'xml_turn';

ALTER TABLE public.ai_campaign_contacts
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS source_type text DEFAULT 'csv',
  ADD COLUMN IF NOT EXISTS source_contact_id text,
  ADD COLUMN IF NOT EXISTS lead_id text;

ALTER TABLE public.ai_call_logs
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS branch_code text DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS agent_id uuid,
  ADD COLUMN IF NOT EXISTS lead_id text,
  ADD COLUMN IF NOT EXISTS voice_mode text,
  ADD COLUMN IF NOT EXISTS stt_provider text,
  ADD COLUMN IF NOT EXISTS tts_provider text,
  ADD COLUMN IF NOT EXISTS knowledge_sources_used jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS estimated_cost_usd numeric(12,6) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS escalated boolean DEFAULT false;

ALTER TABLE public.ai_settings
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS branch_code text DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS inbound_did text,
  ADD COLUMN IF NOT EXISTS default_agent_id uuid,
  ADD COLUMN IF NOT EXISTS voice_mode text DEFAULT 'xml_turn',
  ADD COLUMN IF NOT EXISTS working_hours_json jsonb;

ALTER TABLE public.ai_incoming_leads
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS branch_code text DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS agent_id uuid,
  ADD COLUMN IF NOT EXISTS crm_lead_id text;

-- ----------------------------------------------------------------------------
-- 6. Tier-1 Strict `service_role`-Only RLS on All AI Call Center & Knowledge Tables
--    Matches Migration 66 security baseline.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  ai_tier1_tables text[] := ARRAY[
    'ai_campaigns',
    'ai_campaign_contacts',
    'ai_call_logs',
    'ai_settings',
    'ai_incoming_leads',
    'ai_knowledge_chunks',
    'ai_agents',
    'ai_agent_knowledge_links',
    'ai_call_knowledge_audits',
    'ai_voice_usage_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY ai_tier1_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);

      FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
      END LOOP;

      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        'strict_service_role_' || tbl,
        tbl
      );
    END IF;
  END LOOP;
END $$;

COMMIT;
