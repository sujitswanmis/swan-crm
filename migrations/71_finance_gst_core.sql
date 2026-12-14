-- ============================================================================
-- MIGRATION 71: SPC WORKSPACE — BILLING & GST BOOK (finance_gst) CORE SCHEMA
-- Strictly Additive, Isolated `fin_*` Namespace, Multi-Tenant, Tier 1 RLS
-- Timezone Standard: Indian Standard Time (Asia/Kolkata, UTC+5:30)
-- Zero Mutation to Any Existing CRM Table
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. GSTIN PROFILES (Multiple state-wise GSTINs per tenant)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_gstin_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  branch_id text,
  profile_name text NOT NULL,
  legal_name text NOT NULL,
  trade_name text,
  gstin text,
  pan text,
  state_code text NOT NULL DEFAULT '03',
  state_name text NOT NULL DEFAULT 'Punjab',
  registration_type text NOT NULL DEFAULT 'REGULAR'
    CHECK (registration_type IN ('REGULAR', 'COMPOSITION', 'UNREGISTERED', 'SEZ')),
  filing_frequency text NOT NULL DEFAULT 'MONTHLY'
    CHECK (filing_frequency IN ('MONTHLY', 'QUARTERLY_QRMP')),
  address_line text,
  city text,
  pincode text,
  email text,
  phone text,
  bank_name text,
  account_holder text,
  account_number text,
  ifsc_code text,
  upi_id text,
  invoice_prefix text NOT NULL DEFAULT 'INV',
  credit_note_prefix text NOT NULL DEFAULT 'CN',
  debit_note_prefix text NOT NULL DEFAULT 'DN',
  terms_notes text DEFAULT 'Thank you for your business. Subject to local jurisdiction.',
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_gstin_profiles_tenant
  ON public.fin_gstin_profiles (tenant_id, is_active, is_default DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_gstin_profiles_tenant_gstin
  ON public.fin_gstin_profiles (tenant_id, upper(btrim(gstin)))
  WHERE gstin IS NOT NULL AND length(btrim(gstin)) > 0;

-- ----------------------------------------------------------------------------
-- 2. FINANCIAL YEARS (Apr 1 - Mar 31 IST)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_financial_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  fy_code text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'LOCKED', 'CLOSED')),
  is_current boolean NOT NULL DEFAULT false,
  closed_by uuid,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_fy_tenant_code
  ON public.fin_financial_years (tenant_id, fy_code);

CREATE INDEX IF NOT EXISTS idx_fin_fy_tenant_status
  ON public.fin_financial_years (tenant_id, status, start_date DESC);

-- ----------------------------------------------------------------------------
-- 3. HSN / SAC TAX CODES (Variable GST rates — never hardcoded)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_tax_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code_type text NOT NULL DEFAULT 'SAC' CHECK (code_type IN ('HSN', 'SAC')),
  code text NOT NULL,
  description text NOT NULL,
  supply_type text NOT NULL DEFAULT 'SERVICES' CHECK (supply_type IN ('GOODS', 'SERVICES')),
  gst_rate numeric(5,2) NOT NULL DEFAULT 18.00 CHECK (gst_rate >= 0 AND gst_rate <= 40),
  cess_rate numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (cess_rate >= 0 AND cess_rate <= 100),
  is_exempt boolean NOT NULL DEFAULT false,
  is_nil_rated boolean NOT NULL DEFAULT false,
  is_rcm_applicable boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_tax_codes_tenant
  ON public.fin_tax_codes (tenant_id, code_type, upper(btrim(code)), gst_rate);

CREATE INDEX IF NOT EXISTS idx_fin_tax_codes_tenant_active
  ON public.fin_tax_codes (tenant_id, is_active, code);

