'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Award, Palmtree, RefreshCw, AlertTriangle, Plus, XCircle, X } from 'lucide-react';
import {
  MONTH_NAMES,
  computeLeaveEncashmentAmount,
  formatINR,
  formatISTDate,
  getISTTodayISO,
  getISTYearMonth,
  getMonthLabel,
} from '@/lib/payrollCalculations';
import {
  cancelGratuityClaim,
  cancelLeaveEncashment,
  createGratuityClaim,
  createLeaveEncashment,
  getPayrollLeaveAndGratuityOverview,
} from '@/app/actions/payroll';

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 12,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function GratuityLeaveEncashmentTab({
  tenantId,
  branchFilter = 'All',
  canWrite = false,
  canManage = false,
  onReloadPayroll,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [year, setYear] = useState(istNow.year);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState({
    migration74Pending: false,
    settings: {},
    rows: [],
    encashments: [],
    gratuityClaims: [],
  });
  const [search, setSearch] = useState('');

  const [encashModal, setEncashModal] = useState(null);
  const [gratuityModal, setGratuityModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getPayrollLeaveAndGratuityOverview({
        year,
        branchFilter,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setOverview(res);
      } else {
        onToast(res.error || 'Could not load Gratuity & Leave Encashment.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [year, branchFilter, tenantId, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return overview.rows || [];
    return (overview.rows || []).filter(
      (r) =>
        String(r.emp_name || '').toLowerCase().includes(q) ||
        String(r.emp_email || '').toLowerCase().includes(q) ||
        String(r.emp_code || '').toLowerCase().includes(q) ||
        String(r.department || '').toLowerCase().includes(q)
    );
  }, [overview.rows, search]);

  const openEncash = (row) => {
    setEncashModal({
      row,
      leave_type: row.el_available > 0 ? 'EL' : 'CPL',
      encash_days: Math.min(5, row.el_available || row.cpl_available || 1),
      payout_year: istNow.year,
      payout_month: istNow.month,
      amount_override: '',
      remarks: '',
    });
  };

  const openGratuity = (row) => {
    setGratuityModal({
      row,
      exit_or_calc_date: getISTTodayISO(),
      approved_payout: row.gratuity?.computedAmount || 0,
      payout_year: istNow.year,
      payout_month: istNow.month,
      remarks: '',
    });
  };

  const handleSubmitEncash = async (e) => {
    e.preventDefault();
    if (!encashModal) return;
    setSaving(true);
    try {
      const r = encashModal.row;
      const res = await createLeaveEncashment(
        {
          emp_email: r.emp_email,
          user_id: r.user_id,
          emp_code: r.emp_code,
          emp_name: r.emp_name,
          department: r.department,
          branch_name: r.branch_name,
          leave_type: encashModal.leave_type,
          encash_days: Number(encashModal.encash_days || 0),
          available_balance_snapshot: encashModal.leave_type === 'CPL' ? r.cpl_available : r.el_available,
          fixed_monthly_gross: r.fixed_monthly_gross,
          payout_year: Number(encashModal.payout_year),
          payout_month: Number(encashModal.payout_month),
          amount_override: encashModal.amount_override,
          remarks: encashModal.remarks,
        },
        tenantId
      );
      if (res.success) {
        onToast(`Queued Leave Encashment (${formatINR(res.encashment.encash_amount)}) for ${r.emp_name}. Re-sync Payroll Run to include.`, 'success');
        setEncashModal(null);
        await loadData();
        if (onReloadPayroll) await onReloadPayroll();
      } else {
        onToast(res.error || 'Failed to save encashment.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitGratuity = async (e) => {
    e.preventDefault();
    if (!gratuityModal) return;
    setSaving(true);
    try {
      const r = gratuityModal.row;
      const res = await createGratuityClaim(
        {
          emp_email: r.emp_email,
          user_id: r.user_id,
          emp_code: r.emp_code,
          emp_name: r.emp_name,
          department: r.department,
          branch_name: r.branch_name,
          date_of_joining: r.date_of_joining,
          exit_or_calc_date: gratuityModal.exit_or_calc_date,
          last_basic_da: r.basic_plus_da,
          approved_payout: Number(gratuityModal.approved_payout || 0),
          payout_year: Number(gratuityModal.payout_year),
          payout_month: Number(gratuityModal.payout_month),
          remarks: gratuityModal.remarks,
        },
        tenantId
      );
      if (res.success) {
        onToast(`Queued Gratuity payout (${formatINR(res.claim.approved_payout)}) for ${r.emp_name}.`, 'success');
        setGratuityModal(null);
        await loadData();
        if (onReloadPayroll) await onReloadPayroll();
      } else {
        onToast(res.error || 'Failed to save gratuity payout.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEncash = async (id) => {
    const res = await cancelLeaveEncashment(id, tenantId);
    if (res.success) {
      onToast('Leave encashment cancelled.', 'success');
      await loadData();
    } else {
      onToast(res.error || 'Cancel failed.', 'error');
    }
  };

  const handleCancelGratuity = async (id) => {
    const res = await cancelGratuityClaim(id, tenantId);
    if (res.success) {
      onToast('Gratuity payout cancelled.', 'success');
      await loadData();
    } else {
      onToast(res.error || 'Cancel failed.', 'error');
    }
  };

  const encashPreviewAmt = encashModal
    ? computeLeaveEncashmentAmount({
        fixedMonthlyGross: encashModal.row.fixed_monthly_gross,
        basicPlusDa: encashModal.row.basic_plus_da,
        days: Number(encashModal.encash_days || 0),
        formula: overview.settings?.leave_encashment_formula || 'BASIC_DA_26',
      }).amount
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {overview.migration74Pending && (
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: 12, color: '#92400e', fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertTriangle size={16} />
          <span>Run <code>migrations/74_payroll_gratuity_leave_encashment.sql</code> in Supabase SQL Editor to persist Gratuity claims & Leave Encashments.</span>
        </div>
      )}

      {/* Header & Summary */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 15 }}>Gratuity Eligibility & Leave Encashment Workbench</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
            Formula: Gratuity = <code>(Basic+DA) × 15/26 × Years</code> (min {overview.settings?.gratuity_min_years ?? 5} yrs) · Leave Encashment = <code>{overview.settings?.leave_encashment_formula || 'BASIC_DA_26'}</code>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} style={{ ...inputStyle, width: 95 }}>
            {[istNow.year - 1, istNow.year, istNow.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee..." style={{ ...inputStyle, width: 190 }} />
          <button type="button" onClick={loadData} disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* Unified Eligibility & Balance Roster */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 13 }}>Calculating tenure & leave balances...</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <MobileTableView id="Payroll/GratuityLeave-1" hideToggle={false}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                  <th style={{ padding: '8px 10px' }}>Employee / DOJ</th>
                  <th style={{ padding: '8px 10px' }}>Service & Gratuity Status</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Accrued Gratuity</th>
                  <th style={{ padding: '8px 10px', textAlign: 'center' }}>EL / CPL Balance</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Daily Encash Rate</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r) => (
                  <tr key={r.emp_email} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={{ padding: '9px 10px' }}>
                      <div style={{ fontWeight: 700 }}>{r.emp_name}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        DOJ: {formatISTDate(r.date_of_joining)} · {r.department}
                      </div>
                    </td>
                    <td style={{ padding: '9px 10px' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: r.gratuity?.isEligible ? '#dcfce7' : '#f1f5f9', color: r.gratuity?.isEligible ? '#15803d' : '#475569' }}>
                        {r.gratuity?.statusLabel || '—'}
                      </span>
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800, color: r.gratuity?.isEligible ? '#4f46e5' : '#94a3b8' }}>
                      {formatINR(r.gratuity?.computedAmount || 0)}
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                      <strong>{r.el_available}</strong> EL · <strong>{r.cpl_available}</strong> CPL
                      {r.el_encashed_ytd > 0 && <div style={{ fontSize: 10, color: '#0f766e' }}>Encashed YTD: {r.el_encashed_ytd}d</div>}
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'right' }}>{formatINR(r.daily_encash_rate)}/day</td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {canWrite && (
                        <button type="button" onClick={() => openEncash(r)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 5 }}>
                          <Palmtree size={11} /> Encash Leave
                        </button>
                      )}
                      {canManage && (
                        <button type="button" onClick={() => openGratuity(r)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                          <Award size={11} /> Settle Gratuity
                        </button>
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

      {/* Queued / Settled Ledgers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700 }}>Leave Encashment Queue ({overview.encashments?.length || 0})</h3>
          {(overview.encashments || []).length === 0 ? (
            <div style={{ fontSize: 12, color: '#64748b' }}>No leave encashments queued yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
              {overview.encashments.map((ec) => (
                <div key={ec.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px dashed var(--spc-view-border, #e2e8f0)', paddingBottom: 6, fontSize: 12 }}>
                  <div>
                    <strong>{ec.emp_name}</strong> · {ec.encash_days}d {ec.leave_type} ({getMonthLabel(ec.payout_year, ec.payout_month)})
                    <div style={{ fontSize: 10, color: '#64748b' }}>{ec.status} · {formatINR(ec.encash_amount)}</div>
                  </div>
                  {canWrite && ec.status === 'APPROVED' && (
                    <button type="button" onClick={() => handleCancelEncash(ec.id)} title="Cancel" style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }}><XCircle size={15} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700 }}>Gratuity Settlement Queue ({overview.gratuityClaims?.length || 0})</h3>
          {(overview.gratuityClaims || []).length === 0 ? (
            <div style={{ fontSize: 12, color: '#64748b' }}>No gratuity payouts queued yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
              {overview.gratuityClaims.map((gc) => (
                <div key={gc.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px dashed var(--spc-view-border, #e2e8f0)', paddingBottom: 6, fontSize: 12 }}>
                  <div>
                    <strong>{gc.emp_name}</strong> · {gc.completed_years} yrs ({getMonthLabel(gc.payout_year, gc.payout_month)})
                    <div style={{ fontSize: 10, color: '#64748b' }}>{gc.status} · {formatINR(gc.approved_payout)}</div>
                  </div>
                  {canManage && gc.status === 'APPROVED' && (
                    <button type="button" onClick={() => handleCancelGratuity(gc.id)} title="Cancel" style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }}><XCircle size={15} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Leave Encashment Modal */}
      {encashModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSubmitEncash} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 440, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Leave Encashment — {encashModal.row.emp_name}</h3>
              <button type="button" onClick={() => setEncashModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ fontSize: 11, color: '#64748b', marginBottom: 10 }}>
              Available: <strong>{encashModal.row.el_available} EL</strong> · <strong>{encashModal.row.cpl_available} CPL</strong> · Rate: {formatINR(encashModal.row.daily_encash_rate)}/day
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Leave Type</label>
                  <select value={encashModal.leave_type} onChange={(e) => setEncashModal((p) => ({ ...p, leave_type: e.target.value }))} style={inputStyle}>
                    <option value="EL">Earned Leave (EL)</option>
                    <option value="CPL">Comp-Off (CPL)</option>
                    <option value="OTHER">Other Paid Leave</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Days to Encash</label>
                  <input required type="number" step="0.5" min="0.5" value={encashModal.encash_days} onChange={(e) => setEncashModal((p) => ({ ...p, encash_days: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payroll Payout Month</label>
                  <select value={encashModal.payout_month} onChange={(e) => setEncashModal((p) => ({ ...p, payout_month: Number(e.target.value) }))} style={inputStyle}>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payroll Payout Year</label>
                  <input type="number" value={encashModal.payout_year} onChange={(e) => setEncashModal((p) => ({ ...p, payout_year: Number(e.target.value) }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 8, background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700 }}>
                Calculated Payout: {formatINR(encashPreviewAmt)}
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Custom Amount Override (₹, optional)</label>
                <input type="number" min="0" value={encashModal.amount_override} onChange={(e) => setEncashModal((p) => ({ ...p, amount_override: e.target.value }))} placeholder="Leave blank for auto" style={inputStyle} />
              </div>
              <input value={encashModal.remarks} onChange={(e) => setEncashModal((p) => ({ ...p, remarks: e.target.value }))} placeholder="Remarks (e.g. Annual EL encashment)" style={inputStyle} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setEncashModal(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Plus size={13} /> {saving ? 'Queuing...' : 'Queue for Payroll'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Gratuity Settlement Modal */}
      {gratuityModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSubmitGratuity} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 440, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Gratuity Settlement — {gratuityModal.row.emp_name}</h3>
              <button type="button" onClick={() => setGratuityModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ fontSize: 11, color: '#64748b', marginBottom: 10 }}>
              DOJ: <strong>{formatISTDate(gratuityModal.row.date_of_joining)}</strong> · {gratuityModal.row.gratuity?.statusLabel} · Basic+DA: {formatINR(gratuityModal.row.basic_plus_da)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Approved Gratuity Payout (₹) *</label>
                <input required type="number" min="1" value={gratuityModal.approved_payout} onChange={(e) => setGratuityModal((p) => ({ ...p, approved_payout: e.target.value }))} style={inputStyle} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payroll Payout Month</label>
                  <select value={gratuityModal.payout_month} onChange={(e) => setGratuityModal((p) => ({ ...p, payout_month: Number(e.target.value) }))} style={inputStyle}>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payroll Payout Year</label>
                  <input type="number" value={gratuityModal.payout_year} onChange={(e) => setGratuityModal((p) => ({ ...p, payout_year: Number(e.target.value) }))} style={inputStyle} />
                </div>
              </div>
              <input value={gratuityModal.remarks} onChange={(e) => setGratuityModal((p) => ({ ...p, remarks: e.target.value }))} placeholder="F&F / Settlement remarks" style={inputStyle} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setGratuityModal(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#4f46e5', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Award size={13} /> {saving ? 'Queuing...' : 'Queue Gratuity Payout'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
