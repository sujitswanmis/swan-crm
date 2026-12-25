'use client';
import React,{useMemo,useState} from 'react';
import {formatIntegrationTime,LEAD_EVENTS} from '@/config/integrationsConfig';
import IntegrationTable from './IntegrationTable';
import MappingEditor,{Button,Field,Notice} from './MappingEditor';

const inputClass='crm-saas-input w-full px-3 py-2.5 border border-solid border-line rounded-xl bg-surface text-ink box-border text-sm';
const emptyForm=()=>({name:'',status:'paused',url:'',method:'GET',direction:'pull',auth_type:'none',auth_header:'X-API-Key',auth_mode:'hmac',records_path:'data',next_cursor_path:'',cursor_parameter:'cursor',sync_interval_minutes:15,events:['lead.created'],defaults:{},mapping:'{"name":"name","phone":"phone","email":"email","requirement":"requirement","external_id":"id"}',query:'{}',request_mapping:'{}',token:'',username:'',password:''});
export function ConnectionEditor({type='external',scope,scopeKey,bootstrap,canManage,onAction,loadRows,refreshKey}) {
  const [form,setForm]=useState(()=>({...emptyForm(),method:type==='outgoing'?'POST':'GET',mapping:type==='outgoing'?'{}':emptyForm().mapping}));
  const [editing,setEditing]=useState(null),[error,setError]=useState(''),[rotate,setRotate]=useState(null),[leadCode,setLeadCode]=useState(''),[copied,setCopied]=useState('');
  const title={external:'External API connection',incoming:'Incoming webhook',outgoing:'Outgoing webhook'}[type];
  const update=(key,value)=>setForm(previous=>({...previous,[key]:value}));
  const reset=()=>{setEditing(null);setError('');setForm({...emptyForm(),method:type==='outgoing'?'POST':'GET',mapping:type==='outgoing'?'{}':emptyForm().mapping});};
  const select=row=>{
    setEditing(row);setError('');setForm({...emptyForm(),...row.config,name:row.name,status:row.status==='enabled'?'enabled':'paused',mapping:JSON.stringify(row.config.mapping || {},null,2),query:JSON.stringify(row.config.query || {},null,2),request_mapping:JSON.stringify(row.config.request_mapping || {},null,2),token:'',username:'',password:''});
  };
  const copyUrl=async row=>{try{await navigator.clipboard.writeText(`${window.location.origin}/api/integrations/incoming/${row.code}`);setCopied(row.code);}catch{setError('Clipboard unavailable. Copy the endpoint shown below manually.');}};
  const columns=useMemo(()=>[
    {key:'name',label:'Connection',width:210},{key:'branch_code',label:'Branch',width:190,render:row=>row.branch_code || 'All Branches'},
    {key:'status',label:'Status',width:120},{key:'last_run_at',label:'Last run (IST)',width:200,render:row=>formatIntegrationTime(row.last_run_at)},
    {key:'actions',label:'Actions',width:360,render:row=><div className="flex gap-1.5 flex-wrap">
      <Button secondary onClick={()=>select(row)}>{canManage?'Edit':'View'}</Button>
      {type==='incoming'?<Button secondary onClick={()=>copyUrl(row)}>Copy endpoint</Button>:<Button secondary disabled={!canManage||row.status!=='enabled'} onClick={()=>onAction({command:'queue_connection',type,code:row.code,...(type==='external'&&row.config.direction==='push'?{leadCode}:{})})}>{type==='outgoing'?'Queue test':row.config.direction==='push'?'Push lead':'Run pull'}</Button>}
      {type==='external'&&row.config.direction==='pull'&&<Button secondary disabled={!canManage||!bootstrap.setup.enabled} onClick={()=>onAction({command:'test_connection',type,code:row.code})}>Test GET</Button>}
      {type!=='external'&&<Button secondary disabled={!canManage} onClick={()=>setRotate(row)}>Rotate secret</Button>}
    </div>},
  // Selection only copies row values; it does not capture the current draft.
  ],[canManage,type,leadCode,bootstrap.setup.enabled,onAction]);
  const submit=async event=>{
    event.preventDefault();setError('');
    try {
      const config={...form,mapping:JSON.parse(form.mapping),query:JSON.parse(form.query),request_mapping:JSON.parse(form.request_mapping)};
      for(const key of ['name','status','token','username','password']) delete config[key];
      const result=await onAction({command:'save_connection',type,code:editing?.code,expectedUpdatedAt:editing?.updated_at,name:form.name,status:form.status,config,credentials:{token:form.token,username:form.username,password:form.password}});
      if(result.success)reset();
    } catch{setError('Correct the JSON mapping/query configuration before saving.');}
  };
  return (
    <>
      {error&&<Notice tone="error">{error}</Notice>}
      {copied&&<Notice>Webhook endpoint copied.</Notice>}
      {type==='external'&&(
        <div className="mb-3.5">
          <Field label="Lead code for manual push" help="Used by the Push lead button on a saved push connection.">
            <input value={leadCode} onChange={event=>setLeadCode(event.target.value)} placeholder="CRM lead code" className={`${inputClass} max-w-[400px]`}/>
          </Field>
        </div>
      )}
      <IntegrationTable columns={columns} resource="connections" type={type} loadRows={loadRows} refreshKey={refreshKey} scopeKey={scopeKey} statuses={['enabled','paused','reconnect']}/>
      {rotate&&(
        <Notice>
          Rotate the signing secret for “{rotate.name}”? Current sender/receiver signatures will stop matching immediately.
          <div className="flex gap-2 mt-2.5">
            <Button disabled={!canManage} onClick={async()=>{const result=await onAction({command:'rotate_webhook_secret',type,code:rotate.code});if(result.success)setRotate(null);}}>Rotate now</Button>
            <Button secondary onClick={()=>setRotate(null)}>Cancel</Button>
          </div>
        </Notice>
      )}
      <form onSubmit={submit} className="crm-saas-card p-5 rounded-2xl border border-solid border-line bg-surface mb-4">
        <div className="flex flex-wrap justify-between items-center gap-2.5 mb-2">
          <h3 className="m-0 text-base font-semibold text-ink">{editing?'Edit':'Create'} {title}</h3>
          {editing&&<Button secondary onClick={reset}>New connection</Button>}
        </div>
        {editing&&<p className="m-0 mb-4 text-xs text-muted tabular-nums">{editing.code} · {editing.branch_code || 'All Branches'}{editing.has_credentials?' · Credentials saved; leave credential fields blank to preserve them.':''}</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
          <Field label="Connection name"><input required maxLength={120} value={form.name} onChange={event=>update('name',event.target.value)} className={inputClass}/></Field>
          <Field label="Status"><select value={form.status} onChange={event=>update('status',event.target.value)} className={inputClass}><option value="paused">Paused</option><option value="enabled" disabled={!bootstrap.setup.enabled}>Enabled</option></select></Field>
          {type!=='incoming'&&<Field label="Destination HTTPS URL"><input type="url" required value={form.url} onChange={event=>update('url',event.target.value)} className={inputClass} placeholder="https://example.com/api/leads"/></Field>}
          {type==='external'&&<Field label="Direction"><select value={form.direction} onChange={event=>{update('direction',event.target.value);update('method',event.target.value==='pull'?'GET':'POST');}} className={inputClass}><option value="pull">GET / Pull data into CRM</option><option value="push">POST/PATCH / Push a CRM lead</option></select></Field>}
          {type!=='incoming'&&<Field label="HTTP method"><select value={form.method} onChange={event=>update('method',event.target.value)} className={inputClass}>{(type==='external'&&form.direction==='pull'?['GET']:['POST','PATCH']).map(method=><option key={method}>{method}</option>)}</select></Field>}
          {type==='incoming'?<Field label="Webhook authentication"><select value={form.auth_mode} onChange={event=>update('auth_mode',event.target.value)} className={inputClass}><option value="hmac">HMAC signature + timestamp</option><option value="bearer">Bearer secret</option></select></Field>:<>
            <Field label="External authentication"><select value={form.auth_type} onChange={event=>update('auth_type',event.target.value)} className={inputClass}>{['none','bearer','api_key','basic'].map(auth=><option key={auth}>{auth}</option>)}</select></Field>
            {form.auth_type==='api_key'&&<Field label="API key header"><input value={form.auth_header} onChange={event=>update('auth_header',event.target.value)} className={inputClass}/></Field>}
            {['bearer','api_key'].includes(form.auth_type)&&<Field label="Token / API key"><input type="password" autoComplete="new-password" value={form.token} onChange={event=>update('token',event.target.value)} className={inputClass}/></Field>}
            {form.auth_type==='basic'&&<><Field label="Username"><input autoComplete="off" value={form.username} onChange={event=>update('username',event.target.value)} className={inputClass}/></Field><Field label="Password"><input type="password" autoComplete="new-password" value={form.password} onChange={event=>update('password',event.target.value)} className={inputClass}/></Field></>}
          </>}
        </div>
        {type==='external'&&form.direction==='pull'&&(
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 mt-4">
            <Field label="Records array path" help="Use an empty path when the response itself is an array."><input value={form.records_path} onChange={event=>update('records_path',event.target.value)} className={inputClass}/></Field>
            <Field label="Next cursor path (optional)"><input value={form.next_cursor_path} onChange={event=>update('next_cursor_path',event.target.value)} className={inputClass}/></Field>
            <Field label="Cursor query parameter"><input value={form.cursor_parameter} onChange={event=>update('cursor_parameter',event.target.value)} className={inputClass}/></Field>
            <Field label="Sync interval (minutes, IST schedule)"><input type="number" min={5} max={1440} value={form.sync_interval_minutes} onChange={event=>update('sync_interval_minutes',Number(event.target.value))} className={`${inputClass} tabular-nums`}/></Field>
          </div>
        )}
        {type==='outgoing'&&(
          <div className="flex gap-3.5 flex-wrap my-4">
            {LEAD_EVENTS.map(name=>(
              <label key={name} className="inline-flex items-center gap-1.5 text-[0.82rem] text-ink cursor-pointer">
                <input type="checkbox" checked={form.events.includes(name)} onChange={event=>update('events',event.target.checked?[...form.events,name]:form.events.filter(item=>item!==name))} className="border border-solid border-line-strong rounded"/> {name}
              </label>
            ))}
          </div>
        )}
        {(type==='incoming'||type==='external'&&form.direction==='pull')&&(
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 my-4">
            <Field label="Default source"><input value={form.defaults.source || ''} onChange={event=>update('defaults',{...form.defaults,source:event.target.value})} className={inputClass}/></Field>
            <Field label="Default lead stage"><select value={form.defaults.status || ''} onChange={event=>update('defaults',{...form.defaults,status:event.target.value})} className={inputClass}><option value="">First active tenant stage</option>{bootstrap.lookups.stages.map(stage=><option key={stage.code} value={stage.code}>{stage.label}</option>)}</select></Field>
            <Field label="Default employee"><select value={form.defaults.assigned_to || ''} onChange={event=>update('defaults',{...form.defaults,assigned_to:event.target.value})} className={inputClass}><option value="">Unassigned</option>{bootstrap.lookups.employees.map(employee=><option key={employee.name} value={employee.name}>{employee.code} — {employee.name}</option>)}</select></Field>
          </div>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 mt-4">
          {type==='external'&&form.direction==='push'?<MappingEditor label="Push mapping (JSON)" value={form.request_mapping} onChange={value=>update('request_mapping',value)} help={'External field → CRM field. Example: {"customer_name":"name"}. Empty mapping sends the public lead.'}/>:<MappingEditor value={form.mapping} onChange={value=>update('mapping',value)} help={type==='outgoing'?'External field → event path, e.g. {"customer_name":"data.name"}. Empty mapping sends the signed event envelope.':'CRM field → source path. Include external_id for stable source identity.'}/>}
          {type==='external'&&form.direction==='pull'&&<MappingEditor label="GET query parameters (JSON)" value={form.query} onChange={value=>update('query',value)} help={'Non-secret query parameters. Example: {"limit":50}. Credentials belong in headers.'}/>}
        </div>
        <Button type="submit" disabled={!canManage||!form.name} className="mt-4">Save {title}</Button>
        {type==='incoming'&&editing&&(
          <div className="mt-4 p-3.5 rounded-xl bg-raised border border-solid border-line">
            <strong className="text-sm text-ink">Incoming endpoint</strong>
            <code className="block break-all mt-2 text-xs font-mono text-ink">{typeof window!=='undefined'?window.location.origin:''}/api/integrations/incoming/{editing.code}</code>
            <p className="m-0 mt-2 text-xs text-muted">HMAC: X-Integration-Timestamp = Unix seconds; X-Integration-Signature = sha256=HMAC-SHA256(secret, timestamp + &quot;.&quot; + exact request body). Bearer mode: Authorization: Bearer YOUR_WEBHOOK_SECRET.</p>
          </div>
        )}
      </form>
    </>
  );
}
export default function ConnectionsPanel(props) {return <ConnectionEditor {...props} type="external"/>;}
