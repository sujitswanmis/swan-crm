'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import {
  CalendarCheck,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Edit3,
  PlayCircle,
  X,
  Save,
} from 'lucide-react';
import {
  approveLeaveRequest,
  approveRegularizationRequest,
  bulkApproveRegularizationRequests,
  directCorrectAttendanceRecord,
  getHodPendingLeaveRequests,
  getHodPendingRequests,
  getTeamMonthlyMatrix,
  rejectLeaveRequest,
  rejectRegularizationRequest,
} from '@/app/actions/attendance';
import { MONTH_NAMES, formatISTDate, getISTYearMonth } from '@/lib/payrollCalculations';

const inputStyle = {
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 12,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

const dayBadgeColor = (code) => {
  const c = String(code || '').trim();
  if (c === 'P' || c === 'PR' || c === 'R' || c === 'WO-P' || c === 'H-P') return { bg: '#dcfce7', color: '#15803d' };
  if (c === 'HD' || c.startsWith('SL')) return { bg: '#fef3c7', color: '#b45309' };
  if (c === 'A' || c === 'LWP') return { bg: '#fee2e2', color: '#b91c1c' };
  if (c === 'WO' || c === 'H') return { bg: '#e0e7ff', color: '#3730a3' };
  if (['CL', 'EL', 'CPL', 'L'].includes(c)) return { bg: '#ccfbf1', color: '#0f766e' };
  return { bg: '#f1f5f9', color: '#64748b' };
};

function hasEmployeeAttendancePunch(row) {
  if (!row) return false;
  if (
    (row.summary?.totalMinutesWorked || 0) > 0 ||
    (row.summary?.totalPresent || 0) > 0 ||
    (row.summary?.totalHalfDays || 0) > 0 ||
    (row.summary?.totalShortLeaves || 0) > 0
  ) {
    return true;
  }
  return (row.days || []).some((d) => {
    const code = typeof d?.code === 'string' ? d.code : '';
    return (
      code === 'P' ||
      code === 'HD' ||
      code === 'PR' ||
      code === 'R' ||
      code.startsWith('SL') ||
      code === 'WO-P' ||
      code === 'H-P' ||
      Boolean(d?.record && (d.record.in_time || d.record.out_time || (d.record.total_working_minutes || 0) > 0))
    );
  });
}

export default function PayrollAttendanceTab({
  tenantId,
  actor = {},
  userRole = '',
  branchFilter = 'All',
  canWrite = false,
  onGoRunPayroll,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [year, setYear] = useState(istNow.year);
  const [month, setMonth] = useState(istNow.month);
  const [viewSection, setViewSection] = useState('matrix'); // 'matrix' | 'regularizations' | 'leaves'
  const [loading, setLoading] = useState(false);

  const [matrix, setMatrix] = useState(null);
  const [regRequests, setRegRequests] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [selectedRegIds, setSelectedRegIds] = useState([]);
  const [search, setSearch] = useState('');
  const [attendanceFilterMode, setAttendanceFilterMode] = useState('ALL');

  const [correctModal, setCorrectModal] = useState(null);
  const [savingCorrect, setSavingCorrect] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const companyArg = branchFilter && branchFilter !== 'All' ? branchFilter : '';
      const [matRes, regRes, lvRes] = await Promise.all([
        getTeamMonthlyMatrix({
          year,
          month,
          tenantId,
          company: companyArg,
          periodType: 'FULL_MONTH',
          adjustLeaves: true,
        }).catch(() => null),
        getHodPendingRequests({
          hodEmail: actor?.email || '',
          userRole: userRole || 'admin',
          statusFilter: 'PENDING',
          tenantId,
          company: companyArg,
        }).catch(() => ({ requests: [] })),
        getHodPendingLeaveRequests({
          tenantId,
          userCompany: companyArg,
        }).catch(() => ({ data: [] })),
      ]);

      if (matRes?.success) setMatrix(matRes);
      const pendingRegs = (regRes?.requests || regRes?.data || []).filter(
        (r) => String(r.status || '').toUpperCase() === 'PENDING'
      );
      setRegRequests(pendingRegs);
      const pendingLeaves = (lvRes?.data || []).filter(
        (l) => String(l.status || '').toUpperCase() === 'PENDING'
      );
      setLeaveRequests(pendingLeaves);
    } finally {
      setLoading(false);
    }
  }, [year, month, tenantId, actor?.email, userRole, branchFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRegAction = async (reqItem, approve = true) => {
    const fn = approve ? approveRegularizationRequest : rejectRegularizationRequest;
    const remarks = approve ? 'Approved from Payroll Desk' : (window.prompt('Reason for rejection:', 'Invalid punch claim') || '');
    if (!approve && !remarks) return;

    const res = await fn({
      requestId: reqItem.id,
      actionByName: actor?.name || 'HR Admin',
      actionByEmail: actor?.email || '',
      actionRemarks: remarks,
      tenantId,
    });
    if (res?.success) {
      onToast(`${approve ? 'Approved' : 'Rejected'} regularization for ${reqItem.emp_name || reqItem.email}.`, 'success');
      await loadAll();
    } else {
      onToast(res?.error || 'Action failed.', 'error');
    }
  };

  const handleBulkApproveReg = async () => {
    const ids = selectedRegIds.length > 0 ? selectedRegIds : regRequests.map((r) => r.id);
    if (ids.length === 0) return;
    const res = await bulkApproveRegularizationRequests({
      requestIds: ids,
      actionByName: actor?.name || 'HR Admin',
      actionByEmail: actor?.email || '',
      actionRemarks: 'Bulk approved from Payroll Pre-Check',
      tenantId,
    });
    if (res?.success) {
      onToast(res.message || `Approved ${res.approvedCount} regularizations.`, 'success');
      setSelectedRegIds([]);
      await loadAll();
    } else {
      onToast(res?.error || 'Bulk approve failed.', 'error');
    }
  };

  const handleLeaveAction = async (lv, approve = true) => {
    const remarks = approve
      ? 'Approved from Payroll Desk'
      : (window.prompt('Rejection remarks (required):', 'Leave not approved') || '');
    if (!approve && !remarks.trim()) return;

    const fn = approve ? approveLeaveRequest : rejectLeaveRequest;
    const res = await fn({
      requestId: lv.id,
      tenantId,
      userCompany: branchFilter !== 'All' ? branchFilter : '',
      remarks,
    });
    if (res?.success) {
      onToast(`${approve ? 'Approved' : 'Rejected'} ${lv.leave_type} leave for ${lv.emp_name || lv.email}.`, 'success');
      await loadAll();
    } else {
      onToast(res?.error || 'Leave action failed.', 'error');
    }
  };

  const handleSaveDirectCorrection = async (e) => {
    e.preventDefault();
    if (!correctModal) return;
    setSavingCorrect(true);
    try {
      const res = await directCorrectAttendanceRecord({
        tenantId,
        userCompany: branchFilter !== 'All' ? branchFilter : '',
        email: correctModal.email,
        empName: correctModal.emp_name,
        empCode: correctModal.emp_id,
        department: correctModal.department,
        attendanceDate: correctModal.dateStr,
        inTime: correctModal.inTime,
        outTime: correctModal.outTime,
        status: correctModal.status,
        isRegularized: true,
        remarks: correctModal.remarks || 'Corrected from Payroll Attendance Desk',
        correctedByName: actor?.name || 'HR Admin',
        correctedByEmail: actor?.email || '',
      });
      if (res?.success) {
        onToast(`Updated ${correctModal.emp_name} (${correctModal.dateStr}) ➔ ${correctModal.status}.`, 'success');
        setCorrectModal(null);
        await loadAll();
      } else {
        onToast(res?.error || 'Correction failed.', 'error');
      }
    } finally {
      setSavingCorrect(false);
    }
  };

  const matrixPunchCounts = useMemo(() => {
    const rows = matrix?.rows || [];
    let active = 0;
    for (const r of rows) {
      if (hasEmployeeAttendancePunch(r)) active += 1;
    }
    return {
      total: rows.length,
      active,
      inactive: Math.max(0, rows.length - active),
    };
  }, [matrix]);

  const filteredRows = useMemo(() => {
    const rows = matrix?.rows || [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q) {
        const matchesSearch =
          String(r.emp_name || '').toLowerCase().includes(q) ||
          String(r.email || '').toLowerCase().includes(q) ||
          String(r.emp_id || '').toLowerCase().includes(q) ||
          String(r.department || '').toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }
      if (attendanceFilterMode !== 'ALL') {
        const punched = hasEmployeeAttendancePunch(r);
        if (attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' && !punched) return false;
        if (attendanceFilterMode === 'NO_PUNCH_ONLY' && punched) return false;
      }
      return true;
    });
  }, [matrix, search, attendanceFilterMode]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Control & Sub-Section Switcher */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setViewSection('matrix')}
            style={{ padding: '7px 12px', borderRadius: 8, border: viewSection === 'matrix' ? '1px solid #0f766e' : '1px solid #cbd5e1', background: viewSection === 'matrix' ? '#f0fdfa' : 'transparent', color: viewSection === 'matrix' ? '#0f766e' : 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <CalendarCheck size={13} style={{ marginRight: 5, verticalAlign: 'middle' }} />
            Monthly Matrix ({filteredRows.length})
          </button>
          <button
            type="button"
            onClick={() => setViewSection('regularizations')}
            style={{ padding: '7px 12px', borderRadius: 8, border: viewSection === 'regularizations' ? '1px solid #d97706' : '1px solid #cbd5e1', background: viewSection === 'regularizations' ? '#fffbeb' : 'transparent', color: viewSection === 'regularizations' ? '#b45309' : 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <Clock size={13} style={{ marginRight: 5, verticalAlign: 'middle' }} />
            Missing Punch Approvals ({regRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setViewSection('leaves')}
            style={{ padding: '7px 12px', borderRadius: 8, border: viewSection === 'leaves' ? '1px solid #2563eb' : '1px solid #cbd5e1', background: viewSection === 'leaves' ? '#eff6ff' : 'transparent', color: viewSection === 'leaves' ? '#1d4ed8' : 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            Pending Leaves ({leaveRequests.length})
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} style={inputStyle}>
            {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} style={inputStyle}>
            {[istNow.year - 1, istNow.year, istNow.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="button" onClick={loadAll} disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '7px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            <RefreshCw size={13} /> {loading ? 'Loading...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={onGoRunPayroll}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 13px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <PlayCircle size={13} /> Proceed to Salary Run ➔
          </button>
        </div>
      </div>

      {/* SECTION 1: Monthly Matrix with Direct Correction */}
      {viewSection === 'matrix' && (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>
              <strong>Tip:</strong> Click any day cell (<code>P / HD / A</code>) to directly correct attendance right here without leaving Payroll.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <select
                aria-label="Attendance status filter"
                value={attendanceFilterMode}
                onChange={(e) => setAttendanceFilterMode(e.target.value)}
                title="Filter by Attendance Status: All, Attendance Marked, or Attendance Not Marked"
                style={{ ...inputStyle, fontWeight: 700, minWidth: 220 }}
              >
                <option value="ALL">📊 Attendance: All Status ({matrixPunchCounts.total})</option>
                <option value="ACTIVE_PUNCH_ONLY">🟢 Attendance Marked ({matrixPunchCounts.active})</option>
                <option value="NO_PUNCH_ONLY">⚪ Attendance Not Marked ({matrixPunchCounts.inactive})</option>
              </select>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee, code, dept..." style={{ ...inputStyle, width: 210 }} />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <MobileTableView id="Payroll/Attendance-1" hideToggle={false}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', color: 'var(--spc-view-muted, #64748b)' }}>
                  <th style={{ padding: '6px 8px', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--spc-view-surface, #fff)', zIndex: 2, minWidth: 160 }}>Employee</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', minWidth: 68 }}>Payable</th>
                  {(matrix?.monthDates || []).map((md) => (
                    <th key={md.dateStr} style={{ padding: '4px 3px', textAlign: 'center', minWidth: 28, color: md.isSunday ? '#dc2626' : undefined }}>
                      <div>{md.dayNumber}</div>
                      <div style={{ fontSize: 9, fontWeight: 500 }}>{md.dayNameShort}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.email} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={{ padding: '6px 8px', position: 'sticky', left: 0, background: 'var(--spc-view-surface, #fff)', zIndex: 1 }}>
                      <div style={{ fontWeight: 700 }}>{row.emp_name}</div>
                      <div style={{ fontSize: 10, color: '#64748b' }}>{row.emp_id || row.department}</div>
                    </td>
                    <td style={{ padding: '6px 6px', textAlign: 'center', fontWeight: 800, color: '#0f766e' }}>
                      {row.summary?.totalPayableDays ?? 0}
                      <div style={{ fontSize: 9, color: '#64748b', fontWeight: 500 }}>
                        P:{row.summary?.totalPresent || 0} A:{row.summary?.totalAbsent || 0}
                      </div>
                    </td>
                    {(row.days || []).map((d) => {
                      const c = dayBadgeColor(d.code);
                      return (
                        <td key={d.dateStr} style={{ padding: 2, textAlign: 'center' }}>
                          <button
                            type="button"
                            disabled={!canWrite}
                            title={`${row.emp_name} · ${d.dateStr}: ${d.label || d.status} (Click to correct)`}
                            onClick={() => canWrite && setCorrectModal({
                              email: row.email,
                              emp_name: row.emp_name,
                              emp_id: row.emp_id,
                              department: row.department,
                              dateStr: d.dateStr,
                              status: d.status === 'ABSENT' || d.code === 'A' ? 'PRESENT' : (d.status || 'PRESENT'),
                              inTime: '09:30',
                              outTime: '18:30',
                              remarks: '',
                            })}
                            style={{
                              width: 26,
                              height: 22,
                              borderRadius: 4,
                              border: 'none',
                              background: c.bg,
                              color: c.color,
                              fontSize: 10,
                              fontWeight: 800,
                              cursor: canWrite ? 'pointer' : 'default',
                            }}
                          >
                            {d.code || '—'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            </MobileTableView>
          </div>
        </div>
      )}

      {/* SECTION 2: Missing Punch / Regularization Approvals */}
      {viewSection === 'regularizations' && (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Pending Missing Punch / Regularization Requests ({regRequests.length})</h3>
            {canWrite && regRequests.length > 0 && (
              <button type="button" onClick={handleBulkApproveReg} style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: '#15803d', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Bulk Approve ({selectedRegIds.length > 0 ? selectedRegIds.length : regRequests.length})
              </button>
            )}
          </div>
          {regRequests.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 13 }}>No pending missing punch requests. Ready for payroll!</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {regRequests.map((r) => (
                <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 12px', borderRadius: 9, border: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <input
                      type="checkbox"
                      checked={selectedRegIds.includes(r.id)}
                      onChange={(e) => setSelectedRegIds((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)))}
                    />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{r.emp_name || r.email} · {formatISTDate(r.attendance_date)}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {r.request_type} · Claimed: {r.requested_in_time || '—'} to {r.requested_out_time || '—'} · Reason: {r.reason || r.remarks || '—'}
                      </div>
                    </div>
                  </div>
                  {canWrite && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" onClick={() => handleRegAction(r, true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: 'none', background: '#15803d', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <CheckCircle2 size={12} /> Approve
                      </button>
                      <button type="button" onClick={() => handleRegAction(r, false)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #dc2626', background: 'transparent', color: '#dc2626', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <XCircle size={12} /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: Pending Leave Approvals */}
      {viewSection === 'leaves' && (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>Pending Leave Requests ({leaveRequests.length})</h3>
          {leaveRequests.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 13 }}>No pending leave requests.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {leaveRequests.map((lv) => (
                <div key={lv.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 12px', borderRadius: 9, border: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{lv.emp_name || lv.email} · {lv.leave_type} ({lv.total_days} day)</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      {formatISTDate(lv.from_date)} to {formatISTDate(lv.to_date)} · {lv.reason || '—'}
                    </div>
                  </div>
                  {canWrite && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" onClick={() => handleLeaveAction(lv, true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: 'none', background: '#15803d', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <CheckCircle2 size={12} /> Approve
                      </button>
                      <button type="button" onClick={() => handleLeaveAction(lv, false)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #dc2626', background: 'transparent', color: '#dc2626', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <XCircle size={12} /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Direct Attendance Correction Modal */}
      {correctModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSaveDirectCorrection} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 440, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                <Edit3 size={14} style={{ marginRight: 5, verticalAlign: 'middle' }} />
                Correct Attendance — {correctModal.emp_name}
              </h3>
              <button type="button" onClick={() => setCorrectModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>Date (IST): <strong>{formatISTDate(correctModal.dateStr)}</strong></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 3 }}>Attendance Status</label>
                <select value={correctModal.status} onChange={(e) => setCorrectModal((p) => ({ ...p, status: e.target.value }))} style={{ ...inputStyle, width: '100%' }}>
                  <option value="PRESENT">PRESENT (Full Day)</option>
                  <option value="HALF_DAY">HALF_DAY (0.5 Day)</option>
                  <option value="ABSENT">ABSENT (LOP)</option>
                  <option value="WEEK_OFF">WEEK_OFF (Paid Off)</option>
                  <option value="LWP">LWP (Leave Without Pay)</option>
                  <option value="CPL">CPL (Comp-Off)</option>
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 3 }}>In Time (IST)</label>
                  <input type="time" value={correctModal.inTime} onChange={(e) => setCorrectModal((p) => ({ ...p, inTime: e.target.value }))} style={{ ...inputStyle, width: '100%' }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 3 }}>Out Time (IST)</label>
                  <input type="time" value={correctModal.outTime} onChange={(e) => setCorrectModal((p) => ({ ...p, outTime: e.target.value }))} style={{ ...inputStyle, width: '100%' }} />
                </div>
              </div>
              <input value={correctModal.remarks} onChange={(e) => setCorrectModal((p) => ({ ...p, remarks: e.target.value }))} placeholder="HR correction remarks..." style={{ ...inputStyle, width: '100%' }} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" onClick={() => setCorrectModal(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={savingCorrect} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Save size={13} /> {savingCorrect ? 'Saving...' : 'Save Attendance'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
