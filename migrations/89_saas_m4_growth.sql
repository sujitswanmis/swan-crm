-- Forward migration after 88. Legacy workspace requests have no commercial selection.
BEGIN;
ALTER TABLE public.saas_workspace_requests ADD COLUMN IF NOT EXISTS commercial jsonb;
ALTER TABLE public.saas_terms_acceptances ADD COLUMN IF NOT EXISTS signup_request_id uuid REFERENCES public.saas_workspace_requests;
CREATE UNIQUE INDEX IF NOT EXISTS saas_terms_request_once ON public.saas_terms_acceptances(signup_request_id);
CREATE UNIQUE INDEX IF NOT EXISTS saas_trial_request_once ON public.saas_trial_records(signup_request_id);
CREATE UNIQUE INDEX IF NOT EXISTS saas_quote_order_once ON public.saas_workspace_requests((commercial->>'quoteId'))
  WHERE status<>'REJECTED' AND commercial->>'quoteId' IS NOT NULL;

CREATE OR REPLACE FUNCTION public.saas_track_registration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m jsonb:=NEW.commercial; trial boolean:=m->>'intent'='trial'; policy public.saas_trial_policies%ROWTYPE;
  t uuid:=NEW.approved_tenant_id; end_at timestamptz;
BEGIN
  IF m IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    IF (m->'termsAccepted') IS DISTINCT FROM 'true'::jsonb OR m->>'intent' NOT IN ('trial','buy')
      THEN RAISE EXCEPTION 'Consent and purchase intent required'; END IF;
    IF m->>'quoteId' IS NOT NULL THEN
      PERFORM 1 FROM public.saas_sales_quotations WHERE id=(m->>'quoteId')::uuid AND valid_until>now()
        AND status='ACCEPTED' AND selection_json=m->'selection' FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Request a current quotation'; END IF;
    END IF;
    INSERT INTO public.saas_terms_acceptances(signup_request_id,email_hash,terms_version,privacy_version,analytics_consent,accepted_ip)
      VALUES(NEW.id,m->>'emailHash','2026-12-v1','2026-12-v1',coalesce((m->>'consent')::boolean,false),NEW.ip_address);
    IF trial THEN
      SELECT * INTO STRICT policy FROM public.saas_trial_policies WHERE id='DEFAULT' FOR SHARE;
      IF NOT policy.trial_enabled OR policy.require_payment_method OR NEW.trial_days>policy.duration_days OR NEW.requested_seats>policy.max_users
        OR NOT (m->'selection'->>'planId'=ANY(policy.eligible_plan_ids)) THEN RAISE EXCEPTION 'Review trial policy'; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(m->>'emailHash',89));
      IF policy.prevent_repeat_per_email_hash AND EXISTS(SELECT 1 FROM public.saas_trial_records WHERE email_hash=m->>'emailHash'
        AND (started_at IS NOT NULL OR status<>'CANCELLED')) THEN RAISE EXCEPTION 'This trial has already been requested'; END IF;
      INSERT INTO public.saas_trial_records(signup_request_id,email_hash,mobile_hash,plan_id,status,duration_days,max_users,max_branches)
        VALUES(NEW.id,m->>'emailHash',m->>'mobileHash',m->'selection'->>'planId','VERIFIED',NEW.trial_days,NEW.requested_seats,policy.max_branches);
    END IF;
    IF (m->>'consent')::boolean THEN
      INSERT INTO public.saas_funnel_events(event_name,plan_id,source,meta_json) VALUES ('SIGNUP_COMPLETED',m->'selection'->>'planId','workspace',jsonb_build_object('months',m->'selection'->'months'));
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status<>'PENDING_APPROVAL' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;
    IF NEW.status='REJECTED' THEN
      UPDATE public.saas_trial_records SET status='CANCELLED',updated_at=now() WHERE signup_request_id=NEW.id;
    ELSIF NEW.status='APPROVED' THEN
      UPDATE public.saas_terms_acceptances SET tenant_id=t WHERE signup_request_id=NEW.id;
      IF trial THEN
        SELECT valid_until INTO STRICT end_at FROM public.tenant_subscriptions WHERE tenant_id=t ORDER BY created_at DESC LIMIT 1;
        UPDATE public.saas_trial_records SET tenant_id=t,status='ACTIVE',started_at=now(),expires_at=end_at,
          duration_days=NEW.approved_trial_days,max_users=NEW.approved_seats,updated_at=now() WHERE signup_request_id=NEW.id;
        IF (m->>'consent')::boolean THEN
          INSERT INTO public.saas_funnel_events(event_name,tenant_id,plan_id,meta_json) VALUES ('TRIAL_STARTED',t,m->'selection'->>'planId',jsonb_build_object('months',m->'selection'->'months'));
        END IF;
      END IF;
      UPDATE public.saas_sales_quotations SET tenant_id=t WHERE id=(m->>'quoteId')::uuid;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_track_registration AFTER INSERT OR UPDATE OF status ON public.saas_workspace_requests
  FOR EACH ROW EXECUTE FUNCTION public.saas_track_registration();

