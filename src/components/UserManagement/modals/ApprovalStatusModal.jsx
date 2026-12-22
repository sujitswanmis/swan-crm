'use client';

import React, { useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, CheckCircle2, Clock, XCircle, 
  FileText, ShieldCheck, Loader2 
} from 'lucide-react';

const APPROVAL_QUICK_REMARKS = {
  Approved: [
    'Documents & KYC Verified',
    'Onboarding Approved',
    'HOD Approval Received',
    'Profile Verified'
  ],
  Pending: [
    'Awaiting KYC Documents',
    'Pending HOD Review',
    'Shift Assignment Pending',
    'Under Verification'
  ],
  Rejected: [
    'Incorrect Branch Mapping',
    'Duplicate Account / ID',
    'Incomplete Documents',
    'Invalid Mobile / Email',
    'Unauthorized Registration',
    'Candidate Backed Out'
  ]
};

export default function ApprovalStatusModal({
  isOpen,
  onClose,
  onConfirm,
  user,
  currentApproval = 'Pending',
  loading = false
}) {
  const titleId = useId();
  const [selectedStatus, setSelectedStatus] = useState(currentApproval || 'Pending');
  const [remarks, setRemarks] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSelectedStatus(currentApproval || 'Pending');
      setRemarks(user?.approval_remarks || user?.module_access?.approval_remarks || '');
      setValidationError('');
    }
  }, [isOpen, currentApproval, user]);

  if (!isOpen || typeof document === 'undefined') return null;

  const quickPills = APPROVAL_QUICK_REMARKS[selectedStatus] || [];
  const isRejected = selectedStatus === 'Rejected';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isRejected && !remarks.trim()) {
      setValidationError('Please provide a reason or remarks for rejecting this user.');
      return;
    }
    setValidationError('');
    onConfirm({
      approvalStatus: selectedStatus,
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
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-0 border-b border-solid border-line bg-raised px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] border border-solid border-indigo-500/25 bg-indigo-500/10 text-indigo-600">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3 id={titleId} className="m-0 text-base font-bold text-ink">
                Update Approval Status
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

        {/* Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5">
          {/* Status Selection Cards */}
          <div className="mb-5">
            <label className="mb-2 block text-[0.8rem] font-semibold text-ink">
              Select Status *
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {/* Approved Card */}
              <button
                type="button"
                onClick={() => {
                  setSelectedStatus('Approved');
                  if (validationError) setValidationError('');
                }}
                className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-[10px] border-solid px-2 py-3 text-center transition-all ${
                  selectedStatus === 'Approved'
                    ? 'border-2 border-emerald-600 bg-emerald-500/10'
                    : 'border border-line bg-raised hover:bg-emerald-500/5'
                }`}
              >
                <CheckCircle2 size={20} className="text-emerald-600" />
                <span className="text-[0.78rem] font-bold text-emerald-600">Approved</span>
              </button>

              {/* Pending Card */}
              <button
                type="button"
                onClick={() => {
                  setSelectedStatus('Pending');
                  if (validationError) setValidationError('');
                }}
                className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-[10px] border-solid px-2 py-3 text-center transition-all ${
                  selectedStatus === 'Pending'
                    ? 'border-2 border-amber-600 bg-amber-500/10'
                    : 'border border-line bg-raised hover:bg-amber-500/5'
                }`}
              >
                <Clock size={20} className="text-amber-600" />
                <span className="text-[0.78rem] font-bold text-amber-600">Pending</span>
              </button>

              {/* Rejected Card */}
              <button
                type="button"
                onClick={() => {
                  setSelectedStatus('Rejected');
                  if (validationError) setValidationError('');
                }}
                className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-[10px] border-solid px-2 py-3 text-center transition-all ${
                  selectedStatus === 'Rejected'
                    ? 'border-2 border-red-600 bg-red-500/10'
                    : 'border border-line bg-raised hover:bg-red-500/5'
                }`}
              >
                <XCircle size={20} className="text-red-600" />
                <span className="text-[0.78rem] font-bold text-red-600">Rejected</span>
              </button>
            </div>
          </div>

          {/* Quick Suggestions */}
          {quickPills.length > 0 && (
            <div className="mb-2.5">
              <label className="mb-1.5 block text-[0.74rem] font-semibold text-muted">
                Quick Remarks (Click to fill)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {quickPills.map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    onClick={() => setRemarks(pill)}
                    className={`cursor-pointer rounded-md border border-solid px-2 py-1 text-[0.72rem] transition-colors ${
                      remarks === pill
                        ? 'border-accent/40 bg-accent/10 font-semibold text-accent'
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
              <span>Remarks {isRejected ? '*' : '(Optional)'}</span>
            </label>
            <textarea
              rows={3}
              required={isRejected}
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                if (validationError) setValidationError('');
              }}
              placeholder={isRejected ? 'Enter reason for rejection (required)...' : 'Enter approval notes / verification comments...'}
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

          {/* Footer Actions */}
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
              className={`flex cursor-pointer items-center gap-2 rounded-xl border-0 px-5 py-2 text-[0.82rem] font-semibold text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                isRejected
                  ? 'bg-red-600 hover:bg-red-700'
                  : selectedStatus === 'Approved'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {loading && <Loader2 size={15} className="spin" />}
              <span>Save Approval Status</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
