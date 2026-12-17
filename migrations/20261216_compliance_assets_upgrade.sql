-- Apply after 73, 75, 76 and 77. No historical rows are rewritten.
begin;

alter table public.asset_custody_logs add column if not exists recorded_at timestamptz default now();
alter table public.asset_maintenance_logs add column if not exists updated_at timestamptz default now();
alter table public.compliance_monthly_invoices add column if not exists payment_history jsonb default '[]'::jsonb;
alter table public.company_assets add column if not exists custody_event jsonb;
alter table public.compliance_alert_logs add column if not exists dispatch_key text;
alter table public.compliance_alert_logs add column if not exists invoice_id uuid;
create unique index if not exists spc_compliance_dispatch_once
  on public.compliance_alert_logs(tenant_id, dispatch_key) where dispatch_key is not null;
create index if not exists spc_custody_sync on public.asset_custody_logs(tenant_id, recorded_at);
create index if not exists spc_service_sync on public.asset_maintenance_logs(tenant_id, updated_at);

create or replace function public.spc_compliance_acknowledge(
  tenant uuid, asset_ids uuid[], employee uuid, employee_code text, employee_email text, employee_name text
) returns setof public.company_assets language plpgsql set search_path = public, pg_temp as $$
declare a public.company_assets;
begin
  for a in update public.company_assets set acknowledged_at = now(), updated_at = now()
    where tenant_id = tenant and id = any(asset_ids) and not is_archived
      and status = 'ASSIGNED' and acknowledged_at is null
      and (assigned_user_id = employee or (assigned_user_id is null and
        (upper(trim(assigned_emp_code)) = nullif(upper(trim(employee_code)), '')
         or lower(trim(assigned_email)) = nullif(lower(trim(employee_email)), ''))))
    returning *
  loop
    insert into public.asset_custody_logs
      (tenant_id,asset_id,action_type,emp_user_id,emp_email,emp_name,emp_code,condition_grade,
       acknowledged_by_emp,acknowledged_at,remarks,actor_user_id,actor_name)
    values (tenant,a.id,'ACKNOWLEDGE',employee,employee_email,employee_name,employee_code,
      a.condition_grade,true,now(),'Employee acknowledged receipt',employee,employee_name);
    return next a;
  end loop;
