-- ============================================================================
-- MIGRATION 92: Vendor Management & Procurement — Phase 2, 3 & 4
-- Purely additive extension of migrations/91_vendor_management.sql.
-- Zero changes to any existing non-vm_* tables.
-- ============================================================================
BEGIN;

-- Additive columns on vm_settings (Phase 3 reminder rules + prefixes)
ALTER TABLE public.vm_settings
  ADD COLUMN IF NOT EXISTS pr_prefix text NOT NULL DEFAULT 'PR',
  ADD COLUMN IF NOT EXISTS pr_seq integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rfq_prefix text NOT NULL DEFAULT 'RFQ',
  ADD COLUMN IF NOT EXISTS rfq_seq integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS debit_note_prefix text NOT NULL DEFAULT 'DN',
  ADD COLUMN IF NOT EXISTS debit_note_seq integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS remind_po_ack_hours integer NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS remind_delivery_days_before integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS remind_msme_days_before integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS remind_rate_expiry_days integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS auto_reminders_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS bank_change_maker_checker boolean NOT NULL DEFAULT true;

-- Additive columns on vm_vendors (Phase 3 bank-change queue + Phase 4 scorecard)
ALTER TABLE public.vm_vendors
  ADD COLUMN IF NOT EXISTS pending_bank_json jsonb,
  ADD COLUMN IF NOT EXISTS score_otd_pct numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS score_qc_pct numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS score_invoice_acc_pct numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS score_rfq_resp_hrs numeric(7,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS score_total_pos integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS score_updated_at timestamptz;

-- 1. Purchase Requisitions (PR) — Phase 2
CREATE TABLE IF NOT EXISTS public.vm_purchase_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  pr_number text NOT NULL,
  department text NOT NULL DEFAULT 'General',
  order_type text NOT NULL DEFAULT 'GOODS' CHECK (order_type IN ('GOODS','SERVICE','MIXED')),
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  required_by_date date,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimated_total numeric(14,2) NOT NULL DEFAULT 0.00,
  justification text NOT NULL DEFAULT '',
  source_kind text NOT NULL DEFAULT 'MANUAL' CHECK (source_kind IN ('MANUAL','LOW_STOCK_AUTO','MRP_BRIDGE')),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','RFQ_OPEN','PO_CREATED','CANCELLED')),
  linked_rfq_id uuid,
  linked_po_id uuid,
  requested_by_user_id uuid,
  requested_by_name text NOT NULL DEFAULT '',
  approved_by_user_id uuid,
  approved_by_name text NOT NULL DEFAULT '',
  approved_at timestamptz,
  approval_remarks text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, pr_number)
);
CREATE INDEX IF NOT EXISTS idx_vm_pr_tenant_status ON public.vm_purchase_requisitions(tenant_id, status);

-- 2. Request for Quotations (RFQ) — Phase 2
CREATE TABLE IF NOT EXISTS public.vm_rfqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  rfq_number text NOT NULL,
  pr_id uuid REFERENCES public.vm_purchase_requisitions(id) ON DELETE SET NULL,
  title text NOT NULL,
  order_type text NOT NULL DEFAULT 'GOODS' CHECK (order_type IN ('GOODS','SERVICE','MIXED')),
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  invited_vendor_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  due_date date,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED','AWARDED','CANCELLED')),
  awarded_vendor_id uuid REFERENCES public.vm_vendors(id) ON DELETE SET NULL,
  awarded_quote_id uuid,
  awarded_po_id uuid REFERENCES public.vm_purchase_orders(id) ON DELETE SET NULL,
  baseline_estimated_total numeric(14,2) NOT NULL DEFAULT 0.00,
  awarded_total numeric(14,2) NOT NULL DEFAULT 0.00,
  savings_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  remarks text NOT NULL DEFAULT '',
  created_by_user_id uuid,
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, rfq_number)
);
CREATE INDEX IF NOT EXISTS idx_vm_rfq_tenant_status ON public.vm_rfqs(tenant_id, status);

