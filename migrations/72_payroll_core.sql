-- ============================================================================
-- MIGRATION 72: SPC WORKSPACE — PAYROLL & SALARY MANAGEMENT (payroll)
-- Strictly Additive, Isolated `payroll_*` Namespace, Multi-Tenant, Tier 1 RLS
-- Attendance-Linked (Read-Only consumption of Attendance Matrix)
-- Timezone Standard: Indian Standard Time (Asia/Kolkata, UTC+5:30)
-- Zero Mutation to Any Existing CRM Table (Zero Deletion Policy)
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TENANT PAYROLL SETTINGS & STATUTORY RULES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  company_display_name text,
  company_address text,
  company_pan text,
  company_tan text,
  pf_establishment_code text,
  esic_employer_code text,
  default_state text NOT NULL DEFAULT 'Punjab',
  pf_enabled boolean NOT NULL DEFAULT true,
  pf_employee_rate numeric(5,2) NOT NULL DEFAULT 12.00 CHECK (pf_employee_rate >= 0 AND pf_employee_rate <= 25),
  pf_employer_rate numeric(5,2) NOT NULL DEFAULT 12.00 CHECK (pf_employer_rate >= 0 AND pf_employer_rate <= 25),
  pf_wage_ceiling numeric(12,2) NOT NULL DEFAULT 15000.00 CHECK (pf_wage_ceiling >= 0),
  pf_on_actual_basic boolean NOT NULL DEFAULT false,
  esi_enabled boolean NOT NULL DEFAULT true,
  esi_employee_rate numeric(5,2) NOT NULL DEFAULT 0.75 CHECK (esi_employee_rate >= 0 AND esi_employee_rate <= 10),
  esi_employer_rate numeric(5,2) NOT NULL DEFAULT 3.25 CHECK (esi_employer_rate >= 0 AND esi_employer_rate <= 15),
  esi_gross_ceiling numeric(12,2) NOT NULL DEFAULT 21000.00 CHECK (esi_gross_ceiling >= 0),
  pt_enabled boolean NOT NULL DEFAULT false,
  overtime_multiplier numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (overtime_multiplier >= 0 AND overtime_multiplier <= 5),
  standard_shift_hours numeric(4,2) NOT NULL DEFAULT 8.00 CHECK (standard_shift_hours > 0 AND standard_shift_hours <= 24),
  rounding_mode text NOT NULL DEFAULT 'NEAREST_1'
    CHECK (rounding_mode IN ('NEAREST_1', 'NEAREST_10', 'EXACT')),
  payslip_prefix text NOT NULL DEFAULT 'PAY',
  payslip_footer_note text DEFAULT 'This is a computer-generated payslip and does not require a physical signature.',
  authorized_signatory text DEFAULT 'HR & Payroll Department',
  bank_debit_account text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_settings_tenant
  ON public.payroll_settings (tenant_id);

-- ----------------------------------------------------------------------------
-- 2. SALARY STRUCTURE TEMPLATES (Reusable Percentage / Fixed Breakups)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_salary_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  template_name text NOT NULL,
  description text,
  basic_pct numeric(5,2) NOT NULL DEFAULT 50.00 CHECK (basic_pct >= 0 AND basic_pct <= 100),
  hra_pct numeric(5,2) NOT NULL DEFAULT 20.00 CHECK (hra_pct >= 0 AND hra_pct <= 100),
  da_pct numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (da_pct >= 0 AND da_pct <= 100),
  conveyance_fixed numeric(12,2) NOT NULL DEFAULT 1600.00 CHECK (conveyance_fixed >= 0),
  medical_fixed numeric(12,2) NOT NULL DEFAULT 1250.00 CHECK (medical_fixed >= 0),
  pf_applicable boolean NOT NULL DEFAULT true,
  esi_applicable boolean NOT NULL DEFAULT true,
  pt_applicable boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_templates_tenant_name
  ON public.payroll_salary_templates (tenant_id, lower(btrim(template_name)))
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_payroll_templates_tenant
  ON public.payroll_salary_templates (tenant_id, is_active, is_default DESC);

