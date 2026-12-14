'use client';

import React, { useMemo } from 'react';
import {
  IndianRupee,
  Users,
  Wallet,
  ShieldCheck,
  AlertTriangle,
  PlayCircle,
  FileSpreadsheet,
  Lock,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { formatINR, formatISTDate, getMonthLabel } from '@/lib/payrollCalculations';

const statusChip = (status) => {
  const map = {
    DRAFT: { bg: '#f1f5f9', color: '#475569' },
    REVIEWED: { bg: '#dbeafe', color: '#1d4ed8' },
    LOCKED: { bg: '#fef3c7', color: '#b45309' },
    DISBURSED: { bg: '#dcfce7', color: '#15803d' },
  };
  const c = map[status] || map.DRAFT;
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '3px 9px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    background: c.bg,
    color: c.color,
  };
};

export default function PayrollDashboardTab({
  runs = [],
  profiles = [],
  employees = [],
  loans = [],
  auditLogs = [],
  onGoTab,
  onSelectRun,
}) {
  const latestRun = runs[0] || null;
  const activeLoans = useMemo(() => loans.filter((l) => l.status === 'ACTIVE'), [loans]);
  const totalLoanOutstanding = useMemo(
    () => activeLoans.reduce((s, l) => s + Number(l.remaining_balance || 0), 0),
    [activeLoans]
  );

  const configuredCount = profiles.filter((p) => Number(p.monthly_gross || 0) > 0).length;
  const missingBankCount = profiles.filter((p) => !p.bank_account_number).length;
  const unconfiguredEmps = Math.max(0, employees.length - configuredCount);

  const trendRuns = useMemo(() => [...runs].slice(0, 6).reverse(), [runs]);
  const maxTrendNet = useMemo(
    () => Math.max(1, ...trendRuns.map((r) => Number(r.total_net_pay || 0))),
    [trendRuns]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #64748b)' }}>Latest Net Payout</span>
            <IndianRupee size={18} color="#0f766e" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--spc-view-ink, #0f172a)' }}>
            {formatINR(latestRun?.total_net_pay || 0)}
          </div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 4 }}>
            {latestRun ? `${getMonthLabel(latestRun.year, latestRun.month)} · ${latestRun.status}` : 'No payroll run generated yet'}
          </div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #64748b)' }}>Gross & Employer Statutory</span>
            <ShieldCheck size={18} color="#4f46e5" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--spc-view-ink, #0f172a)' }}>
            {formatINR(Number(latestRun?.total_gross || 0) + Number(latestRun?.total_employer_statutory || 0))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 4 }}>
            Gross {formatINR(latestRun?.total_gross || 0)} + ER PF/ESI {formatINR(latestRun?.total_employer_statutory || 0)}
          </div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #64748b)' }}>CTC Configured Staff</span>
            <Users size={18} color="#2563eb" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--spc-view-ink, #0f172a)' }}>
            {configuredCount} / {Math.max(employees.length, profiles.length)}
          </div>
          <div style={{ fontSize: 11, color: unconfiguredEmps > 0 ? '#b45309' : '#15803d', marginTop: 4 }}>
            {unconfiguredEmps > 0 ? `${unconfiguredEmps} employees need CTC setup` : 'All active staff CTC ready'}
          </div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #64748b)' }}>Active Staff Advances / Loans</span>
            <Wallet size={18} color="#d97706" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--spc-view-ink, #0f172a)' }}>
            {formatINR(totalLoanOutstanding)}
          </div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 4 }}>
            {activeLoans.length} active EMI plans auto-linked
          </div>
        </div>
      </div>

      {/* Action / Readiness Alerts */}
      {(unconfiguredEmps > 0 || missingBankCount > 0) && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 10,
            padding: '10px 14px',
            color: '#92400e',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>Payroll Readiness:</strong>{' '}
              {unconfiguredEmps > 0 ? `${unconfiguredEmps} active staff have ₹0 CTC configured. ` : ''}
              {missingBankCount > 0 ? `${missingBankCount} profiles are missing Bank A/C for NEFT export.` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onGoTab('structures')}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #d97706',
              background: '#ffffff',
              color: '#92400e',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Configure CTC & Bank
          </button>
        </div>
      )}

      {/* Quick Actions + Trend Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {/* Recent Runs */}
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>Recent Monthly Payroll Runs</h3>
            <button
              type="button"
              onClick={() => onGoTab('run_payroll')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 8,
                border: 'none',
                background: '#0f766e',
                color: '#fff',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <PlayCircle size={14} /> Run Monthly Payroll
            </button>
          </div>

          {runs.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
              No payroll runs yet. Click <strong>Run Monthly Payroll</strong> to pull Smart Attendance and calculate salaries automatically.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {runs.slice(0, 6).map((r) => (
                <div
                  key={r.id}
                  onClick={() => onSelectRun(r)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid var(--spc-view-border, #e2e8f0)',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--spc-view-ink, #0f172a)' }}>
                      {getMonthLabel(r.year, r.month)}{' '}
                      <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--spc-view-muted, #64748b)' }}>
                        ({r.run_code} · {r.branch_name})
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
                      {r.employee_count} Employees · Gross {formatINR(r.total_gross)} · Ded {formatINR(r.total_deductions)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 14, color: '#0f766e' }}>{formatINR(r.total_net_pay)}</div>
                    <div style={{ marginTop: 3 }}>
                      <span style={statusChip(r.status)}>
                        {r.status === 'LOCKED' && <Lock size={10} />}
                        {r.status === 'DISBURSED' && <CheckCircle2 size={10} />}
                        {r.status}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Month-on-Month Trend & Quick Links */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>
              Payroll Payout Trend (Last 6 Runs)
            </h3>
            {trendRuns.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)', padding: '16px 0' }}>
                Trend chart will populate automatically after your first payroll run.
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 130, paddingTop: 10 }}>
                {trendRuns.map((r) => {
                  const pct = Math.max(12, Math.round((Number(r.total_net_pay || 0) / maxTrendNet) * 100));
                  return (
                    <div key={r.id} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--spc-view-muted, #475569)' }}>
                        {formatINR(r.total_net_pay)}
                      </div>
                      <div
                        style={{
                          width: '100%',
                          maxWidth: 42,
                          height: `${pct}%`,
                          borderRadius: '6px 6px 2px 2px',
                          background: r.status === 'DISBURSED' ? '#0f766e' : '#3b82f6',
                          transition: 'height 0.2s ease',
                        }}
                      />
                      <div style={{ fontSize: 10, color: 'var(--spc-view-muted, #64748b)' }}>
                        {String(r.month).padStart(2, '0')}/{String(r.year).slice(-2)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>Recent Payroll Activity</h3>
              <button
                type="button"
                onClick={() => onGoTab('bank_statutory')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  border: '1px solid var(--spc-view-border, #cbd5e1)',
                  background: 'transparent',
                  borderRadius: 7,
                  padding: '4px 9px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: 'var(--spc-view-ink, #334155)',
                }}
              >
                <FileSpreadsheet size={12} /> Bank & Statutory
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>No activity recorded yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                {auditLogs.slice(0, 8).map((log) => (
                  <div key={log.id} style={{ fontSize: 12, borderBottom: '1px dashed var(--spc-view-border, #e2e8f0)', paddingBottom: 6 }}>
                    <div style={{ color: 'var(--spc-view-ink, #1e293b)', fontWeight: 600 }}>{log.summary || log.action}</div>
                    <div style={{ fontSize: 10, color: 'var(--spc-view-muted, #64748b)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <Clock size={10} /> {formatISTDate(log.created_at)} · {log.actor_name}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
