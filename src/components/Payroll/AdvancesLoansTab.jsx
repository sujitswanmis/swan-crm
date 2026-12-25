'use client';

import React, { useState, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Wallet, Plus, Pause, Play, CheckCircle2, X } from 'lucide-react';
import {
  MONTH_NAMES,
  formatINR,
  formatISTDate,
  getISTTodayISO,
  getISTYearMonth,
} from '@/lib/payrollCalculations';
import { createAdvanceOrLoan, updateLoanStatus } from '@/app/actions/payroll';

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function AdvancesLoansTab({
  tenantId,
  loans = [],
  employees = [],
  profiles = [],
  canWrite = false,
  onReload,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [showCreate, setShowCreate] = useState(false);
  const [repayModal, setRepayModal] = useState(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMode, setRepayMode] = useState('MANUAL_BANK');
  const [repayNotes, setRepayNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    emp_email: '',
    loan_type: 'SALARY_ADVANCE',
    principal_amount: '',
    emi_amount: '',
    disbursed_date: getISTTodayISO(),
    start_year: istNow.year,
    start_month: istNow.month,
    remarks: '',
  });

  const empOptions = useMemo(() => {
    const map = new Map();
    for (const e of employees) map.set(e.email, e);
    for (const p of profiles) {
      const em = String(p.emp_email || '').toLowerCase();
      if (!map.has(em)) {
        map.set(em, {
          user_id: p.user_id,
          email: em,
          emp_code: p.emp_code || '',
          emp_name: p.emp_name,
          branch_name: p.branch_name || 'Head Office',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.emp_name.localeCompare(b.emp_name));
  }, [employees, profiles]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const emp = empOptions.find((x) => x.email === form.emp_email);
    if (!emp) {
      onToast('Please select an employee.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await createAdvanceOrLoan(
        {
          ...form,
          user_id: emp.user_id,
          emp_code: emp.emp_code,
          emp_name: emp.emp_name,
          branch_name: emp.branch_name,
        },
        tenantId
      );
      if (res.success) {
        onToast(`Advance/Loan issued to ${emp.emp_name}.`, 'success');
        setShowCreate(false);
        setForm({
          emp_email: '',
          loan_type: 'SALARY_ADVANCE',
          principal_amount: '',
          emi_amount: '',
          disbursed_date: getISTTodayISO(),
          start_year: istNow.year,
          start_month: istNow.month,
          remarks: '',
        });
        await onReload();
      } else {
        onToast(res.error || 'Failed to create loan.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (loan, nextStatus) => {
    const res = await updateLoanStatus({ loanId: loan.id, status: nextStatus, requestedTenantId: tenantId });
    if (res.success) {
      onToast(`Loan ${loan.reference_no} marked ${nextStatus}.`, 'success');
      await onReload();
    } else {
      onToast(res.error || 'Failed to update loan.', 'error');
    }
  };

  const handleManualRepay = async (e) => {
    e.preventDefault();
    if (!repayModal) return;
    setSaving(true);
    try {
      const res = await updateLoanStatus({
        loanId: repayModal.id,
        manualRepaymentAmount: Number(repayAmount || 0),
        repaymentMode: repayMode,
        notes: repayNotes,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Repayment recorded for ${repayModal.emp_name}.`, 'success');
        setRepayModal(null);
        setRepayAmount('');
        setRepayNotes('');
        await onReload();
      } else {
        onToast(res.error || 'Repayment failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Wallet size={18} color="#d97706" />
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>
                Staff Advances & Loan EMI Ledger ({loans.length})
              </h3>
              <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
                Active EMIs are deducted automatically during Monthly Payroll Runs and settled when Locked.
              </div>
            </div>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Plus size={14} /> Issue Advance / Loan
            </button>
          )}
        </div>

        {loans.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            No staff advances or loans recorded yet.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <MobileTableView id="Payroll/AdvancesLoans-1" hideToggle={false}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                  <th style={{ padding: '8px 10px' }}>Ref / Employee</th>
                  <th style={{ padding: '8px 10px' }}>Type / Disbursed</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Principal</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Monthly EMI</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Recovered</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Remaining</th>
                  <th style={{ padding: '8px 10px', textAlign: 'center' }}>Status</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => (
                  <tr key={l.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={{ padding: '9px 10px' }}>
                      <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>{l.emp_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{l.reference_no} · {l.branch_name}</div>
                    </td>
                    <td style={{ padding: '9px 10px' }}>
                      <div style={{ fontWeight: 600 }}>{String(l.loan_type || '').replace(/_/g, ' ')}</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{formatISTDate(l.disbursed_date)} · Start {l.start_month}/{l.start_year}</div>
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 700 }}>{formatINR(l.principal_amount)}</td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', color: '#4f46e5', fontWeight: 700 }}>{formatINR(l.emi_amount)}/mo</td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', color: '#15803d' }}>{formatINR(l.recovered_amount)}</td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800, color: Number(l.remaining_balance || 0) > 0 ? '#b45309' : '#15803d' }}>
                      {formatINR(l.remaining_balance)}
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: l.status === 'ACTIVE' ? '#dbeafe' : l.status === 'CLOSED' ? '#dcfce7' : '#fef3c7', color: l.status === 'ACTIVE' ? '#1d4ed8' : l.status === 'CLOSED' ? '#15803d' : '#b45309' }}>
                        {l.status}
                      </span>
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {canWrite && l.status !== 'CLOSED' && (
                        <>
                          {l.status === 'ACTIVE' ? (
                            <button type="button" onClick={() => handleToggleStatus(l, 'PAUSED')} title="Pause EMI" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 5 }}>
                              <Pause size={12} />
                            </button>
                          ) : (
                            <button type="button" onClick={() => handleToggleStatus(l, 'ACTIVE')} title="Resume EMI" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 5 }}>
                              <Play size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => { setRepayModal(l); setRepayAmount(String(l.remaining_balance || '')); }}
                            style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #0f766e', background: 'transparent', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            Settle / Repay
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </MobileTableView>
          </div>
        )}
      </div>

      {/* Issue Advance/Loan Modal */}
      {showCreate && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleCreate} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 480, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Issue Staff Advance / Loan</h3>
              <button type="button" onClick={() => setShowCreate(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Employee</label>
                <select required value={form.emp_email} onChange={(e) => setForm((p) => ({ ...p, emp_email: e.target.value }))} style={inputStyle}>
                  <option value="">-- Select Employee --</option>
                  {empOptions.map((e) => <option key={e.email} value={e.email}>{e.emp_name} ({e.emp_code || e.email})</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Type</label>
                  <select value={form.loan_type} onChange={(e) => setForm((p) => ({ ...p, loan_type: e.target.value }))} style={inputStyle}>
                    <option value="SALARY_ADVANCE">Salary Advance</option>
                    <option value="STAFF_LOAN">Staff Loan</option>
                    <option value="FESTIVAL_ADVANCE">Festival Advance</option>
                    <option value="EMERGENCY_LOAN">Emergency Loan</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Disbursed Date (IST)</label>
                  <input type="date" value={form.disbursed_date} onChange={(e) => setForm((p) => ({ ...p, disbursed_date: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Principal Amount (₹)</label>
                  <input required type="number" min="1" value={form.principal_amount} onChange={(e) => setForm((p) => ({ ...p, principal_amount: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Monthly EMI Deduction (₹)</label>
                  <input required type="number" min="1" value={form.emi_amount} onChange={(e) => setForm((p) => ({ ...p, emi_amount: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>EMI Start Month</label>
                  <select value={form.start_month} onChange={(e) => setForm((p) => ({ ...p, start_month: Number(e.target.value) }))} style={inputStyle}>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>EMI Start Year</label>
                  <input type="number" value={form.start_year} onChange={(e) => setForm((p) => ({ ...p, start_year: Number(e.target.value) }))} style={inputStyle} />
                </div>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Remarks</label>
                <input type="text" value={form.remarks} onChange={(e) => setForm((p) => ({ ...p, remarks: e.target.value }))} placeholder="Reason / approval reference" style={inputStyle} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" onClick={() => setShowCreate(false)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <CheckCircle2 size={14} /> {saving ? 'Saving...' : 'Issue Advance / Loan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Manual Repayment Modal */}
      {repayModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleManualRepay} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 420, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Manual Repayment — {repayModal.emp_name}</h3>
              <button type="button" onClick={() => setRepayModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)', marginBottom: 10 }}>
              Remaining Balance: <strong>{formatINR(repayModal.remaining_balance)}</strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input required type="number" min="1" max={repayModal.remaining_balance} value={repayAmount} onChange={(e) => setRepayAmount(e.target.value)} placeholder="Repayment Amount (₹)" style={inputStyle} />
              <select value={repayMode} onChange={(e) => setRepayMode(e.target.value)} style={inputStyle}>
                <option value="MANUAL_BANK">Bank Transfer / UPI</option>
                <option value="MANUAL_CASH">Cash Settlement</option>
                <option value="WAIVED">Waived by Management</option>
              </select>
              <input type="text" value={repayNotes} onChange={(e) => setRepayNotes(e.target.value)} placeholder="UTR / Receipt Note" style={inputStyle} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setRepayModal(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  {saving ? 'Recording...' : 'Record Settlement'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
