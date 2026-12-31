-- Apply before enabling working modes. Existing users and records remain unassigned.
begin;
alter table public.user_roles
  add column if not exists attendance_working_mode text check (attendance_working_mode in ('OFFICE','HYBRID','FIELD')),
  add column if not exists work_location_branch_code text;
alter table public.attendance_records add column if not exists geofence_checks jsonb;

create table if not exists public.attendance_geofence_policies (
  tenant_id uuid not null,
  branch_code text not null,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  revision uuid not null default gen_random_uuid(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key(tenant_id,branch_code)
);
create table if not exists public.attendance_geofence_locations (
  tenant_id uuid not null,
  id text not null,
  branch_code text not null,
  name text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_meters integer not null check (radius_meters between 20 and 10000),
  address text,
  is_active boolean not null default true,
  archived_at timestamptz,
  primary key(tenant_id,id)
);
create index if not exists attendance_geofence_branch on public.attendance_geofence_locations(tenant_id,branch_code) where archived_at is null;
alter table public.attendance_geofence_policies enable row level security;
alter table public.attendance_geofence_locations enable row level security;
revoke all on public.attendance_geofence_policies, public.attendance_geofence_locations from public, anon, authenticated;
grant select, insert, update on public.attendance_geofence_policies, public.attendance_geofence_locations to service_role;

-- Serialize edits including the shared All Branches view. Reject stale forms before archiving.
create or replace function public.save_attendance_geofence(
  p_tenant uuid, p_branch text, p_settings jsonb, p_locations jsonb, p_actor uuid, p_revision text
) returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare current_revision text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text, 0));
  select coalesce(string_agg(revision::text, ',' order by branch_code collate "C"), '') into current_revision
    from public.attendance_geofence_policies where tenant_id=p_tenant;
  if current_revision is distinct from p_revision then
    raise exception 'Policy changed. Refresh before saving.';
  end if;
  if p_locations is null or jsonb_typeof(p_locations) <> 'array' then raise exception 'Missing campus list'; end if;
  if p_branch <> '*' and not exists (select 1 from public.tenant_branches where tenant_id=p_tenant and branch_code=p_branch)
    then raise exception 'Unknown working branch'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_locations) as x(id text, branch_code text)
    where not exists (select 1 from public.tenant_branches b where b.tenant_id=p_tenant and b.branch_code=x.branch_code)
       or (p_branch <> '*' and (x.branch_code <> p_branch or exists (
         select 1 from public.attendance_geofence_locations l where l.tenant_id=p_tenant and l.id=x.id and l.branch_code<>p_branch)))
  ) then raise exception 'Invalid campus scope'; end if;
  insert into public.attendance_geofence_policies(tenant_id,branch_code,settings,updated_by)
    values (p_tenant,p_branch,p_settings,p_actor)
    on conflict (tenant_id,branch_code) do update set settings=excluded.settings,
      revision=gen_random_uuid(), updated_at=now(), updated_by=excluded.updated_by;
  update public.attendance_geofence_locations l set archived_at=now()
    where tenant_id=p_tenant and archived_at is null and (p_branch='*' or branch_code=p_branch)
    and not exists (select 1 from jsonb_array_elements(p_locations) x where x->>'id'=l.id);
  insert into public.attendance_geofence_locations(tenant_id,id,branch_code,name,latitude,longitude,radius_meters,address,is_active)
    select p_tenant,x.id,x.branch_code,x.name,x.latitude,x.longitude,x.radius_meters,x.address,x.is_active
    from jsonb_to_recordset(p_locations) x(id text,branch_code text,name text,latitude float8,longitude float8,radius_meters int,address text,is_active boolean)
    on conflict(tenant_id,id) do update set branch_code=excluded.branch_code,name=excluded.name,
      latitude=excluded.latitude,longitude=excluded.longitude,radius_meters=excluded.radius_meters,
      address=excluded.address,is_active=excluded.is_active,archived_at=null;
end $$;
revoke all on function public.save_attendance_geofence(uuid,text,jsonb,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.save_attendance_geofence(uuid,text,jsonb,jsonb,uuid,text) to service_role;
commit;
