BEGIN;

ALTER TABLE public.party_monthly_health_outcomes
  ADD COLUMN IF NOT EXISTS sub_status text
  CONSTRAINT party_monthly_health_outcomes_sub_status_check CHECK (
    sub_status IS NULL
    OR (outcome = 'NOT_FEEDBACKED' AND sub_status IN (
      'FEEDBACK_DECLINED', 'CONCERNED_PERSON_UNAVAILABLE', 'FEEDBACK_DETAILS_UNAVAILABLE', 'OTHER'
    ))
    OR (outcome = 'UNREACHABLE' AND sub_status IN (
      'RINGING_NO_ANSWER', 'SWITCHED_OFF', 'BUSY', 'WRONG_NUMBER'
    ))
  );

COMMIT;
