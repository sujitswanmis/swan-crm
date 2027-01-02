'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Clock,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';

function formatIst(value) {
  if (!value) return 'No run recorded';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return String(value);
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(d) + ' IST'
    );
  } catch {
    return d.toISOString();
  }
}

export default function CronMonitorPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [origin, setOrigin] = useState('https://app.supujacreations.com');

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/system/cron-status', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setData(json);
    } catch (err) {
      setError(err?.message || 'Could not load cron monitor status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleCopyCurl = (job) => {
    const cmd = `curl -sS -X ${job.method} "${origin}${job.endpoint}" -H "Authorization: Bearer <CRON_SECRET>"`;
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopiedId(job.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const env = data?.environment || {};
  const jobs = data?.jobs || [];

  return (
    <div className="w-full min-w-0 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold text-ink">
            <Clock size={20} className="text-accent shrink-0" />
            Cron Jobs &amp; Automated Tasks Monitor
          </h2>
          <p className="mt-1 mb-0 text-sm text-muted">
            Read-only readiness check for all 5 scheduled backend routes and their live queue/activity counters.
          </p>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh Status
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-solid border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          <AlertTriangle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <ExecutiveKpiCard
          label="Total Cron Routes"
          value={data?.summary?.totalJobs ?? 5}
          tone="indigo"
        />
        <ExecutiveKpiCard
          label="Ready to Run"
          value={data?.summary?.readyJobs ?? '—'}
          tone={data?.summary?.readyJobs === data?.summary?.totalJobs ? 'emerald' : 'amber'}
        />
        <ExecutiveKpiCard
          label="CRON_SECRET Env"
          value={env.cronSecretConfigured ? 'Configured' : data ? 'Missing' : '…'}
          tone={env.cronSecretConfigured ? 'emerald' : 'rose'}
        />
        <ExecutiveKpiCard
          label="Last Checked"
          value={data ? data.istDate : '…'}
          tone="slate"
        />
      </div>

      {data?.summary?.missingSecret && (
        <div className="flex items-start gap-2.5 rounded-xl border border-solid border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div>
            <strong>Action required:</strong> <code className="font-mono">CRON_SECRET</code> (or{' '}
            <code className="font-mono">INTERNAL_CRON_SECRET</code>) is not configured in server environment
            variables. External schedulers cannot authenticate these routes until it is set.
          </div>
        </div>
      )}

      {/* Job Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {loading && !data && (
          <div className="crm-saas-card p-6 text-sm text-muted col-span-full text-center">
            Checking scheduled job readiness and live database counters...
          </div>
        )}
        {jobs.map((job) => (
          <article key={job.id} className="crm-saas-card p-4 sm:p-5 flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="m-0 text-sm sm:text-base font-bold text-ink">{job.name}</h3>
                <code className="mt-1 inline-block rounded-lg bg-raised px-2 py-0.5 font-mono text-[11px] text-muted break-all">
                  {job.method} {job.endpoint}
                </code>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${
                  job.configured
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {job.configured ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                {job.configured ? 'Ready' : 'Env Pending'}
              </span>
            </div>

            <p className="m-0 text-xs text-muted leading-relaxed">{job.description}</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(job.metrics || []).map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-xl border border-solid border-line bg-raised/60 px-3 py-2"
                >
                  <div className="text-[10px] font-semibold text-muted uppercase tracking-wide">
                    {metric.label}
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-ink tabular-nums">
                    {metric.status === 'ok'
                      ? metric.value
                      : metric.status === 'missing_table'
                      ? 'Not migrated'
                      : '—'}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-0 border-t border-solid border-line text-[11px] text-muted">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck size={12} className="text-accent" />
                  {job.authMode}
                </span>
                <span>{job.scheduleHint}</span>
                {job.lastRun && (
                  <span className="text-ink font-semibold">
                    Last run: {formatIst(job.lastRun.at)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleCopyCurl(job)}
                className="crm-saas-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                title="Copy masked curl command"
              >
                {copiedId === job.id ? <Check size={12} /> : <Copy size={12} />}
                {copiedId === job.id ? 'Copied' : 'Copy cURL'}
              </button>
            </div>
          </article>
        ))}
      </div>

      <div className="crm-saas-card p-3.5 sm:p-4 flex items-start gap-2.5 text-xs text-muted">
        <Terminal size={16} className="text-accent shrink-0 mt-0.5" />
        <div>
          This panel is strictly read-only for safety — cron jobs execute only when triggered with{' '}
          <code className="font-mono text-ink">CRON_SECRET</code>. Secrets are never displayed or returned by the API.
          {data?.checkedAt ? ` Last refreshed: ${formatIst(data.checkedAt)}.` : ''}
        </div>
      </div>
    </div>
  );
}
