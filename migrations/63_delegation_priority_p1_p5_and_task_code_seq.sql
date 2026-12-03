-- ============================================================================
-- PHASE 63 MIGRATION: DELEGATION P1-P5 PRIORITIES & PER-TENANT DTSK SEQUENCE
-- Additive, idempotent & zero-deletion migration for public.delegation_tasks.
-- Preserves all legacy rows (TSK-xxxxx codes and LOW/MEDIUM/HIGH/URGENT).
-- ============================================================================

BEGIN;

-- 1. Expand delegation_tasks.priority CHECK constraint to support P1..P5
--    while keeping legacy values (CRITICAL/URGENT/HIGH/MEDIUM/LOW) valid.
DO $$
DECLARE
  c_name text;
BEGIN
  IF pg_catalog.to_regclass('public.delegation_tasks') IS NOT NULL THEN
    FOR c_name IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'delegation_tasks'
        AND con.contype = 'c'
        AND pg_get_constraintdef(con.oid) ILIKE '%priority%'
    LOOP
      EXECUTE format('ALTER TABLE public.delegation_tasks DROP CONSTRAINT IF EXISTS %I', c_name);
    END LOOP;

    ALTER TABLE public.delegation_tasks
      ADD CONSTRAINT delegation_tasks_priority_check
      CHECK (priority IN ('P1', 'P2', 'P3', 'P4', 'P5', 'CRITICAL', 'URGENT', 'HIGH', 'MEDIUM', 'LOW'));

    ALTER TABLE public.delegation_tasks
      ALTER COLUMN priority SET DEFAULT 'P4';
  END IF;
END $$;

-- 2. Scope task_code uniqueness per tenant so each SaaS tenant starts cleanly
--    at DTSK-000001 without colliding with other tenants.
DO $$
DECLARE
  u_name text;
BEGIN
  IF pg_catalog.to_regclass('public.delegation_tasks') IS NOT NULL THEN
    FOR u_name IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'delegation_tasks'
        AND con.contype = 'u'
        AND pg_get_constraintdef(con.oid) = 'UNIQUE (task_code)'
    LOOP
      EXECUTE format('ALTER TABLE public.delegation_tasks DROP CONSTRAINT IF EXISTS %I', u_name);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = 'delegation_tasks'
        AND con.contype = 'u'
        AND con.conname = 'delegation_tasks_tenant_task_code_key'
    ) THEN
      ALTER TABLE public.delegation_tasks
        ADD CONSTRAINT delegation_tasks_tenant_task_code_key UNIQUE (tenant_id, task_code);
    END IF;
  END IF;
END $$;

-- 3. Per-tenant atomic sequence counter table for DTSK-000001 codes
CREATE TABLE IF NOT EXISTS public.delegation_task_code_counters (
  tenant_id uuid PRIMARY KEY,
  last_value bigint NOT NULL DEFAULT 0 CHECK (last_value BETWEEN 0 AND 9007199254740991),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.delegation_task_code_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delegation_task_code_counters FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.delegation_task_code_counters TO service_role;

-- 4. Atomic per-tenant DTSK code allocator (concurrency-safe via row lock)
CREATE OR REPLACE FUNCTION public.reserve_delegation_task_code(
  p_tenant_id uuid,
  p_minimum bigint DEFAULT 0
)
RETURNS TABLE (next_value bigint, task_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_seed bigint := 0;
  v_next bigint;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'p_tenant_id is required to reserve a delegation task code';
  END IF;

  IF pg_catalog.to_regclass('public.delegation_tasks') IS NOT NULL THEN
    SELECT COALESCE(MAX(substring(dt.task_code FROM '^DTSK-([0-9]{1,12})$')::bigint), 0)
    INTO v_seed
    FROM public.delegation_tasks dt
    WHERE dt.tenant_id = p_tenant_id
      AND dt.task_code ~ '^DTSK-[0-9]{1,12}$';
  END IF;

  v_seed := GREATEST(v_seed, GREATEST(COALESCE(p_minimum, 0), 0));

  INSERT INTO public.delegation_task_code_counters AS counter
    (tenant_id, last_value, updated_at)
  VALUES (p_tenant_id, v_seed + 1, now())
  ON CONFLICT (tenant_id) DO UPDATE
    SET last_value = GREATEST(counter.last_value, v_seed) + 1,
        updated_at = now()
  RETURNING counter.last_value INTO v_next;

  RETURN QUERY
    SELECT v_next, 'DTSK-' || pg_catalog.lpad(v_next::text, 6, '0');
END;
$function$;

REVOKE ALL ON FUNCTION public.reserve_delegation_task_code(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_delegation_task_code(uuid, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
