-- State-change telemetry event log for exact Field Force GPS/Data/Battery/Power-Saver auditing.
-- Zero APK upgrade needed: populated automatically by existing v13.2 heartbeats & ping batches.
-- Keeps DB tiny (~5-15 rows/day/employee) by inserting ONLY when a state transitions.

CREATE TABLE IF NOT EXISTS public.employee_telemetry_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  company VARCHAR(64) NOT NULL DEFAULT 'TNT00001',
  branch_code VARCHAR(64),
  event_type VARCHAR(48) NOT NULL,
  -- 'GPS_OFF' | 'GPS_ON' | 'PERM_DENIED' | 'PERM_WHILE_USING' | 'PERM_ALL_TIME'
  -- 'NET_WIFI' | 'NET_MOBILE' | 'NET_ETHERNET' | 'NET_OFFLINE'
  -- 'POWER_SAVER_ON' | 'POWER_SAVER_OFF' | 'CHARGING_ON' | 'CHARGING_OFF'
  -- 'BATTERY_LOW' | 'SERVICE_STOPPED' | 'SERVICE_STARTED' | 'MOCK_GPS_DETECTED'
  prev_value TEXT,
  new_value TEXT,
  battery_pct SMALLINT,
  network_type TEXT,
  signal_bars SMALLINT,
  source VARCHAR(32) DEFAULT 'heartbeat',
  -- 'heartbeat' | 'foreground' | 'ping'
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emp_tel_events_user_time
  ON public.employee_telemetry_events (user_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_emp_tel_events_company_time
  ON public.employee_telemetry_events (company, recorded_at DESC);

ALTER TABLE public.employee_telemetry_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow service_role full access on employee_telemetry_events"
  ON public.employee_telemetry_events;

CREATE POLICY "Allow service_role full access on employee_telemetry_events"
  ON public.employee_telemetry_events
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
