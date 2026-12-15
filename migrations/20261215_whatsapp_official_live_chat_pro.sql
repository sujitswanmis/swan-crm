-- WhatsApp Official Live Chat Pro (additive only). Apply once from a privileged migration session.
begin;

create table if not exists public.wa_official_threads (
  hook_id uuid not null references public.wa_official_hooks(id),
  account text not null,
  phone text not null check (phone ~ '^[1-9][0-9]{9,14}$'),
  assigned_to uuid,
  assigned_name text,
  contact_name text,
  crm_type text,
  crm_id text,
  notes text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key(hook_id, account, phone)
);

alter table public.wa_official_threads enable row level security;
revoke all on public.wa_official_threads from public, anon, authenticated;
grant select, insert, update on public.wa_official_threads to service_role;

create index if not exists wa_official_threads_assignee_idx
  on public.wa_official_threads(hook_id, account, assigned_to);

commit;
