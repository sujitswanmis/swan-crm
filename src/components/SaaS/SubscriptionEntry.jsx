'use client';

import React, { useState } from 'react';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { PROCESS_TO_TABS_MAP, isFeatureEntitled } from '@/utils/saasEntitlements';
import { PLAN_FEATURES } from '@/config/saasPlanCatalog';
import s from './TenantSubscriptionCenter.module.css';

export default function SubscriptionEntry({role,access,section='overview',children,employee,tenantId,actor,entitlements,className,dataFlat}) {
  const [feature,choose]=useState('LEADS_ONLY');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  if (!employee) {
    if (!['admin','tenant_admin','superadmin'].includes(String(role || '').trim().toLowerCase()) ||
        getSubItemPermissions(access,role,'settings','subscription_billing').view !== true) return null;
    return <button type="button" data-flat={dataFlat ? 'true' : undefined} className={className || s.entry} onClick={()=>window.dispatchEvent(new CustomEvent('spc:open-subscription',{detail:section}))}>
      {children || 'Subscription & Billing'}</button>;
  }
  if (!actor || !tenantId || !role || String(role).trim().toLowerCase()==='customer') return null;
  const tab=PROCESS_TO_TABS_MAP[feature]?.[0];
  const need=tab && !isFeatureEntitled(tab,entitlements,tenantId)?'licence':'permission';
  async function request(type) {
    setBusy(true);
    try {
      const {sendCenterChange}=await import('@/utils/saasTenantLocalDb');
      const result=await sendCenterChange({actor,tenantId},{kind:'request_self',feature,need:type});
      setMessage(result.queued?'Queued for validation':result.success?'Request sent for review':result.error);
    } catch { setMessage('Unable to save. Try again.'); }
    finally { setBusy(false); }
  }
  return <details className={s.request}>
    <summary>Request access or a licence</summary>
    <select aria-label="Requested feature" value={feature} onChange={e=>{choose(e.target.value);setMessage('');}}>
      {PLAN_FEATURES.map(f=><option key={f.code} value={f.code}>{f.label}</option>)}
    </select>
    <small>{need==='licence'?'Workspace licence required':tab && access?.[tab]?.view===true?'Check your seat or sub-page permission':'Ask for role permission'}</small>
    <button type="button" className={s.entry} disabled={busy} onClick={()=>request('permission')}>Request permission</button>
    <button type="button" className={s.entry} disabled={busy} onClick={()=>request('licence')}>Request licence</button>
    <small role="status">{message}</small>
  </details>;
}
