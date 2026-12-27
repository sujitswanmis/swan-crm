-- ============================================================================
-- MIGRATION 84: M3 — Subscription Lifecycle Automation & Usage-Based Billing
-- Requires: migration 83_saas_m3_checkout_invoices_activation.sql
-- All usage rates start DISABLED (is_enabled=false) until commercially approved.
-- Additive only. Zero mutation of existing tenant data, roles or softphone/AI/GPS.
-- ============================================================================
BEGIN;

-- 1. Configurable Subscription Lifecycle Policy (Master Admin Editable)
CREATE TABLE IF NOT EXISTS public.saas_lifecycle_policies (
  id text PRIMARY KEY DEFAULT 'DEFAULT' CHECK (id = 'DEFAULT'),
  grace_period_days integer NOT NULL DEFAULT 7 CHECK (grace_period_days >= 0 AND grace_period_days <= 90),
  reminder_offsets_days integer[] NOT NULL DEFAULT ARRAY[30,15,7,3,1,0,-3,-7],
  auto_generate_renewal_days_before integer NOT NULL DEFAULT 7 CHECK (auto_generate_renewal_days_before >= 1 AND auto_generate_renewal_days_before <= 60),
  payment_due_days integer NOT NULL DEFAULT 7 CHECK (payment_due_days >= 1 AND payment_due_days <= 60),
  max_temp_extension_days integer NOT NULL DEFAULT 15 CHECK (max_temp_extension_days >= 1 AND max_temp_extension_days <= 90),
  auto_renewal_enabled boolean NOT NULL DEFAULT false,
  reminder_notifications_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.saas_lifecycle_policies (id) VALUES ('DEFAULT') ON CONFLICT (id) DO NOTHING;

-- 2. Deduplicated Renewal & Expiry Reminder Log
CREATE TABLE IF NOT EXISTS public.saas_renewal_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  cycle_expiry_date date NOT NULL,
  offset_days integer NOT NULL,
  channel text NOT NULL CHECK (channel IN ('IN_APP','EMAIL','WHATSAPP','SMS','LOG_ONLY')),
  status text NOT NULL DEFAULT 'LOGGED' CHECK (status IN ('LOGGED','SENT','SKIPPED','FAILED')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, cycle_expiry_date, offset_days, channel)
);

CREATE INDEX IF NOT EXISTS idx_saas_reminders_tenant_created
  ON public.saas_renewal_reminders (tenant_id, created_at DESC);

-- 3. Explicit Auto-Renewal Consent & Mandate Registry (Zero Silent Debits)
CREATE TABLE IF NOT EXISTS public.saas_auto_renewal_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  consented boolean NOT NULL DEFAULT false,
  mandate_provider text CHECK (mandate_provider IN ('CASHFREE_SUBSCRIPTIONS','NONE')),
  mandate_ref text,
  max_amount_paise bigint CHECK (max_amount_paise IS NULL OR max_amount_paise >= 0),
  consented_by uuid,
  consented_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id)
);

