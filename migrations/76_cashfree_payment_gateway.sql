-- Additive migration: Cashfree SaaS Payment Gateway & New Tenant 3-Day Trial Signup Requests
-- Zero mutation of any existing CRM or SaaS tables, columns, or RPCs.
-- Review & apply in Supabase SQL Editor.

BEGIN;

-- 1. Cashfree Payment Gateway Orders Ledger (SaaS Renewals, Seat Add-ons, Module Add-ons)
CREATE TABLE IF NOT EXISTS public.payment_gateway_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  provider text NOT NULL DEFAULT 'CASHFREE' CHECK (provider IN ('CASHFREE')),
  environment text NOT NULL DEFAULT 'SANDBOX' CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  purpose text NOT NULL CHECK (purpose IN ('RENEWAL_PROFORMA', 'ADDON_PROFORMA', 'MODULE_PROFORMA')),
  merchant_order_id text NOT NULL UNIQUE,
  cf_order_id text,
  payment_session_id text,
  source_invoice_number text NOT NULL,
  idempotency_request_id uuid NOT NULL UNIQUE,
  amount numeric(15,2) NOT NULL CHECK (amount >= 1),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN (
    'CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED', 'NEEDS_MANUAL_REVIEW'
  )),
  customer_name text,
  customer_email text,
  customer_phone text,
  cf_payment_id text,
  bank_reference text,
  payment_method text,
  paid_invoice_number text,
  webhook_verified boolean NOT NULL DEFAULT false,
  webhook_received_at timestamptz,
  settled_at timestamptz,
  settlement_error text,
  raw_order_payload jsonb,
  raw_webhook_payload jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pg_orders_tenant_created
  ON public.payment_gateway_orders (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pg_orders_source_invoice
  ON public.payment_gateway_orders (tenant_id, source_invoice_number, status);

CREATE INDEX IF NOT EXISTS idx_pg_orders_status_created
  ON public.payment_gateway_orders (status, created_at DESC);

ALTER TABLE public.payment_gateway_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_gateway_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.payment_gateway_orders TO service_role;

-- 2. Public New Tenant Workspace Signup Requests (Default 3-Day / 3-Seat Trial, Manual Approval)
CREATE TABLE IF NOT EXISTS public.saas_workspace_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  admin_name text NOT NULL,
  admin_email text NOT NULL,
  admin_mobile text NOT NULL,
  gstin text,
  requested_modules jsonb NOT NULL DEFAULT '["LEADS_ONLY","TASK_DELEGATION","SMART_CHECKLIST","ATTENDANCE"]'::jsonb,
  requested_seats integer NOT NULL DEFAULT 3 CHECK (requested_seats >= 1 AND requested_seats <= 10000),
  trial_days integer NOT NULL DEFAULT 3 CHECK (trial_days >= 1 AND trial_days <= 365),
  encrypted_password text,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
  rejection_reason text,
  approved_tenant_id uuid REFERENCES public.tenants(id),
  approved_tenant_code text,
  approved_modules jsonb,
  approved_seats integer,
  approved_trial_days integer,
  reviewed_by uuid,
  reviewed_at timestamptz,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_signup_pending_email
  ON public.saas_workspace_requests (lower(btrim(admin_email)))
  WHERE status = 'PENDING_APPROVAL';

CREATE INDEX IF NOT EXISTS idx_saas_signup_status_created
  ON public.saas_workspace_requests (status, created_at DESC);

ALTER TABLE public.saas_workspace_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saas_workspace_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.saas_workspace_requests TO service_role;

COMMIT;
