-- After migrations 81–87. This migration never activates a tenant or charges a card.
BEGIN;

-- A quote, its documents and coupon hold either all persist or all roll back.
CREATE OR REPLACE FUNCTION public.saas_commercial_checkout(
  p_tenant_id uuid,p_actor_id uuid,p_idempotency_key uuid,p_payload jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  result jsonb;
  c public.saas_checkouts%ROWTYPE;
  code_value text := p_payload->'breakdown_json'->>'couponCode';
  reservation text;
  amount bigint;
BEGIN
  result := public.saas_create_checkout(p_tenant_id,p_actor_id,p_idempotency_key,p_payload);
  SELECT * INTO STRICT c FROM public.saas_checkouts WHERE id=(result->'checkout'->>'id')::uuid FOR UPDATE;
  IF (result->>'reused')::boolean THEN
    IF c.status NOT IN ('QUOTED','PAYMENT_PENDING','ACTIVATED') OR
       (c.status<>'ACTIVATED' AND c.expires_at<=now()) THEN RAISE EXCEPTION 'Generate a fresh quote'; END IF;
    RETURN result;
  END IF;
  IF code_value IS NOT NULL THEN
    SELECT code INTO STRICT code_value FROM public.saas_coupons
      WHERE code=code_value AND updated_at=(c.breakdown_json->>'couponVersion')::timestamptz FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.saas_coupons cp WHERE cp.code=code_value AND
        (cp.new_customers_only OR cp.coupon_type='FIRST_PURCHASE') AND EXISTS(
          SELECT 1 FROM public.saas_checkouts WHERE tenant_id=p_tenant_id AND status='ACTIVATED' AND purchase_kind<>'WALLET_TOPUP'))
      THEN RAISE EXCEPTION 'Offer is only for a first purchase'; END IF;
    reservation := 'CHK_CPN:'||c.id||':'||code_value;
    amount := (c.breakdown_json->>'couponDiscountPaise')::bigint;
    PERFORM public.saas_reserve_coupon(code_value,p_tenant_id,c.id,reservation,amount,p_actor_id,30);
    UPDATE public.saas_checkouts SET coupon_code=code_value,coupon_reservation_key=reservation,
      coupon_discount_paise=amount WHERE id=c.id RETURNING * INTO c;
    result := jsonb_set(result,'{checkout}',to_jsonb(c));
  END IF;
  RETURN result;
END $$;

-- Terminal holds cannot be revived after another buyer has acquired the last slot.
CREATE OR REPLACE FUNCTION public.saas_coupon_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF OLD.status=NEW.status THEN RETURN NEW; END IF;
  IF OLD.status='RESERVED' AND NEW.status IN ('EXPIRED','RELEASED','CANCELLED') THEN RETURN NEW; END IF;
  IF OLD.status='RESERVED' AND NEW.status='REDEEMED' AND OLD.reserved_until>now() THEN RETURN NEW; END IF;
  IF OLD.status='REDEEMED' AND NEW.status='REFUNDED' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Coupon reservation is no longer valid';
END $$;
CREATE OR REPLACE TRIGGER saas_coupon_transition BEFORE UPDATE OF status ON public.saas_coupon_redemptions
FOR EACH ROW EXECUTE FUNCTION public.saas_coupon_transition();

CREATE OR REPLACE FUNCTION public.saas_checkout_coupon_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.status=OLD.status THEN RETURN NEW; END IF;
  IF NEW.status='ACTIVATED' THEN
    IF EXISTS(SELECT 1 FROM public.tenants WHERE id=NEW.tenant_id AND status IN ('SUSPENDED','ARCHIVED'))
      THEN RAISE EXCEPTION 'Reconcile inactive workspace before activation'; END IF;
    IF NEW.total_paise=0 AND (NEW.paid_method IS DISTINCT FROM 'CREDIT_DISCOUNT' OR
      NEW.taxable_paise<>0 OR NEW.credit_paise+NEW.coupon_discount_paise<=0 OR
      NEW.credit_paise+NEW.coupon_discount_paise IS DISTINCT FROM
      (NEW.breakdown_json->>'recurringPaise')::bigint+NEW.setup_paise+NEW.usage_paise)
      THEN RAISE EXCEPTION 'Unfunded zero-value checkout'; END IF;
    IF NEW.coupon_reservation_key IS NOT NULL OR NEW.breakdown_json ? 'couponCode' THEN
      UPDATE public.saas_coupon_redemptions SET status='REDEEMED',redeemed_at=now(),updated_at=now()
        WHERE reservation_key=NEW.coupon_reservation_key AND checkout_id=NEW.id AND tenant_id=NEW.tenant_id
          AND discount_applied_paise=NEW.coupon_discount_paise AND status='RESERVED' AND reserved_until>now();
      IF NOT FOUND THEN RAISE EXCEPTION 'No active coupon reservation. Reconcile payment.'; END IF;
    END IF;
  ELSIF NEW.status IN ('EXPIRED','CANCELLED','SUPERSEDED') THEN
    UPDATE public.saas_coupon_redemptions SET status='RELEASED',released_at=now(),release_reason=NEW.status,updated_at=now()
      WHERE checkout_id=NEW.id AND status='RESERVED';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_checkout_coupon_transition BEFORE UPDATE OF status ON public.saas_checkouts
