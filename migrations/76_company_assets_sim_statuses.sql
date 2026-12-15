-- ============================================================================
-- Migration 76: Extend company_assets.status CHECK constraint for SIM statuses
-- Adds: ACTIVE, INACTIVE, HOLD, SAFE_CUSTODY, DEREGISTERED
-- ============================================================================

DO $$
DECLARE
  c_name text;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'company_assets'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ~* '\bstatus\b'
  LOOP
    EXECUTE format('ALTER TABLE public.company_assets DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.company_assets
  ADD CONSTRAINT chk_company_assets_status
  CHECK (status IN (
    'AVAILABLE',
    'ASSIGNED',
    'ACTIVE',
    'INACTIVE',
    'HOLD',
    'SAFE_CUSTODY',
    'IN_REPAIR',
    'DEREGISTERED',
    'RETIRED',
    'LOST'
  ));