-- ----------------------------------------------------------------------------
-- 3. EMPLOYEE PAYROLL PROFILES (CTC Breakup, Bank, Statutory & Revision Log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_employee_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid,
  emp_email text NOT NULL,
  emp_code text,
  emp_name text NOT NULL,
  department text,
  designation text,
  branch_name text,
  template_id uuid REFERENCES public.payroll_salary_templates(id) ON DELETE SET NULL,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  monthly_gross numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (monthly_gross >= 0),
  basic_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (basic_amount >= 0),
  hra_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (hra_amount >= 0),
  da_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (da_amount >= 0),
  conveyance_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (conveyance_amount >= 0),
  medical_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (medical_amount >= 0),
  special_allowance numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (special_allowance >= 0),
  other_fixed_allowance numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (other_fixed_allowance >= 0),
  pf_applicable boolean NOT NULL DEFAULT true,
  pf_on_actual_basic boolean NOT NULL DEFAULT false,
  esi_applicable boolean NOT NULL DEFAULT true,
  pt_applicable boolean NOT NULL DEFAULT false,
  pt_state text,
  pt_override numeric(10,2),
  monthly_tds numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (monthly_tds >= 0),
  payment_mode text NOT NULL DEFAULT 'NEFT'
    CHECK (payment_mode IN ('NEFT', 'IMPS', 'UPI', 'CASH', 'CHEQUE')),
  bank_name text,
  bank_account_holder text,
  bank_account_number text,
  bank_ifsc text,
  upi_id text,
  pan_number text,
  uan_number text,
  esic_number text,
  revision_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_emp_profile_tenant_email
  ON public.payroll_employee_profiles (tenant_id, lower(btrim(emp_email)));

CREATE INDEX IF NOT EXISTS idx_payroll_emp_profile_tenant_branch
  ON public.payroll_employee_profiles (tenant_id, is_active, branch_name);

CREATE INDEX IF NOT EXISTS idx_payroll_emp_profile_user_id
  ON public.payroll_employee_profiles (tenant_id, user_id)
  WHERE user_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. EMPLOYEE ADVANCES & LOANS LEDGER
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_advances_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid,
  emp_email text NOT NULL,
  emp_code text,
  emp_name text NOT NULL,
  branch_name text,
  loan_type text NOT NULL DEFAULT 'SALARY_ADVANCE'
    CHECK (loan_type IN ('SALARY_ADVANCE', 'STAFF_LOAN', 'FESTIVAL_ADVANCE', 'EMERGENCY_LOAN')),
  reference_no text,
  principal_amount numeric(14,2) NOT NULL CHECK (principal_amount > 0),
  emi_amount numeric(14,2) NOT NULL CHECK (emi_amount > 0),
  recovered_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (recovered_amount >= 0),
  remaining_balance numeric(14,2) NOT NULL CHECK (remaining_balance >= 0),
  disbursed_date date NOT NULL DEFAULT CURRENT_DATE,
  start_year integer NOT NULL CHECK (start_year >= 2020 AND start_year <= 2100),
  start_month integer NOT NULL CHECK (start_month >= 1 AND start_month <= 12),
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'PAUSED', 'CLOSED', 'CANCELLED')),
  remarks text,
  approved_by uuid,
  approved_by_name text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_loans_tenant_status
  ON public.payroll_advances_loans (tenant_id, status, emp_email);

-- ----------------------------------------------------------------------------
-- 5. MONTHLY PAYROLL RUNS (Header + Lifecycle)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  run_code text NOT NULL,
  branch_name text NOT NULL DEFAULT 'All',
  department_filter text NOT NULL DEFAULT 'All',
  year integer NOT NULL CHECK (year >= 2020 AND year <= 2100),
  month integer NOT NULL CHECK (month >= 1 AND month <= 12),
  period_type text NOT NULL DEFAULT 'FULL_MONTH'
    CHECK (period_type IN ('FULL_MONTH', 'ADVANCE_HALF')),
  days_in_month integer NOT NULL DEFAULT 30 CHECK (days_in_month >= 1 AND days_in_month <= 31),
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'REVIEWED', 'LOCKED', 'DISBURSED', 'ARCHIVED')),
  employee_count integer NOT NULL DEFAULT 0,
  total_gross numeric(16,2) NOT NULL DEFAULT 0.00,
  total_deductions numeric(16,2) NOT NULL DEFAULT 0.00,
  total_employer_statutory numeric(16,2) NOT NULL DEFAULT 0.00,
  total_net_pay numeric(16,2) NOT NULL DEFAULT 0.00,
  attendance_synced_at timestamptz,
  locked_at timestamptz,
  locked_by uuid,
  locked_by_name text,
  disbursed_at timestamptz,
  disbursed_by uuid,
  disbursed_by_name text,
  payment_utr_batch text,
  notes text,
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_runs_tenant_period_branch
  ON public.payroll_runs (tenant_id, year, month, period_type, lower(btrim(branch_name)))
  WHERE status <> 'ARCHIVED';

CREATE INDEX IF NOT EXISTS idx_payroll_runs_tenant_ym
  ON public.payroll_runs (tenant_id, year DESC, month DESC, status);

