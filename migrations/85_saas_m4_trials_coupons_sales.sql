-- ============================================================================
-- MIGRATION 85: M4 — Free Trials, Coupons & Atomic Redemptions,
-- SaaS Sales Enquiries, Versioned Quotations & Terms Acceptances
-- Requires: migrations 26, 54, 76_cashfree_payment_gateway, 81, 82, 83, 84.
-- Additive only. Zero touch to CRM leads, calling, roles or existing tenants.
-- ============================================================================
BEGIN;

-- 1. Configurable Free Trial Policy (Master Admin Editable)
CREATE TABLE IF NOT EXISTS public.saas_trial_policies (
  id text PRIMARY KEY DEFAULT 'DEFAULT' CHECK (id = 'DEFAULT'),
  trial_enabled boolean NOT NULL DEFAULT true,
  duration_days integer NOT NULL DEFAULT 3 CHECK (duration_days >= 1 AND duration_days <= 90),
  max_users integer NOT NULL DEFAULT 3 CHECK (max_users >= 1 AND max_users <= 500),
  max_branches integer NOT NULL DEFAULT 1 CHECK (max_branches >= 1 AND max_branches <= 100),
  eligible_plan_ids text[] NOT NULL DEFAULT ARRAY['lite','starter','plus','pro'],
  require_payment_method boolean NOT NULL DEFAULT false,
  auto_charge_allowed boolean NOT NULL DEFAULT false,
  allow_extension boolean NOT NULL DEFAULT true,
  max_extension_days integer NOT NULL DEFAULT 7 CHECK (max_extension_days >= 0 AND max_extension_days <= 60),
  prevent_repeat_per_email_hash boolean NOT NULL DEFAULT true,
  conversion_coupon_code text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.saas_trial_policies (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

-- 2. Trial Lifecycle Tracking (Privacy-Conscious Hashed Abuse Prevention)
CREATE TABLE IF NOT EXISTS public.saas_trial_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id),
  signup_request_id uuid REFERENCES public.saas_workspace_requests(id),
  email_hash text NOT NULL,
  mobile_hash text,
  domain_hash text,
  plan_id text,
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN (
    'REQUESTED','VERIFIED','ACTIVE','EXPIRING','EXPIRED','CONVERTED','CANCELLED'
  )),
  duration_days integer NOT NULL CHECK (duration_days >= 1 AND duration_days <= 90),
  max_users integer NOT NULL CHECK (max_users >= 1),
  max_branches integer NOT NULL DEFAULT 1 CHECK (max_branches >= 1),
  started_at timestamptz,
  expires_at timestamptz,
  converted_at timestamptz,
  converted_checkout_id uuid REFERENCES public.saas_checkouts(id),
  extension_count integer NOT NULL DEFAULT 0,
  last_extended_by uuid,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_trials_tenant ON public.saas_trial_records (tenant_id);
CREATE INDEX IF NOT EXISTS idx_saas_trials_email_hash ON public.saas_trial_records (email_hash, status);
CREATE INDEX IF NOT EXISTS idx_saas_trials_status_expires ON public.saas_trial_records (status, expires_at);

-- 3. Coupon & Promotional Discount Master
CREATE TABLE IF NOT EXISTS public.saas_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  display_name text NOT NULL,
  description text,
  coupon_type text NOT NULL CHECK (coupon_type IN (
    'PERCENT','FIXED_PAISE','FIRST_PURCHASE','RENEWAL','PLAN_SPECIFIC',
    'MODULE_SPECIFIC','BRANCH_PACK','SETUP_WAIVER','FREE_MONTHS',
    'FREE_USERS','FREE_BRANCHES','PROMO_PRICE','ENTERPRISE_OFFER'
  )),
  discount_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  discount_paise bigint NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  max_discount_paise bigint CHECK (max_discount_paise IS NULL OR max_discount_paise >= 0),
  bonus_months integer NOT NULL DEFAULT 0 CHECK (bonus_months >= 0 AND bonus_months <= 24),
  bonus_users integer NOT NULL DEFAULT 0 CHECK (bonus_users >= 0 AND bonus_users <= 500),
  bonus_branches integer NOT NULL DEFAULT 0 CHECK (bonus_branches >= 0 AND bonus_branches <= 100),
  eligible_plan_ids text[],
  eligible_cycles integer[],
  eligible_module_codes text[],
  eligible_tenant_ids uuid[],
  min_users integer NOT NULL DEFAULT 1 CHECK (min_users >= 1),
  min_amount_paise bigint NOT NULL DEFAULT 0 CHECK (min_amount_paise >= 0),
  total_redemption_limit integer CHECK (total_redemption_limit IS NULL OR total_redemption_limit >= 1),
  per_tenant_limit integer NOT NULL DEFAULT 1 CHECK (per_tenant_limit >= 1),
  new_customers_only boolean NOT NULL DEFAULT false,
  existing_customers_only boolean NOT NULL DEFAULT false,
  applies_to_setup boolean NOT NULL DEFAULT false,
  applies_to_usage boolean NOT NULL DEFAULT false,
  is_recurring boolean NOT NULL DEFAULT false,
  allow_stacking boolean NOT NULL DEFAULT false,
  requires_approval boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (code = upper(btrim(code)) AND length(code) >= 2 AND length(code) <= 40)
);

