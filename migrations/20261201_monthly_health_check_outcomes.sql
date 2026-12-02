BEGIN;

CREATE TABLE IF NOT EXISTS public.party_monthly_health_outcomes (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  party_id uuid NOT NULL REFERENCES public.party_master(id) ON DELETE CASCADE,
  evaluation_period text NOT NULL CHECK (evaluation_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND left(evaluation_period, 4) <> '0000'),
  outcome text NOT NULL CHECK (outcome IN ('NOT_FEEDBACKED', 'CALLBACK_LATER', 'UNREACHABLE')),
  callback_date date,
  callback_time_slot text CHECK (callback_time_slot IN ('MORNING', 'AFTERNOON', 'MID_DAY', 'EVENING', 'LATE_EVENING')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, evaluation_period, party_id),
  CHECK (
    (outcome = 'CALLBACK_LATER' AND callback_date IS NOT NULL AND callback_time_slot IS NOT NULL)
    OR (outcome <> 'CALLBACK_LATER' AND callback_date IS NULL AND callback_time_slot IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_party_monthly_health_outcomes_party
  ON public.party_monthly_health_outcomes (party_id);

ALTER TABLE public.party_monthly_health_outcomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_monthly_health_outcomes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.party_monthly_health_outcomes TO service_role;

COMMIT;
