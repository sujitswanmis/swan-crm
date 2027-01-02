'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Users,
  Activity,
  Lock,
  Building2,
  Search,
} from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';

function formatIst(value) {
  if (!value) return '—';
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

export default function PlatformSecurityPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/system/security-overview', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setData(json);
    } catch (err) {
      setError(err?.message || 'Could not load security overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const metrics = data?.metrics || {};
  const envChecks = data?.envChecks || [];
  const filteredLogs = (data?.recentLogs || []).filter((log) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [log.action, log.target, log.details, log.actor, log.platform]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });

  return (
    <div className="w-full min-w-0 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold text-ink">
            <ShieldAlert size={20} className="text-accent shrink-0" />
            Platform Security &amp; Audit Overview
          </h2>
          <p className="mt-1 mb-0 text-sm text-muted">
            Cross-tenant live login sessions, admin footprint, server env readiness, and recent redacted audit events.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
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
          label="Active Sessions"
          value={data ? metrics.activeSessions ?? 0 : '…'}
          sub={data ? `${metrics.distinctOnlineUsers ?? 0} unique users online` : undefined}
          icon={Activity}
          tone="indigo"
        />
        <ExecutiveKpiCard
          label="Admin Accounts"
          value={data ? metrics.adminAccounts ?? 0 : '…'}
          sub={data ? `of ${metrics.totalUsers ?? 0} total accounts` : undefined}
          icon={Users}
          tone="violet"
        />
        <ExecutiveKpiCard
          label="Audit Events Today"
          value={data ? metrics.auditEventsToday ?? 0 : '…'}
          sub={data ? `${metrics.staleSessions ?? 0} stale (>24h) sessions` : undefined}
          icon={ShieldCheck}
          tone="emerald"
        />
        <ExecutiveKpiCard
          label="Workspaces / Pending"
          value={data ? metrics.totalWorkspaces ?? 0 : '…'}
          sub={data ? `${metrics.pendingApprovals ?? 0} pending approvals` : undefined}
          icon={Building2}
          tone={metrics.pendingApprovals > 0 ? 'amber' : 'slate'}
        />
      </div>

      {/* Environment Secret Readiness (Boolean Only) */}
      <section className="crm-saas-card p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-3">
          <Lock size={16} className="text-accent shrink-0" />
          <h3 className="m-0 text-sm sm:text-base font-bold text-ink">
            Server Environment Readiness (Booleans Only)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {envChecks.map((item) => (
            <div
              key={item.id}
              className={`flex items-center justify-between gap-2 rounded-xl border border-solid px-3 py-2.5 text-xs ${
                item.configured
                  ? 'border-emerald-500/30 bg-emerald-500/[0.06]'
                  : 'border-amber-500/35 bg-amber-500/[0.08]'
              }`}
            >
              <span className="font-semibold text-ink truncate">{item.label}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold shrink-0 ${
                  item.configured
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                }`}
              >
                {item.configured ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                {item.configured ? 'Set' : 'Missing'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Redacted Security Audit Trail */}
      <section className="crm-saas-card p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="m-0 text-sm sm:text-base font-bold text-ink">
              Recent Cross-Tenant Audit Events (Latest 30)
            </h3>
            <p className="m-0 mt-0.5 text-xs text-muted">
              Tokens and bearer headers are automatically redacted before display.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter action, actor, target..."
              className="crm-saas-input w-full pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-solid border-line">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-raised text-muted">
                <th className="py-2.5 px-3 font-bold uppercase tracking-wide whitespace-nowrap">Time (IST)</th>
                <th className="py-2.5 px-3 font-bold uppercase tracking-wide whitespace-nowrap">Action</th>
                <th className="py-2.5 px-3 font-bold uppercase tracking-wide whitespace-nowrap">Actor</th>
                <th className="py-2.5 px-3 font-bold uppercase tracking-wide">Target / Details</th>
                <th className="py-2.5 px-3 font-bold uppercase tracking-wide whitespace-nowrap">Platform</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data && (
                <tr>
                  <td colSpan={5} className="py-6 px-3 text-center text-muted">
                    Loading recent audit logs...
                  </td>
                </tr>
              )}
              {!loading && filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 px-3 text-center text-muted">
                    No matching audit events found.
                  </td>
                </tr>
              )}
              {filteredLogs.map((row) => (
                <tr key={row.id} className="border-0 border-t border-solid border-line hover:bg-raised/40">
                  <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-muted">
                    {formatIst(row.createdAt)}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-ink whitespace-nowrap">
                    {row.action}
                  </td>
                  <td className="py-2.5 px-3 text-ink whitespace-nowrap">{row.actor}</td>
                  <td className="py-2.5 px-3 text-muted max-w-[360px] break-words">
                    {row.target ? <strong className="text-ink mr-1">{row.target}</strong> : null}
                    {row.details || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-muted whitespace-nowrap">
                    {row.platform || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
