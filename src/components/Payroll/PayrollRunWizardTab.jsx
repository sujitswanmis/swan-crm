'use client';

import React, { useState, useEffect, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import {
  PlayCircle,
  RefreshCw,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Edit3,
  PauseCircle,
  X,
  Save,
} from 'lucide-react';
import {
  MONTH_NAMES,
  formatINR,
  getISTYearMonth,
  getMonthLabel,
} from '@/lib/payrollCalculations';
import {
  generateOrSyncPayrollRun,
  getPayrollRunDetails,
  transitionPayrollRunStatus,
  updatePayrollRunItem,
} from '@/app/actions/payroll';

const inputStyle = {
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function PayrollRunWizardTab({
  tenantId,
  branchFilter = 'All',
  runs = [],
  selectedRunId = null,
  canWrite = false,
  canManage = false,
  onSelectRunId,
  onReload,
  onGoAttendance = null,
  onOpenPayslip,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [year, setYear] = useState(istNow.year);
  const [month, setMonth] = useState(istNow.month);
  const [periodType, setPeriodType] = useState('FULL_MONTH');
  const [branchName, setBranchName] = useState(branchFilter || 'All');

  const [activeRun, setActiveRun] = useState(null);
  const [items, setItems] = useState([]);
  const [warnings, setWarnings] = useState(null);
  const [loadingRun, setLoadingRun] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [utrBatch, setUtrBatch] = useState('');
  const [search, setSearch] = useState('');

  const [editItem, setEditItem] = useState(null);
  const [savingItem, setSavingItem] = useState(false);

  useEffect(() => {
    const targetId = selectedRunId || runs[0]?.id;
    if (!targetId) {
      setActiveRun(null);
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoadingRun(true);
    getPayrollRunDetails(targetId, tenantId)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setActiveRun(res.run);
          setItems(res.items || []);
          setYear(res.run.year);
          setMonth(res.run.month);
          setPeriodType(res.run.period_type || 'FULL_MONTH');
          setBranchName(res.run.branch_name || 'All');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRun(false);
      });
    return () => { cancelled = true; };
  }, [selectedRunId, runs, tenantId]);

  const handleGenerateOrSync = async () => {
    setGenerating(true);
    try {
      const res = await generateOrSyncPayrollRun({
        year,
        month,
        periodType,
        branchName,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setActiveRun(res.run);
        setItems(res.items || []);
        setWarnings(res.warnings || null);
        onSelectRunId(res.run.id);
        onToast(`Payroll ${res.run.run_code} synced from Smart Attendance (${res.items.length} employees).`, 'success');
        await onReload();
      } else {
        onToast(res.error || 'Failed to generate payroll run.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleStatusChange = async (targetStatus) => {
    if (!activeRun) return;
    if (targetStatus === 'LOCKED') {
      const ok = window.confirm(
        `Lock ${activeRun.run_code}?\n\nLocking freezes attendance counts, assigns permanent payslip numbers, and deducts active Loan EMIs.`
      );
      if (!ok) return;
    }
    setTransitioning(true);
    try {
      const res = await transitionPayrollRunStatus({
        runId: activeRun.id,
        targetStatus,
        paymentUtrBatch: utrBatch,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Payroll run ${activeRun.run_code} moved to ${targetStatus}.`, 'success');
        const details = await getPayrollRunDetails(activeRun.id, tenantId);
        if (details.success) {
          setActiveRun(details.run);
          setItems(details.items || []);
        }
        await onReload();
      } else {
        onToast(res.error || 'Status update failed.', 'error');
      }
    } finally {
      setTransitioning(false);
    }
  };

  const openAdjustModal = (item) => {
    const adj = item.adjustments_json || {};
    setEditItem({
      id: item.id,
      emp_name: item.emp_name,
      emp_code: item.emp_code,
      days_in_month: item.days_in_month,
      payable_days_override: adj.payable_days_override ?? '',
      overtime_amount: Number(adj.overtime_amount || 0),
      bonus_amount: Number(adj.bonus_amount || 0),
      incentive_amount: Number(adj.incentive_amount || 0),
      arrears_amount: Number(adj.arrears_amount || 0),
      reimbursement_amount: Number(adj.reimbursement_amount || 0),
      leave_encashment_days: Number(adj.leave_encashment_days || 0),
      leave_encashment_amount: Number(adj.leave_encashment_amount || 0),
      gratuity_payout_amount: Number(adj.gratuity_payout_amount || 0),
      penalty_deduction: Number(adj.penalty_deduction || 0),
      other_deductions: Number(adj.other_deductions || 0),
      tds_override: adj.tds_override ?? '',
      loan_emi_override: adj.loan_emi_override ?? '',
      notes: adj.notes || '',
      is_on_hold: Boolean(item.is_on_hold),
      hold_reason: item.hold_reason || '',
    });
  };

  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!editItem) return;
    setSavingItem(true);
    try {
      const res = await updatePayrollRunItem({
        runItemId: editItem.id,
        adjustments: editItem,
        isOnHold: editItem.is_on_hold,
        holdReason: editItem.hold_reason,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setItems((prev) => prev.map((it) => (it.id === res.item.id ? res.item : it)));
        setActiveRun(res.run);
        setEditItem(null);
        onToast(`Recalculated ${res.item.emp_name} — Net ${formatINR(res.item.net_payable)}`, 'success');
      } else {
        onToast(res.error || 'Failed to update employee row.', 'error');
      }
    } finally {
      setSavingItem(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        String(it.emp_name || '').toLowerCase().includes(q) ||
        String(it.emp_code || '').toLowerCase().includes(q) ||
        String(it.department || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const isEditable = activeRun && ['DRAFT', 'REVIEWED'].includes(activeRun.status);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Run Generator Bar */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10, justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Month (IST)</label>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} style={inputStyle}>
                {MONTH_NAMES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Year</label>
              <select value={year} onChange={(e) => setYear(Number(e.target.value))} style={inputStyle}>
                {[istNow.year - 1, istNow.year, istNow.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Cycle Type</label>
              <select value={periodType} onChange={(e) => setPeriodType(e.target.value)} style={inputStyle}>
                <option value="FULL_MONTH">Full Month (1st – End)</option>
                <option value="ADVANCE_HALF">Mid-Month Advance (1st – 15th)</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Saved Runs</label>
              <select
                value={activeRun?.id || ''}
                onChange={(e) => onSelectRunId(e.target.value || null)}
                style={{ ...inputStyle, minWidth: 200 }}
              >
                <option value="">-- Select Existing Run --</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.run_code} · {getMonthLabel(r.year, r.month)} ({r.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {canWrite && (
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateOrSync}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '9px 16px',
                borderRadius: 9,
                border: 'none',
                background: '#0f766e',
                color: '#fff',
                fontSize: 13,
                fontWeight: 700,
                cursor: generating ? 'wait' : 'pointer',
              }}
            >
              {generating ? <RefreshCw size={14} /> : <PlayCircle size={15} />}
              {generating ? 'Pulling Attendance...' : 'Pull Smart Attendance & Calculate'}
            </button>
          )}
        </div>

        {warnings && (warnings.pendingLeavesCount > 0 || warnings.missingSalaryCount > 0 || warnings.missingBankCount > 0) && (
          <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <AlertTriangle size={14} />
              {warnings.pendingLeavesCount > 0 && <span>{warnings.pendingLeavesCount} pending leave requests in Attendance.</span>}
              {warnings.missingSalaryCount > 0 && <span>{warnings.missingSalaryCount} employees have ₹0 CTC.</span>}
              {warnings.missingBankCount > 0 && <span>{warnings.missingBankCount} employees missing Bank A/C.</span>}
            </div>
            {onGoAttendance && (
              <button
                type="button"
                onClick={onGoAttendance}
                style={{ padding: '4px 10px', borderRadius: 7, border: '1px solid #d97706', background: '#fff', color: '#92400e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
              >
                Review Attendance & Approvals ➔
              </button>
            )}
          </div>
        )}
      </div>

      {/* Active Run Lifecycle & Totals */}
      {activeRun && (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--spc-view-ink, #0f172a)' }}>
                {getMonthLabel(activeRun.year, activeRun.month)} · {activeRun.run_code}{' '}
                <span style={{ fontSize: 11, padding: '3px 9px', borderRadius: 99, background: activeRun.status === 'DISBURSED' ? '#dcfce7' : activeRun.status === 'LOCKED' ? '#fef3c7' : '#dbeafe', color: activeRun.status === 'DISBURSED' ? '#15803d' : activeRun.status === 'LOCKED' ? '#b45309' : '#1d4ed8', marginLeft: 6 }}>
                  {activeRun.status}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)', marginTop: 3 }}>
                {activeRun.employee_count} Staff · Gross <strong>{formatINR(activeRun.total_gross)}</strong> · Deductions <strong>{formatINR(activeRun.total_deductions)}</strong> · Net Payout <strong style={{ color: '#0f766e' }}>{formatINR(activeRun.total_net_pay)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter employee..."
                style={{ ...inputStyle, width: 170 }}
              />
              {canManage && activeRun.status === 'DRAFT' && (
                <button type="button" disabled={transitioning} onClick={() => handleStatusChange('REVIEWED')} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #2563eb', background: '#eff6ff', color: '#1d4ed8', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  Mark Reviewed
                </button>
              )}
              {canManage && ['DRAFT', 'REVIEWED'].includes(activeRun.status) && (
                <button type="button" disabled={transitioning} onClick={() => handleStatusChange('LOCKED')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 13px', borderRadius: 8, border: 'none', background: '#d97706', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Lock size={13} /> Lock & Freeze Payslips
                </button>
              )}
              {canManage && activeRun.status === 'LOCKED' && (
                <>
                  <input
                    type="text"
                    value={utrBatch}
                    onChange={(e) => setUtrBatch(e.target.value)}
                    placeholder="Bank Batch UTR Ref..."
                    style={{ ...inputStyle, width: 165 }}
                  />
                  <button type="button" disabled={transitioning} onClick={() => handleStatusChange('DISBURSED')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 13px', borderRadius: 8, border: 'none', background: '#15803d', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    <CheckCircle2 size={13} /> Mark Disbursed
                  </button>
                  <button type="button" disabled={transitioning} onClick={() => handleStatusChange('REVIEWED')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                    <Unlock size={13} /> Unlock
                  </button>
                </>
              )}
            </div>
          </div>

          {loadingRun ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>Loading payroll run rows...</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <MobileTableView id="Payroll/RunWizard-1" hideToggle={false}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ padding: '8px 8px' }}>Employee</th>
                    <th style={{ padding: '8px 8px', textAlign: 'center' }}>Paid / LOP</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>Fixed CTC</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>Gross Earned</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>PF / ESI</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>PT / TDS</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>Loan / Other</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>Net Pay</th>
                    <th style={{ padding: '8px 8px', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((it) => (
                    <tr key={it.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)', background: it.is_on_hold ? '#fef2f2' : 'transparent' }}>
                      <td style={{ padding: '8px 8px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>{it.emp_name}</div>
                        <div style={{ fontSize: 10, color: 'var(--spc-view-muted, #64748b)' }}>
                          {it.emp_code || '—'} · {it.department}
                        </div>
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                        <strong style={{ color: '#0f766e' }}>{Number(it.payable_days || 0)}</strong> / <span style={{ color: Number(it.lop_days || 0) > 0 ? '#dc2626' : '#64748b' }}>{Number(it.lop_days || 0)}</span>
                        <div style={{ fontSize: 10, color: 'var(--spc-view-muted, #64748b)' }}>P:{it.present_days} H:{it.half_days} L:{it.paid_leaves}</div>
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right' }}>{formatINR(it.fixed_monthly_gross)}</td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700 }}>{formatINR(it.gross_earnings)}</td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontSize: 11 }}>
                        {formatINR(it.pf_employee)} / {formatINR(it.esi_employee)}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontSize: 11 }}>
                        {formatINR(it.professional_tax)} / {formatINR(it.tds_amount)}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontSize: 11 }}>
                        {formatINR(it.loan_emi_deduction)} / {formatINR(it.other_deductions)}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 800, color: '#0f766e', fontSize: 13 }}>
                        {formatINR(it.net_payable)}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                        <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 99, background: it.is_on_hold ? '#fee2e2' : it.payment_status === 'PAID' ? '#dcfce7' : '#f1f5f9', color: it.is_on_hold ? '#b91c1c' : it.payment_status === 'PAID' ? '#15803d' : '#475569' }}>
                          {it.is_on_hold ? 'HOLD' : it.payment_status}
                        </span>
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {isEditable && canWrite && (
                          <button type="button" onClick={() => openAdjustModal(it)} title="Adjust Bonus / OT / Penalty / Hold" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 5, fontSize: 11 }}>
                            <Edit3 size={12} />
                          </button>
                        )}
                        <button type="button" onClick={() => onOpenPayslip(it, activeRun)} title="Preview / Print Payslip" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #0f766e', background: 'transparent', color: '#0f766e', cursor: 'pointer', fontSize: 11 }}>
                          <Printer size={12} />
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

      {/* Inline Employee Adjustment Modal */}
      {editItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSaveAdjustment} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 560, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Adjustments — {editItem.emp_name}</h3>
              <button type="button" onClick={() => setEditItem(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              {[
                ['overtime_amount', 'Overtime Pay (₹)'],
                ['bonus_amount', 'Bonus (₹)'],
                ['incentive_amount', 'Sales / Performance Incentive (₹)'],
                ['arrears_amount', 'Arrears (₹)'],
                ['reimbursement_amount', 'Reimbursement (₹)'],
                ['leave_encashment_amount', 'Leave Encashment (₹)'],
                ['gratuity_payout_amount', 'Gratuity Settlement Payout (₹)'],
                ['penalty_deduction', 'Late / Penalty Deduction (₹)'],
                ['other_deductions', 'Other Deduction (₹)'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>{lbl}</label>
                  <input type="number" min="0" value={editItem[k]} onChange={(e) => setEditItem((p) => ({ ...p, [k]: Number(e.target.value || 0) }))} style={{ ...inputStyle, width: '100%' }} />
                </div>
              ))}
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Payable Days Override (max {editItem.days_in_month})</label>
                <input type="number" step="0.5" min="0" max={editItem.days_in_month} value={editItem.payable_days_override} onChange={(e) => setEditItem((p) => ({ ...p, payable_days_override: e.target.value }))} placeholder="Auto from Attendance" style={{ ...inputStyle, width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Loan EMI Override (₹)</label>
                <input type="number" min="0" value={editItem.loan_emi_override} onChange={(e) => setEditItem((p) => ({ ...p, loan_emi_override: e.target.value }))} placeholder="Auto EMI" style={{ ...inputStyle, width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>TDS Override (₹)</label>
                <input type="number" min="0" value={editItem.tds_override} onChange={(e) => setEditItem((p) => ({ ...p, tds_override: e.target.value }))} placeholder="Auto profile TDS" style={{ ...inputStyle, width: '100%' }} />
              </div>
            </div>

            <div style={{ padding: 10, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', marginBottom: 14 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#b91c1c', cursor: 'pointer' }}>
                <input type="checkbox" checked={editItem.is_on_hold} onChange={(e) => setEditItem((p) => ({ ...p, is_on_hold: e.target.checked }))} />
                <PauseCircle size={14} /> Hold Salary (Exclude from Bank Payout Sheet)
              </label>
              {editItem.is_on_hold && (
                <input type="text" value={editItem.hold_reason} onChange={(e) => setEditItem((p) => ({ ...p, hold_reason: e.target.value }))} placeholder="Reason for salary hold..." style={{ ...inputStyle, width: '100%', marginTop: 8 }} />
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setEditItem(null)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
              <button type="submit" disabled={savingItem} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Save size={13} /> {savingItem ? 'Recalculating...' : 'Apply & Recalculate'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
