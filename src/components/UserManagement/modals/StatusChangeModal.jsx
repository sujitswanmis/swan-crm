'use client';

import React, { useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, AlertTriangle, UserX, UserMinus, PauseCircle, 
  CheckCircle2, Clock, Calendar, FileText, Loader2 
} from 'lucide-react';

const STATUS_QUICK_REMARKS = {
  Resigned: [
    'Better Opportunity',
    'Personal / Family Reasons',
    'Higher Studies',
    'Relocation',
    'Health Issues',
    'Career Transition'
  ],
  Terminated: [
    'Performance Issues',
    'Disciplinary Action',
    'Policy Violation',
    'Attendance Shortage',
    'Contract Ended',
    'Failed Background Check'
  ],
  Hold: [
    'Absconding / No Show',
    'Under Investigation',
    'Document / KYC Pending',
    'Extended Leave',
    'Medical Hold'
  ],
  InActive: [
    'Long Absenteeism',
    'Temporary Suspension',
    'Not Reachable',
    'Seasonal Break'
  ],
  Active: [
    'Rejoined / Returned',
    'Hold Cleared',
    'Onboarding Completed',
    'Reinstated'
  ]
};

function getTodayIST() {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', { 
      timeZone: 'Asia/Kolkata', 
      year: 'numeric', 
      month: '2-digit', 
      day: '2-digit' 
    });
    return formatter.format(now);
  } catch (e) {
    return new Date().toISOString().split('T')[0];
  }
}

