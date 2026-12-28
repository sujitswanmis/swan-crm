-- Attendance-only storage. Empty branch_name means the tenant default.
begin;
set local timezone = 'Asia/Kolkata';

create table if not exists public.attendance_gps_policies (
  tenant_id uuid not null,
  branch_name text not null default '',
  policy jsonb not null check (jsonb_typeof(policy) = 'object'),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, branch_name)
);

-- Only store a timestamp and the two flags while a duty violation is observed.
-- Never write these samples to attendance_records or trigger attendance sync.
create table if not exists public.attendance_gps_samples (
  attendance_id uuid not null,
  tenant_id uuid not null,
  user_id uuid not null,
  recorded_at timestamptz not null,
  gps_enabled boolean,
  location_mode text,
  primary key (attendance_id, recorded_at)
);
alter table public.attendance_gps_policies enable row level security;
alter table public.attendance_gps_samples enable row level security;
revoke all on public.attendance_gps_policies, public.attendance_gps_samples from anon, authenticated;
grant select, insert, update on public.attendance_gps_policies, public.attendance_gps_samples to service_role;

-- Completed intervals and the exact current start survive a second punch-in.
alter table public.attendance_records add column if not exists gps_duty_sessions jsonb;
commit;
