'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, GitBranch, Search } from 'lucide-react';
import { extractShortBranchUid } from '@/utils/branchAccess';

function calculateMenuPosition(triggerEl) {
  if (!triggerEl || typeof window === 'undefined') return null;
  const rect = triggerEl.getBoundingClientRect();
  const menuWidth = Math.min(360, window.innerWidth - 24);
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

export default function HeaderBranchFilter({
  value = 'All',
  onChange,
  branches = [],
  disabled = false,
  triggerClassName,
  className = '',
  style,
  triggerStyle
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
    const list = [
      {
        value: 'All',
        code: 'All Branches',
        name: '',
        customCode: '',
        shortUid: '',
        shortLabel: 'All Branches',
        subtitle: '',
        isAll: true
      }
    ];

    (branches || []).forEach(b => {
      const code = b.branch_code || b.custom_code || b.id || '';
      const name = b.branch_name || b.name || '';
      const customCode = b.custom_code || b.legacy_code || '';
      const optionValue = customCode || code;
      const shortUid = extractShortBranchUid(code);
      const shortLabel = (customCode && shortUid && customCode.toUpperCase() !== code.toUpperCase() && customCode.toUpperCase() !== shortUid.toUpperCase())
        ? `${customCode} · ${shortUid}`
        : (customCode || shortUid || code);
      const subtitle = name && code ? `${name} — ${code}` : (name || code);

      list.push({
        value: optionValue,
        code: code,
        name: name,
        customCode: customCode,
        shortUid: shortUid,
        shortLabel: shortLabel,
        subtitle: subtitle,
        isAll: false
      });
    });

    return list;
  }, [branches]);

  // Selected Option resolution
  const selectedOption = useMemo(() => {
    if (!value || value === 'All' || value.toLowerCase() === 'all companies') {
      return allOptions[0];
    }
    const valUpper = String(value).toUpperCase().trim();
    return (
      allOptions.find(o => 
        String(o.value).toUpperCase() === valUpper ||
        String(o.code).toUpperCase() === valUpper ||
        String(o.customCode).toUpperCase() === valUpper
      ) || allOptions[0]
    );
  }, [allOptions, value]);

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
    if (disabled || !allOptions.length) return;
    const pos = calculateMenuPosition(triggerRef.current);
    if (!pos) return;
    setMenuPosition(pos);
    setSearchQuery('');
    const currentIdx = filteredOptions.findIndex(o => o.value === selectedOption.value);
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
    setIsOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    setSearchQuery('');
    if (restoreFocus) triggerRef.current?.focus();
  };

  const selectOption = (opt) => {
    if (disabled || !opt) return;
    onChange?.(opt.value);
    closeMenu(true);
  };

  // Focus & Click outside listeners
  useEffect(() => {
    if (!isOpen) return;
    searchInputRef.current?.focus();

    const handleOutside = (e) => {
      if (!triggerRef.current?.contains(e.target) && !panelRef.current?.contains(e.target)) {
        closeMenu();
      }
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

  // Scroll active item into view
  useEffect(() => {
    if (isOpen) {
      listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest'
      });
    }
  }, [isOpen, activeIndex]);

  // Keyboard navigation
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
    <div className={`relative inline-block shrink-0 ${className}`.trim()} style={style}>
      {/* Trigger Button (Matches Navbar Style: 36px height) */}
      <button
        ref={triggerRef}
        className={`flex items-center gap-1.5 h-9 px-2.5 py-1 rounded-[9px] border border-solid bg-surface text-ink outline-none transition-all text-left max-w-[260px] shadow-xs box-border ${
          isOpen
            ? 'border-accent ring-[3px] ring-accent/15'
            : 'border-line hover:border-line-strong'
        } ${disabled ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'} ${triggerClassName || ''}`.trim()}
        aria-label={triggerClassName ? `Branch, ${selectedOption.isAll ? selectedOption.code : (selectedOption.subtitle || selectedOption.shortLabel)}`.trim() : undefined}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${id}-list` : undefined}
        data-crm-theme-trigger="header"
        type="button"
        disabled={disabled}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        title={selectedOption ? (selectedOption.isAll ? selectedOption.code : (selectedOption.subtitle || selectedOption.shortLabel)) : 'Select Branch'}
        style={triggerStyle}
      >
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[var(--crm-menu-tint,rgba(79,70,229,0.08))] text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))] shrink-0">
          <GitBranch size={13} strokeWidth={2} />
        </span>

        <span className="min-w-0 flex-1 leading-tight">
          {selectedOption.isAll ? (
            <span className="block font-bold text-[13px] text-ink whitespace-nowrap">
              All Branches
            </span>
          ) : (
            <span className="block font-bold font-mono text-[12.5px] text-ink truncate">
              {selectedOption.shortLabel}
            </span>
          )}
        </span>

        <ChevronDown
          size={13}
          className={`text-muted shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Floating Popover Portal (Exact Match to WhatsApp Official Style) */}
      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={panelRef}
          data-crm-theme-portal="header"
          className="crm-saas-card fixed z-[100020] bg-surface rounded-2xl border border-solid border-line shadow-2xl flex flex-col overflow-hidden font-sans animate-[fadeInMenu_0.16s_ease-out]"
          style={{
            left: `${menuPosition?.left}px`,
            top: menuPosition?.top ? `${menuPosition.top}px` : undefined,
            bottom: menuPosition?.bottom ? `${menuPosition.bottom}px` : undefined,
            width: `${menuPosition?.width}px`,
            maxHeight: `${menuPosition?.maxHeight}px`
          }}
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-solid border-line bg-canvas">
            <span className="text-[10px] font-bold tracking-[0.08em] uppercase text-[var(--crm-menu-muted,var(--text-secondary,#94a3b8))]">
              BRANCH / PLANT
            </span>
            <span className="rounded-full bg-[var(--crm-menu-tint,#eef2ff)] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))]">
              {filteredOptions.length} {filteredOptions.length === 1 ? 'option' : 'options'}
            </span>
          </div>

          {/* Search Input Box */}
          <div className="px-2.5 pt-2 pb-1.5">
            <div className="relative flex items-center">
              <Search
                size={13}
                className="absolute left-2.5 text-[var(--crm-menu-muted,var(--text-secondary,#94a3b8))] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search branch code or name..."
                className="crm-saas-input w-full h-[34px] pr-2.5 pl-8 text-[12.5px] rounded-lg border border-solid border-line bg-canvas text-ink outline-none box-border placeholder:text-muted"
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
              const isSelected = opt.value === selectedOption.value;
              const isActive = index === activeIndex;

              return (
                <div
                  key={opt.value}
                  role="option"
                  aria-selected={isSelected}
                  title={opt.isAll ? opt.code : (opt.subtitle || opt.shortLabel)}
                  data-active={isActive ? 'true' : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerMove={() => setActiveIndex(index)}
                  onClick={() => selectOption(opt)}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] cursor-pointer transition-all mb-0.5 border border-solid ${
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
                    {opt.isAll ? (
                      <span
                        className={`block font-bold text-[13px] ${
                          isSelected ? 'text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))]' : 'text-ink'
                        }`}
                      >
                        All Branches
                      </span>
                    ) : (
                      <>
                        <span
                          className={`block font-bold font-mono text-[13px] ${
                            isSelected ? 'text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))]' : 'text-ink'
                          }`}
                        >
                          {opt.shortLabel}
                        </span>
                        {opt.subtitle && (
                          <span className="block text-[11.5px] text-[var(--crm-menu-muted,var(--text-secondary,#64748b))] mt-px truncate">
                            {opt.subtitle}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {/* Checkmark Indicator */}
                  {isSelected && (
                    <span className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[var(--crm-menu-tint,#dbeafe)] text-[var(--crm-menu-accent,var(--accent-color,#4f46e5))] shrink-0">
                      <Check size={11} strokeWidth={2.8} />
                    </span>
                  )}
                </div>
              );
            })}

            {!filteredOptions.length && (
              <p className="m-0 p-5 text-center text-[12.5px] text-[var(--crm-menu-muted,#94a3b8)]">
                No branches match your search.
              </p>
            )}
          </div>

          {/* Footer Bar */}
          <div className="flex items-center justify-between px-3.5 py-1.5 border-t border-solid border-line bg-canvas text-[9.5px] text-[var(--crm-menu-muted,#94a3b8)]">
            <span>↑↓ Navigate · Enter Select</span>
            <span>Esc Close</span>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