-- 4. Usage-Based Billing Rate Card (All Unconfirmed Rates Disabled By Default)
CREATE TABLE IF NOT EXISTS public.saas_usage_rates (
  service_code text PRIMARY KEY CHECK (service_code IN (
    'CLOUD_CALLING_MIN','WHATSAPP_CONVERSATION','AI_CHAT_1K_TOKENS',
    'AI_VOICE_MIN','SMS_SEGMENT','EMAIL_SENT','STORAGE_GB_MONTH'
  )),
  display_name text NOT NULL,
  unit_label text NOT NULL,
  included_monthly_quota numeric(14,2) NOT NULL DEFAULT 0 CHECK (included_monthly_quota >= 0),
  provider_cost_paise bigint NOT NULL DEFAULT 0 CHECK (provider_cost_paise >= 0),
  selling_price_paise bigint NOT NULL DEFAULT 0 CHECK (selling_price_paise >= 0),
  is_enabled boolean NOT NULL DEFAULT false,
  notes text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.saas_usage_rates (service_code, display_name, unit_label, is_enabled, notes)
VALUES
  ('CLOUD_CALLING_MIN', 'Cloud Calling Minutes', 'minute', false, 'Rate pending commercial approval. Disabled until configured.'),
  ('WHATSAPP_CONVERSATION', 'WhatsApp Official Messages', 'conversation', false, 'Meta rate pending approval. Disabled until configured.'),
  ('AI_CHAT_1K_TOKENS', 'AI Chat Token Usage', '1K tokens', false, 'LLM provider rate pending approval. Disabled until configured.'),
  ('AI_VOICE_MIN', 'AI Voice Call Center Minutes', 'minute', false, 'Voice AI rate pending approval. Disabled until configured.'),
  ('SMS_SEGMENT', 'Transactional / Promo SMS', 'segment', false, 'DLT/SMS provider rate pending approval. Disabled until configured.'),
  ('EMAIL_SENT', 'Platform Email Relay', 'email', false, 'SMTP/relay rate pending approval. Disabled until configured.'),
  ('STORAGE_GB_MONTH', 'Additional Storage', 'GB / month', false, 'Storage rate pending approval. Disabled until configured.')
ON CONFLICT (service_code) DO NOTHING;

-- 5. Prepaid Usage Wallets & Immutable Transaction Ledger (Integer Paise)
CREATE TABLE IF NOT EXISTS public.saas_usage_wallets (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id),
  balance_paise bigint NOT NULL DEFAULT 0,
  low_balance_threshold_paise bigint NOT NULL DEFAULT 50000 CHECK (low_balance_threshold_paise >= 0),
  hard_stop_enabled boolean NOT NULL DEFAULT true,
  monthly_cap_paise bigint CHECK (monthly_cap_paise IS NULL OR monthly_cap_paise >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saas_usage_wallet_txns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  source_ref text NOT NULL,
  txn_type text NOT NULL CHECK (txn_type IN ('TOPUP','USAGE_DEBIT','REFUND_CREDIT','MANUAL_ADJUSTMENT','REVERSAL')),
  service_code text,
  units numeric(14,4),
  provider_cost_paise bigint NOT NULL DEFAULT 0,
  amount_paise bigint NOT NULL CHECK (amount_paise <> 0),
  balance_after_paise bigint NOT NULL,
  checkout_id uuid REFERENCES public.saas_checkouts(id),
  reason text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_ref)
);

CREATE INDEX IF NOT EXISTS idx_saas_wallet_txns_tenant_created
  ON public.saas_usage_wallet_txns (tenant_id, created_at DESC);

-- 6. Strict RLS Lockdown
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'saas_lifecycle_policies','saas_renewal_reminders','saas_auto_renewal_consents',
    'saas_usage_rates','saas_usage_wallets','saas_usage_wallet_txns'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', tbl);
  END LOOP;
END $$;

GRANT SELECT ON public.saas_lifecycle_policies, public.saas_renewal_reminders,
  public.saas_auto_renewal_consents, public.saas_usage_rates,
  public.saas_usage_wallets, public.saas_usage_wallet_txns TO service_role;
GRANT INSERT, UPDATE ON public.saas_lifecycle_policies, public.saas_renewal_reminders,
  public.saas_auto_renewal_consents, public.saas_usage_rates TO service_role;

