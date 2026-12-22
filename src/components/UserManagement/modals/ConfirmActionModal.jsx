'use client';

import React, { useId } from 'react';
import { createPortal } from 'react-dom';
import { X, AlertTriangle, Trash2, RotateCcw, ShieldAlert, CheckCircle2, Loader2 } from 'lucide-react';

export default function ConfirmActionModal({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  type = 'warning', // 'warning' | 'danger' | 'info' | 'success'
  loading = false
}) {
  const titleId = useId();
  if (!isOpen || typeof document === 'undefined') return null;

  const getColorStyles = () => {
    switch (type) {
      case 'danger':
        return {
          icon: Trash2,
          iconBoxClass: 'border-red-500/25 bg-red-500/10 text-red-600',
          btnClass: 'bg-red-600 hover:bg-red-700 text-white'
        };
      case 'success':
        return {
          icon: CheckCircle2,
          iconBoxClass: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600',
          btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white'
        };
      case 'info':
        return {
          icon: RotateCcw,
          iconBoxClass: 'border-blue-500/25 bg-blue-500/10 text-blue-600',
          btnClass: 'bg-blue-600 hover:bg-blue-700 text-white'
        };
      case 'warning':
      default:
        return {
          icon: AlertTriangle,
          iconBoxClass: 'border-amber-500/25 bg-amber-500/10 text-amber-600',
          btnClass: 'bg-amber-600 hover:bg-amber-700 text-white'
        };
    }
  };

  const style = getColorStyles();
  const Icon = style.icon;

  return createPortal(
    <div className="crm-saas-modal-backdrop z-[1070]">
      <div
        className="crm-saas-modal max-h-[calc(100dvh-2rem)] w-full max-w-[440px] overflow-y-auto p-0"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={loading}
      >
        <div className="p-6">
          <div className="mb-5 flex items-start gap-4">
            <div
              className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-solid ${style.iconBoxClass}`}
            >
              <Icon size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <h3 id={titleId} className="m-0 text-[1.05rem] font-bold text-ink">
                {title}
              </h3>
              <p className="m-0 mt-1.5 text-[0.82rem] leading-normal text-muted">
                {message}
              </p>
            </div>
          </div>

          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="crm-saas-btn-secondary cursor-pointer border border-solid border-line px-4 py-2 text-[0.82rem] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {cancelText}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={onConfirm}
              className={`flex cursor-pointer items-center gap-2 rounded-xl border-0 px-5 py-2 text-[0.82rem] font-semibold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${style.btnClass}`}
            >
              {loading && <Loader2 size={16} className="spin" />}
              {confirmText}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
