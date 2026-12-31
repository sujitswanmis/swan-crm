'use client';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, Check, X } from 'lucide-react';

/**
 * Universal cross-browser SearchableSelect dropdown.
 * - Works identically in Chrome, Edge, Electron, Safari, and Firefox.
 * - Portal-rendered floating menu (never clipped by overflow-hidden modals/cards).
 * - Live typing search, keyboard navigation (ArrowUp/ArrowDown/Enter/Escape), clear button.
 * - Accepts `options` as string[] or { value, label, sublabel?, disabled? }[].
 */
export default function SearchableSelect({
  value = '',
  onChange,
  options = [],
  placeholder = 'Select an option…',
  searchPlaceholder = 'Type to search…',
  emptyText = 'No matching options',
  disabled = false,
  required = false,
  clearable = false,
  name,
  id,
  ariaLabel,
  className = '',
  size = 'md',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState({ top: 0, left: 0, width: 220, maxHeight: 260 });

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  const normalizedOptions = useMemo(() => {
    return (options || []).map((opt) => {
      if (opt && typeof opt === 'object') {
        const v = opt.value !== undefined && opt.value !== null ? String(opt.value) : '';
        return {
          value: v,
          label: opt.label !== undefined && opt.label !== null ? String(opt.label) : v,
          sublabel: opt.sublabel ? String(opt.sublabel) : '',
          disabled: Boolean(opt.disabled),
        };
      }
      const s = opt !== undefined && opt !== null ? String(opt) : '';
      return { value: s, label: s, sublabel: '', disabled: false };
    });
  }, [options]);

  const strValue = value !== undefined && value !== null ? String(value) : '';
  const selectedOption = useMemo(
    () => normalizedOptions.find((o) => o.value === strValue) || null,
    [normalizedOptions, strValue]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.sublabel.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q)
    );
  }, [normalizedOptions, query]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const maxAllowedWidth = Math.min(520, window.innerWidth - 16);
    const width = Math.max(rect.width, Math.min(260, maxAllowedWidth));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(180, (openUp ? spaceAbove : spaceBelow) - 54);
    setMenuStyle({
      top: openUp ? undefined : rect.bottom + 5,
      bottom: openUp ? window.innerHeight - rect.top + 5 : undefined,
      left,
      width,
      maxHeight,
    });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    setQuery('');
    const currentIdx = normalizedOptions.findIndex((o) => o.value === strValue);
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);

    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });

    const onPointerDown = (e) => {
      const inTrigger = triggerRef.current && triggerRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inTrigger && !inMenu) setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePosition, normalizedOptions, strValue]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const selectValue = (nextVal) => {
    onChange?.(nextVal);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => Math.min(filteredOptions.length - 1, idx + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) => Math.max(0, idx - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = filteredOptions[activeIndex];
      if (pick && !pick.disabled) selectValue(pick.value);
    }
  };

  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.querySelector(`[data-ss-idx="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const sizeClass =
    size === 'sm'
      ? 'h-8 px-2.5 text-[12.5px]'
      : size === 'lg'
        ? 'h-10 px-3 text-[13.5px]'
        : 'min-h-[36px] py-2 px-3 text-[13px]';

  const showSearch = normalizedOptions.length >= 6 || query.length > 0;

  const menuNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: menuStyle.top,
              bottom: menuStyle.bottom,
              left: menuStyle.left,
              width: menuStyle.width,
              zIndex: 100090,
            }}
            onKeyDown={handleKeyDown}
            className="rounded-xl border border-solid border-line bg-surface text-ink shadow-2xl overflow-hidden flex flex-col"
          >
            {showSearch && (
              <div className="p-1.5 border-0 border-b border-solid border-line bg-canvas/70">
                <div className="relative flex items-center">
                  <Search size={13} className="absolute left-2.5 text-muted pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full h-8 pl-7 pr-6 rounded-lg border border-solid border-line bg-surface text-ink text-[12.5px] outline-none focus:border-accent box-border"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear search"
                      className="absolute right-1 w-5 h-5 rounded border-0 bg-transparent text-muted hover:text-ink flex items-center justify-center cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              ref={listRef}
              style={{ maxHeight: menuStyle.maxHeight }}
              className="overflow-y-auto overflow-x-hidden p-1 flex flex-col gap-0.5"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-3 text-center text-xs text-muted">{emptyText}</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === strValue;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      data-ss-idx={idx}
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        if (!opt.disabled) selectValue(opt.value);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border-0 text-left text-[12.5px] cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-accent/12 text-accent font-semibold'
                          : isActive
                            ? 'bg-raised text-ink'
                            : 'bg-transparent text-ink hover:bg-raised'
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-normal break-words leading-snug">{opt.label}</span>
                        {opt.sublabel && (
                          <span className="block text-[10.5px] text-muted whitespace-normal break-words font-normal">
                            {opt.sublabel}
                          </span>
                        )}
                      </span>
                      {isSelected && <Check size={14} className="shrink-0 text-accent" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative w-full min-w-0 ${className}`.trim()}>
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={strValue}
          onChange={() => {}}
          className="sr-only pointer-events-none"
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
        className={`crm-saas-input w-full box-border ${sizeClass} flex items-center justify-between gap-2 rounded-lg border border-solid border-line bg-canvas text-left cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
          open ? 'border-accent ring-2 ring-accent/20' : ''
        }`}
      >
        <span className={`truncate flex-1 min-w-0 ${selectedOption && selectedOption.label ? 'text-ink' : 'text-muted'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0">
          {clearable && strValue && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange?.('');
              }}
              className="w-4 h-4 rounded-full inline-flex items-center justify-center text-muted hover:text-ink hover:bg-raised"
            >
              <X size={11} />
            </span>
          )}
          <ChevronDown
            size={14}
            className={`text-muted transition-transform duration-150 ${open ? 'rotate-180 text-accent' : ''}`}
          />
        </span>
      </button>
      {menuNode}
    </div>
  );
}
