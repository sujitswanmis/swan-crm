-- ============================================================================
-- MIGRATION 91: Vendor Management & Procurement System (Phase 1)
-- Standalone module (`vendor_management`). Zero changes to existing tables.
-- Tenant-isolated (`tenant_id`), indexed, updated_at triggers, RLS enabled.
-- Server actions & portal API routes enforce auth via service-role client.
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.vm_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Tenant Settings & Multi-Level Approval Slabs
CREATE TABLE IF NOT EXISTS public.vm_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE,
  po_prefix text NOT NULL DEFAULT 'PO',
  grn_prefix text NOT NULL DEFAULT 'GRN',
  material_prefix text NOT NULL DEFAULT 'MAT',
  service_prefix text NOT NULL DEFAULT 'SRV',
  vendor_prefix text NOT NULL DEFAULT 'VND',
  po_seq integer NOT NULL DEFAULT 1,
  grn_seq integer NOT NULL DEFAULT 1,
  material_seq integer NOT NULL DEFAULT 1,
  service_seq integer NOT NULL DEFAULT 1,
  vendor_seq integer NOT NULL DEFAULT 1,
  company_legal_name text NOT NULL DEFAULT '',
  company_gstin text NOT NULL DEFAULT '',
  company_state text NOT NULL DEFAULT 'Punjab',
  company_billing_address text NOT NULL DEFAULT '',
  company_delivery_address text NOT NULL DEFAULT '',
  price_tolerance_pct numeric(6,2) NOT NULL DEFAULT 0.00,
  qty_tolerance_pct numeric(6,2) NOT NULL DEFAULT 0.00,
  default_credit_days integer NOT NULL DEFAULT 30,
  msme_payment_days integer NOT NULL DEFAULT 45,
  notify_email_enabled boolean NOT NULL DEFAULT true,
  notify_whatsapp_enabled boolean NOT NULL DEFAULT true,
  auto_send_on_po_approve boolean NOT NULL DEFAULT true,
  auto_send_on_utr_payment boolean NOT NULL DEFAULT true,
  portal_base_url text NOT NULL DEFAULT '',
  default_terms text NOT NULL DEFAULT '1. Quote PO Number on all invoices and delivery challans.
2. Material/service subject to quality & quantity inspection at site.
3. Defective or short supply will be returned/deducted at vendor cost.',
  approval_slabs jsonb NOT NULL DEFAULT '[
    {"level":1,"label":"L1 — Purchase Manager","min_amount":0,"max_amount":25000,"approver_roles":["manager","purchase_manager","hod","admin","master_admin"],"approver_user_ids":[]},
    {"level":2,"label":"L2 — Department HOD","min_amount":25000.01,"max_amount":100000,"approver_roles":["hod","admin","master_admin"],"approver_user_ids":[]},
    {"level":3,"label":"L3 — Director / Admin","min_amount":100000.01,"max_amount":null,"approver_roles":["admin","master_admin","masteradmin"],"approver_user_ids":[]}
  ]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Vendors Master, KYC Pipeline & Portal Login Credentials