CREATE INDEX IF NOT EXISTS idx_saas_coupons_active_dates
  ON public.saas_coupons (is_active, starts_at, expires_at);

-- 4. Atomic Coupon Redemptions & Reservations (Race-Safe)
CREATE TABLE IF NOT EXISTS public.saas_coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES public.saas_coupons(id),
  tenant_id uuid REFERENCES public.tenants(id),
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  reservation_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'RESERVED' CHECK (status IN ('RESERVED','REDEEMED','RELEASED','EXPIRED','REFUNDED','CANCELLED')),
  discount_applied_paise bigint NOT NULL DEFAULT 0 CHECK (discount_applied_paise >= 0),
  reserved_until timestamptz NOT NULL,
  redeemed_at timestamptz,
  released_at timestamptz,
  release_reason text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_coupon_red_coupon_status
  ON public.saas_coupon_redemptions (coupon_id, status);
CREATE INDEX IF NOT EXISTS idx_saas_coupon_red_tenant
  ON public.saas_coupon_redemptions (tenant_id, coupon_id, status);

-- 5. Standalone SaaS Sales Enquiries (Zero touch to CRM Leads / Calling)
CREATE TABLE IF NOT EXISTS public.saas_sales_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_code text NOT NULL UNIQUE,
  enquiry_type text NOT NULL DEFAULT 'CONTACT_SALES' CHECK (enquiry_type IN (
    'CONTACT_SALES','PRICING','CUSTOM_PLAN','ENTERPRISE','TRIAL','ABANDONED_CHECKOUT','DEMO','CALLBACK'
  )),
  company_name text NOT NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  contact_phone text,
  interested_plan_id text,
  user_count integer CHECK (user_count IS NULL OR user_count >= 1),
  branch_count integer CHECK (branch_count IS NULL OR branch_count >= 1),
  required_modules jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimated_amount_paise bigint,
  source text DEFAULT 'website',
  campaign text,
  owner_id uuid,
  next_follow_up_at timestamptz,
  stage text NOT NULL DEFAULT 'NEW' CHECK (stage IN (
    'NEW','CONTACTED','DEMO_SCHEDULED','DEMO_COMPLETED','TRIAL_ACTIVE',
    'QUOTATION_SENT','NEGOTIATION','PAYMENT_PENDING','CONVERTED','LOST'
  )),
  lost_reason text,
  notes text,
  ip_address text,
  converted_tenant_id uuid REFERENCES public.tenants(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_enquiries_stage_created
  ON public.saas_sales_enquiries (stage, created_at DESC);

-- 6. Versioned Non-Sensitive Shareable Sales Quotations
CREATE TABLE IF NOT EXISTS public.saas_sales_quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id uuid REFERENCES public.saas_sales_enquiries(id),
  tenant_id uuid REFERENCES public.tenants(id),
  quote_code text NOT NULL,
  version_number integer NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  share_token_hash text NOT NULL UNIQUE,
  catalog_revision bigint REFERENCES public.saas_plan_versions(revision),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING_APPROVAL','APPROVED','SENT','ACCEPTED','EXPIRED','REJECTED','SUPERSEDED')),
  selection_json jsonb NOT NULL,
  sanitized_summary_json jsonb NOT NULL,
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  discount_approval_required boolean NOT NULL DEFAULT false,
  approved_by uuid,
  approved_at timestamptz,
  valid_until timestamptz NOT NULL,
  accepted_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quote_code, version_number)
);

CREATE INDEX IF NOT EXISTS idx_saas_quotes_enquiry
  ON public.saas_sales_quotations (enquiry_id, created_at DESC);

-- 7. Terms & Privacy Acceptance History (Versioned Audit)
CREATE TABLE IF NOT EXISTS public.saas_terms_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id),
  email_hash text NOT NULL,
  terms_version text NOT NULL,
  privacy_version text NOT NULL,
  analytics_consent boolean NOT NULL DEFAULT false,
  accepted_ip text,
  accepted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_terms_tenant ON public.saas_terms_acceptances (tenant_id);

-- 8. Strict RLS Lockdown
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'saas_trial_policies','saas_trial_records','saas_coupons','saas_coupon_redemptions',
    'saas_sales_enquiries','saas_sales_quotations','saas_terms_acceptances'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', tbl);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON public.saas_trial_policies, public.saas_trial_records,
  public.saas_coupons, public.saas_sales_enquiries, public.saas_sales_quotations,
  public.saas_terms_acceptances TO service_role;
GRANT SELECT ON public.saas_coupon_redemptions TO service_role;

