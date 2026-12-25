'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Calendar, ChevronDown, X, Clock, Check, CalendarRange } from 'lucide-react';

export function computeDateRange(preset, customStart = '', customEnd = '') {
  const fmt = (d) => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    } catch {
      return d.toISOString().split('T')[0];
    }
  };

  const now = new Date();
  const todayStr = fmt(now);

  if (preset === 'today') {
    return { startDate: todayStr, endDate: todayStr, label: 'Today', fullLabel: `Today (${todayStr})` };
  }
  
  if (preset === 'yesterday') {
    const yest = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const yestStr = fmt(yest);
    return { startDate: yestStr, endDate: yestStr, label: 'Yesterday', fullLabel: `Yesterday (${yestStr})` };
  }

  if (preset === 'this_week') {
    const d = new Date(now);
    const day = d.getDay(); // 0 is Sun, 1 is Mon
    const diff = (day === 0 ? -6 : 1) - day;
    const monday = new Date(d);
    monday.setDate(d.getDate() + diff);
    const monStr = fmt(monday);
    return { startDate: monStr, endDate: todayStr, label: 'This Week', fullLabel: `This Week (${monStr} → ${todayStr})` };
  }

  if (preset === 'last_week') {
    const d = new Date(now);
    const day = d.getDay();
    const diff = (day === 0 ? -6 : 1) - day - 7;
    const lastMonday = new Date(d);
    lastMonday.setDate(d.getDate() + diff);
    const lastSunday = new Date(lastMonday);
    lastSunday.setDate(lastMonday.getDate() + 6);
    const lMonStr = fmt(lastMonday);
    const lSunStr = fmt(lastSunday);
    return { startDate: lMonStr, endDate: lSunStr, label: 'Last Week', fullLabel: `Last Week (${lMonStr} → ${lSunStr})` };
  }

  if (preset === 'this_month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const fStr = fmt(firstDay);
    return { startDate: fStr, endDate: todayStr, label: 'This Month', fullLabel: `This Month (${fStr} → ${todayStr})` };
  }

  if (preset === 'last_month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
    const fStr = fmt(firstDay);
    const lStr = fmt(lastDay);
    return { startDate: fStr, endDate: lStr, label: 'Last Month', fullLabel: `Last Month (${fStr} → ${lStr})` };
  }

  if (preset === 'all') {
    return { startDate: '', endDate: '', label: 'All Time', fullLabel: 'All Time' };
  }

  if (preset === 'custom') {
    const s = customStart || todayStr;
    const e = customEnd || todayStr;
    const isSingle = s === e;
    return { 
      startDate: s, 
      endDate: e, 
      label: isSingle ? s : `${s} → ${e}`,
      fullLabel: isSingle ? s : `${s} → ${e}`
    };
  }

  return { startDate: todayStr, endDate: todayStr, label: 'Today', fullLabel: `Today (${todayStr})` };
}

