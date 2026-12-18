-- Only the server-side service role may read CDRs or advance a sync cursor.
begin;

create table if not exists public.plivo_cdr_records (
  account_key text not null,
  call_uuid text not null,
  tenant_id uuid,
  branch_id text,
  crm_session_id text,
  from_number text,
  to_number text,
  call_direction text,
  initiation_time timestamptz,
  answer_time timestamptz,
  end_time timestamptz not null,
  call_duration integer,
  bill_duration integer,
  hangup_cause_name text,
  hangup_source text,
  total_amount numeric,
  currency text,
  synced_at timestamptz not null default now(),
  primary key (account_key, call_uuid),
  check (tenant_id is not null or (branch_id is null and crm_session_id is null))
);
create index if not exists plivo_cdr_by_tenant_time
  on public.plivo_cdr_records (tenant_id, account_key, end_time desc, call_uuid);
create index if not exists plivo_cdr_by_branch_time
  on public.plivo_cdr_records (tenant_id, branch_id, end_time desc);

create table if not exists public.plivo_cdr_sync_state (
  account_key text primary key,
  progress jsonb not null default '{}'::jsonb,
  lock_id uuid,
  locked_until timestamptz,
  last_attempt timestamptz,
  last_success timestamptz,
  failed_attempts integer not null default 0,
  error_code text,
  revision bigint not null default 0
);
alter table public.plivo_cdr_records enable row level security;
alter table public.plivo_cdr_sync_state enable row level security;
revoke all on public.plivo_cdr_records, public.plivo_cdr_sync_state from public, anon, authenticated;
grant select, insert, update on public.plivo_cdr_records, public.plivo_cdr_sync_state to service_role;

