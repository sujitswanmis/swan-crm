-- Party Sale Portal (Distributor / Dealer / Sub-Dealer retail sale submission + PIN-locked history)
-- Additive migration; existing End Customer Master records and counters are preserved.
BEGIN;

CREATE TABLE IF NOT EXISTS public.party_sale_links (
  id TEXT PRIMARY KEY,
  tenant_id VARCHAR(100) NOT NULL,
  party_id VARCHAR(100) NOT NULL,
  party_code VARCHAR(100),
  party_name VARCHAR(255),
  party_type VARCHAR(100),
  our_company VARCHAR(100),
  token_version INTEGER NOT NULL DEFAULT 1,
  history_pin VARCHAR(10) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  pin_reset_requested_at TIMESTAMPTZ,
  created_by VARCHAR(255),
  updated_by VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_party_sale_links_tenant_party UNIQUE (tenant_id, party_id)
);

CREATE TABLE IF NOT EXISTS public.end_customer_pending_submissions (
  id TEXT PRIMARY KEY,
  submission_code VARCHAR(100) NOT NULL,
  tenant_id VARCHAR(100) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  our_company VARCHAR(100),
  linked_party_id VARCHAR(100) NOT NULL,
  linked_party_code VARCHAR(100),
  linked_party_name VARCHAR(255),
  linked_party_type VARCHAR(100),
  dealer_city_district VARCHAR(150),
  full_name VARCHAR(255) NOT NULL,
  mobile_1 VARCHAR(20) NOT NULL,
  mobile_2 VARCHAR(20),
  alternate_mobile_1 VARCHAR(20),
  alternate_mobile_2 VARCHAR(20),
  email_1 VARCHAR(150),
  alternate_email_1 VARCHAR(150),
  state_name VARCHAR(100),
  district_name VARCHAR(100),
  pin_code VARCHAR(20),
  landmark VARCHAR(255),
  block_area_name VARCHAR(150),
  full_address TEXT,
  purchase_invoice_no VARCHAR(100),
  purchase_date DATE,
  invoice_document_url TEXT,
  product_id VARCHAR(100),
  product_name VARCHAR(255),
  chassis_serial_number VARCHAR(100),
  chassis_plate_photo_url TEXT,
  warranty_months INTEGER DEFAULT 12,
  resubmitted_from_id TEXT,
  submitted_ip VARCHAR(100),
  submitted_device VARCHAR(255),
  submitted_by_label VARCHAR(255),
  reviewed_by VARCHAR(255),
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  approved_customer_id TEXT,
  approved_customer_code VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_party_sale_links_tenant ON public.party_sale_links (tenant_id);
CREATE INDEX IF NOT EXISTS idx_ec_pending_tenant_status ON public.end_customer_pending_submissions (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_ec_pending_tenant_party ON public.end_customer_pending_submissions (tenant_id, linked_party_id);
CREATE INDEX IF NOT EXISTS idx_ec_pending_tenant_created ON public.end_customer_pending_submissions (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ec_pending_tenant_chassis ON public.end_customer_pending_submissions (tenant_id, chassis_serial_number);

ALTER TABLE public.party_sale_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.end_customer_pending_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.party_sale_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.end_customer_pending_submissions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.party_sale_links TO service_role;
GRANT ALL ON TABLE public.end_customer_pending_submissions TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
