-- ============================================================================
-- MIGRATION 61: SALES TARGET LOCATION NAME MASTER & SALESPERSON AREA TARGETS
-- Strictly Additive & Idempotent (Preserves existing leads.city_name & party_master.city_village)
-- ============================================================================

-- 1. SALES TARGET LOCATIONS MASTER (Standardized Location Name)
CREATE TABLE IF NOT EXISTS public.sales_target_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  branch_code text,
  location_code text NOT NULL,
  location_name text NOT NULL,
  location_name_normalized text NOT NULL,
  state_name text,
  district_name text,
  tehsil_name text,
  zone_name text,
  pin_codes text[] DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_target_locations_unique_scope
  ON public.sales_target_locations (
    tenant_id,
    COALESCE(branch_code, ''),
    location_name_normalized,
    COALESCE(lower(trim(district_name)), ''),
    COALESCE(lower(trim(state_name)), '')
  );

CREATE INDEX IF NOT EXISTS idx_sales_target_locations_tenant_updated
  ON public.sales_target_locations (tenant_id, updated_at DESC);

-- 2. SALESPERSON <-> LOCATION NAME ASSIGNMENTS
CREATE TABLE IF NOT EXISTS public.sales_target_location_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  branch_code text,
  location_id uuid NOT NULL REFERENCES public.sales_target_locations(id) ON DELETE CASCADE,
  employee_id text NOT NULL,
  employee_name text,
  role_in_area text DEFAULT 'Sales Executive',
  ownership_type text NOT NULL DEFAULT 'PRIMARY' CHECK (ownership_type IN ('PRIMARY', 'SECONDARY')),
  effective_from date DEFAULT (timezone('Asia/Kolkata', now()))::date,
  effective_to date,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_target_assignments_tenant_loc
  ON public.sales_target_location_assignments (tenant_id, location_id, employee_id);

CREATE INDEX IF NOT EXISTS idx_sales_target_assignments_updated
  ON public.sales_target_location_assignments (tenant_id, updated_at DESC);

-- 3. SALESPERSON AREA TARGET PLANNER
CREATE TABLE IF NOT EXISTS public.salesperson_area_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  branch_code text,
  employee_id text NOT NULL,
  employee_name text,
  location_id uuid NOT NULL REFERENCES public.sales_target_locations(id) ON DELETE CASCADE,
  period_type text NOT NULL DEFAULT 'MONTH' CHECK (period_type IN ('MONTH', 'QUARTER', 'FINANCIAL_YEAR', 'CUSTOM')),
  period_value text NOT NULL,
  target_leads integer DEFAULT 0,
  target_conversions integer DEFAULT 0,
  target_new_parties integer DEFAULT 0,
  target_orders integer DEFAULT 0,
  target_sales_amount numeric(14,2) DEFAULT 0.00,
  notes text,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT uq_salesperson_area_target_period UNIQUE (tenant_id, employee_id, location_id, period_type, period_value)
);

CREATE INDEX IF NOT EXISTS idx_salesperson_area_targets_tenant_period
  ON public.salesperson_area_targets (tenant_id, period_type, period_value, updated_at DESC);

-- 4. ADDITIVE NULLABLE COLUMNS ON LEADS & PARTY MASTER (Existing city_name / city_village preserved)
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS sales_target_location_id uuid REFERENCES public.sales_target_locations(id) ON DELETE SET NULL;

ALTER TABLE public.party_master
  ADD COLUMN IF NOT EXISTS sales_target_location_id uuid REFERENCES public.sales_target_locations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_leads_sales_target_location_id
  ON public.leads (tenant_id, sales_target_location_id);

CREATE INDEX IF NOT EXISTS idx_leads_tenant_city_name
  ON public.leads (tenant_id, lower(trim(city_name)));

CREATE INDEX IF NOT EXISTS idx_party_master_sales_target_location_id
  ON public.party_master (tenant_id, sales_target_location_id);
