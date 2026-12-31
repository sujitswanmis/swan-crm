'use client';

import React, { useState, useEffect } from 'react';
import { Calendar, Clock, Mail, Play, Save, Send, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import {
  getEmailDailyDigestSettings,
  saveEmailDailyDigestSettings,
  sendTestDailyDigestEmail,
  processDailyWorkDigestQueue
} from '@/app/actions/emailDailyDigest';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

export default function EmailDailyDigestPanel({
  companyOrTenantId = '',
  tenantId = null,
  smtpAccounts = [],
  onRefreshLogs = null
}) {
  const [settings, setSettings] = useState({
    enabled: false,
    morning_enabled: true,
    morning_time_ist: '09:00',
    evening_enabled: true,
    evening_time_ist: '19:00',
    include_delegation: true,
    include_leads: true,
    include_task_planner: true,
    include_checklist: true,
    include_overdue: true,
    skip_if_empty: true,
    smtp_account_id: ''
  });
  const [lastRunMeta, setLastRunMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [testEmail, setTestEmail] = useState('');
  const [testMode, setTestMode] = useState('evening');
  const [sendingTest, setSendingTest] = useState(false);
  const [runningSlot, setRunningSlot] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getEmailDailyDigestSettings(companyOrTenantId)
      .then(res => {
        if (cancelled) return;
        if (res?.settings) setSettings(res.settings);
        setLastRunMeta(res?.lastRunMeta || null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [companyOrTenantId]);

  const handleSave = async (nextSettings = settings) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await saveEmailDailyDigestSettings(nextSettings, companyOrTenantId);
      if (res?.success) {
        if (res.settings) setSettings(res.settings);
        setNotice({ type: 'success', text: res.message || 'Employee Daily Work Digest settings saved.' });
      } else {
        setNotice({ type: 'error', text: res?.error || 'Could not save settings.' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMaster = async () => {
    const updated = { ...settings, enabled: !settings.enabled };
    setSettings(updated);
    await handleSave(updated);
  };

  const handleSendTest = async () => {
    if (!testEmail || !testEmail.includes('@')) {
      setNotice({ type: 'error', text: 'Please enter a valid employee email to test.' });
      return;
    }
    setSendingTest(true);
    setNotice(null);
    try {
      const res = await sendTestDailyDigestEmail({
        recipientEmail: testEmail.trim(),
        companyOrTenantId,
        tenantId,
        mode: testMode,
        settingsOverride: settings
      });
      if (res?.success) {
        setNotice({ type: 'success', text: res.message });
        if (onRefreshLogs) onRefreshLogs();
      } else {
        setNotice({ type: 'error', text: res?.error || 'Test digest failed.' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSendingTest(false);
    }
  };

  const handleRunSlotNow = async (slot) => {
    const label = slot === 'evening' ? "Tomorrow's Upcoming Schedule (Evening Digest)" : "Today's Work Schedule (Morning Digest)";
    if (!(await crmConfirm(`Send 1 consolidated email per employee for "${label}" now? (Skips anyone already sent today for this slot)`))) return;
    setRunningSlot(slot);
    setNotice(null);
    try {
      const res = await processDailyWorkDigestQueue({ companyOrTenantId, forceSlot: slot, maxPerRun: 60 });
      if (res?.success) {
        const s = res.stats || {};
        setNotice({
          type: 'success',
          text: `${label} completed: ${s.emailsSent || 0} email(s) sent, ${s.skippedEmpty || 0} skipped (0 items), ${s.skippedAlreadySent || 0} already sent today.`
        });
        if (onRefreshLogs) onRefreshLogs();
      } else {
        setNotice({ type: 'error', text: res?.error || 'Digest sweep failed.' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setRunningSlot(null);
    }
  };

  const enabledModuleCount = [
    settings.include_delegation,
    settings.include_leads,
    settings.include_task_planner,
    settings.include_checklist
  ].filter(Boolean).length;

  return (
    <div style={{
      marginBottom: '0.5rem',
      borderRadius: '12px',
      border: settings.enabled ? '1px solid rgba(37, 99, 235, 0.32)' : '1px solid var(--border-light)',
      borderLeft: settings.enabled ? '4px solid #2563eb' : '4px solid #cbd5e1',
      backgroundColor: 'var(--bg-surface)',
      overflow: 'hidden'
    }}>
      {/* Header Strip */}
      <div style={{
        padding: '0.625rem 0.75rem',
        background: settings.enabled ? 'linear-gradient(135deg, rgba(37,99,235,0.06) 0%, rgba(14,165,233,0.04) 100%)' : 'var(--bg-primary)',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.85rem',
        borderBottom: '1px solid var(--border-light)'
      }}>
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div style={{
            width: '38px',
            height: '38px',
            borderRadius: '10px',
            backgroundColor: settings.enabled ? 'rgba(37,99,235,0.14)' : 'rgba(100,116,139,0.12)',
            color: settings.enabled ? '#2563eb' : 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            <Calendar size={18} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-primary)' }}>
                Employee Daily Work Digest (Consolidated 1 Email / User)
              </span>
              <span style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '0.15rem 0.5rem',
                borderRadius: '999px',
                backgroundColor: settings.enabled ? '#dcfce7' : '#f1f5f9',
                color: settings.enabled ? '#166534' : '#64748b'
              }}>
                {loading ? 'Loading...' : (settings.enabled ? 'ACTIVE' : 'PAUSED')}
              </span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.18rem', lineHeight: 1.4 }}>
              Sends <strong>1 consolidated schedule email per employee</strong> while 1-by-1 event emails run independently.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
              {settings.morning_enabled && (
                <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '0.12rem 0.48rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                  ☀️ {settings.morning_time_ist} IST (Today)
                </span>
              )}
              {settings.evening_enabled && (
                <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '0.12rem 0.48rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                  🌙 {settings.evening_time_ist} IST (Tomorrow)
                </span>
              )}
              <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '0.12rem 0.48rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                {enabledModuleCount} Module{enabledModuleCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            role="switch"
            aria-checked={settings.enabled}
            onClick={handleToggleMaster}
            disabled={loading || saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.32rem 0.65rem 0.32rem 0.35rem',
              borderRadius: '999px',
              border: settings.enabled ? '1px solid #bbf7d0' : '1px solid var(--border-light)',
              backgroundColor: settings.enabled ? '#f0fdf4' : 'var(--bg-surface)',
              cursor: (loading || saving) ? 'not-allowed' : 'pointer'
            }}
            title={settings.enabled ? 'Click to pause Employee Daily Digest' : 'Click to enable Employee Daily Digest'}
          >
            <span style={{
              width: '32px',
              height: '18px',
              borderRadius: '999px',
              backgroundColor: settings.enabled ? '#16a34a' : '#cbd5e1',
              position: 'relative',
              display: 'inline-block',
              transition: 'background-color 0.2s'
            }}>
              <span style={{
                width: '14px',
                height: '14px',
                borderRadius: '50%',
                backgroundColor: '#ffffff',
                position: 'absolute',
                top: '2px',
                left: settings.enabled ? '16px' : '2px',
                transition: 'left 0.2s',
                boxShadow: '0 1px 2px rgba(0,0,0,0.2)'
              }} />
            </span>
            <span style={{ fontSize: '0.76rem', fontWeight: 700, color: settings.enabled ? '#15803d' : 'var(--text-secondary)' }}>
              {settings.enabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      </div>

      {/* Dedicated Full-Tab Configuration & Test Controls */}
      <div className="p-3.5 md:p-5 flex flex-col gap-4">
          {notice && (
            <div style={{
              padding: '0.65rem 0.9rem',
              borderRadius: '8px',
              fontSize: '0.82rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              backgroundColor: notice.type === 'success' ? '#f0fdf4' : '#fef2f2',
              border: notice.type === 'success' ? '1px solid #bbf7d0' : '1px solid #fecaca',
              color: notice.type === 'success' ? '#166534' : '#b91c1c'
            }}>
              {notice.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              <span>{notice.text}</span>
            </div>
          )}

          {/* Timing & SMTP Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0.9rem' }}>
            <div style={{ padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', marginBottom: '0.45rem' }}>
                <input
                  type="checkbox"
                  checked={settings.morning_enabled}
                  onChange={e => setSettings({ ...settings, morning_enabled: e.target.checked })}
                />
                <span>☀️ Morning Digest (Today IST)</span>
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Clock size={14} style={{ color: 'var(--text-secondary)' }} />
                <input
                  type="time"
                  value={settings.morning_time_ist}
                  onChange={e => setSettings({ ...settings, morning_time_ist: e.target.value })}
                  disabled={!settings.morning_enabled}
                  style={{ padding: '0.35rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.84rem', fontWeight: 600 }}
                />
                <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>IST</span>
              </div>
            </div>

            <div style={{ padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', marginBottom: '0.45rem' }}>
                <input
                  type="checkbox"
                  checked={settings.evening_enabled}
                  onChange={e => setSettings({ ...settings, evening_enabled: e.target.checked })}
                />
                <span>🌙 Evening Tomorrow Preview (IST)</span>
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Clock size={14} style={{ color: 'var(--text-secondary)' }} />
                <input
                  type="time"
                  value={settings.evening_time_ist}
                  onChange={e => setSettings({ ...settings, evening_time_ist: e.target.value })}
                  disabled={!settings.evening_enabled}
                  style={{ padding: '0.35rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.84rem', fontWeight: 600 }}
                />
                <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>IST</span>
              </div>
            </div>

            <div style={{ padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.45rem' }}>
                Outbound SMTP Server
              </label>
              <select
                value={settings.smtp_account_id || ''}
                onChange={e => setSettings({ ...settings, smtp_account_id: e.target.value })}
                style={{ width: '100%', padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.82rem' }}
              >
                <option value="">Workspace Default SMTP</option>
                {smtpAccounts.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.account_name} ({acc.from_email || acc.username})</option>
                ))}
              </select>
            </div>
          </div>

          {/* Modules Included */}
          <div style={{ padding: '0.8rem 0.95rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
              Modules Clubbed Into 1 Consolidated Employee Email:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.82rem' }}>
              {[
                { key: 'include_delegation', label: '📋 Delegation Tasks' },
                { key: 'include_leads', label: '🎯 Lead Follow-ups' },
                { key: 'include_task_planner', label: '🗓️ Task Planner' },
                { key: 'include_checklist', label: '✅ Checklist' },
                { key: 'include_overdue', label: '⚠️ Include Overdue' },
                { key: 'skip_if_empty', label: '⏭️ Skip if 0 Due Items' }
              ].map(opt => (
                <label key={opt.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={settings[opt.key] !== false}
                    onChange={e => setSettings({ ...settings, [opt.key]: e.target.checked })}
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Save + Test + Manual Trigger Bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', flex: '1 1 320px' }}>
              <Mail size={15} style={{ color: 'var(--text-secondary)' }} />
              <input
                type="email"
                placeholder="Employee email for test digest..."
                value={testEmail}
                onChange={e => setTestEmail(e.target.value)}
                className="w-full sm:w-auto sm:min-w-[210px] flex-1"
                style={{ padding: '0.42rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}
              />
              <select
                value={testMode}
                onChange={e => setTestMode(e.target.value)}
                style={{ padding: '0.42rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.8rem', fontWeight: 600 }}
              >
                <option value="morning">Today Preview</option>
                <option value="evening">Tomorrow Preview</option>
              </select>
              <button
                type="button"
                onClick={handleSendTest}
                disabled={sendingTest || !testEmail}
                style={{ padding: '0.42rem 0.8rem', borderRadius: '6px', border: 'none', backgroundColor: '#10b981', color: '#fff', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <Send size={13} />
                <span>{sendingTest ? 'Sending...' : 'Send Test Digest'}</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => handleRunSlotNow('morning')}
                disabled={!!runningSlot}
                style={{ padding: '0.42rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
              >
                {runningSlot === 'morning' ? <RefreshCw size={13} className="animate-spin" /> : <Play size={13} />}
                <span>Run Today Now</span>
              </button>
              <button
                type="button"
                onClick={() => handleRunSlotNow('evening')}
                disabled={!!runningSlot}
                style={{ padding: '0.42rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
              >
                {runningSlot === 'evening' ? <RefreshCw size={13} className="animate-spin" /> : <Play size={13} />}
                <span>Run Tomorrow Now</span>
              </button>
              <button
                type="button"
                onClick={() => handleSave(settings)}
                disabled={saving}
                style={{ padding: '0.45rem 1rem', borderRadius: '6px', border: 'none', backgroundColor: '#2563eb', color: '#fff', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <Save size={14} />
                <span>{saving ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </div>
          </div>

          {lastRunMeta && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              Last automatic/manual sweep: <strong>{lastRunMeta.istDate} {lastRunMeta.istTime} IST</strong> ({lastRunMeta.emailsSent || 0} email(s) dispatched).
            </div>
          )}
        </div>
    </div>
  );
}
