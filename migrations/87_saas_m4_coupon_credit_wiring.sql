-- ============================================================================
-- MIGRATION 87: M4 Coupon-on-Checkout Link & Master Credit Adjustment RPC
-- Additive only. Does NOT modify migrations 83, 84, 85 or 86.
-- Requires: migrations 83, 84, 85.
-- ============================================================================
BEGIN;

-- 1. Link checkouts to optional reserved coupon code & discount amount (paise)
ALTER TABLE public.saas_checkouts
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS coupon_reservation_key text,
  ADD COLUMN IF NOT EXISTS coupon_discount_paise bigint NOT NULL DEFAULT 0 CHECK (coupon_discount_paise >= 0);

-- 2. Atomic Master Admin Credit Ledger Adjustment RPC (Signed Integer Paise)
CREATE OR REPLACE FUNCTION public.saas_record_credit_adjustment(
  p_tenant_id uuid,
  p_actor_id uuid,
  p_source_ref text,
  p_entry_type text,
  p_amount_paise bigint,
  p_reason text,
  p_expires_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_existing public.saas_credit_ledger%ROWTYPE;
  v_balance bigint;
BEGIN
  IF p_entry_type NOT IN ('MANUAL_ADJUSTMENT','REFUND_CREDIT','PRORATION_CREDIT','EXPIRY_WRITEOFF','REVERSAL') THEN
    RAISE EXCEPTION 'Invalid credit entry type.';
  END IF;
  IF length(btrim(coalesce(p_source_ref,''))) < 3 THEN
    RAISE EXCEPTION 'Unique reference ID required.';
  END IF;
  IF length(btrim(coalesce(p_reason,''))) < 5 THEN
    RAISE EXCEPTION 'Audit reason (min 5 characters) required.';
  END IF;
  IF p_amount_paise = 0 THEN
    RAISE EXCEPTION 'Credit adjustment cannot be zero.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text, 83));
  SELECT * INTO v_existing FROM public.saas_credit_ledger
    WHERE tenant_id = p_tenant_id AND source_ref = btrim(p_source_ref);
  IF FOUND THEN
    RETURN jsonb_build_object('duplicate', true, 'entry', to_jsonb(v_existing), 'balance_paise', public.saas_available_credit_paise(p_tenant_id));
  END IF;

  IF p_amount_paise < 0 AND (public.saas_available_credit_paise(p_tenant_id) + p_amount_paise) < 0 THEN
    RAISE EXCEPTION 'Debit exceeds available credit balance.';
  END IF;

  INSERT INTO public.saas_credit_ledger (
    tenant_id, source_ref, entry_type, amount_paise, expires_at, reason, created_by
  ) VALUES (
    p_tenant_id, btrim(p_source_ref), p_entry_type, p_amount_paise, p_expires_at, btrim(p_reason), p_actor_id
  ) RETURNING * INTO v_existing;

  v_balance := public.saas_available_credit_paise(p_tenant_id);
  RETURN jsonb_build_object('duplicate', false, 'entry', to_jsonb(v_existing), 'balance_paise', v_balance);
END $$;

REVOKE ALL ON FUNCTION public.saas_record_credit_adjustment(uuid,uuid,text,text,bigint,text,timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_record_credit_adjustment(uuid,uuid,text,text,bigint,text,timestamptz)
  TO service_role;

-- 3. Grant limited column update on saas_checkouts for linking reserved coupon metadata
GRANT UPDATE(coupon_code, coupon_reservation_key, coupon_discount_paise) ON public.saas_checkouts TO service_role;

-- 4. Safe column update for Cashfree settlement reconciliation records
GRANT INSERT, UPDATE ON public.saas_settlements TO service_role;

-- 5. Safe Master Admin subscription lifecycle status transition RPC
CREATE OR REPLACE FUNCTION public.saas_set_lifecycle_status(
  p_tenant_id uuid,
  p_actor_id uuid,
  p_status text,
  p_reason text,
  p_extend_days integer DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_sub_id uuid;
  v_valid_until timestamptz;
  v_next_until timestamptz;
BEGIN
  IF p_status NOT IN ('ACTIVE','SUSPENDED','CANCELLED','REACTIVATED') THEN
    RAISE EXCEPTION 'Invalid lifecycle status.';
  END IF;
  IF length(btrim(coalesce(p_reason,''))) < 5 THEN
    RAISE EXCEPTION 'Audit reason (min 5 characters) required.';
  END IF;
  IF p_extend_days < 0 OR p_extend_days > 90 THEN
    RAISE EXCEPTION 'Extension days must be between 0 and 90.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text, 83));
  SELECT id, valid_until INTO v_sub_id, v_valid_until
    FROM public.tenant_subscriptions
    WHERE tenant_id = p_tenant_id
    ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;

  IF v_sub_id IS NOT NULL THEN
    v_next_until := CASE
      WHEN p_extend_days > 0 THEN greatest(coalesce(v_valid_until, now()), now()) + make_interval(days => p_extend_days)
      ELSE v_valid_until
    END;
    UPDATE public.tenant_subscriptions
      SET status = CASE WHEN p_status = 'REACTIVATED' THEN 'ACTIVE' ELSE p_status END,
          valid_until = v_next_until
      WHERE id = v_sub_id;
  END IF;

  UPDATE public.tenants
    SET status = CASE WHEN p_status = 'REACTIVATED' THEN 'ACTIVE' ELSE p_status END,
        updated_at = now()
    WHERE id = p_tenant_id;

  -- Keep M2 WORKSPACE item lifecycleStatus synchronized
  UPDATE public.saas_subscription_items
    SET terms = terms || jsonb_build_object('lifecycleStatus', p_status, 'lifecycleReason', btrim(p_reason)),
        valid_until = CASE WHEN p_extend_days > 0 AND valid_until > now() THEN greatest(valid_until, v_next_until) ELSE valid_until END
    WHERE tenant_id = p_tenant_id AND item_code = 'WORKSPACE' AND valid_until > now();

  INSERT INTO public.saas_subscription_changes (request_id, tenant_id, actor_id, change_set, effective_at)
  VALUES (
    gen_random_uuid(), p_tenant_id, p_actor_id,
    jsonb_build_object('kind','lifecycle_override','status',p_status,'extendDays',p_extend_days,'reason',btrim(p_reason)),
    now()
  );

  RETURN jsonb_build_object('status', p_status, 'validUntil', v_next_until);
END $$;

REVOKE ALL ON FUNCTION public.saas_set_lifecycle_status(uuid,uuid,text,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_set_lifecycle_status(uuid,uuid,text,text,integer)
  TO service_role;

COMMIT;
