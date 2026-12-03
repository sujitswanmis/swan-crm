-- ============================================================================
-- PHASE 64 MIGRATION: CHRONOLOGICAL DTSK-000001 BACKFILL FOR LEGACY TASKS
-- Safely converts existing non-DTSK task codes (e.g. TSK-xxxxx) per tenant
-- in created_at ASC order and syncs delegation_task_code_counters.
-- Idempotent & Zero-Deletion.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  t_rec RECORD;
  r_rec RECORD;
  v_seq BIGINT;
  v_code TEXT;
BEGIN
  IF pg_catalog.to_regclass('public.delegation_tasks') IS NOT NULL THEN
    FOR t_rec IN
      SELECT DISTINCT tenant_id
      FROM public.delegation_tasks
    LOOP
      SELECT COALESCE(MAX(substring(task_code FROM '^DTSK-([0-9]{1,12})$')::bigint), 0)
      INTO v_seq
      FROM public.delegation_tasks
      WHERE tenant_id = t_rec.tenant_id
        AND task_code ~ '^DTSK-[0-9]{1,12}$';

      FOR r_rec IN
        SELECT id
        FROM public.delegation_tasks
        WHERE tenant_id = t_rec.tenant_id
          AND task_code !~ '^DTSK-[0-9]{6,}$'
        ORDER BY created_at ASC NULLS FIRST, id ASC
      LOOP
        LOOP
          v_seq := v_seq + 1;
          v_code := 'DTSK-' || LPAD(v_seq::text, 6, '0');
          EXIT WHEN NOT EXISTS (
            SELECT 1
            FROM public.delegation_tasks
            WHERE tenant_id = t_rec.tenant_id
              AND task_code = v_code
          );
        END LOOP;

        UPDATE public.delegation_tasks
        SET task_code = v_code
        WHERE id = r_rec.id;
      END LOOP;

      IF pg_catalog.to_regclass('public.delegation_task_code_counters') IS NOT NULL THEN
        INSERT INTO public.delegation_task_code_counters AS counter
          (tenant_id, last_value, updated_at)
        VALUES (t_rec.tenant_id, v_seq, now())
        ON CONFLICT (tenant_id) DO UPDATE
          SET last_value = GREATEST(counter.last_value, v_seq),
              updated_at = now();
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