-- 3. Vendor Quotes against RFQ — Phase 2
CREATE TABLE IF NOT EXISTS public.vm_rfq_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  rfq_id uuid NOT NULL REFERENCES public.vm_rfqs(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE CASCADE,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(14,2) NOT NULL DEFAULT 0.00,
  tax_total numeric(14,2) NOT NULL DEFAULT 0.00,
  grand_total numeric(14,2) NOT NULL DEFAULT 0.00,
  delivery_days integer NOT NULL DEFAULT 7,
  credit_days integer NOT NULL DEFAULT 30,
  valid_till date,
  payment_terms text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  submitted_by_vendor boolean NOT NULL DEFAULT false,
  is_selected boolean NOT NULL DEFAULT false,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rfq_id, vendor_id)
);
CREATE INDEX IF NOT EXISTS idx_vm_rfq_quotes_rfq ON public.vm_rfq_quotes(tenant_id, rfq_id);

-- 4. Returns & Debit Notes — Phase 2
CREATE TABLE IF NOT EXISTS public.vm_debit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  debit_note_number text NOT NULL,
  po_id uuid REFERENCES public.vm_purchase_orders(id) ON DELETE SET NULL,
  grn_id uuid REFERENCES public.vm_grn_receipts(id) ON DELETE SET NULL,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE RESTRICT,
  issue_date date NOT NULL DEFAULT CURRENT_DATE,
  reason text NOT NULL DEFAULT 'QUALITY_REJECTED' CHECK (reason IN ('QUALITY_REJECTED','SHORT_SUPPLY','DAMAGED_IN_TRANSIT','RATE_DIFFERENCE','RETURN_TO_VENDOR','OTHER')),
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  taxable_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  tax_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  total_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  stock_deducted boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('DRAFT','ISSUED','VENDOR_ACKNOWLEDGED','SETTLED','DISPUTED','CANCELLED')),
  vendor_ack_remarks text NOT NULL DEFAULT '',
  vendor_ack_at timestamptz,
  settlement_ref text NOT NULL DEFAULT '',
  settled_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_by_user_id uuid,
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, debit_note_number)
);
CREATE INDEX IF NOT EXISTS idx_vm_dn_tenant_vendor ON public.vm_debit_notes(tenant_id, vendor_id);

-- 5. Bank-Change Maker–Checker Requests — Phase 3
CREATE TABLE IF NOT EXISTS public.vm_bank_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_id uuid NOT NULL REFERENCES public.vm_vendors(id) ON DELETE CASCADE,
  old_bank_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  new_bank_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_by_user_id uuid,
  requested_by_name text NOT NULL DEFAULT '',
  reviewed_by_user_id uuid,
  reviewed_by_name text NOT NULL DEFAULT '',
  review_remarks text NOT NULL DEFAULT '',
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_bank_req_tenant_status ON public.vm_bank_change_requests(tenant_id, status);

-- 6. Automated Reminder Sweep Runs — Phase 3
CREATE TABLE IF NOT EXISTS public.vm_reminder_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  run_date date NOT NULL DEFAULT CURRENT_DATE,
  trigger_source text NOT NULL DEFAULT 'MANUAL' CHECK (trigger_source IN ('MANUAL','CRON')),
  alerts_sent integer NOT NULL DEFAULT 0,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  triggered_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vm_reminder_runs_tenant_date ON public.vm_reminder_runs(tenant_id, created_at DESC);

-- Triggers
DROP TRIGGER IF EXISTS trg_vm_pr_updated_at ON public.vm_purchase_requisitions;
CREATE TRIGGER trg_vm_pr_updated_at BEFORE UPDATE ON public.vm_purchase_requisitions FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_rfq_updated_at ON public.vm_rfqs;
CREATE TRIGGER trg_vm_rfq_updated_at BEFORE UPDATE ON public.vm_rfqs FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_rfq_quotes_updated_at ON public.vm_rfq_quotes;
CREATE TRIGGER trg_vm_rfq_quotes_updated_at BEFORE UPDATE ON public.vm_rfq_quotes FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

DROP TRIGGER IF EXISTS trg_vm_dn_updated_at ON public.vm_debit_notes;
CREATE TRIGGER trg_vm_dn_updated_at BEFORE UPDATE ON public.vm_debit_notes FOR EACH ROW EXECUTE FUNCTION public.vm_set_updated_at();

-- Enable RLS (service-role server actions enforce tenant_id isolation)
ALTER TABLE public.vm_purchase_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_rfqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_rfq_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_debit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_bank_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_reminder_runs ENABLE ROW LEVEL SECURITY;

COMMIT;
