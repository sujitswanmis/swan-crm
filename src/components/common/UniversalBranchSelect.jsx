'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, GitBranch, Search } from 'lucide-react';
import { STANDARD_SWAN_BRANCH_LIST, KNOWN_BRANCH_ALIAS_MAP, formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';

function calculateMenuPosition(triggerEl) {
  if (!triggerEl || typeof window === 'undefined') return null;
  const rect = triggerEl.getBoundingClientRect();
  const menuWidth = Math.min(Math.max(rect.width, 320), 400, window.innerWidth - 24);
  const spaceBelow = window.innerHeight - rect.bottom - 16;
  const spaceAbove = rect.top - 16;
  const flip = spaceBelow < 250 && spaceAbove > spaceBelow;

  return {
    left: Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12)),
    width: menuWidth,
    maxHeight: Math.max(120, Math.min(420, flip ? spaceAbove : spaceBelow)),
    ...(flip ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 })
  };
}

export default function UniversalBranchSelect({
  value = '',
  onChange,
  branches = [],
  mode = 'form', // 'form' | 'filter'
  placeholder = 'Select Company / Branch',
  label = '',
  title = 'BRANCH / PLANT',
  allValue = 'All',
  allLabel = 'All Branches',
  allowAll = false,
  hideAllOption = false,
  valueField = 'code', // 'code' | 'name' | 'branch_code'
  extraTopOptions = [],
  extraBottomOptions = [],
  selectedValues = null,
  compact = false,
  disabled = false,
  required = false,
  name = '',
  className = '',
  style = {},
  triggerStyle = {},
  dropdownStyle = {},
  portalZIndex = 100050
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuPosition, setMenuPosition] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();

  // Normalize all available options
  const allOptions = useMemo(() => {
    const list = [];

    if (Array.isArray(extraTopOptions) && extraTopOptions.length > 0) {
      extraTopOptions.forEach(item => {
        if (!item) return;
        list.push({
          value: item.value,
          code: item.label || item.value || '',
          name: item.subtitle || '',
          customCode: '',
          shortUid: '',
          shortLabel: item.label || String(item.value || ''),
          subtitle: item.subtitle || '',
          badge: item.badge ?? item.count ?? null,
          isAll: Boolean(item.isAll),
          isExtra: true
        });
      });
    }

    if ((mode === 'filter' || allowAll) && !hideAllOption) {
      list.push({
        value: allValue,
        code: allLabel,
        name: '',
        customCode: '',
        shortUid: '',
        shortLabel: allLabel,
        subtitle: '',
        badge: null,
        isAll: true
      });
    }

    const sourceBranches = (Array.isArray(branches) && branches.length > 0)
      ? branches.filter(b => b && (typeof b === 'string' || b.is_active !== false))
      : (Array.isArray(branches) && branches.length === 0 ? STANDARD_SWAN_BRANCH_LIST : []);

    sourceBranches.forEach(rawItem => {
      if (typeof rawItem === 'string') {
        const str = rawItem.trim();
        if (!str) return;
        const shortLabel = formatBranchStandard(str) || str;
        const subtitle = formatBranchTooltip(str) || '';
        const uidMatch = subtitle.match(/—\s*(TNT\d+-B\d+)$/i);
        const code = uidMatch ? uidMatch[1].toUpperCase() : str;
        const shortUid = (code.match(/^TNT\d+-(B\d+)$/i)?.[1] || '').toUpperCase();
        const customCode = shortLabel.includes(' · ') ? shortLabel.split(' · ')[0] : '';

        list.push({
          value: str,
          code: code,
          name: subtitle ? subtitle.replace(/\s*—\s*TNT\d+-B\d+$/i, '') : str,
          customCode: customCode,
          shortUid: shortUid,
          shortLabel: shortLabel,
          subtitle: subtitle && subtitle !== shortLabel ? subtitle : '',
          badge: null,
          isAll: false
        });
        return;
      }

      const b = rawItem;
      const code = b.branch_code || b.code || b.custom_code || b.id || '';
      const name = b.branch_name || b.name || '';
      const customCode = b.custom_code || b.legacy_code || '';
      const optionValue = valueField === 'name'
        ? (name || code)
        : valueField === 'branch_code'
          ? (b.branch_code || b.code || b.id || customCode || name)
          : (customCode || code);
      const shortLabel = formatBranchStandard(b, sourceBranches) || formatBranchStandard(name) || customCode || code || name;
      const rawTip = formatBranchTooltip(b, sourceBranches) || formatBranchTooltip(name) || (name && code ? `${name} — ${code}` : (name || code));
      const subtitle = rawTip && rawTip !== shortLabel ? rawTip : '';
      const shortUid = (String(code).match(/^TNT\d+-(B\d+)$/i)?.[1] || '').toUpperCase();

      list.push({
        value: optionValue,
        code: code,
        name: name,
        customCode: customCode,
        shortUid: shortUid,
        shortLabel: shortLabel,
        subtitle: subtitle,
        badge: b.badge ?? b.count ?? null,
        isAll: false
      });
    });

    if (Array.isArray(extraBottomOptions) && extraBottomOptions.length > 0) {
      extraBottomOptions.forEach(item => {
        if (!item) return;
        list.push({
          value: item.value,
          code: item.label || item.value || '',
          name: item.subtitle || '',
          customCode: '',
          shortUid: '',
          shortLabel: item.label || String(item.value || ''),
          subtitle: item.subtitle || '',
          badge: item.badge ?? item.count ?? null,
          isAll: false,
          isExtra: true
        });
      });
    }

    return list;
  }, [branches, mode, allValue, allLabel, allowAll, hideAllOption, valueField, extraTopOptions, extraBottomOptions]);

  // Resolve selected option matching current value
  const selectedOption = useMemo(() => {
    if (value !== undefined && value !== null && value !== '') {
      const valUpper = String(value).toUpperCase().trim();
      const extraMatch = allOptions.find(o => o.isExtra && String(o.value).toUpperCase() === valUpper);
      if (extraMatch) return extraMatch;
    }

    if ((mode === 'filter' || allowAll) && !hideAllOption) {
      if (!value || value === allValue || value === 'All' || String(value).toLowerCase() === 'all companies') {
        return allOptions.find(o => o.isAll && !o.isExtra) || allOptions[0] || null;
      }
    }
    if (!value && mode === 'form') {
      return null;
    }

    const valUpper = String(value || '').toUpperCase().trim();
    if (!valUpper) return null;

    // Direct match by value, code, customCode, or name
    const directMatch = allOptions.find(o =>
      !o.isAll && !o.isExtra && (
        String(o.value).toUpperCase() === valUpper ||
        String(o.code).toUpperCase() === valUpper ||
        String(o.customCode).toUpperCase() === valUpper ||
        (o.name && String(o.name).toUpperCase() === valUpper)
      )
    );
    if (directMatch) return directMatch;

    // Match via standard alias map
    for (const [key, aliases] of Object.entries(KNOWN_BRANCH_ALIAS_MAP)) {
      if (key === valUpper || aliases.some(a => a.toUpperCase() === valUpper)) {
        const found = allOptions.find(o =>
          !o.isAll && !o.isExtra && (
            String(o.value).toUpperCase() === key ||
            String(o.customCode).toUpperCase() === key ||
            String(o.code).toUpperCase() === key
          )
        );
        if (found) return found;
      }
    }

    return null;
  }, [allOptions, value, mode, allValue, allowAll, hideAllOption]);

  // Filtered options based on search query
  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter(o => 
      o.code.toLowerCase().includes(q) ||
      o.name.toLowerCase().includes(q) ||
      (o.customCode && o.customCode.toLowerCase().includes(q)) ||
      (o.shortUid && o.shortUid.toLowerCase().includes(q)) ||
      (o.shortLabel && o.shortLabel.toLowerCase().includes(q))
    );
  }, [allOptions, searchQuery]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const pos = calculateMenuPosition(triggerRef.current);
    if (pos) setMenuPosition(pos);
  }, []);

  const openMenu = () => {
    if (disabled) return;
    updatePosition();
    setSearchQuery('');
    const idx = filteredOptions.findIndex(o => o.value === selectedOption?.value);
    setActiveIndex(idx >= 0 ? idx : 0);
    setIsOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const selectOption = (opt) => {
    onChange?.(opt.value);
    closeMenu(true);
  };

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        panelRef.current?.contains(e.target)
      ) {
        return;
      }
      closeMenu();
    };

    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      }
    };

    const handleReposition = () => {
      updatePosition();
    };

    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('focusin', handleOutside);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('focusin', handleOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (isOpen) {
      listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest'
      });
    }
  }, [isOpen, activeIndex]);

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) { openMenu(); return; }
      if (!filteredOptions.length) return;
      setActiveIndex(prev => (prev + 1) % filteredOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) { openMenu(); return; }
      if (!filteredOptions.length) return;
      setActiveIndex(prev => (prev - 1 + filteredOptions.length) % filteredOptions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen && filteredOptions[activeIndex]) {
        selectOption(filteredOptions[activeIndex]);
      } else {
        openMenu();
      }
    }
  };

  return (
    <div className={`relative w-full min-w-0 ${className}`.trim()} style={style}>
      {name && (
        <input type="hidden" name={name} value={value || ''} required={required} />
      )}
      {label && (
        <label className="block text-xs font-semibold text-muted mb-1.5">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}

      {/* Trigger Button */}
      <button
        ref={triggerRef}
        data-crm-theme-trigger="inline"
        type="button"
        disabled={disabled}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        title={selectedOption ? (selectedOption.isAll ? selectedOption.code : (selectedOption.subtitle || selectedOption.shortLabel)) : placeholder}
        className={`flex items-center gap-2 w-full ${compact ? 'min-h-[32px] h-8 px-2 py-0.5 text-[12px]' : 'min-h-[38px] px-2.5 py-1.5'} rounded-lg border border-solid bg-surface text-ink outline-none transition-all text-left box-border ${
          isOpen
            ? 'border-accent ring-[3px] ring-accent/15'
            : 'border-line-strong hover:border-accent/60'
        } ${disabled ? 'cursor-not-allowed opacity-65 bg-canvas' : 'cursor-pointer'}`}
        style={triggerStyle}
      >
        <span className={`inline-flex items-center justify-center ${compact ? 'w-5 h-5' : 'w-6 h-6'} rounded-md bg-[var(--crm-menu-tint,rgba(79,70,229,0.08))] text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))] shrink-0`}>
          <GitBranch size={compact ? 11 : 13} strokeWidth={2} />
        </span>

        <span className="min-w-0 flex-1 leading-tight">
          {selectedOption ? (
            selectedOption.isAll || selectedOption.isExtra ? (
              <span className={`block font-bold ${compact ? 'text-[12px]' : 'text-[13px]'} text-ink truncate`}>
                {selectedOption.shortLabel}
              </span>
            ) : (
              <span className={`block font-bold font-mono ${compact ? 'text-[11.5px]' : 'text-[12.5px]'} text-ink truncate`}>
                {selectedOption.shortLabel}{selectedOption.badge != null ? ` (${selectedOption.badge})` : ''}
              </span>
            )
          ) : (
            <span className={`block ${compact ? 'text-[12px]' : 'text-[13px]'} text-muted truncate`}>
              {placeholder}
            </span>
          )}
        </span>

        <ChevronDown
          size={14}
          className={`text-muted shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Floating Searchable Menu Portal */}
      {isOpen && typeof document !== 'undefined' && menuPosition && createPortal(
        <div
          ref={panelRef}
          data-crm-theme-portal="inline"
          role="dialog"
          aria-modal="true"
          className="crm-saas-card fixed bg-surface rounded-xl border border-solid border-line shadow-2xl flex flex-col overflow-hidden animate-[fadeInMenu_0.14s_ease-out]"
          style={{
            left: `${menuPosition.left}px`,
            width: `${menuPosition.width}px`,
            maxHeight: `${menuPosition.maxHeight}px`,
            ...(menuPosition.top !== undefined ? { top: `${menuPosition.top}px` } : { bottom: `${menuPosition.bottom}px` }),
            zIndex: portalZIndex,
            ...dropdownStyle
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-solid border-line bg-canvas">
            <span className="text-[11px] font-bold tracking-wider text-muted uppercase">
              {title}
            </span>
            <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[var(--crm-menu-tint,rgba(79,70,229,0.08))] text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))]">
              {filteredOptions.length} {filteredOptions.length === 1 ? 'option' : 'options'}
            </span>
          </div>

          {/* Search Input */}
          <div className="px-2.5 pt-2 pb-1.5 border-b border-solid border-line">
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-canvas border border-solid border-line focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15 transition-all">
              <Search size={14} className="text-[var(--crm-menu-muted,var(--text-secondary,#94a3b8))] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search branch code or name…"
                className="border-0 outline-none bg-transparent w-full text-[12.5px] text-ink box-border placeholder:text-muted"
              />
            </div>
          </div>

          {/* Scrollable Options List */}
          <div
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            className="flex-1 min-h-0 overflow-y-auto p-1.5"
          >
            {filteredOptions.map((opt, index) => {
              const isSelected = Array.isArray(selectedValues)
                ? selectedValues.some(sv => {
                    const svUpper = String(sv || '').toUpperCase().trim();
                    return svUpper && (
                      svUpper === String(opt.value || '').toUpperCase().trim() ||
                      svUpper === String(opt.code || '').toUpperCase().trim() ||
                      (opt.name && svUpper === String(opt.name).toUpperCase().trim())
                    );
                  })
                : Boolean(selectedOption && (opt.value === selectedOption.value || (opt.isAll && selectedOption.isAll && !opt.isExtra && !selectedOption.isExtra)));
              const isActive = index === activeIndex;

              return (
                <div
                  key={opt.code ? `${opt.code}_${opt.value}` : `${opt.value}_${index}`}
                  role="option"
                  aria-selected={isSelected}
                  title={opt.isAll ? opt.code : (opt.subtitle || opt.shortLabel)}
                  data-active={isActive ? 'true' : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerMove={() => setActiveIndex(index)}
                  onClick={() => selectOption(opt)}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] cursor-pointer transition-all mb-0.5 border border-solid ${
                    isActive
                      ? 'border-[var(--crm-menu-outline,#bfdbfe)] bg-[var(--crm-menu-active,#eff6ff)]'
                      : isSelected
                      ? 'border-transparent bg-[var(--crm-menu-selected,#f8fafc)]'
                      : 'border-transparent bg-transparent hover:bg-canvas'
                  }`}
                >
                  {/* Option Icon */}
                  <span
                    className={`inline-flex items-center justify-center w-[26px] h-[26px] rounded-[7px] shrink-0 ${
                      isSelected
                        ? 'bg-accent text-[var(--crm-menu-on-accent,#ffffff)]'
                        : 'bg-[var(--crm-menu-raised,#f1f5f9)] text-[var(--crm-menu-muted,#64748b)]'
                    }`}
                  >
                    <GitBranch size={13} strokeWidth={isSelected ? 2.2 : 1.7} />
                  </span>

                  {/* Option Content: Bold Code on Top, Name Below */}
                  <div className="flex-1 min-w-0 leading-tight">
                    {opt.isAll || opt.isExtra ? (
                      <>
                        <span
                          className={`block font-bold text-[13px] truncate ${
                            isSelected ? 'text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))]' : 'text-ink'
                          }`}
                        >
                          {opt.shortLabel}
                        </span>
                        {opt.subtitle && (
                          <span className="block text-[11px] text-muted truncate">
                            {opt.subtitle}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span
                          className={`flex items-center gap-1.5 font-bold font-mono text-[12.5px] ${
                            isSelected ? 'text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))]' : 'text-ink'
                          }`}
                        >
                          <span className="truncate">{opt.shortLabel}</span>
                          {opt.badge != null && (
                            <span className="shrink-0 font-sans text-[10.5px] font-semibold px-1.5 py-0 rounded-full bg-canvas border border-solid border-line text-muted tabular-nums">
                              {opt.badge}
                            </span>
                          )}
                        </span>
                        {opt.subtitle && (
                          <span className="block text-[11px] text-muted truncate">
                            {opt.subtitle}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {/* Checkmark when selected */}
                  {isSelected && (
                    <span className="text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))] inline-flex items-center shrink-0">
                      <Check size={14} strokeWidth={2.5} />
                    </span>
                  )}
                </div>
              );
            })}

            {filteredOptions.length === 0 && (
              <div className="p-5 text-center text-[var(--crm-menu-muted,#94a3b8)] text-[12.5px]">
                No branches found matching &quot;{searchQuery}&quot;
              </div>
            )}
          </div>

          {/* Footer Shortcuts */}
          <div className="flex items-center justify-between px-3 py-1.5 border-t border-solid border-line bg-canvas text-[10.5px] text-muted">
            <span>↑↓ Navigate · Enter Select</span>
            <span>Esc Close</span>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