-- 7. Atomic Wallet Ledger Entry RPC (Prevents Duplicate Usage Charges & Race Conditions)
CREATE OR REPLACE FUNCTION public.saas_record_usage_wallet_txn(
  p_tenant_id uuid,
  p_source_ref text,
  p_txn_type text,
  p_amount_paise bigint,
  p_reason text,
  p_actor_id uuid DEFAULT NULL,
  p_service_code text DEFAULT NULL,
  p_units numeric DEFAULT NULL,
  p_provider_cost_paise bigint DEFAULT 0,
  p_checkout_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_existing public.saas_usage_wallet_txns%ROWTYPE;
  v_wallet public.saas_usage_wallets%ROWTYPE;
  v_next_balance bigint;
BEGIN
  IF length(btrim(coalesce(p_source_ref,''))) = 0 THEN
    RAISE EXCEPTION 'Unique source_ref is required.';
  END IF;
  IF p_amount_paise = 0 THEN
    RAISE EXCEPTION 'Wallet transaction amount cannot be zero.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text, 84));
  SELECT * INTO v_existing FROM public.saas_usage_wallet_txns
    WHERE tenant_id = p_tenant_id AND source_ref = p_source_ref;
  IF FOUND THEN
    RETURN jsonb_build_object('duplicate', true, 'txn', to_jsonb(v_existing));
  END IF;

  INSERT INTO public.saas_usage_wallets (tenant_id) VALUES (p_tenant_id) ON CONFLICT (tenant_id) DO NOTHING;
  SELECT * INTO STRICT v_wallet FROM public.saas_usage_wallets WHERE tenant_id = p_tenant_id FOR UPDATE;
  v_next_balance := v_wallet.balance_paise + p_amount_paise;
  IF p_txn_type = 'USAGE_DEBIT' AND v_wallet.hard_stop_enabled AND v_next_balance < 0 THEN
    RAISE EXCEPTION 'Insufficient prepaid usage balance (available % paise).', v_wallet.balance_paise;
  END IF;

  UPDATE public.saas_usage_wallets SET balance_paise = v_next_balance, updated_at = now()
    WHERE tenant_id = p_tenant_id;

  INSERT INTO public.saas_usage_wallet_txns (
    tenant_id, source_ref, txn_type, service_code, units, provider_cost_paise,
    amount_paise, balance_after_paise, checkout_id, reason, created_by
  ) VALUES (
    p_tenant_id, p_source_ref, p_txn_type, p_service_code, p_units, coalesce(p_provider_cost_paise, 0),
    p_amount_paise, v_next_balance, p_checkout_id, btrim(coalesce(p_reason, p_txn_type)), p_actor_id
  ) RETURNING * INTO v_existing;

  -- Also append metered usage to M1 saas_usage_ledger when debiting units
  IF p_txn_type = 'USAGE_DEBIT' AND p_service_code IS NOT NULL AND p_units IS NOT NULL THEN
    INSERT INTO public.saas_usage_ledger (tenant_id, source_ref, feature_code, units, occurred_at)
      VALUES (p_tenant_id, p_source_ref, p_service_code, greatest(0, p_units), now())
      ON CONFLICT (tenant_id, source_ref, feature_code) DO NOTHING;
  END IF;

  RETURN jsonb_build_object('duplicate', false, 'txn', to_jsonb(v_existing), 'balance_paise', v_next_balance);
END $$;

REVOKE ALL ON FUNCTION public.saas_record_usage_wallet_txn(uuid,text,text,bigint,text,uuid,text,numeric,bigint,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_record_usage_wallet_txn(uuid,text,text,bigint,text,uuid,text,numeric,bigint,uuid)
  TO service_role;


-- A scheduled reduction alone is never proof of payment. Only apply the
-- immutable workspace payload of a verified checkout at its paid boundary.
CREATE OR REPLACE FUNCTION public.saas_apply_due_term(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  job public.saas_scheduled_changes%ROWTYPE;
  paid public.saas_checkouts%ROWTYPE;
  invoice text;
  outcome text := 'APPLIED';
  note text;
BEGIN
  SELECT * INTO STRICT job FROM public.saas_scheduled_changes WHERE id=p_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(job.tenant_id::text,83));
  SELECT * INTO STRICT job FROM public.saas_scheduled_changes WHERE id=p_id FOR UPDATE;
  IF job.status NOT IN ('SCHEDULED','BLOCKED_CAPACITY') OR job.effective_at>now() THEN RETURN job.status; END IF;
  SELECT * INTO paid FROM public.saas_checkouts c
    WHERE c.tenant_id=job.tenant_id AND c.status='ACTIVATED' AND c.term_start_ist=job.effective_at
    AND c.workspace_payload_json->>'previousItem'=job.workspace_item_id::text
    AND c.id::text=job.selection_json->>'paidCheckout';
  IF NOT FOUND THEN
    outcome:='FAILED'; note:='Renewal payment required. Existing data preserved.';
  ELSE
    SELECT doc_number INTO STRICT invoice FROM public.saas_billing_documents WHERE id=paid.paid_invoice_doc_id;
    BEGIN
      PERFORM public.saas_project_paid_term(paid,invoice);
      note:='Renewal applied from '||invoice;
    EXCEPTION WHEN raise_exception THEN
      outcome:='BLOCKED_CAPACITY'; note:=SQLERRM;
    END;
  END IF;
  UPDATE public.saas_scheduled_changes SET status=outcome, resolution_note=note, updated_at=now(),
    applied_at=CASE WHEN outcome='APPLIED' THEN now() END WHERE id=p_id;
  RETURN outcome;
END $$;

-- Reserve one gateway order for the quote. Concurrent submissions receive
-- the same persisted merchant ID. A cancelled or stale quote cannot pay.
CREATE OR REPLACE FUNCTION public.saas_claim_gateway_checkout(p_id uuid,p_tenant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.saas_checkouts%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text,83));
  SELECT * INTO STRICT c FROM public.saas_checkouts WHERE id=p_id AND tenant_id=p_tenant FOR UPDATE;
  IF c.status NOT IN ('QUOTED','PAYMENT_PENDING') OR c.expires_at<=now()
    OR c.catalog_revision IS DISTINCT FROM (SELECT max(revision) FROM public.saas_plan_versions WHERE operation='publish' AND effective_at<=now())
    OR (c.purchase_kind<>'WALLET_TOPUP' AND (c.workspace_payload_json->>'previousItem' IS DISTINCT FROM public.saas_workspace_capacity(p_tenant)->>'id'
      OR EXISTS(SELECT 1 FROM public.saas_scheduled_changes WHERE tenant_id=p_tenant AND selection_json ? 'paidCheckout' AND status IN ('SCHEDULED','BLOCKED_CAPACITY'))))
    THEN RAISE EXCEPTION 'Subscription or quote changed. Refresh checkout.'; END IF;
  IF EXISTS(SELECT 1 FROM public.saas_checkouts WHERE tenant_id=p_tenant AND id<>p_id
    AND status='PAYMENT_PENDING' AND expires_at>now()) THEN RAISE EXCEPTION 'Finish the pending payment first.'; END IF;
  UPDATE public.saas_checkouts SET status='PAYMENT_PENDING',updated_at=now() WHERE id=p_id;
END $$;

-- Record confirmed gateway refunds, or a documented external refund.
-- Never initiate a payout. Partial refunds use cumulative tax allocation.
CREATE OR REPLACE FUNCTION public.saas_record_refund(p_checkout uuid,p_order text,p_ref text,p_amount bigint,
  p_actor uuid,p_reason text,p_gateway jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  c public.saas_checkouts%ROWTYPE;
  d public.saas_billing_documents%ROWTYPE;
  prior public.saas_refunds%ROWTYPE;
  gw uuid;
  previous bigint;
  doc record;
  kind text;
  credit uuid;
  receipt uuid;
  cg bigint; sg bigint; ig bigint; ro bigint;
BEGIN
  IF p_gateway IS NOT NULL THEN
    SELECT id,checkout_id,created_by INTO STRICT gw,p_checkout,p_actor FROM public.payment_gateway_orders
      WHERE merchant_order_id=p_order AND status='PAID' AND checkout_id IS NOT NULL;
  END IF;
  SELECT * INTO STRICT c FROM public.saas_checkouts WHERE id=p_checkout AND status='ACTIVATED' FOR UPDATE;
  IF nullif(trim(p_ref),'') IS NULL OR p_amount IS NULL OR p_amount<=0 OR length(trim(coalesce(p_reason,'')))<5
    OR p_actor IS NULL THEN RAISE EXCEPTION 'Invalid refund details'; END IF;
  SELECT * INTO prior FROM public.saas_refunds WHERE refund_id=p_ref;
  IF FOUND THEN
    IF prior.checkout_id IS DISTINCT FROM c.id OR prior.refund_amount_paise<>p_amount THEN RAISE EXCEPTION 'Refund reference conflict'; END IF;
    IF prior.status='SUCCESS' THEN RETURN prior.refund_doc_id; END IF;
  END IF;
  SELECT coalesce(sum(refund_amount_paise),0) INTO previous FROM public.saas_refunds WHERE checkout_id=c.id AND status='SUCCESS';
  IF previous+p_amount>c.total_paise THEN RAISE EXCEPTION 'Refund exceeds payment'; END IF;
  SELECT * INTO STRICT d FROM public.saas_billing_documents WHERE id=c.paid_invoice_doc_id;
  cg:=round(d.cgst_paise::numeric*(previous+p_amount)/c.total_paise)-round(d.cgst_paise::numeric*previous/c.total_paise);
  sg:=round(d.sgst_paise::numeric*(previous+p_amount)/c.total_paise)-round(d.sgst_paise::numeric*previous/c.total_paise);
  ig:=round(d.igst_paise::numeric*(previous+p_amount)/c.total_paise)-round(d.igst_paise::numeric*previous/c.total_paise);
  ro:=round(d.round_off_paise::numeric*(previous+p_amount)/c.total_paise)-round(d.round_off_paise::numeric*previous/c.total_paise);
  FOREACH kind IN ARRAY ARRAY['CREDIT_NOTE','REFUND_RECORD'] LOOP
    SELECT * INTO doc FROM public.saas_next_doc_number(kind);
    INSERT INTO public.saas_billing_documents(tenant_id,checkout_id,reference_doc_id,doc_type,fy_code,doc_number,status,
      buyer_type,gst_mode,gst_rate,place_of_supply_state,hsn_sac,subtotal_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,
      round_off_paise,total_paise,payment_reference,seller_snapshot,buyer_snapshot,line_items_json,notes,issued_by)
    VALUES(c.tenant_id,c.id,d.id,kind,doc.fy_code,doc.doc_number,'ADJUSTED',d.buyer_type,d.gst_mode,d.gst_rate,
      d.place_of_supply_state,d.hsn_sac,p_amount-cg-sg-ig-ro,p_amount-cg-sg-ig-ro,cg,sg,ig,ro,p_amount,p_ref,
      d.seller_snapshot,d.buyer_snapshot,jsonb_build_array(jsonb_build_object('label','Refund against '||d.doc_number,
      'quantity',1,'amountPaise',p_amount-cg-sg-ig-ro)),p_reason,p_actor) RETURNING id INTO receipt;
    IF kind='CREDIT_NOTE' THEN credit:=receipt; END IF;
  END LOOP;
  INSERT INTO public.saas_refunds(tenant_id,checkout_id,gateway_order_id,invoice_doc_id,credit_note_doc_id,refund_doc_id,
    refund_id,cf_refund_id,refund_amount_paise,status,refund_mode,reason,requested_by,processed_by,gateway_payload)
  VALUES(c.tenant_id,c.id,gw,d.id,credit,receipt,p_ref,p_gateway->>'cf_refund_id',p_amount,'SUCCESS',
    CASE WHEN gw IS NULL THEN 'BANK_TRANSFER' ELSE 'GATEWAY' END,p_reason,p_actor,p_actor,p_gateway)
  ON CONFLICT(refund_id) DO UPDATE SET status='SUCCESS',credit_note_doc_id=credit,refund_doc_id=receipt,
    processed_by=p_actor,gateway_payload=p_gateway,updated_at=now() WHERE saas_refunds.checkout_id=c.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund conflict'; END IF;
  IF gw IS NOT NULL THEN UPDATE public.payment_gateway_orders SET refunded_paise=refunded_paise+p_amount,updated_at=now() WHERE id=gw; END IF;
  IF c.purchase_kind='WALLET_TOPUP' THEN
    PERFORM public.saas_record_usage_wallet_txn(c.tenant_id,'REFUND:'||p_ref,'REVERSAL',
      -(round(c.usage_paise::numeric*(previous+p_amount)/c.total_paise)-round(c.usage_paise::numeric*previous/c.total_paise))::bigint,
      p_reason,p_actor,NULL,NULL,0::bigint,c.id);
  END IF;
  RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION public.saas_claim_gateway_checkout(uuid,uuid),public.saas_apply_due_term(uuid),
  public.saas_record_refund(uuid,text,text,bigint,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.saas_claim_gateway_checkout(uuid,uuid),public.saas_apply_due_term(uuid),
  public.saas_record_refund(uuid,text,text,bigint,uuid,text,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.saas_checkout_usage(t uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT jsonb_build_object(
    'users',(SELECT count(*) FROM public.user_roles u WHERE u.tenant_id=t AND is_approved IS TRUE
      AND lower(trim(role))<>'customer' AND lower(trim(coalesce(emp_status,''))) NOT IN ('inactive','terminated','resigned','hold')),
    'branches',(SELECT count(*) FROM public.tenant_branches b WHERE is_active IS TRUE AND
      (b.tenant_id=t OR (b.tenant_id IS NULL AND b.tenant_code=(SELECT tenant_code FROM public.tenants WHERE id=t)))),
    'future',EXISTS(SELECT 1 FROM public.saas_scheduled_changes WHERE tenant_id=t AND status IN ('SCHEDULED','BLOCKED_CAPACITY')
      AND selection_json ? 'paidCheckout'),
    'legacyUntil',(SELECT max(valid_until) FROM public.tenant_subscriptions WHERE tenant_id=t AND valid_until>now() AND status='ACTIVE')
  )
$$;
REVOKE ALL ON FUNCTION public.saas_checkout_usage(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.saas_checkout_usage(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.saas_update_refund_status(p_order text,p_ref text,p_gateway jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 UPDATE public.saas_refunds r SET gateway_payload=p_gateway,updated_at=now(),
   status=CASE upper(p_gateway->>'refund_status') WHEN 'CANCELLED' THEN 'CANCELLED'
     WHEN 'FAILED' THEN 'FAILED' ELSE 'PENDING' END
 FROM public.payment_gateway_orders g WHERE g.id=r.gateway_order_id AND g.merchant_order_id=p_order
   AND r.refund_id=p_ref AND r.status IN ('REQUESTED','PENDING')
$$;
REVOKE ALL ON FUNCTION public.saas_update_refund_status(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.saas_update_refund_status(text,text,jsonb) TO service_role;
COMMIT;