CREATE OR REPLACE FUNCTION public.saas_check_branch_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid; cap integer; code text;
BEGIN
  IF NEW.is_active IS NOT TRUE THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.is_active IS TRUE AND OLD.tenant_id IS NOT DISTINCT FROM NEW.tenant_id
     AND OLD.tenant_code IS NOT DISTINCT FROM NEW.tenant_code THEN RETURN NEW; END IF;
  SELECT id,tenant_code INTO t,code FROM public.tenants
    WHERE id=NEW.tenant_id OR (NEW.tenant_id IS NULL AND tenant_code=NEW.tenant_code) LIMIT 1;
  IF t IS NULL THEN RETURN NEW; END IF;
  IF public.saas_workspace_capacity(t) IS NULL THEN
    SELECT max_branches INTO cap FROM public.saas_trial_records WHERE tenant_id=t AND status IN ('ACTIVE','EXPIRING') AND expires_at>now() LIMIT 1;
    IF cap IS NULL THEN RETURN NEW; END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(t::text,82));
  cap := coalesce(cap,(public.saas_workspace_capacity(t)->>'branchLimit')::integer);
  IF cap IS NOT NULL AND (SELECT count(*) FROM public.tenant_branches b
    WHERE b.is_active IS TRUE AND (b.tenant_id=t OR (b.tenant_id IS NULL AND b.tenant_code=code))) > cap THEN
    RAISE EXCEPTION 'Active branch limit reached. Request a branch pack in Subscription & Billing.' USING ERRCODE='P0082';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.saas_growth_checkout() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m jsonb; buyer_email text; settings public.saas_referral_settings%ROWTYPE; partner public.saas_partners%ROWTYPE;
  reward bigint; base bigint:=greatest(0,NEW.taxable_paise-NEW.setup_paise-NEW.usage_paise); recurring boolean;
