-- ============================================================================
-- SWAN / SUPUJA ENTERPRISE CRM - LEADS & OPERATIONAL RLS INITPLAN + INDEXES
-- Migration: 68_fix_leads_rls_and_indexes.sql
-- Purpose:
--   1. Optimize Tier 3 operational RLS policies (especially `leads` with 50k+ rows)
--      by wrapping helper calls in `(SELECT ...)` InitPlans so Postgres evaluates
--      `crm_is_active_staff()` / `crm_is_master_admin()` / `crm_current_tenant_id()`
--      ONCE per query instead of per row (eliminates 57014 statement timeouts).
--   2. Add composite indexes on `leads` for paginated `our_company` / `tenant_id` /
--      `assigned_to` + `ORDER BY created_at DESC, id ASC` queries.
-- ============================================================================

BEGIN;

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
        EXECUTE 'CREATE POLICY strict_user_sessions_select ON public.user_sessions FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR ((SELECT public.crm_is_active_staff()) AND (SELECT public.crm_is_master_admin())))';
        EXECUTE 'CREATE POLICY strict_user_sessions_insert ON public.user_sessions FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.crm_is_active_staff()))';
        EXECUTE 'CREATE POLICY strict_user_sessions_update ON public.user_sessions FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()) AND (SELECT public.crm_is_active_staff())) WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.crm_is_active_staff()))';
      ELSIF has_uuid_tenant THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.crm_is_active_staff()) AND ((SELECT public.crm_is_master_admin()) OR tenant_id IS NULL OR tenant_id = (SELECT public.crm_current_tenant_id())))',
          'strict_staff_select_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT public.crm_is_active_staff()) AND ((SELECT public.crm_is_master_admin()) OR tenant_id IS NULL OR tenant_id = (SELECT public.crm_current_tenant_id())))',
          'strict_staff_insert_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((SELECT public.crm_is_active_staff()) AND ((SELECT public.crm_is_master_admin()) OR tenant_id IS NULL OR tenant_id = (SELECT public.crm_current_tenant_id()))) WITH CHECK ((SELECT public.crm_is_active_staff()) AND ((SELECT public.crm_is_master_admin()) OR tenant_id IS NULL OR tenant_id = (SELECT public.crm_current_tenant_id())))',
          'strict_staff_update_' || tbl,
          tbl
        );
      ELSE
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.crm_is_active_staff()))',
          'strict_staff_select_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT public.crm_is_active_staff()))',
          'strict_staff_insert_' || tbl,
          tbl
        );
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((SELECT public.crm_is_active_staff())) WITH CHECK ((SELECT public.crm_is_active_staff()))',
          'strict_staff_update_' || tbl,
          tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_leads_our_company_created_id
  ON public.leads (our_company, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_leads_tenant_created_id
  ON public.leads (tenant_id, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_leads_assigned_to_created_id
  ON public.leads (assigned_to, created_at DESC, id ASC);

COMMIT;

NOTIFY pgrst, 'reload schema';
