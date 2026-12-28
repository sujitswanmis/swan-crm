'use client';

import React, { useState, useEffect } from 'react';
import { X, LogIn, RefreshCw, CheckCircle2, AlertCircle, ShieldAlert, Link2, Copy, Check } from 'lucide-react';

export default function ImpersonateModal({
  isOpen,
  onClose,
  user
}) {
  const [loading, setLoading] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [generatedLink, setGeneratedLink] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setLoading(false);
    setGeneratingLink(false);
    setErrorMsg('');
    setSuccessMsg('');
    setGeneratedLink('');
    setCopied(false);
  }, [isOpen, user?.user_id]);

  if (!isOpen || !user) return null;

  const requestOneTimeLink = async () => {
    const res = await fetch('/api/admin/impersonate-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: user.user_id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.launchUrl) {
      throw new Error(data?.error || 'Failed to generate temporary 1-time link.');
    }
    return data;
  };

  const handleGenerateLink = async () => {
    setGeneratingLink(true);
    setErrorMsg('');
    setSuccessMsg('');
    setCopied(false);
    try {
      const data = await requestOneTimeLink();
      const fullUrl = `${window.location.origin}${data.launchUrl}`;
      setGeneratedLink(fullUrl);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to generate temporary 1-time link.');
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleCopyLink = async () => {
    if (!generatedLink) return;
    try {
      await navigator.clipboard.writeText(generatedLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('Could not copy automatically. Please select and copy the link.');
    }
  };

  const handleConfirm = async () => {
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    const targetName = user.emp_name || user.email || 'Employee';

    // If a fresh unused 1-time link is already generated, open and consume it directly
    if (generatedLink) {
      const urlToOpen = generatedLink;
      setGeneratedLink('');
      const newTab = window.open(urlToOpen, '_blank');
      if (!newTab || newTab.closed || typeof newTab.closed === 'undefined') {
        window.location.href = urlToOpen;
        return;
      }
      setLoading(false);
      setSuccessMsg(`Logged in as ${targetName}! Opened in a new tab.`);
      setTimeout(() => {
        onClose();
      }, 1400);
      return;
    }

    // Open blank tab synchronously so browser popup blockers allow navigation after async fetch
    const newTab = window.open('about:blank', '_blank');

    try {
      const data = await requestOneTimeLink();
      const targetUrl = data.launchUrl;
      if (newTab && !newTab.closed) {
        newTab.location.href = targetUrl;
      } else {
        window.location.href = targetUrl;
        return;
      }

      setLoading(false);
      setSuccessMsg(`Logged in as ${targetName}! Opened in a new tab.`);
      setTimeout(() => {
        onClose();
      }, 1400);
    } catch (err) {
      if (newTab && !newTab.closed) {
        try { newTab.close(); } catch {}
      }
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

          <div className="mb-4 rounded-[10px] border border-solid border-line bg-raised p-4">
            <div className="mb-1 text-[0.92rem] font-bold text-ink">
              {user.emp_name || 'Unnamed User'}
            </div>
            <div className="flex flex-col gap-0.5 text-[0.8rem] text-muted">
              <span className="break-all"><strong>Email:</strong> {user.email || 'N/A'}</span>
              <span><strong>Designation:</strong> {user.emp_designation || 'N/A'}</span>
              <span><strong>Department:</strong> {user.emp_department || 'N/A'}</span>
            </div>
          </div>

          {generatedLink && (
            <div className="mb-4 rounded-[10px] border border-solid border-violet-500/30 bg-violet-500/5 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[0.75rem] font-semibold text-violet-700">
                  <Link2 size={14} className="shrink-0" />
                  Temporary 1-Time Link
                </span>
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.68rem] font-semibold text-amber-700">
                  Single-use · Expires in 5 min
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={generatedLink}
                  onFocus={(e) => e.target.select()}
                  className="min-w-0 flex-1 rounded-lg border border-solid border-line bg-surface px-2.5 py-1.5 text-[0.74rem] text-ink outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-solid border-line bg-surface px-2.5 py-1.5 text-[0.74rem] font-semibold text-ink transition-colors hover:bg-raised"
                >
                  {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          <div className="mb-6 flex items-start gap-2.5 text-[0.78rem] leading-normal text-muted">
            <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />
            <span>
              This will generate a <strong>single-use temporary link</strong> and launch an isolated session in a <strong>new browser tab</strong> that persists across refreshes. Your current Admin tab remains completely untouched.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary cursor-pointer border border-solid border-line px-3.5 py-2 text-[0.8rem]"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={generatingLink || loading || Boolean(successMsg)}
              onClick={handleGenerateLink}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-solid border-violet-500/40 bg-violet-500/10 px-3.5 py-2 text-[0.8rem] font-semibold text-violet-700 transition-colors hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {generatingLink ? <RefreshCw size={15} className="spin" /> : <Link2 size={15} />}
              Generate 1-Time Link
            </button>

            <button
              type="button"
              disabled={loading || generatingLink || Boolean(successMsg)}
              onClick={handleConfirm}
              className="flex cursor-pointer items-center gap-2 rounded-xl border-0 bg-violet-600 px-4 py-2 text-[0.8rem] font-semibold text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? <RefreshCw size={15} className="spin" /> : <LogIn size={15} />}
              Login in New Tab
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