BEGIN
  IF NEW.purchase_kind='WALLET_TOPUP' THEN RETURN NEW; END IF;
  SELECT commercial,admin_email INTO m,buyer_email FROM public.saas_workspace_requests WHERE approved_tenant_id=NEW.tenant_id AND status='APPROVED' LIMIT 1;
  IF m IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    IF (m->>'consent')::boolean THEN
      INSERT INTO public.saas_funnel_events(tenant_id,event_name,plan_id,meta_json) VALUES(NEW.tenant_id,'CHECKOUT_INITIATED',NEW.selection_json->>'planId',jsonb_build_object('months',NEW.selection_json->'months'));
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status<>'ACTIVATED' OR OLD.status='ACTIVATED' THEN RETURN NEW; END IF;
  UPDATE public.saas_trial_records SET status='CONVERTED',converted_at=now(),converted_checkout_id=NEW.id,updated_at=now()
    WHERE tenant_id=NEW.tenant_id AND status IN ('ACTIVE','EXPIRING','EXPIRED');
  UPDATE public.saas_sales_enquiries SET stage='CONVERTED',converted_tenant_id=NEW.tenant_id,updated_at=now()
    WHERE id=(SELECT enquiry_id FROM public.saas_sales_quotations WHERE id=(m->>'quoteId')::uuid AND tenant_id=NEW.tenant_id);
  IF (m->>'consent')::boolean THEN
    INSERT INTO public.saas_funnel_events(tenant_id,event_name,plan_id,meta_json)
      VALUES(NEW.tenant_id,'PAYMENT_COMPLETED',NEW.selection_json->>'planId',jsonb_build_object('months',NEW.selection_json->'months')),
        (NEW.tenant_id,CASE WHEN NEW.purchase_kind='RENEWAL' THEN 'RENEWAL_COMPLETED' ELSE 'SUBSCRIPTION_ACTIVATED' END,NEW.selection_json->>'planId',jsonb_build_object('months',NEW.selection_json->'months'));
  END IF;
  SELECT * INTO settings FROM public.saas_referral_settings WHERE id='DEFAULT' AND program_enabled;
  IF NOT FOUND OR base=0 THEN RETURN NEW; END IF;
  SELECT p.* INTO partner FROM public.saas_partners p JOIN public.saas_referral_codes r ON r.partner_id=p.id
    WHERE r.code=m->>'referralCode' AND r.is_active AND p.status='ACTIVE' AND lower(p.contact_email)<>lower(buyer_email)
      AND (coalesce(cardinality(r.eligible_plan_ids),0)=0 OR NEW.selection_json->>'planId'=ANY(r.eligible_plan_ids));
  IF NOT FOUND THEN RETURN NEW; END IF;
  recurring:=EXISTS(SELECT 1 FROM public.saas_checkouts WHERE tenant_id=NEW.tenant_id AND id<>NEW.id AND status='ACTIVATED' AND purchase_kind<>'WALLET_TOPUP');
  IF recurring AND NOT (settings.recurring_commission_enabled AND partner.recurring_eligible AND NEW.purchase_kind='RENEWAL') THEN RETURN NEW; END IF;
  reward:=least(base,coalesce(nullif(partner.fixed_reward_paise,0),settings.default_fixed_reward_paise)+
    round(base*coalesce(nullif(partner.commission_percent,0),settings.default_commission_percent)/100));
  IF reward>0 THEN
    INSERT INTO public.saas_referral_commissions(partner_id,referral_code,referred_tenant_id,checkout_id,source_ref,base_amount_paise,commission_paise)
      VALUES(partner.id,m->>'referralCode',NEW.tenant_id,NEW.id,'ORDER:'||NEW.id,base,reward) ON CONFLICT(source_ref) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_growth_checkout AFTER INSERT OR UPDATE OF status ON public.saas_checkouts
  FOR EACH ROW EXECUTE FUNCTION public.saas_growth_checkout();
CREATE OR REPLACE FUNCTION public.saas_growth_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.status='SUCCESS' THEN
    UPDATE public.saas_referral_commissions SET status=CASE WHEN paid_at IS NOT NULL OR NEW.refund_amount_paise<
        (SELECT total_paise FROM public.saas_checkouts WHERE id=NEW.checkout_id) THEN 'FRAUD_REVIEW' ELSE 'REVERSED' END,
      notes='Refund '||NEW.refund_id||' — reconcile any payout before closing',updated_at=now()
      WHERE checkout_id=NEW.checkout_id AND status<>'REVERSED';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_growth_return AFTER INSERT OR UPDATE OF status ON public.saas_refunds
  FOR EACH ROW EXECUTE FUNCTION public.saas_growth_return();

CREATE OR REPLACE FUNCTION public.saas_version_quote() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.enquiry_id IS NOT NULL THEN
    PERFORM 1 FROM public.saas_sales_enquiries WHERE id=NEW.enquiry_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.saas_sales_enquiries WHERE id=NEW.enquiry_id AND stage='CONVERTED') THEN
      RAISE EXCEPTION 'Enquiry already converted';
    END IF;
    SELECT quote_code,version_number+1 INTO NEW.quote_code,NEW.version_number FROM public.saas_sales_quotations
      WHERE enquiry_id=NEW.enquiry_id ORDER BY created_at DESC,version_number DESC LIMIT 1;
    IF NOT FOUND THEN NEW.quote_code:='Q-'||NEW.id; NEW.version_number:=1; END IF;
    UPDATE public.saas_sales_quotations SET status='SUPERSEDED' WHERE enquiry_id=NEW.enquiry_id AND status IN ('APPROVED','SENT','ACCEPTED');
    UPDATE public.saas_sales_enquiries SET stage='QUOTATION_SENT',updated_at=now() WHERE id=NEW.enquiry_id;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_version_quote BEFORE INSERT ON public.saas_sales_quotations FOR EACH ROW EXECUTE FUNCTION public.saas_version_quote();
REVOKE ALL ON FUNCTION public.saas_track_registration(),public.saas_growth_checkout(),public.saas_growth_return(),public.saas_version_quote()
  FROM PUBLIC,anon,authenticated;
COMMIT;
