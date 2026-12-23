-- ====================================================================
-- MIGRATION 79: CENTRAL LOCATION ZONES & MULTI-LEVEL MAPPINGS
-- Strictly Additive & Idempotent (safe to re-run even if earlier draft
-- of 79_location_zones.sql was already executed).
-- Supports: State, District, Tehsil/Sub-District, and Block mappings.
-- ====================================================================

-- 1. ZONES MASTER TABLE
CREATE TABLE IF NOT EXISTS public.location_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  zone_code text NOT NULL,
  zone_name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT unq_location_zones_tenant_code UNIQUE (tenant_id, zone_code)
);

CREATE INDEX IF NOT EXISTS idx_location_zones_tenant_status
  ON public.location_zones (tenant_id, status);

-- 2. ZONE <-> STATE / DISTRICT / SUBDISTRICT (TEHSIL) / BLOCK MAPPINGS
CREATE TABLE IF NOT EXISTS public.location_zone_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id uuid NOT NULL REFERENCES public.location_zones(id) ON DELETE CASCADE,
  state_id uuid REFERENCES public.location_states(id) ON DELETE CASCADE,
  district_id uuid REFERENCES public.location_districts(id) ON DELETE CASCADE,
  subdistrict_id uuid REFERENCES public.location_subdistricts(id) ON DELETE CASCADE,
  block_id uuid REFERENCES public.location_blocks(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Upgrade existing table if earlier draft was already run
ALTER TABLE public.location_zone_mappings
  ADD COLUMN IF NOT EXISTS subdistrict_id uuid REFERENCES public.location_subdistricts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS block_id uuid REFERENCES public.location_blocks(id) ON DELETE CASCADE;

ALTER TABLE public.location_zone_mappings
  DROP CONSTRAINT IF EXISTS chk_zone_mapping_target;

ALTER TABLE public.location_zone_mappings
  ADD CONSTRAINT chk_zone_mapping_target
  CHECK (
    state_id IS NOT NULL
    OR district_id IS NOT NULL
    OR subdistrict_id IS NOT NULL
    OR block_id IS NOT NULL
  );

-- Indexed FKs
CREATE INDEX IF NOT EXISTS idx_location_zone_mappings_zone
  ON public.location_zone_mappings (zone_id);

CREATE INDEX IF NOT EXISTS idx_location_zone_mappings_state
  ON public.location_zone_mappings (state_id)
  WHERE state_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_location_zone_mappings_district
  ON public.location_zone_mappings (district_id)
  WHERE district_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_location_zone_mappings_subdistrict
  ON public.location_zone_mappings (subdistrict_id)
  WHERE subdistrict_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_location_zone_mappings_block
  ON public.location_zone_mappings (block_id)
  WHERE block_id IS NOT NULL;

-- Level-wise unique indexes (prevents duplicate mappings per target)
DROP INDEX IF EXISTS public.uq_location_zone_mapping_state;
CREATE UNIQUE INDEX uq_location_zone_mapping_state
  ON public.location_zone_mappings (zone_id, state_id)
  WHERE state_id IS NOT NULL
    AND district_id IS NULL
    AND subdistrict_id IS NULL
    AND block_id IS NULL;

DROP INDEX IF EXISTS public.uq_location_zone_mapping_district;
CREATE UNIQUE INDEX uq_location_zone_mapping_district
  ON public.location_zone_mappings (zone_id, district_id)
  WHERE district_id IS NOT NULL
    AND subdistrict_id IS NULL
    AND block_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_location_zone_mapping_subdistrict
  ON public.location_zone_mappings (zone_id, subdistrict_id)
  WHERE subdistrict_id IS NOT NULL
    AND block_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_location_zone_mapping_block
  ON public.location_zone_mappings (zone_id, block_id)
  WHERE block_id IS NOT NULL;

-- 3. ROW LEVEL SECURITY (InitPlan-optimized auth check)
ALTER TABLE public.location_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_zone_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read location_zones" ON public.location_zones;
CREATE POLICY "Authenticated read location_zones"
  ON public.location_zones
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated read location_zone_mappings" ON public.location_zone_mappings;
CREATE POLICY "Authenticated read location_zone_mappings"
  ON public.location_zone_mappings
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

-- 4. IDEMPOTENT SEED: 6 STANDARD INDIAN ZONES (editable starter presets)
DO $$
DECLARE
  v_tenant_id uuid := '00000000-0000-0000-0000-000000000001';
  v_zone_id uuid;
  v_has_name_col boolean;
  v_rec record;
  v_state_id uuid;
  v_st_name text;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'location_states' AND column_name = 'name'
  ) INTO v_has_name_col;

  FOR v_rec IN
    SELECT * FROM (VALUES
      ('NORTH', 'North Zone', 'Jammu & Kashmir, Ladakh, Himachal Pradesh, Punjab, Chandigarh, Uttarakhand, Haryana, Delhi, Rajasthan',
        ARRAY['Jammu and Kashmir','Ladakh','Himachal Pradesh','Punjab','Chandigarh','Uttarakhand','Haryana','Delhi','Rajasthan']),
      ('CENTRAL', 'Central Zone', 'Uttar Pradesh, Madhya Pradesh, Chhattisgarh',
        ARRAY['Uttar Pradesh','Madhya Pradesh','Chhattisgarh']),
      ('EAST', 'East Zone', 'Bihar, Jharkhand, West Bengal, Odisha',
        ARRAY['Bihar','Jharkhand','West Bengal','Odisha']),
      ('WEST', 'West Zone', 'Gujarat, Maharashtra, Goa, Dadra and Nagar Haveli and Daman and Diu',
        ARRAY['Gujarat','Maharashtra','Goa','Dadra and Nagar Haveli and Daman and Diu']),
      ('SOUTH', 'South Zone', 'Andhra Pradesh, Telangana, Karnataka, Kerala, Tamil Nadu, Puducherry, Lakshadweep, Andaman and Nicobar Islands',
        ARRAY['Andhra Pradesh','Telangana','Karnataka','Kerala','Tamil Nadu','Puducherry','Lakshadweep','Andaman and Nicobar Islands']),
      ('NORTH_EAST', 'North-East Zone', 'Assam, Arunachal Pradesh, Manipur, Meghalaya, Mizoram, Nagaland, Sikkim, Tripura',
        ARRAY['Assam','Arunachal Pradesh','Manipur','Meghalaya','Mizoram','Nagaland','Sikkim','Tripura'])
    ) AS t(zone_code, zone_name, description, state_names)
  LOOP
    INSERT INTO public.location_zones (tenant_id, zone_code, zone_name, description, status)
    VALUES (v_tenant_id, v_rec.zone_code, v_rec.zone_name, v_rec.description, 'ACTIVE')
    ON CONFLICT (tenant_id, zone_code) DO UPDATE
      SET zone_name = EXCLUDED.zone_name,
          description = EXCLUDED.description
    RETURNING id INTO v_zone_id;

    FOREACH v_st_name IN ARRAY v_rec.state_names
    LOOP
      v_state_id := NULL;
      IF v_has_name_col THEN
        SELECT id INTO v_state_id FROM public.location_states WHERE lower(trim(name)) = lower(trim(v_st_name)) LIMIT 1;
      ELSE
        SELECT id INTO v_state_id FROM public.location_states WHERE lower(trim(state_name)) = lower(trim(v_st_name)) LIMIT 1;
      END IF;

      IF v_state_id IS NOT NULL THEN
        INSERT INTO public.location_zone_mappings (zone_id, state_id, district_id, subdistrict_id, block_id)
        VALUES (v_zone_id, v_state_id, NULL, NULL, NULL)
        ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;
END $$;
