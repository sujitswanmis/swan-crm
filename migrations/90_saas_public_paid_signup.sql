-- ============================================================================
-- MIGRATION 90: Public Self-Service Paid Signup Orders (Option B: Pay -> Auto-Activate)
-- Requires: migrations 26, 54, 76_cashfree_payment_gateway, 81, 82, 83, 84, 85.
-- Strictly additive & RLS-locked. Zero impact on existing tenants or approval flow.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.saas_public_signup_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_order_id text NOT NULL UNIQUE CHECK (merchant_order_id ~ '^SPCSIGN_[A-Za-z0-9]+$'),
  cf_order_id text,
  payment_session_id text,
  environment text NOT NULL CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  status text NOT NULL DEFAULT 'ORDER_CREATED' CHECK (status IN (
    'ORDER_CREATED','PAYMENT_PENDING','PAID_PROVISIONING',
    'ACTIVATED','FAILED','EXPIRED','NEEDS_MANUAL_REVIEW'
  )),
  email text NOT NULL,
  email_hash text NOT NULL,
  company_name text NOT NULL,
  admin_name text NOT NULL,
  admin_mobile text NOT NULL,
  gstin text,
  state text NOT NULL DEFAULT '',
  billing_address text NOT NULL DEFAULT '',
  encrypted_password text,
  catalog_revision bigint NOT NULL REFERENCES public.saas_plan_versions(revision),
  selection_json jsonb NOT NULL,
  breakdown_json jsonb NOT NULL,
  workspace_payload_json jsonb NOT NULL,
  buyer_snapshot jsonb NOT NULL,
  line_items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_paise bigint NOT NULL CHECK (total_paise >= 100),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  coupon_code text,
  coupon_reservation_key text,
  coupon_discount_paise bigint NOT NULL DEFAULT 0 CHECK (coupon_discount_paise >= 0),
  referral_code text,
  analytics_consent boolean NOT NULL DEFAULT false,
  terms_accepted_at timestamptz NOT NULL DEFAULT now(),
  activated_tenant_id uuid REFERENCES public.tenants(id),
  activated_tenant_code text,
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  tax_invoice_number text,
  receipt_number text,
  paid_reference text,
  last_error text,
  expires_at timestamptz NOT NULL,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_pub_signup_email_status
  ON public.saas_public_signup_orders (email_hash, status);
CREATE INDEX IF NOT EXISTS idx_saas_pub_signup_status_expires
  ON public.saas_public_signup_orders (status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_pub_signup_paid_ref
  ON public.saas_public_signup_orders (lower(btrim(paid_reference)))
  WHERE length(btrim(coalesce(paid_reference, ''))) > 0;

-- Strict RLS Lockdown: ZERO browser access
ALTER TABLE public.saas_public_signup_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saas_public_signup_orders FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.saas_public_signup_orders TO service_role;

-- Atomic Provisioning Claim RPC (prevents concurrent webhook + return-URL double provisioning)
CREATE OR REPLACE FUNCTION public.saas_claim_signup_provisioning(
  p_order_id text,
  p_paid_reference text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_row public.saas_public_signup_orders%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(coalesce(p_order_id, ''), 90));
  SELECT * INTO v_row FROM public.saas_public_signup_orders
    WHERE merchant_order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'NOT_FOUND');
  END IF;
  IF v_row.status = 'ACTIVATED' THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'ALREADY_ACTIVATED', 'order', to_jsonb(v_row) - 'encrypted_password');
  END IF;
  IF v_row.status = 'PAID_PROVISIONING' AND v_row.updated_at > now() - interval '2 minutes' THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'IN_PROGRESS', 'order', to_jsonb(v_row) - 'encrypted_password');
  END IF;
  UPDATE public.saas_public_signup_orders
    SET status = 'PAID_PROVISIONING',
        paid_reference = coalesce(nullif(btrim(p_paid_reference), ''), paid_reference),
        updated_at = now()
    WHERE id = v_row.id
    RETURNING * INTO v_row;
  RETURN jsonb_build_object('claimed', true, 'order', to_jsonb(v_row));
END $$;

REVOKE ALL ON FUNCTION public.saas_claim_signup_provisioning(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_claim_signup_provisioning(text, text) TO service_role;

-- Attach pre-tenant RESERVED coupon to newly created tenant & checkout before activation
-- so migration 88's saas_checkout_coupon_transition trigger atomically redeems it.
CREATE OR REPLACE FUNCTION public.saas_attach_signup_coupon(
  p_reservation_key text,
  p_tenant_id uuid,
  p_checkout_id uuid,
  p_coupon_code text,
  p_discount_paise bigint
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.saas_coupon_redemptions
    SET tenant_id = p_tenant_id,
        checkout_id = p_checkout_id,
        updated_at = now()
    WHERE reservation_key = p_reservation_key
      AND status = 'RESERVED'
      AND discount_applied_paise = p_discount_paise
      AND reserved_until > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active coupon reservation not found for signup checkout.';
  END IF;

  UPDATE public.saas_checkouts
    SET coupon_code = p_coupon_code,
        coupon_reservation_key = p_reservation_key,
        coupon_discount_paise = p_discount_paise,
        updated_at = now()
    WHERE id = p_checkout_id
      AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Signup checkout record not found for coupon attachment.';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.saas_attach_signup_coupon(text, uuid, uuid, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_attach_signup_coupon(text, uuid, uuid, text, bigint) TO service_role;

COMMIT;
