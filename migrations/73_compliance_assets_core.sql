-- ============================================================================
-- MIGRATION 73: SPC WORKSPACE — COMPLIANCE, CONTRACTS & RENEWAL VAULT + ASSETS
-- Strictly Additive, Isolated `compliance_*` & `company_assets` / `asset_*`
-- Multi-Tenant, Tier 1 RLS, Private Storage Bucket, IST Standard (Asia/Kolkata)
-- Zero Mutation to Any Existing CRM Table (Zero Deletion Policy)
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. COMPLIANCE, LICENSES, CONTRACTS, INSURANCE & SUBSCRIPTIONS VAULT
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  record_kind text NOT NULL DEFAULT 'LICENSE'
    CHECK (record_kind IN ('LICENSE', 'CONTRACT', 'INSURANCE', 'SUBSCRIPTION', 'VEHICLE_DOC', 'RENT_LEASE', 'AMC')),
  category text NOT NULL DEFAULT 'Statutory License',
  title text NOT NULL,
  reference_number text,
  issuing_authority text,
  counterparty_name text,
  branch_name text NOT NULL DEFAULT 'Head Office',
  issue_date date,
  expiry_date date,
  lock_in_date date,
  escalation_date date,
  renewal_frequency text NOT NULL DEFAULT 'ANNUAL'
    CHECK (renewal_frequency IN ('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'BIENNIAL', 'TRIENNIAL', 'ONE_TIME', 'CUSTOM')),
  notice_period_days integer NOT NULL DEFAULT 30 CHECK (notice_period_days >= 0 AND notice_period_days <= 365),
  auto_renew boolean NOT NULL DEFAULT false,
  contract_value numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (contract_value >= 0),
  renewal_fee_estimate numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (renewal_fee_estimate >= 0),
  owner_user_id uuid,
  owner_email text,
  owner_name text,
  escalation_user_id uuid,
  escalation_email text,
  escalation_name text,
  reminder_days integer[] NOT NULL DEFAULT ARRAY[60, 30, 15, 7, 1],
  workflow_status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (workflow_status IN ('ACTIVE', 'RENEWAL_IN_PROGRESS', 'SNOOZED', 'EXPIRED', 'ARCHIVED')),
  snoozed_until date,
  document_path text,
  document_name text,
  document_mime text,
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_compliance_items_tenant_expiry
  ON public.compliance_items (tenant_id, is_archived, expiry_date ASC);

CREATE INDEX IF NOT EXISTS idx_compliance_items_tenant_kind
  ON public.compliance_items (tenant_id, record_kind, workflow_status);

-- ----------------------------------------------------------------------------
-- 2. RENEWAL VERSION HISTORY (Zero Deletion — Past Certificates Always Kept)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_renewal_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.compliance_items(id) ON DELETE CASCADE,
  previous_expiry_date date,
  new_expiry_date date NOT NULL,
  renewal_cost numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (renewal_cost >= 0),
  payment_reference text,
  previous_document_path text,
  previous_document_name text,
  new_document_path text,
  new_document_name text,
  remarks text,
  renewed_by uuid,
  renewed_by_name text,
  renewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_compliance_renewal_history_item
  ON public.compliance_renewal_history (tenant_id, item_id, renewed_at DESC);

-- ----------------------------------------------------------------------------
-- 3. EXPIRY ALERT DISPATCH LOGS (Deduplicated per Item + Expiry + Stage)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_alert_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.compliance_items(id) ON DELETE CASCADE,
  asset_id uuid,
  target_title text NOT NULL,
  expiry_date date NOT NULL,
  trigger_stage text NOT NULL
    CHECK (trigger_stage IN ('60D', '30D', '15D', '7D', '1D', 'EXPIRED', 'OVERDUE_WEEKLY', 'MANUAL')),
  channel text NOT NULL DEFAULT 'IN_APP'
    CHECK (channel IN ('IN_APP', 'EMAIL', 'WHATSAPP')),
  recipient_email text,
  recipient_name text,
  delivery_status text NOT NULL DEFAULT 'SENT'
    CHECK (delivery_status IN ('SENT', 'SKIPPED', 'FAILED')),
  message_preview text,
  sent_date_ist date NOT NULL DEFAULT CURRENT_DATE,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_compliance_alert_logs_tenant_sent
  ON public.compliance_alert_logs (tenant_id, sent_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_compliance_alert_dedupe
  ON public.compliance_alert_logs (tenant_id, item_id, expiry_date, trigger_stage, channel)
  WHERE item_id IS NOT NULL AND trigger_stage <> 'OVERDUE_WEEKLY' AND trigger_stage <> 'MANUAL';

-- ----------------------------------------------------------------------------
-- 4. COMPANY ASSETS & EQUIPMENT REGISTER
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  asset_tag text NOT NULL,
  asset_name text NOT NULL,
  asset_category text NOT NULL DEFAULT 'Laptop / Desktop',
  brand_model text,
  serial_or_imei text,
  registration_no text,
  branch_name text NOT NULL DEFAULT 'Head Office',
  location_label text,
  purchase_date date,
  vendor_name text,
  invoice_number text,
  purchase_cost numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (purchase_cost >= 0),
  current_value numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (current_value >= 0),
  warranty_expiry date,
  insurance_expiry date,
  next_service_due date,
  condition_grade text NOT NULL DEFAULT 'GOOD'
    CHECK (condition_grade IN ('NEW', 'GOOD', 'FAIR', 'DAMAGED')),
  status text NOT NULL DEFAULT 'AVAILABLE'
    CHECK (status IN ('AVAILABLE', 'ASSIGNED', 'IN_REPAIR', 'RETIRED', 'LOST')),
  assigned_user_id uuid,
  assigned_email text,
  assigned_emp_name text,
  assigned_emp_code text,
  assigned_department text,
  assigned_at timestamptz,
  acknowledged_at timestamptz,
  invoice_doc_path text,
  invoice_doc_name text,
  accessories_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_company_assets_tenant_tag
  ON public.company_assets (tenant_id, upper(btrim(asset_tag)));

CREATE INDEX IF NOT EXISTS idx_company_assets_tenant_status
  ON public.company_assets (tenant_id, is_archived, status, branch_name);

CREATE INDEX IF NOT EXISTS idx_company_assets_assigned_email
  ON public.company_assets (tenant_id, lower(btrim(assigned_email)))
  WHERE assigned_email IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 5. ASSET CUSTODY LOGS (Issue, Handover, Transfer, Return & Acknowledgement)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.asset_custody_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.company_assets(id) ON DELETE CASCADE,
  action_type text NOT NULL
    CHECK (action_type IN ('ISSUE', 'TRANSFER', 'RETURN', 'ACKNOWLEDGE', 'RETIRE')),
  emp_user_id uuid,
  emp_email text,
  emp_name text,
  emp_code text,
  department text,
  condition_grade text NOT NULL DEFAULT 'GOOD',
  accessories_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  handover_photo_path text,
  remarks text,
  acknowledged_by_emp boolean NOT NULL DEFAULT false,
  acknowledged_at timestamptz,
  actor_user_id uuid,
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_asset_custody_logs_asset
  ON public.asset_custody_logs (tenant_id, asset_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. ASSET MAINTENANCE, SERVICE & REPAIR LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.asset_maintenance_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.company_assets(id) ON DELETE CASCADE,
  service_type text NOT NULL DEFAULT 'PREVENTIVE'
    CHECK (service_type IN ('PREVENTIVE', 'REPAIR', 'AMC_VISIT', 'WARRANTY_CLAIM', 'INSURANCE_RENEWAL', 'VEHICLE_SERVICE')),
  service_date date NOT NULL DEFAULT CURRENT_DATE,
  next_due_date date,
  vendor_name text,
  odometer_km integer,
  cost_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (cost_amount >= 0),
  invoice_ref text,
  invoice_doc_path text,
  status text NOT NULL DEFAULT 'COMPLETED'
    CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED')),
  description text,
  recorded_by uuid,
  recorded_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_asset_maintenance_logs_asset
  ON public.asset_maintenance_logs (tenant_id, asset_id, service_date DESC);

-- ----------------------------------------------------------------------------
-- 7. IMMUTABLE COMPLIANCE & ASSETS AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_assets_audit_logs (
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
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_compliance_assets_audit_tenant
  ON public.compliance_assets_audit_logs (tenant_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. STRICT TIER 1 RLS HARDENING (service_role ONLY — ZERO anon/authenticated)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  ca_tables text[] := ARRAY[
    'compliance_items',
    'compliance_renewal_history',
    'compliance_alert_logs',
    'company_assets',
    'asset_custody_logs',
    'asset_maintenance_logs',
    'compliance_assets_audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY ca_tables LOOP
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
-- 9. PRIVATE SUPABASE STORAGE BUCKET FOR COMPLIANCE & ASSET DOCUMENTS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'compliance_asset_docs',
  'compliance_asset_docs',
  false,
  15728640,
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel']
)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 10. ADD SAAS CATALOG ENTRY (If saas_process_catalog table exists)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.saas_process_catalog') IS NOT NULL THEN
    INSERT INTO public.saas_process_catalog (process_code, display_name, category, monthly_rate_per_user, description, is_active, sort_order)
    VALUES (
      'COMPLIANCE_ASSETS',
      'Compliance Vault & Company Assets',
      'OPERATIONS',
      99.00,
      'Licenses, Statutory Compliance, Rent/AMC/Insurance Contracts, IST Auto-Expiry Renewal Reminders (60/30/15/7/1d), Company Asset Register, QR Tags, Employee Handover & Exit Clearance',
      true,
      20
    )
    ON CONFLICT (process_code) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        category = EXCLUDED.category,
        description = EXCLUDED.description,
        sort_order = EXCLUDED.sort_order;
  END IF;
END $$;

COMMIT;
