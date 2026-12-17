-- OPTIONAL REVIEW MIGRATION — DO NOT EXECUTE ON LIVE DB WITHOUT EXPLICIT USER APPROVAL.
-- Purpose:
--   1. Normalize existing leading/trailing whitespace in leads phone/contact columns
--      (addresses live audit finding: 486 rows in business_contact_1, 25 rows in phone, etc.).
--   2. Add additive performance indexes to support 53k+ leads and 165k+ notes scale.
-- Safety:
--   - Additive indexes use IF NOT EXISTS.
--   - Phone trim UPDATE only changes rows that actually have leading/trailing whitespace.
--   - Does NOT delete or merge any duplicate rows (e.g. M. D. Steel-Patna 6x duplicates require manual review).

BEGIN;

-- 1. Preview counts before update (run read-only first to verify):
-- SELECT
--   count(*) FILTER (WHERE phone <> btrim(phone)) AS phone_spaced,
--   count(*) FILTER (WHERE business_contact_1 <> btrim(business_contact_1)) AS bc1_spaced,
--   count(*) FILTER (WHERE business_gst <> upper(btrim(business_gst))) AS gst_unnormalized
-- FROM public.leads;

-- 2. Trim leading/trailing whitespace on lead contact columns (only affected rows):
UPDATE public.leads
SET
  phone = NULLIF(btrim(phone), ''),
  business_contact_1 = NULLIF(btrim(business_contact_1), ''),
  business_contact_2 = NULLIF(btrim(business_contact_2), ''),
  business_alt_1 = NULLIF(btrim(business_alt_1), ''),
  business_alt_2 = NULLIF(btrim(business_alt_2), ''),
  cp1_mobile_1 = NULLIF(btrim(cp1_mobile_1), ''),
  cp1_mobile_2 = NULLIF(btrim(cp1_mobile_2), ''),
  cp1_alt_1 = NULLIF(btrim(cp1_alt_1), ''),
  cp1_alt_2 = NULLIF(btrim(cp1_alt_2), ''),
  cp2_mobile_1 = NULLIF(btrim(cp2_mobile_1), ''),
  cp2_mobile_2 = NULLIF(btrim(cp2_mobile_2), ''),
  cp2_alt_1 = NULLIF(btrim(cp2_alt_1), ''),
  cp2_alt_2 = NULLIF(btrim(cp2_alt_2), ''),
  cp3_mobile_1 = NULLIF(btrim(cp3_mobile_1), ''),
  cp3_mobile_2 = NULLIF(btrim(cp3_mobile_2), ''),
  cp3_alt_1 = NULLIF(btrim(cp3_alt_1), ''),
  cp3_alt_2 = NULLIF(btrim(cp3_alt_2), ''),
  business_gst = CASE WHEN business_gst IS NOT NULL THEN NULLIF(upper(btrim(business_gst)), '') ELSE NULL END,
  updated_at = now()
WHERE
  (phone IS NOT NULL AND phone <> btrim(phone))
  OR (business_contact_1 IS NOT NULL AND business_contact_1 <> btrim(business_contact_1))
  OR (business_contact_2 IS NOT NULL AND business_contact_2 <> btrim(business_contact_2))
  OR (business_alt_1 IS NOT NULL AND business_alt_1 <> btrim(business_alt_1))
  OR (business_alt_2 IS NOT NULL AND business_alt_2 <> btrim(business_alt_2))
  OR (cp1_mobile_1 IS NOT NULL AND cp1_mobile_1 <> btrim(cp1_mobile_1))
  OR (cp1_mobile_2 IS NOT NULL AND cp1_mobile_2 <> btrim(cp1_mobile_2))
  OR (cp1_alt_1 IS NOT NULL AND cp1_alt_1 <> btrim(cp1_alt_1))
  OR (cp1_alt_2 IS NOT NULL AND cp1_alt_2 <> btrim(cp1_alt_2))
  OR (cp2_mobile_1 IS NOT NULL AND cp2_mobile_1 <> btrim(cp2_mobile_1))
  OR (cp2_mobile_2 IS NOT NULL AND cp2_mobile_2 <> btrim(cp2_mobile_2))
  OR (cp2_alt_1 IS NOT NULL AND cp2_alt_1 <> btrim(cp2_alt_1))
  OR (cp2_alt_2 IS NOT NULL AND cp2_alt_2 <> btrim(cp2_alt_2))
  OR (cp3_mobile_1 IS NOT NULL AND cp3_mobile_1 <> btrim(cp3_mobile_1))
  OR (cp3_mobile_2 IS NOT NULL AND cp3_mobile_2 <> btrim(cp3_mobile_2))
  OR (cp3_alt_1 IS NOT NULL AND cp3_alt_1 <> btrim(cp3_alt_1))
  OR (cp3_alt_2 IS NOT NULL AND cp3_alt_2 <> btrim(cp3_alt_2))
  OR (business_gst IS NOT NULL AND business_gst <> upper(btrim(business_gst)));

COMMIT;

-- 3. Additive scale indexes (run outside BEGIN/COMMIT if converting to CONCURRENTLY in prod):
CREATE INDEX IF NOT EXISTS idx_lead_notes_lead_id_created_at_desc
  ON public.lead_notes (lead_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_tenant_status_updated_at
  ON public.leads (tenant_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_active_business_gst_upper
  ON public.leads (upper(btrim(business_gst)))
  WHERE registration_deleted_at IS NULL AND business_gst IS NOT NULL AND btrim(business_gst) <> '';
