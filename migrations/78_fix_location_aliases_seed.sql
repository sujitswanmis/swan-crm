-- ====================================================================
-- MIGRATION 78: FIX WRONG SEED LOCATION ALIASES (IDEMPOTENT)
-- Earlier migration 20 mapped sample aliases Gurgaon -> Sirsa and
-- Mohali -> Ludhiana. This migration safely remaps them to the real
-- Gurugram / Sahibzada Ajit Singh Nagar districts (or deactivates the
-- bad rows if the target district does not exist yet).
-- Supports both Migration 05_06 and Migration 20 column layouts.
-- ====================================================================

DO $$
DECLARE
  v_gurugram_id uuid;
  v_sas_nagar_id uuid;
  v_has_v20_aliases boolean;
  v_has_v05_aliases boolean;
  v_has_name_col boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'location_aliases'
  ) THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'location_districts' AND column_name = 'name'
  ) INTO v_has_name_col;

  IF v_has_name_col THEN
    SELECT id INTO v_gurugram_id FROM public.location_districts WHERE lower(trim(name)) = 'gurugram' LIMIT 1;
    SELECT id INTO v_sas_nagar_id FROM public.location_districts WHERE lower(trim(name)) LIKE 'sahibzada ajit singh nagar%' LIMIT 1;
  ELSE
    SELECT id INTO v_gurugram_id FROM public.location_districts WHERE lower(trim(district_name)) = 'gurugram' LIMIT 1;
    SELECT id INTO v_sas_nagar_id FROM public.location_districts WHERE lower(trim(district_name)) LIKE 'sahibzada ajit singh nagar%' LIMIT 1;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'location_aliases' AND column_name = 'alias_normalized'
  ) INTO v_has_v20_aliases;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'location_aliases' AND column_name = 'raw_alias'
  ) INTO v_has_v05_aliases;

  -- Migration 20 schema
  IF v_has_v20_aliases THEN
    IF v_gurugram_id IS NOT NULL THEN
      UPDATE public.location_aliases
      SET canonical_location_id = v_gurugram_id, is_active = true
      WHERE lower(trim(alias_normalized)) = 'gurgaon'
        AND canonical_location_id <> v_gurugram_id;
    ELSE
      UPDATE public.location_aliases
      SET is_active = false
      WHERE lower(trim(alias_normalized)) = 'gurgaon'
        AND source = 'SYSTEM_ALIAS';
    END IF;

    IF v_sas_nagar_id IS NOT NULL THEN
      UPDATE public.location_aliases
      SET canonical_location_id = v_sas_nagar_id, is_active = true
      WHERE lower(trim(alias_normalized)) = 'mohali'
        AND canonical_location_id <> v_sas_nagar_id;
    ELSE
      UPDATE public.location_aliases
      SET is_active = false
      WHERE lower(trim(alias_normalized)) = 'mohali'
        AND source = 'SYSTEM_ALIAS';
    END IF;
  END IF;

  -- Migration 05_06 schema
  IF v_has_v05_aliases THEN
    UPDATE public.location_aliases
    SET official_name = 'Gurugram',
        target_district_id = COALESCE(v_gurugram_id, NULL),
        status = CASE WHEN v_gurugram_id IS NOT NULL THEN 'ACTIVE' ELSE status END
    WHERE lower(trim(raw_alias)) = 'gurgaon';

    UPDATE public.location_aliases
    SET official_name = 'Sahibzada Ajit Singh Nagar',
        target_district_id = COALESCE(v_sas_nagar_id, NULL),
        status = CASE WHEN v_sas_nagar_id IS NOT NULL THEN 'ACTIVE' ELSE status END
    WHERE lower(trim(raw_alias)) = 'mohali';
  END IF;
END $$;
