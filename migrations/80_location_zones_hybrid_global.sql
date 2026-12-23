-- ====================================================================
-- MIGRATION 80: HYBRID LOCATION ZONES (GLOBAL + TENANT CUSTOM ZONES)
-- Strictly Additive & Idempotent.
-- - tenant_id IS NULL     => Global Zone (shared across ALL tenants;
--                            editable only by Master Admin)
-- - tenant_id = <uuid>    => Tenant Custom Zone (private to that tenant)
-- Promotes the 6 standard Indian preset zones to Global safely.
-- ====================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'location_zones'
  ) THEN
    RAISE NOTICE 'location_zones table not found — run migrations/79_location_zones.sql first.';
    RETURN;
  END IF;

  -- 1. Allow NULL tenant_id for Global Zones
  ALTER TABLE public.location_zones
    ALTER COLUMN tenant_id DROP NOT NULL;

  -- 2. Replace single UNIQUE(tenant_id, zone_code) with partial unique indexes
  --    so Global codes are unique and each Tenant's custom codes are unique
  ALTER TABLE public.location_zones
    DROP CONSTRAINT IF EXISTS unq_location_zones_tenant_code;

  CREATE UNIQUE INDEX IF NOT EXISTS uq_location_zones_global_code
    ON public.location_zones (zone_code)
    WHERE tenant_id IS NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS uq_location_zones_tenant_code_idx
    ON public.location_zones (tenant_id, zone_code)
    WHERE tenant_id IS NOT NULL;

  -- 3. Promote the 6 standard Indian preset zones to Global (tenant_id IS NULL)
  --    Skip any code that already exists as a Global zone to stay idempotent.
  UPDATE public.location_zones z
  SET tenant_id = NULL,
      updated_at = now()
  WHERE z.tenant_id = '00000000-0000-0000-0000-000000000001'
    AND z.zone_code IN ('NORTH', 'CENTRAL', 'EAST', 'WEST', 'SOUTH', 'NORTH_EAST')
    AND NOT EXISTS (
      SELECT 1 FROM public.location_zones g
      WHERE g.tenant_id IS NULL AND g.zone_code = z.zone_code
    );

  -- 4. Update RLS SELECT policy (InitPlan-optimized auth check)
  DROP POLICY IF EXISTS "Authenticated read location_zones" ON public.location_zones;
  CREATE POLICY "Authenticated read location_zones"
    ON public.location_zones
    FOR SELECT
    TO authenticated
    USING ((select auth.uid()) IS NOT NULL);
END $$;