CREATE TABLE IF NOT EXISTS public.vm_vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_code text NOT NULL,
  company_name text NOT NULL,
  trade_name text NOT NULL DEFAULT '',
  vendor_type text NOT NULL DEFAULT 'BOTH' CHECK (vendor_type IN ('GOODS','SERVICE','BOTH')),
  category text NOT NULL DEFAULT 'General',
  tier text NOT NULL DEFAULT 'REGULAR' CHECK (tier IN ('CRITICAL','REGULAR','ONE_TIME')),
  onboarding_stage text NOT NULL DEFAULT 'S00' CHECK (onboarding_stage IN ('S00','S01','S02','S03','ON_HOLD','BLACKLISTED')),
  status_reason text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '',
  pan text NOT NULL DEFAULT '',
  is_msme boolean NOT NULL DEFAULT false,
  msme_udyam_no text NOT NULL DEFAULT '',
  msme_category text NOT NULL DEFAULT '',
  primary_contact_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  credit_days integer NOT NULL DEFAULT 30,
  payment_terms text NOT NULL DEFAULT 'Net 30',
  bank_name text NOT NULL DEFAULT '',
  bank_account_holder text NOT NULL DEFAULT '',
  bank_account_no text NOT NULL DEFAULT '',
  bank_ifsc text NOT NULL DEFAULT '',
  bank_branch text NOT NULL DEFAULT '',
  bank_change_pending boolean NOT NULL DEFAULT false,
  rating_score numeric(3,2) NOT NULL DEFAULT 0.00,
  notes text NOT NULL DEFAULT '',
  -- Full Vendor Portal Login (isolated from CRM employee auth)
  portal_enabled boolean NOT NULL DEFAULT false,
  portal_username text NOT NULL DEFAULT '',
  portal_secret_type text NOT NULL DEFAULT 'PIN' CHECK (portal_secret_type IN ('PIN','PASSWORD')),
  portal_secret_hash text NOT NULL DEFAULT '',
  portal_session_version integer NOT NULL DEFAULT 1,
  portal_failed_attempts integer NOT NULL DEFAULT 0,
  portal_locked_until timestamptz,
  portal_last_login_at timestamptz,
  portal_must_change_secret boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid,
  created_by_name text NOT NULL DEFAULT '',
  approved_by_name text NOT NULL DEFAULT '',
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, vendor_code)
);
CREATE INDEX IF NOT EXISTS idx_vm_vendors_tenant_stage ON public.vm_vendors(tenant_id, onboarding_stage);
CREATE INDEX IF NOT EXISTS idx_vm_vendors_tenant_gstin ON public.vm_vendors(tenant_id, gstin) WHERE gstin <> '';
CREATE INDEX IF NOT EXISTS idx_vm_vendors_tenant_portal_user ON public.vm_vendors(tenant_id, lower(portal_username)) WHERE portal_username <> '';

-- 3. Additional Vendor Contacts
CREATE TABLE IF NOT EXISTS public.vm_vendor_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE CASCADE,
  contact_type text NOT NULL DEFAULT 'PRIMARY' CHECK (contact_type IN ('PRIMARY','DISPATCH','ACCOUNTS','TECHNICAL','ESCALATION')),
  name text NOT NULL,
  designation text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_vendor_contacts_vendor ON public.vm_vendor_contacts(tenant_id, vendor_id);

-- 4. Items & Material Master (Goods + Services)
CREATE TABLE IF NOT EXISTS public.vm_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  item_code text NOT NULL,
  item_kind text NOT NULL DEFAULT 'RAW_MATERIAL' CHECK (item_kind IN ('RAW_MATERIAL','CONSUMABLE','SPARE_PART','PACKAGING','SERVICE','AMC','SOFTWARE')),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'General',
  sub_category text NOT NULL DEFAULT '',
  specification text NOT NULL DEFAULT '',
  hsn_sac text NOT NULL DEFAULT '',
  gst_rate numeric(5,2) NOT NULL DEFAULT 18.00,
  uom text NOT NULL DEFAULT 'Pcs',
  track_stock boolean NOT NULL DEFAULT true,
  current_stock numeric(14,3) NOT NULL DEFAULT 0.000,
  min_stock_level numeric(14,3) NOT NULL DEFAULT 0.000,
  standard_rate numeric(14,2) NOT NULL DEFAULT 0.00,
  last_purchase_rate numeric(14,2) NOT NULL DEFAULT 0.00,
  preferred_vendor_id uuid REFERENCES public.vm_vendors(id) ON DELETE SET NULL,
  backup_vendor_id uuid REFERENCES public.vm_vendors(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_by_user_id uuid,
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, item_code)
);
CREATE INDEX IF NOT EXISTS idx_vm_materials_tenant_kind ON public.vm_materials(tenant_id, item_kind);
CREATE INDEX IF NOT EXISTS idx_vm_materials_tenant_active ON public.vm_materials(tenant_id, is_active);

