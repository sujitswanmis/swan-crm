-- Additive audit user columns for End Customer Master (Created By / Updated By).
BEGIN;
ALTER TABLE IF EXISTS public.end_customers
  ADD COLUMN IF NOT EXISTS created_by VARCHAR(255),
  ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255);
NOTIFY pgrst, 'reload schema';
COMMIT;
