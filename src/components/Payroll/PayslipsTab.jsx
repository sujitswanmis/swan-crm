'use client';

import React, { useState, useEffect, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { FileText, Printer, CheckCircle2, UserCheck } from 'lucide-react';
import { formatINR, formatISTDate, getMonthLabel } from '@/lib/payrollCalculations';
import { getPayrollRunDetails, markPayslipItemPaid } from '@/app/actions/payroll';

const inputStyle = {
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function PayslipsTab({
  tenantId,
  runs = [],
  myPayslips = [],
  isSelfOnly = false,
  canManage = false,
  onOpenPayslip,
  onToast,
}) {
  const lockedRuns = useMemo(
    () => runs.filter((r) => ['LOCKED', 'DISBURSED'].includes(r.status)),
    [runs]
  );

  const [viewMode, setViewMode] = useState(isSelfOnly ? 'mine' : 'all');
  const [selectedRunId, setSelectedRunId] = useState(lockedRuns[0]?.id || runs[0]?.id || '');
  const [runDetail, setRunDetail] = useState(null);
  const [runItems, setRunItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (isSelfOnly) {
      setViewMode('mine');
      return;
    }
    const target = selectedRunId || lockedRuns[0]?.id || runs[0]?.id;
    if (!target) {
      setRunDetail(null);
      setRunItems([]);
      return;
    }
    if (target !== selectedRunId) setSelectedRunId(target);

    let cancelled = false;
    setLoading(true);
    getPayrollRunDetails(target, tenantId)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setRunDetail(res.run);
          setRunItems(res.items || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedRunId, lockedRuns, runs, tenantId, isSelfOnly]);

  const handleMarkPaid = async (item) => {
    const utr = window.prompt(`Enter UTR / Payment Reference for ${item.emp_name}:`, item.payment_utr || '');
    if (utr === null) return;
    const res = await markPayslipItemPaid({
      runItemId: item.id,
      paymentUtr: utr,
      releaseHold: item.is_on_hold,
      requestedTenantId: tenantId,
    });
    if (res.success) {
      setRunItems((prev) => prev.map((x) => (x.id === res.item.id ? res.item : x)));
      onToast(`Marked ${item.emp_name} payslip as PAID.`, 'success');
    } else {
      onToast(res.error || 'Failed to mark paid.', 'error');
    }
  };

  const filteredRunItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return runItems;
    return runItems.filter(
      (it) =>
        String(it.emp_name || '').toLowerCase().includes(q) ||
        String(it.emp_code || '').toLowerCase().includes(q) ||
        String(it.payslip_number || '').toLowerCase().includes(q)
    );
  }, [runItems, search]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Toggle Bar */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {!isSelfOnly && (
            <button
              type="button"
              onClick={() => setViewMode('all')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 13px',
                borderRadius: 8,
                border: viewMode === 'all' ? '1px solid #0f766e' : '1px solid var(--spc-view-border, #cbd5e1)',
                background: viewMode === 'all' ? '#f0fdfa' : 'transparent',
                color: viewMode === 'all' ? '#0f766e' : 'var(--spc-view-ink, #334155)',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <FileText size={14} /> Company Payslips
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('mine')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 13px',
              borderRadius: 8,
              border: viewMode === 'mine' ? '1px solid #0f766e' : '1px solid var(--spc-view-border, #cbd5e1)',
              background: viewMode === 'mine' ? '#f0fdfa' : 'transparent',
              color: viewMode === 'mine' ? '#0f766e' : 'var(--spc-view-ink, #334155)',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <UserCheck size={14} /> My Payslips ({myPayslips.length})
          </button>
        </div>

        {viewMode === 'all' && !isSelfOnly && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select value={selectedRunId} onChange={(e) => setSelectedRunId(e.target.value)} style={{ ...inputStyle, minWidth: 210 }}>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.run_code} · {getMonthLabel(r.year, r.month)} ({r.status})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee or slip #..."
              style={{ ...inputStyle, width: 200 }}
            />
          </div>
        )}
      </div>

      {/* Employee Self-Service View */}
      {viewMode === 'mine' ? (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>
            My Salary Payslips (Locked & Paid)
          </h3>
          {myPayslips.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
              No locked or disbursed payslips available for your account yet.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
              {myPayslips.map((it) => {
                const r = it.payroll_runs || {};
                return (
                  <div key={it.id} style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 14 }}>{getMonthLabel(r.year, r.month)}</strong>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 99, background: it.payment_status === 'PAID' ? '#dcfce7' : '#fef3c7', color: it.payment_status === 'PAID' ? '#15803d' : '#b45309' }}>
                        {it.payment_status}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
                      Slip #: {it.payslip_number || r.run_code} · Paid Days: {it.payable_days}/{it.days_in_month}
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: '#0f766e' }}>{formatINR(it.net_payable)}</div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
                      Gross {formatINR(it.gross_earnings)} · Deductions {formatINR(it.total_deductions)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenPayslip(it, r)}
                      style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                    >
                      <Printer size={13} /> View / Download PDF
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* HR / Admin All Payslips Table */
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>Loading payslips...</div>
          ) : filteredRunItems.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
              No payslips found for the selected run.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <MobileTableView id="Payroll/Payslips-1" hideToggle={false}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ padding: '8px 10px' }}>Slip # / Employee</th>
                    <th style={{ padding: '8px 10px' }}>Dept</th>
                    <th style={{ padding: '8px 10px', textAlign: 'center' }}>Payable Days</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Gross</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Deductions</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Net Pay</th>
                    <th style={{ padding: '8px 10px' }}>Payout / UTR</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRunItems.map((it) => (
                    <tr key={it.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>{it.emp_name}</div>
                        <div style={{ fontSize: 10, color: 'var(--spc-view-muted, #64748b)' }}>{it.payslip_number || 'DRAFT'} · {it.emp_code || it.emp_email}</div>
                      </td>
                      <td style={{ padding: '9px 10px' }}>{it.department}</td>
                      <td style={{ padding: '9px 10px', textAlign: 'center' }}>{it.payable_days} / {it.days_in_month}</td>
                      <td style={{ padding: '9px 10px', textAlign: 'right' }}>{formatINR(it.gross_earnings)}</td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', color: '#dc2626' }}>{formatINR(it.total_deductions)}</td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800, color: '#0f766e' }}>{formatINR(it.net_payable)}</td>
                      <td style={{ padding: '9px 10px', fontSize: 11 }}>
                        <span style={{ fontWeight: 700, color: it.payment_status === 'PAID' ? '#15803d' : it.is_on_hold ? '#b91c1c' : '#64748b' }}>
                          {it.is_on_hold ? 'HOLD' : it.payment_status}
                        </span>
                        {it.payment_utr && <div style={{ fontSize: 10, color: '#64748b' }}>{it.payment_utr} · {formatISTDate(it.paid_at)}</div>}
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {canManage && it.payment_status !== 'PAID' && runDetail && ['LOCKED', 'DISBURSED'].includes(runDetail.status) && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(it)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid #15803d', background: 'transparent', color: '#15803d', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 6 }}
                          >
                            <CheckCircle2 size={12} /> {it.is_on_hold ? 'Release & Pay' : 'Mark Paid'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenPayslip(it, runDetail)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid #0f766e', background: '#0f766e', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                        >
                          <Printer size={12} /> PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </MobileTableView>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
