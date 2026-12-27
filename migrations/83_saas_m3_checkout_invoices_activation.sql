-- ============================================================================
-- MIGRATION 83: M3 — Checkout Engine, Cashfree Hardening, Immutable GST Docs,
-- Atomic Subscription Activation (M2 Contract), Credits & Scheduled Changes
-- Requires: migrations 26, 54, 76_cashfree_payment_gateway, 81, 82.
-- Additive only. Zero backfill, zero mutation of existing tenant data/invoices.
-- Review and apply separately in Supabase SQL Editor.
-- ============================================================================
BEGIN;

-- 1. Master Admin Editable Tax & Seller Configuration (Single Active Row)
CREATE TABLE IF NOT EXISTS public.saas_tax_config (
  id text PRIMARY KEY DEFAULT 'DEFAULT' CHECK (id = 'DEFAULT'),
  gst_enabled boolean NOT NULL DEFAULT true,
  default_gst_rate numeric(5,2) NOT NULL DEFAULT 18.00 CHECK (default_gst_rate >= 0 AND default_gst_rate <= 28),
  default_hsn_sac text NOT NULL DEFAULT '998314',
  setup_hsn_sac text NOT NULL DEFAULT '998313',
  usage_hsn_sac text NOT NULL DEFAULT '998429',
  seller_legal_name text NOT NULL DEFAULT 'SUPUJA CREATIONS',
  seller_trade_name text NOT NULL DEFAULT 'SPC Workspace',
  seller_gstin text NOT NULL DEFAULT '',
  seller_pan text NOT NULL DEFAULT '',
  seller_state_code text NOT NULL DEFAULT '',
  seller_state_name text NOT NULL DEFAULT '',
  seller_address text NOT NULL DEFAULT '',
  seller_pincode text NOT NULL DEFAULT '',
  seller_email text NOT NULL DEFAULT '',
  seller_phone text NOT NULL DEFAULT '',
  bank_account_name text NOT NULL DEFAULT '',
  bank_name text NOT NULL DEFAULT '',
  bank_account_number text NOT NULL DEFAULT '',
  bank_ifsc text NOT NULL DEFAULT '',
  upi_vpa text NOT NULL DEFAULT '',
  round_off_enabled boolean NOT NULL DEFAULT true,
  terms_and_conditions text NOT NULL DEFAULT 'Software licence subscription. Metered calling, messaging and AI usage are billed separately.',
  credit_policy text NOT NULL DEFAULT 'EXPIRE_NEXT_FY' CHECK (credit_policy IN ('NEVER_EXPIRE', 'EXPIRE_NEXT_FY', 'EXPIRE_12_MONTHS', 'MANUAL_ONLY')),
  invoice_prefix text NOT NULL DEFAULT 'SPC',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.saas_tax_config (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

-- 2. Per-Financial-Year Atomic Document Counters
CREATE TABLE IF NOT EXISTS public.saas_invoice_fy_counters (
  fy_code text NOT NULL,
  doc_type text NOT NULL CHECK (doc_type IN ('QUOTATION','PROFORMA','TAX_INVOICE','PAYMENT_RECEIPT','CREDIT_NOTE','REFUND_RECORD','CANCELLATION_RECORD')),
  last_number bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fy_code, doc_type)
);

-- 3. Server-Side Checkout Sessions / Quotations (Integer Paise)
CREATE TABLE IF NOT EXISTS public.saas_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  created_by uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  catalog_revision bigint NOT NULL REFERENCES public.saas_plan_versions(revision),
  purchase_kind text NOT NULL CHECK (purchase_kind IN (
    'NEW_SUBSCRIPTION','RENEWAL','PLAN_UPGRADE','SCHEDULED_DOWNGRADE',
    'ADD_USERS','ADD_MODULES','ADD_BRANCH_PACK','CUSTOM_PLAN','HYBRID_PLAN',
    'CYCLE_CONVERSION','MULTI_ADDON','SETUP_ONLY','REACTIVATION','WALLET_TOPUP'
  )),
  status text NOT NULL DEFAULT 'QUOTED' CHECK (status IN (
    'QUOTED','PAYMENT_PENDING','PAID_PENDING_ACTIVATION','ACTIVATED',
    'EXPIRED','CANCELLED','SUPERSEDED','NEEDS_MANUAL_REVIEW'
  )),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  selection_json jsonb NOT NULL,
  breakdown_json jsonb NOT NULL,
  workspace_payload_json jsonb,
  term_start_ist timestamptz,
  term_end_ist timestamptz,
  subtotal_paise bigint NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise bigint NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  setup_paise bigint NOT NULL DEFAULT 0 CHECK (setup_paise >= 0),
  usage_paise bigint NOT NULL DEFAULT 0 CHECK (usage_paise >= 0),
  credit_paise bigint NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  taxable_paise bigint NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise bigint NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise bigint NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise bigint NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  round_off_paise bigint NOT NULL DEFAULT 0,
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  gst_mode text NOT NULL CHECK (gst_mode IN ('CGST_SGST','IGST','NON_GST','EXEMPT')),
  buyer_type text NOT NULL DEFAULT 'B2C' CHECK (buyer_type IN ('B2B','B2C')),
  place_of_supply_state text NOT NULL DEFAULT '',
  quote_fingerprint text NOT NULL,
  quotation_doc_id uuid,
  proforma_doc_id uuid,
  paid_invoice_doc_id uuid,
  receipt_doc_id uuid,
  paid_reference text,
  paid_method text,
  activation_error text,
  expires_at timestamptz NOT NULL,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_saas_checkouts_tenant_created
  ON public.saas_checkouts (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saas_checkouts_status_expires
  ON public.saas_checkouts (status, expires_at);

-- 4. Immutable Billing Documents Ledger (FY-Numbered, Append-Only for Issued Docs)
CREATE TABLE IF NOT EXISTS public.saas_billing_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  reference_doc_id uuid REFERENCES public.saas_billing_documents(id),
  doc_type text NOT NULL CHECK (doc_type IN ('QUOTATION','PROFORMA','TAX_INVOICE','PAYMENT_RECEIPT','CREDIT_NOTE','REFUND_RECORD','CANCELLATION_RECORD')),
  fy_code text NOT NULL,
  doc_number text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('DRAFT','ISSUED','PAID','CANCELLED','SUPERSEDED','ADJUSTED')),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  buyer_type text NOT NULL DEFAULT 'B2C' CHECK (buyer_type IN ('B2B','B2C')),
  gst_mode text NOT NULL CHECK (gst_mode IN ('CGST_SGST','IGST','NON_GST','EXEMPT')),
  gst_rate numeric(5,2) NOT NULL DEFAULT 0,
  place_of_supply_state text NOT NULL DEFAULT '',
  hsn_sac text NOT NULL DEFAULT '998314',
  subtotal_paise bigint NOT NULL DEFAULT 0,
  discount_paise bigint NOT NULL DEFAULT 0,
  setup_paise bigint NOT NULL DEFAULT 0,
  usage_paise bigint NOT NULL DEFAULT 0,
  credit_paise bigint NOT NULL DEFAULT 0,
  taxable_paise bigint NOT NULL DEFAULT 0,
  cgst_paise bigint NOT NULL DEFAULT 0,
  sgst_paise bigint NOT NULL DEFAULT 0,
  igst_paise bigint NOT NULL DEFAULT 0,
  round_off_paise bigint NOT NULL DEFAULT 0,
  total_paise bigint NOT NULL DEFAULT 0,
  payment_mode text,
  payment_reference text,
  period_start timestamptz,
  period_end timestamptz,
  seller_snapshot jsonb NOT NULL,
  buyer_snapshot jsonb NOT NULL,
  line_items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  issued_by uuid,
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_docs_tenant_issued
  ON public.saas_billing_documents (tenant_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_saas_docs_type_fy
  ON public.saas_billing_documents (doc_type, fy_code, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_saas_docs_checkout
  ON public.saas_billing_documents (checkout_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_paid_doc_payment_ref
  ON public.saas_billing_documents (doc_type,lower(btrim(payment_reference)))
  WHERE doc_type IN ('TAX_INVOICE','PAYMENT_RECEIPT') AND length(btrim(coalesce(payment_reference,''))) > 0;

-- Enforce historical immutability on issued tax invoices, credit notes & receipts
CREATE OR REPLACE FUNCTION public.saas_block_immutable_doc_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Billing documents cannot be deleted. Issue a Credit Note or Cancellation Record instead.';
  END IF;
  IF OLD.doc_type IN ('TAX_INVOICE','CREDIT_NOTE','PAYMENT_RECEIPT','REFUND_RECORD','CANCELLATION_RECORD') THEN
    RAISE EXCEPTION 'Issued % documents are historically immutable. Use adjustment documents for corrections.', OLD.doc_type;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_saas_billing_documents_immutable ON public.saas_billing_documents;
CREATE TRIGGER trg_saas_billing_documents_immutable
  BEFORE UPDATE OR DELETE ON public.saas_billing_documents
  FOR EACH ROW EXECUTE FUNCTION public.saas_block_immutable_doc_mutation();

-- 5. Auditable Tenant Credit Ledger (Integer Paise)
CREATE TABLE IF NOT EXISTS public.saas_credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  source_ref text NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('PRORATION_CREDIT','REFUND_CREDIT','MANUAL_ADJUSTMENT','CHECKOUT_APPLIED','EXPIRY_WRITEOFF','REVERSAL')),
  amount_paise bigint NOT NULL CHECK (amount_paise <> 0),
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  document_id uuid REFERENCES public.saas_billing_documents(id),
  expires_at timestamptz,
  reason text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_ref)
);

CREATE INDEX IF NOT EXISTS idx_saas_credit_tenant_created
  ON public.saas_credit_ledger (tenant_id, created_at DESC);

-- 6. Scheduled Downgrades / Cycle Changes / Cancellations
CREATE TABLE IF NOT EXISTS public.saas_scheduled_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  workspace_item_id uuid,
  change_kind text NOT NULL CHECK (change_kind IN ('DOWNGRADE','CYCLE_CHANGE','CANCELLATION','SEAT_REDUCTION','BRANCH_REDUCTION')),
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','APPLIED','CANCELLED','BLOCKED_CAPACITY','FAILED')),
  selection_json jsonb NOT NULL,
  effective_at timestamptz NOT NULL,
  resolution_note text,
  requested_by uuid NOT NULL,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_sched_tenant_status
  ON public.saas_scheduled_changes (tenant_id, status, effective_at);

-- 7. Expand Existing payment_gateway_orders Additively for M3 Checkouts, Refunds & Settlements
ALTER TABLE public.payment_gateway_orders
  ADD COLUMN IF NOT EXISTS checkout_id uuid REFERENCES public.saas_checkouts(id),
  ADD COLUMN IF NOT EXISTS amount_paise bigint,
  ADD COLUMN IF NOT EXISTS refunded_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS settlement_utr text,
  ADD COLUMN IF NOT EXISTS gateway_fee_paise bigint,
  ADD COLUMN IF NOT EXISTS gateway_tax_paise bigint,
  ADD COLUMN IF NOT EXISTS settled_by_gateway_at timestamptz,
  ADD COLUMN IF NOT EXISTS currency_verified boolean NOT NULL DEFAULT false;

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.payment_gateway_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE public.payment_gateway_orders DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.payment_gateway_orders
  ADD CONSTRAINT payment_gateway_orders_purpose_check CHECK (purpose IN (
    'RENEWAL_PROFORMA','ADDON_PROFORMA','MODULE_PROFORMA',
    'NEW_SUBSCRIPTION','RENEWAL','PLAN_UPGRADE','ADD_USERS','ADD_MODULES',
    'ADD_BRANCH_PACK','CUSTOM_PLAN','HYBRID_PLAN','CYCLE_CONVERSION',
    'MULTI_ADDON','SETUP_ONLY','REACTIVATION','WALLET_TOPUP'
  ));

CREATE INDEX IF NOT EXISTS idx_pg_orders_checkout
  ON public.payment_gateway_orders (checkout_id);

-- 8. Payment Attempts History, Append-Only Webhook Ledger, Refunds & Settlements
CREATE TABLE IF NOT EXISTS public.saas_payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  gateway_order_id uuid REFERENCES public.payment_gateway_orders(id),
  merchant_order_id text NOT NULL,
  cf_payment_id text,
  status text NOT NULL CHECK (status IN ('INITIATED','PENDING','SUCCESS','FAILED','USER_DROPPED','CANCELLED','EXPIRED')),
  payment_group text,
  bank_reference text,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  currency text NOT NULL DEFAULT 'INR',
  gateway_message text,
  raw_payload jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_attempts_order
  ON public.saas_payment_attempts (merchant_order_id, occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_attempts_cf_payment
  ON public.saas_payment_attempts (merchant_order_id, cf_payment_id, status);

CREATE TABLE IF NOT EXISTS public.saas_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'CASHFREE',
  event_key text NOT NULL UNIQUE,
  event_type text NOT NULL,
  merchant_order_id text,
  webhook_timestamp text,
  signature_valid boolean NOT NULL DEFAULT false,
  processing_status text NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN ('RECEIVED','PROCESSED','IGNORED','OUT_OF_ORDER','FAILED')),
  processing_note text,
  raw_payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_saas_webhooks_order
  ON public.saas_webhook_events (merchant_order_id, received_at DESC);

CREATE TABLE IF NOT EXISTS public.saas_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  gateway_order_id uuid REFERENCES public.payment_gateway_orders(id),
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  invoice_doc_id uuid REFERENCES public.saas_billing_documents(id),
  credit_note_doc_id uuid REFERENCES public.saas_billing_documents(id),
  refund_doc_id uuid REFERENCES public.saas_billing_documents(id),
  refund_id text NOT NULL UNIQUE,
  cf_refund_id text,
  refund_amount_paise bigint NOT NULL CHECK (refund_amount_paise > 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','PENDING','SUCCESS','FAILED','CANCELLED','REVERSED')),
  refund_mode text NOT NULL DEFAULT 'GATEWAY' CHECK (refund_mode IN ('GATEWAY','CREDIT_WALLET','BANK_TRANSFER')),
  reason text NOT NULL,
  requested_by uuid NOT NULL,
  processed_by uuid,
  gateway_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_refunds_tenant_created
  ON public.saas_refunds (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.saas_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'CASHFREE',
  cf_settlement_id text NOT NULL UNIQUE,
  settlement_utr text,
  settlement_date timestamptz,
  gross_amount_paise bigint NOT NULL DEFAULT 0,
  service_charge_paise bigint NOT NULL DEFAULT 0,
  service_tax_paise bigint NOT NULL DEFAULT 0,
  adjustment_paise bigint NOT NULL DEFAULT 0,
  net_settled_paise bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SETTLED','RECONCILED','DISCREPANCY')),
  reconciliation_note text,
  raw_payload jsonb,
  reconciled_by uuid,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Strict Tenant & RLS Lockdown (Writes Go Strictly Through SECURITY DEFINER RPCs)
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'saas_tax_config','saas_invoice_fy_counters','saas_checkouts',
    'saas_billing_documents','saas_credit_ledger','saas_scheduled_changes',
    'saas_payment_attempts','saas_webhook_events','saas_refunds','saas_settlements'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', tbl);
  END LOOP;
END $$;

GRANT SELECT ON public.saas_tax_config, public.saas_checkouts, public.saas_billing_documents,
  public.saas_credit_ledger, public.saas_scheduled_changes, public.saas_payment_attempts,
  public.saas_webhook_events, public.saas_refunds, public.saas_settlements TO service_role;
GRANT INSERT, UPDATE ON public.saas_webhook_events, public.saas_payment_attempts TO service_role;
GRANT UPDATE(status, updated_at) ON public.saas_checkouts TO service_role;
GRANT INSERT ON public.saas_scheduled_changes TO service_role;
GRANT UPDATE ON public.saas_tax_config TO service_role;
-- Also allow read-only reporting on M1/M2 tables for Master Admin & Tenant Billing dashboards
GRANT SELECT ON public.saas_plans, public.saas_feature_catalog, public.saas_plan_features,
  public.saas_branch_packs, public.saas_subscription_items, public.saas_license_assignments,
  public.saas_subscription_changes, public.saas_usage_ledger, public.saas_subscription_audit TO service_role;

-- 10. Helper: IST Financial Year Code (Apr 1 – Mar 31)
CREATE OR REPLACE FUNCTION public.saas_ist_fy_code(p_ts timestamptz DEFAULT now())
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public AS $$
  SELECT CASE
    WHEN extract(month FROM (p_ts AT TIME ZONE 'Asia/Kolkata'))::int >= 4 THEN
      to_char(p_ts AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' ||
      lpad(((extract(year FROM (p_ts AT TIME ZONE 'Asia/Kolkata'))::int + 1) % 100)::text, 2, '0')
    ELSE
      (extract(year FROM (p_ts AT TIME ZONE 'Asia/Kolkata'))::int - 1)::text || '-' ||
      lpad((extract(year FROM (p_ts AT TIME ZONE 'Asia/Kolkata'))::int % 100)::text, 2, '0')
  END
$$;

-- 11. Helper: Next Unique Document Number Per Financial Year
CREATE OR REPLACE FUNCTION public.saas_next_doc_number(p_doc_type text, p_ts timestamptz DEFAULT now())
RETURNS TABLE(fy_code text, doc_number text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_fy text := public.saas_ist_fy_code(p_ts);
  v_prefix text;
  v_type_code text;
  v_seq bigint;
BEGIN
  SELECT coalesce(nullif(btrim(invoice_prefix), ''), 'SPC') INTO v_prefix FROM public.saas_tax_config WHERE id = 'DEFAULT';
  v_prefix := coalesce(v_prefix, 'SPC');
  v_type_code := CASE p_doc_type
    WHEN 'QUOTATION' THEN 'QT'
    WHEN 'PROFORMA' THEN 'PI'
    WHEN 'TAX_INVOICE' THEN 'TI'
    WHEN 'PAYMENT_RECEIPT' THEN 'RCP'
    WHEN 'CREDIT_NOTE' THEN 'CN'
    WHEN 'REFUND_RECORD' THEN 'REF'
    WHEN 'CANCELLATION_RECORD' THEN 'CXL'
    ELSE 'DOC'
  END;
  INSERT INTO public.saas_invoice_fy_counters (fy_code, doc_type, last_number, updated_at)
    VALUES (v_fy, p_doc_type, 1, now())
    ON CONFLICT ON CONSTRAINT saas_invoice_fy_counters_pkey
    DO UPDATE SET last_number = public.saas_invoice_fy_counters.last_number + 1, updated_at = now()
    RETURNING last_number INTO v_seq;
  RETURN QUERY SELECT v_fy, v_prefix || '/' || v_fy || '/' || v_type_code || '/' || lpad(v_seq::text, 6, '0');
END $$;

-- 12. Helper: Available Non-Expired Credit Balance (Integer Paise)
CREATE OR REPLACE FUNCTION public.saas_available_credit_paise(p_tenant_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT greatest(0::bigint, coalesce(sum(amount_paise), 0::bigint))
  FROM public.saas_credit_ledger
  WHERE tenant_id = p_tenant_id
    AND (expires_at IS NULL OR expires_at > now() OR amount_paise < 0)
$$;

-- 13. Update M2 saas_workspace_capacity(t) Compatibly to Respect Lifecycle Suspension/Cancellation
CREATE OR REPLACE FUNCTION public.saas_workspace_capacity(t uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'id', i.id,
    'users', i.quantity,
    'start', coalesce((i.terms->>'cycleStart')::timestamptz,i.valid_from), 'termPaise',i.terms->'termPaise',
    'end', i.valid_until,
    'planId', i.terms->'planId',
    'months', i.terms->'months',
    'term', i.terms->'term',
    'quantities', i.terms->'quantities',
    'branchLimit', COALESCE(
      (SELECT c.change_set->'limit' FROM public.saas_subscription_changes c
       WHERE c.tenant_id = t AND c.change_set->>'kind' = 'override' AND c.change_set->>'item' = i.id::text
       ORDER BY c.created_at DESC LIMIT 1),
      i.terms->'branchLimit'
    )
  )
  FROM public.saas_subscription_items i
  WHERE i.tenant_id = t
    AND i.item_code = 'WORKSPACE'
    AND i.terms @> '{"paid":true,"onboarded":true}'
    AND i.terms ? 'branchLimit'
    AND coalesce(i.terms->>'lifecycleStatus', 'ACTIVE') NOT IN ('SUSPENDED','CANCELLED')
    AND i.valid_from <= now()
    AND i.valid_until > now()
  ORDER BY i.valid_from DESC, i.id DESC
  LIMIT 1
$$;

-- 14. RPC: Create Server-Validated Checkout + Quotation & Proforma Documents
CREATE OR REPLACE FUNCTION public.saas_create_checkout(
  p_tenant_id uuid,
  p_actor_id uuid,
  p_idempotency_key uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_existing public.saas_checkouts%ROWTYPE;
  v_checkout public.saas_checkouts%ROWTYPE;
  v_tax public.saas_tax_config%ROWTYPE;
  v_tenant public.tenants%ROWTYPE;
  v_avail_credit bigint;
  v_req_credit bigint;
  v_qt_fy text;
  v_qt_no text;
  v_pi_fy text;
  v_pi_no text;
  v_qt_id uuid;
  v_pi_id uuid;
  v_buyer jsonb;
  v_seller jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text, 83));
  SELECT * INTO STRICT v_tenant FROM public.tenants WHERE id = p_tenant_id;
  SELECT * INTO v_existing FROM public.saas_checkouts
    WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.quote_fingerprint IS DISTINCT FROM (p_payload->>'quote_fingerprint') THEN
      RAISE EXCEPTION 'Checkout request ID already used with different details. Generate a fresh quote.';
    END IF;
    RETURN jsonb_build_object('checkout', to_jsonb(v_existing), 'reused', true);
  END IF;

  SELECT * INTO STRICT v_tax FROM public.saas_tax_config WHERE id = 'DEFAULT';
  v_req_credit := coalesce((p_payload->'breakdown_json'->>'balanceDebitPaise')::bigint, 0);
  IF v_req_credit > 0 THEN
    v_avail_credit := public.saas_available_credit_paise(p_tenant_id);
    IF v_req_credit > v_avail_credit THEN
      RAISE EXCEPTION 'Requested credit exceeds available balance (% paise). Refresh checkout.', v_avail_credit;
    END IF;
  END IF;

  IF p_payload->>'purchase_kind'<>'WALLET_TOPUP' AND EXISTS(
    SELECT 1 FROM public.saas_scheduled_changes WHERE tenant_id=p_tenant_id
    AND status IN ('SCHEDULED','BLOCKED_CAPACITY') AND selection_json ? 'paidCheckout'
  ) THEN RAISE EXCEPTION 'Paid renewal already scheduled'; END IF;

  -- Supersede older QUOTED checkouts for same tenant & purchase kind
  UPDATE public.saas_checkouts
    SET status = 'SUPERSEDED', updated_at = now()
    WHERE tenant_id = p_tenant_id AND status = 'QUOTED'
      AND purchase_kind = (p_payload->>'purchase_kind');

  INSERT INTO public.saas_checkouts (
    tenant_id, created_by, idempotency_key, catalog_revision, purchase_kind,
    status, currency, selection_json, breakdown_json, workspace_payload_json,
    term_start_ist, term_end_ist,
    subtotal_paise, discount_paise, setup_paise, usage_paise, credit_paise,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise,
    gst_mode, buyer_type, place_of_supply_state, quote_fingerprint, expires_at
  ) VALUES (
    p_tenant_id, p_actor_id, p_idempotency_key, (p_payload->>'catalog_revision')::bigint,
    p_payload->>'purchase_kind', 'QUOTED', 'INR',
    p_payload->'selection_json', p_payload->'breakdown_json', p_payload->'workspace_payload_json',
    nullif(p_payload->>'term_start_ist','')::timestamptz, nullif(p_payload->>'term_end_ist','')::timestamptz,
    (p_payload->>'subtotal_paise')::bigint, (p_payload->>'discount_paise')::bigint,
    (p_payload->>'setup_paise')::bigint, (p_payload->>'usage_paise')::bigint, (p_payload->>'credit_paise')::bigint,
    (p_payload->>'taxable_paise')::bigint, (p_payload->>'cgst_paise')::bigint,
    (p_payload->>'sgst_paise')::bigint, (p_payload->>'igst_paise')::bigint,
    (p_payload->>'round_off_paise')::bigint, (p_payload->>'total_paise')::bigint,
    p_payload->>'gst_mode', coalesce(p_payload->>'buyer_type','B2C'),
    coalesce(p_payload->>'place_of_supply_state',''), p_payload->>'quote_fingerprint',
    (p_payload->>'expires_at')::timestamptz
  ) RETURNING * INTO v_checkout;

  v_seller := jsonb_build_object(
    'legal_name', v_tax.seller_legal_name, 'trade_name', v_tax.seller_trade_name,
    'gstin', v_tax.seller_gstin, 'pan', v_tax.seller_pan,
    'state_code', v_tax.seller_state_code, 'state_name', v_tax.seller_state_name,
    'address', v_tax.seller_address, 'pincode', v_tax.seller_pincode,
    'email', v_tax.seller_email, 'phone', v_tax.seller_phone,
    'bank_account_name', v_tax.bank_account_name, 'bank_name', v_tax.bank_name,
    'bank_account_number', v_tax.bank_account_number, 'bank_ifsc', v_tax.bank_ifsc,
    'upi_vpa', v_tax.upi_vpa
  );
  v_buyer := coalesce(p_payload->'buyer_snapshot', jsonb_build_object(
    'tenant_id', v_tenant.id, 'tenant_code', v_tenant.tenant_code, 'company_name', v_tenant.name,
    'email', v_tenant.primary_contact_email, 'gstin', coalesce(v_tenant.gstin,'')
  ));

  SELECT fy_code, doc_number INTO v_qt_fy, v_qt_no FROM public.saas_next_doc_number('QUOTATION', now());
  INSERT INTO public.saas_billing_documents (
    tenant_id, checkout_id, doc_type, fy_code, doc_number, status, currency,
    buyer_type, gst_mode, gst_rate, place_of_supply_state, hsn_sac,
    subtotal_paise, discount_paise, setup_paise, usage_paise, credit_paise,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise,
    period_start, period_end, seller_snapshot, buyer_snapshot, line_items_json, notes, issued_by
  ) VALUES (
    p_tenant_id, v_checkout.id, 'QUOTATION', v_qt_fy, v_qt_no, 'ISSUED', 'INR',
    v_checkout.buyer_type, v_checkout.gst_mode, coalesce((p_payload->>'gst_rate')::numeric, 0),
    v_checkout.place_of_supply_state, coalesce(p_payload->>'hsn_sac', v_tax.default_hsn_sac),
    v_checkout.subtotal_paise, v_checkout.discount_paise, v_checkout.setup_paise,
    v_checkout.usage_paise, v_checkout.credit_paise, v_checkout.taxable_paise,
    v_checkout.cgst_paise, v_checkout.sgst_paise, v_checkout.igst_paise,
    v_checkout.round_off_paise, v_checkout.total_paise,
    v_checkout.term_start_ist, v_checkout.term_end_ist,
    v_seller, v_buyer, coalesce(p_payload->'line_items_json', '[]'::jsonb),
    p_payload->>'notes', p_actor_id
  ) RETURNING id INTO v_qt_id;

  SELECT fy_code, doc_number INTO v_pi_fy, v_pi_no FROM public.saas_next_doc_number('PROFORMA', now());
  INSERT INTO public.saas_billing_documents (
    tenant_id, checkout_id, reference_doc_id, doc_type, fy_code, doc_number, status, currency,
    buyer_type, gst_mode, gst_rate, place_of_supply_state, hsn_sac,
    subtotal_paise, discount_paise, setup_paise, usage_paise, credit_paise,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise,
    period_start, period_end, seller_snapshot, buyer_snapshot, line_items_json, notes, issued_by
  ) VALUES (
    p_tenant_id, v_checkout.id, v_qt_id, 'PROFORMA', v_pi_fy, v_pi_no, 'ISSUED', 'INR',
    v_checkout.buyer_type, v_checkout.gst_mode, coalesce((p_payload->>'gst_rate')::numeric, 0),
    v_checkout.place_of_supply_state, coalesce(p_payload->>'hsn_sac', v_tax.default_hsn_sac),
    v_checkout.subtotal_paise, v_checkout.discount_paise, v_checkout.setup_paise,
    v_checkout.usage_paise, v_checkout.credit_paise, v_checkout.taxable_paise,
    v_checkout.cgst_paise, v_checkout.sgst_paise, v_checkout.igst_paise,
    v_checkout.round_off_paise, v_checkout.total_paise,
    v_checkout.term_start_ist, v_checkout.term_end_ist,
    v_seller, v_buyer, coalesce(p_payload->'line_items_json', '[]'::jsonb),
    p_payload->>'notes', p_actor_id
  ) RETURNING id INTO v_pi_id;

  UPDATE public.saas_checkouts
    SET quotation_doc_id = v_qt_id, proforma_doc_id = v_pi_id, updated_at = now()
    WHERE id = v_checkout.id
    RETURNING * INTO v_checkout;

  RETURN jsonb_build_object(
    'checkout', to_jsonb(v_checkout),
    'quotation_number', v_qt_no,
    'proforma_number', v_pi_no,
    'reused', false
  );
END $$;

-- Project only a paid term. Future renewals must not alter today's access.
CREATE OR REPLACE FUNCTION public.saas_project_paid_term(v_checkout public.saas_checkouts, v_ti_no text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_ws jsonb := v_checkout.workspace_payload_json;
  v_start timestamptz := v_checkout.term_start_ist;
  v_end timestamptz := v_checkout.term_end_ist;
  v_ws_item_id uuid;
  v_pool_id uuid;
  v_pool jsonb;
  v_ent jsonb;
  v_sub_id uuid;
  v_cycle_label text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(v_checkout.tenant_id::text,82));
  IF v_start>now() OR v_end<=now() THEN RAISE EXCEPTION 'Term is not current'; END IF;
  IF EXISTS(SELECT 1 FROM public.saas_subscription_items WHERE tenant_id=v_checkout.tenant_id
      AND item_code='WORKSPACE' AND valid_from>v_start AND terms @> '{"paid":true}') THEN
    RAISE EXCEPTION 'A newer paid term exists';
  END IF;
  IF (SELECT count(*) FROM public.user_roles WHERE tenant_id=v_checkout.tenant_id AND is_approved IS TRUE
      AND lower(trim(role))<>'customer' AND lower(trim(coalesce(emp_status,''))) NOT IN ('inactive','terminated','resigned','hold')) > (v_ws->>'users')::int
    OR (SELECT count(*) FROM public.tenant_branches b WHERE b.is_active IS TRUE AND
      (b.tenant_id=v_checkout.tenant_id OR (b.tenant_id IS NULL AND b.tenant_code=(SELECT tenant_code FROM public.tenants WHERE id=v_checkout.tenant_id)))) > (v_ws->>'branchLimit')::int THEN
    RAISE EXCEPTION 'Workspace capacity changed. Resolve active users or branches first.';
  END IF;
  IF EXISTS (
    SELECT i.item_code FROM public.saas_license_assignments a JOIN public.saas_subscription_items i ON i.id=a.item_id
    WHERE i.tenant_id=v_checkout.tenant_id AND i.valid_until>=v_start AND a.released_at IS NULL
    GROUP BY i.item_code HAVING count(DISTINCT a.user_id)>coalesce((
      SELECT (p->>'quantity')::int FROM jsonb_array_elements(v_ws->'pools') p WHERE p->>'code'=i.item_code),0)
  ) THEN RAISE EXCEPTION 'Release excess module assignments before reducing capacity.'; END IF;
    -- Expire prior active WORKSPACE item cleanly at v_start if replacing immediately
    UPDATE public.saas_subscription_items
      SET valid_until = greatest(valid_from + interval '1 microsecond', v_start),
          terms = terms || jsonb_build_object('replacedByCheckout', v_checkout.id)
      WHERE tenant_id = v_checkout.tenant_id
        AND (item_code = 'WORKSPACE' OR terms @> '{"paid":true,"onboarded":true,"perUser":true}')
        AND valid_until > v_start
        AND valid_from <= v_start;

    INSERT INTO public.saas_subscription_items (
      tenant_id, revision, item_code, quantity, terms, valid_from, valid_until
    ) VALUES (
      v_checkout.tenant_id, v_checkout.catalog_revision, 'WORKSPACE',
      (v_ws->>'users')::integer,
      jsonb_build_object(
        'paid', true,
        'onboarded', true,
        'planId', v_ws->'planId', 'cycleStart', v_ws->'cycleStart',
        'months', v_ws->'months',
        'term', v_ws->'term',
        'termPaise', v_ws->'termPaise',
        'quantities', coalesce(v_ws->'quantities', '{}'::jsonb),
        'branchLimit', v_ws->'branchLimit',
        'lifecycleStatus', 'ACTIVE',
        'checkoutId', v_checkout.id,
        'taxInvoiceNumber', v_ti_no
      ),
      v_start, v_end
    ) RETURNING id INTO v_ws_item_id;

    -- Insert per-module / per-user paid licence pools
    FOR v_pool IN SELECT value FROM jsonb_array_elements(coalesce(v_ws->'pools', '[]'::jsonb)) LOOP
      INSERT INTO public.saas_subscription_items (
        tenant_id, revision, item_code, quantity, terms, valid_from, valid_until
      ) VALUES (
        v_checkout.tenant_id, v_checkout.catalog_revision, v_pool->>'code',
        (v_pool->>'quantity')::integer,
        jsonb_build_object(
          'paid', true,
          'onboarded', true,
          'perUser', coalesce((v_pool->>'perUser')::boolean, true),
          'checkoutId', v_checkout.id,
          'workspaceItemId', v_ws_item_id
        ),
        v_start, v_end
      ) RETURNING id INTO v_pool_id;
      INSERT INTO public.saas_license_assignments(tenant_id,item_id,user_id,assigned_at)
        SELECT DISTINCT a.tenant_id, v_pool_id, a.user_id, v_start
        FROM public.saas_license_assignments a JOIN public.saas_subscription_items i ON i.id=a.item_id
        JOIN public.user_roles u ON u.user_id=a.user_id AND u.tenant_id=a.tenant_id
        WHERE a.tenant_id=v_checkout.tenant_id AND a.released_at IS NULL
        AND i.item_code=v_pool->>'code' AND i.id<>v_pool_id
        AND (i.terms->>'replacedByCheckout'=v_checkout.id::text OR i.valid_until=v_start)
        AND u.is_approved IS TRUE AND lower(trim(coalesce(u.emp_status,''))) NOT IN ('inactive','terminated','resigned','hold');
    END LOOP;

    UPDATE public.saas_license_assignments a SET released_at=greatest(a.assigned_at,v_start)
    FROM public.saas_subscription_items i WHERE a.item_id=i.id AND a.tenant_id=v_checkout.tenant_id
      AND a.released_at IS NULL AND i.terms @> '{"paid":true,"perUser":true}'
      AND (i.terms->>'replacedByCheckout'=v_checkout.id::text OR i.valid_until=v_start);

    -- Sync tenant_subscriptions (never mutates employee role permissions!)
    v_cycle_label := CASE coalesce((v_ws->>'months')::int, 1)
      WHEN 12 THEN 'YEARLY' WHEN 6 THEN 'HALF_YEARLY' WHEN 3 THEN 'QUARTERLY' ELSE 'MONTHLY'
    END;
    SELECT id INTO v_sub_id FROM public.tenant_subscriptions
      WHERE tenant_id = v_checkout.tenant_id ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;
    IF v_sub_id IS NULL THEN
      INSERT INTO public.tenant_subscriptions (
        tenant_id, plan_name, user_seat_limit, valid_from, valid_until, status, billing_cycle, amount
      ) VALUES (
        v_checkout.tenant_id, upper(coalesce(v_ws->>'planName', v_ws->>'planId', 'CUSTOM')),
        (v_ws->>'users')::integer, v_start, v_end, 'ACTIVE', v_cycle_label,
        (v_ws->>'term')::numeric
      );
    ELSE
      UPDATE public.tenant_subscriptions SET
        plan_name = upper(coalesce(v_ws->>'planName', v_ws->>'planId', plan_name)),
        user_seat_limit = (v_ws->>'users')::integer,
        valid_from = v_start,
        valid_until = v_end,
        status = 'ACTIVE',
        billing_cycle = v_cycle_label,
        amount = (v_ws->>'term')::numeric
      WHERE id = v_sub_id;
    END IF;

    -- Sync tenant_entitlements (strictly module licences, never user role permissions)
    FOR v_ent IN SELECT value FROM jsonb_array_elements(coalesce(v_ws->'entitlements', '[]'::jsonb)) LOOP
      INSERT INTO public.tenant_entitlements (tenant_id, module_key, is_enabled, config_json)
        VALUES (
          v_checkout.tenant_id, v_ent->>'module_key', coalesce((v_ent->>'is_enabled')::boolean, false),
          jsonb_build_object(
            'source', 'M3_CHECKOUT',
            'checkout_id', v_checkout.id,
            'catalog_revision', v_checkout.catalog_revision,
            'licensed_seats', v_ent->'licensed_seats',
            'updated_at', now()
          )
        )
        ON CONFLICT (tenant_id, module_key) DO UPDATE SET
          is_enabled = EXCLUDED.is_enabled,
          config_json = tenant_entitlements.config_json || EXCLUDED.config_json;
    END LOOP;

    UPDATE public.tenants SET status = 'ACTIVE', updated_at = now() WHERE id = v_checkout.tenant_id;


  RETURN v_ws_item_id;
END $$;
REVOKE ALL ON FUNCTION public.saas_project_paid_term(public.saas_checkouts,text) FROM PUBLIC,anon,authenticated,service_role;

-- 15. RPC: Atomic Subscription Activation After Verified Payment (M2 Contract Safe)
CREATE OR REPLACE FUNCTION public.saas_activate_paid_checkout(
  p_checkout_id uuid,
  p_actor_id uuid,
  p_payment_reference text,
  p_payment_mode text,
  p_verified_amount_paise bigint,
  p_currency text,
  p_source_kind text DEFAULT 'CASHFREE',
  p_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_checkout public.saas_checkouts%ROWTYPE;
  v_tenant public.tenants%ROWTYPE;
  v_qt public.saas_billing_documents%ROWTYPE;
  v_tax public.saas_tax_config%ROWTYPE;
  v_ws jsonb;
  v_ws_item_id uuid;
  v_pool jsonb;
  v_ti_fy text;
  v_ti_no text;
  v_ti_id uuid;
  v_rcp_fy text;
  v_rcp_no text;
  v_rcp_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_ent jsonb;
  v_existing_ref boolean;
  v_debit bigint;
  v_clean_ref text := btrim(coalesce(p_payment_reference, ''));
  v_sub_id uuid;
  v_change_req uuid;
  v_cycle_label text;
BEGIN
  IF length(v_clean_ref) = 0 THEN
    RAISE EXCEPTION 'Verified payment reference is required for activation.';
  END IF;
  IF upper(btrim(coalesce(p_currency, ''))) <> 'INR' THEN
    RAISE EXCEPTION 'Currency mismatch: expected INR.';
  END IF;

  SELECT * INTO STRICT v_checkout FROM public.saas_checkouts WHERE id=p_checkout_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_checkout.tenant_id::text, 83));
  SELECT * INTO STRICT v_checkout FROM public.saas_checkouts WHERE id=p_checkout_id FOR UPDATE;

  -- Idempotent replay return
  IF v_checkout.status = 'ACTIVATED' AND v_checkout.paid_invoice_doc_id IS NOT NULL THEN
    IF lower(v_clean_ref) IS DISTINCT FROM lower(v_checkout.paid_reference) OR p_verified_amount_paise IS DISTINCT FROM v_checkout.total_paise THEN
      RAISE EXCEPTION 'Already paid with another payment reference or amount. Review any duplicate payment.';
    END IF;
    SELECT doc_number INTO v_ti_no FROM public.saas_billing_documents WHERE id = v_checkout.paid_invoice_doc_id;
    SELECT doc_number INTO v_rcp_no FROM public.saas_billing_documents WHERE id = v_checkout.receipt_doc_id;
    RETURN jsonb_build_object(
      'alreadyActivated', true,
      'checkoutId', v_checkout.id,
      'taxInvoiceNumber', v_ti_no,
      'receiptNumber', v_rcp_no,
      'status', 'ACTIVATED'
    );
  END IF;

  IF p_source_kind='MANUAL_OFFLINE' AND v_checkout.status='PAYMENT_PENDING' THEN
    RAISE EXCEPTION 'Reconcile gateway payment before manual settlement';
  END IF;
  IF v_checkout.status NOT IN ('QUOTED','PAYMENT_PENDING') OR v_checkout.expires_at<=now() THEN
    RAISE EXCEPTION 'Expired or superseded checkout. Reconcile payment before activation.';
  END IF;
  IF v_checkout.catalog_revision IS DISTINCT FROM (SELECT max(revision) FROM public.saas_plan_versions WHERE operation='publish' AND effective_at<=now())
     OR (v_checkout.purchase_kind<>'WALLET_TOPUP' AND (
       v_checkout.workspace_payload_json->>'previousItem' IS DISTINCT FROM public.saas_workspace_capacity(v_checkout.tenant_id)->>'id'
       OR EXISTS(SELECT 1 FROM public.saas_scheduled_changes WHERE tenant_id=v_checkout.tenant_id AND status='SCHEDULED' AND selection_json ? 'paidCheckout')
     )) THEN RAISE EXCEPTION 'Subscription or pricing changed. Review settlement.'; END IF;
  IF p_verified_amount_paise IS DISTINCT FROM v_checkout.total_paise THEN
    UPDATE public.saas_checkouts
      SET status = 'NEEDS_MANUAL_REVIEW',
          activation_error = format('Amount mismatch: verified %s paise, expected %s paise', p_verified_amount_paise, v_checkout.total_paise),
          updated_at = now()
      WHERE id = v_checkout.id;
    RAISE EXCEPTION 'Payment amount mismatch (% vs % paise).', p_verified_amount_paise, v_checkout.total_paise;
  END IF;

  SELECT exists(
    SELECT 1 FROM public.saas_billing_documents
    WHERE lower(btrim(payment_reference)) = lower(v_clean_ref)
      AND doc_type IN ('TAX_INVOICE','PAYMENT_RECEIPT')
  ) OR exists(
    SELECT 1 FROM public.saas_billing_events
    WHERE invoice->>'status' = 'PAID'
      AND lower(btrim(coalesce(invoice->>'transaction_id',''))) = lower(v_clean_ref)
  ) INTO v_existing_ref;

  IF v_existing_ref THEN
    RAISE EXCEPTION 'Duplicate payment reference detected (%). Activation blocked.', v_clean_ref;
  END IF;

  -- Check & debit credit ledger atomically if credit applied
  v_debit := coalesce((v_checkout.breakdown_json->>'balanceDebitPaise')::bigint,0);
  IF v_debit > 0 THEN
    IF public.saas_available_credit_paise(v_checkout.tenant_id) < v_debit THEN
      UPDATE public.saas_checkouts
        SET status = 'NEEDS_MANUAL_REVIEW',
            activation_error = 'Insufficient credit balance at activation time.',
            updated_at = now()
        WHERE id = v_checkout.id;
      RAISE EXCEPTION 'Insufficient credit balance at activation time.';
    END IF;
    INSERT INTO public.saas_credit_ledger (
      tenant_id, source_ref, entry_type, amount_paise, checkout_id, reason, created_by
    ) VALUES (
      v_checkout.tenant_id, 'CHECKOUT_DEBIT:' || v_checkout.id::text, 'CHECKOUT_APPLIED',
      -v_debit, v_checkout.id,
      coalesce(p_reason, 'Credit applied on checkout activation'), p_actor_id
    ) ON CONFLICT (tenant_id, source_ref) DO NOTHING;
  END IF;

  SELECT * INTO STRICT v_tenant FROM public.tenants WHERE id = v_checkout.tenant_id FOR UPDATE;
  SELECT * INTO STRICT v_tax FROM public.saas_tax_config WHERE id = 'DEFAULT';
  SELECT * INTO v_qt FROM public.saas_billing_documents WHERE id = coalesce(v_checkout.proforma_doc_id, v_checkout.quotation_doc_id);

  -- Issue immutable Tax Invoice
  SELECT fy_code, doc_number INTO v_ti_fy, v_ti_no FROM public.saas_next_doc_number('TAX_INVOICE', now());
  INSERT INTO public.saas_billing_documents (
    tenant_id, checkout_id, reference_doc_id, doc_type, fy_code, doc_number, status, currency,
    buyer_type, gst_mode, gst_rate, place_of_supply_state, hsn_sac,
    subtotal_paise, discount_paise, setup_paise, usage_paise, credit_paise,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise,
    payment_mode, payment_reference, period_start, period_end,
    seller_snapshot, buyer_snapshot, line_items_json, notes, issued_by
  ) VALUES (
    v_checkout.tenant_id, v_checkout.id, v_qt.id, 'TAX_INVOICE', v_ti_fy, v_ti_no, 'PAID', 'INR',
    v_checkout.buyer_type, v_checkout.gst_mode, coalesce(v_qt.gst_rate, 0),
    v_checkout.place_of_supply_state, coalesce(v_qt.hsn_sac, v_tax.default_hsn_sac),
    v_checkout.subtotal_paise, v_checkout.discount_paise, v_checkout.setup_paise,
    v_checkout.usage_paise, v_checkout.credit_paise, v_checkout.taxable_paise,
    v_checkout.cgst_paise, v_checkout.sgst_paise, v_checkout.igst_paise,
    v_checkout.round_off_paise, v_checkout.total_paise,
    p_payment_mode, v_clean_ref, v_checkout.term_start_ist, v_checkout.term_end_ist,
    v_qt.seller_snapshot, v_qt.buyer_snapshot, v_qt.line_items_json,
    coalesce(p_reason, 'Paid via ' || p_source_kind), p_actor_id
  ) RETURNING id INTO v_ti_id;

  -- Issue immutable Payment Receipt
  SELECT fy_code, doc_number INTO v_rcp_fy, v_rcp_no FROM public.saas_next_doc_number('PAYMENT_RECEIPT', now());
  INSERT INTO public.saas_billing_documents (
    tenant_id, checkout_id, reference_doc_id, doc_type, fy_code, doc_number, status, currency,
    buyer_type, gst_mode, gst_rate, place_of_supply_state, hsn_sac,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise,
    payment_mode, payment_reference, period_start, period_end,
    seller_snapshot, buyer_snapshot, line_items_json, notes, issued_by
  ) VALUES (
    v_checkout.tenant_id, v_checkout.id, v_ti_id, 'PAYMENT_RECEIPT', v_rcp_fy, v_rcp_no, 'PAID', 'INR',
    v_checkout.buyer_type, v_checkout.gst_mode, coalesce(v_qt.gst_rate, 0),
    v_checkout.place_of_supply_state, coalesce(v_qt.hsn_sac, v_tax.default_hsn_sac),
    v_checkout.taxable_paise, v_checkout.cgst_paise, v_checkout.sgst_paise, v_checkout.igst_paise,
    v_checkout.round_off_paise, v_checkout.total_paise,
    p_payment_mode, v_clean_ref, v_checkout.term_start_ist, v_checkout.term_end_ist,
    v_qt.seller_snapshot, v_qt.buyer_snapshot, v_qt.line_items_json,
    'Payment received against ' || v_ti_no, p_actor_id
  ) RETURNING id INTO v_rcp_id;

  -- Mark quotation & proforma as PAID
  UPDATE public.saas_billing_documents SET status = 'PAID'
    WHERE id IN (v_checkout.quotation_doc_id, v_checkout.proforma_doc_id)
      AND doc_type IN ('QUOTATION','PROFORMA');

  v_ws := v_checkout.workspace_payload_json;
  v_start := coalesce(v_checkout.term_start_ist, now());
  v_end := coalesce(v_checkout.term_end_ist, v_start + interval '30 days');

  -- Activate M2 paid workspace items (only for non-wallet subscription checkouts)
  IF v_checkout.purchase_kind <> 'WALLET_TOPUP' AND v_ws IS NOT NULL THEN
    IF v_start > now() THEN
      UPDATE public.saas_scheduled_changes SET status='CANCELLED',resolution_note='Superseded by paid renewal',updated_at=now()
        WHERE tenant_id=v_checkout.tenant_id AND status='SCHEDULED' AND change_kind='DOWNGRADE';
      INSERT INTO public.saas_scheduled_changes(tenant_id,workspace_item_id,change_kind,selection_json,effective_at,requested_by)
        VALUES(v_checkout.tenant_id,(v_ws->>'previousItem')::uuid,'CYCLE_CHANGE',
          jsonb_build_object('paidCheckout',v_checkout.id),v_start,p_actor_id);
    ELSE
      v_ws_item_id := public.saas_project_paid_term(v_checkout,v_ti_no);
    END IF;

    -- Append-only M2 subscription change audit record
    v_change_req := gen_random_uuid();
    INSERT INTO public.saas_subscription_changes (request_id, tenant_id, actor_id, change_set, effective_at)
    VALUES (
      v_change_req, v_checkout.tenant_id, p_actor_id,
      jsonb_build_object(
        'kind', 'm3_activated',
        'checkoutId', v_checkout.id,
        'purchaseKind', v_checkout.purchase_kind,
        'workspaceItemId', v_ws_item_id,
        'taxInvoiceNumber', v_ti_no,
        'receiptNumber', v_rcp_no,
        'paymentReference', v_clean_ref,
        'paymentMode', p_payment_mode,
        'source', p_source_kind,
        'totalPaise', v_checkout.total_paise,
        'validFrom', v_start,
        'validUntil', v_end
      ),
      v_start
    );
  ELSIF v_checkout.purchase_kind='WALLET_TOPUP' THEN
    PERFORM public.saas_record_usage_wallet_txn(v_checkout.tenant_id,'TOPUP:'||v_checkout.id,'TOPUP',
      v_checkout.usage_paise,'Verified wallet top-up',p_actor_id,NULL,NULL,0::bigint,v_checkout.id);
  END IF;

  UPDATE public.saas_checkouts SET
    status = 'ACTIVATED',
    paid_invoice_doc_id = v_ti_id,
    receipt_doc_id = v_rcp_id,
    paid_reference = v_clean_ref,
    paid_method = p_payment_mode,
    activation_error = null,
    activated_at = now(),
    updated_at = now()
  WHERE id = v_checkout.id;

  RETURN jsonb_build_object(
    'alreadyActivated', false,
    'checkoutId', v_checkout.id,
    'workspaceItemId', v_ws_item_id,
    'taxInvoiceId', v_ti_id,
    'taxInvoiceNumber', v_ti_no,
    'receiptId', v_rcp_id,
    'receiptNumber', v_rcp_no,
    'validFrom', v_start,
    'validUntil', v_end,
    'status', 'ACTIVATED'
  );
END $$;

REVOKE ALL ON FUNCTION public.saas_ist_fy_code(timestamptz),
  public.saas_next_doc_number(text,timestamptz),
  public.saas_available_credit_paise(uuid),
  public.saas_workspace_capacity(uuid),
  public.saas_create_checkout(uuid,uuid,uuid,jsonb),
  public.saas_activate_paid_checkout(uuid,uuid,text,text,bigint,text,text,text),
  public.saas_block_immutable_doc_mutation() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.saas_ist_fy_code(timestamptz),
  public.saas_next_doc_number(text,timestamptz),
  public.saas_available_credit_paise(uuid),
  public.saas_workspace_capacity(uuid),
  public.saas_create_checkout(uuid,uuid,uuid,jsonb),
  public.saas_activate_paid_checkout(uuid,uuid,text,text,bigint,text,text,text) TO service_role;

COMMIT;
