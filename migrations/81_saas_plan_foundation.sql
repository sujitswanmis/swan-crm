-- M1 is a standalone catalog. No tenant, invoice, role or entitlement backfill.
BEGIN;

CREATE TABLE IF NOT EXISTS public.saas_plans (
  plan_code text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.saas_plan_versions (
  revision bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  actor_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('draft','publish')),
  effective_at timestamptz,
  catalog jsonb NOT NULL CHECK (jsonb_typeof(catalog->'plans') = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((operation = 'draft') = (effective_at IS NULL))
);
CREATE TABLE IF NOT EXISTS public.saas_feature_catalog (
  revision bigint NOT NULL REFERENCES public.saas_plan_versions,
  feature_code text NOT NULL,
  monthly_rate integer NOT NULL CHECK (monthly_rate > 0),
  PRIMARY KEY (revision,feature_code)
);
CREATE TABLE IF NOT EXISTS public.saas_plan_features (
  revision bigint NOT NULL,
  plan_code text NOT NULL REFERENCES public.saas_plans,
  feature_code text NOT NULL,
  access_mode text NOT NULL CHECK (access_mode IN ('included','addon','locked','limited','read_only')),
  PRIMARY KEY (revision,plan_code,feature_code),
  FOREIGN KEY (revision,feature_code) REFERENCES public.saas_feature_catalog
);
CREATE TABLE IF NOT EXISTS public.saas_branch_packs (
  revision bigint NOT NULL REFERENCES public.saas_plan_versions,
  pack_code text NOT NULL CHECK (pack_code IN ('1','5','10','25','unlimited')),
  monthly_rate integer NOT NULL CHECK (monthly_rate > 0),
  PRIMARY KEY (revision,pack_code)
);
CREATE TABLE IF NOT EXISTS public.saas_subscription_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  revision bigint NOT NULL REFERENCES public.saas_plan_versions,
  item_code text NOT NULL, quantity integer NOT NULL CHECK (quantity > 0),
  terms jsonb NOT NULL, valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
  CHECK (valid_until > valid_from), UNIQUE (tenant_id,id)
);
CREATE TABLE IF NOT EXISTS public.saas_license_assignments (
  tenant_id uuid NOT NULL, item_id uuid NOT NULL, user_id uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(), released_at timestamptz,
  FOREIGN KEY (tenant_id,item_id) REFERENCES public.saas_subscription_items(tenant_id,id),
  PRIMARY KEY (item_id,user_id,assigned_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS saas_active_license ON public.saas_license_assignments(item_id,user_id) WHERE released_at IS NULL;
CREATE TABLE IF NOT EXISTS public.saas_subscription_changes (
  request_id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  actor_id uuid NOT NULL, change_set jsonb NOT NULL, effective_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.saas_usage_ledger (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id), source_ref text NOT NULL,
  feature_code text NOT NULL, units numeric NOT NULL CHECK (units >= 0),
  occurred_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,source_ref,feature_code)
);
CREATE TABLE IF NOT EXISTS public.saas_subscription_audit (
  revision bigint PRIMARY KEY REFERENCES public.saas_plan_versions,
  actor_id uuid NOT NULL, request_id uuid NOT NULL UNIQUE, operation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE resource text;
BEGIN
  FOREACH resource IN ARRAY ARRAY['saas_plans','saas_plan_versions','saas_plan_features',
    'saas_feature_catalog','saas_branch_packs','saas_subscription_items','saas_license_assignments',
    'saas_subscription_changes','saas_usage_ledger','saas_subscription_audit']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', resource);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', resource);
  END LOOP;
END $$;

GRANT SELECT ON public.saas_plan_versions TO service_role;

-- Only the authenticated Master Admin server action calls this atomic append.
CREATE OR REPLACE FUNCTION public.saas_save_plan_catalog(
  p_actor uuid, p_request uuid, p_expected bigint, p_operation text,
  p_catalog jsonb, p_effective timestamptz
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  previous public.saas_plan_versions%ROWTYPE;
  next_revision bigint;
BEGIN
  LOCK TABLE public.saas_plan_versions IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO previous FROM public.saas_plan_versions WHERE request_id=p_request;
  IF FOUND THEN
    IF previous.actor_id IS DISTINCT FROM p_actor OR previous.catalog IS DISTINCT FROM p_catalog
      OR previous.operation IS DISTINCT FROM p_operation
      OR (p_effective IS NOT NULL AND previous.effective_at IS DISTINCT FROM p_effective)
      THEN RAISE EXCEPTION 'Request already used'; END IF;
    RETURN previous.revision;
  END IF;
  SELECT * INTO previous FROM public.saas_plan_versions ORDER BY revision DESC LIMIT 1;
  IF COALESCE(previous.revision,0) IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'Catalog changed. Refresh before saving.';
  END IF;
  IF p_operation = 'publish' AND (previous.operation IS DISTINCT FROM 'draft' OR previous.catalog IS DISTINCT FROM p_catalog) THEN
    RAISE EXCEPTION 'Save this draft before publishing.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(previous.catalog->'plans') old_plan
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_catalog->'plans') new_plan
      WHERE new_plan->>'id'=old_plan->>'id'
      AND (old_plan->>'status'<>'retired' OR new_plan->>'status'='retired'))
  ) THEN RAISE EXCEPTION 'Existing plans must be preserved'; END IF;
  INSERT INTO public.saas_plan_versions(request_id,actor_id,operation,effective_at,catalog)
  VALUES(p_request,p_actor,p_operation,CASE WHEN p_operation='publish' THEN COALESCE(p_effective,now()) END,p_catalog)
  RETURNING revision INTO next_revision;
  INSERT INTO public.saas_plans(plan_code)
    SELECT plan->>'id' FROM jsonb_array_elements(p_catalog->'plans') plan ON CONFLICT DO NOTHING;
  INSERT INTO public.saas_feature_catalog
    SELECT next_revision,key,value::integer FROM jsonb_each_text(p_catalog->'rates');
  INSERT INTO public.saas_branch_packs
    SELECT next_revision,key,value::integer FROM jsonb_each_text(p_catalog->'packs');
  INSERT INTO public.saas_plan_features
    SELECT next_revision,plan->>'id',feature.key,feature.value
    FROM jsonb_array_elements(p_catalog->'plans') plan CROSS JOIN LATERAL jsonb_each_text(plan->'access') feature;
  INSERT INTO public.saas_subscription_audit(revision,actor_id,request_id,operation)
    VALUES(next_revision,p_actor,p_request,p_operation);
  RETURN next_revision;
END $$;
REVOKE ALL ON FUNCTION public.saas_save_plan_catalog(uuid,uuid,bigint,text,jsonb,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saas_save_plan_catalog(uuid,uuid,bigint,text,jsonb,timestamptz) TO service_role;
COMMIT;
