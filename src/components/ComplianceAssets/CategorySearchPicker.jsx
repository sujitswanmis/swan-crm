'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export default function CategorySearchPicker({
  categories = [],
  value = '',
  onChange,
  onCreateCategory = null,
  canWrite = false,
  accentColor = '#2563eb',
  placeholder = 'Search or select category...',
  required = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [newCatInput, setNewCatInput] = useState('');
  const [savingNew, setSavingNew] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (ev) => {
      if (containerRef.current && !containerRef.current.contains(ev.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => String(c || '').toLowerCase().includes(q));
  }, [categories, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(
    () => Boolean(trimmedQuery && categories.some((c) => String(c || '').trim().toLowerCase() === trimmedQuery.toLowerCase())),
    [categories, trimmedQuery]
  );

  const handleSelect = (cat) => {
    setOpen(false);
    setQuery('');
    if (typeof onChange === 'function') onChange(cat);
  };

  const handleCreate = async (rawName = trimmedQuery) => {
    const clean = String(rawName || '').trim();
    if (!clean || !onCreateCategory || savingNew) return;
    setSavingNew(true);
    try {
      const created = await onCreateCategory(clean);
      if (created) {
        setOpen(false);
        setQuery('');
        setNewCatInput('');
      }
    } finally {
      setSavingNew(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value || ''}
          onChange={() => {}}
          className="absolute opacity-0 w-px h-px pointer-events-none bottom-0 left-[10px]"
        />
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        className={`flex items-center justify-between gap-2 w-full px-3 py-2 rounded-xl border-solid bg-[var(--spc-view-surface,#fff)] text-[13px] cursor-pointer min-h-[38px] transition-all duration-150 ${
          open ? 'border-[1.5px] shadow-sm' : 'border border-[var(--spc-view-border,#cbd5e1)] hover:border-slate-400'
        } ${value ? 'text-[var(--spc-view-text,#0f172a)]' : 'text-[var(--spc-view-muted,#64748b)]'}`}
        style={open ? { borderColor: accentColor } : undefined}
      >
        <span className={`overflow-hidden text-ellipsis whitespace-nowrap ${value ? 'font-semibold' : 'font-normal'}`}>
          {value || placeholder}
        </span>
        <ChevronDown size={14} className={`shrink-0 text-[var(--spc-view-muted,#64748b)] transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </div>

      {open && (
        <div
          className="absolute top-[calc(100%+6px)] left-0 right-0 min-w-[240px] z-[80] rounded-xl border-[1.5px] border-solid bg-[var(--spc-view-surface,#fff)] shadow-[0_16px_40px_rgba(15,23,42,0.18)] overflow-hidden"
          style={{ borderColor: accentColor }}
        >
          <div className="flex items-center gap-2 px-3 py-2 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
            <Search size={13} className="text-[var(--spc-view-muted,#64748b)] shrink-0" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setOpen(false);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtered.length > 0 && hasExactMatch) {
                    const exact = filtered.find((c) => c.toLowerCase() === trimmedQuery.toLowerCase()) || filtered[0];
                    handleSelect(exact);
                  } else if (filtered.length === 1) {
                    handleSelect(filtered[0]);
                  } else if (trimmedQuery && !hasExactMatch && canWrite && onCreateCategory) {
                    handleCreate();
                  }
                }
              }}
              placeholder={placeholder}
              className="border-0 outline-none w-full text-xs bg-transparent text-[var(--spc-view-text,#0f172a)] placeholder:text-[var(--spc-view-muted,#94a3b8)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="bg-transparent border-0 p-0.5 cursor-pointer text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] inline-flex rounded"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="max-h-[220px] overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-xs text-[var(--spc-view-muted,#64748b)] text-center">
                No matching category found.
              </div>
            ) : (
              filtered.map((cat) => {
                const isSelected = String(value || '').trim().toLowerCase() === String(cat || '').trim().toLowerCase();
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleSelect(cat)}
                    className={`flex items-center justify-between gap-2 w-full px-2.5 py-2 rounded-lg border-0 text-left text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--spc-view-info-bg,#eef2ff)] font-bold'
                        : 'bg-transparent hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] font-medium'
                    }`}
                    style={isSelected ? { color: accentColor } : undefined}
                  >
                    <span>{cat}</span>
                    {isSelected && <Check size={13} color={accentColor} />}
                  </button>
                );
              })
            )}
          </div>

          {canWrite && onCreateCategory && trimmedQuery && !hasExactMatch && (
            <button
              type="button"
              disabled={savingNew}
              onClick={() => handleCreate(trimmedQuery)}
              className="flex items-center gap-1.5 w-full px-3 py-2.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] bg-teal-50/90 hover:bg-teal-100/80 text-teal-800 text-xs font-bold cursor-pointer text-left transition-colors"
            >
              <Plus size={13} /> {savingNew ? 'Saving & Syncing...' : `Add "${trimmedQuery}" & Sync`}
            </button>
          )}
          {canWrite && onCreateCategory && (!trimmedQuery || hasExactMatch) && (
            <div className="flex gap-1.5 px-2.5 py-2 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
              <input
                type="text"
                value={newCatInput}
                onChange={(e) => setNewCatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (newCatInput.trim()) handleCreate(newCatInput);
                  }
                }}
                placeholder="New category..."
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[11px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] focus:outline-none focus:border-teal-600"
              />
              <button
                type="button"
                disabled={savingNew || !newCatInput.trim()}
                onClick={() => handleCreate(newCatInput)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold shrink-0 transition-colors ${
                  savingNew || !newCatInput.trim() ? 'cursor-default opacity-50' : 'cursor-pointer opacity-100'
                }`}
              >
                <Plus size={12} /> {savingNew ? 'Syncing...' : 'Add & Sync'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
