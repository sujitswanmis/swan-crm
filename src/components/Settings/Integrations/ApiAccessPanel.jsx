'use client';
import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {API_SCOPES,formatIntegrationTime} from '@/config/integrationsConfig';
import IntegrationTable from './IntegrationTable';
import {Button,Field,Notice} from './MappingEditor';
const inputClass='crm-saas-input w-full px-3 py-2.5 border border-solid border-line rounded-xl bg-surface text-ink box-border text-sm';
const scopeLabels={
  'leads:read':['Read leads / GET','Read lead data from the CRM.'],
  'leads:create':['Create leads / POST','Send new leads into the CRM.'],
  'leads:update':['Update leads / PATCH','Update an existing CRM lead.'],
  'lookups:read':['Read dropdown values / GET','Read allowed stages, employees and other lookup values.'],
};
const subscribeToOrigin=()=>()=>{};
const browserOrigin=()=>window.location.origin;
const serverOrigin=()=>'';
const powershellQuote=value=>`'${String(value).replace(/'/g,"''")}'`;
const shellQuote=value=>`'${String(value).replace(/'/g,"'\"'\"'")}'`;
export function apiRequestExamples(origin,scope) {
  if(!origin) return [];
  const base=new URL(origin);
  if(!['http:','https:'].includes(base.protocol)) return [];
  const definitions=[
    {id:'list',title:'Read leads',method:'GET',path:'leads',scope:'leads:read',pagination:true},
    {id:'one',title:'Read one lead',method:'GET',path:'leads/LEAD_CODE',scope:'leads:read'},
    {id:'lookups',title:'Read dropdown values',method:'GET',path:'lookups',scope:'lookups:read'},
    {id:'create',title:'Create a lead',method:'POST',path:'leads',scope:'leads:create',identity:'website-create-000001',body:{external_id:'website-enquiry-000001',name:'Example enquiry',phone:'9876543210',source:'Website'}},
    {id:'update',title:'Update a lead',method:'PATCH',path:'leads/LEAD_CODE',scope:'leads:update',identity:'website-update-000001',body:{requirement:'Updated requirement'}},
  ];
  return definitions.map(example=>{
    const url=new URL(`/api/integrations/v1/${example.path}`,base.origin);
    if(scope.tenantCode)url.searchParams.set('tenant_code',scope.tenantCode);
    if(scope.branchCode)url.searchParams.set('branch_code',scope.branchCode);
    if(example.pagination){url.searchParams.set('page','1');url.searchParams.set('page_size','25');}
    const headers={Authorization:'Bearer YOUR_API_KEY',...(example.identity?{'Idempotency-Key':example.identity}:{})};
    const body=example.body?JSON.stringify(example.body,null,2):null;
    const powershell=[
      '$headers = @{',...Object.entries(headers).map(([name,value])=>`  ${powershellQuote(name)} = ${powershellQuote(value)}`),'}',
      ...(body?["$body = @'",body,"'@"]:[]),
      `Invoke-RestMethod -Method ${example.method} -Uri ${powershellQuote(url.href)} -Headers $headers${body?" -ContentType 'application/json' -Body $body":''}`,
    ].join('\n');
    const curl=[`curl --request ${example.method} ${shellQuote(url.href)}`,
      ...Object.entries(headers).map(([name,value])=>`  --header ${shellQuote(`${name}: ${value}`)}`),
      ...(body?[`  --header 'Content-Type: application/json'`,`  --data-raw ${shellQuote(body)}`]:[]),
    ].join(' \\\n');
    return {...example,url:url.href,headers,body,powershell,curl};
  });
}
export default function ApiAccessPanel({scope,scopeKey,bootstrap,canManage,onAction,loadRows,refreshKey,apiSecret,onDismissSecret}) {
  const [name,setName]=useState(''),[days,setDays]=useState(90),[scopes,setScopes]=useState(['leads:read','lookups:read']),[confirm,setConfirm]=useState(null);
  const [copyResult,setCopyResult]=useState(null),[exampleFormat,setExampleFormat]=useState('powershell');
  const [neverExpires,setNeverExpires]=useState(false);
  const [issuedSecret,setIssuedSecret]=useState(null),[secretError,setSecretError]=useState('');
  const displayedSecret=issuedSecret || apiSecret;
  const keyBox=useRef(null),origin=useSyncExternalStore(subscribeToOrigin,browserOrigin,serverOrigin);
  useEffect(()=>{if(displayedSecret?.value)keyBox.current?.scrollIntoView?.({behavior:'smooth',block:'center'});},[displayedSecret]);
  const receiveIssuedKey=result=>{
    if(!result.success)return;
    if(typeof result.secret!=='string'||!result.secret.trim()){
      setSecretError('The key was saved, but its full secret was not returned. Report this issue before creating another key.');
      return;
    }
    setIssuedSecret({code:result.code,value:result.secret});setSecretError('');
  };
  const copyText=async(value,resource,message)=>{
    try{await navigator.clipboard.writeText(value);setCopyResult({resource,message,tone:'success'});}
    catch{setCopyResult({resource,message:'Automatic copy is unavailable. Select the text below and copy it manually.',tone:'error'});}
  };
  const columns=useMemo(()=>[
    {key:'name',label:'Key name',width:190},
    {key:'actions',label:'Key actions',width:240,render:row=>row.revoked_at?'Revoked':<div className="flex gap-1.5 flex-wrap"><Button secondary disabled={!canManage} onClick={()=>setConfirm({row,command:'rotate_key',neverExpires:row.expires_at===null,days})}>Replace key</Button><Button secondary disabled={!canManage} onClick={()=>setConfirm({row,command:'revoke_key'})}>Revoke</Button></div>},
    {key:'branch_code',label:'Branch',width:190,render:row=>row.branch_code || 'All Branches'},
    {key:'key_prefix',label:'Saved prefix (identifier)',width:190},{key:'scopes',label:'Scopes',width:240,render:row=>(row.scopes || []).join(', ')},
    {key:'expires_at',label:'Expires (IST)',width:200,render:row=>row.expires_at===null?'Never':formatIntegrationTime(row.expires_at)},
    {key:'last_used_at',label:'Last used (IST)',width:200,render:row=>formatIntegrationTime(row.last_used_at)},
  ],[canManage,days]);
  const allowedScopes=API_SCOPES.filter(scope=>bootstrap.policy?.features?.[['leads:read','lookups:read'].includes(scope)?'api_read':'api_write']===true);
  const selectedScopes=scopes.filter(scope=>allowedScopes.includes(scope));
  const validDays=neverExpires||(Number.isInteger(days)&&days>=1&&days<=365);
  const disabledReason=!canManage
    ?bootstrap.canManage?'Please wait while integration access is refreshed.':'This account has view-only access. Ask your tenant admin to review write permissions.'
    :!name.trim()?'Enter a key name above. “ERP lead sync” is an example, not a filled value.'
    :!validDays?'Enter a validity between 1 and 365 whole days.'
    :!selectedScopes.length?'Select at least one allowed API permission.':'';
  const examples=apiRequestExamples(origin,scope),keyResource=`key:${displayedSecret?.code || ''}`;
  return (
    <>
      <div className="crm-saas-card p-5 rounded-2xl border border-solid border-line bg-surface mb-4">
        <h3 className="m-0 mb-2 text-base font-semibold text-ink">Create an API key</h3>
        <ol className="m-0 mb-3 text-[0.82rem] text-muted pl-5 leading-7">
          <li>Enter a name for the system that will use this key.</li>
          <li>Select the permissions it needs, then create the key.</li>
          <li>Copy the secret shown once and add it to that system&apos;s Authorization header.</li>
        </ol>
        <p className="m-0 mb-4 text-[0.82rem] text-ink">This key will access <strong>{scope.tenantCode} / {scope.branchCode || 'All Branches'}</strong>.</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
          <Field label="Key name" help="Type a name, for example: Website leads or ERP lead sync."><input value={name} maxLength={120} onChange={event=>setName(event.target.value)} placeholder="Example: ERP lead sync" className={inputClass}/></Field>
          <Field label="Expiration" help="Never expires stays valid until revoked, replaced, or blocked by Master Admin."><select value={neverExpires?'never':'days'} onChange={event=>setNeverExpires(event.target.value==='never')} className={inputClass}><option value="days">After a number of days</option><option value="never">Never expires</option></select></Field>
          {!neverExpires&&<Field label="Validity (days)" help="Choose 1–365 days. The key stops working after expiry."><input type="number" min={1} max={365} value={days} onChange={event=>setDays(Number(event.target.value))} className={`${inputClass} tabular-nums`}/></Field>}
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 my-4">
          {API_SCOPES.map(scope=>{
            const allowed=allowedScopes.includes(scope),[label,description]=scopeLabels[scope];
            return (
              <label key={scope} className={`text-[0.82rem] p-3 border border-solid border-line rounded-xl bg-raised/60 transition-colors ${allowed?'cursor-pointer hover:border-line-strong opacity-100':'cursor-not-allowed opacity-60'}`}>
                <input type="checkbox" checked={selectedScopes.includes(scope)} disabled={!allowed} onChange={event=>setScopes(previous=>event.target.checked?[...previous,scope]:previous.filter(item=>item!==scope))} className="border border-solid border-line-strong rounded"/>{' '}
                <strong className="text-ink">{label}</strong>
                <span className="block mt-1.5 text-muted">
                  {description} <code className="font-mono text-xs">{scope}</code>
                  {!allowed&&<span className="block mt-1">Not enabled by Master Admin for this scope.</span>}
                </span>
              </label>
            );
          })}
        </div>
        {disabledReason&&<p id="integration-key-help" role="status" className="m-0 mb-3 text-[0.82rem] text-muted">{disabledReason}</p>}
        <Button disabled={Boolean(disabledReason)} aria-describedby={disabledReason?'integration-key-help':undefined} onClick={async()=>{const result=await onAction({command:'create_key',name:name.trim(),scopes:selectedScopes,...(neverExpires?{neverExpires:true}:{expiresInDays:days})});if(result.success){receiveIssuedKey(result);setName('');}}}>Create API key</Button>
        {secretError&&<div className="mt-3"><Notice tone="error">{secretError}</Notice></div>}
        {displayedSecret&&(
          <div ref={keyBox} role="region" aria-label="New API key" className="mt-4 p-4 border-2 border-solid border-emerald-500/50 bg-emerald-500/5 rounded-2xl min-w-0">
            <h4 className="m-0 mb-2 text-sm font-bold text-ink">Full API key — copy now</h4>
            <p className="m-0 mb-3 text-[0.82rem] text-muted">Copy and save this full secret before closing the box, reloading the page or changing tabs/company/branch. The saved list contains only its identifying prefix.</p>
            <textarea
              aria-label="Full API key"
              readOnly
              value={displayedSecret.value}
              rows={3}
              wrap="soft"
              spellCheck={false}
              autoComplete="off"
              onFocus={event=>event.currentTarget.select()}
              className={`${inputClass} font-mono text-[15px] leading-relaxed break-all resize-y min-h-[100px]`}
            />
            <div className="flex gap-2 flex-wrap mt-2.5">
              <Button onClick={()=>copyText(displayedSecret.value,keyResource,'Full API key copied.')}>Copy API key</Button>
              <Button secondary onClick={()=>{setIssuedSecret(null);onDismissSecret?.();}}>Close key box</Button>
            </div>
            {copyResult?.resource===keyResource&&<div className="mt-3"><Notice tone={copyResult.tone}>{copyResult.message}</Notice></div>}
          </div>
        )}
      </div>
      {confirm&&(
        <Notice>
          <strong>{confirm.command==='rotate_key'?'Replace key':'Revoke'} “{confirm.row.name}”?</strong> Its current key will stop working immediately.{' '}
          {confirm.command==='rotate_key'&&<>
            <p className="m-0 my-2">A replacement generates a new full key to copy.</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
              <Field label="Replacement expiration"><select value={confirm.neverExpires?'never':'days'} onChange={event=>setConfirm(previous=>({...previous,neverExpires:event.target.value==='never'}))} className={inputClass}><option value="days">After a number of days</option><option value="never">Never expires</option></select></Field>
              {!confirm.neverExpires&&<Field label="Replacement validity (days)"><input type="number" min={1} max={365} value={confirm.days} onChange={event=>setConfirm(previous=>({...previous,days:Number(event.target.value)}))} className={`${inputClass} tabular-nums`}/></Field>}
            </div>
          </>}
          <div className="flex gap-2 mt-2.5">
            <Button disabled={!canManage||(confirm.command==='rotate_key'&&!confirm.neverExpires&&(!Number.isInteger(confirm.days)||confirm.days<1||confirm.days>365))} onClick={async()=>{const result=await onAction({command:confirm.command,code:confirm.row.code,...(confirm.command==='rotate_key'?(confirm.neverExpires?{neverExpires:true}:{expiresInDays:confirm.days}):{})});if(result.success){if(confirm.command==='rotate_key')receiveIssuedKey(result);setConfirm(null);}}}>{confirm.command==='rotate_key'?'Replace and show new key':'Revoke key'}</Button>
            <Button secondary onClick={()=>setConfirm(null)}>Cancel</Button>
          </div>
        </Notice>
      )}
      <p className="m-0 mb-3 text-[0.82rem] text-muted">Saved keys show an identifying prefix, which cannot authenticate API requests. If a full secret was not copied, use <strong>Replace key</strong> to generate a new one; confirmation is required before the current key stops working.</p>
      <IntegrationTable columns={columns} resource="keys" loadRows={loadRows} refreshKey={refreshKey} scopeKey={scopeKey}/>
      <div className="crm-saas-card p-5 rounded-2xl border border-solid border-line bg-surface mb-4 min-w-0">
        <h3 className="m-0 mb-2 text-base font-semibold text-ink">Complete API examples</h3>
        <p className="m-0 mb-2 text-[0.82rem] text-muted">Replace <code className="font-mono text-xs text-ink">YOUR_API_KEY</code> with your full secret and <code className="font-mono text-xs text-ink">LEAD_CODE</code> with an existing CRM lead code. Use a new Idempotency-Key for each new create/update operation; reuse it when retrying the same request.</p>
        <p className="m-0 mb-4 text-[0.82rem] text-muted break-words">API base URL: <strong className="text-ink">{origin?`${origin}/api/integrations/v1`:'Loading API address…'}</strong>. Localhost URLs work on this computer. External systems need your public HTTPS CRM address.</p>
        <Field label="Example format">
          <select value={exampleFormat} onChange={event=>setExampleFormat(event.target.value)} className={`${inputClass} max-w-[320px] cursor-pointer`}>
            <option value="powershell">PowerShell (Windows)</option>
            <option value="curl">cURL (Bash / Linux / macOS)</option>
          </select>
        </Field>
        {examples.map(example=>(
          <section key={example.id} aria-label={`${example.title} example`} className="mt-4 pt-4 border-0 border-t border-solid border-line min-w-0">
            <h4 className="m-0 mb-2 text-sm font-semibold text-ink">{example.title} · <code className="font-mono text-xs text-accent">{example.scope}</code></h4>
            <code className="block whitespace-pre-wrap break-words text-[0.82rem] mb-2.5 text-ink font-mono">{example.method} {example.url}</code>
            <div className="flex gap-2 flex-wrap">
              <Button secondary onClick={()=>copyText(example[exampleFormat],example.id,`${example.title} example copied.`)}>Copy example</Button>
              <Button secondary onClick={()=>copyText(example.url,example.id,'Complete request URL copied.')}>Copy URL</Button>
            </div>
            {copyResult?.resource===example.id&&<div className="mt-2.5"><Notice tone={copyResult.tone}>{copyResult.message}</Notice></div>}
            <pre className="whitespace-pre-wrap break-words text-[0.82rem] leading-relaxed p-3 bg-raised border border-solid border-line text-ink rounded-xl max-w-full box-border font-mono">{example[exampleFormat]}</pre>
          </section>
        ))}
      </div>
    </>
  );
}
