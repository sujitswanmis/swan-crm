-- WhatsApp Official Delta Sync (additive only). Apply once from a privileged migration session.
begin;

alter table public.whatsapp_templates
  add column if not exists updated_at timestamptz not null default now();

alter table public.whatsapp_automations
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.wa_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

revoke all on function public.wa_touch_updated_at() from public, anon, authenticated;

drop trigger if exists wa_templates_touch_updated_at on public.whatsapp_templates;
create trigger wa_templates_touch_updated_at
  before update on public.whatsapp_templates
  for each row execute function public.wa_touch_updated_at();

drop trigger if exists wa_automations_touch_updated_at on public.whatsapp_automations;
create trigger wa_automations_touch_updated_at
  before update on public.whatsapp_automations
  for each row execute function public.wa_touch_updated_at();

create index if not exists wa_templates_updated_at_idx
  on public.whatsapp_templates(updated_at desc);

create index if not exists wa_automations_updated_at_idx
  on public.whatsapp_automations(updated_at desc);

create index if not exists wa_campaign_summary_delta_idx
  on public.whatsapp_message_logs(created_at desc)
  where status ilike '[CAMPAIGN_SUMMARY]%';

commit;