end $$;
revoke execute on function public.spc_compliance_acknowledge(uuid,uuid[],uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.spc_compliance_acknowledge(uuid,uuid[],uuid,text,text,text) to service_role;

create or replace function public.spc_compliance_renew(entry jsonb)
returns public.compliance_items language plpgsql set search_path = public, pg_temp as $$
declare h public.compliance_renewal_history; item public.compliance_items;
begin
  h := jsonb_populate_record(null::public.compliance_renewal_history, entry);
  select * into strict item from public.compliance_items
    where tenant_id = h.tenant_id and id = h.item_id and not is_archived for update;
  if item.expiry_date is distinct from h.previous_expiry_date or h.new_expiry_date <= item.expiry_date
    or h.new_expiry_date < item.issue_date or item.document_path is distinct from h.previous_document_path
    then raise exception 'Check renewal date and refresh the record'; end if;
  insert into public.compliance_renewal_history
    (tenant_id,item_id,previous_expiry_date,new_expiry_date,renewal_cost,payment_reference,previous_document_path,
     previous_document_name,new_document_path,new_document_name,remarks,renewed_by,renewed_by_name)
  values (item.tenant_id,item.id,item.expiry_date,h.new_expiry_date,h.renewal_cost,h.payment_reference,item.document_path,
    item.document_name,h.new_document_path,h.new_document_name,h.remarks,h.renewed_by,h.renewed_by_name);
  update public.compliance_items set expiry_date=h.new_expiry_date, workflow_status='ACTIVE',
    snoozed_until=null, document_path=h.new_document_path,document_name=h.new_document_name,
    updated_by=h.renewed_by,updated_at=now() where id=item.id and tenant_id=item.tenant_id returning * into item;
  return item;
end $$;
revoke execute on function public.spc_compliance_renew(jsonb) from public, anon, authenticated;
grant execute on function public.spc_compliance_renew(jsonb) to service_role;

-- Keep payment evidence on the same row, including a legacy opening balance where needed.
create or replace function public.spc_compliance_payment_history()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare prior numeric := 0;
begin
  new.payment_history := '[]'::jsonb;
  if tg_op = 'UPDATE' then
    prior := old.paid_amount;
    new.payment_history := coalesce(old.payment_history,'[]'::jsonb);
    if new.paid_amount < prior then raise exception 'Recorded payments cannot be reduced by editing or importing an invoice'; end if;
    if prior > 0 and new.payment_history = '[]'::jsonb then
      new.payment_history := jsonb_build_array(jsonb_build_object('amount',prior,'date',old.payment_date,
        'mode',old.payment_mode,'ref',old.payment_ref,'path',old.payment_doc_path,'opening',true));
    end if;
    if prior > 0 and new.paid_amount = prior then
      new.payment_date := old.payment_date; new.payment_mode := old.payment_mode;
      new.payment_ref := old.payment_ref; new.payment_doc_path := old.payment_doc_path; new.payment_doc_name := old.payment_doc_name;
    end if;
  end if;
  if new.paid_amount > new.bill_amount then raise exception 'Payment exceeds bill'; end if;
  if new.paid_amount > prior then
    new.payment_history := new.payment_history || jsonb_build_array(jsonb_build_object(
      'amount',new.paid_amount-prior,'date',coalesce(new.payment_date,(now() at time zone 'Asia/Kolkata')::date),
      'mode',new.payment_mode,'ref',new.payment_ref,'path',new.payment_doc_path,'by',new.updated_by,'at',now()));
  end if;
  return new;
end $$;
create or replace trigger spc_invoice_payments before insert or update of paid_amount,bill_amount on public.compliance_monthly_invoices
for each row execute function public.spc_compliance_payment_history();

-- The service row and its effect on the register must succeed together.
create or replace function public.spc_compliance_service()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare a public.company_assets;
begin
  new.updated_at := now();
  select * into strict a from public.company_assets where tenant_id=new.tenant_id and id=new.asset_id and not is_archived for update;
  if new.status='IN_PROGRESS' then
    a.status := 'IN_REPAIR';
  elsif a.status='IN_REPAIR' and (new.status='COMPLETED' or (tg_op='UPDATE' and old.status='IN_PROGRESS'))
    and not exists (select 1 from public.asset_maintenance_logs where tenant_id=new.tenant_id and asset_id=new.asset_id
      and id<>new.id and status='IN_PROGRESS') then
    a.status := case when a.assigned_user_id is not null or nullif(trim(a.assigned_emp_code),'') is not null
      or nullif(trim(a.assigned_email),'') is not null then 'ASSIGNED' else 'AVAILABLE' end;
  end if;
  if new.next_due_date is not null then
    if new.service_type='INSURANCE_RENEWAL' then a.insurance_expiry := new.next_due_date;
    else a.next_service_due := new.next_due_date; end if;
  end if;
  update public.company_assets set status=a.status, insurance_expiry=a.insurance_expiry,
    next_service_due=a.next_service_due, updated_at=now() where tenant_id=new.tenant_id and id=new.asset_id;
  return new;
end $$;
create or replace trigger spc_service_sync_record before insert or update on public.asset_maintenance_logs
for each row execute function public.spc_compliance_service();

create or replace function public.spc_compliance_custody()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare evt jsonb := new.custody_event; holder public.company_assets;
begin
  if evt is null or (tg_op='UPDATE' and evt=old.custody_event) then return new; end if;
  if evt->>'type' in ('RETURN','RETIRE') then holder := old; else holder := new; end if;
  insert into public.asset_custody_logs
    (tenant_id,asset_id,action_type,emp_user_id,emp_email,emp_name,emp_code,department,condition_grade,
     accessories_json,remarks,actor_user_id,actor_name,created_at)
  values (new.tenant_id,new.id,evt->>'type',holder.assigned_user_id,holder.assigned_email,
    holder.assigned_emp_name,holder.assigned_emp_code,holder.assigned_department,new.condition_grade,
    coalesce(evt->'accessories',new.accessories_json,'[]'::jsonb),evt->>'remarks',new.updated_by,evt->>'actor',
    case when evt->>'type' in ('ISSUE','TRANSFER') then coalesce(new.assigned_at,now()) else now() end);
  return new;
end $$;
create or replace trigger spc_custody_record after insert or update of custody_event on public.company_assets
for each row execute function public.spc_compliance_custody();
commit;