-- 5. Vendor Rate Cards (Material x Vendor fixed rates, MOQ, validity)
CREATE TABLE IF NOT EXISTS public.vm_vendor_rate_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES public.vm_materials(id) ON DELETE CASCADE,
  unit_rate numeric(14,2) NOT NULL DEFAULT 0.00,
  gst_rate numeric(5,2) NOT NULL DEFAULT 18.00,
  moq numeric(12,3) NOT NULL DEFAULT 1.000,
  lead_time_days integer NOT NULL DEFAULT 7,
  credit_days integer NOT NULL DEFAULT 30,
  valid_from date,
  valid_to date,
  is_preferred boolean NOT NULL DEFAULT false,
  is_backup boolean NOT NULL DEFAULT false,
  rate_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  remarks text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, vendor_id, material_id)
);
CREATE INDEX IF NOT EXISTS idx_vm_rate_cards_tenant_mat ON public.vm_vendor_rate_cards(tenant_id, material_id);
CREATE INDEX IF NOT EXISTS idx_vm_rate_cards_tenant_vendor ON public.vm_vendor_rate_cards(tenant_id, vendor_id);

-- 6. Purchase Orders (Goods / Service / Mixed)
CREATE TABLE IF NOT EXISTS public.vm_purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  po_number text NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  order_type text NOT NULL DEFAULT 'GOODS' CHECK (order_type IN ('GOODS','SERVICE','MIXED')),
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE RESTRICT,
  po_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_delivery_date date,
  service_start_date date,
  service_end_date date,
  branch_name text NOT NULL DEFAULT '',
  billing_address text NOT NULL DEFAULT '',
  delivery_address text NOT NULL DEFAULT '',
  place_of_supply text NOT NULL DEFAULT '',
  is_interstate boolean NOT NULL DEFAULT false,
  payment_terms text NOT NULL DEFAULT 'Net 30',
  credit_days integer NOT NULL DEFAULT 30,
  advance_pct numeric(5,2) NOT NULL DEFAULT 0.00,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(14,2) NOT NULL DEFAULT 0.00,
  discount_total numeric(14,2) NOT NULL DEFAULT 0.00,
  taxable_total numeric(14,2) NOT NULL DEFAULT 0.00,
  cgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  sgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  igst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  grand_total numeric(14,2) NOT NULL DEFAULT 0.00,
  terms_conditions text NOT NULL DEFAULT '',
  internal_notes text NOT NULL DEFAULT '',
  approval_status text NOT NULL DEFAULT 'DRAFT' CHECK (approval_status IN ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','RETURNED')),
  current_approval_level integer NOT NULL DEFAULT 0,
  required_approval_levels integer NOT NULL DEFAULT 1,
  workflow_status text NOT NULL DEFAULT 'DRAFT' CHECK (workflow_status IN (
    'DRAFT','PENDING_APPROVAL','APPROVED','SENT','ACKNOWLEDGED','VENDOR_REJECTED',
    'PARTIALLY_DISPATCHED','DISPATCHED','PARTIALLY_RECEIVED','COMPLETED','CANCELLED','REJECTED'
  )),
  vendor_ack_status text NOT NULL DEFAULT 'PENDING' CHECK (vendor_ack_status IN ('PENDING','ACCEPTED','REJECTED','DATE_PROPOSED')),
  vendor_ack_at timestamptz,
  vendor_proposed_date date,
  vendor_ack_remarks text NOT NULL DEFAULT '',
  revision_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_notified_at timestamptz,
  created_by_user_id uuid,
  created_by_email text NOT NULL DEFAULT '',
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, po_number)
);
CREATE INDEX IF NOT EXISTS idx_vm_pos_tenant_status ON public.vm_purchase_orders(tenant_id, workflow_status);
CREATE INDEX IF NOT EXISTS idx_vm_pos_tenant_vendor ON public.vm_purchase_orders(tenant_id, vendor_id);
CREATE INDEX IF NOT EXISTS idx_vm_pos_tenant_approval ON public.vm_purchase_orders(tenant_id, approval_status);

