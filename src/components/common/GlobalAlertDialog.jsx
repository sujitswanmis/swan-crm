'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, Copy, Check } from 'lucide-react';

// Module-level FIFO queue so dialogs work even before React mounts or when
// multiple calls fire back-to-back from anywhere in the app.
const pendingQueue = [];
let activeEnqueue = null;
let nextId = 1;

function enqueueDialog(item) {
  const entry = { id: nextId++, ...item };
  if (typeof activeEnqueue === 'function') {
    activeEnqueue(entry);
  } else {
    pendingQueue.push(entry);
  }
}

export function crmAlert(message, options = {}) {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    enqueueDialog({
      kind: 'alert',
      message: message == null ? '' : String(message),
      title: options.title || '',
      tone: options.tone || '',
      okText: options.okText || 'OK',
      resolve,
    });
  });
}

export function crmConfirm(message, options = {}) {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    enqueueDialog({
      kind: 'confirm',
      message: message == null ? '' : String(message),
      title: options.title || '',
      tone: options.tone || '',
      confirmText: options.confirmText || 'OK',
      cancelText: options.cancelText || 'Cancel',
      resolve,
    });
  });
}

export function crmPrompt(message, defaultValue = '', options = {}) {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    enqueueDialog({
      kind: 'prompt',
      message: message == null ? '' : String(message),
      defaultValue: defaultValue == null ? '' : String(defaultValue),
      title: options.title || '',
      tone: options.tone || '',
      placeholder: options.placeholder || '',
      confirmText: options.confirmText || 'OK',
      cancelText: options.cancelText || 'Cancel',
      resolve,
    });
  });
}

function cleanMessage(raw) {
  return String(raw || '').replace(/^(?:✅|❌|⚠️|⚠|⚡)\s*/u, '');
}

function isDestructiveMessage(raw) {
  const lower = String(raw || '').toLowerCase();
  return /\b(delete|remove|terminate|permanently|revoke|archive|force logout|unauthorize|reverse|wipe|purge|clear all|cancel scheduled|log out)\b/.test(lower);
}

function isCopyPrompt(entry) {
  return entry?.kind === 'prompt' && /^copy\b/i.test(String(entry.message || '').trim());
}

