-- WhatsApp Official only. Apply once from a privileged migration session.
begin;
create table if not exists public.wa_official_hooks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  workspace text not null check (workspace ~ '^TNT[0-9]+(-B[0-9]+)?$'),
  provider text not null,
  adapter text not null check (adapter in ('apitxt','meta','signed-json')),
  account text not null,
  sealed text not null,
  enabled boolean not null default true,
  unique(tenant_id,workspace,provider),
  unique(adapter,account)
);
create table if not exists public.wa_official_events (
  hook_id uuid not null references public.wa_official_hooks(id),
  event_key text not null,
  account text not null,
  kind text not null check (kind in ('message','media','flow','status')),
  phone text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  primary key(hook_id,event_key)
);
create index if not exists wa_official_inbox on public.wa_official_events
  (hook_id,account,phone,occurred_at desc) where kind <> 'status';
create index if not exists wa_official_receipts on public.wa_official_events
  (hook_id,account,phone,occurred_at) where kind='status';
create table if not exists public.wa_official_test_guard (
  fingerprint text primary key,
  claimed_at timestamptz not null default now()
);
alter table public.wa_official_hooks enable row level security;
alter table public.wa_official_events enable row level security;
alter table public.wa_official_test_guard enable row level security;
revoke all on public.wa_official_hooks, public.wa_official_events, public.wa_official_test_guard from public, anon, authenticated;
grant select, insert, update on public.wa_official_hooks to service_role;
grant select, insert on public.wa_official_events to service_role;
grant select, insert, update on public.wa_official_test_guard to service_role;

alter table public.whatsapp_message_logs add column if not exists wa_delivery jsonb;
alter table public.whatsapp_message_logs add column if not exists wa_updated_at timestamptz;
create index if not exists wa_official_log_changes on public.whatsapp_message_logs(wa_updated_at) where wa_updated_at is not null;
create index if not exists wa_official_log_receipt on public.whatsapp_message_logs
  ((wa_delivery->>'workspace'), (wa_delivery->>'provider'), (wa_delivery->>'phone')) where wa_delivery is not null;

create or replace function public.wa_claim_test(fingerprint_in text)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.wa_official_test_guard as g(fingerprint) values(fingerprint_in)
    on conflict(fingerprint) do update set claimed_at=now()
    where g.claimed_at <= now()-interval '30 seconds';
  return found;
end $$;

-- Keep status times independently. Late 'sent' events cannot undo 'read' or 'delivered'.
create or replace function public.wa_receive_event(hook uuid, item jsonb)
returns boolean language plpgsql set search_path = '' as $$
declare
  binding public.wa_official_hooks%rowtype;
  state text := item->>'state';
  stamp timestamptz := (item->>'at')::timestamptz;
  details jsonb := item->'payload';
begin
  select * into strict binding from public.wa_official_hooks
    where id=hook and enabled and account=item->>'account' for share;
  if item->>'kind'='status' then
    perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(binding.workspace,binding.provider,binding.account,item->>'phone')::text,0));
  end if;
  insert into public.wa_official_events(hook_id,event_key,account,kind,phone,occurred_at,payload)
    values(hook,item->>'key',binding.account,item->>'kind',item->>'phone',stamp,details)
    on conflict do nothing;
  if not found then return false; end if;
  if item->>'kind'='status' and state in ('sent','delivered','read','failed') then
    update public.whatsapp_message_logs set
      wa_delivery = wa_delivery || jsonb_build_object(state||'At',stamp) ||
        case when state='failed' then jsonb_build_object('failureCode',details->>'code','reason',details->>'reason') else '{}'::jsonb end,
      wa_updated_at=clock_timestamp()
    where wa_delivery is not null
      and wa_delivery->>'workspace'=binding.workspace
      and wa_delivery->>'provider'=binding.provider
      and wa_delivery->>'phone'=item->>'phone'
      and wa_delivery->>'account'=binding.account
      and (wa_delivery->>'requestId' = any(array(select jsonb_array_elements_text(details->'ids')))
        or wa_delivery->>'wamid' = any(array(select jsonb_array_elements_text(details->'ids'))))
      and (wa_delivery->>(state||'At') is null or (wa_delivery->>(state||'At'))::timestamptz > stamp);
  end if;
  return true;
end $$;
-- A fast callback may arrive before the send action writes its receipt.
-- Serialize the two transactions per sender and recipient. Only tracked Official
-- submissions run this trigger. Existing chat and legacy rows have no wa_delivery.
create or replace function public.wa_attach_early_receipts()
returns trigger language plpgsql set search_path = '' as $$
declare
  d jsonb := new.wa_delivery;
  e record;
  state text;
begin
  if tg_op='UPDATE' and old.wa_delivery->>'requestId' is not distinct from d->>'requestId'
    and old.wa_delivery->>'wamid' is not distinct from d->>'wamid' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(d->>'workspace',d->>'provider',d->>'account',d->>'phone')::text,0));
  for e in
    select ev.occurred_at,ev.payload from public.wa_official_events ev
      join public.wa_official_hooks h on ev.hook_id=h.id and ev.account=h.account
      where h.workspace=d->>'workspace' and h.provider=d->>'provider' and h.account=d->>'account'
        and ev.phone=d->>'phone' and ev.kind='status'
        and (ev.payload->'ids' ? (d->>'requestId') or ev.payload->'ids' ? (d->>'wamid'))
      order by ev.occurred_at asc
  loop
    state := e.payload->>'state';
    if state in ('sent','delivered','read','failed') and d->>(state||'At') is null then
      d := d || jsonb_build_object(state||'At',e.occurred_at);
      if state='failed' then
        d := d || jsonb_build_object('failureCode',e.payload->>'code','reason',e.payload->>'reason');
      end if;
    end if;
  end loop;
  new.wa_delivery := d;
  new.wa_updated_at := clock_timestamp();
  return new;
end $$;
revoke all on function public.wa_attach_early_receipts() from public, anon, authenticated;
grant execute on function public.wa_attach_early_receipts() to service_role;
create or replace trigger wa_official_early_receipt
  before insert or update of wa_delivery on public.whatsapp_message_logs
  for each row when (new.wa_delivery is not null and new.wa_delivery->>'account' <> ''
    and new.wa_delivery->>'requestId' <> '') execute function public.wa_attach_early_receipts();

revoke all on function public.wa_claim_test(text), public.wa_receive_event(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wa_claim_test(text), public.wa_receive_event(uuid,jsonb) to service_role;
commit;