-- ----------------------------------------------------------------------------
-- 6. PAYROLL RUN ITEMS (Per-Employee Frozen Monthly Payslip Snapshot)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  user_id uuid,
  emp_email text NOT NULL,
  emp_code text,
  emp_name text NOT NULL,
  department text,
  designation text,
  branch_name text,
  payslip_number text,
  days_in_month integer NOT NULL DEFAULT 30,
  present_days numeric(6,2) NOT NULL DEFAULT 0,
  half_days numeric(6,2) NOT NULL DEFAULT 0,
  absent_days numeric(6,2) NOT NULL DEFAULT 0,
  paid_sundays numeric(6,2) NOT NULL DEFAULT 0,
  paid_holidays numeric(6,2) NOT NULL DEFAULT 0,
  paid_leaves numeric(6,2) NOT NULL DEFAULT 0,
  payable_days numeric(6,2) NOT NULL DEFAULT 0,
  lop_days numeric(6,2) NOT NULL DEFAULT 0,
  total_minutes_worked integer NOT NULL DEFAULT 0,
  fixed_monthly_gross numeric(14,2) NOT NULL DEFAULT 0.00,
  earnings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  deductions_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  employer_statutory_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  adjustments_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  gross_earnings numeric(14,2) NOT NULL DEFAULT 0.00,
  pf_employee numeric(12,2) NOT NULL DEFAULT 0.00,
  pf_employer numeric(12,2) NOT NULL DEFAULT 0.00,
  esi_employee numeric(12,2) NOT NULL DEFAULT 0.00,
  esi_employer numeric(12,2) NOT NULL DEFAULT 0.00,
  professional_tax numeric(12,2) NOT NULL DEFAULT 0.00,
  tds_amount numeric(12,2) NOT NULL DEFAULT 0.00,
  loan_emi_deduction numeric(12,2) NOT NULL DEFAULT 0.00,
  other_deductions numeric(12,2) NOT NULL DEFAULT 0.00,
  total_deductions numeric(14,2) NOT NULL DEFAULT 0.00,
  net_payable numeric(14,2) NOT NULL DEFAULT 0.00,
  is_on_hold boolean NOT NULL DEFAULT false,
  hold_reason text,
  payment_status text NOT NULL DEFAULT 'PENDING'
    CHECK (payment_status IN ('PENDING', 'HOLD', 'PAID')),
  payment_mode text NOT NULL DEFAULT 'NEFT',
  payment_utr text,
  paid_at timestamptz,
  bank_snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  statutory_snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  email_sent_at timestamptz,
  whatsapp_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_run_items_run_emp
  ON public.payroll_run_items (run_id, lower(btrim(emp_email)));

CREATE INDEX IF NOT EXISTS idx_payroll_run_items_tenant_emp
  ON public.payroll_run_items (tenant_id, lower(btrim(emp_email)), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payroll_run_items_run_id
  ON public.payroll_run_items (run_id, emp_name);

-- ----------------------------------------------------------------------------
-- 7. LOAN / ADVANCE REPAYMENT HISTORY (Linked to Payroll Runs or Manual)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_loan_repayments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  loan_id uuid NOT NULL REFERENCES public.payroll_advances_loans(id) ON DELETE CASCADE,
  run_id uuid REFERENCES public.payroll_runs(id) ON DELETE SET NULL,
  run_item_id uuid REFERENCES public.payroll_run_items(id) ON DELETE SET NULL,
  year integer NOT NULL,
  month integer NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  repayment_mode text NOT NULL DEFAULT 'PAYROLL_EMI'
    CHECK (repayment_mode IN ('PAYROLL_EMI', 'MANUAL_CASH', 'MANUAL_BANK', 'WAIVED')),
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_loan_repayments_loan
  ON public.payroll_loan_repayments (tenant_id, loan_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_loan_repayments_run_loan
  ON public.payroll_loan_repayments (run_id, loan_id)
  WHERE run_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 8. IMMUTABLE PAYROLL AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_user_id uuid,
  actor_email text,
  actor_name text,
  actor_role text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  summary text,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_audit_logs_tenant_created
  ON public.payroll_audit_logs (tenant_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 9. STRICT TIER 1 RLS HARDENING (service_role ONLY — ZERO anon/authenticated)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  payroll_tables text[] := ARRAY[
    'payroll_settings',
    'payroll_salary_templates',
    'payroll_employee_profiles',
    'payroll_advances_loans',
    'payroll_runs',
    'payroll_run_items',
    'payroll_loan_repayments',
    'payroll_audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY payroll_tables LOOP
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

-- ----------------------------------------------------------------------------
-- 10. ADD SAAS CATALOG ENTRY (If saas_process_catalog table exists)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.saas_process_catalog') IS NOT NULL THEN
    INSERT INTO public.saas_process_catalog (process_code, display_name, category, monthly_rate_per_user, description, is_active, sort_order)
    VALUES (
      'PAYROLL_SALARY',
      'Payroll & Salary Management',
      'HR',
      149.00,
      'Attendance-linked monthly payroll runs, CTC salary structures, PF/ESI/PT/TDS statutory deductions, staff advances/loans EMI, printable PDF payslips & NEFT bank transfer sheets',
      true,
      19
    )
    ON CONFLICT (process_code) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        category = EXCLUDED.category,
        description = EXCLUDED.description,
        sort_order = EXCLUDED.sort_order;
  END IF;
END $$;

COMMIT;
