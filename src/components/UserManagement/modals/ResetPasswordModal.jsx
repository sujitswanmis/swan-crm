'use client';

import React, { useState } from 'react';
import { X, Key, Eye, EyeOff, Send, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { sendAdminPasswordResetLink } from '@/app/actions/team';

export default function ResetPasswordModal({
  isOpen,
  onClose,
  user,
  onSavePassword,
  saving = false
}) {
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sendingLink, setSendingLink] = useState(false);
  const [linkSuccess, setLinkSuccess] = useState('');

  if (!isOpen || !user) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters long.');
      return;
    }
    setErrorMsg('');
    onSavePassword(user.user_id, newPassword);
  };

  const handleSendEmailLink = async () => {
    if (!user.email) {
      setErrorMsg('User has no valid email address associated.');
      return;
    }
    setSendingLink(true);
    setErrorMsg('');
    setLinkSuccess('');
    try {
      const res = await sendAdminPasswordResetLink(user.user_id, user.email);
      if (res && res.success) {
        setLinkSuccess(res.message || 'Password reset link sent successfully to ' + user.email);
      } else {
        setErrorMsg(res?.error || 'Failed to send password reset link');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to send reset email');
    } finally {
      setSendingLink(false);
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[1060]">
      <div className="crm-saas-modal w-full max-w-[480px] overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-0 border-b border-solid border-line bg-raised px-6 py-5">
          <div>
            <h3 className="m-0 flex items-center gap-2 text-[1.1rem] font-bold text-ink">
              <Key size={20} className="shrink-0 text-amber-600" />
              Reset Password
            </h3>
            <p className="m-0 mt-1 text-[0.8rem] text-muted tabular-nums">
              {user.emp_name || user.email} ({user.emp_id || 'No ID'})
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6">
          {errorMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-solid border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[0.8rem] text-red-600">
              <AlertCircle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {linkSuccess && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-solid border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[0.8rem] text-emerald-600">
              <CheckCircle2 size={16} className="shrink-0" />
              <span>{linkSuccess}</span>
            </div>
          )}

          <div className="mb-5">
            <label className="mb-1.5 block text-[0.8rem] font-semibold text-ink">
              Set New Password (Direct Admin Override)
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Enter at least 6 characters"
                className="crm-saas-input w-full border border-solid border-line py-2 pl-3 pr-10 text-[0.85rem] tabular-nums"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-0 text-muted hover:text-ink"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="mb-5 flex gap-3">
            <button
              type="submit"
              disabled={saving}
              className="crm-saas-btn-primary flex flex-1 cursor-pointer items-center justify-center gap-2 border-0 px-4 py-2.5 text-[0.82rem] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 size={16} className="spin" /> : <Key size={16} />}
              Save New Password
            </button>
          </div>

          {/* Divider */}
          <div className="my-4 flex items-center gap-2">
            <div className="h-px flex-1 bg-line" />
            <span className="text-[0.74rem] text-muted">OR</span>
            <div className="h-px flex-1 bg-line" />
          </div>

          {/* Send Email Link */}
          <div>
            <button
              type="button"
              disabled={sendingLink}
              onClick={handleSendEmailLink}
              className="crm-saas-btn-secondary flex w-full cursor-pointer items-center justify-center gap-2 border border-solid border-line px-4 py-2.5 text-[0.82rem] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sendingLink ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
              Send Password Reset Link to Email
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
