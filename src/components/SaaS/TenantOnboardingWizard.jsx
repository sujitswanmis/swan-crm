'use client';

import React, { useEffect, useState } from 'react';
import { getTenantOnboardingProgress, updateTenantOnboardingStep } from '@/app/actions/saasOnboarding';
import s from './TenantSubscriptionCenter.module.css';

const STEP_LINKS = {
  business_profile: { href: '/settings/business', module: null },
  hq_branches: { href: '/settings/business', module: null },
  departments: { href: '/settings/departments', module: null },
  roles: { href: '/user_management_new/roles', module: null },
  invite_employees: { href: '/user_management_new/user_manage', module: null },
  assign_licences: { href: '/settings/subscription_billing?section=users', module: null },
  attendance_setup: { href: '/attendance', module: 'ATTENDANCE' },
  crm_pipeline_setup: { href: '/leads', module: 'LEADS_ONLY' },
  comms_setup: { href: '/whatsapp_official', module: 'WHATSAPP_OFFICIAL' },
  first_task: { href: '/delegation', module: 'TASK_DELEGATION' },
};

export default function TenantOnboardingWizard({ tenantId, entitlements = null }) {
  const [state, setState] = useState({ loading: true, percent: 0, steps: [], error: '', migrationPending: false });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await getTenantOnboardingProgress(tenantId);
    if (res?.success) setState({ loading: false, error: '', ...res });
    else setState(prev => ({ ...prev, loading: false, error: res?.error || 'Could not load onboarding.' }));
  };

  useEffect(() => {
    let active = true;
    getTenantOnboardingProgress(tenantId).then(res => {
      if (!active) return;
      if (res?.success) setState({ loading: false, error: '', ...res });
      else setState(prev => ({ ...prev, loading: false, error: res?.error || 'Could not load onboarding.' }));
    });
    return () => { active = false; };
  }, [tenantId]);

  async function mark(stepKey, status) {
    setBusy(true);
    try {
      const res = await updateTenantOnboardingStep({ tenantId, stepKey, status });
      if (res?.success) await load();
      else setState(prev => ({ ...prev, error: res?.error }));
    } finally { setBusy(false); }
  }

  if (state.loading) return <small>Loading onboarding checklist…</small>;
  if (state.error) return <p role="alert">{state.error}</p>;

  return (
    <details className={s.card} open={state.percent < 100}>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
        Workspace Onboarding Checklist · {state.percent}% complete
      </summary>
      {state.migrationPending && <small>Progress persistence activates once migration 86 is applied.</small>}
      <div className={s.stack} style={{ marginTop: 10 }}>
        {(state.steps || []).map((step, i) => {
          const meta = STEP_LINKS[step.key] || {};
          const modLocked = Boolean(meta.module && entitlements?.[meta.module] !== true && !(meta.module === 'LEADS_ONLY' && entitlements?.LEADS_WITH_CALLING === true));
          return (
            <div key={step.key} className={s.line}>
              <span>
                {i + 1}. {step.label} — <b>{modLocked ? 'Not in current plan' : step.status}</b>{' '}
                {meta.href && !modLocked && <a href={meta.href}>Open</a>}
              </span>
              {!modLocked && !state.migrationPending && step.status !== 'COMPLETED' && (
                <div className={s.row}>
                  <button type="button" disabled={busy} onClick={() => mark(step.key, 'COMPLETED')}>Mark done</button>
                  {step.status !== 'SKIPPED' && <button type="button" disabled={busy} onClick={() => mark(step.key, 'SKIPPED')}>Skip</button>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}
