'use client';
import React,{useState} from 'react';
import { CheckCircle2, Clock, AlertTriangle, Activity, XCircle } from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import {Button,Field,Notice} from './MappingEditor';
export default function OverviewPanel({bootstrap,scope,canManage,onAction}) {
  const [leadCode,setLeadCode]=useState('');
  const cards=[
    ['Active connections', bootstrap.counts.enabled || 0, CheckCircle2, 'emerald'],
    ['Paused', bootstrap.counts.paused || 0, Clock, 'slate'],
    ['Needs reconnect', bootstrap.counts.reconnect || 0, AlertTriangle, 'amber'],
    ['Queued / running', bootstrap.counts.pending || 0, Activity, 'blue'],
    ['Failed jobs', bootstrap.counts.failed || 0, XCircle, (bootstrap.counts.failed || 0) > 0 ? 'rose' : 'slate']
  ];
  const checks=[['Integration database',bootstrap.setup.databaseReady],['Master Admin activation',bootstrap.policy?.enabled===true],['Credential encryption',bootstrap.setup.encryptionReady],['Worker secret',bootstrap.setup.workerReady],['Background schedule',bootstrap.setup.scheduler.active],['Meta app configuration',bootstrap.setup.meta.ready]];
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 mb-4">
        {cards.map(([label,value,Icon,tone])=>(
          <ExecutiveKpiCard
            key={label}
            label={label}
            value={bootstrap.setup.databaseReady?value:'—'}
            icon={Icon}
            tone={tone}
          />
        ))}
      </div>
      <div className="crm-saas-card p-5 rounded-2xl border border-solid border-line bg-surface mb-4">
        <h3 className="m-0 mb-3 text-base font-semibold text-ink">Connection readiness</h3>
        {checks.map(([label,ready])=>(
          <div key={label} className="flex items-center justify-between gap-3 py-2.5 border-0 border-b border-solid border-line last:border-b-0 text-sm">
            <span className="text-ink">{label}</span>
            <strong
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border border-solid ${
                ready
                  ?'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                  :'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
              }`}
            >
              {ready?'Ready':'Setup pending'}
            </strong>
          </div>
        ))}
      </div>
      <Notice>Tenant-wide API access uses verified lead ownership. Branch APIs and branch webhooks include only leads mapped to that branch. Existing employee calling, attendance and session workflows continue independently.</Notice>
      {bootstrap.tenantWide&&scope.branchCode&&(
        <div className="crm-saas-card p-5 rounded-2xl border border-solid border-line bg-surface mb-4">
          <h3 className="m-0 mb-1.5 text-base font-semibold text-ink">Map an existing lead to this branch</h3>
          <p className="m-0 mb-4 text-[0.82rem] text-muted">Only a lead already belonging to this tenant can be mapped. Existing mappings to another branch cannot be overwritten here.</p>
          <Field label="Existing lead code">
            <input
              disabled={!bootstrap.setup.databaseReady}
              value={leadCode}
              onChange={event=>setLeadCode(event.target.value)}
              className="crm-saas-input w-full max-w-[400px] px-3 py-2.5 border border-solid border-line rounded-xl bg-surface text-ink box-border text-sm disabled:opacity-60 disabled:cursor-not-allowed"
              placeholder="Enter the CRM lead code"
            />
          </Field>
          <Button
            disabled={!canManage||!leadCode||!bootstrap.setup.databaseReady}
            className="mt-3"
            onClick={async()=>{const result=await onAction({command:'map_lead_branch',leadCode});if(result.success)setLeadCode('');}}
          >
            Map to {scope.branchCode}
          </Button>
        </div>
      )}
    </>
  );
}
