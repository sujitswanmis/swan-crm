-- ============================================================================
-- MIGRATION 74: PAYROLL GRATUITY & LEAVE ENCASHMENT EXTENSIONS
-- Strictly Additive, Zero Mutation to Any Existing Data
-- IST Standard (Asia/Kolkata, UTC+5:30)
-- ============================================================================

BEGIN;

-- 1. Extend payroll_settings with Gratuity & Leave Encashment rules
ALTER TABLE public.payroll_settings
  ADD COLUMN IF NOT EXISTS gratuity_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS gratuity_rate_pct numeric(5,2) NOT NULL DEFAULT 4.81 CHECK (gratuity_rate_pct >= 0 AND gratuity_rate_pct <= 20),
  ADD COLUMN IF NOT EXISTS gratuity_min_years numeric(4,2) NOT NULL DEFAULT 5.00 CHECK (gratuity_min_years >= 0),
  ADD COLUMN IF NOT EXISTS gratuity_max_cap numeric(14,2) NOT NULL DEFAULT 2000000.00 CHECK (gratuity_max_cap >= 0),
  ADD COLUMN IF NOT EXISTS leave_encashment_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS leave_encashment_formula text NOT NULL DEFAULT 'BASIC_DA_26'
    CHECK (leave_encashment_formula IN ('BASIC_DA_26', 'GROSS_30', 'GROSS_DAYS_IN_MONTH'));

-- 2. Extend payroll_employee_profiles with Joining Date & Gratuity flag
ALTER TABLE public.payroll_employee_profiles
  ADD COLUMN IF NOT EXISTS date_of_joining date,
  ADD COLUMN IF NOT EXISTS gratuity_applicable boolean NOT NULL DEFAULT true;

-- 3. Extend payroll_run_items with Gratuity & Leave Encashment tracking
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS gratuity_employer numeric(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS gratuity_payout numeric(14,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS leave_encashment_days numeric(6,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS leave_encashment_amount numeric(14,2) NOT NULL DEFAULT 0.00;

-- 4. Leave Encashment Ledger (Linked to Monthly Payroll Runs)
CREATE TABLE IF NOT EXISTS public.payroll_leave_encashments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid,
  emp_email text NOT NULL,
  emp_code text,
  emp_name text NOT NULL,
  department text,
  branch_name text,
  leave_type text NOT NULL DEFAULT 'EL' CHECK (leave_type IN ('EL', 'CPL', 'OTHER')),
  encash_days numeric(6,2) NOT NULL CHECK (encash_days > 0),
  available_balance_snapshot numeric(6,2) NOT NULL DEFAULT 0,
  daily_rate numeric(12,2) NOT NULL DEFAULT 0,
  encash_amount numeric(14,2) NOT NULL CHECK (encash_amount > 0),
  formula_used text NOT NULL DEFAULT 'BASIC_DA_26',
  payout_year integer NOT NULL CHECK (payout_year >= 2020 AND payout_year <= 2100),
  payout_month integer NOT NULL CHECK (payout_month >= 1 AND payout_month <= 12),
  run_id uuid REFERENCES public.payroll_runs(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('APPROVED', 'SETTLED', 'CANCELLED')),
  remarks text,
  approved_by uuid,
  approved_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_leave_encash_tenant_ym
  ON public.payroll_leave_encashments (tenant_id, payout_year, payout_month, status);

CREATE INDEX IF NOT EXISTS idx_payroll_leave_encash_emp
  ON public.payroll_leave_encashments (tenant_id, lower(btrim(emp_email)));

-- 5. Gratuity Claims / F&F Settlement Ledger
CREATE TABLE IF NOT EXISTS public.payroll_gratuity_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid,
  emp_email text NOT NULL,
  emp_code text,
  emp_name text NOT NULL,
  department text,
  branch_name text,
  date_of_joining date,
  exit_or_calc_date date NOT NULL DEFAULT CURRENT_DATE,
  completed_years integer NOT NULL DEFAULT 0 CHECK (completed_years >= 0),
  tenure_months integer NOT NULL DEFAULT 0 CHECK (tenure_months >= 0),
  last_basic_da numeric(14,2) NOT NULL DEFAULT 0,
  computed_gratuity numeric(14,2) NOT NULL DEFAULT 0,
  approved_payout numeric(14,2) NOT NULL CHECK (approved_payout >= 0),
  payout_year integer NOT NULL CHECK (payout_year >= 2020 AND payout_year <= 2100),
  payout_month integer NOT NULL CHECK (payout_month >= 1 AND payout_month <= 12),
  run_id uuid REFERENCES public.payroll_runs(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('APPROVED', 'SETTLED', 'CANCELLED')),
  remarks text,
  approved_by uuid,
  approved_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_gratuity_claims_tenant_ym
  ON public.payroll_gratuity_claims (tenant_id, payout_year, payout_month, status);

-- 6. Strict Tier 1 RLS on New Tables
DO $$
DECLARE
  tbl text;
  pol record;
  new_tables text[] := ARRAY['payroll_leave_encashments', 'payroll_gratuity_claims'];
BEGIN
  FOREACH tbl IN ARRAY new_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
    END LOOP;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'strict_service_role_' || tbl, tbl);
  END LOOP;
END $$;

COMMIT;
