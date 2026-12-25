-- Additive telemetry migration for Android APK v13.2 (1302)
-- Adds nullable network/signal/battery/power-save columns to employee_live_locations
-- and employee_device_health with zero mutation to existing rows.

ALTER TABLE public.employee_live_locations
  ADD COLUMN IF NOT EXISTS network_type TEXT,
  ADD COLUMN IF NOT EXISTS signal_bars SMALLINT,
  ADD COLUMN IF NOT EXISTS signal_dbm INTEGER,
  ADD COLUMN IF NOT EXISTS location_provider TEXT;

ALTER TABLE public.employee_device_health
  ADD COLUMN IF NOT EXISTS is_power_save_mode BOOLEAN,
  ADD COLUMN IF NOT EXISTS network_type TEXT,
  ADD COLUMN IF NOT EXISTS signal_bars SMALLINT,
  ADD COLUMN IF NOT EXISTS signal_dbm INTEGER,
  ADD COLUMN IF NOT EXISTS battery_pct SMALLINT,
  ADD COLUMN IF NOT EXISTS is_charging BOOLEAN,
  ADD COLUMN IF NOT EXISTS charging_type TEXT,
  ADD COLUMN IF NOT EXISTS internet_validated BOOLEAN;

-- Sanity constraints (nullable values allowed for legacy APK v1301 compatibility)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_live_loc_signal_bars'
  ) THEN
    ALTER TABLE public.employee_live_locations
      ADD CONSTRAINT chk_live_loc_signal_bars
      CHECK (signal_bars IS NULL OR (signal_bars >= 0 AND signal_bars <= 4));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_dev_health_signal_bars'
  ) THEN
    ALTER TABLE public.employee_device_health
      ADD CONSTRAINT chk_dev_health_signal_bars
      CHECK (signal_bars IS NULL OR (signal_bars >= 0 AND signal_bars <= 4));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_dev_health_battery_pct'
  ) THEN
    ALTER TABLE public.employee_device_health
      ADD CONSTRAINT chk_dev_health_battery_pct
      CHECK (battery_pct IS NULL OR (battery_pct >= 0 AND battery_pct <= 100));
  END IF;
END $$;

-- Reload PostgREST schema cache so new columns are visible immediately
NOTIFY pgrst, 'reload schema';
