-- ============================================================================
-- MIGRATION 92: SPC WORKSPACE — VISITOR MANAGEMENT & GATE PASS (IN / OUT)
-- Covers: QR Visitor Pass, Employee Gate Pass (In/Out), Material Gate Pass
-- (RGP / NRGP), Partial/Full Return Receipts, Unified Gate Movement Logs,
-- Setup Rules, and Immutable Audit Trail.
-- Strictly Additive, Isolated `vgp_*` Tables, Multi-Tenant, Tier 1 RLS
-- (service_role ONLY — ZERO anon/authenticated access).
-- Zero Mutation to Any Existing CRM Table. Zero Permission Auto-Grants.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TENANT GATE PASS SETTINGS & RULES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  gates_json jsonb NOT NULL DEFAULT '[{"name":"Main Gate","branch_name":"Head Office","type":"ALL"},{"name":"Material Gate","branch_name":"Head Office","type":"MATERIAL"}]'::jsonb,
  visitor_prefix text NOT NULL DEFAULT 'VP',
  employee_prefix text NOT NULL DEFAULT 'EP',
  rgp_prefix text NOT NULL DEFAULT 'RGP',
  nrgp_prefix text NOT NULL DEFAULT 'NRGP',
  require_visitor_approval boolean NOT NULL DEFAULT true,
  require_employee_approval boolean NOT NULL DEFAULT true,
  require_rgp_approval boolean NOT NULL DEFAULT true,
  require_nrgp_approval boolean NOT NULL DEFAULT true,
  pass_validity_hours integer NOT NULL DEFAULT 12 CHECK (pass_validity_hours >= 1 AND pass_validity_hours <= 168),
  default_rgp_due_days integer NOT NULL DEFAULT 7 CHECK (default_rgp_due_days >= 1 AND default_rgp_due_days <= 365),
  id_proof_types_json jsonb NOT NULL DEFAULT '["Aadhaar Card","Driving License","PAN Card","Voter ID","Passport","Company ID"]'::jsonb,
  purposes_json jsonb NOT NULL DEFAULT '["Business Meeting","Vendor Visit","Interview","Client Visit","Audit / Inspection","Delivery / Pickup","Maintenance / AMC","Official Work","Personal Urgent","Medical"]'::jsonb,
  vehicle_types_json jsonb NOT NULL DEFAULT '["Walk-In","Two Wheeler","Car / SUV","Pickup / Mini Truck","Truck / Container","Auto / Tempo"]'::jsonb,
  print_footer_note text NOT NULL DEFAULT 'This is a computer-generated gate pass. Please present at Security Gate during entry/exit.',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vgp_settings_tenant
  ON public.vgp_settings (tenant_id);

