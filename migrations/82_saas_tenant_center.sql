-- Requires 81. No enrolment, grants to browser roles, invoices or backfill.
BEGIN;
CREATE INDEX IF NOT EXISTS saas_changes_by_workspace ON public.saas_subscription_changes(tenant_id,created_at);
CREATE INDEX IF NOT EXISTS saas_items_by_workspace ON public.saas_subscription_items(tenant_id,item_code,valid_until);

-- M3 supplies a WORKSPACE item with paid=true, onboarded=true, branchLimit
-- (positive integer or JSON null), planId, months, term and quantities.
CREATE OR REPLACE FUNCTION public.saas_workspace_capacity(t uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object('id',i.id,'users',i.quantity,'start',i.valid_from,'end',i.valid_until,
    'planId',i.terms->'planId','months',i.terms->'months','term',i.terms->'term',
    'quantities',i.terms->'quantities','branchLimit',
    COALESCE((SELECT c.change_set->'limit' FROM public.saas_subscription_changes c
      WHERE c.tenant_id=t AND c.change_set->>'kind'='override' AND c.change_set->>'item'=i.id::text
      ORDER BY c.created_at DESC LIMIT 1), i.terms->'branchLimit'))
  FROM public.saas_subscription_items i WHERE tenant_id=t AND item_code='WORKSPACE'
    AND terms @> '{"paid":true,"onboarded":true}' AND terms ? 'branchLimit'
    AND valid_from<=now() AND valid_until>now()
  ORDER BY valid_from DESC,id DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.saas_check_branch_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid; cap integer; code text;
BEGIN
  IF NEW.is_active IS NOT TRUE THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.is_active IS TRUE AND OLD.tenant_id IS NOT DISTINCT FROM NEW.tenant_id
     AND OLD.tenant_code IS NOT DISTINCT FROM NEW.tenant_code THEN RETURN NEW; END IF;
  SELECT id,tenant_code INTO t,code FROM public.tenants
    WHERE id=NEW.tenant_id OR (NEW.tenant_id IS NULL AND tenant_code=NEW.tenant_code) LIMIT 1;
  IF t IS NULL OR public.saas_workspace_capacity(t) IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(t::text,82));
  cap := (public.saas_workspace_capacity(t)->>'branchLimit')::integer;
  IF cap IS NOT NULL AND (SELECT count(*) FROM public.tenant_branches b
    WHERE b.is_active IS TRUE AND (b.tenant_id=t OR (b.tenant_id IS NULL AND b.tenant_code=code))) > cap THEN
    RAISE EXCEPTION 'Active branch limit reached. Request a branch pack in Subscription & Billing.' USING ERRCODE='P0082';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER saas_branch_capacity AFTER INSERT OR UPDATE OF is_active,tenant_id,tenant_code
  ON public.tenant_branches FOR EACH ROW EXECUTE FUNCTION public.saas_check_branch_capacity();

-- Only verified server actions can call these functions. Activity is append-only.
CREATE OR REPLACE FUNCTION public.saas_center_snapshot(t uuid, since_time timestamptz)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT jsonb_build_object(
   'workspace',public.saas_workspace_capacity(t),
   'branches',(SELECT count(*) FROM public.tenant_branches b WHERE b.is_active IS TRUE
     AND (b.tenant_id=t OR (b.tenant_id IS NULL AND b.tenant_code=(SELECT tenant_code FROM public.tenants WHERE id=t)))),
   'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'code',i.item_code,'quantity',i.quantity,
     'assigned',coalesce((SELECT jsonb_agg(a.user_id) FROM public.saas_license_assignments a
       WHERE a.tenant_id=t AND a.item_id=i.id AND released_at IS NULL),'[]'::jsonb)))
     FROM public.saas_subscription_items i WHERE tenant_id=t AND item_code<>'WORKSPACE'
     AND terms @> '{"paid":true,"onboarded":true,"perUser":true}' AND valid_from<=now() AND valid_until>now()),'[]'::jsonb),
   'history',coalesce((SELECT jsonb_agg(row_to_json(h) ORDER BY h.created_at DESC) FROM (
     SELECT request_id,actor_id,change_set,created_at FROM public.saas_subscription_changes
     WHERE tenant_id=t AND created_at>since_time ORDER BY created_at DESC LIMIT 200
   ) h),'[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.saas_center_older(t uuid, before_time timestamptz)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce(jsonb_agg(row_to_json(h) ORDER BY h.created_at DESC),'[]'::jsonb) FROM (
    SELECT request_id,actor_id,change_set,created_at FROM public.saas_subscription_changes
    WHERE tenant_id=t AND created_at<before_time ORDER BY created_at DESC LIMIT 200
  ) h