FOR EACH ROW EXECUTE FUNCTION public.saas_checkout_coupon_transition();

-- Reserve once before contacting the provider, including unresolved requests in the available balance.
CREATE OR REPLACE FUNCTION public.saas_request_refund(p_order text,p_ref text,p_amount bigint,p_actor uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE g public.payment_gateway_orders%ROWTYPE; c public.saas_checkouts%ROWTYPE; r public.saas_refunds%ROWTYPE;
BEGIN
  SELECT * INTO STRICT g FROM public.payment_gateway_orders WHERE merchant_order_id=p_order AND status='PAID'
    AND provider='CASHFREE' AND currency='INR' AND currency_verified IS TRUE;
  SELECT * INTO STRICT c FROM public.saas_checkouts WHERE id=g.checkout_id AND tenant_id=g.tenant_id
    AND status='ACTIVATED' AND total_paise=g.amount*100 FOR UPDATE;
  IF p_amount<100 OR length(trim(p_reason))<5 OR length(trim(p_ref))<8 THEN RAISE EXCEPTION 'Invalid refund'; END IF;
  SELECT * INTO r FROM public.saas_refunds WHERE refund_id=p_ref;
  IF FOUND THEN
    IF r.gateway_order_id IS DISTINCT FROM g.id OR r.refund_amount_paise<>p_amount OR r.reason<>p_reason
      THEN RAISE EXCEPTION 'Refund reference conflict'; END IF;
    RETURN jsonb_build_object('reused',true,'status',r.status);
  END IF;
  INSERT INTO public.saas_refunds(tenant_id,gateway_order_id,checkout_id,invoice_doc_id,refund_id,refund_amount_paise,reason,requested_by)
    VALUES(c.tenant_id,g.id,c.id,c.paid_invoice_doc_id,p_ref,p_amount,p_reason,p_actor);
  RETURN jsonb_build_object('reused',false,'status','REQUESTED');
END $$;
CREATE OR REPLACE FUNCTION public.saas_refund_capacity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE total bigint;
BEGIN
  IF NEW.status IN ('REQUESTED','PENDING','SUCCESS') THEN
    SELECT total_paise INTO STRICT total FROM public.saas_checkouts WHERE id=NEW.checkout_id FOR UPDATE;
    IF NEW.refund_amount_paise+(SELECT coalesce(sum(refund_amount_paise),0) FROM public.saas_refunds
      WHERE checkout_id=NEW.checkout_id AND refund_id<>NEW.refund_id AND status IN ('REQUESTED','PENDING','SUCCESS'))>total
      THEN RAISE EXCEPTION 'Refund exceeds remaining balance including pending requests'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_refund_capacity BEFORE INSERT OR UPDATE OF status ON public.saas_refunds
FOR EACH ROW EXECUTE FUNCTION public.saas_refund_capacity();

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
  v_item uuid; v_trial public.saas_trial_records%ROWTYPE;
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

  IF EXISTS(SELECT 1 FROM public.tenant_subscriptions WHERE id=v_sub_id AND plan_name='PAYMENT_PENDING') THEN
    RAISE EXCEPTION 'Complete the pending purchase first';
  END IF;
  IF p_status IN ('ACTIVE','REACTIVATED') AND p_extend_days=0 AND v_valid_until<=now() THEN
    RAISE EXCEPTION 'Select an extension or review renewal for an expired term';
  END IF;
  IF p_extend_days>coalesce((SELECT max_temp_extension_days FROM public.saas_lifecycle_policies WHERE id='DEFAULT'),90)
    THEN RAISE EXCEPTION 'Extension exceeds lifecycle policy'; END IF;
  IF v_sub_id IS NULL THEN RAISE EXCEPTION 'Subscription not found'; END IF;
  IF EXISTS(SELECT 1 FROM public.saas_scheduled_changes WHERE tenant_id=p_tenant_id AND
     status IN ('SCHEDULED','BLOCKED_CAPACITY') AND selection_json ? 'paidCheckout')
     THEN RAISE EXCEPTION 'Reconcile the paid renewal first'; END IF;
  SELECT id INTO v_item FROM public.saas_subscription_items WHERE tenant_id=p_tenant_id AND item_code='WORKSPACE'
    AND valid_from<=now() AND NOT terms ? 'replacedByCheckout' ORDER BY valid_from DESC LIMIT 1;
  SELECT * INTO v_trial FROM public.saas_trial_records WHERE tenant_id=p_tenant_id AND
    status IN ('ACTIVE','EXPIRING','EXPIRED','CANCELLED') AND started_at IS NOT NULL ORDER BY created_at DESC LIMIT 1;
  IF p_extend_days>0 AND p_status NOT IN ('ACTIVE','REACTIVATED') THEN RAISE EXCEPTION 'Invalid extension action'; END IF;
  IF p_extend_days>0 AND v_trial.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.saas_trial_policies
    WHERE id='DEFAULT' AND allow_extension AND p_extend_days+coalesce((SELECT sum((change_set->>'extendDays')::int)
      FROM public.saas_subscription_changes WHERE tenant_id=p_tenant_id AND change_set->>'trialId'=v_trial.id::text),0)<=max_extension_days)
    THEN RAISE EXCEPTION 'Trial extension policy exceeded'; END IF;
  IF v_sub_id IS NOT NULL THEN
    v_next_until := CASE
      WHEN p_extend_days > 0 THEN greatest(coalesce(v_valid_until, now()), now()) + make_interval(days => p_extend_days)
      ELSE v_valid_until
    END;
    UPDATE public.tenant_subscriptions
      SET status = CASE WHEN v_trial.id IS NOT NULL AND p_status IN ('ACTIVE','REACTIVATED') THEN 'TRIAL' WHEN p_status = 'REACTIVATED' THEN 'ACTIVE' ELSE p_status END,
          valid_until = v_next_until
      WHERE id = v_sub_id;
  END IF;

  UPDATE public.tenants
    SET status = CASE WHEN p_status='CANCELLED' THEN 'SUSPENDED'
          WHEN p_status IN ('ACTIVE','REACTIVATED') AND v_trial.id IS NOT NULL THEN 'TRIAL'
          WHEN p_status='REACTIVATED' THEN 'ACTIVE' ELSE p_status END,
        updated_at = now()
    WHERE id = p_tenant_id;

  IF v_trial.id IS NOT NULL THEN
    UPDATE public.saas_trial_records SET expires_at=v_next_until,
      extension_count=extension_count+(p_extend_days>0)::int,
      last_extended_by=CASE WHEN p_extend_days>0 THEN p_actor_id ELSE last_extended_by END,
      status=CASE WHEN p_status='CANCELLED' THEN 'CANCELLED' WHEN v_next_until>now() THEN 'ACTIVE' ELSE 'EXPIRED' END,
      updated_at=now() WHERE id=v_trial.id;
  END IF;
  -- Only the current generation of pools belongs to this term.
  UPDATE public.saas_subscription_items
    SET terms = terms || jsonb_build_object('lifecycleStatus', p_status, 'lifecycleReason', btrim(p_reason)),
        valid_until = CASE WHEN p_extend_days > 0 THEN v_next_until ELSE valid_until END
    WHERE tenant_id = p_tenant_id AND (id=v_item OR terms->>'workspaceItemId'=v_item::text);

  INSERT INTO public.saas_subscription_changes (request_id, tenant_id, actor_id, change_set, effective_at)
  VALUES (
    gen_random_uuid(), p_tenant_id, p_actor_id,
    jsonb_build_object('kind','lifecycle_override','trialId',v_trial.id,'status',p_status,'extendDays',p_extend_days,'reason',btrim(p_reason)),
    now()
  );

  RETURN jsonb_build_object('status', p_status, 'validUntil', v_next_until);
END $$;

REVOKE ALL ON FUNCTION public.saas_set_lifecycle_status(uuid,uuid,text,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_set_lifecycle_status(uuid,uuid,text,text,integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.saas_commercial_checkout(uuid,uuid,uuid,jsonb),public.saas_request_refund(text,text,bigint,uuid,text),
 public.saas_coupon_transition(),public.saas_checkout_coupon_transition(),public.saas_refund_capacity() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.saas_commercial_checkout(uuid,uuid,uuid,jsonb),public.saas_request_refund(text,text,bigint,uuid,text) TO service_role;
COMMIT;
