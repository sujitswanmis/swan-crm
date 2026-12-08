-- ============================================================================
-- SWAN / SUPUJA ENTERPRISE CRM - STRICT ZERO-ANON & TENANT RLS HARDENING
-- Migration: 66_strict_security_rls_hardening.sql
-- Timezone: Indian Standard Time (IST / Asia/Kolkata / UTC+5:30)
-- Description:
--   1. Revokes all direct anonymous (`anon`) access across all CRM tables.
--   2. Locks secret/config/AI/campaign/billing tables strictly to `service_role`.
--   3. Restricts direct browser `authenticated` queries & Supabase Realtime
--      subscriptions strictly to verified active staff (`public.crm_is_active_staff()`)
--      with tenant isolation (`public.crm_can_access_tenant(tenant_id)`).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Helper Security Functions (SECURITY DEFINER, fast & recursion-safe)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.crm_is_master_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND (
        lower(coalesce(ur.email, '')) = 'supujacreations@gmail.com'
        OR lower(coalesce(ur.role, '')) IN ('masteradmin', 'master_admin')
        OR coalesce((ur.module_access->>'is_master_admin')::boolean, false) = true
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.crm_is_master_admin()
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND lower(coalesce(ur.role, 'agent')) <> 'customer'
        AND (
          ur.is_approved IS TRUE
          OR lower(coalesce(ur.role, '')) IN ('admin', 'superadmin', 'tenant_admin', 'masteradmin', 'master_admin')
        )
        AND lower(coalesce(ur.emp_status, ur.module_access->>'emp_status', 'active')) NOT IN (
          'inactive', 'terminated', 'resigned', 'hold', 'trash', 'suspended', 'deleted'
        )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    ur.tenant_id,
    CASE
      WHEN coalesce(ur.module_access->>'_tenantId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (ur.module_access->>'_tenantId')::uuid
      WHEN lower(coalesce(ur.company, '')) LIKE '%supuja%' OR lower(coalesce(ur.email, '')) LIKE '%supuja%'
        THEN '0a37b8e8-1c28-4e19-8891-951fc3f8f8af'::uuid
      WHEN lower(coalesce(ur.company, '')) LIKE '%testing%' OR lower(coalesce(ur.email, '')) = 'sujitswanmis@gmail.com'
        THEN '922d3e72-6588-457f-a562-4f1bdbf10d98'::uuid
      ELSE '00000000-0000-0000-0000-000000000001'::uuid
    END
  )
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.crm_can_access_tenant(row_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.crm_is_master_admin()
    OR row_tenant_id IS NULL
    OR row_tenant_id = public.crm_current_tenant_id();
$$;

REVOKE ALL ON FUNCTION public.crm_is_master_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_is_active_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_current_tenant_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crm_can_access_tenant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_is_master_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_is_active_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_current_tenant_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_can_access_tenant(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Tier 1: Strict service_role ONLY (ZERO anon & ZERO browser authenticated)
--    Protects API keys, SMTP configs, AI chats, tokens, campaigns & telemetry
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  tier1_tables text[] := ARRAY[
    'global_role_permissions',
    'admin_message_settings',
    'ai_sessions',
    'ai_token_usage',
    'company_documents',
    'tenant_entitlements',
    'tenant_subscriptions',
    'tenant_invoices',
    'agent_endpoint_registry',
    'lead_work_sessions',
    'email_campaigns',
    'email_campaign_recipients',
    'whatsapp_campaigns',
    'whatsapp_campaign_recipients',
    'whatsapp_instances',
    'employee_live_locations',
    'field_form_submissions',
    'daily_travel_summaries',
    'user_push_tokens',
    'notification_dispatch_logs',
    'access_profiles',
    'user_access_overrides',
    'team_cache_versions',
    'navigation_cache_versions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tier1_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);

      FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
      END LOOP;

      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        'strict_service_role_' || tbl,
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Tier 2: Active Staff Read-Only (Realtime & Safe Client Reads, ZERO anon,
--    ZERO direct browser INSERT/UPDATE/DELETE)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  has_uuid_tenant boolean;
  tier2_tables text[] := ARRAY[
    'user_roles',
    'tenants',
    'tenant_branches',
    'tenant_products',
    'tenant_custom_forms',
    'call_agents',
    'call_sessions',
    'call_consultations',
    'audit_logs',
    'crm_broadcasts',
    'crm_broadcast_recipients',
    'attendance_shift_policies',
    'employee_device_health',
    'employee_leaves',
    'end_customers',
    'field_tasks',
    'integration_audit_logs',
    'lead_party_handoffs',
    'location_countries',
    'location_states',
    'location_districts',
    'location_subdistricts',
    'location_blocks',
    'location_settlements',
    'location_post_offices',
    'location_aliases',
    'location_requests',
    'party_complaints',
    'party_master',
    'party_monthly_feedback',
    'party_monthly_health_outcomes',
    'party_orders',
    'party_order_schedules',
    'party_order_followups',
    'recruitment_positions',
    'recruitment_candidates',
    'sales_orders',
    'wa_chats',
    'wa_messages',
    'whatsapp_message_logs',
    'whatsapp_templates',
    'checklist_templates',
    'delegation_task_activities',
    'task_planner_items',
    'system_settings',
    'departments',
    'employees',
    'designations',
    'companies',
    'departments_wms',
    'sub_departments',
    'work_locations',
    'products',
    'product_bom',
    'territories',
    'sales_target_locations',
    'sales_target_location_assignments',
    'salesperson_area_targets'
  ];
BEGIN
  FOREACH tbl IN ARRAY tier2_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM authenticated', tbl);
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);

      FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
      END LOOP;

      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        'strict_service_role_' || tbl,
        tbl
      );

      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = tbl
          AND column_name = 'tenant_id'
          AND udt_name = 'uuid'
      ) INTO has_uuid_tenant;

      IF tbl = 'user_roles' THEN
        EXECUTE 'CREATE POLICY strict_staff_select_user_roles ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid() OR (public.crm_is_active_staff() AND public.crm_can_access_tenant(tenant_id)))';
      ELSIF tbl = 'tenants' THEN
        EXECUTE 'CREATE POLICY strict_staff_select_tenants ON public.tenants FOR SELECT TO authenticated USING (public.crm_is_master_admin() OR (public.crm_is_active_staff() AND id = public.crm_current_tenant_id()))';
      ELSIF has_uuid_tenant THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.crm_is_active_staff() AND public.crm_can_access_tenant(tenant_id))',
          'strict_staff_select_' || tbl,
          tbl
        );
      ELSE
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.crm_is_active_staff())',
          'strict_staff_select_' || tbl,
          tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Tier 3: Active Staff Operational Tables (Direct Client UI Reads & Safe
--    Scoped Writes; ZERO anon & ZERO unauthenticated access)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  pol record;
  has_uuid_tenant boolean;
  tier3_tables text[] := ARRAY[
    'leads',
    'lead_notes',
    'attendance_records',
    'attendance_regularization_requests',
    'checklist_submissions',
    'delegation_tasks',
    'user_sessions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tier3_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
      EXECUTE format('REVOKE DELETE ON TABLE public.%I FROM authenticated', tbl);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);

      FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
      END LOOP;

      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        'strict_service_role_' || tbl,
        tbl
      );

      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = tbl
          AND column_name = 'tenant_id'
          AND udt_name = 'uuid'
      ) INTO has_uuid_tenant;

      IF tbl = 'user_sessions' THEN
        EXECUTE 'CREATE POLICY strict_user_sessions_select ON public.user_sessions FOR SELECT TO authenticated USING (user_id = auth.uid() OR (public.crm_is_active_staff() AND public.crm_is_master_admin()))';
        EXECUTE 'CREATE POLICY strict_user_sessions_insert ON public.user_sessions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.crm_is_active_staff())';
        EXECUTE 'CREATE POLICY strict_user_sessions_update ON public.user_sessions FOR UPDATE TO authenticated USING (user_id = auth.uid() AND public.crm_is_active_staff()) WITH CHECK (user_id = auth.uid() AND public.crm_is_active_staff())';
      ELSIF has_uuid_tenant THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.crm_is_active_staff() AND public.crm_can_access_tenant(tenant_id))',
          'strict_staff_select_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.crm_is_active_staff() AND public.crm_can_access_tenant(tenant_id))',
          'strict_staff_insert_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.crm_is_active_staff() AND public.crm_can_access_tenant(tenant_id)) WITH CHECK (public.crm_is_active_staff() AND public.crm_can_access_tenant(tenant_id))',
          'strict_staff_update_' || tbl,
          tbl
        );
      ELSE
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.crm_is_active_staff())',
          'strict_staff_select_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.crm_is_active_staff())',
          'strict_staff_insert_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.crm_is_active_staff()) WITH CHECK (public.crm_is_active_staff())',
          'strict_staff_update_' || tbl,
          tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
