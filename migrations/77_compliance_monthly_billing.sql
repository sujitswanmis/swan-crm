-- ============================================================================
-- MIGRATION 77: SPC WORKSPACE — MONTHLY TELECOM & UTILITY BILLING LEDGER
-- Strictly Additive (`compliance_billing_accounts`, `compliance_monthly_invoices`)
-- Multi-Tenant, Tier 1 RLS, IST Standard (Asia/Kolkata), Zero Existing Mutation
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. MONTHLY BILLING ACCOUNTS MASTER (Airtel / Vi / Jio / Leased Line / Power)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_billing_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  account_name text NOT NULL,
  provider_name text NOT NULL DEFAULT 'Airtel',
  billable_id text NOT NULL,
  account_type text NOT NULL DEFAULT 'TELECOM_POSTPAID'
    CHECK (account_type IN ('TELECOM_POSTPAID', 'INTERNET_LEASED_LINE', 'ELECTRICITY_UTILITY', 'CLOUD_SAAS', 'OTHER')),
  branch_name text NOT NULL DEFAULT 'Head Office',
  linked_sim_provider text,
  billing_cycle_day integer NOT NULL DEFAULT 5 CHECK (billing_cycle_day >= 1 AND billing_cycle_day <= 31),
  due_day_offset integer NOT NULL DEFAULT 19 CHECK (due_day_offset >= 1 AND due_day_offset <= 60),
  expected_monthly_budget numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (expected_monthly_budget >= 0),
  owner_user_id uuid,
  owner_email text,
  owner_name text,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'PAUSED', 'CLOSED')),
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_comp_billing_accounts_tenant_billable
  ON public.compliance_billing_accounts (tenant_id, lower(billable_id))
  WHERE is_archived = false;

CREATE INDEX IF NOT EXISTS idx_comp_billing_accounts_tenant_status
  ON public.compliance_billing_accounts (tenant_id, is_archived, status);

-- ----------------------------------------------------------------------------
-- 2. MONTHLY INVOICES & PAYMENT LEDGER (Outstanding -> Partial -> Paid)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_monthly_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.compliance_billing_accounts(id) ON DELETE CASCADE,
  invoice_id text NOT NULL,
  billable_id text NOT NULL,
  status text NOT NULL DEFAULT 'OUTSTANDING'
    CHECK (status IN ('OUTSTANDING', 'PARTIAL', 'PAID', 'OVERDUE', 'DISPUTED')),
  cycle_start_date date,
  cycle_end_date date,
  due_date date,
  bill_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (bill_amount >= 0),
  paid_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  outstanding_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (outstanding_amount >= 0),
  payment_date date,
  payment_mode text,
  payment_ref text,
  invoice_doc_path text,
  invoice_doc_name text,
  payment_doc_path text,
  payment_doc_name text,
  active_sim_count integer,
  remarks text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_comp_monthly_invoices_tenant_inv
  ON public.compliance_monthly_invoices (tenant_id, lower(billable_id), lower(invoice_id))
  WHERE is_archived = false;

CREATE INDEX IF NOT EXISTS idx_comp_monthly_invoices_tenant_due
  ON public.compliance_monthly_invoices (tenant_id, is_archived, status, due_date DESC);

CREATE INDEX IF NOT EXISTS idx_comp_monthly_invoices_account
  ON public.compliance_monthly_invoices (account_id, cycle_start_date DESC);

-- ----------------------------------------------------------------------------
-- 3. UPDATED_AT TRIGGERS & TIER 1 RLS LOCKDOWN (service_role only)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  mb_tables text[] := ARRAY[
    'compliance_billing_accounts',
    'compliance_monthly_invoices'
  ];
BEGIN
  FOREACH tbl IN ARRAY mb_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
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
  END LOOP;
END $$;

COMMIT;
