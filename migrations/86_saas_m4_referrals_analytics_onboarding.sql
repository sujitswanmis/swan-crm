-- ============================================================================
-- MIGRATION 86: M4 — Referrals/Partners (Disabled By Default), Funnel Events,
-- Tenant Onboarding Progress & Recurring SaaS Analytics
-- Requires: migration 85_saas_m4_trials_coupons_sales.sql
-- No automatic payouts. Zero fabricated profitability, CAC or LTV data.
-- ============================================================================
BEGIN;

-- 1. Global Referral Program Toggle (Disabled By Default Until Approved)
CREATE TABLE IF NOT EXISTS public.saas_referral_settings (
  id text PRIMARY KEY DEFAULT 'DEFAULT' CHECK (id = 'DEFAULT'),
  program_enabled boolean NOT NULL DEFAULT false,
  default_commission_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (default_commission_percent >= 0 AND default_commission_percent <= 50),
  default_fixed_reward_paise bigint NOT NULL DEFAULT 0 CHECK (default_fixed_reward_paise >= 0),
  min_payout_threshold_paise bigint NOT NULL DEFAULT 100000 CHECK (min_payout_threshold_paise >= 0),
  recurring_commission_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.saas_referral_settings (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

-- 2. Partners & Referral Codes
CREATE TABLE IF NOT EXISTS public.saas_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_code text NOT NULL UNIQUE,
  partner_name text NOT NULL,
  contact_email text NOT NULL,
  contact_phone text,
  commission_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_percent >= 0 AND commission_percent <= 50),
  fixed_reward_paise bigint NOT NULL DEFAULT 0 CHECK (fixed_reward_paise >= 0),
  recurring_eligible boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','SUSPENDED')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saas_referral_codes (
  code text PRIMARY KEY,
  partner_id uuid NOT NULL REFERENCES public.saas_partners(id),
  eligible_plan_ids text[],
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saas_referral_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.saas_partners(id),
  referral_code text NOT NULL REFERENCES public.saas_referral_codes(code),
  referred_tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  source_ref text NOT NULL UNIQUE,
  base_amount_paise bigint NOT NULL CHECK (base_amount_paise >= 0),
  commission_paise bigint NOT NULL CHECK (commission_paise >= 0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','FRAUD_REVIEW','APPROVED','PAID','REVERSED')),
  notes text,
  approved_by uuid,
  approved_at timestamptz,
  paid_reference text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_ref_comm_partner ON public.saas_referral_commissions (partner_id, status);

-- 3. Consent-Gated SaaS Funnel Events (No PII Stored)
CREATE TABLE IF NOT EXISTS public.saas_funnel_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_hash text,
  tenant_id uuid REFERENCES public.tenants(id),
  event_name text NOT NULL CHECK (event_name IN (
    'PRICING_VISIT','COMPARE_VIEW','BUILD_PLAN_VIEW','SIGNUP_STARTED',
    'SIGNUP_COMPLETED','TRIAL_STARTED','CHECKOUT_INITIATED',
    'PAYMENT_COMPLETED','SUBSCRIPTION_ACTIVATED','RENEWAL_COMPLETED'
  )),
  plan_id text,
  source text,
  campaign text,
  meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_funnel_name_date
  ON public.saas_funnel_events (event_name, occurred_at DESC);

-- 4. Guided Tenant Onboarding Progress (10 Steps)
CREATE TABLE IF NOT EXISTS public.saas_onboarding_progress (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  step_key text NOT NULL CHECK (step_key IN (
    'business_profile','hq_branches','departments','roles',
    'invite_employees','assign_licences','attendance_setup',
    'crm_pipeline_setup','comms_setup','first_task'
  )),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','COMPLETED','SKIPPED')),
  completed_by uuid,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, step_key)
);

-- 5. Strict RLS Lockdown
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'saas_referral_settings','saas_partners','saas_referral_codes',
    'saas_referral_commissions','saas_funnel_events','saas_onboarding_progress'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', tbl);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON public.saas_referral_settings, public.saas_partners,
  public.saas_referral_codes, public.saas_referral_commissions,
  public.saas_onboarding_progress TO service_role;
GRANT SELECT, INSERT ON public.saas_funnel_events TO service_role;

COMMIT;