-- 7. Multi-Level PO Approvals
CREATE TABLE IF NOT EXISTS public.vm_po_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  po_id uuid NOT NULL REFERENCES public.vm_purchase_orders(id) ON DELETE CASCADE,
  level integer NOT NULL,
  slab_label text NOT NULL,
  required_roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  required_user_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','PENDING','APPROVED','REJECTED','RETURNED')),
  acted_by_user_id uuid,
  acted_by_name text NOT NULL DEFAULT '',
  acted_by_email text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  acted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (po_id, level)
);
CREATE INDEX IF NOT EXISTS idx_vm_po_approvals_tenant_status ON public.vm_po_approvals(tenant_id, status);

-- 8. Vendor Dispatch / Service Progress Updates
CREATE TABLE IF NOT EXISTS public.vm_po_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  po_id uuid NOT NULL REFERENCES public.vm_purchase_orders(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE CASCADE,
  update_kind text NOT NULL DEFAULT 'DISPATCH' CHECK (update_kind IN ('DISPATCH','SERVICE_PROGRESS','SERVICE_COMPLETED')),
  dispatch_date date NOT NULL DEFAULT CURRENT_DATE,
  challan_or_invoice_no text NOT NULL DEFAULT '',
  transporter_name text NOT NULL DEFAULT '',
  lr_docket_no text NOT NULL DEFAULT '',
  vehicle_no text NOT NULL DEFAULT '',
  eway_bill_no text NOT NULL DEFAULT '',
  service_completion_pct numeric(5,2) NOT NULL DEFAULT 0.00,
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  remarks text NOT NULL DEFAULT '',
  submitted_by_vendor boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_dispatches_po ON public.vm_po_dispatches(tenant_id, po_id);

-- 9. GRN (Goods Receipt Note) & Service Acceptance Certificates
CREATE TABLE IF NOT EXISTS public.vm_grn_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  grn_number text NOT NULL,
  po_id uuid NOT NULL REFERENCES public.vm_purchase_orders(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE RESTRICT,
  receipt_kind text NOT NULL DEFAULT 'GRN' CHECK (receipt_kind IN ('GRN','SERVICE_ACCEPTANCE')),
  receipt_date date NOT NULL DEFAULT CURRENT_DATE,
  challan_no text NOT NULL DEFAULT '',
  qc_status text NOT NULL DEFAULT 'PASS' CHECK (qc_status IN ('PASS','PARTIAL','REJECTED')),
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  service_completion_pct numeric(5,2) NOT NULL DEFAULT 0.00,
  total_received_qty numeric(14,3) NOT NULL DEFAULT 0.000,
  total_accepted_qty numeric(14,3) NOT NULL DEFAULT 0.000,
  total_rejected_qty numeric(14,3) NOT NULL DEFAULT 0.000,
  damage_shortage_notes text NOT NULL DEFAULT '',
  debit_note_recommended boolean NOT NULL DEFAULT false,
  received_by_user_id uuid,
  received_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, grn_number)
);
CREATE INDEX IF NOT EXISTS idx_vm_grn_po ON public.vm_grn_receipts(tenant_id, po_id);

-- 10. Stock Ledger (Auto inward from GRN acceptance)
CREATE TABLE IF NOT EXISTS public.vm_stock_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  material_id uuid NOT NULL REFERENCES public.vm_materials(id) ON DELETE CASCADE,
  txn_type text NOT NULL CHECK (txn_type IN ('GRN_INWARD','ADJUSTMENT_IN','ADJUSTMENT_OUT','RETURN_TO_VENDOR','OPENING')),
  qty_change numeric(14,3) NOT NULL,
  balance_after numeric(14,3) NOT NULL,
  unit_rate numeric(14,2) NOT NULL DEFAULT 0.00,
  ref_type text NOT NULL DEFAULT '',
  ref_id uuid,
  ref_number text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  actor_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_stock_ledger_mat ON public.vm_stock_ledger(tenant_id, material_id, created_at DESC);