-- ----------------------------------------------------------------------------
-- 4. COUNTERPARTIES (Customer Register & Vendor Register)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_counterparties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  party_id uuid REFERENCES public.party_master(id) ON DELETE SET NULL,
  linked_tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  counterparty_type text NOT NULL DEFAULT 'CUSTOMER'
    CHECK (counterparty_type IN ('CUSTOMER', 'VENDOR', 'BOTH')),
  code text,
  display_name text NOT NULL,
  legal_name text,
  gstin text,
  pan text,
  state_code text,
  state_name text,
  gst_treatment text NOT NULL DEFAULT 'REGISTERED_REGULAR'
    CHECK (gst_treatment IN (
      'REGISTERED_REGULAR', 'REGISTERED_COMPOSITION', 'UNREGISTERED', 'CONSUMER', 'OVERSEAS', 'SEZ'
    )),
  email text,
  phone text,
  billing_address text,
  shipping_address text,
  city text,
  pincode text,
  bank_name text,
  account_number text,
  ifsc_code text,
  upi_id text,
  credit_days integer NOT NULL DEFAULT 0 CHECK (credit_days >= 0),
  opening_balance numeric(15,2) NOT NULL DEFAULT 0.00,
  opening_balance_type text NOT NULL DEFAULT 'DR' CHECK (opening_balance_type IN ('DR', 'CR')),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_counterparties_tenant_type
  ON public.fin_counterparties (tenant_id, counterparty_type, is_active);