create or replace function public.claim_plivo_cdr_sync(p_account text, p_lock uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  insert into public.plivo_cdr_sync_state as s (account_key, lock_id, locked_until, last_attempt)
    values (p_account, p_lock, now() + interval '75 seconds', now())
  on conflict (account_key) do update set
    lock_id = excluded.lock_id, locked_until = excluded.locked_until, last_attempt = now()
  where s.locked_until is null or s.locked_until < now()
  returning progress into result;
  return result;
end $$;

-- Resolve ownership exclusively from a unique session/agent/user match. Unmatched or
-- ambiguous legs stay inaccessible, including to users with all-branch access.
create or replace function public.save_plivo_cdr_batch(
  p_account text, p_lock uuid, p_rows jsonb, p_progress jsonb, p_success timestamptz
) returns integer language plpgsql security invoker set search_path = '' as $$
declare changed integer;
begin
  perform 1 from public.plivo_cdr_sync_state where account_key = p_account
    and lock_id = p_lock and locked_until > now() for update;
  if not found then raise exception 'CDR lease expired'; end if;
  if jsonb_array_length(p_rows) > 20 then raise exception 'CDR batch too large'; end if;

  with incoming as (
    select * from jsonb_to_recordset(p_rows) as r(
      call_uuid text, parent_call_uuid text, from_number text, to_number text, call_direction text,
      initiation_time timestamptz, answer_time timestamptz, end_time timestamptz,
      call_duration integer, bill_duration integer, hangup_cause_name text, hangup_source text,
      total_amount numeric, currency text
    )
  ), matches as (
    select i.call_uuid, s.id::text as session_id, u.tenant_id, b.id::text as branch_id,
           count(*) over (partition by i.call_uuid) as match_count
    from incoming i
    join public.call_sessions s on s.agent_call_uuid::text in (i.call_uuid, i.parent_call_uuid)
                               or s.customer_call_uuid::text in (i.call_uuid, i.parent_call_uuid)
    left join public.call_agents a on a.id = s.agent_id
    left join public.user_roles u on u.user_id::text = coalesce(a.user_id::text, s.user_id)
      and (s.user_id is null or a.user_id is null or s.user_id = a.user_id::text)
    left join public.tenant_branches b on b.tenant_id = u.tenant_id and b.branch_code = u.branch_code
  )
  insert into public.plivo_cdr_records as old (
    account_key, call_uuid, tenant_id, branch_id, crm_session_id, from_number, to_number,
    call_direction, initiation_time, answer_time, end_time, call_duration, bill_duration,
    hangup_cause_name, hangup_source, total_amount, currency
  )
  select p_account, i.call_uuid, m.tenant_id, m.branch_id, m.session_id, i.from_number, i.to_number,
         i.call_direction, i.initiation_time, i.answer_time, i.end_time, i.call_duration, i.bill_duration,
         i.hangup_cause_name, i.hangup_source, i.total_amount, i.currency
  from incoming i left join matches m on m.call_uuid = i.call_uuid and m.match_count = 1 and m.tenant_id is not null
  on conflict (account_key, call_uuid) do update set
    tenant_id = excluded.tenant_id, branch_id = excluded.branch_id, crm_session_id = excluded.crm_session_id,
    from_number = excluded.from_number, to_number = excluded.to_number, call_direction = excluded.call_direction,
    initiation_time = excluded.initiation_time, answer_time = excluded.answer_time, end_time = excluded.end_time,
    call_duration = excluded.call_duration, bill_duration = excluded.bill_duration,
    hangup_cause_name = excluded.hangup_cause_name, hangup_source = excluded.hangup_source,
    total_amount = excluded.total_amount, currency = excluded.currency, synced_at = now()
  where (old.tenant_id is null or old.tenant_id = excluded.tenant_id)
    and (to_jsonb(old) - 'synced_at') is distinct from (to_jsonb(excluded) - 'synced_at');
  get diagnostics changed = row_count;

  update public.plivo_cdr_sync_state set progress = p_progress, revision = revision + changed,
    last_success = coalesce(p_success, last_success)
  where account_key = p_account and lock_id = p_lock;
  return changed;
end $$;

create or replace function public.finish_plivo_cdr_sync(p_account text, p_lock uuid, p_error text)
returns void language sql security invoker set search_path = '' as $$
  update public.plivo_cdr_sync_state set lock_id = null, locked_until = null, error_code = p_error,
    failed_attempts = case when p_error is null then 0 else failed_attempts + 1 end
  where account_key = p_account and lock_id = p_lock;
$$;

-- The same tenant, date and search predicates apply to totals, pages and Excel.
create or replace function public.read_plivo_cdr(
  p_account text, p_tenant uuid, p_branches text[], p_start timestamptz, p_end timestamptz,
  p_search text, p_offset integer, p_limit integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with filtered as materialized (
    select call_uuid, from_number, to_number, call_direction, initiation_time, answer_time,
           end_time, call_duration, bill_duration, hangup_cause_name, hangup_source, total_amount, currency
    from public.plivo_cdr_records
    where tenant_id = p_tenant and account_key = p_account
      and (p_branches is null or branch_id = any(p_branches))
      and (p_start is null or end_time >= p_start) and (p_end is null or end_time < p_end)
      and (p_search = '' or strpos(lower(concat_ws(' ', from_number, to_number, call_direction,
           hangup_cause_name, hangup_source, call_uuid)), lower(p_search)) > 0)
  ), page as (
    select * from filtered order by end_time desc, call_uuid
    limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'calls', coalesce((select jsonb_agg(to_jsonb(p) order by p.end_time desc, p.call_uuid) from page p), '[]'::jsonb),
    'total', count(*), 'incoming', count(*) filter (where call_direction = 'inbound'),
    'outgoing', count(*) filter (where call_direction = 'outbound'),
    'duration', coalesce(sum(call_duration),0),
    'costs', (select jsonb_object_agg(unit, amount) from (
      select coalesce(currency,'unspecified') as unit, sum(total_amount)::text as amount
      from filtered where total_amount is not null group by currency
    ) costs)
  ) from filtered;
$$;

revoke all on function public.claim_plivo_cdr_sync(text,uuid),
  public.finish_plivo_cdr_sync(text,uuid,text),
  public.save_plivo_cdr_batch(text,uuid,jsonb,jsonb,timestamptz),
  public.read_plivo_cdr(text,uuid,text[],timestamptz,timestamptz,text,integer,integer)
  from public, anon, authenticated;
grant execute on function public.claim_plivo_cdr_sync(text,uuid),
  public.finish_plivo_cdr_sync(text,uuid,text),
  public.save_plivo_cdr_batch(text,uuid,jsonb,jsonb,timestamptz),
  public.read_plivo_cdr(text,uuid,text[],timestamptz,timestamptz,text,integer,integer)
  to service_role;
notify pgrst, 'reload schema';
commit;