export default function DateRangePicker({
  preset = 'today',
  startDate = '',
  endDate = '',
  onChange,
  allowAllTime = false,
  variant = 'default', // 'default' | 'glass' | 'compact'
  title = 'Select Date Range',
  className = '',
  style = {},
  presetOptions = null,
  rangeResolver = computeDateRange
}) {
  const [showDropdown, setShowDropdown] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [tempStart, setTempStart] = useState(startDate);
  const [tempEnd, setTempEnd] = useState(endDate);
  
  const dropdownRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    }
    if (showDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showDropdown]);

  // Sync temp dates when modal opens
  useEffect(() => {
    if (showModal) {
      const current = rangeResolver(preset, startDate, endDate);
      setTempStart(current.startDate || rangeResolver('today').startDate);
      setTempEnd(current.endDate || rangeResolver('today').endDate);
    }
  }, [showModal, preset, startDate, endDate, rangeResolver]);

  const handleSelectPreset = (pId) => {
    if (pId === 'custom') {
      setShowDropdown(false);
      setShowModal(true);
      return;
    }

    const range = rangeResolver(pId);
    if (onChange) {
      onChange({
        preset: pId,
        startDate: range.startDate,
        endDate: range.endDate,
        label: range.label
      });
    }
    setShowDropdown(false);
  };

  const handleApplyCustom = () => {
    if (!tempStart || !tempEnd) {
      alert('Please select both Start Date and End Date');
      return;
    }
    if (tempStart > tempEnd) {
      alert('Start Date cannot be after End Date');
      return;
    }
    if (onChange) {
      onChange({
        preset: 'custom',
        startDate: tempStart,
        endDate: tempEnd,
        label: tempStart === tempEnd ? tempStart : `${tempStart} → ${tempEnd}`
      });
    }
    setShowModal(false);
  };

  // Button Display Label
  const getButtonLabel = () => {
    if (preset === 'all') return 'All Time';
    if (preset === 'today') return `Today (${startDate || rangeResolver('today').startDate})`;
    if (preset === 'yesterday') return `Yesterday (${startDate || rangeResolver('yesterday').startDate})`;
    if (preset === 'this_week') return `This Week (${startDate} → ${endDate})`;
    if (preset === 'last_week') return `Last Week (${startDate} → ${endDate})`;
    if (preset === 'this_month') return `This Month (${startDate} → ${endDate})`;
    if (preset === 'last_month') return `Last Month (${startDate} → ${endDate})`;
    if (preset === 'custom' || (!preset && startDate && endDate)) {
      return startDate === endDate ? startDate : `${startDate} → ${endDate}`;
    }
    const extraPreset = presetOptions?.find(option => option.id === preset);
    if (extraPreset) return `${extraPreset.label} (${startDate} → ${endDate})`;
    return 'Select Date Range';
  };

  // Styles based on variant
  const isGlass = variant === 'glass';
  const triggerClassName = isGlass
    ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/18 hover:bg-white/25 border border-solid border-white/35 text-white text-[13.5px] font-bold cursor-pointer shadow-sm transition-all'
    : 'crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface hover:bg-raised border border-solid border-line-strong text-ink text-[13.5px] font-semibold cursor-pointer shadow-xs transition-all';

  // Opt-in options keep module-specific date logic out of existing callers.
  const presetList = presetOptions ? presetOptions
    .filter(option => option.id !== 'custom' && (allowAllTime || option.id !== 'all'))
    .map(option => {
      const range = rangeResolver(option.id);
      return { ...option, sub: option.sub ?? (option.id === 'all' ? 'Complete history'
        : range.startDate === range.endDate ? range.startDate : `${range.startDate} → ${range.endDate}`) };
    }) : [
    ...(allowAllTime ? [{ id: 'all', label: 'All Time', sub: 'Complete history' }] : []),
    { id: 'today', label: 'Today', sub: computeDateRange('today').startDate },
    { id: 'yesterday', label: 'Yesterday', sub: computeDateRange('yesterday').startDate },
    { id: 'this_week', label: 'This Week', sub: `${computeDateRange('this_week').startDate} → Today` },
    { id: 'last_week', label: 'Last Week', sub: `${computeDateRange('last_week').startDate} → ${computeDateRange('last_week').endDate}` },
    { id: 'this_month', label: 'This Month', sub: `${computeDateRange('this_month').startDate} → Today` },
    { id: 'last_month', label: 'Last Month', sub: `${computeDateRange('last_month').startDate} → ${computeDateRange('last_month').endDate}` }
  ];

  return (
    <div className={`relative inline-block max-w-full ${className}`.trim()} ref={dropdownRef}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setShowDropdown(prev => !prev)}
        className={`${triggerClassName} max-w-full`.trim()}
        style={style}
        title="Click to choose a date range"
      >
        <Calendar size={15} className={isGlass ? 'opacity-90 shrink-0' : 'opacity-70 shrink-0'} />
        <span className="truncate">{getButtonLabel()}</span>
        <ChevronDown size={14} className={`opacity-75 shrink-0 transition-transform duration-150 ${showDropdown ? 'rotate-180' : ''}`} />
      </button>

      {/* Step 1: Dropdown List of Presets (Bottom Sheet on mobile, Anchored Dropdown on desktop) */}
      {showDropdown && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setShowDropdown(false)}
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px] z-[99998] sm:hidden"
          />
          <div
            className={`crm-saas-card fixed sm:absolute bottom-3 left-3 right-3 sm:bottom-auto sm:right-auto sm:top-[calc(100%+6px)] sm:left-0 z-[99999] w-auto sm:w-[260px] sm:max-w-[calc(100vw-24px)] rounded-2xl sm:rounded-xl border border-solid border-line bg-surface p-2 sm:p-1.5 shadow-2xl sm:shadow-xl overflow-hidden max-h-[70dvh] overflow-y-auto ${
              presetOptions ? 'sm:max-h-[min(50vh,440px)]' : ''
            }`}
          >
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-muted">
            Quick Date Presets
          </div>

          <div className="flex flex-col gap-0.5">
            {presetList.map(p => {
              const isSelected = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p.id)}
                  className={`flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-[13px] cursor-pointer transition-colors border border-solid ${
                    isSelected
                      ? 'border-accent/30 bg-accent/12 text-accent font-bold'
                      : 'border-transparent bg-transparent text-ink font-medium hover:bg-raised'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      {isSelected && <Check size={14} className="text-accent" strokeWidth={3} />}
                      <span>{p.label}</span>
                    </div>
                    {p.sub && (
                      <div className={`text-[11px] ${isSelected ? 'text-accent ml-5' : 'text-muted'}`}>
                        {p.sub}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Divider */}
          <div className="h-px bg-line my-1.5" />

          {/* Custom Date Range Option (Triggers Popup Modal) */}
          <button
            type="button"
            onClick={() => handleSelectPreset('custom')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-[13px] font-bold cursor-pointer transition-colors border border-solid ${
              preset === 'custom'
                ? 'border-accent/30 bg-accent/12 text-accent'
                : 'border-transparent bg-transparent text-ink hover:bg-raised'
            }`}
          >
            <div className="flex items-center gap-2">
              <CalendarRange size={16} className="text-accent" />
              <span>Custom Date Range...</span>
            </div>
            <span className="text-[11px] font-semibold text-muted bg-raised px-1.5 py-0.5 rounded">
              Popup ↗
            </span>
          </button>
          </div>
        </>
      )}

      {/* Step 2: Custom Date Range Popup Modal (Theme-Aware & Mobile Responsive) */}
      {showModal && (
        <div
          className="crm-saas-modal-backdrop z-[999999] p-3 sm:p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="crm-saas-modal w-full max-w-[440px] rounded-2xl border border-solid border-line bg-surface text-ink shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 text-white border-0 border-b border-solid border-white/15 bg-gradient-to-br from-accent to-accent-hover">
              <div className="flex items-center gap-2.5">
                <Calendar size={20} />
                <div>
                  <h3 className="m-0 text-base font-extrabold text-white">{title}</h3>
                  <div className="text-xs opacity-85 mt-0.5">
                    Select custom start &amp; end dates
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close date range modal"
                onClick={() => setShowModal(false)}
                className="bg-transparent border-0 text-white/85 hover:text-white cursor-pointer p-1 rounded-md transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-4 sm:p-5 flex flex-col gap-4">
              {/* Custom Date Pickers */}
              <div className="p-3.5 sm:p-4 rounded-xl border border-solid border-line bg-canvas">
                <label className="flex items-center gap-1.5 text-xs font-bold text-muted uppercase tracking-wider mb-3">
                  <CalendarRange size={13} className="text-accent" />
                  Select Date Range
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="block text-xs font-semibold text-muted mb-1">
                      Start Date (From)
                    </span>
                    <input
                      type="date"
                      value={tempStart}
                      onChange={(e) => setTempStart(e.target.value)}
                      className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line-strong bg-surface text-ink text-sm font-semibold outline-none box-border"
                    />
                  </div>
                  <div>
                    <span className="block text-xs font-semibold text-muted mb-1">
                      End Date (To)
                    </span>
                    <input
                      type="date"
                      value={tempEnd}
                      onChange={(e) => setTempEnd(e.target.value)}
                      className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line-strong bg-surface text-ink text-sm font-semibold outline-none box-border"
                    />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line bg-surface text-muted font-semibold text-sm cursor-pointer hover:text-ink transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyCustom}
                  className="crm-saas-btn-primary px-5 py-2 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white font-bold text-sm cursor-pointer shadow-md transition-colors"
                >
                  Apply Date Range
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