CREATE INDEX IF NOT EXISTS idx_fin_counterparties_party_id
  ON public.fin_counterparties (party_id) WHERE party_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_counterparties_tenant_party
  ON public.fin_counterparties (tenant_id, party_id)
  WHERE party_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 5. ATOMIC INVOICE NUMBER SEQUENCES (Gap-free per GSTIN + FY + Doc Type)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_invoice_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  gstin_profile_id uuid NOT NULL REFERENCES public.fin_gstin_profiles(id) ON DELETE CASCADE,
  fy_id uuid NOT NULL REFERENCES public.fin_financial_years(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  prefix text NOT NULL,
  next_number bigint NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  padding integer NOT NULL DEFAULT 4 CHECK (padding BETWEEN 3 AND 8),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_invoice_sequences_scope
  ON public.fin_invoice_sequences (tenant_id, gstin_profile_id, fy_id, doc_type);

CREATE OR REPLACE FUNCTION public.fin_next_document_number(
  p_tenant_id uuid,
  p_gstin_profile_id uuid,
  p_fy_id uuid,
  p_doc_type text,
  p_prefix text DEFAULT 'INV',
  p_fy_short text DEFAULT '26-27'
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_seq bigint;
  v_pad integer;
  v_clean_prefix text;
BEGIN
  v_clean_prefix := upper(regexp_replace(coalesce(nullif(btrim(p_prefix), ''), 'DOC'), '[^A-Za-z0-9_-]', '', 'g'));

  INSERT INTO public.fin_invoice_sequences (tenant_id, gstin_profile_id, fy_id, doc_type, prefix, next_number, padding)
  VALUES (p_tenant_id, p_gstin_profile_id, p_fy_id, p_doc_type, v_clean_prefix, 1, 4)
  ON CONFLICT (tenant_id, gstin_profile_id, fy_id, doc_type) DO NOTHING;

  SELECT next_number, padding
    INTO v_seq, v_pad
    FROM public.fin_invoice_sequences
   WHERE tenant_id = p_tenant_id
     AND gstin_profile_id = p_gstin_profile_id
     AND fy_id = p_fy_id
     AND doc_type = p_doc_type
   FOR UPDATE;

  UPDATE public.fin_invoice_sequences
     SET next_number = v_seq + 1,
         prefix = v_clean_prefix,
         updated_at = now()
   WHERE tenant_id = p_tenant_id
     AND gstin_profile_id = p_gstin_profile_id
     AND fy_id = p_fy_id
     AND doc_type = p_doc_type;

  RETURN v_clean_prefix || '/' || p_fy_short || '/' || lpad(v_seq::text, v_pad, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.fin_next_document_number(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fin_next_document_number(uuid, uuid, uuid, text, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. DOCUMENTS (Sales Invoice, Credit/Debit Note, Purchase Bill, Expense)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  gstin_profile_id uuid NOT NULL REFERENCES public.fin_gstin_profiles(id) ON DELETE RESTRICT,
  fy_id uuid NOT NULL REFERENCES public.fin_financial_years(id) ON DELETE RESTRICT,
  counterparty_id uuid REFERENCES public.fin_counterparties(id) ON DELETE RESTRICT,
  doc_type text NOT NULL CHECK (doc_type IN (
    'SALES_INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE',
    'PURCHASE_BILL', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE',
    'EXPENSE_VOUCHER'
  )),
  doc_number text NOT NULL,
  vendor_invoice_number text,
  doc_date date NOT NULL DEFAULT (timezone('Asia/Kolkata', now()))::date,
  due_date date,
  expense_category text,
  counterparty_name_snapshot text,
  counterparty_gstin_snapshot text,
  place_of_supply_state_code text,
  place_of_supply_state_name text,
  tax_regime text NOT NULL DEFAULT 'INTRA_STATE_CGST_SGST' CHECK (tax_regime IN (
    'INTRA_STATE_CGST_SGST', 'INTER_STATE_IGST', 'EXPORT_ZERO', 'NON_GST'
  )),
  gst_category text NOT NULL DEFAULT 'B2B' CHECK (gst_category IN (
    'B2B', 'B2CL', 'B2CS', 'EXPORT', 'SEZ', 'RCM', 'EXEMPT', 'NON_GST'
  )),
  is_reverse_charge boolean NOT NULL DEFAULT false,
  itc_eligibility text NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (itc_eligibility IN (
    'NOT_APPLICABLE', 'ELIGIBLE', 'INELIGIBLE', 'BLOCKED_SEC_17_5', 'PENDING_REVIEW'
  )),
  gstr2b_status text NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (gstr2b_status IN (
    'NOT_APPLICABLE', 'PENDING', 'MATCHED', 'MISMATCH', 'MISSING_IN_2B'
  )),
  subtotal_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  discount_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  taxable_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  cgst_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  sgst_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  igst_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  cess_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  round_off_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  tds_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  total_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  paid_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  balance_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'REVERSED', 'CANCELLED'
  )),
  original_document_id uuid REFERENCES public.fin_documents(id) ON DELETE SET NULL,
  reversal_document_id uuid REFERENCES public.fin_documents(id) ON DELETE SET NULL,
  source_saas_billing_event_id uuid REFERENCES public.saas_billing_events(id) ON DELETE SET NULL,
  source_sales_order_id uuid REFERENCES public.sales_orders(id) ON DELETE SET NULL,
  eway_bill_no text,
  irn_number text,
  reason text,
  notes text,
  posted_by uuid,
  posted_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_documents_tenant_type_date
  ON public.fin_documents (tenant_id, doc_type, doc_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_documents_tenant_fy_status
  ON public.fin_documents (tenant_id, fy_id, status);

CREATE INDEX IF NOT EXISTS idx_fin_documents_counterparty
  ON public.fin_documents (tenant_id, counterparty_id) WHERE counterparty_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fin_documents_gstin_profile
  ON public.fin_documents (gstin_profile_id);

CREATE INDEX IF NOT EXISTS idx_fin_documents_original
  ON public.fin_documents (original_document_id) WHERE original_document_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_documents_number
  ON public.fin_documents (tenant_id, gstin_profile_id, fy_id, doc_type, upper(btrim(doc_number)))
  WHERE status <> 'CANCELLED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_documents_vendor_invoice
  ON public.fin_documents (tenant_id, counterparty_id, fy_id, upper(btrim(vendor_invoice_number)))
  WHERE doc_type IN ('PURCHASE_BILL', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE')
    AND counterparty_id IS NOT NULL
    AND vendor_invoice_number IS NOT NULL
    AND length(btrim(vendor_invoice_number)) > 0
    AND status <> 'CANCELLED';

-- Immutability Guard for Posted Financial Documents
CREATE OR REPLACE FUNCTION public.fin_guard_posted_document()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Posted or finalized financial documents cannot be deleted. Use Reversal or Credit/Debit Note instead.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IN ('POSTED', 'PARTIALLY_PAID', 'PAID', 'REVERSED') THEN
    IF NEW.doc_number IS DISTINCT FROM OLD.doc_number
       OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
       OR NEW.doc_date IS DISTINCT FROM OLD.doc_date
       OR NEW.counterparty_id IS DISTINCT FROM OLD.counterparty_id
       OR NEW.taxable_amount IS DISTINCT FROM OLD.taxable_amount
       OR NEW.cgst_amount IS DISTINCT FROM OLD.cgst_amount
       OR NEW.sgst_amount IS DISTINCT FROM OLD.sgst_amount
       OR NEW.igst_amount IS DISTINCT FROM OLD.igst_amount
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
    THEN
      RAISE EXCEPTION 'Posted financial documents are immutable. Create a Credit Note, Debit Note, or Reversal instead.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fin_guard_posted_document ON public.fin_documents;
CREATE TRIGGER trg_fin_guard_posted_document
  BEFORE UPDATE OR DELETE ON public.fin_documents
  FOR EACH ROW EXECUTE FUNCTION public.fin_guard_posted_document();

-- ----------------------------------------------------------------------------
-- 7. DOCUMENT LINE ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_document_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.fin_documents(id) ON DELETE CASCADE,
  line_no integer NOT NULL DEFAULT 1,
  item_name text NOT NULL,
  description text,
  tax_code_id uuid REFERENCES public.fin_tax_codes(id) ON DELETE SET NULL,
  hsn_sac_code text,
  quantity numeric(14,4) NOT NULL DEFAULT 1,
  uom text DEFAULT 'NOS',
  unit_price numeric(15,2) NOT NULL DEFAULT 0.00,
  discount_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  taxable_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  gst_rate numeric(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  sgst_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  igst_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  cess_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  line_total numeric(15,2) NOT NULL DEFAULT 0.00,
  itc_eligible boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_document_lines_doc
  ON public.fin_document_lines (document_id, line_no);

CREATE INDEX IF NOT EXISTS idx_fin_document_lines_tenant
  ON public.fin_document_lines (tenant_id);

-- ----------------------------------------------------------------------------
-- 8. BANK ACCOUNTS (For Payment Tracking & Bank Reconciliation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  gstin_profile_id uuid REFERENCES public.fin_gstin_profiles(id) ON DELETE SET NULL,
  account_name text NOT NULL,
  bank_name text NOT NULL,
  account_number_masked text,
  ifsc_code text,
  upi_id text,
  opening_balance numeric(15,2) NOT NULL DEFAULT 0.00,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_bank_accounts_tenant
  ON public.fin_bank_accounts (tenant_id, is_active);

-- ----------------------------------------------------------------------------
-- 9. PAYMENTS & ALLOCATIONS (Customer Receipts, Vendor Payouts, Refunds)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  gstin_profile_id uuid REFERENCES public.fin_gstin_profiles(id) ON DELETE SET NULL,
  fy_id uuid NOT NULL REFERENCES public.fin_financial_years(id) ON DELETE RESTRICT,
  counterparty_id uuid REFERENCES public.fin_counterparties(id) ON DELETE SET NULL,
  bank_account_id uuid REFERENCES public.fin_bank_accounts(id) ON DELETE SET NULL,
  direction text NOT NULL CHECK (direction IN ('RECEIPT', 'PAYMENT', 'REFUND_OUT', 'REFUND_IN')),
  payment_number text NOT NULL,
  payment_date date NOT NULL DEFAULT (timezone('Asia/Kolkata', now()))::date,
  payment_mode text NOT NULL DEFAULT 'BANK_TRANSFER' CHECK (payment_mode IN (
    'BANK_TRANSFER', 'UPI', 'NEFT_RTGS', 'IMPS', 'CHEQUE', 'CASH', 'CARD', 'GATEWAY'
  )),
  reference_utr text,
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  tds_deducted numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (tds_deducted >= 0),
  allocated_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  unallocated_amount numeric(15,2) NOT NULL DEFAULT 0.00,
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_payments_tenant_date
  ON public.fin_payments (tenant_id, payment_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_payments_counterparty
  ON public.fin_payments (tenant_id, counterparty_id) WHERE counterparty_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fin_payments_bank
  ON public.fin_payments (bank_account_id) WHERE bank_account_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_payments_number
  ON public.fin_payments (tenant_id, fy_id, upper(btrim(payment_number)));

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_payments_utr
  ON public.fin_payments (tenant_id, direction, upper(btrim(reference_utr)))
  WHERE reference_utr IS NOT NULL AND length(btrim(reference_utr)) > 0 AND status <> 'REVERSED';

CREATE TABLE IF NOT EXISTS public.fin_payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.fin_payments(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.fin_documents(id) ON DELETE RESTRICT,
  allocated_amount numeric(15,2) NOT NULL CHECK (allocated_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_payment_allocations_payment
  ON public.fin_payment_allocations (payment_id);

CREATE INDEX IF NOT EXISTS idx_fin_payment_allocations_document
  ON public.fin_payment_allocations (document_id);

-- Guard posted payments from hard delete
CREATE OR REPLACE FUNCTION public.fin_guard_posted_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Posted payments cannot be deleted. Mark as REVERSED instead.';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_fin_guard_posted_payment ON public.fin_payments;
CREATE TRIGGER trg_fin_guard_posted_payment
  BEFORE DELETE ON public.fin_payments
  FOR EACH ROW EXECUTE FUNCTION public.fin_guard_posted_payment();

-- ----------------------------------------------------------------------------
-- 10. BANK RECONCILIATION STATEMENT LINES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  bank_account_id uuid NOT NULL REFERENCES public.fin_bank_accounts(id) ON DELETE CASCADE,
  import_batch_id text,
  txn_date date NOT NULL,
  description text NOT NULL,
  reference_no text,
  debit numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (debit >= 0),
  credit numeric(15,2) NOT NULL DEFAULT 0.00 CHECK (credit >= 0),
  running_balance numeric(15,2),
  reconcile_status text NOT NULL DEFAULT 'UNMATCHED'
    CHECK (reconcile_status IN ('UNMATCHED', 'MATCHED', 'EXCLUDED')),
  matched_payment_id uuid REFERENCES public.fin_payments(id) ON DELETE SET NULL,
  matched_document_id uuid REFERENCES public.fin_documents(id) ON DELETE SET NULL,
  reconcile_notes text,
  reconciled_by uuid,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

CREATE INDEX IF NOT EXISTS idx_fin_bank_stmt_tenant_bank_date
  ON public.fin_bank_statement_lines (tenant_id, bank_account_id, txn_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_bank_stmt_status
  ON public.fin_bank_statement_lines (tenant_id, reconcile_status);

CREATE INDEX IF NOT EXISTS idx_fin_bank_stmt_matched_payment
  ON public.fin_bank_statement_lines (matched_payment_id) WHERE matched_payment_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 11. DOCUMENT MANAGEMENT VAULT (Private Storage Attachments)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN (
    'DOCUMENT', 'PAYMENT', 'BANK_STATEMENT', 'GST_CHALLAN', 'GENERAL'
  )),
  entity_id uuid,
  category text NOT NULL DEFAULT 'OTHER' CHECK (category IN (
    'SALES_INVOICE', 'PURCHASE_BILL', 'EXPENSE_RECEIPT', 'CREDIT_DEBIT_NOTE',
    'EWAY_BILL', 'PAYMENT_PROOF', 'BANK_STATEMENT', 'GST_RETURN', 'GST_CHALLAN', 'OTHER'
  )),
  title text NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'finance_documents',
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  file_size_bytes bigint DEFAULT 0,
  notes text,
  uploaded_by uuid,
  uploaded_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_attachments_tenant_entity
  ON public.fin_attachments (tenant_id, entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_fin_attachments_tenant_created
  ON public.fin_attachments (tenant_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 12. IMMUTABLE FINANCE AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fin_audit_logs (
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

CREATE INDEX IF NOT EXISTS idx_fin_audit_logs_tenant_created
  ON public.fin_audit_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fin_audit_logs_entity
  ON public.fin_audit_logs (tenant_id, entity_type, entity_id);

-- ----------------------------------------------------------------------------
-- 13. STRICT TIER 1 RLS HARDENING (service_role ONLY — ZERO anon/authenticated)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  fin_tables text[] := ARRAY[
    'fin_gstin_profiles',
    'fin_financial_years',
    'fin_tax_codes',
    'fin_counterparties',
    'fin_invoice_sequences',
    'fin_documents',
    'fin_document_lines',
    'fin_bank_accounts',
    'fin_payments',
    'fin_payment_allocations',
    'fin_bank_statement_lines',
    'fin_attachments',
    'fin_audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY fin_tables LOOP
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
-- 14. PRIVATE SUPABASE STORAGE BUCKET FOR FINANCE DOCUMENTS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'finance_documents',
  'finance_documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel']
)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 15. ADD OPTIONAL SAAS CATALOG ENTRY (Only if saas_process_catalog table exists)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.saas_process_catalog') IS NOT NULL THEN
    INSERT INTO public.saas_process_catalog (process_code, display_name, category, monthly_rate_per_user, description, is_active, sort_order)
    VALUES (
      'FINANCE_GST',
      'Billing & GST Book',
      'OPERATIONS',
      199.00,
      'GST Sales & Purchase Registers, Expense Tracker, Tax Invoices, Credit/Debit Notes, Payments, Bank Reconciliation, Documents & CA Monthly Export',
      true,
      17
    )
    ON CONFLICT (process_code) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        description = EXCLUDED.description,
        sort_order = EXCLUDED.sort_order;
  END IF;
END $$;

COMMIT;
