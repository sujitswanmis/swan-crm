'use client';
import React,{useMemo,useState} from 'react';
import {formatIntegrationTime} from '@/config/integrationsConfig';
import IntegrationTable from './IntegrationTable';
import MappingEditor,{Button,Field,Notice} from './MappingEditor';
const empty=()=>({name:'',status:'paused',page_id:'',form_ids:[],mapping:'{}',defaults:{},sync_interval_minutes:60});
const inputClass='crm-saas-input w-full px-3 py-2.5 border border-solid border-line rounded-xl bg-surface text-ink box-border text-sm';
export default function MetaLeadAdsPanel({scope,scopeKey,bootstrap,canManage,onAction,loadRows,refreshKey}) {
  const [selected,setSelected]=useState(null),[form,setForm]=useState(empty),[assets,setAssets]=useState({pages:[],forms:[]}),[error,setError]=useState(''),[since,setSince]=useState('');
  const update=(key,value)=>setForm(previous=>({...previous,[key]:value}));
  const columns=useMemo(()=>[
    {key:'name',label:'Meta connection',width:210},{key:'branch_code',label:'Branch',width:190,render:row=>row.branch_code || 'All Branches'},
    {key:'status',label:'Status',width:130},{key:'forms',label:'Forms',width:110,render:row=>row.config.form_ids?.length || 0},
    {key:'last_run_at',label:'Last sync (IST)',width:200,render:row=>formatIntegrationTime(row.last_run_at)},
    {key:'actions',label:'Actions',width:230,render:row=><div className="flex gap-1.5 flex-wrap"><Button secondary onClick={()=>{setSelected(row);setForm({...empty(),...row.config,name:row.name,status:row.status==='enabled'?'enabled':'paused',mapping:JSON.stringify(row.config.mapping || {},null,2)});setAssets({pages:[],forms:[]});setError('');}}>Select</Button><Button secondary disabled={!canManage||row.status!=='enabled'} onClick={()=>onAction({command:'queue_connection',type:'meta',code:row.code,since})}>Sync leads</Button></div>},
  ],[canManage,onAction,since]);
  const loadAssets=async pageId=>{
    const result=await onAction({command:'meta_assets',code:selected.code,pageId:pageId || undefined});
    if(result.success)setAssets({pages:result.pages,forms:result.forms});
  };
  const save=async event=>{
    event.preventDefault();setError('');
    try {
      const result=await onAction({command:'save_connection',type:'meta',code:selected?.code,expectedUpdatedAt:selected?.updated_at,name:form.name,status:form.status,config:{...form,mapping:JSON.parse(form.mapping)}});
      if(result.success){setSelected(null);setForm(empty());setAssets({pages:[],forms:[]});}
    }catch{setError('Correct the JSON mapping before saving.');}
  };
  const canConnect=canManage&&bootstrap.setup.enabled&&bootstrap.setup.meta.ready;
  return (
    <>
      {!bootstrap.setup.meta.ready&&<Notice>Meta app setup is pending. Configure the app credentials, supported Graph API version, public HTTPS origin and webhook verification token before connecting.</Notice>}
      {typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('integration_result')==='connected'&&<Notice tone="success">Meta authorization completed. Select the connection, load its authorized Pages, choose forms, and enable sync.</Notice>}
      {error&&<Notice tone="error">{error}</Notice>}
      <div className="mb-3.5">
        <Field label="Manual sync from date (IST)" help="Leave blank for the last 7 days. Historical availability depends on Meta; the requested range is limited to 90 days.">
          <input type="date" value={since} onChange={event=>setSince(event.target.value)} className={`${inputClass} max-w-[280px] tabular-nums`}/>
        </Field>
      </div>
      <IntegrationTable columns={columns} resource="connections" type="meta" loadRows={loadRows} refreshKey={refreshKey} scopeKey={scopeKey} statuses={['enabled','paused','reconnect']}/>
      <form onSubmit={save} className="crm-saas-card p-5 rounded-2xl border border-solid border-line bg-surface mb-4">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-2">
          <h3 className="m-0 text-base font-semibold text-ink">{selected?'Configure':'Create'} Meta Lead Ads connection</h3>
          {selected&&<Button secondary onClick={()=>{setSelected(null);setForm(empty());setAssets({pages:[],forms:[]});}}>New connection</Button>}
        </div>
        <p className="m-0 mb-4 text-[0.82rem] text-muted">Create a paused connection, connect Meta, select authorized Page/forms, then enable it. Each form has one active routing destination.</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
          <Field label="Connection name"><input required maxLength={120} value={form.name} onChange={event=>update('name',event.target.value)} className={inputClass}/></Field>
          <Field label="Status"><select value={form.status} onChange={event=>update('status',event.target.value)} className={inputClass}><option value="paused">Paused</option><option value="enabled" disabled={!selected?.has_credentials||!bootstrap.setup.enabled}>Enabled</option></select></Field>
          <Field label="Catch-up interval (minutes)"><input type="number" min={15} max={1440} value={form.sync_interval_minutes} onChange={event=>update('sync_interval_minutes',Number(event.target.value))} className={`${inputClass} tabular-nums`}/></Field>
        </div>
        {selected&&(
          <div className="flex gap-2 flex-wrap my-4">
            <a
              className={`crm-saas-btn-primary border-0 px-3.5 py-2 rounded-xl text-sm font-semibold no-underline inline-flex items-center ${canConnect?'opacity-100':'opacity-50 pointer-events-none'}`}
              aria-disabled={!canConnect}
              href={canConnect?`/api/integrations/meta/connect?${new URLSearchParams({tenant:scope.tenantCode,connection:selected.code,...(selected.branch_code || scope.branchCode?{branch:selected.branch_code || scope.branchCode}:{})})}`:undefined}
            >
              {selected.has_credentials?'Reconnect Meta':'Connect Meta'}
            </a>
            <Button secondary disabled={!canManage||!selected.has_credentials} onClick={()=>loadAssets(form.page_id)}>Load authorized Pages & forms</Button>
          </div>
        )}
        {assets.pages.length>0&&(
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 my-4">
            <Field label="Facebook Page">
              <select value={form.page_id} className={inputClass} onChange={event=>{const id=event.target.value;update('page_id',id);update('form_ids',[]);setAssets(previous=>({...previous,forms:[]}));if(id)loadAssets(id);}}>
                <option value="">Select Page</option>
                {assets.pages.map(page=><option key={page.id} value={page.id}>{page.name} · {page.id}</option>)}
              </select>
            </Field>
            <div>
              <strong className="text-[0.82rem] text-ink">Instant Forms</strong>
              <div className="max-h-[240px] overflow-auto mt-2 rounded-xl border border-solid border-line bg-raised p-2">
                {assets.forms.map(item=>(
                  <label key={item.id} className="flex items-center gap-2 py-1.5 px-2 text-[0.82rem] text-ink cursor-pointer rounded-lg hover:bg-surface">
                    <input type="checkbox" checked={form.form_ids.includes(item.id)} onChange={event=>update('form_ids',event.target.checked?[...form.form_ids,item.id]:form.form_ids.filter(id=>id!==item.id))} className="border border-solid border-line-strong rounded"/>
                    <span>{item.name} · <span className="tabular-nums text-muted">{item.id}</span></span>
                  </label>
                ))}
                {!assets.forms.length&&<p className="m-0 p-2 text-xs text-muted">Select a Page to load its forms.</p>}
              </div>
            </div>
          </div>
        )}
        {selected&&!assets.pages.length&&<p className="m-0 my-3 text-xs text-muted tabular-nums">Saved Page: {form.page_id || 'Not selected'} · {form.form_ids.length} selected form(s)</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 my-4">
          <Field label="Default lead stage"><select value={form.defaults.status || ''} onChange={event=>update('defaults',{...form.defaults,status:event.target.value})} className={inputClass}><option value="">First active tenant stage</option>{bootstrap.lookups.stages.map(stage=><option key={stage.code} value={stage.code}>{stage.label}</option>)}</select></Field>
          <Field label="Default employee"><select value={form.defaults.assigned_to || ''} onChange={event=>update('defaults',{...form.defaults,assigned_to:event.target.value})} className={inputClass}><option value="">Unassigned</option>{bootstrap.lookups.employees.map(employee=><option key={employee.name} value={employee.name}>{employee.code} — {employee.name}</option>)}</select></Field>
          <Field label="Default source"><input value={form.defaults.source || ''} onChange={event=>update('defaults',{...form.defaults,source:event.target.value})} placeholder="Facebook" className={inputClass}/></Field>
        </div>
        <MappingEditor value={form.mapping} onChange={value=>update('mapping',value)} help={'CRM field → Meta question field name. Empty mapping recognizes full_name, phone_number, email and company_name. Unmapped custom answers are preserved in the requirement.'}/>
        <Button type="submit" disabled={!canManage||!form.name} className="mt-3.5">Save Meta connection</Button>
      </form>
      <Notice>Meta webhook callback: <code className="font-mono text-xs">/api/integrations/meta/webhook</code>. Subscribe to the Page <code className="font-mono text-xs">leadgen</code> field and verify one test lead before production activation. API version and approved permissions must match your Meta app.</Notice>
    </>
  );
}