$$;

CREATE OR REPLACE FUNCTION public.saas_center_change(t uuid, actor uuid, req uuid, change jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE k text:=change->>'kind'; item public.saas_subscription_items%ROWTYPE;
  existing public.saas_subscription_changes%ROWTYPE; target uuid; workspace jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(t::text,82));
  SELECT * INTO existing FROM public.saas_subscription_changes WHERE request_id=req;
  IF FOUND THEN
    IF existing.tenant_id=t AND existing.actor_id=actor AND existing.change_set=change THEN RETURN; END IF;
    RAISE EXCEPTION 'Request ID conflict';
  END IF;
  workspace:=public.saas_workspace_capacity(t);
  IF k IN ('assign','release','transfer') THEN
    SELECT * INTO item FROM public.saas_subscription_items WHERE tenant_id=t AND id=(change->>'item')::uuid
      AND item_code<>'WORKSPACE' AND terms @> '{"paid":true,"onboarded":true,"perUser":true}'
      AND valid_from<=now() AND valid_until>now() FOR UPDATE;
    IF NOT FOUND OR workspace IS NULL THEN RAISE EXCEPTION 'Active paid licence required'; END IF;
    IF k IN ('release','transfer') THEN
      UPDATE public.saas_license_assignments SET released_at=clock_timestamp()
        WHERE tenant_id=t AND item_id=item.id AND user_id=(change->>'from')::uuid AND released_at IS NULL;
      IF NOT FOUND THEN RAISE EXCEPTION 'Assignment has changed'; END IF;
    END IF;
    IF k IN ('assign','transfer') THEN
      target:=(change->>'to')::uuid;
      PERFORM 1 FROM public.user_roles WHERE user_id=target AND tenant_id=t AND is_approved IS TRUE
        AND lower(trim(role))<>'customer' AND lower(trim(coalesce(emp_status,''))) NOT IN ('inactive','terminated','resigned','hold') FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Select an active workspace employee'; END IF;
      IF (SELECT count(*) FROM public.saas_license_assignments WHERE item_id=item.id AND released_at IS NULL)>=item.quantity
        THEN RAISE EXCEPTION 'No licence available'; END IF;
      IF EXISTS(SELECT 1 FROM public.saas_license_assignments a JOIN public.saas_subscription_items i ON i.id=a.item_id
        WHERE a.tenant_id=t AND a.user_id=target AND released_at IS NULL AND i.item_code=item.item_code
        AND i.valid_from<=now() AND i.valid_until>now()) THEN RAISE EXCEPTION 'Employee already assigned'; END IF;
      INSERT INTO public.saas_license_assignments(tenant_id,item_id,user_id,assigned_at) VALUES(t,item.id,target,clock_timestamp());
    END IF;
  ELSIF k='override' THEN
    IF workspace IS NULL OR workspace->>'id' IS DISTINCT FROM change->>'item' OR
       coalesce((change->>'limit')::integer,0) NOT BETWEEN 1 AND 100000 THEN RAISE EXCEPTION 'Check current branch capacity'; END IF;
  ELSIF k='review' THEN
    IF NOT EXISTS(SELECT 1 FROM public.saas_subscription_changes WHERE tenant_id=t
      AND request_id=(change->>'request')::uuid AND change_set->>'kind' IN ('submit','request_self'))
      OR EXISTS(SELECT 1 FROM public.saas_subscription_changes WHERE tenant_id=t AND change_set->>'request'=change->>'request')
      THEN RAISE EXCEPTION 'Request unavailable or already reviewed'; END IF;
  ELSIF k IN ('quote','submit') THEN
    IF (change->>'revision')::bigint IS DISTINCT FROM (SELECT max(revision) FROM public.saas_plan_versions
        WHERE operation='publish' AND effective_at<=now()) OR change->>'workspace' IS DISTINCT FROM workspace->>'id'
      THEN RAISE EXCEPTION 'Pricing has changed. Review your quote again.'; END IF;
  ELSIF k IS DISTINCT FROM 'request_self' THEN RAISE EXCEPTION 'Unknown change'; END IF;
  INSERT INTO public.saas_subscription_changes(request_id,tenant_id,actor_id,change_set,effective_at,created_at)
    VALUES(req,t,actor,change,now(),clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION public.saas_workspace_capacity(uuid),public.saas_check_branch_capacity(),
  public.saas_center_older(uuid,timestamptz),
  public.saas_center_snapshot(uuid,timestamptz),public.saas_center_change(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.saas_center_older(uuid,timestamptz),public.saas_center_snapshot(uuid,timestamptz),
  public.saas_center_change(uuid,uuid,uuid,jsonb) TO service_role;
COMMIT;