-- 9. Atomic Coupon Reservation RPC (Prevents Concurrent Over-Redemption)
CREATE OR REPLACE FUNCTION public.saas_reserve_coupon(
  p_coupon_code text,
  p_tenant_id uuid,
  p_checkout_id uuid,
  p_reservation_key text,
  p_discount_paise bigint,
  p_actor_id uuid DEFAULT NULL,
  p_ttl_minutes integer DEFAULT 30
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_coupon public.saas_coupons%ROWTYPE;
  v_existing public.saas_coupon_redemptions%ROWTYPE;
  v_total_used integer;
  v_tenant_used integer;
  v_until timestamptz := now() + make_interval(mins => greatest(5, least(1440, coalesce(p_ttl_minutes, 30))));
BEGIN
  SELECT * INTO v_coupon FROM public.saas_coupons
    WHERE code = upper(btrim(coalesce(p_coupon_code,''))) FOR UPDATE;
  IF NOT FOUND OR v_coupon.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Coupon code is invalid or inactive.';
  END IF;
  IF v_coupon.starts_at > now() OR (v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at <= now()) THEN
    RAISE EXCEPTION 'Coupon is not currently valid.';
  END IF;

  -- Idempotent replay on same reservation_key
  SELECT * INTO v_existing FROM public.saas_coupon_redemptions WHERE reservation_key = p_reservation_key;
  IF FOUND THEN
    RETURN jsonb_build_object('reused', true, 'redemption', to_jsonb(v_existing));
  END IF;

  -- Expire stale reservations before counting
  UPDATE public.saas_coupon_redemptions
    SET status = 'EXPIRED', released_at = now(), release_reason = 'Reservation expired', updated_at = now()
    WHERE coupon_id = v_coupon.id AND status = 'RESERVED' AND reserved_until <= now();

  SELECT count(*) INTO v_total_used FROM public.saas_coupon_redemptions
    WHERE coupon_id = v_coupon.id AND status IN ('RESERVED','REDEEMED');
  IF v_coupon.total_redemption_limit IS NOT NULL AND v_total_used >= v_coupon.total_redemption_limit THEN
    RAISE EXCEPTION 'Coupon redemption limit has been reached.';
  END IF;

  IF p_tenant_id IS NOT NULL THEN
    SELECT count(*) INTO v_tenant_used FROM public.saas_coupon_redemptions
      WHERE coupon_id = v_coupon.id AND tenant_id = p_tenant_id AND status IN ('RESERVED','REDEEMED');
    IF v_tenant_used >= v_coupon.per_tenant_limit THEN
      RAISE EXCEPTION 'You have already used this coupon the maximum allowed times.';
    END IF;
  END IF;

  INSERT INTO public.saas_coupon_redemptions (
    coupon_id, tenant_id, checkout_id, reservation_key, status,
    discount_applied_paise, reserved_until, created_by
  ) VALUES (
    v_coupon.id, p_tenant_id, p_checkout_id, p_reservation_key, 'RESERVED',
    greatest(0, p_discount_paise), v_until, p_actor_id
  ) RETURNING * INTO v_existing;

  RETURN jsonb_build_object('reused', false, 'redemption', to_jsonb(v_existing));
END $$;

CREATE OR REPLACE FUNCTION public.saas_finalize_coupon_redemption(
  p_reservation_key text,
  p_action text,
  p_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_row public.saas_coupon_redemptions%ROWTYPE;
BEGIN
  IF p_action NOT IN ('REDEEMED','RELEASED','EXPIRED','REFUNDED','CANCELLED') THEN
    RAISE EXCEPTION 'Invalid coupon finalization action.';
  END IF;
  SELECT * INTO v_row FROM public.saas_coupon_redemptions
    WHERE reservation_key = p_reservation_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  IF v_row.status = p_action THEN
    RETURN jsonb_build_object('found', true, 'alreadyApplied', true, 'redemption', to_jsonb(v_row));
  END IF;
  -- Never downgrade a REDEEMED coupon back to RELEASED/EXPIRED; only REFUNDED/CANCELLED allowed
  IF v_row.status = 'REDEEMED' AND p_action IN ('RELEASED','EXPIRED') THEN
    RETURN jsonb_build_object('found', true, 'ignored', true, 'redemption', to_jsonb(v_row));
  END IF;
  UPDATE public.saas_coupon_redemptions SET
    status = p_action,
    redeemed_at = CASE WHEN p_action = 'REDEEMED' THEN now() ELSE redeemed_at END,
    released_at = CASE WHEN p_action IN ('RELEASED','EXPIRED','REFUNDED','CANCELLED') THEN now() ELSE released_at END,
    release_reason = coalesce(p_reason, release_reason),
    updated_at = now()
  WHERE id = v_row.id
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('found', true, 'redemption', to_jsonb(v_row));
END $$;

REVOKE ALL ON FUNCTION public.saas_reserve_coupon(text,uuid,uuid,text,bigint,uuid,integer),
  public.saas_finalize_coupon_redemption(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_reserve_coupon(text,uuid,uuid,text,bigint,uuid,integer),
  public.saas_finalize_coupon_redemption(text,text,text) TO service_role;

COMMIT;
