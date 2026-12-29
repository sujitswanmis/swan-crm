-- Duty-scoped evidence only. No coordinates, installation secrets or push tokens.
begin;
set local timezone = 'Asia/Kolkata';
create table if not exists public.attendance_tracking_events (
  tenant_id uuid not null,
  attendance_id uuid not null,
  user_id uuid not null,
  event_key text not null,
  kind text not null,
  stage smallint not null default 0 check (stage between 0 and 5),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  details jsonb not null default '{}',
  primary key (tenant_id,attendance_id,event_key)
);
create index if not exists attendance_tracking_time
  on public.attendance_tracking_events (tenant_id, attendance_id, occurred_at desc);
create table if not exists public.attendance_tracking_devices (
  tenant_id uuid not null, user_id uuid not null, installation uuid not null,
  registered_at timestamptz not null default now(),
  primary key (tenant_id,user_id)
);
alter table public.attendance_tracking_events enable row level security;
alter table public.attendance_tracking_devices enable row level security;
revoke all on public.attendance_tracking_events, public.attendance_tracking_devices from public,anon,authenticated;
grant select,insert,update on public.attendance_tracking_events, public.attendance_tracking_devices to service_role;

-- Indexed lookup per attendance row. A delayed upload must not look like a live fix.
create or replace function public.attendance_tracking_facts(p_ids uuid[])
returns table(attendance_id uuid,last_fix timestamptz,last_mock timestamptz,last_desktop timestamptz,has_events boolean)
language sql stable security invoker set search_path = public,pg_temp as $$
  select a.id,
    (select l.recorded_at from employee_live_locations l
      where l.user_id=a.user_id and (l.company=u.company or exists (
        select 1 from employee_device_health h where h.user_id=a.user_id::text
          and h.tenant_id=a.tenant_id and h.company=l.company))
        and l.recorded_at between a.in_time and least(now(),a.out_time)
        and not coalesce(l.is_mock_gps,false) and not coalesce(l.is_offline_synced,false)
        and l.accuracy_meters <= 300 and abs(extract(epoch from l.created_at-l.recorded_at))<=100
      order by l.recorded_at desc limit 1),
    (select l.recorded_at from employee_live_locations l where l.user_id=a.user_id and l.is_mock_gps
      and (l.company=u.company or exists (select 1 from employee_device_health h where h.user_id=a.user_id::text
        and h.tenant_id=a.tenant_id and h.company=l.company))
      and l.recorded_at between a.in_time and least(now(),a.out_time) order by l.recorded_at desc limit 1),
    (select max(s.last_active) from user_sessions s where s.user_id::text=a.user_id::text
      and s.last_active between a.in_time and least(now(),a.out_time) and s.device ~* 'windows|win32|win64|macintosh|desktop'),
    exists (select 1 from attendance_tracking_events e where e.tenant_id=a.tenant_id and e.attendance_id=a.id)
  from attendance_records a join user_roles u on u.user_id::text=a.user_id::text and u.tenant_id=a.tenant_id
  where a.id=any(p_ids) and a.in_time is not null;
$$;
revoke all on function public.attendance_tracking_facts(uuid[]) from public,anon,authenticated;
grant execute on function public.attendance_tracking_facts(uuid[]) to service_role;
commit;