-- 11. Vendor Invoices, 3-Way Match & Payment / UTR Ledger
CREATE TABLE IF NOT EXISTS public.vm_vendor_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  po_id uuid NOT NULL REFERENCES public.vm_purchase_orders(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE RESTRICT,
  invoice_number text NOT NULL,
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  msme_due_date date,
  vendor_gstin text NOT NULL DEFAULT '',
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  taxable_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  tax_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  total_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  match_status text NOT NULL DEFAULT 'PENDING' CHECK (match_status IN (
    'PENDING','MATCHED','PRICE_MISMATCH','QTY_MISMATCH','GST_MISMATCH','MULTI_MISMATCH','DUPLICATE_BLOCKED'
  )),
  match_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  payment_hold boolean NOT NULL DEFAULT false,
  hold_reason text NOT NULL DEFAULT '',
  payment_status text NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID','PARTIAL','PAID','ON_HOLD')),
  paid_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  utr_number text NOT NULL DEFAULT '',
  payment_mode text NOT NULL DEFAULT '',
  paid_at timestamptz,
  attachment_url text NOT NULL DEFAULT '',
  submitted_by_vendor boolean NOT NULL DEFAULT false,
  remarks text NOT NULL DEFAULT '',
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, vendor_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS idx_vm_invoices_tenant_status ON public.vm_vendor_invoices(tenant_id, payment_status);
CREATE INDEX IF NOT EXISTS idx_vm_invoices_tenant_match ON public.vm_vendor_invoices(tenant_id, match_status);

-- 12. Notification Logs (Email / WhatsApp / Portal alerts)
CREATE TABLE IF NOT EXISTS public.vm_notification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  event_type text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('EMAIL','WHATSAPP','PORTAL','INTERNAL')),
  vendor_id uuid REFERENCES public.vm_vendors(id) ON DELETE SET NULL,
  po_id uuid REFERENCES public.vm_purchase_orders(id) ON DELETE SET NULL,
  recipient text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  message_preview text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED','SKIPPED')),
  error_message text NOT NULL DEFAULT '',
  retry_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_notif_tenant_created ON public.vm_notification_logs(tenant_id, created_at DESC);

-- 13. Immutable Audit Logs
CREATE TABLE IF NOT EXISTS public.vm_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  actor_type text NOT NULL DEFAULT 'EMPLOYEE' CHECK (actor_type IN ('EMPLOYEE','VENDOR','SYSTEM')),
  actor_id text NOT NULL DEFAULT '',
  actor_name text NOT NULL DEFAULT '',
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_audit_tenant_created ON public.vm_audit_logs(tenant_id, created_at DESC);

-- updated_at triggers
DROP TRIGGER IF EXISTS trg_vm_settings_updated_at ON public.vm_settings;
CREATE TRIGGER trg_vm_settings_updated_at BEFORE UPDATE ON public.vm_settings FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_vendors_updated_at ON public.vm_vendors;
CREATE TRIGGER trg_vm_vendors_updated_at BEFORE UPDATE ON public.vm_vendors FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_materials_updated_at ON public.vm_materials;
CREATE TRIGGER trg_vm_materials_updated_at BEFORE UPDATE ON public.vm_materials FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_rate_cards_updated_at ON public.vm_vendor_rate_cards;
CREATE TRIGGER trg_vm_rate_cards_updated_at BEFORE UPDATE ON public.vm_vendor_rate_cards FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_pos_updated_at ON public.vm_purchase_orders;
CREATE TRIGGER trg_vm_pos_updated_at BEFORE UPDATE ON public.vm_purchase_orders FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_invoices_updated_at ON public.vm_vendor_invoices;
CREATE TRIGGER trg_vm_invoices_updated_at BEFORE UPDATE ON public.vm_vendor_invoices FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

-- Enable RLS on all vm_* tables (server actions & API routes use service-role with explicit tenant_id scoping)
ALTER TABLE public.vm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_vendor_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_vendor_rate_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_po_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_po_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_grn_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_stock_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_vendor_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_audit_logs ENABLE ROW LEVEL SECURITY;

COMMIT;
