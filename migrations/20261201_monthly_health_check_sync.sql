BEGIN;

CREATE TABLE IF NOT EXISTS public.party_monthly_health_save_receipts (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  party_id uuid NOT NULL,
  evaluation_period text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('audit', 'outcome')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, request_id)
);

ALTER TABLE public.party_monthly_health_save_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_monthly_health_save_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.party_monthly_health_save_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.save_monthly_health_check_sync(
  p_actor uuid, p_request uuid, p_operation text, p_payload jsonb,
  p_compare boolean, p_audit_stamp timestamptz, p_outcome_stamp timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid := (p_payload->>'tenant_id')::uuid;
  v_party uuid := (p_payload->>'party_id')::uuid;
  v_period text := p_payload->>'evaluation_period';
  v_audit public.party_monthly_feedback%ROWTYPE;
  v_outcome public.party_monthly_health_outcomes%ROWTYPE;
  v_receipt public.party_monthly_health_save_receipts%ROWTYPE;
  v_time timestamptz;
BEGIN
  IF p_actor IS NULL OR v_tenant IS NULL OR v_party IS NULL OR v_period IS NULL
     OR p_operation IS NULL OR p_operation NOT IN ('audit', 'outcome') THEN
    RAISE EXCEPTION 'Invalid monthly health save request';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_tenant::text || ':' || v_party::text || ':' || v_period, 0));
  IF p_request IS NOT NULL THEN
    SELECT * INTO v_receipt FROM public.party_monthly_health_save_receipts
    WHERE actor_id = p_actor AND request_id = p_request;
    IF FOUND THEN
      IF (v_receipt.tenant_id, v_receipt.party_id, v_receipt.evaluation_period, v_receipt.operation)
         IS DISTINCT FROM (v_tenant, v_party, v_period, p_operation) THEN
        RETURN jsonb_build_object('success', false, 'conflict', true);
      END IF;
      RETURN jsonb_build_object('success', true, 'replayed', true);
    END IF;
  END IF;

  SELECT * INTO v_audit FROM public.party_monthly_feedback
  WHERE tenant_id = v_tenant AND party_id = v_party AND evaluation_period = v_period
  ORDER BY created_at DESC NULLS LAST, id DESC LIMIT 1 FOR UPDATE;
  SELECT * INTO v_outcome FROM public.party_monthly_health_outcomes
  WHERE tenant_id = v_tenant AND party_id = v_party AND evaluation_period = v_period FOR UPDATE;

  IF p_compare AND (v_audit.created_at IS DISTINCT FROM p_audit_stamp
                     OR v_outcome.updated_at IS DISTINCT FROM p_outcome_stamp) THEN
    RETURN jsonb_build_object('success', false, 'conflict', true);
  END IF;
  IF p_operation = 'outcome' AND v_audit.id IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'conflict', true);
  END IF;
  v_time := clock_timestamp();
  IF p_operation = 'outcome' AND p_payload->>'outcome' = 'CALLBACK_LATER' AND
     (p_payload->>'callback_date')::date < (v_time AT TIME ZONE 'Asia/Kolkata')::date THEN
    RETURN jsonb_build_object('success', false, 'error', 'The callback date has passed. Schedule a new callback.');
  END IF;

  IF p_operation = 'audit' THEN
    IF v_audit.id IS NULL THEN
      INSERT INTO public.party_monthly_feedback (tenant_id, party_id, evaluation_period,
        days_inactive, is_dormant_risk, market_sentiment, rating_order_delivery, rating_product_quality,
        rating_sales_support, rating_account_billing, rating_overall, next_month_demand_plan,
        competitor_schemes, dealer_suggestions, created_at)
      SELECT v_tenant, v_party, v_period, a.days_inactive, a.is_dormant_risk, a.market_sentiment,
        a.rating_order_delivery, a.rating_product_quality, a.rating_sales_support, a.rating_account_billing,
        a.rating_overall, a.next_month_demand_plan, a.competitor_schemes, a.dealer_suggestions, v_time
      FROM jsonb_populate_record(NULL::public.party_monthly_feedback, p_payload) AS a
      RETURNING * INTO v_audit;
    ELSE
      UPDATE public.party_monthly_feedback AS f SET
        days_inactive = a.days_inactive, is_dormant_risk = a.is_dormant_risk, market_sentiment = a.market_sentiment,
        rating_order_delivery = a.rating_order_delivery, rating_product_quality = a.rating_product_quality,
        rating_sales_support = a.rating_sales_support, rating_account_billing = a.rating_account_billing,
        rating_overall = a.rating_overall, next_month_demand_plan = a.next_month_demand_plan,
        competitor_schemes = a.competitor_schemes, dealer_suggestions = a.dealer_suggestions, created_at = v_time
      FROM jsonb_populate_record(NULL::public.party_monthly_feedback, p_payload) AS a
      WHERE f.id = v_audit.id RETURNING f.* INTO v_audit;
    END IF;
  ELSE
    INSERT INTO public.party_monthly_health_outcomes (tenant_id, party_id, evaluation_period,
      outcome, sub_status, callback_date, callback_time_slot, notes, updated_at)
    SELECT v_tenant, v_party, v_period, o.outcome, o.sub_status, o.callback_date, o.callback_time_slot, o.notes, v_time
    FROM jsonb_populate_record(NULL::public.party_monthly_health_outcomes, p_payload) AS o
    ON CONFLICT (tenant_id, evaluation_period, party_id) DO UPDATE SET
      outcome = EXCLUDED.outcome, sub_status = EXCLUDED.sub_status, callback_date = EXCLUDED.callback_date,
      callback_time_slot = EXCLUDED.callback_time_slot, notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
    RETURNING * INTO v_outcome;
  END IF;

  IF p_request IS NOT NULL THEN
    INSERT INTO public.party_monthly_health_save_receipts (actor_id, request_id, tenant_id, party_id, evaluation_period, operation)
    VALUES (p_actor, p_request, v_tenant, v_party, v_period, p_operation);
  END IF;
  IF p_operation = 'audit' THEN
    RETURN jsonb_build_object('success', true, 'audit', to_jsonb(v_audit));
  END IF;
  RETURN jsonb_build_object('success', true, 'outcome', to_jsonb(v_outcome));
END;
$$;

REVOKE ALL ON FUNCTION public.save_monthly_health_check_sync(uuid, uuid, text, jsonb, boolean, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_monthly_health_check_sync(uuid, uuid, text, jsonb, boolean, timestamptz, timestamptz)
  TO service_role;

COMMIT;
