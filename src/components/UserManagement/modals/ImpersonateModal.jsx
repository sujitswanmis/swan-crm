'use client';

import React, { useState } from 'react';
import { X, LogIn, RefreshCw, CheckCircle2, AlertCircle, ShieldAlert } from 'lucide-react';

export default function ImpersonateModal({
  isOpen,
  onClose,
  user
}) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen || !user) return null;

  const handleConfirm = () => {
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const targetUserId = user.user_id;
      const targetName = user.emp_name || user.email || 'Employee';
      const impersonateUrl = `/?view_as=${encodeURIComponent(targetUserId)}`;

      const newTab = window.open(impersonateUrl, '_blank');
      if (!newTab || newTab.closed || typeof newTab.closed === 'undefined') {
        window.location.href = impersonateUrl;
        return;
      }

      setLoading(false);
      setSuccessMsg(`Logged in as ${targetName}! Opened in a new tab.`);
      setTimeout(() => {
        onClose();
      }, 1400);
    } catch (err) {
      setLoading(false);
      setErrorMsg(err.message || 'Failed to open impersonation session');
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[1060]">
      <div className="crm-saas-modal w-full max-w-[460px] overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-0 border-b border-solid border-line bg-raised px-6 py-5">
          <div>
            <h3 className="m-0 flex items-center gap-2 text-[1.1rem] font-bold text-ink">
              <LogIn size={20} className="shrink-0 text-violet-600" />
              Login as User (Impersonate)
            </h3>
            <p className="m-0 mt-1 text-[0.8rem] text-muted">
              Test & verify user portal view without requiring their password
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-muted transition-colors hover:bg-surface hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {errorMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-solid border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[0.8rem] text-red-600">
              <AlertCircle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-solid border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[0.8rem] text-emerald-600">
              <CheckCircle2 size={16} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="mb-5 rounded-[10px] border border-solid border-line bg-raised p-4">
            <div className="mb-1 text-[0.92rem] font-bold text-ink">
              {user.emp_name || 'Unnamed User'}
            </div>
            <div className="flex flex-col gap-0.5 text-[0.8rem] text-muted">
              <span className="break-all"><strong>Email:</strong> {user.email || 'N/A'}</span>
              <span><strong>Designation:</strong> {user.emp_designation || 'N/A'}</span>
              <span><strong>Department:</strong> {user.emp_department || 'N/A'}</span>
            </div>
          </div>

          <div className="mb-6 flex items-start gap-2.5 text-[0.78rem] leading-normal text-muted">
            <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />
            <span>
              This will launch a dedicated session in a <strong>new browser tab</strong>. Your current Master Admin tab remains completely untouched and secure.
            </span>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary cursor-pointer border border-solid border-line px-4 py-2 text-[0.82rem]"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={loading || Boolean(successMsg)}
              onClick={handleConfirm}
              className="flex cursor-pointer items-center gap-2 rounded-xl border-0 bg-violet-600 px-5 py-2 text-[0.82rem] font-semibold text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? <RefreshCw size={16} className="spin" /> : <LogIn size={16} />}
              Login in New Tab
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