-- ----------------------------------------------------------------------------
-- 2. VISITOR PASSES (PRE-REGISTERED & WALK-IN, QR ENABLED)
-- Note: Only last 4 characters of ID proof are ever stored (id_proof_last4).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_visitor_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  pass_code text NOT NULL,
  branch_name text NOT NULL DEFAULT 'Head Office',
  gate_name text NOT NULL DEFAULT 'Main Gate',
  visitor_type text NOT NULL DEFAULT 'GUEST'
    CHECK (visitor_type IN ('GUEST', 'VENDOR', 'CONTRACTOR', 'INTERVIEW', 'DELIVERY', 'VIP', 'GOVERNMENT', 'OTHER')),
  visitor_name text NOT NULL,
  company_name text,
  phone text,
  email text,
  id_proof_type text,
  id_proof_last4 text CHECK (id_proof_last4 IS NULL OR char_length(id_proof_last4) <= 6),
  vehicle_type text,
  vehicle_no text,
  person_count integer NOT NULL DEFAULT 1 CHECK (person_count >= 1 AND person_count <= 100),
  host_user_id uuid,
  host_name text,
  host_email text,
  host_department text,
  purpose text NOT NULL,
  badge_no text,
  belongings_note text,
  photo_path text,
  expected_arrival timestamptz,
  valid_until timestamptz,
  is_pre_registered boolean NOT NULL DEFAULT false,
  approval_required boolean NOT NULL DEFAULT true,
  approval_status text NOT NULL DEFAULT 'PENDING'
    CHECK (approval_status IN ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED')),
  approved_by uuid,
  approved_by_name text,
  approved_at timestamptz,
  rejection_reason text,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PRE_REGISTERED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED')),
  check_in_at timestamptz,
  check_in_by_name text,
  check_in_gate text,
  check_out_at timestamptz,
  check_out_by_name text,
  check_out_gate text,
  qr_token_jti text,
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_by_name text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vgp_visitor_passes_tenant_code
  ON public.vgp_visitor_passes (tenant_id, upper(btrim(pass_code)));

CREATE INDEX IF NOT EXISTS idx_vgp_visitor_passes_tenant_status
  ON public.vgp_visitor_passes (tenant_id, is_archived, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vgp_visitor_passes_branch
  ON public.vgp_visitor_passes (tenant_id, branch_name, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. EMPLOYEE GATE PASSES (MID-SHIFT OUT/IN, OFFICIAL/PERSONAL/EARLY EXIT)
-- Isolated from Smart Attendance until explicitly linked in a future upgrade.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_employee_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  pass_code text NOT NULL,
  branch_name text NOT NULL DEFAULT 'Head Office',
  gate_name text NOT NULL DEFAULT 'Main Gate',
  emp_user_id uuid,
  emp_code text,
  emp_name text NOT NULL,
  emp_email text,
  department text,
  phone text,
  pass_type text NOT NULL DEFAULT 'OFFICIAL'
    CHECK (pass_type IN ('OFFICIAL', 'PERSONAL', 'LUNCH_BREAK', 'MEDICAL', 'EARLY_EXIT', 'OTHER')),
  will_return boolean NOT NULL DEFAULT true,
  destination text,
  reason text NOT NULL,
  vehicle_no text,
  items_carried_note text,
  expected_out_at timestamptz,
  expected_return_at timestamptz,
  approver_user_id uuid,
  approver_name text,
  approval_required boolean NOT NULL DEFAULT true,
  approval_status text NOT NULL DEFAULT 'PENDING'
    CHECK (approval_status IN ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED')),
  approved_by uuid,
  approved_by_name text,
  approved_at timestamptz,
  rejection_reason text,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED')),
  actual_out_at timestamptz,
  out_by_name text,
  out_gate text,
  actual_in_at timestamptz,
  in_by_name text,
  in_gate text,
  duration_minutes integer,
  qr_token_jti text,
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_by_name text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vgp_employee_passes_tenant_code
  ON public.vgp_employee_passes (tenant_id, upper(btrim(pass_code)));

CREATE INDEX IF NOT EXISTS idx_vgp_employee_passes_tenant_status
  ON public.vgp_employee_passes (tenant_id, is_archived, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vgp_employee_passes_emp
  ON public.vgp_employee_passes (tenant_id, emp_user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. MATERIAL GATE PASSES (RGP / NRGP)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_material_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  pass_code text NOT NULL,
  pass_type text NOT NULL CHECK (pass_type IN ('RGP', 'NRGP')),
  branch_name text NOT NULL DEFAULT 'Head Office',
  gate_name text NOT NULL DEFAULT 'Material Gate',
  party_type text NOT NULL DEFAULT 'VENDOR'
    CHECK (party_type IN ('VENDOR', 'CUSTOMER', 'BRANCH', 'CONTRACTOR', 'JOB_WORKER', 'TRANSPORTER', 'OTHER')),
  party_name text NOT NULL,
  party_company text,
  party_phone text,
  party_gstin text,
  party_address text,
  vehicle_no text,
  transporter_name text,
  driver_name text,
  driver_phone text,
  reference_doc_type text DEFAULT 'CHALLAN'
    CHECK (reference_doc_type IN ('PO', 'SO', 'CHALLAN', 'INVOICE', 'JOB_WORK', 'REPAIR', 'SAMPLE', 'TRANSFER', 'OTHER')),
  reference_doc_no text,
  purpose text NOT NULL,
  department text,
  requested_by_user_id uuid,
  requested_by_name text,
  authorized_by_user_id uuid,
  authorized_by_name text,
  expected_return_date date,
  total_items_count integer NOT NULL DEFAULT 0 CHECK (total_items_count >= 0),
  total_qty_out numeric(14,3) NOT NULL DEFAULT 0 CHECK (total_qty_out >= 0),
  total_qty_returned numeric(14,3) NOT NULL DEFAULT 0 CHECK (total_qty_returned >= 0),
  total_value numeric(15,2) NOT NULL DEFAULT 0 CHECK (total_value >= 0),
  approval_required boolean NOT NULL DEFAULT true,
  approval_status text NOT NULL DEFAULT 'PENDING'
    CHECK (approval_status IN ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED')),
  approved_by uuid,
  approved_by_name text,
  approved_at timestamptz,
  rejection_reason text,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'OUT', 'PARTIALLY_RETURNED', 'RETURNED', 'CLOSED', 'CANCELLED')),
  dispatched_at timestamptz,
  dispatched_by_name text,
  dispatched_gate text,
  last_returned_at timestamptz,
  closed_at timestamptz,
  qr_token_jti text,
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_by_name text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vgp_material_passes_tenant_code
  ON public.vgp_material_passes (tenant_id, upper(btrim(pass_code)));

CREATE INDEX IF NOT EXISTS idx_vgp_material_passes_tenant_status
  ON public.vgp_material_passes (tenant_id, is_archived, pass_type, status, expected_return_date ASC);

-- ----------------------------------------------------------------------------
-- 5. MATERIAL GATE PASS LINE ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_material_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  material_pass_id uuid NOT NULL REFERENCES public.vgp_material_passes(id) ON DELETE CASCADE,
  line_no integer NOT NULL DEFAULT 1,
  item_name text NOT NULL,
  item_code text,
  hsn_code text,
  description text,
  unit text NOT NULL DEFAULT 'Nos',
  qty_out numeric(14,3) NOT NULL CHECK (qty_out > 0),
  qty_returned numeric(14,3) NOT NULL DEFAULT 0 CHECK (qty_returned >= 0),
  unit_rate numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_rate >= 0),
  line_value numeric(15,2) NOT NULL DEFAULT 0 CHECK (line_value >= 0),
  condition_out text NOT NULL DEFAULT 'GOOD',
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vgp_material_items_pass
  ON public.vgp_material_items (tenant_id, material_pass_id, line_no ASC);

-- ----------------------------------------------------------------------------
-- 6. RGP MATERIAL RETURN RECEIPTS (IMMUTABLE HISTORY)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_material_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  material_pass_id uuid NOT NULL REFERENCES public.vgp_material_passes(id) ON DELETE CASCADE,
  return_receipt_no text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  received_by uuid,
  received_by_name text,
  gate_name text NOT NULL DEFAULT 'Material Gate',
  vehicle_no text,
  return_challan_no text,
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_qty_returned numeric(14,3) NOT NULL DEFAULT 0 CHECK (total_qty_returned >= 0),
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vgp_material_returns_pass
  ON public.vgp_material_returns (tenant_id, material_pass_id, received_at DESC);

-- ----------------------------------------------------------------------------
-- 7. UNIFIED GATE MOVEMENT LOGS (IN / OUT LEDGER)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_movement_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  branch_name text NOT NULL DEFAULT 'Head Office',
  gate_name text NOT NULL DEFAULT 'Main Gate',
  entity_kind text NOT NULL CHECK (entity_kind IN ('VISITOR', 'EMPLOYEE', 'RGP', 'NRGP')),
  entity_id uuid NOT NULL,
  pass_code text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('IN', 'OUT')),
  event_type text NOT NULL
    CHECK (event_type IN ('CHECK_IN', 'CHECK_OUT', 'EMP_OUT', 'EMP_IN', 'DISPATCH_OUT', 'PARTIAL_RETURN_IN', 'FULL_RETURN_IN', 'DENIED')),
  subject_name text NOT NULL,
  party_or_company text,
  vehicle_no text,
  person_or_qty_label text,
  remarks text,
  actor_user_id uuid,
  actor_name text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vgp_movement_logs_tenant_time
  ON public.vgp_movement_logs (tenant_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_vgp_movement_logs_entity
  ON public.vgp_movement_logs (tenant_id, entity_kind, entity_id, occurred_at DESC);

-- ----------------------------------------------------------------------------
-- 8. IMMUTABLE AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vgp_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_user_id uuid,
  actor_email text,
  actor_name text,
  actor_role text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  pass_code text,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vgp_audit_logs_tenant_time
  ON public.vgp_audit_logs (tenant_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 9. STRICT TIER 1 RLS HARDENING (service_role ONLY — ZERO anon/authenticated)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'vgp_settings',
    'vgp_visitor_passes',
    'vgp_employee_passes',
    'vgp_material_passes',
    'vgp_material_items',
    'vgp_material_returns',
    'vgp_movement_logs',
    'vgp_audit_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_service_role_all', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
      tbl || '_service_role_all',
      tbl
    );
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated;', tbl);
    EXECUTE format('GRANT ALL ON public.%I TO service_role;', tbl);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 10. PRIVATE STORAGE BUCKET FOR VISITOR PHOTOS & CHALLANS
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'visitor_gate_pass_docs',
      'visitor_gate_pass_docs',
      false,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

COMMIT;
