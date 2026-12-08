'use client';

import React, { useState } from 'react';
import { X, Check, RotateCcw, LayoutDashboard, Sliders, ShieldCheck } from 'lucide-react';
import { AVAILABLE_WIDGETS, getPermittedWidgets } from './homeWidgetsConfig';

export default function CustomizeHomeModal({
  isOpen,
  onClose,
  enabledWidgetIds = [],
  onSaveWidgets,
  moduleAccess = {},
  userRole = '',
  userId = 'default'
}) {
  if (!isOpen) return null;

  const permittedWidgets = getPermittedWidgets(moduleAccess, userRole);
  const [selectedIds, setSelectedIds] = useState(() => {
    return Array.isArray(enabledWidgetIds) && enabledWidgetIds.length > 0
      ? enabledWidgetIds.filter(id => permittedWidgets.some(w => w.id === id))
      : permittedWidgets.filter(w => w.defaultEnabled).map(w => w.id);
  });

  const toggleWidget = (id) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleResetDefaults = () => {
    const defaults = permittedWidgets.filter(w => w.defaultEnabled).map(w => w.id);
    setSelectedIds(defaults);
  };

  const handleSelectAll = () => {
    setSelectedIds(permittedWidgets.map(w => w.id));
  };

  const handleSave = () => {
    onSaveWidgets(selectedIds);
    try {
      localStorage.setItem(`spc_user_home_widgets_${userId}`, JSON.stringify(selectedIds));
    } catch (_e) {}
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Customize My Home Dashboard"
        className="w-full max-w-[720px] max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl"
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-4 border-b border-line flex items-center justify-between gap-2"
          style={{ background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.08) 0%, rgba(99, 102, 241, 0.06) 100%)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs"
              style={{ background: 'linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)' }}
            >
              <Sliders size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base sm:text-lg font-bold text-ink leading-tight">
                Customize My Home Dashboard
              </h2>
              <p className="mt-0.5 mb-0 text-xs text-muted">
                Select cards &amp; widgets relevant to your daily workflow
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close customize modal"
            onClick={onClose}
            className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1.5 rounded-lg shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Quick Toolbar */}
        <div className="px-4 sm:px-6 py-2.5 bg-surface-subtle border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-muted tabular-nums">
            {selectedIds.length} of {permittedWidgets.length} widgets selected
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSelectAll}
              className="bg-transparent border-0 text-accent font-semibold cursor-pointer text-xs hover:underline"
            >
              Select All
            </button>
            <span className="text-line-strong">|</span>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="bg-transparent border-0 text-muted hover:text-ink font-semibold cursor-pointer text-xs flex items-center gap-1"
            >
              <RotateCcw size={12} />
              Reset Defaults
            </button>
          </div>
        </div>

        {/* Widget Grid List */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          {permittedWidgets.map(widget => {
            const isSelected = selectedIds.includes(widget.id);
            return (
              <div
                key={widget.id}
                onClick={() => toggleWidget(widget.id)}
                className="flex items-start justify-between gap-3 p-3.5 rounded-xl cursor-pointer transition-all"
                style={{
                  border: isSelected ? `1.5px solid ${widget.color}` : '1px solid var(--border-light)',
                  backgroundColor: isSelected ? `${widget.color}12` : 'var(--bg-primary)'
                }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    style={{ backgroundColor: `${widget.color}1a`, color: widget.color }}
                  >
                    <LayoutDashboard size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm text-ink leading-snug">
                        {widget.title}
                      </span>
                      <span
                        className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                        style={{ backgroundColor: `${widget.color}1a`, color: widget.color }}
                      >
                        {widget.category}
                      </span>
                    </div>
                    <p className="mt-1 mb-0 text-xs text-muted leading-snug">
                      {widget.description}
                    </p>
                  </div>
                </div>

                {/* Checkbox indicator */}
                <div
                  className="w-5.5 h-5.5 rounded-md flex items-center justify-center text-white shrink-0 mt-1 transition-all"
                  style={{
                    border: isSelected ? `2px solid ${widget.color}` : '2px solid var(--border-strong, #cbd5e1)',
                    backgroundColor: isSelected ? widget.color : 'transparent'
                  }}
                >
                  {isSelected && <Check size={13} strokeWidth={3} />}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-line bg-canvas flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-line bg-surface text-ink font-semibold text-xs sm:text-sm cursor-pointer hover:border-line-strong"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white font-bold text-xs sm:text-sm cursor-pointer shadow-sm transition-colors"
          >
            Save Dashboard
          </button>
        </div>
      </div>
    </div>
  );
}