export default function StatusChangeModal({
  isOpen,
  onClose,
  onConfirm,
  user,
  targetStatus = 'InActive',
  loading = false,
  pendingAssets = null,
}) {
  const titleId = useId();
  const [effectiveDate, setEffectiveDate] = useState(getTodayIST());
  const [remarks, setRemarks] = useState('');
  const [validationError, setValidationError] = useState('');

  const currentStatus = user?.emp_status || user?.module_access?.emp_status || 'Active';
  const isCriticalStatus = ['inactive', 'hold', 'resigned', 'terminated', 'trash'].includes(
    String(targetStatus || '').toLowerCase()
  );

  useEffect(() => {
    if (isOpen) {
      setEffectiveDate(getTodayIST());
      setRemarks('');
      setValidationError('');
    }
  }, [isOpen, targetStatus]);

  if (!isOpen || typeof document === 'undefined') return null;

  const getStatusTheme = () => {
    switch (String(targetStatus).toLowerCase()) {
      case 'terminated':
        return {
          icon: UserX,
          iconBoxClass: 'border-red-500/25 bg-red-500/10 text-red-600',
          badgeClass: 'border-red-500/25 bg-red-500/10 text-red-600',
          btnClass: 'bg-red-600 hover:bg-red-700 text-white'
        };
      case 'resigned':
        return {
          icon: UserMinus,
          iconBoxClass: 'border-purple-500/25 bg-purple-500/10 text-purple-600',
          badgeClass: 'border-purple-500/25 bg-purple-500/10 text-purple-600',
          btnClass: 'bg-purple-600 hover:bg-purple-700 text-white'
        };
      case 'hold':
        return {
          icon: Clock,
          iconBoxClass: 'border-orange-500/25 bg-orange-500/10 text-orange-600',
          badgeClass: 'border-orange-500/25 bg-orange-500/10 text-orange-600',
          btnClass: 'bg-orange-600 hover:bg-orange-700 text-white'
        };
      case 'inactive':
        return {
          icon: PauseCircle,
          iconBoxClass: 'border-amber-500/25 bg-amber-500/10 text-amber-600',
          badgeClass: 'border-amber-500/25 bg-amber-500/10 text-amber-600',
          btnClass: 'bg-amber-600 hover:bg-amber-700 text-white'
        };
      case 'active':
        return {
          icon: CheckCircle2,
          iconBoxClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600',
          badgeClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600',
          btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white'
        };
      default:
        return {
          icon: AlertTriangle,
          iconBoxClass: 'border-blue-500/25 bg-blue-500/10 text-blue-600',
          badgeClass: 'border-blue-500/25 bg-blue-500/10 text-blue-600',
          btnClass: 'bg-blue-600 hover:bg-blue-700 text-white'
        };
    }
  };

  const theme = getStatusTheme();
  const Icon = theme.icon;
  const quickPills = STATUS_QUICK_REMARKS[targetStatus] || [];

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isCriticalStatus && !remarks.trim()) {
      setValidationError(`Please enter a remark or reason for changing status to "${targetStatus}".`);
      return;
    }
    setValidationError('');
    onConfirm({
      status: targetStatus,
      effectiveDate: effectiveDate || getTodayIST(),
      remarks: remarks.trim()
    });
  };

  return createPortal(
    <div className="crm-saas-modal-backdrop z-[1075]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={loading}
        className="crm-saas-modal flex max-h-[calc(100dvh-2rem)] w-full max-w-[480px] flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-0 border-b border-solid border-line bg-raised px-6 py-5">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] border border-solid ${theme.iconBoxClass}`}
            >
              <Icon size={20} />
            </div>
            <div>
              <h3 id={titleId} className="m-0 text-base font-bold text-ink">
                Change Employee Status: {targetStatus}
              </h3>
              <p className="m-0 mt-0.5 text-[0.78rem] text-muted tabular-nums">
                {user?.emp_name || user?.email || 'Selected Employee'} ({user?.emp_id || 'ID: —'})
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="cursor-pointer rounded-md border-0 bg-transparent p-1 text-muted transition-colors hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5">
          {/* Status Transition Badge */}
          <div className="mb-4 flex items-center justify-between rounded-lg border border-solid border-line bg-raised px-3.5 py-2.5 text-[0.8rem]">
            <span className="font-medium text-muted">Transition</span>
            <div className="flex items-center gap-2 font-semibold">
              <span className="rounded border border-solid border-line bg-surface px-2 py-0.5 text-muted">
                {currentStatus}
              </span>
              <span className="text-muted">→</span>
              <span className={`rounded border border-solid px-2 py-0.5 ${theme.badgeClass}`}>
                {targetStatus}
              </span>
            </div>
          </div>

          {/* Transition + Pending Exit Clearance Assets Warning */}
          {isCriticalStatus && pendingAssets?.count > 0 && (
            <div className="mb-4 rounded-[10px] border border-solid border-red-500/40 bg-red-500/10 px-3.5 py-3 text-[0.78rem] leading-snug text-red-600">
              <div className="mb-1 flex items-center gap-1.5 font-extrabold tabular-nums">
                <AlertTriangle size={15} className="shrink-0 text-red-600" />
                Exit Clearance Alert: {pendingAssets.count} Company Asset(s) Held!
              </div>
              <div className="text-[0.74rem] text-ink/85 tabular-nums">
                Items: <strong>{(pendingAssets.assets || []).map((a) => `${a.asset_tag} (${a.asset_name})`).slice(0, 5).join(', ')}</strong>
                {(pendingAssets.assets || []).length > 5 ? ` +${pendingAssets.assets.length - 5} more` : ''}
                {Number(pendingAssets.totalValue || 0) > 0 ? ` · Total Value: ₹${Number(pendingAssets.totalValue).toLocaleString('en-IN')}` : ''}
              </div>
              <div className="mt-1 text-[0.72rem] font-semibold text-red-600">
                Status update karne ke baad Bell Notification &amp; Compliance &amp; Assets → Issue &amp; Custody me recovery alert show hoga.
              </div>
            </div>
          )}

          {/* Effective Date */}
          <div className="mb-4">
            <label className="mb-1.5 flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink">
              <Calendar size={14} className="text-muted" />
              <span>Effective Date (IST) *</span>
            </label>
            <input
              type="date"
              required
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="crm-saas-input w-full border border-solid border-line px-3 py-2 text-[0.85rem] tabular-nums"
            />
            <div className="mt-1 text-[0.7rem] text-muted">
              Specifies the exact day when this status change and payroll/attendance rules take effect.
            </div>
          </div>

          {/* Quick Remarks Pills */}
          {quickPills.length > 0 && (
            <div className="mb-2.5">
              <label className="mb-1.5 block text-[0.74rem] font-semibold text-muted">
                Quick Suggestions (Click to fill)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {quickPills.map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    onClick={() => setRemarks(pill)}
                    className={`cursor-pointer rounded-md border border-solid px-2 py-1 text-[0.72rem] transition-colors ${
                      remarks === pill
                        ? `${theme.badgeClass} font-semibold`
                        : 'border-line bg-raised font-medium text-muted hover:text-ink'
                    }`}
                  >
                    {pill}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Remarks Textarea */}
          <div className="mb-5">
            <label className="mb-1.5 flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink">
              <FileText size={14} className="text-muted" />
              <span>Remarks & Notes {isCriticalStatus ? '*' : '(Optional)'}</span>
            </label>
            <textarea
              rows={3}
              required={isCriticalStatus}
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                if (validationError) setValidationError('');
              }}
              placeholder={`Explain reason for ${targetStatus} (e.g. handover details, resignation reason, notice period)...`}
              className={`crm-saas-input w-full resize-y border border-solid px-3 py-2 text-[0.85rem] outline-none ${
                validationError ? 'border-red-500 focus:border-red-500' : 'border-line'
              }`}
            />
            {validationError && (
              <div className="mt-1.5 text-[0.74rem] font-medium text-red-600">
                {validationError}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="crm-saas-btn-secondary cursor-pointer border border-solid border-line px-4 py-2 text-[0.82rem] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className={`flex cursor-pointer items-center gap-2 rounded-xl border-0 px-5 py-2 text-[0.82rem] font-semibold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${theme.btnClass}`}
            >
              {loading && <Loader2 size={15} className="spin" />}
              <span>Save & Update Status</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
