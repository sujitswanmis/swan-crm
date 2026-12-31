'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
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
import { crmPrompt } from '@/components/common/GlobalAlertDialog';

const INPUT_CLS =
  'px-2.5 py-[7px] rounded-lg border border-solid border-line-strong text-xs bg-surface text-ink box-border outline-none focus:border-accent';

const dayBadgeClass = (code) => {
  const c = String(code || '').trim();
  if (c === 'P' || c === 'PR' || c === 'R' || c === 'WO-P' || c === 'H-P') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  }
  if (c === 'HD' || c.startsWith('SL')) {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
  }
  if (c === 'A' || c === 'LWP') {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300';
  }
  if (c === 'WO' || c === 'H') {
    return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300';
  }
  if (['CL', 'EL', 'CPL', 'L'].includes(c)) {
    return 'bg-teal-500/15 text-teal-700 dark:text-teal-300';
  }
  return 'bg-slate-500/12 text-slate-600 dark:text-slate-300';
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
    const remarks = approve ? 'Approved from Payroll Desk' : ((await crmPrompt('Reason for rejection:', 'Invalid punch claim')) || '');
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
      : ((await crmPrompt('Rejection remarks (required):', 'Leave not approved')) || '');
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
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* Top Control & Sub-Section Switcher */}
      <div className="bg-surface border border-solid border-line rounded-xl p-2.5 md:p-3.5 flex justify-between items-center flex-wrap gap-2.5 min-w-0">
        <div className="flex gap-1.5 md:gap-2 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center w-full md:w-auto">
          <button
            type="button"
            onClick={() => setViewSection('matrix')}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-[7px] rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
              viewSection === 'matrix'
                ? 'border-teal-600/60 dark:border-teal-400/60 bg-teal-500/12 text-teal-700 dark:text-teal-300'
                : 'border-line-strong bg-transparent text-ink hover:bg-surface-subtle'
            }`}
          >
            <CalendarCheck size={13} className="shrink-0" />
            Monthly Matrix ({filteredRows.length})
          </button>
          <button
            type="button"
            onClick={() => setViewSection('regularizations')}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-[7px] rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
              viewSection === 'regularizations'
                ? 'border-amber-600/60 dark:border-amber-400/60 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                : 'border-line-strong bg-transparent text-ink hover:bg-surface-subtle'
            }`}
          >
            <Clock size={13} className="shrink-0" />
            Missing Punch Approvals ({regRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setViewSection('leaves')}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-[7px] rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
              viewSection === 'leaves'
                ? 'border-blue-600/60 dark:border-blue-400/60 bg-blue-500/12 text-blue-700 dark:text-blue-300'
                : 'border-line-strong bg-transparent text-ink hover:bg-surface-subtle'
            }`}
          >
            Pending Leaves ({leaveRequests.length})
          </button>
        </div>

        <div className="flex gap-2 flex-wrap items-center w-full md:w-auto">
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className={`${INPUT_CLS} w-full sm:w-auto min-w-0`}>
            {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={`${INPUT_CLS} w-full sm:w-auto min-w-0`}>
            {[istNow.year - 1, istNow.year, istNow.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="inline-flex items-center gap-1 px-[11px] py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw size={13} /> {loading ? 'Loading...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={onGoRunPayroll}
            className="inline-flex items-center justify-center gap-[5px] w-full sm:w-auto px-[13px] py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            <PlayCircle size={13} /> Proceed to Salary Run ➔
          </button>
        </div>
      </div>

      {/* SECTION 1: Monthly Matrix with Direct Correction */}
      {viewSection === 'matrix' && (
        <div className="bg-surface border border-solid border-line rounded-xl p-2.5 md:p-3.5 min-w-0">
          <div className="hidden md:block text-xs text-muted mb-2">
            <strong>Tip:</strong> Click any day cell (<code>P / HD / A</code>) to directly correct attendance right here without leaving Payroll.
          </div>
          <UniversalFilterBar
            variant="embedded"
            className="mb-2.5"
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search employee, code, dept..."
            searchAriaLabel="Search payroll attendance"
            filterSheetTitle="Attendance Status Filter"
            activeFilterCount={attendanceFilterMode !== 'ALL' ? 1 : 0}
            onReset={() => { setSearch(''); setAttendanceFilterMode('ALL'); }}
            filters={
              <select
                aria-label="Attendance status filter"
                value={attendanceFilterMode}
                onChange={(e) => setAttendanceFilterMode(e.target.value)}
                title="Filter by Attendance Status: All, Attendance Marked, or Attendance Not Marked"
                className={`${UFB_SELECT_CLASS} font-bold`}
              >
                <option value="ALL">📊 Attendance: All Status ({matrixPunchCounts.total})</option>
                <option value="ACTIVE_PUNCH_ONLY">🟢 Attendance Marked ({matrixPunchCounts.active})</option>
                <option value="NO_PUNCH_ONLY">⚪ Attendance Not Marked ({matrixPunchCounts.inactive})</option>
              </select>
            }
          />

          <div className="overflow-x-auto min-w-0">
            <MobileTableView id="Payroll/Attendance-1" hideToggle={false}>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-0 border-b-2 border-solid border-line text-muted">
                  <th className="px-2 py-1.5 text-left sticky left-0 bg-surface z-[2] min-w-[160px]">Employee</th>
                  <th className="px-1.5 py-1.5 text-center min-w-[68px]">Payable</th>
                  {(matrix?.monthDates || []).map((md) => (
                    <th
                      key={md.dateStr}
                      className={`px-[3px] py-1 text-center min-w-[28px] tabular-nums ${md.isSunday ? 'text-rose-600 dark:text-rose-400' : ''}`}
                    >
                      <div>{md.dayNumber}</div>
                      <div className="text-[9px] font-medium">{md.dayNameShort}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.email} className="border-0 border-b border-solid border-line hover:bg-surface-subtle/60">
                    <td className="px-2 py-1.5 sticky left-0 bg-surface z-[1]">
                      <div className="font-bold text-ink">{row.emp_name}</div>
                      <div className="text-[10px] text-muted tabular-nums">{row.emp_id || row.department}</div>
                    </td>
                    <td className="px-1.5 py-1.5 text-center font-extrabold text-teal-700 dark:text-teal-300 tabular-nums">
                      {row.summary?.totalPayableDays ?? 0}
                      <div className="text-[9px] text-muted font-medium">
                        P:{row.summary?.totalPresent || 0} A:{row.summary?.totalAbsent || 0}
                      </div>
                    </td>
                    {(row.days || []).map((d) => (
                      <td key={d.dateStr} className="p-0.5 text-center">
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
                          className={`w-[26px] h-[22px] rounded border-0 text-[10px] font-extrabold leading-none inline-flex items-center justify-center ${dayBadgeClass(d.code)} ${canWrite ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                        >
                          {d.code || '—'}
                        </button>
                      </td>
                    ))}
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
        <div className="bg-surface border border-solid border-line rounded-xl p-4 min-w-0">
          <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
            <h3 className="m-0 text-[15px] font-bold text-ink">Pending Missing Punch / Regularization Requests ({regRequests.length})</h3>
            {canWrite && regRequests.length > 0 && (
              <button
                type="button"
                onClick={handleBulkApproveReg}
                className="px-3 py-[7px] rounded-lg border-0 bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Bulk Approve ({selectedRegIds.length > 0 ? selectedRegIds.length : regRequests.length})
              </button>
            )}
          </div>
          {regRequests.length === 0 ? (
            <div className="p-6 text-center text-muted text-[13px]">No pending missing punch requests. Ready for payroll!</div>
          ) : (
            <div className="flex flex-col gap-2">
              {regRequests.map((r) => (
                <div key={r.id} className="flex justify-between items-center flex-wrap gap-2.5 px-3 py-2.5 rounded-[9px] border border-solid border-line bg-surface-subtle/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedRegIds.includes(r.id)}
                      onChange={(e) => setSelectedRegIds((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)))}
                      className="border-0 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-[13px] text-ink tabular-nums">{r.emp_name || r.email} · {formatISTDate(r.attendance_date)}</div>
                      <div className="text-[11px] text-muted tabular-nums">
                        {r.request_type} · Claimed: {r.requested_in_time || '—'} to {r.requested_out_time || '—'} · Reason: {r.reason || r.remarks || '—'}
                      </div>
                    </div>
                  </div>
                  {canWrite && (
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRegAction(r, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-[5px] rounded-[7px] border-0 bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <CheckCircle2 size={12} /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRegAction(r, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-[5px] rounded-[7px] border border-solid border-rose-600/60 dark:border-rose-400/60 bg-transparent hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold cursor-pointer transition-colors"
                      >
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
        <div className="bg-surface border border-solid border-line rounded-xl p-4 min-w-0">
          <h3 className="m-0 mb-3 text-[15px] font-bold text-ink">Pending Leave Requests ({leaveRequests.length})</h3>
          {leaveRequests.length === 0 ? (
            <div className="p-6 text-center text-muted text-[13px]">No pending leave requests.</div>
          ) : (
            <div className="flex flex-col gap-2">
              {leaveRequests.map((lv) => (
                <div key={lv.id} className="flex justify-between items-center flex-wrap gap-2.5 px-3 py-2.5 rounded-[9px] border border-solid border-line bg-surface-subtle/40">
                  <div className="min-w-0">
                    <div className="font-bold text-[13px] text-ink tabular-nums">{lv.emp_name || lv.email} · {lv.leave_type} ({lv.total_days} day)</div>
                    <div className="text-[11px] text-muted tabular-nums">
                      {formatISTDate(lv.from_date)} to {formatISTDate(lv.to_date)} · {lv.reason || '—'}
                    </div>
                  </div>
                  {canWrite && (
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLeaveAction(lv, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-[5px] rounded-[7px] border-0 bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <CheckCircle2 size={12} /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLeaveAction(lv, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-[5px] rounded-[7px] border border-solid border-rose-600/60 dark:border-rose-400/60 bg-transparent hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold cursor-pointer transition-colors"
                      >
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
        <div className="fixed inset-0 bg-slate-950/55 z-[1000] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDirectCorrection}
            className="bg-surface text-ink border border-solid border-line rounded-[14px] w-full max-w-[440px] max-h-[90vh] overflow-y-auto p-5 box-border shadow-2xl"
          >
            <div className="flex justify-between items-center mb-3 gap-2">
              <h3 className="m-0 text-[15px] font-extrabold text-ink inline-flex items-center gap-1.5">
                <Edit3 size={14} className="shrink-0" />
                Correct Attendance — {correctModal.emp_name}
              </h3>
              <button
                type="button"
                onClick={() => setCorrectModal(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center justify-center rounded-md"
              >
                <X size={18} />
              </button>
            </div>
            <div className="text-xs text-muted mb-2.5 tabular-nums">Date (IST): <strong className="text-ink">{formatISTDate(correctModal.dateStr)}</strong></div>
            <div className="flex flex-col gap-2.5">
              <div>
                <label className="text-[11px] font-bold block mb-[3px] text-ink">Attendance Status</label>
                <select
                  value={correctModal.status}
                  onChange={(e) => setCorrectModal((p) => ({ ...p, status: e.target.value }))}
                  className={`${INPUT_CLS} w-full`}
                >
                  <option value="PRESENT">PRESENT (Full Day)</option>
                  <option value="HALF_DAY">HALF_DAY (0.5 Day)</option>
                  <option value="ABSENT">ABSENT (LOP)</option>
                  <option value="WEEK_OFF">WEEK_OFF (Paid Off)</option>
                  <option value="LWP">LWP (Leave Without Pay)</option>
                  <option value="CPL">CPL (Comp-Off)</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold block mb-[3px] text-ink">In Time (IST)</label>
                  <input
                    type="time"
                    value={correctModal.inTime}
                    onChange={(e) => setCorrectModal((p) => ({ ...p, inTime: e.target.value }))}
                    className={`${INPUT_CLS} w-full tabular-nums`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-[3px] text-ink">Out Time (IST)</label>
                  <input
                    type="time"
                    value={correctModal.outTime}
                    onChange={(e) => setCorrectModal((p) => ({ ...p, outTime: e.target.value }))}
                    className={`${INPUT_CLS} w-full tabular-nums`}
                  />
                </div>
              </div>
              <input
                value={correctModal.remarks}
                onChange={(e) => setCorrectModal((p) => ({ ...p, remarks: e.target.value }))}
                placeholder="HR correction remarks..."
                className={`${INPUT_CLS} w-full`}
              />
              <div className="flex justify-end gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => setCorrectModal(null)}
                  className="px-3 py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCorrect}
                  className="inline-flex items-center gap-[5px] px-3.5 py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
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
