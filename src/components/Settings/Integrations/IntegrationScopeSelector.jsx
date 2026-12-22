'use client';
import React from 'react';
import {Field} from './MappingEditor';
export default function IntegrationScopeSelector({data,onChange,disabled}) {
  const selectClass='crm-saas-input w-full px-3 py-2.5 border border-solid border-line rounded-xl bg-surface text-ink box-border text-sm disabled:opacity-60 disabled:cursor-not-allowed';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-[850px] mb-5">
      <Field label="Company / Tenant">
        <select
          value={data.tenantCode}
          disabled={disabled}
          className={selectClass}
          onChange={event=>onChange({tenantCode:event.target.value,branchCode:null})}
        >
          {data.tenants.map(tenant=><option key={tenant.code} value={tenant.code}>{tenant.code} — {tenant.name}</option>)}
        </select>
      </Field>
      <Field label="Branch / Plant">
        <select
          value={data.branchCode || ''}
          disabled={disabled}
          className={selectClass}
          onChange={event=>onChange({tenantCode:data.tenantCode,branchCode:event.target.value || null})}
        >
          {data.tenantWide&&<option value="">All Branches — tenant-wide configuration</option>}
          {data.branches.map(branch=><option key={branch.code} value={branch.code}>{branch.code} — {branch.name}</option>)}
        </select>
      </Field>
    </div>
  );
}
