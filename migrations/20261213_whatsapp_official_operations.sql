-- WhatsApp Official 4–7. Apply after 20261213_whatsapp_official_delivery.sql.
begin;

alter table public.whatsapp_templates add column if not exists wa_language text;

create table if not exists public.wa_official_template_sources (
  tenant_id uuid not null references public.tenants(id),
  workspace text not null check (workspace ~ '^TNT[0-9]+(-B[0-9]+)?$'),
  provider text not null,
  sender text not null,
  enabled boolean not null default false,
  next_run timestamptz not null default now(),
  templates jsonb not null default '[]'::jsonb check (jsonb_typeof(templates)='array'),
  source text not null default 'manual',
  last_error text,
  synced_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key(tenant_id,workspace,provider,sender)
);
create index if not exists wa_official_pending_sync on public.wa_official_template_sources(next_run) where enabled;

create table if not exists public.wa_official_replies (
  hook_id uuid not null references public.wa_official_hooks(id),
  account text not null,
  reply_key text not null check (reply_key ~ '^[a-f0-9]{32}$'),
  phone text not null check (phone ~ '^[1-9][0-9]{9,14}$'),
  author_id uuid not null,
  body text not null check (length(body) between 1 and 4096),
  state text not null default 'submitting' check (state in ('submitting','accepted','unconfirmed','failed')),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(hook_id,reply_key)
);
alter table public.wa_official_replies enable row level security;
alter table public.wa_official_template_sources enable row level security;
revoke all on public.wa_official_replies,public.wa_official_template_sources from public,anon,authenticated;
grant select,insert,update on public.wa_official_replies,public.wa_official_template_sources to service_role;
create index if not exists wa_official_reply_delta on public.wa_official_replies(hook_id,account,updated_at);
create index if not exists wa_official_chat_delta on public.wa_official_events(hook_id,account,received_at)
  where kind <> 'status';

-- Claim due sources atomically so overlapping cron requests never fetch the same page twice.
create or replace function public.wa_claim_template_sync()
returns table(tenant_id uuid,workspace text,provider text,sender text)
language sql set search_path='' as $$
  with due as (
    select s.ctid from public.wa_official_template_sources s
    where s.enabled and s.next_run <= now() and s.provider in ('meta','wati')
    order by s.next_run limit 3 for update skip locked
  )
  update public.wa_official_template_sources t set next_run=now()+interval '1 hour'
  from due where t.ctid=due.ctid
  returning t.tenant_id,t.workspace,t.provider,t.sender
$$;

create or replace function public.wa_official_chat_page(
  binding_id uuid, sender_id text, since_time timestamptz, before_time timestamptz, before_key text)
returns table(item_key text, phone text, direction text, state text, kind text,
              occurred_at timestamptz, changed_at timestamptz, payload jsonb)
language sql stable set search_path='' as $$
  select * from (
    select 'i'||e.event_key as item_key,e.phone,'in'::text as direction,'received'::text as state,e.kind,
      e.occurred_at,e.received_at as changed_at,e.payload
    from public.wa_official_events e
    where e.hook_id=binding_id and e.account=sender_id and e.kind <> 'status'
      and (since_time is null or e.received_at >= since_time)
    union all
    select 'o'||r.reply_key,r.phone,'out',r.state,'message',r.submitted_at,r.updated_at,jsonb_build_object('text',r.body)
    from public.wa_official_replies r
    where r.hook_id=binding_id and r.account=sender_id and (since_time is null or r.updated_at >= since_time)
  ) items where before_time is null or (items.changed_at,items.item_key) < (before_time,before_key)
  order by items.changed_at desc,items.item_key desc limit 151
$$;

-- One row per campaign and billing unit. Unknown charge stays null. No customer data leaves this aggregate.
create or replace function public.wa_official_campaign_costs(office_code text,gateway text,first_day date,last_day date)
returns table(campaign text,unit text,attempts bigint,accepted bigint,delivered bigint,reads bigint,
  failed bigint,charged bigint,amount numeric)
language sql stable set search_path='' as $$
  with receipts as (
    select l.wa_delivery d from public.whatsapp_message_logs l
    where l.wa_delivery is not null and l.wa_delivery->>'workspace'=office_code
      and l.wa_delivery->>'provider'=gateway and l.wa_delivery->>'source'='campaign'
      and l.sent_at >= (first_day::timestamp at time zone 'Asia/Kolkata')
      and l.sent_at < ((last_day+1)::timestamp at time zone 'Asia/Kolkata')
  )
  select coalesce(nullif(d->>'campaign',''),'Campaign'),coalesce(d->>'unit','unknown'),count(*),
    count(*) filter(where nullif(d->>'requestId','') is not null),
    count(*) filter(where d ? 'deliveredAt' or d ? 'readAt'), count(*) filter(where d ? 'readAt'),
    count(*) filter(where d ? 'failedAt' and not (d ? 'readAt' or d ? 'deliveredAt')),
    count(*) filter(where jsonb_typeof(d->'charge')='number'),
    sum(case when jsonb_typeof(d->'charge')='number' then (d->>'charge')::numeric end)
  from receipts group by 1,2 order by 3 desc,1,2
$$;

revoke all on function public.wa_claim_template_sync(), public.wa_official_chat_page(uuid,text,timestamptz,timestamptz,text),
  public.wa_official_campaign_costs(text,text,date,date) from public,anon,authenticated;
grant execute on function public.wa_claim_template_sync(), public.wa_official_chat_page(uuid,text,timestamptz,timestamptz,text),
  public.wa_official_campaign_costs(text,text,date,date) to service_role;
commit;