function detectTone(entry) {
  if (entry.tone) return entry.tone;
  const raw = String(entry.message || '');
  const lower = raw.toLowerCase();
  if (entry.kind === 'confirm') {
    return isDestructiveMessage(raw) ? 'error' : 'warning';
  }
  if (entry.kind === 'prompt') return 'info';
  if (/^❌/.test(raw) || /\b(error|failed|failure|denied|invalid|unauthorized|session ended|logged out|mismatch|not supported|cannot|couldn't)\b/.test(lower)) {
    return 'error';
  }
  if (/^(⚠️|⚠)/.test(raw) || /\b(warning|please |select |required|must be|at least|maximum|no data|no valid|no users|no matching|no recipients|empty|offline mode|permission denied|missing)\b/.test(lower)) {
    return 'warning';
  }
  if (/^✅/.test(raw) || /\b(success|successfully|added|created|updated|saved|uploaded|imported|sent|completed|copied|registered|restored|confirmed)\b/.test(lower)) {
    return 'success';
  }
  return 'info';
}

function defaultTitle(entry, tone) {
  if (entry.title) return entry.title;
  if (entry.kind === 'confirm') {
    return isDestructiveMessage(entry.message) ? 'Confirm Action' : 'Please Confirm';
  }
  if (entry.kind === 'prompt') {
    return isCopyPrompt(entry) ? 'Copy Value' : 'Input Required';
  }
  if (tone === 'error') return 'Error';
  if (tone === 'warning') return 'Attention';
  if (tone === 'success') return 'Success';
  return 'Notice';
}

export default function GlobalAlertDialog() {
  const [queue, setQueue] = useState([]);
  const [promptValue, setPromptValue] = useState('');
  const [copied, setCopied] = useState(false);
  const okBtnRef = useRef(null);
  const inputRef = useRef(null);
  const current = queue[0] || null;

  const enqueue = useCallback((entry) => {
    setQueue((prev) => [...prev, entry]);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    activeEnqueue = enqueue;
    if (pendingQueue.length > 0) {
      const buffered = pendingQueue.splice(0, pendingQueue.length);
      setQueue((prev) => [...prev, ...buffered]);
    }

    const originalAlert = window.__crmNativeAlert || window.alert.bind(window);
    window.__crmNativeAlert = originalAlert;
    window.crmAlert = crmAlert;
    window.crmConfirm = crmConfirm;
    window.crmPrompt = crmPrompt;

    window.alert = (msg) => {
      enqueue({
        kind: 'alert',
        message: msg == null ? '' : String(msg),
        title: '',
        tone: '',
        okText: 'OK',
        resolve: null,
      });
    };

    return () => {
      if (activeEnqueue === enqueue) {
        activeEnqueue = null;
      }
      if (window.__crmNativeAlert) {
        window.alert = window.__crmNativeAlert;
      }
    };
  }, [enqueue]);

  useEffect(() => {
    if (!current) return;
    setCopied(false);
    if (current.kind === 'prompt') {
      setPromptValue(current.defaultValue || '');
      const timer = setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          if (current.defaultValue) {
            inputRef.current.select();
          }
        }
      }, 20);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      okBtnRef.current?.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [current]);

  const finish = useCallback((value) => {
    setQueue((prev) => {
      const [head, ...rest] = prev;
      if (head && typeof head.resolve === 'function') {
        head.resolve(value);
      }
      return rest;
    });
  }, []);

  useEffect(() => {
    if (!current) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (current.kind === 'confirm') finish(false);
        else if (current.kind === 'prompt') finish(null);
        else finish(undefined);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [current, finish]);

  if (!current) return null;

  const tone = detectTone(current);
  const title = defaultTitle(current, tone);
  const message = cleanMessage(current.message);
  const destructive = current.kind === 'confirm' && isDestructiveMessage(current.message);
  const copyMode = isCopyPrompt(current);
  const isMultilineDefault = copyMode && (current.defaultValue?.includes('\n') || (current.defaultValue?.length || 0) > 80);

  const toneStyles = {
    success: {
      badge: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500',
      button: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      Icon: CheckCircle2,
    },
    warning: {
      badge: 'bg-amber-500/15 border-amber-500/30 text-amber-500',
      button: 'bg-amber-500 hover:bg-amber-600 text-slate-950',
      Icon: AlertTriangle,
    },
    error: {
      badge: 'bg-red-500/15 border-red-500/30 text-red-500',
      button: 'bg-red-500 hover:bg-red-600 text-white',
      Icon: XCircle,
    },
    info: {
      badge: 'bg-blue-500/15 border-blue-500/30 text-accent',
      button: 'bg-[var(--spc-view-action,var(--accent-color,#2563eb))] hover:opacity-90 text-[var(--crm-theme-on-accent,#ffffff)]',
      Icon: Info,
    },
  };

  const visual = toneStyles[tone] || toneStyles.info;
  const Icon = visual.Icon;
  const confirmButtonClass = destructive
    ? 'bg-red-500 hover:bg-red-600 text-white'
    : (current.kind === 'confirm' ? 'bg-[var(--spc-view-action,var(--accent-color,#2563eb))] hover:opacity-90 text-[var(--crm-theme-on-accent,#ffffff)]' : visual.button);

  const handleBackdropClick = (e) => {
    if (e.target !== e.currentTarget) return;
    if (current.kind === 'confirm') finish(false);
    else if (current.kind === 'prompt') finish(null);
    else finish(undefined);
  };

  const handleCopyValue = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(promptValue);
      } else if (inputRef.current) {
        inputRef.current.select();
        document.execCommand('copy');
      }
      setCopied(true);
    } catch (_err) {
      if (inputRef.current) inputRef.current.select();
    }
  };

  return (
    <div
      role={current.kind === 'alert' ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-labelledby="crm-global-dialog-title"
      aria-describedby="crm-global-dialog-message"
      onClick={handleBackdropClick}
      className="fixed inset-0 bg-black/65 backdrop-blur-[6px] flex items-center justify-center z-[99999] p-4"
    >
      <div className="bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-center shadow-2xl text-ink">
        <div className={`w-12 h-12 rounded-full border border-solid flex items-center justify-center mx-auto mb-4 ${visual.badge}`}>
          <Icon size={24} />
        </div>

        <h3 id="crm-global-dialog-title" className="text-lg font-bold m-0 mb-2 text-ink">
          {title}
        </h3>

        <p
          id="crm-global-dialog-message"
          className="text-[0.9rem] text-muted m-0 mb-5 leading-relaxed whitespace-pre-line break-words max-h-[45vh] overflow-y-auto px-1"
        >
          {message}
        </p>

        {current.kind === 'prompt' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              finish(promptValue);
            }}
            className="text-left"
          >
            {isMultilineDefault ? (
              <textarea
                ref={inputRef}
                rows={5}
                value={promptValue}
                readOnly={copyMode}
                placeholder={current.placeholder || ''}
                onChange={(e) => setPromptValue(e.target.value)}
                className="w-full box-border px-3 py-2.5 mb-4 bg-canvas border border-solid border-line-strong rounded-lg text-ink text-sm outline-none focus:border-accent resize-y"
              />
            ) : (
              <input
                ref={inputRef}
                type="text"
                value={promptValue}
                readOnly={copyMode}
                placeholder={current.placeholder || ''}
                onChange={(e) => setPromptValue(e.target.value)}
                className="w-full box-border px-3 py-2.5 mb-4 bg-canvas border border-solid border-line-strong rounded-lg text-ink text-sm outline-none focus:border-accent"
              />
            )}

            <div className="flex gap-3 justify-center">
              {copyMode ? (
                <>
                  <button
                    type="button"
                    onClick={handleCopyValue}
                    className="flex-1 px-4 py-2.5 bg-[var(--spc-view-action,var(--accent-color,#2563eb))] hover:opacity-90 border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-opacity"
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => finish(null)}
                    className="flex-1 px-4 py-2.5 bg-transparent hover:bg-raised border border-solid border-line-strong rounded-lg text-muted font-semibold cursor-pointer transition-colors"
                  >
                    Close
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => finish(null)}
                    className="flex-1 px-4 py-2.5 bg-transparent hover:bg-raised border border-solid border-line-strong rounded-lg text-muted font-semibold cursor-pointer transition-colors"
                  >
                    {current.cancelText || 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    className={`flex-1 px-4 py-2.5 border-0 rounded-lg font-semibold cursor-pointer transition-all ${confirmButtonClass}`}
                  >
                    {current.confirmText || 'OK'}
                  </button>
                </>
              )}
            </div>
          </form>
        ) : (
          <div className="flex gap-3 justify-center">
            {current.kind === 'confirm' && (
              <button
                type="button"
                onClick={() => finish(false)}
                className="flex-1 px-5 py-2.5 bg-transparent hover:bg-raised border border-solid border-line-strong rounded-lg text-muted font-semibold cursor-pointer transition-colors"
              >
                {current.cancelText || 'Cancel'}
              </button>
            )}
            <button
              ref={okBtnRef}
              type="button"
              onClick={() => finish(current.kind === 'confirm' ? true : undefined)}
              className={`${current.kind === 'confirm' ? 'flex-1' : 'min-w-[140px]'} px-5 py-2.5 border-0 rounded-lg font-semibold cursor-pointer transition-all ${confirmButtonClass}`}
            >
              {current.kind === 'confirm' ? (current.confirmText || 'Confirm') : (current.okText || 'OK')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
