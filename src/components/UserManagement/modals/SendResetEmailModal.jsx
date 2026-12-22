'use client';

import React, { useState } from 'react';
import { Send, Check, RefreshCw, X, Mail } from 'lucide-react';
import { sendAdminPasswordResetLink } from '@/app/actions/team';

export default function SendResetEmailModal({
  isOpen,
  onClose,
  user
}) {
  const [sending, setSending] = useState(false);
  const [successMsg, setSuccessMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  if (!isOpen || !user) return null;

  const targetEmail = user.email || user.emp_official_mail_id || '';

  const handleSend = async () => {
    if (!user.user_id) return;
    setSending(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await sendAdminPasswordResetLink(user.user_id);
      if (res && res.success) {
        setSuccessMsg(res.message || 'Password setup link sent successfully!');
        setTimeout(() => {
          handleClose();
        }, 1800);
      } else {
        setErrorMsg(res?.error || 'Failed to send password setup email.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'An error occurred while sending the email.');
    } finally {
      setSending(false);
    }
  };

  const handleClose = () => {
    setSending(false);
    setSuccessMsg(null);
    setErrorMsg(null);
    onClose();
  };

  return (
    <div className="crm-saas-modal-backdrop z-[9999] animate-[fadeIn_0.2s_ease-out]">
      <div className="crm-saas-modal relative w-[90%] max-w-[440px] p-8 text-center">
        {/* Close Button */}
        <button
          type="button"
          onClick={handleClose}
          disabled={sending}
          className="absolute right-4 top-4 cursor-pointer rounded-md border-0 bg-transparent p-1 text-muted transition-colors hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          <X size={18} />
        </button>

        {/* Icon Header */}
        <div className="mx-auto mb-5 flex h-[52px] w-[52px] items-center justify-center rounded-full border border-solid border-indigo-500/25 bg-indigo-500/10 text-indigo-600">
          <Send size={24} />
        </div>

        <h3 className="m-0 mb-2 text-[1.25rem] font-bold text-ink">
          Send Password Setup Link
        </h3>

        <p className="m-0 mb-5 text-[0.88rem] leading-normal text-muted">
          Send an official password activation email to <strong>{user.emp_name || user.email}</strong>?
        </p>

        {/* Recipient Details Box */}
        <div className="mb-5 rounded-[10px] border border-solid border-line bg-raised px-4 py-3 text-left text-[0.84rem]">
          <div className="mb-1.5 flex justify-between gap-2">
            <span className="text-muted">Recipient:</span>
            <strong className="break-all text-ink">{targetEmail || 'No email registered'}</strong>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted">Gateway:</span>
            <span className="font-semibold text-indigo-600">SuPuja Creations Admin Mail</span>
          </div>
        </div>

        {/* Feedback messages */}
        {successMsg && (
          <div className="mb-4 flex items-center justify-center gap-2 rounded-lg border border-solid border-emerald-500/30 bg-emerald-500/10 p-3 text-[0.85rem] text-emerald-600">
            <Check size={16} className="shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 rounded-lg border border-solid border-red-500/30 bg-red-500/10 p-3 text-[0.85rem] text-red-600">
            {errorMsg}
          </div>
        )}

        {/* Buttons */}
        <div className="flex justify-center gap-4">
          <button
            type="button"
            onClick={handleClose}
            disabled={sending}
            className="crm-saas-btn-secondary cursor-pointer border border-solid border-line px-6 py-2.5 text-[0.85rem] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={sending || !targetEmail}
            className="flex cursor-pointer items-center gap-2 rounded-xl border-0 bg-indigo-600 px-6 py-2.5 text-[0.85rem] font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending ? <RefreshCw size={16} className="animate-spin" /> : <Send size={16} />}
            {sending ? 'Sending...' : 'Send Setup Link'}
          </button>
        </div>
      </div>
    </div>
  );
}
