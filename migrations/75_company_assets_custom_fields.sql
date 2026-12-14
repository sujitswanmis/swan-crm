-- ============================================================================
-- Migration 75: Company Assets Dynamic Custom Fields (Additive / Non-Destructive)
-- Adds optional custom_fields_json JSONB column on public.company_assets
-- ============================================================================

ALTER TABLE public.company_assets
  ADD COLUMN IF NOT EXISTS custom_fields_json jsonb NOT NULL DEFAULT '{}'::jsonb;
