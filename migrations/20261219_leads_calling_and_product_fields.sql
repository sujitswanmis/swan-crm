-- Additive non-destructive migration: add Calling Status, Product Category,
-- and Dependent Active Product List (searchable multi-select) columns to public.leads.
-- Zero table rewrite / zero data loss on existing 52k+ rows (Postgres 11+ metadata-only).

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS calling_status text DEFAULT 'Pending Confirmation',
  ADD COLUMN IF NOT EXISTS product_category text,
  ADD COLUMN IF NOT EXISTS interested_products jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Optional CHECK constraints (safe, allowing NULL for legacy rows)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leads_calling_status_check'
  ) THEN
    ALTER TABLE public.leads
      ADD CONSTRAINT leads_calling_status_check
      CHECK (
        calling_status IS NULL
        OR calling_status IN ('Pending Confirmation', 'Call Allowed', 'Do Not Call')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leads_product_category_check'
  ) THEN
    ALTER TABLE public.leads
      ADD CONSTRAINT leads_product_category_check
      CHECK (
        product_category IS NULL
        OR product_category IN ('Implements', 'Sparepart', 'Both')
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
